"""One tap on a question of Pi's question bridge (CC-222; John's J245 of 2026-12-20, of pi-warden's "warden: allow
this bash call?": "It should only need a click of "Allow once", on a button within the inbox list or the right-side
entry."): which specifications carry their options as the item's own (`questionbridge.one_tap`, `shape.piask`), the
answer call that takes a tap on one, from the row or from the screen (`api.writes._check_item`, `_check_bridge`), and
its delivery through the bridge as the editor's whole answer of that one choice (`executors.direct.send`).

The session's record is a list of Pi's own entries, chained as Pi chains them, and `pi-question-client` is answered
as pi-ask-user's broker answers it (question.ts, `Pending.request`): `describe` with the specification, `submit`
accepted, and the owner's result then written to the record as the owner writes it, ask_user's tool result and
pi-warden's decision (`agent-inbox.decision.v1`). Nothing here types a key. Every word here is made up."""
import copy
import dataclasses
import json
import uuid
from pathlib import Path

import pytest

from agent_inbox import questionbridge as bridge
from agent_inbox import questionowners
from agent_inbox.api import writes
from agent_inbox.api.app import build_app
from agent_inbox.canonical import canonical_json
from agent_inbox.clock import ts
from agent_inbox.engine import Engine
from agent_inbox.model import display_digest
from agent_inbox.readers.pinative import Asked, judge
from agent_inbox.readers.run import RunResult, TextResult
from agent_inbox.shape.piask import native_id, shape_pi_ask
from agent_inbox.store import get_item, put_item, txn
from agent_inbox.vocab import GatewayError
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, client_for, enrol, make_ctx, run, settled, signed
from tests.test_native_answer import Catalog
from tests.test_piasks import PI, SID

pytestmark = pytest.mark.usefixtures("no_waits")

AT = "2026-11-30T02:10:00.000Z"
PI_SESSION = "0d9c8b7a-6f5e-4d3c-8b2a-1f0e9d8c7b6a"  # Pi's own id of the session, which the binding names
EPOCH, OPENING = "e" * 32, "0" * 31 + "1"
ENTRY, CALL = "assistant1", "call_1"
COMMAND = "printf x >> question_fixture"
WARDEN_ASK = "warden: allow this bash call?"
WARDEN_CONTEXT = "Why: fixture rule\n\nRemote decision expires after 5 minutes. Approval is not proof of execution."
# pi-goal-x's goal-draft confirmation through the bridge, in the shape that it is asked live (CC-226; John's J254): Q1
# "Review goal draft", with Confirm, Continue chatting and Discard draft; Q2 "Completion auditor", with Enabled and
# Disabled; no typed words, note or skip; its review the draft's metadata. Every word of the draft is made up.
GOAL_DRAFT = json.loads((Path(__file__).parent / "fixtures" / "bridge_goal_draft.json").read_text())
# pi-goal-x's task list's confirmation in the one shape that its build 0.37.1 asks it (extensions/question-owners.js):
# "Review task list", of "Confirm task list" and "Keep current tasks" (CC-233; John's J263). Every word is made up.
TASK_LIST = json.loads((Path(__file__).parent / "fixtures" / "bridge_task_list.json").read_text())
# agent-deck's row of the session, as the executor lists it afresh before it reads the record (`direct.live_record`)
LISTED = {"id": SID, "title": PI.title, "group": PI.group, "tool": "pi", "status": "waiting",
          "tmux_session": PI.tmux_session, "path": "/work", "last_activity_at": "2026-11-30T02:00:00Z",
          "viewers": [], "profile": "default"}


def flags(**over):
    return {"allowMultiple": False, "allowFreeform": False, "allowComment": False, "allowSkip": False, **over}


def question(words="Pick a sample", options=("Alpha", "Beta"), **over):
    return {"question": words, "options": [{"title": title} for title in options], **flags(**over)}


def spec_of(owner="ask_user", *questions, **more):
    """A specification as the owner's broker describes it: ask_user's one question by default, and pi-warden's
    question of a bash call for `warden`, with its review, the call as JSON."""
    if owner == "warden":
        review = json.dumps({"tool": "bash", "arguments": {"command": COMMAND},
                             "policy": {"level": "confirm", "mode": "confirm", "dialogRule": True}}, indent=2)
        return {"owner": "warden", "review": review, "questions": list(questions) or [
            {**question(WARDEN_ASK, ("Allow once", "Deny")), "context": WARDEN_CONTEXT}], **more}
    return {"owner": owner, "questions": list(questions) or [question()], **more}


def reply(data):
    """What `pi-question-client` prints, as the bridge reads it (`questionbridge.exchange`)."""
    return RunResult(0, data, len(canonical_json(data)), bridge.digest(data), False)


