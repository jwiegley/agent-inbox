"""The development fleet's fake Home Assistant (design §18; C4.6, C7.2 to C7.4; rulings-2c.md, 8 and 9): the two
files it keeps, its webhook, which takes what the package's script takes and reports the rest, its record and the
phone that is read from it, and its tap and its report, which post what the package's own answer automation and
`rest_command`s render, so that a key renamed in the package's YAML fails here (M15 of the notifier's whole-branch
review).

Each test stands on a development configuration of its own under `tmp_path` (`make_ctx(tmp_path, "dev").cfg`), which
reads nothing of production and takes no commit from the live conductor. The fake is served through `client_for` on
127.0.0.1, and what it posts goes to a stand-in of the test's own (`Gateway`) or to the gateway's own app
(`build_app`); where no `post` is given, to a stand-in that presents the test's own development certificate on a
port the test's configuration names, or for a configuration in `loopback` mode to one in plain HTTP on such a port,
never the development gateway's 7444. Nothing here binds 7445 either: `serve` is run on a free port that the test
finds, given to it or, in the tests that were written before it took one, set as the module's `PORT`."""
import ast
import asyncio
import dataclasses
import functools
import hashlib
import json
import os
import re
import shutil
import socket
import stat
import sys
from contextlib import suppress
from dataclasses import replace
from pathlib import Path
from urllib.parse import urlsplit

import aiohttp
import pytest
from aiohttp import web
from aiohttp.test_utils import TestServer

from agent_inbox.api.app import build_app
from agent_inbox.cli import main
from agent_inbox.clock import is_timestamp
from agent_inbox.config import load_config, load_webhook, parse_webhook
from agent_inbox.devfleet import fakeha, hapackage
from agent_inbox.devfleet.fleet import FleetError
from agent_inbox.health import Notices
from agent_inbox.notify import webhook
from agent_inbox.notify.compose import encode
from agent_inbox.store import get_item, notification
from agent_inbox.tlsid import ensure_tls, server_context
from tests.helpers import CTX_NOW, WEB_ORIGIN, client_for, contract_blocks, ha_ctx, ha_due, make_ctx, run, until

# C12's test secret, H1's, whose SHA-256 is `helpers.HA_SECRET_SHA256`: never used for anything but tests.
HA_SECRET = "dGVzdC1zZWNyZXQtbm90LWZvci1hbnktcmVhbC11c2U"
EXAMPLE = json.loads(contract_blocks("7.2")[0])  # C7.2's notify, the routine poll, read where it stands
ANSWER_KEYS = list(json.loads(contract_blocks("7.3")[0]))  # C7.3's body: the seven keys, in the automation's order
TAG = EXAMPLE["tag"]
ONE = EXAMPLE["buttons"][0]["id"]  # the id of the example's button 1
AT = "2026-11-07T22:20:10.000Z"
ACCEPTED = {"status": "accepted", "answer_id": "x", "notified": False}
RATE_LIMIT = "Rate limit exceeded sending notification to Dev iPhone"  # the companion app's line (C7.4)
HA_TESTS = Path(__file__).resolve().parents[2] / "homeassistant" / "tests" / "test_ha_package.py"
JSON = {"Content-Type": "application/json"}  # the header of the gateway's own post (C7.2): no body is read without


def dev(tmp_path):
    """A development configuration over `tmp_path`, with a store and nothing of the fleet, whose `origin` is
    production's: the fake reads a body's link by its configuration's origin (`fakeha.link_re`), and these tests post
    C7.2's example, whose links are production's."""
    return replace(make_ctx(tmp_path, "dev").cfg, origin=WEB_ORIGIN)


def native_dev(tmp_path):
    """`dev`, in the `addresses` mode: the fake then posts over TLS, by the development certificate."""
    return replace(make_ctx(tmp_path, "dev", listen="addresses").cfg, origin=WEB_ORIGIN)


def button(kind, name=None, title=None, **over):
    """A button of C7.2's seven keys: `kind`, the id that carries `name` (the kind's own name by default), `title`."""
    made = {"kind": kind, "id": f"AINBOX:{TAG}:{name or kind}:{(name or kind).ljust(22, 'x')}",
            "title": title or kind, "auth": False, "destructive": False, "placeholder": None, "uri": None}
    return {**made, **over}


LATER = button("later", title="Later")
OPEN = button("open", title="Open", id=None, uri=EXAMPLE["url"])
RISKY = {**EXAMPLE, "title": "YES/NO ! · ingest-worker-2 · andoria-08",   # C7.2's row of a risky yes/no
         "buttons": [LATER, button("answer", "2", "2 No", auth=True, destructive=True),
                     button("answer", "1", "1 Yes", auth=True, destructive=True), OPEN]}
CHAT = {**EXAMPLE, "title": "CHAT · ares-pipeline · hera",                # and its row of a chat
        "buttons": [LATER, button("reply", title="Reply", auth=True), button("done", title="Done for now"), OPEN]}
REPLACED = {**EXAMPLE, "level": "passive", "body": "Answered at the terminal: 2 · 14:21", "buttons": []}
CLEAR = {"v": 1, "op": "clear", "tag": TAG}


def show(cfg, body):
    """`body` recorded as the fake's webhook records a body that the script takes; the package's template must take
    it, so that no test stands on a card the fake itself would refuse."""
    assert hapackage.problems(body) == []
    fakeha.record(cfg, {"at": AT, "call": body, "problems": []})


def last(cfg):
    """The newest line of the fake's record, without its time, which must be C0.3's."""
    entry = dict(fakeha.calls(cfg)[-1])
    assert is_timestamp(entry.pop("at"))
    return entry


def answer_body(action, **over):
    """C7.3's body for a tap of `action` on the fleet's iPhone, with `over` applied."""
    return {"v": 1, "action": action, "reply_text": None, "action_data": {"tag": TAG}, "user_id": "devuser",
            "source_device_id": "dev-iphone", "source_device_name": "Dev iPhone", **over}


class Gateway:
    """A stand-in for the gateway's two calls of Home Assistant's: it keeps what is posted to it, each as the path,
    the secret headers, the content type and the body as sent, and answers every call with `status` and `body`."""

    def __init__(self, status=202, body=ACCEPTED):
        self.status, self.body, self.posted = status, body, []

    def app(self):
        async def take(request):
            self.posted.append((request.path, request.headers.getall("X-Agent-Inbox-Secret", []),
                                request.content_type, await request.read()))
            if isinstance(self.body, str):
                return web.Response(text=self.body, status=self.status)
            return web.json_response(self.body, status=self.status)
        app = web.Application()
        app.router.add_post("/v1/ha/answer", take)
        app.router.add_post("/v1/ha/report", take)
        return app

    def answers(self):
        """Each body posted, read as JSON."""
        return [json.loads(posted[3]) for posted in self.posted]


def test_a_fleet_reset_forgets_the_phone_and_keeps_the_two_files(tmp_path):
    cfg = dev(tmp_path)
    secret, address = fakeha.prepare(cfg)
    fakeha.record(cfg, {"at": "2026-11-07T22:20:10.000Z", "call": json.loads(contract_blocks("7.2")[0]), "problems": []})
    assert len(fakeha.calls(cfg)) == 1 and list(fakeha.standing(cfg)) == ["2805c8d5d9dfcc11"]
    shutil.rmtree(cfg.state_dir / "fleet")       # what `dev-fleet reset` removes (cli.dev_fleet_reset); no fleet is started here
    assert fakeha.calls(cfg) == [] and fakeha.standing(cfg) == {}
    assert fakeha.prepare(cfg) == (secret, address)                         # the state directory's own two files stay


def test_prepare_makes_the_two_files_once_and_prints_the_six_lines(tmp_path):
    cfg = dev(tmp_path)
    secret, address = fakeha.prepare(cfg)
    assert (secret, address) == fakeha.prepare(cfg) and len(secret) == 43
    assert re.fullmatch(r"http://127\.0\.0\.1:7445/api/webhook/[A-Za-z0-9_-]{32,}", address)
    assert stat.S_IMODE((cfg.state_dir / "ha-secret").stat().st_mode) == 0o600 == stat.S_IMODE(
        (cfg.state_dir / "ha-webhook-url").stat().st_mode)
    assert fakeha.toml_lines(cfg) == ['ha_host = "127.0.0.1"', f'ha_secret_sha256 = "{hashlib.sha256(secret.encode()).hexdigest()}"',
                                      'ha_user_id = "devuser"', 'ha_watch_id = "dev-watch"', "ha_webhook_http = true",
                                      'ha_iphone = "<the paired iPhone\'s device id>"']
    assert (fakeha.PORT, fakeha.USER, fakeha.WATCH, fakeha.IPHONE) == (7445, "devuser", "dev-watch", "dev-iphone")
    assert re.fullmatch(r"[A-Za-z0-9_-]{43}", secret)                       # 32 random bytes in base64url (C7.3)


