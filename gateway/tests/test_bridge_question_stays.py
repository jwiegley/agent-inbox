"""A question of Pi's question bridge stays in the Inbox while its record holds its call pending (CC-230; the
coordinator's finding of 2026-12-21: update-tiers' question, a call that the bridge opened, was closed `Answered at
the terminal` 14 s after it came, while pi-ask-user's box still waited in its pane and its record had not changed).

The reader keeps, beside a session's reading, the record's own reading that a look of its pane is read against
(`PiNative._scripted`): while a call is at work (`readers.wardenscreen`), while the box of an `ask_user` call is
looked at for its editor (`PiNative._ask_screened`), while a goal draft's dialog is looked for
(`PiNative._goal_screened`). A round that finds the file as it was screens that kept reading again in place of
reading the file (`PiNative.refresh_local`). The bridge's reading (`questionbridge.observe`) is the record's own word
and no look's, and its branch of `PiNative._screened` let go of nothing: a session whose round before the question
caught a command at work, or caught the call before its opening was written, kept that older reading, and the first
round after the opening that found the file as it was screened it again, `none` or the call under its own id and
not the bridge's. The withdrawal's rule 13 (`piasks.NativeAsks._native_evidence`) then closed the bridge's item as
answered at the terminal, and for good, since every later round found the file as it was. The bridge's branch now
lets the older reading go, and pi-warden's timer with it, whose look may end after the bridge's reading is made.

And on a host that takes bridge questions a call with no opening is held (`PiNative._held_once`): an `ask_user` call
at every read while an earlier call of its own message has no result (its tool has not begun), and then at its first
sight, and a goal draft at the first look that reads its dialog whole. A read in the moment between the call's tool
beginning and its opening showed the call as no bridge's, its own item came and was then closed as answered at the
terminal, and the call's route was fixed by it to the terminal. Now the read after the hold brings the bridge's item
alone, or, where no opening ever comes, the call's own: the next read on hera, the host's next round elsewhere.
Where the record's tail holds the bridge's enrollment, the bridge's branch of `PiNative._screened` reads an
`ask_user` call with no opening, and its route counts each such read, the second fixing the call to the terminal
(`questionbridge.route`): that branch holds a call behind another the same before any read of it is counted, and
the route's own reserved read holds its first sight.

The record here is a file of Pi's own entries, chained as Pi chains them, long enough that its tail does not reach
the bridge's enrollment, as a working session's does not, or, where a test says so, short, as in a session's first
turns, whose tail holds it; `pi-question-client` answers `describe` as an owner's broker does. Update-tiers'
record, as the coordinator gave it redacted, has the same shape: an OpenAI call id with its bar, a question of two
options that allows typed words, and the opening as the record's last entry. Every word here is made up."""
import asyncio
import dataclasses
import json

import pytest

from agent_inbox import questionbridge as bridge
from agent_inbox.canonical import canonical_json
from agent_inbox.engine import Engine
from agent_inbox.readers import pinative, wardenscreen
from agent_inbox.readers.pinative import AWAITING_BROKER, NONE, TAIL_BYTES, PiNative, Reading, read_file
from agent_inbox.readers.run import RunResult
from agent_inbox.readers.wardenheld import CONFIRM_CALL
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, make_ctx, run
from tests.test_native_answer import Catalog
from tests.test_piasks import PI, SID

AT = "2026-12-21T20:58:14.821Z"
PI_SESSION = "0d9c8b7a-6f5e-4d3c-8b2a-1f0e9d8c7b6a"  # Pi's own id of the session, which an opening names
EPOCH = "e" * 32
FLAGS = {"allowMultiple": False, "allowFreeform": False, "allowComment": False, "allowSkip": False}
COMMAND = "call_make|fc_0207"  # a command of the turn, at work before the question
CHECK = "call_check|fc_0306"  # a command of the question's own message, before it


def question(words, titles, **flags):
    return {"question": words, "options": [{"title": title} for title in titles], **FLAGS, **flags}


def binding(owner, entry, call, spec, opening, host="hera"):
    """An opening of the bridge's as the owner writes it (`questionbridge.binding`)."""
    return dict(v=1, host=host, deck=SID, session=PI_SESSION, epoch=EPOCH, entry=entry, call=call, owner=owner,
                opening=opening, revision=1, digest=bridge.digest(spec))


def broker(bound):
    return "broker:" + bridge.digest(bound)


# pi-ask-user's question, update-tiers' shape: two options, and typed words allowed.
ENTRY, CALL = "c3ea4643", "call_89e3|fc_0314"  # an id of OpenAI's responses: the call's and the item's, by a bar
QUESTION = {"question": "Which tier goes first?", "context": "Two tiers wait for the update.",
            "options": [{"title": "The lower tier"}, {"title": "The upper tier"}]}
