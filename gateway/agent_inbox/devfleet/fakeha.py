"""The development fleet's fake Home Assistant (design §18; C4.6, CC-65; rulings-2c.md, 8 and 9), so that the
notifier, the answer intake and the lines of C11.5 run end to end with nothing of John's Home Assistant, his devices
or the keychain.

- **Its two files**, in the state directory, each mode 0600 and kept once made (`prepare`): `ha-secret`, the header
  secret that its taps and reports carry, and `ha-webhook-url`, its webhook's address with a random id, which the
  development gateway reads at its own start (C7.6). The gateway never reads `ha-secret`: `toml_lines` gives the
  hash that gateway.toml takes, as production holds one.
- **Its port** is `PORT`, or the one that `dev-fleet ha --port` gives. The port reaches the gateway by the file the
  gateway reads: `prepare` with a port, which `dev-fleet ha` alone calls, writes that port into `ha-webhook-url`
  with the id the file held, and every other caller prepares with none and rewrites nothing, so that no start of
  the fake puts 7445 back into a file that names another port. A gateway that was running when the file changed
  still posts to the address it read at its start.
- **Its webhook** (`app`, `serve`), `http://127.0.0.1:<port>/api/webhook/<id>`, POST only, takes a body as the
  package's script takes it (`hapackage.problems`), answers 200 whatever the result, as Home Assistant's webhook
  does, and for a body with problems posts the script's own `invalid_call` report (`hapackage.refusal_payload`) and
  shows nothing. A body's link is read by the configuration's origin (`link_re`), `<origin>/item/<tag>` or
  `<origin>/stream`, and with no origin as the native app's, since the package's own pattern takes production's
  origin alone (C7.2); every other pattern is the package's own. A body is read as JSON only where the request's
  Content-Type holds `json`, as the webhook's trigger gives the script `trigger.json` only then: under any other
  type it is no call (C7.2). The served fake answers first and reports afterwards, as the webhook answers at once
  and the script runs from there (`serve`).
- **Its record**, `<state>/fleet/ha/calls.jsonl` (`record`, `calls`), one line for each call
  (`{"at", "call", "problems"}`), each tap (`{"at", "tap": {"tag", "button", "action", "watch"}, "status", "response",
  "fallback"}`) and each report (`{"at", "report": {"kind", "detail"}, "status", "response"}`). It holds nonces, as
  Home Assistant itself does; it exists only in the development state directory, and `dev-fleet reset` removes it
  with the fleet's other files.
- **The phone** (`standing`) is read from that record.
- **A tap** (`tap`) posts to `/v1/ha/answer` what the package's answer automation would post
  (`hapackage.answer_payload`), and applies the automation's rule to the response (C7.3), whose body it reads as
  `rest_command` does, as JSON only where its content type is `application/json` (`_body`); **a report** (`report`)
  posts C7.4's body as the package would (`hapackage.report_payload`). Both carry the header secret and go to the
  gateway's LAN listener, its certificate verified against the development `ca.pem` as `rest_command` verifies it
  (CC-2); to a gateway in `loopback` mode, which has no certificate, in plain HTTP to its one listener,
  `http://127.0.0.1:<port>` (C4.6, CC-82); or through the `post` a test gives.
- **What is written here by hand**, from C7.3, and not rendered from the package: which taps the automation keeps
  (`tap`: every button's but Later's and Open's, where the automation asks its condition), its reading of the
  response (`_fallback`) and the tag of its line (`standing`). `tests/test_fakeha.py` holds these to C7.3, and the
  package's own tests hold the package's condition and its `status`, `notified` and `fallback` step to the same
  table (`homeassistant/tests/test_ha_package.py`), so the two agree by that table and not by a render (the
  coordinator's ruling on S1 of the second stream's review).

It is development's alone: every entry refuses a production configuration (`fleet._development`), and it is reached
only from `dev-fleet ha`, `dev-fleet tap` and the tests. jinja2 and PyYAML are `hapackage`'s, imported there and only
when a template is rendered."""
import asyncio
import hashlib
import inspect
import json
import os
import secrets
import ssl
import time
from collections.abc import Awaitable, Callable
from contextlib import suppress
from pathlib import Path

import aiohttp
from aiohttp import web

