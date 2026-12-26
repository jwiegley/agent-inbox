# gateway/tests/test_engine_withdraw.py
import dataclasses, json
from pathlib import Path
from agent_inbox.engine import Engine
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.readers.scanstate import parse_pass, StateView
from agent_inbox.readers.catalog import HostState, parse_session
from agent_inbox.readers.stewards import parse_decisions
from agent_inbox.store import get_item, meta_get, put_item
from tests.fakes import FakeSources
from tests.helpers import run, router_row, make_ctx
from tests.helpers import scripted_polls  # noqa: F401  (autouse: this file scripts what a poll answers)

FIX = Path(__file__).parent / "fixtures"
T0 = 1794090010.0
RAW = json.loads((FIX / "state_pass.json").read_text())["last_full_monitor_pass"]
SESSIONS = {s.id: s for s in (parse_session(r, "hera", None) for r in json.loads((FIX / "catalog_list.json").read_text()))}
ROW = router_row()
TRANSCRIPT = json.loads((FIX / "transcript_menu.json").read_text())

def snap(rows, raw=RAW, hosts=None, changed=True, now=T0):
    return FakeSources(now=now, router_rows=None if rows is None else [RouterRow(**r) for r in rows], sessions=SESSIONS,
                       hosts=hosts or {"hera": HostState(True, 0.0, now)}, question=TRANSCRIPT,
                       state=StateView(2, parse_pass(raw, "America/Los_Angeles"), {}, {}), state_changed=changed)

def settle(tmp_path, *later):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, snap([ROW], changed=False))
    run(engine.tick())
    for s in later:
        engine.sources = s
        run(engine.tick())
    return ctx, engine

def test_discord_answer_withdraws(tmp_path):
    ctx, _ = settle(tmp_path, snap([{**ROW, "status": "recorded", "reply": "1435990000000000000"}], changed=False))
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["state"], item["stream"], item["reason"]["text"]) == ("answered_on_discord", None, "Answered on Discord")

def test_superseded_and_gone(tmp_path):
    newer = router_row(id="dddddddddddd", created=ROW["created"] + 60)
    ctx, _ = settle(tmp_path, snap([{**ROW, "status": "resolved_elsewhere"}, newer], changed=False))
    assert get_item(ctx.db, "qna:2b3b5c56de32")["reason"]["code"] == "superseded"
    assert get_item(ctx.db, "qna:dddddddddddd")["marks"]["reread_at"] is not None
    later = {**RAW, "timestamp": "2026-11-07T14:21:00", "completed_at": "2026-11-07T14:21:30",
             "questions": [q for q in RAW["questions"] if q["where"] != "local/ares-pipeline"]}
    ctx2, _ = settle(tmp_path / "b", snap([ROW], raw=later, now=T0 + 90))
    assert get_item(ctx2.db, "qna:2b3b5c56de32")["reason"]["code"] == "question_gone"

def test_unreachable_host_withdraws_nothing(tmp_path):
    remote = {**ROW, "location": "clio/huquq-dryrun", "identity": {**ROW["identity"], "host": "clio", "remote": "clio"}}
    later = {**RAW, "timestamp": "2026-11-07T14:21:00", "completed_at": "2026-11-07T14:21:30", "questions": []}
    hosts = {"hera": HostState(True, 0.0, T0), "clio": HostState(False, T0, None)}
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, snap([remote], hosts=hosts, changed=False))
    run(engine.tick())
    engine.sources = snap([remote], raw=later, hosts=hosts, now=T0 + 90)
    run(engine.tick())
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["state"], item["stream"]) == ("open", "blocking")

def test_missed_router_read_changes_nothing(tmp_path):
    ctx, _ = settle(tmp_path, snap(None, changed=False, now=T0 + 200))
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "open"

def test_a_missed_router_read_is_no_evidence_for_a_return_a_new_pass_or_the_first_starts_record(tmp_path):
    # M59 of the final review: the plan's test above meets its missed read with no rule that a missing row could move.
    # Here the missed read meets each that could: a marked-read card whose return has come, a new pass that read the
    # card's location cleanly and found no question there, and a first start that waits on the router's store, whose
    # record a read of no rows would write. Each is left as it was, and moves once the rows are read.
    card = "qna:2b3b5c56de32"
    ctx, engine, at = marked(tmp_path / "return")
    engine.sources = snap(None, changed=False, now=at)
    run(engine.tick())
    assert (get_item(ctx.db, card)["state"], due_returns(ctx.db, at)) == ("marked_read", [card])
    engine.sources = snap([ROW], changed=False, now=at + 5)
    run(engine.tick())
    assert (get_item(ctx.db, card)["state"], due_returns(ctx.db, at + 5)) == ("open", [])

    def gone(minute):  # a pass that lists no question at the card's location, local/ares-pipeline
        return {**RAW, "timestamp": f"2026-11-07T14:{minute}:00", "completed_at": f"2026-11-07T14:{minute}:30",
                "questions": [q for q in RAW["questions"] if q["where"] != "local/ares-pipeline"]}
    ctx, engine = settle(tmp_path / "pass")
    engine.sources = snap(None, raw=gone(21), now=T0 + 90)
    run(engine.tick())
    assert get_item(ctx.db, card)["state"] == "open"
    engine.sources = snap([ROW], raw=gone(22), now=T0 + 150)
    run(engine.tick())
    assert get_item(ctx.db, card)["reason"]["code"] == "question_gone"

    ctx = make_ctx(tmp_path / "first")
    engine = Engine(ctx, snap(None, changed=False, now=T0))
    run(engine.tick())
    assert (meta_get(ctx.db, "first_start_done"), meta_get(ctx.db, "first_start_rows")) == (None, None)
    engine.sources = snap([ROW], changed=False, now=T0 + 5)
    run(engine.tick())
    assert (meta_get(ctx.db, "first_start_done"), json.loads(meta_get(ctx.db, "first_start_rows"))["open"]) == (
        "1", [ROW["id"]])

def test_awaiting_confirmation_becomes_uncertain_after_two_minutes(tmp_path):
    waiting = {**ROW, "status": "awaiting_confirmation", "reply": "app:7c1e2b9a40d3:screen:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"}
    ctx, _ = settle(tmp_path, snap([waiting], changed=False, now=T0 + 10), snap([waiting], changed=False, now=T0 + 131))
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["state"], item["stream"], item["reason"]["text"]) == ("uncertain", "blocking", "Uncertain: check the session")

def test_steward_default_and_listeners(tmp_path):
    ctx = make_ctx(tmp_path)
    seen = []
    engine = Engine(ctx, snap([], changed=True))
    engine.listeners.append(lambda item_id, winner: seen.append((item_id, winner)))
    run(engine.tick())
    files = engine.sources.steward_files["nix-steward"]
    extra = parse_decisions("D-4 20261107T231000Z nix-4 A hold | by: steward default | post: - | mail: -\n")
    engine.sources = snap([], changed=False).with_stewards(
        {"nix-steward": dataclasses.replace(files, decisions=files.decisions + tuple(extra))})
    run(engine.tick())
    assert get_item(ctx.db, "stq:nix-steward:nix-4")["state"] == "defaulted" and seen[-1][0] == "stq:nix-steward:nix-4"

def test_submitting_counts_from_first_sight_not_created(tmp_path):
    card = {**ROW, "created": T0 - 600}
    seen = {**card, "status": "submitting", "reply": "app:7c1e2b9a40d3:screen:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"}
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, snap([card], changed=False))
    run(engine.tick())
    engine.sources = snap([seen], changed=False, now=T0 + 10)      # seen submitting once
    run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "open"

def test_unreadable_ledger_closes_no_steward_question(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, snap([], changed=True))
    run(engine.tick())
    files = engine.sources.steward_files["nix-steward"]
    engine.sources = FakeSources(now=T0 + 5, router_rows=[], sessions=SESSIONS,
                                 stewards={"nix-steward": dataclasses.replace(files, ledger=None)})
    run(engine.tick())
    assert get_item(ctx.db, "stq:nix-steward:nix-4")["state"] == "open"

def test_rereading_clears_on_a_clean_new_pass(tmp_path):
    ctx, engine = settle(tmp_path)
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    refused = {"state": "refused", "code": "session_changed", "text": "Changed at the terminal: re-reading", "at": "2026-11-07T22:20:15.000Z"}
    answer = {"answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "by": "app", "device_id": "7c1e2b9a40d3", "via": None,
              "path": "screen", "choice": "1", "condition": None, "text": None, "given_at": "2026-11-07T22:20:05.123Z",
              "hold_id": None, "due_at": None, "receipt": refused, "decision": None}
    put_item(ctx.db, {**item, "state": "refused", "answer": answer, "marks": {**item["marks"], "rereading": True}}, T0 + 5, ctx.tag_key)
    later = {**RAW, "timestamp": "2026-11-07T14:21:00", "completed_at": "2026-11-07T14:21:30"}   # the question still there
    engine.sources = snap([ROW], raw=later, now=T0 + 90)
    run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["marks"]["rereading"] is False


# What follows goes beyond the brief's nine: the rest of each rule, and the rulings carried to this task.

import pytest
from agent_inbox.clock import ts
from agent_inbox.lifecycle import close, mark_read
from agent_inbox.readers.discussions import Discussion, Turn
from agent_inbox.store import due_returns, events_after, open_items, set_return_at

TZ = "America/Los_Angeles"
APP = "app:7c1e2b9a40d3:screen:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
ARES = "0a1b2c3d-1794000000"
LATER = {"timestamp": "2026-11-07T14:21:00", "completed_at": "2026-11-07T14:21:30"}  # a pass begun after T0
STALL, ERROR, STALE = ("page:43d7c292c192d038f8dc63e7bc0d86d9", "page:78e37fae28ad5fe631e18a68288d7f83",
                       "page:f3a6b69950122a7b95b648ffb8ad7214")
JOHN = "John, in my session (pane, Discord or app, not distinguishable)"

def listening(engine):
    heard = []
    engine.listeners.append(lambda item_id, winner: heard.append((item_id, winner)))
    return heard

def sending(ctx, item_id, at, choice="1"):
    """The stored item in `sending`, with an answer of the app's given at `at`, as the executor leaves it."""
    item = get_item(ctx.db, item_id)
    receipt = {"state": "sending", "code": None, "text": f"Sending {choice}", "at": ts(at + 1)}
    answer = {"answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "by": "app", "device_id": "7c1e2b9a40d3",
              "via": None, "path": "screen", "choice": choice, "condition": None, "text": None, "given_at": ts(at),
              "hold_id": None, "due_at": None, "receipt": receipt, "decision": None}
    return put_item(ctx.db, {**item, "state": "sending", "stream": None, "answer": answer}, at + 1, ctx.tag_key)

# Rule 1: the router row left pending.

def test_the_listeners_hear_the_routers_winner_with_every_key(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, snap([ROW], changed=False))
    heard = listening(engine)
    run(engine.tick())
    engine.sources = snap([{**ROW, "status": "recorded", "reply": "1435990000000000000", "choice": 2}], changed=False,
                          now=T0 + 5)
    assert run(engine.tick()).closed == 1
    assert heard == [("qna:2b3b5c56de32", {"by": "discord", "device_id": None, "via": None, "choice": "2",
                                           "at": "2026-11-07T22:20:15.000Z"})]

def test_a_standing_policy_answer_closes_the_card_as_policy(tmp_path):
    policy = {**ROW, "status": "recorded", "reply": "policy:claude-command-approval:2b3b5c56de32", "choice": 1}
    ctx, _ = settle(tmp_path, snap([policy], changed=False))
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["state"], item["stream"], item["reason"]["text"]) == ("policy", None,
                                                                      "Approved by your standing policy")