class Pane:
    """A Pi session stopped in a call that the bridge opened: its record, and the client that reaches its broker.
    `calls` are the ops asked of the client in their order, and `submitted` the answers of each submit."""

    def __init__(self, owner="ask_user", spec=None):
        self.owner, self.spec = owner, spec or spec_of(owner)
        if owner == "warden":
            call = {"type": "toolCall", "id": CALL, "name": "bash", "arguments": {"command": COMMAND}}
        elif owner in ("propose_goal_draft", "set_goal_tasks"):
            # pi-goal-x's own call, whose parameters its review carries, as the owner's rules compare them
            # (`questionowners.agrees`)
            params = json.loads(self.spec["review"])["params"]
            call = {"type": "toolCall", "id": CALL, "name": owner, "arguments": params}
        else:
            # The call's arguments as pi-ask-user's are, which the reader compares with the specification
            # (`questionbridge.agrees`): its question, its context and its options, and whether it takes typed words
            # and several; and for a series (CC-245) `questions`, each of them so.
            asked = [{**{key: one[key] for key in ("question", "options", "allowFreeform", "allowMultiple")},
                      **({"context": one["context"]} if "context" in one else {})} for one in self.spec["questions"]]
            arguments = asked[0] if len(asked) == 1 else {"questions": asked}
            call = {"type": "toolCall", "id": CALL, "name": owner, "arguments": arguments}
        self.bound = dict(v=1, host="hera", deck=SID, session=PI_SESSION, epoch=EPOCH, entry=ENTRY, call=CALL,
                          owner=owner, opening=OPENING, revision=1, digest=bridge.digest(self.spec))
        self.entries = [{"type": "session", "version": 3, "id": PI_SESSION, "timestamp": AT, "cwd": "/work"}]
        self.add({"type": "custom", "customType": bridge.START, "data": {
            "v": 1, "deck": SID, "session": PI_SESSION, "host": "hera", "epoch": EPOCH, "owners": [owner]}})
        self.add({"type": "message", "message": {"role": "user", "content": "Go on."}})
        self.add({"type": "message", "id": ENTRY, "message": {
            "role": "assistant", "content": [{"type": "text", "text": "Let me ask."}, call], "stopReason": "toolUse",
            "model": "m", "provider": "p"}})
        self.add({"type": "custom", "customType": bridge.OPEN, "data": self.bound})
        self.calls, self.submitted, self.keys = [], [], []

    def add(self, entry):
        """`entry` written to the record after the last, its parent, as Pi writes each."""
        parent = next((one["id"] for one in reversed(self.entries) if one["type"] != "session"), None)
        self.entries.append({"id": f"e{len(self.entries):07x}", "timestamp": AT, **entry, "parentId": parent})

    def lines(self):
        return [json.dumps(one).encode() for one in self.entries]

    def direct(self):
        return {"v": 1, "opening": bridge.digest(self.bound), "spec": self.spec, "textLimit": 4000,
                "commentLimit": 500}

    def reading(self):
        """The record as the reader's round reads it, the bridge's opening seen and described
        (`questionbridge.observe`) while the call stands."""
        reading = judge(self.lines(), whole=True)
        if reading.state != "pending" or reading.opening != self.bound:
            return reading
        asked = dataclasses.replace(reading.asked, direct=self.direct(), call_id="broker:" + bridge.digest(self.bound),
                                    terminal_only=False)
        return dataclasses.replace(reading, asked=asked)

    async def run(self, argv, *, stdin=None, timeout=None, env=None, max_stdout=None):
        if argv[1:] == ["list", "--json"]:
            return reply([LISTED])
        assert argv == ["pi-question-client"] and timeout == 12
        message = json.loads(stdin)
        assert message["binding"] == self.bound
        self.calls.append(message["op"])
        if message["op"] == "describe":
            return reply({"state": "open", "binding": self.bound, "spec": self.spec, "remaining": None})
        assert message["op"] == "submit" and set(message) == {"op", "binding", "attempt", "display", "answers"}
        answers = message["answers"]
        self.submitted.append(answers)
        receipt = {"binding": self.bound, "attempt": message["attempt"], "display": message["display"],
                   "response": bridge.digest(answers)}
        self.add({"type": "custom", "customType": bridge.CLOSE, "data": {"binding": self.bound, "state": "accepted"}})
        if self.owner == "warden":
            outcome = ("allowed", "denied")[int(answers[0]["choices"][0]) - 1]
            self.add({"type": "custom", "customType": questionowners.DECISION,
                      "data": {"receipt": receipt, "outcome": outcome}})
            self.add({"type": "message", "message": {"role": "toolResult", "toolCallId": CALL, "toolName": "bash",
                                                     "isError": False, "content": [{"type": "text", "text": "x"}]}})
        elif self.owner == "propose_goal_draft":
            self.add({"type": "message", "message": {"role": "toolResult", "toolCallId": CALL, "toolName": self.owner,
                                                     "isError": False, **self.goal_draft(answers, receipt)}})
        elif self.owner == "set_goal_tasks":
            self.add({"type": "message", "message": {"role": "toolResult", "toolCallId": CALL, "toolName": self.owner,
                                                     "isError": False, **self.task_list(answers, receipt)}})
        else:
            self.add({"type": "message", "message": {"role": "toolResult", "toolCallId": CALL, "toolName": self.owner,
                                                     "isError": False, **bridge.ask_result(self.spec, answers,
                                                                                           receipt)}})
        return reply({"state": "accepted", "attempt": message["attempt"]})

    def goal_draft(self, answers, receipt):
        """pi-goal-x's result of its goal draft's confirmation, as it writes it and as the owner's evidence is read
        (`questionowners.matches`): the outcome that Q1's answer makes, with the receipt, and for Confirm the goal it
        made, with whether its auditor is on, by Q2's answer."""
        data = json.loads(self.spec["review"])
        outcome = ("created", "continue", "cancel")[int(answers[0]["choices"][0]) - 1]
        content = [{"type": "text", "text": f"Goal draft: {outcome}."}]
        proof = {"receipt": receipt, "outcome": outcome, "previous": data["previous"], "current": None,
                 "content": bridge.digest(content)}
        details = {"inbox": proof}
        if outcome == "created":
            proposed = data["expected"]
            goal = {"id": "goal-fixture", "revision": 1, "objective": proposed["objective"]}
            proof.update(current=goal, auditor=answers[1]["choices"] == ["1"], gate=proposed["gate"],
                         tasks=proposed["tasks"], objective=bridge.digest(proposed["objective"]),
                         contract=bridge.digest(proposed["contract"]))
            details["goal"] = goal
        return {"details": details, "content": content}

    def task_list(self, answers, receipt):
        """pi-goal-x's result of its task list's confirmation, as it writes it and as the owner's evidence is read
        (`questionowners.matches`): for Confirm task list `replaced`, the goal one revision on with the proposed
        tasks and gate; for Keep current tasks `kept`, the goal as it was."""
        data = json.loads(self.spec["review"])
        outcome = ("replaced", "kept")[int(answers[0]["choices"][0]) - 1]
        content = [{"type": "text", "text": f"Task list: {outcome}."}]
        proof = {"receipt": receipt, "outcome": outcome, "previous": data["previous"], "current": None,
                 "content": bridge.digest(content)}
        details = {"inbox": proof}
        if outcome == "replaced":
            goal = {**data["previous"], "revision": data["previous"]["revision"] + 1}
            proof.update(current=goal, gate=data["gate"],
                         tasks=bridge.digest(questionowners.task_shape(data["params"]["tasks"])))
            details["goal"] = goal
        return {"details": details, "content": content}

    def outcome(self):
        """The owner's outcome in the record's result, for a goal owner's question; None before there is one."""
        found = [one["message"] for one in self.entries if one.get("message", {}).get("role") == "toolResult"]
        return found[0]["details"]["inbox"]["outcome"] if found else None

    async def terminal(self, argv, *, timeout=None, env=None, quiet=False):
        """tmux, which a bridge question never needs: a look is answered as of no pane, and a key fails the test."""
        assert "send-keys" not in argv, argv
        self.keys.append(argv)
        return TextResult(1, "", False)

    def result(self):
        """The text of the call's result, as the model reads it; None before there is one."""
        found = [one["message"] for one in self.entries if one.get("message", {}).get("role") == "toolResult"]
        return found[0]["content"][0]["text"] if found else None


