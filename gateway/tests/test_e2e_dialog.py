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
import sqlite3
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
from agent_inbox.devfleet.panes import ALWAYS_ALLOW_TRIPWIRE, IDLE, MENU_CLARIFY_REPLY
from agent_inbox.devfleet.talkback import scripted_reply
from agent_inbox.executors.router import body_typed_of_row
from agent_inbox.launch import data_dir, development_env
from agent_inbox.readers.discussions import find_turn
from agent_inbox.readers.routerstore import read_row
from agent_inbox.routercopy import current
from agent_inbox.server import build_context
from agent_inbox.shape.pages import MISSED_MENU_AFTER_S
from agent_inbox.store import get_item, get_messages, open_store
from tests.helpers import (client_for, dialog_config, enrol, nothing_posted, open_ids, run, settled, signed, until,
                           until_sync)
from tests.test_e2e import TURN_ENDED, WORKED_WITHIN_S, begun, worked

pytestmark = pytest.mark.hera

SESSION_IDS = {fixture.title: fixture.id for fixture in fleet.FLEET}
MENU_ID, PROSE_ID, PERMISSION_ID = SESSION_IDS["dev-menu"], SESSION_IDS["dev-prose"], SESSION_IDS["dev-permission"]
STQ = "stq:dev-steward:dev-1"
TICKED_WITHIN_S = 30.0  # the engine's ticks that wait on the fleet: a reply matched, an answer applied
TICK_POLL_S = 0.2
INBOX_SHOWN_AFTER_S = 20.0  # the recomposed line's INBOX_SHOWN_AFTER: how long an opening or an answer must have stood


@dataclass
class Dialog:
    cfg: Config
    ctx: Context
    rows: dict[str, str | None]  # the router row that the scan gave for each session that asks, by its title


@contextmanager
def dialog(tmp_path: Path, needs: str | None = None, *, form: str | None = None, again: bool = False,
           menu: str | None = None):
    """The fixture fleet up on the director's commit (`dialog_config`), skipped while its capabilities lack `needs`,
    scanned once, and the development gateway's context over it; with `form`, dev-permission's dialog answered Yes at
    its pane first and opened again in that form (`fleet.rearm_menu`), so that the one scan registers that dialog
    alone; with `again`, dev-menu's menu answered at its pane first (its first option) and opened again, as `dev-fleet
    menu` opens it for a second look; with `menu`, dev-menu's menu answered at its pane first (its first option) and
    opened again in that form of it (`fleet.rearm_menu`; `dev-fleet menu dev-menu --form`), before the one scan, as
    `again` does for the menu's own form. One pass is enough for a permission dialog's card: the stand-in's
    pass completes after the row it
    registered, as the scanner's does (C8.7's dev-scan; §4.3 rows 6 to 8). After a test that passed, the fleet's
    stores hold nothing bound for Discord (`nothing_posted`); the fleet is brought down after the test, pass, fail or
    skip, and the context's store closed."""
    cfg, caps = dialog_config(tmp_path)
    ctx = None
    try:
        if needs is not None and not getattr(caps, needs):
            pytest.skip(f"the approved router copy lacks {needs} (C8.9)")
        if form is not None:
            pane_keys(cfg, "dev-permission", "Enter")
            until_sync(lambda: talkback.read_live(cfg.state_dir, PERMISSION_ID).get("substate") == IDLE)
            fleet.rearm_menu(cfg, "dev-permission", form=form)
        if again:
            pane_keys(cfg, "dev-menu", "Enter")
            until_sync(lambda: talkback.read_live(cfg.state_dir, MENU_ID).get("substate") == IDLE)
            fleet.rearm_menu(cfg, "dev-menu")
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