SPEC = {"owner": "ask_user", "questions": [{**QUESTION, **FLAGS, "allowFreeform": True}]}
BOUND = binding("ask_user", ENTRY, CALL, SPEC, "0" * 31 + "1")
ITEM = native_id(SID, broker(BOUND))  # the bridge's own item of the call
OWN = native_id(SID, CALL)  # the item that the call has where it is read as no bridge's

# The session's next question, asked once the first is answered.
NEXT_ENTRY, NEXT = "d4fb5754", "call_9af4|fc_0415"
NEXT_QUESTION = {"question": "Which tier goes second?", "options": [{"title": "The lower"}, {"title": "The upper"}]}
NEXT_SPEC = {"owner": "ask_user", "questions": [{**NEXT_QUESTION, **FLAGS, "allowFreeform": True}]}
NEXT_BOUND = binding("ask_user", NEXT_ENTRY, NEXT, NEXT_SPEC, "0" * 31 + "5")

# The same session on another host, which takes bridge questions too, and its question's opening there.
CLIO = dataclasses.replace(PI, host="clio", remote="clio")
CLIO_BOUND = binding("ask_user", ENTRY, CALL, SPEC, "0" * 31 + "6", host="clio")

# pi-warden's question of a bash call that a rule of its holds (CC-222).
HELD = "call_lock|fc_0303"
LOCK = {"command": "printf x >> tiers.lock"}
WARDEN_SPEC = {"owner": "warden", "review": json.dumps({"tool": "bash", "arguments": LOCK, "policy": {
    "level": "confirm", "mode": "confirm", "dialogRule": True}}, indent=2), "questions": [
    {**question("warden: allow this bash call?", ("Allow once", "Deny")), "context": "Why: the fixture's rule"}]}
WARDEN_BOUND = binding("warden", "lock1", HELD, WARDEN_SPEC, "0" * 31 + "2")

# pi-goal-x's goal draft (C8.23).
DRAFTED = "call_goal|fc_0404"
DRAFT = {"objective": "Update both tiers", "tasks": [{"title": "The lower tier"}, {"title": "The upper tier"}]}
GOAL_SPEC = {"owner": "propose_goal_draft", "review": json.dumps({"params": DRAFT}), "questions": [
    question("Confirm the goal draft?", ("Confirm", "Continue chatting", "Discard draft")),
    question("Completion auditor?", ("Enabled", "Disabled"))]}
GOAL_BOUND = binding("propose_goal_draft", "goal1", DRAFTED, GOAL_SPEC, "0" * 31 + "3")


@pytest.fixture(autouse=True)
def no_timer(monkeypatch):
    """A call at work starts pi-warden's timer, which reads the session again SOON_S later: never within a test
    that does not ask for it."""
    monkeypatch.setattr(wardenscreen, "SOON_S", 3600.0)


