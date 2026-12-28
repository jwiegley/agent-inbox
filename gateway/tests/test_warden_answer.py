"""John's answer to a call that pi-warden held in its steer mode (John's word of 2026-12-04): one message into the
session's chat by the direct route, Approve's fixed text, Decline's or his own words, sent only while the session's
record, read afresh under the session's lock, still shows the hold that the item shows; confirmed by the record
showing that message after the hold; and no key to any dialog, since none is open. The session's file is a real
file of the test's, begun as the captured record of `fixtures/warden_steer_hold.json`; agent-deck is scripted, and
writes the user's message to the file as Pi does."""
import asyncio
import dataclasses
import json

import pytest

from agent_inbox import settings
from agent_inbox.api.app import build_app
from agent_inbox.clock import ts
from agent_inbox.engine import Engine
from agent_inbox.executors import conductor, goalresume, native, ownsubmit, wardensteer
from agent_inbox.executors.conductor import send_argv
from agent_inbox.executors.native import REMOTE_STEP, look_argv, target_of
from agent_inbox.readers import pinative
from agent_inbox.readers.pinative import PiNative
from agent_inbox.readers.run import RunResult, TextResult
from agent_inbox.readers.wardenheld import HOLD_CALL, SEND_OP
from agent_inbox.shape.piask import native_id
from agent_inbox.shape.wardenhold import is_hold
from agent_inbox.store import get_item
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, client_for, enrol, kept_as, make_ctx, run, settled, signed
from tests.pipanes import PiEditor
from tests.test_goal_state import GOAL
from tests.test_native_answer import PANE, Catalog, answer, answered, receipt, records
from tests.test_own_way import AT_REST, IDLE_SCREEN, UNVERIFIED
from tests.test_piasks import PI, SID, WORK
from tests.test_pinative import ask as ask_user
from tests.test_pinative import assistant, entry
from tests.test_pinative import write as write_file
from tests.test_redelivery import turn
from tests.test_warden_item import APPROVE, DECLINE
from tests.test_warden_reading import CALL, HELD, call, calls, held, release, says

ID = native_id(SID, HOLD_CALL + CALL)
TICKETED = [*HELD, entry({"role": "user", "content": [{"type": "text", "text": "try again"}]}),
            calls(call("c8", name="bg_run", command="git push")),
            held("c8", toolName="bg_run", why=release("0a1b2c")), says()]
NAME = PI.tmux_session
CLIO = dataclasses.replace(PI, host="clio", remote="clio")


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)
    monkeypatch.setattr(native, "CONFIRM_READS_MOST", 3)
    monkeypatch.setattr(conductor, "OWN_CONFIRM_EVERY_S", 0)
    monkeypatch.setattr(conductor, "OWN_IDLE_EVERY_S", 0)
    monkeypatch.setattr(conductor, "OWN_CONFIRM_READS_MOST", 3)


def typed(text):
    """The user's message as Pi writes one that was typed into its composer."""
    return entry({"role": "user", "content": [{"type": "text", "text": text}], "timestamp": 1796419011946})


