"""John's answer to a Pi session's question whose box has the row that turns a comment on, where the window of
its list does not show that row (the contracts' C8.15; CC-184): the row's state is SEEN before any Enter, by the
digit 1 and one Up, which change nothing, and a row that is ticked, or that cannot be seen, gets no Enter. The
terminal is scripted and drawn as the real one was captured (`tests.piboxes`, held to
`fixtures/pi_comment_box.json` by `tests/test_pibox_comment.py`) and moved as pi-ask-user's own handler moves it;
the session's file is a real file of the test's."""
import pytest

from agent_inbox.engine import Engine
from agent_inbox.executors import native, pibox
from agent_inbox.executors.native import REMOTE_STEP, remote_step_argv
from agent_inbox.readers.pinative import judge
from agent_inbox.store import get_item
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, enrol, kept_as, make_ctx, run
from tests.piboxes import BAR, HELP_OPENED, RULE
from tests.test_form_answer import PI_ID as BATCH_ID
from tests.test_form_answer import tap
from tests.test_form_typed import TypedBatch
from tests.test_form_typed import reply as batch_reply
from tests.test_native_answer import (CLIO, ID, PANE, Catalog, Reader, answer, answered, receipt, records, state,
                                      stopped)
from tests.test_native_answer_tall import roomed
from tests.test_piasks import PI, SID
from tests.test_pinative import assistant, ask, header, lines
from tests.test_typed_answer import TEXT, Editing, freeform, reply
from tests.test_typed_answer import records as typed_records

QUESTION = "Which store shall the index use?"
WORDS = "It is read by every tick and written by the sweeper alone, so it decides how long a tick waits. "
OPTIONS = [{"title": "SQLite", "description": "One file. " + WORDS * 12},
           {"title": "Postgres", "description": "The server. " + WORDS * 2},
           {"title": "Both", "description": "Each. " + WORDS * 2},
           {"title": "Neither", "description": "Keep it. " + WORDS * 12}]
CONTEXT = "Point one. " * 60


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)


class Commenting(Editing):
    """`Editing`, with the row that turns a comment on between the options and the typed answer's row, as
    pi-ask-user's own handler works it (`WrappedSingleSelectList.handleInput`, `confirm`): Up and Down go round
    all the rows; Enter on the comment's row ticks or unticks it and submits nothing; Enter on an option while
    the row is ticked opens the comment's editor and writes no result. `tick` is the test's own hand, the ctrl+g
    that the gateway never sends. `typed_row` false is a call that says `allowFreeform` false."""

    def __init__(self, root, *, typed_row=True, comment_row=True, call_typed=None, **more):
        super().__init__(root, **more)
        self.typed_row, self.comment_row, self.ticked, self.commenting = typed_row, comment_row, False, False
        self.drawn.update(comment=False if comment_row else None, freeform=typed_row)
        if not (typed_row if call_typed is None else call_typed):   # what the call's record says of a typed answer
            self.entries[-1] = assistant(ask(self.call_id, question=self.question, options=self.options,
                                             allowFreeform=False))
            self.save()

    def tick(self):
        self.ticked = not self.ticked
        self.drawn["comment"] = self.ticked

    def shown(self):
        if self.open and self.commenting:                            # the comment's editor, as it was captured
            body = [" " + self.question, "", " Selected option:", " " + self.options[self.selected]["title"], "",
                    RULE * 76, "", RULE * 76, "", " enter submit/skip \u2022 esc back"]
            return ["", f"\u256d{RULE} ask_user {RULE * 67}\u256e", *(f"{BAR} {line:<76} {BAR}" for line in body),
                    f"\u2570{RULE * 78}\u256f"]
        return super().shown()

    def press(self, key):
        if isinstance(key, tuple) or not self.open or self.editing or self.commenting \
                or key not in ("Up", "Down", "Enter"):
            return super().press(key)
        count = len(self.options)
        if key == "Enter" and (self.query or (self.selected < count and not self.ticked)):
            return super().press(key)                                # an option, chosen as in any box
        self.keys.append(key)
        if self.on_key is not None and self.on_key(key):
            return
        rows = count + self.comment_row + self.typed_row
        if key in ("Up", "Down"):
            self.selected = (self.selected + (1 if key == "Down" else -1)) % rows
        elif self.comment_row and self.selected == count:
            self.tick()                                              # Enter on the comment's row
        elif self.selected >= count:
            self.editing = True                                      # Enter on the typed answer's row
        else:
            self.commenting = True                                   # Enter on an option, the comment turned on

    async def remote(self, argv, *, stdin=None, timeout, env=None, max_stdout=None):
        words = argv[10:]
        if stdin == REMOTE_STEP and words and words[0] in ("up", "down"):   # the arrow's step of another host
            self.calls.append((list(argv), stdin))
            assert argv == remote_step_argv("builder@clio", *words) and words[1:] == [PI.tmux_session, PANE]
            self.press(words[0].capitalize())
            return answered({"state": "seen", "screen": [*self.look(), ""]})
        return await super().remote(argv, stdin=stdin, timeout=timeout, env=env, max_stdout=max_stdout)


