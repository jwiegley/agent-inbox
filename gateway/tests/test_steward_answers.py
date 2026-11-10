# gateway/tests/test_steward_answers.py
import dataclasses, shutil
from pathlib import Path
from agent_inbox.executors.steward import answer_text, send_steward_answer, settle
from agent_inbox.readers.stewards import StewardReader, parse_decisions, parse_status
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
    ctx.run = fake_runner({("session", "send"): {"success": True, "tagged": False}, "transcript": {"outcome": "pending", "state": {}},
                           "identity": {"session": "5e6f7a8b-1794003600", "tool": "claude"}}, calls)
    assert run(send_steward_answer(ctx, stq(), ANSWER))["state"] == "sent"
    assert [c[1] for c in calls if "send" in c[0]] == ["nix-4 A"]
    with (ctx.cfg.conductor_dir / "nix-steward/DECISIONS.md").open("a") as f:
        f.write("D-4 20261107T231000Z nix-4 B follow unstable | by: John, in my session (pane, Discord or app, not distinguishable), 20261107T231000Z | post: - | mail: -\n")
    got = run(send_steward_answer(ctx, stq(), {**ANSWER, "answer_id": "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d"}))
    assert (got["state"], got["code"], got["text"]) == ("refused", "closed", "Already decided: D-4")
    assert len([c for c in calls if "send" in c[0]]) == 1

def test_settlement(tmp_path):
    state, fields = settle(stq(), ANSWER, files(tmp_path / "a"), "applied nix-4 A at 22:42Z", SENT_AT + 60)
    assert state == "applied" and fields["state"] == "answered"
    line = "D-4 20261107T224500Z nix-4 A pin | by: John, in my session (pane, Discord or app, not distinguishable), 20261107T224500Z | post: - | mail: -\n"
    state, fields = settle(stq(), ANSWER, files(tmp_path / "b", line), None, SENT_AT + 300)
    assert (state, fields["answer"]["decision"]) == ("applied", "D-4")
    late = "D-4 20261107T224500Z nix-4 A hold | by: steward default | post: - | mail: -\n"
    state, fields = settle(stq(), ANSWER, files(tmp_path / "c", late), None, SENT_AT + 300)
    assert (state, fields["state"], fields["stream"]) == ("not_applied", "not_applied", "rest")
    assert settle(stq(), ANSWER, files(tmp_path / "d"), None, SENT_AT + 60) is None
    stamped = files(tmp_path / "e", status="20261107T224500Z tick=15 open=2 active=1 waiting-john=1 last-post=20261107T220000Z doorbell=ok")
    assert settle(stq(), ANSWER, stamped, None, SENT_AT + 400)[0] == "uncertain"


# Beyond the brief: the last look's refusals and the window of its lines; what the send's outcome makes of the answer,
# written only while the answer is in flight, with its record and the row the settle reads; the settle's evidence, its
# order and its clock; and the engine's settle at each tick, beside withdrawal's rule 4, through to the answer call's
# replay.

import hashlib
import json
import pytest
from agent_inbox.api.app import build_app
from agent_inbox.clock import ts
from agent_inbox.context import Context
from agent_inbox.engine import Engine
from agent_inbox.executors.steward import sent_answer
from agent_inbox.launch import LAUNCHER
from agent_inbox.model import option
from agent_inbox.readers.catalog import parse_session
from agent_inbox.readers.run import RunResult
from agent_inbox.routercopy import COPY_KEY
from agent_inbox.store import get_item, put_item, txn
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
SENT = {"success": True, "tagged": False}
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
    (lambda ctx: steward_file(ctx, "LEDGER.md", "a ledger caught half written"), "not_sent", "Not sent"),
    (lambda ctx: steward_file(ctx, "steward-state.json", '{"text_version": 0}'), "not_sent", "Not sent"),  # the gate
    (lambda ctx: steward_file(ctx, "CLAUDE.md", "# Steward\n"), "not_sent", "Not sent"),  # its text has no version
    (lambda ctx: setattr(ctx, "sources", None), "not_sent", "Not sent"),  # no reader of the stewards' files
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
    assert item["reason"]["text"] == "Changed or answered in the pane; nothing sent"