class Record:
    """A Pi session's record on disk, each entry written after the last as Pi writes it, and the brokers of its
    openings, which `describe` asks (`questionbridge.exchange`): open with each one's specification, or as `said`
    says."""

    def __init__(self, root):
        self.path = root / SID / "2026-12-21T20-25-54-366Z_0d9c8b7a.jsonl"
        self.path.parent.mkdir(parents=True)
        self.entries = [{"type": "session", "version": 3, "id": PI_SESSION, "timestamp": AT, "cwd": "/work"}]
        self.specs, self.said = {}, "open"

    def add(self, *entries):
        for entry in entries:
            parent = next((one["id"] for one in reversed(self.entries) if one["type"] != "session"), None)
            self.entries.append({"id": f"e{len(self.entries):07x}", "timestamp": AT, **entry, "parentId": parent})
        self.path.write_bytes(b"".join(json.dumps(one).encode() + b"\n" for one in self.entries))

    def begun(self, host="hera", tail=False):
        """The bridge's enrollment, of the session on `host`, then a turn whose long result puts it out of reach of
        the record's tail; or, with `tail`, a short one, as in a session's first turns, which leaves it in reach
        (pi-ask-user writes it at each start, reload, resume, new session, fork and move in the tree)."""
        self.add({"type": "custom", "customType": bridge.START, "data": {
            "v": 1, "deck": SID, "session": PI_SESSION, "host": host, "epoch": EPOCH,
            "owners": ["ask_user", "propose_goal_draft", "warden"]}},
            {"type": "message", "message": {"role": "user", "content": "Look at the tiers."}},
            assistant("look1", "call_look|fc_0101", "read", {"path": "tiers.nix"}),
            result("call_look|fc_0101", "read", "two tiers" if tail else "x" * (TAIL_BYTES + 4096)),
            {"type": "message", "message": {"role": "user", "content": "Update them."}})

    def at_work(self):
        """A command of the turn that runs, with no result yet."""
        self.add(assistant("make1", COMMAND, "bash", {"command": "make tiers"}))

    def done(self):
        self.add(result(COMMAND, "bash", "built"))

    def asked(self):
        self.add(assistant(ENTRY, CALL, "ask_user", QUESTION))

    def opened(self, bound=BOUND, spec=SPEC):
        self.specs[bridge.digest(bound)] = spec
        self.add({"type": "custom", "customType": bridge.OPEN, "data": bound})

    def far(self, words):
        """The far side's answer of the reader's one command for this session (`pinative.REMOTE_SCRIPT`):
        `unchanged` where the size that the reader last read is the file's, else the file's head and its tail,
        the whole lines of its last TAIL_BYTES, as the far side sends them."""
        assert words and words[0].split(":")[0] == SID, words
        data = self.path.read_bytes()
        part = {"file": [self.path.name, ""], "size": len(data)}
        if words[0] == f"{SID}:{len(data)}":
            part["state"] = "unchanged"
        else:
            start = max(0, len(data) - TAIL_BYTES)
            tail = [line.decode() for line in pinative.tail_lines(data[start:], whole=start == 0)]
            part.update(state="read", head=[data.split(b"\n", 1)[0].decode(), ""], tail=[*tail, ""])
        return RunResult(0, {SID: part}, len(json.dumps({SID: part})), "", False)

    async def run(self, argv, *, stdin=None, timeout=None, env=None, max_stdout=None):
        if stdin == pinative.REMOTE_SCRIPT:
            return self.far(argv[10:])
        if argv[-1] != "pi-question-client":
            return RunResult(255, None, 0, "", False)  # a look at a far pane: none is had here
        request = json.loads(stdin)
        assert request["op"] == "describe", request
        bound = request["binding"]
        if self.said == "fail":
            return RunResult(1, None, 0, "", False)
        data = {"state": "open", "binding": bound, "spec": self.specs[bridge.digest(bound)]} \
            if self.said == "open" else {"state": self.said, "binding": bound}
        return RunResult(0, data, len(canonical_json(data)), bridge.digest(data), False)


def assistant(entry, call, tool, arguments):
    return {"type": "message", "id": entry, "message": {
        "role": "assistant", "stopReason": "toolUse", "model": "m", "provider": "p",
        "content": [{"type": "toolCall", "id": call, "name": tool, "arguments": arguments}]}}


def result(call, tool, text):
    return {"type": "message", "message": {"role": "toolResult", "toolCallId": call, "toolName": tool,
                                           "content": [{"type": "text", "text": text}], "isError": False}}


def before_the_question(entry, call, tool, arguments):
    """One assistant's message of a call and then the question's, which Pi runs one after the other."""
    return {"type": "message", "id": entry, "message": {
        "role": "assistant", "stopReason": "toolUse", "model": "m", "provider": "p", "content": [
            {"type": "toolCall", "id": call, "name": tool, "arguments": arguments},
            {"type": "toolCall", "id": CALL, "name": "ask_user", "arguments": QUESTION}]}}


def made(tmp_path, session=PI):
    """A context whose reader is the gateway's own over the record of `session`, of hera unless it is given, the
    hosts hera and clio taking bridge questions and pi-warden's, and whose engine registers and withdraws what
    that reader reads. A session of another host is read by the reader's one command there (`Record.far`)."""
    ctx = make_ctx(tmp_path / "state")
    record = Record(tmp_path / "pi")
    ctx.catalog = Catalog(session)
    ctx.question_hosts = ctx.warden_question_hosts = frozenset({"hera", "clio"})
    ctx.run = record.run
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=(), remote=session.host != "hera")
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    return ctx, record


def round_(ctx):
    """One round of the reader, LOCAL_PERIOD_S after the last, and the engine's tick after it: the reading kept."""
    ctx.clock.advance(10)
    run(ctx.pinative.refresh_local())
    run(ctx.engine.tick())
    return ctx.pinative.readings()[SID][0]


def far_round(ctx):
    """The same of a session of another host: its host's round, REMOTE_PERIOD_S after the last."""
    ctx.clock.advance(pinative.REMOTE_PERIOD_S)
    run(ctx.pinative.refresh_remotes())
    run(ctx.engine.tick())
    return ctx.pinative.readings()[SID][0]


def stands(ctx, item_id=ITEM):
    """Where the item stands: its state, its reason's code and whether it is in the stream; None for no item."""
    item = get_item(ctx.db, item_id)
    return None if item is None else (item["state"], (item["reason"] or {}).get("code"), item["stream"] is not None)


OPEN = ("open", None, True)


