# gateway/tests/test_e2e.py
import json, subprocess, sys
from contextlib import closing
from pathlib import Path
import pytest
from agent_inbox.routercopy import vendor, COPY_FILES, current
from agent_inbox.server import build_context, startup
from agent_inbox.devfleet import fleet
from agent_inbox.api.app import build_app
from agent_inbox.store import get_item, get_messages, open_store
from agent_inbox.readers.routerstore import read_row
from agent_inbox.readers.discussions import find_turn
from agent_inbox.launch import data_dir
from agent_inbox.clock import ts
from tests.helpers import run, client_for, signed, enrol, dev_config

ANSWER_ID = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
MESSAGE_ID = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"

CONDUCTOR = Path.home() / ".local/share/agent-deck/conductor"
LAUNCHER = Path(__file__).parents[1] / "launcher.py"
pytestmark = pytest.mark.hera

def head():
    return subprocess.run(["git", "-C", str(CONDUCTOR), "rev-parse", "HEAD"], check=True, capture_output=True, text=True).stdout.strip()

def skip_unless_r1r2(cfg):
    with closing(open_store(cfg.store_path)) as db:  # a store left to the collector fails the run under -W error
        copy = current(db, cfg)
    assert copy is not None
    director = copy.dir / "director"
    if "principal" not in (director / "discord_qna.py").read_text() or \
            "def submit_main" not in (director / "direct_threads.py").read_text():
        pytest.skip("R1 and R2 are not yet in the approved router copy")

def test_copy_and_live_tree_share_one_store(tmp_path):
    commit = head()
    live = tmp_path / "live" / "director"; live.mkdir(parents=True)
    for name in COPY_FILES:                     # the "live tree": the same files, from git objects, in another place
        (live / name).write_bytes(subprocess.run(["git", "-C", str(CONDUCTOR), "show", f"{commit}:director/{name}"],
                                                 check=True, capture_output=True).stdout)
    copy = vendor(CONDUCTOR, commit, tmp_path / "router")
    scanner = ("import sys; sys.path.insert(0, sys.argv[1]); import discord_qna as q; db = q.connect(); "
               "db.execute(\"INSERT INTO questions VALUES ('0123456789ab','local/x','{}','{}','f','pending',1.0,NULL,NULL)\"); db.commit()")
    subprocess.run([str(CONDUCTOR / "venv/bin/python3"), "-I", "-c", scanner, str(live)], check=True)
    out = subprocess.run([str(CONDUCTOR / "venv/bin/python3"), "-I", str(LAUNCHER), "--code", str(copy.dir / "director"),
                          "--data", str(live), "probe"], check=True, capture_output=True, text=True)
    probe = json.loads(out.stdout)
    assert probe["router_db"] == str(live / "discord-qna.sqlite3") and probe["question_ids"] == ["0123456789ab"]

@pytest.mark.needs_r1r2
def test_answer_through_the_copy_types_into_the_fixture_pane(tmp_path):
    cfg = dev_config(tmp_path)
    skip_unless_r1r2(cfg)
    ctx = None
    try:
        fleet.up(cfg)
        (row_id,) = fleet.register(cfg)
        ctx = build_context(cfg); run(startup(ctx)); run(ctx.engine.tick())
        device = enrol(ctx)
        item = get_item(ctx.db, f"qna:{row_id}")
        body = {"answer_id": ANSWER_ID, "choice": "1", "condition": None, "display_digest": item["display_digest"],
                "given_at": ts(ctx.clock.now()), "hold_ms": 0, "outbox": False, "path": "screen"}
        async def go():
            async with client_for(build_app(ctx)) as c:
                r = await signed(c, "POST", f"/v1/items/qna:{row_id}/answer", body=json.dumps(body).encode(),
                                 keyid=device + ".sig", scalar=1, created=int(ctx.clock.now()))
                assert r.status == 202
                await ctx.holds.tick(ctx.clock.now())
        run(go())
        assert "RECORDED 1" in fleet.capture(cfg, "dev-menu")
        row = read_row(data_dir(cfg) / "discord-qna.sqlite3", row_id)
        assert (row.status, row.reply) == ("recorded", f"app:{device}:screen:{ANSWER_ID}")
        assert get_item(ctx.db, f"qna:{row_id}")["answer"]["receipt"]["state"] == "recorded"
    finally:
        fleet.down(cfg)
        if ctx is not None:
            ctx.db.close()  # the store build_context opened, which the collector would close under a warning

@pytest.mark.needs_r1r2
def test_chat_turn_through_r2_submit(tmp_path):
    cfg = dev_config(tmp_path)
    skip_unless_r1r2(cfg)
    ctx = None
    try:
        fleet.up(cfg)
        fleet.bind_discussion(cfg, "dev-prose")
        ctx = build_context(cfg); run(startup(ctx)); run(ctx.engine.tick())
        device = enrol(ctx)
        chat_id = "chat:" + fleet.session_id(cfg, "dev-prose")
        body = {"message_id": MESSAGE_ID, "text": "Append speed most.", "as_command": False, "confirm": None, "hold_ms": 0}
        async def go():
            async with client_for(build_app(ctx)) as c:
                r = await signed(c, "POST", f"/v1/chats/{chat_id}/messages", body=json.dumps(body).encode(),
                                 keyid=device + ".sig", scalar=1, created=int(ctx.clock.now()))
                assert r.status == 202
                await ctx.holds.tick(ctx.clock.now())
        run(go())
        turn = find_turn(data_dir(cfg) / "direct-threads.sqlite3", f"app:{device}:{MESSAGE_ID}")
        assert (turn.state, turn.body) == ("received", "Append speed most.")
        john = [m for m in get_messages(ctx.db, chat_id, None, 20)[0] if m["from"] == "john"]
        assert john[0]["delivery"]["state"] == "saved"
    finally:
        fleet.down(cfg)
        if ctx is not None:
            ctx.db.close()  # the store build_context opened, which the collector would close under a warning
