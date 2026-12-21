"""A question of Pi's question bridge stays in the Inbox while its record holds its call pending (CC-230; the
coordinator's finding of 2026-12-21: update-tiers' question, a call that the bridge opened, was closed `Answered at
the terminal` 14 s after it came, while pi-ask-user's box still waited in its pane and its record had not changed).

The reader keeps, beside a session's reading, the record's own reading that a look of its pane is read against
(`PiNative._scripted`): while a call is at work (`readers.wardenscreen`), while the box of an `ask_user` call is
looked at for its editor (`PiNative._ask_screened`), and the like. A round that finds the file as it was screens
that kept reading again in place of reading the file (`PiNative.refresh_local`). The bridge's reading
(`questionbridge.observe`) is the record's own word and no look's, and its branch of `PiNative._screened` let go of
nothing: a session whose round before the question caught a command at work, or caught the call before its opening
was written, kept that older reading, and the first round after the opening that found the file as it was screened
it again, `none` or the call under its own id and not the bridge's. The withdrawal's rule 13
(`piasks.NativeAsks._native_evidence`) then closed the bridge's item as answered at the terminal, and for good,
since every later round found the file as it was. The bridge's branch now lets the older reading go.

The record here is a file of Pi's own entries, chained as Pi chains them, long enough that its tail does not reach
the bridge's enrollment, as a working session's does not; `pi-question-client` answers `describe` as pi-ask-user's
broker does. Update-tiers' record, as the coordinator gave it redacted, has the same shape: an OpenAI call id with
its bar, a question of two options that allows typed words, and the opening as the record's last entry. Every word
here is made up."""
import json

import pytest

from agent_inbox import questionbridge as bridge
from agent_inbox.canonical import canonical_json
from agent_inbox.engine import Engine
from agent_inbox.readers import wardenscreen
from agent_inbox.readers.pinative import TAIL_BYTES, PiNative, read_file
from agent_inbox.readers.run import RunResult
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, make_ctx, run
from tests.test_native_answer import Catalog
from tests.test_piasks import PI, SID

AT = "2026-12-21T20:58:14.821Z"
PI_SESSION = "0d9c8b7a-6f5e-4d3c-8b2a-1f0e9d8c7b6a"  # Pi's own id of the session, which the opening names
EPOCH, OPENING = "e" * 32, "0" * 31 + "1"
ENTRY = "c3ea4643"
CALL = "call_89e3|fc_0314"  # an id of OpenAI's responses: the call's and the item's, joined by a bar
COMMAND = "call_make|fc_0207"
QUESTION = {"question": "Which tier goes first?", "context": "Two tiers wait for the update.",
            "options": [{"title": "The lower tier"}, {"title": "The upper tier"}]}
SPEC = {"owner": "ask_user", "questions": [{**QUESTION, "allowMultiple": False, "allowFreeform": True,
                                            "allowComment": False, "allowSkip": False}]}
BOUND = dict(v=1, host="hera", deck=SID, session=PI_SESSION, epoch=EPOCH, entry=ENTRY, call=CALL,
             owner="ask_user", opening=OPENING, revision=1, digest=bridge.digest(SPEC))
ITEM = native_id(SID, "broker:" + bridge.digest(BOUND))  # the bridge's own item of the call
OWN = native_id(SID, CALL)  # the item that the call has where it is read as no bridge's


@pytest.fixture(autouse=True)
def no_timer(monkeypatch):
    """A call at work starts pi-warden's timer, which reads the session again SOON_S later: never within a test."""
    monkeypatch.setattr(wardenscreen, "SOON_S", 3600.0)


