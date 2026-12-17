"""A form answered whole (the contracts' C8.30; John's J221 of 2026-12-14): the one signed write that carries an
answer for every question from the form's step on, and what the gateway then types. The write's side is here: its
shape and its refusals, each with its code and, where one answer is refused, the question's number; what binds
it; its hold, its Undo and its replay; what is kept of it and what is not, a word of his in no event, no item and
no record of the audit. Then the applier (`executors.nativeform.send_form`), with scripted terminals drawn as the
real dialogs are (`devfleet.choicepanes`, which `test_claudechecks` holds to real captures; `tests.piboxes`): each
question entered by the keys of a step and proved before the next, the review read and submitted, where the dialog
must stand for a key to go, a stop in the middle and the try that follows it, and a gateway stopped between two
questions.

Every word of every question and answer here is made up: no session's record was read."""
import base64
import dataclasses
import hashlib
import json
import re
import sqlite3
import uuid

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.api.writes import _check_form, _given, binding_sha256
from agent_inbox.clock import ts
from agent_inbox.devfleet import choicepanes
from agent_inbox.engine import Engine
from agent_inbox.executors import native, nativechecks, ownsubmit
from agent_inbox.formsteps import Progress, read_forms, write_form
from agent_inbox.model import form_digest
from agent_inbox.readers import claudenative, pinative
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers.claudenative import Question
from agent_inbox.readers.pinative import judge
from agent_inbox.lifecycle import close
from agent_inbox.limits import REFUSALS as REFUSALS_TO_PAUSE
from agent_inbox.limits import TARGET_PAUSE_S, TYPED_BURST, TYPED_PER_MINUTE
from agent_inbox.redelivery import DELAYS_S, NOTICE_AFTER_S, WAITS, Redelivery, read_waits
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item, meta_set, open_items, put_item, txn
from agent_inbox.vocab import (FORM_KEY, FORM_LINES, NATIVE_NOT_SENT, NO_TERMINAL, NOT_DELIVERED, REASONS, RECEIPTS,
                               REFUSALS, REVIEW_ASK, SEVERAL_QUESTIONS)
from tests.claudechecks import Boxes, result
from tests.fakes import FakeSources
from tests.helpers import (CTX_NOW, client_for, contract_section, enrol, make_ctx, roster_of, run, settled, signed,
                           stands, typed, until)
from tests.test_choice_answer import through
from tests.test_claude_answer import FAR_PATH, NAME, Reader
from tests.test_claudenative import BASE, CLAUDE_ID, SID, ask, asst, lines
from tests.test_form_typed import TypedBatch, reply
from tests.test_form_whole import CLAUDE_ID as SHED_ID
from tests.test_form_whole import PI_ID as PICNIC_ID
from tests.test_form_whole import POSITRON_ID
from tests.test_form_whole import VECTORS, served
from tests.test_form_whole import claude as shaped_claude
from tests.test_native_answer import Catalog
from tests.test_native_answer import Reader as PiReader
from tests.test_own_submit import tap
from tests.test_piasks import PI
from tests.test_piasks import SID as PI_SID
from tests.test_pinative import lines as pi_lines
from tests.test_typed_answer import Typing
from tests.test_vocab import contract_row

PAINT = {"question": "Which paint for the garden shed?", "header": "Paint", "multiSelect": False,
         "options": [{"label": "Moss green", "description": "Hides the lichen."},
                     {"label": "Barn red", "description": "Bright."},
                     {"label": "Slate grey", "description": "Shows the dust."}]}
TOOLS = {"question": "Which tools go in the crate?", "header": "Tools", "multiSelect": True,
         "options": [{"label": "Hammer", "description": "The claw one."},
                     {"label": "Spirit level", "description": "The short one."},
                     {"label": "Tape measure", "description": "Five metres."}]}
SHELF = {"question": "Which shelf takes the jars?", "header": "Shelf", "multiSelect": False,
         "options": [{"label": "Top shelf", "description": "Above the window."},
                     {"label": "Low shelf", "description": "By the door."}]}
FORM = (PAINT, TOOLS, SHELF)  # one option, several options, his own words
TEXT = "The one behind the door"
ANSWERS = [{"choice": "2"}, {"choices": ["1", "3"]}, {"text": TEXT}]
BOXES = "Hammer, Tape measure"  # as the dialog's review joins the labels
ASKED = {PAINT["question"]: "Barn red", TOOLS["question"]: BOXES, SHELF["question"]: TEXT}
ID = native_id(SID, "toolu_q")
PI_ID = native_id(PI_SID, "call_1")
BASKET = [{"question": "Which basket for the picnic?", "context": "It rides on the bicycle.",
           "options": [{"title": "Wicker"}, {"title": "Canvas", "description": "Folds flat."}, {"title": "None"}]},
          {"question": "Who brings the lemonade?", "options": [{"title": "The neighbours"}, {"title": "We do"}]}]
# The keys of each question of FORM as a step sends them, and of the review (C8.18).
Q1 = ["Down", "Enter"]                                           # to Barn red, and on
Q2 = ["1", "3", "Down", "Down", "Down", "Down", "Enter"]         # two boxes, then to `Next`, and on
Q3 = ["Down", "Down", ("type", TEXT), "Enter"]                   # to the typed answer's row, his words, and on
REVIEW = ["Down", "Up", "Enter"]                                 # the pointer seen to move, and the submit
SCROLLED = "the session's terminal is scrolled back"
DOT = "\N{MIDDLE DOT}"
RECORDED = ("recorded", None, "\N{CHECK MARK} Recorded")
HELD = ("held", "form", f"Submitting answers {DOT} claude-work {DOT} Undo")
SENDING = ("sending", "answers", "Sending answers")


def entered(n, m):
    return "sending", "entered", f"Entered {n} of {m}"


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)
    monkeypatch.setattr(native, "CONFIRM_READS_MOST", 2)
    monkeypatch.setattr(nativechecks, "STANDS_S", 0)


class Worded(choicepanes.Dialog):
    """The fixture fleet's dialog (`choicepanes.Dialog`), with the typed answer's row of a question that takes one
    option worked as the row of a dialog of one question was seen to work (`tests.test_typed_answer.Typing`):
    while the pointer is on it what is typed is its text, Backspace takes the last character out, and Enter there
    answers the tab's question with the words, ticks its tab and goes on, as Enter on an option does."""

    def __init__(self, questions, width=200):
        super().__init__(questions, width)
        self.words = [""] * len(questions)  # what stands in each tab's typed row
        self.said = [None] * len(questions)  # the words that answered a question

    def on_words(self):
        """Whether the pointer stands on the typed answer's row of a tab whose question takes one option."""
        return (self.done is None and self.review is None and not self._many(self.tab)
                and self.pointer == len(self.questions[self.tab]["options"]) + 1)

    def answered(self, tab):
        return self.said[tab] is not None or super().answered(tab)

    def answer(self, tab):
        return self.said[tab] if self.said[tab] is not None else super().answer(tab)

    def _tab(self):
        drawn, row = super()._tab(), f" {len(self.questions[self.tab]['options']) + 1}. {choicepanes.FREEFORM}"
        if self._many(self.tab) or not self.words[self.tab]:
            return drawn
        return [line[:-len(choicepanes.FREEFORM)] + self.words[self.tab] if line.endswith(row) else line
                for line in drawn]

    def key(self, key):
        if self.on_words() and key in ("Enter", "BSpace"):
            if key == "BSpace":
                self.words[self.tab] = self.words[self.tab][:-1]
            elif self.words[self.tab]:
                self.said[self.tab], self.words[self.tab] = self.words[self.tab], ""
                self._on()
            return
        super().key(key)

    def type(self, text):
        if self.on_words():
            self.words[self.tab] += text
        else:  # anywhere else what is typed is keys: a digit toggles a box, or takes an option at once
            for char in text:
                self.key(char)


class Whole(Typing, Boxes):
    """A Claude session's pane with the dialog of a call of several questions in it, of every kind that a form
    answered whole meets: a question of one option, one of several, and one answered in his own words (`Worded`).
    `on_look` is called before each look of the pane."""

    def __init__(self, root, *, questions=FORM, **more):
        super().__init__(root, questions=questions, **more)
        self.dialog = Worded(self.questions, width=200)
        self.on_look = None

    def shown(self):
        return Boxes.shown(self)

    def look(self):
        if self.on_look is not None:
            self.on_look()
        return super().look()

    def ended(self):
        if self.dialog.done is not None and self.open:
            if self.dialog.done == "submitted":
                self.entries += self.written(self.dialog.answers)
                self.save()
            self.open = False

    def press(self, key):
        self.keys.append(key)
        if (self.on_key is not None and self.on_key(key)) or not self.open or self.mode != "0":
            return
        self.dialog.key(key)
        self.ended()

    def type(self, text):
        if len(text) == 1 and text in "123456789" and not self.dialog.on_words():
            return self.press(text)                                  # a digit sent as the key that it is
        self.keys.append(("type", text))
        if (self.on_key is not None and self.on_key(("type", text))) or not self.open or self.mode != "0":
            return
        self.dialog.type(text if self.mangle is None else self.mangle(text))
        self.ended()


