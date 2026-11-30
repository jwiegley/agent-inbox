"""John's answer to a Pi session's own question, typed into its box by the gateway itself (the contracts' C8.15):
the session's record read afresh, the terminal looked at before a key is sent and again before Enter, the option
chosen by its digit, and the answer confirmed from the record alone. The terminal here is scripted, as
pi-ask-user's own handler moves its box (`tests.piboxes`); the session's file is a real file of the test's."""
import asyncio
import dataclasses
import json
import uuid

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.audit import verify_chain
from agent_inbox.clock import ts
from agent_inbox.engine import Engine
from agent_inbox.executors import native
from agent_inbox.executors.native import (REMOTE_STEP, TMUX_NAME, key_argv, look_argv, names, remote_step_argv,
                                          settle_cut_off)
from agent_inbox.readers import pinative
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers.pinative import Reading, judge
from agent_inbox.readers.run import RunResult, TextResult, run_json
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from agent_inbox.vocab import NATIVE_NOT_SENT
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, client_for, enrol, make_ctx, run, settled, signed
from tests.piboxes import box, screen
from tests.test_pinative import PI_UUID, assistant, ask, chosen, entry, header, lines
from tests.test_pinative import write as write_file
from tests.test_piasks import PI, SID

OPTIONS = [{"title": "SQLite", "description": "One file."}, {"title": "Postgres"},
           {"title": "Neither", "description": "Keep the flat files."}]
QUESTION = "Which store shall the index use?"
ID = native_id(SID, "call_1")
NAME = PI.tmux_session
CLIO = dataclasses.replace(PI, host="clio", remote="clio")


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)


class Catalog:
    def __init__(self, session, destination="builder@clio"):
        self.listed, self.where = {session.id: session}, destination

    def sessions(self):
        return dict(self.listed)

    def session(self, session_id):
        return self.listed.get(session_id)

    def hosts(self):
        return {host: HostState(True, 0.0, CTX_NOW) for host in ("hera", "clio")}

    def destination(self, host):
        return self.where if host == "clio" else None


class Reader:
    """What the gateway keeps of the background reader: its readings, and where this host's records are."""

    def __init__(self, roots):
        self.roots, self.now = roots, {}

    def readings(self):
        return dict(self.now)


class Pane:
    """A Pi session's pane with pi-ask-user's box in it, moved by the keys as the box's own handler moves it
    (`WrappedSingleSelectList.handleInput`), and the session's file, which Enter on an option writes the call's
    result to. `calls` are the argv of every command, tmux's or ssh's, with what was given on its standard input."""

    def __init__(self, root, *, question=QUESTION, options=OPTIONS, width=80, call_id="call_1", **drawn):
        self.root, self.question, self.options, self.width, self.call_id = root, question, list(options), width, call_id
        self.drawn = drawn
        self.selected, self.query, self.open, self.mode, self.dead = 0, "", True, "0", "0"
        self.calls, self.keys = [], []
        self.entries = [header(), assistant(ask(call_id, question=question, options=self.options))]
        self.on_key = None  # called with each key before it takes effect
        self.fail = set()  # the steps whose command fails: `look`, `digit`, `enter`, `erase`, `record`
        self.result = lambda title: chosen(self.call_id, title)  # what Enter writes for the option chosen
        self.save()

    def save(self):
        write_file(self.root, SID, entries=self.entries)

    def titles(self):
        return [(one["title"], one.get("description")) for one in self.options]

    def shown(self):
        if not self.open:
            return ["pi 1.6  ~/work", "", "> Pick a store for me.", "", " ask_user  SQLite"]
        return screen(box(self.question, self.titles(), selected=self.selected, query=self.query, width=self.width,
                          **self.drawn))

    def press(self, key):
        self.keys.append(key)
        if self.on_key is not None:
            self.on_key(key)
        if not self.open or self.mode != "0":
            return
        rows = len(self.options) + 1
        if key == "Enter":
            if self.selected < len(self.options) and not self.query:
                self.entries.append(self.result(self.options[self.selected]["title"]))
                self.save()
                self.open = False
        elif key == "BSpace":
            self.query = self.query[:-1]
        elif key in "123456789" and not self.query and int(key) <= len(self.options):
            self.selected = int(key) - 1
        else:
            self.query, self.selected = self.query + key, 0
        assert self.selected < rows

    def look(self):
        return [f"{self.mode} {self.dead}", *self.shown()]

    async def local(self, argv, *, timeout, env=None):
        self.calls.append((list(argv), None))
        assert argv[:2] == ["tmux", "-u"] and timeout == native.TMUX_TIMEOUT_S and env is None
        if argv[2] == "display-message":
            assert argv == look_argv(NAME)
            return TextResult(1, "", False) if "look" in self.fail else TextResult(0, "\n".join(self.look()) + "\n",
                                                                                 False)
        assert argv[2] == "send-keys" and argv == key_argv(NAME, argv[-1])
        step = {"Enter": "enter", "BSpace": "erase"}.get(argv[-1], "digit")
        if step in self.fail:
            return TextResult(1, "", False)
        self.press(argv[-1])
        return TextResult(0, "", False)

    async def remote(self, argv, *, stdin=None, timeout, env=None, max_stdout=None):
        self.calls.append((list(argv), stdin))
        assert argv[:6] == [pinative.SSH, "-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10"]
        assert argv[6:10] == ["builder@clio", "sh", "-s", "--"] and max_stdout is not None
        words = argv[10:]
        if stdin == pinative.REMOTE_SCRIPT:
            assert words == [SID]
            if "record" in self.fail:
                return RunResult(255, None, 0, "", False)
            raw = [json.dumps(one) for one in self.entries]
            return answered({SID: {"file": ["f.jsonl", ""], "state": "read", "size": 100, "head": [raw[0], ""],
                                   "tail": [*raw[1:], ""]}})
        assert stdin == REMOTE_STEP and words[1] == NAME and argv == remote_step_argv("builder@clio", *words)
        step = words[0]
        if step in self.fail:
            return answered({"state": "failed"})
        if step != "look":
            self.press({"enter": "Enter", "erase": "BSpace"}.get(step, words[-1]))
        return answered({"state": "sent"} if step == "enter" else {"state": "seen", "screen": [*self.look(), ""]})


