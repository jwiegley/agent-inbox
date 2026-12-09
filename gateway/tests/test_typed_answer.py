"""John's own words as the answer to a session's question, typed into its box by the gateway itself (the contracts'
C8.19): the Reply call's checks, the keys that reach the typed answer's row, the text typed as it was written and
seen there before Enter, its erasing where it is not, and the record's own word of it. The terminals are scripted,
drawn as the real ones are (`tests.claudeboxes`, `tests.piboxes`, held to real captures) and moved as the real ones
were seen to move; the records are real files of the test's."""
import dataclasses
import json
import uuid

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.engine import Engine
from agent_inbox.executors import native
from agent_inbox.executors.native import (REMOTE_STEP, REMOTE_TYPE, REMOTE_TYPE_END, key_argv, remote_step_argv,
                                          type_argv, wipe_argv)
from agent_inbox.readers import claudenative, pinative
from agent_inbox.readers.pinative import judge
from agent_inbox.readers.run import TextResult, run_json
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item, open_items
from agent_inbox.vocab import NATIVE_NOT_SENT, RECEIPTS, REFUSALS
from tests.claudeboxes import dialog, screen
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, client_for, enrol, kept_as, make_ctx, run, settled, signed
from tests.piboxes import editor
from tests.piboxes import screen as pi_screen
from tests.test_claude_answer import FAR_PATH, NAME, QUESTION, Dialog, Reader, said
from tests.test_claudenative import BASE, CLAUDE_ID, SID, lines
from tests.test_native_answer import PANE, Catalog, Pane, answer, answered, receipt
from tests.test_native_answer import Reader as PiReader
from tests.test_pinative import entry
from tests.test_pinative import lines as pi_lines
from tests.test_piasks import PI
from tests.test_piasks import SID as PI_SID

ID = native_id(SID, "toolu_q")
PI_ID = native_id(PI_SID, "call_1")
TEXT = "Teal, at 50% (see `x`); $HOME is no word of mine"
MISMATCH = RECEIPTS[("refused", "draft_mismatch")]


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)


def as_tmux_reads(argument):
    """A last argument as tmux reads one from its command line: one that ends in `;` ends the command there, the
    `;` lost, unless a backslash stands before it, which is then taken out."""
    if argument.endswith("\\;"):
        return argument[:-2] + ";"
    return argument[:-1] if argument.endswith(";") else argument


class Typing(Dialog):
    """`Dialog`, with the typed answer's row as the real one was seen to work: while the pointer is on it, every
    character typed is its text, a digit too, and Backspace takes the last one out; once the pointer has left the
    row and come back the cursor stands at the text's START, where Backspace takes nothing and new text goes in
    front; Enter there answers with the text. Anywhere else a typed digit chooses its option at once."""

    def __init__(self, root, **more):
        super().__init__(root, **more)
        self.typed, self.at_end, self.mangle = "", True, None

    def own(self):
        return len(self.question["options"]) + 1

    def shown(self):
        if not self.open or self.drawn is not None:
            return super().shown()
        return screen(dialog(self.question["question"], self.question["header"], self.options(),
                             pointer=self.pointer, typed=self.typed))

    def press(self, key):
        if key in ("Down", "Up") and self.pointer == self.own() and self.typed:
            self.at_end = False                                      # left: the cursor is at the start on return
        if key == "Enter" and self.open and self.pointer == self.own():
            self.keys.append(key)
            if not (self.on_key is not None and self.on_key(key)) and self.typed:
                self.entries.append(self.result(self.typed))
                self.save()
                self.open = False
            return
        if key == "BSpace":
            self.keys.append(key)
            if not (self.on_key is not None and self.on_key(key)) and self.pointer == self.own() and self.at_end:
                self.typed = self.typed[:-1]
            return
        super().press(key)

    def type(self, text):
        self.keys.append(("type", text))
        if self.on_key is not None and self.on_key(("type", text)):
            return
        if not self.open:
            return
        if self.pointer != self.own():                               # not the typed row: a digit answers at once
            for char in text:
                if char in "123456789" and int(char) <= len(self.question["options"]) and self.open:
                    self.choose(int(char))
            return
        text = text if self.mangle is None else self.mangle(text)
        self.typed = self.typed + text if self.at_end else text + self.typed

    async def local(self, argv, *, timeout, env=None, **more):
        if argv[2:4] == ["send-keys", "-l"]:
            self.calls.append((list(argv), None))
            assert argv[:6] == ["tmux", "-u", "send-keys", "-l", "-t", PANE] and argv[6] == "--" and len(argv) == 8
            assert argv == type_argv(PANE, as_tmux_reads(argv[7]))
            if "type" in self.fail:
                return TextResult(1, "", False)
            self.type(as_tmux_reads(argv[7]))
            return TextResult(0, "", False)
        if argv[2] == "send-keys" and argv[-1] == "BSpace" and len(argv) > 6:
            self.calls.append((list(argv), None))
            count = len(argv) - 5
            assert argv == wipe_argv(PANE, count)
            for _ in range(count):
                self.press("BSpace")
            return TextResult(0, "", False)
        return await super().local(argv, timeout=timeout, env=env, **more)

    async def remote(self, argv, *, stdin=None, timeout, env=None, max_stdout=None):
        words = argv[10:]
        if stdin is not None and stdin.startswith(REMOTE_TYPE):
            self.calls.append((list(argv), stdin))
            assert words == ["type", NAME, PANE] and argv == remote_step_argv("builder@clio", *words)
            assert stdin.endswith(REMOTE_TYPE_END)
            self.type(stdin[len(REMOTE_TYPE):-len(REMOTE_TYPE_END)])
            return answered({"state": "seen", "screen": [*self.look(), ""]})
        if stdin == REMOTE_STEP and words and words[0] == "wipe":
            self.calls.append((list(argv), stdin))
            for _ in range(int(words[3])):
                self.press("BSpace")
            return answered({"state": "seen", "screen": [*self.look(), ""]})
        return await super().remote(argv, stdin=stdin, timeout=timeout, env=env, max_stdout=max_stdout)