class Held:
    """A Pi session at its prompt after a held call: its file, its pane at rest, and agent-deck's send to it,
    which writes the message that it was given to the file as the user's, as Pi does, and answers as agent-deck
    1.16.40 answers a send to a Pi session. `calls` are every command's argv with what was given on its standard
    input; `sent` what agent-deck was given to type."""

    def __init__(self, root, entries=HELD, *, far=False):
        self.root, self.entries, self.far = root, json.loads(json.dumps(list(entries))), far  # its own copy
        self.calls, self.sent, self.keys = [], [], []
        self.screen, self.reply, self.fail = list(AT_REST), dict(UNVERIFIED), set()
        self.on_send = lambda text: self.entries.append(typed(text))  # what the session's file gains by a send
        self.on_read = None  # called before each read of the record
        self.save()

    def save(self):
        write_file(self.root, SID, entries=self.entries)

    def look(self):
        return [f"0 0 {PANE}", *self.screen]

    async def local(self, argv, *, timeout, env=None, quiet=False):
        self.calls.append((list(argv), None))
        assert argv[:3] == ["tmux", "-u", "display-message"], argv   # a look, and never a key
        assert argv in (look_argv(target_of(NAME)), look_argv(PANE))
        return TextResult(0, "\n".join(self.look()) + "\n", False)

    async def run(self, argv, *, stdin=None, timeout, env=None, max_stdout=None):
        self.calls.append((list(argv), stdin))
        if argv[0] == pinative.SSH:
            assert self.far and argv[6:10] == ["builder@clio", "sh", "-s", "--"]
            if stdin == pinative.REMOTE_SCRIPT:
                if self.on_read is not None:
                    self.on_read()
                if "record" in self.fail:
                    return RunResult(255, None, 0, "", False)
                raw = [json.dumps(one) for one in self.entries]
                return answered({SID: {"file": ["f.jsonl", ""], "state": "read", "size": 100, "head": [raw[0], ""],
                                       "tail": [*raw[1:], ""]}})
            assert stdin == REMOTE_STEP and argv[10] == "look", argv  # a look, and never a key
            return answered({"state": "seen", "screen": [*self.look(), ""]})
        words = [word for word in argv[1:] if not word.startswith("-")]
        assert words[-3:-1] == ["session", "send"] and words[-1] == SID, argv
        assert (words[:2] == ["remote", "clio"]) is self.far
        if "send" in self.fail:
            return RunResult(1, {"success": False, "error": "input prompt unavailable; no keys typed",
                                 "delivery": "composer_blocked"}, 1, "", False)
        self.sent.append(stdin)
        self.on_send(stdin)
        self.save()
        return RunResult(0, self.reply, 1, "", False)


def made(tmp_path, *, far=False, session=None, entries=HELD):
    """A context whose engine has made the item of the session's hold, read by the real reader from the
    session's file: `(ctx, deck, item)`. `ctx.device` is an enrolled device."""
    ctx = make_ctx(tmp_path / "state")
    deck = Held(tmp_path / "pi", entries, far=far)
    session = session or (CLIO if far else PI)
    ctx.catalog = Catalog(session)
    ctx.run_text, ctx.run = deck.local, deck.run
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    run(ctx.pinative.refresh_remotes() if far else ctx.pinative.refresh_local())
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    deck.calls.clear()                                               # the reader's own read is not the answer's
    return ctx, deck, get_item(ctx.db, ID)


def state(ctx, item_id=ID):
    item = get_item(ctx.db, item_id)
    return item["state"], item["stream"], (item["reason"] or {}).get("code")


def stopped(ctx, deck, why):
    assert deck.sent == [] and deck.keys == []
    # Kept as John's answer and tried again by the gateway: never back in its run to be answered again (C8.21)
    assert state(ctx) == kept_as(receipt(ctx), why)


def sends(ctx):
    return [dict(row) for row in ctx.db.execute("SELECT * FROM conductor_sends ORDER BY created_at")]


def reply(ctx, item, text):
    """John's own words given as the item's Reply through the signed API: `(status, body)`, its outcome waited
    for."""
    import uuid
    from agent_inbox.clock import ts
    ctx.answer_id = str(uuid.uuid4())
    body = {"message_id": ctx.answer_id, "text": text, "display_digest": item["display_digest"], "hold_ms": 0,
            "given_at": ts(ctx.clock.now())}

    async def go():
        async with client_for(build_app(ctx)) as client:
            got = await signed(client, "POST", f"/v1/items/{item['id']}/reply", body=json.dumps(body).encode(),
                               keyid=ctx.device + ".sig", scalar=1, created=int(ctx.clock.now()))
            said = await got.json()
            if got.status == 202:
                await settled(ctx, ctx.device, ctx.answer_id)
            return got.status, said
    return run(go())


# The whole path.