class Reader:
    """The reader as the executor and the engine ask it: the round's reading of the session, and the record read
    now (`PiNative.record_now`)."""

    def __init__(self, pane):
        self.pane = pane

    def readings(self):
        return {SID: (self.pane.reading(), CTX_NOW)}

    def failing(self):
        return {}

    def unread_sessions(self, now):
        return []

    async def record_now(self, session, seen=None, destination=None, *, require_held=False):
        assert session.id == SID and destination is None and require_held
        lines = self.pane.lines()
        return judge(lines, whole=True), lines


def item_id(pane):
    return native_id(SID, "broker:" + bridge.digest(pane.bound))


def bridged(tmp_path, owner="ask_user", spec=None, *, hosts=("hera",), warden_hosts=("hera",)):
    """A context whose reader holds the session stopped in the bridge's question, its record and its broker
    scripted, and whose engine has not ticked yet: `(ctx, pane)`."""
    pane = Pane(owner, spec)
    ctx = make_ctx(tmp_path / "state")
    ctx.question_hosts, ctx.warden_question_hosts = frozenset(hosts), frozenset(warden_hosts)
    ctx.catalog, ctx.pinative = Catalog(PI), Reader(pane)
    ctx.run, ctx.run_text = pane.run, pane.terminal
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: PI}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    with txn(ctx.db):  # the route that the reader's round chose for the call (`questionbridge.route`)
        assert bridge.route(ctx.db, deck=SID, session=PI_SESSION, entry=ENTRY, call=CALL, enrolled=True,
                            live=pane.bound, read_at=CTX_NOW) == "direct"
    return ctx, pane


def made(tmp_path, owner="ask_user", spec=None, **hosts):
    """A context whose engine has made the item of the bridge's question (`bridged`): `(ctx, pane, item)`.
    `ctx.device` is an enrolled device."""
    ctx, pane = bridged(tmp_path, owner, spec, **hosts)
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    return ctx, pane, get_item(ctx.db, item_id(pane))


def post(ctx, item, body):
    async def go():
        async with client_for(build_app(ctx)) as client:
            got = await signed(client, "POST", f"/v1/items/{item['id']}/answer", body=json.dumps(body).encode(),
                               keyid=ctx.device + ".sig", scalar=1, created=int(ctx.clock.now()))
            return got.status, await got.json()
    return run(go())


def tap(ctx, item, key, *, path="screen", hold_ms=3000, outbox=False, **over):
    """A tap on the option `key` of `item`, as the page sends one from a row's button or the screen's answer bar
    (C3.3), and, where it is taken, its hold let fall due and the answer carried: `(status, body)`."""
    ctx.answer_id = str(uuid.uuid4())
    body = {"answer_id": ctx.answer_id, "choice": key, "condition": None, "display_digest": item["display_digest"],
            "given_at": ts(ctx.clock.now()), "hold_ms": hold_ms, "outbox": outbox, "path": path, **over}
    status, said = post(ctx, item, body)
    if status == 202:
        async def due():
            ctx.clock.advance(hold_ms / 1000 + 1)
            await ctx.holds.tick(ctx.clock.now())
            return await settled(ctx, ctx.device, ctx.answer_id)
        said["settled"] = run(due())
    return status, said


def whole(ctx, item, answers, *, hold_ms=3000, path="screen"):
    """The editor's whole answer of `item`, as the page served now sends it for every bridge question (C3.3's
    `form` with its `opening`), its hold let fall due: `(status, body)`."""
    ctx.answer_id = str(uuid.uuid4())
    body = {"answer_id": ctx.answer_id, "choice": None, "condition": None, "display_digest": item["display_digest"],
            "given_at": ts(ctx.clock.now()), "hold_ms": hold_ms, "outbox": False, "path": path,
            "form": {"v": 1, "opening": item["direct"]["opening"], "answers": answers}}
    status, said = post(ctx, item, body)
    if status == 202:
        async def due():
            ctx.clock.advance(hold_ms / 1000 + 1)
            await ctx.holds.tick(ctx.clock.now())
            return await settled(ctx, ctx.device, ctx.answer_id)
        said["settled"] = run(due())
    return status, said


def native_records(ctx):
    return [json.loads(row["body"]) for row in ctx.db.execute(
        "SELECT body FROM audit WHERE op = 'native-answer' ORDER BY seq")]


# Which specifications one tap answers, and the options that their items carry.

def shaped(spec):
    """The item that the shaper makes of the bridge's question `spec`, as the reader's round hands it over."""
    direct = {"v": 1, "opening": "a" * 64, "spec": spec, "textLimit": 4000, "commentLimit": 500}
    asked = Asked("broker:" + "a" * 64, None, "Review in Pi", None, (), direct=direct)
    return shape_pi_ask(PI, asked, positron_hosts=(), first_seen=CTX_NOW)


