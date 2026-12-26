"""Pi's idle dialog that nobody answers gets one Return after five minutes (CC-266; John's J277): what the reader sees
of it here and on another host, when the gateway presses, and when it does not. The reader, the engine and the records
are the gateway's own; the pane is `tests.pipanes`, and the far side's script is run by each shell there is."""
import asyncio
import contextlib
import dataclasses
import json

import pytest

from agent_inbox.clock import zoned_seconds
from agent_inbox.engine import Engine
from agent_inbox.executors import idlewait, questionlock
from agent_inbox.executors.pibox import IDLE_KEYS
from agent_inbox.flags import flag
from agent_inbox.readers import pinative
from agent_inbox.readers.piheld import HeldRecords
from agent_inbox.readers.run import RunResult
from tests.fakes import FakeSources
from tests.helpers import run
from tests.pipanes import FOOT, RULE
from tests.test_into_work import ASKED, Work, no_waits  # noqa: F401
from tests.test_piasks import SID
from tests.test_piheld_remote import EVERY, Far, record
from tests.test_pinative import AT, OTHER, assistant
from tests.test_warden_reading import call, calls, says

LINE = "Session idle for 38m46s; 10.1% context exceeds 10%"
NEXT = LINE.replace("38m46s", "1h2m3s")


def dialog(line=LINE):
    return ["", " Said before.", "", line, IDLE_KEYS, "", *FOOT]


class Held(HeldRecords):
    """The look at hera's processes, which finds the session's one Pi while it is `live`."""
    live = True

    async def look(self, ctx, sessions):
        self._looked = {session.id: ("510", ()) for session in sessions if self.live}


class Idle(Work):
    """A Pi session at rest in whose pane the dialog stands, seen by the gateway's reader at 0 s: `goes` moves the
    clock to a second and makes a round of the reader and a tick. `keys` counts the Enters that the dialog took."""

    def __init__(self, tmp_path, *entries, dialog=dialog(), far=False, **cfg):
        super().__init__(tmp_path, *(entries or (ASKED, says("Done."))), status="waiting", working=False, far=far)
        ctx = self.ctx
        ctx.cfg = dataclasses.replace(ctx.cfg, **cfg)
        ctx.clock.advance(zoned_seconds(AT) + 600 - ctx.clock.now())  # after the record's own times
        self.keys, self.began = 0, ctx.clock.now()
        self.pane.dialog, self.pane.on_key = dialog, self.key
        ctx.sources = FakeSources(now=self.began, sessions=ctx.catalog.listed, hosts=ctx.catalog.hosts(), stewards={})
        self.new_process()
        self.goes(0)

    def new_process(self):
        self.ctx.pinative = pinative.PiNative(self.ctx, roots=self.ctx.pinative.roots, held=Held())
        self.ctx.engine = Engine(self.ctx, self.ctx.sources)
        self.ctx.holds.attach(self.ctx.engine)

    def key(self):
        self.keys += 1
        self.pane.dialog = None

    async def far(self, argv, **more):
        got = await super().far(argv, **more)
        if more.get("stdin") == pinative.REMOTE_SCRIPT and got.data:
            shown = [line for line in self.pane.look()[1:] if line.startswith("Session idle for ")]
            got.data[SID].update(look="dir", pid="510", idle=[*shown[-1:], ""])
        return got

    def goes(self, second, *, tick=True):
        self.ctx.clock.advance(self.began + second - self.ctx.clock.now())
        self.listed_at = self.ctx.sources.now = self.ctx.clock.now()
        self.ctx.sources.hosts = self.ctx.catalog.hosts()

        async def go():
            reader = self.ctx.pinative
            await (reader.refresh_local() if self.session.remote is None else reader.refresh_remotes())
            if tick:
                await self.ctx.engine.tick()
                await asyncio.gather(*list(idlewait._TASKS.values()))
        run(go())
        return self.keys

    def lists(self, **changes):
        self.ctx.catalog.listed[SID] = dataclasses.replace(self.ctx.catalog.listed[SID], **changes)

    def records(self):
        return [{key: value for key, value in json.loads(row["body"]).items() if key not in ("at", "seq", "op")}
                for row in self.ctx.db.execute("SELECT body FROM audit WHERE op = ?", (idlewait.AUDIT_OP,))]


@pytest.fixture(params=[False, True], ids=["hera", "another host"])
def far(request):
    return request.param


# When.

def test_a_dialog_that_has_stood_five_minutes_has_one_enter_and_no_sooner(tmp_path, far, caplog):
    caplog.set_level("INFO", logger="agent_inbox")
    idle = Idle(tmp_path, far=far)
    assert idle.goes(150) == 0 and idle.goes(299) == 0 and idle.records() == []
    assert idle.goes(300) == 1 and idle.goes(330) == 1 and idle.goes(900) == 1
    assert idle.records() == [{"session_id": SID, "outcome": "sent"}] and idle.ctx.pinative.idles() == {}
    assert idle.pane.did.count("paste") == 0 and [one for one in idle.ctx.calls if "send" in one[0]] == []
    said = [one.getMessage() for one in caplog.records if "idlewait" in one.getMessage()]
    assert len(said) == 1 and SID in said[0] and "sent" in said[0] and "idle for" not in said[0]


