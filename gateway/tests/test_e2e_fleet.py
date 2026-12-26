# gateway/tests/test_e2e_fleet.py
"""The dashboard, end to end on the fixture fleet (Task 14 of the dashboard plan; design §10; contracts C3.7, C3.8,
C4.6, C10.1, CC-51 to CC-55): the development gateway's context over a copy of the director's commit that
AGENT_INBOX_DIALOG_COMMIT names (`dialog_config`, which skips while it names none), with the fleet up over its two
stand-ins, `devbin/agent-deck` and `devbin/agent-mail`, each run as a program by the gateway's own runners at the wall
clock, and scanned once (`dashboard`); everything read once, as the serving gateway's loops read it, and a device
enrolled (`read_once`); and then the fleet's four calls and the stream's `fleet` frame taken through the signed API.
After a test that passed, the fleet's director stores hold nothing bound for Discord (`nothing_posted`); the fleet is
brought down after each."""
import asyncio
import json
import re
import time
from contextlib import contextmanager
from pathlib import Path

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.context import Context
from agent_inbox.devfleet import fleet, panes
from agent_inbox.server import build_context
from agent_inbox.store import head_seq
from agent_inbox.vocab import FLEET_SOURCES
from tests.helpers import client_for, dialog_config, enrol, nothing_posted, open_ids, run, signed, until
from tests.test_e2e import begun
from tests.test_sync import frames

pytestmark = pytest.mark.hera

ASKED_WITHIN_S = 30.0  # the two calls of the fleet's sessions, read and made items
READS = {  # title: (status, reason code, role), once one pass is registered
    "dev-menu": ("needs_you", "waiting_on_you", None), "dev-permission": ("needs_you", "waiting_on_you", None),
    "dev-prose": ("needs_you", "waiting_on_you", None),
    "conductor-dev-steward": ("needs_you", "waiting_on_you", "steward"),
    "dev-positron": ("idle", "at_prompt", None), "dev-idle": ("idle", "at_prompt", None),
    "dev-running": ("working", "turn_running", None), "dev-workflow": ("working", "background_workflow", None),
    "dev-doorbell": ("idle", "at_prompt_shell", None), "dev-limited": ("limited", "usage_limit", None),
    "dev-auth": ("error", "auth_failed", None), "dev-exited": ("error", "process_exited", None),
    "dev-stopped": ("stopped", "stopped", None), "dev-queued": ("stopped", "queued", None),
    "dev-hooklag": ("working", "turn_running", None), "dev-stalled": ("stale", "no_progress", None),
    "conductor-dev-director": ("idle", "at_prompt", "director"),
    "conductor-dev-ops": ("idle", "at_prompt", "conductor"),
    "conductor-dev-quiet-steward": ("paused", "paused", "steward"),
    "dev-remote-workflow": ("working", "background_workflow", None),
    "dev-remote-shell": ("idle", "at_prompt_shell", None)}


@contextmanager
def dashboard(tmp_path: Path):
    """The fixture fleet up on the director's commit (`dialog_config`) and scanned once (`fleet.scan`), so that its
    pass pages what the fleet asks and the stall of dev-stalled; and the development gateway's context over it, with
    the real `run_json` and `run_text` and the wall clock. After a test that passed, the fleet's stores hold nothing
    bound for Discord (`nothing_posted`); the fleet is brought down after the test, pass, fail or skip, and the
    context's store closed."""
    cfg, _ = dialog_config(tmp_path)
    ctx = None
    try:
        fleet.scan(cfg)
        ctx = build_context(cfg)
        yield cfg, ctx
        nothing_posted(cfg)
    finally:
        fleet.down(cfg)
        if ctx is not None:
            ctx.db.close()  # the store build_context opened, which the collector would close under a warning


async def read_once(ctx: Context) -> str:
    """Everything the serving gateway's loops read, read once: hera's listing, the conductors, the startup and a tick
    (`begun`); the remote's listing; agent-mail's `channels` and `doctor`; and the sessions' own calls and a tick,
    which registers the pass's pages and feeds the collector, until dev-permission's call, a Codex session's, has
    waited long enough to be an item. Then a device enrolled: its id."""
    await begun(ctx)
    await ctx.catalog.refresh_remotes()
    await ctx.fleet.mail.refresh_channels()
    await ctx.fleet.mail.refresh_doctor()
    async with asyncio.timeout(ASKED_WITHIN_S):
        while True:
            await ctx.pinative.refresh_local()
            await ctx.engine.tick()
            if sum(item_id.startswith("page:") for item_id in open_ids(ctx)) == 2:
                break
            await asyncio.sleep(0.2)
    return enrol(ctx)


def asked(c, device: str, path: str, query: str = ""):
    """`path` asked for, signed by the device at the wall clock's time."""
    return signed(c, "GET", path, query=query, keyid=device + ".sig", scalar=1, created=int(time.time()))


async def get(c, device: str, path: str, query: str = "") -> dict:
    """`path` read (`asked`): its JSON, once its status is 200."""
    r = await asked(c, device, path, query)
    got = await r.json()
    assert r.status == 200, got
    return got


