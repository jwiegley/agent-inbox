# gateway/tests/test_steward_answers.py
import dataclasses, shutil
from pathlib import Path
from agent_inbox.executors.steward import answer_text, send_steward_answer, settle
from agent_inbox.readers.stewards import StewardReader, parse_status
from agent_inbox.model import blank_item
from tests.helpers import run, make_ctx, fake_runner

FIX = Path(__file__).parent / "fixtures/conductor"
SENT_AT = 1794091300.0
ANSWER = {"answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "choice": "A", "condition": None, "device_id": "7c1e2b9a40d3",
          "path": "screen", "sent_at": SENT_AT}

def stq():
    item = blank_item("stq:nix-steward:nix-4", "poll", "steward")
    item["native"].update(steward="nix-steward", q_id="nix-4")
    item["asker"].update(session_id="5e6f7a8b-1794003600", steward="nix-steward")
    item["deadline"] = "2026-11-08T17:00:00.000Z"
    return item

def files(tmp_path, extra_decisions="", status=None):
    shutil.copytree(FIX / "nix-steward", tmp_path / "nix-steward")
    with open(tmp_path / "nix-steward/DECISIONS.md", "a") as f:
        f.write(extra_decisions)
    got = StewardReader(tmp_path).scan()["nix-steward"]
    return dataclasses.replace(got, status=parse_status(status)) if status else got

def test_answer_text():
    assert (answer_text("nix-4", "A", None), answer_text("nix-4", "B", "only if CI passes")) == ("nix-4 A", "nix-4 B only if CI passes")

def test_last_look_before_sending(tmp_path):
    ctx = make_ctx(tmp_path / "ctx", with_fixture_fleet=True); calls = []
    # amended for the coordinator's ruling on Task 40 (in 40d): a send is sent only when agent-deck says `submitted`
    ctx.run = fake_runner({("session", "send"): {"success": True, "tagged": False, "submitted": True}, "transcript": {"outcome": "pending", "state": {}},
                           "identity": {"session": "5e6f7a8b-1794003600", "tool": "claude"}}, calls)
    assert run(send_steward_answer(ctx, stq(), ANSWER))["state"] == "sent"
    assert [c[1] for c in calls if "send" in c[0]] == ["nix-4 A"]
    with (ctx.cfg.conductor_dir / "nix-steward/DECISIONS.md").open("a") as f:
        f.write("D-4 20261107T231000Z nix-4 B follow unstable | by: John, in my session (pane, Discord or app, not distinguishable), 20261107T231000Z | post: - | mail: -\n")
    got = run(send_steward_answer(ctx, stq(), {**ANSWER, "answer_id": "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d"}))
    assert (got["state"], got["code"], got["text"]) == ("refused", "closed", "Already decided: D-4")
    assert len([c for c in calls if "send" in c[0]]) == 1

def test_settlement(tmp_path):
    state, fields, _ = settle(stq(), ANSWER, files(tmp_path / "a"), "applied nix-4 A at 22:42Z", SENT_AT + 60)
    assert state == "applied" and fields["state"] == "answered"
    line = "D-4 20261107T224500Z nix-4 A pin | by: John, in my session (pane, Discord or app, not distinguishable), 20261107T224500Z | post: - | mail: -\n"
    state, fields, _ = settle(stq(), ANSWER, files(tmp_path / "b", line), None, SENT_AT + 300)
    assert (state, fields["answer"]["decision"]) == ("applied", "D-4")
    late = "D-4 20261107T224500Z nix-4 A hold | by: steward default | post: - | mail: -\n"
    state, fields, _ = settle(stq(), ANSWER, files(tmp_path / "c", late), None, SENT_AT + 300)
    assert (state, fields["state"], fields["stream"]) == ("not_applied", "not_applied", "rest")
    assert settle(stq(), ANSWER, files(tmp_path / "d"), None, SENT_AT + 60) is None
    stamped = files(tmp_path / "e", status="20261107T224500Z tick=15 open=2 active=1 waiting-john=1 last-post=20261107T220000Z doorbell=ok")
    # amended for the ruling of 2026-12-02 on J99: no stamp and no clock makes a doubt of an answer that was sent
    assert settle(stq(), {**ANSWER, "send_state": "replied"}, stamped, None, SENT_AT + 400) is None


# Beyond the brief: the last look's refusals and the window of its lines; what the send's outcome makes of the answer,
# written only while the answer is in flight, with its record and the row the settle reads; the settle's evidence, its
# order and its clock; and the engine's settle at each tick, beside withdrawal's rule 4, through to the answer call's
# replay.

import asyncio
import hashlib
import json
import pytest
from agent_inbox.api.app import build_app
from agent_inbox.clock import ts
from agent_inbox.context import Context
from agent_inbox.engine import Engine
from agent_inbox.executors import conductor
from agent_inbox.executors.steward import sent_answer
from agent_inbox.launch import LAUNCHER
from agent_inbox.model import option
from agent_inbox.readers.catalog import Catalog, parse_session
from agent_inbox.readers.run import RunResult
from agent_inbox.routercopy import COPY_KEY
from agent_inbox.store import get_item, open_items, put_item, txn
from tests.fakes import FIXTURES, FakeSources
from tests.helpers import CTX_NOW, client_for, enrol, signed

STQ = "stq:nix-steward:nix-4"
SID = "5e6f7a8b-1794003600"
DEVICE = "7c1e2b9a40d3"
ANSWER_ID = ANSWER["answer_id"]
JOHN = "John, in my session (pane, Discord or app, not distinguishable)"
SIG = {"keyid": f"{DEVICE}.sig", "signature": "inbox=:c2lnbmF0dXJl:",
       "signature_input": 'inbox=("@method" "@path" "@query" "content-digest");created=1794090000;keyid="k";nonce="n"',
       "content_digest": "sha-256=:ZGlnZXN0:"}
SENT = {"success": True, "tagged": False, "submitted": True}  # `submitted`: the coordinator's ruling on Task 40, in 40d
PENDING = {"outcome": "pending", "state": {"cursor": 1}}
IDENTITY = {"session": SID, "tool": "claude"}
SESSIONS = {s.id: s for s in (parse_session(r, "hera", None) for r in json.loads((FIXTURES / "catalog_list.json").read_text()))}
STATUS_AFTER = "20261107T222500Z tick=15 open=2 active=1 waiting-john=1 last-post=20261107T220000Z doorbell=ok\n"

def result(reply) -> RunResult:
    stdout = json.dumps(reply).encode("utf-8")
    return RunResult(0, json.loads(stdout), len(stdout), hashlib.sha256(stdout).hexdigest(), False)

def answering(calls, *, sent=SENT, transcript=PENDING, during=None):
    """A stand-in for `run_json`: the launcher's `identity` and `transcript` answered with IDENTITY and `transcript`,
    agent-deck's send with `sent`, a reply or a whole RunResult, after `during` runs, as a write landing while the send
    is made. Each call is recorded as `(argv, stdin)`."""
    async def runner(argv, *, stdin=None, timeout, env=None):
        calls.append((list(argv), stdin))
        if str(LAUNCHER) in argv:
            return result({"identity": IDENTITY, "transcript": transcript}[argv[-1]])
        if during is not None:
            during()
        return sent if isinstance(sent, RunResult) else result(sent)
    return runner

def sends(calls):
    return [stdin for argv, stdin in calls if "send" in argv]

def steward_file(ctx, name, text=None, append=None):
    path = ctx.cfg.conductor_dir / "nix-steward" / name
    if text is not None:
        path.write_text(text)
    if append is not None:
        with path.open("a") as f:
            f.write(append)

def without_row(ctx):
    path = ctx.cfg.conductor_dir / "nix-steward/LEDGER.md"
    path.write_text("".join(line for line in path.read_text().splitlines(True) if not line.startswith("| nix-4 |")))

def asked_again_in_a_new_topic(ctx):
    """A new topic begun at 22:15Z, after nix-4 was first seen at 22:10Z, whose own nix-4 was asked at 22:16Z."""
    steward_file(ctx, "steward-state.json", '{"text_version": 1, "topic_since": "20261107T221500Z"}')
    ledger = ctx.cfg.conductor_dir / "nix-steward/LEDGER.md"
    steward_file(ctx, "LEDGER.md", ledger.read_text().replace("| nix-4 | nix-worker-1 | no | 22:10Z |",
                                                             "| nix-4 | nix-worker-1 | no | 22:16Z |"))

def in_flight(ctx: Context, choice="A", condition=None, *, positron=False, row=True):
    """The fixture's nix-4, stored in `sending` with an answer of the app's given at CTX_NOW - 5, with its row of
    `answers`, its receipt `Sending`, as the answer's applier leaves them; the answer as the applier hands it on."""
    item = stq()
    item.update(since="2026-11-07T22:10:00.000Z", ask="pin nixpkgs", positron=positron,
                options=[option("A", "pin"), option("B", "follow unstable")])
    item["asker"].update(title="nix-steward", conductor="nix-steward")
    receipt = {"state": "sending", "code": None, "text": f"Sending {choice}", "at": ts(CTX_NOW)}
    given = ts(CTX_NOW - 5)
    item.update(state="sending", stream=None, answer={
        "answer_id": ANSWER_ID, "by": "app", "device_id": DEVICE, "via": None, "path": "screen", "choice": choice,
        "condition": condition, "text": None, "given_at": given, "hold_id": None, "due_at": None, "receipt": receipt,
        "decision": None})
    put_item(ctx.db, item, CTX_NOW, ctx.tag_key)
    if row:
        payload = {"choice": choice, "condition": condition, "display_digest": "0" * 64, "given_at": given,
                   "hold_ms": 3000, "outbox": False, "path": "screen"}
        with txn(ctx.db):
            ctx.db.execute("INSERT INTO answers (device_id, answer_id, op, target, binding_sha256, hold_id, state, "
                           "receipt, payload, signature, created_at) VALUES (?, ?, 'answer', ?, ?, ?, 'sending', ?, ?, "
                           "?, ?)", (DEVICE, ANSWER_ID, STQ, "0" * 64, "5d2c8e1f-6b10-4c1d-8b8e-0f8e5a529a77",
                                     json.dumps(receipt), json.dumps(payload), json.dumps(SIG), CTX_NOW - 5))
    return {"answer_id": ANSWER_ID, "device_id": DEVICE, "choice": choice, "condition": condition, "path": "screen",
            "given_at": given, "outbox": False, "hold_id": "5d2c8e1f-6b10-4c1d-8b8e-0f8e5a529a77", "signature": SIG}

def answers_row(ctx):
    row = ctx.db.execute("SELECT state, receipt, payload FROM answers WHERE answer_id = ?", (ANSWER_ID,)).fetchone()
    return row["state"], json.loads(row["receipt"]), json.loads(row["payload"])