def test_a_question_of_one_choice_carries_its_options_keyed_in_order_labelled_by_their_titles_all_enabled():
    spec = spec_of("ask_user", {"question": "Pick a sample", "context": "Two would do.", "options": [
        {"title": "Alpha", "description": "The first."}, {"title": "Beta"}], **flags()})
    assert bridge.one_tap(spec)
    item = shaped(spec)
    assert item["options"] == [
        {"key": "1", "label": "Alpha", "description": "The first.", "recommended": False, "enabled": True,
         "disabled_reason": None},
        {"key": "2", "label": "Beta", "description": None, "recommended": False, "enabled": True,
         "disabled_reason": None}]
    assert (item["ask"], item["context"], item["select"], item["marks"]["needs_pane"]) == (
        "Pick a sample", "Two would do.", None, None)
    assert "options_via" not in item and item["direct"]["spec"] == spec and item["risk"]["level"] == "routine"
    assert item["escapes"]["reply"]["enabled"] is False and item["escapes"]["chat"]["enabled"] is False


def test_pi_wardens_question_carries_allow_once_and_deny_and_stays_protected():
    item = shaped(spec_of("warden"))
    assert [(one["key"], one["label"], one["enabled"]) for one in item["options"]] == [
        ("1", "Allow once", True), ("2", "Deny", True)]
    assert (item["ask"], item["risk"]["level"], item["risk"]["rule"]) == (WARDEN_ASK, "protected", "warden-confirm")


def test_every_option_is_enabled_past_the_ninth_since_the_bridge_takes_no_digit():
    spec = spec_of("ask_user", question("Pick one", [f"Choice {n}" for n in range(1, 13)]))
    item = shaped(spec)
    assert [one["key"] for one in item["options"]] == [str(n) for n in range(1, 13)]
    assert all(one["enabled"] and one["disabled_reason"] is None for one in item["options"])
    assert [one["label"] for one in item["options"]] == [f"Choice {n}" for n in range(1, 13)]


def test_a_single_option_is_one_tap_too():
    assert [one["label"] for one in shaped(spec_of("ask_user", question("Go on?", ["Go"])))["options"]] == ["Go"]


# The shapes that one tap does not answer. Until CC-226 a question of one choice that also took typed words or a note
# was among them; John's J252 of 2026-12-21 made it one tap's (below).
OTHER_SHAPES = {
    "two questions": spec_of("ask_user", question(), question("Pick another", ("Gamma", "Delta"))),
    "several choices": spec_of("ask_user", question(allowMultiple=True)),
    "several choices and typed words": spec_of("ask_user", question(allowMultiple=True, allowFreeform=True)),
    "typed words alone": spec_of("ask_user", question(options=(), allowFreeform=True)),
    "a skip": spec_of("ask_user", question(allowSkip=True), question("Pick another", ("Gamma", "Delta"))),
    "a goal draft's two questions": spec_of("propose_goal_draft", question("Confirm the draft?", (
        "Confirm", "Continue chatting", "Discard draft")), question("Auditor?", ("Enabled", "Disabled")),
        review="{}"),
}


@pytest.mark.parametrize("spec", OTHER_SHAPES.values(), ids=OTHER_SHAPES.keys())
def test_a_question_of_any_other_shape_is_a_form_of_its_questions(spec):
    # Until CC-245 (John's J270) it had no options, and the bridge's editor asked all its questions at once.
    assert not bridge.one_tap(spec)
    item = shaped(spec)
    assert [one["ask"] for one in item["form"]["questions"]] == [one["question"] for one in spec["questions"]]
    assert item["direct"]["spec"] == spec and item["marks"]["needs_pane"] is None


def test_the_shapes_held_are_the_brief_list_and_none_is_missed():
    # CC-226's brief: of the four flags, only several choices keep a question of one from one tap now (J252).
    assert set(OTHER_SHAPES) >= {"two questions", "several choices", "a skip"}
    assert [flag for flag in bridge.FLAGS if not bridge.one_tap(spec_of("ask_user", question(**{flag: True})))] == [
        "allowMultiple"]
    # `tapped` reads the specification since J254, for the answers that the gateway gives itself: here none.
    assert bridge.tapped({"opening": "b" * 64, "spec": spec_of()}, "2") == {
        "v": 1, "opening": "b" * 64, "answers": [{"choices": ["2"]}]}


# A tap, from the row and from the screen, delivered through the bridge.

@pytest.mark.parametrize("key, title", [("1", "Alpha"), ("2", "Beta")])
def test_a_tap_answers_the_question_through_the_bridge_as_the_editors_answer_of_that_one_choice(tmp_path, key,
                                                                                              title):
    # The row's option button and the screen's answer bar both send `screen` (web/src/core/stream/rowWrites.ts,
    # `answer`; web/src/core/item/screenModel.ts, `tapOption`): one request for both, which the gateway takes alike.
    ctx, pane, item = made(tmp_path)
    assert item["state"] == "open" and [one["label"] for one in item["options"]] == ["Alpha", "Beta"]
    status, said = tap(ctx, item, key)
    assert status == 202 and said["receipt"]["state"] == "held"
    assert said["settled"]["state"] == "recorded"
    assert pane.submitted == [[{"choices": [key]}]] and pane.calls == ["describe", "submit"]
    assert pane.result() == f"User answered: {title}" and pane.keys == []
    stored = get_item(ctx.db, item["id"])
    assert (stored["state"], stored["stream"], stored["answer"]["choice"], stored["answer"]["by"]) == (
        "answered", None, key, "app")
    assert stored["reason"]["text"].startswith(f"Answered {key}")
    assert [(one["device_id"], one["status"]) for one in native_records(ctx)] == [
        (ctx.device, "calling"), (ctx.device, "answered")]


def test_pi_wardens_allow_once_is_one_tap_from_the_row_or_the_screen(tmp_path):
    ctx, pane, item = made(tmp_path, "warden")
    assert (item["risk"]["level"], [one["label"] for one in item["options"]]) == ("protected", ["Allow once", "Deny"])
    status, said = tap(ctx, item, "1")
    assert status == 202 and said["settled"]["state"] == "recorded"
    assert pane.submitted == [[{"choices": ["1"]}]] and pane.keys == []
    decision, = [one["data"] for one in pane.entries if one.get("customType") == questionowners.DECISION]
    assert decision["outcome"] == "allowed" and decision["receipt"]["binding"] == pane.bound
    assert get_item(ctx.db, item["id"])["state"] == "answered"