from agent_inbox.clock import ts
from agent_inbox.config import LOOPBACK, WEBHOOK_FILE, Config, parse_webhook, replace_file
from agent_inbox.devfleet import fleet, hapackage
from agent_inbox.devfleet.fleet import FleetError
from agent_inbox.vocab import AUTOMATION_LINES

PORT = 7445  # the fake's webhook where it is given no other port, on hera's loopback alone (C4.6)
USER = "devuser"  # the user whose device fires a tap: gateway.toml's `ha_user_id`
WATCH = "dev-watch"  # the Watch's `sourceDeviceID`: gateway.toml's `ha_watch_id`
IPHONE = "dev-iphone"  # the iPhone's
DEVICE_NAMES = {IPHONE: "Dev iPhone", WATCH: "Dev Watch"}  # each one's `sourceDeviceName`
SECRET_FILE = "ha-secret"  # in the state directory, beside `ha-webhook-url`
RECORD = Path("fleet") / "ha" / "calls.jsonl"  # under the state directory
SECRET_HEADER = "X-Agent-Inbox-Secret"  # the package's two rest_commands carry it (C7.3)
ANSWER_PATH, REPORT_PATH = "/v1/ha/answer", "/v1/ha/report"
REPORT_KINDS = ("rate_limited", "notify_failed", "invalid_call")  # C7.4's three
TIMEOUT_S = 20  # the package's rest_commands wait this long (C7.3)

Report = Callable[[dict], Awaitable[None] | None]
# A call's status and its body, where that is a JSON object served as `application/json`; no response: None.
Reply = tuple[int | None, dict | None]

_PORT_MOST = 65535


def _a_port(port: int) -> int:
    """`port`, where it is one that a listener can have and an address can name, 1 to 65535; a FleetError for any
    other."""
    if not 1 <= port <= _PORT_MOST:
        raise FleetError(f"a port is 1 to {_PORT_MOST}, not {port}")
    return port


def _address(port: int, path: str) -> str:
    """The fake's webhook's address on `port` of hera's loopback, at `path`, `/api/webhook/<id>`."""
    return f"http://127.0.0.1:{port}{path}"


def prepare(cfg: Config, port: int | None = None) -> tuple[str, str]:
    """The fake's secret and its webhook's address, from its two files in the state directory: `ha-secret`, 32 random
    bytes in base64url (C7.3), and `ha-webhook-url`, `http://127.0.0.1:<port>/api/webhook/<a random id>`. Each is
    made, mode 0600, only where it is absent, the address with `port` or, given none, with the module's `PORT` as it
    stands at the call; a file that is there is kept and read, the white space around its one line left out.

    Only a call that carries a port rewrites a file that is there, and `ha-webhook-url` alone (C4.6): where the
    address it holds names another port than `port`, the file is written again, mode 0600, as the fake's address on
    `port` with the id it held. Where it names `port`, and where it is out of form, which `app` refuses, it is left
    as it is. With no port a kept file is never rewritten, whatever port it names. A FleetError, with nothing made
    and nothing rewritten, for a port that is not 1 to 65535."""
    fleet._development(cfg)
    listen = _a_port(PORT if port is None else port)
    made = (secrets.token_urlsafe(32), _address(listen, f"/api/webhook/{secrets.token_urlsafe(32)}"))
    kept = []
    for name, value in zip((SECRET_FILE, WEBHOOK_FILE), made):
        path = cfg.state_dir / name
        if not path.exists():
            replace_file(path, f"{value}\n".encode(), 0o600)
        kept.append(path.read_text(encoding="utf-8").strip())
    secret, address = kept
    if port is not None:
        try:
            held = parse_webhook(address)
        except ValueError:
            return secret, address  # out of form: left as it is
        if held.port != port:
            address = _address(port, held.path)
            replace_file(cfg.state_dir / WEBHOOK_FILE, f"{address}\n".encode(), 0o600)
    return secret, address


def toml_lines(cfg: Config) -> list[str]:
    """The six lines that gateway.toml takes for this fake (C4.6, C7.6): the first five as they stand, the secret by
    its SHA-256 alone, and `ha_iphone` left for the id of the paired device that stands for the iPhone, which
    `agent-inbox devices` prints. None of them names a port: the port is in `ha-webhook-url`. The two files are
    made where they are absent and neither is rewritten (`prepare`, with no port)."""
    secret, _ = prepare(cfg)
    return ['ha_host = "127.0.0.1"', f'ha_secret_sha256 = "{hashlib.sha256(secret.encode()).hexdigest()}"',
            f'ha_user_id = "{USER}"', f'ha_watch_id = "{WATCH}"', "ha_webhook_http = true",
            'ha_iphone = "<the paired iPhone\'s device id>"']


