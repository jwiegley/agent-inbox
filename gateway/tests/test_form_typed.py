"""John's own words as the answer to one question of a session's call of several (the contracts' C8.18, "A typed
answer on a step", and C8.19; his words of 2026-12-03: "there's no way for me to respond by providing a more
free-form answer"). The item's Reply on a question's step is enabled, via `native-text`, where that question's own
dialog has the row of a typed answer; the gateway types the line there, the dialog goes on to its next question or
its review, the item comes back at that step as after a chosen option, and the review shows his words. The
terminals are scripted, as `test_form_answer`'s and `test_typed_answer`'s are; the records are real files."""
import dataclasses
import json
import uuid

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.engine import Engine
from agent_inbox.executors import claudebox, native, ownsubmit, pibox
from agent_inbox.formsteps import Progress, fit, read_forms, typed_of, write_form
from agent_inbox.readers import claudenative, pinative
from agent_inbox.readers.claudenative import Question
from agent_inbox.readers.pinative import batch_result_of, judge
from agent_inbox.receipts import GATEWAY_DEVICE
from agent_inbox.shape.claudeask import shape_claude_ask
from agent_inbox.shape.piask import NATIVE_TEXT, shape_pi_ask
from agent_inbox.store import get_item, txn
from agent_inbox.vocab import NATIVE_NOT_SENT, RECEIPTS, REVIEW_ASK, TYPED_ANSWER
from tests.claudeboxes import review as claude_review
from tests.claudeboxes import screen, tabbed
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, client_for, enrol, kept_as, make_ctx, run, settled, signed, until
from tests.piboxes import BATCH_EDITOR_KEYS, batch_review, batch_title, box, editor
from tests.piboxes import screen as pi_screen
from tests.test_claude_answer import NAME, Reader, said
from tests.test_claudeasks import CLAUDE
from tests.test_claudenative import BASE, CLAUDE_ID, SID, lines
from tests.test_form_answer import BATCH, COLOUR, ID, PI_ID, SIZE, Batch, Tabbed
from tests.test_native_answer import Catalog
from tests.test_native_answer import Reader as PiReader
from tests.test_native_forms import ASKED
from tests.test_native_forms import BATCH as ASKED_BATCH
from tests.test_own_submit import tap
from tests.test_piasks import PI
from tests.test_piasks import SID as PI_SID
from tests.test_pinative import batch_result
from tests.test_pinative import lines as pi_lines
from tests.test_typed_answer import Editing, Typing

TEXT = "Teal, the one from the mock-up"
REPLY_ON = {"enabled": True, "via": NATIVE_TEXT, "reason": None}
REPLY_OFF = {"enabled": False, "via": None, "reason": TYPED_ANSWER}
REVIEW = {"step": 3, "steps": 3, "review": True}


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)


PLAIN_SIZE = {**SIZE, "options": [{"label": "Small", "description": "Compact."},
                                  {"label": "Large", "description": "Full."}]}


class TypedTabs(Typing, Tabbed):
    """`Tabbed`, each tab with the typed answer's row of the dialog of one question, worked as `Typing` works it:
    while the pointer is on it every character typed is its text, and Enter there answers the tab's question with
    the text, ticks the tab and shows the next, as Enter on an option does. A tab whose options have previews
    has no such row."""

    def own(self):
        options = self.questions[self.tab]["options"]
        return None if any(option.get("preview") for option in options) else len(options) + 1

    def on_review(self):
        return self.tab == len(self.questions)

    def shown(self):
        if not self.open or self.drawn is not None or self.on_review():
            return Tabbed.shown(self)
        return screen(tabbed(self.drawable(), self.ticked, self.tab, pointer=self.pointer, typed=self.typed))

    def press(self, key):
        on_row = self.open and not self.on_review() and self.pointer == self.own()
        if key in ("Down", "Up") and on_row and self.typed:
            self.at_end = False
        if key == "Enter" and on_row:
            self.keys.append(key)
            if not (self.on_key is not None and self.on_key(key)) and self.typed:
                self.answers[self.tab] = self.typed
                self.ticked[self.tab] = True
                self.tab, self.pointer, self.typed, self.at_end = self.tab + 1, 1, "", True
            return
        if key == "BSpace":
            self.keys.append(key)
            if not (self.on_key is not None and self.on_key(key)) and on_row and self.at_end:
                self.typed = self.typed[:-1]
            return
        Tabbed.press(self, key)

    def type(self, text):
        self.keys.append(("type", text))
        if (self.on_key is not None and self.on_key(("type", text))) or not self.open:
            return
        if self.on_review() or self.pointer != self.own():           # not the typed row: a digit answers at once
            for char in text:
                if char in "123456789" and not self.on_review() \
                        and int(char) <= len(self.questions[self.tab]["options"]):
                    self.pick(int(char))
            return
        text = text if self.mangle is None else self.mangle(text)
        self.typed = self.typed + text if self.at_end else text + self.typed