def made(tmp_path, *, far=False, **pane):
    ctx = make_ctx(tmp_path / "state")
    scripted = Typing(tmp_path / "claude", far=far, **pane)
    session = dataclasses.replace(BASE, id=SID, tool="claude", title="claude-work", group="Personal",
                                  status="waiting", tmux_session=NAME, claude_session_id=CLAUDE_ID,
                                  transcript_path=FAR_PATH if far else str(scripted.path),
                                  **({"host": "clio", "remote": "clio"} if far else {}))
    ctx.catalog, ctx.pinative = Catalog(session), Reader(tmp_path / "claude")
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.pinative.now = {SID: (claudenative.judge(lines(*scripted.entries), whole=True), CTX_NOW)}
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    return ctx, scripted


def reply(ctx, text, item_id=ID, *, hold_ms=0, settle=True, **over):
    """A Reply to the item through the signed call (C3.3): `(status, body)`, its outcome waited for after a 202."""
    item = get_item(ctx.db, item_id)
    ctx.answer_id = str(uuid.uuid4())
    body = {"message_id": ctx.answer_id, "text": text, "display_digest": item["display_digest"], "hold_ms": hold_ms,
            **over}

    async def go():
        async with client_for(build_app(ctx)) as client:
            got = await signed(client, "POST", f"/v1/items/{item_id}/reply", body=json.dumps(body).encode(),
                               keyid=ctx.device + ".sig", scalar=1, created=int(ctx.clock.now()))
            data = await got.json()
            if got.status == 202 and settle:
                await settled(ctx, ctx.device, ctx.answer_id)
            return got.status, data
    return run(go())


def state(ctx, item_id=ID):
    item = get_item(ctx.db, item_id)
    return item["state"], item["stream"], (item["reason"] or {}).get("code")


def not_sent(ctx, why):
    kept_as(receipt(ctx), why)  # kept for another try, or its tries ended: never to be answered again (C8.21)


def records(ctx, op="native-answer"):
    return [json.loads(row["body"]) for row in ctx.db.execute(
        "SELECT body FROM audit WHERE op = ? ORDER BY seq", (op,))]


def typed(pane):
    return [key[1] for key in pane.keys if isinstance(key, tuple)]


# A Claude session's dialog: the whole path.

def test_johns_words_are_typed_into_the_typed_answers_row_and_the_transcript_confirms_them(tmp_path):
    ctx, pane = made(tmp_path)
    item = get_item(ctx.db, ID)
    assert item["escapes"]["reply"] == {"enabled": True, "via": "native-text", "reason": None}
    status, body = reply(ctx, f"  {TEXT}  ")
    assert status == 202 and body["receipt"]["state"] == "held"
    # the pointer walked to the row after the last option, seen there; the text; Enter
    assert pane.keys == ["Down", "Down", "Down", ("type", TEXT), "Enter"] and not pane.open
    assert receipt(ctx)["state"] == "recorded"
    item = get_item(ctx.db, ID)
    assert (item["state"], item["stream"]) == ("answered", None)
    assert item["reason"]["code"] == "answered_text" and item["reason"]["text"] == "Answered (text)"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {QUESTION["question"]: TEXT}
    # the text went as one literal argument of a fixed tmux command, to the pane's own id
    assert [argv for argv, _ in pane.calls if "-l" in argv] == [
        ["tmux", "-u", "send-keys", "-l", "-t", PANE, "--", TEXT]]
    assert [(one["status"], one.get("typed"), one.get("erased")) for one in records(ctx)] == [
        ("calling", None, None), ("answered", len(TEXT), 0)]
    for kept in (records(ctx), records(ctx, "reply")):               # the audit never holds the text
        assert "Teal" not in json.dumps(kept) and kept


