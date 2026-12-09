"""A Claude session's question whose transcript line is written late (CC-178; the contracts' C8.20): Claude Code
has been seen to write the line of an `AskUserQuestion` call minutes after its dialog opened, and with its result,
so the transcript reads `none` while the dialog stands and only the scanner's card says that a menu is there. For
such a session the pane is looked at, by the rules of a Code Mode session's dialog, and the dialog seen twice is
the session's question, marked as read from the screen. When the transcript's line comes, late or with its
result, the question stays the one item that it was. The terminal is scripted, drawn as the real dialog is
(`tests.claudeboxes`); the transcript is a real file of the test's; the card is a row of the router's as a test
gives one."""
import dataclasses
import json
import logging

import pytest

from agent_inbox.engine import Engine
from agent_inbox.executors import native, ownsubmit
from agent_inbox.readers import claudenative, pinative
from agent_inbox.readers.claudenative import Asked, Question
from agent_inbox.readers.pinative import NONE, PiNative, Reading
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.shape.claudeask import READ_FROM_SCREEN, shape_claude_ask
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from tests.claudeboxes import dialog, preview_dialog, tabbed
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, enrol, kept_as, make_ctx, router_row, run
from tests.test_claude_answer import FAR_PATH, NAME, QUESTION, Dialog, said
from tests.test_claudenative import BASE, CLAUDE_ID, SID, ask, asst, dispatched, lines, poll, prompt, repl, text
from tests.test_claudenative import part as far_part
from tests.test_native_answer import Catalog, answer, answered, receipt
from tests.test_typed_answer import reply

ASKED = Question("Which store shall the index use?", "Store",
                 (("SQLite", "One file."), ("Postgres", None), ("Neither", "Keep the flat files.")), False)
CARD = "0000000000aa"                                                # the router's row of the scanner's card
MADE = CTX_NOW - 5                                                   # when the router made it
MENU = {"body": "", "question": ASKED.question, "selected": 1, "fingerprint": "a" * 64,
        "options": {"1": "SQLite", "2": "Postgres", "3": "Neither", "4": "Type something.", "5": "Chat about this"}}
CALL = claudenative.menu_call(CARD, ASKED)
ID = native_id(SID, CALL)
COPY = "qna:" + CARD                                                 # the card's own item, for the terminal
OWN = native_id(SID, "toolu_q")                                      # the item of the transcript's own call


def card(session=SID, **more):
    return RouterRow(**router_row(**{"id": CARD, "location": "local/claude-work", "created": MADE, "snapshot": MENU,
                                     "identity": {"session": session, "tool": "claude"}, **more}))


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)


@pytest.fixture
def logged(caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    return caplog


def events(caplog, name):
    found = [json.loads(record.getMessage()) for record in caplog.records]
    return [{key: value for key, value in one.items() if key not in ("at", "event")}
            for one in found if one["event"] == name]


class Late(Dialog):
    """`Dialog`, for a session whose transcript gains the line of its call late: the dialog stands in the pane
    and the transcript holds a turn that ended, until `land` writes the call's line; an answer writes the line,
    where it is not there yet, with its result, as Claude Code was seen to."""

    def __init__(self, root, *, far=False, before=(), **more):
        super().__init__(root, far=far, **more)
        self.entries = [prompt(), *before, asst(text("Done."), "msg_0", stop="end_turn")]
        self.landed = False
        self.path = self.save()

    def land(self):
        self.entries.append(asst(ask(self.call_id, [self.question]), "msg_q"))
        self.landed = True
        self.save()

    def choose(self, number):
        if not self.landed:
            self.land()
        super().choose(number)

    async def remote(self, argv, *, stdin=None, timeout, env=None, max_stdout=None):
        words = argv[10:]
        if stdin == pinative.REMOTE_SCRIPT and words[0].startswith(f"{SID}:") and "::" not in words[0]:
            self.calls.append((list(argv), stdin))               # the reader's later round: it names the size it has
            return answered({SID: far_part(*self.entries, size=100 + len(self.entries))})
        return await super().remote(argv, stdin=stdin, timeout=timeout, env=env, max_stdout=max_stdout)


def made(tmp_path, *, far=False, looks=2, rows=None, kind=Late, **pane):
    """A context with the real reader over a session's transcript and scripted pane, the router holding the card
    `rows`; the engine ticked once, which tells the reader of the card, the reader's round made `looks` times,
    and the engine ticked again: `(ctx, pane)`."""
    ctx = make_ctx(tmp_path / "state")
    scripted = kind(tmp_path / "claude", far=far, **pane)
    session = dataclasses.replace(BASE, id=SID, tool="claude", title="claude-work", group="Personal",
                                  status="waiting", tmux_session=NAME, claude_session_id=CLAUDE_ID,
                                  transcript_path=FAR_PATH if far else str(scripted.path),
                                  **({"host": "clio", "remote": "clio"} if far else {}))
    ctx.catalog = Catalog(session)
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.pinative = PiNative(ctx, roots=(), claude_roots=(tmp_path / "claude",))
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={},
                              router_rows=[card()] if rows is None else rows)
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.far = far
    run(ctx.engine.tick())
    for _ in range(looks):
        read(ctx)
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    return ctx, scripted


