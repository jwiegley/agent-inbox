"""The answer intake's checks (design §12.7 H0 to H6, §12.9, §13.9; C7.3, C7.4, C7.7; CC-35, CC-36, CC-59, CC-63):
`POST /v1/ha/answer` served on the LAN listener to Home Assistant's host alone, each check in C7.3's order with its
status, its code and its `notified`; what a call leaves in the audit; the `ha-refused` episode and the breaker's
count of forged calls; and Mark read and Done for now from a card. Each test stands on `ha_ctx`, the app served
through `client_for` on 127.0.0.1, which is the configuration's `ha_host` and the `lan` listener; time is the
context's clock. The tests of the `loopback` mode (CC-82) turn their context to it (`as_loopback`): the one listener
serves the intake, and H2 reads the client's address from the forwarded header's end, behind hera's nginx alone, as
in production, and with a further proxy in front of it."""
import json
import logging
import re
from dataclasses import replace

import pytest

from agent_inbox import ids
from agent_inbox.api.app import build_app
from agent_inbox.api.ha import ACTION, KINDS, SECRET_HEADER, refusal_line
from agent_inbox.health import Health, Notices
from agent_inbox.lifecycle import close
from agent_inbox.clock import ts
from agent_inbox.limits import AddressLimiter
from agent_inbox.logrule import log_event
from agent_inbox.notify import nonces
from agent_inbox.proxy import FORWARDED
from agent_inbox.store import get_item, meta_get, put_item, txn
from agent_inbox.vocab import GatewayError
from tests.helpers import (CONTRACTS, FORWARDER, SET_UPS, as_loopback, blocking_chat, client_for, contract_blocks,
                           forwarded, fronted, ha_ctx, ha_due, ha_step, make_ctx, run)

# C12's test secret, H1's, whose SHA-256 is `helpers.HA_SECRET_SHA256`: never used for anything but tests.
HA_SECRET = "dGVzdC1zZWNyZXQtbm90LWZvci1hbnktcmVhbC11c2U"
EXAMPLE = json.loads(contract_blocks("7.3")[0])  # C7.3's body, read where it stands


def card(ctx, posts):
    """A time-sensitive notice stored and run due, so that its card stands: the item as stored, and the id of the
    posted `read` button."""
    item = Notices(ctx).once("reconcile", ctx.clock.now(), n=2)
    ha_due(ctx)
    return item, button_of(posts[-1], "read")


def button_of(body, kind):
    return next(button["id"] for button in body["buttons"] if button["kind"] == kind)


def intake(tmp_path, **over):
    """`ha_ctx` with one card standing: the context, its posts, the card's item and its `read` button."""
    ctx, posts = ha_ctx(tmp_path, **over)
    item, button = card(ctx, posts)
    return ctx, posts, item, button


async def code_of(reply):
    """A reply awaited: its status, its refusal's code and its `notified`, None where the body has none."""
    reply = await reply
    body = await reply.json()
    return reply.status, body["error"]["code"], body.get("notified")


def raw(c, data):
    """Those bytes posted to the intake with the secret header."""
    return c.post("/v1/ha/answer", data=data, headers={SECRET_HEADER: HA_SECRET})


def tap(c, action, /, **over):
    """C7.3's body posted as the answer automation posts it, for a tap of the button `action`: its seven keys, the
    `tag` of `action_data` the action's own, with `over` applied; with the secret header and the forwarded address
    that hera's nginx hands on with a call of Home Assistant's host, or the headers given as `headers=`."""
    headers = over.pop("headers", {SECRET_HEADER: HA_SECRET, **forwarded("127.0.0.1")})
    tag = action.split(":")[1] if ":" in action else None
    body = {"v": 1, "action": action, "reply_text": None, "action_data": {"tag": tag}, "user_id": "devuser",
            "source_device_id": "dev-iphone", "source_device_name": "Dev iPhone", **over}
    assert list(body) == list(EXAMPLE)
    return c.post("/v1/ha/answer", data=json.dumps(body).encode(), headers=headers)


def ha_answers(ctx):
    """The bodies of the `ha-answer` records, oldest first."""
    return [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-answer' "
                                                              "ORDER BY seq")]


def test_the_action_pattern_is_c7_3s_and_reads_c7_5s_vectors_as_the_automation_does():
    text = CONTRACTS.read_text(encoding="utf-8")
    section = {n: text.split(f"\n### {n} ", 1)[1].split("\n### ", 1)[0] for n in ("7.3", "7.5")}
    theirs = re.search(r"^\^(AINBOX:.+)\$$", section["7.3"], re.MULTILINE).group(1)   # the automation's, without `later`
    ours = ACTION.pattern.replace("([0-9a-f]{16})", "[0-9a-f]{16}").replace("([A-Za-z0-9_-]{22})", "[A-Za-z0-9_-]{22}")
    assert ours == theirs.replace("(?:", "(")                               # the same pattern, its three parts captured
    vectors = re.findall(r"^\| `(AINBOX:[^`]+)` \| (yes|no)(.*) \|$", section["7.5"], re.MULTILINE)
    assert len(vectors) == 11                                               # `read` and `done` among them
    for action, valid, note in vectors:
        taken = valid == "yes" and "dropped by the automation" not in note
        assert (ACTION.fullmatch(action) is not None) == taken, action
    assert ACTION.fullmatch(vectors[0][0]).groups() == ("2805c8d5d9dfcc11", "1", "IQ1fYFGJ1gIYLRsnaQhxhg")
    assert ACTION.fullmatch(vectors[0][0] + "\n") is None                   # `fullmatch`: no line end after it


def test_with_no_configuration_or_through_wireguard_it_is_404_before_the_body_is_read(tmp_path):
    plain = make_ctx(tmp_path / "plain")
    async def go(ctx, expect):
        async with client_for(build_app(ctx)) as c:
            reply = await c.post("/v1/ha/answer", data=b"\xff not json", headers={SECRET_HEADER: HA_SECRET})
            assert reply.status == expect
            return await reply.json()
    body = run(go(plain, 404))
    assert body["error"]["code"] == "not_found" and "notified" not in body
    ctx, _ = ha_ctx(tmp_path / "ha", listen="addresses")
    served = ctx.cfg
    for lan, wg in (("192.0.2.1", "127.0.0.1"), ("192.0.2.1", "10.6.0.1")):   # the socket's address is WireGuard's
        ctx.cfg = replace(served, lan=lan, wg=wg)                             # listener's, and then no listener's
        body = run(go(ctx, 404))
        assert body["error"]["code"] == "not_found" and "notified" not in body
    assert ctx.db.execute("SELECT COUNT(*) FROM audit WHERE op = 'ha-answer'").fetchone()[0] == 0
    assert meta_get(ctx.db, "ha_refused") is None                           # no check of the intake's was reached
    ctx.cfg = served                                                        # and through the LAN's, its checks begin
    assert run(go(ctx, 400))["error"]["code"] == "malformed"