def test_a_pointer_already_on_the_typed_row_is_seen_to_move_away_and_back_before_anything_is_typed(tmp_path):
    ctx, pane = made(tmp_path)
    pane.pointer = 4
    assert reply(ctx, TEXT)[0] == 202
    assert pane.keys == ["Down", "Up", ("type", TEXT), "Enter"] and receipt(ctx)["state"] == "recorded"


def test_a_text_that_ends_in_a_semicolon_or_is_one_digit_is_typed_whole(tmp_path):
    for number, text in enumerate(("teal; or blue;", "back\\;", "2")):
        ctx, pane = made(tmp_path / str(number))
        assert reply(ctx, text)[0] == 202
        assert typed(pane) == [text] and receipt(ctx)["state"] == "recorded"
        assert pane.entries[-1]["toolUseResult"]["answers"] == {QUESTION["question"]: text}


def test_a_session_of_another_host_takes_the_text_on_standard_input_and_never_as_an_ssh_argument(tmp_path):
    ctx, pane = made(tmp_path, far=True)
    assert reply(ctx, TEXT)[0] == 202 and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {QUESTION["question"]: TEXT}
    assert all(argv[0] == pinative.SSH and not any("Teal" in word for word in argv) for argv, _ in pane.calls)
    assert [stdin for _, stdin in pane.calls if stdin not in (REMOTE_STEP, pinative.REMOTE_SCRIPT)] == [
        REMOTE_TYPE + TEXT + REMOTE_TYPE_END]


def test_it_is_typed_with_no_router_copy_approved_and_nothing_of_the_directors(tmp_path):
    ctx, pane = made(tmp_path)
    ctx.copy = None
    ctx.db.execute("DELETE FROM meta WHERE key LIKE 'router%'")
    assert reply(ctx, TEXT)[0] == 202 and receipt(ctx)["state"] == "recorded"
    assert not any("launcher" in " ".join(argv) for argv, _ in pane.calls)


# What stops it, with nothing typed.

def test_a_row_that_already_holds_words_gets_no_key(tmp_path):
    ctx, pane = made(tmp_path)
    pane.typed = "left here"
    assert reply(ctx, TEXT)[0] == 202
    assert pane.keys == [] and pane.typed == "left here"
    not_sent(ctx, "typed_into")
    assert state(ctx) == ("delivering", None, None) and records(ctx) == []


def test_an_option_is_not_chosen_while_the_typed_row_holds_words(tmp_path):
    ctx, pane = made(tmp_path)
    pane.typed = "left here"
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == []
    not_sent(ctx, "typed_into")


@pytest.mark.parametrize("text,code", [
    ("use ghp_" + "a" * 36, "secret_text"), ("password: hunter2hunter2", "secret_text"),
    ("zero\u200bwidth", "unseen_text"), ("a" * 501, "text_too_long"), ("two\nlines", "one_line"),
    ("   ", "empty_text"), ("Type something.", "placeholder_text")])
def test_a_text_that_would_not_be_typed_as_john_wrote_it_is_refused_at_the_call(tmp_path, text, code):
    ctx, pane = made(tmp_path)
    status, body = reply(ctx, text)
    assert (status, body["error"]["code"]) == (REFUSALS[code][0], code)
    assert pane.keys == [] and state(ctx) == ("open", "blocking", None)
    assert "ghp_" not in json.dumps(records(ctx, "reply")) and "hunter2" not in json.dumps(records(ctx, "reply"))


def test_the_call_refuses_a_stale_digest_and_an_item_whose_reply_is_off(tmp_path):
    ctx, pane = made(tmp_path)
    digest = get_item(ctx.db, ID)["display_digest"]
    status, body = reply(ctx, TEXT, display_digest=digest[:-1] + ("0" if digest[-1] != "0" else "1"))
    assert (status, body["error"]["code"]) == (REFUSALS["item_changed"][0], "item_changed") and pane.keys == []
    previewed = {**QUESTION, "options": [{**QUESTION["options"][0], "preview": "+--+"}, *QUESTION["options"][1:]]}
    ctx, pane = made(tmp_path / "previews", question=previewed)
    assert get_item(ctx.db, ID)["escapes"]["reply"]["enabled"] is False
    status, body = reply(ctx, TEXT)
    assert (status, body["error"]["code"]) == (REFUSALS["not_answerable"][0], "not_answerable") and pane.keys == []


def test_undo_within_the_hold_types_nothing(tmp_path):
    ctx, pane = made(tmp_path)
    status, body = reply(ctx, TEXT, hold_ms=4000, settle=False)
    assert status == 202 and get_item(ctx.db, ID)["state"] == "held"
    assert get_item(ctx.db, ID)["answer"]["text"] == TEXT            # held as it will be typed

    async def undo():
        async with client_for(build_app(ctx)) as client:
            got = await signed(client, "DELETE", f"/v1/holds/{body['hold_id']}", keyid=ctx.device + ".sig",
                               scalar=1, created=int(ctx.clock.now()))
            return got.status
    assert run(undo()) == 200
    ctx.clock.advance(60)
    run(ctx.holds.tick(ctx.clock.now()))
    assert pane.calls == [] and pane.keys == [] and state(ctx) == ("open", "blocking", None)