def test_a_file_that_is_there_is_kept_and_read_and_the_gateway_reads_the_address_as_the_fake_wrote_it(tmp_path):
    cfg = dev(tmp_path)
    (cfg.state_dir / "ha-secret").write_text(HA_SECRET)                     # as a test writes it, with no line end
    (cfg.state_dir / "ha-secret").chmod(0o600)
    secret, address = fakeha.prepare(cfg)
    assert secret == HA_SECRET and (cfg.state_dir / "ha-secret").read_text() == HA_SECRET
    lines = "\n".join(fakeha.toml_lines(cfg)[:5]) + '\nha_iphone = "0123456789ab"\n'
    (cfg.state_dir / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "10.6.0.1"\n' + lines)
    served = load_config("dev", state_dir=tmp_path)                         # the five lines are a whole configuration,
    assert served.ha.secret_sha256 == hashlib.sha256(HA_SECRET.encode()).hexdigest()
    hook = load_webhook(served)                                             # and the address is one the gateway takes
    assert (hook.scheme, hook.host, hook.port, hook.path) == ("http", "127.0.0.1", 7445, urlsplit(address).path)
    (cfg.state_dir / "ha-webhook-url").write_text("not an address\n")
    with pytest.raises(FleetError, match="ha-webhook-url"):                 # one that is out of form is not served
        fakeha.app(cfg, report=None)


def test_the_webhook_takes_what_the_script_takes_records_it_and_reports_the_rest(tmp_path):
    cfg = dev(tmp_path)
    reports = []
    path = urlsplit(fakeha.prepare(cfg)[1]).path
    refused = {**EXAMPLE, "title": "a\tb"}

    async def go():
        async with client_for(fakeha.app(cfg, report=reports.append)) as c:
            post = functools.partial(c.post, path, headers=JSON)
            taken = await post(data=encode(EXAMPLE))
            assert (taken.status, await taken.read()) == (200, b"")
            assert fakeha.calls(cfg) == [{"at": fakeha.calls(cfg)[0]["at"], "call": EXAMPLE, "problems": []}]
            assert is_timestamp(fakeha.calls(cfg)[0]["at"]) and reports == []
            assert fakeha.standing(cfg) == {TAG: EXAMPLE}
            assert (await post(data=encode(refused))).status == 200         # 200 whatever the result, as the webhook's
            assert last(cfg) == {"call": refused, "problems": ["title"]} and len(fakeha.calls(cfg)) == 2
            assert reports == [{"v": 1, "kind": "invalid_call", "detail": "refused: title", "tag": "2805c8d5d9dfcc11"}]
            assert fakeha.standing(cfg) == {TAG: EXAMPLE}                   # the refused body takes no card's place,
            shutil.rmtree(cfg.state_dir / "fleet")
            assert (await post(data=encode(refused))).status == 200
            assert fakeha.standing(cfg) == {}                               # and alone, nothing stands
            nothing = {"v": 1, "kind": "invalid_call", "detail": "refused: call", "tag": None}
            for n, data in enumerate((b"[1, 2]", b'"2805c8d5d9dfcc11"', b"\xff not json", b"")):
                assert (await post(data=data)).status == 200                # a body that is no JSON object
                assert last(cfg) == {"call": None, "problems": ["call"]} and len(fakeha.calls(cfg)) == n + 2
                assert reports[2:] == [nothing] * (n + 1)
            assert (await c.get(path)).status == 405                        # POST only
            other = await c.post("/api/webhook/" + "x" * 43, data=encode(EXAMPLE))
            assert other.status == 200 and len(fakeha.calls(cfg)) == 5 and len(reports) == 6   # another id: unrecorded
            assert (await c.post("/api/webhook", data=encode(EXAMPLE))).status == 404
            assert (await post(data=encode({**EXAMPLE, "tag": "XYZ", "level": "loud"}))).status == 200
            assert last(cfg)["problems"] == ["tag", "level", "action_data", "button 1", "button 2", "button 3"]
            assert reports[-1] == {"v": 1, "kind": "invalid_call", "tag": None,   # a tag out of form is reported null
                                   "detail": "refused: tag, level, action_data, button 1, button 2, button 3"}
            # Home Assistant's webhook hands the script `trigger.json` only for a request whose Content-Type holds
            # `json`: C7.2's own example under any other type, or under none, is no call, as it would be there.
            for headers in ({"Content-Type": "text/plain"}, {"Content-Type": "application/x-www-form-urlencoded"}, {}):
                assert (await c.post(path, data=encode(EXAMPLE), headers=headers)).status == 200
                assert last(cfg) == {"call": None, "problems": ["call"]} and reports[-1] == nothing, headers
            assert fakeha.standing(cfg) == {} and len(fakeha.calls(cfg)) == 9
            assert (await c.post(path, data=encode(EXAMPLE), headers={"Content-Type": "text/json"})).status == 200
            assert fakeha.standing(cfg) == {TAG: EXAMPLE}                   # any type that holds `json` is read
    run(go())
    assert stat.S_IMODE((cfg.state_dir / "fleet" / "ha" / "calls.jsonl").stat().st_mode) == 0o600   # it holds nonces
    assert stat.S_IMODE((cfg.state_dir / "fleet" / "ha").stat().st_mode) == 0o700


def test_the_webhooks_report_may_be_a_coroutine_whose_work_is_done_before_the_answer(tmp_path):
    cfg = dev(tmp_path)
    path = urlsplit(fakeha.prepare(cfg)[1]).path
    awaited = []

    async def report(body):
        await asyncio.sleep(0)
        awaited.append(body)

    async def go():
        async with client_for(fakeha.app(cfg, report=report)) as c:
            assert (await c.post(path, data=encode({**EXAMPLE, "extra": 1}), headers=JSON)).status == 200
            assert awaited == [{"v": 1, "kind": "invalid_call", "detail": "refused: keys", "tag": TAG}]
    run(go())


def test_the_phone_is_read_from_the_record(tmp_path):
    cfg = dev(tmp_path)
    assert fakeha.standing(cfg) == {} and fakeha.calls(cfg) == []
    show(cfg, EXAMPLE)
    assert fakeha.standing(cfg) == {TAG: EXAMPLE}                           # a notify stands under its tag
    other = {**EXAMPLE, "tag": "0123456789abcdef", "action_data": {"tag": "0123456789abcdef"}, "buttons": [],
             "url": WEB_ORIGIN + "/stream"}
    show(cfg, other)
    show(cfg, RISKY)
    assert fakeha.standing(cfg) == {TAG: RISKY, other["tag"]: other}        # a newer notify under the tag replaces it
    show(cfg, CLEAR)
    assert fakeha.standing(cfg) == {other["tag"]: other}                    # a clear removes it, and no other tag's
    show(cfg, CLEAR)                                                        # a clear of nothing is nothing
    fakeha.record(cfg, {"at": AT, "call": {**RISKY, "body": ""}, "problems": ["body"]})
    assert fakeha.standing(cfg) == {other["tag"]: other}                    # a body with problems shows nothing
    show(cfg, RISKY)
    assert run(fakeha.tap(cfg, TAG, "open")) == (0, None, None)
    assert last(cfg) == {"tap": {"tag": TAG, "button": "open", "action": None, "watch": False}, "status": 0,
                         "response": None, "fallback": None}
    assert fakeha.standing(cfg)[TAG] == RISKY                               # a tap of Open leaves it
    assert run(fakeha.tap(cfg, TAG, "later")) == (0, None, None)
    assert last(cfg)["tap"] == {"tag": TAG, "button": "later", "action": LATER["id"], "watch": False}
    assert list(fakeha.standing(cfg)) == [other["tag"]]                     # a tap of any other button removes it
    show(cfg, RISKY)
    show(cfg, REPLACED)
    assert fakeha.standing(cfg)[TAG] == REPLACED                            # a replacement stands, with none to tap
    for name in ("1", "later", "open", "reply"):
        with pytest.raises(FleetError, match=f"no button {name} "):
            run(fakeha.tap(cfg, TAG, name))
    with pytest.raises(FleetError, match="nothing stands under 2805c8d5d9dfcc10"):
        run(fakeha.tap(cfg, "2805c8d5d9dfcc10", "1"))
    fakeha.record(cfg, {"at": AT, "report": {"kind": "notify_failed", "detail": ""}, "status": 200,
                        "response": {"ok": True}})
    assert fakeha.standing(cfg) == {other["tag"]: other, TAG: REPLACED}     # a report changes nothing on the phone


def test_a_tap_posts_what_the_answer_automation_would(tmp_path):
    cfg = dev(tmp_path)
    secret, _ = fakeha.prepare(cfg)
    gateway = Gateway()

    async def go():
        async with client_for(gateway.app()) as c:
            tap = functools.partial(fakeha.tap, cfg, TAG, post=c.post)
            show(cfg, EXAMPLE)
            assert await tap("1") == (202, ACCEPTED, None)
            path, secrets, content_type, sent = gateway.posted[0]
            assert (path, secrets, content_type) == ("/v1/ha/answer", [secret], "application/json")
            assert json.loads(sent) == answer_body(ONE) and list(json.loads(sent)) == ANSWER_KEYS   # exactly the seven
            assert last(cfg) == {"tap": {"tag": TAG, "button": "1", "action": ONE, "watch": False}, "status": 202,
                                 "response": ACCEPTED, "fallback": None}
            assert fakeha.standing(cfg) == {}                               # the card went with its button
            with pytest.raises(FleetError, match="nothing stands under 2805c8d5d9dfcc11"):
                await tap("1")
            show(cfg, EXAMPLE)
            assert await tap("2", watch=True) == (202, ACCEPTED, None)      # --watch: the Watch's id and name
            assert gateway.answers()[-1] == answer_body(EXAMPLE["buttons"][1]["id"], source_device_id="dev-watch",
                                                        source_device_name="Dev Watch")
            assert last(cfg)["tap"] == {"tag": TAG, "button": "2", "action": EXAMPLE["buttons"][1]["id"], "watch": True}
            show(cfg, RISKY)
            assert await tap("later") == (0, None, None) and len(gateway.posted) == 2   # later posts nothing,
            show(cfg, RISKY)
            assert await tap("open") == (0, None, None) and len(gateway.posted) == 2    # and neither does open
            before = fakeha.calls(cfg)
            with pytest.raises(FleetError, match="^needs unlock$"):         # iOS asks for the unlock first
                await tap("1")
            assert len(gateway.posted) == 2 and fakeha.calls(cfg) == before and fakeha.standing(cfg)[TAG] == RISKY
            assert await tap("1", unlocked=True) == (202, ACCEPTED, None)   # the second step of a risky answer
            assert gateway.answers()[-1] == answer_body(RISKY["buttons"][2]["id"])
            show(cfg, EXAMPLE)
            assert await tap("1", user=None) == (202, ACCEPTED, None)       # --no-user: an event no user's device fired
            assert gateway.answers()[-1] == answer_body(ONE, user_id=None)
            assert list(gateway.answers()[-1]) == ANSWER_KEYS
            show(cfg, EXAMPLE)
            await tap("1", user="someone", secret="another secret")         # --user and --secret, for H3 and H1
            assert gateway.answers()[-1] == answer_body(ONE, user_id="someone")
            assert gateway.posted[-1][1] == ["another secret"]
            show(cfg, CHAT)
            for text in ("Take the second.", "1.50", "None", " 42 ", "né\n★"):   # a reply stays the text it was
                await tap("reply", text=text, unlocked=True, stale=True)
                assert gateway.answers()[-1] == answer_body(CHAT["buttons"][1]["id"], reply_text=text)
            show(cfg, EXAMPLE)
            show(cfg, REPLACED)                                             # a body since replaced:
            with pytest.raises(FleetError, match="no button 1 "):
                await tap("1")
            posted = len(gateway.posted)
            assert await tap("1", stale=True) == (202, ACCEPTED, None)      # --stale taps the button it carried
            assert gateway.answers()[-1] == answer_body(ONE) and len(gateway.posted) == posted + 1
            assert fakeha.standing(cfg)[TAG] == REPLACED                    # which is no button of what stands
            show(cfg, CLEAR)
            assert await tap("done", stale=True) == (202, ACCEPTED, None)   # the newest body that carried it,
            assert gateway.answers()[-1] == answer_body(CHAT["buttons"][2]["id"])
            show(cfg, RISKY)
            show(cfg, CLEAR)                                                # which for button 1 is now the risky card
            assert await tap("1", stale=True, unlocked=True) == (202, ACCEPTED, None)
            assert gateway.answers()[-1] == answer_body(RISKY["buttons"][2]["id"])
            with pytest.raises(FleetError, match="no recorded body under 2805c8d5d9dfcc11 carried the button 7"):
                await tap("7", stale=True)
            forged = "AINBOX:2805c8d5d9dfcc11:1:forged"                     # --action: the identifier as it stands
            assert await tap("1", action=forged) == (202, ACCEPTED, None)
            assert gateway.answers()[-1] == answer_body(forged)
            assert last(cfg)["tap"] == {"tag": TAG, "button": "1", "action": forged, "watch": False}
            unknown = "f" * 16                                              # and under a tag where nothing stands
            await fakeha.tap(cfg, unknown, "1", action=f"AINBOX:{unknown}:1:{'n' * 22}", post=c.post)
            assert gateway.answers()[-1] == answer_body(f"AINBOX:{unknown}:1:{'n' * 22}", action_data={"tag": unknown})
    run(go())


@pytest.mark.parametrize("status, body, fallback", [
    (202, {"status": "accepted", "answer_id": "x", "notified": False}, None),
    (409, {"error": {"code": "nonce_used"}, "notified": True}, None),
    (503, {"error": {"code": "writes_disabled"}, "notified": True}, None),
    (403, {"error": {"code": "ha_user"}, "notified": False}, "Not sent: hera refused the answer"),
    (404, {"error": {"code": "not_found"}}, "Not sent: hera refused the answer"),
    (500, {"error": {"code": "internal"}}, "Not sent: hera did not answer"),
    (None, None, "Not sent: hera did not answer")])
def test_the_tap_applies_the_automations_rule_to_the_response(tmp_path, status, body, fallback):
    cfg = dev(tmp_path)
    fakeha.prepare(cfg)
    gateway = Gateway(status, body)

    async def unanswered(path, **sent):
        raise aiohttp.ClientConnectionError("no route to the gateway")

    async def go():
        async with client_for(gateway.app()) as c:
            show(cfg, EXAMPLE)
            return await fakeha.tap(cfg, TAG, "1", post=unanswered if status is None else c.post)
    assert run(go()) == (status, body, fallback)
    assert len(gateway.posted) == (0 if status is None else 1)
    assert last(cfg) == {"tap": {"tag": TAG, "button": "1", "action": ONE, "watch": False}, "status": status,
                         "response": body, "fallback": fallback}
    if fallback is None:
        assert fakeha.standing(cfg) == {}                                   # the card went, and nothing took its place
    else:                                                                   # the automation's own line, under the tag
        assert fakeha.standing(cfg) == {TAG: {"op": "notify", "tag": TAG, "title": "", "body": fallback,
                                              "level": "passive", "buttons": []}}
        with pytest.raises(FleetError, match="no button 1 "):
            run(fakeha.tap(cfg, TAG, "1"))


@pytest.mark.parametrize("status, body, fallback", [
    (502, "Bad Gateway", "Not sent: hera did not answer"),                  # a body that is no JSON is no `notified`
    (400, "[1, 2]", "Not sent: hera refused the answer"),
    (503, {"notified": "true"}, "Not sent: hera did not answer"),           # and neither is one that is not `true`
    (429, {"notified": 1}, "Not sent: hera refused the answer"),
    # `rest_command` gives a mapping only for a response whose content type is `application/json`: the gateway's own
    # refusal served as text is no `notified`, whatever it says
    (503, '{"error": {"code": "writes_disabled"}, "notified": true}', "Not sent: hera did not answer"),
    (200, {"ok": True}, None),
    (302, "moved", None)])
def test_the_rule_reads_notified_as_the_automation_does(tmp_path, status, body, fallback):
    cfg = dev(tmp_path)
    fakeha.prepare(cfg)
    gateway = Gateway(status, body)

    async def go():
        async with client_for(gateway.app()) as c:
            show(cfg, EXAMPLE)
            return await fakeha.tap(cfg, TAG, "1", post=functools.partial(c.post, allow_redirects=False))
    assert run(go()) == (status, body if isinstance(body, dict) else None, fallback)
    assert last(cfg)["fallback"] == fallback


def test_a_report_posts_what_the_package_would_and_is_recorded(tmp_path):
    cfg = dev(tmp_path)
    secret, _ = fakeha.prepare(cfg)
    gateway = Gateway(200, {"ok": True})

    async def unanswered(path, **sent):
        raise aiohttp.ClientConnectionError("no route to the gateway")

    async def go():
        async with client_for(gateway.app()) as c:
            assert await fakeha.report(cfg, "rate_limited", RATE_LIMIT, post=c.post) == 200
            path, secrets, content_type, sent = gateway.posted[0]
            assert (path, secrets, content_type) == ("/v1/ha/report", [secret], "application/json")
            assert json.loads(sent) == {"v": 1, "kind": "rate_limited", "detail": RATE_LIMIT, "tag": None}
            assert list(json.loads(sent)) == ["v", "kind", "detail", "tag"]
            assert last(cfg) == {"report": {"kind": "rate_limited", "detail": RATE_LIMIT}, "status": 200,
                                 "response": {"ok": True}}
            assert await fakeha.report(cfg, "notify_failed", post=c.post) == 200   # the detail empty without one
            assert gateway.answers()[-1] == {"v": 1, "kind": "notify_failed", "detail": "", "tag": None}
            await fakeha.report(cfg, "invalid_call", "x" * 400, post=c.post)       # cut to 300, as the payload cuts it
            assert gateway.answers()[-1]["detail"] == "x" * 300
            gateway.status, gateway.body = 401, {"error": {"code": "ha_secret"}}
            assert await fakeha.report(cfg, "notify_failed", post=c.post) == 401
            assert last(cfg)["status"] == 401
            assert await fakeha.report(cfg, "notify_failed", post=unanswered) == 0
            assert last(cfg) == {"report": {"kind": "notify_failed", "detail": ""}, "status": None, "response": None}
            with pytest.raises(FleetError, match="rate_limited, notify_failed or invalid_call"):
                await fakeha.report(cfg, "other", post=c.post)
    run(go())
    assert fakeha.standing(cfg) == {}


def test_the_packages_answer_and_its_reports_are_taken_by_the_gateways_own_intake(tmp_path):
    # M15: the bodies are the package's own, rendered from its YAML, and the app that takes them is the gateway's.
    ctx, posts = ha_ctx(tmp_path)
    cfg = ctx.cfg
    (cfg.state_dir / "ha-secret").write_text(HA_SECRET)                     # the secret whose hash `ha_ctx` configured
    path = urlsplit(fakeha.prepare(cfg)[1]).path
    item = Notices(ctx).once("reconcile", ctx.clock.now(), n=2)
    ha_due(ctx)
    tag = item["tag"]
    reported = []

    async def go():
        async with client_for(build_app(ctx)) as gateway:
            async def report(body):
                reply = await gateway.post("/v1/ha/report", data=encode(body),
                                           headers={"X-Agent-Inbox-Secret": HA_SECRET})
                reported.append((reply.status, await reply.json()))
            async with client_for(fakeha.app(cfg, report=report)) as ha:
                assert (await ha.post(path, data=encode(posts[-1]), headers=JSON)).status == 200   # the gateway's card
                assert fakeha.standing(cfg) == {tag: posts[-1]} and reported == []
                assert (await ha.post(path, data=encode({**posts[-1], "level": "loud"}), headers=JSON)).status == 200
                assert reported == [(200, {"ok": True})]                    # the script's own report of a refused call
                assert notification(ctx.db, tag)["result"] == "failed"      # with the tag as the gateway reads it
                status, response, fallback = await fakeha.tap(cfg, tag, "read", post=gateway.post)
                assert (status, response["status"], response["notified"], fallback) == (202, "accepted", False, None)
                again = await fakeha.tap(cfg, tag, "read", stale=True, post=gateway.post)
                assert (again[0], again[1]["error"]["code"], again[1]["notified"], again[2]) == (
                    409, "nonce_used", True, None)
                refused = await fakeha.tap(cfg, tag, "read", stale=True, user=None, post=gateway.post)
                assert (refused[0], refused[1]["error"]["code"], refused[2]) == (
                    403, "ha_user", "Not sent: hera refused the answer")
                assert await fakeha.report(cfg, "rate_limited", RATE_LIMIT, post=gateway.post) == 200
                assert await fakeha.report(cfg, "notify_failed", post=gateway.post) == 200
    run(go())
    assert get_item(ctx.db, item["id"])["state"] == "marked_read"           # Mark read, from the card
    kinds = [json.loads(row["body"])["kind"] for row in ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-report' "
                                                                       "ORDER BY seq")]
    assert kinds == ["invalid_call", "rate_limited", "notify_failed"]
    assert "ha-limit" in Notices(ctx).open_checks()                         # and each report read by its kind:
    assert ctx.notifier.health(ctx.clock.now())["state"] == "down"          # the rate limit's, and the failed notify's


