# gateway/tests/test_e2e_dialog.py
"""Every dialog path, end to end on the fixture fleet (Task 14 of the dialog plan): the development gateway's context
over a copy of the director's commit that AGENT_INBOX_DIALOG_COMMIT names (`dialog_config`), the fleet up and scanned
once (`dialog`), and the engine ticked once (`begun`), a device enrolled, and each path taken through the signed API
with a hold of 0, its receipt waited for (`settled`), the fleet's stores checked for anything bound for Discord
(`nothing_posted`) and the fleet brought down after it. The direct route's paths need R1 and R2 alone; those marked
`needs_r6r8` skip while the copy's capabilities lack the flag each names (C8.9)."""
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
from agent_inbox.devfleet import fleet, panes, talkback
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
    rows: dict[str, str | None]  # the router row that the scan gave for each session that asks, by its title


@contextmanager
def dialog(tmp_path: Path, needs: str | None = None, *, menu: str | None = None):
    """The fixture fleet up on the director's commit (`dialog_config`), skipped while its capabilities lack `needs`,
    scanned once, and the development gateway's context over it; with `menu`, dev-menu's menu answered at its pane
    first (its first option) and opened again in that form of it (`fleet.rearm_menu`; `dev-fleet menu dev-menu
    --form`), before the one scan. One pass is enough for a permission dialog's card: the stand-in's
    pass completes after the row it
    registered, as the scanner's does (C8.7's dev-scan; §4.3 rows 6 to 8). After a test that passed, the fleet's
    stores hold nothing bound for Discord (`nothing_posted`); the fleet is brought down after the test, pass, fail or
    skip, and the context's store closed."""
    cfg, caps = dialog_config(tmp_path)
    ctx = None
    try:
        if needs is not None and not getattr(caps, needs):
            pytest.skip(f"the approved router copy lacks {needs} (C8.9)")
        if menu is not None:
            pane_keys(cfg, "dev-menu", "Enter")
            until_sync(lambda: talkback.read_live(cfg.state_dir, MENU_ID).get("substate") == IDLE)
            fleet.rearm_menu(cfg, "dev-menu", form=menu)
        rows = {asked["session"]["title"]: question_id for asked, question_id in fleet._scan(cfg)}
        ctx = build_context(cfg)
        yield Dialog(cfg, ctx, rows)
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


def copy_read(cfg: Config, screen: str, question: str, drawing: str, unfocused: str | None = None) -> dict | None:
    """The approved copy's own reading of `drawing`, a dialog of the fixture's with a draft in its input row, against
    the snapshot its `parse` makes of `screen`, the dialog as first drawn: `discord_qna.menu_read`, or, for a
    permission dialog, `permission_read`, `unfocused` the No row as an earlier read saw it unselected. Its `selected`,
    `draft`, `takes_text` and `no_row`, and `same`, whether the dialog kept its fingerprint; None when the copy reads
    no such dialog. Run as the launcher runs the copy (`-I -B`, its directory first), so that no bytecode is left."""
    with closing(open_store(cfg.store_path)) as db:
        copy = current(db, cfg)
    script = (
        "import json, sys; sys.dont_write_bytecode = True; sys.path.insert(0, sys.argv[1]); import discord_qna as q; "
        "given = json.load(sys.stdin); snapshot = q.parse(given['screen'], given['question']); "
        "read = (q.permission_read(given['drawing'], snapshot, given['unfocused']) if snapshot.get('one_time') "
        "else q.menu_read(given['drawing'], snapshot)); "
        "print(json.dumps(read and {**{key: read.get(key) for key in ('selected', 'draft', 'takes_text', 'no_row')}, "
        "'same': read['fingerprint'] == snapshot['fingerprint']}))")
    out = subprocess.run([str(cfg.conductor_python), "-I", "-B", "-c", script, str(copy.dir / "director")],
                         input=json.dumps({"screen": screen, "question": question, "drawing": drawing,
                                           "unfocused": unfocused}),
                         capture_output=True, text=True, timeout=30, check=True)
    return json.loads(out.stdout)


def spaceless(text: str) -> str:
    """`text` as the router compares a draft with what it typed: without its spaces (`discord_qna.same_text`)."""
    return text.replace(" ", "")


async def answer_menu(d: Dialog) -> None:
    """The menu answered in its pane, its first option, which leaves the session idle at its prompt (`panes`), and its
    card closed by the engine's ticks: no tap answers a card (CC-271)."""
    pane_keys(d.cfg, "dev-menu", "Enter")
    await until(lambda: talkback.read_live(d.cfg.state_dir, MENU_ID).get("substate") == IDLE, timeout=10)
    await ticked(d.ctx, lambda: get_item(d.ctx.db, f"qna:{d.rows['dev-menu']}")["state"] != "open")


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