def test_approve_sends_its_one_fixed_message_and_the_record_confirms_it(tmp_path):
    ctx, deck, item = made(tmp_path)
    assert is_hold(item) and item["marks"]["needs_pane"] is None and all(one["enabled"] for one in item["options"])
    status, body = answer(ctx, item, "1")
    assert status == 202 and body["receipt"]["state"] in ("held", "sending", "recorded")
    assert deck.sent == [APPROVE]
    (argv, stdin), = [(argv, stdin) for argv, stdin in deck.calls if "send" in argv]
    assert argv == send_argv(ctx.cfg, PI, guarded=False) and stdin == APPROVE
    assert not any("send-keys" in argv for argv, _ in deck.calls)    # no key to any dialog: none is open
    assert receipt(ctx) | {"at": None} == {"state": "recorded", "code": None, "text": "\u2713 Recorded", "at": None}
    stored = get_item(ctx.db, ID)
    assert state(ctx) == ("answered", None, "answered") and stored["reason"]["text"].startswith("Answered 1 ")
    assert [(one["status"], one.get("reason"), one.get("digits")) for one in records(ctx)] == [
        ("calling", None, None), ("answered", None, 0)]
    (row,) = sends(ctx)
    assert (row["op"], row["item_id"], row["chat_id"], row["state"], row["prompt"]) == (
        SEND_OP, ID, f"chat:{SID}", "sent", APPROVE)
    audit = json.dumps(records(ctx)) + json.dumps([json.loads(one["body"]) for one in ctx.db.execute(
        "SELECT body FROM audit WHERE op = 'conductor-send'")])
    assert "approved" not in audit and "git clean" not in audit and "Shall I" not in audit


def test_approve_of_several_held_calls_sends_its_fixed_message_and_no_word_of_what_the_option_says_besides(tmp_path):
    both = [*HELD, typed("try again"), calls(call("c8"), call("c9", command="git clean -fdx")), held("c8"),
            held("c9"), says()]
    ctx, deck, _ = made(tmp_path, entries=both)
    item = get_item(ctx.db, native_id(SID, HOLD_CALL + "c8"))
    assert item["ask"] == "pi-warden held 2 calls"
    assert item["options"][0]["description"].startswith("pi-warden runs one call for each approval")
    status, _ = answer(ctx, item, "1")
    assert status == 202 and deck.sent == ["Yes, approved: go ahead and run the held calls exactly as they were."]
    assert receipt(ctx)["state"] == "recorded"


def test_approve_of_a_ticketed_hold_sends_confirm_and_its_code(tmp_path):
    """CC-274, John's J281: `Yes, approved ...` never released such a call."""
    ctx, deck, _ = made(tmp_path, entries=TICKETED)
    status, _ = answer(ctx, get_item(ctx.db, native_id(SID, HOLD_CALL + "c8")), "1")
    assert status == 202 and deck.sent == ["confirm 0a1b2c"] and receipt(ctx)["state"] == "recorded"


def test_decline_sends_its_one_fixed_message(tmp_path):
    ctx, deck, item = made(tmp_path)
    answer(ctx, item, "2")
    assert deck.sent == [DECLINE] and receipt(ctx)["state"] == "recorded"
    assert state(ctx) == ("answered", None, "answered")
    assert get_item(ctx.db, ID)["reason"]["text"].startswith("Answered 2 ")


def test_a_remote_sessions_hold_is_answered_through_its_own_host(tmp_path):
    ctx, deck, item = made(tmp_path, far=True)
    answer(ctx, item, "1")
    assert deck.sent == [APPROVE] and receipt(ctx)["state"] == "recorded"
    (argv,) = [argv for argv, _ in deck.calls if "send" in argv]
    assert argv[1:3] == ["remote", "clio"] and argv == send_argv(ctx.cfg, CLIO, guarded=False)
    assert all(stdin in (pinative.REMOTE_SCRIPT, REMOTE_STEP) for argv, stdin in deck.calls if argv[0] == pinative.SSH)


def test_a_positron_sessions_hold_is_answered_from_the_stored_item(tmp_path):
    ctx, deck, item = made(tmp_path, session=WORK)
    assert item["positron"] is True
    answer(ctx, item, "2")
    assert deck.sent == [DECLINE] and receipt(ctx)["state"] == "recorded"


def test_his_own_words_are_sent_as_the_message_in_place_of_a_fixed_one(tmp_path):
    ctx, deck, item = made(tmp_path)
    status, _ = reply(ctx, item, "Yes, but only in the build directory.")
    assert status == 202 and deck.sent == ["Yes, but only in the build directory."]
    assert receipt(ctx)["state"] == "recorded"
    assert state(ctx) == ("answered", None, "answered_text")
    assert get_item(ctx.db, ID)["reason"]["text"] == "Answered (text)"


