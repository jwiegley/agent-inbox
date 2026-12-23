"""CC-247 against a REAL Pi (John's J271): the installed Pi with the installed pi-goal-x and pi-ask-user, its question
bridge among them, under the scripted provider of `fixtures/goal_state_faux.ts`, in a tmux session on a server of the
test's own. A goal that was paused, a question of the session's answered from the Inbox through the signed API, and what
`executors.goalresume` then does at its own pace, by the wall clock and the real record: `/goal-resume` once after the
turn, and not where the goal went on by itself, a question stands or he broke the turn off. So too for his words in the
session's chat. No model, no network, no session of the fleet. agent-deck is stood in for, by a runner that types the
text and Enter into the pane and answers as agent-deck 1.16.46 does, and the conductor's scanner by a pass of the test's.

It runs only where it is asked for: marked `hera`, and skipped unless AGENT_INBOX_GOAL_LIVE and AGENT_INBOX_ASK_LIVE are
1 and the programs are found, the running system's own builds or those that AGENT_INBOX_GOAL_LIVE_EXT and
AGENT_INBOX_ASK_LIVE_EXT name."""
import asyncio
import dataclasses
import json
import os
import shlex
import shutil
import subprocess
import sys
import tempfile
import time
import uuid
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

from agent_inbox import questionbridge as bridge
from agent_inbox.clock import ts
from agent_inbox.currency import QUESTION_QUIET_S
from agent_inbox.executors import goalresume
from agent_inbox.readers.piheld import HeldRecords
from agent_inbox.readers.run import RunResult, run_json, run_text
from agent_inbox.readers.scanstate import StateView, parse_pass
from agent_inbox.store import get_item, open_items
from agent_inbox.suggested import RESUME
from agent_inbox.withdrawal import send_in_flight
from tests import test_goal_dialogs_live, test_typed_ask_live
from tests import test_own_goal_resume as own
from tests.helpers import run
from tests.test_engine_register import PROSE_TZ, RAW
from tests.test_form_submit import post, receipt
from tests.test_form_whole_live import Whole
from tests.test_goal_dialogs_live import PAUSED, Pane
from tests.test_goal_live import NAME
from tests.test_piasks import PI, SID
from tests.test_suggested_answer import VERIFIED, kept

pytestmark = pytest.mark.hera
WHICH = {"question": "Which store?", "options": [{"title": "SQLite"}, {"title": "Postgres"}], "allowFreeform": False}
AND = {"question": "And the page?", "options": [{"title": "One"}, {"title": "Two"}], "allowFreeform": False}
CHAT = f"chat:{SID}"


def ask(question):
    return {"call": {"name": "ask_user", "args": question}}