def test_the_fake_reads_home_assistant_as_the_packages_own_tests_do():
    # M15: `hapackage`'s three filter stand-ins, and its typing of a rendered value, are copies of the package's own
    # tests'; the two files are held together here, token for token.
    def read(path):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        filters = {node.targets[0].slice.value: ast.dump(node.value) for node in ast.walk(tree)
                   if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Subscript)
                   and isinstance(node.targets[0].value, ast.Attribute) and node.targets[0].value.attr == "filters"}
        typed = next(node for node in ast.walk(tree) if isinstance(node, ast.FunctionDef) and node.name == "ha_typed")
        assert isinstance(typed.body[0].value.value, str)                   # its docstring, which may differ
        numeric = next(ast.dump(node.value) for node in ast.walk(tree) if isinstance(node, ast.Assign)
                       and isinstance(node.targets[0], ast.Name) and node.targets[0].id == "_IS_NUMERIC")
        return filters, [ast.dump(statement) for statement in typed.body[1:]], numeric
    ours, theirs = read(Path(hapackage.__file__)), read(HA_TESTS)
    assert sorted(ours[0]) == ["from_json", "regex_match", "to_json"] and ours == theirs
    for text, value in (("42", 42), ("1.50", 1.5), ("None", None), (" [1, 'a'] ", [1, "a"]), ("'a'", "'a'"),
                        ("0x10", "0x10"), ("{'tag': '2805'}", {"tag": "2805"}), ("null", "null"), ("True", True)):
        assert hapackage.ha_typed(text) == value and type(hapackage.ha_typed(text)) is type(value)