@pytest.mark.parametrize("words", ["!rm -rf build", "/warden off", "  /compact", " !ls"])
def test_words_that_pis_composer_would_run_as_a_command_are_refused_when_they_are_written(tmp_path, words):
    # The coordinator's ruling of 2026-12-04, from the browser cases: taken and then found undeliverable, such a
    # Reply left him a notice whose Try again could never succeed. Refused at the write, his text stays in the sheet
    ctx, deck, item = made(tmp_path)
    before = state(ctx)
    status, body = reply(ctx, item, words)
    assert status == 422 and body["error"]["code"] == "command_reply"
    assert body["error"]["reason"] == ("A reply that begins with / or ! would run as a command in Pi. "
                                        "Reword it, or answer at the terminal.")
    assert deck.calls == [] and deck.sent == [] and records(ctx) == []
    assert state(ctx) == before and get_item(ctx.db, ID)["answer"] is None   # nothing held, nothing kept: open still
    assert ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0
    status, _ = reply(ctx, item, "Leave it; " + words.strip()[1:])   # reworded, the same sheet's Reply goes through
    assert status == 202 and len(deck.sent) == 1


def test_the_typed_row_of_a_sessions_own_question_takes_such_words_as_before(tmp_path):
    # Only a hold's Reply goes into Pi's composer. A box's typed row takes a path as the answer that it is
    from tests import test_typed_answer as boxes
    ctx, pane = boxes.made(tmp_path)
    status, _ = boxes.reply(ctx, "/srv/made-up/build")
    assert status == 202 and ("type", "/srv/made-up/build") in pane.keys


@pytest.mark.parametrize("words", ["!rm -rf build", "/warden off", "  /compact", " !ls"])
def test_the_executor_types_no_such_words_whatever_let_them_through(tmp_path, words):
    ctx, deck, item = made(tmp_path)
    assert wardensteer._message(item, {"choice": "3", "text": words}) is None
    assert wardensteer._message(item, {"choice": "3", "text": "Leave it."}) == "Leave it."


# The checks under the lock: each ends the answer with nothing sent.

def test_a_hold_that_the_user_answered_at_the_terminal_meanwhile_takes_no_message(tmp_path):
    ctx, deck, item = made(tmp_path)
    deck.entries.append(typed("no, leave it"))
    deck.save()
    answer(ctx, item, "1")
    assert deck.sent == [] and receipt(ctx)["state"] == "refused" and receipt(ctx)["code"] == "changed"
    assert state(ctx) == ("resolved_elsewhere", None, "answered_in_pane")
    assert records(ctx) == [] and sends(ctx)[0]["state"] == "refused"


def test_a_session_that_went_on_to_another_hold_takes_no_answer_to_the_first(tmp_path):
    ctx, deck, item = made(tmp_path)
    deck.entries += [typed("try again"), calls(call("c9")), held("c9"), says()]
    deck.save()
    answer(ctx, item, "1")
    assert deck.sent == [] and receipt(ctx)["code"] == "changed"
    assert state(ctx) == ("resolved_elsewhere", None, "answered_in_pane")


def test_a_question_of_the_sessions_own_that_opened_meanwhile_takes_no_message(tmp_path):
    ctx, deck, item = made(tmp_path)
    deck.entries += [typed("ask me"), assistant(ask_user())]
    deck.save()
    answer(ctx, item, "1")
    assert deck.sent == [] and state(ctx) == ("resolved_elsewhere", None, "answered_in_pane")


def test_a_record_that_cannot_be_read_sends_nothing(tmp_path):
    ctx, deck, item = made(tmp_path)
    (tmp_path / "pi" / SID / next(iter(p.name for p in (tmp_path / "pi" / SID).iterdir()))).write_bytes(b"{no\n")
    answer(ctx, item, "1")
    stopped(ctx, deck, "no_record")
    assert records(ctx) == []


def test_a_hold_that_is_not_the_question_the_item_shows_takes_no_message(tmp_path):
    ctx, deck, item = made(tmp_path)
    shown = dict(item)
    for changed in ({"command": {**item["command"], "text": "git clean -fdx"}}, {"ask": "pi-warden held a write call"},
                    {"context": "Why pi-warden held it: nothing much"},
                    {"options": [{**item["options"][0], "description": "Sends: yes"}, item["options"][1]]},
                    {"options": [{**item["options"][0], "label": "Allow"}, item["options"][1]]}):
        assert wardensteer._shown(ctx, {**shown, **changed}, PI, ctx.pinative.readings()[SID][0].asked) is False
    assert wardensteer._shown(ctx, shown, PI, ctx.pinative.readings()[SID][0].asked) is True
    deck.entries[5]["message"]["content"][0]["arguments"]["command"] = "git clean -fdx"   # the same call id, another
    deck.save()                                                                           # command than he read
    answer(ctx, item, "1")
    stopped(ctx, deck, "changed")
    assert records(ctx) == []