@pytest.mark.parametrize("stamp,sent", [("20261107T220500Z", True), ("20261107T221000Z", False)])
def test_the_last_look_counts_a_decision_only_from_the_questions_own_since(tmp_path, stamp, sent):
    # nix-4's row says since 22:10Z: a line before it is an earlier topic's nix-4 (the ruling carried to Task 35, (b)).
    ctx = fleet(tmp_path)
    answer = in_flight(ctx)
    steward_file(ctx, "DECISIONS.md", append=f"D-4 {stamp} nix-4 B hold | by: steward default | post: - | mail: -\n")
    got = run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    assert (got["state"], sends(ctx.calls)) == (("sent", ["nix-4 A"]) if sent else ("refused", []))

def test_a_sent_answer_stays_sending_for_the_settle_with_its_send_kept_on_its_row(tmp_path):
    ctx = fleet(tmp_path)
    answer = in_flight(ctx, choice="B", condition="only if CI passes")
    got = run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    item = get_item(ctx.db, STQ)
    assert sends(ctx.calls) == ["nix-4 B only if CI passes"]
    assert got == {"state": "sent", "code": None, "text": "Sent · the steward applies it at its next turn",
                   "at": ts(CTX_NOW)}
    assert (item["state"], item["stream"], item["reason"], item["answer"]["receipt"]) == ("sending", None, None, got)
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
    (RunResult(2, None, 80, "0" * 64, False), ("refused", "not_sent", "Not sent"), "refused"),
])
def test_a_send_that_may_have_landed_is_uncertain_and_one_refused_before_typing_is_not_sent(tmp_path, sent, receipt,
                                                                                            state):
    ctx = fleet(tmp_path, sent=sent)
    answer = in_flight(ctx)
    got = run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    item = get_item(ctx.db, STQ)
    assert (got["state"], got["code"], got["text"]) == receipt and len(sends(ctx.calls)) == 1
    assert (item["state"], item["stream"], item["answer"]["receipt"], answers_row(ctx)[:2]) == (
        state, "rest", got, (receipt[0], got))
    assert "sent_at" not in answers_row(ctx)[2]

def test_with_no_copy_approved_or_no_session_for_the_steward_nothing_is_typed(tmp_path):
    ctx = fleet(tmp_path)
    answer = in_flight(ctx)
    with txn(ctx.db):
        ctx.db.execute("DELETE FROM meta WHERE key = ?", (COPY_KEY,))
    got = run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    assert (got["state"], got["code"], got["text"]) == (
        "refused", "router_drift", "Answers paused on conductor until you approve the refresh")
    ctx = fleet(tmp_path / "unnamed")
    answer = in_flight(ctx)
    ctx.catalog = None  # the catalog names no conductor session for the steward
    got = run(send_steward_answer(ctx, get_item(ctx.db, STQ), answer))
    assert (got["state"], got["code"], ctx.calls) == ("refused", "not_sent", [])
    assert get_item(ctx.db, STQ)["state"] == "refused"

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
    state, fields = settle(stq(), ANSWER, files(tmp_path / "a"), reply, SENT_AT + 60)
    assert (state, fields["state"], fields["reason"]["text"], fields["answer"]["receipt"]["text"]) == (
        "applied", "answered", "Answered A · 60 s", "✓ Applied")
    assert settle(stq(), ANSWER, files(tmp_path / "b"), "applied nix-4 B at 22:42Z", SENT_AT + 60) is None
    assert settle(stq(), ANSWER, files(tmp_path / "c"), "applied nix-40 A at 22:42Z", SENT_AT + 60) is None
    given = {**ANSWER, "given_at": ts(SENT_AT - 4)}  # counted from the tap, when the answer names it
    assert settle(stq(), given, files(tmp_path / "d"), reply, SENT_AT + 60)[1]["reason"]["text"] == "Answered A · 64 s"

def test_an_applied_reply_takes_the_decision_of_johns_line_for_its_letter(tmp_path):
    line = f"D-4 20261107T224200Z nix-4 A pin | by: {JOHN} | post: - | mail: -\n"
    state, fields = settle(stq(), ANSWER, files(tmp_path, line), "applied nix-4 A at 22:42Z", SENT_AT + 60)
    assert (state, fields["answer"]["decision"], fields["answer"]["receipt"]["state"]) == ("applied", "D-4", "applied")