def test_a_bound_chat_s_message_is_delivered_by_the_worker_s_stand_in(tmp_path):
    # The discussion route (R2), end to end: John's message saved as a turn of the session's discussion, which the
    # fleet's `dev-tick`, the copy's own worker, types into the session and reads the reply of; the gateway's tick
    # then takes the turn's result for the chat.
    cfg, _ = dialog_config(tmp_path)
    ctx = None
    try:
        fleet.bind_discussion(cfg, "dev-prose")
        ctx = build_context(cfg)
        d = Dialog(cfg, ctx, {})
        device = begin(d)
        chat_id = f"chat:{PROSE_ID}"
        message_id = new_id()
        turn_key = f"app:{device}:{message_id}"

        async def go():
            async with client_for(build_app(ctx)) as c:
                assert get_item(ctx.db, chat_id)["chat"]["route"] == "discussion"
                await post(c, d, device, f"/v1/chats/{chat_id}/messages",
                           message_body("Append speed most.", message_id))
                saved = await settled(ctx, device, message_id)
                assert saved["state"] == "saved", saved
            await worked(cfg, ctx, turn_key, chat_id)

        run(go())
        john, agent = by(ctx, chat_id, "john"), by(ctx, chat_id, "agent")
        assert (john[-1]["message_id"], john[-1]["text"], john[-1]["delivery"]["state"]) == (
            message_id, "Append speed most.", "replied")
        assert agent[-1]["text"] == scripted_reply("dev-prose", 0)
        # typed once, by the copy's worker under the lead it gives an app turn, and never by the direct route
        typed = [prompt for prompt in prompts(cfg, "dev-prose") if "Append speed most." in prompt]
        assert len(typed) == 1 and typed[0].endswith("\n\nJohn:\nAppend speed most.") and sends(ctx, typed[0]) == 0
        assert sends(ctx, "Append speed most.") == 0
        nothing_posted(cfg)
    finally:
        fleet.down(cfg)
        if ctx is not None:
            ctx.db.close()  # the store build_context opened, which the collector would close under a warning


def within_the_lines_20_s(gap: float, what: str) -> None:
    """Skip the test, saying why, unless the reply's turn was made within the line's 20 s of `what`, `gap` seconds
    before it: the two tests below expect the line's hold, and under hera's load the hand-over can take the 20 s
    itself, after which the line types the message and the test would fail on its assertion, not on a timeout (G6 of
    the fix wave's re-review)."""
    if gap >= INBOX_SHOWN_AFTER_S:
        pytest.skip(f"the reply's turn was made {gap:.1f} s after {what}, not within the line's "
                    f"{INBOX_SHOWN_AFTER_S:.0f} s: hera was too slow for this test, which needs that gap")


def test_a_message_within_20_s_of_the_discussion_s_opening_is_held_by_the_line_and_reads_held_unsent(tmp_path):
    # The recomposed director's line (10abc17) puts a reply from the inbox to an opening only once that has stood
    # 20 s (its INBOX_SHOWN_AFTER): one handed over sooner is bound to nothing and held as not sent, nothing typed.
    # Here the line itself writes the hold, on a discussion opened now, as the copy's `save` leaves one and as
    # `dev-bind` no longer does (the whole-branch review's G-20s); the gateway reads it `held_unsent`, with Send again.
    cfg, caps = dialog_config(tmp_path)
    ctx = None
    try:
        if caps.handover:
            pytest.skip("the approved copy carries the handover: a turn handed over with what the chat showed has "
                        "no 20 s rule (C8.4)")
        with closing(open_store(cfg.store_path)) as db:
            copy = current(db, cfg)
        if "INBOX_SHOWN_AFTER" not in (copy.dir / "director" / "direct_threads.py").read_text():
            pytest.skip("the approved copy is from before the recomposed line: it holds no reply for the 20 s")
        discussion = fleet.bind_discussion(cfg, "dev-prose")
        store = data_dir(cfg) / "direct-threads.sqlite3"
        ctx = build_context(cfg)
        d = Dialog(cfg, ctx, {})
        device = begin(d)
        chat_id = f"chat:{PROSE_ID}"
        message_id = new_id()
        turn_key = f"app:{device}:{message_id}"

        async def go():
            async with client_for(build_app(ctx)) as c:
                # opened now, just before the reply is handed over, so that hera's load has the least of the 20 s
                with closing(sqlite3.connect(store)) as db, db:  # the fleet's own store, under the test's directory
                    db.execute("UPDATE discussions SET created = ? WHERE id = ?", (time.time(), discussion))
                await post(c, d, device, f"/v1/chats/{chat_id}/messages",
                           message_body("Append speed most.", message_id))
                assert (await settled(ctx, device, message_id))["state"] == "saved"
            async with asyncio.timeout(WORKED_WITHIN_S):
                while find_turn(store, turn_key).state not in TURN_ENDED:
                    await asyncio.to_thread(fleet.tick, cfg)
                    await asyncio.sleep(TICK_POLL_S)
            await ticked(ctx, lambda: by(ctx, chat_id, "john")[-1]["delivery"]["state"] != "saved")

        run(go())
        turn = find_turn(store, turn_key)
        with closing(sqlite3.connect(store)) as db:
            opened = db.execute("SELECT created FROM discussions WHERE id = ?", (discussion,)).fetchone()[0]
        within_the_lines_20_s(turn.created - opened, "the discussion's opening")
        assert (turn.state, turn.hold, turn.sent_at) == ("held", "not-sent", None)
        assert turn.result == ("Not sent: Native discussion request binding is unavailable; answer not sent. Nothing "
                               "was typed into the session. This discussion has no Discord thread in which the "
                               "session's current message could be shown. Check this session locally.")
        john = by(ctx, chat_id, "john")[-1]
        delivery = john["delivery"]
        assert (john["message_id"], delivery["state"], delivery["line"], delivery["resend"]) == (
            message_id, "held_unsent", "Held: nothing sent", True)
        # nothing was typed, the hold's words are no message of the chat, and the chat is still the discussion's
        assert not [prompt for prompt in prompts(cfg, "dev-prose") if "Append speed most." in prompt]
        assert [m["text"] for m in by(ctx, chat_id, "agent")] == [panes.PROSE]
        chat = get_item(ctx.db, chat_id)["chat"]
        assert (chat["route"], chat["binding"], chat["turn"]) == ("discussion", discussion, "john")
        nothing_posted(cfg)
    finally:
        fleet.down(cfg)
        if ctx is not None:
            ctx.db.close()  # the store build_context opened, which the collector would close under a warning