def test_the_packages_payloads_are_rendered_as_home_assistant_hands_them_over(tmp_path, monkeypatch):
    event = {"action": ONE, "action_data": {"tag": TAG}, "sourceDeviceID": "dev-iphone", "sourceDeviceName": "42"}
    assert json.loads(hapackage.answer_payload(event, "devuser")) == answer_body(ONE, source_device_name="42")
    bare = json.loads(hapackage.answer_payload({"action": ONE}, None))      # an event with nothing but its action
    assert bare == {"v": 1, "action": ONE, "reply_text": None, "action_data": None, "user_id": None,
                    "source_device_id": None, "source_device_name": None} and list(bare) == ANSWER_KEYS
    assert hapackage.answer_payload(event, "né") == json.dumps(answer_body(ONE, user_id="né", source_device_name="42"),
                                                               ensure_ascii=False, separators=(",", ":"))
    assert json.loads(hapackage.report_payload("notify_failed", "42")) == {   # a detail that looks typed stays text
        "v": 1, "kind": "notify_failed", "detail": "42", "tag": None}
    for rendered, handed in ((" 42 ", "42"), ("  timed out \n", "timed out"), ("[1,2]", "[1, 2]"), ("None", "None")):
        assert json.loads(hapackage.report_payload("notify_failed", rendered))["detail"] == handed   # typed, then text
    assert hapackage.refusal_payload(EXAMPLE) is None                       # a body the script takes: no report
    assert json.loads(hapackage.refusal_payload({**EXAMPLE, "body": ""})) == {
        "v": 1, "kind": "invalid_call", "detail": "refused: body", "tag": TAG}
    assert json.loads(hapackage.refusal_payload(None))["tag"] is None
    assert hapackage.problems({**EXAMPLE, "v": 1.0}) == ["v"] and hapackage.problems({**EXAMPLE, "v": True}) == ["v"]
    assert hapackage.problems({**EXAMPLE, "body": float("nan")}) == ["call"]   # what Home Assistant cannot type
    monkeypatch.setattr(hapackage, "PACKAGE", tmp_path / "agent_inbox.yaml")
    for render in (lambda: hapackage.answer_payload(event, "devuser"), lambda: hapackage.report_payload("x", ""),
                   lambda: hapackage.refusal_payload(None)):
        with pytest.raises(hapackage.Unavailable, match="no package file at .*agent_inbox.yaml"):
            render()


