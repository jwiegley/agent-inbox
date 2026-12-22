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
from agent_inbox.executors.native import (REMOTE_STEP, key_argv, look_argv, names, remote_step_argv, settle_cut_off,
                                          target_of)
from agent_inbox.ids import TMUX_NAME
from agent_inbox.readers import pinative
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers.pinative import Reading, judge
from agent_inbox.readers.run import RunResult, TextResult, run_json
from agent_inbox.shape.piask import native_id
from agent_inbox import limits, redelivery
from agent_inbox.lifecycle import reopen
from agent_inbox.store import get_item, meta_set, put_item, txn
from agent_inbox.vocab import NATIVE_NOT_SENT
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, client_for, enrol, kept_as, make_ctx, run, settled, signed
from tests.piboxes import box, matching, screen
from tests.test_pinative import assistant, ask, chosen, entry, header, lines
from tests.test_pinative import write as write_file
from tests.test_piasks import PI, SID

OPTIONS = [{"title": "SQLite", "description": "One file."}, {"title": "Postgres"},
           {"title": "Neither", "description": "Keep the flat files."}]
QUESTION = "Which store shall the index use?"
ID = native_id(SID, "call_1")
NAME = PI.tmux_session
PANE = "%7"  # the pane's own id, which the first look gives and every later command is aimed at
CLIO = dataclasses.replace(PI, host="clio", remote="clio")


pytestmark = pytest.mark.usefixtures("no_waits")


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

    def failing(self):
        return {}

    def unread_sessions(self, now):
        return []