def answered(data):
    return RunResult(0, data, len(json.dumps(data)), "", False)


def made(tmp_path, session=PI, **pane):
    """A context whose engine has made the item of the session's open call, the session's pane and file scripted:
    `(ctx, pane, item)`. `ctx.device` is an enrolled device."""
    ctx = make_ctx(tmp_path / "state")
    scripted = Pane(tmp_path / "pi", **pane)
    ctx.catalog, ctx.pinative = Catalog(session), Reader((tmp_path / "pi",))
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.pinative.now = {SID: (judge(lines(*scripted.entries), whole=True), CTX_NOW)}
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    return ctx, scripted, get_item(ctx.db, ID)


def answer(ctx, item, choice, *, hold_ms=0, settle=True, **over):
    """The item answered through the signed API by `ctx.device`: `(status, body)`; for a 202 the answer's outcome
    is waited for unless `settle` is false."""
    ctx.answer_id = str(uuid.uuid4())
    body = {"answer_id": ctx.answer_id, "choice": choice, "condition": None, "display_digest": item["display_digest"],
            "given_at": ts(ctx.clock.now()), "hold_ms": hold_ms, "outbox": False, "path": "screen", **over}

    async def go():
        async with client_for(build_app(ctx)) as client:
            reply = await signed(client, "POST", f"/v1/items/{item['id']}/answer", body=json.dumps(body).encode(),
                                 keyid=ctx.device + ".sig", scalar=1, created=int(ctx.clock.now()))
            got = await reply.json()
            if reply.status == 202 and settle:
                await settled(ctx, ctx.device, ctx.answer_id)
            return reply.status, got
    return run(go())


def receipt(ctx):
    row = ctx.db.execute("SELECT receipt FROM answers WHERE answer_id = ?", (ctx.answer_id,)).fetchone()
    return json.loads(row["receipt"])


def state(ctx):
    item = get_item(ctx.db, ID)
    return item["state"], item["stream"], (item["reason"] or {}).get("code")


def records(ctx):
    return [json.loads(row["body"]) for row in ctx.db.execute(
        "SELECT body FROM audit WHERE op = 'native-answer' ORDER BY seq")]


# The whole path.

@pytest.mark.parametrize("width", [80, 120])
def test_a_tap_chooses_the_option_in_the_box_and_the_sessions_record_confirms_it(tmp_path, width):
    ctx, pane, item = made(tmp_path, width=width)
    assert item["marks"]["needs_pane"] is None and all(option["enabled"] for option in item["options"])
    status, body = answer(ctx, item, "2")
    assert status == 202 and body["receipt"]["state"] in ("held", "sending", "recorded")
    assert pane.keys == ["2", "Enter"]
    assert [argv for argv, _ in pane.calls] == [
        look_argv(NAME), key_argv(NAME, "2"), look_argv(NAME), key_argv(NAME, "Enter")]
    assert receipt(ctx)["state"] == "recorded" and receipt(ctx)["text"] == "\u2713 Recorded"
    done = get_item(ctx.db, ID)
    assert (done["state"], done["stream"], done["reason"]["code"]) == ("answered", None, "answered")
    assert done["reason"]["text"].startswith("Answered 2 ") and done["answer"]["choice"] == "2"
    assert [(one["status"], one["answer_id"], one["target"]) for one in records(ctx)] == [
        ("calling", ctx.answer_id, ID), ("answered", ctx.answer_id, ID)]
    assert not any("Postgres" in json.dumps(one) or QUESTION in json.dumps(one) for one in records(ctx))
    assert verify_chain(ctx.db)[0] is True