def test_a_message_held_as_too_early_and_sent_again_is_a_turn_of_the_same_discussion_typed_with_its_question(tmp_path):
    # Send again after a hold before any send (C3.4; John's decision of 2026-11-14): the line holds a reply handed
    # over within 20 s of the opening; sent again once the opening has stood its 20 s, the reply is a new turn of the
    # same discussion, which the copy's worker types under the question it answers, and nothing goes by the direct
    # route. The 20 s are not slept: the opening is dated back, as `dev-bind` dates one (G-20s).
    cfg, caps = dialog_config(tmp_path)
    ctx = None
    try:
        if caps.handover:
            pytest.skip("the approved copy carries the handover: a turn handed over with what the chat showed has "
                        "no 20 s rule (C8.4)")
        with closing(open_store(cfg.store_path)) as db:
            copy = current(db, cfg)
        if "INBOX_SHOWN_AFTER" not in (copy.dir / "director" / "direct_threads.py").read_text():
            pytest.skip("the approved copy is from before the recomposed line: it holds no reply for the 20 s")
        discussion = fleet.bind_discussion(cfg, "dev-prose")
        store = data_dir(cfg) / "direct-threads.sqlite3"
        ctx = build_context(cfg)
        d = Dialog(cfg, ctx, {})
        device = begin(d)
        chat_id = f"chat:{PROSE_ID}"
        first, again = new_id(), new_id()

        async def held():
            async with client_for(build_app(ctx)) as c:
                with closing(sqlite3.connect(store)) as db, db:  # opened now: the first hand-over comes too early
                    db.execute("UPDATE discussions SET created = ? WHERE id = ?", (time.time(), discussion))
                await post(c, d, device, f"/v1/chats/{chat_id}/messages", message_body("Append speed most.", first))
                assert (await settled(ctx, device, first))["state"] == "saved"
            async with asyncio.timeout(WORKED_WITHIN_S):
                while find_turn(store, f"app:{device}:{first}").state not in TURN_ENDED:
                    await asyncio.to_thread(fleet.tick, cfg)
                    await asyncio.sleep(TICK_POLL_S)
            await ticked(ctx, lambda: by(ctx, chat_id, "john")[-1]["delivery"]["state"] != "saved")

        run(held())
        turn = find_turn(store, f"app:{device}:{first}")
        with closing(sqlite3.connect(store)) as db:
            opened = db.execute("SELECT created FROM discussions WHERE id = ?", (discussion,)).fetchone()[0]
        within_the_lines_20_s(turn.created - opened, "the discussion's opening")
        original = by(ctx, chat_id, "john")[-1]
        assert (turn.state, turn.hold, original["delivery"]["state"], original["delivery"]["resend"]) == (
            "held", "not-sent", "held_unsent", True)

        async def sent_again():
            with closing(sqlite3.connect(store)) as db, db:       # the opening has stood a minute by now
                db.execute("UPDATE discussions SET created = created - 60 WHERE id = ?", (discussion,))
            async with client_for(build_app(ctx)) as c:
                await post(c, d, device, f"/v1/chats/{chat_id}/messages/{first}/resend",
                           {"resend_id": again, "hold_ms": 0})
                assert (await settled(ctx, device, again))["state"] == "saved"
            await worked(cfg, ctx, f"app:{device}:{again}", chat_id)

        run(sent_again())
        retried = find_turn(store, f"app:{device}:{again}")
        assert (retried.discussion, retried.body, retried.hold) == (discussion, "Append speed most.", None)
        assert retried.state in ("ready", "done") and retried.sent_at is not None
        held_message, sent = by(ctx, chat_id, "john")[-2:]
        assert (held_message["message_id"], held_message["delivery"]["state"], held_message["delivery"]["resend"]) == (
            first, "held_unsent", False)                          # sent again once: offered no more
        assert (sent["message_id"], sent["text"], sent["binding"], sent["delivery"]["state"]) == (
            again, "Append speed most.", discussion, "replied")
        assert by(ctx, chat_id, "agent")[-1]["text"] == scripted_reply("dev-prose", 0)
        # typed once, by the copy's worker, under the question it answers and the lead it gives an app turn; the
        # direct route made no send at all
        typed = [prompt for prompt in prompts(cfg, "dev-prose") if "Append speed most." in prompt]
        assert len(typed) == 1 and typed[0].endswith("\n\nJohn:\nAppend speed most.") and panes.PROSE in typed[0]
        assert ctx.db.execute("SELECT COUNT(*) FROM conductor_sends").fetchone()[0] == 0
        nothing_posted(cfg)
    finally:
        fleet.down(cfg)
        if ctx is not None:
            ctx.db.close()  # the store build_context opened, which the collector would close under a warning


