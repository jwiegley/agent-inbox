"""A dialog that still waits is never closed for want of a look (CC-237): the first reading of a terminal dialog's
waiting calls by a reader that has just begun, after a gateway's restart, and a look at the pane that could not be
had, once or many times over (a pane scrolled back in tmux, a look that failed), each leave the dialog's item open
while the store holds it open, or while John's answer to it is on its way. Five kinds of dialog are held to it:
pi-warden's, pi-goal-x's questionnaire and its task list, a script's select dialog and a Codex approval; on this
host and, but for Codex, on another."""
import dataclasses

import pytest

from agent_inbox.engine import Engine
from agent_inbox.notify.policy import withdraw
from agent_inbox.readers import wardenscreen
from agent_inbox.readers.codexnative import APPROVAL_CALL, CodexRecords
from agent_inbox.readers.goaldialogs import QUEST_CALL, TASKS_CALL
from agent_inbox.readers.pinative import PiNative
from agent_inbox.readers.wardenheld import CONFIRM_CALL
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item, open_items
from tests.codexboxes import ApprovalPane
from tests.fakes import FakeSources
from tests.goalpanes import ONE_KEYS, TASKS_KEYS, GoalPane, quest, tasks
from tests.helpers import CTX_NOW, enrol, ha_ctx, ha_due, make_ctx, run
from tests.selectpanes import SelectPane
from tests.test_native_answer import Catalog, answer, receipt
from tests.test_piasks import PI, SID
from tests.test_redelivery import turn
from tests.test_pinative import ask
from tests.wardenboxes import WardenPane, call, calling

CLIO = dataclasses.replace(PI, host="clio", remote="clio")
CODEX = dataclasses.replace(PI, tool="codex", title="codex-work")
TOUCH = {"cmd": "touch made-up-file.txt", "justification": "Make it?"}
KINDS = ("warden", "quest", "tasks", "select", "codex")
PI_KINDS = KINDS[:-1]
# Each kind on this host, and each but Codex's on another
WHERE = [(kind, False) for kind in KINDS] + [(kind, True) for kind in PI_KINDS]
# The ids of the items, but for the select dialog's, whose id holds a digest of its words
IDS = {"warden": native_id(SID, CONFIRM_CALL + "c1"), "quest": native_id(SID, QUEST_CALL + "q1#1"),
       "tasks": native_id(SID, TASKS_CALL + "s1"), "codex": native_id(SID, APPROVAL_CALL + "call_a")}

pytestmark = pytest.mark.usefixtures("no_waits")


class Stand:
    """A session of `kind` whose dialog the real reader has made an item of, its pane and its record scripted: on
    this host, or on another where `far`, the pane made with `pane`. `ha` gives the context a notifier
    (`tests.helpers.ha_ctx`); `then`, a call that the dialog's own call's message makes after it; and `bridge`,
    hera and clio taking bridge questions."""

    def __init__(self, tmp_path, kind, far=False, ha=False, then=None, bridge=False, **pane):
        self.kind, self.far = kind, far
        if ha:
            self.ctx, self.posts = ha_ctx(tmp_path / "state", "prod")
        else:
            self.ctx, self.posts = make_ctx(tmp_path / "state"), None
        ctx, root = self.ctx, tmp_path / "pi"
        if kind == "codex":
            self.root, self.session = tmp_path / "nowhere", CODEX
            self.pane = ApprovalPane(tmp_path / "codex", ("call_a", TOUCH), **pane)
        else:
            self.root, self.session = root, CLIO if far else PI
            self.pane = {"warden": lambda: WardenPane(root, call(), *([then] if then else []), far=far, held=["c1"],
                                                      **pane),
                         "quest": lambda: GoalPane(root, quest("q1"), ONE_KEYS, "one-open", far=far),
                         "tasks": lambda: GoalPane(root, tasks("s1"), TASKS_KEYS, "tasks-open", far=far, draft=False),
                         "select": lambda: SelectPane(root, far=far)}[kind]()
        if then is not None and kind == "select":
            self.pane.entries[-1] = calling(self.pane.blocks[0], then)
            self.pane.save()
        if bridge:
            ctx.question_hosts = ctx.warden_question_hosts = frozenset({"hera", "clio"})
        ctx.catalog = Catalog(self.session)
        ctx.run_text, ctx.run = self.pane.local, self.pane.remote
        ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: self.session}, hosts=ctx.catalog.hosts(), stewards={})
        self.start()
        for _ in range(3 if kind == "select" else 2):       # the calls; a look (a select dialog's first is once)
            self.round()
        assert self.state() == ("open", "blocking", None), self.state()

    def start(self):
        """A new reader and a new engine over the same store, as the gateway's start makes them."""
        ctx = self.ctx
        if self.kind == "codex":
            ctx.pinative = PiNative(ctx, roots=(), claude_roots=(), codex=CodexRecords((self.root,)))
        else:
            ctx.pinative = PiNative(ctx, roots=(self.root,), claude_roots=())
        ctx.engine = Engine(ctx, ctx.sources)
        ctx.holds.attach(ctx.engine)

    def round(self, later=10.0):
        """One round of the reader, `later` seconds on, and a tick: the reading that it then keeps."""
        self.ctx.clock.t += later
        self.ctx.sources.now = self.ctx.clock.t
        run(self.ctx.pinative.refresh_remotes() if self.far else self.ctx.pinative.refresh_local())
        run(self.ctx.engine.tick())
        return self.ctx.pinative.readings()[SID][0]

    @property
    def item_id(self):
        if self.kind != "select":
            return IDS[self.kind]
        [row] = self.ctx.db.execute("SELECT id FROM items WHERE id LIKE 'page:%'").fetchall()
        return row["id"]

    def item(self):
        return get_item(self.ctx.db, self.item_id)

    def state(self):
        item = self.item()
        return None if item is None else (item["state"], item["stream"], (item["reason"] or {}).get("code"))

    def unreadable(self, how):
        """The pane scrolled back in tmux, or each look at it failing."""
        if how == "scrolled":
            self.pane.tmux_mode = "1"
        else:
            self.pane.fail.add("look")

    def readable(self):
        self.pane.tmux_mode = "0"
        self.pane.fail.discard("look")