# After the typing: seen as typed, or erased, or said to stand.

def test_text_that_the_row_does_not_show_as_typed_is_erased_and_never_entered(tmp_path):
    ctx, pane = made(tmp_path)
    pane.mangle = lambda text: text[:10]                             # the row took only a part of it
    assert reply(ctx, TEXT)[0] == 202
    assert pane.keys[:4] == ["Down", "Down", "Down", ("type", TEXT)] and "Enter" not in pane.keys
    assert pane.keys.count("BSpace") == len(TEXT) and pane.typed == "" and pane.open
    # Never typed again unseen: its tries end at once, and its notice says so (C8.21)
    assert state(ctx) == kept_as(receipt(ctx), "draft_mismatch") == ("undelivered", None, "not_delivered")
    assert receipt(ctx)["text"] == "Not delivered: the typed text did not match; nothing was entered"
    assert MISMATCH == "Not sent: the typed text did not match; nothing entered"
    from tests.test_redelivery import NOTICE_AFTER_S, turn       # no tick of the engine's brought it back (CC-167)
    assert turn(ctx, NOTICE_AFTER_S) == []
    [notice] = [one for one in open_items(ctx.db) if one["id"].startswith("pipe:not-delivered:")]
    assert notice["ask"].startswith("Your answer (text) to ") and notice["notice_action"] == "undelivered"
    assert [(one["status"], one.get("typed"), one.get("erased")) for one in records(ctx)] == [
        ("calling", None, None), ("draft_mismatch", len(TEXT), len(TEXT))]


def test_text_that_cannot_be_seen_erased_is_said_to_stand_in_the_box(tmp_path):
    ctx, pane = made(tmp_path)
    pane.mangle = lambda text: text[:10]

    def stuck(key):
        return key == "BSpace"                                       # Backspace takes nothing out
    pane.on_key = stuck
    assert reply(ctx, TEXT)[0] == 202
    assert "Enter" not in pane.keys and pane.typed == TEXT[:10]
    not_sent(ctx, "text_left")
    assert NATIVE_NOT_SENT["text_left"] == "Not sent: text may stand in the question's box at the terminal"


def test_a_row_that_shows_other_words_than_those_typed_is_not_erased(tmp_path):
    ctx, pane = made(tmp_path)
    pane.mangle = lambda text: "something else"                      # no part of John's text
    assert reply(ctx, TEXT)[0] == 202
    assert "BSpace" not in pane.keys and "Enter" not in pane.keys and pane.typed == "something else"
    not_sent(ctx, "text_left")


def test_a_dialog_that_cannot_be_read_after_the_typing_gets_no_enter_and_no_backspace(tmp_path):
    ctx, pane = made(tmp_path)

    def gone(key):
        if isinstance(key, tuple):
            pane.drawn = ["something else on the screen"]
        return False
    pane.on_key = gone
    assert reply(ctx, TEXT)[0] == 202
    assert pane.keys == ["Down", "Down", "Down", ("type", TEXT)]
    not_sent(ctx, "text_left")


def test_a_type_command_that_fails_gets_no_enter_and_the_row_is_looked_at_for_what_it_left(tmp_path):
    ctx, pane = made(tmp_path)
    pane.fail.add("type")                                            # the command failed, and typed nothing
    assert reply(ctx, TEXT)[0] == 202
    assert "Enter" not in pane.keys and "BSpace" not in pane.keys
    # The row was seen empty, and nothing was SEEN taken out: it is not said that nothing was entered. And no
    # Backspace goes into Claude Code's empty row, where what it does was never measured (the review of CC-166)
    not_sent(ctx, "text_left")


def test_keys_that_went_and_left_claudes_row_empty_get_no_backspace_and_are_not_said_to_be_gone(tmp_path):
    ctx, pane = made(tmp_path)
    pane.mangle = lambda text: ""                                    # the keys went; the row shows none of them yet
    assert reply(ctx, TEXT)[0] == 202
    assert pane.keys == ["Down", "Down", "Down", ("type", TEXT)]     # no Backspace, no Enter
    not_sent(ctx, "text_left")
    assert [(one["status"], one.get("typed"), one.get("erased")) for one in records(ctx)][-1][1:] == (len(TEXT), 0)