# The bridge's reading lets go of what a look was kept against.

def test_a_question_read_after_a_command_at_work_stays_open_while_its_record_stands(tmp_path):
    """Update-tiers' question, as its record gives it: a round caught the turn's command at work; the next found
    the question and its opening both, and the bridge's item came, which the round after closed as answered at
    the terminal. It stands now for as long as the record holds the call pending."""
    ctx, record = made(tmp_path)
    record.begun()
    record.at_work()
    at_work = round_(ctx)
    assert (at_work.state, at_work.waiting[0][0]) == ("none", COMMAND)  # a look is kept against that reading
    record.done()
    record.asked()
    record.opened()
    rounds = [round_(ctx) for _ in range(5)]  # the question and its opening, then the record as it was
    assert all(reading.state == "pending" and reading.asked.call_id == broker(BOUND)
               and reading.asked.direct is not None for reading in rounds)
    assert stands(ctx) == OPEN and get_item(ctx.db, ITEM)["direct"]["spec"] == SPEC
    assert stands(ctx, OWN) is None  # and no item of the call by its own id, ever


def test_a_question_leaves_only_at_the_round_that_reads_its_result(tmp_path):
    """The bridge's item stands while the record holds the call pending, and leaves at the round that reads the
    call's result, answered at the terminal: not before it."""
    ctx, record = made(tmp_path)
    record.begun()
    record.at_work()
    round_(ctx)
    record.done()
    record.asked()
    record.opened()
    seen = []
    for _ in range(3):  # the question and its opening, then the record as it was
        round_(ctx)
        seen.append(stands(ctx))
    record.add({"type": "custom", "customType": bridge.CLOSE, "data": {"binding": BOUND, "state": "answered"}},
               result(CALL, "ask_user", "User answered: The lower tier"))
    round_(ctx)
    seen.append(stands(ctx))
    assert seen == [OPEN, OPEN, OPEN, ("resolved_elsewhere", "answered_in_pane", False)]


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
    assert all(reading.state == "pending" and reading.asked.call_id == broker(BOUND) for reading in rounds)
    assert stands(ctx) == OPEN


@pytest.mark.parametrize("said", ["fail", "changed"])
def test_a_question_keeps_its_place_in_his_list_through_one_round_in_which_its_broker_gives_no_word(tmp_path, said):
    """The broker asks agent-deck about its session before it answers, for 2.5 s at the most, and says `changed`
    where that took longer; the client may fail for a round too. Each took the question out of his list and gave
    it back at the next round (three times in an hour on hera, 2026-12-23; CC-242). It leaves at the second round
    in a row, and comes back at the first good one."""
    ctx, record = made(tmp_path)
    record.begun()
    record.asked()
    record.opened()
    seen = []
    for word in ("open", said, "open", said, said, said, "open", said):
        record.said = word
        round_(ctx)
        item = get_item(ctx.db, ITEM)
        seen.append((word, item["marks"]["needs_pane"] is None and all(one["enabled"] for one in item["options"])))
    assert seen == [("open", True), (said, True), ("open", True), (said, True), (said, False), (said, False),
                    ("open", True), (said, True)]


def test_the_next_question_is_not_shown_by_the_words_of_the_one_before_while_its_broker_gives_no_word(tmp_path):
    """What is kept of a broker's words is one opening's: the session's next question, whose broker fails at its
    first try, is the terminal's until it answers."""
    ctx, record = made(tmp_path)
    record.begun()
    record.asked()
    record.opened()
    assert round_(ctx).asked.direct is not None
    record.add(result(CALL, "ask_user", "User answered: The lower tier"),
               assistant(NEXT_ENTRY, NEXT, "ask_user", NEXT_QUESTION))
    record.opened(NEXT_BOUND, NEXT_SPEC)
    record.said = "fail"
    following = native_id(SID, broker(NEXT_BOUND))
    round_(ctx)
    assert get_item(ctx.db, following)["marks"]["needs_pane"] == "Answer at the terminal"
    record.said = "open"
    round_(ctx)
    item = get_item(ctx.db, following)
    assert item["marks"]["needs_pane"] is None
    assert [one["label"] for one in item["options"]] == ["The lower", "The upper"]


def test_a_question_touched_at_its_terminal_and_left_there_comes_back_to_his_list(tmp_path):
    """A key in the question's box makes it the terminal's alone for half a minute (pi-ask-user's TERMINAL_MS;
    CC-241): the item is then answered at the terminal, which keeps it out of the page's list. Left alone, the
    broker opens it again, and the same item takes a tap as before."""
    ctx, record = made(tmp_path)
    record.begun()
    record.asked()
    record.opened()

    def seen():
        round_(ctx)
        item = get_item(ctx.db, ITEM)
        return item["marks"]["needs_pane"], [one["enabled"] for one in item["options"]], stands(ctx)

    free, taken = (None, [True, True], OPEN), ("Answer at the terminal", [False, False], OPEN)
    assert seen() == free
    record.said = "local"
    assert [seen(), seen()] == [taken, taken]
    record.said = "open"
    assert [seen(), seen()] == [free, free]
    assert stands(ctx, OWN) is None  # and never another item of the call