class Record:
    """A Pi session's record on disk, each entry written after the last as Pi writes it, and the broker of its
    opening, which `describe` asks (`questionbridge.exchange`): open with the specification, or as `said` says."""

    def __init__(self, root):
        self.path = root / SID / "2026-12-21T20-25-54-366Z_0d9c8b7a.jsonl"
        self.path.parent.mkdir(parents=True)
        self.entries = [{"type": "session", "version": 3, "id": PI_SESSION, "timestamp": AT, "cwd": "/work"}]
        self.said = "open"

    def add(self, *entries):
        for entry in entries:
            parent = next((one["id"] for one in reversed(self.entries) if one["type"] != "session"), None)
            self.entries.append({"id": f"e{len(self.entries):07x}", "timestamp": AT, **entry, "parentId": parent})
        self.path.write_bytes(b"".join(json.dumps(one).encode() + b"\n" for one in self.entries))

    def begun(self):
        """The bridge's enrollment, then a turn whose long result puts it out of reach of the record's tail."""
        self.add({"type": "custom", "customType": bridge.START, "data": {
            "v": 1, "deck": SID, "session": PI_SESSION, "host": "hera", "epoch": EPOCH, "owners": ["ask_user"]}},
            {"type": "message", "message": {"role": "user", "content": "Look at the tiers."}},
            assistant("look1", "call_look|fc_0101", "read", {"path": "tiers.nix"}),
            result("call_look|fc_0101", "read", "x" * (TAIL_BYTES + 4096)),
            {"type": "message", "message": {"role": "user", "content": "Update them."}})

    def asked(self):
        self.add(assistant(ENTRY, CALL, "ask_user", QUESTION))

    def opened(self):
        self.add({"type": "custom", "customType": bridge.OPEN, "data": BOUND})

    async def run(self, argv, *, stdin=None, timeout=None, env=None, max_stdout=None):
        assert argv == ["pi-question-client"] and json.loads(stdin)["op"] == "describe", argv
        if self.said == "fail":
            return RunResult(1, None, 0, "", False)
        data = {"state": "open", "binding": BOUND, "spec": SPEC} if self.said == "open" else \
            {"state": self.said, "binding": BOUND}
        return RunResult(0, data, len(canonical_json(data)), bridge.digest(data), False)


def assistant(entry, call, tool, arguments):
    return {"type": "message", "id": entry, "message": {
        "role": "assistant", "stopReason": "toolUse", "model": "m", "provider": "p",
        "content": [{"type": "toolCall", "id": call, "name": tool, "arguments": arguments}]}}


def result(call, tool, text):
    return {"type": "message", "message": {"role": "toolResult", "toolCallId": call, "toolName": tool,
                                           "content": [{"type": "text", "text": text}], "isError": False}}


def made(tmp_path):
    """A context whose reader is the gateway's own over the record, on hera, which takes bridge questions, and whose
    engine registers and withdraws what that reader reads."""
    ctx = make_ctx(tmp_path / "state")
    record = Record(tmp_path / "pi")
    ctx.catalog = Catalog(PI)
    ctx.question_hosts = frozenset({"hera"})
    ctx.run = record.run
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=(), remote=False)
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: PI}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    return ctx, record


def round_(ctx):
    """One round of the reader, LOCAL_PERIOD_S after the last, and the engine's tick after it: the reading kept."""
    ctx.clock.advance(10)
    run(ctx.pinative.refresh_local())
    run(ctx.engine.tick())
    return ctx.pinative.readings()[SID][0]


def stands(ctx, item_id=ITEM):
    """Where the item stands: its state, its reason's code and whether it is in the stream; None for no item."""
    item = get_item(ctx.db, item_id)
    return None if item is None else (item["state"], (item["reason"] or {}).get("code"), item["stream"] is not None)


OPEN = ("open", None, True)


def test_a_question_read_after_a_command_at_work_stays_open_while_its_record_stands(tmp_path):
    """Update-tiers' question, as its record gives it: a round caught the turn's command at work; the next found
    the question and its opening both, and the bridge's item came, which the round after closed as answered at
    the terminal. It stands now for as long as the record holds the call pending."""
    ctx, record = made(tmp_path)
    record.begun()
    record.add(assistant("make1", COMMAND, "bash", {"command": "make tiers"}))
    at_work = round_(ctx)
    assert (at_work.state, at_work.waiting[0][0]) == ("none", COMMAND)  # a look is kept against that reading
    record.add(result(COMMAND, "bash", "built"))
    record.asked()
    record.opened()
    rounds = [round_(ctx) for _ in range(5)]  # the question and its opening, then the record as it was
    assert all(reading.state == "pending" and reading.asked.call_id == "broker:" + bridge.digest(BOUND)
               and reading.asked.direct is not None for reading in rounds)
    assert stands(ctx) == OPEN and get_item(ctx.db, ITEM)["direct"]["spec"] == SPEC
    assert stands(ctx, OWN) is None  # and no item of the call by its own id, ever