def made(tmp_path, session=PI, *, rows=24, options=OPTIONS, **pane):
    """A context whose engine has made the item of the open call, the pane a `Commenting` one of `rows` rows under
    Pi's full screen (`roomed`): `(ctx, pane, item)`."""
    ctx = make_ctx(tmp_path / "state")
    scripted = Commenting(tmp_path / "pi", question=QUESTION, options=options, context=CONTEXT, **pane)
    scripted.chosen, scripted.result = scripted.result, None
    scripted.result = lambda said: (freeform(scripted.call_id, said) if scripted.editing else scripted.chosen(said))
    ctx.catalog, ctx.pinative = Catalog(session), Reader((tmp_path / "pi",))
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.pinative.now = {SID: (judge(lines(*scripted.entries), whole=True), CTX_NOW)}
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    return ctx, roomed(scripted, rows), get_item(ctx.db, ID)


def seen(pane):
    got = pibox.read_box(pane.shown())
    return None if got is None else ([row.number for row in got.rows], got.at, got.window, got.comment)


# An option, chosen once the comment's row was seen unticked.

def test_the_first_look_shows_one_option_of_six_rows_and_neither_row_after_the_options(tmp_path):
    ctx, pane, item = made(tmp_path)
    assert seen(pane) == ([1], 1, 6, None) and not any(line.startswith("\u2570") for line in pane.shown())
    assert pibox.fits(pibox.read_box(pane.shown()), ctx.pinative.readings()[SID][0].asked) == pibox.UNSEEN
    assert item["marks"]["needs_pane"] is None and all(option["enabled"] for option in item["options"])


@pytest.mark.parametrize("choice", ["1", "2", "3", "4"])
def test_an_option_is_chosen_after_the_digit_1_and_one_up_showed_the_comments_row_unticked(tmp_path, choice):
    ctx, pane, item = made(tmp_path)
    looked = []
    pane.on_key = lambda key: looked.append((key, seen(pane))) and None
    answer(ctx, item, choice)
    assert pane.keys == ["1", "Up", choice, "Enter"]                 # and no other option's digit to prove it live
    assert receipt(ctx)["state"] == "recorded" and state(ctx) == ("answered", None, "answered")
    assert pane.entries[-1]["message"]["content"][0]["text"] == f"User answered: {OPTIONS[int(choice) - 1]['title']}"
    # What stood when each key was sent: option 1; option 1 still; the list's last rows, the comment's unticked
    assert [key for key, _ in looked][:4] == ["1", "Up", choice, "Enter"]
    assert looked[1][1] == ([1], 1, 6, None) and looked[2][1] == ([None, None], 6, 6, False)
    assert looked[3][1][1] == int(choice) and looked[3][1][3] is None      # the option's own row, the tick unseen again
    assert [(one["status"], one.get("digits"), one.get("arrows")) for one in records(ctx)] == [
        ("calling", None, None), ("answered", 2, 1)]