def test_through_wireguard_a_body_past_its_cap_that_states_no_length_is_404_and_never_413(tmp_path):
    # CC-1's 404 is given before the body is read: a body sent in chunks states no length, so only its reading could
    # find it too large, and through a listener that is not the LAN's nothing of it is read.
    ctx, _ = ha_ctx(tmp_path, listen="addresses")
    served = ctx.cfg

    async def go(path):
        async def chunked():
            yield b"x" * (64 * 1024)
            yield b"x"
        async with client_for(build_app(ctx)) as c:
            reply = await c.post(path, data=chunked(), headers={SECRET_HEADER: HA_SECRET})
            return reply.status, (await reply.json())["error"]["code"]
    for path in ("/v1/ha/answer", "/v1/ha/report"):
        for lan, wg in (("192.0.2.1", "127.0.0.1"), ("192.0.2.1", "10.6.0.1")):
            ctx.cfg = replace(served, lan=lan, wg=wg)
            assert run(go(path)) == (404, "not_found"), (path, wg)
        ctx.cfg = served
        assert run(go(path)) == (413, "too_large")                          # through the LAN's, the body is read


def test_with_a_further_proxy_in_front_h2_reads_the_clients_address_and_no_forged_list_passes(tmp_path):
    ctx, posts, item, button = intake(tmp_path, host="192.168.1.9")          # Review Focus 2; as that proxy sees it
    as_loopback(ctx, forwarders=(FORWARDER,))
    def by(chain):
        return {SECRET_HEADER: HA_SECRET, FORWARDED: chain}
    async def go():
        async with client_for(build_app(ctx)) as c:
            for chain in (f"192.168.1.77, {FORWARDER}",                      # another LAN machine, through the proxy
                          f"192.168.1.9, {FORWARDER}, 192.168.1.77"):        # a peer of hera's nginx, forging the list
                assert await code_of(tap(c, button, headers=by(chain))) == (403, "ha_source", False)
            reply = await tap(c, button, headers=by(f"192.168.1.9, {FORWARDER}"))
            assert reply.status == 202                                       # two strikes are no trip (C7.7)
    run(go())


# One proxy, hera's own nginx, which is production (John's decision of 2026-11-18; C0.7, C7.6): `forwarders` is empty,
# Home Assistant calls the page's own name, and `ha_host` is Home Assistant's address as hera's nginx sees it. The
# last entry of the header is that nginx's word on its peer, and H2 goes by it alone.

HA_AT = "192.168.1.9"                                # Home Assistant's machine, as hera's nginx sees it: `ha_host`
PASSES = [HA_AT,                                     # as nginx sets the header: its peer's address
          f"192.168.1.77, {HA_AT}",                  # what Home Assistant's own request carried, appended to
          f"::ffff:{HA_AT}"]                         # a dual-stack nginx's spelling of an IPv4 peer
REFUSED = ["192.168.1.77",                           # another machine of the LAN
           f"{HA_AT}, 192.168.1.77",                 # which sent Home Assistant's address as its own list
           f"192.168.1.77, {HA_AT}, 192.168.1.77",
           f"{HA_AT}, {FORWARDER}",                  # no entry before the last is anyone's word: there is no forwarder
           f"{HA_AT}, not-an-address",               # no address at the end: the peer's, hera's loopback
           f"{HA_AT}, ",
           f"{HA_AT}, {HA_AT}x",
           "127.0.0.1",                              # a client on hera, through hera's nginx
           f"{HA_AT}0"]


def one_proxy(tmp_path):
    """Production behind hera's nginx alone, the notifier on with `ha_host` HA_AT and one card standing: the context
    and the card's `read` button."""
    ctx, posts, item, button = intake(tmp_path, env="prod", host=HA_AT)
    as_loopback(ctx)
    assert (ctx.cfg.env, ctx.cfg.listen, ctx.cfg.forwarders, ctx.cfg.ha.host) == ("prod", "loopback", (), HA_AT)
    return ctx, button


async def report_code(c, headers):
    """A report with a body that is no JSON, posted with `headers`: its status and its refusal's code, `malformed`
    once H0 to H2 have passed (C7.4)."""
    reply = await c.post("/v1/ha/report", data=b"\xff not json", headers=headers)
    return reply.status, (await reply.json())["error"]["code"]


@pytest.mark.parametrize("chain", PASSES)
def test_behind_heras_nginx_alone_h2_passes_where_the_last_entry_is_home_assistants_address(tmp_path, chain):
    ctx, button = one_proxy(tmp_path)
    by = {SECRET_HEADER: HA_SECRET, FORWARDED: chain}
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await report_code(c, by) == (400, "malformed")            # past H2, at the report's own body
            assert (await tap(c, button, headers=by)).status == 202
    run(go())
    assert [record["verdict"] for record in ha_answers(ctx)] == ["accepted"]
    assert ctx.unforwarded is False and ctx.switches.breaker()["tripped"] is False


@pytest.mark.parametrize("chain", REFUSED)
def test_behind_heras_nginx_alone_h2_refuses_every_other_last_entry_whatever_stands_before_it(tmp_path, chain):
    ctx, button = one_proxy(tmp_path)
    by = {SECRET_HEADER: HA_SECRET, FORWARDED: chain}
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await report_code(c, by) == (403, "ha_source")
            assert await code_of(tap(c, button, headers=by)) == (403, "ha_source", False)
            assert meta_get(ctx.db, "ha_refused") is not None                # `ha-refused` raised, one strike (C7.4)
            reply = await tap(c, button, headers={**by, FORWARDED: HA_AT})   # the control: the same call, from its host
            assert reply.status == 202
    run(go())
    assert [record["verdict"] for record in ha_answers(ctx)] == ["ha_source", "accepted"] and ctx.unforwarded is False