class TypedBatch(Editing, Batch):
    """`Batch`, each page with the typed answer's row and its editor, worked as `Editing` works them
    (`AskComponent`, which a batch's page is): Up and Down move the pointer and wrap, the typed answer's row the
    last; Enter there opens the page's editor and submits nothing; in the editor every character is text, and
    Enter records the text as the page's answer, of the kind `freeform`, and shows the next page with no answer,
    or the review. A question that says `allowFreeform` false has no such row."""

    def __init__(self, root, **more):
        super().__init__(root, **more)
        self.kinds = [None] * len(self.questions)
        self.result = lambda answers: batch_result(self.call_id, tuple(
            {"status": "answered", "response": {"kind": "freeform", "text": one}} if kind == "freeform" else (one,)
            for one, kind in zip(answers, self.kinds)))

    def freeform(self):
        return self.questions[self.page].get("allowFreeform") is not False

    def shown(self):
        if not self.open or self.page is None:
            return Batch.shown(self)
        asked, options = self.drawable()[self.page]
        title = batch_title(self.answered(), self.page)
        if self.editing:
            return pi_screen(editor(asked, self.text, width=self.width, title=title, keys=BATCH_EDITOR_KEYS))
        return pi_screen(box(asked, options, selected=self.selected, width=self.width, query=self.query,
                             title=title, freeform=self.freeform()))

    def press(self, key):
        if isinstance(key, tuple):
            self.keys.append(key)
            if (self.on_key is not None and self.on_key(key)) or not self.open or self.page is None:
                return
            text = key[1] if self.mangle is None else self.mangle(key[1])
            if self.editing:
                self.text += text
            else:
                self.query, self.selected = self.query + text, 0
            return
        if not self.open or self.page is None or key not in ("Up", "Down", "Enter", "BSpace") \
                or (key == "BSpace" and not self.editing):
            return Batch.press(self, key)
        self.keys.append(key)
        if self.on_key is not None and self.on_key(key):
            return
        rows = len(self.questions[self.page]["options"]) + self.freeform()
        if self.editing:
            if key == "BSpace":
                self.text = self.text[:-1]
            elif key == "Enter" and self.text.strip():
                self.answers[self.page], self.kinds[self.page] = self.text.strip(), "freeform"
                later = [index for index, one in enumerate(self.answers) if one is None]
                self.page, self.selected, self.editing, self.text = (later[0] if later else None), 0, False, ""
        elif key in ("Up", "Down"):
            self.selected = (self.selected + (1 if key == "Down" else -1)) % rows
        elif self.freeform() and self.selected == rows - 1 and not self.query:
            self.editing = True                                      # Enter on the typed answer's row
        else:
            self.keys.pop()
            Batch.press(self, key)


def made(tmp_path, *, questions=(COLOUR, PLAIN_SIZE)):
    """A context whose engine has made the item of a Claude session's open call of two questions, each plain, with
    the typed answer's row, unless `questions` are given: `(ctx, pane)`."""
    ctx = make_ctx(tmp_path / "state")
    scripted = TypedTabs(tmp_path / "claude", questions=questions)
    session = dataclasses.replace(BASE, id=SID, tool="claude", title="claude-work", group="Personal",
                                  status="waiting", tmux_session=NAME, claude_session_id=CLAUDE_ID,
                                  transcript_path=str(scripted.path))
    ctx.catalog, ctx.pinative = Catalog(session), Reader(tmp_path / "claude")
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.pinative.now = {SID: (claudenative.judge(lines(*scripted.entries), whole=True), CTX_NOW)}
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    return ctx, scripted


