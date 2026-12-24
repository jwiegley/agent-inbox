"""Auto-approve's Confirm of pi-goal-x's proposal of a goal draft that a script's call opened (CC-231; John's J254 of
2026-12-21: "Auto-accept should always accept "Confirm" and "Enabled" for these types of questions"): while the
setting is on, the gateway answers the dialog itself, by its row titled exactly `Confirm`, its auditor turned on
first, through the dialog's own executor and audited as every approval is; and it takes no other dialog read from a
screen, whatever its labels, nor one whose titles are not exact. The terminal is scripted, drawn as pi-goal-x draws
the frame (`tests.selectpanes`); no word of a real session's is in this file."""
import asyncio
import dataclasses
import json

import pytest

from agent_inbox import flags, settings
from agent_inbox.api.reads import current_counts
from agent_inbox.audit import verify_chain
from agent_inbox.engine import Engine
from agent_inbox.executors import nativeselect
from agent_inbox.executors.ownsubmit import APPROVE_OP, approve_only
from agent_inbox.readers.pinative import PiNative
from agent_inbox.receipts import GATEWAY_DEVICE
from agent_inbox.shape.selectdialog import CONFIRM
from agent_inbox.store import get_item
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, make_ctx, run, until
from tests.selectpanes import DRAFT, QUEST, SISYPHUS, Dialog, SelectPane
from tests.test_native_answer import Catalog
from tests.test_piasks import PI, SID

pytestmark = pytest.mark.usefixtures("no_waits")


@pytest.fixture(autouse=True)
def stands_at_once(monkeypatch):
    monkeypatch.setattr(nativeselect, "STANDS_S", 0)


def tick(ctx):
    async def go():
        await ctx.engine.tick()
        await until(lambda: not ctx.ha_tasks, timeout=30)
    run(go())


def made(tmp_path, dialog=DRAFT, *, on=True, **pane):
    """A context with Auto-approve `on`, whose reader has read the session's dialog at its third round and whose
    engine has ticked once over it, carrying any answer of its own to its end: `(ctx, pane, item)`."""
    ctx = make_ctx(tmp_path / "state")
    scripted = SelectPane(tmp_path / "pi", dialog, **pane)
    ctx.catalog = Catalog(PI)
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: PI}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    if on:
        settings.set_auto_approve(ctx.db, True, "7c1e2b9a40d3", ctx.clock.now())
    for _ in range(3):
        run(ctx.pinative.refresh_local())
    tick(ctx)
    [row] = ctx.db.execute("SELECT id FROM items WHERE id LIKE 'page:%'").fetchall()
    return ctx, scripted, get_item(ctx.db, row["id"])


def records(ctx, op="native-answer"):
    return [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit WHERE op = ? ORDER BY seq",
                                                              (op,))]


def versions(ctx, item_id):
    rows = ctx.db.execute("SELECT data FROM events WHERE type = 'item' AND target = ? ORDER BY seq", (item_id,))
    return [(one["state"], one["stream"]) for one in (json.loads(row["data"]) for row in rows)]


@pytest.mark.parametrize("dialog", [DRAFT, SISYPHUS])
def test_while_it_is_on_a_goal_drafts_dialog_is_confirmed_by_the_gateway_and_never_shown(tmp_path, dialog):
    ctx, pane, item = made(tmp_path, dialog)
    assert pane.keys == ["Down", "Up", "Enter"] and pane.chosen == [(1, True)]   # seen live on Confirm; Enter
    assert (item["state"], item["stream"], item["reason"]["code"]) == ("answered", None, "answered")
    assert item["reason"]["text"].startswith("Auto-approved 1 \u00b7 ")
    answer = item["answer"]
    assert (answer["by"], answer["device_id"], answer["choice"], answer["receipt"]["code"]) == (
        "policy", None, "1", "dialog_closed")
    assert versions(ctx, item["id"]) == [("sending", None), ("answered", None)]   # never open: no row, no count
    assert current_counts(ctx)["unread"] == 0
    (accepted,) = records(ctx, APPROVE_OP)
    assert (accepted["device_id"], accepted["target"], accepted["verdict"]) == (GATEWAY_DEVICE, item["id"], "accepted")
    assert [(one["device_id"], one["status"], one.get("toggles")) for one in records(ctx)] == [
        (GATEWAY_DEVICE, "calling", None), (GATEWAY_DEVICE, "answered", 0)]
    assert "Goal Draft" not in json.dumps(records(ctx) + records(ctx, APPROVE_OP)) and verify_chain(ctx.db)[:2] == (
        True, None)
    tick(ctx)
    assert pane.keys == ["Down", "Up", "Enter"] and len(records(ctx, APPROVE_OP)) == 1