class Lab(Whole):
    """A gateway over one real pane, by the wall clock: its reader finds the record that the session's Pi holds open,
    the bridge's client is the installed one, and `typed` is what the stand-in for agent-deck typed."""

    def __init__(self, base, pane, tmux_dir, commands):
        super().__init__(base, pane, tmux_dir)
        self.commands, self.typed = commands, []
        ctx = self.ctx
        ctx.pinative._held = HeldRecords()
        ctx.run_text, ctx.run = run_text_looks, self.runs
        ctx.question_hosts = frozenset({"hera"})
        ctx.switches.pause_path("conductor", "router_drift", time.time())  # as with no approved copy: the own way
        self.now()
        ctx.catalog.hosts = lambda: {"hera": listed(ctx)}

    def now(self):
        self.ctx.clock.t = self.ctx.sources.now = time.time()

    async def runs(self, argv, *, stdin=None, **more):
        if argv[1:3] == ["session", "send"]:
            self.typed.append((stdin, time.time()))
            self.pane.tmux("send-keys", "-t", f"={NAME}:", "-l", stdin)
            await asyncio.sleep(0.5)
            self.pane.tmux("send-keys", "-t", f"={NAME}:", "Enter")
            return RunResult(0, dict(VERIFIED), 1, "", False)
        name = "pi-question-client" if argv == ["pi-question-client"] else "agent-deck"
        return await run_json([str(self.commands / name), *argv[1:]], stdin=stdin, **more)

    def rounds(self, until, what, within=60.0):
        """The reader's rounds and the engine's ticks, a second apart, each try of the goal's resume awaited."""
        end = time.monotonic() + within

        async def one():
            self.now()
            await self.ctx.pinative.refresh_local()
            self.now()
            await self.ctx.engine.tick()
            await asyncio.gather(*list(goalresume._TASKS.values()))
            await asyncio.sleep(1)
        while not until():
            assert time.monotonic() < end, (what, kept(self.ctx), self.told(), self.ctx.pinative.readings().get(SID), [
                (one["ask"], one["marks"]["needs_pane"], bool(one.get("direct"))) for one in open_items(self.ctx.db)])
            run(one())

    def item(self, ask, within=30.0):
        found = []

        def there():
            found[:] = [one for one in open_items(self.ctx.db) if one["ask"] == ask and one.get("direct")]
            return bool(found)
        self.rounds(there, ask, within)
        return found[0]

    def answers(self, item, key):
        self.now()
        body = dict(answer_id=str(uuid.uuid4()), given_at=ts(self.ctx.clock.now()), hold_ms=0, outbox=False, path="screen",
                    display_digest=item["display_digest"], choice=key, condition=None)
        status, said = post(self.ctx, item["id"], body)
        assert status == 202, said
        assert receipt(self.ctx)["state"] == "recorded" and get_item(self.ctx.db, item["id"])["state"] == "answered"

    def says(self, text):
        """His message in the session's chat, through the signed API."""
        self.now()
        own.says(self.ctx, text)

    def chat(self):
        return get_item(self.ctx.db, CHAT) or {"ask": None, "stream": None}

    def paged(self, text):
        """One tick over a new pass of the conductor's scanner, which has found the question `text` on the pane, the
        session listed at its prompt."""
        self.now()
        self.ctx.sources.sessions = {SID: dataclasses.replace(PI, substate="idle-at-empty-prompt")}
        stamps = [datetime.fromtimestamp(self.ctx.clock.t - ago, ZoneInfo(PROSE_TZ)).strftime("%Y-%m-%dT%H:%M:%S")
                  for ago in (5, 1)]
        raw = {**RAW, "timestamp": stamps[0], "completed_at": stamps[1], "stalled_sessions": [], "steward_alerts": [],
               "errors": [], "actions": [], "session_ids": {"local/pi-work": SID},
               "questions": [{"where": "local/pi-work", "question": text, "status": "waiting"}]}
        self.ctx.sources.state, self.ctx.sources.state_changed = StateView(1, parse_pass(raw, PROSE_TZ), {}, {}), True
        run(self.ctx.engine.tick())
        self.ctx.sources.state_changed = False

    def resumes(self):
        return [text for text, _ in self.typed].count(RESUME)

    def told(self):
        """The conversation of the session's record, each entry a word: who spoke, or the goal's going on."""
        (record,) = (self.pane.root / SID).glob("*.jsonl")
        out = []
        for line in record.read_text().splitlines():
            one = json.loads(line)
            message = one.get("message") or {}
            if one.get("customType") == "pi-goal-event":
                out.append("goes on")
            elif message.get("role") == "assistant":
                calls = [block["name"] for block in message["content"] if block.get("type") == "toolCall"]
                out.append(calls[0] if calls else message["stopReason"])
            elif message.get("role") in ("user", "toolResult"):
                out.append("he says" if message["role"] == "user" else "result")
        return out


async def run_text_looks(argv, **more):
    assert "send-keys" not in argv  # nothing is typed but by agent-deck: the bridge carries the answers
    return await run_text(argv, **more)


def listed(ctx):
    from agent_inbox.readers.catalog import HostState
    return HostState(True, 0.0, ctx.clock.now())