def made_pi(tmp_path, **pane):
    """The same for a Pi session's batch of two questions."""
    ctx = make_ctx(tmp_path / "state")
    scripted = TypedBatch(tmp_path / "pi", **pane)
    ctx.catalog, ctx.pinative = Catalog(PI), PiReader((tmp_path / "pi",))
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.sources = FakeSources(now=CTX_NOW, sessions={PI_SID: PI}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.pinative.now = {PI_SID: (judge(pi_lines(*scripted.entries), whole=True), CTX_NOW)}
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    return ctx, scripted


def reply(ctx, text, item_id=ID, *, hold_ms=0):
    """His Reply to the item as it now stands, through the signed call (C3.3): `(status, body)`, once its outcome
    is written and every answer of the gateway's own that it set off has ended."""
    item = get_item(ctx.db, item_id)
    ctx.answer_id = str(uuid.uuid4())
    body = {"message_id": ctx.answer_id, "text": text, "display_digest": item["display_digest"], "hold_ms": hold_ms}

    async def go():
        async with client_for(build_app(ctx)) as client:
            got = await signed(client, "POST", f"/v1/items/{item_id}/reply", body=json.dumps(body).encode(),
                               keyid=ctx.device + ".sig", scalar=1, created=int(ctx.clock.now()))
            data = await got.json()
            if got.status == 202 and not hold_ms:
                await settled(ctx, ctx.device, ctx.answer_id)
                await until(lambda: not ctx.ha_tasks, timeout=30)
            return got.status, data
    return run(go())


def shape(ctx, item_id=ID):
    item = get_item(ctx.db, item_id)
    return item["state"], item["stream"], item["form"], item["ask"]


def receipt(ctx):
    row = ctx.db.execute("SELECT receipt FROM answers WHERE answer_id = ?", (ctx.answer_id,)).fetchone()
    return json.loads(row["receipt"])


def chosen(ctx, n, m):
    assert receipt(ctx) == {**receipt(ctx), "state": "sent", "code": "chosen", "text": f"\u2713 Chosen {n} of {m}"}


def records(ctx, op="native-answer"):
    return [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit WHERE op = ? ORDER BY seq",
                                                              (op,))]


def typed(pane):
    return [key[1] for key in pane.keys if isinstance(key, tuple)]


# What the item offers.

def test_a_forms_question_offers_a_typed_answer_where_its_own_dialog_has_the_row():
    asked = dataclasses.replace(ASKED)                               # Colour, plain; Size, whose options have previews
    first = shape_claude_ask(CLAUDE, asked, positron_hosts=(), first_seen=CTX_NOW)
    assert (first["form"]["step"], first["escapes"]["reply"]) == (1, REPLY_ON)
    assert first["escapes"]["chat"] == REPLY_OFF                     # a chat line cannot be typed into a box
    second = shape_claude_ask(CLAUDE, asked, positron_hosts=(), first_seen=CTX_NOW,
                              progress=Progress(2, ("Green", None)))
    assert (second["form"]["step"], second["escapes"]["reply"]) == (2, REPLY_OFF)   # a dialog with previews: none
    last = shape_claude_ask(CLAUDE, asked, positron_hosts=(), first_seen=CTX_NOW,
                            progress=Progress(3, ("Green", "Large")))
    assert (last["form"]["review"], last["escapes"]["reply"]) == (True, REPLY_OFF)   # the review takes no words


def test_a_pi_batchs_question_offers_one_unless_it_says_that_it_allows_none():
    page = shape_pi_ask(PI, ASKED_BATCH, positron_hosts=(), first_seen=CTX_NOW)
    assert ASKED_BATCH.batch_freeform == () and page["escapes"]["reply"] == REPLY_OFF   # read before this rule
    both = dataclasses.replace(ASKED_BATCH, batch_freeform=(True, False))
    assert shape_pi_ask(PI, both, positron_hosts=(), first_seen=CTX_NOW)["escapes"]["reply"] == REPLY_ON
    second = shape_pi_ask(PI, both, positron_hosts=(), first_seen=CTX_NOW, progress=Progress(2, ("Red", None)))
    assert second["escapes"]["reply"] == REPLY_OFF
    review = shape_pi_ask(PI, dataclasses.replace(ASKED_BATCH, batch_freeform=(True, True)), positron_hosts=(),
                          first_seen=CTX_NOW, progress=Progress(3, ("Red", "Small")))
    assert review["escapes"]["reply"] == REPLY_OFF


def test_the_reader_says_of_each_question_of_a_batch_whether_it_takes_a_typed_answer():
    from tests.test_pinative import ask, assistant, judged
    batch = [{"question": "Which store?", "options": ["SQLite", "Postgres"]},
             {"question": "Which hosts?", "options": ["a", "b"], "allowFreeform": False},
             {"question": "Ship today?", "options": ["y", "n"], "allowFreeform": "no"}]
    assert judged(assistant(ask(questions=batch))).asked.batch_freeform == (True, False, True)


def test_a_batchs_result_says_which_answers_were_typed():
    typed_one = {"status": "answered", "response": {"kind": "freeform", "text": TEXT}}
    tail = pi_lines(batch_result("call_1", (typed_one, ("Small",))))
    assert batch_result_of(tail, "call_1") == {"answers": (None, ("Small",)), "typed": (TEXT, None),
                                               "cancelled": False}
    with_comment = {"status": "answered", "response": {"kind": "freeform", "text": TEXT, "comment": "x"}}
    assert batch_result_of(pi_lines(batch_result("call_1", (with_comment, ("Small",)))), "call_1")["typed"] == (
        None, None)
    assert batch_result_of(pi_lines(batch_result("call_1", (("Green",), ("Small",)))), "call_1")["typed"] == (
        None, None)