@pytest.mark.parametrize("label", [JOHN, "John, in my session (pane or Discord, not distinguishable)"])
def test_johns_line_for_the_letter_sent_is_applied_and_another_letter_is_rule_4s(tmp_path, label):
    line = f"D-4 20261107T224500Z nix-4 A pin | by: {label} | post: - | mail: -\n"
    assert settle(stq(), ANSWER, files(tmp_path / "a", line), None, SENT_AT + 300)[0] == "applied"
    other = line.replace("nix-4 A pin", "nix-4 B follow unstable")
    status = STATUS_AFTER.replace("222500Z", "224600Z")
    assert settle(stq(), ANSWER, files(tmp_path / "b", other, status=status), None, SENT_AT + 300) is None

@pytest.mark.parametrize("stamp,notice", [("20261107T224500Z", [("not-applied", {"q_id": "nix-4", "key": "A"})]),
                                          ("20261107T224000Z", [])])
def test_a_default_is_not_applied_and_raises_the_notice_only_when_stamped_after_the_send(tmp_path, stamp, notice):
    raised = []
    line = f"D-4 {stamp} nix-4 B hold | by: steward default | post: - | mail: -\n"
    state, fields = settle(stq(), ANSWER, files(tmp_path, line), "closed nix-4 D-4, nothing applied", SENT_AT + 300,
                           raise_notice=lambda check, **args: raised.append((check, args)))
    hhmm = stamp[9:11] + ":" + stamp[11:13]
    assert (state, fields["state"], fields["stream"], fields["answer"]["decision"]) == (
        "not_applied", "not_applied", "rest", "D-4")
    assert fields["answer"]["receipt"]["text"] == f"Default applied {hhmm}Z: hold; your A was not applied"
    assert fields["reason"]["text"] == f"Default applied {hhmm}Z: hold; your A was not applied"
    assert raised == notice

def test_a_positron_items_not_applied_receipt_quotes_no_default(tmp_path):
    late = "D-4 20261107T224500Z nix-4 B hold\x1b[31m | by: steward default | post: - | mail: -\n"
    item = {**stq(), "positron": True}
    state, fields = settle(item, ANSWER, files(tmp_path / "a", late), None, SENT_AT + 300)
    assert (fields["answer"]["receipt"]["text"], fields["reason"]["text"]) == (
        "Default applied 22:45Z; your A was not applied", "Default applied 22:45Z; your A was not applied")
    state, fields = settle(stq(), ANSWER, files(tmp_path / "b", late), None, SENT_AT + 300)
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
    state, fields = settle(stq(), ANSWER, files(tmp_path, line + "\n"), None, SENT_AT + 300)
    assert (state, fields["state"], fields["stream"], fields["reason"]["code"], fields["reason"]["text"]) == (
        "refused", "resolved_elsewhere", None, code, text)
    assert (fields["answer"]["receipt"]["code"], fields["answer"]["receipt"]["text"], fields["answer"]["decision"]) == (
        "closed", "Already decided: D-4", "D-4")

def test_s2s_line_with_no_line_of_its_own_in_view_refuses_the_answer_closed(tmp_path):
    state, fields = settle(stq(), ANSWER, files(tmp_path), "closed nix-4 D-9, nothing applied", SENT_AT + 60)
    assert (state, fields["state"], fields["reason"]["code"], fields["answer"]["receipt"]["text"]) == (
        "refused", "resolved_elsewhere", "resolved_in_session", "Already decided: D-9")
    assert settle(stq(), ANSWER, files(tmp_path / "other"), "closed nix-5 D-9, nothing applied", SENT_AT + 60) is None

def test_a_line_counts_for_the_settle_only_from_the_questions_own_since(tmp_path):
    # A default for an earlier topic's nix-4, stamped before the row's 22:10Z, settles nothing (the ruling, (b)).
    early = "D-4 20261107T220500Z nix-4 A hold | by: steward default | post: - | mail: -\n"
    assert settle({**stq(), "since": "2026-11-07T22:12:00.000Z"}, ANSWER, files(tmp_path, early), None,
                  SENT_AT + 60) is None