def test_a_question_whose_call_was_read_before_its_opening_stays_open_while_its_record_stands(tmp_path):
    """A round that read the call in the moment before the bridge wrote its opening: the call was then no bridge's
    to the reader, its own item came, and a look was kept against its reading. Once the opening is read, the
    call keeps the route it was first shown by (`questionbridge.route`, legacy: answered at the terminal), and
    its item by the bridge's id stands for as long as the record holds the call pending; the earlier item does
    not come back."""
    ctx, record = made(tmp_path)
    record.begun()
    record.asked()
    first = round_(ctx)
    assert first.asked.call_id == CALL and first.opening is None and stands(ctx, OWN) == OPEN
    record.opened()
    rounds = [round_(ctx) for _ in range(5)]
    assert all(reading.state == "pending" and reading.asked.call_id == "broker:" + bridge.digest(BOUND)
               and reading.asked.terminal_only for reading in rounds)
    assert stands(ctx) == OPEN
    assert stands(ctx, OWN)[2] is False


@pytest.mark.parametrize("said", ["open", "fail", "closed"])
def test_a_question_read_whole_stays_open_whatever_its_broker_says_of_it_while_its_record_stands(tmp_path, said):
    """The question and its opening read in one round, as most are; then the broker's `describe` answers, fails,
    or says that the opening is closed. None of these closes the item: only the record says that a call is over."""
    ctx, record = made(tmp_path)
    record.begun()
    record.asked()
    record.opened()
    assert round_(ctx).asked.direct is not None and stands(ctx) == OPEN
    record.said = said
    rounds = [round_(ctx) for _ in range(4)]
    assert all(reading.state == "pending" and reading.asked.call_id == "broker:" + bridge.digest(BOUND)
               for reading in rounds)
    assert stands(ctx) == OPEN


def test_an_answer_given_at_the_terminal_still_closes_it(tmp_path):
    """The bridge's item leaves when the record holds the call's result: answered at the terminal."""
    ctx, record = made(tmp_path)
    record.begun()
    record.add(assistant("make1", COMMAND, "bash", {"command": "make tiers"}))
    round_(ctx)
    record.add(result(COMMAND, "bash", "built"))
    record.asked()
    record.opened()
    round_(ctx)
    round_(ctx)
    assert stands(ctx) == OPEN
    record.add({"type": "custom", "customType": bridge.CLOSE, "data": {"binding": BOUND, "state": "answered"}},
               result(CALL, "ask_user", "User answered: The lower tier"))
    assert round_(ctx).state == "none"
    assert stands(ctx) == ("resolved_elsewhere", "answered_in_pane", False)


@pytest.mark.parametrize("kept", ["a command at work", "the call before its opening"])
def test_the_bridges_reading_lets_go_of_the_reading_that_a_look_was_kept_against(tmp_path, kept):
    """The exact cause, at the reader: once the bridge's reading is made, the reader keeps no older reading of the
    record for a look (`PiNative._scripted`), so that a round finding the file as it was screens the bridge's."""
    ctx, record = made(tmp_path)
    record.begun()
    if kept == "a command at work":
        record.add(assistant("make1", COMMAND, "bash", {"command": "make tiers"}))
        before = round_(ctx)
        record.add(result(COMMAND, "bash", "built"))
        record.asked()
    else:
        record.asked()
        before = round_(ctx)
    assert ctx.pinative._scripted[SID] is before  # what the next look is read against
    record.opened()
    reading = read_file(record.path, record.path.stat())  # the record as a round reads it: its tail
    assert reading.opening == BOUND and reading.enrollment is None
    seen = run(ctx.pinative._screened(PI, reading))
    assert seen.asked.call_id == "broker:" + bridge.digest(BOUND)
    assert SID not in ctx.pinative._scripted