# Where the dialog stands, kept with what was typed.

def test_the_kept_progress_says_which_answers_were_typed(tmp_path):
    ctx = make_ctx(tmp_path)
    kept = Progress(2, (TEXT, None), (True, False))
    with txn(ctx.db):
        write_form(ctx.db, "page:a", kept)
        write_form(ctx.db, "page:b", Progress(2, ("Green", None)))
    assert read_forms(ctx.db) == {"page:a": kept, "page:b": Progress(2, ("Green", None))}
    assert kept.texts() == (TEXT, None) and Progress(2, ("Green", None)).texts() == (None, None)
    assert typed_of([False, False]) == () and typed_of([False, True]) == (False, True)
    assert fit(kept, 2) == kept and fit(Progress(2, (TEXT, None), (True,)), 2) == Progress(1, (None, None))
    assert fit(Progress(2, (None, None), (True, False)), 2) == Progress(1, (None, None))   # typed, and no words


# A Claude session's dialog: the whole path.

def test_his_words_on_a_forms_question_are_typed_into_its_tabs_row_and_the_form_goes_on(tmp_path):
    ctx, pane = made(tmp_path)
    item = get_item(ctx.db, ID)
    assert (item["form"]["step"], item["escapes"]["reply"]) == (1, REPLY_ON)
    status, body = reply(ctx, TEXT)
    assert status == 202
    assert pane.keys == ["Down", "Down", "Down", ("type", TEXT), "Enter"]   # to the row, seen; the line; Enter
    assert pane.ticked == [True, False] and pane.open and pane.answers == [TEXT, None]
    chosen(ctx, 1, 2)
    item = get_item(ctx.db, ID)
    assert shape(ctx) == ("open", "blocking", {"step": 2, "steps": 3, "review": False}, SIZE["question"])
    assert f"1. Which colour for the self-test? **{TEXT}**" in item["context"]
    assert (item["answer"]["text"], item["answer"]["receipt"]["code"]) == (TEXT, "chosen")
    assert read_forms(ctx.db)[ID] == Progress(2, (TEXT, None), (True, False))
    assert not any(isinstance(key, str) and key in "123456789" for key in pane.keys)
    pane.keys.clear()
    assert tap(ctx, "1") == 202                                      # Small: and the review is the gateway's own
    assert not pane.open and get_item(ctx.db, ID)["state"] == "answered"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {COLOUR["question"]: TEXT, SIZE["question"]: "Small"}
    assert [(one["device_id"], one["status"], one.get("step")) for one in records(ctx)] == [
        (ctx.device, "calling", None), (ctx.device, "chosen", 1), (ctx.device, "calling", None),
        (ctx.device, "chosen", 2), (GATEWAY_DEVICE, "calling", None), (GATEWAY_DEVICE, "answered", 3)]
    first = records(ctx)[1]
    assert (first["typed"], first["erased"]) == (len(TEXT), 0)
    assert TEXT not in json.dumps(records(ctx) + records(ctx, "reply") + records(ctx, "own-submit"))


def test_his_words_on_the_last_question_bring_the_review_which_shows_them_and_is_submitted(tmp_path):
    ctx, pane = made(tmp_path)
    assert tap(ctx, "2") == 202                                      # Green
    assert get_item(ctx.db, ID)["escapes"]["reply"] == REPLY_ON
    pane.keys.clear()
    assert reply(ctx, TEXT)[0] == 202
    assert pane.keys == ["Down", "Down", ("type", TEXT), "Enter", "Down", "Up", "Enter"]   # and the review's proof
    chosen(ctx, 2, 2)
    item = get_item(ctx.db, ID)
    assert (item["state"], item["form"], item["answer"]["by"]) == ("answered", REVIEW, "policy")
    assert item["context"].endswith(f"**Green**\n2. Which size for the self-test? **{TEXT}**")
    assert pane.entries[-1]["toolUseResult"]["answers"] == {COLOUR["question"]: "Green", SIZE["question"]: TEXT}
    assert read_forms(ctx.db)[ID] == Progress(3, ("Green", TEXT), (False, True))


def test_every_question_may_be_answered_in_his_own_words(tmp_path):
    ctx, pane = made(tmp_path)
    assert reply(ctx, TEXT)[0] == 202 and reply(ctx, "Whatever fits the card")[0] == 202
    assert not pane.open and get_item(ctx.db, ID)["state"] == "answered"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {COLOUR["question"]: TEXT,
                                                            SIZE["question"]: "Whatever fits the card"}


