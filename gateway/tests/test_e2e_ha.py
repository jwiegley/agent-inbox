"""Every path of a notification, end to end (design §9, §12.7, §18; C4.6, C7.2 to C7.9; rulings-2c.md, 8 and 11):
the gateway's notifier and its answer intake joined to the development fleet's fake Home Assistant, with nothing
faked between them. A routine answer, from the iPhone and from the Watch, a risky one's two steps with its unlock,
Later, a reply and Done for now, a withdrawal, its replacement and its clear for a close that failed and its clear
alone for one that went well (J261), a voided nonce, each refusal of C7.3, a
late tap of an old card while a fresh one stands, the reports, each as C7.4 reads it, and Home Assistant
unreachable.

Each test stands on `ha_ctx` (`joined`). Its notifier posts every body to the fake's webhook, served on 127.0.0.1,
which reads it as the package's script does and records it; a tap and a report go from the fake to the gateway's own
app (`build_app`), as the package's answer automation and its `rest_command`s render them; and what the fake's
webhook reports of a body the script refused goes to the gateway's `/v1/ha/report`. The two sides agree on the
secret and on the address by the fake's two files: `ha-secret` holds the test secret, whose hash `ha_ctx` configured,
and the notifier posts to the path of the address in `ha-webhook-url`.

Each test asserts what stands on the phone, read from the fake's record (`fakeha.standing`), and what the store
holds. Time is the context's clock; the card's owner is the tests' stand-in (`helpers.card_owner`) and the direct
route's agent-deck `answering`'s, so nothing is typed anywhere. A test here that fails names a defect in the module that
owns the code it runs."""
import functools
import json
import tomllib
from contextlib import asynccontextmanager
from dataclasses import dataclass, replace

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.clock import ts
from agent_inbox.config import Config, parse_webhook
from agent_inbox.context import Context
from agent_inbox.devfleet import fakeha
from agent_inbox.devfleet.fleet import FleetError
from agent_inbox.executors.discussion import stored_message, turn_key
from agent_inbox.health import Notices
from agent_inbox.lifecycle import close, stream_of
from agent_inbox.model import summary_tag
from agent_inbox.notify.compose import encode
from agent_inbox.notify.webhook import NotAccepted
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.store import get_item, notification, put_item, txn
from agent_inbox.vocab import ANSWER_IN_PANE
from tests.helpers import cards_have_an_owner  # noqa: F401  (this file's card has an owner of the test's)
from tests.helpers import (ARES, CTX_NOW, NIX, blocking_chat, client_for, fake_runner, ha_ctx, poll, router_row, run,
                           until)
from tests.test_conductor_route import IDENTITY, answering
from tests.test_ha_dispatch import DISCORD, RECORDED, RISKY, YES_NO, rewritten
from tests.test_ha_intake import ha_answers
from tests.test_steward_answers import sends

# C12's test secret, H1's, whose SHA-256 is `helpers.HA_SECRET_SHA256`: never used for anything but tests.
HA_SECRET = "dGVzdC1zZWNyZXQtbm90LWZvci1hbnktcmVhbC11c2U"
RATE_LIMIT = "Rate limit exceeded sending notification to Dev iPhone"  # the companion app's line (C7.4)
REPLY = "Take the second."  # what John types under a card's Reply button
REFUSED = "Not sent: hera refused the answer"  # the answer automation's own line for a refusal before H5 (C7.3)
UNKNOWN = "0" * 16  # a tag of C0.5's form that no item has
pytestmark = pytest.mark.usefixtures("cards_have_an_owner")


@dataclass
class Joined:
    """The two sides of one test, joined: `cfg`, the development configuration both stand on; `post`, the fake's way
    to the gateway, a `TestClient.post` of `build_app`'s that notes each call's path in `posted`; `to_fake`, the
    notifier's way to the fake's webhook; and `reports`, each report the fake's webhook made of a body the script
    refused, as the gateway was given it."""
    cfg: Config
    post: object
    to_fake: object
    posted: list[str]
    reports: list[dict]


def write_secret(cfg: Config) -> None:
    """`ha-secret` in the state directory holding the test secret, mode 0600, as the fake keeps it: written before
    `fakeha.prepare`, which keeps a file that is there, so that the fake's taps and reports carry the secret whose
    hash the gateway's configuration holds."""
    path = cfg.state_dir / fakeha.SECRET_FILE
    path.write_text(HA_SECRET + "\n", encoding="utf-8")
    path.chmod(0o600)