def records(ctx, op):
    return [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit WHERE op = ? ORDER BY seq", (op,))]

def fleet(tmp_path, **kw):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    ctx.calls = []
    ctx.run = answering(ctx.calls, **kw)
    return ctx

# The last look (§12.4 B step 3; the ruling self3140-11).

@pytest.mark.parametrize("change,code,text", [
    (without_row, "item_changed", "Not sent: item changed"),  # a ledger read that lacks the question's row
    (lambda ctx: steward_file(ctx, "steward-state.json", '{"text_version": 1, "closed": "20261107T222000Z"}'),
     "item_changed", "Not sent: item changed"),  # the topic closed
    (asked_again_in_a_new_topic, "item_changed", "Not sent: item changed"),  # `nix-4 A` would answer the new one
])
def test_the_last_look_sends_nothing_that_the_stewards_files_refuse(tmp_path, change, code, text):
    ctx = fleet(tmp_path)
    answer = in_flight(ctx)
    change(ctx)
    got = run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    item = get_item(ctx.db, STQ)
    assert (got["state"], got["code"], got["text"]) == ("refused", code, text) and sends(ctx.calls) == []
    assert (item["state"], item["stream"], item["answer"]["receipt"], answers_row(ctx)[:2]) == (
        "refused", "rest", got, ("refused", got))
    assert item["reason"]["text"] == "Changed or answered at the terminal; nothing sent"

# Amended for J90 and J99 (2026-12-01): a last look that cannot say the question is still asked, or that finds a
# steward which does not take the app's answers, no longer puts the question back to be answered again. Files that
# could not be read are read again at the next try; a steward that is not ready is one to answer at its terminal.
@pytest.mark.parametrize("change,state,code,text", [
    (lambda ctx: steward_file(ctx, "LEDGER.md", "a ledger caught half written"), "retrying", "steward_unread",
     "Answered A, not delivered yet: the steward's files could not be read; trying again"),
    (lambda ctx: setattr(ctx, "sources", None), "retrying", "steward_unread",   # no reader of the stewards' files
     "Answered A, not delivered yet: the steward's files could not be read; trying again"),
    (lambda ctx: steward_file(ctx, "steward-state.json", '{"text_version": 0}'), "undelivered", "at_terminal",
     "Not delivered: answer at the terminal"),                                   # the gate
    (lambda ctx: steward_file(ctx, "CLAUDE.md", "# Steward\n"), "undelivered", "at_terminal",
     "Not delivered: answer at the terminal"),                                   # its text has no version
])
def test_a_last_look_that_cannot_send_keeps_the_answer_and_never_asks_for_it_again(tmp_path, change, state, code, text):
    ctx = fleet(tmp_path)
    answer = in_flight(ctx)
    change(ctx)
    got = run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    item = get_item(ctx.db, STQ)
    assert (got["state"], got["code"], got["text"]) == (state, code, text) and sends(ctx.calls) == []
    assert (item["state"], item["stream"]) == ("delivering" if state == "retrying" else "undelivered", None)
    assert (item["answer"]["receipt"], answers_row(ctx)[:2]) == (got, (state, got))
    notices = [one for one in open_items(ctx.db) if one["id"].startswith("pipe:not-delivered:")]
    assert len(notices) == (0 if state == "retrying" else 1)

@pytest.mark.parametrize("stamp,sent", [("20261107T220500Z", True), ("20261107T221000Z", False)])
def test_the_last_look_counts_a_decision_only_from_the_questions_own_since(tmp_path, stamp, sent):
    # nix-4's row says since 22:10Z: a line before it is an earlier topic's nix-4 (the ruling carried to Task 35, (b)).
    ctx = fleet(tmp_path)
    answer = in_flight(ctx)
    steward_file(ctx, "DECISIONS.md", append=f"D-4 {stamp} nix-4 B hold | by: steward default | post: - | mail: -\n")
    got = run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    assert (got["state"], sends(ctx.calls)) == (("sent", ["nix-4 A"]) if sent else ("refused", []))

# Amended for the ruling of 2026-12-02 on J99: delivered is one thing, applied another. An answer that was typed
# closes its item `answered` at once, `Sent to <steward>`; until then the item stayed `sending` for the settle,
# `Sent · the steward applies it at its next turn`, and three clocks made it `Uncertain: check the session`.
def test_a_delivered_answer_closes_its_item_answered_with_its_send_kept_on_its_row(tmp_path):
    ctx = fleet(tmp_path)
    answer = in_flight(ctx, choice="B", condition="only if CI passes")
    got = run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    item = get_item(ctx.db, STQ)
    assert sends(ctx.calls) == ["nix-4 B only if CI passes"]
    assert got == {"state": "sent", "code": None, "text": "Sent to nix-steward", "at": ts(CTX_NOW)}
    assert (item["state"], item["stream"], item["reason"]["text"], item["answer"]["receipt"]) == (
        "answered", None, "Answered B · 5 s", got)
    (send,) = ctx.db.execute("SELECT * FROM conductor_sends").fetchall()
    assert (send["op"], send["item_id"], send["chat_id"], send["prompt"]) == ("answer", STQ, f"chat:{SID}",
                                                                               "nix-4 B only if CI passes")
    state, receipt, payload = answers_row(ctx)
    assert (state, receipt, payload["sent_at"], payload["send_id"]) == ("sent", got, ts(CTX_NOW), send["send_id"])
    assert payload["choice"] == "B"  # what the applier sent stays beside it
    found, reply = sent_answer(ctx.db, item)
    assert (found["sent_at"], found["send_id"], found["choice"], reply) == (CTX_NOW, send["send_id"], "B", None)

def test_each_send_is_one_record_with_the_answers_signature_and_no_text(tmp_path):
    ctx = fleet(tmp_path)
    answer = in_flight(ctx, condition="only if CI passes")
    run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    (send,) = ctx.db.execute("SELECT send_id FROM conductor_sends").fetchall()
    (record,) = records(ctx, "steward-answer")
    assert {key: record[key] for key in ("device_id", "answer_id", "target", "send_id", "state", "code")} == {
        "device_id": DEVICE, "answer_id": ANSWER_ID, "target": STQ, "send_id": send["send_id"], "state": "sent",
        "code": None}
    assert {key: record[key] for key in SIG} == SIG
    assert [r["hold_id"] for r in records(ctx, "conductor-send")] == [answer["hold_id"]]
    assert "only if CI" not in json.dumps(records(ctx, "steward-answer") + records(ctx, "conductor-send"))
    steward_file(ctx, "DECISIONS.md", append=f"D-4 20261107T222000Z nix-4 B x | by: {JOHN} | post: - | mail: -\n")
    run(send_steward_answer(ctx, get_item(ctx.db, STQ), {**answer, "answer_id": "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d"}))
    refused = records(ctx, "steward-answer")[-1]
    assert (refused["send_id"], refused["state"], refused["code"], refused["signature"]) == (
        None, "refused", "closed", SIG["signature"])

@pytest.mark.parametrize("sent,receipt,state", [
    ({**SENT, "tagged": True}, ("uncertain", None, "Uncertain: check the session"), "uncertain"),
    (RunResult(None, None, 0, hashlib.sha256(b"").hexdigest(), True), ("uncertain", None,
                                                                        "Uncertain: check the session"), "uncertain"),
    # amended for the coordinator's ruling on Task 40 (in 40d): exit 2 is a refusal before typing by agent-deck's JSON
    # error, which the runner keeps; and for J90 and J99 (2026-12-01): such an answer is kept and tried again
    (RunResult(2, {"success": False, "error": "session not found", "code": "NOT_FOUND"}, 80, "0" * 64, False),
     ("retrying", "not_sent", "Answered A, not delivered yet: nothing was sent; trying again"), "delivering"),
])
def test_a_send_that_may_have_landed_is_uncertain_and_one_refused_before_typing_is_kept(tmp_path, sent, receipt,
                                                                                        state):
    ctx = fleet(tmp_path, sent=sent)
    answer = in_flight(ctx)
    got = run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    item = get_item(ctx.db, STQ)
    assert (got["state"], got["code"], got["text"]) == receipt and len(sends(ctx.calls)) == 1
    assert (item["state"], item["stream"], item["answer"]["receipt"], answers_row(ctx)[:2]) == (
        state, None if state == "delivering" else "rest", got, (receipt[0], got))
    assert "sent_at" not in answers_row(ctx)[2]

# J99, its first part (John, 2026-12-01): the gateway answers a steward's question itself. Until then an answer went
# through the approved router copy alone, and with none approved, as in production, every one was refused
# `router_drift`, `Answers paused on conductor until you approve the refresh`, which John could neither read nor act
# on. Now the app's answer is typed by the gateway's own way while no copy allows it (C8.17), in the steward's own
# grammar, and settled as ever from the steward's own word: its reply's `applied` line or its DECISIONS.md line.

from agent_inbox import redelivery  # noqa: E402
from agent_inbox.receipts import HA_DEVICE  # noqa: E402
from agent_inbox.redelivery import DELAYS_S, read_waits  # noqa: E402
from tests.test_conductor_route import OUTPUT, own_way  # noqa: E402
from tests.test_conductor_route import rows as send_rows_of  # noqa: E402
from tests.test_own_way import listed_at  # noqa: E402
from tests.test_redelivery import turn  # noqa: E402


def no_copy(ctx, how="none"):
    """The context with no copy to carry a write of the conductor path: none approved, or the path paused; and its
    runner one that answers agent-deck's send and its `session output` alone, the launcher never."""
    if how == "none":
        with txn(ctx.db):
            ctx.db.execute("DELETE FROM meta WHERE key = ?", (COPY_KEY,))
    else:
        ctx.switches.pause_path("conductor", "router_drift", float(CTX_NOW))
    own_way(ctx)


def typed(ctx):
    return [stdin for argv, stdin in ctx.calls if "send" in argv]


@pytest.mark.parametrize("how", ["none", "paused"])
def test_with_no_copy_to_carry_it_the_gateway_types_the_answer_itself(tmp_path, how):
    ctx = fleet(tmp_path)
    answer = in_flight(ctx, choice="B", condition="only if CI passes")
    no_copy(ctx, how)
    got = run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    assert got == {"state": "sent", "code": None, "text": "Sent to nix-steward", "at": ts(CTX_NOW)}
    assert typed(ctx) == ["nix-4 B only if CI passes"]              # the steward's own grammar (C8.6), typed once
    assert not any(str(LAUNCHER) in argv for argv, _ in ctx.calls)  # and nothing of the director's was called
    (send,) = send_rows_of(ctx)
    assert (send["op"], send["item_id"], send["state"], json.loads(send["baseline"])["own_way"]) == (
        "answer", STQ, "sent", True)
    item = get_item(ctx.db, STQ)
    assert (item["state"], item["stream"], item["answer"]["receipt"]) == ("answered", None, got)  # delivered
    (record,) = records(ctx, "steward-answer")
    assert (record["state"], record["code"], record["send_id"]) == ("sent", None, send["send_id"])
    assert "only if CI" not in json.dumps(records(ctx, "steward-answer") + records(ctx, "conductor-send"))


def test_the_stewards_own_reply_settles_an_answer_that_the_gateway_typed_itself(tmp_path):
    ctx = fleet(tmp_path)
    ctx.clock.t = SENT_AT
    answer = in_flight(ctx)
    no_copy(ctx)
    assert run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))["state"] == "sent"
    engine, heard = engine_for(ctx)

    def tick_own(now, output, listed):
        own_way(ctx, output)
        listed_at(ctx, listed, status="waiting")
        ctx.clock.t = now
        engine.sources = FakeSources(now=now, stewards=StewardReader(ctx.cfg.conductor_dir).scan(), sessions=SESSIONS)
        run(engine.tick())
        return get_item(ctx.db, STQ)
    def said_of(item):
        return item["state"], item["answer"]["receipt"]["state"]
    # amended for the ruling of 2026-12-02 on J99: delivered, the item is answered already; the steward's word follows
    assert said_of(tick_own(SENT_AT + 5, OUTPUT, SENT_AT + 1)) == ("answered", "sent")  # no reply yet
    said = {**OUTPUT, "content": "Recorded.\napplied nix-4 A at 22:41Z", "timestamp": "2026-11-07T22:42:00.000Z"}
    assert said_of(tick_own(SENT_AT + 10, said, SENT_AT + 6)) == ("answered", "sent")   # seen once: its turn not over
    item = tick_own(SENT_AT + 15, said, SENT_AT + 12)
    applied = {"state": "applied", "code": None, "text": "✓ Applied", "at": ts(SENT_AT + 15)}
    assert (item["state"], item["stream"], item["answer"]["receipt"]) == ("answered", None, applied)
    assert answers_row(ctx)[:2] == ("applied", applied) and heard == []  # it left `sending` at its delivery
    assert not any(str(LAUNCHER) in argv for argv, _ in ctx.calls)


def test_the_stewards_ledger_line_settles_one_with_no_reply_read_at_all(tmp_path):
    ctx = fleet(tmp_path)
    ctx.clock.t = SENT_AT
    answer = in_flight(ctx)
    no_copy(ctx)
    run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    engine, _ = engine_for(ctx)
    steward_file(ctx, "DECISIONS.md", append=f"D-4 20261107T224200Z nix-4 A pin | by: {JOHN} | post: - | mail: -\n")
    own_way(ctx)                                                     # the session's last response is as it was
    ctx.clock.t = SENT_AT + 30
    engine.sources = FakeSources(now=SENT_AT + 30, stewards=StewardReader(ctx.cfg.conductor_dir).scan(),
                                 sessions=SESSIONS)
    run(engine.tick())
    item = get_item(ctx.db, STQ)
    assert (item["state"], item["answer"]["receipt"]["state"], item["answer"]["decision"]) == (
        "answered", "applied", "D-4")


NOT_FOUND = RunResult(2, {"success": False, "error": "session not found", "code": "NOT_FOUND"}, 80, "0" * 64, False)


def test_an_answer_that_could_not_be_typed_is_kept_and_tried_again_and_the_question_does_not_come_back(tmp_path):
    # J90, for a steward's question: nothing was typed, so the answer is John's still. The item is out of the stream
    # while the gateway tries again by itself, and the try that can type it types it once.
    ctx = fleet(tmp_path)
    answer = in_flight(ctx)
    no_copy(ctx)
    own_way(ctx, sent=NOT_FOUND)                                     # agent-deck refuses before it types
    got = run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    assert (got["state"], got["code"]) == ("retrying", "not_sent")
    assert got["text"] == "Answered A, not delivered yet: nothing was sent; trying again"
    item = get_item(ctx.db, STQ)
    assert (item["state"], item["stream"], item["answer"]["receipt"]) == ("delivering", None, got)
    assert answers_row(ctx)[:2] == ("retrying", got)
    wait = read_waits(ctx.db)[STQ]
    assert (wait["op"], wait["tries"], wait["cause"], wait["next_at"]) == ("answer", 1, "not_sent", CTX_NOW + DELAYS_S[0])
    assert [(one["state"], one["code"]) for one in records(ctx, "steward-answer")] == [("retrying", "not_sent")]
    own_way(ctx)                                                     # the session is there again
    assert turn(ctx, DELAYS_S[0]) == [STQ]
    assert typed(ctx)[-1] == "nix-4 A" and len(typed(ctx)) == 2      # the refused call, and this one that typed
    item = get_item(ctx.db, STQ)
    assert (item["state"], item["answer"]["receipt"]["state"]) == ("answered", "sent")
    assert read_waits(ctx.db) in ({}, {STQ: read_waits(ctx.db).get(STQ)}) and turn(ctx, 60) == []


@pytest.mark.parametrize("change,cause,line", [
    (lambda ctx: steward_file(ctx, "LEDGER.md", "a ledger caught half written"), "steward_unread",
     "the steward's files could not be read"),
    (lambda ctx: setattr(ctx, "catalog", None), "no_session", "the steward's session is not listed"),
])
def test_a_steward_that_cannot_take_the_answer_yet_keeps_it_for_another_try(tmp_path, change, cause, line):
    ctx = fleet(tmp_path)
    answer = in_flight(ctx)
    no_copy(ctx)
    change(ctx)
    got = run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    assert (got["state"], got["code"], got["text"]) == (
        "retrying", cause, f"Answered A, not delivered yet: {line}; trying again")
    assert typed(ctx) == [] and get_item(ctx.db, STQ)["state"] == "delivering"


def test_a_question_decided_at_the_terminal_while_its_answer_waits_closes_and_the_answer_is_let_go(tmp_path):
    ctx = fleet(tmp_path)
    ctx.clock.t = SENT_AT
    answer = in_flight(ctx)
    no_copy(ctx)
    own_way(ctx, sent=NOT_FOUND)
    assert run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))["state"] == "retrying"
    engine, _ = engine_for(ctx)
    steward_file(ctx, "DECISIONS.md", append=f"D-4 20261107T224200Z nix-4 B follow | by: {JOHN} | post: - | mail: -\n")
    own_way(ctx)
    ctx.clock.t = SENT_AT + 3
    engine.sources = FakeSources(now=SENT_AT + 3, stewards=StewardReader(ctx.cfg.conductor_dir).scan(), sessions=SESSIONS)
    run(engine.tick())                                               # rule 4: John's own line, for another letter
    item = get_item(ctx.db, STQ)
    assert (item["state"], item["stream"]) == ("resolved_elsewhere", None)
    assert turn(ctx, DELAYS_S[0]) == [] and typed(ctx) == [typed(ctx)[0]]   # no try more: nothing typed after it
    assert read_waits(ctx.db) == {}
    assert answers_row(ctx)[1]["text"] == ("Not delivered: the question was answered or changed; your answer A was "
                                           "not applied")