def test_another_dialog_begins_its_own_five_minutes(tmp_path, far):
    idle = Idle(tmp_path, far=far)
    idle.pane.dialog = dialog(NEXT)
    assert idle.goes(200) == 0 and idle.goes(499) == 0 and idle.goes(500) == 1


def test_a_look_that_fails_keeps_the_time_and_one_that_shows_no_dialog_ends_it(tmp_path):
    idle = Idle(tmp_path)
    idle.pane.fail = {"look"}
    idle.goes(100)
    idle.pane.fail, idle.pane.mode = set(), "1 1"                    # he scrolls in it: tmux has the keys
    assert idle.goes(200) == 0 and idle.ctx.pinative.idles() == {SID: (LINE, idle.began)}
    idle.pane.mode = "0 0"
    assert idle.goes(300) == 1
    idle = Idle(tmp_path / "gone")
    idle.pane.dialog = None
    idle.goes(100)
    idle.pane.dialog = dialog()                                      # the same words, but another dialog
    assert idle.goes(200) == 0 and idle.goes(499) == 0 and idle.goes(500) == 1


def test_a_failed_round_of_another_host_keeps_the_time(tmp_path):
    idle = Idle(tmp_path, far=True)
    real, idle.ctx.run = idle.ctx.run, None

    async def failed(argv, **more):
        return RunResult(255, {}, 0, "", False)
    idle.ctx.run = failed
    idle.goes(100)
    assert idle.ctx.pinative.idles() == {SID: (LINE, idle.began)}
    idle.ctx.run = real
    assert idle.goes(300) == 1


def test_a_key_of_his_at_the_sessions_terminal_begins_the_five_minutes_again(tmp_path, far):
    idle = Idle(tmp_path, far=far)
    idle.lists(viewer_activity=(idle.began - 5000, idle.began + 200))
    assert idle.goes(300) == 0 and idle.goes(499) == 0 and idle.goes(500) == 1
    idle = Idle(tmp_path / "ahead", far=far)
    idle.lists(viewer_activity=(idle.began + 90000,))                # a clock that is wrong is no key
    assert idle.goes(300) == 1


def test_a_new_process_begins_the_time_anew(tmp_path, far):
    idle = Idle(tmp_path, far=far)
    idle.goes(290)
    idle.new_process()
    assert idle.goes(310) == 0 and idle.goes(609) == 0 and idle.goes(610) == 1


def test_a_dialog_that_still_stands_after_its_enter_waits_five_minutes_more(tmp_path, far):
    idle = Idle(tmp_path, far=far)
    idle.pane.on_key = lambda: setattr(idle, "keys", idle.keys + 1)
    assert idle.goes(300) == 1 and idle.goes(599) == 1 and idle.goes(600) == 2


def test_a_session_that_left_the_listing_begins_anew_when_it_is_back(tmp_path, far):
    idle = Idle(tmp_path, far=far)
    idle.lists(archived=True)
    idle.goes(100)
    idle.lists(archived=False)
    assert idle.goes(200) == 0 and idle.goes(499) == 0 and idle.goes(500) == 1


def test_one_press_at_a_time_goes_into_a_session(tmp_path):
    idle = Idle(tmp_path)
    ctx = idle.ctx
    ctx.clock.advance(300)

    async def twice():
        first, second = (idlewait.due(ctx, ctx.catalog.listed, ctx.clock.now()) for _ in range(2))
        await asyncio.gather(*first)
        return len(first), len(second)
    assert run(twice()) == (1, 0) and idle.keys == 1


def test_heras_panes_are_looked_at_twice_a_minute_and_only_where_a_pi_lives(tmp_path):
    idle = Idle(tmp_path)
    looks = idle.pane.did.count("look")
    for second in range(10, 121, 10):
        idle.goes(second)
    assert idle.pane.did.count("look") == looks + 4
    idle.ctx.pinative._held.live = False                             # its words may stand there still, over a shell
    assert idle.goes(150) == 0 and idle.pane.did.count("look") == looks + 4 and idle.ctx.pinative.idles() == {}
    assert idle.goes(600) == 0


# Never.

@pytest.mark.parametrize("change", [
    dict(archived=True), dict(status="stopped"), dict(tool="claude")])
def test_a_session_that_is_put_away_is_left_alone(tmp_path, change):
    idle = Idle(tmp_path)
    idle.goes(290)
    kept = idle.ctx.pinative.idles()
    idle.lists(**change)
    idle.ctx.pinative._idle = kept                                   # whatever the reader would still say
    idle.ctx.clock.advance(20)
    assert idlewait.due(idle.ctx, idle.ctx.catalog.listed, idle.ctx.clock.now()) == []