async def pi_wardens_dialog(reader, session, reading):
    """A look at the pane as it shows pi-warden's own dialog of the held call (`wardenscreen._on_screen`), which
    stands there while the bridge's question of it does."""
    return Reading("pending", wardenscreen.asked_of(reading, HELD, ("Allow this bash call?",))), None


def test_pi_wardens_question_read_after_its_call_at_work_stays_open_while_its_record_stands(tmp_path, monkeypatch):
    """A question that pi-warden opens of a bash call it holds: a round read the call at work, with no opening
    yet; the next found its opening. The bridge's item stands, and pi-warden's own dialog in the pane is no item of
    its own: the older reading, screened again, read that dialog as one."""
    monkeypatch.setattr(wardenscreen, "_on_screen", pi_wardens_dialog)
    ctx, record = made(tmp_path)
    record.begun()
    record.add(assistant("lock1", HELD, "bash", LOCK))
    at_work = round_(ctx)
    assert (at_work.state, at_work.waiting[0][0]) == ("none", HELD)
    record.opened(WARDEN_BOUND, WARDEN_SPEC)
    rounds = [round_(ctx) for _ in range(4)]
    assert all(reading.asked.call_id == broker(WARDEN_BOUND) and reading.asked.direct is not None
               for reading in rounds)
    item = native_id(SID, broker(WARDEN_BOUND))
    assert stands(ctx, item) == OPEN and get_item(ctx.db, item)["risk"]["level"] == "protected"
    assert stands(ctx, native_id(SID, CONFIRM_CALL + HELD)) is None


async def no_dialog_yet(reader, session, asked):
    """A look at the pane that finds no dialog of pi-goal-x's there yet (`PiNative._goal_on_screen`)."""
    return NONE, pinative._NO_DIALOG


async def dialog_drawn(reader, session, asked):
    """A look at the pane that reads pi-goal-x's dialog of the draft whole (`PiNative._goal_on_screen`)."""
    return Reading("pending", dataclasses.replace(asked, auditor=True)), None


@pytest.mark.parametrize("look", [no_dialog_yet, dialog_drawn], ids=["no dialog yet", "its dialog drawn"])
def test_a_goal_draft_read_before_its_opening_stays_open_while_its_record_stands(tmp_path, monkeypatch, look):
    """pi-goal-x's goal draft: a round read its call before the bridge's opening, and found no dialog of it in the
    pane yet, or its dialog drawn already, which is held for that read as a question's call is; the next found the
    opening. The bridge's item stands, and the draft's own item is never made: the older reading, screened again,
    found no dialog and so no call pending, and a dialog read whole made no item, its route the bridge's."""
    monkeypatch.setattr(PiNative, "_goal_on_screen", look)
    ctx, record = made(tmp_path)
    record.begun()
    record.add({"type": "custom", "customType": pinative.GOAL_ENTRY, "data": {
        "version": pinative.GOAL_ENTRY_VERSION, "mode": "goal", "startedAt": AT}},
        assistant("goal1", DRAFTED, pinative.GOAL_TOOL, DRAFT))
    first = round_(ctx)
    if look is no_dialog_yet:
        assert first.state == "none" and ctx.pinative._scripted[SID].asked.call_id == DRAFTED
    else:
        assert (first.state, first.cause) == ("unknown", AWAITING_BROKER)
    record.opened(GOAL_BOUND, GOAL_SPEC)
    rounds = [round_(ctx) for _ in range(4)]
    assert all(reading.asked.call_id == broker(GOAL_BOUND) and reading.asked.direct is not None
               for reading in rounds)
    item = native_id(SID, broker(GOAL_BOUND))
    assert stands(ctx, item) == OPEN and get_item(ctx.db, item)["direct"]["spec"] == GOAL_SPEC
    assert stands(ctx, native_id(SID, DRAFTED)) is None