def read(ctx):
    """One round of the background reader."""
    run(ctx.pinative.refresh_remotes() if ctx.far else ctx.pinative.refresh_local())
    return ctx.pinative.readings().get(SID, (None, None))[0]


def looks(pane):
    return sum(1 for argv, _ in pane.calls if "display-message" in argv or "look" in argv)


def shown(ctx):
    """The ids of the session's items that stand in the stream."""
    rows = ctx.db.execute("SELECT data FROM items WHERE session_id = ? ORDER BY id", (SID,)).fetchall()
    return [item["id"] for item in map(lambda row: json.loads(row["data"]), rows) if item["stream"] is not None]


def history(ctx, item_id=ID):
    """What the store has written of the item, in order: a row for each change of it."""
    return [tuple(row) for row in ctx.db.execute(
        "SELECT seq, type FROM events WHERE target = ? ORDER BY seq", (item_id,))]


def not_sent(ctx, why, n=None):
    kept_as(receipt(ctx), why, n)


# The reader: the screen, under the card's word.

def test_a_dialog_seen_twice_under_a_menus_card_is_the_question_of_a_session_whose_record_reads_none(
        tmp_path, logged):
    ctx, pane = made(tmp_path, looks=1)
    assert ctx.pinative.readings()[SID][0] == Reading("unknown", None, "screen-once")   # seen once: nothing yet
    assert shown(ctx) == [COPY] and events(logged, "pinative.menu_from_screen") == []   # the card, as before
    assert get_item(ctx.db, COPY)["marks"]["needs_pane"] is not None
    reading = read(ctx)                                              # the same dialog a round later, the file as it was
    assert reading == Reading("pending", Asked(CALL, MADE, (ASKED,), screen=True))
    assert ctx.pinative._scripted[SID] == NONE                       # the transcript's own, kept beside it
    assert looks(pane) == 2 and pane.keys == []                      # two looks, and never a key
    run(ctx.engine.tick())
    item = get_item(ctx.db, ID)
    assert (item["state"], item["stream"], item["ask"]) == ("open", "blocking", ASKED.question)
    assert item["context"] == f"*{READ_FROM_SCREEN}*\n\nStore"       # said on its face
    assert [(one["label"], one["description"], one["enabled"]) for one in item["options"]] == [
        ("SQLite", "One file.", True), ("Postgres", None, True), ("Neither", "Keep the flat files.", True)]
    assert item["escapes"]["reply"]["enabled"] is False and item["native"]["tool_use_id"] == CALL
    assert shown(ctx) == [ID]                                        # one row: the scanner's card is not beside it
    assert get_item(ctx.db, COPY)["reason"]["code"] == "superseded"
    # the log's one line of it: ids, a count, a size and an age, and no word of the dialog
    assert events(logged, "pinative.menu_from_screen") == [
        {"session": SID, "card": CARD, "age": 5, "options": 3, "chars": len(ASKED.question)}]
    said_all = "\n".join(record.getMessage() for record in logged.records)
    assert not any(word in said_all for word in ("index", "SQLite", "Postgres", "flat files", "claude-work"))
    read(ctx), read(ctx)
    assert len(events(logged, "pinative.menu_from_screen")) == 1     # once for a dialog, however long it stands
    assert looks(pane) == 4                                          # which each round looks at again


def test_a_record_that_reads_none_with_no_card_of_a_menu_is_never_looked_at(tmp_path):
    for name, rows in (("none", []), ("closed", [card(status="answered")]),
                       ("another", [card(session="9z9z9z9z-1794000900")]),
                       ("permission", [card(snapshot={**MENU, "command_permission": True})])):
        ctx, pane = made(tmp_path / name, rows=rows)
        assert ctx.pinative.readings()[SID][0] == NONE and pane.calls == [], name
        assert get_item(ctx.db, ID) is None, name