def test_a_second_message_within_20_s_of_the_reply_it_follows_is_held_and_nothing_more_is_typed(tmp_path):
    # The line's 20 s again, after an answer: the first message is typed and answered (the discussion was opened a
    # minute back), and one handed over at once after that answer is put to the opening, which the session has moved
    # past: the worker holds it as not sent, and the pane takes no second prompt.
    cfg, caps = dialog_config(tmp_path)
    ctx = None
    try:
        if caps.handover:
            pytest.skip("the approved copy carries the handover: a turn handed over with what the chat showed has "
                        "no 20 s rule (C8.4)")
        with closing(open_store(cfg.store_path)) as db:
            copy = current(db, cfg)
        if "INBOX_SHOWN_AFTER" not in (copy.dir / "director" / "direct_threads.py").read_text():
            pytest.skip("the approved copy is from before the recomposed line: it holds no reply for the 20 s")
        fleet.bind_discussion(cfg, "dev-prose")
        store = data_dir(cfg) / "direct-threads.sqlite3"
        ctx = build_context(cfg)
        d = Dialog(cfg, ctx, {})
        device = begin(d)
        chat_id = f"chat:{PROSE_ID}"
        first, second = new_id(), new_id()

        async def go():
            async with client_for(build_app(ctx)) as c:
                await post(c, d, device, f"/v1/chats/{chat_id}/messages", message_body("Append speed most.", first))
                await settled(ctx, device, first)
                await worked(cfg, ctx, f"app:{device}:{first}", chat_id)
                await post(c, d, device, f"/v1/chats/{chat_id}/messages", message_body("And the index?", second))
                await settled(ctx, device, second)
            async with asyncio.timeout(WORKED_WITHIN_S):
                while find_turn(store, f"app:{device}:{second}").state not in TURN_ENDED:
                    await asyncio.to_thread(fleet.tick, cfg)
                    await asyncio.sleep(TICK_POLL_S)
            await ticked(ctx, lambda: by(ctx, chat_id, "john")[-1]["delivery"]["state"] != "saved")

        run(go())
        turn = find_turn(store, f"app:{device}:{second}")
        with closing(sqlite3.connect(store)) as db:  # when the first turn's row first held its answer, as the line keeps it
            answered = db.execute("SELECT at FROM turn_answers WHERE event = ?", (f"app:{device}:{first}",)).fetchone()[0]
        within_the_lines_20_s(turn.created - answered, "the first message's answer")
        assert (turn.state, turn.hold, turn.sent_at) == ("held", "not-sent", None), turn
        assert turn.result.startswith("Not sent: ") and turn.result.endswith(
            ". Nothing was typed into the session. This discussion has no Discord thread in which the session's "
            "current message could be shown. Check this session locally."), turn.result
        delivery = by(ctx, chat_id, "john")[-1]["delivery"]
        assert (delivery["state"], delivery["line"], delivery["resend"]) == (
            "held_unsent", "Held: nothing sent", True)
        assert not [prompt for prompt in prompts(cfg, "dev-prose") if "And the index?" in prompt]
        assert by(ctx, chat_id, "agent")[-1]["text"] == scripted_reply("dev-prose", 0)
        nothing_posted(cfg)
    finally:
        fleet.down(cfg)
        if ctx is not None:
            ctx.db.close()  # the store build_context opened, which the collector would close under a warning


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
        device = begin(d)  # the first tick: dev-menu in its menu, its card open
        wall = d.ctx.clock

        def menus() -> list[str]:
            return [i for i in open_ids(d.ctx) if i.startswith("menu:")]

        async def go():
            d.ctx.clock = Ahead(MISSED_MENU_AFTER_S + 20.0)  # past the three minutes since it entered its menu
            await one_tick(d.ctx)  # the card still open: the last tick that sees it asking
            assert menus() == []
            d.ctx.clock = wall
            async with client_for(build_app(d.ctx)) as c:
                await answer_menu(c, d, device, "1")
            talkback.write_live(d.cfg.state_dir, MENU_ID, substate="interactive-menu")
            d.ctx.clock = Ahead(MISSED_MENU_AFTER_S + 20.0)
            await one_tick(d.ctx)  # no card now, and the session still reads in its menu
            assert get_item(d.ctx.db, f"qna:{d.rows['dev-menu']}")["state"] == "answered" and menus() == []
            d.ctx.clock = Ahead(MISSED_MENU_AFTER_S + 20.0 + 120.0)
            await one_tick(d.ctx)
            assert menus() == []  # two minutes after the card was last seen: not yet
            d.ctx.clock = Ahead(MISSED_MENU_AFTER_S + 20.0 + MISSED_MENU_AFTER_S + 5.0)
            await one_tick(d.ctx)

        run(go())
        assert menus() == [f"menu:{MENU_ID}"]  # three minutes after it: a menu the scanner missed
        assert get_item(d.ctx.db, f"menu:{MENU_ID}")["asker"]["session_id"] == MENU_ID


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
def test_a_long_reply_wraps_in_the_menu_s_field_and_is_entered(tmp_path):
    assert 280 < len(LONG_REPLY) < 320  # well past the pane's 120 columns
    with dialog(tmp_path, "r6") as d:
        device = begin(d)
        menu_item = f"qna:{d.rows['dev-menu']}"
        message_id = new_id()

        async def go():
            async with client_for(build_app(d.ctx)) as c:
                item = get_item(d.ctx.db, menu_item)
                await post(c, d, device, f"/v1/items/{menu_item}/reply",
                           {"message_id": message_id, "text": LONG_REPLY, "display_digest": item["display_digest"],
                            "hold_ms": 0})
                receipt = await settled(d.ctx, device, message_id)
                assert receipt["state"] == "recorded", receipt
                await until(lambda: talkback.read_live(d.cfg.state_dir, MENU_ID).get("substate") == IDLE, timeout=10)

        run(go())
        assert get_item(d.ctx.db, menu_item)["state"] == "answered"
        assert tool_results(d.cfg, "dev-menu") == [
            f'User has answered your questions: "{panes.MENU_QUESTION}"="{LONG_REPLY}". You can now continue with the '
            "user's answers in mind."]


