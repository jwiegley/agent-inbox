# gateway/tests/test_e2e_dialog.py
"""Every dialog path, end to end on the fixture fleet (Task 14 of the dialog plan): the development gateway's context
over a copy of the director's commit that AGENT_INBOX_DIALOG_COMMIT names (`dialog_config`), the fleet up and scanned
once (`dialog`), and the engine ticked once (`begun`), a device enrolled, and each path taken through the signed API
with a hold of 0, its receipt waited for (`settled`), the fleet's stores checked for anything bound for Discord
(`nothing_posted`) and the fleet brought down after it."""
import asyncio
import json
import os
import subprocess
import time
import uuid
from contextlib import closing, contextmanager
from dataclasses import dataclass
from pathlib import Path

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.clock import ts
from agent_inbox.config import Config
from agent_inbox.context import Context
from agent_inbox.devfleet import fleet, talkback
from agent_inbox.devfleet.panes import IDLE
from agent_inbox.devfleet.talkback import scripted_reply
from agent_inbox.launch import development_env
from agent_inbox.routercopy import current
from agent_inbox.server import build_context
from agent_inbox.shape.pages import MISSED_MENU_AFTER_S
from agent_inbox.store import get_item, get_messages, open_store
from tests.helpers import (client_for, dialog_config, enrol, nothing_posted, open_ids, run, settled, signed, until,
                           until_sync)
from tests.test_e2e import begun

pytestmark = pytest.mark.hera

SESSION_IDS = {fixture.title: fixture.id for fixture in fleet.FLEET}
MENU_ID, PROSE_ID, PERMISSION_ID = SESSION_IDS["dev-menu"], SESSION_IDS["dev-prose"], SESSION_IDS["dev-permission"]
STQ = "stq:dev-steward:dev-1"
TICKED_WITHIN_S = 30.0  # the engine's ticks that wait on the fleet: a reply matched, an answer applied
TICK_POLL_S = 0.2


@dataclass
class Dialog:
    cfg: Config
    ctx: Context


@contextmanager
def dialog(tmp_path: Path):
    """The fixture fleet up on the director's commit (`dialog_config`) and scanned once, and the development gateway's
    context over it. After a test that passed, the fleet's stores hold nothing bound for Discord (`nothing_posted`);
    the fleet is brought down after the test, pass, fail or skip, and the context's store closed."""
    cfg, _ = dialog_config(tmp_path)
    ctx = None
    try:
        fleet.scan(cfg)
        ctx = build_context(cfg)
        yield Dialog(cfg, ctx)
        nothing_posted(cfg)
    finally:
        fleet.down(cfg)
        if ctx is not None:
            ctx.db.close()  # the store build_context opened, which the collector would close under a warning


def pane_keys(cfg: Config, title: str, *typed: str) -> None:
    """`typed` sent to the fixture session's pane by `tmux send-keys`, on the fleet's own server."""
    target = next(row["tmux_session"] for row in fleet_rows(cfg) if row["title"] == title)
    subprocess.run(["tmux", "send-keys", "-t", target, *typed], env={**os.environ, **development_env(cfg)},
                   check=True, timeout=10)


def fleet_rows(cfg: Config) -> list[dict]:
    return json.loads((cfg.state_dir / "fleet" / "fleet.json").read_text())["sessions"]


def begin(d: Dialog) -> str:
    """The engine begun as a serving gateway begins (`begun`: the catalog read, the startup and one tick), and a device
    enrolled: its id."""
    run(begun(d.ctx))
    return enrol(d.ctx)


async def post(c, d: Dialog, device: str, path: str, body: dict, status: int = 202) -> dict:
    """`body` posted to `path`, signed by the device; its JSON, once its status is `status`."""
    r = await signed(c, "POST", path, body=json.dumps(body).encode(), keyid=device + ".sig", scalar=1,
                     created=int(d.ctx.clock.now()))
    got = await r.json()
    assert r.status == status, got
    return got


def new_id() -> str:
    return str(uuid.uuid4())