@asynccontextmanager
async def joined(ctx: Context):
    """The gateway and the fake Home Assistant, each served on 127.0.0.1 while the block runs, with nothing faked
    between them (`Joined`). The fake's secret is the test's (`write_secret`), and its webhook the one whose address
    `fakeha.prepare` returned. Where the context has its notifier, that notifier's sender posts to the fake from
    here on; a test that makes its notifier inside the block gives it `to_fake`. A status of the webhook's that is
    no 2xx is a post not accepted, as the notifier's own call reads one (C7.6)."""
    cfg = ctx.cfg
    write_secret(cfg)
    secret, address = fakeha.prepare(cfg)
    assert secret == HA_SECRET
    path = parse_webhook(address).path
    posted: list[str] = []
    reports: list[dict] = []
    async with client_for(build_app(ctx)) as gateway:
        async def post(target, **sent):
            posted.append(target)
            return await gateway.post(target, **sent)

        async def report(body: dict) -> None:
            await post(fakeha.REPORT_PATH, data=encode(body),
                       headers={fakeha.SECRET_HEADER: secret, "Content-Type": "application/json"})
            reports.append(body)

        async with client_for(fakeha.app(cfg, report=report)) as ha:
            async def to_fake(body: bytes) -> None:
                reply = await ha.post(path, data=body, headers={"Content-Type": "application/json"})
                if not 200 <= reply.status < 300:
                    raise NotAccepted("status")

            if ctx.notifier is not None:
                ctx.notifier.ha.post = to_fake
            yield Joined(cfg, post, to_fake, posted, reports)


async def step(ctx: Context, dt: float = 0) -> None:
    """Move the clock on by `dt` seconds and run one step of the notifier at that time, in the test's own loop."""
    ctx.clock.t += dt
    await ctx.notifier.step()


async def due(ctx: Context) -> None:
    """Two steps, 20 s apart: what the first saw arrive falls due at the second."""
    await step(ctx)
    await step(ctx, 20)


def bodies(cfg: Config) -> list[dict]:
    """The bodies the fake's webhook took, oldest first: every one of them without a problem, as the package's
    script reads it."""
    took = [entry for entry in fakeha.calls(cfg) if "call" in entry]
    assert [entry["problems"] for entry in took] == [[]] * len(took)
    return [entry["call"] for entry in took]


def names(body: dict) -> list[str]:
    """The buttons of a notification, each by the name `dev-fleet tap` gives it, in their order."""
    return [fakeha.button_name(button) for button in body["buttons"]]


def first_notify(cfg: Config, tag: str, since: int) -> str | None:
    """The body of the first notification that the fake records under `tag` from its record's line `since` on: one
    the gateway posted, or the answer automation's own line for a tap's response; None where it records none."""
    for entry in fakeha.calls(cfg)[since:]:
        if "tap" in entry and entry["tap"]["tag"] == tag and entry["fallback"] is not None:
            return entry["fallback"]
        call = entry.get("call")
        if call and not entry["problems"] and (call["op"], call["tag"]) == ("notify", tag):
            return call["body"]
    return None


def nonce_states(ctx: Context) -> set[str]:
    return {row["state"] for row in ctx.db.execute("SELECT state FROM ha_nonces")}


def answers_rows(ctx: Context) -> list[tuple[str, str, str]]:
    """The rows of `answers`, each as its device, its op and its state, oldest first."""
    return [tuple(row) for row in ctx.db.execute("SELECT device_id, op, state FROM answers ORDER BY rowid")]


def launcher(ctx: Context) -> list:
    """Make the context's runner `fake_runner`, answering the card's owner (`helpers.card_owner`) `recorded`: the list
    of its calls, each `(argv, stdin)`."""
    launched: list = []
    ctx.run = fake_runner({"router": RECORDED}, launched)
    return launched


async def accepted(ctx: Context, tapped, timeout: float = 60) -> str:
    """`tapped`, what a tap returned, as an accepted one: 202, `status` `accepted`, `notified` false and no line of
    the automation's. Its `answer_id`, once the task that the acceptance made has ended, waited for `timeout`
    seconds at most."""
    status, response, fallback = tapped
    assert (status, fallback) == (202, None)
    assert {key: response[key] for key in ("status", "notified")} == {"status": "accepted", "notified": False}
    await until(lambda: not ctx.ha_tasks, timeout=timeout)
    return response["answer_id"]