async def get_read(ctx: Context, c, device: str, path: str, query: str = "") -> dict:
    """`get` for one of the two session reads, judged once the said reads that it started have ended. Those routes
    wait `said.WAIT_S`, 5 s, for the stand-in's `session output` programs, which a loaded hera may take longer to
    run: so the read is asked for, every said read is waited for until it has ended, and the answer judged is the
    one asked for again after that, served from the cache those reads filled (M39 of the dashboard's whole-branch
    review)."""
    await get(c, device, path, query)
    await until(lambda: ctx.fleet.said.in_flight() + ctx.fleet.said.queued() == 0, timeout=60)
    return await get(c, device, path, query)


async def refused(c, device: str, path: str) -> tuple[int, str]:
    """`path` asked for and refused: its status, and the code of its error (C0.6)."""
    r = await asked(c, device, path)
    return r.status, (await r.json())["error"]["code"]


def by_title(body: dict) -> dict[str, dict]:
    """The snapshot's sessions, by title."""
    return {row["title"]: row for row in body["sessions"]}


async def next_event(r) -> list[str]:
    """The stream's next frame that is no comment and neither `counts` nor `health`."""
    while True:
        (frame,) = await frames(r, 1)
        if not frame[0].startswith(":") and frame[0] not in ("event: counts", "event: health"):
            return frame


def test_the_whole_snapshot_and_each_detail(tmp_path):
    with dashboard(tmp_path) as (cfg, ctx):
        async def go():
            device = await read_once(ctx)
            async with client_for(build_app(ctx)) as c:
                body = await get(c, device, "/v1/fleet")
                rows = by_title(body)
                assert list(body) == ["fleet_rev", "at", "sources", "hosts", "sessions", "conductors", "topics"]
                assert {t: (r["status"], r["reason"]["code"], r["role"]) for t, r in rows.items()} == READS
                assert [(h["host"], h["reachable"], h["listed"], h["archived"], h["mail_paused"])
                        for h in body["hosts"]] == [("hera", True, 19, 1, False), ("dev-remote", True, 2, 0, None)]
                assert all(source["as_of"] is not None for source in body["sources"].values())
                assert rows["dev-positron"]["positron"] is True
                assert rows["dev-exited"]["reason"]["text"] == "process exited with code 137"
                assert re.fullmatch(r"usage limit, resets [0-2][0-9]:[0-5][0-9]", rows["dev-limited"]["reason"]["text"])
                assert re.fullmatch(r"no pane progress since [0-2][0-9]:[0-5][0-9]",
                                    rows["dev-stalled"]["reason"]["text"])
                assert re.fullmatch(r"paused since [0-2][0-9]:[0-5][0-9]Z",
                                    rows["conductor-dev-quiet-steward"]["reason"]["text"])
                assert rows["dev-stalled"]["open_items"] == []                  # stale by the pass: a stall is no item (J92)
                (asks,) = rows["dev-menu"]["open_items"]
                assert asks.startswith("page:")
                assert rows["conductor-dev-steward"]["open_items"] == ["stq:dev-steward:dev-1"]
                assert not any(key in json.dumps(body) for key in ('"said"', '"doing"', '"last_response"'))
                assert [conductor["name"] for conductor in body["conductors"]] == [
                    "director", "dev-steward", "dev-quiet-steward"]
                quiet = body["conductors"][2]["steward"]
                assert (quiet["stale"], quiet["status"]["doorbell"], quiet["open_questions"]) == (True, "missing", [])
                assert quiet["paused_since"]
                assert body["conductors"][1]["steward"]["open_questions"] == ["stq:dev-steward:dev-1"]
                assert [(t["channel"], t["posts_7d"], t["steward"]) for t in body["topics"]] == [
                    ("dev-fleet", 12, "dev-steward"), ("dev-quiet", 0, "dev-quiet-steward"), ("fleet", 3, None)]
                assert body["topics"][0]["subscribers"] == ["dev-steward", "dev-worker"]
                assert {k: ctx.health()["sources"][k] for k in FLEET_SOURCES} == {
                    "channels": "ok", "mail_doctor": "ok", "session_output": "ok"}

                # the on-screen read: an archived session is left out, and a Positron session's words are served. A
                # session whose only work is a background shell has no doing line there, so that its row shows what
                # it said (F12 of the app's whole-branch review).
                archived = fleet.session_id(cfg, "dev-archived")
                shown = ("dev-workflow", "dev-doorbell", "dev-remote-workflow", "dev-remote-shell", "dev-positron")
                ids = [rows[t]["id"] for t in shown]
                seen = await get_read(ctx, c, device, "/v1/sessions", "ids=" + ",".join([*ids, archived]))
                assert [s["id"] for s in seen["sessions"]] == ids
                assert all(s["said"] and s["said_at"] and s["as_of"] for s in seen["sessions"])
                assert dict(zip(shown, (s["doing"] for s in seen["sessions"]))) == {
                    "dev-workflow": "workflow: ledger-check · 3/5 · 6m12s", "dev-doorbell": None,
                    "dev-remote-workflow": "workflow ledger-check 3/5 · 6m12s", "dev-remote-shell": None,
                    "dev-positron": None}

                # a session's detail, which serves the doing line of a background shell too
                for title in ("dev-doorbell", "dev-remote-shell"):
                    idle = await get_read(ctx, c, device, f"/v1/sessions/{rows[title]['id']}")
                    assert (idle["session"]["reason"]["code"], bool(idle["said"]), idle["doing"]) == (
                        "at_prompt_shell", True, "background shell")
                prose = await get_read(ctx, c, device, f"/v1/sessions/{rows['dev-prose']['id']}")
                assert (prose["session"]["title"], prose["session"]["status"], prose["doing"]) == (
                    "dev-prose", "needs_you", None)
                assert prose["last_response"] == {"text": panes.PROSE, "format": "markdown", "at": prose["said_at"],
                                                  "truncated": False}
                positron = await get_read(ctx, c, device, f"/v1/sessions/{rows['dev-positron']['id']}")
                assert positron["session"]["positron"] is True
                assert positron["last_response"]["text"] == panes.POSITRON
                assert await refused(c, device, f"/v1/sessions/{archived}") == (404, "session_not_listed")

                # a steward's detail
                steward = await get(c, device, "/v1/stewards/dev-steward")
                assert steward["members"] == [{"name": "dev-worker", "host": "hera", "harness": "claude"}]
                assert steward["digest"] is None
                assert [(x["decision"], x["by"]) for x in steward["decisions"]] == [
                    ("D-2", "default"), ("D-1", "worker")]
                assert (await get(c, device, "/v1/stewards/dev-steward", "digest=1"))["digest"]["text"].startswith("# ")
                quiet = await get(c, device, "/v1/stewards/dev-quiet-steward")
                assert (quiet["conductor"]["name"], quiet["decisions"]) == ("dev-quiet-steward", [])
                assert await refused(c, device, "/v1/stewards/dev-ops") == (404, "not_a_steward")
        run(go())