def test_an_unconfirmed_app_answer_is_uncertain_at_once(tmp_path):
    ctx, _ = settle(tmp_path, snap([{**ROW, "status": "unconfirmed", "reply": APP}], changed=False, now=T0 + 5))
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["state"], item["stream"], item["reason"]["code"]) == ("uncertain", "blocking", "uncertain")

def test_a_recorded_app_answer_settles_the_item_answered(tmp_path):
    ctx, engine = settle(tmp_path)
    sending(ctx, "qna:2b3b5c56de32", T0 + 1)
    heard = listening(engine)
    engine.sources = snap([{**ROW, "status": "recorded", "reply": APP, "choice": 1}], changed=False, now=T0 + 9)
    run(engine.tick())
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["state"], item["stream"], item["reason"]["text"]) == ("answered", None, "Answered 1 · 8 s")
    assert heard == [("qna:2b3b5c56de32", {"by": "app", "device_id": "7c1e2b9a40d3", "via": None, "path": "screen",
                                           "answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "choice": "1",
                                           "at": "2026-11-07T22:20:19.000Z"})]

@pytest.mark.parametrize("reply,choice,state,text", [
    ("app:ha:iphone:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", 1, "answered", "Answered 1 from the iPhone"),
    ("bridge:someone", 2, "resolved_elsewhere", "Answered at the terminal: 2"),  # a winner the router does not name
    ("bridge:someone", None, "resolved_elsewhere", "Answered at the terminal"),
])
def test_a_recorded_row_names_its_winner_in_the_history(tmp_path, reply, choice, state, text):
    ctx, _ = settle(tmp_path, snap([{**ROW, "status": "recorded", "reply": reply, "choice": choice}], changed=False))
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["state"], item["reason"]["text"]) == (state, text)

def test_an_uncertain_card_settles_quietly_and_never_goes_back(tmp_path):
    waiting = {**ROW, "status": "awaiting_confirmation", "reply": APP}
    ctx, engine = settle(tmp_path, snap([waiting], changed=False, now=T0 + 10), snap([waiting], changed=False,
                                                                                      now=T0 + 131))
    run(Engine(ctx, snap([waiting], changed=False, now=T0 + 140)).tick())  # a restart sees the row for the first time
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "uncertain"
    heard = listening(engine)
    engine.sources = snap([{**ROW, "status": "recorded", "reply": APP, "choice": 1}], changed=False, now=T0 + 150)
    assert run(engine.tick()).closed == 0 and heard == []  # it left no open, held or sending
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "answered"

def test_submitting_is_uncertain_90_s_after_it_was_first_seen(tmp_path):
    claimed = {**ROW, "status": "submitting", "reply": APP}
    ctx, _ = settle(tmp_path, snap([claimed], changed=False, now=T0 + 10), snap([claimed], changed=False, now=T0 + 99))
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "open"
    ctx, _ = settle(tmp_path / "b", snap([claimed], changed=False, now=T0 + 10),
                    snap([claimed], changed=False, now=T0 + 100))
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "uncertain"

def test_submitting_counts_from_the_items_entry_into_sending_across_a_restart(tmp_path):
    card = {**ROW, "created": T0 - 600}
    claimed = {**card, "status": "submitting", "reply": APP}
    ctx = make_ctx(tmp_path)
    run(Engine(ctx, snap([card], changed=False)).tick())
    sending(ctx, "qna:2b3b5c56de32", T0 + 1)  # its latest event at T0 + 2
    run(Engine(ctx, snap([claimed], changed=False, now=T0 + 91)).tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "sending"
    run(Engine(ctx, snap([claimed], changed=False, now=T0 + 92)).tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "uncertain"

@pytest.mark.parametrize("row,sessions,hosts,code", [
    (ROW, {}, {"hera": HostState(True, 0.0, T0)}, "session_ended"),
    (ROW, {ARES: dataclasses.replace(SESSIONS[ARES], status="stopped")}, {"hera": HostState(True, 0.0, T0)},
     "session_ended"),
    (ROW, SESSIONS, {"hera": HostState(True, 0.0, T0)}, "question_gone"),
    (ROW, {}, {"hera": HostState(False, T0, T0 - 60)}, "question_gone"),  # a listing not got is no evidence
    ({**ROW, "location": "clio/huquq-dryrun"}, {},
     {"hera": HostState(True, 0.0, T0), "clio": HostState(False, T0, None)},
     "question_gone"),  # a remote that cannot be reached ends no session
])
def test_a_row_resolved_elsewhere_ends_its_session_only_on_a_listing_of_its_host(tmp_path, row, sessions, hosts, code):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, snap([row], changed=False))
    run(engine.tick())
    engine.sources = FakeSources(now=T0 + 5, router_rows=[RouterRow(**{**row, "status": "resolved_elsewhere"})],
                                 sessions=sessions, hosts=hosts, question=TRANSCRIPT)
    run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["reason"]["code"] == code

# Rule 2: superseded with continuity.

@pytest.mark.parametrize("after,continued", [(605, True), (606, False)])
def test_a_question_asked_again_keeps_its_place_only_within_ten_minutes(tmp_path, after, continued):
    gone = {**ROW, "status": "resolved_elsewhere"}
    again = router_row(id="dddddddddddd", created=T0 + after)
    ctx, _ = settle(tmp_path, snap([gone], changed=False, now=T0 + 5), snap([gone, again], changed=False, now=T0 + 800))
    first, item = get_item(ctx.db, "qna:2b3b5c56de32"), get_item(ctx.db, "qna:dddddddddddd")
    assert first["reason"]["at"] == ts(T0 + 5)
    if continued:
        assert (item["since"], item["marks"]["reread_at"]) == (first["since"], ts(T0 + 800))
    else:
        assert (item["since"], item["marks"]["reread_at"]) == (ts(T0 + after), None)

# Answered on Discord, and by one the router does not name.
@pytest.mark.parametrize("reply", ["1435990000000000000", "bridge:someone"])
def test_a_question_answered_and_asked_again_is_a_new_wait(tmp_path, reply):
    again = router_row(id="dddddddddddd", created=T0 + 60)
    answered = {**ROW, "status": "recorded", "reply": reply}
    ctx, _ = settle(tmp_path, snap([answered], changed=False, now=T0 + 5), snap([answered, again], changed=False,
                                                                                now=T0 + 70))
    item = get_item(ctx.db, "qna:dddddddddddd")
    assert (item["since"], item["marks"]["reread_at"]) == (ts(T0 + 60), None)

def test_a_new_question_with_another_ask_keeps_its_own_since(tmp_path):
    other = router_row(id="dddddddddddd", created=ROW["created"] + 60,
                       snapshot={**ROW["snapshot"], "question": "Which lanes should run first?",
                                 "fingerprint": "d" * 64})
    ctx, _ = settle(tmp_path, snap([{**ROW, "status": "resolved_elsewhere"}, other], changed=False))
    item = get_item(ctx.db, "qna:dddddddddddd")
    assert (item["since"], item["marks"]["reread_at"]) == (ts(ROW["created"] + 60), None)

# Rule 3: the question gone, in the gateway's own view.

# Amended for phase 2A's Task 6 (CC-9): the fixture's prose question at andoria-08/glm-5.2, whose session the scanner
# names, is now that session's chat, so the question pages of rule 3 and rule 8 are a permission dialog there, which
# the router did not verify: a `page:` item still.
DIALOG_RAW = {**RAW, "questions": [q if q["where"] != "andoria-08/glm-5.2" else
                                   {**q, "question": "Bash command\n\n  ls build\n\nDo you want to proceed?"}
                                   for q in RAW["questions"]]}

@pytest.mark.parametrize("timestamp,errors,state", [
    ("2026-11-07T14:21:00", [], "resolved_elsewhere"),
    ("2026-11-07T14:21:00", [{"where": "andoria-08/list", "error": "ssh: timed out"}], "open"),  # the host not clean
    ("2026-11-07T14:20:00", [], "open"),  # a pass begun before the page was first seen
])
def test_a_question_page_is_gone_only_from_a_clean_pass_begun_after_it(tmp_path, timestamp, errors, state):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, snap([], raw=DIALOG_RAW, changed=True))
    run(engine.tick())
    (page,) = [i for i in open_items(ctx.db) if i["native"]["location"] == "andoria-08/glm-5.2"]
    assert page["id"].startswith("page:")
    later = {**RAW, "timestamp": timestamp, "completed_at": "2026-11-07T14:21:30", "errors": RAW["errors"] + errors,
             "questions": [q for q in RAW["questions"] if q["where"] != "andoria-08/glm-5.2"]}
    engine.sources = snap([], raw=later, now=T0 + 90)
    run(engine.tick())
    assert get_item(ctx.db, page["id"])["state"] == state

def test_a_card_asked_again_is_gone_only_from_a_pass_begun_after_its_own_row(tmp_path):
    # The card keeps the place of the one it superseded (rule 2), so its `since` is older than its row: a pass begun
    # between the two could not have seen its question.
    again = router_row(id="dddddddddddd", created=T0 + 60)  # 22:21:10Z
    ctx, engine = settle(tmp_path, snap([{**ROW, "status": "resolved_elsewhere"}, again], changed=False, now=T0 + 70))
    assert get_item(ctx.db, "qna:dddddddddddd")["since"] == ts(ROW["created"])
    begun = {**RAW, **LATER, "questions": [q for q in RAW["questions"] if q["where"] != "local/ares-pipeline"]}
    engine.sources = snap([again], raw=begun, now=T0 + 90)  # begun 22:21:00Z
    run(engine.tick())
    assert get_item(ctx.db, "qna:dddddddddddd")["state"] == "open"

def test_rereading_waits_for_a_pass_begun_after_the_refusal(tmp_path):
    ctx, engine = settle(tmp_path)
    sent = sending(ctx, "qna:2b3b5c56de32", T0 + 1)
    refused = {"state": "refused", "code": "session_changed", "text": "Changed at the terminal: re-reading",
               "at": "2026-11-07T22:20:15.000Z"}
    put_item(ctx.db, {**sent, "state": "refused", "stream": "blocking", "marks": {**sent["marks"], "rereading": True},
                      "answer": {**sent["answer"], "receipt": refused}}, T0 + 5, ctx.tag_key)
    engine.sources = snap([ROW], raw={**RAW, "timestamp": "2026-11-07T14:20:12", "completed_at": "2026-11-07T14:20:40"},
                          now=T0 + 30)
    run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["marks"]["rereading"] is True
    gone = {**RAW, **LATER, "questions": [q for q in RAW["questions"] if q["where"] != "local/ares-pipeline"]}
    engine.sources = snap([ROW], raw=gone, now=T0 + 90)
    run(engine.tick())
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["state"], item["reason"]["code"]) == ("resolved_elsewhere", "question_gone")

# Rule 4: the stewards' evidence.

def steward_engine(tmp_path):
    """An engine that has registered nix-4 from its row and its page, its listeners heard, and the steward's files."""
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, snap([], changed=True))
    heard = listening(engine)
    run(engine.tick())
    return ctx, engine, heard, engine.sources.steward_files["nix-steward"]

def lines(files, *text):
    added = parse_decisions("".join(t + "\n" for t in text))
    return dataclasses.replace(files, decisions=files.decisions + tuple(added))