def test_a_record_that_shows_its_call_pending_is_read_as_ever_and_its_pane_never_looked_at(tmp_path):
    ctx, pane = made(tmp_path, kind=Dialog)                          # the call's line in its place, and the card
    reading = ctx.pinative.readings()[SID][0]
    assert reading.state == "pending" and reading.asked.call_id == "toolu_q" and reading.asked.screen is False
    assert pane.calls == [] and shown(ctx) == [OWN] and get_item(ctx.db, ID) is None
    assert get_item(ctx.db, OWN)["escapes"]["reply"]["enabled"] is True   # the call's own item, with its typed answer


@pytest.mark.parametrize("change,reading", [
    (lambda pane: setattr(pane, "drawn", tabbed([(ASKED.question, "Store", list(ASKED.options), []),
                                                 ("And the cache?", "Cache", [("Yes", None), ("No", None)], [])],
                                                [False, False], 0)), Reading("unknown", None, "screen-unfit")),
    (lambda pane: setattr(pane, "drawn", dialog(ASKED.question, "Store", list(ASKED.options), typed="words")),
     Reading("unknown", None, "screen-unfit")),
    (lambda pane: setattr(pane, "drawn", preview_dialog(ASKED.question, "Store", list(ASKED.options),
                                                        ["a", "b", "c"], pointer=1)),
     Reading("unknown", None, "screen-unfit")),
    (lambda pane: setattr(pane, "drawn", dialog(ASKED.question, "Store", list(ASKED.options), pointer=0)),
     Reading("unknown", None, "screen-unfit")),
    (lambda pane: pane.fail.add("look"), Reading("unknown", None, "screen-unread")),
    (lambda pane: setattr(pane, "mode", "1"), Reading("unknown", None, "screen-unread")),
    (lambda pane: setattr(pane, "open", False), NONE),
], ids=["tabs", "typed-into", "previews", "no-pointer", "look-failed", "scrolled", "no-dialog"])
def test_what_the_screen_does_not_show_whole_as_one_question_makes_no_item(tmp_path, change, reading):
    ctx, pane = made(tmp_path, looks=0)
    change(pane)
    for _ in range(3):
        assert read(ctx) == reading
    run(ctx.engine.tick())
    assert pane.keys == [] and get_item(ctx.db, ID) is None and ID not in shown(ctx)


def test_a_dialog_that_changes_between_the_looks_is_not_yet_a_question(tmp_path):
    ctx, pane = made(tmp_path, looks=1)
    pane.question = {**QUESTION, "question": "Which store, then?"}
    assert read(ctx) == Reading("unknown", None, "screen-once")
    again = read(ctx)
    assert again.state == "pending" and again.asked.questions[0].question == "Which store, then?"
    assert again.asked.call_id != CALL                               # another question, another item


def test_a_dialog_that_was_gone_at_a_look_is_seen_twice_anew(tmp_path):
    ctx, pane = made(tmp_path, looks=1)
    pane.open = False
    assert read(ctx) == NONE
    pane.open = True
    assert read(ctx) == Reading("unknown", None, "screen-once")
    assert read(ctx).state == "pending"


def test_the_two_looks_are_of_rounds_that_follow_each_other(tmp_path):
    ctx, pane = made(tmp_path, looks=1)                              # seen once under the card
    ctx.sources.router_rows = []
    run(ctx.engine.tick())
    assert read(ctx) == NONE                                         # the card over: no look, and nothing seen
    ctx.sources.router_rows = [card()]
    run(ctx.engine.tick())
    assert read(ctx) == Reading("unknown", None, "screen-once")
    assert read(ctx).asked.call_id == CALL


def test_a_look_that_raises_is_a_look_that_could_not_be_had(tmp_path, logged):
    ctx, pane = made(tmp_path, looks=0)

    async def broken(argv, *, timeout, env=None, quiet=False):
        raise OSError("no tmux")
    ctx.run_text = broken
    assert read(ctx) == Reading("unknown", None, "screen-unread")
    assert events(logged, "pinative.look_failed") == [{"session": SID, "error": "oserror"}]
    ctx.run_text = pane.local
    assert read(ctx) == Reading("unknown", None, "screen-once") and read(ctx).state == "pending"