def test_a_typed_answer_that_reads_as_an_options_label_is_typed_all_the_same(tmp_path):
    ctx, pane = made(tmp_path)
    assert reply(ctx, "Green")[0] == 202
    assert typed(pane) == ["Green"] and pane.answers == ["Green", None]
    assert read_forms(ctx.db)[ID] == Progress(2, ("Green", None), (True, False))


def left_to_him(monkeypatch):
    monkeypatch.setattr(ownsubmit, "submit_only", lambda item: None)


def test_a_review_that_shows_other_words_than_he_typed_is_left_to_the_terminal(tmp_path, monkeypatch):
    left_to_him(monkeypatch)
    ctx, pane = made(tmp_path)
    assert reply(ctx, TEXT)[0] == 202 and tap(ctx, "1") == 202
    assert shape(ctx)[2] == REVIEW
    pane.answers[0] = "Something else, typed at the terminal"
    pane.keys.clear()
    assert tap(ctx, "1") == 202
    assert pane.keys == [] and pane.open
    kept_as(receipt(ctx), "at_terminal")


def test_the_reply_call_refuses_a_step_that_takes_no_typed_answer_and_the_review(tmp_path, monkeypatch):
    left_to_him(monkeypatch)
    ctx, pane = made(tmp_path, questions=(COLOUR, SIZE))             # Size's options have a preview
    assert tap(ctx, "2") == 202
    assert get_item(ctx.db, ID)["escapes"]["reply"] == REPLY_OFF
    status, body = reply(ctx, TEXT)
    assert (status, body["error"]["code"]) == (422, "not_answerable") and typed(pane) == []
    assert tap(ctx, "1") == 202 and shape(ctx)[2] == REVIEW
    status, body = reply(ctx, TEXT)
    assert (status, body["error"]["code"]) == (422, "not_answerable") and typed(pane) == []


# What is proved, and what is not.

def test_a_row_that_already_holds_words_gets_no_key(tmp_path):
    ctx, pane = made(tmp_path)
    pane.pointer, pane.typed = 4, "left here"
    assert reply(ctx, TEXT)[0] == 202
    assert pane.keys == [] and pane.typed == "left here"
    kept_as(receipt(ctx), "typed_into")


def test_text_that_the_row_does_not_show_as_typed_is_erased_and_never_entered(tmp_path):
    ctx, pane = made(tmp_path)
    pane.mangle = lambda text: text[:5]
    assert reply(ctx, TEXT)[0] == 202
    assert pane.keys[:4] == ["Down", "Down", "Down", ("type", TEXT)] and "Enter" not in pane.keys
    assert pane.keys.count("BSpace") == len(TEXT) and pane.typed == "" and pane.ticked == [False, False]
    assert receipt(ctx)["code"] == "draft_mismatch"
    assert [(one["status"], one.get("typed"), one.get("erased")) for one in records(ctx)] == [
        ("calling", None, None), ("draft_mismatch", len(TEXT), len(TEXT))]


def test_keys_that_left_a_tabs_row_empty_get_no_backspace_and_are_not_said_to_be_gone(tmp_path):
    ctx, pane = made(tmp_path)
    pane.mangle = lambda text: ""                                    # the keys went; the row shows none of them
    assert reply(ctx, TEXT)[0] == 202
    assert pane.keys == ["Down", "Down", "Down", ("type", TEXT)] and pane.ticked == [False, False]
    kept_as(receipt(ctx), "text_left")


@pytest.mark.parametrize("left", ["gone", "less"])
def test_a_row_that_no_longer_holds_the_text_when_the_record_shows_the_call_over_gets_no_backspace(tmp_path, left):
    ctx, pane = made(tmp_path)
    looks = []

    def answered_meanwhile(key):
        if isinstance(key, tuple):
            pane.entries.append(said("toolu_q", {COLOUR["question"]: "Red", SIZE["question"]: "Small"}))
            pane.save()
            looks.append(0)
        return False
    shown = pane.shown

    def later():
        if looks:
            looks.append(1)
            if len(looks) > 2 and left == "gone":
                pane.open = False                                    # the dialog went with its call
            elif len(looks) > 2:
                pane.typed = pane.typed[:5]                          # a hand at the terminal took most of it out
        return shown()
    pane.on_key, pane.shown = answered_meanwhile, later
    assert reply(ctx, TEXT)[0] == 202
    assert typed(pane) == [TEXT] and "BSpace" not in pane.keys and "Enter" not in pane.keys
    kept_as(receipt(ctx), "text_left")


def test_a_dialog_at_another_question_gets_no_text_and_the_item_is_put_there(tmp_path):
    ctx, pane = made(tmp_path)
    pane.pick(3)                                                     # Blue, chosen at the terminal meanwhile
    assert reply(ctx, TEXT)[0] == 202
    assert pane.keys == []
    assert receipt(ctx) == {**receipt(ctx), "state": "refused", "code": "not_sent",
                            "text": NATIVE_NOT_SENT["other_step"]}
    assert shape(ctx) == ("open", "blocking", {"step": 2, "steps": 3, "review": False}, SIZE["question"])
    assert records(ctx) == []