@pytest.mark.parametrize("decision,state,text,winner", [
    ("D-4 20261107T231000Z nix-4 A hold | by: steward default | post: - | mail: -", "defaulted",
     "Default applied: hold, 23:10Z", {"by": "steward-default", "device_id": None, "via": None, "choice": "A",
                                       "at": "2026-11-07T23:10:00.000Z", "default": "hold", "hhmm": "23:10"}),
    (f"D-4 20261107T231000Z nix-4 drop hold | by: {JOHN} | post: - | mail: -", "resolved_elsewhere",
     "Dropped: hold applies", {"by": "pane", "device_id": None, "via": None, "choice": "drop",
                               "at": "2026-11-07T23:10:00.000Z"}),
    ("D-4 20261107T231000Z nix-4 B follow unstable | by: John, in my session (pane or Discord) | post: - | mail: -",
     "resolved_elsewhere", "Answered at the terminal: B", {"by": "pane", "device_id": None, "via": None, "choice": "B",
                                                       "at": "2026-11-07T23:10:00.000Z"}),
    ("D-4 20261107T231000Z nix-4 A pin | by: nix-worker-1, asserted | post: - | mail: -", "resolved_elsewhere",
     "Resolved in the session", {"by": "worker", "device_id": None, "via": None, "choice": "A",
                                 "at": "2026-11-07T23:10:00.000Z"}),
])
def test_a_decisions_line_closes_its_question_with_its_winner(tmp_path, decision, state, text, winner):
    ctx, engine, heard, files = steward_engine(tmp_path)
    engine.sources = snap([], changed=False, now=T0 + 5).with_stewards({"nix-steward": lines(files, decision)})
    run(engine.tick())
    item = get_item(ctx.db, "stq:nix-steward:nix-4")
    assert (item["state"], item["stream"], item["reason"]["text"]) == (state, None, text)
    assert heard[-1] == ("stq:nix-steward:nix-4", winner)

def test_johns_line_for_another_letter_closes_a_question_in_sending_and_refuses_its_answer(tmp_path):
    ctx, engine, heard, files = steward_engine(tmp_path)
    sending(ctx, "stq:nix-steward:nix-4", T0 + 1, choice="A")
    other = f"D-4 20261107T231000Z nix-4 B follow unstable | by: {JOHN} | post: - | mail: -"
    engine.sources = snap([], changed=False, now=T0 + 5).with_stewards({"nix-steward": lines(files, other)})
    run(engine.tick())
    item = get_item(ctx.db, "stq:nix-steward:nix-4")
    assert (item["state"], item["reason"]["text"]) == ("resolved_elsewhere", "Answered at the terminal: B")
    assert item["answer"]["receipt"] == {"state": "refused", "code": "closed", "text": "Already decided: D-4",
                                         "at": ts(T0 + 5)}
    assert heard[-1][0] == "stq:nix-steward:nix-4"

def test_johns_line_for_the_letter_sent_is_left_to_the_settle(tmp_path):
    ctx, engine, heard, files = steward_engine(tmp_path)
    sent = sending(ctx, "stq:nix-steward:nix-4", T0 + 1, choice="A")
    same = f"D-4 20261107T231000Z nix-4 A pin | by: {JOHN} | post: - | mail: -"
    engine.sources = snap([], changed=False, now=T0 + 5).with_stewards({"nix-steward": lines(files, same)})
    run(engine.tick())
    assert get_item(ctx.db, "stq:nix-steward:nix-4")["rev"] == sent["rev"] and heard == []

@pytest.mark.parametrize("stamp,state", [("20261107T220000Z", "open"), ("20261107T221500Z", "defaulted")])
def test_a_line_counts_only_from_the_questions_own_since(tmp_path, stamp, state):
    # nix-4's row says since 22:10Z; the gateway first saw it at 22:20:10Z (the ruling carried to Task 26, (b)).
    ctx, engine, _, files = steward_engine(tmp_path)
    decision = f"D-4 {stamp} nix-4 A hold | by: steward default | post: - | mail: -"
    engine.sources = snap([], changed=False, now=T0 + 5).with_stewards({"nix-steward": lines(files, decision)})
    run(engine.tick())
    assert get_item(ctx.db, "stq:nix-steward:nix-4")["state"] == state

def without_nix4(files):
    return dataclasses.replace(files, ledger=dataclasses.replace(
        files.ledger, questions=tuple(q for q in files.ledger.questions if q.q != "nix-4")))

@pytest.mark.parametrize("stewards,state", [
    (lambda files: {"nix-steward": without_nix4(files)}, "resolved_elsewhere"),  # the row gone from a ledger read
    (lambda files: {"nix-steward": dataclasses.replace(files, ledger=None, state=dataclasses.replace(
        files.state, closed=True))}, "resolved_elsewhere"),  # the topic closed, the ledger unread
    (lambda files: {}, "open"),  # a steward missing from the snapshot is no evidence (the ruling, (a))
])
def test_a_steward_question_is_gone_with_its_row_or_its_topic(tmp_path, stewards, state):
    ctx, engine, _, files = steward_engine(tmp_path)
    engine.sources = snap([], changed=False, now=T0 + 5).with_stewards(stewards(files))
    run(engine.tick())
    item = get_item(ctx.db, "stq:nix-steward:nix-4")
    assert item["state"] == state
    if state != "open":
        assert item["reason"]["code"] == "question_gone"

def restarted(files, row_since, rung="john"):
    """The steward's files after its topic restarted at T0 + 30 (22:20:40Z), nix-4's row saying since `row_since`."""
    questions = tuple(dataclasses.replace(q, since=row_since, rung=rung) if q.q == "nix-4" else q
                      for q in files.ledger.questions)
    return dataclasses.replace(files, ledger=dataclasses.replace(files.ledger, questions=questions),
                               state=dataclasses.replace(files.state, topic_since=T0 + 30))

def holding(ctx, item_id, at, choice="A"):
    """The stored item in `held`, with an answer of the app's given at `at` and held 10 s, as the hold leaves it."""
    item = get_item(ctx.db, item_id)
    receipt = {"state": "held", "code": None, "text": f"Answered {choice} · nix-steward · Undo", "at": ts(at)}
    answer = {"answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "by": "app", "device_id": "7c1e2b9a40d3",
              "via": None, "path": "screen", "choice": choice, "condition": None, "text": None, "given_at": ts(at),
              "hold_id": "5d2c8e1f-6b10-4c1d-8b8e-0f8e5a529a77", "due_at": ts(at + 10), "receipt": receipt,
              "decision": None}
    return put_item(ctx.db, {**item, "state": "held", "stream": None, "answer": answer}, at, ctx.tag_key)

# A row's `HH:MMZ` names only its minute, so a q-id asked again in the minute the new topic began (22:20:40Z) has a row
# that says 22:20Z, before topic_since to the second, and is asked again all the same.
REASKED = ["22:20Z", "22:21Z"]

@pytest.mark.parametrize("row_since", REASKED)
@pytest.mark.parametrize("held", [False, True])
def test_a_reused_q_id_closes_the_old_topics_question_before_the_new_one_registers(tmp_path, row_since, held):
    # The new question takes neither the old one's place nor the answer held for it.
    ctx, engine, heard, files = steward_engine(tmp_path)
    if held:
        holding(ctx, "stq:nix-steward:nix-4", T0 + 1)
    engine.sources = snap([], changed=False, now=T0 + 120).with_stewards({"nix-steward": restarted(files, row_since)})
    run(engine.tick())
    item = get_item(ctx.db, "stq:nix-steward:nix-4")
    assert (item["state"], item["since"], item["reason"], item["answer"]) == ("open", ts(T0 + 120), None, None)
    states = [e["data"]["state"] for e in events_after(ctx.db, 0, 1000) if e["type"] == "item"
              and e["data"]["id"] == "stq:nix-steward:nix-4"]
    assert states[-2:] == ["resolved_elsewhere", "open"] and heard == [("stq:nix-steward:nix-4", None)]

@pytest.mark.parametrize("row_since", REASKED)
def test_a_reused_q_id_registers_afresh_over_the_old_topics_closed_question(tmp_path, row_since):
    # Merged into the old question's item, closed and kept for 30 days, the new question would never reach the stream,
    # and its default would apply at its deadline unseen.
    ctx, engine, heard, files = steward_engine(tmp_path)
    defaulted = "D-4 20261107T222015Z nix-4 A hold | by: steward default | post: - | mail: -"
    engine.sources = snap([], changed=False, now=T0 + 5).with_stewards({"nix-steward": lines(files, defaulted)})
    run(engine.tick())
    assert get_item(ctx.db, "stq:nix-steward:nix-4")["state"] == "defaulted" and len(heard) == 1
    engine.sources = snap([], changed=False, now=T0 + 60).with_stewards({"nix-steward": restarted(files, row_since)})
    run(engine.tick())
    item = get_item(ctx.db, "stq:nix-steward:nix-4")
    assert (item["state"], item["stream"], item["since"], item["reason"]) == ("open", "blocking", ts(T0 + 60), None)
    assert len(heard) == 1  # the old question had closed already: no one is told of it again

@pytest.mark.parametrize("row_since", REASKED)
def test_a_reused_q_id_closes_the_old_question_before_the_new_one_reaches_john(tmp_path, row_since):
    # Else an answer to the old question would be typed as `nix-4 A`, and the steward would apply it to the new one.
    ctx, engine, heard, files = steward_engine(tmp_path)
    unpaged = {**RAW, "questions": [q for q in RAW["questions"] if q["where"] != "local/conductor-nix-steward"]}
    engine.sources = snap([], raw=unpaged, changed=False, now=T0 + 120).with_stewards(
        {"nix-steward": restarted(files, row_since, rung="routed")})
    run(engine.tick())
    item = get_item(ctx.db, "stq:nix-steward:nix-4")
    assert (item["state"], item["reason"]["code"], heard) == ("resolved_elsewhere", "question_gone",
                                                              [("stq:nix-steward:nix-4", None)])

@pytest.mark.parametrize("row_since", ["22:10Z", "22:19Z"])  # asked before the minute topic_since was written in
def test_a_topic_since_written_after_the_question_was_asked_closes_nothing(tmp_path, row_since):
    ctx, engine, heard, files = steward_engine(tmp_path)
    engine.sources = snap([], changed=False, now=T0 + 120).with_stewards({"nix-steward": restarted(files, row_since)})
    run(engine.tick())
    item = get_item(ctx.db, "stq:nix-steward:nix-4")
    assert (item["state"], item["since"], heard) == ("open", ts(T0), [])

# Rule 5: chats.

DISCUSSION = Discussion(id="9a8b7c6d5e4f3a2b1c0d9e8f", location="local/ingest-worker-3",
                        identity={"session": "c3d4e5f6-1794010000"}, context="Which constraints matter to you?",
                        state="active", thread=None, created=T0 - 3600, request="native:r1")
CHAT = "chat:c3d4e5f6-1794010000"

def turn(event, at, request):
    # Its reply asks, so that the chat stays in the stream: one that only reports leaves it (C1.8's rule 11).
    return Turn(event=event, discussion=DISCUSSION.id, body="Append speed.", state="done", created=at - 10,
                result="Done. Who owns it now?", wait=None, wait_at=None, sent_at=at, hold=None, request=request)

def chat_sources(now, turns, observed=None):
    # A session at rest under `observed`: a read that is `pending` with no call pending is one at work again, which
    # C1.8's rule 10 takes for the session moving on (tests/test_currency.py).
    read = {"outcome": "completed", "state": {"observed_request_id": observed}, "pending_questions": []}
    return FakeSources(now=now, router_rows=[], stewards={}, discussions=([DISCUSSION], turns),
                       question=None if observed is None else read)

def test_a_request_the_gateway_did_not_send_closes_the_chat_a_minute_at_a_time(tmp_path):
    # Amended for the coordinator's ruling on Task 26 (in 30c): the chat is read at its own second of the minute, the
    # first time too, so not at its first sight but at T0 + 10 (`slot_after`), and then a minute on.
    ctx = make_ctx(tmp_path)
    turns = [turn("1435990000000000000", T0 - 3000, "native:r2")]
    first = slot_after(CHAT, T0)
    engine, reads = Engine(ctx, chat_sources(T0, turns)), []
    for now, observed, state in ((T0, "native:r9", "open"),  # its first sight
                                 (first, "native:r2", "open"),  # the request its own turn made
                                 (first + 30, "native:r9", "open"), (first + 60, "native:r9", "resolved_elsewhere")):
        engine.sources = chat_sources(now, turns, observed)
        run(engine.tick())
        reads.append(len([call for call in engine.sources.calls if call[0] == "question"]))
        assert get_item(ctx.db, CHAT)["state"] == state
    chat = get_item(ctx.db, CHAT)
    assert (chat["state"], chat["stream"], chat["reason"]["text"]) == ("resolved_elsewhere", None,
                                                                       "Answered at the terminal")
    assert reads == [0, 1, 0, 1]