def test_a_session_that_is_listed_no_more_has_nothing_kept_of_its_dialog(tmp_path):
    ctx, pane = made(tmp_path)
    session, ctx.catalog.listed = ctx.catalog.listed[SID], {}
    ctx.sources.router_rows = []
    run(ctx.engine.tick())
    assert read(ctx) is None
    ctx.catalog.listed = {SID: session}                              # listed again, its dialog as it was: no card
    seen = looks(pane)
    assert read(ctx) == NONE and read(ctx) == NONE and looks(pane) == seen


def test_a_session_whose_tmux_name_is_out_of_its_form_is_never_given_to_tmux(tmp_path):
    ctx, pane = made(tmp_path, looks=0)
    ctx.catalog.listed[SID] = dataclasses.replace(ctx.catalog.listed[SID], tmux_session="-t evil")
    assert read(ctx) == Reading("unknown", None, "screen-unread") and pane.calls == []


def test_a_remotes_dialog_under_a_card_is_looked_at_by_one_ssh_step_a_round(tmp_path):
    ctx, pane = made(tmp_path, far=True)
    assert ctx.pinative.readings()[SID][0] == Reading("pending", Asked(CALL, MADE, (ASKED,), screen=True))
    steps = [argv[10:] for argv, stdin in pane.calls if stdin == native.REMOTE_STEP]
    assert steps == [["look", NAME, "-"], ["look", NAME, "-"]] and pane.keys == []
    assert get_item(ctx.db, ID)["context"].startswith(f"*{READ_FROM_SCREEN}*")


def test_the_question_stands_while_its_dialog_does_whatever_comes_of_the_card(tmp_path):
    ctx, pane = made(tmp_path)
    ctx.sources.router_rows = []                                     # the router's row is over
    run(ctx.engine.tick())
    assert read(ctx) == Reading("pending", Asked(CALL, MADE, (ASKED,), screen=True))
    pane.fail.add("look")                                            # a look that fails closes nothing
    assert read(ctx) == Reading("unknown", None, "screen-unread")
    pane.fail.clear()
    assert read(ctx) == Reading("pending", Asked(CALL, MADE, (ASKED,), screen=True))
    pane.open = False                                                # the dialog is gone: so is the question
    seen = looks(pane)
    assert read(ctx) == NONE and read(ctx) == NONE
    assert looks(pane) == seen + 1                                   # and with no card, the pane is left alone
    pane.open = True                                                 # nor is it looked at when a dialog is back
    assert read(ctx) == NONE and looks(pane) == seen + 1


def test_another_dialog_than_the_one_read_with_no_card_of_its_own_is_no_question(tmp_path):
    ctx, pane = made(tmp_path)
    ctx.sources.router_rows = []
    run(ctx.engine.tick())
    pane.question = {**QUESTION, "question": "Which store, then?"}
    assert read(ctx) == NONE and read(ctx) == NONE                   # as the transcript reads, and nothing kept
    pane.question = QUESTION
    assert read(ctx) == NONE
    ctx.sources.router_rows = [card(id="0000000000bb")]              # until a card says that a menu is there
    run(ctx.engine.tick())
    assert read(ctx) == Reading("unknown", None, "screen-once")
    assert read(ctx).asked.call_id == claudenative.menu_call("0000000000bb", ASKED)
    ctx, pane = made(tmp_path / "back")                              # and the first dialog, back under a new card
    ctx.sources.router_rows = []
    run(ctx.engine.tick())
    pane.question = {**QUESTION, "question": "Which store, then?"}
    assert read(ctx) == NONE
    pane.question, ctx.sources.router_rows = QUESTION, [card(id="0000000000bb")]
    run(ctx.engine.tick())
    assert read(ctx) == Reading("unknown", None, "screen-once")      # is seen twice anew


def test_a_transcript_that_cannot_be_read_closes_nothing_and_drops_nothing(tmp_path):
    ctx, pane = made(tmp_path)
    whole = pane.path.read_bytes()
    pane.path.write_bytes(whole + b'{"type":"assistant","message":\n')   # a line out of its form
    seen = looks(pane)
    assert read(ctx) == Reading("unknown", None, "bad-line") and looks(pane) == seen   # and no look at the pane
    pane.path.write_bytes(whole)
    assert read(ctx) == Reading("pending", Asked(CALL, MADE, (ASKED,), screen=True))   # as it was, with no first look