def test_the_packages_literal_is_the_production_link_and_the_fake_supplies_every_other_origins(tmp_path):
    literal = r"^https://inbox\.hera\.lan/(?:item/[0-9a-f]{16}|stream)\Z"
    assert f"link_re: '{literal}'" in hapackage.PACKAGE.read_text(encoding="utf-8")
    assert hapackage.link_re_for(WEB_ORIGIN) == literal
    assert hapackage.link_re_for(None) == hapackage.NATIVE_LINK_RE == r"^agentinbox://(?:item/[0-9a-f]{16}|stream)\Z"
    assert hapackage.link_re_for("http://127.0.0.1:7444") == r"^http://127\.0\.0\.1:7444/(?:item/[0-9a-f]{16}|stream)\Z"

    def taken(url, **kw):
        return hapackage.problems({**EXAMPLE, "url": url, "buttons": [{**EXAMPLE["buttons"][-1], "uri": url}]}, **kw)

    assert taken(WEB_ORIGIN + "/item/2805c8d5d9dfcc11") == [] and taken(WEB_ORIGIN + "/stream") == []
    for url in ("http://inbox.hera.lan/stream", "https://inbox.hera.lan.example.com/stream",
                "https://inboxxhera.lan/stream", "https://inbox-dev.hera.lan/stream", "agentinbox://stream",
                "https://inbox.vulcan.lan/stream",                          # production's origin until 2026-11-18
                "https://inbox.hera.lan/stream\n", "https://inbox.hera.lan/item/2805c8d5d9dfcc11?x=1",
                "https://john@inbox.hera.lan/stream", "https://inbox.hera.lan:8443/stream",
                "https://INBOX.hera.lan/stream"):
        assert taken(url) == ["url", "button 1"], url
    dev = hapackage.link_re_for("http://127.0.0.1:7444")
    assert taken("http://127.0.0.1:7444/stream", link_re=dev) == []
    assert taken(WEB_ORIGIN + "/stream", link_re=dev) == ["url", "button 1"]
    assert taken("agentinbox://stream", link_re=hapackage.NATIVE_LINK_RE) == []
    assert json.loads(hapackage.refusal_payload({**EXAMPLE, "url": "agentinbox://stream"}))["detail"] == "refused: url"
    assert hapackage.refusal_payload({**EXAMPLE, "url": "agentinbox://stream",
                                      "buttons": EXAMPLE["buttons"][:3]}, hapackage.NATIVE_LINK_RE) is None


def test_the_served_fake_reads_a_link_by_its_own_configurations_origin(tmp_path):
    native = make_ctx(tmp_path / "native", "dev", listen="addresses").cfg   # no origin: the native app's links
    staged = replace(make_ctx(tmp_path / "staged", "dev").cfg, origin="http://127.0.0.1:7444")
    assert fakeha.link_re(native) == hapackage.NATIVE_LINK_RE
    assert fakeha.link_re(staged) == hapackage.link_re_for("http://127.0.0.1:7444")

    def linked(base):
        url = base + "/item/" + TAG
        return {**EXAMPLE, "url": url, "buttons": [*EXAMPLE["buttons"][:3], {**EXAMPLE["buttons"][3], "uri": url}]}

    async def go(cfg, base):
        reports = []
        async with client_for(fakeha.app(cfg, report=reports.append)) as c:
            path = urlsplit(fakeha.prepare(cfg)[1]).path
            assert (await c.post(path, data=encode(linked(base)), headers=JSON)).status == 200
        return fakeha.calls(cfg)[-1]["problems"], [report["detail"] for report in reports]

    assert run(go(native, "agentinbox:/")) == ([], [])
    assert run(go(native, WEB_ORIGIN)) == (["url", "button 4"], ["refused: url, button 4"])
    assert run(go(staged, "http://127.0.0.1:7444")) == ([], [])
    assert run(go(staged, WEB_ORIGIN)) == (["url", "button 4"], ["refused: url, button 4"])


def test_a_key_renamed_in_the_packages_yaml_changes_what_the_fake_posts(tmp_path, monkeypatch):
    # M15's point: what the tap and the report post is read from the package file, so a change there shows here.
    cfg = dev(tmp_path)
    fakeha.prepare(cfg)
    text = hapackage.PACKAGE.read_text(encoding="utf-8")
    assert text.count('"user_id": user_id') == 1 and text.count('"detail": (detail') == 1
    changed = tmp_path / "agent_inbox.yaml"
    changed.write_text(text.replace('"user_id": user_id', '"user": user_id').replace('"detail": (detail',
                                                                                     '"details": (detail'))
    monkeypatch.setattr(hapackage, "PACKAGE", changed)
    gateway = Gateway()

    async def go():
        async with client_for(gateway.app()) as c:
            show(cfg, EXAMPLE)
            await fakeha.tap(cfg, TAG, "1", post=c.post)
            await fakeha.report(cfg, "notify_failed", post=c.post)
    run(go())
    assert "user_id" not in gateway.answers()[0] and gateway.answers()[0]["user"] == "devuser"
    assert list(gateway.answers()[1]) == ["v", "kind", "details", "tag"]


def free_port():
    """A port of 127.0.0.1 that nothing held a moment ago."""
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


async def tls_gateway(cfg, gateway, tls_dir=None):
    """`gateway` served on a free port of 127.0.0.1 with the development certificate of `cfg`'s state directory, or
    of `tls_dir`; the server, to be closed, and `cfg` with that port for its own."""
    paths = ensure_tls(tls_dir or cfg.tls_dir, (cfg.lan, cfg.wg), CTX_NOW)
    server = TestServer(gateway.app(), host="127.0.0.1")
    await server.start_server(ssl=server_context(paths))
    return server, replace(cfg, port=server.port)