def _rendered(render: Callable, *given: object):
    """What `render`, one of `hapackage`'s, gives for `given`; a FleetError that says which is missing where the
    package cannot be rendered, without jinja2, PyYAML or the package file (C4.6)."""
    try:
        return render(*given)
    except hapackage.Unavailable as err:
        raise FleetError(f"the fake Home Assistant cannot run: {err}") from err


def link_re(cfg: Config) -> str:
    """The pattern the fake reads a body's link by (C4.6): that of the links which a gateway of this configuration
    composes, under its `origin`, or the native app's where it has none (`hapackage.link_re_for`). It stands in the
    place of the package's own, which takes production's origin alone (C7.2)."""
    return hapackage.link_re_for(cfg.origin)


def ready(cfg: Config) -> None:
    """Refuse to serve where the package cannot be rendered: without jinja2, PyYAML or the package file at
    `homeassistant/packages/agent_inbox.yaml` beside `gateway/`, a FleetError that says which (C4.6)."""
    fleet._development(cfg)
    _rendered(hapackage.problems, None)


def record(cfg: Config, entry: dict) -> None:
    """Add `entry` to the fake's record as one line of `<state>/fleet/ha/calls.jsonl`. The file is mode 0600 and its
    directory 0700, since it holds nonces; `fleet/` is made where no fleet has made it yet."""
    fleet._development(cfg)
    path = cfg.state_dir / RECORD
    for directory in (path.parent.parent, path.parent):
        directory.mkdir(mode=0o700, exist_ok=True)
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600), "wb") as file:
        file.write((json.dumps(entry) + "\n").encode("ascii"))  # one write: a reader finds whole lines


def calls(cfg: Config) -> list[dict]:
    """The fake's record, oldest first; `[]` while there is none, as after `dev-fleet reset`."""
    fleet._development(cfg)
    try:
        text = (cfg.state_dir / RECORD).read_text(encoding="utf-8")
    except FileNotFoundError:
        return []
    return [json.loads(line) for line in text.splitlines()]


def _notifies(cfg: Config, tag: str) -> list[dict]:
    """The notify bodies recorded under `tag` that the script took, newest first."""
    return [entry["call"] for entry in reversed(calls(cfg))
            if not entry.get("problems", True) and entry["call"]["op"] == "notify" and entry["call"]["tag"] == tag]


def standing(cfg: Config) -> dict[str, dict]:
    """The phone, read from the record (C4.6): by tag, the notification that stands under it. That is the newest
    `notify` body without problems under the tag, until a `clear` for the tag or a tap on one of its buttons other
    than Open, which removes it as iOS removes a card whose button ran. A tap that the automation answered with a
    line of its own leaves that line under the tag, as the automation's notification is: `{"op": "notify", "tag",
    "title": "", "body": <the line>, "level": "passive", "buttons": []}`, which has no group and no link. A tap of an
    identifier that is no button's of what stands, as a stale or a forged one, removes nothing."""
    phone: dict[str, dict] = {}
    for entry in calls(cfg):
        if "call" in entry:
            call = entry["call"]
            if entry["problems"]:
                continue
            phone.pop(call["tag"], None)  # a newer notification takes the newest place, as it does on the phone
            if call["op"] == "notify":
                phone[call["tag"]] = call
        elif "tap" in entry:
            tapped = entry["tap"]
            shown = phone.get(tapped["tag"])
            if shown is not None and tapped["action"] in [button["id"] for button in shown["buttons"] if button["id"]]:
                del phone[tapped["tag"]]
            if entry["fallback"] is not None:
                phone.pop(tapped["tag"], None)
                phone[tapped["tag"]] = {"op": "notify", "tag": tapped["tag"], "title": "", "body": entry["fallback"],
                                        "level": "passive", "buttons": []}
    return phone


def button_name(button: dict) -> str:
    """What `dev-fleet tap` calls `button`: `open`, or the choice its id carries, an option's key, `reply`, `read`,
    `done` or `later` (C7.2)."""
    return "open" if button["kind"] == "open" else button["id"].split(":")[2]