def test_a_chat_whose_turn_has_no_request_on_record_is_never_read(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, chat_sources(T0, [turn("1435990000000000000", T0 - 3000, None)], "native:r9"))
    run(engine.tick())
    assert get_item(ctx.db, CHAT)["state"] == "open"
    assert not [call for call in engine.sources.calls if call[0] == "question"]

@pytest.mark.parametrize("state,code", [("done_for_now", "done_for_now"), ("resolved_elsewhere", "answered_in_pane")])
def test_a_new_agent_message_brings_the_chat_back(tmp_path, state, code):
    ctx = make_ctx(tmp_path)
    one, two = turn("1435990000000000000", T0 - 3000, None), turn("1435990000000000001", T0, None)
    engine = Engine(ctx, chat_sources(T0, [one]))
    run(engine.tick())
    chat = close(get_item(ctx.db, CHAT), state, code, T0 + 1, TZ)
    put_item(ctx.db, {**chat, "chat": {**chat["chat"], "parked": True}}, T0 + 1, ctx.tag_key)
    engine.sources = chat_sources(T0 + 5, [one])
    run(engine.tick())
    run(Engine(ctx, chat_sources(T0 + 6, [one])).tick())  # a restart shapes the chat again from what is stored
    assert get_item(ctx.db, CHAT)["state"] == state  # nothing new
    engine.sources = chat_sources(T0 + 10, [one, two])
    run(engine.tick())
    chat = get_item(ctx.db, CHAT)
    assert (chat["state"], chat["stream"], chat["reason"], chat["chat"]["parked"]) == ("open", "rest", None, False)

# Rule 6: notices clear.

def notices(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, snap([], changed=True))
    run(engine.tick())
    return ctx, engine

def test_a_stall_is_never_an_item_and_asks_for_nothing(tmp_path):
    # John's ruling of 2026-12-01 (J92): "Do not ever report a notice to me that just says 'No meaningful pane
    # progress for the policy threshold.'" The scanner's pass lists the stall; the gateway makes nothing of it.
    assert any(page.kind == "stall" and page.item_id == STALL for page in parse_pass(RAW, TZ).pages)
    ctx, engine = notices(tmp_path)
    assert get_item(ctx.db, STALL) is None
    assert STALL not in [event["data"]["id"] for event in events_after(ctx.db, 0, 500) if event["type"] == "item"]
    assert get_item(ctx.db, ERROR)["state"] == "open"                # every other page as before
    for dt in (5, 65):
        engine.sources = snap([], raw={**RAW, **LATER}, changed=True, now=T0 + dt)
        run(engine.tick())
    assert get_item(ctx.db, STALL) is None


def test_a_stall_page_that_stood_before_the_rule_is_closed_and_never_comes_back(tmp_path):
    from tests.helpers import session_item
    ctx = make_ctx(tmp_path)
    session_item(ctx, STALL, "notice", "page", "0a1b2c3d-1794000000", ts(T0 - 3600), stream="rest", native_kind="stall")
    engine = Engine(ctx, snap([], changed=True))
    run(engine.tick())                                               # the first tick under the rule
    page = get_item(ctx.db, STALL)
    assert (page["state"], page["stream"], page["reason"]["code"]) == ("cleared", None, "expired")
    engine.sources = snap([], raw={**RAW, **LATER}, changed=True, now=T0 + 65)
    run(engine.tick())                                               # a later pass that lists the stall still
    assert get_item(ctx.db, STALL)["stream"] is None and get_item(ctx.db, STALL)["rev"] == page["rev"]

@pytest.mark.parametrize("errors,state", [([], "cleared"), ([{"where": "clio/list", "error": "refused"}], "open")])
def test_an_error_page_clears_on_a_pass_whose_host_is_clean(tmp_path, errors, state):
    ctx, engine = notices(tmp_path)
    engine.sources = snap([], raw={**RAW, **LATER, "errors": errors}, now=T0 + 90)
    run(engine.tick())
    page = get_item(ctx.db, ERROR)
    assert page["state"] == state
    if state == "cleared":
        assert page["reason"]["text"] == "Running again 14:21"

@pytest.mark.parametrize("errors,state", [([], "cleared"), ([{"where": "steward_status", "error": "boom"}], "open"),
                                          ([{"where": "steward/conductor-nix-steward", "error": "EIO"}], "open")])
def test_a_stale_steward_page_clears_only_on_a_clean_pass_that_no_longer_lists_it(tmp_path, errors, state):
    ctx, engine = notices(tmp_path)
    engine.sources = snap([], raw={**RAW, **LATER, "steward_alerts": [], "errors": RAW["errors"] + errors}, now=T0 + 90)
    run(engine.tick())
    page = get_item(ctx.db, STALE)
    assert page["state"] == state
    if state == "cleared":
        assert page["reason"]["text"] == "STATUS fresh again 14:21"

def menu_sources(now, substate="interactive-menu", rows=(), hosts=None):
    session = dataclasses.replace(SESSIONS[ARES], substate=substate)
    return FakeSources(now=now, router_rows=[RouterRow(**r) for r in rows], stewards={}, question=TRANSCRIPT,
                       sessions={ARES: session}, hosts=hosts or {"hera": HostState(True, 0.0, now)})

@pytest.mark.parametrize("later,state", [
    (menu_sources(T0 + 185, substate="idle-at-empty-prompt"), "resolved_elsewhere"),
    (menu_sources(T0 + 185, rows=[ROW]), "resolved_elsewhere"),  # an item registered for its session
    (menu_sources(T0 + 185, substate="idle-at-empty-prompt", hosts={"hera": HostState(False, T0, T0)}), "open"),
])
def test_a_missed_menu_leaves_when_its_session_leaves_the_menu_or_gains_an_item(tmp_path, later, state):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, menu_sources(T0))
    for now in (T0, T0 + 180):
        engine.sources = menu_sources(now)
        run(engine.tick())
    assert get_item(ctx.db, f"menu:{ARES}")["state"] == "open"
    engine.sources = later
    run(engine.tick())
    menu = get_item(ctx.db, f"menu:{ARES}")
    assert menu["state"] == state
    if state != "open":
        assert menu["reason"]["text"] == "Question gone"

# Rule 8: Mark read's return.

def marked(tmp_path, *, noise=False):
    """A card marked read at T0 + 5, its return kept as the answer call keeps it, and when it is due."""
    ctx, engine = settle(tmp_path)
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    read, at = mark_read(item, T0 + 5, TZ, noise=noise)
    put_item(ctx.db, read, T0 + 5, ctx.tag_key)
    at = T0 + 5 + 4 * 3600 if at is None else at  # Not a question schedules none: one is forced, to be refused
    set_return_at(ctx.db, item["id"], at)
    return ctx, engine, at

def test_a_marked_read_question_comes_back_once_while_its_card_is_open(tmp_path):
    ctx, engine, at = marked(tmp_path)
    for now, state in ((at - 1, "marked_read"), (at, "open")):
        engine.sources = snap([ROW], changed=False, now=now)
        run(engine.tick())
        assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == state
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["marks"]["returned"], item["stream"], due_returns(ctx.db, at + 1)) == (True, "blocking", [])
    assert mark_read(item, at + 5, TZ, noise=False)[1] is None  # read again, it never comes back

def test_a_question_marked_read_is_back_30_minutes_on_once_while_its_card_is_open(tmp_path):
    # J241 (CC-205; John, 2026-12-17): "A question you marked read returns to the Inbox when its session is still
    # waiting on it 30 minutes later, once". The return is the one Mark read gives, kept as the write keeps it.
    card = "qna:2b3b5c56de32"
    ctx, engine, at = marked(tmp_path)
    assert (get_item(ctx.db, card)["kind"], at) == ("poll", T0 + 5 + 1800)
    for now, state in ((T0 + 5 + 1799, "marked_read"), (T0 + 5 + 1800, "open")):
        engine.sources = snap([ROW], changed=False, now=now)
        run(engine.tick())
        assert get_item(ctx.db, card)["state"] == state, now - T0
    item = get_item(ctx.db, card)
    assert (item["marks"]["returned"], item["stream"], item["reason"]) == (True, "blocking", None)
    assert due_returns(ctx.db, T0 + 5 + 14400) == []                         # the return is spent
    # once: marked read again, as the write does it, it has no return, at 30 minutes or at 4 hours
    read, again = mark_read(item, at + 5, TZ, noise=False)
    put_item(ctx.db, read, at + 5, ctx.tag_key); set_return_at(ctx.db, card, again)
    assert again is None
    for now in (at + 5 + 1800, at + 5 + 14400):
        engine.sources = snap([ROW], changed=False, now=now)
        run(engine.tick())
        item = get_item(ctx.db, card)
        assert (item["state"], item["stream"], item["marks"]["returned"]) == ("marked_read", None, True), now - at

def test_a_question_marked_read_is_not_back_30_minutes_on_when_its_card_has_closed(tmp_path):
    # J241's "when its session is still waiting on it": rule 8's own condition, at the new time. The card's row is
    # recorded, so its source holds the question no longer: nothing comes back, then or 4 hours on, and the return is
    # spent.
    card = "qna:2b3b5c56de32"
    ctx, engine, at = marked(tmp_path)
    assert at == T0 + 5 + 1800
    engine.sources = snap([{**ROW, "status": "recorded", "reply": "1435990000000000000"}], changed=False, now=at)
    run(engine.tick())
    item = get_item(ctx.db, card)
    assert (item["state"], item["stream"], item["marks"]["returned"]) == ("marked_read", None, False)
    assert due_returns(ctx.db, T0 + 5 + 14400) == []
    engine.sources = snap([ROW], changed=False, now=T0 + 5 + 14400)          # nor by a later read that lists the row
    run(engine.tick())
    assert get_item(ctx.db, card)["state"] == "marked_read"

@pytest.mark.parametrize("rows,noise", [([{**ROW, "status": "recorded", "reply": "1435990000000000000"}], False),
                                        ([ROW], True)])
def test_no_return_when_its_card_closed_or_it_was_noise(tmp_path, rows, noise):
    ctx, engine, at = marked(tmp_path, noise=noise)
    engine.sources = snap(rows, changed=False, now=at)
    run(engine.tick())
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["state"], due_returns(ctx.db, at + 1)) == ("marked_read", [])

def test_a_stall_page_that_was_marked_read_never_comes_back_though_the_pass_lists_its_stall(tmp_path):
    # J92: a stall's page of a store written before the rule, marked read with a return kept. The pass lists the
    # stall still, which brought such a page back once; now nothing of a stall is shown again, and an error's page
    # in the same place comes back as before.
    ctx = make_ctx(tmp_path)
    for item_id in (STALL, ERROR):
        read, _ = mark_read(fixture_page(item_id), T0 + 5, TZ, noise=False)
        put_item(ctx.db, read, T0 + 5, ctx.tag_key)
        set_return_at(ctx.db, item_id, T0 + 60)
    assert get_item(ctx.db, STALL)["native"]["kind"] == "stall"
    engine = Engine(ctx, snap([], changed=True, now=T0 + 61))
    run(engine.tick())
    assert (get_item(ctx.db, ERROR)["state"], get_item(ctx.db, ERROR)["stream"]) == ("open", "rest")
    assert (get_item(ctx.db, STALL)["state"], get_item(ctx.db, STALL)["stream"]) == ("marked_read", None)
    assert due_returns(ctx.db, T0 + 3600) == []