def test_an_options_message_is_the_shapers_own_fixed_text_or_nothing(tmp_path):
    ctx, deck, item = made(tmp_path)
    asked = ctx.pinative.readings()[SID][0]
    said = {"choice": "1", "text": None}
    assert wardensteer._stands(ctx, item, PI, asked, said, APPROVE) is None
    assert wardensteer._stands(ctx, item, PI, asked, said, DECLINE) == "changed"
    assert wardensteer._stands(ctx, item, PI, asked, said, "yes; rm -rf /") == "changed"
    assert wardensteer._stands(ctx, item, PI, asked, {"choice": "3", "text": "As you like."}, "As you like.") is None
    assert wardensteer._message(item, {"choice": "1"}) == APPROVE
    assert wardensteer._message(item, {"choice": "2"}) == DECLINE
    for choice in ("3", "0", "", None, "one"):
        assert wardensteer._message(item, {"choice": choice}) is None
    bare = {**item, "options": [{**one, "description": None} for one in item["options"]]}
    assert wardensteer._message(bare, {"choice": "1"}) is None


def test_a_choice_that_is_no_option_of_the_items_is_refused_before_any_send(tmp_path):
    ctx, deck, item = made(tmp_path)
    status, body = answer(ctx, item, "3")
    assert status != 202 and deck.calls == [] and state(ctx) == ("open", "blocking", None)


def test_an_answer_that_something_else_settled_while_it_waited_types_nothing(tmp_path):
    ctx, deck, item = made(tmp_path)
    seen = []

    def settle():
        if not seen:
            seen.append(True)
            native._write(ctx, ID, {"device_id": ctx.device, "answer_id": ctx.answer_id}, native._UNCERTAIN,
                          ctx.clock.now())
    original = wardensteer.read_now

    async def read(*args):
        settle()
        return await original(*args)
    wardensteer.read_now = read
    try:
        answer(ctx, item, "1")
    finally:
        wardensteer.read_now = original
    assert deck.sent == [] and receipt(ctx)["state"] == "uncertain" and records(ctx) == []


# The direct route's own guards, and what the record then says.

def test_an_answer_goes_while_the_last_hooks_of_the_turn_run(tmp_path):
    """pi-warden's judge, say, all of whose time the editor says that Pi works, and maybe the listing: Pi takes words
    then, and the record, read under the lock, says that the turn is over."""
    for seen_by, status in (("listing", "running"), ("editor", "waiting")):
        ctx, deck, item = made(tmp_path / seen_by, session=dataclasses.replace(PI, status=status))
        if seen_by == "editor":
            ctx.run_text = PiEditor(PANE, working=True).local
        answer(ctx, item, "1")
        assert deck.sent == [APPROVE] and receipt(ctx)["state"] == "recorded"


@pytest.mark.parametrize("status", ["running", "waiting"])
def test_an_answer_waits_for_the_end_of_a_turn_that_began_by_itself_and_goes_once(tmp_path, status):
    """CC-274: the hold stands, and pi-warden does not count the first message typed into such a turn."""
    before = json.loads(json.dumps(HELD).replace("2026-12-04T21", "2026-11-04T21"))  # older than this gateway's clock
    ctx, deck, item = made(tmp_path, session=dataclasses.replace(PI, status=status), entries=before)
    deck.entries.append({"type": "custom_message", "customType": "pi-goal-event", "id": "ev000001", "content": "Go on.",
                         "timestamp": deck.entries[-1]["timestamp"], "details": {"goalId": GOAL, "status": "active"}})
    deck.save()
    answer(ctx, item, "1")
    stopped(ctx, deck, "working")
    turn(ctx, 5)
    stopped(ctx, deck, "working")                                    # the turn runs still
    deck.entries.append(says("Nothing new to report.", at="2026-11-04T21:20:00.000Z"))
    deck.save()
    turn(ctx, 15)
    assert deck.sent == [APPROVE] and state(ctx) == ("answered", None, "answered")
    turn(ctx, 60)
    assert deck.sent == [APPROVE]


