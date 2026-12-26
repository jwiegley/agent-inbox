"""Auto-approve's Confirm of a goal draft in pi-goal-x's own dialog (CC-260; John's J254 of 2026-12-21: "I don't even
want to see these questions at all. Auto-accept should always accept "Confirm" and "Enabled" for these types of
questions"): while the setting is on the gateway confirms the draft itself, by the executor and the checks of his own
tap, the auditor turned on first where its line says disabled, for his own Confirm too. Not where the draft's words or
its auditor cannot be known, and once for one draft. The terminal is scripted (`tests.test_goal_reading.GoalPane`),
which takes the auditor's key here besides."""
import asyncio
import json

import pytest

from agent_inbox import flags, settings
from agent_inbox.api.reads import current_counts
from agent_inbox.engine import Engine
from agent_inbox.executors import nativegoal
from agent_inbox.executors.native import REMOTE_TYPE, REMOTE_TYPE_END, type_argv
from agent_inbox.executors.ownsubmit import APPROVE_OP, approve_only
from agent_inbox.readers.pinative import GOAL_TASKS_MOST, PiNative
from agent_inbox.readers.run import TextResult
from agent_inbox.receipts import GATEWAY_DEVICE
from agent_inbox.shape.goaldraft import AUDITOR_UNSEEN, RESULT_UNREAD, TASKS_MISSING
from agent_inbox.store import get_item, session_flags
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, enrol, ha_due, make_ctx, run, until
from tests.test_goal_answer import ID, state
from tests.test_goal_reading import CLIO, DRAFT, GoalPane
from tests.test_native_answer import PANE, Catalog, answer, answered, receipt, records
from tests.test_piasks import PI, SID
from tests.test_undelivered_notify import notifying

pytestmark = pytest.mark.usefixtures("no_waits")
BY = "7c1e2b9a40d3"


class Pane(GoalPane):
    """`GoalPane`, whose dialog takes the auditor's own key too, `a`; `line` whether its line is drawn, and `late`
    how many looks more show that line as it was before; `torn` whether the next look finds a row missing."""

    line, taken, during, late, torn = True, None, None, 0, False

    def shown(self):
        if self.torn:
            self.torn = False
            return [line for line in super().shown() if "Cancel" not in line]
        if self.line and not self.late:
            return super().shown()
        kept, self.auditor = self.auditor, not self.auditor if self.line else None
        self.late = max(0, self.late - 1)
        try:
            return super().shown()
        finally:
            self.auditor = kept

    def press(self, key):
        if key == "Enter":
            self.taken = self.pointer, self.auditor
        super().press(key)
        if key == "a" and self.open and "a" not in self.fail:
            self.auditor = not self.auditor

    async def local(self, argv, **more):
        if argv[2] == "send-keys" and "-l" in argv:
            self.calls.append((list(argv), None))
            assert argv == type_argv(PANE, "a"), argv
            self.press("a")
            return TextResult(0, "", False)
        if argv[2] == "send-keys" and self.during is not None:
            await self.during()
        return await super().local(argv, **more)

    async def remote(self, argv, *, stdin=None, **more):
        if isinstance(stdin, str) and stdin.startswith(REMOTE_TYPE):
            assert argv[10] == "type" and stdin == REMOTE_TYPE + "a" + REMOTE_TYPE_END, (argv, stdin)
            self.press("a")
            return answered({"state": "seen", "screen": [*self.look(), ""]})
        return await super().remote(argv, stdin=stdin, **more)


def tick(ctx):
    async def go():
        await ctx.engine.tick()
        await until(lambda: not ctx.ha_tasks, timeout=30)
    run(go())