def test_every_tmux_call_is_a_fixed_argv_with_the_sessions_exact_name_and_no_word_of_the_question():
    target = "=agentdeck_x_1:"
    assert look_argv("agentdeck_x_1") == ["tmux", "-u", "display-message", "-p", "-t", target,
                                          "#{pane_in_mode} #{pane_dead}", ";", "capture-pane", "-p", "-t", target]
    assert key_argv("agentdeck_x_1", "7") == ["tmux", "-u", "send-keys", "-l", "-t", target, "--", "7"]
    assert key_argv("agentdeck_x_1", "Enter") == ["tmux", "-u", "send-keys", "-t", target, "Enter"]
    assert key_argv("agentdeck_x_1", "BSpace") == ["tmux", "-u", "send-keys", "-t", target, "BSpace"]
    for key in ("Escape", "C-c", "0", "12", "a", "", "Up", "Down", "-l", "q"):
        with pytest.raises(ValueError):
            key_argv("agentdeck_x_1", key)                           # no other key is ever sent
    assert remote_step_argv("builder@clio", "digit", "agentdeck_x_1", "3")[6:] == [
        "builder@clio", "sh", "-s", "--", "digit", "agentdeck_x_1", "3"]


def test_a_session_of_another_host_is_answered_by_one_ssh_command_a_step(tmp_path):
    ctx, pane, item = made(tmp_path, CLIO)
    answer(ctx, item, "3")
    assert receipt(ctx)["state"] == "recorded" and state(ctx) == ("answered", None, "answered")
    steps = [(argv[10], stdin is REMOTE_STEP or stdin == REMOTE_STEP) for argv, stdin in pane.calls]
    assert steps[0] == (SID, False)                                  # the record, by the reader's own script
    assert steps[1:4] == [("look", True), ("digit", True), ("enter", True)] and steps[4][0] == SID
    assert pane.keys == ["3", "Enter"] and pane.calls[2][0][10:] == ["digit", NAME, "3"]


# Each stop sends nothing, or takes back what it sent.

def stopped(ctx, pane, why, keys=()):
    assert pane.keys == list(keys)
    assert receipt(ctx) == {**receipt(ctx), "state": "refused", "code": "not_sent", "text": NATIVE_NOT_SENT[why]}
    assert state(ctx) == ("open", "blocking", None)                  # back in its run, to be answered again


def test_a_call_that_is_pending_no_more_ends_the_answer_as_changed_and_the_item_as_answered_in_the_pane(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.entries.append(chosen("call_1", "SQLite"))                 # John answered at the terminal meanwhile
    pane.save()
    pane.open = False
    answer(ctx, item, "2")
    assert pane.keys == [] and [argv for argv, _ in pane.calls] == []
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "changed")
    assert state(ctx) == ("resolved_elsewhere", None, "answered_in_pane") and records(ctx) == []