def test_a_routine_answer_end_to_end(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    launched = launcher(ctx)
    item = poll(ctx)
    tag = item["tag"]

    async def go():
        async with joined(ctx) as j:
            await due(ctx)                                                  # a blocking poll falls due
            (card,) = bodies(j.cfg)                                         # which the fake takes, with no problem,
            assert fakeha.standing(j.cfg) == {tag: card}                    # and it stands, with four buttons
            assert (card["op"], card["level"], names(card)) == ("notify", "active", ["1", "2", "3", "open"])
            assert card["title"].startswith("POLL · ") and card["body"].startswith(item["ask"])
            answer_id = await accepted(ctx, await fakeha.tap(j.cfg, tag, "1", post=j.post))
            await step(ctx)
            await step(ctx, 30)
            assert fakeha.standing(j.cfg) == {}                             # the tap removed the card,
            assert len(bodies(j.cfg)) == 1                                  # and nothing more was posted
            assert j.posted == [fakeha.ANSWER_PATH] and j.reports == []
            assert ctx.notifier.health(ctx.clock.now())["sent_today"] == 1  # the one body counts against the day's 500
            return answer_id
    answer_id = run(go())
    (call,) = launched                                                      # its owner, called once,
    assert json.loads(call[1])["message"] == f"app:ha:iphone:{answer_id}"     # with the notification's own reply
    done = get_item(ctx.db, item["id"])
    assert (done["state"], done["stream"], done["reason"]["text"]) == ("answered", None, "Answered 1 from the iPhone")
    assert (done["answer"]["answer_id"], done["answer"]["by"], done["answer"]["device_id"], done["answer"]["via"],
            done["answer"]["receipt"]["state"]) == (answer_id, "ha", None, "iphone", "recorded")
    assert answers_rows(ctx) == [("ha", "answer", "recorded")]
    row = notification(ctx.db, tag)
    assert (row["result"], row["count"]) == ("sent", 1)                     # closed by its own card: never withdrawn
    assert nonce_states(ctx) == {"used", "void"}
    assert [(record["verdict"], record["answer_id"], record["via"]) for record in ha_answers(ctx)] == [
        ("accepted", answer_id, "iphone")]


def test_a_routine_answer_from_the_watch_end_to_end(tmp_path):
    # The Watch's seam, run together: the device the fake taps from with `watch`, the `ha_watch_id` line that the
    # fake prints for gateway.toml (`toml_lines`), the package's `source_device_id` and the intake's `via`.
    ctx, _ = ha_ctx(tmp_path, watch_id="")                                  # no Watch is told apart,
    launched = launcher(ctx)
    item = poll(ctx)
    tag = item["tag"]

    async def go():
        async with joined(ctx) as j:
            lines = tomllib.loads("\n".join(fakeha.toml_lines(j.cfg)))      # until gateway.toml takes the fake's line
            ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, watch_id=lines["ha_watch_id"]))
            await due(ctx)
            (card,) = bodies(j.cfg)
            answer_id = await accepted(ctx, await fakeha.tap(j.cfg, tag, "1", watch=True, post=j.post))
            assert fakeha.calls(j.cfg)[-1]["tap"] == {"tag": tag, "button": "1", "action": card["buttons"][0]["id"],
                                                      "watch": True}
            await step(ctx)
            assert fakeha.standing(j.cfg) == {} and len(bodies(j.cfg)) == 1
            assert j.posted == [fakeha.ANSWER_PATH] and j.reports == []
            return answer_id
    answer_id = run(go())
    (call,) = launched
    assert json.loads(call[1])["message"] == f"app:ha:watch:{answer_id}"    # the reply names the Watch,
    done = get_item(ctx.db, item["id"])
    assert (done["state"], done["reason"]["text"]) == ("answered", "Answered 1 from the Watch")   # as the reason does
    assert (done["answer"]["answer_id"], done["answer"]["by"], done["answer"]["via"]) == (answer_id, "ha", "watch")
    assert [(record["verdict"], record["answer_id"], record["via"]) for record in ha_answers(ctx)] == [
        ("accepted", answer_id, "watch")]                                   # and the audit's `via`
    assert answers_rows(ctx) == [("ha", "answer", "recorded")]