def test_with_no_post_given_a_tap_and_a_report_reach_the_gateway_through_its_own_certificate(tmp_path, capsys):
    cfg = native_dev(tmp_path)
    secret, _ = fakeha.prepare(cfg)
    with pytest.raises(FleetError, match="ca.pem"):                         # no certificate yet: no gateway has started
        run(fakeha.tap(cfg, "f" * 16, "1", action="AINBOX:x"))
    gateway, stranger = Gateway(), Gateway()
    command = ["--env", "dev", "--state-dir", str(tmp_path), "dev-fleet", "tap"]

    async def go():
        server, served = await tls_gateway(cfg, gateway)
        other, _ = await tls_gateway(cfg, stranger, tmp_path / "another-tls")   # a leaf of another CA's
        try:
            show(cfg, EXAMPLE)
            assert await fakeha.tap(served, TAG, "1") == (202, ACCEPTED, None)
            assert gateway.posted[0][:3] == ("/v1/ha/answer", [secret], "application/json")
            assert gateway.answers()[0] == answer_body(ONE)
            gateway.status, gateway.body = 200, {"ok": True}
            assert await fakeha.report(served, "notify_failed") == 200
            assert gateway.posted[1][:2] == ("/v1/ha/report", [secret])
            show(cfg, EXAMPLE)                                              # a certificate that `ca.pem` did not sign
            assert await fakeha.tap(replace(cfg, port=other.port), TAG, "1") == (
                None, None, "Not sent: hera did not answer")
            assert stranger.posted == [] and await fakeha.report(replace(cfg, port=other.port), "notify_failed") == 0
            # and the command, on a gateway.toml that names the stand-in's port
            (tmp_path / "gateway.toml").write_text(f'lan = "127.0.0.1"\nwg = "10.6.0.1"\nport = {server.port}\n')
            gateway.status, gateway.body = 202, ACCEPTED
            show(cfg, EXAMPLE)
            capsys.readouterr()
            assert await asyncio.to_thread(main, [*command, TAG, "3", "--watch"]) == 0
            assert json.loads(capsys.readouterr().out) == {"status": 202, "response": ACCEPTED, "fallback": None}
            assert gateway.answers()[-1] == answer_body(EXAMPLE["buttons"][2]["id"], source_device_id="dev-watch",
                                                        source_device_name="Dev Watch")
            gateway.status, gateway.body = 403, {"error": {"code": "ha_user"}, "notified": False}
            assert await asyncio.to_thread(main, [*command, TAG, "3", "--stale", "--no-user", "--secret", "s"]) == 1
            assert json.loads(capsys.readouterr().out) == {"status": 403, "response": gateway.body,
                                                           "fallback": "Not sent: hera refused the answer"}
            assert gateway.answers()[-1]["user_id"] is None and gateway.posted[-1][1] == ["s"]
            assert await asyncio.to_thread(main, [*command, TAG, "1", "--user", "u", "--action", "AINBOX:forged",
                                                  "--text", "words"]) == 1
            assert gateway.answers()[-1] == answer_body("AINBOX:forged", user_id="u", reply_text="words")
            capsys.readouterr()
            assert await asyncio.to_thread(main, [*command, "--report", "notify_failed"]) == 1   # a 403 is no 200
            assert json.loads(capsys.readouterr().out) == {"status": 403}
            gateway.status, gateway.body = 200, {"ok": True}
            assert await asyncio.to_thread(main, [*command, "--report", "rate_limited", "--detail", RATE_LIMIT]) == 0
            assert json.loads(capsys.readouterr().out) == {"status": 200}
            assert gateway.answers()[-1] == {"v": 1, "kind": "rate_limited", "detail": RATE_LIMIT, "tag": None}
        finally:
            await server.close()
            await other.close()
    run(go())


def test_in_the_loopback_mode_the_fake_posts_plain_http_to_the_loopback_listener(tmp_path):
    cfg = dev(tmp_path)
    fakeha.prepare(cfg)
    gateway = Gateway(200, {})
    async def go():
        async with TestServer(gateway.app()) as served:                      # plain HTTP on 127.0.0.1, a free port
            loop = dataclasses.replace(cfg, listen="loopback", port=served.port)
            return await fakeha.report(loop, "notify_failed")
    assert run(go()) == 200
    assert [posted[0] for posted in gateway.posted] == ["/v1/ha/report"] and not cfg.tls_dir.exists()


def test_serving_answers_on_the_fakes_port_and_reports_to_the_gateway_once_it_has_a_certificate(tmp_path, monkeypatch):
    cfg = replace(native_dev(tmp_path), port=free_port())                   # never the development gateway's 7444
    monkeypatch.setattr(fakeha, "PORT", free_port())                        # nor 7445, which a running fleet may hold
    secret, address = fakeha.prepare(cfg)
    assert address.startswith(f"http://127.0.0.1:{fakeha.PORT}/api/webhook/")
    gateway = Gateway(200, {"ok": True})
    refused = encode({**EXAMPLE, "group": "Health"})

    async def go():
        serving = asyncio.create_task(fakeha.serve(cfg))
        server = None
        try:
            async with aiohttp.ClientSession() as session:
                for _ in range(6000):                                       # until it listens: a positive wait
                    assert not serving.done(), serving.exception()
                    with suppress(aiohttp.ClientConnectionError):
                        async with session.post(address, data=refused, headers=JSON) as reply:
                            assert reply.status == 200                      # no certificate yet, so no gateway: the
                            break                                           # report is let go, as the script lets it
                    await asyncio.sleep(0.01)
                assert not cfg.tls_dir.exists() and gateway.posted == []
                server = TestServer(gateway.app(), host="127.0.0.1", port=cfg.port)
                await server.start_server(ssl=server_context(ensure_tls(cfg.tls_dir, (cfg.lan, cfg.wg), CTX_NOW)))
                for data in (encode(EXAMPLE), refused):
                    async with session.post(address, data=data, headers=JSON) as reply:
                        assert reply.status == 200
        finally:
            serving.cancel()
            with suppress(asyncio.CancelledError):
                await serving
            if server is not None:
                await server.close()
    run(go())
    assert [entry["problems"] for entry in fakeha.calls(cfg)] == [["group"], [], ["group"]]
    assert [(posted[0], posted[1]) for posted in gateway.posted] == [("/v1/ha/report", [secret])]
    assert gateway.answers() == [{"v": 1, "kind": "invalid_call", "detail": "refused: group", "tag": TAG}]
    with socket.socket() as again:                                          # and its port is free once it has stopped
        again.bind(("127.0.0.1", fakeha.PORT))


async def listening(serving, session, address):
    """Wait until the fake that the task `serving` runs answers at `address`, its webhook's: a POST to another id
    than its own, which it answers 200 and neither records nor reports. A positive wait."""
    other = address.rsplit("/", 1)[0] + "/" + "x" * 43
    for _ in range(6000):
        assert not serving.done(), serving.exception()
        with suppress(aiohttp.ClientConnectionError):
            async with session.post(other, data=b"{}") as reply:
                assert reply.status == 200
                return
        await asyncio.sleep(0.01)
    raise AssertionError("the fake never listened")


def test_the_served_fake_answers_before_its_report_goes_and_a_stop_waits_for_the_report(tmp_path, monkeypatch):
    # Home Assistant's webhook answers at once and the script reports from there. The report's post is held here on
    # an event of the test's: the webhook's 200 comes while the report is still unsent, and the fake, stopped
    # meanwhile, sends it before it ends.
    cfg = dev(tmp_path)
    monkeypatch.setattr(fakeha, "PORT", free_port())                        # not 7445, which a running fleet may hold
    secret, address = fakeha.prepare(cfg)
    sent = []

    async def go():
        release = asyncio.Event()

        async def held(cfg, path, payload, secret, post):
            await release.wait()
            sent.append((path, json.loads(payload), secret, post))
            return 200, {"ok": True}

        monkeypatch.setattr(fakeha, "_post", held)
        serving = asyncio.create_task(fakeha.serve(cfg))
        try:
            async with aiohttp.ClientSession() as session:
                await listening(serving, session, address)
                async with asyncio.timeout(60):                             # a positive wait: the answer is not held
                    async with session.post(address, data=encode({**EXAMPLE, "group": "Health"}),
                                            headers=JSON) as reply:
                        assert reply.status == 200
                assert sent == [] and [entry["problems"] for entry in fakeha.calls(cfg)] == [["group"]]
        finally:
            serving.cancel()                                                # Ctrl-C, with the report on its way
            release.set()
            with suppress(asyncio.CancelledError):
                await serving
    run(go())
    assert sent == [("/v1/ha/report", {"v": 1, "kind": "invalid_call", "detail": "refused: group", "tag": TAG},
                     secret, None)]


def test_a_body_of_the_notifiers_own_that_the_served_fake_refuses_ends_failed(tmp_path, monkeypatch):
    # C7.5, as production orders it: the gateway's own notifier posts through its sender, and the webhook's own
    # transport, to the served fake a body that the script refuses; the fake answers, the sender records the body as
    # accepted, and the fake's report, taken by the gateway's own intake, then turns the
    # notification `failed`. A report that came before the answer would find nothing accepted and leave it `sent`.
    ctx, _ = ha_ctx(tmp_path)
    (ctx.cfg.state_dir / "ha-secret").write_text(HA_SECRET)                 # the secret whose hash `ha_ctx` configured
    monkeypatch.setattr(fakeha, "PORT", free_port())
    address = fakeha.prepare(ctx.cfg)[1]
    hook = parse_webhook(address)
    item = Notices(ctx).once("reconcile", ctx.clock.now(), n=2)
    tag = item["tag"]

    async def drifted(body):                                                # the notifier's body, one key out of form
        await webhook.post(hook, ctx.cfg.ha, encode({**json.loads(body), "level": "loud"}))

    def reports():
        return [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-report' "
                                                                  "ORDER BY seq")]

    async def go():
        server = TestServer(build_app(ctx), host="127.0.0.1")               # the gateway, on a port of the test's own
        await server.start_server()
        served = replace(ctx.cfg, port=server.port)
        serving = asyncio.create_task(fakeha.serve(served))
        try:
            async with aiohttp.ClientSession() as session:
                await listening(serving, session, address)
            ctx.notifier.sender.post = drifted
            await ctx.notifier.step()
            ctx.clock.t += 20
            await ctx.notifier.step()                                       # the item falls due, and its body goes
            assert notification(ctx.db, tag)["count"] == 1                  # accepted: the webhook answered 200
            await until(reports, timeout=60)                                # the report, once the gateway has taken it
        finally:
            serving.cancel()
            with suppress(asyncio.CancelledError):
                await serving
            await server.close()
        return served
    served = run(go())
    row = notification(ctx.db, tag)
    assert (row["count"], row["result"]) == (1, "failed")
    assert [(report["kind"], report["tag"]) for report in reports()] == [("invalid_call", tag)]
    assert [entry["problems"] for entry in fakeha.calls(served)] == [["level"]] and fakeha.standing(served) == {}