@pytest.mark.needs_r6r8
def test_a_reply_whose_draft_does_not_verify_is_cleared_and_the_card_can_still_be_answered(tmp_path):
    # C8.8's `draft_mismatch`: the pane draws what is typed altered (`panes.MANGLE_DRAFTS`), so the router's check of
    # its draft fails; it clears the field with C-u, presses no Enter, and puts its row back to pending. The reply is
    # kept as John's and never typed again unseen (C8.21; J90): its tries end at once, the item `undelivered` and out
    # of the stream, with one notice, whose `reanswer` opens the question again by his own act.
    with dialog(tmp_path, "r6") as d:
        device = begin(d)
        row_id = d.rows["dev-menu"]
        menu_item = f"qna:{row_id}"
        first, again = new_id(), new_id()
        switch = d.cfg.state_dir / "fleet" / panes.MANGLE_DRAFTS
        store = data_dir(d.cfg) / "discord-qna.sqlite3"

        async def reply(c, message_id: str) -> dict:
            item = get_item(d.ctx.db, menu_item)
            await post(c, d, device, f"/v1/items/{menu_item}/reply",
                       {"message_id": message_id, "text": "Rename the columns only.",
                        "display_digest": item["display_digest"], "hold_ms": 0})
            return await settled(d.ctx, device, message_id)

        async def go():
            async with client_for(build_app(d.ctx)) as c:
                switch.touch()
                kept = await reply(c, first)
                assert (kept["state"], kept["code"], kept["text"]) == (
                    "undelivered", "draft_mismatch",
                    "Not delivered: the typed text did not match; nothing was entered")
                row = read_row(store, row_id)
                assert (row.status, row.reply, row.result) == ("pending", None, None)
                item = get_item(d.ctx.db, menu_item)
                assert (item["state"], item["stream"], item["reason"]["code"]) == (
                    "undelivered", None, "not_delivered")
                assert tool_results(d.cfg, "dev-menu") == []  # nothing was entered
                assert "3. Type something." in fleet.capture(d.cfg, "dev-menu")  # and the field was cleared
                assert "substate" not in talkback.read_live(d.cfg.state_dir, MENU_ID)  # its menu still open
                (notice_id,) = [i for i in open_ids(d.ctx) if i.startswith("pipe:not-delivered:")]
                notice = get_item(d.ctx.db, notice_id)
                assert (notice["notice_action"], notice["about"]) == (
                    "undelivered", {"item_id": menu_item, "key": "(text)"})
                switch.unlink()
                opened = await post(c, d, device, f"/v1/items/{notice_id}/reanswer", {"write_id": new_id()}, 200)
                assert opened == {"item_id": menu_item, "state": "open"}
                item = get_item(d.ctx.db, menu_item)
                assert (item["state"], item["answer"]["receipt"]["state"]) == ("open", "undelivered")
                assert get_item(d.ctx.db, notice_id)["state"] == "cleared"
                recorded = await reply(c, again)
                assert recorded["state"] == "recorded", recorded

        run(go())
        assert get_item(d.ctx.db, menu_item)["reason"]["text"] == "Answered (text)"
        assert len(tool_results(d.cfg, "dev-menu")) == 1 and '="Rename the columns only."' in tool_results(
            d.cfg, "dev-menu")[0]