@pytest.mark.parametrize("ahead", [0.5, -0.5])
def test_an_answer_with_a_code_waits_two_seconds_after_the_turns_end(tmp_path, ahead):
    """CC-274: a goal's checkpoint comes within half a second, and the code typed into its turn would not count."""
    ctx, deck, _ = made(tmp_path, entries=TICKETED)
    item_id = native_id(SID, HOLD_CALL + "c8")
    deck.entries[-1]["timestamp"] = ts(ctx.clock.now() - ahead)
    deck.save()
    answer(ctx, get_item(ctx.db, item_id), "1")
    assert deck.sent == [] and state(ctx, item_id) == kept_as(receipt(ctx), "working")
    turn(ctx, 5)
    assert deck.sent == ["confirm 0a1b2c"] and state(ctx, item_id)[0] == "answered"


def by_itself(tmp_path, monkeypatch, *, looks, ends_at):
    """A ticketed hold on another host that Auto-approve takes under both boxes as it is first seen, its turn just over
    by its record until the read `ends_at` after, of at most `looks` looks: `(ctx, deck)`."""
    monkeypatch.setattr(ownsubmit, "LOOK_S", 0.01)
    monkeypatch.setattr(ownsubmit, "HOLD_WAIT_S", 0.01 * looks + 0.001)
    ctx, deck, _ = made(tmp_path, far=True)
    settings.set_auto_approve(ctx.db, True, "7c1e2b9a40d3", ctx.clock.now())
    settings.set_auto_approve_protected(ctx.db, True, "7c1e2b9a40d3", ctx.clock.now())
    deck.entries = json.loads(json.dumps(TICKETED))
    deck.entries[-1]["timestamp"] = ts(ctx.clock.now() - 0.5)
    reads = []

    def read():
        reads.append(1)
        if ends_at < 1000 and len(reads) <= ends_at:
            ctx.clock.t += 100                                       # past the bound of an answer cut off, in all
            deck.entries[len(TICKETED) - 1]["timestamp"] = ts(ctx.clock.now() - 0.5)
        if len(reads) > ends_at:
            deck.entries[len(TICKETED) - 1]["timestamp"] = ts(ctx.clock.now() - 5)

    async def go():
        await ctx.pinative.refresh_remotes()
        deck.on_read = read
        await ctx.engine.tick()
        assert get_item(ctx.db, native_id(SID, HOLD_CALL + "c8"))["state"] == "sending"
        await asyncio.gather(*ctx.ha_tasks.values())
    run(go())
    return ctx, deck


def test_auto_approves_one_try_at_a_hold_waits_for_the_sessions_prompt(tmp_path, monkeypatch):
    """CC-279: a hold is seen as its turn ends, and the code would not count within SETTLE_S, nor in a turn that a goal's
    checkpoint began: the one try was spent there, and the hold was his."""
    ctx, deck = by_itself(tmp_path, monkeypatch, looks=20, ends_at=3)
    assert deck.sent == ["confirm 0a1b2c"]
    assert ctx.clock.now() - CTX_NOW >= 300 > native.SENDING_BOUND_S
    assert state(ctx, native_id(SID, HOLD_CALL + "c8"))[0] == "answered"


def test_auto_approve_leaves_a_hold_to_him_whose_session_does_not_come_to_rest(tmp_path, monkeypatch):
    ctx, deck = by_itself(tmp_path, monkeypatch, looks=3, ends_at=1000)
    item = get_item(ctx.db, native_id(SID, HOLD_CALL + "c8"))
    assert deck.sent == [] and (item["state"], item["answer"]["receipt"]["state"]) == ("open", "refused")


def test_an_idle_dialog_that_stands_in_the_pane_takes_no_message(tmp_path):
    ctx, deck, item = made(tmp_path)
    deck.screen = list(IDLE_SCREEN)
    answer(ctx, item, "1")
    stopped(ctx, deck, "menu")


def test_a_send_that_agent_deck_refuses_before_it_types_is_not_sent(tmp_path):
    ctx, deck, item = made(tmp_path)
    deck.fail.add("send")
    answer(ctx, item, "1")
    assert deck.sent == []
    assert state(ctx) == kept_as(receipt(ctx), "working")