def test_pi_wardens_timer_keeps_nothing_once_the_bridges_reading_is_made(tmp_path, monkeypatch):
    """pi-warden's timer, begun by a round that read a command at work, looks at the pane while the command still
    runs; the next round reads the question and its opening; then the look ends. The timer keeps nothing of the
    older reading, and the bridge's item stands."""
    monkeypatch.setattr(wardenscreen, "SOON_S", 0.0)
    ctx, record = made(tmp_path)
    record.begun()
    record.at_work()

    async def raced():
        looking, release = asyncio.Event(), asyncio.Event()

        async def held_open(reader, session, reading):  # the timer's look, held open until it is let end
            looking.set()
            await release.wait()
            return None, wardenscreen.NO_DIALOG
        monkeypatch.setattr(wardenscreen, "_on_screen", held_open)
        reader = ctx.pinative
        ctx.clock.advance(10)
        await reader.refresh_local()  # the command at work, and pi-warden's timer begun
        timer = reader._warden_soon[SID]
        await asyncio.wait_for(looking.wait(), timeout=10)  # its look, the command still at work
        record.done()
        record.asked()
        record.opened()
        ctx.clock.advance(10)
        await reader.refresh_local()  # the question and its opening
        await ctx.engine.tick()
        opened = stands(ctx)
        release.set()  # the look ends
        await asyncio.wait_for(timer, timeout=10)
        ctx.clock.advance(10)
        await reader.refresh_local()  # the record as it was
        await ctx.engine.tick()
        kept = reader.readings()[SID][0]
        return opened, (kept.state, getattr(kept.asked, "call_id", None)), stands(ctx)
    assert run(raced()) == (OPEN, ("pending", broker(BOUND)), OPEN)


@pytest.mark.parametrize("kept", ["a command at work", "the call read twice before its opening"])
def test_the_bridges_reading_lets_go_of_what_a_look_was_kept_against_and_of_pi_wardens_timer(tmp_path, kept):
    """The exact cause, at the reader: once the bridge's reading is made, the reader keeps no older reading of the
    record for a look (`PiNative._scripted`) and no timer of pi-warden's, so that a round finding the file as it
    was screens the bridge's reading."""
    ctx, record = made(tmp_path)
    record.begun()

    async def screened():  # in one loop, where the timer that a round begins stands until it is let go
        reader = ctx.pinative
        if kept == "a command at work":
            record.at_work()
            await reader.refresh_local()
            record.done()
            record.asked()
        else:
            record.asked()
            await reader.refresh_local()  # held, one read
            ctx.clock.advance(10)
            await reader.refresh_local()  # then the call's own, which its box is looked at against
        before = (reader._scripted.get(SID) is reader.readings()[SID][0], SID in reader._warden_soon)
        record.opened()
        reading = read_file(record.path, record.path.stat())  # the record as a round reads it: its tail
        seen = await reader._screened(PI, reading)
        return before, reading, seen, (SID in reader._scripted, SID in reader._warden_soon)
    before, reading, seen, after = run(screened())
    assert before == (True, kept == "a command at work")
    assert reading.opening == BOUND and reading.enrollment is None
    assert seen.asked.call_id == broker(BOUND)
    assert after == (False, False)  # neither the older reading nor pi-warden's timer is kept


# The first sight of a call with no opening, held for one read.

def test_a_call_read_before_its_opening_is_held_one_read_and_then_is_the_bridges_alone(tmp_path):
    """A round that read the call in the moment before the bridge wrote its opening: nothing is shown of it, and
    the next read, which shows the opening, brings the bridge's item alone, answered from the Inbox. The call's own
    item is never made, so nothing is closed as answered at the terminal, and the call's route is the bridge's."""
    ctx, record = made(tmp_path)
    record.begun()
    record.asked()
    first = round_(ctx)
    assert (first.state, first.cause) == ("unknown", AWAITING_BROKER)
    assert stands(ctx) is None and stands(ctx, OWN) is None
    record.opened()
    rounds = [round_(ctx) for _ in range(5)]
    assert all(reading.state == "pending" and reading.asked.call_id == broker(BOUND)
               and reading.asked.direct is not None and not reading.asked.terminal_only for reading in rounds)
    assert stands(ctx) == OPEN and get_item(ctx.db, ITEM)["marks"]["needs_pane"] is None
    assert stands(ctx, OWN) is None


@pytest.mark.parametrize("tail", [False, True], ids=["the enrollment out of the tail's reach",
                                                     "the enrollment in the tail"])
def test_a_question_that_the_bridge_never_opens_comes_one_read_later(tmp_path, tail):
    """A question on a host that takes bridge questions, whose opening never comes, as of a Pi without the bridge:
    held for one read, and then the call's own item, one read later than before. A round before it caught a
    command at work, and the hold lets go of the reading kept for that look as well: a round that finds the file as
    it was would screen that one first, and never read the call again. Where the record's tail holds the bridge's
    enrollment, the bridge's branch reads the call, which waits behind no other: its route holds that read
    (`questionbridge.route`, reserved) and fixes the call to the terminal at the next (the bridge's plan: ambiguous
    enrollment on an opted-in host fails closed), and its own item comes then, to be answered at the terminal."""
    ctx, record = made(tmp_path)
    record.begun(tail=tail)
    record.at_work()
    round_(ctx)
    record.done()
    record.asked()
    first = round_(ctx)
    assert (first.state, first.cause) == ("unknown", AWAITING_BROKER) and stands(ctx, OWN) is None
    rounds = [round_(ctx) for _ in range(3)]
    assert all(reading.state == "pending" and reading.asked.call_id == CALL and reading.asked.terminal_only == tail
               for reading in rounds)
    assert stands(ctx, OWN) == OPEN and get_item(ctx.db, OWN)["native"]["tool_use_id"] == CALL