def test_pi_wardens_deny_is_one_tap_too_and_the_screens_armed_key_is_taken(tmp_path):
    # On the screen a key arms a protected option and Return sends it, by the path `keyboard`
    # (web/src/core/item/screenModel.ts, `key`): a deliberate act of his as the tap is, and no swipe.
    ctx, pane, item = made(tmp_path, "warden")
    status, said = tap(ctx, item, "2", path="keyboard")
    assert status == 202 and said["settled"]["state"] == "recorded"
    assert pane.submitted == [[{"choices": ["2"]}]]
    assert [one["data"]["outcome"] for one in pane.entries if one.get("customType") == questionowners.DECISION] == [
        "denied"]


@pytest.mark.parametrize("hold_ms", [0, 1000, 2000])
def test_a_warden_answer_at_a_hold_under_three_seconds_goes_through_at_his_own_setting(tmp_path, hold_ms):
    # John's hold is 0 to 5 s, doubled at his word (web/src/core/item/hold.ts): the 3 s floor is gone, for a tap and
    # for the editor's whole answer alike, and since CC-222's second round a hold of 0 too, from the screen.
    ctx, pane, item = made(tmp_path / "tap", "warden")
    assert tap(ctx, item, "1", hold_ms=hold_ms)[1]["settled"]["state"] == "recorded"
    ctx, pane, item = made(tmp_path / "whole", "warden")
    status, said = whole(ctx, item, [{"choices": ["1"]}], hold_ms=hold_ms)
    assert status == 202 and said["settled"]["state"] == "recorded" and pane.submitted == [[{"choices": ["1"]}]]


REFUSED = {
    "an answer from the outbox": dict(outbox=True),
    "an answer by a swipe": dict(path="swipe"),
    "an answer from the outbox at a hold of 0": dict(outbox=True, hold_ms=0),
    "an answer by a swipe at a hold of 0": dict(path="swipe", hold_ms=0),
}


@pytest.mark.parametrize("over", REFUSED.values(), ids=REFUSED.keys())
def test_wardens_interlock_refuses_what_it_did_and_nothing_is_sent(tmp_path, over):
    ctx, pane, item = made(tmp_path, "warden")
    status, said = tap(ctx, item, "1", **over)
    assert (status, said["error"]["code"]) == (422, "needs_pane")
    assert pane.calls == [] and pane.submitted == [] and get_item(ctx.db, item["id"])["state"] == "open"


@pytest.mark.parametrize("path", ["screen", "keyboard"])
def test_a_warden_tap_at_a_hold_of_0_is_taken_from_the_screen_or_by_its_armed_key(tmp_path, path):
    # J245, "It should only need a click" (CC-222's second round): at whatever hold his settings allow, 0 among them.
    ctx, pane, item = made(tmp_path, "warden")
    status, said = tap(ctx, item, "1", hold_ms=0, path=path)
    assert (status, said["settled"]["state"]) == (202, "recorded") and pane.submitted == [[{"choices": ["1"]}]]


def test_wardens_interlock_refuses_a_host_that_is_no_warden_host(tmp_path):
    ctx, pane, item = made(tmp_path, "warden", warden_hosts=())
    assert item["state"] == "open"
    status, said = tap(ctx, item, "1")
    assert (status, said["error"]["code"]) == (422, "needs_pane") and pane.calls == []


@pytest.mark.parametrize("level", ["routine", "risky"])
def test_wardens_interlock_refuses_a_level_other_than_protected(tmp_path, level):
    ctx, pane, item = made(tmp_path, "warden")
    with txn(ctx.db):
        lowered = put_item(ctx.db, {**item, "risk": {**item["risk"], "level": level}}, ctx.clock.now(), ctx.tag_key)
    status, said = tap(ctx, lowered, "1")
    assert (status, said["error"]["code"]) == (422, "needs_pane") and pane.calls == []


def test_every_bridge_answer_keeps_its_host_and_takes_a_hold_of_0_from_the_screen_or_the_keyboard_alone(tmp_path):
    for path in ("screen", "keyboard"):                      # at his word, a hold of 0 (CC-222's second round)
        ctx, pane, item = made(tmp_path / path)
        assert tap(ctx, item, "1", hold_ms=0, path=path)[1]["settled"]["state"] == "recorded"
        assert pane.submitted == [[{"choices": ["1"]}]]
    for name, over in (("swipe", dict(path="swipe")), ("outbox", dict(outbox=True))):
        ctx, pane, item = made(tmp_path / name)
        assert tap(ctx, item, "1", hold_ms=0, **over)[1]["error"]["code"] == "needs_pane" and pane.calls == []
    for name, odd in (("negative", -1), ("missing", None)):  # out of its range: the call's own refusal, first (C3.1)
        ctx, pane, item = made(tmp_path / name)
        status, said = tap(ctx, item, "1", hold_ms=odd)
        assert (status, said["error"]["code"]) == (422, "invalid_hold") and pane.calls == []
    ctx, pane, item = made(tmp_path / "host", hosts=())
    assert tap(ctx, item, "1")[1]["error"]["code"] == "needs_pane"
    assert pane.calls == []


@pytest.mark.parametrize("owner", ["ask_user", "warden"])
def test_an_answer_with_no_hold_as_a_notifications_is_refused_by_the_bridges_check(tmp_path, owner):
    # A notification's answer (api.ha) has no hold, and no notification offers a `page:` item's options (compose's
    # _row); still the check that it meets (writes._check_item) refuses one, at no hold of the app's.
    ctx, pane, item = made(tmp_path, owner)
    given = {"choice": "1", "condition": None, "display_digest": item["display_digest"], "path": "notification",
             "outbox": False}
    with pytest.raises(GatewayError) as refused:
        writes._check_item(ctx, get_item(ctx.db, item["id"]), given, None, None, ctx.clock.now())
    assert refused.value.code == "needs_pane" and pane.calls == []