def test_an_answer_from_a_notification_is_not_typed_by_the_own_way_nor_kept(tmp_path):
    # It has no hold and no Undo (C7.3): what a copy does not carry is refused for it as before.
    ctx = fleet(tmp_path)
    answer = {**in_flight(ctx), "device_id": HA_DEVICE, "signature": None}
    with txn(ctx.db):
        ctx.db.execute("UPDATE answers SET device_id = ?", (HA_DEVICE,))
        stored = get_item(ctx.db, STQ)
        stored["answer"].update(by="ha", device_id=None, via="iphone")
        put_item(ctx.db, stored, CTX_NOW, ctx.tag_key)
    no_copy(ctx)
    got = run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    assert (got["state"], got["code"]) == ("refused", "router_drift") and typed(ctx) == []
    assert get_item(ctx.db, STQ)["state"] == "refused" and read_waits(ctx.db) == {}


def test_an_answer_is_accepted_and_typed_after_its_hold_while_no_copy_is_approved(tmp_path):
    ctx = fleet(tmp_path)
    d = enrol(ctx)
    item = stq()
    item.update(since="2026-11-07T22:10:00.000Z", stream="rest", ask="pin nixpkgs",
                options=[option("A", "pin"), option("B", "follow unstable")])
    item["asker"].update(title="nix-steward", conductor="nix-steward")
    digest = put_item(ctx.db, item, CTX_NOW, ctx.tag_key)["display_digest"]
    no_copy(ctx)
    body = json.dumps({"answer_id": ANSWER_ID, "choice": "A", "condition": None, "display_digest": digest,
                       "given_at": ts(CTX_NOW), "hold_ms": 3000, "outbox": False, "path": "screen"}).encode()

    async def answer():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", f"/v1/items/{STQ}/answer", body=body, keyid=d + ".sig", scalar=1,
                             created=int(CTX_NOW))
            return r.status, await r.json()
    status, said = run(answer())
    assert status == 202, said                                       # no `router_drift`: the gateway has a way of its own
    run(ctx.holds.tick(CTX_NOW + 4))
    assert typed(ctx) == ["nix-4 A"] and get_item(ctx.db, STQ)["state"] == "answered"
    assert records(ctx, "steward-answer")[0]["state"] == "sent"


def test_an_answer_the_engine_settled_while_it_was_sent_keeps_that_settle(tmp_path):
    # Rule 4 closes the question, its topic closed, while agent-deck types: the send's own receipt then settles nothing.
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    ctx.calls = []
    closed = {"state": "refused", "code": "item_changed", "text": "Not sent: item changed", "at": ts(CTX_NOW)}
    def rule_4():
        item = get_item(ctx.db, STQ)
        item["answer"]["receipt"] = closed
        with txn(ctx.db):
            put_item(ctx.db, {**item, "state": "resolved_elsewhere"}, CTX_NOW, ctx.tag_key)
            ctx.db.execute("UPDATE answers SET state = 'refused', receipt = ?", (json.dumps(closed),))
    ctx.run = answering(ctx.calls, during=rule_4)
    answer = in_flight(ctx)
    got = run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    item = get_item(ctx.db, STQ)
    assert len(sends(ctx.calls)) == 1 and got == closed
    assert (item["state"], item["answer"]["receipt"], answers_row(ctx)[:2]) == ("resolved_elsewhere", closed,
                                                                               ("refused", closed))

# The settle (§12.4 B step 4; UX-4), as a function.

def test_the_receipt_stands_on_any_line_of_the_reply_for_the_letter_sent_alone(tmp_path):
    reply = "Applied.\napplied nix-3 B at 22:40Z\n  applied nix-4 A at 22:42Z  \nQ nix-5: seed the backlog: A yes, B no?"
    state, fields, _ = settle(stq(), ANSWER, files(tmp_path / "a"), reply, SENT_AT + 60)
    assert (state, fields["state"], fields["reason"]["text"], fields["answer"]["receipt"]["text"]) == (
        "applied", "answered", "Answered A · 60 s", "✓ Applied")
    assert settle(stq(), ANSWER, files(tmp_path / "b"), "applied nix-4 B at 22:42Z", SENT_AT + 60) is None
    assert settle(stq(), ANSWER, files(tmp_path / "c"), "applied nix-40 A at 22:42Z", SENT_AT + 60) is None
    given = {**ANSWER, "given_at": ts(SENT_AT - 4)}  # counted from the tap, when the answer names it
    assert settle(stq(), given, files(tmp_path / "d"), reply, SENT_AT + 60)[1]["reason"]["text"] == "Answered A · 64 s"

def test_an_applied_reply_takes_the_decision_of_johns_line_for_its_letter(tmp_path):
    line = f"D-4 20261107T224200Z nix-4 A pin | by: {JOHN} | post: - | mail: -\n"
    state, fields, _ = settle(stq(), ANSWER, files(tmp_path, line), "applied nix-4 A at 22:42Z", SENT_AT + 60)
    assert (state, fields["answer"]["decision"], fields["answer"]["receipt"]["state"]) == ("applied", "D-4", "applied")

@pytest.mark.parametrize("label", [JOHN, "John, in my session (pane or Discord, not distinguishable)"])
def test_johns_line_for_the_letter_sent_is_applied_and_another_letter_is_rule_4s(tmp_path, label):
    line = f"D-4 20261107T224500Z nix-4 A pin | by: {label} | post: - | mail: -\n"
    assert settle(stq(), ANSWER, files(tmp_path / "a", line), None, SENT_AT + 300)[0] == "applied"
    other = line.replace("nix-4 A pin", "nix-4 B follow unstable")
    status = STATUS_AFTER.replace("222500Z", "224600Z")
    assert settle(stq(), ANSWER, files(tmp_path / "b", other, status=status), None, SENT_AT + 300) is None

@pytest.mark.parametrize("stamp,notice", [("20261107T224500Z", ("not-applied", {"q_id": "nix-4", "key": "A"})),
                                          ("20261107T224000Z", None)])
def test_a_default_is_not_applied_and_raises_the_notice_only_when_stamped_after_the_send(tmp_path, stamp, notice):
    # amended for the coordinator's ruling on Task 35 (in 35c): the settle returns the notice, which the engine raises
    line = f"D-4 {stamp} nix-4 B hold | by: steward default | post: - | mail: -\n"
    state, fields, raised = settle(stq(), ANSWER, files(tmp_path, line), "closed nix-4 D-4, nothing applied",
                                   SENT_AT + 300)
    hhmm = stamp[9:11] + ":" + stamp[11:13]
    assert (state, fields["state"], fields["stream"], fields["answer"]["decision"]) == (
        "not_applied", "not_applied", "rest", "D-4")
    assert fields["answer"]["receipt"]["text"] == f"Default applied {hhmm}Z: hold; your A was not applied"
    assert fields["reason"]["text"] == f"Default applied {hhmm}Z: hold; your A was not applied"
    assert raised == notice

def test_a_positron_items_not_applied_receipt_quotes_no_default(tmp_path):
    late = "D-4 20261107T224500Z nix-4 B hold\x1b[31m | by: steward default | post: - | mail: -\n"
    item = {**stq(), "positron": True}
    state, fields, _ = settle(item, ANSWER, files(tmp_path / "a", late), None, SENT_AT + 300)
    assert (fields["answer"]["receipt"]["text"], fields["reason"]["text"]) == (
        "Default applied 22:45Z; your A was not applied", "Default applied 22:45Z; your A was not applied")
    state, fields, _ = settle(stq(), ANSWER, files(tmp_path / "b", late), None, SENT_AT + 300)
    assert fields["answer"]["receipt"]["text"] == "Default applied 22:45Z: hold; your A was not applied"

@pytest.mark.parametrize("line,code,text", [
    ("D-4 20261107T224500Z nix-4 A pin | by: nix-worker-1, asserted | post: - | mail: -", "resolved_in_session",
     "Resolved in the session"),
    ("D-4 20261107T224500Z nix-4 drop hold | by: nix-worker-1, asserted | post: - | mail: -", "dropped",
     "Dropped: hold applies"),
    ("D-4 20261107T224500Z nix-4 A pin | by: someone else | post: - | mail: -", "resolved_in_session",
     "Resolved in the session"),
])
def test_a_worker_or_an_unknown_label_refuses_the_answer_closed_as_rule_4_closes_its_question(tmp_path, line, code,
                                                                                              text):
    state, fields, _ = settle(stq(), ANSWER, files(tmp_path, line + "\n"), None, SENT_AT + 300)
    assert (state, fields["state"], fields["stream"], fields["reason"]["code"], fields["reason"]["text"]) == (
        "refused", "resolved_elsewhere", None, code, text)
    assert (fields["answer"]["receipt"]["code"], fields["answer"]["receipt"]["text"], fields["answer"]["decision"]) == (
        "closed", "Already decided: D-4", "D-4")

def test_s2s_line_with_no_line_of_its_own_in_view_refuses_the_answer_closed(tmp_path):
    state, fields, _ = settle(stq(), ANSWER, files(tmp_path), "closed nix-4 D-9, nothing applied", SENT_AT + 60)
    assert (state, fields["state"], fields["reason"]["code"], fields["answer"]["receipt"]["text"]) == (
        "refused", "resolved_elsewhere", "resolved_in_session", "Already decided: D-9")
    assert settle(stq(), ANSWER, files(tmp_path / "other"), "closed nix-5 D-9, nothing applied", SENT_AT + 60) is None

def test_a_line_counts_for_the_settle_only_from_the_questions_own_since(tmp_path):
    # A default for an earlier topic's nix-4, stamped before the row's 22:10Z, settles nothing (the ruling, (b)).
    early = "D-4 20261107T220500Z nix-4 A hold | by: steward default | post: - | mail: -\n"
    assert settle({**stq(), "since": "2026-11-07T22:12:00.000Z"}, ANSWER, files(tmp_path, early), None,
                  SENT_AT + 60) is None

# Amended for the ruling of 2026-12-02 on J99: these were §4.7's three times, the first of which made a sent answer
# `Uncertain: check the session`: the steward's STATUS stamped after the send, one of its ticks, the question's
# deadline, and ten minutes with none of them. A delivered answer is no doubt, and none of them settles it now.
@pytest.mark.parametrize("now,status,deadline", [
    (SENT_AT + 900, None, "2026-11-08T17:00:00.000Z"),  # one tick of 15 minutes after the send
    (SENT_AT + 60, "20261107T224141Z tick=15 open=2 active=1 waiting-john=1 last-post=- doorbell=ok", None),
    (SENT_AT + 60, None, ts(SENT_AT + 60)),  # the default's deadline
    (SENT_AT + 4000, "not a status", None),  # no STATUS read and no deadline, past ten minutes
])
def test_no_clock_makes_a_doubt_of_an_answer_that_was_sent(tmp_path, now, status, deadline):
    folder = files(tmp_path)
    if status is not None:
        folder = dataclasses.replace(folder, status=parse_status(status))
    assert settle({**stq(), "deadline": deadline}, {**ANSWER, "send_state": "replied"}, folder, None, now) is None

def test_a_question_whose_row_went_keeps_its_own_answer_delivered(tmp_path):
    ctx = fleet(tmp_path)
    in_flight(ctx)
    item = get_item(ctx.db, STQ)
    gone = files(tmp_path / "gone")
    gone = dataclasses.replace(gone, ledger=dataclasses.replace(
        gone.ledger, questions=tuple(q for q in gone.ledger.questions if q.q != "nix-4")))
    answer = {**item["answer"], "sent_at": SENT_AT, "send_state": "replied"}  # its own turn done (Task 35's ruling)
    # amended for the ruling of 2026-12-02 on J99: an item that an earlier version left `sending` on its sent answer
    # is delivered, answered, by the settle; no stamp makes it a doubt
    stamped = dataclasses.replace(gone, status=parse_status(STATUS_AFTER.replace("222500Z", "224500Z")))
    for seen, now in ((gone, SENT_AT + 60), (stamped, SENT_AT + 300)):
        state, fields, _ = settle(item, answer, seen, None, now)
        assert (state, fields["state"], fields["answer"]["receipt"]["text"]) == ("sent", "answered", "Sent to nix-steward")
        assert fields["answer"] == {**item["answer"], "receipt": fields["answer"]["receipt"]}
    assert settle({**item, "state": "answered"}, answer, stamped, None, SENT_AT + 300) is None  # said already

# The engine's settle, at each tick (§12.4 B step 4), beside withdrawal's rule 4.

def sent(tmp_path, **kw):
    """A context whose answer A to nix-4 was typed at SENT_AT, after the fixture's STATUS stamp (22:40Z), and whose
    item is `answered`, `Sent to nix-steward`, as the steward executor leaves a delivered answer's (the ruling of
    2026-12-02 on J99); the fixture's ledger asks nix-4 of John."""
    ctx = fleet(tmp_path)
    ctx.clock.t = SENT_AT
    answer = in_flight(ctx, **kw)
    assert run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))["state"] == "sent"
    return ctx

def engine_for(ctx):
    engine = Engine(ctx, FakeSources(now=SENT_AT, stewards={}))
    heard = []
    engine.listeners.append(lambda item_id, winner: heard.append((item_id, winner)))
    return engine, heard

def tick(ctx, engine, now, reply=None):
    """One tick at `now`, the context's stewards' files read as they stand and the fixture's sessions known, the
    steward's transcript giving `reply` as the completed turn that answers the send, or none yet; the item after it."""
    ctx.run = answering(ctx.calls, transcript=PENDING if reply is None else {"outcome": "completed", "content": reply})
    engine.sources = FakeSources(now=now, stewards=StewardReader(ctx.cfg.conductor_dir).scan(), sessions=SESSIONS)
    run(engine.tick())
    return get_item(ctx.db, STQ)