@pytest.mark.parametrize("behind", [False, True], ids=["the call alone",
                                                       "the call behind another, the enrollment in the tail"])
def test_a_host_that_takes_no_bridge_question_shows_a_call_at_its_first_sight(tmp_path, behind):
    """No hold where the host takes no bridge questions: the call's own item comes at the first read, as ever; and
    so where it waits behind another call of its message and the record's tail holds the bridge's enrollment, at the
    first read after that call has its result: before it, the call's tool has not begun (CC-237)."""
    ctx, record = made(tmp_path)
    ctx.question_hosts = frozenset()
    record.begun(tail=behind)
    if behind:
        record.add(before_the_question(ENTRY, CHECK, "bash", {"command": "make check"}))
        assert round_(ctx) == NONE and stands(ctx, OWN) is None
        record.add(result(CHECK, "bash", "checked"))
    else:
        record.asked()
    first = round_(ctx)
    assert (first.state, getattr(first.asked, "call_id", None)) == ("pending", CALL) and stands(ctx, OWN) == OPEN


@pytest.mark.parametrize("session,tail", [(PI, False), (PI, True), (CLIO, True)], ids=[
    "the enrollment out of the tail's reach", "the enrollment in the tail", "another host, the enrollment in the tail"])
def test_a_question_behind_another_call_of_its_message_is_held_until_that_call_has_its_result(tmp_path, session,
                                                                                               tail):
    """A message with a command and then the question: Pi runs its calls one after another, so while the command
    runs the question's tool has not begun, and neither its box nor its opening stands. Held every read of it,
    the call noted at none, and the reading kept for the look at an earlier command let go; once the command has
    its result, the question's first sight is held one read as ever, and then the bridge's item alone comes, never
    the call's own. So too where the record's tail holds the bridge's enrollment, as in a session's first turns,
    and the bridge's branch reads the call (`questionbridge.observe`): no read of it while the command runs counts
    toward its route, which the second read with no opening would fix to the terminal (`questionbridge.route`),
    and the route's own reserved read is its first sight's hold; and on another host, at each of its host's
    rounds."""
    ctx, record = made(tmp_path, session)
    read, bound = (round_, BOUND) if session.host == "hera" else (far_round, CLIO_BOUND)
    record.begun(session.host, tail)
    record.at_work()  # an earlier message's command: a look is kept against its reading
    read(ctx)
    record.done()
    record.add(before_the_question(ENTRY, CHECK, "bash", {"command": "make check"}))
    running = [read(ctx) for _ in range(3)]
    assert all(reading == NONE and [one[0] for one in reading.waiting] == [CHECK] for reading in running), running
    assert stands(ctx, OWN) is None and SID not in ctx.pinative._unopened
    record.add(result(CHECK, "bash", "checked"))  # the question's tool begins, its opening not yet written
    begun = read(ctx)
    assert (begun.state, begun.cause) == ("unknown", AWAITING_BROKER) and stands(ctx, OWN) is None
    record.opened(bound)
    rounds = [read(ctx) for _ in range(3)]
    assert all(reading.asked.call_id == broker(bound) and reading.asked.direct is not None for reading in rounds)
    assert stands(ctx, native_id(SID, broker(bound))) == OPEN and stands(ctx, OWN) is None


def test_a_question_behind_a_long_command_is_no_unreadable_record_for_health(tmp_path):
    """A question that waits 400 s behind a command of its own message is read at each round, the command alone
    waiting: its record was read, so the session is none of Health's unread sessions; and a call held for the bridge
    (`awaiting-broker`) is held after a read of its record, and is none of them either however long (CC-237)."""
    ctx, record = made(tmp_path)
    record.begun("hera", True)
    record.add(before_the_question(ENTRY, CHECK, "bash", {"command": "make check"}))
    for _ in range(40):
        assert round_(ctx) == NONE and ctx.pinative.unread_sessions(ctx.clock.now()) == []
    ctx.pinative._readings[SID] = pinative.unknown(AWAITING_BROKER)
    ctx.pinative._note_unread([PI])
    assert ctx.pinative.unread_sessions(ctx.clock.now() + 400) == []