def test_a_risky_answers_two_steps_and_its_auth(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    launched = launcher(ctx)
    item = poll(ctx, risk=RISKY, **YES_NO)
    tag = item["tag"]

    async def go():
        async with joined(ctx) as j:
            await due(ctx)
            (card,) = bodies(j.cfg)
            assert fakeha.standing(j.cfg) == {tag: card}
            assert names(card) == ["later", "2", "1", "open"]              # Later, No, Yes, Open
            assert [button["title"] for button in card["buttons"]] == ["Later", "2 No", "1 Yes", "Open"]
            assert [(button["auth"], button["destructive"]) for button in card["buttons"]] == [
                (False, False), (True, True), (True, True), (False, False)]
            assert card["title"].startswith("YES/NO ! · ")
            before = fakeha.calls(j.cfg)
            with pytest.raises(FleetError, match="^needs unlock$"):         # the first step: iOS asks for the unlock
                await fakeha.tap(j.cfg, tag, "1", post=j.post)
            assert j.posted == [] and fakeha.calls(j.cfg) == before         # nothing posted, nothing recorded,
            assert fakeha.standing(j.cfg) == {tag: card} and launched == []  # and the card still stands
            assert nonce_states(ctx) == {"unused"} and get_item(ctx.db, item["id"])["state"] == "open"
            answer_id = await accepted(ctx, await fakeha.tap(j.cfg, tag, "1", unlocked=True, post=j.post))
            await step(ctx)
            assert fakeha.standing(j.cfg) == {} and len(bodies(j.cfg)) == 1
            assert j.posted == [fakeha.ANSWER_PATH] and j.reports == []
            return answer_id
    answer_id = run(go())
    (call,) = launched                                                      # its owner called once
    sent = json.loads(call[1])
    assert (sent["text"], sent["expected_label"], sent["message"]) == ("1", "Yes", f"app:ha:iphone:{answer_id}")
    done = get_item(ctx.db, item["id"])
    assert (done["state"], done["reason"]["text"]) == ("answered", "Answered 1 from the iPhone")
    assert answers_rows(ctx) == [("ha", "answer", "recorded")]
    assert [record["verdict"] for record in ha_answers(ctx)] == ["accepted"]


def test_later_sends_nothing(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    launched = launcher(ctx)
    item = poll(ctx, **YES_NO)                                              # routine, with no option recommended:
    tag = item["tag"]                                                       # Later leads its card (C7.2)

    async def go():
        async with joined(ctx) as j:
            await due(ctx)
            (card,) = bodies(j.cfg)
            assert names(card) == ["later", "1", "2", "open"] and fakeha.standing(j.cfg) == {tag: card}
            assert await fakeha.tap(j.cfg, tag, "later", post=j.post) == (0, None, None)
            await step(ctx)
            await step(ctx, 30)
            assert j.posted == []                                           # no call reaches the gateway
            assert fakeha.standing(j.cfg) == {}                             # the card went from the phone,
            assert len(bodies(j.cfg)) == 1 and j.reports == []              # and the gateway posts nothing for it
    run(go())
    left = get_item(ctx.db, item["id"])
    assert (left["state"], left["stream"], left["answer"]) == ("open", "blocking", None)   # the item is open,
    assert [row["state"] for row in ctx.db.execute("SELECT state FROM ha_nonces")] == ["unused"] * 2   # none used
    assert launched == [] and answers_rows(ctx) == [] and ha_answers(ctx) == []
    assert notification(ctx.db, tag)["result"] == "sent"


def test_a_reply_and_done_for_now_end_to_end(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    typed: list = []
    ctx.run = answering(typed, identity={**IDENTITY, "session": ARES})      # the direct route's launcher and agent-deck
    chat = blocking_chat(ctx)                                               # a stored chat, made blocking (C4.6)

    async def go():
        async with joined(ctx) as j:
            await due(ctx)
            (card,) = bodies(j.cfg)
            assert fakeha.standing(j.cfg) == {chat["tag"]: card}
            assert names(card) == ["later", "reply", "done", "open"]       # Later, Reply, Done for now, Open
            assert [button["title"] for button in card["buttons"]] == ["Later", "Reply", "Done for now", "Open"]
            assert card["title"].startswith("CHAT · ")
            tapped = await fakeha.tap(j.cfg, chat["tag"], "reply", text=REPLY, unlocked=True, post=j.post)
            reply_id = await accepted(ctx, tapped)
            assert sends(typed) == [REPLY]                                  # the direct route's fake types the text
            await step(ctx)
            await step(ctx, 60)
            open_chat = get_item(ctx.db, chat["id"])
            assert (open_chat["state"], open_chat["stream"]) == ("open", "blocking")   # and the chat stays open
            assert len(bodies(j.cfg)) == 1                                  # sent: no line
            other = blocking_chat(ctx, session=NIX, asker={"conductor": None})   # as an ordinary session's
            await due(ctx)
            assert names(fakeha.standing(j.cfg)[other["tag"]]) == ["later", "reply", "done", "open"]
            done_id = await accepted(ctx, await fakeha.tap(j.cfg, other["tag"], "done", post=j.post))
            await step(ctx)
            await step(ctx, 30)
            assert fakeha.standing(j.cfg) == {}                             # each card went with its button,
            assert len(bodies(j.cfg)) == 2                                  # and nothing more is posted
            assert j.posted == [fakeha.ANSWER_PATH] * 2 and j.reports == []
            return other, reply_id, done_id
    other, reply_id, done_id = run(go())
    message = stored_message(ctx.db, turn_key(f"app:ha:iphone:{reply_id}"))
    assert (message["chat_id"], message["from"], message["via"], message["device_id"], message["text"],
            message["delivery"]["state"]) == (chat["id"], "john", "ha", None, REPLY, "sent")
    closed = get_item(ctx.db, other["id"])
    assert (closed["state"], closed["stream"]) == ("done_for_now", None)
    assert get_item(ctx.db, chat["id"])["stream"] == "blocking"
    assert answers_rows(ctx) == [("ha", "message", "sent"), ("ha", "done", "applied")]
    assert [(record["verdict"], record["choice"], record["answer_id"]) for record in ha_answers(ctx)] == [
        ("accepted", "reply", reply_id), ("accepted", "done", done_id)]


async def answered_in_the_pane(ctx: Context, item: dict) -> None:
    """`item`'s card posted; then the item answered 2 in its pane at 14:21, and one step of the notifier."""
    await due(ctx)
    ctx.clock.t = CTX_NOW + 50                                              # 14:21:00
    now = ctx.clock.now()
    with txn(ctx.db):
        put_item(ctx.db, close(get_item(ctx.db, item["id"]), "resolved_elsewhere", "answered_in_pane", now,
                               ctx.cfg.tz, variant=1, key="2"), now, ctx.tag_key)
    await step(ctx)


def test_a_withdrawal_of_a_close_that_went_well_is_its_clear_alone(tmp_path):
    # John's J261 of 2026-12-21: "I do not ever want to receive notifications that an answer has been submitted."
    ctx, _ = ha_ctx(tmp_path)
    item = poll(ctx)
    tag = item["tag"]

    async def go():
        async with joined(ctx) as j:
            await answered_in_the_pane(ctx, item)
            card, clear = bodies(j.cfg)
            assert clear == {"v": 1, "op": "clear", "tag": tag}             # the clear, with no line before it
            assert fakeha.standing(j.cfg) == {}                             # nothing stands under the tag
            await step(ctx, 30); await step(ctx, 3600)
            assert len(bodies(j.cfg)) == 2 and j.posted == [] and j.reports == []   # once, and never a line
    run(go())
    row = notification(ctx.db, tag)
    assert (row["result"], row["count"], row["cleared_at"]) == ("cleared", 1, CTX_NOW + 50)
    assert nonce_states(ctx) == {"void"}
    assert get_item(ctx.db, item["id"])["notified"]["result"] == "cleared"


def test_a_withdrawals_replacement_and_clear_for_a_close_that_failed(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    item = poll(ctx)
    tag = item["tag"]

    async def go():
        async with joined(ctx) as j:
            await due(ctx)
            ctx.clock.t = CTX_NOW + 50                                      # 14:21:00
            now = ctx.clock.now()
            with txn(ctx.db):                                               # his answer refused, its question gone
                out = close(get_item(ctx.db, item["id"]), "refused", "refused", now, ctx.cfg.tz)
                put_item(ctx.db, {**out, "stream": stream_of(out, question_open=False)}, now, ctx.tag_key)
            await step(ctx)
            card, replacement, clear = bodies(j.cfg)
            assert replacement == {**card, "body": "Changed or answered at the terminal; nothing sent · 14:21",
                                   "level": "passive", "buttons": []}       # passive, with no button, under the title
            assert clear == {"v": 1, "op": "clear", "tag": tag}             # and then the clear
            assert fakeha.standing(j.cfg) == {}                             # nothing stands under the tag
            await step(ctx, 30)
            assert len(bodies(j.cfg)) == 3 and j.posted == [] and j.reports == []   # once
    run(go())
    row = notification(ctx.db, tag)
    assert (row["result"], row["count"], row["cleared_at"]) == ("cleared", 2, CTX_NOW + 50)
    assert nonce_states(ctx) == {"void"}
    assert get_item(ctx.db, item["id"])["notified"]["result"] == "cleared"


def test_a_voided_nonce(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    launched = launcher(ctx)
    item = poll(ctx)
    tag = item["tag"]

    async def go():
        async with joined(ctx) as j:
            await answered_in_the_pane(ctx, item)
            card = bodies(j.cfg)[0]
            status, response, fallback = await fakeha.tap(j.cfg, tag, "1", stale=True, post=j.post)
            assert (status, response["error"]["code"], response["notified"], fallback) == (
                409, "nonce_invalid", True, None)
            await step(ctx)
            line = bodies(j.cfg)[-1]
            assert len(bodies(j.cfg)) == 3 and fakeha.standing(j.cfg) == {tag: line}   # `Not sent` stands under the tag
            assert line == {**card, "body": "Not sent", "level": "passive", "buttons": []}
            await step(ctx, 30)
            assert len(bodies(j.cfg)) == 3 and j.reports == []              # and no card follows it: the item is closed
    run(go())
    assert launched == [] and answers_rows(ctx) == []
    assert get_item(ctx.db, item["id"])["state"] == "resolved_elsewhere"
    assert [record["verdict"] for record in ha_answers(ctx)] == ["nonce_invalid"]
    assert nonce_states(ctx) == {"void"} and notification(ctx.db, tag)["result"] == "replaced"


# What the gateway posts after a tap that it refused from H5 on, each body as its op and the number of its buttons:
# the line alone; the line and then a card of the item's; and, for an item answered elsewhere, the line and then the
# withdrawal's clear, with no line of the close's own (J261). The card after `expired` is the item's card again, which C7.3's H6
# paragraph sends after a nonce past its day (the fix wave's F5 with F9, and R3 of its round R), and that row fails
# without it. The card after `changed` is the changed item's own fresh notification (C7.8), which the same step
# queues with or without that paragraph: the card again after a tap of other words, and after a voided nonce, is held
# by `test_a_late_tap_of_an_old_card_while_a_fresh_one_stands` below and by the intake's own tests.
LINE, CARD, CLEAR = ("notify", 0), ("notify", 4), ("clear", 0)
POSTED_AFTER = {"replay": [], "expired": [LINE, CARD], "changed": [LINE, CARD], "answered": [LINE, CLEAR],
                "paused": [LINE], "unlock": [LINE], "needs_pane": [LINE]}
# The word of the `ha-refused` notice that a refusal for the secret, the host or the user raises (C7.4).
REFUSED_WORDS = {"secret": "secret", "host": "host", "user": "user", "no_user": "user"}


@pytest.mark.parametrize("how, status, code, line", [
    ("secret", 401, "ha_secret", "Not sent: hera refused the answer"),
    ("host", 403, "ha_source", "Not sent: hera refused the answer"),
    ("user", 403, "ha_user", "Not sent: hera refused the answer"),
    ("no_user", 403, "ha_user", "Not sent: hera refused the answer"),
    ("revoked", 403, "ha_device", "Not sent: hera refused the answer"),
    ("action", 400, "ha_action", "Not sent: hera refused the answer"),
    ("unknown_tag", 404, "unknown_tag", "Not sent: hera refused the answer"),
    ("replay", 409, "nonce_used", None),
    ("expired", 409, "nonce_expired", "Not sent"),
    ("changed", 409, "item_changed", "Not sent: the question changed"),
    ("answered", 409, "already_answered", "Not sent: already answered on Discord: 2"),
    ("paused", 503, "writes_disabled", "Not sent: answers paused on hera"),
    ("unlock", 422, "risky_needs_unlock", "Not sent"),
    ("needs_pane", 422, "needs_pane", "Not sent")])
def test_each_refusal_end_to_end(tmp_path, how, status, code, line):
    ctx, _ = ha_ctx(tmp_path)
    launched = launcher(ctx)
    item = poll(ctx, **({"risk": RISKY, **YES_NO} if how == "unlock" else {}))
    tag = item["tag"]
    under = UNKNOWN if how == "unknown_tag" else tag                        # the tag that the tap names
    from_h5 = how in POSTED_AFTER                                           # refused at the nonce or after it

    async def go():
        async with joined(ctx) as j:
            await due(ctx)
            (card,) = bodies(j.cfg)
            one = fakeha.button_of(j.cfg, tag, "1")["id"]
            tap = functools.partial(fakeha.tap, j.cfg, under, "1", post=j.post)
            now = ctx.clock.now()
            if how == "secret":                                             # each fault as its own task's test sets it
                tap = functools.partial(tap, secret="not the secret")
            elif how == "host":
                ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, host="192.168.1.20"))
            elif how == "user":
                tap = functools.partial(tap, user="stranger")
            elif how == "no_user":
                tap = functools.partial(tap, user=None)
            elif how == "revoked":
                with txn(ctx.db):
                    ctx.db.execute("UPDATE devices SET state = 'revoked' WHERE device_id = ?", (ctx.cfg.ha.iphone,))
            elif how == "action":
                tap = functools.partial(tap, action=one[:-1])               # its nonce one character short
            elif how == "unknown_tag":
                tap = functools.partial(tap, action=f"AINBOX:{UNKNOWN}:1:{'A' * 22}")
            elif how == "replay":
                await accepted(ctx, await tap())                            # the first delivery, taken
                tap = functools.partial(tap, stale=True)
            elif how == "expired":
                ctx.clock.t += 86400                                        # the card stands; its nonces' day is over
            elif how == "changed":                                          # changed, its nonces not yet voided
                rewritten(ctx, item, ask="Both files, or neither?")
            elif how == "answered":                                         # closed after its card, by Discord's 2
                rewritten(ctx, item, **close(get_item(ctx.db, item["id"]), "answered_on_discord",
                                             "answered_on_discord", now, ctx.cfg.tz))
                ctx.read_row = lambda qid: RouterRow(**router_row(status="recorded", reply=DISCORD, choice=2))
            elif how == "paused":
                ctx.cfg.kill_switch_path.write_text("")
            elif how == "unlock":                                           # as if issued for a button without it
                with txn(ctx.db):
                    ctx.db.execute("UPDATE ha_nonces SET auth = 0 WHERE choice = '1'")
                tap = functools.partial(tap, unlocked=True)
            else:
                assert how == "needs_pane"
                rewritten(ctx, item, marks={**item["marks"], "needs_pane": ANSWER_IN_PANE})
            since, posted = len(fakeha.calls(j.cfg)), len(bodies(j.cfg))
            got, response, fallback = await tap()
            assert (got, response["error"]["code"], response["notified"]) == (status, code, from_h5)
            assert fallback == (None if from_h5 else REFUSED)               # the automation adds a line only before H5
            await step(ctx)                                                 # one step of the notifier
            assert first_notify(j.cfg, under, since) == line
            after = bodies(j.cfg)[posted:]
            assert [(body["op"], len(body.get("buttons", []))) for body in after] == POSTED_AFTER.get(how, [])
            assert {body["tag"] for body in after} <= {tag} and j.reports == []
            return card, after, fakeha.standing(j.cfg)
    card, after, phone = run(go())
    automations = {"op": "notify", "tag": under, "title": "", "body": REFUSED, "level": "passive", "buttons": []}
    stored = get_item(ctx.db, item["id"])
    if not from_h5:                                                         # refused before the nonce was looked at:
        assert phone == ({tag: card} if how == "unknown_tag" else {}) | {under: automations}
        assert nonce_states(ctx) == {"unused"} and (stored["state"], stored["answer"]) == ("open", None)
        assert launched == [] and answers_rows(ctx) == []
        assert [record["verdict"] for record in ha_answers(ctx)] == ([] if how == "secret" else [code])
    elif how == "replay":                                                   # the first delivery said all there was
        assert phone == {} and len(launched) == 1 and stored["state"] == "answered"
        assert answers_rows(ctx) == [("ha", "answer", "recorded")]
        assert [record["verdict"] for record in ha_answers(ctx)] == ["accepted", "nonce_used"]
    else:
        assert launched == [] and answers_rows(ctx) == []                   # nothing was sent for the tap
        assert [(record["verdict"], record["answer_id"]) for record in ha_answers(ctx)] == [(code, None)]
        assert (after[0]["body"], after[0]["level"]) == (line, "passive")
        if how == "answered":                                               # the withdrawal's clear follows the line
            assert (after[1]["op"], phone, stored["state"]) == ("clear", {}, "answered_on_discord")
            assert nonce_states(ctx) == {"used", "void"}
        elif how in ("expired", "changed"):                                 # the item's card again, its buttons working
            again = after[1]
            assert phone == {tag: again} and (again["level"], names(again)) == ("passive", names(card))
            assert again["buttons"][0]["id"] != card["buttons"][0]["id"]    # with nonces of its own
            assert again["body"].startswith("Both files, or neither?" if how == "changed" else item["ask"])
            assert (stored["state"], stored["stream"]) == ("open", "blocking")
            # the card's own three nonces, and the tapped one where it was taken: one past its day never is
            assert sorted(row["state"] for row in ctx.db.execute(
                "SELECT state FROM ha_nonces WHERE state != 'void'")) == ["unused"] * 3 + ["used"] * (how == "changed")
        else:                                                               # the line stands, with no button
            assert phone == {tag: after[0]} and (stored["state"], stored["stream"]) == ("open", "blocking")
            assert nonce_states(ctx) == {"used", "void"}
    word = REFUSED_WORDS.get(how)
    notice = get_item(ctx.db, "pipe:ha-refused:1")
    assert (notice and notice["ask"]) == (word and f"Notification answer refused: {word}")


def test_a_late_tap_of_an_old_card_while_a_fresh_one_stands(tmp_path):
    # C7.3's H6 paragraph, on the case the fix wave's F5 was found on: the item changes, its fresh card takes the old
    # one's place and voids its nonces, and a tap of the old card's button then arrives late. The identifier goes as
    # it stands (`action`), since `stale` would find the fresh card's button, the newest that carries the name.
    ctx, _ = ha_ctx(tmp_path)
    launched = launcher(ctx)
    item = poll(ctx)
    tag = item["tag"]

    async def go():
        async with joined(ctx) as j:
            await due(ctx)
            (old,) = bodies(j.cfg)
            rewritten(ctx, item, ask="Both files, or neither?")
            await step(ctx)
            fresh = bodies(j.cfg)[-1]                                       # the changed item's own card is posted,
            assert len(bodies(j.cfg)) == 2 and fakeha.standing(j.cfg) == {tag: fresh}   # and stands
            assert names(fresh) == names(old) and fresh["body"].startswith("Both files, or neither?")
            status, response, fallback = await fakeha.tap(j.cfg, tag, "1", action=old["buttons"][0]["id"], post=j.post)
            assert (status, response["error"]["code"], response["notified"], fallback) == (
                409, "nonce_invalid", True, None)
            assert fakeha.standing(j.cfg) == {tag: fresh}                   # no button of what stands: nothing removed
            await step(ctx)
            after = bodies(j.cfg)[2:]                                       # the line, and then the item's card again
            assert [(body["op"], len(body.get("buttons", []))) for body in after] == [LINE, CARD]
            line, again = after
            assert line == {**fresh, "body": "Not sent", "level": "passive", "buttons": []}
            assert (again["level"], names(again)) == ("passive", names(fresh))
            assert again["body"] == fresh["body"] and fakeha.standing(j.cfg) == {tag: again}   # the phone ends on it,
            ids = [[button["id"] for button in body["buttons"][:3]] for body in (old, fresh, again)]
            assert len({one for three in ids for one in three}) == 9        # with nonces of its own,
            await step(ctx, 30)
            assert len(bodies(j.cfg)) == 4 and launched == []               # once, and nothing was sent for the tap
            answer_id = await accepted(ctx, await fakeha.tap(j.cfg, tag, "1", post=j.post))   # and its buttons work
            await step(ctx)
            assert fakeha.standing(j.cfg) == {} and len(bodies(j.cfg)) == 4 and j.reports == []
            return answer_id
    answer_id = run(go())
    (call,) = launched
    assert json.loads(call[1])["message"] == f"app:ha:iphone:{answer_id}"
    assert get_item(ctx.db, item["id"])["state"] == "answered"
    assert [(record["verdict"], record["answer_id"]) for record in ha_answers(ctx)] == [
        ("nonce_invalid", None), ("accepted", answer_id)]
    assert sorted(row["state"] for row in ctx.db.execute("SELECT state FROM ha_nonces WHERE state != 'void'")) == [
        "used"]                                                             # the answer's own; every other is void


def test_a_report_shows_ha_limit_and_ha_down(tmp_path):
    ctx, _ = ha_ctx(tmp_path)

    async def go():
        async with joined(ctx) as j:
            arrived = ctx.clock.now()
            assert await fakeha.report(j.cfg, "rate_limited", RATE_LIMIT, post=j.post) == 200
            assert Notices(ctx).open_checks() & {"ha-limit", "ha-down"} == {"ha-limit"}   # the relay's limit
            await step(ctx)
            assert ctx.notifier.health(ctx.clock.now())["state"] == "ok"    # which is no outage
            assert await fakeha.report(j.cfg, "notify_failed", post=j.post) == 200
            await step(ctx)
            health = ctx.notifier.health(ctx.clock.now())
            assert (health["state"], health["since"]) == ("down", ts(arrived))   # a failed notify: `down`
            assert Notices(ctx).open_checks() & {"ha-limit", "ha-down"} == {"ha-limit", "ha-down"}
            await step(ctx, 20)
            limit = get_item(ctx.db, "pipe:ha-limit:1")
            (card,) = bodies(j.cfg)                                         # the limit's notice is posted,
            assert (card["tag"], card["level"]) == (limit["tag"], "time-sensitive")
            await due(ctx)                                                  # 40 s after `ha-down` opened, the 20 s of
            assert get_item(ctx.db, "pipe:ha-down:1")["stream"] is not None   # a notice long over and it still open,
            assert bodies(j.cfg) == [card]                                  # `ha-down`'s was never sent (C7.8)
            assert fakeha.standing(j.cfg) == {limit["tag"]: card}
            assert j.posted == [fakeha.REPORT_PATH] * 2 and j.reports == []
            return [entry for entry in fakeha.calls(j.cfg) if "report" in entry]
    reports = run(go())
    assert [(entry["report"], entry["status"], entry["response"]) for entry in reports] == [
        ({"kind": "rate_limited", "detail": RATE_LIMIT}, 200, {"ok": True}),
        ({"kind": "notify_failed", "detail": ""}, 200, {"ok": True})]
    assert get_item(ctx.db, "pipe:ha-limit:1")["ask"] == "Home Assistant's limit: 0 of 500 today"
    assert get_item(ctx.db, "pipe:ha-down:1")["ask"] == "Notifications down: Home Assistant unreachable since 14:20"
    kinds = [json.loads(row["body"])["kind"] for row in ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-report' "
                                                                       "ORDER BY seq")]
    assert kinds == ["rate_limited", "notify_failed"]


def test_a_rate_limited_report_that_names_no_rate_limit_is_ha_down_alone(tmp_path):
    # Ruling 6 (C7.4, CC-60): the companion app's every warning is reported `rate_limited`, and only one whose detail
    # names the rate limit is the relay's limit; any other is a notify that failed.
    ctx, _ = ha_ctx(tmp_path)

    async def go():
        async with joined(ctx) as j:
            arrived = ctx.clock.now()
            assert await fakeha.report(j.cfg, "rate_limited", "Timeout sending to Dev iPhone", post=j.post) == 200
            await step(ctx)
            health = ctx.notifier.health(ctx.clock.now())
            assert (health["state"], health["since"]) == ("down", ts(arrived))
            assert Notices(ctx).open_checks() & {"ha-limit", "ha-down"} == {"ha-down"}   # `down`, and no limit's notice
            await due(ctx)
            assert fakeha.calls(j.cfg)[1:] == [] and j.posted == [fakeha.REPORT_PATH]   # and nothing is posted for it
    run(go())
    assert get_item(ctx.db, "pipe:ha-limit:1") is None
    assert get_item(ctx.db, "pipe:ha-down:1")["ask"] == "Notifications down: Home Assistant unreachable since 14:20"
    assert [json.loads(row["body"])["kind"] for row in ctx.db.execute(
        "SELECT body FROM audit WHERE op = 'ha-report' ORDER BY seq")] == ["rate_limited"]


async def refusing(body: bytes) -> None:
    """The notifier's post while the fake is stopped: no connection is made."""
    raise NotAccepted("connect")


def test_stopping_the_fake_is_home_assistant_unreachable(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    item = poll(ctx)
    summary = summary_tag(ctx.tag_key)

    async def go():
        async with joined(ctx) as j:
            ctx.notifier.ha.post = refusing                             # the fake is stopped
            await due(ctx)
            for dt in (5, 10, 20, 40, 45):
                await step(ctx, dt)                                         # 120 s of unaccepted posts
            down = get_item(ctx.db, "pipe:ha-down:1")
            assert down["stream"] is not None                               # `ha-down`
            assert down["ask"] == "Notifications down: Home Assistant unreachable since 14:20"
            assert ctx.notifier.health(ctx.clock.now())["state"] == "down" and ctx.notifier.ha.outage()
            assert fakeha.calls(j.cfg) == [] and fakeha.standing(j.cfg) == {}   # nothing reached the phone
            await due(ctx)                                                  # `ha-down` has been open 20 s and more,
            # and is not queued, as a notice of any other check would be: it is never sent to Home Assistant (C7.8)
            assert [(row["what"], row["tag"]) for row in ctx.notifier.sender.queued()] == [("summary", summary)]
            assert get_item(ctx.db, item["id"])["notified"]["result"] == "summarized"
            ctx.notifier.ha.post = j.to_fake                            # restored
            await step(ctx, 60)
            (arrived,) = bodies(j.cfg)                                      # the summary arrives,
            assert (arrived["tag"], arrived["title"], arrived["body"], arrived["level"], names(arrived)) == (
                summary, "Agent inbox", "1 blocking item from hera", "active", ["open"])
            assert fakeha.standing(j.cfg) == {summary: arrived}
            assert ctx.notifier.health(ctx.clock.now())["state"] == "ok"    # and `ha-down` clears
            assert not ctx.notifier.ha.outage() and j.posted == [] and j.reports == []
    run(go())
    down = get_item(ctx.db, "pipe:ha-down:1")
    assert (down["state"], down["stream"]) == ("cleared", None)
    assert "ha-down" not in Notices(ctx).open_checks()
    assert notification(ctx.db, summary)["result"] == "sent"
    assert notification(ctx.db, item["tag"])["result"] == "summarized"      # the item's own card never went,
    assert get_item(ctx.db, item["id"])["state"] == "open"                  # and it waits in the app