@pytest.fixture
def lab(tmp_path):
    goal, asks = test_goal_dialogs_live.parts(), test_typed_ask_live.parts()
    helper = Path(asks[2]).with_name("question_client.py")
    if not helper.exists():
        pytest.skip("pi-ask-user has no question bridge")
    commands = tmp_path / "bin"
    commands.mkdir()
    row = json.dumps({"id": SID, "title": "pi-work", "group": "Personal", "tool": "pi", "tmux_session": NAME})
    for name, command in (
            ("agent-deck", f'if [ "$1" = list ]; then echo {shlex.quote("[" + row + "]")}; else echo {shlex.quote(row)}; fi'),
            ("pi-question-client", f'exec {shlex.join([sys.executable, "-I", str(helper)])} "$@"')):
        (commands / name).write_text(f"#!/bin/sh\n{command}\n")
        (commands / name).chmod(0o700)
    tmux_dir = tempfile.mkdtemp(prefix="agr-")
    env = {"PATH": f"{commands}{os.pathsep}{os.environ['PATH']}", "TMUX_TMPDIR": tmux_dir, "PI_QUESTION_HOST": "hera",
           "AGENTDECK_INSTANCE_ID": SID}
    try:
        pane = Pane(tmp_path / "pi", tmux_dir, goal, extra_env=env, more=(asks[2],))
        made = Lab(tmp_path / "gateway", pane, tmux_dir, commands)
        script(pane, [PAUSED])  # the goal's own first turn stops it
        pane.say("/goal-direct Tidy the scratch fixture store")
        pane.wait(lambda: results(pane, "update_goal"), "the goal paused by its own call")
        made.rounds(lambda: getattr(made.ctx.pinative.goals().get(SID), "state", None) == "paused", "the goal read paused")
        yield made
    finally:
        subprocess.run(["tmux", "kill-server"], env={**os.environ, "TMUX_TMPDIR": tmux_dir, "TMUX": ""},
                       capture_output=True, timeout=20)
        shutil.rmtree(tmux_dir, ignore_errors=True)


def results(pane, tool):
    """The results of `tool` in the session's record, none while Pi has not written one."""
    return pane.results(tool) if any((pane.root / SID).glob("*.jsonl")) else []


def script(pane, queue):
    """The steps of the "model" from now on; past the last it pauses the goal, so that one that goes on stops."""
    pane.script.write_text(json.dumps({"queue": queue, "then": PAUSED}))
    Path(str(pane.script) + ".n").unlink(missing_ok=True)


def asked(lab, queue, said="Which store shall the index use?"):
    script(lab.pane, queue)
    lab.pane.say(said)
    return lab.item(WHICH["question"])


def quiet(lab, seconds):
    """`seconds` of rounds in which nothing more may be typed."""
    before, end = list(lab.typed), time.monotonic() + seconds
    lab.rounds(lambda: time.monotonic() > end, "the quiet", seconds + 60)
    assert lab.typed == before


def test_an_answer_from_the_inbox_is_followed_by_one_goal_resume_and_the_goal_goes_on(lab):
    item = asked(lab, [ask(WHICH), {"say": "Postgres it is."}])
    lab.answers(item, "2")
    assert [(one["item"], one["after"]) for one in kept(lab.ctx)] == [(item["id"], "")]
    lab.pane.wait(lambda: lab.told()[-1] == "stop", "the turn's end")
    ended = time.time()
    lab.rounds(lambda: lab.typed and not kept(lab.ctx), "the goal's resume")
    ((text, when),) = lab.typed
    assert text == RESUME and when - ended >= goalresume.SETTLE_S - 2
    lab.pane.wait(lambda: len(lab.pane.results("update_goal")) == 2, "the goal at work again, till its script stops it")
    assert lab.told()[-4:-1] == ["stop", "goes on", "update_goal"]
    quiet(lab, 45)  # past the second try's time
    assert get_item(lab.ctx.db, item["id"])["reason"]["code"] == "answered"


def test_a_second_question_at_the_turns_end_waits_for_him_first(lab):
    first = asked(lab, [ask(WHICH), ask(AND), {"say": "Two it is."}])
    lab.answers(first, "1")
    second = lab.item(AND["question"])
    quiet(lab, 15)
    assert lab.typed == [] and [one["item"] for one in kept(lab.ctx)] == [first["id"]]
    lab.answers(second, "2")
    assert [one["item"] for one in kept(lab.ctx)] == [second["id"]]
    lab.rounds(lambda: lab.typed and not kept(lab.ctx), "the goal's resume")
    assert [text for text, _ in lab.typed] == [RESUME] and lab.told().count("goes on") == 1 + 1