def test_pi_wardens_question_of_a_held_call_with_a_question_behind_it_is_the_bridges(tmp_path):
    """A message with a bash call that pi-warden holds and then a question, the record's tail holding the bridge's
    enrollment. Before pi-warden's opening the question is no question, behind the held call as behind any other
    (CC-237); the opening then makes the reading pi-warden's question (`questionbridge.markers`), and the bridge's
    item of pi-warden's question comes at once: the hold is of a call with no opening, never of an opening's
    question. The question behind has no item while the held call waits."""
    ctx, record = made(tmp_path)
    record.begun(tail=True)
    record.add(before_the_question("lock1", HELD, "bash", LOCK))
    held = round_(ctx)
    assert held == NONE and [one[0] for one in held.waiting] == [HELD]
    record.opened(WARDEN_BOUND, WARDEN_SPEC)
    rounds = [round_(ctx) for _ in range(3)]
    assert [(reading.state, getattr(reading.asked, "call_id", None)) for reading in rounds] == [
        ("pending", broker(WARDEN_BOUND))] * 3
    assert all(reading.asked.direct is not None for reading in rounds)
    assert stands(ctx, native_id(SID, broker(WARDEN_BOUND))) == OPEN and stands(ctx, OWN) is None


def test_two_questions_in_a_row_are_each_the_bridges(tmp_path):
    """The first question answered at the terminal and the next asked at once: the next's first sight is held one
    read, and the first's item stands that read longer (it leaves at the read after, answered at the terminal);
    then the next is the bridge's alone, and neither call has an item of its own."""
    ctx, record = made(tmp_path)
    record.begun()
    record.asked()
    record.opened()
    assert round_(ctx).asked.call_id == broker(BOUND) and stands(ctx) == OPEN
    record.add({"type": "custom", "customType": bridge.CLOSE, "data": {"binding": BOUND, "state": "answered"}},
               result(CALL, "ask_user", "User answered: The lower tier"),
               assistant(NEXT_ENTRY, NEXT, "ask_user", NEXT_QUESTION))
    held = round_(ctx)
    assert (held.state, held.cause) == ("unknown", AWAITING_BROKER) and stands(ctx) == OPEN
    record.opened(NEXT_BOUND, NEXT_SPEC)
    rounds = [round_(ctx) for _ in range(3)]
    assert all(reading.asked.call_id == broker(NEXT_BOUND) and reading.asked.direct is not None
               for reading in rounds)
    assert stands(ctx) == ("resolved_elsewhere", "answered_in_pane", False)
    assert stands(ctx, native_id(SID, broker(NEXT_BOUND))) == OPEN
    assert stands(ctx, OWN) is None and stands(ctx, native_id(SID, NEXT)) is None


def test_a_session_that_the_reader_forgets_is_held_again_when_it_is_read_again(tmp_path):
    """What the reader keeps of a session goes when the catalog lists it no more (`PiNative._forget`), the call
    noted at its first sight among it: listed again, its call with no opening is a first sight again, and held."""
    ctx, record = made(tmp_path)
    record.begun()
    record.asked()
    first = round_(ctx)
    session = ctx.catalog.listed.pop(SID)  # the catalog lists it no more: the reader forgets it
    run(ctx.pinative.refresh_local())
    ctx.catalog.listed[SID] = session  # and lists it again
    again = round_(ctx)
    assert [(one.state, one.cause) for one in (first, again)] == [("unknown", AWAITING_BROKER)] * 2
    assert stands(ctx, OWN) is None


@pytest.mark.parametrize("opened", [True, False], ids=["its opening comes", "no opening comes"])
def test_a_call_on_another_host_is_held_until_its_hosts_next_round(tmp_path, opened):
    """A session of another host is read by its host's one command, a round every REMOTE_PERIOD_S: the call's first
    sight with no opening is held until that host's next round, which brings the bridge's item alone where the
    opening has come, or else the call's own."""
    ctx, record = made(tmp_path, CLIO)
    record.begun()
    record.asked()
    first = far_round(ctx)
    assert (first.state, first.cause) == ("unknown", AWAITING_BROKER) and stands(ctx, OWN) is None
    if opened:
        record.opened(CLIO_BOUND)
    rounds = [far_round(ctx) for _ in range(3)]
    if opened:
        assert all(reading.asked.call_id == broker(CLIO_BOUND) and reading.asked.direct is not None
                   for reading in rounds)
        assert stands(ctx, native_id(SID, broker(CLIO_BOUND))) == OPEN and stands(ctx, OWN) is None
    else:
        assert all(reading.state == "pending" and reading.asked.call_id == CALL for reading in rounds)
        assert stands(ctx, OWN) == OPEN