def test_a_return_waits_while_its_card_cannot_be_read(tmp_path):
    ctx, engine, at = marked(tmp_path)
    engine.sources = snap(None, changed=False, now=at)
    run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "marked_read" and due_returns(ctx.db, at) == [
        "qna:2b3b5c56de32"]
    engine.sources = snap([ROW], changed=False, now=at + 5)
    run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "open"

# The coordinator's rulings on Task 26 (applied in Task 30c): what registration notes for withdrawal survives a tick
# that fails before rule 5 has used it, rule 5 brings each chat back on its own, and each chat is read at the second of
# the minute that a hash of its id gives it.

import logging
import sqlite3
import zlib

def slot_after(chat_id, now):
    """The first time after `now` that falls in a later minute of the chat's reads, a minute that starts at the second
    a CRC-32 of its id gives it."""
    slot = zlib.crc32(chat_id.encode()) % 60
    return slot + 60 * ((now - slot) // 60 + 1)

def test_a_tick_whose_rule_5_raises_keeps_its_bookkeeping_for_the_next_tick(tmp_path):
    ctx = make_ctx(tmp_path)
    one, two = turn("1435990000000000000", T0 - 3000, None), turn("1435990000000000001", T0, None)
    engine = Engine(ctx, chat_sources(T0, [one]))
    run(engine.tick())
    chat = close(get_item(ctx.db, CHAT), "done_for_now", "done_for_now", T0 + 1, TZ)
    put_item(ctx.db, {**chat, "chat": {**chat["chat"], "parked": True}}, T0 + 1, ctx.tag_key)
    async def raising(snap):
        raise sqlite3.OperationalError("database is locked")
    engine._chat_evidence = raising
    engine.sources = FakeSources(now=T0 + 10, router_rows=[RouterRow(**ROW)], stewards={},
                                 discussions=([DISCUSSION], [one, two]), question=TRANSCRIPT)
    with pytest.raises(sqlite3.OperationalError):
        run(engine.tick())
    assert get_item(ctx.db, CHAT)["state"] == "done_for_now"  # the reply is stored, and the chat not yet back
    assert ([item_id for _, item_id in engine._new_cards], engine._new_agent_messages) == (["qna:2b3b5c56de32"],
                                                                                          {CHAT})
    del engine._chat_evidence  # the rule as it is
    engine.sources = chat_sources(T0 + 15, [one, two])
    run(engine.tick())
    chat = get_item(ctx.db, CHAT)
    assert (chat["state"], chat["chat"]["parked"]) == ("open", False)
    assert (engine._new_cards, engine._new_agent_messages) == ([], set())

def test_a_card_noted_in_a_tick_that_failed_before_rule_2_keeps_its_place_at_the_next(tmp_path):
    gone = {**ROW, "status": "resolved_elsewhere"}
    again = router_row(id="dddddddddddd", created=T0 + 60)
    ctx, engine = settle(tmp_path, snap([gone], changed=False, now=T0 + 5))
    assert get_item(ctx.db, "qna:2b3b5c56de32")["reason"]["code"] == "question_gone"
    def raising(snap):
        raise sqlite3.OperationalError("database is locked")
    engine._router_left_pending = raising
    engine.sources = snap([gone, again], changed=False, now=T0 + 70)
    with pytest.raises(sqlite3.OperationalError):
        run(engine.tick())
    # Registered, and rule 2 not yet run: since J91 its first version keeps the place already, so that a card is
    # never stored at one place and then moved to another.
    first = get_item(ctx.db, "qna:dddddddddddd")
    assert (first["since"], first["marks"]["reread_at"], first["rev"]) == (ts(ROW["created"]), ts(T0 + 70), 1)
    del engine._router_left_pending
    engine.sources = snap([gone, again], changed=False, now=T0 + 75)
    run(engine.tick())
    item = get_item(ctx.db, "qna:dddddddddddd")
    assert (item["since"], item["marks"]["reread_at"], item["rev"]) == (ts(ROW["created"]), ts(T0 + 70), 1)

OTHER_CHAT = "chat:5e6f7a8b-1794003600"
OTHER = Discussion(id="0f1e2d3c4b5a69788796a5b4", location="local/conductor-nix-steward",
                   identity={"session": "5e6f7a8b-1794003600"}, context="Which layout?", state="active", thread=None,
                   created=T0 - 3600, request="native:o1")

def other_turn(event, at):
    return dataclasses.replace(turn(event, at, None), discussion=OTHER.id)

def two_chats(now, turns):
    return FakeSources(now=now, router_rows=[], stewards={}, discussions=([DISCUSSION, OTHER], turns))

def test_each_chat_comes_back_on_its_own_and_one_that_fails_is_tried_again(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    first = [turn("1435990000000000000", T0 - 3000, None), other_turn("1435990000000000100", T0 - 3000)]
    engine = Engine(ctx, two_chats(T0, first))
    run(engine.tick())
    for chat_id in (CHAT, OTHER_CHAT):
        put_item(ctx.db, close(get_item(ctx.db, chat_id), "done_for_now", "done_for_now", T0 + 1, TZ), T0 + 1,
                 ctx.tag_key)
    store = engine._store
    def failing(item, stored, now):
        if item["id"] == CHAT and stored is not None and (stored["state"], item["state"]) == ("done_for_now", "open"):
            raise sqlite3.OperationalError("disk I/O error")
        return store(item, stored, now)
    engine._store = failing
    replies = [*first, turn("1435990000000000001", T0, None), other_turn("1435990000000000101", T0)]
    engine.sources = two_chats(T0 + 10, replies)
    run(engine.tick())
    assert [get_item(ctx.db, chat_id)["state"] for chat_id in (CHAT, OTHER_CHAT)] == ["done_for_now", "open"]
    logged = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    assert [(e["item"], e["error"]) for e in logged if e["event"] == "withdraw.failed"] == [(CHAT, "operationalerror")]
    del engine._store
    engine.sources = two_chats(T0 + 15, replies)
    run(engine.tick())
    assert get_item(ctx.db, CHAT)["state"] == "open"

def test_each_chats_reads_fall_at_its_own_second_of_the_minute(tmp_path):
    # Two chats whose ids hash to the 20th and the 6th second: each is read once in each of its own minutes, the first
    # time at its own second too, so the reads of many chats spread over the minute instead of falling due together.
    assert [zlib.crc32(chat_id.encode()) % 60 for chat_id in (CHAT, OTHER_CHAT)] == [20, 6]
    ctx = make_ctx(tmp_path)
    turns = [turn("1435990000000000000", T0 - 3000, "native:r2"), other_turn("1435990000000000100", T0 - 3000)]
    turns[1] = dataclasses.replace(turns[1], request="native:o2")
    engine = Engine(ctx, two_chats(T0, turns))
    read = {CHAT: [], OTHER_CHAT: []}
    for now in range(int(T0), int(T0) + 130, 5):
        engine.sources = two_chats(float(now), turns)
        run(engine.tick())
        for call in engine.sources.calls:
            if call[0] == "question":
                read[f"chat:{call[1]['session']}"].append(now - T0)
    # CHAT's minutes start at T0 + 10 and the other's at T0 + 56, which the next tick, at T0 + 60, reads.
    assert (slot_after(CHAT, T0), slot_after(OTHER_CHAT, T0)) == (T0 + 10, T0 + 56)
    assert read == {CHAT: [10, 70], OTHER_CHAT: [60, 120]}

# The coordinator's rulings on Tasks 26 and 30 (applied in Task 30c): rule 1's winner for a row with no reply, an error
# page's clean location, a page's kind as the item keeps it, the receipt of an answer still being sent to a steward
# question that closes under it, the answer that `_answered` takes as the item's own, and the coverage the review
# found missing.

ANSWER_ID = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"

def answers_row(ctx, receipt=None):
    """The receipt on the answer's row of `answers`, after checking that its `state` is the receipt's; with `receipt`,
    the row made first, holding it, as the answer call makes it (Task 31)."""
    if receipt is not None:
        ctx.db.execute("INSERT INTO answers VALUES ('7c1e2b9a40d3', ?, 'answer', ?, ?, NULL, ?, ?, '{}', NULL, ?)",
                       (ANSWER_ID, "x", "0" * 64, receipt["state"], json.dumps(receipt), T0))
    row = ctx.db.execute("SELECT state, receipt FROM answers WHERE answer_id = ?", (ANSWER_ID,)).fetchone()
    stored = json.loads(row["receipt"])
    assert row["state"] == stored["state"]
    return stored

import contextlib
from agent_inbox.executors import steward

@contextlib.contextmanager
def executor_at_work(answer):
    """`answer`, `sending`, as its executor holds it while it is still at work in this process (`steward._SENDING`):
    one that no executor sends, its row of `answers` still `sending`, is cut off, and the engine settles it from its
    send's row before withdrawal reads it (the review of Task 35)."""
    key = (answer["device_id"], answer["answer_id"])
    steward._SENDING[key] = 0.0  # begun when the test's clock was, its bound on the monotonic clock (Task 35's ruling)
    try:
        yield
    finally:
        steward._SENDING.pop(key, None)

def test_a_row_with_no_reply_tells_the_listeners_of_no_winner(tmp_path):
    ctx, engine = settle(tmp_path)
    heard = listening(engine)
    engine.sources = snap([{**ROW, "status": "recorded", "reply": None, "choice": 2}], changed=False, now=T0 + 5)
    run(engine.tick())
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["state"], item["reason"]["text"], heard) == ("resolved_elsewhere", "Answered at the terminal: 2",
                                                              [("qna:2b3b5c56de32", None)])

def failing_at(where, text):
    return {**RAW, **LATER, "errors": [{"where": where, "error": text}]}

def test_an_error_page_clears_only_once_its_location_is_clean_whatever_its_text(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, snap([], raw=failing_at("local/ares-pipeline", "boom 1")))
    run(engine.tick())
    (page,) = [item for item in open_items(ctx.db) if item["native"]["location"] == "local/ares-pipeline"
               and item["native"]["kind"] == "error"]
    engine.sources = snap([], raw={**failing_at("local/ares-pipeline", "boom 2"), "timestamp": "2026-11-07T14:22:00",
                                   "completed_at": "2026-11-07T14:22:30"}, now=T0 + 150)
    run(engine.tick())  # another page for the same location, the first no longer listed, and hera listed cleanly
    assert get_item(ctx.db, page["id"])["state"] == "open"
    engine.sources = snap([], raw={**RAW, "timestamp": "2026-11-07T14:23:00", "completed_at": "2026-11-07T14:23:30",
                                   "errors": []}, now=T0 + 210)
    run(engine.tick())
    assert (get_item(ctx.db, page["id"])["state"], get_item(ctx.db, page["id"])["reason"]["text"]) == (
        "cleared", "Running again 14:23")

def test_a_pages_kind_is_the_scanners_as_the_item_keeps_it_never_its_text(tmp_path):
    # An error whose text is the scanner's own line for a stall is an error all the same: a pane that moves clears it
    # no more than any other error, and a clean pass that no longer lists it does, with an error's line.
    ctx = make_ctx(tmp_path)
    failing = failing_at("local/ares-pipeline", "No meaningful pane progress for the policy threshold.")
    engine = Engine(ctx, snap([], raw=failing))
    run(engine.tick())
    (error,) = [item for item in open_items(ctx.db) if item["native"]["kind"] == "error"]
    assert error["ask"] == "No meaningful pane progress for the policy threshold."
    engine.sources = snap([], raw=failing, changed=False, now=T0 + 150)
    engine.sources.state = StateView(2, parse_pass(failing, TZ), {}, {"local/ares-pipeline": T0 + 100})
    run(engine.tick())
    assert get_item(ctx.db, error["id"])["state"] == "open"
    engine.sources = snap([], raw={**RAW, "timestamp": "2026-11-07T14:22:00", "completed_at": "2026-11-07T14:22:30",
                                   "errors": []}, now=T0 + 160)
    run(engine.tick())
    assert get_item(ctx.db, error["id"])["reason"]["text"] == "Running again 14:22"

def test_a_reused_q_id_refuses_the_answer_being_sent_to_the_old_question(tmp_path):
    ctx, engine, heard, files = steward_engine(tmp_path)
    sent = sending(ctx, "stq:nix-steward:nix-4", T0 + 1, choice="A")
    answers_row(ctx, sent["answer"]["receipt"])
    engine.sources = snap([], changed=False, now=T0 + 120).with_stewards({"nix-steward": restarted(files, "22:21Z")})
    with executor_at_work(sent["answer"]):
        run(engine.tick())
    old = [e["data"] for e in events_after(ctx.db, 0, 1000) if e["type"] == "item"
           and e["data"]["id"] == "stq:nix-steward:nix-4"][-2]
    changed = {"state": "refused", "code": "item_changed", "text": "Not sent: item changed", "at": ts(T0 + 120)}
    assert (old["state"], old["answer"]["receipt"], answers_row(ctx)) == ("resolved_elsewhere", changed, changed)
    assert get_item(ctx.db, "stq:nix-steward:nix-4")["answer"] is None  # the new question holds no answer

@pytest.mark.parametrize("closing,receipt", [
    (lambda files: lines(files, f"D-4 20261107T231000Z nix-4 B follow unstable | by: {JOHN} | post: - | mail: -"),
     {"state": "refused", "code": "closed", "text": "Already decided: D-4"}),  # John's line for another letter
    (lambda files: dataclasses.replace(files, state=dataclasses.replace(files.state, closed=True)),
     {"state": "refused", "code": "item_changed", "text": "Not sent: item changed"}),  # the topic closed
    (lambda files: restarted(files, "22:21Z", rung="routed"),
     {"state": "refused", "code": "item_changed", "text": "Not sent: item changed"}),  # its q-id asked again
])
def test_rule_4_refuses_the_answer_of_a_question_it_closes_in_sending_on_the_item_and_its_answers_row(tmp_path,
                                                                                                    closing, receipt):
    ctx, engine, heard, files = steward_engine(tmp_path)
    sent = sending(ctx, "stq:nix-steward:nix-4", T0 + 1, choice="A")
    answers_row(ctx, sent["answer"]["receipt"])
    unpaged = {**RAW, "questions": [q for q in RAW["questions"] if q["where"] != "local/conductor-nix-steward"]}
    engine.sources = snap([], raw=unpaged, changed=False, now=T0 + 120).with_stewards({"nix-steward": closing(files)})
    with executor_at_work(sent["answer"]):
        run(engine.tick())
    item = get_item(ctx.db, "stq:nix-steward:nix-4")
    assert (item["state"], item["answer"]["receipt"], answers_row(ctx)) == (
        "resolved_elsewhere", {**receipt, "at": ts(T0 + 120)}, {**receipt, "at": ts(T0 + 120)})

def test_rule_4_leaves_an_answer_in_sending_to_the_settle_when_its_row_goes_or_its_default_applies(tmp_path):
    ctx, engine, heard, files = steward_engine(tmp_path)
    sent = sending(ctx, "stq:nix-steward:nix-4", T0 + 1, choice="A")
    default = "D-4 20261107T231000Z nix-4 A hold | by: steward default | post: - | mail: -"
    for stewards in ({"nix-steward": without_nix4(files)}, {"nix-steward": lines(files, default)}):
        engine.sources = snap([], changed=False, now=T0 + 5).with_stewards(stewards)
        run(engine.tick())
        item = get_item(ctx.db, "stq:nix-steward:nix-4")
        assert (item["state"], item["answer"], heard) == ("sending", sent["answer"], [])

def test_answered_counts_from_the_tap_of_the_items_own_answer_alone(tmp_path):
    # The reply names the answer's id under this device; an answer of another device under the same id is not it.
    ctx, _ = settle(tmp_path)
    sent = sending(ctx, "qna:2b3b5c56de32", T0 + 1)
    put_item(ctx.db, {**sent, "answer": {**sent["answer"], "device_id": "aaaaaaaaaaaa"}}, T0 + 2, ctx.tag_key)
    run(Engine(ctx, snap([{**ROW, "status": "recorded", "reply": APP, "choice": 1}], changed=False,
                         now=T0 + 9)).tick())
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["state"], item["reason"]["text"]) == ("answered", f"Answered 1 · {round(T0 + 9 - ROW['created'])} s")
    assert item["answer"]["receipt"] == sent["answer"]["receipt"]  # not the item's own answer: its receipt stands

