"""Web push and Home Assistant side by side, through the gateway's own app (the design's sections 10 and 11): a paired
browser subscribes over the signed calls with a subscription of the fleet's fake push service, and every notification
is read where it lands, Home Assistant's as its body and the browser's as the payload the fake opened."""
import json
import logging

from agent_inbox.api.app import build_app
from agent_inbox.devfleet import fakepush
from agent_inbox.pairing import revoke_device
from agent_inbox.store import get_item, notification
from tests.helpers import client_for, enrol_web, poll, push_ctx, pushes, run, signed
from tests.test_policy import leave


def test_a_browser_is_pushed_what_the_phone_is_sent_until_it_is_revoked(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, posts, _ = push_ctx(tmp_path, ha=True, browsers=0)
    mac = enrol_web(ctx, 1, "Mac Chrome")
    first, second = fakepush.new_subscription(ctx.cfg), fakepush.new_subscription(ctx.cfg)

    def call(c, method, path, body=None, query=""):
        raw = b"" if body is None else json.dumps(body).encode()
        return signed(c, method, path, keyid=mac + ".sig", scalar=1, created=int(ctx.clock.now()), body=raw,
                      query=query)

    async def step(dt=0):
        ctx.clock.t += dt
        await ctx.notifier.step()

    async def go():
        async with client_for(build_app(ctx)) as c:
            state = (await (await call(c, "PUT", "/v1/push/subscription", first)).json())["subscription"]
            assert (state["host"], state["state"]) == ("127.0.0.1", "ok")
            item = poll(ctx)
            await step(); await step(20)
            link = posts[0]["url"]
            assert link == ctx.cfg.origin + "/item/" + item["tag"]
            assert pushes(ctx)[0][1]["path"] == "/item/" + item["tag"]
            found = await (await call(c, "GET", "/v1/items", query="tag=" + link.rpartition("/")[2])).json()
            assert found["item"]["id"] == item["id"]        # the link's tag is one the page can resolve
            assert notification(ctx.db, item["tag"])["result"] == "sent"
            leave(ctx, item["id"])                          # answered at the terminal: a close that went well
            await step(); await step(5)
            assert [post["op"] for post in posts[1:]] == ["clear"] and len(pushes(ctx)) == 1   # no line, by either
            assert (await call(c, "POST", "/v1/push/test", {})).status == 202
            await step()
            assert pushes(ctx)[1][1]["kind"] == "test" and pushes(ctx)[1][1]["stale"] == [item["tag"]]   # its card goes
            fakepush.answer_with(ctx.cfg, 410)              # the browser's subscription is gone
            other = poll(ctx, item_id="qna:aaaaaaaaaaaa")
            await step(); await step(20)
            assert posts[-1]["tag"] == other["tag"] and len(pushes(ctx)) == 2
            assert (await (await call(c, "GET", "/v1/push")).json())["subscription"]["state"] == "expired"
            fakepush.answer_with(ctx.cfg, 201)
            state = (await (await call(c, "PUT", "/v1/push/subscription", second)).json())["subscription"]
            assert state["state"] == "ok"                   # the page subscribed again at its next open
            third = poll(ctx, item_id="qna:bbbbbbbbbbbb")
            await step(); await step(20)
            assert pushes(ctx)[-1][1]["tag"] == third["tag"]
            assert get_item(ctx.db, third["id"])["notified"]["result"] == "sent"
            revoke_device(ctx.db, mac, ctx.clock.now(), ha_iphone=ctx.cfg.ha.iphone)
            r = await call(c, "GET", "/v1/push")
            assert (r.status, (await r.json())["error"]["code"]) == (403, "device_revoked")
            assert ctx.db.execute("SELECT COUNT(*) FROM push_subscriptions").fetchone()[0] == 0
            assert ctx.notifier.on() and not ctx.notifier.push_on()                        # the phone's path goes on
    run(go())
    logged = "".join(r.getMessage() for r in caplog.records if r.name == "agent_inbox")
    assert "push.subscribed" in logged and "push.expired" in logged
    for sub in (first, second):
        assert sub["endpoint"].rpartition("/")[2] not in logged and sub["auth"] not in logged