def _carrier(cfg: Config, tag: str, name: str, stale: bool) -> tuple[dict, dict]:
    """The notification under `tag` that carries the button `name`, and that button: the one that stands, or with
    `stale` the newest recorded body under the tag that carried one. A FleetError where there is none."""
    if stale:
        bodies = _notifies(cfg, tag)
    else:
        bodies = [body for body in (standing(cfg).get(tag),) if body is not None]
        if not bodies:
            raise FleetError(f"nothing stands under {tag}: dev-fleet tap with no arguments lists what does")
    for body in bodies:
        for found in body["buttons"]:
            if button_name(found) == name:
                return body, found
    if stale:
        raise FleetError(f"no recorded body under {tag} carried the button {name}")
    raise FleetError(f"no button {name} in what stands under {tag}: it has "
                     f"{', '.join(button_name(found) for found in bodies[0]['buttons']) or 'none'}")


def button_of(cfg: Config, tag: str, name: str, *, stale: bool = False) -> dict:
    """The button `name` of the notification that stands under `tag`, its seven keys as the gateway posted them;
    with `stale`, of the newest recorded body under the tag that carried one, though a replacement, a clear or an
    earlier tap has since removed it. A FleetError where there is none."""
    fleet._development(cfg)
    return _carrier(cfg, tag, name, stale)[1]


def _secret(cfg: Config) -> str:
    try:
        return (cfg.state_dir / SECRET_FILE).read_text(encoding="utf-8").strip()
    except FileNotFoundError:
        raise FleetError(f"no {SECRET_FILE} in {cfg.state_dir}: dev-fleet ha makes it at its first start") from None


async def _post(cfg: Config, path: str, payload: str, secret: str, post) -> Reply:
    """Post `payload`, a `rest_command`'s rendered payload, to the gateway's `path` as the package's `rest_command`
    does: as JSON, with the header secret, 20 s at most. In `addresses` mode to the LAN listener over TLS, its
    certificate verified against the development `ca.pem`, a FleetError where there is none yet; in `loopback` mode
    to the one listener, `http://127.0.0.1:<port>`, in plain HTTP, since that gateway makes no certificate: no
    `ca.pem` is read and none verified (C4.6, CC-82); or through `post`, a test's client (`TestClient.post`). The
    status and the body, None where it is no JSON object served as JSON (`_body`); `(None, None)` where no response
    came."""
    data, headers = payload.encode("utf-8"), {SECRET_HEADER: secret, "Content-Type": "application/json"}
    if post is not None:
        try:
            reply = await post(path, data=data, headers=headers)
            return reply.status, await _body(reply)
        except (aiohttp.ClientError, OSError, TimeoutError):
            return None, None
    if cfg.listen == "loopback":
        address, tls = f"http://{LOOPBACK}:{cfg.port}{path}", {}  # plain HTTP: no context is given, and none is made
    else:
        ca = cfg.tls_dir / "ca.pem"
        if not ca.is_file():
            raise FleetError(f"no {ca}: the development gateway makes its certificate at its first start")
        address, tls = f"https://{cfg.lan}:{cfg.port}{path}", {"ssl": ssl.create_default_context(cafile=ca)}
    try:
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=TIMEOUT_S)) as session:
            async with session.post(address, data=data, headers=headers, **tls) as reply:
                return reply.status, await _body(reply)
    except (aiohttp.ClientError, OSError, TimeoutError):
        return None, None


async def _body(reply) -> dict | None:
    """The mapping that `rest_command` hands the automation as a response's `content`, None where it hands none:
    it reads a body as JSON only where the response's content type is `application/json`, and as text otherwise, in
    which the automation finds no `notified` (C7.3). None too for a JSON body that is no object."""
    if reply.content_type != "application/json":
        return None
    try:
        body = json.loads(await reply.read())
    except ValueError:
        return None
    return body if isinstance(body, dict) else None


def _fallback(status: int | None, response: dict | None) -> str | None:
    """The line that the answer automation sends of itself for a response (C7.3), None where it sends none: `Not
    sent: hera did not answer` for no response and for a status of 500 or more without `"notified": true`; `Not sent:
    hera refused the answer` for 400 to 499 without it."""
    did_not_answer, refused = AUTOMATION_LINES
    notified = response is not None and response.get("notified") is True
    if status is None or (status >= 500 and not notified):
        return did_not_answer
    if status >= 400 and not notified:
        return refused
    return None