# Coverage (Task 26's review, M9).

def test_awaiting_confirmation_is_uncertain_at_120_s_exactly(tmp_path):
    waiting = {**ROW, "status": "awaiting_confirmation", "reply": APP}
    ctx, engine = settle(tmp_path, snap([waiting], changed=False, now=T0 + 10),
                         snap([waiting], changed=False, now=T0 + 129))
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "awaiting_confirmation"
    engine.sources = snap([waiting], changed=False, now=T0 + 130)
    run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "uncertain"

def test_a_question_asked_again_with_other_labels_keeps_its_own_since(tmp_path):
    other = router_row(id="dddddddddddd", created=ROW["created"] + 60,
                       snapshot={**ROW["snapshot"], "options": {"1": "Lenient", "2": "Permissive"},
                                 "fingerprint": "d" * 64})
    ctx, _ = settle(tmp_path, snap([{**ROW, "status": "resolved_elsewhere"}, other], changed=False))
    item = get_item(ctx.db, "qna:dddddddddddd")
    assert (item["ask"], item["since"], item["marks"]["reread_at"]) == (
        get_item(ctx.db, "qna:2b3b5c56de32")["ask"], ts(ROW["created"] + 60), None)

def test_a_card_being_sent_is_not_gone_from_a_clean_pass(tmp_path):
    ctx, engine = settle(tmp_path)
    sending(ctx, "qna:2b3b5c56de32", T0 + 1)
    gone = {**RAW, **LATER, "questions": [q for q in RAW["questions"] if q["where"] != "local/ares-pipeline"]}
    engine.sources = snap([ROW], raw=gone, now=T0 + 90)
    run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "sending"

def read_then_due(ctx, item_id, at, reach=None):
    """The stored item marked read at `at` with `reach` (`lifecycle.close`'s), its return due at once."""
    read, _ = mark_read(get_item(ctx.db, item_id), at, TZ, noise=False, reach=reach)
    put_item(ctx.db, read, at, ctx.tag_key)
    set_return_at(ctx.db, item_id, at)

@pytest.mark.parametrize("stewards,state,due", [
    (lambda files: {"nix-steward": files}, "open", []),  # nothing closes it, its ledger read
    (lambda files: {"nix-steward": without_nix4(files)}, "marked_read", []),  # its row gone: the return is spent
    (lambda files: {"nix-steward": dataclasses.replace(files, ledger=None)}, "marked_read",
     ["stq:nix-steward:nix-4"]),  # its ledger unread: the return waits
    (lambda files: {}, "marked_read", ["stq:nix-steward:nix-4"]),  # its steward unread
])
def test_a_marked_read_steward_question_comes_back_only_while_its_files_hold_it_open(tmp_path, stewards, state, due):
    ctx, engine, _, files = steward_engine(tmp_path)
    read_then_due(ctx, "stq:nix-steward:nix-4", T0 + 5)
    engine.sources = snap([], changed=False, now=T0 + 10).with_stewards(stewards(files))
    run(engine.tick())
    assert (get_item(ctx.db, "stq:nix-steward:nix-4")["state"], due_returns(ctx.db, T0 + 10)) == (state, due)

@pytest.mark.parametrize("listed,state,due", [(True, "open", False), (False, "marked_read", False),
                                              (None, "marked_read", True)])
def test_a_marked_read_page_comes_back_only_while_the_latest_pass_lists_it(tmp_path, listed, state, due):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, snap([], raw=DIALOG_RAW, changed=True))  # amended for Task 6: a page of a dialog
    run(engine.tick())
    (page,) = [i for i in open_items(ctx.db) if i["native"]["location"] == "andoria-08/glm-5.2"]
    assert page["id"].startswith("page:")
    read_then_due(ctx, page["id"], T0 + 5)
    later = {**RAW, **LATER, "questions": [q for q in RAW["questions"] if q["where"] != "andoria-08/glm-5.2"]}
    engine.sources = snap([], raw=DIALOG_RAW if listed else later, changed=False, now=T0 + 10)
    if listed is None:
        engine.sources.state = None  # no pass read yet: nothing is known of it
    run(engine.tick())
    assert (get_item(ctx.db, page["id"])["state"], due_returns(ctx.db, T0 + 10)) == (state, [page["id"]] if due else [])

@pytest.mark.parametrize("later,state,due", [
    (menu_sources(T0 + 200), "open", False),  # still in its menu on a current listing
    (menu_sources(T0 + 200, substate="idle-at-empty-prompt"), "marked_read", False),  # out of it: the return is spent
    (menu_sources(T0 + 200, hosts={"hera": HostState(False, T0, T0)}), "marked_read", True),  # unlisted: it waits
])
def test_a_marked_read_missed_menu_comes_back_only_while_its_session_waits_in_it(tmp_path, later, state, due):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, menu_sources(T0))
    for now in (T0, T0 + 180):
        engine.sources = menu_sources(now)
        run(engine.tick())
    read_then_due(ctx, f"menu:{ARES}", T0 + 190)
    engine.sources = later
    run(engine.tick())
    assert (get_item(ctx.db, f"menu:{ARES}")["state"], due_returns(ctx.db, T0 + 200)) == (
        state, [f"menu:{ARES}"] if due else [])

# The review of Task 3, I1: Mark read gives an item a closed item's escapes, its session's chat unheld; back by the
# return, a missed menu, which no tick re-shapes, has its own again, and a card never offers that chat while open.

LISTED = {"listed": True, "bound": False}

def test_a_missed_menu_back_by_its_return_has_reply_and_chat_present_and_disabled(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, menu_sources(T0))
    for now in (T0, T0 + 180):
        engine.sources = menu_sources(now)
        run(engine.tick())
    shaped = get_item(ctx.db, f"menu:{ARES}")["escapes"]
    off = {"enabled": False, "via": None, "reason": "Answer at the terminal: ares-pipeline on hera"}
    assert (shaped["reply"], shaped["chat"]) == (off, off)
    read_then_due(ctx, f"menu:{ARES}", T0 + 190, reach=LISTED)
    assert get_item(ctx.db, f"menu:{ARES}")["escapes"]["chat"]["via"] == "conductor"
    for now in (T0 + 200, T0 + 205):
        engine.sources = menu_sources(now)
        run(engine.tick())
        menu = get_item(ctx.db, f"menu:{ARES}")
        assert (menu["state"], menu["marks"]["returned"], menu["escapes"]) == ("open", True, shaped)

def test_a_card_back_by_its_return_never_offers_its_sessions_chat_and_is_shaped_again(tmp_path):
    ctx, engine = settle(tmp_path)
    shaped = get_item(ctx.db, "qna:2b3b5c56de32")["escapes"]
    read_then_due(ctx, "qna:2b3b5c56de32", T0 + 5, reach=LISTED)
    assert get_item(ctx.db, "qna:2b3b5c56de32")["escapes"]["chat"]["via"] == "conductor"
    seen = []
    for now in (T0 + 10, T0 + 15):
        engine.sources = snap([ROW], changed=False, now=now)
        run(engine.tick())
        card = get_item(ctx.db, "qna:2b3b5c56de32")
        assert card["state"] == "open" and card["escapes"]["chat"]["via"] != "conductor"
        seen.append(card["escapes"])
    assert seen[-1] == shaped