@pytest.mark.needs_r6r8
@pytest.mark.parametrize("again", [False, True])
def test_chat_on_the_menu_continues_in_the_sessions_chat(tmp_path, again):
    # `again`: the menu that `dev-fleet menu` opened after the first was answered is a turn of its own, with its own
    # request, so the copy's continuation finds where the follow-up begins
    with dialog(tmp_path, "r6", again=again) as d:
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
        asked, followed = by(d.ctx, chat_id, "agent")
        assert asked["text"] == item["ask"]
        # the follow-up turn alone: what the session said after the write, and none of what its turn held before the
        # menu (`panes.MENU_PREAMBLE`), which the copy's continuation poll returns ahead of it
        assert followed["text"] == MENU_CLARIFY_REPLY and panes.MENU_PREAMBLE not in followed["text"]
        assert tool_results(d.cfg, "dev-menu")[-1] == panes.MENU_CLARIFY
        assert len(tool_results(d.cfg, "dev-menu")) == (2 if again else 1)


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

                # the pane writes its records, then its live state: the transcript is whole once it is idle
                await until(lambda: talkback.read_live(d.cfg.state_dir, PERMISSION_ID).get("substate") == IDLE,
                            timeout=10)

        run(go())
        item = get_item(d.ctx.db, item_id)
        assert item["state"] == "answered" and item["reason"]["text"].startswith(f"Answered {choice} ·")
        # the row that reached the dialog, by what its pane wrote: the command run, or rejected, and never the other
        said = transcript_text(d.cfg, "dev-permission")
        if choice == "1":
            assert tool_results(d.cfg, "dev-permission") == [panes.PERMISSION_RAN]
            assert panes.PERMISSION_RAN_REPLY in said and panes.REJECTED not in said and panes.INTERRUPTED not in said
        else:
            assert tool_results(d.cfg, "dev-permission") == [panes.REJECTED + panes.REJECTED_STOP]
            assert panes.INTERRUPTED in said
            assert panes.PERMISSION_RAN not in said and panes.PERMISSION_RAN_REPLY not in said
        assert not (d.cfg.state_dir / "fleet" / ALWAYS_ALLOW_TRIPWIRE).exists()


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