def test_backspace_into_the_real_editor_while_it_is_empty_changed_nothing_as_it_was_captured():
    # What `_Text.wipes_empty` rests on for pi-ask-user's editor: the capture of 2026-12-08 from a real Pi under a
    # scripted provider (`fixtures/pi_editor_backspace.json`), read here by the gateway's own reader of that editor.
    from pathlib import Path
    from agent_inbox.executors import nativetext, pibox
    runs = {one["name"]: one for one in json.loads(
        (Path(__file__).parent / "fixtures" / "pi_editor_backspace.json").read_text())["runs"]}
    empty = [runs[name] for name in ("empty-open", "empty-after-1", "empty-after-40", "empty-after-300")]
    assert [one["backspaces"] for one in empty] == [0, 1, 40, 300]
    assert [pibox.read_editor(one["screen"]).text for one in empty] == [""] * 4      # open and empty, each time
    assert all(one["screen"] == empty[0]["screen"] for one in empty)                # the screen as it was, whole
    assert [one["results"] for one in empty] == [0] * 4                             # and nothing written of the call
    # And the editor worked after them: it took text, lost its last four characters to four Backspaces, and
    # gave the whole text as the call's answer at Enter
    assert pibox.read_editor(runs["typed"]["screen"]).text == pibox.squeezed("Neither of them")
    assert pibox.read_editor(runs["typed-after-4"]["screen"]).text == pibox.squeezed("Neither of ")
    assert runs["entered"]["result"] == {"isError": False, "text": "User answered: Neither of them",
                                         "response": {"kind": "freeform", "text": "Neither of them"},
                                         "cancelled": False}
    assert (nativetext._PI.wipes_empty, nativetext._CLAUDE.wipes_empty) == (True, False)   # measured, and not


def test_nothing_is_called_taken_out_of_a_row_that_shows_nothing_or_cannot_be_read():
    from types import SimpleNamespace
    from agent_inbox.executors import nativetext
    no_key = SimpleNamespace(wipe=lambda count: 1 / 0, look=lambda: 1 / 0)   # any key or look fails the case
    for shown in ("", None, "other words"):
        assert run(nativetext._erased(no_key, None, None, "Teal, at 50%", shown)) is False, shown


@pytest.mark.parametrize("fault", ["stalled", "failed"])
def test_keys_that_left_pis_editor_empty_are_followed_by_their_backspaces_and_not_said_to_be_gone(tmp_path, fault):
    # Measured on a real Pi 1.8.0 with pi-ask-user 0.17.2 (2026-12-08): 1, 40 and 300 Backspaces in one command
    # into the EMPTY editor of a typed answer leave the screen as it was and write nothing, and the editor takes
    # text after them. So they go all the same, behind the text in the pane's own queue, as into Pi's input form.
    ctx, pane = made_pi(tmp_path)
    if fault == "stalled":
        pane.mangle = lambda text: ""
    else:
        pane.fail.add("type")
    assert reply(ctx, TEXT, PI_ID)[0] == 202
    assert pane.keys.count("BSpace") == len(TEXT) and pane.keys[-1] == "BSpace"     # and no Enter: it would cancel
    assert pane.text == "" and pane.open and pane.editing
    assert state(ctx, PI_ID) == kept_as(receipt(ctx), "text_left") == ("undelivered", None, "not_delivered")
    assert [(one["status"], one.get("typed"), one.get("erased")) for one in records(ctx)][-1][1:] == (
        len(TEXT), len(TEXT))


def test_a_record_that_no_longer_shows_the_call_before_enter_gets_the_text_erased_and_no_enter(tmp_path):
    ctx, pane = made(tmp_path)

    def answered_meanwhile(key):
        if isinstance(key, tuple):
            pane.entries.append(said("toolu_q", {QUESTION["question"]: "Red"}))
            pane.save()
        return False
    pane.on_key = answered_meanwhile
    assert reply(ctx, TEXT)[0] == 202
    assert "Enter" not in pane.keys and pane.typed == "" and pane.keys.count("BSpace") == len(TEXT)
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("retrying", "arrow_moved")  # the next try finds it gone


def test_a_dialog_that_is_gone_when_the_record_says_the_call_is_over_gets_no_backspace(tmp_path):
    ctx, pane = made(tmp_path)

    def answered_and_closed(key):
        if isinstance(key, tuple):                                   # typed, and seen, as it should be
            pane.entries.append(said("toolu_q", {QUESTION["question"]: "Red"}))
            pane.save()
            pane.closing = True                                      # and the dialog closes after the next look
        return False
    looks = []

    def shown():
        if getattr(pane, "closing", False):
            looks.append(1)
            if len(looks) > 1:
                pane.open = False
        return Typing.shown(pane)
    pane.on_key, pane.shown = answered_and_closed, shown
    assert reply(ctx, TEXT)[0] == 202
    assert "Enter" not in pane.keys and "BSpace" not in pane.keys    # nothing more into a pane with no dialog
    assert receipt(ctx)["code"] == "text_left"


@pytest.mark.parametrize("written", [
    lambda text: said("toolu_q", {QUESTION["question"]: text + "!"}),
    lambda text: said("toolu_q", {QUESTION["question"]: text}, error=True),
    lambda text: said("toolu_q", None)])