# The review of Task 30c: an open item whose kind cannot be read is passed over by each step that reads it, as any item
# that no rule can read is, holding no session's place, while every other item's registration and rules go on.

from agent_inbox.engine import merge
from agent_inbox.shape.pages import shape_page
from tests.helpers import before_native_kind

BROKEN = "page:" + "0" * 32  # a page in no pass, so that no pass shapes it again

def fixture_page(item_id, session=None):
    """The fixture pass's page `item_id` as the engine first stores it, in the stream."""
    page = next(page for page in parse_pass(RAW, TZ).pages if page.item_id == item_id)
    return merge(None, shape_page(page, session=session, positron_hosts=(), first_seen=T0 - 60))

def failures_of(caplog, item_id):
    logged = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    return {(e["event"], e["error"]) for e in logged if e.get("item") == item_id}

def test_an_open_item_whose_kind_cannot_be_read_stops_no_rule_of_another_item(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, snap([ROW]))
    run(engine.tick())
    put_item(ctx.db, before_native_kind({**get_item(ctx.db, STALE), "id": BROKEN}), T0 + 1, ctx.tag_key)
    engine.sources = snap([{**ROW, "status": "recorded", "reply": "1435990000000000000"}],
                          raw={**RAW, **LATER, "errors": []}, now=T0 + 90)
    run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "answered_on_discord"
    assert (get_item(ctx.db, ERROR)["state"], get_item(ctx.db, BROKEN)["state"]) == ("cleared", "open")
    assert failures_of(caplog, BROKEN) == {("shape.failed", "keyerror"), ("withdraw.failed", "keyerror")}

def test_an_open_item_whose_kind_cannot_be_read_holds_no_place_for_its_sessions_missed_menu(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    broken = before_native_kind(fixture_page(STALL, SESSIONS[ARES]))
    assert broken["asker"]["session_id"] == ARES
    put_item(ctx.db, broken, T0, ctx.tag_key)
    engine = Engine(ctx, menu_sources(T0))
    for now in (T0, T0 + 180, T0 + 185):  # registered at 180 s, and not taken back by rule 6 after
        engine.sources = menu_sources(now)
        run(engine.tick())
    menu = get_item(ctx.db, f"menu:{ARES}")
    assert (menu["state"], menu["stream"], get_item(ctx.db, STALL)["state"]) == ("open", "blocking", "open")
    assert failures_of(caplog, STALL) == {("shape.failed", "keyerror"), ("withdraw.failed", "keyerror")}


# F12 of the whole-branch review (the coordinator's ruling, with the verifier's refinements): rule 5 reads the
# discussions and their turns again, in one read, once the `question` read is back, and judges the chat by that read
# alone, so that a turn of John's that the bridge's worker sent meanwhile is never taken for a request the gateway did
# not send; a re-read that fails closes nothing.

JOHNS = "app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"  # John's turn from the app, its request not yet kept

class Racing(FakeSources):
    """Sources whose discussion store moves on while the `question` read runs: `after`, the store as the re-read finds
    it, or None for one that cannot be read then."""
    def __init__(self, *, after, **fields):
        super().__init__(**fields)
        self.after = after
    async def question(self, identity, tool):
        result = await super().question(identity, tool)
        self.discussion_rows = self.after
        return result

def johns_turn(state):
    return dataclasses.replace(turn(JOHNS, T0, None), state=state, result=None, sent_at=None if state == "received"
                               else T0)

def raced(tmp_path, before, after, observed):
    """The chat at its read's second, its snapshot's turns `before`, the store's at the re-read `after` (turns, or None),
    and the read's newest request `observed`: the chat's state and the calls made."""
    ctx = make_ctx(tmp_path)
    old = turn("1435990000000000000", T0 - 3000, "native:r2")
    engine = Engine(ctx, chat_sources(T0, [old]))
    run(engine.tick())
    at = slot_after(CHAT, T0)
    read = {"outcome": "completed", "state": {"observed_request_id": observed}, "pending_questions": []}
    engine.sources = Racing(now=at, router_rows=[], stewards={}, discussions=([DISCUSSION], [old, *before]),
                            question=read, after=None if after is None else ([DISCUSSION], [old, *after]))
    run(engine.tick())
    return get_item(ctx.db, CHAT)["state"], [call[0] for call in engine.sources.calls if call[0] != "snapshot"]

@pytest.mark.parametrize("before", [[johns_turn("received")], []])  # received at the snapshot, or saved after it
def test_a_turn_of_johns_sent_during_the_read_is_no_request_the_gateway_did_not_send(tmp_path, before):
    assert raced(tmp_path, before, [johns_turn("waiting")], "native:r5") == ("open", ["question", "discussions"])

def test_a_request_from_the_pane_while_johns_turn_still_waits_unsent_closes_the_chat(tmp_path):
    assert raced(tmp_path, [johns_turn("received")], [johns_turn("received")], "native:r9") == (
        "resolved_elsewhere", ["question", "discussions"])

def test_a_re_read_of_the_discussion_store_that_fails_closes_nothing(tmp_path):
    assert raced(tmp_path, [], None, "native:r9") == ("open", ["question", "discussions"])


# Rule 3 for a prose question's chat (phase 2A, Task 6; CC-9): the chat leaves as `Answered at the terminal` when a clean
# pass begun after its question finds no question at its location and no send of the gateway's to its session is in
# flight.

from unittest.mock import ANY
from agent_inbox.executors import conductor
from agent_inbox.store import txn

PROSE_SESSION = "de0e0002-1794100000"  # the fixture fleet's dev-prose
PROSE_CHAT = f"chat:{PROSE_SESSION}"
DEV_PROSE = parse_session({**json.loads((FIX / "catalog_list.json").read_text())[0], "id": PROSE_SESSION,
                           "title": "dev-prose", "substate": "idle-at-empty-prompt"}, "hera", None)
PROSE_PAGE = {"where": "local/dev-prose", "status": "waiting",
              "question": "How would you weigh append speed against durability here, and why?"}

def prose_snap(questions, timestamp, now, errors=()):
    raw = {**RAW, "timestamp": timestamp, "completed_at": timestamp[:-2] + "50", "questions": questions,
           "stalled_sessions": [], "steward_alerts": [], "errors": list(errors), "actions": [],
           "session_ids": {"local/dev-prose": PROSE_SESSION}}
    return FakeSources(now=now, router_rows=[], stewards={}, sessions={PROSE_SESSION: DEV_PROSE},
                       hosts={"hera": HostState(True, 0.0, now)},
                       state=StateView(int(now), parse_pass(raw, TZ), {}, {}), state_changed=True)

def prose_chat_then(tmp_path, later, send=None, monkeypatch=None):
    """A prose question's chat registered from a pass at T0, then a tick of `later`; with `send`, a send of the
    gateway's to the session in that state first, one that this process still awaits while it is `sending`, so that no
    cut-off settle takes it. The chat as it then stands."""
    ctx = make_ctx(tmp_path)
    if send == "sending":
        attempt = conductor._Send(PROSE_SESSION, PROSE_CHAT, "message", None, None, None, None)
        monkeypatch.setitem(conductor._FLIGHTS, "s-1", conductor._Flight(attempt))
    engine = Engine(ctx, prose_snap([PROSE_PAGE], "2026-11-07T14:19:40", T0))
    run(engine.tick())
    assert get_item(ctx.db, PROSE_CHAT)["state"] == "open"
    if send is not None:
        with txn(ctx.db):
            ctx.db.execute("INSERT INTO conductor_sends (send_id, session_id, chat_id, op, prompt, state, created_at) "
                           "VALUES ('s-1', ?, ?, 'message', 'Append speed most.', ?, ?)",
                           (PROSE_SESSION, PROSE_CHAT, send, T0 + 1))
    engine.sources = later
    run(engine.tick())
    return get_item(ctx.db, PROSE_CHAT)

def test_a_prose_chat_leaves_as_answered_in_the_pane_on_a_clean_pass(tmp_path):
    # pass 2 reads local/dev-prose cleanly with no question, no send in flight
    chat = prose_chat_then(tmp_path, prose_snap([], "2026-11-07T14:21:00", T0 + 90))
    assert (chat["state"], chat["stream"]) == ("resolved_elsewhere", None)
    assert chat["reason"] == {"code": "answered_in_pane", "text": "Answered at the terminal", "at": ANY}
    assert chat["escapes"]["chat"] == {"enabled": True, "via": "conductor", "reason": None}

@pytest.mark.parametrize("send", ["sending", "sent"])
def test_a_prose_chat_stays_while_a_send_to_its_session_is_sent(tmp_path, monkeypatch, send):
    chat = prose_chat_then(tmp_path, prose_snap([], "2026-11-07T14:21:00", T0 + 90), send, monkeypatch)
    assert (chat["state"], chat["stream"]) == ("open", "rest")

def test_a_send_replied_before_the_question_holds_no_prose_chat(tmp_path):
    # A send's row that reads `replied` holds nothing by itself: only `sending` and `sent` do (CC-9). What keeps the
    # chat once the session has replied to John is the reply's own write into the chat, which ends rule 3's hold (the
    # test below). Renamed in fix round 1 of Task 6's review, which found that this test, as
    # test_a_prose_chat_leaves_once_its_sessions_send_is_replied, read as asserting the chat's close after the reply.
    chat = prose_chat_then(tmp_path, prose_snap([], "2026-11-07T14:21:00", T0 + 90), "replied")
    assert chat["reason"]["code"] == "answered_in_pane"


def johns_answer_replied(ctx, engine, reply, now, op="message"):
    """John's answer to the prose question, sent by the direct route as `op`, and its `reply` matched by a tick at
    `now` that reads no new pass."""
    from tests.helpers import fake_runner
    ctx.run = fake_runner({"transcript": {"outcome": "completed", "content": reply}}, [])
    baseline = {"identity": {"session": PROSE_SESSION, "tool": "claude"}, "state": {"cursor": 1}}
    with txn(ctx.db):
        ctx.db.execute("INSERT INTO conductor_sends (send_id, session_id, chat_id, op, prompt, baseline, sent_at, "
                       "state, created_at) VALUES ('s-1', ?, ?, ?, 'Durability first.', ?, ?, 'sent', ?)",
                       (PROSE_SESSION, PROSE_CHAT, op, json.dumps(baseline), now - 20, now - 20))
    engine.sources = prose_snap([], "2026-11-07T14:19:40", now)
    engine.sources.state_changed = False
    run(engine.tick())


def test_a_prose_chat_stays_once_its_session_replies_to_johns_answer(tmp_path):
    # Rule 3 holds while the question is the chat's newest agent message: after the session's reply to John's answer
    # a clean pass that finds no question at its location is no evidence that the question was answered in the pane.
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, prose_snap([PROSE_PAGE], "2026-11-07T14:19:40", T0))
    run(engine.tick())
    johns_answer_replied(ctx, engine, "Durability first, then: the synchronous path stays.", T0 + 30)
    replied = get_item(ctx.db, PROSE_CHAT)
    assert (replied["since"], replied["native"]["kind"]) == (ts(T0 + 30), None)
    engine.sources = prose_snap([], "2026-11-07T14:21:00", T0 + 90)  # begun after the reply, clean, no question
    run(engine.tick())
    chat = get_item(ctx.db, PROSE_CHAT)
    assert (chat["state"], chat["stream"], chat["reason"]) == ("open", "rest", None)