def items_of(ctx):
    return [item["id"] for item in open_items(ctx.db)]


# After a restart.

@pytest.mark.parametrize("kind, far", WHERE)
def test_a_new_reader_closes_no_dialogs_item_that_stands_at_its_first_reading(tmp_path, kind, far):
    stand = Stand(tmp_path, kind, far)
    stand.start()                                            # the gateway restarted
    for _ in range(4):
        reading = stand.round()
        assert stand.state() == ("open", "blocking", None), (reading, stand.state())
    assert reading.state == "pending" and items_of(stand.ctx) == [stand.item_id]


@pytest.mark.parametrize("kind", KINDS)
def test_only_an_item_of_the_session_and_of_one_of_its_waiting_calls_stands(tmp_path, kind):
    stand = Stand(tmp_path, kind)
    head = APPROVAL_CALL if kind == "codex" else CONFIRM_CALL
    call = {"warden": "c1", "quest": "q1", "tasks": "s1", "select": "k1", "codex": "call_a"}[kind]
    reader = stand.ctx.pinative
    assert wardenscreen._stands(reader, stand.session, ("c0", call), head)
    assert not wardenscreen._stands(reader, stand.session, ("c0", call + "x"), head)
    assert not wardenscreen._stands(reader, dataclasses.replace(stand.session, id="another"), (call,), head)


@pytest.mark.parametrize("kind, far", [("warden", False), ("warden", True), ("codex", False)])
def test_a_dialog_answered_while_the_gateway_was_down_leaves_at_the_first_look(tmp_path, kind, far):
    stand = Stand(tmp_path, kind, far, runs=True)
    stand.pane.press("Enter")                                # Yes, at the terminal, while nothing reads: the
    assert stand.pane.open is False                          # dialog is gone, and its command runs with no result
    stand.start()
    first = stand.round()
    assert (first.state, first.cause) == ("unknown", "screen-unread")   # not looked at yet: nothing proved
    assert stand.state() == ("open", "blocking", None)
    stand.round()                                            # the look: no dialog
    assert stand.state() == ("resolved_elsewhere", None, "answered_in_pane")


def test_no_clear_is_queued_for_a_card_across_a_restart(tmp_path):
    stand = Stand(tmp_path, "warden", ha=True)
    ctx = stand.ctx
    ha_due(ctx)
    assert [post["op"] for post in stand.posts] == ["notify"]   # the card stands on his phone
    stand.start()
    for _ in range(4):
        stand.round()
        withdraw(ctx, ctx.clock.now())
        assert [row["what"] for row in ctx.notifier.sender.queued()] == []
        assert stand.state() == ("open", "blocking", None)


# Looks that could not be had.

@pytest.mark.parametrize("how", ["scrolled", "look"])
@pytest.mark.parametrize("kind", KINDS)
def test_looks_that_cannot_be_had_close_nothing_however_many_in_a_row(tmp_path, kind, how):
    stand = Stand(tmp_path, kind)
    stand.unreadable(how)
    for _ in range(3):
        reading = stand.round()
        assert (reading.state, reading.cause) == ("unknown", "screen-unread")
        assert stand.state() == ("open", "blocking", None)
    assert stand.ctx.pinative.unread_sessions(stand.ctx.clock.t + 3600) == []
    stand.readable()
    assert stand.round().state == "pending" and stand.state() == ("open", "blocking", None)


# John's answer, kept for another try.