def test_behind_heras_nginx_alone_a_production_call_with_no_forwarded_address_reaches_no_check_of_the_intake(tmp_path):
    # hera's nginx writes the header on every request it hands on, so a call without it did not come through it: the
    # caps answer `not_found` before H1 (`api.app._ha_served`), with no strike and with nothing of the proxy's turned.
    ctx, button = one_proxy(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for secret in ("wrong", "wrong", "wrong", HA_SECRET):            # three would trip it; a right one too
                assert await code_of(tap(c, button, headers={SECRET_HEADER: secret})) == (404, "not_found", None)
                assert await report_code(c, {SECRET_HEADER: secret}) == (404, "not_found")
            assert untouched(ctx) == (False, None, 0, False, "ok")
            assert set(ctx.addresses._buckets) == {"127.0.0.1"}              # counted by its peer's address
            assert (await tap(c, button, headers={SECRET_HEADER: HA_SECRET, FORWARDED: HA_AT})).status == 202
    run(go())


def test_in_the_loopback_mode_the_intake_is_served_on_the_one_listener_and_404_only_with_no_configuration(tmp_path,
                                                                                                         caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    async def go(ctx, secret=HA_SECRET):
        async with client_for(build_app(ctx)) as c:
            reply = await c.post("/v1/ha/answer", data=b"\xff not json", headers={SECRET_HEADER: secret})
            return reply.status, (await reply.json())["error"]["code"]
    ctx, _ = ha_ctx(tmp_path / "ha")                 # development, reached directly: the peer is 127.0.0.1, its ha_host
    as_loopback(ctx)
    assert run(go(ctx)) == (400, "malformed")                                # its checks begin
    assert run(go(ctx, "wrong")) == (401, "ha_secret")
    refused = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
    assert [e["listener"] for e in refused if e["event"] == "ha.refused"] == ["loopback"]
    assert run(go(as_loopback(make_ctx(tmp_path / "plain")))) == (404, "not_found")


@pytest.mark.parametrize("forwarders,through", SET_UPS)
def test_in_the_loopback_mode_h2_takes_an_ipv6_address_whole_though_the_limit_counts_by_its_64(tmp_path, forwarders,
                                                                                               through):
    # C0.7: the unsigned limit's bucket is an IPv6 client's /64; the address that H2 compares stays the whole one.
    ctx, posts, item, button = intake(tmp_path, host="2001:db8:1:2::9")
    as_loopback(ctx, forwarders=forwarders)
    def by(client):
        return {SECRET_HEADER: HA_SECRET, **through(client)}
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, button, headers=by("2001:db8:1:2::a"))) == (403, "ha_source", False)
            assert (await tap(c, button, headers=by("2001:DB8:1:2:0:0:0:9"))).status == 202
    run(go())
    assert set(ctx.addresses._buckets) == {"2001:db8:1:2::/64"}


# A page in a browser on hera (C7.3's order, CC-82; the whole-branch review's finding on the loopback listener). The
# listener is plain HTTP on 127.0.0.1, so a page open in any browser on hera reaches it with a cross-site simple
# request, which carries no header a page may not set: no `X-Forwarded-For`, and always the browser's own
# `Sec-Fetch-Site`. Home Assistant's calls come through hera's nginx, so always with the first, and never with the
# second.

PAGE = {"Origin": "http://evil.example", "Sec-Fetch-Site": "cross-site"}     # what a browser sends with such a POST


def untouched(ctx):
    """What a refused intake call must leave as it was: the breaker, the `ha-refused` episode, the audit's `ha-answer`
    records, the proxy's state as the context holds it and as health reads it."""
    return (ctx.switches.breaker()["tripped"], meta_get(ctx.db, "ha_refused"), len(ha_answers(ctx)), ctx.unforwarded,
            Health(ctx).snapshot(ctx.clock.now())["proxy"])


def test_in_production_loopback_mode_a_page_in_a_browser_on_hera_reaches_no_check_of_the_intake(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = ha_ctx(tmp_path, "prod", host="192.168.1.9")
    as_loopback(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert untouched(ctx) == (False, None, 0, False, "ok")
            for headers in (PAGE, PAGE, PAGE,                                # the probe: three cross-site POSTs
                            {}, {SECRET_HEADER: "wrong"}, {SECRET_HEADER: HA_SECRET},    # no forwarded address at all
                            {**PAGE, **forwarded("192.168.1.77"), SECRET_HEADER: "wrong"},   # a browser, by nginx
                            {"Sec-Fetch-Site": "none", **forwarded("192.168.1.9"), SECRET_HEADER: HA_SECRET}):
                for path in ("/v1/ha/answer", "/v1/ha/report"):
                    reply = await c.post(path, data=b"\xff not json", headers=headers)
                    body = await reply.json()
                    assert (reply.status, body["error"]["code"]) == (404, "not_found"), (path, headers)
                    assert "notified" not in body
            assert untouched(ctx) == (False, None, 0, False, "ok")           # no strike, and nothing of the proxy's
    run(go())
    log_event("test.listening")                                              # the positive beside the negative
    events = [json.loads(r.getMessage())["event"] for r in caplog.records if r.name == "agent_inbox"]
    events = [event for event in events if event != "api.write_refused"]   # a refused write's own line (CC-145)
    assert events == ["test.listening"]                # neither `ha.refused` nor `proxy.no_forwarded_address`


@pytest.mark.parametrize("forwarders,through", SET_UPS)
@pytest.mark.parametrize("env", ["prod", "dev"])
def test_a_rebinding_page_reaches_no_check_of_the_intake_though_it_writes_the_forwarded_header(tmp_path, caplog, env,
                                                                                               forwarders, through):
    # The fix wave's A4: a page under a plain `http` name that its resolver points at 127.0.0.1 is of one origin
    # with the listener, so its browser sends no `Sec-Fetch-Site` and lets it write `X-Forwarded-For`: neither mark
    # above tells it. Its `Host` does, which is the page's name and never the listener's own authority (C0.7).
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, posts, item, button = intake(tmp_path, env=env, host="192.168.1.9")
    as_loopback(ctx, forwarders=forwarders)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert untouched(ctx) == (False, None, 0, False, "ok")
            for secret in ("wrong", "wrong", "wrong", HA_SECRET):            # three would trip it; a right one too
                headers = {"Host": f"evil.example:{c.port}", SECRET_HEADER: secret, **through("192.168.1.9")}
                assert await code_of(tap(c, button, headers=headers)) == (404, "not_found", None)
                reply = await c.post("/v1/ha/report", data=b"{}", headers=headers)
                assert (reply.status, (await reply.json())["error"]["code"]) == (404, "not_found")
            assert untouched(ctx) == (False, None, 0, False, "ok") and ctx.addresses._buckets == {}
            headers = {"Host": f"localhost:{c.port}", SECRET_HEADER: HA_SECRET, **through("192.168.1.9")}
            assert (await tap(c, button, headers=headers)).status == 202     # the control: the listener's own name
    run(go())
    log_event("test.listening")                                              # the positive beside the negative
    events = [json.loads(r.getMessage())["event"] for r in caplog.records if r.name == "agent_inbox"]
    events = [event for event in events if event != "api.write_refused"]   # a refused write's own line (CC-145)
    assert "ha.refused" not in events and "proxy.no_forwarded_address" not in events and "test.listening" in events


@pytest.mark.parametrize("forwarders,through", SET_UPS)
def test_in_production_loopback_mode_a_forwarded_call_from_home_assistants_address_passes_as_before(
        tmp_path, forwarders, through):
    ctx, posts, item, button = intake(tmp_path, env="prod", host="192.168.1.9")
    as_loopback(ctx, forwarders=forwarders)
    def by(client, secret=HA_SECRET):
        return {SECRET_HEADER: secret, **through(client)}
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, button, headers=by("192.168.1.9", "wrong"))) == (401, "ha_secret", False)
            assert await code_of(tap(c, button, headers=by("192.168.1.77"))) == (403, "ha_source", False)
            assert ctx.switches.breaker()["tripped"] is False                # two strikes, counted as before
            reply = await tap(c, button, headers=by("192.168.1.9"))
            assert reply.status == 202
            assert await code_of(tap(c, button, headers=by("192.168.1.9", "wrong"))) == (401, "ha_secret", False)
            assert ctx.switches.breaker()["cause"] == "ha-refused"           # and the third trips it (C7.7)
    run(go())
    assert ctx.unforwarded is False