def test_a_reply_that_asks_again_leaves_as_answered_in_the_pane_once_its_question_is_gone(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, prose_snap([PROSE_PAGE], "2026-11-07T14:19:40", T0))
    run(engine.tick())
    johns_answer_replied(ctx, engine, "Durability first, then. Shall I make the synchronous path the default?", T0 + 30)
    asked = {**PROSE_PAGE, "question": "Durability first, then. Shall I make the synchronous path the\ndefault?"}
    engine.sources = prose_snap([asked], "2026-11-07T14:21:00", T0 + 90)  # the scanner pages the reply's question
    run(engine.tick())
    chat = get_item(ctx.db, PROSE_CHAT)
    assert (chat["state"], chat["native"]["kind"], chat["since"]) == ("open", "question", ts(T0 + 30))
    engine.sources = prose_snap([], "2026-11-07T14:22:00", T0 + 150)  # answered in the pane
    run(engine.tick())
    assert get_item(ctx.db, PROSE_CHAT)["reason"] == {"code": "answered_in_pane", "text": "Answered at the terminal",
                                                      "at": ANY}


@pytest.mark.parametrize("pane_answer", [True, False])
def test_a_new_question_that_repeats_an_answered_ask_is_a_new_message(tmp_path, pane_answer):
    # N1 of Task 6's re-review: a session that asks a short question again, "What follows it?" after each step, asks
    # anew. Only the reply the direct route has just matched, not yet paged, is the page that asks again; an older ask,
    # answered in the pane (the chat closed) or still the chat's question (the chat open), is not that page.
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, prose_snap([PROSE_PAGE], "2026-11-07T14:19:40", T0))
    run(engine.tick())
    johns_answer_replied(ctx, engine, "The first step is done. What follows it?", T0 + 30)
    asked = {**PROSE_PAGE, "question": "The first step is done. What follows it?"}
    engine.sources = prose_snap([asked], "2026-11-07T14:21:00", T0 + 90)  # the reply, paged: still one message
    run(engine.tick())
    if pane_answer:
        engine.sources = prose_snap([], "2026-11-07T14:22:00", T0 + 150)  # John answers in the pane
        run(engine.tick())
        assert get_item(ctx.db, PROSE_CHAT)["reason"]["code"] == "answered_in_pane"
    new = {**PROSE_PAGE, "question": "The second step is done as well, and its tests pass.\n\nWhat follows it?"}
    for at in ("2026-11-07T14:24:00", "2026-11-07T14:25:00"):  # paged twice: one message
        engine.sources = prose_snap([new], at, T0 + 270 if at.endswith("24:00") else T0 + 330)
        run(engine.tick())
    chat = get_item(ctx.db, PROSE_CHAT)
    assert (chat["state"], chat["stream"], chat["reason"], chat["chat"]["turn"], chat["native"]["kind"]) == (
        "open", "rest", None, "john", "question")
    texts = [json.loads(row["data"])["text"] for row in ctx.db.execute(
        "SELECT data FROM messages WHERE chat_id = ? AND json_extract(data, '$.from') = 'agent' ORDER BY at, seq",
        (PROSE_CHAT,))]
    assert texts == [PROSE_PAGE["question"], "The first step is done. What follows it?", new["question"]]
    assert chat["since"] == ts(T0 + 270)

def agent_texts(ctx):
    return [json.loads(row["data"])["text"] for row in ctx.db.execute(
        "SELECT data FROM messages WHERE chat_id = ? AND json_extract(data, '$.from') = 'agent' ORDER BY at, seq",
        (PROSE_CHAT,))]

@pytest.mark.parametrize("clean_pass", [True, False])
def test_a_new_question_after_an_unpaged_reply_that_repeats_its_ask_is_a_new_message(tmp_path, clean_pass):
    # N1 of Task 6's second re-review: the reply ends in "What follows it?" and John answers it in the pane before any
    # pass pages it, so that no page gives the chat its kind; the session's next step asks "What follows it?" again.
    # A clean pass at the location begun after the reply ends the reply's window, and without one the page, which is
    # no part of the reply, is not the reply either.
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, prose_snap([PROSE_PAGE], "2026-11-07T14:19:40", T0))
    run(engine.tick())
    johns_answer_replied(ctx, engine, "The first step is done. What follows it?", T0 + 30)
    if clean_pass:
        engine.sources = prose_snap([], "2026-11-07T14:21:00", T0 + 90)  # the reply's question gone from the pane
        run(engine.tick())
    new = {**PROSE_PAGE, "question": "The second step is done as well, and its tests pass.\n\nWhat follows it?"}
    for at, now in (("2026-11-07T14:24:00", T0 + 270), ("2026-11-07T14:25:00", T0 + 330)):  # paged twice: one message
        engine.sources = prose_snap([new], at, now)
        run(engine.tick())
    chat = get_item(ctx.db, PROSE_CHAT)
    assert agent_texts(ctx) == [PROSE_PAGE["question"], "The first step is done. What follows it?", new["question"]]
    assert (chat["state"], chat["stream"], chat["chat"]["turn"], chat["native"]["kind"], chat["since"]) == (
        "open", "rest", "john", "question", ts(T0 + 270))

@pytest.mark.parametrize("clean_pass", [True, False])
def test_a_page_of_part_of_a_reply_is_the_reply_only_until_a_clean_pass_after_it(tmp_path, clean_pass):
    # The scanner pages a question's paragraph alone. "What follows it?" by itself is a part of the reply, and the
    # first pass after the reply that pages it pages the reply; once a pass begun after the reply has read the
    # location cleanly and found no question there, the reply's question has left the pane, and a page that repeats
    # it is the session's next question.
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, prose_snap([PROSE_PAGE], "2026-11-07T14:19:40", T0))
    run(engine.tick())
    reply = "The first step is done, and its tests pass.\n\nWhat follows it?"
    johns_answer_replied(ctx, engine, reply, T0 + 30)
    if clean_pass:
        engine.sources = prose_snap([], "2026-11-07T14:21:00", T0 + 90)
        run(engine.tick())
    asked = {**PROSE_PAGE, "question": "What follows it?"}
    engine.sources = prose_snap([asked], "2026-11-07T14:24:00", T0 + 270)
    run(engine.tick())
    chat = get_item(ctx.db, PROSE_CHAT)
    assert agent_texts(ctx) == [PROSE_PAGE["question"], reply] + (["What follows it?"] if clean_pass else [])
    assert (chat["state"], chat["native"]["kind"], chat["since"]) == (
        "open", "question", ts(T0 + 270) if clean_pass else ts(T0 + 30))

def test_a_clean_pass_begun_before_the_reply_leaves_its_window_open(tmp_path):
    # A pass that began before the reply was matched read the pane before the session's reply: it ends nothing.
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, prose_snap([PROSE_PAGE], "2026-11-07T14:19:40", T0))
    run(engine.tick())
    johns_answer_replied(ctx, engine, "Durability first. Shall I proceed?", T0 + 30)
    engine.sources = prose_snap([], "2026-11-07T14:20:30", T0 + 60)  # begun at T0 + 20, before the reply
    run(engine.tick())
    engine.sources = prose_snap([{**PROSE_PAGE, "question": "Durability first. Shall I proceed?"}],
                                "2026-11-07T14:21:30", T0 + 120)
    run(engine.tick())
    assert agent_texts(ctx) == [PROSE_PAGE["question"], "Durability first. Shall I proceed?"]
    assert get_item(ctx.db, PROSE_CHAT)["native"]["kind"] == "question"

@pytest.mark.parametrize("state,code", [("done_for_now", "done_for_now"), ("resolved_elsewhere", "answered_in_pane")])
def test_a_parked_chats_reply_to_another_op_paged_is_one_message_and_brings_it_back(tmp_path, state, code):
    # Minor 1 of Task 6's second re-review: a reply to an op not John's own joins a parked chat without bringing it
    # back (`bring_back`); the scanner then pages its question, which is that reply, so no second copy is stored, and
    # the chat comes back, since the session asks John something.
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, prose_snap([PROSE_PAGE], "2026-11-07T14:19:40", T0))
    run(engine.tick())
    put_item(ctx.db, close(get_item(ctx.db, PROSE_CHAT), state, code, T0 + 1, TZ), T0 + 1, ctx.tag_key)
    reply = "Dropped. Shall I start on the next task?"
    johns_answer_replied(ctx, engine, reply, T0 + 30, op="drop")
    assert get_item(ctx.db, PROSE_CHAT)["state"] == state
    engine.sources = prose_snap([{**PROSE_PAGE, "question": reply}], "2026-11-07T14:21:00", T0 + 90)
    run(engine.tick())
    chat = get_item(ctx.db, PROSE_CHAT)
    assert agent_texts(ctx) == [PROSE_PAGE["question"], reply]
    assert (chat["state"], chat["stream"], chat["reason"], chat["native"]["kind"], chat["since"]) == (
        "open", "rest", None, "question", ts(T0 + 30))

@pytest.mark.parametrize("later", [
    prose_snap([PROSE_PAGE], "2026-11-07T14:21:00", T0 + 90),  # the question still there
    prose_snap([], "2026-11-07T14:19:00", T0 + 90),  # a pass begun before the question was first read
    prose_snap([], "2026-11-07T14:21:00", T0 + 90, errors=[{"where": "local/dev-prose", "error": "capture failed"}]),
])
def test_a_prose_chat_stays_without_a_clean_pass_begun_after_it_that_finds_no_question(tmp_path, later):
    assert prose_chat_then(tmp_path, later)["state"] == "open"


# Task 8 of the dialog plan: rule 1 closes a Reply and a held Chat that the router recorded by their answer's path,
# never with `answered` and the escape row's number (C8.8: a Reply or a held Chat settled from the row).

MID = "8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f"

def sending_write(ctx, item_id, at, path, choice, text):
    """The stored item in `sending` with a Reply (`path` text) or a held Chat (`path` chat), its text `text`, as the
    Reply's and the held Chat's appliers leave it."""
    item = get_item(ctx.db, item_id)
    answer = {"answer_id": MID, "by": "app", "device_id": "7c1e2b9a40d3", "via": None, "path": path, "choice": choice,
              "condition": None, "text": text, "given_at": ts(at), "hold_id": None, "due_at": None,
              "receipt": {"state": "sending", "code": None, "text": "Sending", "at": ts(at + 1)}, "decision": None}
    return put_item(ctx.db, {**item, "state": "sending", "stream": None, "answer": answer}, at + 1, ctx.tag_key)

@pytest.mark.parametrize("path,choice,text,reason", [
    ("text", "3", "Rename the columns only.", ("answered_text", "Answered (text)")),
    ("chat", "3", "Run only the fast tests.", ("answered_chat", "Answered 3, then chat")),  # a No, then chat
    ("chat", "4", None, ("answered_chat", "Continued in the chat")),  # Chat on a menu
])
def test_rule_1_closes_a_reply_and_a_held_chat_by_their_paths(tmp_path, path, choice, text, reason):
    ctx, engine = settle(tmp_path)
    sending_write(ctx, "qna:2b3b5c56de32", T0 + 1, path, choice, text)
    reply = f"app:7c1e2b9a40d3:{path}:{MID}"
    engine.sources = snap([{**ROW, "status": "recorded", "reply": reply, "choice": int(choice)}], changed=False,
                          now=T0 + 9)
    heard = listening(engine)
    run(engine.tick())
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["state"], item["stream"], (item["reason"]["code"], item["reason"]["text"])) == ("answered", None, reason)
    assert item["answer"]["receipt"]["state"] == "recorded"
    assert heard[0][1]["by"] == "app" and heard[0][1]["path"] == path  # the reply read as the app's, by its path

def test_rule_1_closes_another_devices_chat_by_its_path(tmp_path):
    # a held Chat that the item does not hold, from another device: its path still names the reason
    ctx, _ = settle(tmp_path, snap([{**ROW, "status": "recorded", "choice": 4,
                                     "reply": f"app:aaaaaaaaaaaa:chat:{MID}"}], changed=False, now=T0 + 9))
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["state"], item["reason"]["code"], item["reason"]["text"]) == ("answered", "answered_chat",
                                                                               "Continued in the chat")