def answer_body(ctx: Context, item: dict, choice: str, answer_id: str) -> dict:
    """C3.3's body of an answer by `choice`, given now on the screen, held 0 ms."""
    return {"answer_id": answer_id, "choice": choice, "condition": None, "display_digest": item["display_digest"],
            "given_at": ts(ctx.clock.now()), "hold_ms": 0, "outbox": False, "path": "screen"}


def message_body(text: str, message_id: str) -> dict:
    return {"message_id": message_id, "text": text, "as_command": False, "confirm": None, "hold_ms": 0}


def messages(ctx: Context, chat_id: str) -> list[dict]:
    """The chat's messages, oldest first."""
    return list(reversed(get_messages(ctx.db, chat_id, None, 50)[0]))


def by(ctx: Context, chat_id: str, sender: str) -> list[dict]:
    return [m for m in messages(ctx, chat_id) if m["from"] == sender]


async def one_tick(ctx: Context) -> None:
    """The catalog and the sessions' own calls read, and the engine ticked once, as the serving gateway's loops do."""
    await ctx.catalog.refresh_local()
    await ctx.pinative.refresh_local()
    await ctx.engine.tick()


async def ticked(ctx: Context, done, timeout_s: float = TICKED_WITHIN_S) -> None:
    """`one_tick` again and again until `done()`."""
    async with asyncio.timeout(timeout_s):
        while True:
            await one_tick(ctx)
            if done():
                return
            await asyncio.sleep(TICK_POLL_S)


class Ahead:
    """The wall clock `by` seconds on, its monotonic reading the system's."""

    def __init__(self, by: float) -> None:
        self.by = by

    def now(self) -> float:
        return time.time() + self.by

    def monotonic(self) -> float:
        return time.monotonic()


def transcript_records(cfg: Config, title: str) -> list[dict]:
    row = next(row for row in fleet_rows(cfg) if row["title"] == title)
    return [json.loads(line) for line in Path(row["transcript_path"]).read_text().splitlines()]


def transcript_text(cfg: Config, title: str) -> str:
    """Every text of the fixture session's transcript, each record's content decoded, one per line: its prompts, its
    tool results and its turns."""
    texts = []
    for record in transcript_records(cfg, title):
        content = record["message"]["content"]
        for block in [content] if isinstance(content, str) else content:
            if isinstance(block, str):
                texts.append(block)
            elif isinstance(block.get("text"), str):
                texts.append(block["text"])
            elif isinstance(block.get("content"), str):
                texts.append(block["content"])
    return "\n".join(texts)


def prompts(cfg: Config, title: str) -> list[str]:
    """The human prompts of the fixture session's transcript: what was typed into its composer and submitted, each
    once for each time it was sent."""
    return [record["message"]["content"] for record in transcript_records(cfg, title)
            if record["type"] == "user" and isinstance(record["message"]["content"], str)]


def tool_results(cfg: Config, title: str) -> list[str]:
    """The texts of the tool results in the fixture session's transcript: what each menu or dialog was answered."""
    return [block["content"] for record in transcript_records(cfg, title)
            if isinstance(record["message"]["content"], list)
            for block in record["message"]["content"] if block.get("type") == "tool_result"]


def sends(ctx: Context, text: str) -> int:
    """How many sends of the direct route typed `text`: its rows of `conductor_sends` whose prompt is the text."""
    return ctx.db.execute("SELECT COUNT(*) FROM conductor_sends WHERE prompt = ?", (text,)).fetchone()[0]


async def asked_by(d: Dialog, session_id: str) -> str:
    """The id of the session's open question, a call of its own as the gateway's reader found it, once a tick has made
    it: dev-permission's a while after its dialog came, as a Codex call's is."""
    def asked() -> list[str]:
        return [i for i in open_ids(d.ctx) if i.startswith("page:")
                and get_item(d.ctx.db, i)["asker"]["session_id"] == session_id]

    await ticked(d.ctx, asked)
    return asked()[0]


async def answer_menu(d: Dialog) -> None:
    """The menu answered in its pane, its first option, which leaves the session idle at its prompt (`panes`), and its
    question closed by the engine's ticks."""
    asked = await asked_by(d, MENU_ID)
    pane_keys(d.cfg, "dev-menu", "Enter")
    await until(lambda: talkback.read_live(d.cfg.state_dir, MENU_ID).get("substate") == IDLE, timeout=10)
    await ticked(d.ctx, lambda: get_item(d.ctx.db, asked)["state"] != "open")