def test_development_keeps_the_direct_way_in_to_the_intake_but_for_a_call_a_browser_made(tmp_path):
    ctx, _ = ha_ctx(tmp_path)                        # development, reached directly: the peer is 127.0.0.1, its ha_host
    as_loopback(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for headers in (PAGE, {**PAGE, SECRET_HEADER: "wrong"}, {"Sec-Fetch-Site": "same-origin"}) * 2:
                reply = await c.post("/v1/ha/answer", data=b"\xff not json", headers=headers)
                assert (reply.status, (await reply.json())["error"]["code"]) == (404, "not_found")
            assert (ctx.switches.breaker()["tripped"], meta_get(ctx.db, "ha_refused")) == (False, None)
            reply = await c.post("/v1/ha/answer", data=b"\xff not json", headers={SECRET_HEADER: HA_SECRET})
            assert (reply.status, (await reply.json())["error"]["code"]) == (400, "malformed")   # the fake's way in
            reply = await c.post("/v1/ha/answer", data=b"\xff not json", headers={SECRET_HEADER: "wrong"})
            assert (reply.status, (await reply.json())["error"]["code"]) == (401, "ha_secret")
    run(go())


def test_in_the_addresses_mode_the_intake_asks_nothing_of_a_forwarded_address_or_of_sec_fetch_site(tmp_path):
    ctx, _ = ha_ctx(tmp_path, listen="addresses")
    async def go():
        async with client_for(build_app(ctx)) as c:
            for headers in ({}, PAGE, {**PAGE, FORWARDED: "192.168.1.77"}):  # H1 judges each, as it always did
                reply = await c.post("/v1/ha/answer", data=b"\xff not json", headers=headers)
                body = await reply.json()
                assert (reply.status, body["error"]["code"], body["notified"]) == (401, "ha_secret", False)
            assert ctx.switches.breaker()["cause"] == "ha-refused"           # three strikes, counted as before
            reply = await c.post("/v1/ha/answer", data=b"\xff not json", headers={**PAGE, SECRET_HEADER: HA_SECRET})
            assert (reply.status, (await reply.json())["error"]["code"]) == (400, "malformed")
    run(go())


def test_h1_the_secret(tmp_path):
    ctx, posts, item, button = intake(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            # a wrong secret is one that differs after the parser has stripped the value's surrounding whitespace
            for headers in ({}, {SECRET_HEADER: "wrong"}, {SECRET_HEADER: HA_SECRET + "x"}, {SECRET_HEADER: HA_SECRET[:-1]}):
                reply = await tap(c, button, headers=headers)
                assert (reply.status, (await reply.json())["notified"], (await reply.json())["error"]["code"]) == (
                    401, False, "ha_secret")
            twice = c.post("/v1/ha/answer", data=b"{}", headers=[(SECRET_HEADER, HA_SECRET), (SECRET_HEADER, HA_SECRET)])
            assert await code_of(twice) == (401, "ha_secret", False)        # the right secret, sent twice, is none
    run(go())
    assert ctx.db.execute("SELECT COUNT(*) FROM audit WHERE op = 'ha-answer'").fetchone()[0] == 0   # logged, not audited
    assert get_item(ctx.db, "pipe:ha-refused:1")["ask"] == "Notification answer refused: secret"
    assert ctx.switches.breaker() == {"tripped": True, "since": ts(ctx.clock.now()), "cause": "ha-refused"}
    assert ctx.db.execute("SELECT state FROM ha_nonces WHERE kind = 'read'").fetchone()["state"] == "unused"


def test_a_wrong_secret_is_logged_by_its_code_and_its_listener_alone(tmp_path, caplog):
    ctx, posts, item, button = intake(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, button, headers={SECRET_HEADER: "wrong"})) == (401, "ha_secret", False)
    with caplog.at_level("INFO", logger="agent_inbox"):
        run(go())
    lines = [json.loads(record.getMessage()) for record in caplog.records if '"ha.refused"' in record.getMessage()]
    assert [{key: line[key] for key in line if key != "at"} for line in lines] == [
        {"event": "ha.refused", "code": "ha_secret", "listener": "loopback"}]


def test_a_wrong_secret_from_a_wrong_host_is_the_secrets_refusal_and_is_not_audited(tmp_path):
    # C7.3's order: H1 before H2. A call wrong in both is the secret's, 401, which no record keeps (C7.7).
    ctx, posts, item, button = intake(tmp_path)
    ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, host="192.168.1.20"))
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, button, headers={SECRET_HEADER: "wrong"})) == (401, "ha_secret", False)
            assert ha_answers(ctx) == []                                    # no record: the source was not judged
            assert get_item(ctx.db, "pipe:ha-refused:1")["ask"] == "Notification answer refused: secret"
            assert json.loads(meta_get(ctx.db, "ha_refused"))["word"] == "secret"
            assert await code_of(raw(c, b"\xff not json")) == (403, "ha_source", False)   # the right secret: H2's
    run(go())
    assert [r["verdict"] for r in ha_answers(ctx)] == ["ha_source"]         # and that one is audited


def test_h2_the_source_and_the_body_and_h3_the_user_in_that_order(tmp_path):
    ctx, posts, item, button = intake(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, host="192.168.1.20"))
            assert await code_of(tap(c, button, user_id="stranger")) == (403, "ha_source", False)
            ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, host="127.0.0.1"))
            for bad in ({"v": 2}, {"action": 7}, {"reply_text": 7}, {"action_data": []}, {"source_device_id": 1}):
                assert await code_of(tap(c, button, user_id="stranger", **bad)) == (400, "malformed", False)
            assert await code_of(raw(c, b"[]")) == (400, "malformed", False)
            assert await code_of(raw(c, b"\xff not json")) == (400, "malformed", False)   # bytes that are no JSON
            assert await code_of(raw(c, json.dumps({"v": 1, "action": button}).encode())) == (400, "malformed", False)
            assert await code_of(tap(c, button, action_data=None, user_id="stranger")) == (403, "ha_user", False)
            assert await code_of(tap(c, button, user_id=None)) == (403, "ha_user", False)
    run(go())
    assert get_item(ctx.db, "pipe:ha-refused:1")["ask"] == "Notification answer refused: user"   # the furthest check
    verdicts = ha_answers(ctx)
    assert [v["verdict"] for v in verdicts][:2] == ["ha_source", "malformed"]
    assert verdicts[0] | {"op": 0, "at": 0, "seq": 0} == {"op": 0, "at": 0, "seq": 0, "device_id": "ha", "answer_id": None,
                                                          "iphone": ctx.cfg.ha.iphone, "tag": None, "choice": None,
                                                          "nonce_sha256": None, "ha_user_id": None, "via": None,
                                                          "verdict": "ha_source"}
    assert [v["ha_user_id"] for v in verdicts[-2:]] == ["stranger", None]
    assert len(verdicts) == 11 and ctx.switches.breaker()["tripped"] is False   # one `ha_source`: no trip