def test_a_routine_bridge_question_takes_a_swipe_and_the_outbox_as_any_routine_question_does(tmp_path):
    ctx, pane, item = made(tmp_path / "swipe")
    assert tap(ctx, item, "2", path="swipe")[1]["settled"]["state"] == "recorded"
    ctx, pane, item = made(tmp_path / "outbox")
    assert tap(ctx, item, "2", outbox=True)[1]["settled"]["state"] == "recorded"


def test_the_choice_is_checked_as_any_options_is(tmp_path):
    ctx, pane, item = made(tmp_path)
    assert tap(ctx, item, "3")[1]["error"]["code"] == "invalid_choice"
    assert tap(ctx, item, "1", display_digest="0" * 64)[1]["error"]["code"] == "item_changed"
    assert tap(ctx, item, None, choices=["1", "2"])[1]["error"]["code"] == "malformed"
    assert tap(ctx, item, "1", condition="Only this once.")[1]["error"]["code"] == "condition_not_allowed"
    assert pane.calls == []


def test_a_bridge_question_of_another_shape_still_refuses_an_option_as_a_page_from_before(tmp_path):
    # Several choices and typed words: since CC-226 typed words alone no longer make a question of one the editor's.
    spec = spec_of("ask_user", question(allowMultiple=True, allowFreeform=True))
    ctx, pane, item = made(tmp_path, spec=spec)
    assert tap(ctx, item, "1")[1]["error"]["code"] == "page_outdated" and pane.calls == []
    status, said = whole(ctx, item, [{"text": "Something else"}])
    assert status == 202 and said["settled"]["state"] == "recorded" and pane.submitted == [[{"text": "Something else"}]]


# Old and new together: the page served now draws the editor for every bridge question and sends its whole answer.

def test_the_editors_whole_answer_still_answers_a_question_that_one_tap_answers(tmp_path):
    ctx, pane, item = made(tmp_path)
    assert item["options"] and item["display_digest"] == display_digest(item)
    status, said = whole(ctx, item, [{"choices": ["2"]}])
    assert status == 202 and said["settled"]["state"] == "recorded"
    assert pane.submitted == [[{"choices": ["2"]}]] and pane.result() == "User answered: Beta"


def test_a_tap_and_the_editors_answer_of_one_choice_deliver_the_same_answers(tmp_path):
    tapped_ctx, tapped, item = made(tmp_path / "tap")
    tap(tapped_ctx, item, "2")
    whole_ctx, edited, item = made(tmp_path / "whole")
    whole(whole_ctx, item, [{"choices": ["2"]}])
    assert tapped.submitted == edited.submitted == [[{"choices": ["2"]}]]
    assert tapped.result() == edited.result() == "User answered: Beta"


# A question of one choice that allows more besides (CC-226; John's J252 of 2026-12-21: "I want *any* poll question to
# always operate in the same, optimal fashion where the buttons are in the inbox and clicking an answer instantly begins
# sending it in the background and moves me then to the next item."). pi-ask-user's question of one choice allows typed
# words unless its call says otherwise (allowFreeform), and a note where its host allows one (allowComment); a skip is
# a batch's alone. One tap answers it, with the choice alone; what more it allows goes by the editor's whole answer.

TAKES_MORE = {
    "typed words": dict(allowFreeform=True),
    "a note": dict(allowComment=True),
    "typed words and a note": dict(allowFreeform=True, allowComment=True),
}


def test_one_tap_answers_a_question_of_one_choice_whatever_else_it_allows():
    for flag in ("allowFreeform", "allowComment", "allowSkip"):
        assert bridge.one_tap(spec_of("ask_user", question(**{flag: True}))), flag
    assert bridge.one_tap(spec_of("ask_user", question(allowFreeform=True, allowComment=True, allowSkip=True)))
    for name, spec in {
        "several choices": spec_of("ask_user", question(allowMultiple=True)),
        "several choices and all the rest": spec_of("ask_user", question(
            allowMultiple=True, allowFreeform=True, allowComment=True, allowSkip=True)),
        "two questions that take typed words": spec_of(
            "ask_user", question(allowFreeform=True), question("Pick another", ("Gamma", "Delta"), allowFreeform=True)),
        "typed words and no option": spec_of("ask_user", question(options=(), allowFreeform=True)),
    }.items():
        assert not bridge.one_tap(spec), name
    # A skip needs a batch: the bridge refuses a specification of one question that allows one before any item is made.
    alone = spec_of("ask_user", question(allowSkip=True))
    with pytest.raises(ValueError, match="invalid question"):
        bridge.check_spec(Pane("ask_user", alone).bound, alone)


@pytest.mark.parametrize("flag", ["allowFreeform", "allowComment", "allowSkip"])
def test_the_bridge_takes_the_choice_alone_from_such_a_question(flag):
    spec = spec_of("ask_user", question(**{flag: True}))
    answers = bridge.tapped({"opening": "b" * 64, "spec": spec}, "2")["answers"]
    assert answers == [{"choices": ["2"]}]
    assert bridge.resolve(spec, answers) == [
        {"status": "answered", "response": {"kind": "selection", "selections": ["Beta"]}}]


@pytest.mark.parametrize("more", TAKES_MORE.values(), ids=TAKES_MORE.keys())
def test_such_a_question_carries_its_options_as_any_that_one_tap_answers(more):
    spec = spec_of("ask_user", {"question": "Pick a sample", "context": "Or say which.", "options": [
        {"title": "Alpha", "description": "The first."}, {"title": "Beta"}], **flags(**more)})
    item = shaped(spec)
    assert item["options"] == [
        {"key": "1", "label": "Alpha", "description": "The first.", "recommended": False, "enabled": True,
         "disabled_reason": None},
        {"key": "2", "label": "Beta", "description": None, "recommended": False, "enabled": True,
         "disabled_reason": None}]
    assert (item["ask"], item["context"], item["select"], item["marks"]["needs_pane"]) == (
        "Pick a sample", "Or say which.", None, None)
    assert "options_via" not in item and item["direct"]["spec"] == spec and item["risk"]["level"] == "routine"