def test_the_engine_settles_an_answer_the_steward_applied_once_its_reply_is_matched(tmp_path):
    ctx = sent(tmp_path)
    engine, heard = engine_for(ctx)
    # amended for the ruling of 2026-12-02 on J99: answered at its delivery, so the engine tells of no item leaving
    assert (tick(ctx, engine, SENT_AT + 5)["state"], heard) == ("answered", [])  # no reply yet: `Sent to nix-steward`
    item = tick(ctx, engine, SENT_AT + 10, reply="Recorded.\napplied nix-4 A at 22:41Z")
    applied = {"state": "applied", "code": None, "text": "✓ Applied", "at": ts(SENT_AT + 10)}
    assert (item["state"], item["stream"], item["answer"]["receipt"], item["answer"]["decision"]) == (
        "answered", None, applied, None)
    assert item["reason"]["text"] == f"Answered A · {round(SENT_AT - (CTX_NOW - 5))} s"  # from the tap to its delivery
    assert answers_row(ctx)[:2] == ("applied", applied) and heard == []
    assert tick(ctx, engine, SENT_AT + 15)["rev"] == item["rev"]  # settled once

def test_the_engine_settles_an_answer_by_johns_line_for_its_letter_with_its_decision(tmp_path):
    ctx = sent(tmp_path)
    engine, heard = engine_for(ctx)
    steward_file(ctx, "DECISIONS.md", append=f"D-4 20261107T224200Z nix-4 A pin | by: {JOHN} | post: - | mail: -\n")
    item = tick(ctx, engine, SENT_AT + 30)
    assert (item["state"], item["answer"]["receipt"]["state"], item["answer"]["decision"], answers_row(ctx)[0]) == (
        "answered", "applied", "D-4", "applied")

def test_a_default_stamped_after_the_send_puts_the_question_back_not_applied_and_raises_the_notice(tmp_path):
    ctx = sent(tmp_path)
    raised = []
    ctx.raise_notice = lambda check, **args: raised.append((check, args))
    engine, heard = engine_for(ctx)
    steward_file(ctx, "DECISIONS.md", append="D-4 20261107T224500Z nix-4 B hold | by: steward default | post: - | "
                                             "mail: -\n")
    item = tick(ctx, engine, SENT_AT + 300, reply="closed nix-4 D-4, nothing applied")
    text = "Default applied 22:45Z: hold; your A was not applied"
    assert (item["state"], item["stream"], item["reason"]["text"], item["answer"]["receipt"]["text"]) == (
        "not_applied", "blocking", text, text)  # back in its run: nix-pin waits on it
    assert (answers_row(ctx)[0], item["answer"]["decision"], raised, heard) == (
        "not_applied", "D-4", [("not-applied", {"q_id": "nix-4", "key": "A"})], [])  # from `answered`: none told
    assert tick(ctx, engine, SENT_AT + 305)["state"] == "not_applied" and len(raised) == 1  # rule 4 leaves it

# Amended for the ruling of 2026-12-02 on J99: the item is answered when its line is delivered, so rule 4, which
# reads open items, no longer closes it; the steward's own S2 line does, as rule 4 would have.
def test_johns_line_for_another_letter_closes_a_delivered_answers_question_by_the_stewards_own_s2_line(tmp_path):
    ctx = sent(tmp_path)
    engine, heard = engine_for(ctx)
    steward_file(ctx, "DECISIONS.md", append=f"D-4 20261107T224200Z nix-4 B pin | by: {JOHN} | post: - | mail: -\n")
    item = tick(ctx, engine, SENT_AT + 300, reply="closed nix-4 D-4, nothing applied")
    closed = {"state": "refused", "code": "closed", "text": "Already decided: D-4", "at": ts(SENT_AT + 300)}
    assert (item["state"], item["reason"]["text"], item["answer"]["receipt"], answers_row(ctx)[:2]) == (
        "resolved_elsewhere", "Answered at the terminal: B", closed, ("refused", closed))
    assert heard == [] and tick(ctx, engine, SENT_AT + 305)["rev"] == item["rev"]  # settled once

# Amended for the ruling of 2026-12-02 on J99. Until then a typed answer whose question a closed topic closed, or
# whose row went, was made `Uncertain: check the session` by rule 4 or by the settle's clock. Delivered, the item is
# answered: a topic that closes, a row that goes and a steward that the read lacks say nothing of it, and nothing of
# the steward's silence is shown as a doubt.
def delivered(ctx):
    item = get_item(ctx.db, STQ)
    return item["state"], item["answer"]["receipt"]["text"], answers_row(ctx)[0]

@pytest.mark.parametrize("status", ["20261107T224500Z tick=15 open=0 active=0 waiting-john=0 last-post=- doorbell=ok\n",
                                    None])
def test_a_closed_topic_says_nothing_of_a_delivered_answer(tmp_path, status):
    ctx = sent(tmp_path)
    engine, heard = engine_for(ctx)
    steward_file(ctx, "steward-state.json", '{"text_version": 1, "closed": "20261107T224400Z"}')
    if status is not None:
        steward_file(ctx, "STATUS", status)
    tick(ctx, engine, SENT_AT + 300)
    assert (delivered(ctx), heard) == (("answered", "Sent to nix-steward", "sent"), [])

def test_a_question_whose_row_goes_after_its_answer_was_delivered_stays_answered(tmp_path):
    ctx = sent(tmp_path)
    engine, heard = engine_for(ctx)
    without_row(ctx)
    tick(ctx, engine, SENT_AT + 60)
    steward_file(ctx, "STATUS", "20261107T224500Z tick=15 open=0 active=0 waiting-john=0 last-post=- doorbell=ok\n")
    tick(ctx, engine, SENT_AT + 300, reply="Noted.")  # the send's own turn done, with no receipt in it
    assert (delivered(ctx), heard) == (("answered", "Sent to nix-steward", "sent"), [])

def test_the_settle_leaves_a_delivered_answer_whose_steward_the_snapshot_lacks(tmp_path):
    ctx = sent(tmp_path)
    engine, heard = engine_for(ctx)
    steward_file(ctx, "STATUS", "20261107T235900Z tick=15 open=0 active=0 waiting-john=0 last-post=- doorbell=ok\n")
    ctx.run = answering(ctx.calls)
    engine.sources = FakeSources(now=SENT_AT + 3600, stewards={}, sessions=SESSIONS)
    run(engine.tick())
    assert (delivered(ctx), heard) == (("answered", "Sent to nix-steward", "sent"), [])

# The review of Task 35: an answer whose executor is cut off, by a restart, a crash or its task's cancellation, is
# settled from its send's row (§4.7, UX-16), while one that its executor still sends is left to it.

STATUS_LATE = "20261107T235900Z tick=15 open=0 active=0 waiting-john=0 last-post=- doorbell=ok\n"
HELD_POLL = {"outcome": "held", "reason": "Conversation changed or completion evidence unavailable"}

def blocked_at(ctx, where, started, release):
    """A runner that waits for `release` at `where`, the launcher's `identity` or agent-deck's `send`, as agent-deck
    types, `started` set once it is there, and nowhere for any other `where`; every call is answered as `answering`
    answers it, and recorded so."""
    async def runner(argv, *, stdin=None, timeout, env=None):
        ctx.calls.append((list(argv), stdin))
        if (argv[-1] if str(LAUNCHER) in argv else "send") == where:
            started.set()
            await release.wait()
        if str(LAUNCHER) in argv:
            return result({"identity": IDENTITY, "transcript": PENDING}[argv[-1]])
        return result(SENT)
    return runner

async def cut_off(task):
    """Cancel `task`, an executor at work, as a shutdown would, and wait for it."""
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task

async def ticked(ctx, engine, now):
    """`tick` inside a running loop: the stewards' files as they stand, the runner as the test left it."""
    engine.sources = FakeSources(now=now, stewards=StewardReader(ctx.cfg.conductor_dir).scan(), sessions=SESSIONS)
    await engine.tick()
    return get_item(ctx.db, STQ)

def send_rows(ctx):
    return ctx.db.execute("SELECT send_id, state, sent_at, baseline FROM conductor_sends ORDER BY rowid").fetchall()

@pytest.mark.parametrize("by", ["tick", "restart"])
def test_an_answer_whose_applier_is_cancelled_while_agent_deck_types_is_uncertain_and_back_in_its_run(tmp_path, by):
    ctx = fleet(tmp_path)
    d = enrol(ctx)
    item = stq()
    item.update(since="2026-11-07T22:10:00.000Z", stream="rest", ask="pin nixpkgs",
                options=[option("A", "pin"), option("B", "follow unstable")])
    item["asker"].update(title="nix-steward", conductor="nix-steward")
    # The escapes its steward's shaper gives it, as a registered question carries them, so that the engine, which
    # keeps an item's escapes while its answer is on its way (C1.2), has none to change once the answer settles.
    item["escapes"].update({name: {"enabled": True, "via": via, "reason": None} for name, via in (
        ("reply", "steward-condition"), ("chat", "conductor"), ("more", "conductor"), ("drop", "conductor"))})
    digest = put_item(ctx.db, item, CTX_NOW, ctx.tag_key)["display_digest"]
    body = json.dumps({"answer_id": ANSWER_ID, "choice": "A", "condition": None, "display_digest": digest,
                       "given_at": ts(CTX_NOW), "hold_ms": 3000, "outbox": False, "path": "screen"}).encode()
    started, release = asyncio.Event(), asyncio.Event()
    ctx.run = blocked_at(ctx, "send", started, release)
    engine, heard = engine_for(ctx)
    steward_file(ctx, "STATUS", STATUS_LATE)  # a STATUS stamped after the send, which settles no answer still sending
    async def answer(c):
        r = await signed(c, "POST", f"/v1/items/{STQ}/answer", body=body, keyid=d + ".sig", scalar=1,
                         created=int(CTX_NOW))
        return r.status, await r.json()
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await answer(c))[0] == 202
            applying = asyncio.create_task(ctx.holds.tick(CTX_NOW + 4))
            await started.wait()
            (row,) = send_rows(ctx)
            assert answers_row(ctx)[2]["send_id"] == row["send_id"]  # kept on the answer's row before anything is typed
            item = await ticked(ctx, engine, CTX_NOW + 5)
            assert (item["state"], answers_row(ctx)[0], heard) == ("sending", "sending", [])  # its executor's still
            await cut_off(applying)
            if by == "restart":  # a new process awaits no send, and its startup settles each row left `sending`
                conductor._FLIGHTS.pop(row["send_id"])
                assert conductor.settle_cut_off(ctx, CTX_NOW + 10) == 1
            item = await ticked(ctx, engine, CTX_NOW + 10)
            again = await ticked(ctx, engine, CTX_NOW + 15)
            return row["send_id"], item, again, await answer(c)
    send_id, item, again, (status, replay) = run(go())
    uncertain = {"state": "uncertain", "code": None, "text": "Uncertain: check the session", "at": ts(CTX_NOW + 10)}
    assert (item["state"], item["stream"], item["reason"]["text"], item["answer"]["receipt"]) == (
        "uncertain", "blocking", "Uncertain: check the session", uncertain)  # back in its run: nix-pin waits on it
    assert (answers_row(ctx)[:2], heard, [r["state"] for r in send_rows(ctx)]) == (
        ("uncertain", uncertain), [(STQ, None)], ["uncertain"])
    (record,) = records(ctx, "steward-answer")
    assert (record["state"], record["code"], record["send_id"], record["keyid"]) == (
        "uncertain", "cut_off", send_id, f"{d}.sig")  # the answer call's own signature
    assert [(r["state"], r["code"]) for r in records(ctx, "conductor-send")] == [("uncertain", "cut_off")]
    assert again["rev"] == item["rev"] and len(heard) == 1 and sends(ctx.calls) == ["nix-4 A"]  # settled once
    assert (status, replay["replayed"], replay["receipt"]) == (202, True, uncertain)

