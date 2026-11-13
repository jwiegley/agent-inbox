# gateway/tests/test_e2e_dialog.py
"""Every dialog path, end to end on the fixture fleet (Task 14 of the dialog plan): the development gateway's context
over a copy of the director's commit that AGENT_INBOX_DIALOG_COMMIT names (`dialog_config`), the fleet up, scanned
twice, a second apart (`dialog`), and the engine ticked once (`begun`), a device enrolled, and each path taken through the signed API with a hold of 0,
its receipt waited for (`settled`) and the fleet brought down after it. The direct route's paths need R1 and R2 alone;
those marked `needs_r6r8` skip while the copy's capabilities lack the flag each names (C8.9)."""
import asyncio
import json
import time
import uuid
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.clock import ts
from agent_inbox.config import Config
from agent_inbox.context import Context
from agent_inbox.devfleet import fleet, talkback
from agent_inbox.devfleet.panes import ALWAYS_ALLOW_TRIPWIRE, IDLE, MENU_CLARIFY_REPLY
from agent_inbox.devfleet.talkback import scripted_reply
from agent_inbox.server import build_context
from agent_inbox.store import get_item, get_messages
from tests.helpers import client_for, dialog_config, enrol, open_ids, run, settled, signed, until
from tests.test_e2e import begun

pytestmark = pytest.mark.hera

SESSION_IDS = {fixture.title: fixture.id for fixture in fleet.FLEET}
MENU_ID, PROSE_ID, PERMISSION_ID = SESSION_IDS["dev-menu"], SESSION_IDS["dev-prose"], SESSION_IDS["dev-permission"]
STQ = "stq:dev-steward:dev-1"
TICKED_WITHIN_S = 30.0  # the engine's ticks that wait on the fleet: a reply matched, an answer applied
TICK_POLL_S = 0.2
PASSES_APART_S = 1.1  # a pass's `completed_at` is stamped in whole seconds: the second's must be later than a row's


@dataclass
class Dialog:
    cfg: Config
    ctx: Context
    rows: dict[str, str | None]  # the router row that the scan gave for each session that asks, by its title


@contextmanager
def dialog(tmp_path: Path, needs: str | None = None):
    """The fixture fleet up on the director's commit (`dialog_config`), skipped while its capabilities lack `needs`,
    scanned twice, and the development gateway's context over it; the fleet brought down after the test, pass, fail
    or skip, and the context's store closed."""
    cfg, caps = dialog_config(tmp_path)
    ctx = None
    try:
        if needs is not None and not getattr(caps, needs):
            pytest.skip(f"the approved router copy lacks {needs} (C8.9)")
        # Two passes, as the fleet's loop makes them: a permission dialog is John's only once a pass has completed
        # after the one that registered it, the scanner's standing policy having had its turn (§4.3 rows 6 to 8).
        fleet.scan(cfg)
        time.sleep(PASSES_APART_S)
        asked = [entry["session"]["title"] for entry in fleet.questions(cfg)]
        rows = dict(zip(asked, fleet.scan(cfg)))
        ctx = build_context(cfg)
        yield Dialog(cfg, ctx, rows)
    finally:
        fleet.down(cfg)
        if ctx is not None:
            ctx.db.close()  # the store build_context opened, which the collector would close under a warning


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
    """The catalog read and the engine ticked once, as the serving gateway's loops do."""
    await ctx.catalog.refresh_local()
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


def transcript_text(cfg: Config, title: str) -> str:
    """Every text of the fixture session's transcript, each record's content decoded, one per line: its prompts, its
    tool results and its turns."""
    row = next(row for row in json.loads((cfg.state_dir / "fleet" / "fleet.json").read_text())["sessions"]
               if row["title"] == title)
    texts = []
    for line in Path(row["transcript_path"]).read_text().splitlines():
        content = json.loads(line)["message"]["content"]
        for block in [content] if isinstance(content, str) else content:
            if isinstance(block, str):
                texts.append(block)
            elif isinstance(block.get("text"), str):
                texts.append(block["text"])
            elif isinstance(block.get("content"), str):
                texts.append(block["content"])
    return "\n".join(texts)


async def answer_menu(c, d: Dialog, device: str, choice: str = "1") -> None:
    """The menu's card answered by `choice` through R1, its receipt `recorded`, and the menu's answer written by its
    pane, which leaves the session idle at its prompt (`panes`)."""
    item_id = f"qna:{d.rows['dev-menu']}"
    answer_id = new_id()
    await post(c, d, device, f"/v1/items/{item_id}/answer",
               answer_body(d.ctx, get_item(d.ctx.db, item_id), choice, answer_id))
    receipt = await settled(d.ctx, device, answer_id)
    assert receipt["state"] == "recorded", receipt
    await until(lambda: talkback.read_live(d.cfg.state_dir, MENU_ID).get("substate") == IDLE, timeout=10)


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
        # no page of dev-prose's: the permission dialog pages as one where the copy lacks R8's parse, as at 38a1822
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
                await answer_menu(c, d, device, "1")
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
            async with client_for(build_app(d.ctx)) as c:
                await post(c, d, device, f"/v1/items/{STQ}/answer",
                           answer_body(d.ctx, get_item(d.ctx.db, STQ), "B", answer_id))
                await settled(d.ctx, device, answer_id)
                await ticked(d.ctx, applied)

        run(go())
        receipt = json.loads(d.ctx.db.execute("SELECT receipt FROM answers WHERE answer_id = ?",
                                              (answer_id,)).fetchone()["receipt"])
        assert "uncertain" not in receipts
        assert receipt["text"] == "✓ Applied" and get_item(d.ctx.db, STQ)["state"] == "answered"
        decisions = (d.cfg.state_dir / "fleet" / "conductor" / "dev-steward" / "DECISIONS.md").read_text()
        assert decisions.startswith("D-1 ") and "dev-1" in decisions