def test_an_auditor_that_reads_disabled_is_turned_on_before_confirm(tmp_path):
    ctx, pane, item = made(tmp_path, dataclasses.replace(DRAFT, auditor=False))
    assert pane.keys == ["a", "Down", "Up", "Enter"] and pane.chosen == [(1, True)]
    assert item["state"] == "answered" and records(ctx)[-1]["toggles"] == 1


def test_confirm_is_never_sent_while_the_auditor_reads_disabled(tmp_path):
    """The auditor's key is pressed and its line still says disabled: nothing more is sent, and the gateway's
    answer is not kept; the question is his, with its buttons."""
    ctx, pane, item = made(tmp_path, dataclasses.replace(DRAFT, auditor=False), deaf=("a",))
    assert pane.keys == ["a"] and pane.chosen == [] and pane.dialog.auditor is False
    assert (item["state"], item["stream"]) == ("open", "blocking")
    assert item["answer"]["receipt"]["code"] == "not_sent" and "auditor" in item["answer"]["receipt"]["text"]
    assert [(one["status"], one.get("reason")) for one in records(ctx)] == [("calling", None),
                                                                             ("not_sent", "auditor_off")]


@pytest.mark.parametrize("what", ["off", "flag"])
def test_the_gateways_confirm_that_waited_for_the_session_is_stopped_by_the_setting_and_by_a_flag(tmp_path, what):
    ctx, pane, item = made(tmp_path, on=False)
    now, by = ctx.clock.now(), "7c1e2b9a40d3"
    settings.set_auto_approve(ctx.db, True, by, now)

    async def go():
        async with ctx.locks.lock(SID):                              # another send into the session holds it
            await ctx.engine.tick()
            for _ in range(20):
                await asyncio.sleep(0)
            assert ctx.ha_tasks and pane.keys == []
            if what == "off":
                settings.set_auto_approve(ctx.db, False, by, now)
            else:
                flags.flag(ctx, SID, at=now, by=by, host="hera", now=now)
        await until(lambda: not ctx.ha_tasks, timeout=30)
    run(go())
    item = get_item(ctx.db, item["id"])
    assert pane.keys == [] and item["state"] == "open" and item["answer"]["receipt"]["code"] == "not_sent"


def test_while_it_is_off_the_dialog_comes_to_him_as_a_poll(tmp_path):
    ctx, pane, item = made(tmp_path, on=False)
    assert pane.keys == [] and (item["state"], item["stream"]) == ("open", "blocking")
    assert approve_only(item) == "1" and records(ctx, APPROVE_OP) == []


@pytest.mark.parametrize("dialog", [
    dataclasses.replace(DRAFT, options=(("Confirm now", "create this goal now"), *DRAFT.options[1:])),
    dataclasses.replace(DRAFT, question="Confirm Goal Draft?"),
    dataclasses.replace(DRAFT, auditor=None),
    QUEST,
    Dialog("Shall I go on with the plan as written?", (), (("Approve", "Go on as written."), ("Reject", "Stop here."))),
    Dialog("Proceed?", (), ((CONFIRM, None), ("Cancel", None))),
])
def test_no_other_dialog_read_from_a_screen_is_taken_whatever_its_labels(tmp_path, dialog):
    ctx, pane, item = made(tmp_path, dialog)
    assert pane.keys == [] and (item["state"], item["stream"]) == ("open", "blocking")
    assert approve_only(item, protected=True) is None and records(ctx, APPROVE_OP) == []