def test_the_engine_tells_the_reader_of_each_claude_sessions_newest_open_card_of_a_menu(tmp_path, logged):
    other = "2b3c4d5e-1794000700"
    ctx, pane = made(tmp_path, looks=0, rows=[
        card(), card(id="0000000000bb", created=MADE + 3), card(id="0000000000cc", created=MADE + 1),
        card(id="0000000000dd", created=MADE + 9, status="answered"),
        card(id="0000000000ee", created=MADE + 9, snapshot={**MENU, "reply_mode": "text"}),
        card(id="0000000000ff", session=other, created=MADE + 9)])
    assert ctx.pinative._menu_cards == {SID: ("0000000000bb", MADE + 3)}
    ctx.sources.sessions[other] = dataclasses.replace(BASE, id=other, tool="pi", title="pi-work")
    run(ctx.engine.tick())
    assert ctx.pinative._menu_cards == {SID: ("0000000000bb", MADE + 3)}   # a Pi session's card is its own matter
    ctx.sources.router_rows = None                                   # a store that could not be read says nothing
    run(ctx.engine.tick())
    assert ctx.pinative._menu_cards == {SID: ("0000000000bb", MADE + 3)}
    assert events(logged, "engine.menus_failed") == []
    ctx.sources.router_rows = []
    run(ctx.engine.tick())
    assert ctx.pinative._menu_cards == {}


def test_a_gateway_started_anew_gives_the_same_dialog_the_same_item(tmp_path):
    ctx, pane = made(tmp_path)
    ctx.pinative = PiNative(ctx, roots=(), claude_roots=(tmp_path / "claude",))   # nothing kept
    run(ctx.engine.tick())
    assert read(ctx) == Reading("unknown", None, "screen-once")
    assert read(ctx) == Reading("pending", Asked(CALL, MADE, (ASKED,), screen=True))
    before = history(ctx)
    run(ctx.engine.tick())
    assert shown(ctx) == [ID] and history(ctx) == before


def test_the_id_of_a_question_read_under_a_card_is_made_of_the_card_and_the_dialogs_words():
    assert CALL.startswith(claudenative.MENU_CALL + CARD + claudenative.SCREEN_MARK)
    assert claudenative.menu_card(CALL) == CARD
    assert claudenative.menu_card("toolu_r#1") is None and claudenative.menu_card("toolu_q") is None
    others = [claudenative.menu_call("0000000000bb", ASKED),
              claudenative.menu_call(CARD, dataclasses.replace(ASKED, question="Which store, then?")),
              claudenative.menu_call(CARD, dataclasses.replace(ASKED, header="Stores")),
              claudenative.menu_call(CARD, dataclasses.replace(ASKED, options=ASKED.options[:2])),
              claudenative.menu_call(CARD, dataclasses.replace(
                  ASKED, options=(("SQLite", "One file!"), *ASKED.options[1:])))]
    assert len({CALL, *others}) == 6 and claudenative.menu_call(CARD, ASKED) == CALL


# One row, whichever comes first (J91).

def test_the_calls_line_that_comes_late_leaves_the_question_the_one_item_that_it_was(tmp_path, logged):
    ctx, pane = made(tmp_path)
    assert shown(ctx) == [ID]
    before, seen, stored = history(ctx), looks(pane), get_item(ctx.db, ID)
    ctx.clock.t = CTX_NOW + 30
    pane.land()                                                      # the transcript's own line, at last
    for _ in range(3):
        assert read(ctx) == Reading("pending", Asked(CALL, MADE, (ASKED,), screen=True))
        run(ctx.engine.tick())
    assert shown(ctx) == [ID] and get_item(ctx.db, OWN) is None      # no second row
    assert history(ctx) == before and get_item(ctx.db, ID) == stored   # nothing closed, opened or written again
    assert looks(pane) == seen                                       # the record says that it stands: no look
    assert events(logged, "pinative.menu_row_joined") == [{"session": SID, "card": CARD, "late": 35}]   # once
    # and what the next round is judged by is the transcript's own reading, not the one published in its place
    assert ctx.pinative._scripted[SID].asked.call_id == "toolu_q"


def test_the_calls_line_that_comes_with_its_result_closes_the_one_item_and_opens_no_other(tmp_path):
    ctx, pane = made(tmp_path)
    pane.choose(2)                                                   # answered at the terminal: line and result
    assert read(ctx) == NONE
    run(ctx.engine.tick())
    item = get_item(ctx.db, ID)
    assert (item["state"], item["stream"]) == ("resolved_elsewhere", None)
    assert shown(ctx) == [] and get_item(ctx.db, OWN) is None
    read(ctx), run(ctx.engine.tick())
    assert shown(ctx) == [] and get_item(ctx.db, OWN) is None