@pytest.mark.parametrize("where", ["files", "link", "identity"])
def test_an_answer_cut_off_before_anything_was_typed_is_not_sent_and_back_in_its_run(tmp_path, where):
    # Cut off while the last look reads the steward's files; by a crash just after its send's id was kept on its row,
    # before the send's row was written; and while the conductor route takes the session's identity, before its
    # baseline, so that agent-deck was never called.
    ctx = fleet(tmp_path)
    ctx.clock.t = SENT_AT
    answer = in_flight(ctx)
    engine, heard = engine_for(ctx)
    started, release = asyncio.Event(), asyncio.Event()
    ctx.run = blocked_at(ctx, where, started, release)
    read = ctx.sources.stewards
    async def reading():
        if where == "files":
            started.set()
            await release.wait()
        return await read()
    ctx.sources.stewards = reading
    async def go():
        if where == "link":
            with txn(ctx.db):
                ctx.db.execute("UPDATE answers SET payload = json_set(payload, '$.send_id', ?)",
                               ("0c4f7d2e-8a1b-4e3c-9f5d-6b7a8c9d0e1f",))
        else:
            sending = asyncio.create_task(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
            await started.wait()
            assert ((await ticked(ctx, engine, SENT_AT + 5))["state"], heard) == ("sending", [])  # its executor's
            await cut_off(sending)
        return await ticked(ctx, engine, SENT_AT + 10)
    item = run(go())
    not_sent = {"state": "refused", "code": "not_sent", "text": "Not sent", "at": ts(SENT_AT + 10)}
    assert (item["state"], item["stream"], item["reason"]["text"], item["answer"]["receipt"]) == (
        "refused", "blocking", "Changed or answered at the terminal; nothing sent", not_sent)
    assert (answers_row(ctx)[:2], heard, sends(ctx.calls)) == (("refused", not_sent), [(STQ, None)], [])
    rows = send_rows(ctx)
    assert [(r["state"], r["baseline"]) for r in rows] == ([("refused", None)] if where == "identity" else [])
    (record,) = records(ctx, "steward-answer")
    assert (record["state"], record["code"], record["send_id"]) == (
        "refused", "cut_off", rows[0]["send_id"] if rows else None)  # a send named only when it has a row

def test_a_cut_off_answer_is_settled_before_rule_4_closes_its_question_and_keeps_that_receipt(tmp_path):
    # As a sent answer is settled before withdrawal, the send's own row says first what became of the answer; rule 4
    # then closes the question that the pane decided, and the listeners hear once, as the item left `sending`.
    ctx = fleet(tmp_path)
    ctx.clock.t = SENT_AT
    in_flight(ctx)  # no executor of this process sends it, and none began its send
    engine, heard = engine_for(ctx)
    steward_file(ctx, "DECISIONS.md", append=f"D-4 20261107T224200Z nix-4 B pin | by: {JOHN} | post: - | mail: -\n")
    item = tick(ctx, engine, SENT_AT + 10)
    not_sent = {"state": "refused", "code": "not_sent", "text": "Not sent", "at": ts(SENT_AT + 10)}
    assert (item["state"], item["reason"]["text"], item["answer"]["receipt"], answers_row(ctx)[:2], heard) == (
        "resolved_elsewhere", "Answered at the terminal: B", not_sent, ("refused", not_sent), [(STQ, None)])

@pytest.mark.parametrize("transcript,row_state", [(PENDING, "sent"), (HELD_POLL, "held"),
                                                  ({"outcome": "completed", "content": "applied nix-4 A at 22:41Z"},
                                                   "replied")])
def test_an_answer_sent_before_its_executor_was_cut_off_is_delivered_from_its_row_and_settled_by_the_settle(
        tmp_path, transcript, row_state):
    # The executor gone between the send's settle and its own write, two transactions with nothing awaited between,
    # which only a crash parts: its send was made, and its clock runs from when the send returned, its row's `sent_at`.
    ctx = fleet(tmp_path)
    ctx.clock.t = SENT_AT
    answer = in_flight(ctx)
    link = "0c4f7d2e-8a1b-4e3c-9f5d-6b7a8c9d0e1f"
    with txn(ctx.db):
        ctx.db.execute("UPDATE answers SET payload = json_set(payload, '$.send_id', ?)", (link,))
    got = run(conductor.send(ctx, ctx.catalog.session(SID), "nix-4 A", chat_id=f"chat:{SID}", op="answer",
                             item_id=STQ, device_id=DEVICE, hold_id=answer["hold_id"], send_id=link))
    assert (got["state"], got["send_id"], answers_row(ctx)[0]) == ("sent", link, "sending")
    engine, heard = engine_for(ctx)
    ctx.run = answering(ctx.calls, transcript=transcript)
    engine.sources = FakeSources(now=SENT_AT + 10, stewards=StewardReader(ctx.cfg.conductor_dir).scan(),
                                 sessions=SESSIONS)
    run(engine.tick())
    item = get_item(ctx.db, STQ)
    assert [r["state"] for r in send_rows(ctx)] == [row_state]
    (record,) = records(ctx, "steward-answer")
    assert (record["state"], record["code"], record["send_id"], record["keyid"]) == (
        "sent", "cut_off", link, SIG["keyid"])
    state, receipt, payload = answers_row(ctx)
    assert (payload["sent_at"], payload["send_id"]) == (ts(SENT_AT), link)
    if row_state == "replied":  # its receipt in the matched reply: settled in the same tick
        assert (item["state"], item["answer"]["receipt"]["text"], state, heard) == (
            "answered", "✓ Applied", "applied", [(STQ, None)])
        return
    # amended for the ruling of 2026-12-02 on J99: the send was made, so its answer is delivered and its item answered
    sent_receipt = {"state": "sent", "code": None, "text": "Sent to nix-steward", "at": ts(SENT_AT + 10)}
    assert (item["state"], item["stream"], item["answer"]["receipt"], state, receipt, heard) == (
        "answered", None, sent_receipt, "sent", sent_receipt, [(STQ, None)])
    assert item["reason"]["text"] == f"Answered A · {round(SENT_AT + 10 - (CTX_NOW - 5))} s"
    assert tick(ctx, engine, SENT_AT + 900)["rev"] == item["rev"]  # and no tick of its steward's makes it a doubt

def test_a_context_raises_no_notice_until_task_36_gives_it_one(tmp_path):
    assert make_ctx(tmp_path).raise_notice("not-applied", q_id="nix-4", key="A") is None

def test_an_app_answer_is_typed_after_its_hold_and_its_replay_reads_the_settle(tmp_path):
    ctx = fleet(tmp_path)
    d = enrol(ctx)
    item = stq()
    item.update(since="2026-11-07T22:10:00.000Z", stream="rest", ask="pin nixpkgs",
                options=[option("A", "pin"), option("B", "follow unstable")])
    item["asker"].update(title="nix-steward", conductor="nix-steward")
    digest = put_item(ctx.db, item, CTX_NOW, ctx.tag_key)["display_digest"]
    body = json.dumps({"answer_id": ANSWER_ID, "choice": "A", "condition": None, "display_digest": digest,
                       "given_at": ts(CTX_NOW), "hold_ms": 3000, "outbox": False, "path": "screen"}).encode()
    async def answer():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", f"/v1/items/{STQ}/answer", body=body, keyid=d + ".sig", scalar=1,
                             created=int(CTX_NOW))
            return r.status, await r.json()
    assert run(answer())[0] == 202
    run(ctx.holds.tick(CTX_NOW + 4))
    (record,) = records(ctx, "steward-answer")
    assert sends(ctx.calls) == ["nix-4 A"] and get_item(ctx.db, STQ)["state"] == "answered"  # delivered
    assert (record["state"], record["keyid"]) == ("sent", f"{d}.sig")  # the answer call's own signature
    engine, _ = engine_for(ctx)
    assert tick(ctx, engine, CTX_NOW + 10, reply="applied nix-4 A at 22:20Z")["state"] == "answered"
    status, replay = run(answer())
    assert (status, replay["replayed"], replay["receipt"]["text"]) == (202, True, "✓ Applied")

# The coordinator's rulings on Task 35 (applied in Task 35c): a STATUS stamp counts once the send's own turn is done; no
# STATUS and no deadline is ten minutes; the settle reads the stewards' files after the replies and returns its notice,
# which the engine raises after its commit; the last look and rule 4 read a question's evidence in one order; the wait on
# an executor at work is bounded; a typed answer that a closed topic or a q-id asked again closes is uncertain; and the
# cut-off settle reads DECISIONS.md before the send's row.

import sqlite3
from agent_inbox.clock import parse_ts
from agent_inbox.executors import steward
from agent_inbox.withdrawal import question_evidence

STAMPED_AFTER = "20261107T224500Z tick=15 open=2 active=1 waiting-john=1 last-post=20261107T220000Z doorbell=ok\n"
LINK = "0c4f7d2e-8a1b-4e3c-9f5d-6b7a8c9d0e1f"

# Amended for the ruling of 2026-12-02 on J99: the three tests here held the settle's clocks, a STATUS stamp after
# the send once the send's own turn was done, and ten minutes with no STATUS and no deadline, each of which made a
# sent answer `uncertain`. None does now.
@pytest.mark.parametrize("transcript,row_state", [({"outcome": "completed", "content": "Noted."}, "replied"),
                                                  (HELD_POLL, "held")])
def test_a_status_stamp_after_the_send_makes_no_doubt_of_a_delivered_answer(tmp_path, transcript, row_state):
    ctx = sent(tmp_path)
    engine, heard = engine_for(ctx)
    steward_file(ctx, "STATUS", STAMPED_AFTER)
    tick(ctx, engine, SENT_AT + 300)  # its send's row still `sent`
    assert [r["state"] for r in send_rows(ctx)] == ["sent"]
    ctx.run = answering(ctx.calls, transcript=transcript)
    item = run(ticked(ctx, engine, SENT_AT + 305))
    assert [r["state"] for r in send_rows(ctx)] == [row_state]
    assert (item["state"], item["stream"], item["answer"]["receipt"]["state"], answers_row(ctx)[0], heard) == (
        "answered", None, "sent", "sent", [])

def test_the_settle_alone_makes_no_doubt_by_a_stamp_or_by_ten_minutes(tmp_path):
    stamped = files(tmp_path / "a", status=STAMPED_AFTER.strip())
    for state in ("sent", "held", "replied", None):
        assert settle(stq(), {**ANSWER, "send_state": state}, stamped, None, SENT_AT + 400) is None
    unread = dataclasses.replace(files(tmp_path / "b"), status=None)
    assert settle({**stq(), "deadline": None}, ANSWER, unread, None, SENT_AT + 6000) is None

def test_the_settle_reads_the_stewards_files_again_after_the_replies(tmp_path):
    # John's line lands after the tick's snapshot read the files, while the replies are matched.
    ctx = sent(tmp_path)
    engine, heard = engine_for(ctx)
    engine.sources = FakeSources(now=SENT_AT + 30, stewards=StewardReader(ctx.cfg.conductor_dir).scan(),
                                 sessions=SESSIONS)
    async def fresh():
        return StewardReader(ctx.cfg.conductor_dir).scan()
    engine.sources.stewards = fresh
    replies = answering(ctx.calls)
    async def landing(argv, *, stdin=None, timeout, env=None):
        if argv[-1] == "transcript":
            steward_file(ctx, "DECISIONS.md", append=f"D-4 20261107T224200Z nix-4 A pin | by: {JOHN} | post: - | "
                                                     "mail: -\n")
        return await replies(argv, stdin=stdin, timeout=timeout, env=env)
    ctx.run = landing
    run(engine.tick())
    item = get_item(ctx.db, STQ)
    assert (item["state"], item["answer"]["receipt"]["text"], item["answer"]["decision"], heard) == (
        "answered", "Sent to nix-steward, recorded as D-4", "D-4", [])

def test_a_settle_whose_write_fails_raises_its_notice_once_after_the_write_that_lands(tmp_path, monkeypatch):
    ctx = sent(tmp_path)
    raised = []
    ctx.raise_notice = lambda check, **args: raised.append((check, args))
    engine, heard = engine_for(ctx)
    steward_file(ctx, "DECISIONS.md", append="D-4 20261107T224500Z nix-4 B hold | by: steward default | post: - | "
                                             "mail: -\n")
    def locked(*args, **kwargs):
        raise sqlite3.OperationalError("database is locked")
    monkeypatch.setattr("agent_inbox.engine.record_receipt", locked)
    assert (tick(ctx, engine, SENT_AT + 300)["state"], raised, heard) == ("answered", [], [])
    monkeypatch.undo()
    assert tick(ctx, engine, SENT_AT + 305)["state"] == "not_applied"
    assert (raised, heard) == ([("not-applied", {"q_id": "nix-4", "key": "A"})], [])
    assert tick(ctx, engine, SENT_AT + 310)["state"] == "not_applied" and len(raised) == 1

# Amended for the ruling of 2026-12-02 on J99: the old question was answered at its delivery, and its answer stays
# `Sent to nix-steward`; until then it was made `uncertain` here.
def test_a_delivered_answer_whose_q_id_a_new_topic_asks_again_stays_delivered(tmp_path):
    ctx = sent(tmp_path)
    engine, heard = engine_for(ctx)
    steward_file(ctx, "steward-state.json", '{"text_version": 1, "topic_since": "20261107T224300Z"}')
    ledger = ctx.cfg.conductor_dir / "nix-steward/LEDGER.md"
    steward_file(ctx, "LEDGER.md", ledger.read_text().replace("| nix-4 | nix-worker-1 | no | 22:10Z |",
                                                             "| nix-4 | nix-worker-1 | no | 22:44Z |"))
    item = tick(ctx, engine, SENT_AT + 300)
    assert (item["state"], item["answer"], answers_row(ctx)[0], answers_row(ctx)[1]["text"], heard) == (
        "open", None, "sent", "Sent to nix-steward", [])  # the new question, in the old one's place