def test_a_goal_that_the_agent_set_going_itself_takes_none(lab):
    item = asked(lab, [ask(WHICH), {"call": {"name": "create_goal", "args": {"objective": "Fill the store"}}},
                       {"say": "At it."}])
    before = lab.told().count("goes on")
    lab.answers(item, "1")
    lab.pane.wait(lambda: lab.told().count("goes on") > before, "the new goal at work")
    quiet(lab, 20)
    assert lab.typed == [] and kept(lab.ctx) == []


@pytest.mark.parametrize("step", [{"say": "Never said.", "wait": 60000},
                                  {"call": {"name": "bash", "args": {"command": "sleep 60"}}}])
def test_a_turn_that_he_broke_off_takes_none(lab, step):
    item = asked(lab, [ask(WHICH), step])
    lab.answers(item, "1")
    time.sleep(2)
    lab.pane.tmux("send-keys", "-t", f"={NAME}:", "Escape")
    quiet(lab, 20)
    assert lab.typed == [] and kept(lab.ctx) == [], lab.told()


def test_a_question_answered_at_the_terminal_takes_none(lab):
    asked(lab, [ask(WHICH), {"say": "SQLite it is."}])
    lab.pane.tmux("send-keys", "-t", f"={NAME}:", "Enter")
    lab.pane.wait(lambda: lab.pane.results("ask_user"), "his answer there")
    quiet(lab, 20)
    assert lab.typed == [] and kept(lab.ctx) == []
    assert bridge.OPEN  # the bridge had opened it: `asked` waits for its item


def test_the_goals_next_question_in_prose_is_in_the_inbox_at_the_scanners_first_pass(lab):
    item = asked(lab, [ask(WHICH), {"say": "SQLite it is."}, {"say": "I am blocked. Which font shall the page have?"}])
    lab.answers(item, "1")
    quiet_at = time.time() + QUESTION_QUIET_S + 2  # a page before that is taken for the answered question's own box
    lab.rounds(lambda: lab.resumes() and not kept(lab.ctx), "the goal's resume")
    lab.pane.wait(lambda: len(lab.pane.results("update_goal")) == 2, "the goal stopped again after its question")
    lab.rounds(lambda: time.time() > quiet_at, "the quiet after a question")
    assert [row["state"] for row in lab.ctx.db.execute("SELECT state FROM conductor_sends")] == ["sent"]  # for an hour
    lab.paged("I am blocked. Which font shall the page have?")  # and no other pass
    lab.rounds(lambda: lab.chat()["stream"] == "rest", "the question in the Inbox", 15)
    assert lab.chat()["ask"] == "Which font shall the page have?"


def test_a_line_that_he_has_half_written_at_the_terminal_stays_there(lab):
    script(lab.pane, [{**ask(WHICH), "wait": 5000}, {"say": "SQLite it is."}])
    lab.pane.say("Which store shall the index use?")
    time.sleep(1)
    lab.pane.tmux("send-keys", "-t", f"={NAME}:", "-l", "and when that is do")  # and no Enter
    lab.answers(lab.item(WHICH["question"]), "1")
    lab.pane.wait(lambda: lab.told()[-1] == "stop", "the turn's end")
    quiet(lab, 50)
    assert lab.typed == [] and [one["tries"] for one in kept(lab.ctx)] == [0]
    assert "and when that is do" in [line.strip() for line in lab.pane.screen()]
    lab.pane.tmux("send-keys", "-t", f"={NAME}:", "C-c")  # he lets it go
    lab.rounds(lambda: lab.typed and not kept(lab.ctx), "the goal's resume")
    assert lab.resumes() == len(lab.typed) == 1 and lab.told().count("he says") == 1  # his line went to nobody