def test_a_question_asked_again_after_its_line_came_and_was_answered_is_another_item(tmp_path):
    ctx, pane = made(tmp_path)
    pane.land()
    assert read(ctx).asked.call_id == CALL
    pane.choose(1)                                                   # answered at the terminal
    pane.open, pane.call_id, pane.landed = True, "toolu_q2", False   # and asked again, its line late again
    ctx.sources.router_rows = [card(id="0000000000bb")]
    run(ctx.engine.tick())
    assert read(ctx) == Reading("unknown", None, "screen-once")      # nothing of the first is kept
    again = read(ctx)
    assert again.asked.call_id == claudenative.menu_call("0000000000bb", ASKED)
    run(ctx.engine.tick())
    assert get_item(ctx.db, ID)["state"] == "resolved_elsewhere" and shown(ctx) == [native_id(SID, again.asked.call_id)]


def test_a_late_line_of_another_question_than_the_dialogs_is_read_as_the_record_has_it(tmp_path):
    ctx, pane = made(tmp_path)
    other = {**QUESTION, "question": "And which cache?"}
    pane.entries.append(asst(ask("toolu_x", [other]), "msg_x"))
    pane.save()
    reading = read(ctx)
    assert reading.state == "pending" and reading.asked.call_id == "toolu_x" and not reading.asked.screen
    pane.entries.append(said("toolu_x", {other["question"]: "SQLite"}))
    pane.save()
    assert read(ctx) == Reading("unknown", None, "screen-once")      # the screen's again, from its first look
    assert read(ctx).asked.call_id == CALL
    pane.entries.append(asst(ask("toolu_y", [QUESTION, other]), "msg_y"))   # a call of two, the dialog's the first
    pane.save()
    reading = read(ctx)
    assert reading.asked.call_id == "toolu_y" and len(reading.asked.questions) == 2


# The answer: the screen's path, and the record's result.

def test_a_tap_answers_the_dialog_by_arrows_and_the_line_that_comes_with_its_result_confirms_it(tmp_path):
    ctx, pane = made(tmp_path)
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == ["Down", "Enter"] and not pane.open
    assert receipt(ctx)["state"] == "recorded"
    item = get_item(ctx.db, ID)
    assert (item["state"], item["reason"]["code"]) == ("answered", "answered")
    assert pane.entries[-1]["toolUseResult"]["answers"] == {ASKED.question: "Postgres"}
    assert read(ctx) == NONE
    run(ctx.engine.tick())
    assert shown(ctx) == [] and get_item(ctx.db, OWN) is None and get_item(ctx.db, ID)["state"] == "answered"


def test_a_tap_after_the_calls_line_came_is_confirmed_by_that_calls_result(tmp_path):
    ctx, pane = made(tmp_path)
    pane.land()
    read(ctx)
    assert answer(ctx, get_item(ctx.db, ID), "3")[0] == 202
    assert pane.keys == ["Down", "Down", "Enter"] and receipt(ctx)["state"] == "recorded"
    assert get_item(ctx.db, ID)["state"] == "answered" and get_item(ctx.db, OWN) is None


def test_a_remotes_dialog_is_answered_by_ssh_steps(tmp_path):
    ctx, pane = made(tmp_path, far=True)
    assert answer(ctx, get_item(ctx.db, ID), "3")[0] == 202
    assert pane.keys == ["Down", "Down", "Enter"] and receipt(ctx)["state"] == "recorded"


def test_a_screen_that_shows_another_dialog_than_the_item_gets_no_key_and_the_item_says_so(tmp_path):
    ctx, pane = made(tmp_path)
    pane.question = {**QUESTION, "options": [QUESTION["options"][1], QUESTION["options"][0],
                                             QUESTION["options"][2]]}          # the same words in another order
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == []
    not_sent(ctx, "other_box")
    pane.question = {**QUESTION, "options": [{**QUESTION["options"][0], "description": "One file, or two."},
                                             *QUESTION["options"][1:]]}        # a description that is another
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == []
    not_sent(ctx, "other_box")
    pane.question, pane.open = QUESTION, False
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == []
    not_sent(ctx, "no_box")


def test_a_dialog_that_something_is_typed_into_gets_no_key(tmp_path):
    ctx, pane = made(tmp_path)
    pane.drawn = dialog(ASKED.question, "Store", list(ASKED.options), typed="words")
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == []
    not_sent(ctx, "typed_into")