@pytest.mark.parametrize("now,status,deadline,settled", [
    (SENT_AT + 899, None, "2026-11-08T17:00:00.000Z", False),  # the STATUS stamp before the send, its tick not passed
    (SENT_AT + 900, None, "2026-11-08T17:00:00.000Z", True),  # one tick of 15 minutes after the send
    (SENT_AT + 60, "20261107T224140Z tick=15 open=2 active=1 waiting-john=1 last-post=- doorbell=ok", None, False),
    (SENT_AT + 60, "20261107T224141Z tick=15 open=2 active=1 waiting-john=1 last-post=- doorbell=ok", None, True),
    (SENT_AT + 60, None, ts(SENT_AT + 60), True),  # the default's deadline
    (SENT_AT + 59, None, ts(SENT_AT + 60), False),
    (SENT_AT + 4000, "not a status", None, False),  # a STATUS that cannot be read gives no stamp and no tick
])
def test_no_decision_by_the_first_of_the_three_times_is_uncertain(tmp_path, now, status, deadline, settled):
    folder = files(tmp_path)
    if status is not None:
        folder = dataclasses.replace(folder, status=parse_status(status))
    got = settle({**stq(), "deadline": deadline}, ANSWER, folder, None, now)
    assert (got is not None) == settled
    if settled:
        state, fields = got
        assert (state, fields["state"], fields["stream"], fields["reason"]["text"], fields["answer"]["decision"]) == (
            "uncertain", "uncertain", "rest", "Uncertain: check the session", None)

def test_a_question_whose_row_went_waits_for_its_line_or_its_clock_and_keeps_its_own_answer(tmp_path):
    ctx = fleet(tmp_path)
    in_flight(ctx)
    item = get_item(ctx.db, STQ)
    gone = files(tmp_path / "gone")
    gone = dataclasses.replace(gone, ledger=dataclasses.replace(
        gone.ledger, questions=tuple(q for q in gone.ledger.questions if q.q != "nix-4")))
    answer = {**item["answer"], "sent_at": SENT_AT}
    assert settle(item, answer, gone, None, SENT_AT + 60) is None
    stamped = dataclasses.replace(gone, status=parse_status(STATUS_AFTER.replace("222500Z", "224500Z")))
    state, fields = settle(item, answer, stamped, None, SENT_AT + 300)
    assert state == "uncertain" and fields["answer"] == {**item["answer"], "receipt": fields["answer"]["receipt"]}

# The engine's settle, at each tick (§12.4 B step 4), beside withdrawal's rule 4.

def sent(tmp_path, **kw):
    """A context whose answer A to nix-4 was typed at SENT_AT, after the fixture's STATUS stamp (22:40Z), and whose
    item is `sending`, as the steward executor leaves it; the fixture's ledger asks nix-4 of John."""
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
    assert (tick(ctx, engine, SENT_AT + 5)["state"], heard) == ("sending", [])  # no reply yet, no time passed
    item = tick(ctx, engine, SENT_AT + 10, reply="Recorded.\napplied nix-4 A at 22:41Z")
    applied = {"state": "applied", "code": None, "text": "✓ Applied", "at": ts(SENT_AT + 10)}
    assert (item["state"], item["stream"], item["answer"]["receipt"], item["answer"]["decision"]) == (
        "answered", None, applied, None)
    assert item["reason"]["text"] == f"Answered A · {round(SENT_AT + 10 - (CTX_NOW - 5))} s"  # from the tap
    assert answers_row(ctx)[:2] == ("applied", applied) and heard == [(STQ, None)]
    assert tick(ctx, engine, SENT_AT + 15)["rev"] == item["rev"] and len(heard) == 1  # settled once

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
        "not_applied", "D-4", [("not-applied", {"q_id": "nix-4", "key": "A"})], [(STQ, None)])
    assert tick(ctx, engine, SENT_AT + 305)["state"] == "not_applied" and len(raised) == 1  # rule 4 leaves it