def test_a_result_that_does_not_hold_the_text_exactly_is_uncertain(tmp_path, written):
    ctx, pane = made(tmp_path)
    pane.result = written
    assert reply(ctx, TEXT)[0] == 202
    assert receipt(ctx)["state"] == "uncertain" and state(ctx)[0] == "uncertain"


def test_no_result_in_time_is_uncertain(tmp_path, monkeypatch):
    monkeypatch.setattr(native, "CONFIRM_READS_MOST", 2)
    ctx, pane = made(tmp_path)
    pane.on_key = lambda key: key == "Enter"
    assert reply(ctx, TEXT)[0] == 202
    assert pane.keys[-1] == "Enter" and receipt(ctx)["state"] == "uncertain"


# A Pi session's box and its editor.

OPTIONS = [{"title": "SQLite", "description": "One file."}, {"title": "Postgres"},
           {"title": "Neither", "description": "Keep the flat files."}]
ASKING = "Which store shall the index use?"


def freeform(call_id, text):
    """The result of a typed answer as pi-ask-user 0.17.2 wrote a real one."""
    return entry({"role": "toolResult", "toolCallId": call_id, "toolName": "ask_user", "isError": False,
                  "content": [{"type": "text", "text": f"User answered: {text}"}],
                  "details": {"question": ASKING, "response": {"kind": "freeform", "text": text},
                              "cancelled": False}})


class Editing(Pane):
    """`Pane`, with the list's arrows and the editor of a typed answer as pi-ask-user's own component works them:
    Up and Down move the pointer and wrap, the typed answer's row the last; Enter there opens the editor and
    submits nothing; in the editor every character is text, Backspace takes the last one out, and Enter answers
    with the text, or, with none, cancels the question."""

    def __init__(self, root, **more):
        super().__init__(root, **more)
        self.editing, self.text, self.mangle = False, "", None

    def shown(self):
        if self.open and self.editing:
            return pi_screen(editor(self.question, self.text, width=self.width))
        return super().shown()

    def press(self, key):
        if isinstance(key, tuple):
            self.keys.append(key)
            if self.on_key is not None and self.on_key(key):
                return
            text = key[1] if self.mangle is None else self.mangle(key[1])
            if self.open and self.editing:
                self.text += text
            elif self.open:
                self.query, self.selected = self.query + text, 0
            return
        if not self.open or key not in ("Up", "Down", "Enter", "BSpace") or (key == "BSpace" and not self.editing):
            return super().press(key)
        self.keys.append(key)
        if self.on_key is not None and self.on_key(key):
            return
        rows = len(self.options) + 1
        if self.editing:
            if key == "BSpace":
                self.text = self.text[:-1]
            elif key == "Enter":
                self.entries.append(self.result(self.text) if self.text.strip() else entry(
                    {"role": "toolResult", "toolCallId": self.call_id, "content": "User cancelled the question",
                     "details": {"response": None, "cancelled": True}}))
                self.save()
                self.open = False
        elif key in ("Up", "Down"):
            self.selected = (self.selected + (1 if key == "Down" else -1)) % rows
        elif self.selected == rows - 1 and not self.query:
            self.editing = True                                      # Enter on the typed answer's row
        else:
            self.keys.pop()
            super().press(key)

    async def local(self, argv, *, timeout, env=None, **more):
        if argv[2:4] == ["send-keys", "-l"] and not (len(argv[-1]) == 1 and argv[-1] in "123456789"):
            self.calls.append((list(argv), None))
            assert argv == type_argv(PANE, as_tmux_reads(argv[-1]))
            if "type" in self.fail:
                return TextResult(1, "", False)                      # the command failed, and typed nothing
            self.press(("type", as_tmux_reads(argv[-1])))
            return TextResult(0, "", False)
        if argv[2] == "send-keys" and argv[-1] in ("Up", "Down"):
            self.calls.append((list(argv), None))
            assert argv == key_argv(PANE, argv[-1])
            self.press(argv[-1])
            return TextResult(0, "", False)
        if argv[2] == "send-keys" and argv[-1] == "BSpace" and len(argv) > 6:
            self.calls.append((list(argv), None))
            assert argv == wipe_argv(PANE, len(argv) - 5)
            for _ in range(len(argv) - 5):
                self.press("BSpace")
            return TextResult(0, "", False)
        return await super().local(argv, timeout=timeout, env=env, **more)