def test_a_record_that_cannot_be_read_or_shows_another_call_gets_no_key(tmp_path):
    ctx, pane = made(tmp_path / "unread")
    pane.path.write_bytes(pane.path.read_bytes() + b'{"type":"assistant","message":\n')   # a line out of its form
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == []
    not_sent(ctx, "no_record")
    ctx, pane = made(tmp_path / "another")
    pane.entries.append(asst(ask("toolu_x", [{**QUESTION, "question": "And which cache?"}]), "msg_x"))
    pane.save()
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == []
    not_sent(ctx, "changed")
    ctx, pane = made(tmp_path / "two")                               # a call of two, the dialog's the first
    pane.entries.append(asst(ask("toolu_y", [QUESTION, {**QUESTION, "question": "And which cache?"}]), "msg_y"))
    pane.save()
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == []
    not_sent(ctx, "changed")
    ctx, pane = made(tmp_path / "script")                            # a script that asks: its dialog is its own
    code = "await tools.AskUserQuestion({questions: []})"
    pane.entries += [repl(code=code), dispatched(code=code), poll()]
    pane.save()
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == []
    not_sent(ctx, "changed")


def test_an_answer_that_the_record_gains_between_the_arrows_and_enter_sends_no_enter(tmp_path):
    ctx, pane = made(tmp_path)

    def answered_meanwhile(key):
        if key == "Down":
            pane.entries += [asst(ask("toolu_q", [QUESTION]), "msg_q"), said("toolu_q", {ASKED.question: "SQLite"})]
            pane.save()
        return False
    pane.on_key = answered_meanwhile
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == ["Down"]
    not_sent(ctx, "arrow_moved", n=2)


def test_a_calls_line_that_comes_between_the_arrows_and_enter_is_the_one_whose_result_confirms(tmp_path):
    ctx, pane = made(tmp_path)

    def landed_meanwhile(key):
        if key == "Down":
            pane.land()
        return False
    pane.on_key = landed_meanwhile
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == ["Down", "Enter"] and receipt(ctx)["state"] == "recorded"


def test_a_call_that_is_gone_from_the_record_between_the_arrows_and_enter_sends_no_enter(tmp_path):
    ctx, pane = made(tmp_path)
    pane.land()
    read(ctx)

    def another_meanwhile(key):
        if key == "Down":
            pane.entries.append(asst(ask("toolu_x", [QUESTION]), "msg_x"))   # the same words, another call's
            pane.save()
        return False
    pane.on_key = another_meanwhile
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == ["Down"]
    not_sent(ctx, "arrow_moved", n=2)


def test_a_stop_at_the_second_read_with_the_pointer_where_it_stood_says_that_an_arrow_was_sent(tmp_path):
    ctx, pane = made(tmp_path)

    def another_meanwhile(key):
        if key == "Up":                                              # Down and Up: the pointer is back on its row
            pane.entries.append(asst(ask("toolu_x", [{**QUESTION, "question": "And which cache?"}]), "msg_x"))
            pane.save()
        return False
    pane.on_key = another_meanwhile
    assert answer(ctx, get_item(ctx.db, ID), "1")[0] == 202
    assert pane.keys == ["Down", "Up"]
    not_sent(ctx, "arrow_sent")


@pytest.mark.parametrize("lands", ["before", "meanwhile"])
def test_once_the_calls_line_has_come_only_that_calls_result_confirms(tmp_path, monkeypatch, lands):
    monkeypatch.setattr(native, "CONFIRM_READS_MOST", 2)
    ctx, pane = made(tmp_path)
    if lands == "before":
        pane.land()
        read(ctx)

    def keyed(key):
        if key == "Down" and lands == "meanwhile":
            pane.land()
        if key == "Enter":                                           # the result of another call of the same words
            pane.entries += [asst(ask("toolu_z", [QUESTION]), "msg_q"), said("toolu_z", {ASKED.question: "Postgres"})]
            pane.save()
        return key == "Enter"
    pane.on_key = keyed
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == ["Down", "Enter"] and receipt(ctx)["state"] == "uncertain"


OLD = [asst(ask("toolu_old", [QUESTION]), "msg_old"), said("toolu_old", {ASKED.question: "Postgres"})]


def test_the_same_question_answered_before_confirms_nothing_of_this_answer(tmp_path, monkeypatch):
    monkeypatch.setattr(native, "CONFIRM_READS_MOST", 2)
    ctx, pane = made(tmp_path, before=OLD)                           # asked and answered once already, so
    assert shown(ctx) == [ID]
    pane.on_key = lambda key: key == "Enter"                         # and this Enter is lost
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == ["Down", "Enter"] and receipt(ctx)["state"] == "uncertain"