class Pane:
    """A Pi session's pane with pi-ask-user's box in it, moved by the keys as the box's own handler moves it
    (`WrappedSingleSelectList.handleInput`), and the session's file, which Enter on an option writes the call's
    result to. `calls` are the argv of every command, tmux's or ssh's, with what was given on its standard input."""

    def __init__(self, root, *, question=QUESTION, options=OPTIONS, width=80, call_id="call_1", **drawn):
        self.root, self.question, self.options, self.width, self.call_id = root, question, list(options), width, call_id
        self.drawn = drawn
        self.selected, self.query, self.open, self.mode, self.dead, self.pane = 0, "", True, "0", "0", PANE
        self.calls, self.keys, self.targets, self.quiets = [], [], [], []
        self.entries = [header(), assistant(ask(call_id, question=question, options=self.options))]
        self.on_key = None  # called with each key before it takes effect
        self.fail = set()  # the steps whose command fails: `look`, `digit`, `enter`, `erase`, `record`
        self.result = lambda title: chosen(self.call_id, title)  # what Enter writes for the option chosen
        self.save()

    def save(self):
        write_file(self.root, SID, entries=self.entries)

    def titles(self):
        return [(one["title"], one.get("description")) for one in self.options]

    def listed(self):
        """The options that the list shows: those that the filter matches, all of them while it is empty."""
        return matching(self.titles(), self.query)

    def shown(self):
        if not self.open:
            return ["pi 1.6  ~/work", "", "> Pick a store for me.", "", " ask_user  SQLite"]
        return screen(box(self.question, self.listed(), selected=self.selected, query=self.query, width=self.width,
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
            self.query, self.selected = self.query[:-1], 0 if self.query else self.selected
        elif key in "123456789" and int(key) <= len(self.listed()):   # a digit moves the pointer only to an
            self.selected = int(key) - 1                              # option that the list shows; else it is text
        else:
            self.query, self.selected = self.query + key, 0
        assert self.selected < rows

    def look(self):
        return [f"{self.mode} {self.dead} {self.pane}", *self.shown()]

    def aimed(self, target, look=False):
        """Note what a command was aimed at: the pane that a first look named, or, for a look alone, the session
        by its exact name. No key is ever aimed at a session's name."""
        self.targets.append(target)
        assert target == PANE or (look and target == target_of(NAME)), self.targets

    async def local(self, argv, *, timeout, env=None, quiet=False):
        self.calls.append((list(argv), None))
        self.quiets.append(quiet)                                    # whether the command was to be left out of the log
        assert argv[:2] == ["tmux", "-u"] and timeout == native.TMUX_TIMEOUT_S and env is None
        if argv[2] == "display-message":
            self.aimed(argv[5], look=True)
            assert argv == look_argv(argv[5])
            return TextResult(1, "", False) if "look" in self.fail else TextResult(0, "\n".join(self.look()) + "\n",
                                                                                 False)
        self.aimed(argv[argv.index("-t") + 1])
        assert argv[2] == "send-keys" and argv == key_argv(PANE, argv[-1])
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
        self.aimed(target_of(NAME) if words[2] == "-" else words[2], look=step == "look")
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


def given_back(ctx, item):
    """`item` as the store holds it, open again where an earlier answer to it is kept or was not delivered (C8.21):
    as the notice's `Answer differently` gives a question back, without the notice and its ten minutes, for a test
    that answers one question more than once."""
    stored = get_item(ctx.db, item["id"])
    if stored is None or stored["state"] not in ("delivering", "undelivered"):
        return item
    with txn(ctx.db):
        waits = redelivery.read_waits(ctx.db)
        waits.pop(item["id"], None)
        meta_set(ctx.db, redelivery.WAITS, json.dumps(waits))
        return put_item(ctx.db, reopen(stored, returned=stored["marks"]["returned"]), ctx.clock.now(), ctx.tag_key)


def answer(ctx, item, choice, *, hold_ms=0, settle=True, again=True, **over):
    """The item answered through the signed API by `ctx.device`: `(status, body)`; for a 202 the answer's outcome
    is waited for unless `settle` is false. With `again`, a question whose earlier answer is kept is first given
    back to be answered (`given_back`)."""
    if again:
        item = given_back(ctx, item)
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
        look_argv(target_of(NAME)), key_argv(PANE, "2"), look_argv(PANE), key_argv(PANE, "Enter")]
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
    assert target_of("agentdeck_x_1") == target
    flags = "#{pane_in_mode} #{pane_dead} #{pane_id} #{cursor_x}.#{cursor_y}"
    assert look_argv(target) == ["tmux", "-u", "display-message", "-p", "-t", target, flags, ";", "capture-pane",
                                 "-p", "-t", target]
    assert look_argv("%12")[5] == look_argv("%12")[-1] == "%12"
    assert key_argv("%12", "7") == ["tmux", "-u", "send-keys", "-l", "-t", "%12", "--", "7"]
    assert key_argv("%12", "Enter") == ["tmux", "-u", "send-keys", "-t", "%12", "Enter"]
    assert key_argv("%12", "BSpace") == ["tmux", "-u", "send-keys", "-t", "%12", "BSpace"]
    assert key_argv("%12", "Down") == ["tmux", "-u", "send-keys", "-t", "%12", "Down"]   # a Claude dialog's (C8.16)
    assert key_argv("%12", "Up") == ["tmux", "-u", "send-keys", "-t", "%12", "Up"]
    for key in ("Escape", "C-c", "0", "12", "a", "", "Left", "Right", "Tab", "down", "-l", "q"):
        with pytest.raises(ValueError):
            key_argv("%12", key)                                     # no other key is ever sent
    for target in ("agentdeck_x_1", "%", "%x", "-t", "=a b:", "%12;id", "=x:y", ""):
        with pytest.raises(ValueError):
            look_argv(target)                                        # nor a command aimed at anything else
        with pytest.raises(ValueError):
            key_argv(target, "Enter")
    assert remote_step_argv("builder@clio", "digit", "agentdeck_x_1", "%12", "3")[6:] == [
        "builder@clio", "sh", "-s", "--", "digit", "agentdeck_x_1", "%12", "3"]
    assert remote_step_argv("builder@clio", "look", "agentdeck_x_1", "-")[10:] == ["look", "agentdeck_x_1", "-"]


def test_a_session_of_another_host_is_answered_by_one_ssh_command_a_step(tmp_path):
    ctx, pane, item = made(tmp_path, CLIO)
    answer(ctx, item, "3")
    assert receipt(ctx)["state"] == "recorded" and state(ctx) == ("answered", None, "answered")
    steps = [(argv[10], stdin is REMOTE_STEP or stdin == REMOTE_STEP) for argv, stdin in pane.calls]
    assert steps[0] == (SID, False)                                  # the record, by the reader's own script
    assert steps[1:3] == [("look", True), ("digit", True)] and steps[3] == (SID, False)   # the record, before Enter
    assert steps[4] == ("enter", True) and steps[5][0] == SID
    assert pane.keys == ["3", "Enter"] and pane.calls[1][0][10:] == ["look", NAME, "-"]
    assert pane.calls[2][0][10:] == ["digit", NAME, PANE, "3"] and pane.calls[4][0][10:] == ["enter", NAME, PANE]


# Each stop sends nothing, or takes back what it sent.

def stopped(ctx, pane, why, keys=()):
    assert pane.keys == list(keys)
    # Kept as John's answer and tried again by the gateway: never back in its run to be answered again (C8.21)
    assert state(ctx) == kept_as(receipt(ctx), why)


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
    looks = [argv[5] for argv, _ in pane.calls if argv[2] == "display-message"]
    assert looks == [target_of(NAME)] + [PANE] * native.LOOKS_MOST
    pane.keys, pane.press = [], real
    stopped(ctx, pane, "wrong_row")
    assert "a digit was typed" in receipt(ctx)["text"] and "nothing" not in receipt(ctx)["text"]
    assert [(one["status"], one["reason"], one.get("digits")) for one in records(ctx)] == [
        ("calling", None, None), ("not_sent", "wrong_row", 1)]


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
    stopped(ctx, pane, "digit_typed")


@pytest.mark.parametrize("width", [80, 96, 108])
@pytest.mark.parametrize("comment", [None, False])
def test_a_digit_that_empties_the_list_of_another_box_is_taken_out_again(tmp_path, width, comment):
    # CC-190: the digit as a filter's whole text matches no option, and the list then shows none. Till then such a
    # screen was not read, the Backspace never went, and the digit stayed in the other question's filter.
    ctx, pane, item = made(tmp_path, width=width, comment=comment)

    def swap(key):                                                   # between the look and the key: a box of two
        if key == "3":
            pane.options = OPTIONS[:2]
    pane.on_key = swap
    answer(ctx, item, "3")
    assert pane.keys == ["3", "BSpace"] and pane.query == ""
    shown = [call for call, _ in pane.calls if call[2] == "display-message"]
    assert len(shown) == 3                                           # before the digit, after it, after the Backspace
    assert pane.calls[-1][0][2] == "display-message"                 # that last look is the last command: no key more
    assert native.box_on(pane.look())[0].unmatched is False          # the other box's list stands again
    pane.keys = []
    stopped(ctx, pane, "digit_typed")
    assert [(one["status"], one["reason"], one.get("digits")) for one in records(ctx)] == [
        ("calling", None, None), ("not_sent", "digit_typed", 1)]


def test_the_emptied_list_that_the_digit_left_is_what_the_look_showed(tmp_path):
    ctx, pane, item = made(tmp_path, comment=False)
    seen = []

    def swap(key):
        if key == "3":
            pane.options = OPTIONS[:2]
        if key == "BSpace":                                          # what the gateway saw before it erased
            seen.append(native.box_on(pane.look())[0])
    pane.on_key = swap
    answer(ctx, item, "3")
    (box_seen,) = seen
    assert (box_seen.query, box_seen.unmatched, [row.number for row in box_seen.rows]) == ("3", True, [None, None])
    assert any("No matching options" in line for line in screen(box(QUESTION, [], query="3", comment=False)))


@pytest.mark.parametrize("typed", ["z", " ", "33"])
def test_a_filter_that_holds_anything_but_the_digit_alone_gets_no_backspace(tmp_path, typed):
    ctx, pane, item = made(tmp_path)

    def swap(key):                                                   # between the look and the key: a hand's own
        if key == "3":                                               # key in the filter, in a box of two
            pane.options, pane.query = OPTIONS[:2], typed
    pane.on_key = swap
    answer(ctx, item, "3")
    assert pane.keys == ["3"] and pane.query == typed + "3"          # nothing of it is taken out: it is not ours
    pane.keys = []
    stopped(ctx, pane, "digit_typed")


@pytest.mark.parametrize("width", [80, 96, 108])
@pytest.mark.parametrize("comment", [None, False, True])
def test_a_box_whose_filter_matches_no_option_is_told_as_typed_into_at_once(tmp_path, width, comment):
    # CC-190 (John's question of 2026-12-14): 34 characters stood in the filter and the list showed no option.
    # The answer read `the question is not on the session's screen` and was tried 21 times over ten minutes.
    ctx, pane, item = made(tmp_path, width=width, comment=comment)
    pane.query = "none-of-these-made-up-options-zzqx"
    assert any("No matching options" in line for line in pane.shown())
    answer(ctx, item, "2")
    assert pane.keys == [] and records(ctx) == []                    # no key, and nothing reached the terminal
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("undelivered", "typed_into")
    assert receipt(ctx)["text"] == "Not delivered: something is typed in the box; clear it at the terminal"
    assert state(ctx) == ("undelivered", None, "not_delivered")      # its tries ended with the first: none follows
    assert len([call for call, _ in pane.calls if call[2] == "display-message"]) == 1
    assert pane.query == "none-of-these-made-up-options-zzqx"        # and the filter is as it was


def test_a_filter_of_white_space_alone_gets_no_key(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.query = " "                                                 # every option still, and a line that shows none
    assert not any("type to filter" in line for line in pane.shown())
    assert sum(f". {one['title']}" in line for one in OPTIONS for line in pane.shown()) == 3
    answer(ctx, item, "2")
    stopped(ctx, pane, "typed_into")
    assert records(ctx) == []


def test_another_questions_box_that_takes_the_digit_gets_no_enter(tmp_path):
    ctx, pane, item = made(tmp_path)

    def swap(key):                                                   # between the look and the key: another box,
        if key == "2":                                               # with as many options, whose second row the
            pane.question = "Delete the old index as well?"          # digit then points at
    pane.on_key = swap
    answer(ctx, item, "2")
    assert pane.keys == ["2"] and pane.selected == 1                 # its pointer moved, and nothing was entered
    pane.keys = []
    stopped(ctx, pane, "digit_typed")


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
    stopped(ctx, pane, "digit_typed")
    assert "a digit may have been typed" in receipt(ctx)["text"]
    assert [(one["status"], one["reason"], one["digits"]) for one in records(ctx)[1:]] == [
        ("not_sent", "digit_typed", 1)]


def test_a_remote_digit_step_that_fails_or_times_out_says_that_a_digit_may_have_been_typed(tmp_path):
    ctx, pane, item = made(tmp_path, CLIO)
    pane.fail = {"digit"}
    answer(ctx, item, "2")
    stopped(ctx, pane, "wrong_row")                                  # the looks after it show the pointer elsewhere
    assert "a digit was typed" in receipt(ctx)["text"]
    real = pane.remote

    async def timed_out(argv, **more):
        if argv[10] == "digit":
            pane.calls.append((list(argv), more.get("stdin")))
            return RunResult(None, None, 0, "", True)
        return await real(argv, **more)
    ctx.run, pane.fail, pane.targets = timed_out, set(), []
    answer(ctx, get_item(ctx.db, ID), "2")
    stopped(ctx, pane, "wrong_row")
    pane.fail = {"look"}                                             # and where no look after it is got either
    real_look, state_ = pane.look, {"n": 0}

    def first_only():
        state_["n"] += 1
        if state_["n"] > 1:
            pane.fail.add("look")
        return real_look()
    pane.fail, pane.look = set(), first_only
    answer(ctx, get_item(ctx.db, ID), "2")
    stopped(ctx, pane, "digit_typed")
    assert "a digit may have been typed" in receipt(ctx)["text"]
    assert not any(argv[10] == "enter" for argv, _ in pane.calls)


# The box must be seen to be live, and the call to be pending still, before Enter.

@pytest.mark.parametrize("options,choice,keys", [
    (OPTIONS, "1", ["2", "1", "Enter"]),                             # the pointer stands on the first row already
    (OPTIONS, "2", ["2", "Enter"]), (OPTIONS[:2], "1", ["2", "1", "Enter"]),
])
def test_the_pointer_is_seen_to_move_before_enter_by_another_options_digit_where_it_stood_on_the_one_meant(
        tmp_path, options, choice, keys):
    ctx, pane, item = made(tmp_path, options=options)
    answer(ctx, item, choice)
    assert pane.keys == keys and receipt(ctx)["state"] == "recorded"
    assert records(ctx)[-1]["digits"] == len(keys) - 1


def test_the_last_option_under_the_pointer_is_proved_by_the_one_before_it(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.selected = 2
    answer(ctx, item, "3")
    assert pane.keys == ["2", "3", "Enter"] and receipt(ctx)["state"] == "recorded"


def test_a_stop_after_the_proving_digit_says_where_it_left_the_pointer(tmp_path):
    # The other option's digit moved the pointer; the option's own then did not. A bare Enter at the terminal would
    # now take the neighbour, so the receipt names it, and no third digit is sent to put the pointer back.
    ctx, pane, item = made(tmp_path)
    real = pane.press

    def second_dropped(key):
        if key == "1":
            pane.keys.append(key)
        else:
            real(key)
    pane.press = second_dropped
    answer(ctx, item, "1")
    assert pane.keys == ["2", "1"] and pane.selected == 1
    text = "Answered 1, not delivered yet: a digit was typed; the pointer was last seen on option 2; trying again"
    assert (receipt(ctx)["code"], receipt(ctx)["text"]) == ("moved", text)
    assert state(ctx) == ("delivering", None, None)                  # kept, and tried again (C8.21)
    assert [(one["status"], one["reason"], one.get("pointer"), one.get("digits")) for one in records(ctx)[1:]] == [
        ("not_sent", "moved", 2, 2)]
    # And the same where the looks after the second digit fail: option 2 is where it was last seen.
    pane.press, pane.selected, pane.keys = real, 0, []

    def looks_fail(key):
        if key == "1":
            pane.fail.add("look")
    pane.on_key = looks_fail
    answer(ctx, get_item(ctx.db, ID), "1")
    assert pane.keys == ["2", "1"] and receipt(ctx)["text"] == text


def test_a_stop_that_left_the_pointer_where_it_stood_or_on_the_option_meant_names_no_other_option(tmp_path):
    ctx, pane, item = made(tmp_path)
    real = pane.press
    pane.press = lambda key: pane.keys.append(key)                   # a digit that never lands: the pointer is as it was
    answer(ctx, item, "2")
    pane.press, pane.keys = real, []
    stopped(ctx, pane, "wrong_row")
    pane.on_key = lambda key: write_file(tmp_path / "pi", SID, raw=b"not a session file\n")
    answer(ctx, get_item(ctx.db, ID), "1")                           # proved by 2, back on 1, then the record fails
    assert pane.keys == ["2", "1"] and pane.selected == 0
    pane.keys = []
    stopped(ctx, pane, "digit_typed")


def test_a_dead_frame_whose_pointer_never_moves_gets_no_enter(tmp_path):
    # A Pi killed inside its box and started again leaves the frame on the screen and the call in the record; the
    # keys then go to whatever runs in the pane now.
    ctx, pane, item = made(tmp_path)
    real = pane.press
    pane.press = lambda key: pane.keys.append(key)                   # nothing in the frame answers a key
    answer(ctx, item, "1")                                           # the frame shows the pointer on the first row
    assert pane.keys == ["2"]                                        # the proof fails at its first digit
    pane.keys, pane.press = [], real
    stopped(ctx, pane, "wrong_row")


def test_an_identical_next_box_is_told_from_this_calls_by_the_record_before_enter(tmp_path):
    ctx, pane, item = made(tmp_path)

    def next_box(key):                                               # John answers at the terminal, and the session
        if key == "2" and len(pane.entries) == 2:                    # asks the same question again at once
            pane.entries += [chosen("call_1", "SQLite"),
                             assistant(ask("call_2", question=QUESTION, options=OPTIONS))]
            pane.save()
    pane.on_key = next_box
    answer(ctx, item, "2")
    assert pane.keys == ["2"]                                        # the screen is the same box to the eye: no Enter
    pane.keys = []
    stopped(ctx, pane, "digit_typed")
    assert len(pane.entries) == 4                                    # and the second call is still John's to answer


def test_a_record_that_cannot_be_read_before_enter_sends_no_enter(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.on_key = lambda key: write_file(tmp_path / "pi", SID, raw=b"not a session file\n")
    answer(ctx, item, "2")
    assert pane.keys == ["2"]
    pane.keys = []
    stopped(ctx, pane, "digit_typed")


def test_a_look_that_names_no_pane_is_no_look_and_a_later_look_of_another_pane_is_none(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.pane = "7"
    answer(ctx, item, "2")
    stopped(ctx, pane, "no_terminal")
    pane.pane, pane.targets = PANE, []

    def moved(key):                                                  # the answer is from another pane than was asked
        pane.pane = "%8"
    pane.on_key = moved
    answer(ctx, get_item(ctx.db, ID), "2")
    assert pane.keys == ["2"]
    pane.keys = []
    stopped(ctx, pane, "digit_typed")


def test_an_answer_settled_between_the_look_and_the_first_key_is_not_typed(tmp_path):
    ctx, pane, item = made(tmp_path)
    real = pane.look

    def settled_meanwhile():                                         # the tick settles it as Not sent, 180 s on
        from agent_inbox.lifecycle import reopen
        from agent_inbox.store import put_item
        put_item(ctx.db, reopen(get_item(ctx.db, ID)), ctx.clock.now(), ctx.tag_key)
        return real()
    pane.look = settled_meanwhile
    ctx.answer_id = str(uuid.uuid4())
    given = {"answer_id": ctx.answer_id, "device_id": ctx.device, "choice": "2", "given_at": ts(ctx.clock.now())}
    from agent_inbox.store import put_item
    sending = {**item, "state": "sending", "stream": None, "answer": {
        "answer_id": ctx.answer_id, "by": "app", "device_id": ctx.device, "via": None, "path": "screen",
        "choice": "2", "condition": None, "text": None, "given_at": given["given_at"], "hold_id": None,
        "due_at": None, "receipt": None, "decision": None}}
    put_item(ctx.db, sending, ctx.clock.now(), ctx.tag_key)
    run(native.send_native_answer(ctx, sending, given))
    assert pane.keys == [] and records(ctx) == [] and state(ctx) == ("open", "blocking", None)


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
    assert receipt(ctx)["state"] == "uncertain" and len(reads) == 2 + 4     # before the keys, before Enter, and after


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
    # dropped untyped, and kept as his answer until the breaker is cleared (C8.21; J90)
    assert pane.calls == [] and state(ctx) == kept_as(receipt(ctx), "breaker_tripped")


def test_the_device_rate_bounds_it_as_every_typed_answer(tmp_path):
    ctx, pane, item = made(tmp_path)
    codes = []
    for _ in range(limits.TYPED_BURST + 3):                          # the device's burst and three more (CC-146)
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
    assert receipt(ctx)["state"] == "recorded" and pane.keys == ["2", "1", "Enter"]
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
                    'printf "0 0 %%12\\n\\342\\206\\222 1. A \\"b\\" c\\\\d\\n";; esac\n')
    fake.chmod(0o755)
    for name in ("", "-t x", "a b", "x;touch pwned", "$(touch pwned)", "a:b", ".x", "x" * 129, "caf\u00e9", "a/b"):
        assert step("look", name, "-") == {"state": "refused"}, name
    for words in (("digit", "agentdeck_x_1", "%1", "0"), ("digit", "agentdeck_x_1", "%1", "12"),
                  ("digit", "agentdeck_x_1", "%1"), ("digit", "agentdeck_x_1", "%1", "Escape"),
                  ("escape", "agentdeck_x_1", "%1"), ("look", "agentdeck_x_1", "-", "3"),
                  ("enter", "agentdeck_x_1", "%1", "Escape"), ("look", "agentdeck_x_1"), ("look",), (),
                  ("look", "agentdeck_x_1", "%"), ("look", "agentdeck_x_1", "%1;id"), ("look", "agentdeck_x_1", "1"),
                  ("look", "agentdeck_x_1", "%1 %2"), ("look", "agentdeck_x_1", "=other:"),
                  ("digit", "agentdeck_x_1", "-", "3"), ("enter", "agentdeck_x_1", "-"),
                  ("erase", "agentdeck_x_1", "-"), ("down", "agentdeck_x_1", "-"), ("up", "agentdeck_x_1", "-"),
                  ("down", "agentdeck_x_1", "%1", "3"), ("up", "agentdeck_x_1", "%1", "Up"),
                  ("left", "agentdeck_x_1", "%1"), ("Down", "agentdeck_x_1", "%1"), ("tab", "agentdeck_x_1", "%1")):
        assert step(*words) == {"state": "refused"}, words
    assert not (tmp_path / "pwned").exists() and not (tmp_path / "calls").exists()   # and tmux was given nothing
    seen = {"state": "seen", "screen": ["0 0 %12", '\u2192 1. A "b" c\\d', ""]}
    assert step("look", "agentdeck_x_1", "-") == seen and step("look", "agentdeck_x_1", "%12") == seen
    assert step("digit", "agentdeck_x_1", "%12", "3")["state"] == "seen"
    assert step("enter", "agentdeck_x_1", "%12") == {"state": "sent"}
    assert step("erase", "agentdeck_x_1", "%12")["state"] == "seen"
    assert step("down", "agentdeck_x_1", "%12") == seen and step("up", "agentdeck_x_1", "%12") == seen

    def look(target):
        flags = "#{pane_in_mode} #{pane_dead} #{pane_id} #{cursor_x}.#{cursor_y}"
        return f"-u display-message -p -t {target} {flags} ; capture-pane -p -t {target}"
    assert (tmp_path / "calls").read_text().splitlines() == [
        look("=agentdeck_x_1:"), look("%12"), "-u send-keys -l -t %12 -- 3", look("%12"),
        "-u send-keys -t %12 Enter", "-u send-keys -t %12 BSpace", look("%12"),
        "-u send-keys -t %12 Down", look("%12"), "-u send-keys -t %12 Up", look("%12")]
    fake.write_text("#!/bin/sh\nexit 1\n")
    assert step("look", "agentdeck_x_1", "-") == {"state": "failed"}
    assert step("enter", "agentdeck_x_1", "%12") == {"state": "failed"}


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
    pane.targets = []
    run(cut(lambda argv: argv[2] == "display-message"))              # at the first look: nothing was typed
    stuck = get_item(ctx.db, ID)
    assert stuck["state"] == "sending" and not native._SENDING
    assert settle_cut_off(ctx, stuck, ctx.clock.now()) == "retrying"     # nothing was typed: kept for another try
    assert state(ctx) == kept_as(receipt(ctx), "unbegun") and pane.keys == []
    pane.targets = []
    given_back(ctx, get_item(ctx.db, ID))                            # answered anew, by John's own act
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
    assert state(ctx) == kept_as(receipt(ctx), "unbegun") and told == [ID]
    assert pane.keys == []


def test_a_start_settles_an_answer_that_a_stop_cut_off(tmp_path):
    from agent_inbox import server
    ctx, pane, item = made(tmp_path)
    cut_at_first_look(ctx, pane)
    server._settle_native_answers(ctx, ctx.clock.now())
    assert state(ctx) == kept_as(receipt(ctx), "unbegun") and pane.keys == []


def test_an_answer_that_its_executor_still_holds_is_left_to_it(tmp_path):
    ctx, pane, item = made(tmp_path)
    cut_at_first_look(ctx, pane)
    stuck = get_item(ctx.db, ID)
    native._SENDING[(ctx.device, ctx.answer_id)] = ctx.clock.monotonic()
    try:
        assert settle_cut_off(ctx, stuck, ctx.clock.now()) is None and state(ctx)[0] == "sending"
        ctx.clock.advance(native.SENDING_BOUND_S + 1)                # but not for ever
        assert settle_cut_off(ctx, stuck, ctx.clock.now()) == "retrying"
    finally:
        native._SENDING.clear()