@pytest.mark.needs_r6r8
@pytest.mark.parametrize("form", [None, "esc"])
def test_no_then_chat_reaches_the_agent(tmp_path, form):
    """On the dialog's own form, whose No row is an input row, R8 types John's words into the row; on the `esc` form,
    whose No row takes no text, R8 answers a plain No and the gateway sends them by the direct route. Either way the
    words reach the session once, and the chat takes the reply of that path alone."""
    with dialog(tmp_path, "no_then_chat", form=form) as d:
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
        assert (john["message_id"], john["text"], john["delivery"]["state"]) == (message_id, text, "replied")
        row = read_row(data_dir(d.cfg) / "discord-qna.sqlite3", d.rows["dev-permission"])
        assert row.status == "recorded"
        if form is None:
            # typed into the No row by R8, and never sent by the gateway itself: the dialog's rejection carries the
            # words, no prompt of the session's does, and the reply is the session's after the write alone, without
            # what its turn held before the dialog (`panes.PERMISSION_PREAMBLE`)
            assert body_typed_of_row(row) is True and sends(d.ctx, text) == 0
            assert tool_results(d.cfg, "dev-permission") == [panes.REJECTED + panes.REJECTED_SAID + text]
            assert text not in prompts(d.cfg, "dev-permission")
            assert replied["text"] == f"Understood: {text}"
        else:
            # a plain No on the row that takes no text, then the words by the direct route, typed into the session's
            # composer once
            assert body_typed_of_row(row) is None and sends(d.ctx, text) == 1
            assert tool_results(d.cfg, "dev-permission") == [panes.PERMISSION_RAN, panes.REJECTED + panes.REJECTED_STOP]
            assert prompts(d.cfg, "dev-permission").count(text) == 1
            assert replied["text"] == scripted_reply("dev-permission", 0)
        assert transcript_text(d.cfg, "dev-permission").count(text) == (2 if form is None else 1)
        assert not (d.cfg.state_dir / "fleet" / ALWAYS_ALLOW_TRIPWIRE).exists()


FORM_ANSWERED = ('User has answered your questions: "Which lanes should the evaluation cover?"="Changed lanes only", '
                 '"Which records should the evaluation keep?"="Every record (Recommended)". You can now continue with '
                 "the user's answers in mind.")