@pytest.mark.parametrize("path", ["screen", "keyboard"])
@pytest.mark.parametrize("more", TAKES_MORE.values(), ids=TAKES_MORE.keys())
def test_a_tap_on_such_a_question_is_answered_through_the_bridge_with_the_choice_alone(tmp_path, more, path):
    # The row's option button and the screen's answer bar both send `screen`, and the screen's key `keyboard`.
    ctx, pane, item = made(tmp_path, spec=spec_of("ask_user", question(**more)))
    assert [one["label"] for one in item["options"]] == ["Alpha", "Beta"]
    status, said = tap(ctx, item, "2", path=path)
    assert (status, said["receipt"]["state"], said["settled"]["state"]) == (202, "held", "recorded")
    assert pane.submitted == [[{"choices": ["2"]}]] and pane.calls == ["describe", "submit"] and pane.keys == []
    assert pane.result() == "User answered: Beta"
    stored = get_item(ctx.db, item["id"])
    assert (stored["state"], stored["stream"], stored["answer"]["choice"], stored["answer"]["by"]) == (
        "answered", None, "2", "app")


def test_his_own_words_and_a_note_still_go_by_the_editors_whole_answer(tmp_path):
    ctx, pane, item = made(tmp_path / "words", spec=spec_of("ask_user", question(allowFreeform=True)))
    assert item["options"]
    status, said = whole(ctx, item, [{"text": "Gamma, please"}])
    assert (status, said["settled"]["state"]) == (202, "recorded") and pane.submitted == [[{"text": "Gamma, please"}]]
    assert pane.result() == "User answered: Gamma, please"
    ctx, pane, item = made(tmp_path / "note", spec=spec_of("ask_user", question(allowComment=True)))
    status, said = whole(ctx, item, [{"choices": ["1"], "comment": "Only this once"}])
    assert (status, said["settled"]["state"]) == (202, "recorded")
    assert pane.submitted == [[{"choices": ["1"], "comment": "Only this once"}]]
    assert pane.result() == "User answered: Alpha \u2014 Only this once"


def test_a_tap_on_such_a_question_meets_the_bridges_checks_as_any_tap_does(tmp_path):
    spec = spec_of("ask_user", question(allowFreeform=True))
    for path in ("screen", "keyboard"):  # a hold of 0 from a press (CC-222's second round)
        ctx, pane, item = made(tmp_path / path, spec=spec)
        assert tap(ctx, item, "1", hold_ms=0, path=path)[1]["settled"]["state"] == "recorded"
    for name, over in (("swipe", dict(path="swipe")), ("outbox", dict(outbox=True))):
        ctx, pane, item = made(tmp_path / name, spec=spec)
        assert tap(ctx, item, "1", hold_ms=0, **over)[1]["error"]["code"] == "needs_pane" and pane.calls == []
    ctx, pane, item = made(tmp_path / "host", spec=spec, hosts=())
    assert tap(ctx, item, "1")[1]["error"]["code"] == "needs_pane" and pane.calls == []


# pi-goal-x's goal-draft confirmation (CC-226; John's J254 of 2026-12-21: "For pi-goal-x confirmation questions like
# this, I don't want to see the second "Completion auditor" question, since that should always be enabled."). The
# gateway answers its Completion auditor Enabled itself and never shows it, by those exact titles: the item is the
# question left, which one tap answers, and a tap sends both answers through the bridge.

def test_a_goal_drafts_completion_auditor_is_the_gateways_to_answer_and_never_shown():
    assert bridge.own_answers(GOAL_DRAFT) == {1: "1"}
    assert bridge.shown(GOAL_DRAFT) == [GOAL_DRAFT["questions"][0]] and bridge.one_tap(GOAL_DRAFT)
    item = shaped(GOAL_DRAFT)
    assert [(one["key"], one["label"], one["enabled"]) for one in item["options"]] == [
        ("1", "Confirm", True), ("2", "Continue chatting", True), ("3", "Discard draft", True)]
    assert (item["ask"], item["context"], item["risk"]["level"]) == ("Review goal draft", None, "risky")
    assert item["direct"]["spec"] == GOAL_DRAFT  # the whole specification, its auditor in it, as the bridge signed it
    assert "Completion auditor" not in json.dumps([item["ask"], item["context"], item["options"]])


GOAL_TAPS = {"Confirm": ("1", "created"), "Continue chatting": ("2", "continue"), "Discard draft": ("3", "cancel")}


@pytest.mark.parametrize("key, outcome", GOAL_TAPS.values(), ids=GOAL_TAPS.keys())
def test_a_tap_on_a_goal_drafts_question_sends_its_auditors_enabled_with_it(tmp_path, key, outcome):
    ctx, pane, item = made(tmp_path, "propose_goal_draft", GOAL_DRAFT)
    assert (item["state"], [one["label"] for one in item["options"]]) == (
        "open", ["Confirm", "Continue chatting", "Discard draft"])
    status, said = tap(ctx, item, key)
    assert (status, said["settled"]["state"]) == (202, "recorded")
    assert pane.submitted == [[{"choices": [key]}, {"choices": ["1"]}]] and pane.calls == ["describe", "submit"]
    assert pane.outcome() == outcome and pane.keys == []
    if outcome == "created":  # the goal made with its auditor on, as pi-goal-x says it
        assert pane.entries[-1]["message"]["details"]["inbox"]["auditor"] is True
    assert get_item(ctx.db, item["id"])["state"] == "answered"