def test_enter_that_does_not_tick_the_tab_is_uncertain(tmp_path):
    ctx, pane = made(tmp_path)
    pane.on_key = lambda key: key == "Enter"
    assert reply(ctx, TEXT)[0] == 202
    assert pane.keys[-2:] == [("type", TEXT), "Enter"] and receipt(ctx)["state"] == "uncertain"
    assert shape(ctx)[0] == "uncertain"


def test_a_record_that_no_longer_shows_the_call_before_enter_gets_the_text_erased_and_no_enter(tmp_path):
    ctx, pane = made(tmp_path)

    def answered_meanwhile(key):
        if isinstance(key, tuple):
            pane.entries.append(said("toolu_q", {COLOUR["question"]: "Red", SIZE["question"]: "Small"}))
            pane.save()
        return False
    pane.on_key = answered_meanwhile
    assert reply(ctx, TEXT)[0] == 202
    assert "Enter" not in pane.keys and pane.keys.count("BSpace") == len(TEXT) and pane.typed == ""


def test_undo_within_the_hold_types_nothing(tmp_path):
    ctx, pane = made(tmp_path)
    status, body = reply(ctx, TEXT, hold_ms=4000)
    assert status == 202 and get_item(ctx.db, ID)["state"] == "held"

    async def undo():
        async with client_for(build_app(ctx)) as client:
            got = await signed(client, "DELETE", f"/v1/holds/{body['hold_id']}", keyid=ctx.device + ".sig",
                               scalar=1, created=int(ctx.clock.now()))
            return got.status
    assert run(undo()) == 200
    ctx.clock.advance(60)
    run(ctx.holds.tick(ctx.clock.now()))
    assert pane.calls == [] and pane.keys == []
    assert shape(ctx)[:3] == ("open", "blocking", {"step": 1, "steps": 3, "review": False})


# A Pi session's batch.

def test_a_pi_batchs_question_takes_his_words_through_its_pages_editor_and_the_batch_goes_on(tmp_path):
    ctx, pane = made_pi(tmp_path)
    assert get_item(ctx.db, PI_ID)["escapes"]["reply"] == REPLY_ON
    assert reply(ctx, TEXT, PI_ID)[0] == 202
    # The pointer proved live on option 1, Up wraps to the typed answer's row, Enter opens the page's editor,
    # the line, and Enter records it: the batch shows its next page.
    assert pane.keys == ["2", "1", "Up", "Enter", ("type", TEXT), "Enter"]
    assert pane.answers == [TEXT, None] and pane.page == 1 and pane.open and not pane.editing
    chosen(ctx, 1, 2)
    item = get_item(ctx.db, PI_ID)
    assert shape(ctx, PI_ID) == ("open", "blocking", {"step": 2, "steps": 3, "review": False},
                                 BATCH[1]["question"])
    assert f"**{TEXT}**" in item["context"]
    assert read_forms(ctx.db)[PI_ID] == Progress(2, (TEXT, None), (True, False))
    pane.keys.clear()
    assert tap(ctx, "1", PI_ID) == 202                               # Small; and the review, the gateway's own
    assert pane.keys == ["2", "1", "Enter", "Enter"] and not pane.open
    item = get_item(ctx.db, PI_ID)
    assert (item["state"], item["answer"]["by"]) == ("answered", "policy")
    assert batch_result_of(pi_lines(*pane.entries), "call_1") == {
        "answers": (None, ("Small",)), "typed": (TEXT, None), "cancelled": False}
    assert TEXT not in json.dumps(records(ctx))


def test_his_words_on_a_batchs_last_question_bring_its_review_which_is_submitted(tmp_path):
    ctx, pane = made_pi(tmp_path)
    assert tap(ctx, "2", PI_ID) == 202
    pane.keys.clear()
    assert reply(ctx, TEXT, PI_ID)[0] == 202
    assert pane.keys == ["2", "1", "Up", "Enter", ("type", TEXT), "Enter", "Enter"] and not pane.open
    assert get_item(ctx.db, PI_ID)["state"] == "answered"
    assert batch_result_of(pi_lines(*pane.entries), "call_1")["typed"] == (None, TEXT)


def test_a_question_that_allows_no_typed_answer_takes_no_reply(tmp_path):
    questions = [{**BATCH[0], "allowFreeform": False}, BATCH[1]]
    ctx, pane = made_pi(tmp_path, questions=questions)
    assert get_item(ctx.db, PI_ID)["escapes"]["reply"] == REPLY_OFF
    status, body = reply(ctx, TEXT, PI_ID)
    assert (status, body["error"]["code"]) == (422, "not_answerable") and pane.keys == []
    assert tap(ctx, "1", PI_ID) == 202
    assert get_item(ctx.db, PI_ID)["escapes"]["reply"] == REPLY_ON   # its second question has the row