def test_no_missed_menu_until_three_minutes_after_the_menu_s_card_was_last_open(tmp_path):
    # §4.3 row 19's timer, end to end: it counts from the last tick that saw the menu's card open, not from the
    # session's entering its menu. The session's substate is held at `interactive-menu` across the answer, as a real
    # session's can lag one, so that only the timer keeps the `menu:` item away, and then lets it through.
    with dialog(tmp_path) as d:
        begin(d)  # the first tick: dev-menu in its menu, its card open
        wall = d.ctx.clock

        def menus() -> list[str]:
            return [i for i in open_ids(d.ctx) if i.startswith("menu:")]

        async def go():
            d.ctx.clock = Ahead(MISSED_MENU_AFTER_S + 20.0)  # past the three minutes since it entered its menu
            await one_tick(d.ctx)  # the card still open: the last tick that sees it asking
            assert menus() == []
            d.ctx.clock = wall
            await answer_menu(d)
            talkback.write_live(d.cfg.state_dir, MENU_ID, substate="interactive-menu")
            d.ctx.clock = Ahead(MISSED_MENU_AFTER_S + 20.0)
            await one_tick(d.ctx)  # no card now, and the session still reads in its menu
            assert get_item(d.ctx.db, f"qna:{d.rows['dev-menu']}")["state"] == "resolved_elsewhere" and menus() == []
            d.ctx.clock = Ahead(MISSED_MENU_AFTER_S + 20.0 + 120.0)
            await one_tick(d.ctx)
            assert menus() == []  # two minutes after the card was last seen: not yet
            d.ctx.clock = Ahead(MISSED_MENU_AFTER_S + 20.0 + MISSED_MENU_AFTER_S + 5.0)
            await one_tick(d.ctx)

        run(go())
        assert menus() == [f"menu:{MENU_ID}"]  # three minutes after it: a menu the scanner missed
        assert get_item(d.ctx.db, f"menu:{MENU_ID}")["asker"]["session_id"] == MENU_ID


LONG_REPLY = ("Rename the columns only, and keep every lane's own name as it stands in the fixture store: the "
              "evaluation reads them by position, the report by name, and a lane that the policy skips must still "
              "be listed with the reason it was skipped, so that nothing is dropped without a line saying why it "
              "was.")


@pytest.mark.needs_r6r8
def test_the_copy_reads_a_draft_of_any_length_in_the_menu_s_field_as_the_pane_draws_it(tmp_path):
    # The fixture's drawing against the copy's own reader (`discord_qna.menu_read`), which the router verifies a
    # typed Reply by: a draft that wraps reads whole, on the same menu, at each length up to the cap of 2,000.
    with dialog(tmp_path, "r6") as d:
        for length in (24, 114, 116, 300, 2000):
            body = (LONG_REPLY * 8)[:length].rstrip()
            read = copy_read(d.cfg, panes.MENU, panes.MENU_QUESTION, panes.drawn(panes.MENU, 3, body))
            assert read is not None and (read["same"], read["selected"]) == (True, 3), length
            assert spaceless(read["draft"]) == spaceless(body), length
        empty = copy_read(d.cfg, panes.MENU, panes.MENU_QUESTION, panes.drawn(panes.MENU, 3, ""))
        assert (empty["same"], empty["draft"]) == (True, "")  # as C-u leaves it: the placeholder again


@pytest.mark.needs_r6r8
def test_the_copy_reads_the_no_row_in_each_form_the_pane_draws_it(tmp_path):
    # The fixture's drawing against the copy's own reader (`discord_qna.permission_read`), which decides whether R8
    # types John's words into the dialog: only an input row, proven by a read of it unselected as exactly `No`.
    with dialog(tmp_path, "no_then_chat") as d:
        def read(screen, selected, draft="", unfocused=None):
            return copy_read(d.cfg, screen, panes.PERMISSION_QUESTION, panes.drawn(screen, selected, draft), unfocused)

        away = read(panes.PERMISSION, 1)
        assert (away["same"], away["no_row"], away["takes_text"], away["draft"]) == (True, "No", False, None)
        focused = read(panes.PERMISSION, 3, unfocused=away["no_row"])
        assert (focused["same"], focused["selected"], focused["no_row"], focused["takes_text"], focused["draft"]) == (
            True, 3, panes.NO_PLACEHOLDER, True, "")
        for length in (24, 110, 300, 2000):
            body = (LONG_REPLY * 8)[:length].rstrip()
            typed = read(panes.PERMISSION, 3, body, unfocused="No")
            assert typed is not None and (typed["same"], typed["selected"]) == (True, 3), length
            assert spaceless(typed["draft"]) == spaceless(body), length
        # the row that takes no text reads the same selected or not, and is never typed into
        fixed = read(panes.PERMISSION_ESC, 1)
        assert (fixed["same"], fixed["no_row"], fixed["takes_text"]) == (True, panes.NO_ESC, False)
        chosen = read(panes.PERMISSION_ESC, 3, unfocused=fixed["no_row"])
        assert (chosen["same"], chosen["no_row"], chosen["takes_text"], chosen["draft"]) == (
            True, panes.NO_ESC, False, None)