def test_chat_with_a_session_john_opened(tmp_path):  # the direct route, no R6 needed
    with dialog(tmp_path) as d:
        device = begin(d)
        message_id = new_id()

        async def go():
            async with client_for(build_app(d.ctx)) as c:
                opened = await post(c, d, device, "/v1/chats", {"session": PROSE_ID}, 200)
                chat_id = opened["chat_id"]
                assert chat_id == f"chat:{PROSE_ID}"
                await post(c, d, device, f"/v1/chats/{chat_id}/messages",
                           message_body("Append speed most.", message_id))
                await settled(d.ctx, device, message_id)
                await ticked(d.ctx, lambda: by(d.ctx, chat_id, "john")[-1]["delivery"]["state"] == "replied")
                return chat_id

        chat_id = run(go())
        john, agent = by(d.ctx, chat_id, "john"), by(d.ctx, chat_id, "agent")
        assert john[-1]["text"] == "Append speed most."
        assert john[-1]["delivery"]["state"] == "replied" and agent[-1]["text"] == scripted_reply("dev-prose", 0)
        assert "> Append speed most." in fleet.capture(d.cfg, "dev-prose")


def test_a_prose_question_is_answered_in_its_chat(tmp_path):
    with dialog(tmp_path) as d:
        device = begin(d)
        chat_id = f"chat:{PROSE_ID}"
        # no page of dev-prose's: the two sessions that ask by a call of their own have one each
        assert chat_id in open_ids(d.ctx) and not [i for i in open_ids(d.ctx) if i.startswith("page:") and
                                                   get_item(d.ctx.db, i)["asker"]["session_id"] == PROSE_ID]
        assert get_item(d.ctx.db, chat_id)["chat"]["turn"] == "john"
        message_id = new_id()

        async def go():
            async with client_for(build_app(d.ctx)) as c:
                await post(c, d, device, f"/v1/chats/{chat_id}/messages",
                           message_body("Speed, since a clean stop flushes.", message_id))
                await settled(d.ctx, device, message_id)
                await ticked(d.ctx, lambda: by(d.ctx, chat_id, "john")[-1]["delivery"]["state"] == "replied")

        run(go())
        assert by(d.ctx, chat_id, "agent")[-1]["text"] == scripted_reply("dev-prose", 0)
        assert get_item(d.ctx.db, chat_id)["chat"]["turn"] == "john"


def test_send_again_after_a_menu_refused_the_message(tmp_path):
    with dialog(tmp_path) as d:
        device = begin(d)
        first, again = new_id(), new_id()

        async def go():
            async with client_for(build_app(d.ctx)) as c:
                chat_id = (await post(c, d, device, "/v1/chats", {"session": MENU_ID}, 200))["chat_id"]
                await post(c, d, device, f"/v1/chats/{chat_id}/messages", message_body("Keep it strict.", first))
                refused = await settled(d.ctx, device, first)
                (john,) = by(d.ctx, chat_id, "john")
                assert (refused["state"], john["delivery"]["state"], john["delivery"]["line"],
                        john["delivery"]["resend"]) == (
                    "held_unsent", "held_unsent", "Not sent: a menu or a draft is open in the session", True)
                await answer_menu(d)
                await d.ctx.catalog.refresh_local()
                await post(c, d, device, f"/v1/chats/{chat_id}/messages/{first}/resend",
                           {"resend_id": again, "hold_ms": 0})
                sent = await settled(d.ctx, device, again)
                assert sent["state"] == "sent", sent
                await ticked(d.ctx, lambda: by(d.ctx, chat_id, "john")[-1]["delivery"]["state"] == "replied")
                return chat_id

        chat_id = run(go())
        john = by(d.ctx, chat_id, "john")
        assert [(m["message_id"], m["text"]) for m in john] == [(first, "Keep it strict."), (again, "Keep it strict.")]
        assert by(d.ctx, chat_id, "agent")[-1]["text"] == scripted_reply("dev-menu", 0)