@pytest.mark.parametrize("written", [
    lambda: [asst(ask("toolu_q", [QUESTION]), "msg_q"), said("toolu_q", {ASKED.question: "Neither"})],
    lambda: [asst(ask("toolu_q", [{**QUESTION, "question": "Another question?"}]), "msg_q"),
             said("toolu_q", {"Another question?": "Postgres"})],
    lambda: [asst(ask("toolu_q", [QUESTION]), "msg_q"), said("toolu_q", {ASKED.question: "Postgres"}, error=True)],
    lambda: [asst(ask("toolu_q", [QUESTION]), "msg_q"), said("toolu_q", None)],
    lambda: [asst(ask("toolu_q", [QUESTION, {**QUESTION, "question": "And the cache?"}]), "msg_q"),
             said("toolu_q", {ASKED.question: "Postgres"})],
    lambda: [asst(text("Stopped."), "msg_e", stop="end_turn")],                      # no result at all
], ids=["another-option", "another-question", "an-error", "dismissed", "two-questions", "no-result"])
def test_a_result_that_does_not_hold_the_option_for_this_question_is_uncertain(tmp_path, monkeypatch, written):
    monkeypatch.setattr(native, "CONFIRM_READS_MOST", 2)
    ctx, pane = made(tmp_path)
    pane.landed = True                                               # what the answer writes is `written` alone
    pane.result = lambda label: None

    def choose(number):
        pane.entries += written()
        pane.save()
        pane.open = False
    pane.choose = choose
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == ["Down", "Enter"] and receipt(ctx)["state"] == "uncertain"


def test_a_typed_answer_is_not_taken_and_the_audit_holds_no_word_of_the_dialog(tmp_path):
    ctx, pane = made(tmp_path)
    status, body = reply(ctx, "Teal", ID)
    assert body["error"]["code"] == "not_answerable" and pane.keys == []
    assert answer(ctx, get_item(ctx.db, ID), "1")[0] == 202
    records = [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit ORDER BY seq")]
    assert "SQLite" not in json.dumps(records) and "index" not in json.dumps(records)
    assert [one["status"] for one in records if one["op"] == "native-answer"] == ["calling", "answered"]


def test_auto_approve_never_answers_a_question_read_under_a_card():
    yes_no = Question("Shall the index be rebuilt?", "Index", (("Approve", None), ("Decline", None)), False)
    session = dataclasses.replace(BASE, id=SID, tool="claude", tmux_session=NAME)

    def item(call_id, screen):
        return shape_claude_ask(session, Asked(call_id, MADE, (yes_no,), screen=screen), positron_hosts=(),
                                first_seen=CTX_NOW)
    assert ownsubmit.approve_only(item("toolu_q", False)) == "1"     # the same question by the transcript's line
    assert ownsubmit.approve_only(item(claudenative.menu_call(CARD, yes_no), True)) is None


# What the record holds of its calls.

def test_every_call_of_the_conversation_is_given_with_what_came_of_it():
    two = [QUESTION, {**QUESTION, "question": "And the cache?"}]
    found = claudenative.asks_of(lines(
        prompt(), asst(ask("toolu_a", [QUESTION]), "m1"), said("toolu_a", {ASKED.question: "SQLite"}),
        asst(ask("toolu_s", [QUESTION]), "m2", sidechain=True),      # a sidechain's: none of the conversation's
        asst(ask("toolu_b", two), "m3"), said("toolu_b", None, error=True),
        asst(ask("toolu_c", [QUESTION]), "m4")))
    assert list(found) == ["toolu_a", "toolu_b", "toolu_c"]
    assert found["toolu_a"] == (Asked("toolu_a", found["toolu_a"][0].asked_at, (dataclasses.replace(
        ASKED, options=(("SQLite", "One file."), ("Postgres", None), ("Neither", "Keep the flat files."))),)),
        {"answers": {ASKED.question: "SQLite"}, "error": False})
    assert len(found["toolu_b"][0].questions) == 2 and found["toolu_b"][1] == {"answers": None, "error": True}
    assert found["toolu_c"][1] is None                               # pending still
    for call_id, (_, came) in found.items():
        assert came == claudenative.result_of(lines(
            prompt(), asst(ask("toolu_a", [QUESTION]), "m1"), said("toolu_a", {ASKED.question: "SQLite"}),
            asst(ask("toolu_b", two), "m3"), said("toolu_b", None, error=True),
            asst(ask("toolu_c", [QUESTION]), "m4")), call_id)
    assert claudenative.asks_of([b"not json", b'{"type":"assistant"}', *lines(prompt())]) == {}