def test_the_agents_next_question_in_the_chat_waits_for_his_answer(lab):
    script(lab.pane, [{"say": "It is missing. Which store shall I use?"}, {"say": "Thank you. On which port shall it listen?"},
                      {"say": "Port 8765 it is."}])
    lab.says("What is missing?")
    lab.rounds(lambda: lab.chat()["ask"] == "Which store shall I use?", "the first question in the chat")
    lab.says("The scratch store.")
    lab.rounds(lambda: lab.chat()["ask"] == "On which port shall it listen?", "the next one there")
    quiet(lab, 25)
    assert lab.resumes() == 0 and lab.chat()["stream"] == "rest" and len(kept(lab.ctx)) == 1
    lab.says("On 8765, please.")
    lab.rounds(lambda: lab.resumes() and not kept(lab.ctx), "the goal's resume")
    assert [text for text, _ in lab.typed] == ["What is missing?", "The scratch store.", "On 8765, please.", RESUME]


def test_a_question_in_the_reply_to_words_that_he_added_to_the_turn_waits_for_his_answer(lab):
    """CC-235: the gateway's own hand puts them into Pi's queue, and Pi takes them at the end of the command."""
    item = asked(lab, [ask(WHICH), {"call": {"name": "bash", "args": {"command": "sleep 15"}}},
                       {"say": "SQLite it is, and the letter is done. On which port shall it listen?"},
                       {"say": "Port 8765 it is."}])
    lab.answers(item, "1")
    lab.pane.wait(lambda: lab.told()[-1] == "bash", "the command at work")
    lab.rounds(lambda: lab.ctx.pinative.readings()[SID][0].waiting, "the command read")
    lab.says("And the letter.")
    assert own.line(lab.ctx) == ("sent", "Queued; the session is working")
    assert [(one["item"], one["after"]) for one in kept(lab.ctx)] == [(CHAT, "And the letter.")]
    lab.rounds(lambda: lab.chat()["ask"] == "On which port shall it listen?", "the question in the chat")
    quiet(lab, 25)
    assert lab.typed == [] and lab.chat()["stream"] == "rest" and len(kept(lab.ctx)) == 1
    lab.says("On 8765, please.")
    lab.rounds(lambda: lab.resumes() and not kept(lab.ctx), "the goal's resume")
    assert [text for text, _ in lab.typed] == ["On 8765, please.", RESUME]
    assert lab.told().count("he says") == 3  # what he said at the terminal, and both of these


def test_a_question_that_he_asks_back_sets_nothing_going(lab):
    script(lab.pane, [{"say": "Which port shall it listen on?"}, {"say": "8765 and 8766 are free; 8765 is the usual one."}])
    lab.says("What is missing?")
    lab.rounds(lambda: lab.chat()["ask"] == "Which port shall it listen on?", "the question in the chat")
    lab.says("Which ones are free?")
    lab.pane.wait(lambda: lab.told()[-2:] == ["he says", "stop"], "the agent's word on it")
    quiet(lab, 25)
    assert lab.resumes() == 0 and kept(lab.ctx) == []


def test_a_command_of_his_waits_for_no_reply_and_a_line_that_only_begins_as_one_has_its_own(lab):
    """CC-252, by what a real Pi writes: nothing of a command that it takes, and as his message a line whose command it
    does not know."""
    script(lab.pane, [{"say": "It is missing. Which store shall I use?"}, {"say": "The second one. Shall I take it out?"}])
    lab.says("What is missing?")
    lab.rounds(lambda: lab.chat()["ask"] == "Which store shall I use?", "the question in the chat")
    lab.says("/goal-pause")
    quiet(lab, 15)
    states = "SELECT state FROM conductor_sends ORDER BY rowid DESC LIMIT 1"
    assert lab.ctx.db.execute(states).fetchone()["state"] == "sent" and lab.told()[-2:] == ["he says", "stop"]
    assert (lab.chat()["stream"], lab.chat()["chat"]["turn"]) == ("rest", "john") and not send_in_flight(lab.ctx.db, SID)
    lab.says("/etc/hosts has an old line: which one?")
    lab.rounds(lambda: lab.chat()["ask"] == "Shall I take it out?", "the reply to a line that is no command")
    assert lab.ctx.db.execute(states).fetchone()["state"] == "replied"