def test_a_message_that_the_record_does_not_show_is_uncertain_and_never_sent_again(tmp_path):
    ctx, deck, item = made(tmp_path)
    deck.on_send = lambda text: None                                 # typed, by agent-deck's word, and not in the file
    answer(ctx, item, "1")
    assert deck.sent == [APPROVE]
    assert (receipt(ctx)["state"], receipt(ctx)["text"]) == ("uncertain", "Uncertain: check the session")
    assert state(ctx) == ("uncertain", "blocking", "uncertain")   # his to look at, as any uncertain answer is
    assert [(one["status"], one.get("digits")) for one in records(ctx)] == [("calling", None), ("uncertain", 0)]


def test_another_message_than_the_one_sent_after_the_hold_is_no_confirmation(tmp_path):
    ctx, deck, item = made(tmp_path)
    deck.reply = {**UNVERIFIED, "submitted": True, "delivery": "delivered"}   # agent-deck says that it was taken
    deck.on_send = lambda text: deck.entries.append(typed("half a draft " + text))
    answer(ctx, item, "1")
    assert deck.sent == [APPROVE] and receipt(ctx)["state"] == "uncertain"
    assert state(ctx) == ("uncertain", "blocking", "uncertain")   # his to look at, as any uncertain answer is


def test_an_answer_is_known_by_a_newer_message_of_the_users_whatever_came_between():
    """CC-274: a turn that began by itself may run between the question and the answer."""
    def told(*entries):
        return [json.dumps(one) for one in entries]
    before = {**typed("Go on."), "id": "u0000001"}
    record = [HELD[0], before, *(one for one in HELD[1:] if (one.get("message") or {}).get("role") != "user")]
    assert goalresume.taken(told(*record), "u0000001", APPROVE) is None
    for between in ([], [says("The mail is read.")], [{"type": "custom", "data": 1}], [typed("and this")]):
        assert goalresume.taken(told(*record, *between, typed(APPROVE)), "u0000001", APPROVE) is True
    assert goalresume.taken([*told(*record), b"{not json", *told(typed(APPROVE + " please"))], "u0000001", APPROVE) is True
    assert goalresume.taken(told(*record, typed("and this")), "u0000001", APPROVE) is False  # another took its place
    assert goalresume.taken(told({**typed(APPROVE), "id": "u0000001"}), "u0000001", APPROVE) is None  # an old one
    assert goalresume.taken(told(typed("and this")), "u0000001", APPROVE) is None  # which may be older than the send


def test_a_message_of_johns_is_not_refused_as_a_menu_while_a_hold_stands_and_is_while_a_box_does(tmp_path):
    ctx, deck, item = made(tmp_path)
    got = run(conductor.send(ctx, PI, "Leave it; do this instead.", chat_id=f"chat:{SID}", op="message"))
    assert got["state"] == "sent" and deck.sent == ["Leave it; do this instead."]
    ctx, deck, item = made(tmp_path / "box", entries=[*HELD, typed("ask me"), assistant(ask_user())])
    assert item is None                                              # the box's own item, not a hold's
    got = run(conductor.send(ctx, PI, "Leave it.", chat_id=f"chat:{SID}", op="message"))
    assert (got["state"], got["code"]) == ("refused", "menu") and deck.sent == []


@pytest.mark.parametrize("late_s, state_", [(16, "recorded"), (40, "recorded"), (90, "uncertain")])
def test_an_answer_that_pi_takes_only_after_the_turns_last_hooks_is_looked_for_a_minute(
        tmp_path, monkeypatch, late_s, state_):
    """CC-235: it stands in Pi's queue while they run. The seconds are scaled to hundredths."""
    monkeypatch.setattr(native, "CONFIRM_S", 0.1)
    monkeypatch.setattr(native, "HOOKS_S", 0.6)
    monkeypatch.setattr(native, "CONFIRM_READS_MOST", 20)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0.005)
    ctx, deck, item = made(tmp_path)

    def lands(text):
        deck.entries.append(typed(text))
        deck.save()
    deck.on_send = lambda text: asyncio.get_running_loop().call_later(late_s / 100, lands, text)
    answer(ctx, item, "1")
    assert receipt(ctx)["state"] == state_ and len(deck.sent) == 1