def test_the_bodys_shape_takes_one_as_an_integer_and_keeps_no_text_of_a_user_id(tmp_path):
    ctx, posts, item, button = intake(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for bad in ({"v": True}, {"v": "1"}, {"user_id": 7}, {"source_device_name": []}, {"action": None},
                        {"action_data": "tag"}):
                assert await code_of(tap(c, button, **bad)) == (400, "malformed", False)
            assert await code_of(raw(c, json.dumps({**EXAMPLE, "v": 1.0}).encode())) == (400, "malformed", False)
            assert await code_of(tap(c, button, user_id="not John's id")) == (403, "ha_user", False)
            assert await code_of(tap(c, button, user_id="x" * 65)) == (403, "ha_user", False)
    run(go())
    assert [v["ha_user_id"] for v in ha_answers(ctx)[-2:]] == [None, None]   # out of C7.6's form: the record holds no text
    assert "not John" not in "\n".join(ctx.db.iterdump())


def test_three_refusals_for_the_source_trip_the_breaker_and_the_users_never_do(tmp_path):
    ctx, posts, item, button = intake(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for _ in range(5):
                assert await code_of(tap(c, button, user_id="stranger")) == (403, "ha_user", False)
            assert ctx.switches.breaker()["tripped"] is False
            ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, host="192.168.1.20"))
            assert await code_of(tap(c, button)) == (403, "ha_source", False)
            for unread in (b"[]", b"\xff not json"):                        # the source is judged before the body is
                assert await code_of(raw(c, unread)) == (403, "ha_source", False)
    run(go())
    assert ctx.switches.breaker()["cause"] == "ha-refused"
    assert get_item(ctx.db, "pipe:ha-refused:1")["ask"] == "Notification answer refused: user"   # never back to `host`
    assert get_item(ctx.db, "pipe:ha-refused:2") is None                    # one notice for the episode


def test_the_iphone_not_active_refuses_ha_device_after_h3(tmp_path):
    ctx, posts, item, button = intake(tmp_path)
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET state = 'revoked' WHERE device_id = ?", (ctx.cfg.ha.iphone,))
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, button, user_id="stranger")) == (403, "ha_user", False)   # H3 first
            assert await code_of(tap(c, button)) == (403, "ha_device", False)
            assert await code_of(tap(c, "nonsense")) == (403, "ha_device", False)                 # and H4 after it
    run(go())
    last = ha_answers(ctx)[-2]
    assert json.loads(ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-answer' ORDER BY seq DESC").fetchone()["body"])[
        "verdict"] == "ha_device"                                           # a tap from the lost phone is audited
    assert (last["verdict"], last["ha_user_id"], last["tag"], last["via"]) == ("ha_device", "devuser", None, None)
    assert ctx.db.execute("SELECT state FROM ha_nonces WHERE kind = 'read'").fetchone()["state"] == "unused"


def test_h4_the_action_and_its_tag(tmp_path):
    ctx, posts, item, button = intake(tmp_path)
    tag = item["tag"]
    async def go():
        async with client_for(build_app(ctx)) as c:
            for action in ("AINBOX:2805C8D5D9DFCC11:read:" + "A" * 22, f"AINBOX:{tag}:yes:" + "A" * 22, f"AINBOX:{tag}:0:" + "A" * 22,
                           button[:-1], button + ":x", f"AINBOX:{tag}:later:" + "A" * 22, "nonsense"):
                assert await code_of(tap(c, action, action_data=None)) == (400, "ha_action", False)
            assert await code_of(tap(c, button, action_data={"tag": "0" * 16})) == (400, "ha_action", False)
            assert await code_of(tap(c, button, action_data={"tag": 7})) == (400, "ha_action", False)
            assert await code_of(tap(c, f"AINBOX:{'0' * 16}:read:" + "A" * 22)) == (404, "unknown_tag", False)
            # the tag of `action_data` is judged before the tag is looked for: an unknown tag beside a foreign one
            assert await code_of(tap(c, f"AINBOX:{'0' * 16}:read:" + "A" * 22, action_data={"tag": tag})) == (
                400, "ha_action", False)
            assert await code_of(tap(c, f"AINBOX:52594a91128aeb51:read:" + "A" * 22)) == (404, "unknown_tag", False)
            await ctx.notifier.step()
    run(go())
    assert len(posts) == 1                                                  # a refusal before H5 sends nothing
    assert ctx.db.execute("SELECT state FROM ha_nonces WHERE kind = 'read'").fetchone()["state"] == "unused"
    records = ha_answers(ctx)
    assert {(r["verdict"], r["tag"], r["choice"], r["nonce_sha256"], r["via"]) for r in records[:7]} == {
        ("ha_action", None, None, None, None)}                              # an action that did not parse was not read
    assert [r["verdict"] for r in records[7:]] == ["ha_action", "ha_action", "unknown_tag", "ha_action", "unknown_tag"]
    assert (records[-1]["verdict"], records[-1]["tag"], records[-1]["choice"], records[-1]["nonce_sha256"],
            records[-1]["via"], records[-1]["ha_user_id"]) == (
        "unknown_tag", "52594a91128aeb51", "read", nonces.hash_of("A" * 22), "iphone", "devuser")


def test_a_second_delivery_is_refused_in_silence_and_an_expired_one_says_not_sent(tmp_path):
    ctx, posts, item, button = intake(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            first = await tap(c, button)
            body = await first.json()
            assert first.status == 202 and body["status"] == "accepted" and body["notified"] is False
            assert ids.UUID4.fullmatch(body["answer_id"]) and list(body) == ["status", "answer_id", "notified"]
            assert await code_of(tap(c, button)) == (409, "nonce_used", True)
            await ctx.notifier.step()
            assert len(posts) == 1                                          # no line: the first use said what there was
            assert await code_of(tap(c, f"AINBOX:{item['tag']}:read:" + "B" * 22)) == (409, "nonce_invalid", True)
            await ctx.notifier.step()
            assert posts[-1]["body"] == "Not sent" and posts[-1]["buttons"] == [] and posts[-1]["tag"] == item["tag"]
    run(go())
    other, late = card(ctx, posts)
    ctx.clock.t += 86400
    async def expired():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, late)) == (409, "nonce_expired", True)
            await ctx.notifier.step()
            said, again = posts[-2:]                                        # its line, and the item's card behind it
            assert (said["body"], said["buttons"], said["tag"]) == ("Not sent", [], other["tag"])
            assert again["tag"] == other["tag"] and button_of(again, "read") != late
    run(expired())
    assert [r["verdict"] for r in ha_answers(ctx)] == ["accepted", "nonce_used", "nonce_invalid", "nonce_expired"]
    assert get_item(ctx.db, other["id"])["state"] == "open"                 # nothing was marked by the late tap