def test_a_two_question_form_is_answered_step_by_step_through_the_approved_copy(tmp_path):
    with dialog(tmp_path, menu="form") as d:
        device = begin(d)
        item_id = f"qna:{d.rows['dev-menu']}"

        def at(step):
            item = get_item(d.ctx.db, item_id)
            return item is not None and item["state"] == "open" and (item["form"] or {}).get("step") == step

        async def go():
            seen = []
            async with client_for(build_app(d.ctx)) as c:
                for step, choice in ((1, "2"), (2, "1"), (3, "1")):
                    await ticked(d.ctx, lambda: at(step))
                    item = get_item(d.ctx.db, item_id)
                    if step == 2:                           # the first step's digest answers nothing of the second
                        late = answer_body(d.ctx, seen[0], choice, new_id())
                        refused = await post(c, d, device, f"/v1/items/{item_id}/answer", late, 409)
                        assert refused["error"]["code"] == "item_changed"
                    seen.append(item)
                    answer_id = new_id()
                    await post(c, d, device, f"/v1/items/{item_id}/answer",
                               answer_body(d.ctx, item, choice, answer_id))
                    receipt = await settled(d.ctx, device, answer_id)
                    assert receipt["state"] == "recorded", receipt
                    if step < 3:                            # the loop's next pass registers the tab the pane shows now
                        await asyncio.to_thread(fleet.scan, d.cfg)
            return seen

        first, second, review = run(go())
        assert [(i["ask"], [o["label"] for o in i["options"]], i["form"], i["kind"])
                for i in (first, second, review)] == [
            ("Which lanes should the evaluation cover?", ["All lanes", "Changed lanes only"],
             {"step": 1, "steps": 3, "review": False, "questions": None}, "poll"),
            ("Which records should the evaluation keep?", ["Every record", "Failures only", "No records"],
             {"step": 2, "steps": 3, "review": False, "questions": None}, "poll"),
            ("Ready to submit your answers?", ["Submit answers", "Cancel"],
             {"step": 3, "steps": 3, "review": True, "questions": None}, "yesno")]
        assert [o["recommended"] for o in first["options"]] == [True, False]
        assert [i["native"]["question_index"] for i in (first, second, review)] == [0, 1, 2]
        rows = [i["native"]["router_id"] for i in (first, second, review)]
        assert rows[0] == d.rows["dev-menu"] and len(set(rows)) == 3      # a row for each step, one item for them all
        assert len({i["native"]["tool_use_id"] for i in (first, second, review)}) == 1
        assert len({i["display_digest"] for i in (first, second, review)}) == 3
        assert [read_row(data_dir(d.cfg) / "discord-qna.sqlite3", row).status for row in rows] == ["recorded"] * 3
        until_sync(lambda: talkback.read_live(d.cfg.state_dir, MENU_ID).get("substate") == IDLE)
        assert tool_results(d.cfg, "dev-menu")[-1] == FORM_ANSWERED       # typed tab by tab, and submitted, by R1
        done = get_item(d.ctx.db, item_id)
        assert (done["state"], done["answer"]["receipt"]["state"]) == ("answered", "recorded")
        until_sync(lambda: "Using Changed lanes only and Every record (Recommended) for the evaluation."
                   in fleet.capture(d.cfg, "dev-menu"))


def test_the_sixth_of_seven_options_is_answered_through_the_approved_copy(tmp_path):
    with dialog(tmp_path, menu="seven") as d:
        device = begin(d)
        item_id = f"qna:{d.rows['dev-menu']}"
        item = get_item(d.ctx.db, item_id)
        assert (item["ask"], item["kind"], item["form"]) == ("Which lane should the evaluation run first?", "poll", None)
        assert [(o["key"], o["label"], o["enabled"]) for o in item["options"]] == [
            ("1", "Ingest", True), ("2", "Parse", True), ("3", "Index", True), ("4", "Rank", True),
            ("5", "Render", True), ("6", "Export", True), ("7", "Archive", True)]
        assert [o["recommended"] for o in item["options"]] == [True] + [False] * 6
        assert item["options"][5]["description"] == "Write the report out." and item["risk"]["level"] == "routine"

        async def go():
            async with client_for(build_app(d.ctx)) as c:
                answer_id = new_id()
                await post(c, d, device, f"/v1/items/{item_id}/answer", answer_body(d.ctx, item, "6", answer_id))
                return await settled(d.ctx, device, answer_id)

        assert run(go())["state"] == "recorded"
        until_sync(lambda: talkback.read_live(d.cfg.state_dir, MENU_ID).get("substate") == IDLE)
        assert tool_results(d.cfg, "dev-menu")[-1] == (
            'User has answered your questions: "Which lane should the evaluation run first?"="Export". You can now '
            "continue with the user's answers in mind.")
        until_sync(lambda: "Using Export for the evaluation." in fleet.capture(d.cfg, "dev-menu"))
        assert read_row(data_dir(d.cfg) / "discord-qna.sqlite3", d.rows["dev-menu"]).status == "recorded"