def test_what_dev_fleet_set_changes_reaches_the_snapshot_and_the_stream(tmp_path):
    with dashboard(tmp_path) as (cfg, ctx):
        async def go():
            device = await read_once(ctx)
            async with client_for(build_app(ctx)) as c:
                async def reads(title: str) -> tuple[str, str, str]:
                    """The fleet read again: the status of the session `title`, and its reason's code and text."""
                    row = by_title(await get(c, device, "/v1/fleet"))[title]
                    return row["status"], row["reason"]["code"], row["reason"]["text"]

                first = (await get(c, device, "/v1/fleet"))["fleet_rev"]
                r = await asked(c, device, "/v1/stream", f"after={head_seq(ctx.db)}")
                assert r.status == 200
                # the stream stands at `first` before anything changes, and opening it sent no `fleet` frame (CC-52)
                assert [frame[0] for frame in await frames(r, 2)] == ["event: counts", "event: health"]

                fleet.set_session(cfg, "dev-idle", {"status": "running", "substate": "running"})
                await ctx.catalog.refresh_local()
                await ctx.engine.tick()
                frame = await next_event(r)
                assert frame[0] == "event: fleet" and json.loads(frame[1][6:])["fleet_rev"] > first
                assert (await reads("dev-idle"))[:2] == ("working", "turn_running")

                fleet.set_remote(cfg, "dev-remote", reachable=False)
                await ctx.catalog.refresh_remotes()
                body = await get(c, device, "/v1/fleet")
                rows = by_title(body)
                assert [(h["host"], h["reachable"]) for h in body["hosts"]] == [("hera", True), ("dev-remote", False)]
                for title in ("dev-remote-workflow", "dev-remote-shell"):
                    assert rows[title]["status"] == "unreachable"
                    assert rows[title]["reason"]["text"].startswith("dev-remote unreachable since ")
                # the on-screen read of a session never read, on a host now unreachable: served from its last
                # listing, and no `session output` is run for it, which the runner would see
                ran, run_json = [], ctx.run

                async def seeing(argv, **options):
                    ran.append(argv)
                    return await run_json(argv, **options)

                ctx.run = seeing
                remote = rows["dev-remote-workflow"]["id"]
                seen = await get(c, device, "/v1/sessions", f"ids={remote}")
                assert seen["sessions"] == [{"id": remote, "said": None, "said_at": None,
                                             "doing": "workflow ledger-check 3/5 · 6m12s", "as_of": None}]
                assert ran == [] and ctx.fleet.said.in_flight() == 0

                fleet.set_mail(cfg, paused=True)
                await ctx.fleet.mail.refresh_doctor()
                assert (await get(c, device, "/v1/fleet"))["hosts"][0]["mail_paused"] is True

                fleet.set_session(cfg, "dev-idle", {"status": "waiting", "substate": "interactive-menu"})
                await ctx.catalog.refresh_local()
                assert await reads("dev-idle") == ("needs_you", "menu_open", "menu open, not yet in the inbox")
        run(go())