def test_h6_and_the_voided_nonce_after_it(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    chat = blocking_chat(ctx)
    ha_due(ctx)
    old = posts[-1]                                                         # Later, Reply, Done for now, Open
    with txn(ctx.db):                                                       # the item changed; its nonces not yet voided
        put_item(ctx.db, {**get_item(ctx.db, chat["id"]), "ask": "Which of the three shall I take?"},
                 ctx.clock.now(), ctx.tag_key)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, button_of(old, "done"))) == (409, "item_changed", True)
            # the intake itself queues the card behind the line: the card's other button worked until this line
            assert [(row["what"], row["level"]) for row in ctx.notifier.sender.queued()] == [
                ("replacement", None), ("item", "passive")]
            await ctx.notifier.step()
            line, fresh = posts[1], posts[2]                                # its line, then C7.8's fresh card in its place
            assert (line["body"], line["buttons"], line["tag"]) == ("Not sent: the question changed", [], chat["tag"])
            assert fresh["level"] == "passive" and fresh["body"].startswith("Which of the three")
            assert button_of(fresh, "done") != button_of(old, "done") and len(posts) == 3
            assert await code_of(tap(c, button_of(old, "done"))) == (409, "nonce_used", True)   # the same tap: silence
            await ctx.notifier.step()
            assert len(posts) == 3
            # the old card's other button, never tapped: its nonce went void when the item changed, and its tap now
            # arrives after the fresh card. Its line takes that card's place, and the item's card follows the line
            assert await code_of(tap(c, button_of(old, "reply"), reply_text="the second")) == (409, "nonce_invalid", True)
            await ctx.notifier.step()
            said, again = posts[3], posts[4]
            assert (said["body"], said["buttons"], said["tag"], said["level"]) == ("Not sent", [], chat["tag"], "passive")
            assert (again["tag"], again["level"], again["body"]) == (chat["tag"], "passive", fresh["body"])
            assert [b["kind"] for b in again["buttons"]] == ["later", "reply", "done", "open"]
            assert button_of(again, "done") not in (button_of(old, "done"), button_of(fresh, "done"))
            # every nonce of the two cards before it is spent or void; its own two stand
            assert sorted((r["kind"], r["state"]) for r in ctx.db.execute(
                "SELECT kind, state FROM ha_nonces WHERE tag = ? AND state != 'void'", (chat["tag"],))) == [
                ("done", "unused"), ("done", "used"), ("reply", "unused")]
            await ctx.notifier.step(); ctx.clock.t += 3600; await ctx.notifier.step()
            assert len(posts) == 5                                          # once: nothing follows the card
    run(go())
    assert ctx.switches.breaker()["tripped"] is False                       # H6 counts nothing toward the breaker
    left = get_item(ctx.db, chat["id"])
    assert (left["state"], left["stream"]) == ("open", "blocking")          # nothing was closed, and nothing typed
    assert ctx.db.execute("SELECT COUNT(*) FROM answers").fetchone()[0] == 0
    assert [r["verdict"] for r in ha_answers(ctx)] == ["item_changed", "nonce_used", "nonce_invalid"]


def test_h6_on_a_card_of_one_button_ends_on_the_fresh_card_and_nothing_after(tmp_path):
    # The case the test above had before the fix wave: the tap spends the card's only nonce, so no card "works" when
    # the line is queued, and the fresh card is the changed item's own, at the step (C7.8).
    ctx, posts, item, button = intake(tmp_path)
    with txn(ctx.db):                                                       # the item changed; its nonces not yet voided
        put_item(ctx.db, {**get_item(ctx.db, item["id"]), "ask": "Reconciliation: 3 pages reached Discord but not the app"},
                 ctx.clock.now(), ctx.tag_key)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, button)) == (409, "item_changed", True)
            assert [row["what"] for row in ctx.notifier.sender.queued()] == ["replacement"]   # the line alone
            await ctx.notifier.step()
            line, fresh = posts[1], posts[2]                                # its line, then C7.8's fresh card in its place
            assert (line["body"], line["buttons"], line["tag"]) == ("Not sent: the question changed", [], item["tag"])
            assert fresh["level"] == "passive" and fresh["body"].startswith("Reconciliation: 3 pages")
            assert fresh["buttons"][0]["kind"] == "read" and fresh["buttons"][0]["id"] != button
            assert await code_of(tap(c, button)) == (409, "nonce_used", True)
            await ctx.notifier.step(); ctx.clock.t += 3600; await ctx.notifier.step()
            assert len(posts) == 3                                          # three posts, and nothing after
            assert get_item(ctx.db, item["id"])["state"] == "open"          # nothing was marked by the stale tap
            assert (await tap(c, button_of(fresh, "read"))).status == 202   # and the fresh card's button is taken
    run(go())
    assert ctx.switches.breaker()["tripped"] is False                       # H6 counts nothing toward the breaker
    assert [r["verdict"] for r in ha_answers(ctx)] == ["item_changed", "nonce_used", "accepted"]


def test_the_card_that_follows_a_stale_taps_line_has_buttons_that_work(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    chat = blocking_chat(ctx)
    ha_due(ctx)
    old = posts[-1]
    with txn(ctx.db):
        put_item(ctx.db, {**get_item(ctx.db, chat["id"]), "ask": "Which of the three shall I take?"},
                 ctx.clock.now(), ctx.tag_key)
    ha_step(ctx)                                                            # the step first: the fresh card stands
    assert len(posts) == 2 and posts[1]["body"].startswith("Which of the three")
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, button_of(old, "done"))) == (409, "nonce_invalid", True)   # a void nonce
            await ctx.notifier.step()
            assert [(p["body"], p["level"], len(p["buttons"])) for p in posts[2:]] == [
                ("Not sent", "passive", 0), (posts[1]["body"], "passive", 4)]   # the line, then the item's own card
            assert sorted(r["kind"] for r in ctx.db.execute(                # its own two nonces, and no other
                "SELECT kind FROM ha_nonces WHERE tag = ? AND state = 'unused'", (chat["tag"],))) == ["done", "reply"]
            reply = await tap(c, button_of(posts[3], "done"))               # and its button is taken
            assert reply.status == 202
            await ctx.notifier.step(); ctx.clock.t += 30; await ctx.notifier.step()
            assert len(posts) == 4                                          # closed by its own card: nothing more
    run(go())
    closed = get_item(ctx.db, chat["id"])
    assert (closed["state"], closed["stream"]) == ("done_for_now", None)
    assert [r["verdict"] for r in ha_answers(ctx)] == ["nonce_invalid", "accepted"]


# Round R of the fix wave, R3 (the coordinator's ruling): `nonce_expired` joins the refusals whose line is followed by
# the item's card. A card that has stood for a day has every nonce past its day, and without the card again a tap of
# it would leave the phone on `Not sent` with no button, for an item that still waits.