def test_the_steward_answer_is_applied_never_uncertain(tmp_path):
    with dialog(tmp_path) as d:
        device = begin(d)
        answer_id = new_id()
        receipts = []

        def applied() -> bool:
            row = d.ctx.db.execute("SELECT receipt FROM answers WHERE device_id = ? AND answer_id = ?",
                                   (device, answer_id)).fetchone()
            receipts.append(json.loads(row["receipt"])["state"])
            return receipts[-1] not in ("held", "sending", "sent")

        async def go():
            # DECISIONS.md stamps a line with its second alone: a line of the second in which the question was asked
            # reads as one before it.
            await asyncio.sleep(1)
            async with client_for(build_app(d.ctx)) as c:
                await post(c, d, device, f"/v1/items/{STQ}/answer",
                           answer_body(d.ctx, get_item(d.ctx.db, STQ), "B", answer_id))
                await settled(d.ctx, device, answer_id)
                await ticked(d.ctx, applied)

        run(go())
        receipt = json.loads(d.ctx.db.execute("SELECT receipt FROM answers WHERE answer_id = ?",
                                              (answer_id,)).fetchone()["receipt"])
        assert "uncertain" not in receipts
        # Delivered is one thing, applied another (C8.17; J99): the answer's delivery closes the item, and the
        # steward's own word adds to the receipt. Its reply's `applied` line comes with the line of DECISIONS.md,
        # so the receipt names that line.
        assert (receipt["state"], receipt["code"], receipt["text"]) == (
            "applied", "recorded", "Sent to dev-steward, recorded as D-3")
        item = get_item(d.ctx.db, STQ)
        assert (item["state"], item["answer"]["decision"]) == ("answered", "D-3")
        # amended for Task 12a of the dashboard plan: the file's last line, after the two decisions the fleet seeds
        decisions = (d.cfg.state_dir / "fleet" / "conductor" / "dev-steward" / "DECISIONS.md").read_text()
        assert decisions.splitlines()[-1].startswith("D-3 ") and " dev-1 " in decisions.splitlines()[-1]


def test_no_missed_menu_until_three_minutes_after_the_menu_s_question_was_last_open(tmp_path):
    # §4.3 row 19's timer, end to end: it counts from the last tick that saw the menu's question open, not from the
    # session's entering its menu. The session's substate is held at `interactive-menu` across the answer, as a real
    # session's can lag one, so that only the timer keeps the `menu:` item away, and then lets it through.
    with dialog(tmp_path) as d:
        begin(d)  # the first tick: dev-menu in its menu, its question open
        wall = d.ctx.clock

        def menus() -> list[str]:
            return [i for i in open_ids(d.ctx) if i.startswith("menu:")]

        async def go():
            asked = await asked_by(d, MENU_ID)
            d.ctx.clock = Ahead(MISSED_MENU_AFTER_S + 20.0)  # past the three minutes since it entered its menu
            await one_tick(d.ctx)  # the question still open: the last tick that sees it asking
            assert menus() == []
            d.ctx.clock = wall
            await answer_menu(d)
            talkback.write_live(d.cfg.state_dir, MENU_ID, substate="interactive-menu")
            d.ctx.clock = Ahead(MISSED_MENU_AFTER_S + 20.0)
            await one_tick(d.ctx)  # no question now, and the session still reads in its menu
            assert get_item(d.ctx.db, asked)["state"] == "resolved_elsewhere" and menus() == []
            d.ctx.clock = Ahead(MISSED_MENU_AFTER_S + 20.0 + 120.0)
            await one_tick(d.ctx)
            assert menus() == []  # two minutes after the question was last seen: not yet
            d.ctx.clock = Ahead(MISSED_MENU_AFTER_S + 20.0 + MISSED_MENU_AFTER_S + 5.0)
            await one_tick(d.ctx)

        run(go())
        assert menus() == [f"menu:{MENU_ID}"]  # three minutes after it: a menu the scanner missed
        assert get_item(d.ctx.db, f"menu:{MENU_ID}")["asker"]["session_id"] == MENU_ID