def test_another_call_in_the_record_ends_it_the_same_way(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.entries += [chosen("call_1", "SQLite"), assistant(ask("call_2", question="And then?", options=["a", "b"]))]
    pane.save()
    answer(ctx, item, "2")
    assert pane.keys == [] and receipt(ctx)["code"] == "changed"


def test_a_record_that_cannot_be_read_sends_nothing(tmp_path):
    ctx, pane, item = made(tmp_path)
    write_file(tmp_path / "pi", SID, raw=b"not a session file\n")
    answer(ctx, item, "2")
    stopped(ctx, pane, "no_record")
    ctx.pinative = None                                              # nor with no reader to say where records are
    answer(ctx, get_item(ctx.db, ID), "2")
    stopped(ctx, pane, "no_record")


def test_a_record_whose_question_is_not_the_one_shown_sends_nothing(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.entries[-1] = assistant(ask("call_1", question=QUESTION, options=["Postgres", "SQLite", "Neither"]))
    pane.save()
    answer(ctx, item, "2")
    stopped(ctx, pane, "changed")
    pane.entries[-1] = assistant(ask("call_1", question=QUESTION, options=OPTIONS, allowMultiple=True))
    pane.save()
    answer(ctx, get_item(ctx.db, ID), "2")
    stopped(ctx, pane, "changed")


@pytest.mark.parametrize("how,why", [
    ({"open": False}, "no_box"), ({"mode": "1"}, "scrolled"), ({"dead": "1"}, "no_terminal"),
    ({"question": "Which engine shall it use?"}, "other_box"), ({"query": "po"}, "typed_into"),
    ({"options": OPTIONS[:2]}, "other_box"), ({"options": [OPTIONS[1], OPTIONS[0], OPTIONS[2]]}, "other_box"),
    ({"drawn": {"indent": "   "}}, "no_box"), ({"drawn": {"comment": True}}, "typed_into"),
    ({"drawn": {"title": "ask_user 1/2"}}, "no_box"), ({"fail": {"look"}}, "no_terminal"),
])
def test_a_screen_that_does_not_show_this_questions_box_gets_no_key(tmp_path, how, why):
    ctx, pane, item = made(tmp_path)
    for name, value in how.items():
        setattr(pane, name, value)
    answer(ctx, item, "2")
    stopped(ctx, pane, why)
    assert records(ctx) == []                                        # nothing reached the terminal: no call recorded


def test_the_wrong_highlighted_row_gets_no_enter(tmp_path):
    ctx, pane, item = made(tmp_path)
    real = pane.press

    def lost(key):                                                   # a terminal that drops the digit
        pane.keys.append(key)
    pane.press = lost
    answer(ctx, item, "2")
    assert pane.keys == ["2"]                                        # and no Enter after it
    assert sum(argv == look_argv(NAME) for argv, _ in pane.calls) == 1 + native.LOOKS_MOST
    pane.keys, pane.press = [], real
    stopped(ctx, pane, "wrong_row")
    assert [one["status"] for one in records(ctx)] == ["calling", "not_sent"]


def test_a_pointer_that_moves_late_is_waited_for_within_the_looks(tmp_path):
    ctx, pane, item = made(tmp_path)
    real, looks = pane.look, []

    def slow():                                                      # the box draws the old row twice more
        looks.append(1)
        if 2 <= len(looks) <= 3:
            return [f"{pane.mode} {pane.dead}", *screen(box(QUESTION, pane.titles(), selected=0))]
        return real()
    pane.look = slow
    answer(ctx, item, "2")
    assert receipt(ctx)["state"] == "recorded" and pane.keys == ["2", "Enter"] and len(looks) == 4


def test_a_digit_that_lands_in_the_filter_of_another_box_is_taken_out_again(tmp_path):
    ctx, pane, item = made(tmp_path)

    def swap(key):                                                   # between the look and the key: a box of two
        if key == "3":
            pane.options = OPTIONS[:2]
    pane.on_key = swap
    answer(ctx, item, "3")
    assert pane.keys == ["3", "BSpace"] and pane.query == ""         # the filter is as it was, and no Enter went
    pane.keys = []
    stopped(ctx, pane, "wrong_row")


def test_another_questions_box_that_takes_the_digit_gets_no_enter(tmp_path):
    ctx, pane, item = made(tmp_path)

    def swap(key):                                                   # between the look and the key: another box,
        if key == "2":                                               # with as many options, whose second row the
            pane.question = "Delete the old index as well?"          # digit then points at
    pane.on_key = swap
    answer(ctx, item, "2")
    assert pane.keys == ["2"] and pane.selected == 1                 # its pointer moved, and nothing was entered
    pane.keys = []
    stopped(ctx, pane, "wrong_row")


def test_it_waits_for_the_sessions_lock_and_types_nothing_for_an_answer_settled_meanwhile(tmp_path):
    ctx, pane, item = made(tmp_path)

    async def go():
        async with client_for(build_app(ctx)) as client:
            ctx.answer_id = str(uuid.uuid4())
            body = {"answer_id": ctx.answer_id, "choice": "2", "condition": None, "outbox": False, "path": "screen",
                    "display_digest": item["display_digest"], "given_at": ts(ctx.clock.now()), "hold_ms": 0}
            async with ctx.locks.lock(SID):                          # another write to the session is under way
                await signed(client, "POST", f"/v1/items/{ID}/answer", body=json.dumps(body).encode(),
                             keyid=ctx.device + ".sig", scalar=1, created=int(ctx.clock.now()))
                for _ in range(40):
                    await asyncio.sleep(0.01)
                assert get_item(ctx.db, ID)["state"] == "sending" and pane.calls == []
                # ... and meanwhile the item is settled by another hand: closed as answered at the terminal.
                from agent_inbox.lifecycle import close
                from agent_inbox.store import put_item
                gone = close(get_item(ctx.db, ID), "resolved_elsewhere", "answered_in_pane", ctx.clock.now(),
                             ctx.cfg.tz)
                put_item(ctx.db, gone, ctx.clock.now(), ctx.tag_key)
            for _ in range(40):
                await asyncio.sleep(0.01)
    run(go())
    assert pane.calls == [] and pane.keys == [] and state(ctx) == ("resolved_elsewhere", None, "answered_in_pane")


def test_under_the_lock_the_answer_goes_on_once_the_lock_is_free(tmp_path):
    ctx, pane, item = made(tmp_path)

    async def go():
        async with client_for(build_app(ctx)) as client:
            ctx.answer_id = str(uuid.uuid4())
            body = {"answer_id": ctx.answer_id, "choice": "2", "condition": None, "outbox": False, "path": "screen",
                    "display_digest": item["display_digest"], "given_at": ts(ctx.clock.now()), "hold_ms": 0}
            async with ctx.locks.lock(SID):
                await signed(client, "POST", f"/v1/items/{ID}/answer", body=json.dumps(body).encode(),
                             keyid=ctx.device + ".sig", scalar=1, created=int(ctx.clock.now()))
                for _ in range(40):
                    await asyncio.sleep(0.01)
                assert pane.calls == []
            return await settled(ctx, ctx.device, ctx.answer_id)
    assert run(go())["state"] == "recorded" and pane.keys == ["2", "Enter"]


def test_the_executor_itself_sends_no_key_for_what_the_answer_call_would_have_refused(tmp_path):
    ctx, pane, item = made(tmp_path)
    given = {"answer_id": str(uuid.uuid4()), "device_id": ctx.device, "choice": "2", "given_at": ts(ctx.clock.now())}
    cases = [({**item, "marks": {**item["marks"], "needs_pane": "Several choices: answer at the terminal"}}, "2"),
             ({**item, "options": [{**one, "enabled": False} for one in item["options"]]}, "2"),
             (item, "7"), (item, "0"), (item, "22"), (item, "Enter"),
             ({**item, "native": {**item["native"], "tool_use_id": None}}, "2"),
             ({**item, "id": "qna:00000000aaaa"}, "2")]
    for crafted, choice in cases:
        got = run(native.send_native_answer(ctx, crafted, {**given, "choice": choice}))
        assert (got["code"], got["text"]) == ("not_sent", NATIVE_NOT_SENT["at_terminal"]), choice
    assert pane.calls == [] and pane.keys == [] and not native._SENDING


def test_a_look_that_fails_after_the_digit_sends_no_enter(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.on_key = lambda key: pane.fail.add("look")
    answer(ctx, item, "2")
    assert pane.keys == ["2"]
    pane.keys = []
    stopped(ctx, pane, "unchecked")


def test_a_result_that_names_another_option_is_uncertain_and_never_a_success(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.result = lambda title: chosen("call_1", "SQLite")
    answer(ctx, item, "2")
    assert pane.keys == ["2", "Enter"]
    assert (receipt(ctx)["state"], receipt(ctx)["text"]) == ("uncertain", "Uncertain: check the session")
    assert state(ctx) == ("uncertain", "blocking", "uncertain")
    assert [one["status"] for one in records(ctx)] == ["calling", "uncertain"]


@pytest.mark.parametrize("written", [
    lambda title: chosen("call_1", title, comment="because"),
    lambda title: entry({"role": "toolResult", "toolCallId": "call_1", "content": [
        {"type": "text", "text": "User cancelled the question"}], "details": {"response": None, "cancelled": True}}),
    lambda title: entry({"role": "toolResult", "toolCallId": "call_1", "content": "User answered: " + title + "!"}),
    lambda title: chosen("call_1", title + " "), lambda title: chosen("call_9", title),
])
def test_a_result_that_says_anything_but_the_option_alone_is_uncertain(tmp_path, written):
    ctx, pane, item = made(tmp_path)
    pane.result = written
    answer(ctx, item, "2")
    assert receipt(ctx)["state"] == "uncertain" and state(ctx)[0] == "uncertain"


def test_no_result_in_time_is_uncertain(tmp_path, monkeypatch):
    monkeypatch.setattr(native, "CONFIRM_READS_MOST", 4)
    ctx, pane, item = made(tmp_path)
    pane.result = lambda title: entry({"role": "user", "content": "unrelated"})
    reads = []
    real = pinative.read_record
    monkeypatch.setattr(pinative, "read_record", lambda *args: reads.append(1) or real(*args))
    answer(ctx, item, "2")
    assert receipt(ctx)["state"] == "uncertain" and len(reads) == 1 + 4     # before the keys, and four times after


def test_a_result_with_no_details_is_confirmed_by_its_text_alone():
    assert names({"text": "User answered: Postgres", "selections": None, "comment": None, "cancelled": None,
                  "kind": None}, "Postgres")
    assert not names({"text": "User answered: Postgres, SQLite", "selections": None, "comment": None,
                      "cancelled": None, "kind": None}, "Postgres")
    both = {"text": "x", "selections": ("Postgres", "SQLite"), "comment": None, "cancelled": False,
            "kind": "selection"}
    assert not names(both, "Postgres") and names({**both, "selections": ("Postgres",)}, "Postgres")
    assert not names({**both, "selections": ("Postgres",), "kind": "freeform"}, "Postgres")


def test_a_remote_whose_steps_fail_sends_nothing_more(tmp_path):
    ctx, pane, item = made(tmp_path, CLIO)
    pane.fail = {"look"}
    answer(ctx, item, "2")
    stopped(ctx, pane, "no_terminal")
    pane.fail = {"record"}
    answer(ctx, get_item(ctx.db, ID), "2")
    stopped(ctx, pane, "no_record")
    ctx.catalog.where = None                                         # no destination that agent-deck names
    answer(ctx, get_item(ctx.db, ID), "2")
    stopped(ctx, pane, "no_terminal")
    ctx.catalog.where = "-oProxyCommand=x"                           # or one that is no destination
    answer(ctx, get_item(ctx.db, ID), "2")
    stopped(ctx, pane, "no_terminal")
    assert all("-oProxyCommand=x" not in argv for argv, _ in pane.calls)


# The protections.

def test_undo_within_the_hold_types_nothing(tmp_path):
    ctx, pane, item = made(tmp_path)
    status, placed = answer(ctx, item, "2", hold_ms=5000, settle=False)
    assert status == 202 and get_item(ctx.db, ID)["state"] == "held"

    async def undo():
        async with client_for(build_app(ctx)) as client:
            undone = await signed(client, "DELETE", f"/v1/holds/{placed['hold_id']}", keyid=ctx.device + ".sig",
                                  scalar=1, created=int(ctx.clock.now()))
            return undone.status
    assert run(undo()) == 200
    ctx.clock.advance(60)
    run(ctx.holds.tick(ctx.clock.now()))
    assert pane.calls == [] and pane.keys == [] and state(ctx) == ("open", "blocking", None)
    assert receipt(ctx)["state"] == "cancelled" and records(ctx) == []


def test_a_held_answer_is_typed_only_once_its_hold_falls_due(tmp_path):
    ctx, pane, item = made(tmp_path)
    answer(ctx, item, "2", hold_ms=5000, settle=False)
    run(ctx.holds.tick(ctx.clock.now()))
    assert pane.calls == []

    async def due():
        ctx.clock.advance(6)
        await ctx.holds.tick(ctx.clock.now())
        return await settled(ctx, ctx.device, ctx.answer_id)
    assert run(due())["state"] == "recorded" and pane.keys == ["2", "Enter"]


def test_the_answer_call_refuses_what_the_inbox_does_not_answer_and_what_is_unsigned(tmp_path):
    ctx, pane, item = made(tmp_path, options=[{"title": f"Option {n}"} for n in range(1, 12)])
    assert answer(ctx, item, "10")[0] == 422                         # no digit reaches the tenth
    assert answer(ctx, item, "12")[0] == 422                         # and it has no twelfth
    assert answer(ctx, item, "2", display_digest="0" * 64)[0] == 409  # not the item as he saw it

    async def unsigned():
        async with client_for(build_app(ctx)) as client:
            reply = await client.post(f"/v1/items/{ID}/answer", json={"choice": "2"})
            return reply.status
    assert run(unsigned()) in (401, 403)
    assert pane.calls == [] and pane.keys == []


def test_a_question_of_several_choices_is_refused_at_the_call(tmp_path):
    ctx, pane, item = made(tmp_path)
    multiple = dataclasses.replace(ctx.pinative.now[SID][0].asked, multiple=True)
    ctx.pinative.now = {SID: (Reading("pending", multiple), CTX_NOW)}
    run(ctx.engine.tick())
    marked = get_item(ctx.db, ID)
    assert marked["marks"]["needs_pane"] == "Several choices: answer at the terminal"
    status, body = answer(ctx, marked, "2")
    assert status == 422 and body["error"]["code"] == "needs_pane" and pane.calls == []


def test_a_protected_question_keeps_the_rules_of_a_protected_card(tmp_path):
    ctx, pane, item = made(tmp_path, question="Shall I push the branch to main?")
    assert item["risk"]["level"] == "protected"
    assert answer(ctx, item, "2", path="swipe")[1]["error"]["code"] == "risky_path"
    assert answer(ctx, item, "2", outbox=True)[1]["error"]["code"] == "risky_outbox"
    assert pane.calls == []
    answer(ctx, item, "2")
    assert receipt(ctx)["state"] == "recorded"


def test_the_kill_switch_and_the_breaker_refuse_it_as_every_write(tmp_path):
    ctx, pane, item = made(tmp_path)
    ctx.switches._trip("test", ctx.clock.now())
    status, body = answer(ctx, item, "2")
    assert status == 503 and body["error"]["code"] == "breaker_tripped"
    ctx.switches.reset_breaker(ctx.clock.now(), by="terminal")
    ctx.cfg.kill_switch_path.write_text("")
    status, body = answer(ctx, item, "2")
    assert status == 503 and body["error"]["code"] == "writes_disabled" and pane.calls == []


def test_a_breaker_that_trips_while_the_answer_is_held_drops_it_untyped(tmp_path):
    ctx, pane, item = made(tmp_path)
    answer(ctx, item, "2", hold_ms=5000, settle=False)
    ctx.switches._trip("test", ctx.clock.now())
    ctx.clock.advance(6)
    run(ctx.holds.tick(ctx.clock.now()))
    assert pane.calls == [] and receipt(ctx)["state"] == "dropped" and state(ctx) == ("open", "blocking", None)


def test_the_device_rate_bounds_it_as_every_typed_answer(tmp_path):
    ctx, pane, item = made(tmp_path)
    codes = []
    for _ in range(8):
        status, body = answer(ctx, get_item(ctx.db, ID), "2", hold_ms=5000, settle=False)
        codes.append(body["error"]["code"] if status != 202 else "held")
        if status == 202:
            ctx.holds.drop_pending_at_start(ctx.clock.now())        # the item back in its run, to be answered again
    assert "device_rate" in codes and codes[0] == "held" and pane.calls == []


def test_it_is_answered_with_no_router_copy_approved(tmp_path):
    ctx, pane, item = made(tmp_path)
    ctx.copy = None
    ctx.db.execute("DELETE FROM meta WHERE key LIKE 'router%'")
    answer(ctx, item, "1")
    assert receipt(ctx)["state"] == "recorded" and pane.keys == ["1", "Enter"]
    assert not any("launcher" in " ".join(argv) for argv, _ in pane.calls)


# Names and words that are hostile.

@pytest.mark.parametrize("name", ["", "-t other", "-L", "a b", "x;rm -rf ~", "$(id)", "`id`", "a\nb", "a:b", "=x",
                                  "caf\u00e9", "a/b", "a'b", 'a"b', ".x", "x" * 129, None, 7])
def test_a_tmux_name_out_of_its_form_is_never_given_to_tmux(tmp_path, name):
    assert not (isinstance(name, str) and TMUX_NAME.fullmatch(name))
    ctx, pane, item = made(tmp_path, dataclasses.replace(PI, tmux_session=name))
    assert item["marks"]["needs_pane"] == "The session's terminal cannot be reached"
    assert answer(ctx, item, "2")[0] == 422 and pane.calls == []


def test_a_name_that_changes_after_the_tap_is_checked_again_before_any_command(tmp_path):
    ctx, pane, item = made(tmp_path)
    ctx.catalog.listed[SID] = dataclasses.replace(PI, tmux_session="-L evil")
    answer(ctx, item, "2")
    stopped(ctx, pane, "no_terminal")
    assert pane.calls == []
    ctx.catalog.listed = {}                                          # or the session is listed no more
    answer(ctx, get_item(ctx.db, ID), "2")
    stopped(ctx, pane, "no_terminal")


@pytest.mark.parametrize("title", ['Say "yes" and \'go\'', "-rf --force", "$(touch pwned); `id`", "back\\slash",
                                   "caf\u00e9 \u2192 ok", "9", "Escape"])
def test_an_options_words_never_reach_a_command(tmp_path, title):
    options = [{"title": "First"}, {"title": title}]
    ctx, pane, item = made(tmp_path, options=options)
    answer(ctx, item, "2")
    assert receipt(ctx)["state"] == "recorded" and pane.keys == ["2", "Enter"]
    assert not any(title in word for argv, _ in pane.calls for word in argv)


@pytest.mark.parametrize("shell", ["/bin/sh", "/bin/dash", "/bin/bash"])
def test_the_remote_step_holds_the_name_and_the_key_to_their_forms_whatever_it_is_given(tmp_path, shell):
    def step(*words):
        return run(run_json([shell, "-s", "--", *words], stdin=REMOTE_STEP, timeout=30,
                            env={"HOME": str(tmp_path), "PATH": str(tmp_path / "bin") + ":/usr/bin:/bin"})).data
    # A tmux that records what it is given, first on PATH: no step of this test reaches a real one.
    (tmp_path / "bin").mkdir()
    fake = tmp_path / "bin" / "tmux"
    fake.write_text('#!/bin/sh\nprintf "%s\\n" "$*" >> "$HOME/calls"\ncase "$*" in *capture-pane*) '
                    'printf "0 0\\n\\342\\206\\222 1. A \\"b\\" c\\\\d\\n";; esac\n')
    fake.chmod(0o755)
    for name in ("", "-t x", "a b", "x;touch pwned", "$(touch pwned)", "a:b", ".x", "x" * 129, "caf\u00e9", "a/b"):
        assert step("look", name) == {"state": "refused"}, name
    for words in (("digit", "agentdeck_x_1", "0"), ("digit", "agentdeck_x_1", "12"), ("digit", "agentdeck_x_1"),
                  ("digit", "agentdeck_x_1", "Escape"), ("escape", "agentdeck_x_1"), ("look", "agentdeck_x_1", "3"),
                  ("enter", "agentdeck_x_1", "Escape"), ("look",), ()):
        assert step(*words) == {"state": "refused"}, words
    assert not (tmp_path / "pwned").exists() and not (tmp_path / "calls").exists()   # and tmux was given nothing
    assert step("look", "agentdeck_x_1") == {"state": "seen", "screen": ["0 0", '\u2192 1. A "b" c\\d', ""]}
    assert step("digit", "agentdeck_x_1", "3")["state"] == "seen" and step("enter", "agentdeck_x_1") == {
        "state": "sent"}
    assert step("erase", "agentdeck_x_1")["state"] == "seen"
    look = "-u display-message -p -t =agentdeck_x_1: #{pane_in_mode} #{pane_dead} ; capture-pane -p -t =agentdeck_x_1:"
    assert (tmp_path / "calls").read_text().splitlines() == [
        look, "-u send-keys -l -t =agentdeck_x_1: -- 3", look, "-u send-keys -t =agentdeck_x_1: Enter",
        "-u send-keys -t =agentdeck_x_1: BSpace", look]
    fake.write_text("#!/bin/sh\nexit 1\n")
    assert step("look", "agentdeck_x_1") == {"state": "failed"} and step("enter", "agentdeck_x_1") == {
        "state": "failed"}


# An executor that was cut off.

def test_an_answer_cut_off_before_a_key_is_not_sent_and_one_cut_off_after_is_uncertain(tmp_path):
    ctx, pane, item = made(tmp_path)

    async def cut(at):
        async def never(argv, **more):
            if at(argv):
                await asyncio.Event().wait()
            return await pane.local(argv, **more)
        ctx.run_text = never
        async with client_for(build_app(ctx)) as client:
            ctx.answer_id = str(uuid.uuid4())
            body = {"answer_id": ctx.answer_id, "choice": "2", "condition": None, "outbox": False, "path": "screen",
                    "display_digest": get_item(ctx.db, ID)["display_digest"], "given_at": ts(ctx.clock.now()),
                    "hold_ms": 0}
            await signed(client, "POST", f"/v1/items/{ID}/answer", body=json.dumps(body).encode(),
                         keyid=ctx.device + ".sig", scalar=1, created=int(ctx.clock.now()))
            for _ in range(200):
                await asyncio.sleep(0.01)
                if get_item(ctx.db, ID)["state"] == "sending" and native._SENDING:
                    break
            await asyncio.sleep(0.05)
            for task in list(ctx.holds._running):
                task.cancel()
            await asyncio.gather(*ctx.holds._running, return_exceptions=True)
    run(cut(lambda argv: argv[2] == "display-message"))              # at the first look: nothing was typed
    stuck = get_item(ctx.db, ID)
    assert stuck["state"] == "sending" and not native._SENDING
    assert settle_cut_off(ctx, stuck, ctx.clock.now()) == "refused"
    assert state(ctx) == ("open", "blocking", None) and receipt(ctx)["code"] == "not_sent" and pane.keys == []
    run(cut(lambda argv: argv[-1] == "Enter"))                       # at Enter: the digit went, and who knows more
    stuck = get_item(ctx.db, ID)
    assert stuck["state"] == "sending" and pane.keys == ["2"]
    assert settle_cut_off(ctx, stuck, ctx.clock.now()) == "uncertain"
    assert state(ctx)[0] == "uncertain" and [one["status"] for one in records(ctx)] == ["calling", "uncertain"]
    assert settle_cut_off(ctx, get_item(ctx.db, ID), ctx.clock.now()) is None


def cut_at_first_look(ctx, pane):
    """An answer accepted and its executor cancelled at its first look: the item left `sending`."""
    async def go():
        async def never(argv, **more):
            await asyncio.Event().wait()
        ctx.run_text = never
        async with client_for(build_app(ctx)) as client:
            ctx.answer_id = str(uuid.uuid4())
            body = {"answer_id": ctx.answer_id, "choice": "2", "condition": None, "outbox": False, "path": "screen",
                    "display_digest": get_item(ctx.db, ID)["display_digest"], "given_at": ts(ctx.clock.now()),
                    "hold_ms": 0}
            await signed(client, "POST", f"/v1/items/{ID}/answer", body=json.dumps(body).encode(),
                         keyid=ctx.device + ".sig", scalar=1, created=int(ctx.clock.now()))
            for _ in range(200):
                await asyncio.sleep(0.01)
                if get_item(ctx.db, ID)["state"] == "sending" and native._SENDING:
                    break
            await asyncio.sleep(0.05)
            for task in list(ctx.holds._running):
                task.cancel()
            await asyncio.gather(*ctx.holds._running, return_exceptions=True)
    run(go())
    ctx.run_text = pane.local
    assert get_item(ctx.db, ID)["state"] == "sending" and not native._SENDING


def test_the_engines_tick_settles_an_answer_that_was_cut_off(tmp_path):
    ctx, pane, item = made(tmp_path)
    cut_at_first_look(ctx, pane)
    told = []
    ctx.engine.listeners.append(lambda item_id, winner: told.append(item_id))
    run(ctx.engine.tick())
    assert state(ctx) == ("open", "blocking", None) and receipt(ctx)["code"] == "not_sent" and told == [ID]
    assert pane.keys == []


def test_a_start_settles_an_answer_that_a_stop_cut_off(tmp_path):
    from agent_inbox import server
    ctx, pane, item = made(tmp_path)
    cut_at_first_look(ctx, pane)
    server._settle_native_answers(ctx, ctx.clock.now())
    assert state(ctx) == ("open", "blocking", None) and receipt(ctx)["code"] == "not_sent" and pane.keys == []


def test_an_answer_that_its_executor_still_holds_is_left_to_it(tmp_path):
    ctx, pane, item = made(tmp_path)
    cut_at_first_look(ctx, pane)
    stuck = get_item(ctx.db, ID)
    native._SENDING[(ctx.device, ctx.answer_id)] = ctx.clock.monotonic()
    try:
        assert settle_cut_off(ctx, stuck, ctx.clock.now()) is None and state(ctx)[0] == "sending"
        ctx.clock.advance(native.SENDING_BOUND_S + 1)                # but not for ever
        assert settle_cut_off(ctx, stuck, ctx.clock.now()) == "refused"
    finally:
        native._SENDING.clear()