def test_pi_idle_send_hold_and_a_call_that_waits_keep_the_key_back(tmp_path):
    assert Idle(tmp_path / "hold", pi_idle_send="hold").goes(400) == 0
    assert Idle(tmp_path / "call", ASKED, calls(call("c1"))).goes(400) == 0


@pytest.mark.parametrize("stop", ["flag", "kill switch"])
@pytest.mark.parametrize("when", ["before", "at the last moment"])
def test_a_flag_and_the_kill_switch_stop_it_until_the_key_itself(tmp_path, stop, when, far):
    idle = Idle(tmp_path, far=far)
    ctx, looks = idle.ctx, []

    def stops():
        if stop == "flag":
            flag(ctx, SID, at=ctx.clock.now(), by=None, host="hera", now=ctx.clock.now())
        else:
            ctx.cfg.kill_switch_path.write_text("")
    if when == "before":
        async def first():
            stops()
        run(first())
        assert idle.goes(299) == 0
        ctx.clock.advance(60)
        assert idlewait.due(ctx, ctx.catalog.listed, ctx.clock.now()) == []
        return
    assert idle.goes(299) == 0
    idle.ctx.pinative._idle_due = float("inf")                       # so that the next look is the press's
    idle.pane.before = lambda name: name == "look" and not looks and (looks.append(name), stops())
    assert idle.goes(300) == 0 and looks == ["look"] and "enter" not in idle.pane.did and idle.records() == []


def test_a_permit_that_is_refused_sends_nothing(tmp_path, monkeypatch):
    @contextlib.asynccontextmanager
    async def permit(_ctx, _session):
        yield False
    monkeypatch.setattr(questionlock, "permit", permit)
    idle = Idle(tmp_path)
    assert idle.goes(300) == 0 and idle.records() == []


@pytest.mark.parametrize("shown", [
    dialog(NEXT), None, [*dialog(), "\u2502 a frame's line \u2502"], [LINE, IDLE_KEYS, RULE, "", RULE, *FOOT]])
def test_another_screen_at_the_last_look_takes_no_key(tmp_path, shown):
    idle = Idle(tmp_path)
    idle.goes(299)
    idle.ctx.pinative._idle_due = float("inf")
    idle.pane.dialog = shown
    assert idle.goes(300) == 0 and not {"key", "enter", "moved"} & set(idle.pane.did) and idle.records() == []


def test_a_last_look_that_does_not_say_where_the_cursor_stands_takes_no_key(tmp_path):
    idle = Idle(tmp_path)
    real = idle.pane.look
    idle.pane.look = lambda: ["0 0 %7", *real()[1:]]
    assert idle.goes(300) == 0 and "key" not in idle.pane.did and idle.records() == []


def test_a_cursor_that_moved_since_the_last_look_takes_no_key(tmp_path, far):
    idle = Idle(tmp_path, far=far)
    idle.goes(299)
    idle.pane.before = lambda name: name == "enter" and setattr(idle.pane, "dialog", dialog() + ["another box"])
    assert idle.goes(300) == 0 and "moved" in idle.pane.did
    assert idle.records() == [{"session_id": SID, "outcome": "unsure"}]


# The far side's script.

@EVERY
def test_the_far_script_gives_the_dialogs_first_line_under_a_live_pi_alone(tmp_path, shell):
    far = Far(tmp_path)
    lives, plain = "agentdeck_work_1a2b3c4d", "agentdeck_plain_1a2b3c4d"
    file = record(far.root, assistant())
    record(far.root, assistant(), session_id=OTHER)
    far.pi(lives, holds=(file,))
    far.panes[plain] = [("11", "900")]
    far.procs["900"] = ("1", "bash")
    shown = tmp_path / "shown"
    far.stand_in("tmux", f'printf "%s\\n" "$*" >> "{far.said}/asked"\n'
                         f'case "$*" in *list-panes*) cat "{far.said}/panes" ;; *) cat "{shown}" ;; esac\n')
    ask = lambda size=None, name=lives, sid=SID: far.part(shell, name=name, size=size, session_id=sid)
    shown.write_text("\n".join(dialog(NEXT) + dialog()) + "\n")
    got = ask()
    assert (got["state"], got["pid"], got["idle"]) == ("read", "510", [LINE, ""])  # the last of them
    assert (far.said / "asked").read_text().splitlines()[-1] == f"-u capture-pane -p -t ={lives}:"
    got = ask(got["size"])
    assert (got["state"], got["idle"]) == ("unchanged", [LINE, ""])
    ask(name=f"{lives}/gui")
    assert (far.said / "asked").read_text().splitlines()[-1] == f"-L gui -u capture-pane -p -t ={lives}:"
    shown.write_text("\n".join([" " + LINE, " Said before.", RULE, "", RULE, *FOOT]) + "\n")
    assert ask()["idle"] == [""]                                     # at rest, the words quoted in its margin
    shown.write_text("\n".join(dialog()) + "\n")
    assert "idle" not in ask(name=plain, sid=OTHER)                  # the words under a plain shell