def made(tmp_path, *, far=False, positron=False, **pane):
    """A context whose engine has made the item of a Claude session's open call of FORM, its pane and transcript
    scripted: `(ctx, pane)`. `ctx.device` is an enrolled device."""
    ctx = make_ctx(tmp_path / "state")
    scripted = Whole(tmp_path / "claude", far=far, **pane)
    session = dataclasses.replace(BASE, id=SID, tool="claude", title="claude-work",
                                  group="Positron/sheds" if positron else "Personal", status="waiting",
                                  tmux_session=NAME, claude_session_id=CLAUDE_ID,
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


def made_pi(tmp_path, questions=BASKET, **pane):
    """The same for a Pi session's batch, BASKET unless `questions` are given, each page with the row of a typed
    answer."""
    ctx = make_ctx(tmp_path / "state")
    scripted = TypedBatch(tmp_path / "pi", questions=questions, **pane)
    ctx.catalog, ctx.pinative = Catalog(PI), PiReader((tmp_path / "pi",))
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.sources = FakeSources(now=CTX_NOW, sessions={PI_SID: PI}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.pinative.now = {PI_SID: (judge(pi_lines(*scripted.entries), whole=True), CTX_NOW)}
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    return ctx, scripted


def body_of(ctx, item_id, answers, **over):
    """The body that answers the form of `item_id` whole from where it stands, as the page sends it; `over` takes
    the place of a key of the body, and `form` of the keys of its `form` that it names."""
    item = get_item(ctx.db, item_id)
    whole = {"from": item["form"]["step"], "digest": form_digest(item), "answers": answers, **over.pop("form", {})}
    return {"answer_id": str(uuid.uuid4()), "given_at": ts(ctx.clock.now()), "hold_ms": 0, "outbox": False,
            "path": "screen", "display_digest": item["display_digest"], "choice": None, "condition": None,
            "form": whole, **over}


def post(ctx, item_id, body, *, settle=True):
    """`body` sent to the answer call by the context's device: `(status, body)`; for a 202 under no hold the
    write's outcome is waited for, with every answer of the gateway's own that it set off, unless `settle` is
    false."""
    ctx.answer_id = body.get("answer_id")

    async def go():
        async with client_for(build_app(ctx)) as client:
            reply = await signed(client, "POST", f"/v1/items/{item_id}/answer", body=json.dumps(body).encode(),
                                 keyid=ctx.device + ".sig", scalar=1, created=int(ctx.clock.now()))
            got = await reply.json()
            if reply.status == 202 and settle and not body.get("hold_ms"):
                await settled(ctx, ctx.device, ctx.answer_id)
                await until(lambda: not ctx.ha_tasks, timeout=30)
            return reply.status, got
    return run(go())


def submit(ctx, item_id=ID, answers=ANSWERS, **over):
    """The form of `item_id` answered whole with `answers`: the call's `(status, body)`."""
    settle = over.pop("settle", True)
    return post(ctx, item_id, body_of(ctx, item_id, answers, **over), settle=settle)


def refusal(ctx, item_id, answers, **over):
    """What the call refused such a write with: its status, its code and the args of its line."""
    status, got = submit(ctx, item_id, answers, **over)
    return status, got["error"]["code"], got["error"]["args"]


def receipt(ctx):
    row = ctx.db.execute("SELECT receipt FROM answers WHERE answer_id = ?", (ctx.answer_id,)).fetchone()
    return json.loads(row["receipt"])


def said(ctx):
    """The receipt's state, code and text."""
    return tuple(receipt(ctx)[key] for key in ("state", "code", "text"))


def receipts(ctx, item_id=ID):
    """Every receipt that the item's events carried for the write, in order, each once: state, code and text."""
    seen = []
    for row in ctx.db.execute("SELECT data FROM events WHERE type = 'item' ORDER BY seq"):
        data = json.loads(row["data"])
        answer = data.get("answer")
        if data["id"] == item_id and answer is not None and answer["answer_id"] == ctx.answer_id:
            one = tuple(answer["receipt"][key] for key in ("state", "code", "text"))
            if not seen or seen[-1] != one:
                seen.append(one)
    return seen


def records(ctx, op="native-answer"):
    return [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit WHERE op = ? ORDER BY seq",
                                                              (op,))]


def calls(ctx):
    return [(one["status"], one.get("step")) for one in records(ctx)]


def shape(ctx, item_id=ID):
    item = get_item(ctx.db, item_id)
    return item["state"], item["stream"], stands(item["form"]), item["ask"]


def done(ctx, item_id=ID):
    return [(question["done"], question["answered"]) for question in get_item(ctx.db, item_id)["form"]["questions"]]


def turn(ctx, seconds=0.0):
    """The clock moved on by `seconds`, then one look of the tries' loop, and what it began waited for."""
    ctx.clock.advance(seconds)

    async def go():
        redo = Redelivery(ctx)
        redo._begun = True  # not a start's first look
        begun = await redo.tick()
        await redo.settled()
        return begun
    return run(go())


# The whole path.

def test_a_claude_form_of_three_is_entered_a_question_after_another_and_its_review_submitted(tmp_path):
    ctx, pane = made(tmp_path)
    assert shape(ctx) == ("open", "blocking", {"step": 1, "steps": 4, "review": False}, PAINT["question"])
    kept, locked = [], []

    def noted(key):                                                  # before each key: the kept step, and the lock
        kept.append(read_forms(ctx.db).get(ID))
        locked.append(ctx.locks.lock(SID).locked())
        return False
    pane.on_key = noted
    status, got = submit(ctx)
    assert status == 202 and got["op"] == "answer" and got["replayed"] is False
    assert pane.keys == [*Q1, *Q2, *Q3, *REVIEW] and not pane.open   # each question's keys as a step sends them
    assert pane.entries[-1]["toolUseResult"]["answers"] == ASKED     # and the dialog's own result holds them all
    assert typed(pane) == [TEXT]
    # Each question was proved, and what was proved kept, before the first key of the next (C8.18's proof).
    steps = iter(kept)
    assert [next(steps) for _ in Q1] == [None] * len(Q1)
    assert [next(steps) for _ in Q2] == [Progress(2, ("Barn red", None, None))] * len(Q2)
    assert [next(steps) for _ in Q3] == [Progress(3, ("Barn red", BOXES, None))] * len(Q3)
    assert [next(steps) for _ in REVIEW] == [Progress(4, ("Barn red", BOXES, TEXT), (False, False, True))] * 3
    assert all(locked) and not ctx.locks.lock(SID).locked()          # one hold of the session's lock, to the end
    # The receipts: held, sending with what was entered, and recorded. Never `sent`, `chosen`, which is final.
    assert receipts(ctx) == [HELD, SENDING, entered(1, 3), entered(2, 3), entered(3, 3), RECORDED]
    assert said(ctx) == RECORDED
    # The item closes as answered, shaped at its review, which lists every answer; its answer names no option.
    item = get_item(ctx.db, ID)
    assert shape(ctx) == ("answered", None, {"step": 4, "steps": 4, "review": True}, REVIEW_ASK)
    assert item["form"]["questions"] is None
    assert item["reason"] == {**item["reason"], "code": "answered", "text": f"Answers submitted {DOT} 0 s"}
    assert item["context"].endswith(f"1. {PAINT['question']} **Barn red**\n2. {TOOLS['question']} **{BOXES}**\n"
                                    f"3. {SHELF['question']} **{TEXT}**")
    assert (item["answer"]["choice"], item["answer"]["choices"], item["answer"]["text"]) == (None, None, None)
    assert (item["answer"]["by"], item["answer"]["path"], item["answer"]["hold_id"]) == ("app", "screen", None)
    # The audit: a `calling` record before each question and before the review, each with its outcome after it.
    assert calls(ctx) == [("calling", None), ("chosen", 1), ("calling", None), ("chosen", 2), ("calling", None),
                          ("chosen", 3), ("calling", None), ("answered", 4)]
    assert all(one["answer_id"] == ctx.answer_id and one["device_id"] == ctx.device for one in records(ctx))
    assert records(ctx)[5] == {**records(ctx)[5], "typed": len(TEXT), "erased": 0}   # counts, never words
    assert records(ctx, "own-submit") == []                          # the review was this write's own to submit
    assert read_waits(ctx.db) == {} and read_forms(ctx.db)[ID].step == 4


def test_a_pi_batch_is_entered_a_page_after_another_and_its_review_submitted(tmp_path):
    ctx, pane = made_pi(tmp_path)
    assert shape(ctx, PI_ID) == ("open", "blocking", {"step": 1, "steps": 3, "review": False}, BASKET[0]["question"])
    kept = {}                                                        # by the key's place: the step kept before it

    def noted(key):
        kept[len(pane.keys)] = read_forms(ctx.db).get(PI_ID)
        return False
    pane.on_key = noted
    assert submit(ctx, PI_ID, [{"choice": "2"}, {"text": TEXT}])[0] == 202
    first = ["2", "Enter"]                                           # Canvas by its digit, seen, and on
    # his words: the pointer proved on option 1, one Up to the typed answer's row, Enter opens the page's editor
    second = ["2", "1", "Up", "Enter", ("type", TEXT), "Enter"]
    assert pane.keys == [*first, *second, "Enter"] and not pane.open  # and the review takes Enter alone
    assert [kept[place] for place in sorted(kept)] == [
        *[None] * 2, *[Progress(2, ("Canvas", None))] * 6, Progress(3, ("Canvas", TEXT), (False, True))]
    assert pinative.batch_result_of(pi_lines(*pane.entries), "call_1") == {
        "answers": (("Canvas",), None), "typed": (None, TEXT), "cancelled": False}
    assert receipts(ctx, PI_ID)[1:] == [SENDING, entered(1, 2), entered(2, 2), RECORDED]
    assert shape(ctx, PI_ID) == ("answered", None, {"step": 3, "steps": 3, "review": True}, REVIEW_ASK)
    assert get_item(ctx.db, PI_ID)["context"].endswith(
        f"1. {BASKET[0]['question']} **Canvas**\n2. {BASKET[1]['question']} **{TEXT}**")
    assert calls(ctx) == [("calling", None), ("chosen", 1), ("calling", None), ("chosen", 2), ("calling", None),
                          ("answered", 3)]


def test_a_whole_form_of_a_session_on_another_host_is_entered_by_ssh_steps(tmp_path):
    ctx, pane = made(tmp_path, far=True)
    assert submit(ctx)[0] == 202
    assert pane.keys == [*Q1, *Q2, *Q3, *REVIEW] and not pane.open and said(ctx) == RECORDED
    assert pane.entries[-1]["toolUseResult"]["answers"] == ASKED
    assert pane.calls and all(argv[0] == pinative.SSH for argv, _ in pane.calls)   # no tmux of this host
    assert shape(ctx)[0] == "answered"


# A step at a time, as before, on the same form.

def test_the_same_form_is_still_answered_a_step_at_a_time_by_the_same_keys(tmp_path):
    ctx, pane = made(tmp_path)
    assert tap(ctx, "2") == 202 and pane.keys == Q1                  # one option: the answer call's `choice`
    assert said(ctx) == ("sent", "chosen", "\N{CHECK MARK} Chosen 1 of 3")
    assert shape(ctx) == ("open", "blocking", {"step": 2, "steps": 4, "review": False}, TOOLS["question"])
    assert done(ctx) == [(True, "Barn red"), (False, None), (False, None)]
    assert through(ctx, "1", "3") == 202 and pane.keys == [*Q1, *Q2]   # several options: its `choices`
    assert reply(ctx, TEXT)[0] == 202                                # his own words: the Reply
    assert pane.keys == [*Q1, *Q2, *Q3, *REVIEW] and not pane.open   # and the gateway submits the review itself
    assert pane.entries[-1]["toolUseResult"]["answers"] == ASKED
    assert shape(ctx)[0] == "answered" and len(records(ctx, "own-submit")) == 1
    assert calls(ctx) == [("calling", None), ("chosen", 1), ("calling", None), ("chosen", 2), ("calling", None),
                          ("chosen", 3), ("calling", None), ("answered", 4)]


def test_a_form_begun_by_a_step_is_answered_whole_from_the_step_that_it_stands_at(tmp_path):
    ctx, pane = made(tmp_path)
    assert tap(ctx, "2") == 202
    body = body_of(ctx, ID, ANSWERS[1:])
    assert body["form"]["from"] == 2
    assert post(ctx, ID, body)[0] == 202
    assert pane.keys == [*Q1, *Q2, *Q3, *REVIEW] and said(ctx) == RECORDED
    assert receipts(ctx)[1:] == [SENDING, entered(2, 3), entered(3, 3), RECORDED]
    assert pane.entries[-1]["toolUseResult"]["answers"] == ASKED


# The write (C3.3, C8.30): its shape, and what it is held to.

SHED = [{"choice": "2"}, {"choices": ["1", "3"]}, {"text": "The top one, by the window"}]   # the vectors' own answers


@pytest.fixture
def shed(tmp_path):
    """The vectors' three forms as an engine registers them (`test_form_whole.served`), with the device that
    reads them: the Claude call of three questions at its first step, the same call of a Positron session, and
    the Pi batch at its second question. No pane: a write here is refused, or held and not applied."""
    ctx, _ = served(tmp_path)
    ctx.device = next(device["device_id"] for device in roster_of(ctx.db) if device["state"] == "active")
    return ctx


def held(ctx, item_id):
    item = get_item(ctx.db, item_id)
    return item["state"], None if item["answer"] is None else item["answer"]["receipt"]["state"]


@pytest.mark.parametrize("name,item_id", [("claude", SHED_ID), ("pi", PICNIC_ID)])
def test_the_vector_files_write_is_accepted_as_it_stands_and_bound_to_what_it_carries(shed, name, item_id):
    body = json.loads(VECTORS.read_text())[name]["write"]
    status, got = post(shed, item_id, body)
    assert status == 202 and got == {**got, "op": "answer", "target": item_id, "answer_id": body["answer_id"],
                                     "replayed": False}
    assert got["receipt"] == {**got["receipt"], "state": "held", "code": "form"}
    assert held(shed, item_id) == ("held", "held")
    row = shed.db.execute("SELECT * FROM answers WHERE answer_id = ?", (body["answer_id"],)).fetchone()
    # The binding hash covers the form, its `from`, its `digest` and its `answers`, in the place of a choice.
    assert row["binding_sha256"] == binding_sha256(item_id, body["form"], None, body["display_digest"], "screen")
    assert row["binding_sha256"] != binding_sha256(item_id, {**body["form"], "from": 9}, None,
                                                   body["display_digest"], "screen")
    # What the applier will enter is kept with the write, and nowhere on the item.
    assert json.loads(row["payload"])["form"] == body["form"]
    answer = get_item(shed.db, item_id)["answer"]
    assert (answer["choice"], answer["choices"], answer["text"], answer["condition"]) == (None, None, None, None)
    assert "window" not in json.dumps(answer)


def spoiled(body, **keys):
    return {**body, "form": {**body["form"], **keys}}


@pytest.mark.parametrize("spoil", [
    lambda body: {**body, "form": [body["form"]]},                   # no object
    lambda body: spoiled(body, note="x"),                            # a key more
    lambda body: {**body, "form": {"from": 1, "answers": SHED}},     # a key less
    lambda body: spoiled(body, **{"from": 0}),
    lambda body: spoiled(body, **{"from": "1"}),
    lambda body: spoiled(body, **{"from": True}),
    lambda body: spoiled(body, **{"from": 10}),
    lambda body: spoiled(body, digest="abc"),
    lambda body: spoiled(body, digest=body["form"]["digest"].upper()),
    lambda body: spoiled(body, answers=[]),
    lambda body: spoiled(body, answers=[{"choice": "1"}] * 10),
    lambda body: spoiled(body, answers=[{"choice": "2", "text": "both"}, *SHED[1:]]),
    lambda body: spoiled(body, answers=[{}, *SHED[1:]]),
    lambda body: spoiled(body, answers=[{"other": "2"}, *SHED[1:]]),
    lambda body: spoiled(body, answers=["2", *SHED[1:]]),
    lambda body: spoiled(body, answers=[{"choice": 2}, *SHED[1:]]),
    lambda body: spoiled(body, answers=[SHED[0], {"choices": []}, SHED[2]]),
    lambda body: spoiled(body, answers=[SHED[0], {"choices": [1, 3]}, SHED[2]]),
    lambda body: spoiled(body, answers=[*SHED[:2], {"text": 5}]),
    lambda body: {**body, "choice": "2"},                            # a choice beside the form
    lambda body: {**body, "choices": ["1"]},
    lambda body: {**body, "condition": "if it rains"},
    lambda body: {**body, "outbox": True},                           # a form never waits in the outbox
])
def test_a_body_that_is_not_of_the_forms_shape_is_malformed(shed, spoil):
    status, got = post(shed, SHED_ID, spoil(body_of(shed, SHED_ID, SHED)))
    assert (status, got["error"]["code"]) == (400, "malformed")
    assert held(shed, SHED_ID) == ("open", None)


@pytest.mark.parametrize("answers", [SHED[:2], [*SHED, {"choice": "1"}]])
def test_an_answer_count_other_than_the_questions_from_the_step_is_malformed(shed, answers):
    assert refusal(shed, SHED_ID, answers)[:2] == (400, "malformed")
    assert held(shed, SHED_ID) == ("open", None)


def test_a_form_that_says_no_questions_takes_no_whole_answer(shed):
    body = body_of(shed, SHED_ID, SHED)
    stored = get_item(shed.db, SHED_ID)
    with txn(shed.db):                                               # as a gateway of before the key stored it
        shed.db.execute("UPDATE items SET data = ? WHERE id = ?",
                        (json.dumps({**stored, "form": stands(stored["form"])}), SHED_ID))
    assert post(shed, SHED_ID, body)[1]["error"]["code"] == "malformed"
    with txn(shed.db):                                               # and with the key, null: a step at a time
        shed.db.execute("UPDATE items SET data = ? WHERE id = ?",
                        (json.dumps({**stored, "form": {**stored["form"], "questions": None}}), SHED_ID))
    assert post(shed, SHED_ID, body)[1]["error"]["code"] == "malformed"
    assert held(shed, SHED_ID) == ("open", None)


def test_a_form_under_a_mark_of_its_shaper_is_answered_at_the_terminal(shed):
    body = body_of(shed, SHED_ID, SHED)
    stored = get_item(shed.db, SHED_ID)
    with txn(shed.db):                                               # as a session with no terminal is marked
        shed.db.execute("UPDATE items SET data = ? WHERE id = ?", (json.dumps(
            {**stored, "marks": {**stored["marks"], "needs_pane": NO_TERMINAL}}), SHED_ID))
    status, got = post(shed, SHED_ID, body)
    assert (status, got["error"]["code"]) == (422, "needs_pane") and held(shed, SHED_ID) == ("open", None)


def test_a_whole_answer_to_no_item_and_one_with_a_hold_out_of_its_range_are_refused_as_any_answer(shed):
    body = body_of(shed, SHED_ID, SHED)
    status, got = post(shed, "page:" + "0" * 32, body)
    assert (status, got["error"]["code"]) == (404, "not_found")
    status, got = post(shed, SHED_ID, {**body_of(shed, SHED_ID, SHED), "hold_ms": 10001})
    assert (status, got["error"]["code"]) == (422, "invalid_hold")


def test_a_form_at_its_review_takes_no_whole_answer(tmp_path, monkeypatch):
    monkeypatch.setattr(ownsubmit, "submit_only", lambda item: None)   # the review left standing, for the test
    ctx, pane = made(tmp_path)
    with txn(ctx.db):
        write_form(ctx.db, ID, Progress(4, ("Barn red", BOXES, "Top shelf")))
    run(ctx.engine.tick())
    assert shape(ctx) == ("open", "blocking", {"step": 4, "steps": 4, "review": True}, REVIEW_ASK)
    item = get_item(ctx.db, ID)
    body = {"answer_id": str(uuid.uuid4()), "given_at": ts(ctx.clock.now()), "hold_ms": 0, "outbox": False,
            "path": "screen", "display_digest": item["display_digest"], "choice": None, "condition": None,
            "form": {"from": 4, "digest": "0" * 64, "answers": [{"choice": "1"}]}}
    status, got = post(ctx, ID, body)
    assert (status, got["error"]["code"]) == (400, "malformed") and pane.keys == []


def test_another_step_or_another_digest_is_item_changed_and_neither_counts_toward_the_breaker(shed):
    for _ in range(4):                                               # the third counted mismatch would trip it
        assert refusal(shed, SHED_ID, SHED[1:], form={"from": 2})[:2] == (409, "item_changed")
        assert refusal(shed, SHED_ID, SHED, form={"digest": "0" * 64})[:2] == (409, "item_changed")
    assert shed.switches.breaker()["tripped"] is False and held(shed, SHED_ID) == ("open", None)
    # The display digest is checked as for any answer, and counted as for any answer: its third trips the breaker.
    for _ in range(3):
        assert refusal(shed, SHED_ID, SHED, display_digest="0" * 64)[:2] == (409, "item_changed")
    assert shed.switches.breaker()["tripped"] is True
    assert refusal(shed, SHED_ID, SHED)[:2] == (503, "breaker_tripped")


def test_the_display_digest_is_judged_before_the_forms_own(shed):
    # both wrong: it is the counted one that refuses, as for any answer
    assert refusal(shed, SHED_ID, SHED, display_digest="0" * 64, form={"digest": "0" * 64})[1] == "item_changed"
    for _ in range(2):
        refusal(shed, SHED_ID, SHED, display_digest="0" * 64, form={"from": 3})
    assert shed.switches.breaker()["tripped"] is True


LONG = "a" * 501


@pytest.mark.parametrize("answers,status,code,question", [
    ([{"choice": "7"}, *SHED[1:]], 422, "invalid_choice", 1),        # a key that is no option
    ([*SHED[:2], {"choice": "10"}], 422, "needs_pane", 3),           # a disabled option, by its own reason
    ([SHED[0], {"choices": ["3", "1"]}, SHED[2]], 400, "malformed", 2),   # keys out of the options' order
    ([SHED[0], {"choices": ["1", "1"]}, SHED[2]], 400, "malformed", 2),   # a key twice
    ([SHED[0], {"choices": ["1", "4"]}, SHED[2]], 422, "invalid_choice", 2),
    ([SHED[0], {"choice": "1"}, SHED[2]], 422, "page_outdated", 2),  # one option for a question of several
    ([{"choices": ["1"]}, *SHED[1:]], 400, "malformed", 1),          # several for a question of one
    ([SHED[0], {"text": "Both of them"}, SHED[2]], 422, "not_answerable", 2),   # words where none are taken
    ([*SHED[:2], {"text": "   "}], 422, "empty_text", 3),            # and his words, as a Reply's are judged
    ([*SHED[:2], {"text": LONG}], 422, "text_too_long", 3),
    ([*SHED[:2], {"text": "two\nlines"}], 422, "one_line", 3),
    ([*SHED[:2], {"text": "zero\N{ZERO WIDTH SPACE}width"}], 422, "unseen_text", 3),
    ([*SHED[:2], {"text": "use ghp_" + "a" * 36}], 422, "secret_text", 3),
    ([{"text": "Type something."}, *SHED[1:]], 422, "placeholder_text", 1),
])
def test_one_answer_that_does_not_fit_its_question_is_refused_as_alone_with_the_questions_number(
        shed, answers, status, code, question):
    got = refusal(shed, SHED_ID, answers)
    assert got[:2] == (status, code) and got[2]["question"] == question
    assert held(shed, SHED_ID) == ("open", None)
    if code == "text_too_long":
        assert got[2]["n"] == 500
    assert "ghp_" not in json.dumps(records(shed, "answer")) and LONG not in json.dumps(records(shed, "answer"))


def test_his_words_are_kept_as_the_one_line_that_will_be_typed(shed):
    status, _ = submit(shed, SHED_ID, [*SHED[:2], {"text": "  The   top one  "}], hold_ms=3000)
    row = shed.db.execute("SELECT payload FROM answers WHERE answer_id = ?", (shed.answer_id,)).fetchone()
    assert status == 202 and json.loads(row["payload"])["form"]["answers"][2] == {"text": "The top one"}


GUESTS = [BASKET[0], {"question": "Shall I drop the old list of guests?",
                      "options": [{"title": "Keep it"}, {"title": "Drop it"}]}]


def test_the_writes_level_is_the_highest_of_the_questions_that_it_answers(tmp_path):
    ctx, pane = made_pi(tmp_path, questions=GUESTS)
    item = get_item(ctx.db, PI_ID)
    assert item["risk"]["level"] == "routine"                        # the item's own risk is its first step's
    assert [question["risk"] for question in item["form"]["questions"]] == ["routine", "protected"]
    both = body_of(ctx, PI_ID, [{"choice": "1"}, {"choice": "1"}])
    assert _check_form(ctx, item, _given(both), None, None, ctx.clock.now())[1] == "protected"
    first = {**both, "form": {**both["form"], "answers": [{"choice": "1"}]}}   # were it the first alone: routine
    questions = item["form"]["questions"][:1]
    assert _check_form(ctx, {**item, "form": {**item["form"], "questions": questions}},
                       _given({**first, "form": {**first["form"], "digest": form_digest(
                           {**item, "form": {**item["form"], "questions": questions}})}}),
                       None, None, ctx.clock.now())[1] == "routine"


@pytest.mark.parametrize("item_id,answers", [(SHED_ID, SHED), (PICNIC_ID, [{"choice": "1"}])])
def test_a_whole_form_is_never_answered_by_a_swipe_whatever_its_questions_risk(shed, item_id, answers):
    # every question routine, or one protected: a swipe is no path of this answer's (C8.30)
    assert refusal(shed, item_id, answers, path="swipe", hold_ms=3000)[:2] == (400, "malformed")
    assert held(shed, item_id) == ("open", None)
    assert submit(shed, item_id, answers, path="keyboard", hold_ms=3000)[0] == 202   # a key, as a press: taken


# One hold: its replay, its Undo, and the item meanwhile.

def test_the_same_write_again_is_its_replay_and_another_under_its_id_a_mismatch(shed):
    body = {**body_of(shed, SHED_ID, SHED), "hold_ms": 3000}
    status, first = post(shed, SHED_ID, body)
    assert status == 202 and first["replayed"] is False
    status, again = post(shed, SHED_ID, body)
    assert status == 202 and again == {**first, "replayed": True}
    other = spoiled(body, answers=[{"choice": "3"}, *SHED[1:]])      # the same id, another answer
    status, got = post(shed, SHED_ID, other)
    assert (status, got["error"]["code"]) == (422, "idempotency_mismatch")
    assert shed.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 1


def test_a_form_that_a_write_holds_takes_no_other(shed):
    assert submit(shed, SHED_ID, SHED, hold_ms=3000)[0] == 202
    status, got = submit(shed, SHED_ID, SHED, hold_ms=3000)
    assert (status, got["error"]["code"]) == (409, "already_answered")
    assert got["winner"] == {**got["winner"], "by": "app", "device_id": shed.device, "choice": None}
    assert got["error"]["reason"] == "Already answered on iPhone."   # no key to name


async def undo(ctx, hold_id):
    """The Undo of the hold `hold_id` by the context's device: the call's status."""
    async with client_for(build_app(ctx)) as client:
        reply = await signed(client, "DELETE", f"/v1/holds/{hold_id}", keyid=ctx.device + ".sig", scalar=1,
                             created=int(ctx.clock.now()))
        return reply.status


def test_undo_inside_the_hold_types_nothing_and_gives_the_form_back(tmp_path):
    ctx, pane = made(tmp_path)
    status, got = submit(ctx, hold_ms=3000)
    assert status == 202 and receipts(ctx) == [HELD]
    assert shape(ctx)[:3] == ("held", None, {"step": 1, "steps": 4, "review": False})

    assert run(undo(ctx, got["hold_id"])) == 200
    ctx.clock.advance(60)
    run(ctx.holds.tick(ctx.clock.now()))
    assert pane.calls == [] and pane.keys == [] and calls(ctx) == []
    assert shape(ctx) == ("open", "blocking", {"step": 1, "steps": 4, "review": False}, PAINT["question"])
    assert said(ctx)[0] == "cancelled" and done(ctx) == [(False, None)] * 3
    assert submit(ctx)[0] == 202 and said(ctx) == RECORDED           # and it is answered whole as if never held


# Where the dialog must stand for a key to go.

OTHER_STEP = ("refused", "not_sent", NATIVE_NOT_SENT["other_step"])


def test_a_dialog_that_does_not_stand_at_the_writes_first_question_gets_no_key(tmp_path):
    ctx, pane = made(tmp_path)
    pane.dialog.key("3")                                             # Slate grey, chosen at the terminal meanwhile
    assert submit(ctx)[0] == 202
    assert pane.keys == [] and said(ctx) == OTHER_STEP and calls(ctx) == []
    # The item is put where the dialog is, its first question done with no answer that the gateway saw.
    assert shape(ctx) == ("open", "blocking", {"step": 2, "steps": 4, "review": False}, TOOLS["question"])
    assert done(ctx) == [(True, None), (False, None), (False, None)]
    assert get_item(ctx.db, ID)["answer"]["receipt"]["code"] == "not_sent" and read_waits(ctx.db) == {}
    # He answers the rest from there, and the review's own word of the first question is what is submitted.
    assert submit(ctx, answers=ANSWERS[1:])[0] == 202 and pane.keys == [*Q2, *Q3, *REVIEW]
    assert said(ctx) == RECORDED
    assert pane.entries[-1]["toolUseResult"]["answers"] == {**ASKED, PAINT["question"]: "Slate grey"}


def test_a_dialog_further_on_that_holds_this_writes_answers_is_gone_on_from_and_no_question_typed_twice(tmp_path):
    ctx, pane = made(tmp_path)
    body = body_of(ctx, ID, ANSWERS)                                 # from its first question
    for key in Q1:                                                   # as an earlier try of this write left it:
        pane.dialog.key(key)                                         # Barn red entered, and kept as entered
    with txn(ctx.db):
        write_form(ctx.db, ID, Progress(2, ("Barn red", None, None)))
    assert post(ctx, ID, body)[0] == 202
    assert pane.keys == [*Q2, *Q3, *REVIEW] and said(ctx) == RECORDED
    assert pane.entries[-1]["toolUseResult"]["answers"] == ASKED
    assert receipts(ctx)[1:] == [SENDING, entered(2, 3), entered(3, 3), RECORDED]


@pytest.mark.parametrize("key,kept", [
    ("3", Progress(2, ("Slate grey", None, None))),                  # another option than this write carries
    ("2", Progress(2, ("Barn red", None, None), (True, False, False))),   # its label, but as words typed there
    ("2", Progress(2, (None, None, None))),                          # nothing kept of it
])
def test_a_dialog_further_on_that_holds_another_answer_gets_no_key(tmp_path, key, kept):
    ctx, pane = made(tmp_path)
    body = body_of(ctx, ID, ANSWERS)
    pane.dialog.key(key)
    with txn(ctx.db):
        write_form(ctx.db, ID, kept)
    assert post(ctx, ID, body)[0] == 202
    assert pane.keys == [] and said(ctx) == OTHER_STEP and calls(ctx) == []
    assert shape(ctx) == ("open", "blocking", {"step": 2, "steps": 4, "review": False}, TOOLS["question"])


@pytest.mark.parametrize("kept", [None, Progress(1, (None, None, None))])
def test_a_dialog_that_went_back_before_the_writes_first_question_gets_no_key(tmp_path, kept):
    ctx, pane = made(tmp_path)
    assert tap(ctx, "2") == 202                                      # the first question by its step
    body = body_of(ctx, ID, ANSWERS[1:])                             # and the rest whole, from the second
    pane.dialog.tab = 0                                              # back on the first tab, by Tab at the terminal
    pane.keys.clear()
    if kept is not None:                                             # and the kept step put there too meanwhile:
        with txn(ctx.db):                                            # no answer of this write is that question's
            write_form(ctx.db, ID, kept)
    assert post(ctx, ID, body)[0] == 202
    assert pane.keys == [] and said(ctx) == OTHER_STEP
    assert shape(ctx) == ("open", "blocking", {"step": 1, "steps": 4, "review": False}, PAINT["question"])


# The record between his Submit and the typing.

def due(ctx, seconds=4.0):
    """The clock moved past the write's hold, one look of the hold manager, and the write's outcome waited for."""
    ctx.clock.advance(seconds)

    async def go():
        await ctx.holds.tick(ctx.clock.now())
        await settled(ctx, ctx.device, ctx.answer_id)
        await until(lambda: not ctx.ha_tasks, timeout=30)
    run(go())


def asked_again(pane, questions):
    """The pane's transcript with the open call asking `questions` in the place of its own."""
    pane.entries[1] = asst(ask(pane.call_id, list(questions)))
    pane.save()


@pytest.mark.parametrize("questions", [
    ({**PAINT, "options": [PAINT["options"][0], {"label": "Barn door", "description": "Bright."},
                           PAINT["options"][2]]}, TOOLS, SHELF),      # an option's words
    (PAINT, TOOLS, {**SHELF, "question": "Which shelf takes the tins?"}),   # a later question's words
    (PAINT, {**TOOLS, "multiSelect": False}, SHELF),                 # a question that takes one option now
    (PAINT, TOOLS),                                                  # a question fewer
])
def test_a_form_whose_words_changed_between_his_submit_and_the_typing_gets_no_key(tmp_path, questions):
    ctx, pane = made(tmp_path)
    assert submit(ctx, hold_ms=3000)[0] == 202
    asked_again(pane, questions)                                     # the same call's id, other words
    due(ctx)
    assert pane.keys == [] and calls(ctx) == []
    changed = NOT_DELIVERED["changed"]
    assert said(ctx) == ("retrying", "changed", f"Answers not delivered yet: {changed}; trying again")
    assert shape(ctx)[0] == "delivering"                             # as a step that finds its question changed


def test_a_call_that_is_pending_no_more_ends_the_write_as_changed(tmp_path):
    ctx, pane = made(tmp_path)
    assert submit(ctx, hold_ms=3000)[0] == 202
    for key in ("1", "Enter", "1", "Down", "Down", "Down", "Down", "Enter", "1", "Enter", "Enter"):
        pane.press(key)                                              # answered and submitted at the terminal
    assert not pane.open
    pane.keys.clear()
    due(ctx)
    assert pane.keys == [] and said(ctx) == ("refused", "changed", RECEIPTS[("refused", "changed")])
    assert shape(ctx)[0] == "resolved_elsewhere"


# Stops in the middle.

def scrolled_at_the_second_question(ctx, pane):
    """From the first look after the first question was proved and written, the pane is in tmux's own mode."""
    def look():
        if calls(ctx) == [("calling", None), ("chosen", 1), ("calling", None)]:
            pane.mode = "1"
    pane.on_look = look


def test_a_stop_in_the_middle_keeps_the_write_and_its_next_try_goes_on_where_the_dialog_stands(tmp_path):
    ctx, pane = made(tmp_path)
    scrolled_at_the_second_question(ctx, pane)
    assert submit(ctx)[0] == 202
    assert pane.keys == Q1                                           # the first question entered, and no key more
    assert said(ctx) == ("retrying", "scrolled", f"Answers not delivered yet: {SCROLLED}; trying again")
    assert shape(ctx) == ("delivering", None, {"step": 1, "steps": 4, "review": False}, PAINT["question"])
    assert read_forms(ctx.db)[ID] == Progress(2, ("Barn red", None, None))
    # The `calling` record of the second question, written with the first's outcome, has its own outcome too.
    assert calls(ctx) == [("calling", None), ("chosen", 1), ("calling", None), ("not_sent", 2)]
    assert records(ctx)[3] == {**records(ctx)[3], "reason": "scrolled", "digits": 0}
    wait = read_waits(ctx.db)[ID]
    assert (wait["op"], wait["cause"], wait["tries"], wait["answer_id"]) == ("answer", "scrolled", 1, ctx.answer_id)

    assert turn(ctx, DELAYS_S[0]) == [ID] and pane.keys == Q1        # tried again: still scrolled, nothing typed
    assert said(ctx)[:2] == ("retrying", "scrolled") and read_waits(ctx.db)[ID]["tries"] == 2
    pane.mode, pane.on_look = "0", None
    assert turn(ctx, DELAYS_S[1]) == [ID]
    assert pane.keys == [*Q1, *Q2, *Q3, *REVIEW] and not pane.open   # on from the second: no question typed twice
    assert pane.entries[-1]["toolUseResult"]["answers"] == ASKED and said(ctx) == RECORDED
    assert shape(ctx) == ("answered", None, {"step": 4, "steps": 4, "review": True}, REVIEW_ASK)
    assert receipts(ctx) == [HELD, SENDING, entered(1, 3), ("retrying", "scrolled", said_retrying(SCROLLED)), SENDING,
                             ("retrying", "scrolled", said_retrying(SCROLLED)), SENDING, entered(2, 3),
                             entered(3, 3), RECORDED]
    assert turn(ctx, 1) == [] and read_waits(ctx.db) == {}


def said_retrying(reason):
    return f"Answers not delivered yet: {reason}; trying again"


def test_the_tries_of_a_whole_form_end_in_a_notice_that_names_its_answers(tmp_path):
    ctx, pane = made(tmp_path)
    pane.mode = "1"
    assert submit(ctx)[0] == 202 and pane.keys == []
    while shape(ctx)[0] == "delivering":
        assert turn(ctx, read_waits(ctx.db)[ID]["next_at"] - ctx.clock.now()) == [ID]
    assert said(ctx) == ("undelivered", "scrolled", f"Not delivered: {SCROLLED}") and pane.keys == []
    assert turn(ctx, NOTICE_AFTER_S) == []                           # no tick of the engine's brought it back
    [notice] = [item for item in open_items(ctx.db) if item["id"].startswith("pipe:not-delivered:")]
    assert notice["ask"] == f"Your answers to claude-work were not delivered: {SCROLLED}"
    assert notice["about"] == {"item_id": ID, "key": FORM_KEY} and FORM_KEY == "answers"


def test_a_kept_whole_form_whose_question_was_answered_meanwhile_says_that_its_answers_were_not_applied(tmp_path):
    ctx, pane = made(tmp_path)
    pane.mode = "1"
    assert submit(ctx)[0] == 202 and shape(ctx)[0] == "delivering"
    with txn(ctx.db):                                                # closed by another hand, as the engine closes
        put_item(ctx.db, close(get_item(ctx.db, ID), "resolved_elsewhere", "answered_in_pane", ctx.clock.now(),
                               ctx.cfg.tz), ctx.clock.now(), ctx.tag_key)   # one answered at the terminal
    assert turn(ctx, 1) == [] and read_waits(ctx.db) == {}
    assert said(ctx) == ("undelivered", "resolved", FORM_LINES["resolved"])
    assert FORM_LINES["resolved"].endswith("your answers were not applied")


def test_an_enter_that_is_not_proved_in_the_middle_is_uncertain_and_is_never_sent_again(tmp_path):
    ctx, pane = made(tmp_path)
    pane.on_key = lambda key: key == "Enter" and pane.dialog.tab == 1   # the second question takes no Enter
    assert submit(ctx)[0] == 202
    assert pane.keys == [*Q1, *Q2] and pane.open
    assert said(ctx) == ("uncertain", None, RECEIPTS[("uncertain", None)])
    assert shape(ctx)[0] == "uncertain"
    assert calls(ctx) == [("calling", None), ("chosen", 1), ("calling", None), ("uncertain", 2)]
    assert read_forms(ctx.db)[ID] == Progress(2, ("Barn red", None, None))   # what was proved, and no more
    assert turn(ctx, 600) == [] and read_waits(ctx.db) == {} and pane.keys == [*Q1, *Q2]


def test_his_words_that_do_not_go_in_as_typed_are_taken_out_and_end_the_write(tmp_path):
    ctx, pane = made(tmp_path)
    pane.mangle = lambda text: text[:-3]                             # the row shows a part of them
    assert submit(ctx)[0] == 202
    walked = Q3[:Q3.index(("type", TEXT)) + 1]
    assert pane.keys == [*Q1, *Q2, *walked, *["BSpace"] * len(TEXT)]   # typed, seen wrong, taken out: no Enter
    assert pane.open and pane.dialog.tab == 2 and pane.dialog.words[2] == ""
    reason = NOT_DELIVERED["draft_mismatch"]
    assert said(ctx) == ("undelivered", "draft_mismatch", f"Not delivered: {reason}")   # not tried again
    assert calls(ctx)[-2:] == [("calling", None), ("draft_mismatch", 3)]
    assert records(ctx)[-1] == {**records(ctx)[-1], "typed": len(TEXT), "erased": len(TEXT)}
    assert shape(ctx)[:3] == ("undelivered", None, {"step": 1, "steps": 4, "review": False})
    # What was entered before it stays entered, and the question comes back at the dialog's step with those done.
    run(ctx.engine.tick())
    assert shape(ctx) == ("open", "blocking", {"step": 3, "steps": 4, "review": False}, SHELF["question"])
    assert done(ctx) == [(True, "Barn red"), (True, BOXES), (False, None)]
    assert get_item(ctx.db, ID)["answer"]["receipt"]["state"] == "undelivered"


def test_the_record_is_read_afresh_before_each_question_and_other_words_there_stop_the_write(tmp_path):
    ctx, pane = made(tmp_path)

    def asked_otherwise(key):                                        # as the first question's Enter lands, the
        if key == "Enter" and pane.dialog.tab == 0:                  # call's last question reads otherwise
            asked_again(pane, (PAINT, TOOLS, {**SHELF, "question": "Which shelf takes the tins?"}))
        return False
    pane.on_key = asked_otherwise
    assert submit(ctx)[0] == 202
    assert pane.keys == Q1                                           # the second question gets no key
    assert said(ctx) == ("retrying", "changed", said_retrying(NOT_DELIVERED["changed"]))
    assert calls(ctx) == [("calling", None), ("chosen", 1), ("calling", None), ("not_sent", 2)]


LADDER = {"question": "Which rung takes the lamp?", "header": "Rung", "multiSelect": False,
          "options": [{"label": f"Rung {number}", "description": "Up the ladder."} for number in range(1, 10)]}


def test_each_question_is_keyed_through_a_terminal_of_its_own_with_an_answers_arrows_to_itself(tmp_path):
    ctx, pane = made(tmp_path, questions=(LADDER, TOOLS, LADDER | {"question": "And which rung the rope?",
                                                                   "header": "Rope"}))
    assert submit(ctx, answers=[{"choice": "9"}, {"choices": ["2"]}, {"choice": "8"}])[0] == 202
    down = pane.keys.count("Down")
    assert down == 8 + 4 + 7 + 1 and down > native.ARROWS_MOST       # more arrows than one answer may send
    assert said(ctx) == RECORDED and not pane.open
    assert list(pane.entries[-1]["toolUseResult"]["answers"].values()) == ["Rung 9", "Spirit level", "Rung 8"]
    assert [one["arrows"] for one in records(ctx) if one["status"] != "calling"] == [8, 4, 7, 2]   # each its own


# The review.

def test_a_review_that_lists_another_answer_than_was_entered_is_not_submitted(tmp_path):
    ctx, pane = made(tmp_path)

    def changed_at_the_terminal(key):                                # as the last question's Enter lands
        if key == "Enter" and pane.dialog.tab == 2 and pane.dialog.review is None:
            pane.dialog.taken[0] = 3                                 # the first answer is Slate grey now
        return False
    pane.on_key = changed_at_the_terminal
    assert submit(ctx)[0] == 202
    assert pane.keys == [*Q1, *Q2, *Q3] and pane.open and pane.dialog.review == 1   # read, and no key more
    assert said(ctx) == OTHER_STEP
    assert calls(ctx)[-3:] == [("chosen", 3), ("calling", None), ("not_sent", 4)]
    # The item is put at the review, with the answers that the dialog shows: his to look at, and to submit.
    assert shape(ctx) == ("open", "blocking", {"step": 4, "steps": 4, "review": True}, REVIEW_ASK)
    assert f"1. {PAINT['question']} **Slate grey**" in get_item(ctx.db, ID)["context"]
    assert records(ctx, "own-submit") == []                          # nor does the gateway submit it by itself
    pane.on_key = None
    assert tap(ctx, "1") == 202 and not pane.open
    assert pane.entries[-1]["toolUseResult"]["answers"] == {**ASKED, PAINT["question"]: "Slate grey"}


def test_a_review_that_shows_another_answer_for_a_question_before_the_writes_first_is_not_submitted(tmp_path):
    ctx, pane = made(tmp_path)
    assert tap(ctx, "2") == 202 and done(ctx)[0] == (True, "Barn red")   # by its step: kept, and shown to him so
    body = body_of(ctx, ID, ANSWERS[1:])
    pane.dialog.taken[0] = 3                                         # Slate grey, chosen at the terminal since
    pane.keys.clear()
    assert post(ctx, ID, body)[0] == 202
    assert pane.keys == [*Q2, *Q3] and pane.open and said(ctx) == OTHER_STEP   # entered, read, and not submitted
    assert shape(ctx) == ("open", "blocking", {"step": 4, "steps": 4, "review": True}, REVIEW_ASK)
    assert f"1. {PAINT['question']} **Slate grey**" in get_item(ctx.db, ID)["context"]   # the dialog's word, for him
    assert records(ctx, "own-submit") == []


def test_a_review_that_cannot_be_read_is_left_to_the_terminal(tmp_path):
    ctx, pane = made(tmp_path)

    def typed_at_the_terminal(key):                                  # words of the terminal's own for the first
        if key == "Enter" and pane.dialog.tab == 2 and pane.dialog.review is None:
            pane.dialog.said[0] = "Somewhere between"
        return False
    pane.on_key = typed_at_the_terminal
    assert submit(ctx)[0] == 202
    assert pane.keys == [*Q1, *Q2, *Q3] and pane.open
    reason = NOT_DELIVERED["at_terminal"]
    assert said(ctx) == ("undelivered", "at_terminal", f"Not delivered: {reason}")


@pytest.mark.parametrize("written", [
    lambda pane, answers: [result("toolu_q", pane.questions, {**answers, PAINT["question"]: "Moss green"})],
    lambda pane, answers: [result("toolu_q", pane.questions, answers, error=True)],
    lambda pane, answers: [result("toolu_q", pane.questions, None)],   # dismissed
    lambda pane, answers: [],                                        # no result in time
])
def test_a_submit_that_the_record_does_not_confirm_with_every_answer_is_uncertain(tmp_path, written):
    ctx, pane = made(tmp_path)
    pane.written = lambda answers: written(pane, answers)
    assert submit(ctx)[0] == 202
    assert pane.keys == [*Q1, *Q2, *Q3, *REVIEW]
    assert said(ctx) == ("uncertain", None, RECEIPTS[("uncertain", None)]) and shape(ctx)[0] == "uncertain"
    assert calls(ctx)[-2:] == [("calling", None), ("uncertain", 4)]


# A gateway that stops, and a form that takes long.

def test_a_gateway_stopped_between_two_questions_leaves_the_write_uncertain_never_sending(tmp_path):
    ctx, pane = made(tmp_path)
    settled_as = []

    def stopped():                                                   # at the first look of the second question:
        if calls(ctx) == [("calling", None), ("chosen", 1), ("calling", None)] and not settled_as:
            native._SENDING.clear()                                  # no executor of the next process holds it
            settled_as.append(native.settle_cut_off(ctx, get_item(ctx.db, ID), ctx.clock.now()))
    pane.on_look = stopped
    assert submit(ctx)[0] == 202
    assert settled_as == ["uncertain"]                               # by the audit alone: a call with no outcome
    assert said(ctx) == ("uncertain", None, RECEIPTS[("uncertain", None)]) and shape(ctx)[0] == "uncertain"
    assert calls(ctx) == [("calling", None), ("chosen", 1), ("calling", None), ("uncertain", None)]
    assert records(ctx)[-1]["digits"] == -1
    assert pane.keys == Q1                                           # and nothing is typed for it once it is settled


def test_each_question_has_the_bound_of_a_step_and_a_long_form_is_not_settled_under_its_executor(tmp_path):
    ctx, pane = made(tmp_path)
    begun, settles = set(), []

    def slow(key):                                                   # each question, and the review, takes 100 s
        at = (pane.dialog.tab, pane.dialog.review is not None)
        if at not in begun:
            begun.add(at)
            ctx.clock.advance(100)
        settles.append(native.settle_cut_off(ctx, get_item(ctx.db, ID), ctx.clock.now()))
        return False
    pane.on_key = slow
    assert native.SENDING_BOUND_S == 180.0
    assert submit(ctx)[0] == 202
    assert len(begun) == 4 and set(settles) == {None}                # 400 s in all, and never taken as cut off
    assert pane.keys == [*Q1, *Q2, *Q3, *REVIEW] and said(ctx) == RECORDED
    assert get_item(ctx.db, ID)["reason"]["text"] == f"Answers submitted {DOT} 400 s"


# What is kept of his words, and where (C1.6, C8.30).

WORDS = (TEXT, "Barn red", "Hammer", "Tape measure", "garden shed", "crate", "jars", "Top shelf", "claude-work")


def rows(ctx, table, column, order="seq"):
    return [row[column] for row in ctx.db.execute(f"SELECT {column} FROM {table} ORDER BY {order}")]


def kept_answers(ctx):
    """The answers that the write's own row of `answers` keeps for its applier."""
    row = ctx.db.execute("SELECT payload FROM answers WHERE answer_id = ?", (ctx.answer_id,)).fetchone()
    return json.loads(row["payload"])["form"]["answers"]


HASHED = [ANSWERS[0], ANSWERS[1], {"text_sha256": hashlib.sha256(TEXT.encode("utf-8")).hexdigest()}]


def answer_record(ctx):
    [record] = [one for one in records(ctx, "answer") if one.get("verdict") == "accepted"]
    return record


def test_the_audit_keeps_the_writes_body_with_each_typed_answer_as_its_hash_and_no_word_of_his(tmp_path):
    ctx, pane = made(tmp_path)
    body = body_of(ctx, ID, ANSWERS)
    assert post(ctx, ID, body)[0] == 202 and said(ctx) == RECORDED
    record = answer_record(ctx)
    kept = json.loads(base64.b64decode(record["body_base64"]))
    hashed = hashlib.sha256(TEXT.encode("utf-8")).hexdigest()
    assert kept == {**body, "form": {**body["form"], "answers": [ANSWERS[0], ANSWERS[1], {"text": hashed}]}}
    assert record["text_sha256"] is True                             # so that no one takes it for the signed body
    assert TEXT not in json.dumps(rows(ctx, "audit", "body"))        # in no record of the audit, of any op
    # And once the answers are entered his words leave the write's own row too: their hash, and no word.
    assert kept_answers(ctx) == [ANSWERS[0], ANSWERS[1], {"text_sha256": hashed}]
    assert TEXT not in json.dumps(rows(ctx, "answers", "payload", "created_at"))


def test_a_whole_form_with_no_typed_answer_keeps_its_body_as_it_was_signed(tmp_path):
    ctx, pane = made(tmp_path)
    body = body_of(ctx, ID, [*ANSWERS[:2], {"choice": "1"}])
    assert post(ctx, ID, body)[0] == 202 and said(ctx) == RECORDED
    record = answer_record(ctx)
    assert base64.b64decode(record["body_base64"]) == json.dumps(body).encode() and "text_sha256" not in record
    assert pane.entries[-1]["toolUseResult"]["answers"] == {**ASKED, SHELF["question"]: "Top shelf"}


def test_a_positron_forms_write_puts_no_word_in_an_event_in_the_items_answer_or_in_the_audit(tmp_path):
    ctx, pane = made(tmp_path, positron=True)
    assert get_item(ctx.db, ID)["positron"] is True
    assert submit(ctx)[0] == 202 and said(ctx) == RECORDED
    assert pane.keys == [*Q1, *Q2, *Q3, *REVIEW]
    events = json.dumps(rows(ctx, "events", "data"))
    assert not [word for word in WORDS if word in events]            # every event of the item is withheld
    # No receipt names the session, and none a key: the held line has no title.
    assert receipts(ctx) == [("held", "form", f"Submitting answers {DOT} Undo"), SENDING, entered(1, 3),
                             entered(2, 3), entered(3, 3), RECORDED]
    answer = get_item(ctx.db, ID)["answer"]
    assert (answer["choice"], answer["choices"], answer["text"]) == (None, None, None)
    assert not [word for word in WORDS if word in json.dumps(answer)]
    audit = json.dumps(rows(ctx, "audit", "body"))
    assert not [word for word in WORDS if word in audit]
    kept = json.loads(base64.b64decode(answer_record(ctx)["body_base64"]))
    assert kept["form"]["answers"][2] == {"text": hashlib.sha256(TEXT.encode("utf-8")).hexdigest()}


def test_a_positron_forms_notice_names_no_session_and_its_kept_lines_no_word(tmp_path):
    ctx, pane = made(tmp_path, positron=True)
    pane.mode = "1"
    assert submit(ctx)[0] == 202
    assert said(ctx) == ("retrying", "scrolled", said_retrying(SCROLLED))
    while shape(ctx)[0] == "delivering":
        turn(ctx, read_waits(ctx.db)[ID]["next_at"] - ctx.clock.now())
    turn(ctx, NOTICE_AFTER_S)
    [notice] = [item for item in open_items(ctx.db) if item["id"].startswith("pipe:not-delivered:")]
    assert notice["ask"] == f"Your answers were not delivered: {SCROLLED}"
    assert notice["about"] == {"item_id": ID, "key": "answers"}


# The contracts (C8.30).

def test_the_contracts_say_the_whole_forms_lines_its_receipts_and_its_refusals():
    section = contract_section("8.30")
    lines = (*FORM_LINES.values(), RECEIPTS[("held", "form")], RECEIPTS[("sending", "answers")],
             RECEIPTS[("sending", "entered")], REASONS["answered"][3], NATIVE_NOT_SENT["other_step"])
    assert [text for text in lines if f"`{text}`" not in section] == []
    codes = ("malformed", "item_changed", "invalid_choice", "page_outdated", "not_answerable", "empty_text",
             "text_too_long", "one_line", "unseen_text", "secret_text", "placeholder_text",
             "idempotency_mismatch", "other_step", "changed", "form", "answers", "entered", "recorded", "retrying",
             "undelivered", "uncertain")
    assert [code for code in codes if f"`{code}`" not in section] == []
    assert "`args.question`" in section and "NOT counted toward the breaker" in section
    assert f"`{FORM_KEY}`" in section and f"`{FORM_KEY}`" in contract_row("1.1", "`about`")[3]
    # The example body there is one that the gateway reads as this shape.
    (example,) = re.findall(r"^```\n(\{\"answer_id\".*?)^```$", section, re.M | re.S)
    body = json.loads(example.replace("<the item's, C5.1>", "0" * 64).replace("<the form's digest>", "1" * 64))
    assert _given(body)["form"] == {"from": 1, "digest": "1" * 64, "answers": ANSWERS[:2] + [{"text": "his words"}]}


def test_his_words_stay_in_the_writes_row_only_while_it_may_still_be_entered(tmp_path):
    ctx, pane = made(tmp_path)
    status, got = submit(ctx, hold_ms=3000)
    assert status == 202 and kept_answers(ctx) == ANSWERS            # held: the applier will need them
    run(undo(ctx, got["hold_id"]))
    assert said(ctx)[0] == "cancelled" and kept_answers(ctx) == HASHED   # undone: no word is left of it

    scrolled_at_the_second_question(ctx, pane)
    assert submit(ctx)[0] == 202 and said(ctx)[0] == "retrying"
    assert kept_answers(ctx) == ANSWERS                              # kept for another try: with its words
    pane.on_look, pane.on_key = None, lambda key: key == "Enter"     # the next try's Enter is not proved
    pane.mode = "0"
    assert turn(ctx, DELAYS_S[0]) == [ID] and said(ctx)[0] == "uncertain"
    assert kept_answers(ctx) == HASHED                               # never sent again: no word is left of it


def test_the_words_of_a_write_that_found_the_dialog_elsewhere_leave_its_row(tmp_path):
    ctx, pane = made(tmp_path)
    pane.dialog.key("3")
    assert submit(ctx)[0] == 202 and said(ctx) == OTHER_STEP and kept_answers(ctx) == HASHED
    assert TEXT not in json.dumps(rows(ctx, "answers", "payload", "created_at"))


def test_the_words_of_a_positron_forms_write_leave_its_row_as_any_others(tmp_path):
    ctx, pane = made(tmp_path, positron=True)
    assert submit(ctx)[0] == 202 and said(ctx) == RECORDED and kept_answers(ctx) == HASHED


def test_an_undelivered_whole_form_keeps_its_words_and_redeliver_enters_them(tmp_path):
    ctx, pane = made(tmp_path)
    pane.mangle = lambda text: text[:-3]                             # his words do not go in: its tries end
    assert submit(ctx)[0] == 202 and said(ctx)[:2] == ("undelivered", "draft_mismatch")
    assert kept_answers(ctx) == ANSWERS                              # Redeliver needs them
    assert turn(ctx, NOTICE_AFTER_S) == []
    [notice] = [item for item in open_items(ctx.db) if item["id"].startswith("pipe:not-delivered:")]
    pane.mangle = None

    async def redeliver():
        async with client_for(build_app(ctx)) as client:
            reply = await signed(client, "POST", f"/v1/items/{notice['id']}/redeliver", keyid=ctx.device + ".sig",
                                 body=json.dumps({"write_id": str(uuid.uuid4())}).encode(), scalar=1,
                                 created=int(ctx.clock.now()))
            return reply.status, await reply.json()
    assert run(redeliver()) == (200, {"item_id": ID, "state": "delivering"})
    pane.keys.clear()
    assert turn(ctx) == [ID]
    # from the third question's typed row, where the pointer stood: seen to move off it and back, as a step's is
    assert pane.keys == ["Down", "Up", ("type", TEXT), "Enter", *REVIEW]
    assert said(ctx) == RECORDED and pane.entries[-1]["toolUseResult"]["answers"] == ASKED
    assert kept_answers(ctx) == HASHED


def test_answer_differently_takes_the_old_words_out_of_the_row(tmp_path):
    ctx, pane = made(tmp_path)
    pane.mangle = lambda text: text[:-3]
    assert submit(ctx)[0] == 202 and said(ctx)[0] == "undelivered"
    turn(ctx, NOTICE_AFTER_S)
    [notice] = [item for item in open_items(ctx.db) if item["id"].startswith("pipe:not-delivered:")]

    async def reanswer():
        async with client_for(build_app(ctx)) as client:
            reply = await signed(client, "POST", f"/v1/items/{notice['id']}/reanswer", keyid=ctx.device + ".sig",
                                 body=json.dumps({"write_id": str(uuid.uuid4())}).encode(), scalar=1,
                                 created=int(ctx.clock.now()))
            return reply.status
    assert kept_answers(ctx) == ANSWERS and run(reanswer()) == 200
    assert shape(ctx)[0] == "open" and kept_answers(ctx) == HASHED


def test_a_question_that_comes_back_after_the_tries_ended_takes_the_old_words_out_of_the_row(tmp_path):
    ctx, pane = made(tmp_path)
    pane.mangle = lambda text: text[:-3]
    assert submit(ctx)[0] == 202 and said(ctx)[0] == "undelivered" and kept_answers(ctx) == ANSWERS
    run(ctx.engine.tick())                                           # the call stands: the question is his again
    assert shape(ctx)[0] == "open" and read_waits(ctx.db) == {}      # and that answer is kept for no further try
    assert kept_answers(ctx) == HASHED


# A try cut off before its first key (C8.15's settle), and the loop's own bound.

def test_a_later_try_cut_off_before_its_first_key_is_kept_and_not_left_sending(tmp_path):
    ctx, pane = made(tmp_path)
    scrolled_at_the_second_question(ctx, pane)
    assert submit(ctx)[0] == 202 and said(ctx)[:2] == ("retrying", "scrolled") and pane.keys == Q1
    assert calls(ctx)[-2:] == [("calling", None), ("not_sent", 2)]   # the newest call of the answer has its outcome

    def cut_off():                                                   # the next try's first look fails the executor
        raise RuntimeError("cut off")
    pane.mode, pane.on_look = "0", cut_off
    assert turn(ctx, DELAYS_S[0]) == [ID]
    assert shape(ctx)[0] == "sending" and pane.keys == Q1            # as a stop of the gateway would leave it
    assert (ctx.device, ctx.answer_id) not in native._SENDING
    pane.on_look = None
    run(ctx.engine.tick())                                           # the tick's settle of answers cut off
    reason = NOT_DELIVERED["unbegun"]
    assert said(ctx) == ("retrying", "unbegun", said_retrying(reason))   # nothing was typed: kept, and tried again
    assert shape(ctx)[0] == "delivering" and read_waits(ctx.db)[ID]["tries"] == 2
    assert calls(ctx)[-2:] == [("calling", None), ("not_sent", 2)]   # no record of a call that never began
    assert kept_answers(ctx) == ANSWERS
    assert turn(ctx, DELAYS_S[1]) == [ID]
    assert pane.keys == [*Q1, *Q2, *Q3, *REVIEW] and said(ctx) == RECORDED
    assert pane.entries[-1]["toolUseResult"]["answers"] == ASKED


def test_an_ended_call_under_a_sending_item_is_settled_only_for_an_answer_that_is_kept(tmp_path):
    ctx, pane = made(tmp_path)
    scrolled_at_the_second_question(ctx, pane)
    assert submit(ctx)[0] == 202 and said(ctx)[0] == "retrying"

    def cut_off():
        raise RuntimeError("cut off")
    pane.mode, pane.on_look = "0", cut_off
    assert turn(ctx, DELAYS_S[0]) == [ID] and shape(ctx)[0] == "sending"
    item = get_item(ctx.db, ID)
    with txn(ctx.db):                                                # were nothing kept of it: not this rule's
        meta_set(ctx.db, WAITS, "{}")
    assert native.settle_cut_off(ctx, item, ctx.clock.now()) is None and shape(ctx)[0] == "sending"


def test_a_first_try_cut_off_after_its_calling_record_is_uncertain_still(tmp_path):
    ctx, pane = made(tmp_path)

    def cut_off(key):                                                # at the first key of the first question
        raise RuntimeError("cut off")
    pane.on_key = cut_off
    assert submit(ctx)[0] == 202
    assert said(ctx)[0] == "uncertain" and shape(ctx)[0] == "uncertain" and read_waits(ctx.db) == {}


def test_a_dialog_that_a_proved_question_leaves_at_an_earlier_one_gets_no_key_more(tmp_path):
    ctx, pane = made(tmp_path)

    def tabbed_back():                                               # as the second question's Enter has landed,
        if pane.dialog.tab == 2 and pane.dialog.review is None:      # Tab at the terminal shows the first again
            pane.dialog.tab, pane.dialog.pointer = 0, 1
    pane.on_look = tabbed_back
    assert submit(ctx)[0] == 202
    assert pane.keys == [*Q1, *Q2] and pane.open                     # no question is typed twice, by this rule
    assert said(ctx) == OTHER_STEP
    assert calls(ctx) == [("calling", None), ("chosen", 1), ("calling", None), ("chosen", 2), ("calling", None),
                          ("not_sent", 1)]
    assert shape(ctx) == ("open", "blocking", {"step": 1, "steps": 4, "review": False}, PAINT["question"])


def test_a_call_found_gone_at_a_later_questions_read_is_recorded_under_that_questions_step(tmp_path):
    ctx, pane = made(tmp_path)

    def answered_meanwhile(key):                                     # as the first question's Enter lands
        if key == "Enter" and pane.dialog.tab == 0:
            pane.entries += [result("toolu_q", pane.questions, ASKED)]
            pane.save()
        return False
    pane.on_key = answered_meanwhile
    assert submit(ctx)[0] == 202
    assert pane.keys == Q1 and said(ctx) == ("refused", "changed", RECEIPTS[("refused", "changed")])
    assert calls(ctx) == [("calling", None), ("chosen", 1), ("calling", None), ("gone", 2)]
    assert records(ctx)[-1]["digits"] == 0 and shape(ctx)[0] == "resolved_elsewhere"


# One transaction a proved question.

def test_what_a_question_proved_and_the_record_of_the_next_call_are_written_together_or_not_at_all(
        tmp_path, monkeypatch):
    ctx, pane = made(tmp_path)
    append = native.append_audit

    def failing(db, body, now):                                      # the store refuses the second `calling` record
        if body.get("status") == "calling" and calls(ctx):
            raise sqlite3.OperationalError("disk I/O error")
        return append(db, body, now)
    monkeypatch.setattr(native, "append_audit", failing)
    assert submit(ctx)[0] == 202
    assert pane.keys == Q1
    # Neither the first question's outcome nor its kept step is written without it: one transaction, undone whole.
    assert calls(ctx) == [("calling", None)] and read_forms(ctx.db).get(ID) is None
    assert said(ctx)[0] == "uncertain" and shape(ctx)[0] == "uncertain"   # and the answer is never left sending


# A Pi batch: where its dialog must stand, a stop, and its review.

class Pages(TypedBatch):
    """`TypedBatch`, with `on_look`, called before each look of the pane."""
    on_look = None

    def look(self):
        if self.on_look is not None:
            self.on_look()
        return super().look()


PAGES = [{"choice": "2"}, {"text": TEXT}]
PAGE1 = ["2", "Enter"]                                           # Canvas by its digit, and on
PAGE2 = ["2", "1", "Up", "Enter", ("type", TEXT), "Enter"]       # the typed row reached, its editor, his words


def made_pages(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.__class__ = Pages
    return ctx, pane


def test_a_pi_batch_that_stands_at_another_page_gets_no_key(tmp_path):
    ctx, pane = made_pages(tmp_path)
    pane.pick(1)                                                     # Wicker, at the terminal meanwhile
    assert submit(ctx, PI_ID, PAGES)[0] == 202
    assert pane.keys == [] and said(ctx) == OTHER_STEP and calls(ctx) == []
    assert shape(ctx, PI_ID) == ("open", "blocking", {"step": 2, "steps": 3, "review": False}, BASKET[1]["question"])
    assert done(ctx, PI_ID) == [(True, None), (False, None)]


def test_a_pi_batch_stopped_at_its_second_page_is_gone_on_with_from_there(tmp_path):
    ctx, pane = made_pages(tmp_path)

    def look():
        if calls(ctx) == [("calling", None), ("chosen", 1), ("calling", None)]:
            pane.mode = "1"
    pane.on_look = look
    assert submit(ctx, PI_ID, PAGES)[0] == 202
    assert pane.keys == PAGE1 and said(ctx) == ("retrying", "scrolled", said_retrying(SCROLLED))
    assert read_forms(ctx.db)[PI_ID] == Progress(2, ("Canvas", None))
    pane.mode, pane.on_look = "0", None
    assert turn(ctx, DELAYS_S[0]) == [PI_ID]
    assert pane.keys == [*PAGE1, *PAGE2, "Enter"] and not pane.open   # no page typed twice
    assert said(ctx) == RECORDED
    assert pinative.batch_result_of(pi_lines(*pane.entries), "call_1") == {
        "answers": (("Canvas",), None), "typed": (None, TEXT), "cancelled": False}


def test_a_pi_review_that_lists_another_answer_than_was_entered_is_not_submitted(tmp_path):
    ctx, pane = made_pages(tmp_path)

    def changed_at_the_terminal(key):                                # as his words' Enter lands in the editor
        if key == "Enter" and pane.editing:
            pane.answers[0] = "Wicker"
        return False
    pane.on_key = changed_at_the_terminal
    assert submit(ctx, PI_ID, PAGES)[0] == 202
    assert pane.keys == [*PAGE1, *PAGE2] and pane.open and pane.page is None   # at its review, and no Enter there
    assert said(ctx) == OTHER_STEP
    assert shape(ctx, PI_ID) == ("open", "blocking", {"step": 3, "steps": 3, "review": True}, REVIEW_ASK)
    assert f"1. {BASKET[0]['question']} **Wicker**" in get_item(ctx.db, PI_ID)["context"]


# Two questions that read the same; a later question's number; an id of another kind; the kill switch; a stop
# between the keys of one question.

def test_a_call_whose_questions_read_the_same_is_no_form_and_gets_no_key(tmp_path):
    twin = {**PAINT, "header": "Again"}                              # the same words, the same options
    asked = claudenative.Asked("toolu_q", CTX_NOW, tuple(
        Question(one["question"], one["header"], tuple((o["label"], o["description"]) for o in one["options"]),
                 one["multiSelect"]) for one in (PAINT, TOOLS, twin)))
    item = shaped_claude(asked=asked)                                # as the shaper makes it: no tab of such a
    assert item["form"] is None and item["marks"]["needs_pane"] == SEVERAL_QUESTIONS   # dialog is known for its own
    assert shaped_claude(asked=dataclasses.replace(asked, questions=asked.questions[:2]))["form"] is not None
    # And a form that reads so by the time its hold falls due is the form that he answered no more: no key.
    ctx, pane = made(tmp_path)
    assert submit(ctx, hold_ms=3000)[0] == 202
    asked_again(pane, (PAINT, TOOLS, twin))
    pane.dialog = Worded([PAINT, TOOLS, twin], width=200)
    due(ctx)
    assert pane.keys == [] and said(ctx)[:2] == ("retrying", "changed") and calls(ctx) == []


def test_a_refused_answers_question_is_numbered_from_the_calls_first_whatever_the_step(shed):
    assert get_item(shed.db, PICNIC_ID)["form"]["step"] == 2
    got = refusal(shed, PICNIC_ID, [{"choice": "7"}])
    assert got[:2] == (422, "invalid_choice") and got[2]["question"] == 2


def test_a_whole_forms_id_is_no_steps_and_a_steps_id_no_whole_forms(shed):
    item = get_item(shed.db, SHED_ID)
    whole = {**body_of(shed, SHED_ID, SHED), "hold_ms": 3000}
    step = {key: value for key, value in whole.items() if key != "form"} | {"choice": "2"}
    assert post(shed, SHED_ID, whole)[0] == 202
    status, got = post(shed, SHED_ID, step)                          # the same id, as one option's answer
    assert (status, got["error"]["code"]) == (422, "idempotency_mismatch")
    other = get_item(shed.db, PICNIC_ID)
    step = {"answer_id": str(uuid.uuid4()), "given_at": ts(shed.clock.now()), "hold_ms": 3000, "outbox": False,
            "path": "screen", "display_digest": other["display_digest"], "choice": "1", "condition": None}
    assert post(shed, PICNIC_ID, step)[0] == 202 and item["id"] != other["id"]
    whole = {**body_of(shed, SHED_ID, SHED), "answer_id": step["answer_id"], "hold_ms": 3000}
    whole["display_digest"] = other["display_digest"]
    status, got = post(shed, PICNIC_ID, {**whole, "form": {"from": 2, "digest": form_digest(other),
                                                           "answers": [{"choice": "1"}]}})
    assert (status, got["error"]["code"]) == (422, "idempotency_mismatch")   # the step's id, as a whole form's
    assert shed.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 2


def test_a_whole_form_that_falls_due_under_the_kill_switch_types_nothing_and_is_kept(tmp_path):
    ctx, pane = made(tmp_path)
    assert submit(ctx, hold_ms=3000)[0] == 202
    ctx.cfg.kill_switch_path.write_text("")                          # `agent-inbox disable`, inside the hold
    ctx.clock.advance(6)
    run(ctx.holds.tick(ctx.clock.now()))
    assert pane.calls == [] and pane.keys == [] and calls(ctx) == []
    off = NOT_DELIVERED["writes_disabled"]
    assert said(ctx) == ("retrying", "writes_disabled", said_retrying(off)) and shape(ctx)[0] == "delivering"
    assert turn(ctx, DELAYS_S[0]) == [ID] and pane.keys == []        # tried, and refused by the switch again
    ctx.cfg.kill_switch_path.unlink()
    assert turn(ctx, DELAYS_S[1]) == [ID]
    assert pane.keys == [*Q1, *Q2, *Q3, *REVIEW] and said(ctx) == RECORDED


def test_a_stop_between_the_keys_of_one_question_is_gone_on_from_within_that_question(tmp_path):
    ctx, pane = made(tmp_path)
    lost = []

    def second_down_lost(key):                                       # on the way to the third question's typed row
        if key == "Down" and pane.dialog.tab == 2 and pane.dialog.pointer == 2 and not lost:
            lost.append(key)
            return True
        return False
    pane.on_key = second_down_lost
    assert submit(ctx)[0] == 202
    assert pane.keys == [*Q1, *Q2, "Down", "Down"] and pane.dialog.pointer == 2   # one arrow took, one did not
    moved = NOT_DELIVERED["arrow_moved"].format(n=2)
    assert said(ctx) == ("retrying", "arrow_moved", said_retrying(moved))   # it says where the pointer was left
    assert calls(ctx)[-2:] == [("calling", None), ("not_sent", 3)] and records(ctx)[-1]["arrows"] == 2
    assert read_forms(ctx.db)[ID] == Progress(3, ("Barn red", BOXES, None))
    pane.keys.clear()
    assert turn(ctx, DELAYS_S[0]) == [ID]
    assert pane.keys == ["Down", ("type", TEXT), "Enter", *REVIEW]   # from the row where the pointer stands
    assert said(ctx) == RECORDED and pane.entries[-1]["toolUseResult"]["answers"] == ASKED


# From the review of the applier (2026-12-14), the three cases that rested on reading alone: a try that goes on at
# the review with its pointer left on `Cancel`; the stops of any answer and the device's rate, for a whole form's
# body; and his own words, kept for a question before the write's first, at the review.

def test_a_stop_at_the_review_that_leaves_its_pointer_on_cancel_is_gone_on_from_by_one_up_and_enter(tmp_path):
    ctx, pane = made(tmp_path)
    lost = []

    def up_lost(key):                                                # the review's Up, back from `Cancel`: once
        if key == "Up" and pane.dialog.review == 2 and not lost:
            lost.append(key)
            return True
        return False
    pane.on_key = up_lost
    assert submit(ctx)[0] == 202
    # Every question entered, and at the review Down, seen on `Cancel`, and an Up that is not seen to land: a stop
    # between the two is `arrow_moved` with row 2, and Enter is never sent there (C8.18's step 5).
    assert pane.keys == [*Q1, *Q2, *Q3, "Down", "Up"] and pane.open
    assert (pane.dialog.review, pane.dialog.done) == (2, None)
    moved = NOT_DELIVERED["arrow_moved"].format(n=2)
    assert moved == "an arrow was sent; the pointer was last seen on row 2"
    assert said(ctx) == ("retrying", "arrow_moved", said_retrying(moved))   # it sent nothing more: kept (C8.21)
    assert calls(ctx)[-2:] == [("calling", None), ("not_sent", 4)] and records(ctx)[-1]["arrows"] == 2
    assert read_forms(ctx.db)[ID] == Progress(4, ("Barn red", BOXES, TEXT), (False, False, True))
    assert shape(ctx)[0] == "delivering" and records(ctx, "own-submit") == []
    # The next try goes on where the dialog stands, at its review, which shows what this write entered: no question
    # is typed twice. Its pointer is found on `Cancel`: ONE Up, seen to bring it to `Submit answers`, and Enter.
    pane.keys.clear()
    stood = []
    pane.on_key = lambda key: stood.append((pane.dialog.review, key))   # the row under each key: nothing is lost
    assert turn(ctx, DELAYS_S[0]) == [ID]
    assert pane.keys == ["Up", "Enter"] and stood == [(2, "Up"), (1, "Enter")]   # no Down on `Cancel`, no Enter
    assert not pane.open and pane.dialog.done == "submitted" and said(ctx) == RECORDED
    assert pane.entries[-1]["toolUseResult"]["answers"] == ASKED
    assert calls(ctx)[-2:] == [("calling", None), ("answered", 4)]
    assert shape(ctx) == ("answered", None, {"step": 4, "steps": 4, "review": True}, REVIEW_ASK)
    assert records(ctx, "own-submit") == []                          # submitted by the write itself
    assert turn(ctx, 1) == [] and read_waits(ctx.db) == {} and pane.keys == ["Up", "Enter"]   # and never again


def switched_off(ctx, session):
    """`agent-inbox disable`: the kill switch. What lifts it is returned, as by each stop here."""
    ctx.cfg.kill_switch_path.write_text("")
    return ctx.cfg.kill_switch_path.unlink


def paused(ctx, session):
    """The router's third refusal of an answer to the session within ten minutes: its answers paused for ten."""
    for _ in range(REFUSALS_TO_PAUSE):
        ctx.switches.note_refusal(session.id, ctx.clock.now())
    return lambda: ctx.clock.advance(TARGET_PAUSE_S)


def unreachable(ctx, session):
    """The catalog's last listing of the session's host failed."""
    hosts = ctx.catalog.hosts
    ctx.catalog.hosts = lambda: {**hosts(), session.host: HostState(False, ctx.clock.now() - 60, None)}
    return lambda: setattr(ctx.catalog, "hosts", hosts)


STOPS = {"writes_disabled": (switched_off, lambda session, positron: {}),
         "target_paused": (paused, lambda session, positron: {"positron": True} if positron
                           else {"title": session.title, "positron": False}),
         "host_unreachable": (unreachable, lambda session, positron: {"host": session.host})}
RIGS = {"claude": (made, {}, ID, ANSWERS, [*Q1, *Q2, *Q3, *REVIEW]),
        "positron": (made, {"positron": True}, ID, ANSWERS, [*Q1, *Q2, *Q3, *REVIEW]),
        "pi": (made_pi, {}, PI_ID, [{"choice": "2"}, {"text": TEXT}],
               ["2", "Enter", "2", "1", "Up", "Enter", ("type", TEXT), "Enter", "Enter"])}


@pytest.mark.parametrize("tool", list(RIGS))
@pytest.mark.parametrize("code", list(STOPS))
def test_a_whole_form_meets_the_stops_of_any_answer_ahead_of_its_own_checks_and_gets_no_key(tmp_path, code, tool):
    make, how, item_id, answers, keys = RIGS[tool]
    ctx, pane = make(tmp_path, **how)
    (session,) = ctx.catalog.sessions().values()
    stop, args_of = STOPS[code]
    lift = stop(ctx, session)
    # The item is offered still, since no tick has read the stop (C1.9, "What a tap can still meet"), and the write
    # is refused as any answer is: 503, with the code and the line of C11.1 (C8.30's "Its checks").
    body = body_of(ctx, item_id, answers)
    status, got = post(ctx, item_id, body)
    args, (_, line) = args_of(session, bool(how)), REFUSALS[code]
    assert status == 503, "the write was not refused"
    assert (got["error"]["code"], got["error"]["args"]) == (code, args)
    assert got["error"]["reason"] == line.format(**{"title": "Positron item", **args})
    assert not how or session.title not in json.dumps(got)           # a Positron session's title is in no refusal
    # The stops stand ahead of the fork: a body that a check of the form's own would refuse, by its digest, its
    # `from` or the count of its answers, is refused by the stop all the same.
    for over in ({"digest": "0" * 64}, {"from": 2}, {"answers": answers[:1]}):
        assert refusal(ctx, item_id, answers, form=over)[:2] == (503, code)
    # Nothing is held, bound or typed, and the question stands as it stood.
    item = get_item(ctx.db, item_id)
    assert (item["state"], item["answer"], item["form"]["step"]) == ("open", None, 1)
    assert [ctx.db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] for table in ("holds", "answers")] == [0, 0]
    assert pane.keys == [] and calls(ctx) == [] and read_waits(ctx.db) == {} and read_forms(ctx.db) == {}
    assert ctx.switches.breaker()["tripped"] is False                # refused ahead of every check that counts
    # Once the stop is over, the same write is taken, and entered whole.
    lift()
    assert post(ctx, item_id, body)[0] == 202
    assert pane.keys == keys and not pane.open and said(ctx) == RECORDED


def test_a_whole_form_is_one_typed_operation_of_its_device_and_the_rate_is_its_last_check(shed):
    now = shed.clock.now()
    for _ in range(TYPED_BURST - 1):                                 # the device's burst, but for one (C3.1)
        shed.switches.take_typed(shed.device, False, now)
    # A body that a check of the form's own refuses spends nothing: the rate is the last check.
    assert refusal(shed, SHED_ID, SHED, form={"digest": "0" * 64})[:2] == (409, "item_changed")
    assert refusal(shed, SHED_ID, [{"choice": "7"}, *SHED[1:]])[:2] == (422, "invalid_choice")
    # A form of three answers is ONE answer of the device's: it takes the one operation that is left, not three.
    assert len(SHED) == 3 and submit(shed, SHED_ID, SHED, hold_ms=3000)[0] == 202
    assert held(shed, SHED_ID) == ("held", "held")
    # And the next whole form meets the rate, by C11.1's line: nothing is held for it.
    status, got = submit(shed, PICNIC_ID, [{"choice": "1"}], hold_ms=3000)
    assert status == 429, "the write was not refused"
    assert (got["error"]["code"], got["error"]["args"]) == ("device_rate", {})
    assert got["error"]["reason"] == "Too many answers in a minute: wait a moment."
    assert held(shed, PICNIC_ID) == ("open", None)
    assert shed.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 1
    # While the rate is spent a check of the form's own still refuses first, and by its own code.
    assert refusal(shed, PICNIC_ID, [{"choice": "7"}])[:2] == (422, "invalid_choice")
    shed.clock.advance(60 / TYPED_PER_MINUTE)                        # one operation's worth of the minute
    assert submit(shed, PICNIC_ID, [{"choice": "1"}], hold_ms=3000)[0] == 202
    assert refusal(shed, POSITRON_ID, SHED, hold_ms=3000)[:2] == (429, "device_rate")   # and it is spent again


OWN_WORDS = "Mustard, as the gate is"


def worded_first(tmp_path):
    """A Claude form whose first question he answered by its step in his own words, OWN_WORDS, which are kept for it
    with their mark; and the body that answers the rest whole, from its second question: `(ctx, pane, body)`."""
    ctx, pane = made(tmp_path)
    assert reply(ctx, OWN_WORDS)[0] == 202 and said(ctx) == ("sent", "chosen", "\N{CHECK MARK} Chosen 1 of 3")
    assert read_forms(ctx.db)[ID] == Progress(2, (OWN_WORDS, None, None), (True, False, False))
    assert done(ctx) == [(True, OWN_WORDS), (False, None), (False, None)]   # which is what the form shows him for it
    body = body_of(ctx, ID, ANSWERS[1:])
    assert body["form"]["from"] == 2
    pane.keys.clear()
    return ctx, pane, body


def test_his_words_kept_for_a_question_before_the_writes_first_are_read_at_the_review_and_submitted(tmp_path):
    ctx, pane, body = worded_first(tmp_path)
    assert post(ctx, ID, body)[0] == 202
    # The review shows his words for the first question, no option's label: it is read by what was kept for it,
    # the words with their mark, and submitted by this write itself, which the record confirms with the words.
    assert pane.keys == [*Q2, *Q3, *REVIEW] and not pane.open and said(ctx) == RECORDED
    assert pane.entries[-1]["toolUseResult"]["answers"] == {**ASKED, PAINT["question"]: OWN_WORDS}
    assert read_forms(ctx.db)[ID] == Progress(4, (OWN_WORDS, BOXES, TEXT), (True, False, True))
    assert receipts(ctx)[1:] == [SENDING, entered(2, 3), entered(3, 3), RECORDED]
    assert get_item(ctx.db, ID)["context"].endswith(f"1. {PAINT['question']} **{OWN_WORDS}**\n"
                                                    f"2. {TOOLS['question']} **{BOXES}**\n"
                                                    f"3. {SHELF['question']} **{TEXT}**")
    assert records(ctx, "own-submit") == []


def test_a_review_that_shows_an_option_where_his_words_were_kept_before_the_writes_first_is_not_submitted(tmp_path):
    ctx, pane, body = worded_first(tmp_path)
    pane.dialog.said[0], pane.dialog.taken[0] = None, 3              # Slate grey, chosen at the terminal since
    assert post(ctx, ID, body)[0] == 202
    # He was shown his words for that question: the review's own word of it is not taken in their place.
    assert pane.keys == [*Q2, *Q3] and pane.open and pane.dialog.review == 1   # entered, read, and no key more
    assert said(ctx) == OTHER_STEP and calls(ctx)[-2:] == [("calling", None), ("not_sent", 4)]
    # The item is put at its review with the answers that the dialog shows, for him to look at and to submit.
    assert shape(ctx) == ("open", "blocking", {"step": 4, "steps": 4, "review": True}, REVIEW_ASK)
    assert f"1. {PAINT['question']} **Slate grey**" in get_item(ctx.db, ID)["context"]
    assert read_forms(ctx.db)[ID] == Progress(4, ("Slate grey", BOXES, TEXT), (False, False, True))
    assert records(ctx, "own-submit") == []                          # nor does the gateway submit it by itself


def test_a_review_that_shows_other_words_than_were_kept_before_the_writes_first_is_left_to_the_terminal(tmp_path):
    ctx, pane, body = worded_first(tmp_path)
    pane.dialog.said[0] = "Somewhere between"                        # other words, typed at the terminal since
    assert post(ctx, ID, body)[0] == 202
    assert pane.keys == [*Q2, *Q3] and pane.open and pane.dialog.review == 1   # a review that it cannot read so
    reason = NOT_DELIVERED["at_terminal"]
    assert said(ctx) == ("undelivered", "at_terminal", f"Not delivered: {reason}")
    assert records(ctx, "own-submit") == []


PAGE_WORDS = "The old hamper"


def worded_page(tmp_path):
    """The same of a Pi batch: its first page answered by its step in his own words, and the body for the rest."""
    ctx, pane = made_pages(tmp_path)
    assert reply(ctx, PAGE_WORDS, PI_ID)[0] == 202
    assert read_forms(ctx.db)[PI_ID] == Progress(2, (PAGE_WORDS, None), (True, False))
    assert done(ctx, PI_ID) == [(True, PAGE_WORDS), (False, None)]
    body = body_of(ctx, PI_ID, [{"choice": "2"}])
    assert body["form"]["from"] == 2
    pane.keys.clear()
    return ctx, pane, body


def test_a_pi_review_is_read_with_his_words_kept_before_the_writes_first_and_the_record_confirms_them(tmp_path):
    ctx, pane, body = worded_page(tmp_path)
    assert post(ctx, PI_ID, body)[0] == 202
    assert pane.keys == ["2", "Enter", "Enter"] and not pane.open and said(ctx) == RECORDED
    # The record gives the first question his words, a response of the kind `freeform`, and the second its option.
    assert pinative.batch_result_of(pi_lines(*pane.entries), "call_1") == {
        "answers": (None, ("We do",)), "typed": (PAGE_WORDS, None), "cancelled": False}
    assert read_forms(ctx.db)[PI_ID] == Progress(3, (PAGE_WORDS, "We do"), (True, False))
    assert get_item(ctx.db, PI_ID)["context"].endswith(
        f"1. {BASKET[0]['question']} **{PAGE_WORDS}**\n2. {BASKET[1]['question']} **We do**")


def test_a_pi_review_that_shows_an_option_where_his_words_were_kept_before_the_writes_first_is_not_submitted(
        tmp_path):
    ctx, pane, body = worded_page(tmp_path)
    pane.answers[0], pane.kinds[0] = "Wicker", None                  # an option, chosen at the terminal since
    assert post(ctx, PI_ID, body)[0] == 202
    assert pane.keys == ["2", "Enter"] and pane.open and pane.page is None   # at its review, and no Enter there
    assert said(ctx) == OTHER_STEP
    assert shape(ctx, PI_ID) == ("open", "blocking", {"step": 3, "steps": 3, "review": True}, REVIEW_ASK)
    assert f"1. {BASKET[0]['question']} **Wicker**" in get_item(ctx.db, PI_ID)["context"]
    assert read_forms(ctx.db)[PI_ID] == Progress(3, ("Wicker", "We do"))