def test_a_tap_whose_nonce_has_passed_its_day_gets_the_line_and_then_the_items_card_with_buttons_that_work(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    chat = blocking_chat(ctx)
    ha_due(ctx)
    old = posts[-1]
    ctx.clock.t += 86400                                                    # the card stands; its nonces' day is over
    ha_step(ctx)
    assert len(posts) == 1                                                  # which by itself sends nothing
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, button_of(old, "done"))) == (409, "nonce_expired", True)
            await ctx.notifier.step()
            assert [(p["body"], p["level"], len(p["buttons"])) for p in posts[1:]] == [
                ("Not sent", "passive", 0), (old["body"], "passive", 4)]    # the line, then the item's own card
            assert posts[2]["tag"] == chat["tag"] and button_of(posts[2], "done") != button_of(old, "done")
            assert await code_of(tap(c, button_of(old, "reply"), reply_text="x")) == (409, "nonce_invalid", True)
            await ctx.notifier.step()                                       # the old card's other button is void now,
            assert [len(p["buttons"]) for p in posts[3:]] == [0, 4]         # and its tap ends on the card as well
            reply = await tap(c, button_of(posts[4], "done"))               # whose button is taken
            assert reply.status == 202
            await ctx.notifier.step(); ctx.clock.t += 30; await ctx.notifier.step()
            assert len(posts) == 5                                          # closed by its own card: nothing more
    run(go())
    closed = get_item(ctx.db, chat["id"])
    assert (closed["state"], closed["stream"]) == ("done_for_now", None)
    assert [r["verdict"] for r in ha_answers(ctx)] == ["nonce_expired", "nonce_invalid", "accepted"]


def test_mark_read_and_done_for_now_from_a_notification(tmp_path):
    ctx, posts, item, button = intake(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            reply = await tap(c, button, source_device_id="dev-watch")
            assert reply.status == 202
            answer_id = (await reply.json())["answer_id"]
            marked = get_item(ctx.db, item["id"])
            assert (marked["state"], marked["reason"]["text"]) == ("marked_read", "Marked read")
            row = ctx.db.execute("SELECT * FROM answers WHERE device_id = 'ha' AND answer_id = ?", (answer_id,)).fetchone()
            assert (row["op"], row["target"], row["hold_id"], row["signature"]) == ("read", item["id"], None, None)
            assert ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0
            record = json.loads(ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-answer'").fetchone()["body"])
            assert (record["verdict"], record["via"], record["choice"], record["tag"], record["ha_user_id"],
                    record["nonce_sha256"], record["answer_id"], record["device_id"], record["iphone"]) == (
                "accepted", "watch", "read", item["tag"], "devuser", nonces.hash_of(button[-22:]), answer_id, "ha",
                ctx.cfg.ha.iphone)
            assert (row["state"], json.loads(row["receipt"])["state"], json.loads(row["payload"])) == (
                "applied", "applied", {"via": "watch", "nonce_sha256": nonces.hash_of(button[-22:]),
                                       "ha_user_id": "devuser", "lined": "none"})
            assert {r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces")} == {"used"}
            await ctx.notifier.step(); ctx.clock.t += 30; await ctx.notifier.step()
            assert len(posts) == 1                                          # closed by its own notification: nothing more
            assert button[-22:] not in "\n".join(ctx.db.iterdump())
    run(go())


def test_the_via_is_the_watch_only_by_the_configured_id(tmp_path):
    ctx, posts, item, button = intake(tmp_path, watch_id="")                # no Watch is told apart
    other, second = card(ctx, posts)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await tap(c, button, source_device_id="")).status == 202
            assert (await tap(c, second, source_device_id=None)).status == 202
    run(go())
    assert [(r["verdict"], r["via"]) for r in ha_answers(ctx)] == [("accepted", "iphone")] * 2


def test_done_for_now_closes_a_blocking_chat(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    chat = blocking_chat(ctx)
    ha_due(ctx)
    done = button_of(posts[-1], "done")
    async def go():
        async with client_for(build_app(ctx)) as c:
            reply = await tap(c, done)
            assert reply.status == 202
            return (await reply.json())["answer_id"]
    answer_id = run(go())
    closed = get_item(ctx.db, chat["id"])
    assert (closed["state"], closed["stream"], closed["reason"]["text"]) == ("done_for_now", None, "Done for now 14:20")
    row = ctx.db.execute("SELECT * FROM answers WHERE device_id = 'ha' AND answer_id = ?", (answer_id,)).fetchone()
    assert (row["op"], row["target"], row["state"], row["hold_id"], row["signature"]) == (
        "done", chat["id"], "applied", None, None)
    assert json.loads(row["payload"])["lined"] == "none"
    assert ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0
    assert {r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces WHERE kind != 'done'")} == {"void"}
    assert [(r["verdict"], r["choice"], r["answer_id"]) for r in ha_answers(ctx)] == [("accepted", "done", answer_id)]
    ha_step(ctx); ha_step(ctx, 30)
    assert len(posts) == 1                                                  # closed by its own card: nothing more


def test_a_done_for_a_chat_out_of_the_stream_names_the_winner_in_its_line(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    chat = blocking_chat(ctx)
    ha_due(ctx)
    done = button_of(posts[-1], "done")
    with txn(ctx.db):                                                       # closed meanwhile, its nonces not yet voided
        put_item(ctx.db, close(get_item(ctx.db, chat["id"]), "done_for_now", "done_for_now", ctx.clock.now(),
                               ctx.cfg.tz), ctx.clock.now(), ctx.tag_key)
    async def go():
        async with client_for(build_app(ctx)) as c:
            reply = await tap(c, done)
            body = await reply.json()
            assert (reply.status, body["error"]["code"], body["notified"]) == (409, "already_answered", True)
            assert body["winner"]["by"] == "unknown"
            await ctx.notifier.step()
    run(go())
    assert posts[1]["body"] == "Not sent: already answered at the terminal" and posts[1]["buttons"] == []
    assert ctx.db.execute("SELECT COUNT(*) FROM answers").fetchone()[0] == 0


def test_a_kind_with_no_checks_registered_is_not_answerable_and_says_not_sent(tmp_path, monkeypatch):
    ctx, posts, item, button = intake(tmp_path)
    monkeypatch.delitem(KINDS, "read")
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, button)) == (422, "not_answerable", True)
            await ctx.notifier.step()
    run(go())
    assert posts[-1]["body"] == "Not sent" and get_item(ctx.db, item["id"])["state"] == "open"


def test_a_fault_after_h5_is_recorded_and_answered_500_with_no_line_of_the_gateways(tmp_path, monkeypatch):
    ctx, posts, item, button = intake(tmp_path)
    async def faulty(ctx, item, nonce, given):
        raise RuntimeError("a fault of the gateway's own")
    monkeypatch.setitem(KINDS, "read", faulty)
    async def go():
        async with client_for(build_app(ctx)) as c:
            reply = await tap(c, button)
            body = await reply.json()
            assert (reply.status, body["error"]["code"]) == (500, "internal") and "notified" not in body
            await ctx.notifier.step()
    run(go())
    assert len(posts) == 1                                                  # the automation says hera did not answer
    assert [(r["verdict"], r["tag"], r["answer_id"]) for r in ha_answers(ctx)] == [("internal", item["tag"], None)]
    assert ctx.db.execute("SELECT state FROM ha_nonces WHERE kind = 'read'").fetchone()["state"] == "used"


def test_writes_paused_is_503_with_its_line(tmp_path):
    ctx, posts, item, button = intake(tmp_path)
    ctx.cfg.kill_switch_path.write_text("")
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, button)) == (503, "writes_disabled", True)
            await ctx.notifier.step()
            assert posts[-1]["body"] == "Not sent: answers paused on hera"
    run(go())
    assert get_item(ctx.db, item["id"])["state"] == "open"


def test_done_for_now_under_the_kill_switch_is_503_with_its_line_and_closes_nothing(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    chat = blocking_chat(ctx)
    ha_due(ctx)
    done = button_of(posts[-1], "done")
    ctx.cfg.kill_switch_path.write_text("")
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, done)) == (503, "writes_disabled", True)
            await ctx.notifier.step()
    run(go())
    assert (posts[-1]["tag"], posts[-1]["body"], posts[-1]["buttons"]) == (
        chat["tag"], "Not sent: answers paused on hera", [])
    left = get_item(ctx.db, chat["id"])
    assert (left["state"], left["stream"]) == ("open", "blocking")          # John's switch holds: nothing was closed
    assert ctx.db.execute("SELECT COUNT(*) FROM answers").fetchone()[0] == 0
    assert [r["verdict"] for r in ha_answers(ctx)] == ["writes_disabled"]