def kept_and_tried(stand, restart):
    """John's tap while the pane cannot be read: kept for another try (C8.21). Three rounds with ticks and the
    tries' turns, a restart among them where `restart`, then the pane readable again: his answer is delivered
    once, and the item is `answered`."""
    ctx = stand.ctx
    ctx.device = enrol(ctx)
    item = stand.item()
    status, _ = answer(ctx, item, "1")
    assert status == 202 and stand.pane.keys == []
    assert receipt(ctx)["state"] == "retrying" and stand.state() == ("delivering", None, None)
    for n in range(3):
        if restart and n == 1:
            stand.start()
        stand.round()
        turn(ctx, 30)
        assert receipt(ctx)["state"] == "retrying", receipt(ctx)
        assert stand.state() == ("delivering", None, None) and stand.pane.keys == []
    stand.readable()
    turn(ctx, 120)
    assert stand.pane.keys.count("Enter") == 1, stand.pane.keys
    assert receipt(ctx)["state"] in ("recorded", "sent") and stand.state()[:2] == ("answered", None)
    stand.round(), turn(ctx, 120)
    assert stand.pane.keys.count("Enter") == 1 and stand.state()[:2] == ("answered", None)


@pytest.mark.parametrize("restart", [False, True])
@pytest.mark.parametrize("how", ["scrolled", "look"])
@pytest.mark.parametrize("kind", ["warden", "select"])
def test_his_answer_kept_for_another_try_is_delivered_once_the_pane_can_be_read(tmp_path, kind, how, restart):
    stand = Stand(tmp_path, kind)
    stand.unreadable(how)
    kept_and_tried(stand, restart)


# A dialog that stands now is not hidden by a later call of the same message: a script's dialog, or pi-warden's, with
# an `ask_user` call after its own in one message, whose tool has not begun.

@pytest.mark.parametrize("bridge", [False, True])
@pytest.mark.parametrize("kind, far", [("warden", False), ("warden", True), ("select", False), ("select", True)])
def test_a_dialog_before_a_question_of_its_own_message_is_asked_and_no_health_matter(tmp_path, kind, far, bridge):
    stand = Stand(tmp_path, kind, far, then=ask("q9"), bridge=bridge)
    for _ in range(40):                                      # 400 s and more: the dialog waits on him all the while
        reading = stand.round()
        assert reading.state == "pending" and stand.state() == ("open", "blocking", None)
        assert stand.ctx.pinative.unread_sessions(stand.ctx.clock.t) == []
    assert items_of(stand.ctx) == [stand.item_id]           # and the question behind it has no item yet


# A session that died: agent-deck lists it `error` (a pane gone with no exit code, every waiting dialog of a host
# after its reboot), and its pane gives no terminal. Its dialog's item is held by nothing then, and leaves at the
# look after the first, as before CC-237; a pane that only cannot be read, or a session listed alive, holds it still.

def died(stand, status="error"):
    gone = dataclasses.replace(stand.session, status=status)
    stand.ctx.catalog.listed[SID] = gone
    stand.ctx.sources.sessions[SID] = gone


@pytest.mark.parametrize("kind, far", WHERE)
def test_the_dialog_of_a_session_that_died_leaves_at_the_second_look(tmp_path, kind, far):
    stand = Stand(tmp_path, kind, far)
    died(stand)
    stand.pane.dead = "1"
    first = stand.round()
    assert (first.state, first.cause) == ("unknown", "screen-unread") and stand.state() == ("open", "blocking", None)
    stand.round()
    assert stand.state()[:2] == ("resolved_elsewhere", None), stand.state()


@pytest.mark.parametrize("how", ["scrolled", "alive"])
@pytest.mark.parametrize("kind", KINDS)
def test_a_pane_that_cannot_be_read_or_a_session_listed_alive_holds_the_dialog_still(tmp_path, kind, how):
    stand = Stand(tmp_path, kind)
    if how == "scrolled":
        died(stand)
        stand.pane.tmux_mode = "1"
    else:
        died(stand, "waiting")
        stand.pane.dead = "1"
    for _ in range(3):
        stand.round()
        assert stand.state() == ("open", "blocking", None)


# One read of the record that proves nothing, with no restart and no scrolled pane: its reading `unknown` holds no
# waiting call, so the next good read is the calls' first sight again, which the item standing makes `unknown`.

@pytest.mark.parametrize("kind, far", [(kind, far) for kind, far in WHERE if kind != "codex"])
def test_one_read_that_proves_nothing_closes_no_dialogs_item(tmp_path, kind, far):
    stand = Stand(tmp_path, kind, far)
    stand.pane.entries.append("a line that is no entry")         # a tail that proves nothing
    stand.pane.save()
    reading = stand.round()
    assert reading.state == "unknown" and stand.state() == ("open", "blocking", None)
    stand.pane.entries.pop()
    stand.pane.save()
    for _ in range(3):
        stand.round()
        assert stand.state() == ("open", "blocking", None)
    assert stand.round().state == "pending"