def test_an_executor_held_past_its_bound_is_settled_from_its_row_and_then_types_nothing(tmp_path):
    ctx = fleet(tmp_path)
    ctx.clock.t = SENT_AT
    answer = in_flight(ctx)
    engine, heard = engine_for(ctx)
    started, release = asyncio.Event(), asyncio.Event()
    read = ctx.sources.stewards
    async def reading():  # the last look's read of the files, which hangs
        started.set()
        await release.wait()
        return await read()
    ctx.sources.stewards = reading
    async def go():
        sending = asyncio.create_task(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
        await started.wait()
        ctx.clock.advance(steward.SENDING_BOUND_S)
        held = await ticked(ctx, engine, ctx.clock.now())
        ctx.clock.advance(1)
        settled = await ticked(ctx, engine, ctx.clock.now())
        release.set()
        return held, settled, await sending
    held, settled, got = run(go())
    assert steward.SENDING_BOUND_S == conductor.SEND_TIMEOUT_S + conductor.CUT_OFF_GRACE_S + 60
    assert (held["state"], held["answer"]["receipt"]["state"]) == ("sending", "sending")  # within its bound
    not_sent = {"state": "refused", "code": "not_sent", "text": "Not sent",
                "at": ts(SENT_AT + steward.SENDING_BOUND_S + 1)}
    assert (settled["state"], settled["answer"]["receipt"], got, answers_row(ctx)[:2]) == (
        "refused", not_sent, not_sent, ("refused", not_sent))
    assert (sends(ctx.calls), send_rows(ctx), heard) == ([], [], [(STQ, None)])  # nothing typed once it was settled

# The review of Task 35c: an answer whose send waits for its steward session's lock, behind the sends before it, past
# its send's id kept on its row (`_link`), is read again just before agent-deck is called, and typed by no one once the
# engine or withdrawal has settled it meanwhile; and while agent-deck is called for it, it is its executor's still.

from agent_inbox.executors.locks import SessionLocks

DEFAULT_DURING = "D-4 20261107T224400Z nix-4 B hold | by: steward default | post: - | mail: -\n"  # 22:44Z

class Queued(SessionLocks):
    """The sessions' locks, `waiting` set once a send asks for a session's lock that another send holds."""

    def __init__(self):
        super().__init__()
        self.waiting = asyncio.Event()

    def lock(self, session_id):
        held = super().lock(session_id)
        if held.locked():
            self.waiting.set()
        return held

def test_an_answer_that_the_engine_settles_while_its_send_waits_for_the_sessions_lock_is_typed_by_no_one(tmp_path):
    ctx = fleet(tmp_path)
    ctx.clock.t = SENT_AT
    answer = in_flight(ctx)
    engine, heard = engine_for(ctx)
    raised = []
    ctx.raise_notice = lambda check, **args: raised.append((check, args))
    ctx.locks = Queued()
    async def go():
        async with ctx.locks.lock(SID):  # an earlier send to the steward's session holds its lock
            sending = asyncio.create_task(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
            await ctx.locks.waiting.wait()
            (row,) = send_rows(ctx)
            assert (row["state"], answers_row(ctx)[2]["send_id"]) == ("sending", row["send_id"])  # past `_link`
            ctx.clock.advance(steward.SENDING_BOUND_S + 1)  # its executor held past its bound
            steward_file(ctx, "DECISIONS.md", append=DEFAULT_DURING)
            settled = await ticked(ctx, engine, ctx.clock.now())
        return row["send_id"], settled, await sending  # the lock freed
    send_id, settled, got = run(go())
    text = "Default applied 22:44Z: hold; your A was not applied"
    assert (settled["state"], settled["stream"], settled["answer"]["receipt"]["text"], answers_row(ctx)[0]) == (
        "not_applied", "blocking", text, "not_applied")
    assert (got, raised, heard) == (settled["answer"]["receipt"], [], [(STQ, None)])  # the settle kept; no send made
    assert sends(ctx.calls) == []  # nothing typed once the lock freed
    assert [(r["send_id"], r["state"], r["baseline"]) for r in send_rows(ctx)] == [(send_id, "refused", None)]
    assert [(r["state"], r["code"]) for r in records(ctx, "conductor-send")] == [("refused", "not_sent")]
    assert [(r["state"], r["code"], r["send_id"]) for r in records(ctx, "steward-answer")] == [
        ("not_applied", "cut_off", send_id), ("refused", "not_sent", send_id)]  # the settle's, then the send's

def test_an_answer_whose_q_id_is_asked_again_while_its_send_waits_for_the_sessions_lock_is_typed_by_no_one(tmp_path):
    # Within its executor's bound: registration closes the old question and refuses its answer while the send waits,
    # and `nix-4 A` would answer the new question.
    ctx = fleet(tmp_path)
    ctx.clock.t = SENT_AT
    answer = in_flight(ctx)
    engine, heard = engine_for(ctx)
    ctx.locks = Queued()
    async def go():
        async with ctx.locks.lock(SID):
            sending = asyncio.create_task(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
            await ctx.locks.waiting.wait()
            asked_again_in_a_new_topic(ctx)
            ctx.clock.advance(5)
            changed = await ticked(ctx, engine, ctx.clock.now())
        return changed, await sending
    changed, got = run(go())
    refused = {"state": "refused", "code": "item_changed", "text": "Not sent: item changed", "at": ts(SENT_AT + 5)}
    assert (changed["state"], changed["answer"], answers_row(ctx)[:2], got) == (
        "open", None, ("refused", refused), refused)  # the new question, in the old one's place
    assert (sends(ctx.calls), [r["state"] for r in send_rows(ctx)]) == ([], ["refused"])

def test_an_answer_that_agent_deck_is_called_for_past_its_executors_bound_is_left_to_its_executor(tmp_path):
    # The send waited for the lock, so that agent-deck is called for it 100 s after its executor began, and is still
    # called, within the conductor route's own bound, once the executor's has passed: the engine leaves the answer to
    # it, whatever line its steward writes meanwhile, and settles it by that line once its send has returned.
    ctx = fleet(tmp_path)
    ctx.clock.t = SENT_AT
    answer = in_flight(ctx)
    engine, heard = engine_for(ctx)
    ctx.locks = Queued()
    started, release = asyncio.Event(), asyncio.Event()
    ctx.run = blocked_at(ctx, "send", started, release)
    async def go():
        lock = ctx.locks.lock(SID)
        await lock.acquire()  # an earlier send to the steward's session holds its lock
        sending = asyncio.create_task(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
        await ctx.locks.waiting.wait()
        ctx.clock.advance(100)
        lock.release()
        await started.wait()  # agent-deck called for it, 100 s after its executor began
        ctx.clock.advance(steward.SENDING_BOUND_S - 100 + 1)
        assert ctx.clock.monotonic() - 100 <= conductor.SEND_TIMEOUT_S + conductor.CUT_OFF_GRACE_S  # the call's own
        steward_file(ctx, "DECISIONS.md", append=DEFAULT_DURING)
        held = await ticked(ctx, engine, ctx.clock.now())
        held_row = answers_row(ctx)[0]
        release.set()
        got = await sending
        ctx.clock.advance(5)
        return (held, held_row), got, await ticked(ctx, engine, ctx.clock.now())
    (held, held_row), got, settled = run(go())
    assert (held["state"], held["answer"]["receipt"]["state"], held_row) == ("sending", "sending", "sending")
    assert (got["state"], sends(ctx.calls), [r["state"] for r in send_rows(ctx)]) == ("sent", ["nix-4 A"], ["sent"])
    assert (settled["state"], settled["answer"]["receipt"]["state"], answers_row(ctx)[0], heard) == (
        "not_applied", "not_applied", "not_applied", [])  # from `answered`, its delivery: none told

def cut_off_send(ctx, state, sent_at=None):
    """The send of the answer in flight, kept on its row (`_link`) and settled `state` by the conductor route, with no
    executor of this process left to write its outcome."""
    with txn(ctx.db):
        ctx.db.execute("UPDATE answers SET payload = json_set(payload, '$.send_id', ?)", (LINK,))
        ctx.db.execute("INSERT INTO conductor_sends (send_id, session_id, chat_id, message_id, item_id, op, prompt, "
                       "baseline, sent_at, state, reply_message_id, hold_id, device_id) VALUES (?, ?, ?, NULL, ?, "
                       "'answer', 'nix-4 A', '{}', ?, ?, NULL, NULL, ?)",
                       (LINK, SID, f"chat:{SID}", STQ, sent_at, state, DEVICE))

@pytest.mark.parametrize("row", [None, "refused", "uncertain", "sent"])
def test_a_cut_off_answer_whose_letter_johns_line_records_is_applied_whatever_its_send_row_says(tmp_path, row):
    ctx = fleet(tmp_path)
    ctx.clock.t = SENT_AT
    in_flight(ctx)  # no executor of this process sends it
    if row is not None:
        cut_off_send(ctx, row, SENT_AT if row == "sent" else None)
    engine, heard = engine_for(ctx)
    steward_file(ctx, "DECISIONS.md", append=f"D-4 20261107T224200Z nix-4 A pin | by: {JOHN} | post: - | mail: -\n")
    item = tick(ctx, engine, SENT_AT + 10)
    # amended for the ruling of 2026-12-02 on J99: the line that recorded it is named on the receipt
    applied = {"state": "applied", "code": "recorded", "text": "Sent to nix-steward, recorded as D-4",
               "at": ts(SENT_AT + 10)}
    assert (item["state"], item["answer"]["receipt"], item["answer"]["decision"], answers_row(ctx)[:2], heard) == (
        "answered", applied, "D-4", ("applied", applied), [(STQ, None)])
    (record,) = records(ctx, "steward-answer")
    assert (record["state"], record["code"], record["send_id"]) == ("applied", "cut_off", None if row is None else LINK)

@pytest.mark.parametrize("row,sent_at,notice", [
    ("uncertain", None, []),  # no send known made: no time to count the default after
    ("sent", SENT_AT, [("not-applied", {"q_id": "nix-4", "key": "A"})]),  # the default stamped after the send
])
def test_a_cut_off_answer_that_a_default_beat_is_not_applied_whatever_its_send_row_says(tmp_path, row, sent_at,
                                                                                       notice):
    ctx = fleet(tmp_path)
    ctx.clock.t = SENT_AT
    in_flight(ctx)
    cut_off_send(ctx, row, sent_at)
    raised = []
    ctx.raise_notice = lambda check, **args: raised.append((check, args))
    engine, heard = engine_for(ctx)
    steward_file(ctx, "DECISIONS.md", append="D-4 20261107T224500Z nix-4 B hold | by: steward default | post: - | "
                                             "mail: -\n")
    item = tick(ctx, engine, SENT_AT + 300)
    text = "Default applied 22:45Z: hold; your A was not applied"
    assert (item["state"], item["stream"], item["answer"]["receipt"]["text"], item["answer"]["decision"]) == (
        "not_applied", "blocking", text, "D-4")
    assert (answers_row(ctx)[0], raised, heard) == ("not_applied", notice, [(STQ, None)])
    (record,) = records(ctx, "steward-answer")
    assert (record["state"], record["code"]) == ("not_applied", "cut_off")

def test_the_last_look_and_rule_4_read_a_questions_evidence_in_one_order(tmp_path):
    item = {**stq(), "since": "2026-11-07T22:10:00.000Z"}
    line = f"D-4 20261107T224200Z nix-4 A pin | by: {JOHN} | post: - | mail: -\n"
    plain, decided = files(tmp_path / "a"), files(tmp_path / "b", line)
    closed = dataclasses.replace(decided, state=dataclasses.replace(decided.state, closed=True))
    gone = dataclasses.replace(plain, ledger=dataclasses.replace(
        plain.ledger, questions=tuple(q for q in plain.ledger.questions if q.q != "nix-4")))
    again = dataclasses.replace(closed, state=dataclasses.replace(closed.state, topic_since=parse_ts(
        "2026-11-07T22:09:00.000Z")))  # the row's 22:10Z, after a new topic began at 22:09Z
    assert question_evidence(item, plain, SENT_AT) is None
    early = {**item, "since": "2026-11-07T22:05:00.000Z"}  # first seen before the new topic began
    assert question_evidence(early, again, SENT_AT) == ("asked_again", None)  # first, whatever else the files say
    assert [question_evidence(item, f, SENT_AT)[0] for f in (closed, decided)] == ["decided", "decided"]
    assert question_evidence(item, closed, SENT_AT)[1].n == 4
    assert question_evidence(item, dataclasses.replace(plain, state=closed.state), SENT_AT) == ("closed", None)
    assert question_evidence(item, gone, SENT_AT) == ("gone", None)

def test_an_answer_the_last_look_refused_as_changed_leaves_by_rule_4_as_gone(tmp_path):
    ctx = fleet(tmp_path)
    ctx.clock.t = SENT_AT
    answer = in_flight(ctx)
    steward_file(ctx, "steward-state.json", '{"text_version": 1, "closed": "20261107T224000Z"}')
    got = run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    assert (got["code"], get_item(ctx.db, STQ)["state"], sends(ctx.calls)) == ("item_changed", "refused", [])
    engine, heard = engine_for(ctx)
    item = tick(ctx, engine, SENT_AT + 5)
    assert (item["state"], item["stream"], item["reason"]["code"], item["answer"]["receipt"], answers_row(ctx)[:2]) == (
        "resolved_elsewhere", None, "question_gone", got, ("refused", got))

# The coordinator's rulings on Task 35, C1 and C2 (applied in Task 35c): rule 4 settles the app's own typed answer
# `applied`, with the decision, by John's line for its letter, whatever the item's state, crediting the app; and a
# default stamped after the send raises the not-applied notice from `uncertain` as the settle raises it from `sending`.

from agent_inbox.withdrawal import steward_outcome

def uncertain_by_its_clock(tmp_path):
    """The answer typed at SENT_AT of which agent-deck could not say that the session took it (its line tagged),
    `uncertain`, its item back in its run. Amended for the ruling of 2026-12-02 on J99: until then the settle's
    clock made a sent answer uncertain, one STATUS tick after its send; no clock does now."""
    ctx = fleet(tmp_path, sent={**SENT, "tagged": True})
    ctx.clock.t = SENT_AT
    answer = in_flight(ctx)
    assert run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))["state"] == "uncertain"
    engine, heard = engine_for(ctx)
    assert tick(ctx, engine, SENT_AT + 900)["state"] == "uncertain" and heard == []
    return ctx, engine, heard

@pytest.mark.parametrize("label", [JOHN, "John, in my session (pane or Discord, not distinguishable)"])
def test_johns_line_for_the_letter_typed_settles_an_uncertain_answer_applied_crediting_the_app(tmp_path, label):
    ctx, engine, heard = uncertain_by_its_clock(tmp_path)
    steward_file(ctx, "DECISIONS.md", append=f"D-4 20261107T225700Z nix-4 A pin | by: {label} | post: - | mail: -\n")
    item = get_item(ctx.db, STQ)
    files = StewardReader(ctx.cfg.conductor_dir).scan()["nix-steward"]
    assert steward_outcome(item, files, SENT_AT + 960)[:3] == ("answered", "answered", {
        "by": "app", "device_id": DEVICE, "via": None, "choice": "A", "at": "2026-11-07T22:57:00.000Z",
        "answer_id": ANSWER_ID})
    item = tick(ctx, engine, SENT_AT + 960)
    applied = {"state": "applied", "code": None, "text": "✓ Applied", "at": ts(SENT_AT + 960)}
    assert (item["state"], item["stream"], item["answer"]["receipt"], item["answer"]["decision"]) == (
        "answered", None, applied, "D-4")
    assert item["reason"]["text"] == f"Answered A · {round(SENT_AT + 960 - (CTX_NOW - 5))} s"  # from the tap
    assert answers_row(ctx)[:2] == ("applied", applied) and heard == []

def test_johns_line_for_another_letter_leaves_an_uncertain_answer_to_the_pane(tmp_path):
    ctx, engine, heard = uncertain_by_its_clock(tmp_path)
    steward_file(ctx, "DECISIONS.md", append=f"D-4 20261107T225700Z nix-4 B unstable | by: {JOHN} | post: - | "
                                             "mail: -\n")
    item = tick(ctx, engine, SENT_AT + 960)
    assert (item["state"], item["reason"]["text"], item["answer"]["receipt"]["state"], answers_row(ctx)[0]) == (
        "resolved_elsewhere", "Answered at the terminal: B", "uncertain", "uncertain")

@pytest.mark.parametrize("stamp,notice", [("20261107T225700Z", [("not-applied", {"q_id": "nix-4", "key": "A"})]),
                                          ("20261107T224000Z", [])])  # before the send: no notice
def test_a_default_stamped_after_the_send_raises_the_notice_from_an_uncertain_answer_too(tmp_path, stamp, notice):
    ctx, engine, heard = uncertain_by_its_clock(tmp_path)
    raised = []
    ctx.raise_notice = lambda check, **args: raised.append((check, args))
    steward_file(ctx, "DECISIONS.md", append=f"D-4 {stamp} nix-4 B hold | by: steward default | post: - | mail: -\n")
    item = tick(ctx, engine, SENT_AT + 960)
    assert (item["state"], item["reason"]["code"], raised) == ("defaulted", "default_applied", notice)
    assert tick(ctx, engine, SENT_AT + 965)["state"] == "defaulted" and raised == notice  # raised once

def test_a_default_after_an_uncertain_send_is_counted_from_its_receipt_when_it_never_returned(tmp_path):
    # A send that timed out keeps no `sent_at`: the default is after it when it is after the uncertain receipt.
    ctx = fleet(tmp_path, sent=RunResult(None, None, 0, hashlib.sha256(b"").hexdigest(), True))
    ctx.clock.t = SENT_AT
    answer = in_flight(ctx)
    assert run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))["state"] == "uncertain"
    engine, heard = engine_for(ctx)
    raised = []
    ctx.raise_notice = lambda check, **args: raised.append((check, args))
    steward_file(ctx, "DECISIONS.md", append="D-4 20261107T224200Z nix-4 B hold | by: steward default | post: - | "
                                             "mail: -\n")
    assert tick(ctx, engine, SENT_AT + 60)["state"] == "defaulted"
    assert raised == [("not-applied", {"q_id": "nix-4", "key": "A"})]