def two_free_ports():
    """Two ports of 127.0.0.1 that nothing held a moment ago, each another than the other and than the fake's own."""
    with socket.socket() as one, socket.socket() as other:
        one.bind(("127.0.0.1", 0))
        other.bind(("127.0.0.1", 0))
        found = one.getsockname()[1], other.getsockname()[1]
    assert fakeha.PORT not in found
    return found


def webhook_line(cfg):
    """The one line of `ha-webhook-url` as the file holds it, which is what the development gateway reads."""
    lines = (cfg.state_dir / "ha-webhook-url").read_text().splitlines()
    assert len(lines) == 1
    return lines[0]


async def taken_while_serving(cfg, port, address):
    """The status that a POST of C7.2's example to `address` gets while `fakeha.serve(cfg, port)` runs."""
    serving = asyncio.create_task(fakeha.serve(cfg, port))
    try:
        async with aiohttp.ClientSession() as session:
            await listening(serving, session, address)
            async with session.post(address, data=encode(EXAMPLE), headers=JSON) as reply:
                return reply.status
    finally:
        serving.cancel()
        with suppress(asyncio.CancelledError):
            await serving


def test_the_fake_serves_on_the_port_it_is_given_and_writes_it_into_its_webhook_file(tmp_path):
    cfg = dev(tmp_path)
    port, _ = two_free_ports()
    secret, address = fakeha.prepare(cfg, port)
    assert re.fullmatch(rf"http://127\.0\.0\.1:{port}/api/webhook/[A-Za-z0-9_-]{{32,}}", address)
    assert webhook_line(cfg) == address and (cfg.state_dir / "ha-webhook-url").read_text() == address + "\n"
    assert stat.S_IMODE((cfg.state_dir / "ha-webhook-url").stat().st_mode) == 0o600
    assert parse_webhook((cfg.state_dir / "ha-webhook-url").read_text()).port == port   # as the gateway reads it
    assert run(taken_while_serving(cfg, port, address)) == 200
    assert [entry["problems"] for entry in fakeha.calls(cfg)] == [[]] and list(fakeha.standing(cfg)) == [TAG]
    with socket.socket() as again:                                          # and that port is free once it has stopped
        again.bind(("127.0.0.1", port))
    for no_port in (0, 65536):                                              # a port that no listener has is refused,
        with pytest.raises(FleetError, match="1 to 65535"):                 # with nothing served and nothing rewritten
            run(fakeha.serve(cfg, no_port))
        with pytest.raises(FleetError, match="1 to 65535"):
            fakeha.prepare(cfg, no_port)
    assert fakeha.prepare(cfg) == (secret, address) and webhook_line(cfg) == address


def test_a_kept_file_that_names_another_port_is_rewritten_with_its_id(tmp_path):
    cfg = dev(tmp_path)
    port, other = two_free_ports()
    secret, address = fakeha.prepare(cfg, port)
    kept_secret = (cfg.state_dir / "ha-secret").read_bytes()
    hook_id = address.rpartition("/")[2]
    assert fakeha.prepare(cfg, other) == (secret, f"http://127.0.0.1:{other}/api/webhook/{hook_id}")
    assert webhook_line(cfg) == f"http://127.0.0.1:{other}/api/webhook/{hook_id}"
    assert stat.S_IMODE((cfg.state_dir / "ha-webhook-url").stat().st_mode) == 0o600
    assert (cfg.state_dir / "ha-secret").read_bytes() == kept_secret
    assert sorted(path.name for path in cfg.state_dir.iterdir() if path.name.startswith("ha-")) == [
        "ha-secret", "ha-webhook-url"]                                      # written whole: nothing is left beside it
    assert parse_webhook((cfg.state_dir / "ha-webhook-url").read_text()).port == other
    # a file that today's code made, on the fake's own port, is taken to a given port in the same way
    (cfg.state_dir / "ha-webhook-url").unlink()
    made = fakeha.prepare(cfg)[1]
    assert made.startswith(f"http://127.0.0.1:{fakeha.PORT}/api/webhook/")
    assert fakeha.prepare(cfg, port)[1] == f"http://127.0.0.1:{port}/api/webhook/{made.rpartition('/')[2]}"


def test_a_kept_file_that_names_the_port_is_left_as_it_is(tmp_path):
    cfg = dev(tmp_path)
    port, other = two_free_ports()
    file = cfg.state_dir / "ha-webhook-url"

    def as_it_was(text):
        """`text` written as the file, with a time of long ago: what a rewrite of it would change."""
        file.write_text(text)
        file.chmod(0o600)
        os.utime(file, ns=(1_000_000_000_000_000_000, 1_000_000_000_000_000_000))
        return file.read_bytes(), file.stat().st_mtime_ns, file.stat().st_ino

    address = fakeha.prepare(cfg, port)[1]
    before = as_it_was(address + "\n")
    assert fakeha.prepare(cfg, port)[1] == address
    assert (file.read_bytes(), file.stat().st_mtime_ns, file.stat().st_ino) == before
    assert fakeha.prepare(cfg)[1] == address                                # and with no port given, whatever it names
    assert (file.read_bytes(), file.stat().st_mtime_ns, file.stat().st_ino) == before
    before = as_it_was("not an address\n")                                  # one out of form is `app`'s to refuse
    assert fakeha.prepare(cfg, other)[1] == "not an address"
    assert (file.read_bytes(), file.stat().st_mtime_ns, file.stat().st_ino) == before
    with pytest.raises(FleetError, match="ha-webhook-url"):
        fakeha.app(cfg, report=None)


def test_the_lines_name_no_port(tmp_path):
    cfg = dev(tmp_path)
    port, _ = two_free_ports()
    secret, address = fakeha.prepare(cfg, port)
    lines = fakeha.toml_lines(cfg)
    assert lines == ['ha_host = "127.0.0.1"', f'ha_secret_sha256 = "{hashlib.sha256(secret.encode()).hexdigest()}"',
                     'ha_user_id = "devuser"', 'ha_watch_id = "dev-watch"', "ha_webhook_http = true",
                     'ha_iphone = "<the paired iPhone\'s device id>"']
    assert webhook_line(cfg) == address                                     # and the lines rewrote nothing


def test_the_lines_the_app_and_the_serving_leave_a_given_port_in_the_file(tmp_path):
    cfg = dev(tmp_path)
    port, _ = two_free_ports()
    assert port != fakeha.PORT
    secret, address = fakeha.prepare(cfg, port)
    assert address.startswith(f"http://127.0.0.1:{port}/api/webhook/")
    fakeha.toml_lines(cfg)
    assert webhook_line(cfg) == address
    fakeha.app(cfg, report=None)
    assert webhook_line(cfg) == address
    assert fakeha.prepare(cfg) == (secret, address) and webhook_line(cfg) == address
    assert run(taken_while_serving(cfg, port, address)) == 200              # the serving listens there, at that id,
    assert webhook_line(cfg) == address                                     # and puts no other port into the file
    assert [entry["problems"] for entry in fakeha.calls(cfg)] == [[]] and list(fakeha.standing(cfg)) == [TAG]