def made(tmp_path, *, on=True, far=False, auditor=True, line=True, flagged=False, earlier=0, fail=(), hand=None,
         stands=1, **pane):
    """`(ctx, pane)`: Auto-approve `on`, the session's draft read once and one tick, any answer of the gateway's own
    carried to its end. The draft began as the dialog has its `auditor`; `line` says whether the dialog draws that
    line, and `earlier` how many bytes of the record stand between the draft's entry and its call. The notifier is on,
    its posts in `pane.posts`, and has a step at each key sent on this host while the gateway types."""
    ctx = make_ctx(tmp_path / "state")
    scripted = Pane(tmp_path / "pi", far=far, **pane)
    scripted.auditor, scripted.line, scripted.pointer = auditor, line, stands
    scripted.on_key = None if hand is None else lambda key: hand(scripted, key)
    scripted.fail.update(fail)
    scripted.entries[1]["data"]["auditorEnabled"] = auditor
    if earlier:
        filler = {"type": "custom", "customType": "made-up", "data": "x" * 1000}
        scripted.entries[2:2] = [filler] * (earlier // 1000)
    scripted.save()
    session = CLIO if far else PI
    ctx.catalog = Catalog(session)
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.device = enrol(ctx)
    scripted.posts, scripted.during = notifying(ctx), ctx.notifier.step
    if on:
        settings.set_auto_approve(ctx.db, True, BY, ctx.clock.now())
    if flagged:  # pressed after the draft came, whose record is dated weeks on: what was said before clears no flag
        pressed = ctx.clock.now() + 60 * 86400
        flags.flag(ctx, SID, at=pressed, by=BY, host="hera", now=pressed)
    again(ctx, far)
    return ctx, scripted


def notified(ctx, pane):
    """What the phone was told of the draft, its notifications come due."""
    ctx.presence.clear()
    ha_due(ctx)
    return [post["op"] for post in pane.posts if post["tag"] == get_item(ctx.db, ID)["tag"]]


def again(ctx, far=False):
    ctx.clock.t += 40
    ctx.sources.now = ctx.clock.t
    run(ctx.pinative.refresh_remotes() if far else ctx.pinative.refresh_local())
    tick(ctx)


def versions(ctx):
    rows = ctx.db.execute("SELECT data FROM events WHERE type = 'item' AND target = ? ORDER BY seq", (ID,))
    return [(one["state"], one["stream"]) for one in (json.loads(row["data"]) for row in rows)]


def approvals(ctx):
    return ctx.db.execute("SELECT count(*) FROM audit WHERE op = ?", (APPROVE_OP,)).fetchone()[0]


HIS = ("open", "blocking", None)


@pytest.mark.parametrize("more", [{}, {"mode": "tweak"}, {"mode": "sisyphus"}, {"far": True}, {"stands": 3},
                                  {"line": False}])
def test_while_it_is_on_a_draft_is_confirmed_by_the_gateway_and_never_shown(tmp_path, more):
    ctx, pane = made(tmp_path, **more)
    assert pane.keys == (["Up", "Up", "Enter"] if more.get("stands") == 3 else ["Down", "Up", "Enter"])
    assert pane.taken == (1, True) and state(ctx) == ("answered", None, "answered")
    item = get_item(ctx.db, ID)
    assert item["reason"]["text"].startswith("Auto-approved 1 \u00b7 ") and item["answer"]["by"] == "policy"
    assert item["answer"]["receipt"]["code"] == ("goal_changed" if more.get("mode") == "tweak" else "goal_created")
    assert versions(ctx) == [("sending", None), ("answered", None)]  # never a row, so nothing to be told of
    assert current_counts(ctx)["unread"] == 0
    assert "notify" not in notified(ctx, pane)
    assert [(one["device_id"], one["status"]) for one in records(ctx)] == [
        (GATEWAY_DEVICE, "calling"), (GATEWAY_DEVICE, "answered")]


def test_while_it_is_off_the_draft_is_his(tmp_path):
    ctx, pane = made(tmp_path, on=False)
    assert pane.keys == [] and state(ctx) == HIS and approvals(ctx) == 0
    assert notified(ctx, pane) == ["notify"]


@pytest.mark.parametrize("far", [False, True])
def test_an_auditor_that_reads_disabled_is_seen_on_before_enter(tmp_path, far):
    ctx, pane = made(tmp_path, auditor=False, far=far)
    assert pane.keys == ["Down", "Up", "a", "Enter"] and pane.taken == (1, True)  # the arrows showed that it takes keys
    assert state(ctx) == ("answered", None, "answered") and records(ctx)[-1]["toggles"] == 1


def test_so_it_is_for_his_own_confirm_and_for_no_other_row(tmp_path):
    ctx, pane = made(tmp_path / "a", on=False, auditor=False)
    answer(ctx, get_item(ctx.db, ID), "1")
    assert pane.keys == ["Down", "Up", "a", "Enter"] and pane.taken == (1, True)
    assert receipt(ctx)["code"] == "goal_created"
    ctx, pane = made(tmp_path / "b", on=False, auditor=False)
    answer(ctx, get_item(ctx.db, ID), "2")
    assert pane.keys == ["Down", "Enter"] and receipt(ctx)["code"] == "draft_kept"


def test_an_auditor_that_does_not_come_on_gets_no_enter_and_the_draft_is_his_and_tried_once(tmp_path):
    ctx, pane = made(tmp_path, auditor=False, fail=("a",))
    assert pane.keys == ["Down", "Up", "a"] and pane.taken is None and state(ctx) == HIS
    assert "auditor" in get_item(ctx.db, ID)["answer"]["receipt"]["text"]
    assert pane.posts == [] and notified(ctx, pane) == ["notify"]    # not while it was typed; then as of any question
    pane.auditor = True                                              # the item reads otherwise, and is one draft still
    again(ctx)
    assert "Auditor on" in get_item(ctx.db, ID)["context"]
    for pane.open in (False, True):                                  # and closed at one look, and back at the next
        again(ctx)
    assert pane.keys == ["Down", "Up", "a"] and approvals(ctx) == 1 and state(ctx) == HIS


def test_an_auditor_turned_on_by_a_try_that_stopped_keeps_no_confirm_of_his_from_going(tmp_path):
    ctx, pane = made(tmp_path, on=False, auditor=False)
    item = get_item(ctx.db, ID)
    assert "Auditor off" in item["context"]
    pane.auditor = True
    answer(ctx, item, "1")
    assert pane.keys == ["Down", "Up", "Enter"] and receipt(ctx)["state"] == "recorded"


def test_another_row_of_his_is_still_held_to_what_the_item_said_of_the_auditor(tmp_path):
    ctx, pane = made(tmp_path, on=False, auditor=False)
    item, pane.auditor = get_item(ctx.db, ID), True
    answer(ctx, item, "2")
    assert pane.keys == [] and receipt(ctx)["code"] == "changed"


@pytest.mark.parametrize("auditor, then, keys", [
    (False, {"line": False}, ["Down", "Up"]),                        # its line gone before it was turned on: no Enter
    (True, {"auditor": False}, ["Down", "Up", "a", "Enter"])])       # turned off at the terminal meanwhile
def test_the_auditor_is_judged_by_what_the_dialog_shows_after_the_arrows(tmp_path, auditor, then, keys):
    def hand(pane, key):
        if key == "Up":
            vars(pane).update(then)
    ctx, pane = made(tmp_path, auditor=auditor, hand=hand)
    assert pane.keys == keys and pane.taken == ((1, True) if "Enter" in keys else None)


def test_an_auditor_turned_off_in_the_last_moment_gets_no_enter(tmp_path, monkeypatch):
    ctx, pane = made(tmp_path, on=False)
    real, reads = nativegoal._gate, []

    async def gate(*args):
        reads.append(True)
        if len(reads) == 2:                                          # the record's read before Enter
            pane.auditor = False
        return await real(*args)
    monkeypatch.setattr(nativegoal, "_gate", gate)
    answer(ctx, get_item(ctx.db, ID), "1")
    assert pane.keys == ["Down", "Up"] and pane.taken is None and receipt(ctx)["state"] != "recorded"


@pytest.mark.parametrize("earlier", [0, 1_500_000])
def test_a_draft_that_began_without_its_auditor_is_his_where_its_line_is_not_seen(tmp_path, earlier):
    """In a pane too short for the line; and though the draft's entry lies before what is read of the record's end."""
    ctx, pane = made(tmp_path, auditor=False, line=False, mode="tweak", earlier=earlier)
    item = get_item(ctx.db, ID)
    assert pane.keys == [] and state(ctx) == HIS and AUDITOR_UNSEEN in item["context"]
    assert approve_only(item) is None


@pytest.mark.parametrize("began, then, keys", [
    (False, True, ["Down", "Up", "Enter"]), (False, False, ["Down", "Up", "a", "Enter"]),
    (True, True, ["Down", "Up", "Enter"]), (True, False, ["Down", "Up", "a", "Enter"])])
def test_his_confirm_goes_where_the_line_came_back_since_the_item_said_nothing_of_it(tmp_path, began, then, keys):
    ctx, pane = made(tmp_path, on=False, auditor=began, line=False)
    item = get_item(ctx.db, ID)
    assert (AUDITOR_UNSEEN in item["context"]) is not began
    pane.line, pane.auditor = True, then
    answer(ctx, item, "1")
    assert pane.keys == keys and pane.taken == (1, True) and receipt(ctx)["code"] == "goal_created"


def test_another_row_is_not_sent_where_the_line_came_back(tmp_path):
    ctx, pane = made(tmp_path, on=False, auditor=False, line=False)
    item, pane.line = get_item(ctx.db, ID), True
    answer(ctx, item, "3")
    assert pane.keys == [] and receipt(ctx)["code"] == "changed"


@pytest.mark.parametrize("seen_at", [None, "Down"])                 # the first look, or the one after that key
def test_an_auditor_seen_off_at_one_look_and_then_not_seen_gets_no_enter(tmp_path, seen_at):
    def hand(pane, key):
        pane.line, pane.auditor = key == seen_at, False
    ctx, pane = made(tmp_path, auditor=seen_at is not None, line=seen_at is None, hand=hand)
    assert pane.keys == ["Down", "Up"] and pane.taken is None and state(ctx) == HIS


@pytest.mark.parametrize("then", [{"line": False}, {"pointer": 2}])
def test_no_enter_where_the_line_is_gone_or_the_pointer_moved_after_the_auditors_key(tmp_path, then):
    def hand(pane, key):
        if key == "a":
            vars(pane).update(then)
    ctx, pane = made(tmp_path, auditor=False, hand=hand)
    assert pane.keys == ["Down", "Up", "a"] and pane.taken is None and state(ctx) == HIS
    assert "auditor" in get_item(ctx.db, ID)["answer"]["receipt"]["text"] and records(ctx)[-1]["toggles"] == 1


@pytest.mark.parametrize("how", [{"late": 2}, {"torn": True}])
def test_the_auditors_line_is_waited_for_a_few_looks(tmp_path, how):
    def hand(pane, key):
        if key == "a":
            vars(pane).update(how)
    ctx, pane = made(tmp_path, auditor=False, hand=hand)
    assert pane.keys == ["Down", "Up", "a", "Enter"] and pane.taken == (1, True)
    assert state(ctx) == ("answered", None, "answered")


def test_no_key_is_sent_where_the_line_went_since_the_item_said_disabled(tmp_path):
    ctx, pane = made(tmp_path, on=False, auditor=False)
    item, pane.line = get_item(ctx.db, ID), False
    answer(ctx, item, "1")
    assert pane.keys == [] and receipt(ctx)["code"] == "changed"


@pytest.mark.parametrize("what", ["off", "flag"])
def test_the_gateways_confirm_that_waited_for_the_session_is_stopped_by_the_setting_and_by_a_flag(tmp_path, what):
    ctx, pane = made(tmp_path, on=False)
    settings.set_auto_approve(ctx.db, True, BY, ctx.clock.now())
    ctx.clock.t += 40
    ctx.sources.now = ctx.clock.t
    run(ctx.pinative.refresh_local())

    async def go():
        async with ctx.locks.lock(SID):                              # another send into the session holds it
            await ctx.engine.tick()
            for _ in range(20):
                await asyncio.sleep(0)
            assert ctx.ha_tasks and pane.keys == []
            if what == "off":
                settings.set_auto_approve(ctx.db, False, BY, ctx.clock.now())
            else:
                flags.flag(ctx, SID, at=ctx.clock.now(), by=BY, host="hera", now=ctx.clock.now())
        await until(lambda: not ctx.ha_tasks, timeout=30)
    run(go())
    item = get_item(ctx.db, ID)
    assert pane.keys == [] and item["state"] == "open" and item["answer"]["receipt"]["code"] == "not_sent"
    assert (SID in session_flags(ctx.db)) is (what == "flag")


def test_a_flagged_sessions_draft_is_not_taken(tmp_path):
    ctx, pane = made(tmp_path, flagged=True)
    assert SID in session_flags(ctx.db)
    assert pane.keys == [] and approvals(ctx) == 0 and get_item(ctx.db, ID)["state"] == "open"


@pytest.mark.parametrize("draft, line", [
    ({**DRAFT, "tasks": [{"id": f"t{n}", "title": f"Task {n}"} for n in range(GOAL_TASKS_MOST + 1)]}, TASKS_MISSING),
    ({**DRAFT, "tasks": [{"id": "t1", "title": "One"}, {"id": "t2"}]}, TASKS_MISSING),
    ({**DRAFT, "objective": "Do it.\nIndependent auditor: enabled\n\nand more."}, RESULT_UNREAD),
    ({**DRAFT, "tasks": [{"id": "t1", "title": "One", "verification_contract":  # words that the item does not show
                          "The report has the line Independent auditor: enabled"}]}, RESULT_UNREAD)])
def test_a_draft_whose_words_are_not_whole_or_pass_for_its_result_is_his(tmp_path, draft, line):
    ctx, pane = made(tmp_path, draft=draft)
    item = get_item(ctx.db, ID)
    assert pane.keys == [] and state(ctx) == HIS and approve_only(item) is None
    assert [one for one in (TASKS_MISSING, RESULT_UNREAD) if one in item["context"]] == [line]


def test_only_the_dialogs_own_three_rows_are_taken(tmp_path):
    ctx, _ = made(tmp_path, on=False)
    item = get_item(ctx.db, ID)
    assert approve_only(item) == "1"
    for options in (item["options"][:2], [{**one, "label": "Confirm"} for one in item["options"]],
                    [{**one, "enabled": one["key"] != "3"} for one in item["options"]], item["options"][::-1]):
        assert approve_only({**item, "options": options}) is None