def test_a_pages_editor_that_stands_open_and_empty_takes_the_text_and_one_that_holds_words_gets_no_key(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.selected, pane.editing = 3, True
    assert reply(ctx, TEXT, PI_ID)[0] == 202
    assert pane.keys == [("type", TEXT), "Enter"] and pane.answers == [TEXT, None]
    pane.editing, pane.text = True, "left here"
    pane.keys.clear()
    assert reply(ctx, "Medium", PI_ID)[0] == 202
    assert pane.keys == [] and pane.text == "left here"
    kept_as(receipt(ctx), "typed_into")


def test_an_option_tapped_while_the_pages_editor_stands_open_gets_no_key(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.selected, pane.editing = 3, True
    assert tap(ctx, "2", PI_ID) == 202
    assert pane.keys == [] and pane.editing
    kept_as(receipt(ctx), "other_box")                               # the question's list is not on the screen


def test_a_page_whose_list_shows_no_typed_answers_row_takes_no_text_and_no_call_is_recorded(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.questions[0] = {**pane.questions[0], "allowFreeform": False}   # the box as drawn has no such row
    assert reply(ctx, TEXT, PI_ID)[0] == 202
    assert pane.keys == [] and records(ctx) == []
    kept_as(receipt(ctx), "at_terminal")


def test_an_enter_that_does_not_open_the_pages_editor_types_nothing(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.on_key = lambda key: key == "Enter"
    assert reply(ctx, TEXT, PI_ID)[0] == 202
    assert pane.keys == ["2", "1", "Up", "Enter"] and typed(pane) == []
    kept_as(receipt(ctx), "no_editor")


def test_an_enter_after_which_the_batch_has_gone_on_with_no_editor_seen_is_uncertain(tmp_path):
    ctx, pane = made_pi(tmp_path)

    def taken_as_a_choice(key):
        if key == "Enter":
            pane.pick(1)                                             # the Enter chose a row after all
            return True
        return False
    pane.on_key = taken_as_a_choice
    assert reply(ctx, TEXT, PI_ID)[0] == 202
    assert typed(pane) == [] and receipt(ctx)["state"] == "uncertain"
    assert shape(ctx, PI_ID)[0] == "uncertain"


def test_text_that_a_pages_editor_does_not_show_as_typed_is_erased_and_never_entered(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.mangle = lambda text: text[:4]
    assert reply(ctx, TEXT, PI_ID)[0] == 202
    assert pane.keys.count("BSpace") == len(TEXT) and pane.keys.count("Enter") == 1 and pane.text == ""
    assert receipt(ctx)["code"] == "draft_mismatch" and pane.answers == [None, None]


def test_keys_that_left_a_pages_editor_empty_get_no_backspace_where_it_was_not_measured(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.mangle = lambda text: ""                                    # a batch's page: its editor was not measured
    assert reply(ctx, TEXT, PI_ID)[0] == 202
    assert "BSpace" not in pane.keys and typed(pane) == [TEXT] and pane.keys.count("Enter") == 1
    assert receipt(ctx)["code"] == "text_left" and pane.answers == [None, None]


def test_a_batchs_result_that_gives_a_typed_question_an_option_is_uncertain(tmp_path):
    ctx, pane = made_pi(tmp_path)
    assert reply(ctx, TEXT, PI_ID)[0] == 202
    pane.kinds[0] = None                                             # written as a selection of those words
    assert tap(ctx, "1", PI_ID) == 202
    item = get_item(ctx.db, PI_ID)
    assert (item["state"], item["answer"]["by"], item["answer"]["receipt"]["state"]) == ("uncertain", "policy",
                                                                                         "uncertain")


FREE = {"status": "answered", "response": {"kind": "freeform", "text": TEXT}}


@pytest.mark.parametrize("written,held", [
    ((FREE, ("Small",)), True),
    (((TEXT,), ("Small",)), False),                                  # the words, as a selection
    (({**FREE, "response": {"kind": "freeform", "text": "Other words"}}, ("Small",)), False),
    ((FREE, ("Large",)), False),                                     # another option for the other question
    ((FREE, {**FREE}), False),                                       # words where an option was chosen
    ((FREE, {"status": "skipped"}), False),
])
def test_a_batchs_result_confirms_the_submit_only_with_each_answer_as_it_was_given(written, held):
    from agent_inbox.executors import nativeform
    asked = dataclasses.replace(ASKED_BATCH, batch_freeform=(True, True))
    kept = Progress(3, (TEXT, "Small"), (True, False))
    assert nativeform._pi_said(pi_lines(batch_result("call_1", written)), asked, kept) is held
    assert nativeform._pi_said(pi_lines(batch_result("call_1", (FREE, ("Small",)), cancelled=True)), asked,
                               kept) is False
    assert nativeform._pi_said(pi_lines(), asked, kept) is None


# What the readers read.

QUESTIONS = (Question(COLOUR["question"], "Colour", (("Red", "Use red."), ("Green", "Use green."), ("Blue", None)),
                      False),
             Question(SIZE["question"], "Size", (("Small", "Compact."), ("Large", "Full.")), False))
DRAWN = [(COLOUR["question"], "Colour", [("Red", "Use red."), ("Green", "Use green."), ("Blue", None)], []),
         (SIZE["question"], "Size", [("Small", "Compact."), ("Large", "Full.")], [])]


def test_claudes_review_is_read_with_his_typed_words_only_where_they_are_the_ones_kept():
    tabs = claudebox.read_tabs(screen(claude_review(DRAWN, [True, True], [TEXT, "Small"])))
    assert claudebox.reviewed(tabs, QUESTIONS) is None               # no option's label, and none kept: his own
    assert claudebox.reviewed(tabs, QUESTIONS, (TEXT, None)) == (TEXT, "Small")
    assert claudebox.reviewed(tabs, QUESTIONS, ("Other words", None)) is None
    assert claudebox.reviewed(tabs, QUESTIONS, (None, TEXT)) is None
    plain_review = claudebox.read_tabs(screen(claude_review(DRAWN, [True, True], ["Green", "Small"])))
    assert claudebox.reviewed(plain_review, QUESTIONS, (TEXT, None)) == ("Green", "Small")   # changed to an option


def test_claudes_review_reads_an_answer_that_wraps_onto_later_lines():
    long = "Teal, as on the mock-up, unless the brand page says otherwise, in which case the darker one"
    drawn = claude_review(DRAWN, [True, True], [long[:50], "Small"])
    at = next(index for index, line in enumerate(drawn) if line.startswith("   \u2192 "))
    drawn[at + 1:at + 1] = ["     " + long[50:]]
    tabs = claudebox.read_tabs(screen(drawn))
    assert claudebox.reviewed(tabs, QUESTIONS, (long, None)) == (long, "Small")


def test_a_batchs_page_is_read_with_its_editor_and_its_review_with_his_typed_words():
    asked = [(one["question"], [(option["title"], option.get("description")) for option in one["options"]])
             for one in BATCH]
    page = pibox.read_batch(pi_screen(editor(asked[0][0], "Teal", title=batch_title((False, False), 0),
                                             keys=BATCH_EDITOR_KEYS)))
    assert (page.page, page.box, page.editor.text) == (0, None, "Teal")
    assert page.editor.prompt.startswith(pibox.squeezed(asked[0][0]))
    empty = pibox.read_batch(pi_screen(editor(asked[0][0], title=batch_title((False, False), 0),
                                              keys=BATCH_EDITOR_KEYS, width=64)))
    assert empty.editor.text == ""
    # the keys of a box of one question, under a batch's title, are no batch's editor
    assert pibox.read_batch(pi_screen(editor(asked[0][0], title=batch_title((False, False), 0)))).editor is None
    select = pibox.read_batch(pi_screen(box(*asked[0], title=batch_title((False, False), 0))))
    assert select.editor is None and select.box is not None
    questions = tuple((question, None, tuple(options)) for question, options in asked)
    review = pibox.read_batch(pi_screen(batch_review(asked, (True, True), [TEXT, "Small"])))
    assert pibox.reviewed(review, questions) is None
    assert pibox.reviewed(review, questions, (TEXT, None)) == (TEXT, "Small")
    assert pibox.reviewed(review, questions, ("Other words", None)) is None


@pytest.mark.parametrize("indent", ["", "     "])
def test_a_batchs_review_reads_an_answer_that_wraps_onto_later_lines(indent):
    asked = [(one["question"], [(option["title"], option.get("description")) for option in one["options"]])
             for one in BATCH]
    long = "Teal, as on the mock-up, unless the brand page says otherwise, in which case the darker one"
    drawn = batch_review(asked, (True, True), [long[:50], "Small"], width=80)
    at = next(index for index, line in enumerate(drawn) if "\u2192 " in line)
    drawn[at + 1:at + 1] = [f"\u2502 {indent + long[50:]:<76} \u2502"]
    review = pibox.read_batch(pi_screen(drawn))
    questions = tuple((question, None, tuple(options)) for question, options in asked)
    assert pibox.reviewed(review, questions, (long, None)) == (long, "Small")