# The coordinator's ruling on Task 35c (applied in Task 40d): an answer that agent-deck is called for now, its send's id
# kept on its row (`_link`), is left `sending` by rule 4's item_changed close and by registration's asked-again close,
# since its letter may land; the executor's own receipt settles it, `sent` becoming `uncertain` under the question that
# closed, never `Not sent: item changed`.

def answer_in_agent_decks_call(tmp_path, change):
    """The answer in flight, sent by its executor, `change` made to its steward's files while agent-deck types it and
    the engine ticked then; and the executor's send let return, the engine ticked once more: the item and its answer's
    row during the call, the executor's receipt, the item after, and what the listeners heard."""
    ctx = fleet(tmp_path)
    ctx.clock.t = SENT_AT
    answer = in_flight(ctx)
    engine, heard = engine_for(ctx)
    started, release = asyncio.Event(), asyncio.Event()
    ctx.run = blocked_at(ctx, "send", started, release)
    async def go():
        sending = asyncio.create_task(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
        await started.wait()  # agent-deck called: the letter may be landing
        change(ctx)
        ctx.clock.advance(5)
        during = await ticked(ctx, engine, ctx.clock.now()), answers_row(ctx)[:2], list(heard)
        release.set()
        got = await sending
        ctx.clock.advance(5)
        return ctx, during, got, await ticked(ctx, engine, ctx.clock.now()), heard
    return run(go())

# Amended for the ruling of 2026-12-02 on J99, here and in the next: the executor's own receipt is the delivery,
# which answers the item; until then the next tick made the sent answer `uncertain` under the question that closed.
def test_a_topic_closed_while_agent_deck_types_the_answer_leaves_it_sending_until_it_is_delivered(tmp_path):
    closed = lambda ctx: steward_file(ctx, "steward-state.json", '{"text_version": 1, "closed": "20261107T224400Z"}')
    ctx, (during, row, told), got, after, heard = answer_in_agent_decks_call(tmp_path, closed)
    assert (during["state"], during["answer"]["receipt"]["state"], row[0], told) == (
        "sending", "sending", "sending", [])  # its executor's still
    assert (got["state"], sends(ctx.calls)) == ("sent", ["nix-4 A"])  # the executor's own receipt, as typed
    assert (after["state"], after["reason"]["code"], after["answer"]["receipt"], answers_row(ctx)[:2], heard) == (
        "answered", "answered", got, ("sent", got), [])

def test_a_q_id_asked_again_while_agent_deck_types_the_answer_waits_until_it_is_delivered(tmp_path):
    ctx, (during, row, told), got, after, heard = answer_in_agent_decks_call(tmp_path, asked_again_in_a_new_topic)
    assert (during["state"], during["answer"]["answer_id"], row[0], told) == ("sending", ANSWER_ID, "sending", [])
    assert (got["state"], sends(ctx.calls)) == ("sent", ["nix-4 A"])
    assert (after["state"], after["answer"], answers_row(ctx)[:2], heard) == (
        "open", None, ("sent", got), [])  # then the new question, in the old one's place


def test_an_answer_refused_while_its_send_takes_the_sessions_identity_is_typed_by_no_one(tmp_path):
    # The coordinator's ruling on Task 35c (in 40d), its test of the wait after `_link`: past it, the send's row
    # written and the session's lock taken, the send awaits the copy's identity of the session, and a closed topic's
    # rule 4 refuses the answer then, agent-deck not yet called for it; the send types nothing.
    ctx = fleet(tmp_path)
    ctx.clock.t = SENT_AT
    answer = in_flight(ctx)
    engine, heard = engine_for(ctx)
    started, release = asyncio.Event(), asyncio.Event()
    ctx.run = blocked_at(ctx, "identity", started, release)
    async def go():
        sending = asyncio.create_task(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
        await started.wait()
        (row,) = send_rows(ctx)
        assert (row["state"], answers_row(ctx)[2]["send_id"]) == ("sending", row["send_id"])  # past `_link`
        steward_file(ctx, "steward-state.json", '{"text_version": 1, "closed": "20261107T224400Z"}')
        ctx.clock.advance(5)
        refused = await ticked(ctx, engine, ctx.clock.now())
        release.set()
        return refused, await sending
    refused, got = run(go())
    not_sent = {"state": "refused", "code": "item_changed", "text": "Not sent: item changed", "at": ts(SENT_AT + 5)}
    assert (refused["state"], refused["reason"]["code"], refused["answer"]["receipt"], got, heard) == (
        "resolved_elsewhere", "question_gone", not_sent, not_sent, [(STQ, None)])
    assert (sends(ctx.calls), [(r["state"], r["baseline"]) for r in send_rows(ctx)]) == ([], [("refused", None)])


# The coordinator's ruling on Task 40d (applied in the final wave): the answer goes only into the session of the
# question it answers, its asker's, the session the display digest bound (§4.9), whatever session the steward's
# conductor name is found on now.

@pytest.mark.parametrize("own", ["stopped", "waiting"])
def test_an_answer_goes_only_into_its_questions_own_session(tmp_path, own):
    ctx = make_ctx(tmp_path / "ctx", with_fixture_fleet=True); calls = []
    answered = fake_runner({("session", "send"): {"success": True, "tagged": False, "submitted": True},
                            "transcript": {"outcome": "pending", "state": {}}}, calls)
    async def runner(argv, *, stdin=None, timeout, env=None):  # the identity of whichever session is asked for
        if str(LAUNCHER) in argv and argv[-1] == "identity":
            calls.append((list(argv), stdin))
            reply = json.dumps({"session": json.loads(stdin)["session"]["id"], "tool": "claude"}).encode()
            return RunResult(0, json.loads(reply), len(reply), hashlib.sha256(reply).hexdigest(), False)
        return await answered(argv, stdin=stdin, timeout=timeout, env=env)
    ctx.run = runner
    listed = json.loads((FIXTURES / "catalog_list.json").read_text())
    for row in listed:  # a row listed before the steward's own, named for the steward too
        row.update(status=own) if row["id"] == "5e6f7a8b-1794003600" else None
        row.update(conductor_name="nix-steward") if row["id"] == "0a1b2c3d-1794000000" else None
    status = json.loads((FIXTURES / "conductor_status.json").read_text())
    ctx.catalog = Catalog(ctx.cfg, ctx.clock, run=fake_runner({("list",): listed, ("conductor", "status"): status}, []))
    run(ctx.catalog.refresh_local()); run(ctx.catalog.refresh_conductors())
    got = run(send_steward_answer(ctx, stq(), ANSWER))
    assert (got["state"], got["code"], got["text"]) == ("refused", "not_sent", "Not sent")
    assert [c for c in calls if "send" in c[0]] == []


# The coordinator's ruling on Task 40d (applied in the final wave): every rule-4 close of an answer that agent-deck is
# called for leaves it `sending`, the decided close too, since its letter may land; after its executor's receipt, a
# question decided for another letter gives it `uncertain`, never `refused`/`closed`, since the letter was typed; and
# the steward's S2 line `closed <q-id> D-<n>, nothing applied`, matched per line of its reply's final text, settles
# such an answer `refused`/`closed` (the executors reviewer's note, ruled yes).

JOHNS_B = f"D-4 20261107T224200Z nix-4 B follow unstable | by: {JOHN} | post: - | mail: -\n"
CLOSED = {"state": "refused", "code": "closed", "text": "Already decided: D-4"}


# Amended for the ruling of 2026-12-02 on J99: delivered, the answer is no doubt; only the steward's own S2 line
# then says that nothing of it was applied (the two tests after this one).
def test_johns_line_for_another_letter_while_agent_deck_types_leaves_the_answer_sending_until_its_sent(tmp_path):
    johns_b = lambda ctx: steward_file(ctx, "DECISIONS.md", append=JOHNS_B)
    ctx, (during, row, told), got, after, heard = answer_in_agent_decks_call(tmp_path, johns_b)
    assert (during["state"], during["answer"]["receipt"]["state"], row[0], told) == (
        "sending", "sending", "sending", [])  # its executor's still: rule 4's decided close left it
    assert (got["state"], sends(ctx.calls)) == ("sent", ["nix-4 A"])  # the executor's own receipt, as typed
    assert (after["state"], after["answer"]["receipt"], answers_row(ctx)[:2], heard) == (
        "answered", got, ("sent", got), [])


def test_a_delivered_answers_question_decided_for_another_letter_stays_sent_until_s2_says_nothing_was_applied(
        tmp_path):
    ctx = sent(tmp_path)
    engine, heard = engine_for(ctx)
    steward_file(ctx, "DECISIONS.md", append=JOHNS_B)
    item = tick(ctx, engine, SENT_AT + 30)  # no reply yet: the letter was typed and may be recorded as a change
    assert (item["state"], item["answer"]["receipt"]["text"], answers_row(ctx)[0]) == (
        "answered", "Sent to nix-steward", "sent")
    # The steward's turn that read the letter then says it applied nothing: the answer is refused, the question closed.
    item = tick(ctx, engine, SENT_AT + 60, reply="nix-4 was decided already.\nclosed nix-4 D-4, nothing applied")
    closed = {**CLOSED, "at": ts(SENT_AT + 60)}
    assert (item["state"], item["reason"]["text"], item["answer"]["receipt"], answers_row(ctx)[:2]) == (
        "resolved_elsewhere", "Answered at the terminal: B", closed, ("refused", closed))
    assert heard == []  # the item left `sending` at its delivery
    assert tick(ctx, engine, SENT_AT + 65)["rev"] == item["rev"]  # settled once


# Amended for the ruling of 2026-12-02 on J99: what S2's line refuses is a delivered answer, `sent`, no longer an
# uncertain one; and the steward's own `applied` line for the letter sent is its word that it applied it.
@pytest.mark.parametrize("reply,state", [("Noted: closed nix-4 D-4, nothing applied", "sent"),
                                         ("closed nix-5 D-4, nothing applied", "sent"),
                                         ("applied nix-4 A at 22:43Z", "applied")])
def test_only_s2s_own_line_for_the_answers_q_id_refuses_a_delivered_answer(tmp_path, reply, state):
    ctx = sent(tmp_path)
    engine, _ = engine_for(ctx)
    steward_file(ctx, "DECISIONS.md", append=JOHNS_B)
    tick(ctx, engine, SENT_AT + 30)
    item = tick(ctx, engine, SENT_AT + 60, reply=reply)
    assert (item["state"], item["answer"]["receipt"]["state"], answers_row(ctx)[0]) == ("answered", state, state)


def test_s2s_line_in_the_reply_that_came_first_refuses_the_delivered_answer_and_closes_its_question(tmp_path):
    ctx = sent(tmp_path)
    engine, heard = engine_for(ctx)
    steward_file(ctx, "DECISIONS.md", append=JOHNS_B)
    item = tick(ctx, engine, SENT_AT + 30, reply="closed nix-4 D-4, nothing applied")
    closed = {**CLOSED, "at": ts(SENT_AT + 30)}
    assert (item["state"], item["answer"]["receipt"], answers_row(ctx)[:2]) == (
        "resolved_elsewhere", closed, ("refused", closed))


# John's ruling of 2026-12-02 on J99, after the night of its first part: three answers of his to nix-steward, typed
# by the gateway's own way between 00:36:00 and 00:37:58 PST, were all delivered and taken, and all three were
# shown to him as `Uncertain: check the session` within fifteen seconds. Delivered is one thing, applied another.
# An answer is delivered when its session's own record shows one more prompt of exactly its text; the item then
# closes answered, `Sent to <steward>`. A session in mid-turn reads a typed line later, so its record is read for
# it for up to ten minutes, `Sending` meanwhile, and the line is never typed again. `uncertain` is left for a line
# that the record does not show by then. The steward's own word, its `applied` line or the line of DECISIONS.md,
# adds `recorded as D-<n>` whenever it comes, and its absence is shown as nothing. Its prose is never read.

from tests.test_claudenative import CLAUDE_ID, asst, prompt  # noqa: E402
from tests.test_claudenative import text as said_block  # noqa: E402
from tests.test_claudenative import write as write_transcript  # noqa: E402
from tests.test_own_way import Readings  # noqa: E402

NOT_SAID = {**SENT, "submitted": False, "delivery": "typed_not_submitted"}  # agent-deck: typed, and it cannot say more
AT_WORK = asst({"type": "tool_use", "id": "toolu_a", "name": "Bash", "input": {"command": "ls"}}, "msg_2",
               stop="tool_use")


def queued(words):
    """A line that was typed while a turn ran and given to that turn, as Claude Code 2.1 records it."""
    return {"parentUuid": "p", "isSidechain": False, "type": "attachment", "sessionId": CLAUDE_ID, "uuid": "q",
            "attachment": {"type": "queued_command", "prompt": words, "commandMode": "prompt",
                           "origin": {"kind": "human"}, "timestamp": "2026-11-07T22:42:00.000Z"}}


@pytest.fixture
def no_waits(monkeypatch):
    monkeypatch.setattr(conductor, "OWN_CONFIRM_EVERY_S", 0)
    monkeypatch.setattr(conductor, "OWN_CONFIRM_READS_MOST", 3)


def recorded_steward(tmp_path, *kept):
    """A context with no copy approved whose steward's session keeps a Claude transcript that the gateway reads,
    ending with `kept`, and the fixture's nix-4 in flight: `(ctx, answer, record)`, `record(*more)` writing the
    transcript with `more` entries after `kept`."""
    ctx = fleet(tmp_path / "state")
    ctx.clock.t = SENT_AT
    answer = in_flight(ctx)
    no_copy(ctx)
    kept = kept or (prompt(), asst(said_block("Done."), stop="end_turn"))
    record = lambda *more: write_transcript(tmp_path / "claude", [*kept, *more])
    ctx.catalog._local[SID] = dataclasses.replace(ctx.catalog._local[SID], claude_session_id=CLAUDE_ID,
                                                  transcript_path=str(record()))
    ctx.pinative = Readings(claude_roots=(tmp_path / "claude",))
    return ctx, answer, record


def typing_into(ctx, record, said, *typed):
    """The runner of a steward's session whose send agent-deck answers with `said`, its record then holding
    `typed`; nothing else is answered, the launcher and `session output` least of all."""
    async def runner(argv, *, stdin=None, timeout, env=None, max_stdout=None):
        ctx.calls.append((list(argv), stdin))
        assert argv[1:3] == ["session", "send"], argv
        record(*typed)
        return RunResult(0, said, 1, "", False)
    ctx.run = runner


def at(ctx, engine, now):
    """One tick at `now` on the context's clock, the steward's files read as they stand; the item after it."""
    ctx.clock.t = now
    engine.sources = FakeSources(now=now, stewards=StewardReader(ctx.cfg.conductor_dir).scan(), sessions=SESSIONS)
    run(engine.tick())
    return get_item(ctx.db, STQ)


def shown(item):
    return item["state"], item["answer"]["receipt"]["state"], item["answer"]["receipt"]["text"]


def test_a_reply_without_the_applied_line_leaves_a_delivered_answer_sent_and_the_line_of_decisions_adds_to_it(
        tmp_path, no_waits):
    # nix-15 A, 00:36:00: typed, taken, and answered in prose, "I've recorded your nix-15 A", with no `applied` line,
    # since the steward's relays were used up; and D-19, written fifteen minutes later.
    ctx, answer, record = recorded_steward(tmp_path)
    typing_into(ctx, record, SENT, prompt("nix-4 A"))
    got = run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    sent_to = {"state": "sent", "code": None, "text": "Sent to nix-steward", "at": ts(SENT_AT)}
    item = get_item(ctx.db, STQ)
    assert (got, item["state"], item["stream"], item["answer"]["receipt"]) == (sent_to, "answered", None, sent_to)
    assert item["reason"]["text"] == f"Answered A · {round(SENT_AT - (CTX_NOW - 5))} s"
    prose = asst(said_block("I've recorded your nix-4 A. I haven't applied nix-12 A yet: 20 sends an hour."),
                 "msg_9", stop="end_turn")
    record(prompt("nix-4 A"), prose)
    engine, heard = engine_for(ctx)
    for later in (6, 15, 60, 899):  # the fifteen seconds in which it read `Uncertain`, and the minutes after
        assert shown(at(ctx, engine, SENT_AT + later)) == ("answered", "sent", "Sent to nix-steward")
    assert [r["state"] for r in send_rows_of(ctx)] == ["replied"]  # its reply read, and nothing made of its prose
    steward_file(ctx, "DECISIONS.md", append=f"D-4 20261107T224140Z nix-4 A pin | by: {JOHN} | post: - | mail: -\n")
    item = at(ctx, engine, SENT_AT + 900)  # the line, written with the relay fifteen minutes on
    assert shown(item) == ("answered", "applied", "Sent to nix-steward, recorded as D-4")
    assert (item["answer"]["receipt"]["code"], item["answer"]["decision"], answers_row(ctx)[0]) == (
        "recorded", "D-4", "applied")
    assert item["reason"]["text"] == f"Answered A · {round(SENT_AT - (CTX_NOW - 5))} s"  # closed when it was delivered
    assert at(ctx, engine, SENT_AT + 905)["rev"] == item["rev"] and heard == [] and typed(ctx) == ["nix-4 A"]


@pytest.mark.parametrize("read_as", [queued, prompt])  # given to the turn in progress, or the next turn's own prompt
def test_a_line_typed_into_a_turn_in_progress_is_sending_until_the_record_shows_it_and_is_typed_once(
        tmp_path, no_waits, read_as):
    # nix-12 A, 00:36:01, a second after the first: the session was in its turn, agent-deck could not say that the
    # line was taken, and the transcript showed no prompt within ten seconds. It was read all the same.
    ctx, answer, record = recorded_steward(tmp_path, prompt("nix-9 A"), AT_WORK)
    typing_into(ctx, record, NOT_SAID)
    got = run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    sending = {"state": "sending", "code": None, "text": "Sending A", "at": ts(CTX_NOW)}
    item = get_item(ctx.db, STQ)
    assert (got, item["state"], item["stream"], item["answer"]["receipt"]) == (sending, "sending", None, sending)
    (row,) = send_rows_of(ctx)
    watch = conductor.watched(row["baseline"])
    place = watch.pop("from")                                        # where the record ended at the send (CC-158)
    assert (row["state"], watch) == ("sent", {"typed": 0, "until": SENT_AT + conductor.WATCH_S, "seen": None})
    assert sorted(place) == ["at", "file"] and place["at"] > 0
    assert [(r["state"], r["code"]) for r in records(ctx, "steward-answer")] == [("sending", "unseen")]
    engine, heard = engine_for(ctx)
    for later in (5, 15, 120):  # no doubt is shown while its record is read
        assert (shown(at(ctx, engine, SENT_AT + later)), heard) == (("sending", "sending", "Sending A"), [])
    record(read_as("nix-4 A"))
    item = at(ctx, engine, SENT_AT + 125)
    assert (shown(item), heard) == (("answered", "sent", "Sent to nix-steward"), [(STQ, None)])
    assert (answers_row(ctx)[0], answers_row(ctx)[2]["sent_at"]) == ("sent", ts(SENT_AT))
    assert [(r["state"], r["code"]) for r in records(ctx, "steward-answer")] == [("sending", "unseen"),
                                                                                ("sent", "watched")]
    assert at(ctx, engine, SENT_AT + 900)["rev"] == item["rev"] and typed(ctx) == ["nix-4 A"]  # never typed again


def test_a_line_that_the_record_does_not_show_within_ten_minutes_is_uncertain_and_only_then(tmp_path, no_waits):
    ctx, answer, record = recorded_steward(tmp_path, prompt("nix-9 A"), AT_WORK)
    typing_into(ctx, record, NOT_SAID)
    run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    engine, heard = engine_for(ctx)
    assert conductor.WATCH_S == 600
    assert shown(at(ctx, engine, SENT_AT + 599)) == ("sending", "sending", "Sending A")
    item = at(ctx, engine, SENT_AT + 600)
    assert shown(item) == ("uncertain", "uncertain", "Uncertain: check the session")
    assert (item["stream"], answers_row(ctx)[0], [r["state"] for r in send_rows_of(ctx)], heard) == (
        "blocking", "uncertain", ["uncertain"], [(STQ, None)])
    assert [(r["state"], r["code"]) for r in records(ctx, "steward-answer")][-1] == ("uncertain", "watched")
    record(queued("nix-4 A"))  # and what the record shows after that changes nothing by itself
    assert shown(at(ctx, engine, SENT_AT + 700)) == shown(item) and typed(ctx) == ["nix-4 A"]


def test_a_line_that_agent_deck_says_was_taken_is_still_read_for_in_the_record(tmp_path, no_waits):
    # agent-deck's word is not the session's: where the record is read, only the record says delivered.
    ctx, answer, record = recorded_steward(tmp_path, prompt("nix-9 A"), AT_WORK)
    typing_into(ctx, record, SENT)
    assert run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))["state"] == "sending"
    assert get_item(ctx.db, STQ)["state"] == "sending"