def test_the_editors_whole_answer_of_both_questions_answers_a_goal_draft_only_with_its_auditor_enabled(tmp_path):
    # The page served before CC-226 draws a goal draft's editor, both questions. Its whole answer is taken where the
    # auditor is Enabled, and refused as no option of the question's (`invalid_choice`, a refusal that page shows
    # already) where it is anything else, nothing sent (J254: "that should always be enabled"; round 2 of CC-226).
    ctx, pane, item = made(tmp_path, "propose_goal_draft", GOAL_DRAFT)
    for refused in ([{"choices": ["1"]}, {"choices": ["2"]}], [{"choices": ["1"]}, {"choices": ["1", "2"]}]):
        status, said = whole(ctx, item, refused)
        assert (status, said["error"]["code"]) == (422, "invalid_choice") and pane.calls == [] and pane.submitted == []
    # A whole answer that is no list of one a question is malformed, as before, whatever it says of the auditor.
    assert whole(ctx, item, [{"choices": ["1"]}])[1]["error"]["code"] == "malformed" and pane.calls == []
    status, said = whole(ctx, item, [{"choices": ["1"]}, {"choices": ["1"]}])
    assert (status, said["settled"]["state"]) == (202, "recorded")
    assert pane.submitted == [[{"choices": ["1"]}, {"choices": ["1"]}]] and pane.outcome() == "created"
    assert pane.entries[-1]["message"]["details"]["inbox"]["auditor"] is True


def test_only_a_goal_draft_whose_auditor_is_the_gateways_refuses_another_answer_of_it():
    # Every other specification takes what it took: a draft of other titles answers its auditor as its editor does.
    assert bridge.disowned(GOAL_DRAFT, [{"choices": ["3"]}, {"choices": ["2"]}])
    assert bridge.disowned(GOAL_DRAFT, [{"choices": ["3"]}, {"choices": ["1"], "comment": "x"}])
    assert not bridge.disowned(GOAL_DRAFT, [{"choices": ["3"]}, {"choices": ["1"]}])
    assert not bridge.disowned(GOAL_DRAFT, [{"choices": ["3"]}]) and not bridge.disowned(GOAL_DRAFT, "answers")
    for spec in ANOTHER_GOAL_DRAFT.values():
        assert not bridge.disowned(spec, [{"choices": ["2"]} for _ in spec["questions"]])


def varied(change):
    """The live goal draft with `change` made to a copy of it."""
    spec = copy.deepcopy(GOAL_DRAFT)
    change(spec)
    return spec


ANOTHER_GOAL_DRAFT = {
    "its second question titled otherwise": varied(lambda s: s["questions"][1].update(question="Completion Auditor")),
    "no option titled Enabled": varied(lambda s: s["questions"][1]["options"][0].update(title="Enable")),
    "an auditor that takes typed words": varied(lambda s: s["questions"][1].update(allowFreeform=True)),
    "the auditor first": varied(lambda s: s["questions"].reverse()),
    "a third question": varied(lambda s: s["questions"].append({**s["questions"][1], "question": "Another"})),
    "the questionnaire's": varied(lambda s: s.update(owner="goal_questionnaire")),
}


@pytest.mark.parametrize("spec", ANOTHER_GOAL_DRAFT.values(), ids=ANOTHER_GOAL_DRAFT.keys())
def test_a_goal_draft_of_other_titles_or_another_shape_is_shown_as_it_comes(spec):
    assert bridge.own_answers(spec) == {} and not bridge.one_tap(spec)
    item = shaped(spec)
    assert item["direct"]["spec"] == spec  # every question is his to answer, one after another (CC-245)
    assert [one["ask"] for one in item["form"]["questions"]] == [one["question"] for one in spec["questions"]]


# A box that tells him to type words in the chat (CC-274, John's J281).

TOLD = "To proceed, dismiss this dialog and type: I approve the made-up push of `main`."
WORDS = "I approve the made-up push of `main`."


def telling(context=TOLD, options=("I will type it in the chat", "Pause"), **over):
    return {**question("How would you like to release the hold?", options, **{"allowFreeform": True, **over}),
            "context": context}


def test_a_box_that_tells_words_for_the_chat_offers_them_after_its_own_options():
    item = shaped(spec_of("ask_user", telling()))
    assert [(one["key"], one["label"], one["enabled"]) for one in item["options"]] == [
        ("1", "I will type it in the chat", True), ("2", "Pause", True), ("3", "Send: " + WORDS, True)]
    direct = {"spec": spec_of("ask_user", telling()), "opening": OPENING}
    assert [bridge.words_of(direct, key) for key in ("1", "2", "3", "4", "0", None)] == [None, None, WORDS, None, None,
                                                                                       None]
    several = telling("Reply `yes, both of them`, or `only the first one`.")
    assert [one["label"] for one in shaped(spec_of("ask_user", several))["options"]][2:] == [
        "Send: yes, both of them", "Send: only the first one"]


@pytest.mark.parametrize("spec", [
    spec_of("ask_user", telling(allowFreeform=False)), spec_of("ask_user", telling("Pick one.")),
    spec_of("ask_user", telling(options=(WORDS, "Pause"))), spec_of("ask_user", telling("Then type `/goal-resume`.")),
    spec_of("ask_user", telling(allowMultiple=True)), spec_of("ask_user", telling(), question("Another")),
    spec_of("warden", telling(), review="{}")])
def test_no_other_question_offers_such_words(spec):
    item = shaped(spec)
    assert not any(one["label"].startswith("Send: ") for one in item["options"])


def test_a_tap_on_such_words_answers_the_box_with_what_comes_next(tmp_path):
    ctx, pane, item = made(tmp_path, spec=spec_of("ask_user", telling()))
    status, said = tap(ctx, item, "3")
    assert status == 202 and said["settled"]["state"] == "recorded"
    assert pane.submitted == [[{"text": bridge.TELLS}]] and pane.result() == "User answered: " + bridge.TELLS


def test_auto_approve_judges_such_a_box_as_if_the_words_were_not_there(tmp_path):
    from agent_inbox.executors import ownsubmit
    item = {**shaped(spec_of("ask_user", telling(options=("Approve", "Decline")))), "state": "open",
            "stream": "blocking"}
    assert len(item["options"]) == 3 and ownsubmit.approve_only(item, protected=True) == "1"