async def tap(cfg: Config, tag: str, button: str, *, text: str | None = None, watch: bool = False,
              unlocked: bool = False, stale: bool = False, action: str | None = None, user: str | None = USER,
              secret: str | None = None, post=None) -> tuple[int | None, dict | None, str | None]:
    """Tap the button `button` of the notification that stands under `tag`, as John would on the fleet's iPhone, or
    with `watch` on its Watch (C4.6): `button` is an option key, `reply`, `read`, `done`, `later` or `open`. Return
    the status of the gateway's answer, None for no response and 0 for a tap that posts nothing; its body where that
    is a JSON object; and the line that the answer automation then sends of itself, or None.

    - `later` is dropped, as the automation drops it, and `open` opens its link: neither posts, and both return
      `(0, None, None)`.
    - A button whose `auth` is true is not run without `unlocked`, as iOS asks for the unlock first: a FleetError
      `needs unlock`, with nothing posted and nothing recorded.
    - Any other posts to `/v1/ha/answer` what the package's answer automation posts for the event
      (`hapackage.answer_payload`): the button's id as `action`, `text` as `reply_text`, the notification's
      `action_data`, the user `user`, None for an event that no user's device fired, and the tapping device's id and
      name; with the header secret from `ha-secret`, or `secret`.
    - `stale` taps the button in the newest recorded body under the tag that carried it, though a replacement, a
      clear or an earlier tap has since removed it: a late tap, a replay or a voided nonce.
    - `action` posts that identifier as it stands, for a forged or malformed one, whatever stands under the tag and
      though nothing does: no button is looked for, and the `action_data` is `{"tag": tag}`, as every notification's
      is (C7.2).

    C7.3's rule is then applied to the response (`_fallback`), and the tap recorded, its `action` the identifier it
    carried, None for `open`; where the automation would notify, its line stands under `tag` from then on
    (`standing`). `post` is the tests' way to the gateway: a `TestClient`'s `post`."""
    fleet._development(cfg)
    device = WATCH if watch else IPHONE
    event = {"action": action, "action_data": {"tag": tag}}
    posts = True
    if action is None:
        body, found = _carrier(cfg, tag, button, stale)
        if found["auth"] and not unlocked:
            raise FleetError("needs unlock")
        event = {"action": found["id"], "action_data": body["action_data"]}
        posts = found["kind"] not in ("later", "open")
    tapped = {"tag": tag, "button": button, "action": event["action"], "watch": watch}
    if not posts:
        record(cfg, {"at": ts(time.time()), "tap": tapped, "status": 0, "response": None, "fallback": None})
        return 0, None, None
    if text is not None:
        event["reply_text"] = text
    event |= {"sourceDeviceID": device, "sourceDeviceName": DEVICE_NAMES[device]}
    status, response = await _post(cfg, ANSWER_PATH, _rendered(hapackage.answer_payload, event, user),
                                   _secret(cfg) if secret is None else secret, post)
    fallback = _fallback(status, response)
    record(cfg, {"at": ts(time.time()), "tap": tapped, "status": status, "response": response, "fallback": fallback})
    return status, response, fallback


async def report(cfg: Config, kind: str, detail: str = "", post=None) -> int:
    """Post C7.4's report to `/v1/ha/report` as the package would (`hapackage.report_payload`), with the header
    secret from `ha-secret`: `kind` one of the three, `detail`, and the tag `null`. It is how the fleet shows
    `ha-limit`, by a detail that names the rate limit, and `ha-down`. The report is recorded, and the status
    returned, 0 where no response came. `post` is as `tap`'s."""
    fleet._development(cfg)
    if kind not in REPORT_KINDS:
        raise FleetError(f"a report's kind is {', '.join(REPORT_KINDS[:-1])} or {REPORT_KINDS[-1]}, not {kind}")
    status, response = await _post(cfg, REPORT_PATH, _rendered(hapackage.report_payload, kind, detail), _secret(cfg),
                                   post)
    record(cfg, {"at": ts(time.time()), "report": {"kind": kind, "detail": detail}, "status": status,
                 "response": response})
    return status or 0