def test_the_line_of_each_refusal_from_h5_on_is_c7_3s():
    winner = {"by": "pane", "device_id": None, "via": None, "choice": "2", "at": "2026-11-07T22:20:10.000Z"}
    assert refusal_line(GatewayError("nonce_used", extra={"notified": True})) is None
    assert refusal_line(GatewayError("item_changed")) == ("changed", {})
    assert refusal_line(GatewayError("already_answered", {"winner": winner})) == ("resolved", {"winner": winner})
    assert refusal_line(GatewayError("already_answered")) == ("not_sent", {})
    for code in ("writes_disabled", "breaker_tripped", "router_drift"):
        assert refusal_line(GatewayError(code, path="router")) == ("paused", {})
    for code in ("nonce_invalid", "nonce_expired", "risky_needs_unlock", "empty_text", "needs_pane", "not_answerable",
                 "device_rate", "target_paused", "host_unreachable", "use_done", "not_found"):
        assert refusal_line(GatewayError(code)) == ("not_sent", {})


def test_the_caps_refusals_carry_notified_false(tmp_path):
    ctx, posts, item, button = intake(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            big = await c.post("/v1/ha/answer", data=b"x" * (64 * 1024 + 1), headers={SECRET_HEADER: HA_SECRET})
            assert (big.status, (await big.json())["notified"]) == (413, False)
            async def chunked():
                yield b"x" * (64 * 1024)
                yield b"x"
            unstated = await c.post("/v1/ha/answer", data=chunked(), headers={SECRET_HEADER: HA_SECRET})
            assert (unstated.status, (await unstated.json())["notified"]) == (413, False)
            report = await c.post("/v1/ha/report", data=b"x" * (64 * 1024 + 1), headers={SECRET_HEADER: HA_SECRET})
            assert report.status == 413 and "notified" not in await report.json()   # a report's refusal carries none
            ctx.addresses = AddressLimiter(per_minute=20, burst=1)
            assert (await tap(c, "nonsense")).status == 400
            assert await code_of(tap(c, button)) == (429, "rate_limited", False)
    run(go())
    assert ctx.db.execute("SELECT state FROM ha_nonces WHERE kind = 'read'").fetchone()["state"] == "unused"
    plain = make_ctx(tmp_path / "plain")
    async def unconfigured():
        async with client_for(build_app(plain)) as c:
            big = await c.post("/v1/ha/answer", data=b"x" * (64 * 1024 + 1), headers={SECRET_HEADER: HA_SECRET})
            assert big.status == 413 and "notified" not in await big.json()  # with no configuration there is no intake
    run(unconfigured())


def test_a_get_and_an_unknown_ha_path_are_not_found_unsigned(tmp_path):
    ctx, posts, item, button = intake(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for reply in (await c.get("/v1/ha/answer"), await c.post("/v1/ha/nothing", data=b"{}")):
                body = await reply.json()
                assert (reply.status, body["error"]["code"]) == (404, "not_found") and "notified" not in body
            assert (await c.post("/v1/breaker/reset", data=b"{}")).status == 401   # every other call is still signed
    run(go())


# The `ha-refused` episode (C7.4; rulings-2c.md, 6 and 15).

def test_the_refused_word_moves_only_forward_and_a_wrong_one_is_refused(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    now = ctx.clock.now()
    ctx.notifier.refused("host", now)
    assert get_item(ctx.db, "pipe:ha-refused:1")["ask"] == "Notification answer refused: host"
    ctx.notifier.refused("secret", now + 5)
    assert get_item(ctx.db, "pipe:ha-refused:1")["ask"] == "Notification answer refused: host"
    assert json.loads(meta_get(ctx.db, "ha_refused")) == {"at": now + 5, "word": "host"}
    ctx.notifier.refused("user", now + 6); ctx.notifier.refused("host", now + 7)
    assert get_item(ctx.db, "pipe:ha-refused:1")["ask"] == "Notification answer refused: user"
    with pytest.raises(ValueError):
        ctx.notifier.refused("nonce", now + 8)
    assert json.loads(meta_get(ctx.db, "ha_refused")) == {"at": now + 7, "word": "user"}


@pytest.mark.parametrize("active", [True, False])
def test_the_episode_ends_a_day_after_its_last_refusal_and_its_notice_stays(tmp_path, active):
    ctx, posts = ha_ctx(tmp_path)
    if not active:                                                          # a refusal comes while the iPhone is revoked too
        with txn(ctx.db):
            ctx.db.execute("UPDATE devices SET state = 'revoked' WHERE device_id = ?", (ctx.cfg.ha.iphone,))
    start = ctx.clock.now()
    ctx.notifier.refused("secret", start)
    ha_step(ctx, 3600)
    ctx.notifier.refused("host", ctx.clock.now())                           # the day runs from the latest refusal
    ha_step(ctx, 86399)
    assert "ha-refused" in Notices(ctx).open_checks() and meta_get(ctx.db, "ha_refused") is not None
    ha_step(ctx, 1)
    notice = get_item(ctx.db, "pipe:ha-refused:1")
    assert "ha-refused" not in Notices(ctx).open_checks() and meta_get(ctx.db, "ha_refused") is None
    assert (notice["state"], notice["stream"] is not None, notice["ask"]) == (
        "open", True, "Notification answer refused: host")                  # settled, not cleared: John reads it
    ha_step(ctx, 86400)
    assert get_item(ctx.db, "pipe:ha-refused:2") is None                    # nothing is settled twice
    ctx.notifier.refused("secret", ctx.clock.now())                         # the next refusal is a new episode
    assert get_item(ctx.db, "pipe:ha-refused:2")["ask"] == "Notification answer refused: secret"
    assert get_item(ctx.db, "pipe:ha-refused:1")["ask"] == "Notification answer refused: host"