def test_the_stewards_line_settles_an_answer_whose_line_the_record_does_not_show_yet(tmp_path, no_waits):
    ctx, answer, record = recorded_steward(tmp_path, prompt("nix-9 A"), AT_WORK)
    typing_into(ctx, record, NOT_SAID)
    run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    engine, heard = engine_for(ctx)
    steward_file(ctx, "DECISIONS.md", append=f"D-4 20261107T224200Z nix-4 A pin | by: {JOHN} | post: - | mail: -\n")
    item = at(ctx, engine, SENT_AT + 30)  # its own word that it took the line
    assert shown(item) == ("answered", "applied", "Sent to nix-steward, recorded as D-4") and heard == [(STQ, None)]


def test_a_question_that_closes_while_its_typed_line_is_looked_for_is_never_called_not_sent(tmp_path, no_waits):
    ctx, answer, record = recorded_steward(tmp_path, prompt("nix-9 A"), AT_WORK)
    typing_into(ctx, record, NOT_SAID)
    run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    engine, _ = engine_for(ctx)
    steward_file(ctx, "steward-state.json", '{"text_version": 1, "closed": "20261107T224400Z"}')
    item = at(ctx, engine, SENT_AT + 30)
    assert (item["state"], item["reason"]["code"], item["answer"]["receipt"]["text"]) == (
        "resolved_elsewhere", "question_gone", "Uncertain: check the session")


def test_the_stewards_word_is_read_for_a_day_after_the_delivery_and_no_longer(tmp_path, no_waits):
    from agent_inbox.engine import RECORDED_WITHIN_S
    ctx, answer, record = recorded_steward(tmp_path)
    typing_into(ctx, record, SENT, prompt("nix-4 A"))
    run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    engine, _ = engine_for(ctx)
    steward_file(ctx, "DECISIONS.md", append=f"D-4 20261107T224200Z nix-4 A pin | by: {JOHN} | post: - | mail: -\n")
    (left,) = ctx.db.execute("SELECT closed_at FROM items WHERE id = ?", (STQ,)).fetchone()  # when it left the stream
    assert RECORDED_WITHIN_S == 86400 and left == CTX_NOW
    assert shown(at(ctx, engine, left + RECORDED_WITHIN_S + 5))[1] == "sent"
    with txn(ctx.db):
        ctx.db.execute("UPDATE items SET closed_at = closed_at + 10 WHERE id = ?", (STQ,))
    assert shown(at(ctx, engine, left + RECORDED_WITHIN_S + 10))[1] == "applied"


def test_a_delivered_answer_names_no_steward_on_a_positron_item(tmp_path):
    ctx = fleet(tmp_path)
    answer = in_flight(ctx, positron=True)
    got = run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    assert (got["state"], got["text"], get_item(ctx.db, STQ)["state"]) == ("sent", "Sent", "answered")
    line = f"D-4 20261107T224200Z nix-4 A pin | by: {JOHN} | post: - | mail: -\n"
    item = {**get_item(ctx.db, STQ), "since": "2026-11-07T22:10:00.000Z"}
    _, fields, _ = settle(item, {**ANSWER, "sent_at": SENT_AT}, files(tmp_path / "f", line), None, SENT_AT + 300)
    assert fields["answer"]["receipt"]["text"] == "Sent, recorded as D-4"


def test_a_more_still_held_on_the_question_drops_when_its_answer_is_delivered(tmp_path):
    ctx = fleet(tmp_path)
    answer = in_flight(ctx)
    d = enrol(ctx)
    hold = ctx.holds.place(d, "more", STQ, 3000, CTX_NOW)
    run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    row = ctx.db.execute("SELECT state, reason FROM holds WHERE hold_id = ?", (hold["hold_id"],)).fetchone()
    reason = json.loads(row["reason"])
    assert (get_item(ctx.db, STQ)["state"], row["state"], reason["code"], reason["text"]) == (
        "answered", "dropped", "resolved", "Not sent")


def test_a_line_given_to_a_turn_in_progress_is_a_prompt_of_the_record():
    lines = [json.dumps(one).encode() for one in (
        prompt("nix-4 A"), queued("nix-4 A"), queued(" nix-4 A\n"), queued("nix-4 A, please"),
        {**queued("nix-4 A"), "isSidechain": True}, {"type": "attachment", "attachment": {"type": "file",
                                                                                         "prompt": "nix-4 A"}},
        {"type": "attachment", "attachment": {"type": "queued_command", "prompt": ["nix-4 A"]}},
        {"type": "queue-operation", "operation": "enqueue", "content": "nix-4 A"})]
    assert conductor.prompts_of(lines, "claude", "nix-4 A") == 3  # its own prompt, and the two lines given to a turn
    assert conductor.prompts_of(lines, "pi", "nix-4 A") == 0