def test_johns_line_for_another_letter_closes_a_sent_answers_question_by_rule_4_alone(tmp_path):
    ctx = sent(tmp_path)
    engine, heard = engine_for(ctx)
    steward_file(ctx, "DECISIONS.md", append=f"D-4 20261107T224200Z nix-4 B pin | by: {JOHN} | post: - | mail: -\n")
    item = tick(ctx, engine, SENT_AT + 300, reply="closed nix-4 D-4, nothing applied")
    closed = {"state": "refused", "code": "closed", "text": "Already decided: D-4", "at": ts(SENT_AT + 300)}
    assert (item["state"], item["reason"]["text"], item["answer"]["receipt"], answers_row(ctx)[:2]) == (
        "resolved_elsewhere", "Answered in the pane: B", closed, ("refused", closed))
    assert [winner["by"] for _, winner in heard] == ["pane"]  # rule 4's, told once

@pytest.mark.parametrize("status,receipt", [
    ("20261107T224500Z tick=15 open=0 active=0 waiting-john=0 last-post=- doorbell=ok\n",
     {"state": "uncertain", "code": None, "text": "Uncertain: check the session"}),  # the settle first, then rule 4
    (None, {"state": "refused", "code": "item_changed", "text": "Not sent: item changed"}),  # rule 4 alone (30c)
])
def test_a_closed_topic_and_the_settle_settle_a_sent_answer_once(tmp_path, status, receipt):
    ctx = sent(tmp_path)
    engine, heard = engine_for(ctx)
    steward_file(ctx, "steward-state.json", '{"text_version": 1, "closed": "20261107T224400Z"}')
    if status is not None:
        steward_file(ctx, "STATUS", status)
    item = tick(ctx, engine, SENT_AT + 300)
    receipt = {**receipt, "at": ts(SENT_AT + 300)}
    assert (item["state"], item["reason"]["code"], item["answer"]["receipt"], answers_row(ctx)[:2]) == (
        "resolved_elsewhere", "question_gone", receipt, (receipt["state"], receipt))
    assert heard == [(STQ, None)]

def test_a_question_whose_row_goes_while_its_answer_is_sent_waits_for_its_clock_and_then_goes(tmp_path):
    ctx = sent(tmp_path)
    engine, heard = engine_for(ctx)
    without_row(ctx)
    assert tick(ctx, engine, SENT_AT + 60)["state"] == "sending"  # rule 4 leaves it, and the settle waits
    steward_file(ctx, "STATUS", "20261107T224500Z tick=15 open=0 active=0 waiting-john=0 last-post=- doorbell=ok\n")
    item = tick(ctx, engine, SENT_AT + 300)
    assert (item["state"], item["reason"]["code"], item["answer"]["receipt"]["state"], answers_row(ctx)[0]) == (
        "resolved_elsewhere", "question_gone", "uncertain", "uncertain")

def test_the_settle_leaves_an_answer_still_being_sent_and_a_steward_the_snapshot_lacks(tmp_path):
    ctx = fleet(tmp_path)
    ctx.clock.t = SENT_AT
    in_flight(ctx)  # its executor still awaits the send: its row of answers reads `sending`
    assert sent_answer(ctx.db, get_item(ctx.db, STQ)) is None
    engine, heard = engine_for(ctx)
    steward_file(ctx, "STATUS", "20261107T235900Z tick=15 open=0 active=0 waiting-john=0 last-post=- doorbell=ok\n")
    assert (tick(ctx, engine, SENT_AT + 3600)["state"], heard) == ("sending", [])
    ctx = sent(tmp_path / "unread")
    engine, heard = engine_for(ctx)
    steward_file(ctx, "STATUS", "20261107T235900Z tick=15 open=0 active=0 waiting-john=0 last-post=- doorbell=ok\n")
    ctx.run = answering(ctx.calls)
    engine.sources = FakeSources(now=SENT_AT + 3600, stewards={}, sessions=SESSIONS)
    run(engine.tick())
    assert (get_item(ctx.db, STQ)["state"], heard) == ("sending", [])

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
    assert sends(ctx.calls) == ["nix-4 A"] and get_item(ctx.db, STQ)["state"] == "sending"
    assert (record["state"], record["keyid"]) == ("sent", f"{d}.sig")  # the answer call's own signature
    engine, _ = engine_for(ctx)
    assert tick(ctx, engine, CTX_NOW + 10, reply="applied nix-4 A at 22:20Z")["state"] == "answered"
    status, replay = run(answer())
    assert (status, replay["replayed"], replay["receipt"]["text"]) == (202, True, "✓ Applied")