def app(cfg: Config, report: Report) -> web.Application:
    """The fake's webhook, at the path of the address in `ha-webhook-url` (`prepare`), POST only. A body is read as
    the script reads it (`hapackage.problems`), its link by this configuration's origin (`link_re`), recorded, and
    answered 200 whatever the result; one with problems is reported, `report` given the script's own `invalid_call`
    body, made with the same pattern, and shows nothing. A body that is not a JSON object, and any body of a request
    whose Content-Type does not hold `json`, which Home Assistant's webhook does not read as JSON, is recorded with
    `call` null and the problem `call`, and reported as any other. A POST to any other id is answered 200 and not
    recorded, as Home Assistant answers one. `report` may be a coroutine function or a plain one, and has returned, a
    coroutine's work done, before the 200 goes: a `report` whose work is to follow the answer, as the script's
    follows the webhook's, starts it and returns (`serve`)."""
    fleet._development(cfg)
    _, address = prepare(cfg)
    try:
        path = parse_webhook(address).path
    except ValueError as err:
        raise FleetError(f"{cfg.state_dir / WEBHOOK_FILE}: {err}; remove it and dev-fleet ha makes it again") from None
    pattern = link_re(cfg)

    async def webhook(request: web.Request) -> web.Response:
        if not secrets.compare_digest(request.path.encode(), path.encode()):
            return web.Response()
        call = None  # as `trigger.json` is for a request whose Content-Type does not hold `json`
        if "json" in request.headers.get("Content-Type", ""):
            with suppress(ValueError, RecursionError):
                call = json.loads(await request.read())
        problems = hapackage.problems(call, pattern)
        record(cfg, {"at": ts(time.time()), "call": call if isinstance(call, dict) else None, "problems": problems})
        if problems:
            told = report(json.loads(hapackage.refusal_payload(call, pattern)))
            if inspect.isawaitable(told):
                await told
        return web.Response()

    served = web.Application()
    served.router.add_post("/api/webhook/{id}", webhook)
    return served


async def serve(cfg: Config, port: int | None = None) -> None:
    """Serve the fake's webhook on 127.0.0.1's `port` until cancelled, as `dev-fleet ha` does until Ctrl-C: the port
    it is given, or with none the module's `PORT` as it stands at the call. It reads the secret and the webhook's
    path as the two files give them and rewrites neither (`prepare`, with no port): whoever gives it a port has put
    that port into `ha-webhook-url` first, as `dev-fleet ha` does, or the gateway posts elsewhere. Its
    reports go to the gateway's `/v1/ha/report` as the package's do (`_post`), and one that gets no answer, or that
    finds no certificate because no gateway in `addresses` mode has started yet, is let go, as the script lets it
    (`continue_on_error`).

    A report goes after the webhook has answered the call it is about, as Home Assistant's webhook answers at once
    and the script runs from there: the handler starts the report as a task of its own and answers without waiting
    for it. The order is what the gateway reads: an `invalid_call` report turns a notification `failed` only once a
    body was accepted under its tag (C7.5), and the sender records that when the 200 comes, so that a report sent
    ahead of the answer would find nothing accepted and leave the notification `sent`.

    At the end the webhook is closed first, and the reports still on their way are then waited for, each of them
    20 s at most (`TIMEOUT_S`): what the fake took before it was stopped is reported. A FleetError where the package
    cannot be rendered (`ready`), and for a port that is not 1 to 65535."""
    ready(cfg)
    listen = _a_port(PORT if port is None else port)
    secret, _ = prepare(cfg)
    sending: set[asyncio.Task] = set()  # the reports on their way: a task that nothing held could be collected

    async def send(body: dict) -> None:
        with suppress(FleetError):
            await _post(cfg, REPORT_PATH, json.dumps(body, ensure_ascii=False, separators=(",", ":")), secret, None)

    def to_gateway(body: dict) -> None:
        task = asyncio.get_running_loop().create_task(send(body))
        sending.add(task)
        task.add_done_callback(sending.discard)

    runner = web.AppRunner(app(cfg, to_gateway))
    await runner.setup()
    try:
        await web.TCPSite(runner, "127.0.0.1", listen).start()
        await asyncio.Event().wait()
    finally:
        try:
            await runner.cleanup()  # no call is taken from here on, so no report is started
        finally:
            if sending:
                await asyncio.wait(sending)