def test_ha_with_a_port_leaves_that_port_in_the_file_after_its_lines(tmp_path, capsys, monkeypatch):
    (tmp_path / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "127.0.0.2"\n')
    cfg = load_config("dev", state_dir=tmp_path)
    port, other = two_free_ports()
    served = []

    async def serve(cfg, port=None):
        served.append((cfg.state_dir, port, webhook_line(cfg)))             # the file as the serving finds it
        raise KeyboardInterrupt                                             # Ctrl-C

    monkeypatch.setattr(fakeha, "serve", serve)
    ha = ["--env", "dev", "--state-dir", str(tmp_path), "dev-fleet", "ha"]
    assert main([*ha, "--port", str(port)]) == 0
    said = capsys.readouterr()
    address = webhook_line(cfg)
    assert re.fullmatch(rf"http://127\.0\.0\.1:{port}/api/webhook/[A-Za-z0-9_-]{{32,}}", address)
    assert said.out.splitlines() == fakeha.toml_lines(cfg) and len(said.out.splitlines()) == 6 and said.err == ""
    assert address not in said.out and served == [(tmp_path, port, address)]
    assert webhook_line(cfg) == address                                     # after its lines, the port it was given
    hook_id = address.rpartition("/")[2]
    assert main([*ha, "--port", str(other)]) == 0 and capsys.readouterr().out == said.out
    moved = f"http://127.0.0.1:{other}/api/webhook/{hook_id}"               # a second start's port wins over the file,
    assert served[1:] == [(tmp_path, other, moved)] and webhook_line(cfg) == moved   # and the id is the one it held
    for no_port in ("0", "65536"):
        assert main([*ha, "--port", no_port]) == 1
        refused = capsys.readouterr()
        assert "1 to 65535" in refused.err and refused.out == "" and webhook_line(cfg) == moved
    assert len(served) == 2
    assert main(ha) == 0 and capsys.readouterr().out == said.out            # and with none, the fake's own 7445
    own = f"http://127.0.0.1:{fakeha.PORT}/api/webhook/{hook_id}"
    assert served[2:] == [(tmp_path, fakeha.PORT, own)] and webhook_line(cfg) == own


def test_without_the_package_a_tap_and_a_report_say_so_and_post_nothing(tmp_path, monkeypatch):
    cfg = dev(tmp_path)
    fakeha.prepare(cfg)
    show(cfg, EXAMPLE)
    posted = []

    async def post(path, **sent):
        posted.append(path)

    monkeypatch.setattr(hapackage, "PACKAGE", tmp_path / "agent_inbox.yaml")
    for act in (fakeha.tap(cfg, TAG, "1", post=post), fakeha.report(cfg, "notify_failed", post=post)):
        with pytest.raises(FleetError, match="cannot run: no package file at .*agent_inbox.yaml"):
            run(act)
    with pytest.raises(FleetError, match="cannot run: no package file at"):
        fakeha.ready(cfg)
    assert posted == [] and len(fakeha.calls(cfg)) == 1 and fakeha.standing(cfg) == {TAG: EXAMPLE}
    (tmp_path / "ha-secret").unlink()                                       # and without its secret, likewise
    monkeypatch.undo()
    with pytest.raises(FleetError, match="no ha-secret in .*dev-fleet ha makes it"):
        run(fakeha.tap(cfg, TAG, "1", post=post))
    assert posted == [] and not (tmp_path / "ha-secret").exists()


ENTRIES = [fakeha.prepare, fakeha.toml_lines, fakeha.ready, fakeha.calls, fakeha.standing,
           lambda cfg: fakeha.app(cfg, report=None), lambda cfg: fakeha.record(cfg, {"at": AT}),
           lambda cfg: fakeha.button_of(cfg, TAG, "1"), lambda cfg: run(fakeha.serve(cfg)),
           lambda cfg: run(fakeha.tap(cfg, TAG, "1")), lambda cfg: run(fakeha.report(cfg, "notify_failed"))]


@pytest.mark.parametrize("entry", ENTRIES)
def test_every_entry_of_the_fake_refuses_productions_configuration_and_writes_nothing(tmp_path, entry):
    (tmp_path / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "127.0.0.2"\n')
    with pytest.raises(FleetError, match="--env dev"):
        entry(load_config("prod", state_dir=tmp_path))
    assert [path.name for path in tmp_path.iterdir()] == ["gateway.toml"]


def test_the_two_commands_refuse_production_and_ha_prints_its_lines_then_serves(tmp_path, capsys, monkeypatch):
    (tmp_path / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "127.0.0.2"\n')
    for words in (["ha"], ["tap"], ["tap", TAG, "1"], ["tap", "--report", "notify_failed"], ["tap", TAG],
                  ["tap", TAG, "1", "--detail", "d"]):
        assert main(["--env", "prod", "--state-dir", str(tmp_path), "dev-fleet", *words]) == 1
        said = capsys.readouterr()
        assert "--env dev" in said.err and said.out == ""
    assert [path.name for path in tmp_path.iterdir()] == ["gateway.toml"]
    served = []

    async def serve(cfg, port=None):
        served.append(cfg.state_dir)
        raise KeyboardInterrupt                                             # Ctrl-C

    monkeypatch.setattr(fakeha, "serve", serve)
    ha = ["--env", "dev", "--state-dir", str(tmp_path), "dev-fleet", "ha"]
    assert main(ha) == 0 and served == [tmp_path]
    said = capsys.readouterr()
    cfg = load_config("dev", state_dir=tmp_path)
    assert said.out.splitlines() == fakeha.toml_lines(cfg) and len(said.out.splitlines()) == 6 and said.err == ""
    secret = (tmp_path / "ha-secret").read_text().strip()
    assert secret not in said.out and fakeha.prepare(cfg)[1] not in said.out   # the hash alone, and no address
    assert main(ha) == 0 and capsys.readouterr().out == said.out            # a second start keeps the two files
    with monkeypatch.context() as patch:
        patch.setattr(hapackage, "PACKAGE", tmp_path / "agent_inbox.yaml")
        assert main(ha) == 1 and len(served) == 2                           # without the package file: said, and exit 1
        said = capsys.readouterr()
        assert "no package file at" in said.err and said.out == ""
    for name in ("jinja2", "yaml"):
        with monkeypatch.context() as patch:
            patch.setitem(sys.modules, name, None)                          # an import of it is an ImportError
            assert main(ha) == 1 and len(served) == 2
            assert f"`{name}` cannot be imported" in capsys.readouterr().err


def test_the_tap_command_lists_what_stands_and_runs_the_buttons_that_post_nothing(tmp_path, capsys):
    cfg = dev(tmp_path)
    command = ["--env", "dev", "--state-dir", str(tmp_path), "dev-fleet", "tap"]
    assert main(command) == 0 and capsys.readouterr().out == ""             # nothing stands
    show(cfg, RISKY)
    assert main(command) == 0
    said = capsys.readouterr()
    assert [json.loads(line) for line in said.out.splitlines()] == [{
        "tag": TAG, "level": "active", "title": RISKY["title"], "body": RISKY["body"],
        "buttons": [{"button": "later", "title": "Later", "auth": False},
                    {"button": "2", "title": "2 No", "auth": True}, {"button": "1", "title": "1 Yes", "auth": True},
                    {"button": "open", "title": "Open", "auth": False}]}]
    assert LATER["id"] not in said.out                                      # the list shows no nonce
    assert main([*command, TAG, "open"]) == 0
    assert capsys.readouterr().out == "https://inbox.hera.lan/item/2805c8d5d9dfcc11\n"
    assert main([*command, TAG, "1"]) == 1                                  # the first step of a risky answer
    said = capsys.readouterr()
    assert (said.out, said.err) == ("", "needs unlock\n")
    assert main([*command, TAG, "later"]) == 0
    assert json.loads(capsys.readouterr().out) == {"status": 0, "response": None, "fallback": None}
    assert main(command) == 0 and capsys.readouterr().out == ""             # Later took the card
    for words, why in (([TAG], "a tag and a button"), ([TAG, "1", "more"], "a tag and a button"),
                       ([TAG, "1", "--user", "u", "--no-user"], "--user or --no-user"),
                       (["--report", "notify_failed", TAG, "1"], "--report taps nothing"),
                       ([TAG, "1", "--detail", "d"], "--detail goes with --report"),
                       ([TAG, "9"], "nothing stands under")):
        assert main([*command, *words]) == 1
        said = capsys.readouterr()
        assert why in said.err and said.out == "", words
    with pytest.raises(SystemExit):                                         # a kind that is none of the three
        main([*command, "--report", "other"])
    assert "invalid choice" in capsys.readouterr().err