def made_pi(tmp_path, **pane):
    ctx = make_ctx(tmp_path / "state")
    scripted = Editing(tmp_path / "pi", question=ASKING, options=OPTIONS, **pane)
    scripted.result = lambda text: freeform(scripted.call_id, text)
    ctx.catalog, ctx.pinative = Catalog(PI), PiReader((tmp_path / "pi",))
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.sources = FakeSources(now=CTX_NOW, sessions={PI_SID: PI}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.pinative.now = {PI_SID: (judge(pi_lines(*scripted.entries), whole=True), CTX_NOW)}
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    return ctx, scripted


@pytest.mark.parametrize("width", [80, 120])
def test_a_pi_box_takes_johns_words_through_its_typed_answers_row_and_its_editor(tmp_path, width):
    ctx, pane = made_pi(tmp_path, width=width)
    assert get_item(ctx.db, PI_ID)["escapes"]["reply"] == {"enabled": True, "via": "native-text", "reason": None}
    assert reply(ctx, TEXT, PI_ID)[0] == 202
    # the pointer proved live on option 1 (by 2, then 1), Up, which wraps to the typed row, Enter, which opens the
    # editor, the text, and Enter
    assert pane.keys == ["2", "1", "Up", "Enter", ("type", TEXT), "Enter"] and not pane.open
    assert receipt(ctx)["state"] == "recorded"
    item = get_item(ctx.db, PI_ID)
    assert (item["state"], item["reason"]["code"]) == ("answered", "answered_text")
    assert pane.entries[-1]["message"]["details"]["response"] == {"kind": "freeform", "text": TEXT}
    assert [(one["status"], one.get("typed"), one.get("erased")) for one in records(ctx)] == [
        ("calling", None, None), ("answered", len(TEXT), 0)]
    assert "Teal" not in json.dumps(records(ctx)) + json.dumps(records(ctx, "reply"))


def test_an_editor_that_stands_open_and_empty_takes_the_text_with_no_other_key(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.editing = True                                              # left open by an earlier Reply
    assert reply(ctx, TEXT, PI_ID)[0] == 202
    assert pane.keys == [("type", TEXT), "Enter"] and receipt(ctx)["state"] == "recorded"


def test_an_editor_that_holds_words_already_gets_no_key(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.editing, pane.text = True, "left here"
    assert reply(ctx, TEXT, PI_ID)[0] == 202
    assert pane.keys == [] and pane.open
    not_sent(ctx, "typed_into")


def test_an_enter_that_does_not_open_the_editor_types_nothing(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.on_key = lambda key: key == "Enter"
    assert reply(ctx, TEXT, PI_ID)[0] == 202
    assert pane.keys == ["2", "1", "Up", "Enter"] and pane.open
    not_sent(ctx, "no_editor")


def test_text_that_the_editor_does_not_show_as_typed_is_erased_and_never_entered(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.mangle = lambda text: text[:7]
    assert reply(ctx, TEXT, PI_ID)[0] == 202
    assert pane.keys.count("BSpace") == len(TEXT) and pane.text == "" and pane.open and pane.editing
    assert pane.keys[-1] == "BSpace"                                 # and no Enter on the empty editor: it cancels
    assert state(ctx, PI_ID) == kept_as(receipt(ctx), "draft_mismatch") == ("undelivered", None, "not_delivered")


def test_an_editor_that_is_gone_when_the_record_says_the_call_is_over_gets_no_backspace(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.editing = True

    def cancelled_and_closed(key):
        if isinstance(key, tuple):
            pane.text += key[1]                                      # typed, and seen, as it should be
            pane.entries.append(entry({"role": "toolResult", "toolCallId": pane.call_id,
                                       "content": "User cancelled the question",
                                       "details": {"response": None, "cancelled": True}}))
            pane.save()
            pane.closing = True
            return True
        return False
    looks = []

    def shown():
        if getattr(pane, "closing", False):
            looks.append(1)
            if len(looks) > 1:
                pane.open = False
        return Editing.shown(pane)
    pane.on_key, pane.shown = cancelled_and_closed, shown
    assert reply(ctx, TEXT, PI_ID)[0] == 202
    assert pane.keys == [("type", TEXT)]                             # no Backspace into a pane with no box
    assert receipt(ctx)["code"] == "text_left"


def test_an_editor_that_no_longer_holds_the_text_when_the_record_says_the_call_is_over_gets_no_backspace(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.editing = True
    looks = []

    def cancelled(key):
        if isinstance(key, tuple):
            pane.entries.append(entry({"role": "toolResult", "toolCallId": pane.call_id,
                                       "content": "User cancelled the question",
                                       "details": {"response": None, "cancelled": True}}))
            pane.save()
            looks.append(0)
        return False

    def shown():
        if looks:
            looks.append(1)
            if len(looks) > 2:
                pane.text = pane.text[:5]                            # a hand at the terminal took most of it out
        return Editing.shown(pane)
    pane.on_key, pane.shown = cancelled, shown
    assert reply(ctx, TEXT, PI_ID)[0] == 202
    assert pane.keys == [("type", TEXT)] and receipt(ctx)["code"] == "text_left"


def test_an_option_tapped_while_the_editor_stands_open_gets_no_key(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.editing = True
    assert answer(ctx, get_item(ctx.db, PI_ID), "2")[0] == 202
    assert pane.keys == []
    not_sent(ctx, "at_editor")                                       # no list stands there to choose from (CC-168)


def test_a_pi_result_that_is_not_the_text_alone_is_uncertain(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.result = lambda text: freeform(pane.call_id, text + " and more")
    assert reply(ctx, TEXT, PI_ID)[0] == 202
    assert receipt(ctx)["state"] == "uncertain"


def test_a_call_that_allows_no_typed_answer_takes_no_reply(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.entries[-1]["message"]["content"][-1]["arguments"]["allowFreeform"] = False
    pane.save()
    ctx.pinative.now = {PI_SID: (judge(pi_lines(*pane.entries), whole=True), CTX_NOW)}
    run(ctx.engine.tick())
    assert get_item(ctx.db, PI_ID)["escapes"]["reply"]["enabled"] is False
    status, body = reply(ctx, TEXT, PI_ID)
    assert body["error"]["code"] == "not_answerable" and pane.keys == []


# The commands themselves.

def test_the_text_is_one_literal_argument_after_two_dashes_and_a_last_semicolon_is_kept_from_tmux():
    assert type_argv("%7", "a b; c") == ["tmux", "-u", "send-keys", "-l", "-t", "%7", "--", "a b; c"]
    assert type_argv("%7", "-t evil")[-2:] == ["--", "-t evil"]
    assert type_argv("%7", "x;")[-1] == "x\\;" and type_argv("%7", "x\\;")[-1] == "x\\\\;"
    assert as_tmux_reads("x\\;") == "x;" and as_tmux_reads("x\\\\;") == "x\\;"
    assert wipe_argv("%7", 3) == ["tmux", "-u", "send-keys", "-t", "%7", "BSpace", "BSpace", "BSpace"]
    for bad in (lambda: type_argv("=name:", "x"), lambda: type_argv("%7", ""), lambda: type_argv("%7", "a\nb"),
                lambda: type_argv("%7", "x" * 501), lambda: wipe_argv("%7", 0), lambda: wipe_argv("%7", 501)):
        with pytest.raises(ValueError):
            bad()


@pytest.mark.parametrize("shell", ["/bin/sh", "/bin/dash", "/bin/bash"])
def test_the_remote_steps_take_the_text_from_standard_input_and_give_it_to_tmux_as_one_argument(tmp_path, shell):
    env = {"HOME": str(tmp_path), "PATH": str(tmp_path / "bin") + ":/usr/bin:/bin"}
    (tmp_path / "bin").mkdir()
    fake = tmp_path / "bin" / "tmux"
    # a tmux that records each argument on a line of its own, so that one argument is seen to be one
    fake.write_text('#!/bin/sh\n{ for a in "$@"; do printf "<%s>" "$a"; done; echo; } >> "$HOME/calls"\n'
                    'case "$*" in *capture-pane*) printf "0 0 %%12\\nrow\\n";; esac\n')
    fake.chmod(0o755)

    def typed_step(text, *words):
        return run(run_json([shell, "-s", "--", *words], stdin=REMOTE_TYPE + text + REMOTE_TYPE_END, timeout=30,
                            env=env)).data

    def step(*words):
        return run(run_json([shell, "-s", "--", *words], stdin=REMOTE_STEP, timeout=30, env=env)).data
    hostile = "it's `id` $(touch pwned) $HOME \"q\" \\ ; | & > pwned *"
    seen = {"state": "seen", "screen": ["0 0 %12", "row", ""]}
    assert typed_step(hostile, "type", "agentdeck_x_1", "%12") == seen
    assert typed_step("ends;", "type", "agentdeck_x_1", "%12") == seen
    assert step("wipe", "agentdeck_x_1", "%12", "3") == seen
    calls = (tmp_path / "calls").read_text().splitlines()
    assert calls[0] == f"<-u><send-keys><-l><-t><%12><--><{hostile}>"
    assert calls[2] == "<-u><send-keys><-l><-t><%12><--><ends\\;>"
    assert calls[4] == "<-u><send-keys><-t><%12><BSpace><BSpace><BSpace>"
    assert not (tmp_path / "pwned").exists()
    before = len(calls)
    for text, words in (("x", ("type", "-t x", "%12")), ("x", ("type", "agentdeck_x_1", "-")),
                        ("x", ("type", "agentdeck_x_1", "%12", "extra")), ("", ("type", "agentdeck_x_1", "%12")),
                        ("x" * 2001, ("type", "agentdeck_x_1", "%12")), ("x", ("look", "agentdeck_x_1", "%12"))):
        assert typed_step(text, *words) == {"state": "refused"}, words
    for words in (("wipe", "agentdeck_x_1", "%12"), ("wipe", "agentdeck_x_1", "%12", "0"),
                  ("wipe", "agentdeck_x_1", "%12", "501"), ("wipe", "agentdeck_x_1", "%12", "3;id"),
                  ("wipe", "agentdeck_x_1", "-", "3")):
        assert step(*words) == {"state": "refused"}, words
    assert len((tmp_path / "calls").read_text().splitlines()) == before