def test_a_ticked_row_seen_after_up_gets_no_further_key(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.tick()                                                      # ctrl+g at the terminal, before the answer
    assert seen(pane) == ([1], 1, 6, None)                           # and nothing on the screen says so
    answer(ctx, item, "2")
    assert seen(pane) == ([None, None], 6, 6, True) and pane.ticked and pane.open
    stopped(ctx, pane, "typed_into", keys=["1", "Up"])               # no digit of the option, and no Enter
    assert "something is typed in the question's box" in receipt(ctx)["text"]
    assert [(one["status"], one["reason"], one.get("digits"), one.get("arrows")) for one in records(ctx)] == [
        ("calling", None, None, None), ("not_sent", "typed_into", 1, 1)]


def test_a_row_ticked_between_the_look_and_the_options_digit_is_refused_where_it_is_seen(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.on_key = lambda key: pane.tick() if key == "4" else None     # a hand at the terminal, as the digit goes
    pane.selected = 3
    answer(ctx, item, "4")
    # Option 4 stands alone in its window: the tick is out of sight, and this is the one thing no look can tell.
    assert pane.keys == ["1", "Up", "4", "Enter"] and pane.commenting and pane.open
    assert receipt(ctx)["state"] != "recorded"                       # the record confirms nothing: never a success
    assert state(ctx)[0] != "answered"


def test_a_list_with_one_row_of_room_cannot_show_the_row_and_the_line_says_answer_at_the_terminal(tmp_path):
    ctx, pane, item = made(tmp_path, max_rows=3)
    assert seen(pane) == ([1], 1, 6, None)
    answer(ctx, item, "2")
    assert seen(pane) == ([None], 6, 6, None)                        # `Type something.` alone: the row over it unseen
    stopped(ctx, pane, "at_terminal", keys=["1", "Up"])
    assert receipt(ctx)["text"].startswith("Answered 2, not delivered yet: answer at the terminal") \
        or "answer at the terminal" in receipt(ctx)["text"]


def test_an_up_that_does_not_move_the_pointer_gets_no_further_key(tmp_path):
    ctx, pane, item = made(tmp_path)
    real = pane.press

    def deaf(key):                                                   # a terminal that drops the arrow
        if key == "Up":
            pane.keys.append(key)
        else:
            real(key)
    pane.press = deaf
    answer(ctx, item, "3")
    assert pane.keys == ["1", "Up"]
    pane.keys, pane.press = [], real
    stopped(ctx, pane, "arrow_stuck")


def test_a_last_row_that_is_no_comments_row_is_not_what_the_look_must_show(tmp_path):
    # A box of five rows whose call says that it takes no typed answer: the count says a comment's row, and Up
    # shows `Type something.` instead. Whatever it is, it is not the row whose state was owed.
    ctx, pane, item = made(tmp_path, comment_row=False, call_typed=False)
    assert seen(pane) == ([1], 1, 5, None)
    answer(ctx, item, "2")
    assert seen(pane) == ([None], 5, 5, None) and pane.open          # the typed row, which that call has none of
    stopped(ctx, pane, "arrow_sent", keys=["1", "Up"])


def test_a_box_whose_rows_are_fewer_after_up_shows_no_comments_row_and_gets_no_enter(tmp_path):
    ctx, pane, item = made(tmp_path)

    def other(key):                                                  # the box under the keys becomes one of five rows
        if key == "Up":
            pane.comment_row = False
            pane.drawn["comment"] = None
    pane.on_key = other
    answer(ctx, item, "2")
    assert seen(pane) == ([None], 5, 5, None)                        # a typed row, the fifth of five, and no tick box
    stopped(ctx, pane, "at_terminal", keys=["1", "Up"])


def test_a_box_that_gains_a_row_after_the_first_look_is_not_the_calls_any_more(tmp_path):
    ctx, pane, item = made(tmp_path, comment_row=False)              # five rows, and no row was owed a look
    assert seen(pane) == ([1], 1, 5, None)

    def grown(key):
        if key == "2":
            pane.comment_row = True
            pane.drawn["comment"] = False
    pane.on_key = grown
    answer(ctx, item, "2")
    assert seen(pane) == ([2, 3], 2, 6, None)                        # a comment's row now, which no look has seen
    assert pane.keys == ["2"] and pane.open and receipt(ctx)["state"] != "recorded"


def test_a_row_seen_unticked_at_the_first_look_needs_no_keys_of_its_own(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.selected = 5                                                # the pointer on `Type something.`
    assert seen(pane) == ([None, None], 6, 6, False)
    answer(ctx, item, "2")
    assert pane.keys == ["2", "Enter"] and receipt(ctx)["state"] == "recorded"


def test_a_row_seen_ticked_at_the_first_look_gets_no_key(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.selected = 5
    pane.tick()
    answer(ctx, item, "2")
    stopped(ctx, pane, "typed_into")


def test_a_call_with_no_typed_row_has_the_comments_row_last_and_up_lands_on_it(tmp_path):
    ctx, pane, item = made(tmp_path, typed_row=False)
    assert seen(pane) == ([1], 1, 5, None)
    looked = []
    pane.on_key = lambda key: looked.append(pibox.read_box(pane.shown())) and None
    answer(ctx, item, "3")
    assert pane.keys == ["1", "Up", "3", "Enter"] and receipt(ctx)["state"] == "recorded" and not pane.ticked
    assert pibox.on_comment(looked[2]) and (looked[2].at, looked[2].window, looked[2].comment) == (5, 5, False)


@pytest.mark.parametrize("fault,keys,why", [
    (None, ["1", "Up", "3", "Enter"], None),                         # the next key is the option's digit; then Enter
    ("ticked", ["1", "Up"], "typed_into"),                           # the row found ticked: nothing follows
    ("digit lost", ["1", "Up", "3"], "wrong_row"),                   # the digit sent and dropped: the pointer stays
    ("digit fails", ["1", "Up"], "wrong_row"),                       # its command fails; the looks show the row still
    ("look fails", ["1", "Up"], "arrow_sent"),                       # the look after Up fails
    ("record gone", ["1", "Up", "3"], "digit_typed"),                # the call answered elsewhere before Enter
])
def test_from_the_comments_row_only_the_options_digit_follows_and_a_stop_sends_nothing(tmp_path, fault, keys, why):
    """The coordinator's condition on CC-184: a call with no typed row leaves the pointer ON the comment's row
    after Up, where Enter and Space would tick it. The pane itself fails the case on any key but a digit while
    the pointer stands there, whatever the path."""
    ctx, pane, item = made(tmp_path, typed_row=False)
    count, real, there = len(OPTIONS), None, []
    if fault == "ticked":
        pane.tick()
    real = pane.press

    def watched(key):
        if pane.open and pane.selected == count:                     # the pointer is on the comment's row
            there.append(key)
            assert key in "123456789", f"a key that is no digit, from the comment's row: {key}"
        if fault == "digit lost" and key == "3":
            pane.keys.append(key)
            return
        real(key)
        if key == "Up" and fault in ("digit fails", "look fails"):
            pane.fail = {"digit"} if fault == "digit fails" else {"look"}
        if key == "3" and fault == "record gone":
            pane.entries.append(pane.chosen("SQLite"))
            pane.save()
    pane.press = watched
    ticked = pane.ticked
    answer(ctx, item, "3")
    assert pane.keys == keys and pane.ticked is ticked               # and the row is as it was found
    assert there == [key for key in keys[2:3]]                       # at the most one key from there: the digit
    if why is None:
        assert receipt(ctx)["state"] == "recorded"
    else:
        assert receipt(ctx)["state"] != "recorded" and receipt(ctx)["code"] in (why, "moved"), receipt(ctx)
        assert pane.selected == (count if len(keys) == 2 or fault == "digit lost" else 2)    # where it was left
    for key in ("Space", " ", "C-g", "Escape", "Tab"):
        with pytest.raises(ValueError):
            native.key_argv(PANE, key)                               # nor is there a command for such a key at all


def test_a_row_on_the_screen_at_the_first_look_gets_the_commands_of_any_answer_and_no_other(tmp_path):
    # The coordinator's condition: with the comment's row already seen, the path is the one that stood before.
    from agent_inbox.executors.native import key_argv, look_argv, target_of
    for name, selected, wanted, digits in (("last", 5, "2", ["2"]), ("on", 4, "3", ["3"])):
        ctx, pane, item = made(tmp_path / name)
        pane.selected = selected                                     # the pointer on the typed row, or on the comment's
        assert seen(pane)[3] is False
        answer(ctx, item, wanted)
        assert pane.keys == [*digits, "Enter"] and receipt(ctx)["state"] == "recorded"
        assert [argv for argv, _ in pane.calls] == [
            look_argv(target_of(PI.tmux_session)), key_argv(PANE, wanted), look_argv(PANE), key_argv(PANE, "Enter")]
    ctx, pane, item = made(tmp_path / "whole", rows=70, max_rows=60) # every row on the screen: the proving digit too
    answer(ctx, item, "1")
    assert [argv for argv, _ in pane.calls] == [
        look_argv(target_of(PI.tmux_session)), key_argv(PANE, "2"), look_argv(PANE), key_argv(PANE, "1"),
        look_argv(PANE), key_argv(PANE, "Enter")]


def test_a_box_with_its_context_open_is_answered_the_same(tmp_path):
    ctx, pane, item = made(tmp_path, opened=24, keys=HELP_OPENED)
    shown = pane.shown()
    at = next(index for index, line in enumerate(shown) if "(1/6)" in line)
    assert "type filter" in shown[at + 1]                            # the keys right under the window's line
    answer(ctx, item, "4")
    assert pane.keys == ["1", "Up", "4", "Enter"] and receipt(ctx)["state"] == "recorded"


def test_a_session_of_another_host_is_answered_by_one_ssh_command_a_step(tmp_path):
    ctx, pane, item = made(tmp_path, CLIO)
    answer(ctx, item, "3")
    assert pane.keys == ["1", "Up", "3", "Enter"] and receipt(ctx)["state"] == "recorded"
    steps = [argv[10] for argv, stdin in pane.calls if stdin == REMOTE_STEP]
    assert steps == ["look", "digit", "up", "digit", "enter"]
    assert pane.calls[[argv[10] for argv, _ in pane.calls].index("up")][0][10:] == ["up", PI.tmux_session, PANE]


def test_the_same_question_on_a_pane_tall_enough_shows_every_row_and_needs_no_look_of_its_own(tmp_path):
    ctx, pane, item = made(tmp_path, rows=70, max_rows=60)
    assert seen(pane) == ([1, 2, 3, 4, None, None], None, None, False)
    answer(ctx, item, "1")
    assert pane.keys == ["2", "1", "Enter"] and receipt(ctx)["state"] == "recorded"   # as before CC-184


# His own words.

def test_his_words_go_by_the_same_keys_as_ever_and_the_up_is_the_look(tmp_path):
    ctx, pane, item = made(tmp_path)
    assert item["escapes"]["reply"]["enabled"] is True
    looked = []
    pane.on_key = lambda key: looked.append((key, seen(pane))) and None
    assert reply(ctx, TEXT, ID)[0] == 202
    assert pane.keys == ["2", "1", "Up", "Enter", ("type", TEXT), "Enter"] and not pane.open
    assert receipt(ctx)["state"] == "recorded"
    assert looked[3] == ("Enter", ([None, None], 6, 6, False))       # the first Enter: the typed row, the tick off
    assert pane.entries[-1]["message"]["details"]["response"] == {"kind": "freeform", "text": TEXT}
    assert [(one["status"], one.get("typed")) for one in typed_records(ctx)] == [("calling", None),
                                                                                 ("answered", len(TEXT))]


def test_his_words_go_where_the_row_was_seen_unticked_before_it_went_out_of_sight(tmp_path):
    ctx, pane, item = made(tmp_path, max_rows=3)                     # one row of room
    pane.selected = 4                                                # the pointer ON the comment's row: it is seen
    assert seen(pane) == ([None], 5, 6, False)
    assert reply(ctx, TEXT, ID)[0] == 202
    assert pane.keys == ["1", "Up", "Enter", ("type", TEXT), "Enter"] and receipt(ctx)["state"] == "recorded"


def test_his_words_are_not_typed_where_the_row_is_ticked(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.tick()
    assert reply(ctx, TEXT, ID)[0] == 202
    assert pane.keys == ["2", "1", "Up"] and not pane.editing and pane.open
    assert state(ctx) == kept_as(receipt(ctx), "typed_into")


def test_his_words_are_not_typed_where_the_row_cannot_be_seen(tmp_path):
    ctx, pane, item = made(tmp_path, max_rows=3)
    assert reply(ctx, TEXT, ID)[0] == 202
    assert pane.keys == ["2", "1", "Up"] and not pane.editing and pane.open
    assert state(ctx) == kept_as(receipt(ctx), "at_terminal")


# A batch's page.

BATCH = [{"question": QUESTION, "context": "It is the scratch one.", "options": OPTIONS},
         {"question": "And the log?", "options": [{"title": "A file"}, {"title": "The store"}]}]


class CommentBatch(TypedBatch):
    """`TypedBatch`, each page with the comment's row as `Commenting` has it, one tick for the page shown."""

    def __init__(self, root, **more):
        super().__init__(root, **more)
        self.ticked, self.max_rows = False, 12

    def shown(self):
        if not self.open or self.page is None or self.editing:
            return super().shown()
        from tests.piboxes import batch_title, box
        from tests.piboxes import screen as pi_screen
        asked, options = self.drawable()[self.page]
        return pi_screen(box(asked, options, selected=self.selected, width=self.width, query=self.query,
                             title=batch_title(self.answered(), self.page), freeform=self.freeform(),
                             comment=self.ticked, context=CONTEXT, max_rows=self.max_rows))

    def press(self, key):
        if isinstance(key, tuple) or not self.open or self.page is None or self.editing \
                or key not in ("Up", "Down", "Enter"):
            return super().press(key)
        count = len(self.questions[self.page]["options"])
        rows = count + 1 + self.freeform()
        if key == "Enter" and (self.query or (self.selected < count and not self.ticked)):
            self.keys.append(key)
            if not (self.on_key is not None and self.on_key(key)):
                self.pick(self.selected + 1)
            return
        self.keys.append(key)
        if self.on_key is not None and self.on_key(key):
            return
        if key in ("Up", "Down"):
            self.selected = (self.selected + (1 if key == "Down" else -1)) % rows
        elif self.selected == count:
            self.ticked = not self.ticked
        elif self.selected > count:
            self.editing = True


def made_batch(tmp_path):
    ctx = make_ctx(tmp_path / "state")
    scripted = CommentBatch(tmp_path / "pi", questions=BATCH, width=80)
    ctx.catalog, ctx.pinative = Catalog(PI), Reader((tmp_path / "pi",))
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: PI}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.pinative.now = {SID: (judge(lines(header(), *scripted.entries[1:]), whole=True), CTX_NOW)}
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    return ctx, scripted


def page_seen(pane):
    got = pibox.read_batch(pane.shown()).box
    return [row.number for row in got.rows], got.at, got.window, got.comment


def test_a_batchs_page_is_answered_after_the_same_look_and_the_next_page_as_ever(tmp_path):
    ctx, pane = made_batch(tmp_path)
    assert page_seen(pane) == ([1], 1, 6, None)
    assert tap(ctx, "3", BATCH_ID) == 202
    assert pane.keys == ["1", "Up", "3", "Enter"] and pane.page == 1 and pane.answers[0] == "Both"
    pane.keys.clear()
    assert page_seen(pane) == ([1, 2, None, None], None, None, False)     # the second page shows every row
    assert tap(ctx, "2", BATCH_ID) == 202
    # the page's own two keys, and then the gateway's own Enter on the review (`ownsubmit`)
    assert pane.keys == ["2", "Enter", "Enter"] and not pane.open and pane.answers == ["Both", "The store"]


def test_a_batchs_page_whose_row_is_ticked_gets_no_enter(tmp_path):
    ctx, pane = made_batch(tmp_path)
    pane.ticked = True
    assert tap(ctx, "3", BATCH_ID) == 202
    assert pane.keys == ["1", "Up"] and pane.page == 0 and pane.answers[0] is None
    assert receipt(ctx)["code"] == "typed_into"


def test_his_words_are_not_typed_on_a_batchs_page_whose_row_is_ticked(tmp_path):
    ctx, pane = made_batch(tmp_path)
    pane.ticked = True
    assert batch_reply(ctx, TEXT, BATCH_ID)[0] == 202
    assert pane.keys == ["2", "1", "Up"] and not pane.editing and receipt(ctx)["code"] == "typed_into"


def test_his_words_are_not_typed_on_a_batchs_page_whose_row_cannot_be_seen(tmp_path):
    ctx, pane = made_batch(tmp_path)
    pane.max_rows = 3                                                # one row of room: the typed row comes up alone
    assert batch_reply(ctx, TEXT, BATCH_ID)[0] == 202
    assert pane.keys == ["2", "1", "Up"] and not pane.editing and receipt(ctx)["code"] == "at_terminal"
    assert page_seen(pane) == ([None], 6, 6, None)


def test_his_words_reach_a_batchs_page_through_a_window_that_hid_both_rows(tmp_path):
    ctx, pane = made_batch(tmp_path)
    assert batch_reply(ctx, TEXT, BATCH_ID)[0] == 202
    assert pane.keys == ["2", "1", "Up", "Enter", ("type", TEXT), "Enter"]
    assert pane.page == 1 and pane.answers[0] == TEXT and pane.kinds[0] == "freeform"