def test_no_missed_menu_after_the_menu_is_answered(tmp_path):
    with dialog(tmp_path) as d:
        device = begin(d)

        async def go():
            async with client_for(build_app(d.ctx)) as c:
                await answer_menu(c, d, device, "1")
            await one_tick(d.ctx)
            d.ctx.clock = Ahead(200.0)  # the engine's clock 200 s on, past MISSED_MENU_AFTER_S
            await one_tick(d.ctx)
            await one_tick(d.ctx)

        run(go())
        assert not [i for i in open_ids(d.ctx) if i.startswith("menu:")]
        assert get_item(d.ctx.db, f"menu:{MENU_ID}") is None


@pytest.mark.needs_r6r8
def test_reply_on_the_menu_types_into_its_field(tmp_path):
    with dialog(tmp_path, "r6") as d:
        device = begin(d)
        menu_item = f"qna:{d.rows['dev-menu']}"
        message_id = new_id()

        async def go():
            async with client_for(build_app(d.ctx)) as c:
                item = get_item(d.ctx.db, menu_item)
                await post(c, d, device, f"/v1/items/{menu_item}/reply",
                           {"message_id": message_id, "text": "Rename the columns only.",
                            "display_digest": item["display_digest"], "hold_ms": 0})
                receipt = await settled(d.ctx, device, message_id)
                assert receipt["state"] == "recorded", receipt

        run(go())
        assert get_item(d.ctx.db, menu_item)["reason"]["text"] == "Answered (text)"
        assert '="Rename the columns only."' in transcript_text(d.cfg, "dev-menu")


@pytest.mark.needs_r6r8
def test_chat_on_the_menu_continues_in_the_sessions_chat(tmp_path):
    with dialog(tmp_path, "r6") as d:
        device = begin(d)
        menu_item = f"qna:{d.rows['dev-menu']}"
        chat_id = f"chat:{MENU_ID}"
        message_id = new_id()

        async def go():
            async with client_for(build_app(d.ctx)) as c:
                item = get_item(d.ctx.db, menu_item)
                accepted = await post(c, d, device, f"/v1/items/{menu_item}/chat",
                                      {"message_id": message_id, "display_digest": item["display_digest"],
                                       "text": None, "as_command": False, "hold_ms": 0})
                assert accepted["chat_id"] == chat_id
                receipt = await settled(d.ctx, device, message_id)
                assert receipt["state"] == "recorded", receipt
                await ticked(d.ctx, lambda: len(by(d.ctx, chat_id, "agent")) >= 2)
                return item

        item = run(go())
        assert get_item(d.ctx.db, menu_item)["reason"]["text"] == "Continued in the chat"
        asked, followed = by(d.ctx, chat_id, "agent")[:2]
        assert asked["text"] == item["ask"]
        # the follow-up turn, as the copy's continuation poll reads it: the whole of the menu's turn, whose text before
        # the call comes first, and Claude's question after the answer last
        assert followed["text"].endswith(MENU_CLARIFY_REPLY)
        assert MENU_CLARIFY_REPLY == "What would you like to clarify about the policy?"


@pytest.mark.needs_r6r8
@pytest.mark.parametrize("choice", ["1", "3"])
def test_permission_yes_and_no(tmp_path, choice):
    with dialog(tmp_path, "r8") as d:
        device = begin(d)
        item_id = f"qna:{d.rows['dev-permission']}"
        answer_id = new_id()

        async def go():
            async with client_for(build_app(d.ctx)) as c:
                await post(c, d, device, f"/v1/items/{item_id}/answer",
                           answer_body(d.ctx, get_item(d.ctx.db, item_id), choice, answer_id))
                receipt = await settled(d.ctx, device, answer_id)
                assert receipt["state"] == "recorded", receipt

        run(go())
        assert get_item(d.ctx.db, item_id)["state"] == "answered"
        assert talkback.read_live(d.cfg.state_dir, PERMISSION_ID)["substate"] == "idle-at-empty-prompt"
        assert not (d.cfg.state_dir / "fleet" / ALWAYS_ALLOW_TRIPWIRE).exists()


@pytest.mark.needs_r6r8
def test_no_then_chat_reaches_the_agent(tmp_path):
    with dialog(tmp_path, "no_then_chat") as d:
        device = begin(d)
        item_id = f"qna:{d.rows['dev-permission']}"
        chat_id = f"chat:{PERMISSION_ID}"
        message_id = new_id()
        text = "Run only the fast tests."

        async def go():
            async with client_for(build_app(d.ctx)) as c:
                item = get_item(d.ctx.db, item_id)
                await post(c, d, device, f"/v1/items/{item_id}/chat",
                           {"message_id": message_id, "display_digest": item["display_digest"], "text": text,
                            "as_command": False, "hold_ms": 0})
                receipt = await settled(d.ctx, device, message_id)
                assert receipt["state"] == "recorded", receipt
                await ticked(d.ctx, lambda: len(by(d.ctx, chat_id, "agent")) >= 2)

        run(go())
        assert get_item(d.ctx.db, item_id)["reason"]["text"] == "Answered 3, then chat"
        asked, john, replied = messages(d.ctx, chat_id)
        assert (asked["from"], john["from"], replied["from"]) == ("agent", "john", "agent")
        assert (john["message_id"], john["text"]) == (message_id, text)
        # typed into the No row, or sent after it by the direct route
        assert replied["text"] in (f"Understood: {text}", scripted_reply("dev-permission", 0))
        assert not (d.cfg.state_dir / "fleet" / ALWAYS_ALLOW_TRIPWIRE).exists()
