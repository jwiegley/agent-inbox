# gateway/tests/test_engine_register.py
import json
from pathlib import Path
from agent_inbox.clock import parse_ts, ts
from agent_inbox.engine import Engine, merge
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.readers.scanstate import parse_pass, StateView
from agent_inbox.readers.catalog import parse_session
from agent_inbox.readers.discussions import Discussion, Turn
from agent_inbox.store import get_item, head_seq, meta_get, put_item
from tests.fakes import FakeSources
from tests.helpers import REQUIRED_KEYS, run, router_row, make_ctx, events
from tests.helpers import scripted_polls  # noqa: F401  (autouse: this file scripts what a poll answers)
import asyncio
import dataclasses
import gc
import logging
import shutil
import sqlite3
import pytest
from agent_inbox import engine as engine_module
from agent_inbox.config import load_config
from agent_inbox.clock import FakeClock
from agent_inbox.lifecycle import close, mark_read
from agent_inbox.model import blank_item
from agent_inbox.readers.catalog import Catalog, HostState
from agent_inbox.readers.routerstore import RouterUnavailable
from agent_inbox.readers.run import RunResult
from agent_inbox.readers.transcripts import Transcripts
from agent_inbox.sources import LiveSources, stewards_dir
from agent_inbox.store import events_after, get_messages, meta_set, open_items, txn
from agent_inbox.suggested import RESUME, SEND_OP
from agent_inbox.vocab import ANSWER_IN_PANE
from tests.helpers import CTX_NOW, fake_runner, make_discussion_db, make_router_db

FIX = Path(__file__).parent / "fixtures"
T0 = 1794090010.0
TRANSCRIPT = json.loads((FIX / "transcript_menu.json").read_text())
SESSIONS = {s.id: s for s in (parse_session(r, "hera", None) for r in json.loads((FIX / "catalog_list.json").read_text()))}
PASS = parse_pass(json.loads((FIX / "state_pass.json").read_text())["last_full_monitor_pass"], "America/Los_Angeles")

# Each host of the fixture pass, listed: a prose question whose session only the scanner's record names is folded at
# once, where one whose host was never listed waits for that host's first listing (`Engine._fold_prose`).
LISTED_HOSTS = {"hera": HostState(True, 0.0, T0), "andoria-08": HostState(True, 0.0, T0)}

def sources(rows, state_changed=False):
    return FakeSources(now=T0, router_rows=[RouterRow(**r) for r in rows], sessions=SESSIONS,
                       state=StateView(1, PASS, {}), state_changed=state_changed, question=TRANSCRIPT)

def test_pending_card_registers_once(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, sources([router_row()]))
    report = run(engine.tick())
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (report.created, item["state"], item["stream"], item["options"][0]["label"]) == (2, "open", "blocking", "Strict")  # and nix-4
    seq = head_seq(ctx.db)
    run(engine.tick())
    assert head_seq(ctx.db) == seq and meta_get(ctx.db, "first_start_done") == "1"

def test_first_start_imports_only_open_rows_and_later_policy_goes_to_history(tmp_path):
    ctx = make_ctx(tmp_path)
    answered = router_row(id="aaaaaaaaaaaa", status="recorded", reply="1435990000000000000")
    engine = Engine(ctx, sources([answered]))
    run(engine.tick())
    assert get_item(ctx.db, "qna:aaaaaaaaaaaa") is None
    policy = router_row(id="bbbbbbbbbbbb", status="recorded", reply="policy:claude-command-approval:bbbbbbbbbbbb",
                        snapshot={"body": "", "question": "Do you want to proceed?", "options": {"1": "Yes", "2": "No"},
                                  "selected": 1, "confirmation": True, "command_permission": True, "fingerprint": "e" * 64})
    engine.sources = sources([answered, policy])
    run(engine.tick())
    item = get_item(ctx.db, "qna:bbbbbbbbbbbb")
    assert (item["state"], item["stream"], item["reason"]["text"]) == ("policy", None, "Approved by your standing policy")

def test_permission_waits_for_its_pass(tmp_path):
    ctx = make_ctx(tmp_path)
    perm = router_row(id="cccccccccccc", created=PASS.completed_at + 5, snapshot={"body": " Bash command\n\n   ls\n\n Do you want to proceed?",
        "question": "Do you want to proceed?", "options": {"1": "Yes", "2": "No"}, "selected": 1, "confirmation": True,
        "command_permission": True, "fingerprint": "f" * 64})
    run(Engine(ctx, sources([perm])).tick())
    assert get_item(ctx.db, "qna:cccccccccccc") is None

def test_pages_become_items(tmp_path):
    ctx = make_ctx(tmp_path)
    run(Engine(ctx, sources([], state_changed=True)).tick())
    assert get_item(ctx.db, "page:78e37fae28ad5fe631e18a68288d7f83")["kind"] == "notice"   # the pass's error
    assert get_item(ctx.db, "page:43d7c292c192d038f8dc63e7bc0d86d9") is None               # its stall is no item (J92)
    assert get_item(ctx.db, "stq:nix-steward:nix-4")["options"][1]["label"] == "follow unstable"
    assert get_item(ctx.db, "page:" + "f6ada6777b195f3ed973acc30ef07cbe") is None

def test_merge_keeps_gateway_fields():
    stored = {"id": "qna:2b3b5c56de32", "since": "2026-11-07T22:08:10.000Z", "state": "uncertain", "reason": {"code": "uncertain"},
              "answer": {"answer_id": "x"}, "notified": None, "ask": "old", "blocking": {"value": True, "how": "modal", "blocks": None},
              "marks": {"needs_pane": None, "still_open": False, "reread_at": None, "rereading": True, "returned": False}}
    shaped = {**stored, "since": "2026-11-07T23:00:00.000Z", "state": "open", "reason": None, "answer": None, "ask": "new",
              "marks": {**stored["marks"], "needs_pane": "Labels differ: answer at the terminal", "rereading": False}}
    m = merge(stored, shaped)
    assert (m["ask"], m["since"], m["state"], m["answer"], m["marks"]["rereading"], m["marks"]["needs_pane"]) == (
        "new", "2026-11-07T22:08:10.000Z", "uncertain", {"answer_id": "x"}, True, "Labels differ: answer at the terminal")

def test_merge_keeps_needs_pane_while_the_label_refusal_stands():
    refused = {"state": "refused", "code": "label_mismatch", "text": "Labels differ: answer at the terminal", "at": "2026-11-07T22:20:15.000Z"}
    stored = {"id": "qna:2b3b5c56de32", "since": "2026-11-07T22:08:10.000Z", "state": "refused", "reason": None,
              "answer": {"answer_id": "x", "receipt": refused}, "notified": None, "ask": "q", "fingerprint": "f" * 64,
              "native": {"router_id": "2b3b5c56de32"}, "blocking": {"value": True, "how": "modal", "blocks": None},
              "marks": {"needs_pane": "Labels differ: answer at the terminal", "still_open": False, "reread_at": None,
                        "rereading": False, "returned": False}}
    shaped = {**stored, "marks": {**stored["marks"], "needs_pane": None}}
    assert merge(stored, shaped)["marks"]["needs_pane"] == "Labels differ: answer at the terminal"
    assert merge(stored, {**shaped, "fingerprint": "e" * 64})["marks"]["needs_pane"] is None

def test_chat_since_follows_the_newest_agent_message_and_a_tick_keeps_parked(tmp_path):
    ctx = make_ctx(tmp_path)
    d = Discussion(id="9a8b7c6d5e4f3a2b1c0d9e8f", location="local/ingest-worker-3", identity={"session": "c3d4e5f6-1794010000"},
                   context="Which constraints matter to you?", state="active", thread=None, created=T0 - 3600, request="r1")
    def done(event, sent_at):
        return Turn(event=event, discussion=d.id, body="Append speed.", state="done", created=sent_at - 10, result="Done.",
                    wait=None, wait_at=None, sent_at=sent_at, hold=None, request=None)
    one, two = done("1435990000000000000", T0 - 3000), done("1435990000000000001", T0 - 60)
    engine = Engine(ctx, FakeSources(now=T0, router_rows=[], discussions=([d], [one]), stewards={}))
    run(engine.tick())
    assert get_item(ctx.db, "chat:c3d4e5f6-1794010000")["since"] == ts(T0 - 3000)
    engine.sources = FakeSources(now=T0 + 5, router_rows=[], discussions=([d], [one, two]), stewards={})
    run(engine.tick())
    chat = get_item(ctx.db, "chat:c3d4e5f6-1794010000")
    assert chat["since"] == ts(T0 - 60)
    put_item(ctx.db, {**chat, "state": "done_for_now", "stream": None, "chat": {**chat["chat"], "parked": True}}, T0 + 6, ctx.tag_key)
    engine.sources = FakeSources(now=T0 + 10, router_rows=[], discussions=([d], [one, two]), stewards={})
    run(engine.tick())
    chat = get_item(ctx.db, "chat:c3d4e5f6-1794010000")
    assert (chat["state"], chat["chat"]["parked"]) == ("done_for_now", True)

def test_a_tick_after_17_00z_keeps_the_steward_deadline(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, FakeSources(now=T0, router_rows=[]))
    run(engine.tick())
    assert get_item(ctx.db, "stq:nix-steward:nix-4")["deadline"] == "2026-11-08T17:00:00.000Z"
    engine.sources = FakeSources(now=1794157260.0, router_rows=[])      # 2026-11-08T17:01:00Z
    run(engine.tick())
    assert get_item(ctx.db, "stq:nix-steward:nix-4")["deadline"] == "2026-11-08T17:00:00.000Z"


# What follows goes beyond the brief's eight: the rulings carried to this task and the rest of what it decides.

RAW = json.loads((FIX / "state_pass.json").read_text())["last_full_monitor_pass"]
AT_THE_TERMINAL = "Answer at the terminal: ares-pipeline on hera"  # no tap answers a card (CC-271), joined or not
NIX = "5e6f7a8b-1794003600"  # conductor-nix-steward's session
ARES = "0a1b2c3d-1794000000"  # ares-pipeline's
LINE = "Q nix-4: pin nixpkgs to 24.11: A pin, B follow unstable?"
RESPONSE = "A pins nixpkgs to 24.11; B follows unstable. My recommendation: A.\n\n" + LINE
HELD = {"outcome": "held", "reason": "Transcript changed while reading current context", "pending_questions": []}

def view(mtime_ns, **changes):
    """A view of state.json holding the fixture's pass, with `changes` made to it."""
    return StateView(mtime_ns, parse_pass({**RAW, **changes}, "America/Los_Angeles"), {})

def without_steward_page():
    return {"questions": [q for q in RAW["questions"] if q["where"] != "local/conductor-nix-steward"]}

def calls(fake, name):
    return [call for call in fake.calls if call[0] == name]

# Router cards.

def test_a_transcript_is_read_once_a_fingerprint_and_a_held_read_again_a_minute_on(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, FakeSources(now=T0, router_rows=[RouterRow(**router_row())], sessions=SESSIONS,
                                     stewards={}, question=HELD))
    run(engine.tick())
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert item["marks"]["needs_pane"] == AT_THE_TERMINAL and not any(o["enabled"] for o in item["options"])
    held = engine.sources
    held.now = T0 + 59
    run(engine.tick())
    assert len(calls(held, "question")) == 1
    engine.sources = good = FakeSources(now=T0 + 60, router_rows=[RouterRow(**router_row())], sessions=SESSIONS,
                                        stewards={}, question=TRANSCRIPT)
    run(engine.tick())
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert [o["label"] for o in item["options"]] == ["Strict", "Permissive"]
    good.now = T0 + 600
    run(engine.tick())
    assert len(calls(good, "question")) == 1
    good.router_rows = [RouterRow(**router_row(fingerprint="a" * 64))]
    run(engine.tick())
    assert len(calls(good, "question")) == 2

def test_a_read_that_answered_is_kept_whatever_it_said(tmp_path):
    ctx = make_ctx(tmp_path)
    done = {**TRANSCRIPT, "outcome": "completed", "pending_questions": []}
    engine = Engine(ctx, FakeSources(now=T0, router_rows=[RouterRow(**router_row())], sessions=SESSIONS,
                                     stewards={}, question=done))
    run(engine.tick())
    engine.sources.now = T0 + 3600
    run(engine.tick())
    assert len(calls(engine.sources, "question")) == 1
    assert get_item(ctx.db, "qna:2b3b5c56de32")["marks"]["needs_pane"] == AT_THE_TERMINAL

def test_pi_and_codex_cards_read_no_transcript(tmp_path):
    ctx = make_ctx(tmp_path)
    pi = router_row(snapshot={**router_row()["snapshot"], "tool": "pi"})
    engine = Engine(ctx, FakeSources(now=T0, router_rows=[RouterRow(**pi)], sessions=SESSIONS, stewards={},
                                     question=TRANSCRIPT))
    run(engine.tick())
    assert calls(engine.sources, "question") == [] and get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "open"

def test_a_review_step_is_joined_as_a_review(tmp_path):
    ctx = make_ctx(tmp_path)
    review = router_row(snapshot={"body": "Review your answers\n\n1. Submit answers\n2. Cancel",
                                  "question": "Review your answers", "options": {"1": "Submit answers", "2": "Cancel"},
                                  "selected": 1, "fingerprint": "c" * 64})
    run(Engine(ctx, FakeSources(now=T0, router_rows=[RouterRow(**review)], sessions=SESSIONS, stewards={},
                                question=FORM)).tick())
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["source"], item["form"], item["marks"]["needs_pane"]) == (
        "review", {"step": 3, "steps": 3, "review": True, "questions": None}, AT_THE_TERMINAL)

def test_a_body_that_moves_under_one_fingerprint_changes_nothing(tmp_path):
    ctx = make_ctx(tmp_path)
    body = " Bash command\n\n   ls\n\n Do you want to proceed?"
    perm = router_row(created=PASS.completed_at - 60, snapshot={"body": body, "question": "Do you want to proceed?",
        "options": {"1": "Yes", "2": "No"}, "selected": 1, "confirmation": True, "command_permission": True,
        "fingerprint": "f" * 64})
    engine = Engine(ctx, sources([perm]))
    run(engine.tick())
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["command"]["text"], item["marks"]["needs_pane"], item["risk"]["level"]) == (" Bash command\n\n   ls",
                                                                                            AT_THE_TERMINAL, "risky")
    seq = head_seq(ctx.db)
    counting = {**perm, "snapshot": {**perm["snapshot"], "body": " Bash command\n\n   ls\n\n Esc to cancel 9s\n\n"
                                                                 " Do you want to proceed?"}}
    engine.sources = sources([counting])
    run(engine.tick())
    assert head_seq(ctx.db) == seq
    changed = {**counting, "fingerprint": "e" * 64, "snapshot": {**counting["snapshot"], "fingerprint": "e" * 64}}
    engine.sources = sources([changed])
    run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["command"]["text"] == " Bash command\n\n   ls\n\n Esc to cancel 9s"

def test_a_permission_dialog_is_asked_once_a_pass_completed_after_it(tmp_path):
    ctx = make_ctx(tmp_path)
    snapshot = {"body": "Bash command\n\nls\n\nDo you want to proceed?", "question": "Do you want to proceed?",
                "options": {"1": "Yes", "2": "No"}, "selected": 1, "command_permission": True, "fingerprint": "f" * 64}
    before = router_row(created=PASS.completed_at - 1, snapshot=snapshot)
    same = router_row(id="eeeeeeeeeeee", created=PASS.completed_at, snapshot=snapshot)
    run(Engine(ctx, FakeSources(now=T0, router_rows=[RouterRow(**before)], stewards={})).tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32") is None  # no pass at all yet
    run(Engine(ctx, sources([before, same])).tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "open" and get_item(ctx.db, "qna:eeeeeeeeeeee") is None

def test_a_publishing_card_is_registered_and_its_status_followed(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, sources([router_row(status="publishing")]))
    run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["native"]["router_status"] == "publishing"
    engine.sources = sources([router_row()])
    run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["native"]["router_status"] == "pending"

def test_a_policy_answer_to_a_card_already_registered_is_left_to_withdrawal(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, sources([router_row()]))
    run(engine.tick())
    engine.sources = sources([router_row(status="recorded", reply="policy:claude-command-approval:2b3b5c56de32")])
    run(engine.tick())
    item = get_item(ctx.db, "qna:2b3b5c56de32")  # withdrawal's rule 1 (Task 26), with its reason
    assert (item["state"], item["reason"]["text"]) == ("policy", "Approved by your standing policy")

def test_a_row_no_shaper_can_read_is_logged_and_passed_over(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    broken = router_row(id="dddddddddddd", snapshot={"body": "x", "question": None, "fingerprint": "d" * 64})
    report = run(Engine(ctx, FakeSources(now=T0, router_rows=[RouterRow(**broken), RouterRow(**router_row())],
                                         sessions=SESSIONS, stewards={}, question=TRANSCRIPT)).tick())
    assert report.created == 1 and get_item(ctx.db, "qna:2b3b5c56de32") is not None
    assert [{k: v for k, v in e.items() if k != "at"} for e in events(caplog) if e["event"] == "shape.failed"] == [
        {"event": "shape.failed", "row": "dddddddddddd", "error": "keyerror"}]

# Forms (§4.3 row 12).

FORM = {"outcome": "pending", "complete": False, "content": "", "body": "", "pending_questions": [
    {"tool_use_id": "toolu_01FormFormFormFormFormFo", "message_id": "m:msg_02", "questions": [
        {"question": "Which policy should be used for this evaluation?", "header": "Policy", "multiSelect": False,
         "options": [{"label": "Strict (Recommended)", "description": "Reject skipped lanes."},
                     {"label": "Permissive", "description": "Report skipped lanes."}]},
        {"question": "Which lanes should run first?", "header": "Lanes", "multiSelect": False,
         "options": [{"label": "Fast", "description": None}, {"label": "Slow", "description": None}]}]}]}
TAB2 = router_row(id="2b3b5c56de33", created=1794089320.0, snapshot={
    "body": "Which lanes should run first?\n\n1. Fast\n2. Slow\n3. Type something.\n4. Chat about this",
    "question": "Which lanes should run first?",
    "options": {"1": "Fast", "2": "Slow", "3": "Type something.", "4": "Chat about this"}, "selected": 1,
    "fingerprint": "b" * 64})
REVIEW = router_row(id="2b3b5c56de34", created=1794089350.0, snapshot={
    "body": "Review your answers\n\n1. Submit answers\n2. Cancel", "question": "Review your answers",
    "options": {"1": "Submit answers", "2": "Cancel"}, "selected": 1, "fingerprint": "c" * 64})

def form_sources(rows, now=T0):
    return FakeSources(now=now, router_rows=[RouterRow(**r) for r in rows], sessions=SESSIONS, stewards={},
                       question=FORM)

def test_a_forms_tabs_are_one_item_at_the_step_of_its_newest_row(tmp_path):
    ctx = make_ctx(tmp_path)
    heard = []
    engine = Engine(ctx, form_sources([router_row()]))
    engine.listeners.append(lambda item_id, winner: heard.append((item_id, winner)))
    run(engine.tick())
    first = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (first["form"], first["native"]["question_index"]) == ({"step": 1, "steps": 3, "review": False, "questions": None}, 0)
    put_item(ctx.db, {**first, "state": "sending", "stream": None}, T0 + 1, ctx.tag_key)
    answered = router_row(status="recorded", reply="app:7c1e2b9a40d3:screen:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10")
    engine.sources = form_sources([answered, TAB2], T0 + 5)
    report = run(engine.tick())
    step = get_item(ctx.db, "qna:2b3b5c56de32")
    assert get_item(ctx.db, "qna:2b3b5c56de33") is None and report.updated == 1
    assert (step["state"], step["stream"], step["since"], step["form"], step["native"]["router_id"],
            [o["label"] for o in step["options"]]) == ("open", "blocking", first["since"],
                                                       {"step": 2, "steps": 3, "review": False, "questions": None}, "2b3b5c56de33",
                                                       ["Fast", "Slow"])
    assert heard == [("qna:2b3b5c56de32", None)]
    seq = head_seq(ctx.db)
    run(engine.tick())  # the current step again, unchanged
    assert head_seq(ctx.db) == seq and calls(engine.sources, "snapshot")[-1][2] == ("2b3b5c56de32", "2b3b5c56de33")
    engine.sources = form_sources([answered, TAB2, REVIEW], T0 + 10)
    run(engine.tick())
    review = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (review["source"], review["form"], review["native"]["router_id"]) == (
        "review", {"step": 3, "steps": 3, "review": True, "questions": None}, "2b3b5c56de34")
    assert heard == [("qna:2b3b5c56de32", None)]  # it was open, so it left nothing

def test_a_tab_asked_again_is_its_own_item(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, form_sources([router_row(), TAB2]))
    run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["form"]["step"] == 2
    seq = head_seq(ctx.db)
    run(engine.tick())  # the first tab, still pending, is a step the form has passed: it shapes nothing
    assert head_seq(ctx.db) == seq
    again = router_row(id="2b3b5c56de35", created=1794089400.0, fingerprint="d" * 64)
    engine.sources = form_sources([router_row(status="resolved_elsewhere"), TAB2, again], T0 + 5)
    run(engine.tick())
    own = get_item(ctx.db, "qna:2b3b5c56de35")
    assert (own["form"]["step"], get_item(ctx.db, "qna:2b3b5c56de32")["native"]["router_id"]) == (1, "2b3b5c56de33")
    tab2_again = router_row(id="2b3b5c56de36", created=1794089430.0,
                            snapshot={**TAB2["snapshot"], "fingerprint": "6" * 64})
    engine.sources = form_sources([router_row(status="resolved_elsewhere"), TAB2, again, tab2_again], T0 + 10)
    run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de36") is None
    assert get_item(ctx.db, "qna:2b3b5c56de35")["native"]["router_id"] == "2b3b5c56de36"

def test_a_tab_asked_again_at_the_forms_own_step_is_its_own_item(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, form_sources([router_row(), TAB2]))
    run(engine.tick())
    tab2_again = router_row(id="2b3b5c56de36", created=1794089430.0,
                            snapshot={**TAB2["snapshot"], "fingerprint": "6" * 64})
    engine.sources = form_sources([router_row(status="resolved_elsewhere"), {**TAB2, "status": "resolved_elsewhere"},
                                   tab2_again], T0 + 5)
    run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de36")["form"]["step"] == 2
    assert get_item(ctx.db, "qna:2b3b5c56de32")["native"]["router_id"] == "2b3b5c56de33"

def test_a_tab_asked_again_is_its_own_item_when_the_forms_step_is_gone_from_the_store(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, form_sources([router_row(), TAB2]))
    run(engine.tick())
    again = router_row(id="2b3b5c56de35", created=1794089400.0, fingerprint="d" * 64)
    engine.sources = form_sources([router_row(status="resolved_elsewhere"), again], T0 + 5)  # no row 2b3b5c56de33
    run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de35")["form"]["step"] == 1

def test_a_row_of_another_session_is_never_a_tab_of_the_form(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, form_sources([router_row()]))
    run(engine.tick())
    stranger = {**TAB2, "identity": {**TAB2["identity"], "session": "ffffffff-1794000000"}}
    engine.sources = form_sources([router_row(status="recorded", reply="1"), stranger], T0 + 5)
    run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de33")["form"]["step"] == 2
    assert get_item(ctx.db, "qna:2b3b5c56de32")["native"]["router_id"] == "2b3b5c56de32"

def test_a_multi_select_tab_keeps_its_place_in_its_form(tmp_path):
    ctx = make_ctx(tmp_path)
    call = FORM["pending_questions"][0]
    multi = {**FORM, "pending_questions": [{**call, "questions": [call["questions"][0],
                                                                 {**call["questions"][1], "multiSelect": True}]}]}
    engine = Engine(ctx, form_sources([router_row()]))
    run(engine.tick())
    engine.sources = FakeSources(now=T0 + 5, router_rows=[RouterRow(**router_row(status="recorded", reply="1")),
                                                          RouterRow(**TAB2)], sessions=SESSIONS, stewards={},
                                 question=multi)
    run(engine.tick())
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["kind"], item["form"]["step"], item["marks"]["needs_pane"]) == ("poll", 2, AT_THE_TERMINAL)

def test_a_tab_the_form_has_passed_is_no_item_while_its_row_stays_pending(tmp_path):
    ctx = make_ctx(tmp_path)
    answered = router_row(status="recorded", reply="1")
    engine = Engine(ctx, form_sources([router_row()]))
    run(engine.tick())
    engine.sources = form_sources([answered, TAB2], T0 + 5)
    run(engine.tick())
    engine.sources = form_sources([answered, TAB2, REVIEW], T0 + 10)
    run(engine.tick())  # at the review, with tab 2's row still pending
    seq = head_seq(ctx.db)
    engine.sources = form_sources([answered, TAB2, REVIEW], T0 + 15)
    reports = [run(engine.tick()), run(Engine(ctx, engine.sources).tick())]  # and after a restart
    assert [(report.created, report.updated) for report in reports] == [(0, 0), (0, 0)] and head_seq(ctx.db) == seq
    assert [(item["id"], item["native"]["router_id"]) for item in open_items(ctx.db)] == [
        ("qna:2b3b5c56de32", "2b3b5c56de34")]

def test_a_held_read_of_the_forms_current_step_keeps_the_step_in_its_form(tmp_path):
    ctx = make_ctx(tmp_path)
    answered = router_row(status="recorded", reply="1")
    engine = Engine(ctx, form_sources([router_row()]))
    run(engine.tick())
    engine.sources = form_sources([answered, TAB2], T0 + 5)
    run(engine.tick())
    moved = {**TAB2, "fingerprint": "9" * 64, "snapshot": {**TAB2["snapshot"], "fingerprint": "9" * 64}}
    engine.sources = FakeSources(now=T0 + 10, router_rows=[RouterRow(**answered), RouterRow(**moved)],
                                 sessions=SESSIONS, stewards={}, question=HELD)
    report = run(engine.tick())
    held = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (report.created, get_item(ctx.db, "qna:2b3b5c56de33")) == (0, None)
    assert (held["native"]["router_id"], held["fingerprint"], held["marks"]["needs_pane"]) == (
        "2b3b5c56de33", "9" * 64, AT_THE_TERMINAL)
    engine.sources = form_sources([answered, moved], T0 + 70)  # the read made again a minute on
    run(engine.tick())
    step = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (step["form"], step["since"], step["marks"]["needs_pane"], [o["label"] for o in step["options"]]) == (
        {"step": 2, "steps": 3, "review": False, "questions": None}, held["since"], AT_THE_TERMINAL, ["Fast", "Slow"])
    assert [item["id"] for item in open_items(ctx.db)] == ["qna:2b3b5c56de32"]

# Steward questions (§4.3 row 11, §12.4 B).

def test_a_steward_question_takes_its_detail_from_the_last_response(tmp_path):
    ctx = make_ctx(tmp_path)
    run(Engine(ctx, FakeSources(now=T0, router_rows=[], sessions=SESSIONS, state=view(1),
                                last_responses={NIX: RESPONSE})).tick())
    item = get_item(ctx.db, "stq:nix-steward:nix-4")
    assert (item["context"], item["context_format"], item["options"][0]["recommended"], item["asker"]["session_id"],
            item["native"]["dedupe_key"][:32]) == ("A pins nixpkgs to 24.11; B follows unstable. My recommendation: A.",
                                                   "markdown", True, NIX, "f6ada6777b195f3ed973acc30ef07cbe")

def test_a_steward_question_keeps_its_line_once_the_line_is_out_of_view(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, FakeSources(now=T0, router_rows=[], sessions=SESSIONS, state=view(1),
                                     last_responses={NIX: RESPONSE}))
    run(engine.tick())
    shown = get_item(ctx.db, "stq:nix-steward:nix-4")
    later = FakeSources(now=T0 + 600, router_rows=[], sessions=SESSIONS, state=view(2, **without_steward_page()),
                        last_responses={NIX: "nix-6 opened.\n\nQ nix-6: drop the overlay: A drop, B keep?"})
    engine.sources = later
    run(engine.tick())
    assert calls(later, "last_response") == [("last_response", NIX)]
    assert get_item(ctx.db, "stq:nix-steward:nix-4")["rev"] == shown["rev"]
    run(Engine(ctx, later).tick())  # after a restart, from the stored item alone
    assert get_item(ctx.db, "stq:nix-steward:nix-4")["rev"] == shown["rev"]

def test_a_steward_question_from_its_row_alone_takes_its_line_when_the_line_shows(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, FakeSources(now=T0, router_rows=[], sessions=SESSIONS))
    run(engine.tick())
    alone = get_item(ctx.db, "stq:nix-steward:nix-4")
    assert (alone["options"], alone["ask"], alone["escapes"]["more"]["enabled"]) == ([], "pin nixpkgs to 24.11", True)
    engine.sources = FakeSources(now=T0 + 5, router_rows=[], sessions=SESSIONS, state=view(1, **without_steward_page()),
                                 last_responses={NIX: RESPONSE})
    run(engine.tick())
    item = get_item(ctx.db, "stq:nix-steward:nix-4")
    assert ([o["label"] for o in item["options"]], item["since"], item["native"]["dedupe_key"]) == (
        ["pin", "follow unstable"], alone["since"], None)

def test_a_quiet_steward_costs_no_call_a_tick(tmp_path):
    ctx = make_ctx(tmp_path)
    fake = FakeSources(now=T0, router_rows=[], sessions=SESSIONS, state=view(1), last_responses={NIX: RESPONSE})
    engine = Engine(ctx, fake)
    run(engine.tick())
    run(engine.tick())
    assert len(calls(fake, "last_response")) == 1
    fake.state = view(2)  # a new pass
    run(engine.tick())
    files = fake.steward_files["nix-steward"]
    # a turn ended
    fake.steward_files = {"nix-steward": dataclasses.replace(files, status_mtime=files.status_mtime + 60)}
    run(engine.tick())
    assert len(calls(fake, "last_response")) == 3

def test_a_q_line_paged_with_no_john_row_is_the_stewards_question(tmp_path):
    ctx = make_ctx(tmp_path)
    files = FakeSources(now=T0).steward_files["nix-steward"]
    run(Engine(ctx, FakeSources(now=T0, router_rows=[], sessions=SESSIONS, state=view(1),
                                stewards={"nix-steward": dataclasses.replace(files, ledger=None)})).tick())
    item = get_item(ctx.db, "stq:nix-steward:nix-4")
    assert ([o["label"] for o in item["options"]], item["deadline"]) == (["pin", "follow unstable"], None)

def test_a_q_line_in_another_pane_is_that_panes_question_and_a_steward_unread_gives_nothing(tmp_path):
    ctx = make_ctx(tmp_path)
    elsewhere = {"question": LINE, "status": "waiting", "where": "local/ares-pipeline"}
    run(Engine(ctx, FakeSources(now=T0, router_rows=[], sessions=SESSIONS, stewards={}, state_changed=True,
                                state=view(1, questions=[*RAW["questions"], elsewhere]))).tick())
    ids = [item["id"] for item in open_items(ctx.db)]
    assert not any(i.startswith("stq:") for i in ids) and "page:f6ada6777b195f3ed973acc30ef07cbe" not in ids
    paged = [item for item in open_items(ctx.db) if item["native"]["location"] == "local/ares-pipeline"
             and item["kind"] == "poll"]
    assert [item["ask"] for item in paged] == [RAW["questions"][0]["question"], LINE] and paged[1]["source"] == "menu"

def test_a_steward_question_the_shaper_refuses_is_logged_and_the_rest_go_on(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    files = FakeSources(now=T0).steward_files["nix-steward"]
    odd = dataclasses.replace(files.ledger.questions[0], q="Nix-9")
    ledger = dataclasses.replace(files.ledger, questions=(odd, *files.ledger.questions))
    run(Engine(ctx, FakeSources(now=T0, router_rows=[], sessions=SESSIONS,
                                stewards={"nix-steward": dataclasses.replace(files, ledger=ledger)})).tick())
    assert get_item(ctx.db, "stq:nix-steward:nix-4") is not None
    assert [(e["event"], e["error"]) for e in events(caplog) if e["event"] == "shape.failed"] == [
        ("shape.failed", "valueerror")]

# Pages (§8.2).

def test_pages_are_read_from_a_new_pass_only_and_one_whose_row_is_read_is_that_rows(tmp_path):
    ctx = make_ctx(tmp_path)
    bound = {"question": "Which of the two archive layouts should I keep?", "status": "waiting",
             "where": "local/ingest-worker-3", "discussion_id": "9a8b7c6d5e4f3a2b1c0d9e8f"}
    fake = FakeSources(now=T0, router_rows=[RouterRow(**router_row(status="recorded"))], discussions=chat_parts(),
                       sessions=SESSIONS, stewards={}, hosts=LISTED_HOSTS,
                       state=view(1, questions=[*RAW["questions"], bound]))
    fake.discussion_rows[0][0] = dataclasses.replace(fake.discussion_rows[0][0], identity={})  # its chat is not made
    run(Engine(ctx, fake).tick())
    assert [item["id"] for item in open_items(ctx.db)] == []
    fake.state_changed = True
    run(Engine(ctx, fake).tick())
    locations = {item["native"]["location"] for item in open_items(ctx.db)}
    assert "local/ingest-worker-3" not in locations and len(locations) == 3   # nor the stall of local/ares-pipeline (J92)
    assert "local/ares-pipeline" not in locations

# Chats (§7).

def chat_parts(state="active", created=T0 - 3600, turns=()):
    d = Discussion(id="9a8b7c6d5e4f3a2b1c0d9e8f", location="local/ingest-worker-3",
                   identity={"session": "c3d4e5f6-1794010000"}, context="Which constraints matter to you?",
                   state=state, thread=None, created=created, request="r1")
    return [d], list(turns)

def turn(event, created, state="done", **changes):
    fields = dict(event=event, discussion="9a8b7c6d5e4f3a2b1c0d9e8f", body="Append speed.", state=state,
                  created=created, result="Done." if state == "done" else None, wait=None, wait_at=None,
                  sent_at=created + 10 if state == "done" else None, hold=None, request=None)
    return Turn(**{**fields, **changes})

@pytest.mark.parametrize("parts,made", [
    (chat_parts(created=T0 - 31 * 86400), False),
    (chat_parts(created=T0 - 31 * 86400, turns=[turn("1435990000000000000", T0 - 86400)]), True),
    (chat_parts(state="settled"), False),
    (chat_parts(state="new"), True),
])
def test_a_chat_is_made_for_a_session_with_a_discussion_open_in_the_last_30_days(tmp_path, parts, made):
    ctx = make_ctx(tmp_path)
    run(Engine(ctx, FakeSources(now=T0, router_rows=[], discussions=parts, stewards={})).tick())
    assert (get_item(ctx.db, "chat:c3d4e5f6-1794010000") is not None) is made

def test_a_positron_chats_messages_are_kept_whole_and_announced_withheld(tmp_path):
    ctx = make_ctx(tmp_path)
    run(Engine(ctx, FakeSources(now=T0, router_rows=[], stewards={},
                                discussions=chat_parts(turns=[turn("1435990000000000000", T0 - 3000)]))).tick())
    chat = get_item(ctx.db, "chat:c3d4e5f6-1794010000")
    messages, _ = get_messages(ctx.db, chat["id"], None, 10)
    assert chat["positron"] and [m["text"] for m in reversed(messages)] == [
        "Which constraints matter to you?", "Append speed.", "Done."]
    sent = [e["data"] for e in events_after(ctx.db, 0, 100) if e["type"] == "message"]
    assert len(sent) == 3 and all(m["withheld"] and m["text"] is None for m in sent)

def test_a_chat_is_shaped_again_only_when_what_it_reads_moves(tmp_path, monkeypatch):
    shaped = []
    real = engine_module.shape_discussion_chat
    monkeypatch.setattr(engine_module, "shape_discussion_chat", lambda *a, **k: shaped.append(a[0]) or real(*a, **k))
    ctx = make_ctx(tmp_path)
    session = dataclasses.replace(SESSIONS[ARES], id="c3d4e5f6-1794010000")
    fake = FakeSources(now=T0, router_rows=[], stewards={}, sessions={session.id: session},
                       discussions=chat_parts(turns=[turn("1435990000000000000", T0 - 3000)]))
    engine = Engine(ctx, fake)
    run(engine.tick())
    fake.now = T0 + 5
    fake.sessions = {session.id: dataclasses.replace(session, last_activity_at=T0, viewer_activity=(T0,))}
    run(engine.tick())
    assert len(shaped) == 1
    fake.discussion_rows = chat_parts(turns=[turn("1435990000000000000", T0 - 3000), turn("app:x", T0, state="received")])
    run(engine.tick())
    fake.now = T0 + 130
    run(engine.tick())  # a received turn's line counts its age
    assert len(shaped) == 3
    delivery = [m for m in get_messages(ctx.db, "chat:c3d4e5f6-1794010000", None, 10)[0] if m["from"] == "john"][0]
    assert delivery["delivery"]["state"] == "not_picked_up"

# Missed menus (§4.3 row 19).

def test_a_missed_menu_is_registered_once_and_again_after_it_closed(tmp_path):
    ctx = make_ctx(tmp_path)
    fake = FakeSources(now=T0, router_rows=[], stewards={}, sessions={ARES: SESSIONS[ARES]},
                       hosts={"hera": HostState(True, 0.0, T0)},
                       panes={ARES: "\x1b[1m❯ 1. Strict\x1b[0m\n  2. Permissive"})
    engine = Engine(ctx, fake)
    for now in (T0, T0 + 179):
        fake.now = now
        run(engine.tick())
    assert get_item(ctx.db, f"menu:{ARES}") is None
    fake.now = T0 + 180
    run(engine.tick())
    menu = get_item(ctx.db, f"menu:{ARES}")
    assert (menu["ask"], menu["context"], menu["stream"]) == ("Menu open 3 min, not read by the scanner",
                                                              "❯ 1. Strict\n  2. Permissive", "blocking")
    fake.now = T0 + 400
    run(engine.tick())
    assert get_item(ctx.db, f"menu:{ARES}")["rev"] == menu["rev"] and len(calls(fake, "pane")) == 1
    put_item(ctx.db, close(menu, "resolved_elsewhere", "question_gone", T0 + 410, "America/Los_Angeles"), T0 + 410,
             ctx.tag_key)
    for now, substate in ((T0 + 420, "idle-at-empty-prompt"), (T0 + 430, "interactive-menu"),
                          (T0 + 609, "interactive-menu")):
        fake.now, fake.sessions = now, {ARES: dataclasses.replace(SESSIONS[ARES], substate=substate)}
        run(engine.tick())
    assert get_item(ctx.db, f"menu:{ARES}")["state"] == "resolved_elsewhere"
    fake.now = T0 + 610
    run(engine.tick())
    again = get_item(ctx.db, f"menu:{ARES}")
    assert (again["state"], again["stream"], again["reason"], again["since"]) == (
        "open", "blocking", None, ts(T0 + 610))

def test_a_menu_marked_read_stays_read(tmp_path):
    ctx = make_ctx(tmp_path)
    fake = FakeSources(now=T0, router_rows=[], stewards={}, sessions={ARES: SESSIONS[ARES]},
                       hosts={"hera": HostState(True, 0.0, T0)})
    engine = Engine(ctx, fake)
    run(engine.tick())
    fake.now = T0 + 200
    run(engine.tick())
    read, _ = mark_read(get_item(ctx.db, f"menu:{ARES}"), T0 + 201, "America/Los_Angeles", noise=False)
    put_item(ctx.db, read, T0 + 201, ctx.tag_key)
    fake.now = T0 + 300
    run(engine.tick())
    assert get_item(ctx.db, f"menu:{ARES}")["state"] == "marked_read"

def test_no_missed_menu_the_moment_a_forms_tab_is_answered(tmp_path):
    # The session in interactive-menu for 10 minutes with an open qna item; a tick at T-1 sees the item open; the item
    # closes at T and a tick at T sees it closed, so _asked_until is T-1 and the menu is due at T+179; a tick at T+178
    # makes no menu: item; the tick at T+185 makes "Menu open 13 min, not read by the scanner".
    t = T0 + 600
    ctx = make_ctx(tmp_path)
    fake = FakeSources(now=T0, router_rows=[RouterRow(**router_row())], stewards={}, sessions={ARES: SESSIONS[ARES]},
                       hosts={"hera": HostState(True, 0.0, T0)}, question=TRANSCRIPT)
    engine = Engine(ctx, fake)
    for now in (T0, t - 1):
        fake.now = now
        run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "open"
    put_item(ctx.db, close(get_item(ctx.db, "qna:2b3b5c56de32"), "resolved_elsewhere", "question_gone", t,
                           "America/Los_Angeles"), t, ctx.tag_key)
    fake.now = t
    fake.router_rows = [RouterRow(**router_row(
        status="recorded", reply="app:7c1e2b9a40d3:screen:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"))]
    run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["stream"] is None
    assert get_item(ctx.db, f"menu:{ARES}") is None
    fake.now = t + 178
    run(engine.tick())
    assert get_item(ctx.db, f"menu:{ARES}") is None
    fake.now = t + 185
    run(engine.tick())
    menu = get_item(ctx.db, f"menu:{ARES}")
    assert (menu["ask"], menu["stream"]) == ("Menu open 13 min, not read by the scanner", "blocking")

@pytest.mark.parametrize("hosts,rows", [({}, []), ({"hera": HostState(False, T0, T0 - 600)}, []),
                                        ({"hera": HostState(True, 0.0, T0)}, [router_row()])])
def test_no_menu_is_missed_on_a_host_not_listed_or_in_a_session_with_an_item(tmp_path, hosts, rows):
    ctx = make_ctx(tmp_path)
    fake = FakeSources(now=T0, router_rows=[RouterRow(**r) for r in rows], stewards={}, sessions={ARES: SESSIONS[ARES]},
                       hosts=hosts, question=TRANSCRIPT)
    engine = Engine(ctx, fake)
    run(engine.tick())
    fake.now = T0 + 600
    run(engine.tick())
    assert get_item(ctx.db, f"menu:{ARES}") is None

# The first start, the store check, the loop and the context.

def test_the_first_start_lasts_until_every_store_has_been_read(tmp_path):
    # Each source read once, whichever tick read it, ends it (the coordinator's ruling on Task 25, the engine's edges).
    ctx = make_ctx(tmp_path)
    policy = router_row(id="bbbbbbbbbbbb", status="recorded", reply="policy:claude-command-approval:bbbbbbbbbbbb")
    engine = Engine(ctx, FakeSources(now=T0, router_rows=None, stewards={}, discussions=None, state=None))
    run(engine.tick())
    engine.sources = FakeSources(now=T0 + 5, router_rows=None, stewards={}, state=view(1))  # the other two
    run(engine.tick())
    assert meta_get(ctx.db, "first_start_done") is None
    engine.sources = FakeSources(now=T0 + 10, router_rows=[RouterRow(**policy)], discussions=None, stewards={},
                                 state=view(1))
    run(engine.tick())  # the router's store at last, the discussions not this time: each has been read once
    assert meta_get(ctx.db, "first_start_done") == "1" and get_item(ctx.db, "qna:bbbbbbbbbbbb") is None
    run(engine.tick())  # the first start read it closed: it is never imported
    assert get_item(ctx.db, "qna:bbbbbbbbbbbb") is None

PERMISSION = {"body": "Bash command\n\nls\n\nDo you want to proceed?", "question": "Do you want to proceed?",
              "options": {"1": "Yes", "2": "No"}, "selected": 1, "confirmation": True, "command_permission": True,
              "fingerprint": "e" * 64}

def by_policy(row_id, created, status="recorded"):
    """A permission dialog's row, answered by the standing policy unless still `pending`."""
    return router_row(id=row_id, created=created, status=status, snapshot=PERMISSION,
                      reply=None if status == "pending" else f"policy:claude-command-approval:{row_id}")

def test_a_policy_answer_is_imported_unless_the_first_start_read_it_closed(tmp_path):
    ctx = make_ctx(tmp_path)
    closed = [by_policy("bbbbbbbbbbbb", T0 - 600), by_policy("eeeeeeeeeeee", T0 - 60)]
    waiting = by_policy("cccccccccccc", PASS.completed_at + 5, status="pending")  # its pass not yet run
    engine = Engine(ctx, sources([*closed, waiting]))
    run(engine.tick())
    assert meta_get(ctx.db, "first_start_done") == "1" and [item["id"] for item in open_items(ctx.db)] == [
        "stq:nix-steward:nix-4"]
    rows = [*closed, by_policy("cccccccccccc", PASS.completed_at + 5), by_policy("dddddddddddd", T0 + 30)]
    engine.sources = sources(rows)
    run(engine.tick())
    assert [get_item(ctx.db, f"qna:{c * 12}") for c in "be"] == [None, None]
    assert [get_item(ctx.db, f"qna:{c * 12}")["state"] for c in "cd"] == ["policy", "policy"]
    run(Engine(ctx, sources([*rows, by_policy("ffffffffffff", T0 + 60)])).tick())  # after a restart, as before it
    assert [get_item(ctx.db, f"qna:{c * 12}") for c in "be"] == [None, None]
    assert get_item(ctx.db, "qna:ffffffffffff")["state"] == "policy"

def test_a_first_start_with_no_record_of_its_rows_is_made_again(tmp_path):
    ctx = make_ctx(tmp_path)
    with txn(ctx.db):
        meta_set(ctx.db, "first_start_done", "1")  # as a store whose first start recorded no rows would hold
    closed = by_policy("bbbbbbbbbbbb", T0 - 600)
    engine = Engine(ctx, sources([closed]))
    run(engine.tick())
    assert get_item(ctx.db, "qna:bbbbbbbbbbbb") is None and meta_get(ctx.db, "first_start_rows") is not None
    engine.sources = sources([closed, by_policy("dddddddddddd", T0 + 30)])
    run(engine.tick())
    assert get_item(ctx.db, "qna:bbbbbbbbbbbb") is None and get_item(ctx.db, "qna:dddddddddddd")["state"] == "policy"

def test_a_first_start_that_read_no_rows_takes_every_later_policy_answer(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, sources([]))
    run(engine.tick())
    engine.sources = sources([by_policy("bbbbbbbbbbbb", T0 - 600)])
    run(engine.tick())
    assert get_item(ctx.db, "qna:bbbbbbbbbbbb")["state"] == "policy"

def test_each_tick_checks_the_stores_once_and_a_failed_check_loses_no_tick(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    checked = []
    class Guard:
        async def check_stores(self, now):
            checked.append(now)
            if len(checked) == 2:
                raise OSError("git")
            return []
    ctx.copy = Guard()
    engine = Engine(ctx, sources([router_row()]))
    run(engine.tick())
    run(engine.tick())
    assert checked == [CTX_NOW, CTX_NOW] and get_item(ctx.db, "qna:2b3b5c56de32") is not None
    # Named for the copy's check (the coordinator's ruling on Task 25, the engine's edges).
    assert [e["error"] for e in events(caplog) if e["event"] == "engine.copy_check_failed"] == ["oserror"]

def test_run_ticks_until_stopped_and_a_failed_tick_is_not_the_last(tmp_path, monkeypatch, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    monkeypatch.setattr(engine_module, "TICK_S", 0.01)
    ctx = make_ctx(tmp_path)
    class Flaky(FakeSources):
        taken = 0
        async def snapshot(self, now, router_ids=()):
            self.taken += 1
            if self.taken == 1:
                raise RuntimeError("once")
            if self.taken == 3:
                self.stop.set()
            return await FakeSources.snapshot(self, now, router_ids)
    async def go():
        fake = Flaky(now=T0, router_rows=[RouterRow(**router_row())], sessions=SESSIONS, stewards={},
                     question=TRANSCRIPT)
        fake.stop = asyncio.Event()
        await asyncio.wait_for(Engine(ctx, fake).run(fake.stop), 5)
        return fake
    fake = run(go())
    assert (fake.taken, len(calls(fake, "snapshot"))) == (3, 2) and get_item(ctx.db, "qna:2b3b5c56de32") is not None
    assert [e["error"] for e in events(caplog) if e["event"] == "engine.tick_failed"] == ["runtimeerror"]

def test_make_ctx_closes_its_store_with_the_context(tmp_path):
    ctx = make_ctx(tmp_path / "made")
    db = ctx.db
    assert ctx.engine is None and ctx.catalog is None and ctx.clock.now() == CTX_NOW
    del ctx
    gc.collect()
    with pytest.raises(sqlite3.ProgrammingError):
        db.execute("SELECT 1")

# merge.

def test_merge_follows_the_state_and_keeps_parked_whatever_the_state():
    # chat.parked is the lifecycle's, never a shaper's (the coordinator's ruling on Task 25, the engine's edges).
    stored = {"id": "chat:c3d4e5f6-1794010000", "since": "2026-11-07T22:00:00.000Z", "state": "open", "reason": None,
              "answer": None, "notified": None, "blocking": {"value": False, "how": None, "blocks": None},
              "chat": {"parked": True, "turn": "agent"},
              "marks": {"needs_pane": None, "still_open": False, "reread_at": None, "rereading": False,
                        "returned": True}}
    shaped = {**stored, "since": "2026-11-07T23:00:00.000Z", "chat": {"parked": False, "turn": "john"},
              "marks": {**stored["marks"], "returned": False}}
    m = merge(stored, shaped)
    assert (m["since"], m["chat"], m["stream"], m["marks"]["returned"]) == (
        "2026-11-07T23:00:00.000Z", {"parked": True, "turn": "john"}, "rest", True)
    m = merge({**stored, "state": "done_for_now"}, shaped)
    assert (m["chat"], m["stream"]) == ({"parked": True, "turn": "john"}, None)
    assert merge(None, shaped)["stream"] == "rest" and shaped["chat"]["parked"] is False and stored["chat"]["parked"]

# The live sources.

def live(tmp_path, runner):
    conductor = tmp_path / "conductor"
    shutil.copytree(FIX / "conductor", conductor)
    (conductor / "director").mkdir()
    (tmp_path / "gateway.toml").write_text(REQUIRED_KEYS + f'conductor_dir = "{conductor}"\n')
    cfg = load_config("prod", state_dir=tmp_path)
    catalog = Catalog(cfg, FakeClock(T0), run=runner)
    return cfg, LiveSources(cfg, catalog, Transcripts(cfg, lambda: tmp_path / "router", run=runner), run=runner,
                            spool=tmp_path / "declarations")      # never the home's, a production configuration's own

def test_live_sources_read_the_stores_state_json_and_the_stewards(tmp_path):
    calls_made = []
    listing = json.loads((FIX / "catalog_list.json").read_text())
    cfg, src = live(tmp_path, fake_runner({"transcript": TRANSCRIPT, ("list",): listing}, calls_made))
    director = cfg.conductor_dir / "director"
    old, named, new = (router_row(id=i, created=c) for i, c in (("000000000001", T0 - 8 * 86400),
                                                                ("000000000002", T0 - 8 * 86400),
                                                                ("000000000003", T0 - 100)))
    make_router_db(director / "discord-qna.sqlite3", [old, named, new])
    make_discussion_db(director / "direct-threads.sqlite3",
                       [{"id": "9a8b7c6d5e4f3a2b1c0d9e8f", "location": "local/ingest-worker-3",
                         "identity": {"session": "c3d4e5f6-1794010000"}, "context": "Which?", "state": "active",
                         "created": T0 - 3600}], [])
    shutil.copy(FIX / "state_pass.json", director / "state.json")
    async def go():
        await src._catalog.refresh_local()
        first = await src.snapshot(T0, ["000000000002"])
        second = await src.snapshot(T0 + 5, ["000000000002"])
        transcript = await src.question({"session": ARES}, "claude")
        return first, second, transcript, await src.discussions()
    first, second, transcript, again = run(go())
    assert [r.id for r in first.router_rows] == ["000000000002", "000000000003"] and first.router_source == "ok"
    assert [d.id for d in first.discussions[0]] == ["9a8b7c6d5e4f3a2b1c0d9e8f"] and first.discussion_source == "ok"
    assert again == first.discussions  # rule 5's read of the store again, as the snapshot reads it (F12)
    assert (first.state_changed, first.state.pass_result.completed_at, first.state_source) == (
        True, PASS.completed_at, "ok")
    assert (second.state_changed, second.state, second.now) == (False, first.state, T0 + 5)
    assert set(first.stewards) == {"nix-steward"} and ARES in first.sessions and set(first.hosts) == {"hera"}
    assert transcript == TRANSCRIPT and json.loads(calls_made[-1][1])["identity"]["tool"] == "claude"

def test_live_sources_say_which_store_they_could_not_read(tmp_path, monkeypatch):
    cfg, src = live(tmp_path, fake_runner({}, []))
    director = cfg.conductor_dir / "director"
    nothing = run(src.snapshot(T0))
    assert (nothing.router_rows, nothing.router_source, nothing.discussions, nothing.discussion_source,
            nothing.state, nothing.state_changed, nothing.state_source) == (None, "unreadable", None, "unreadable",
                                                                            None, False, "unreadable")
    assert run(src.discussions()) is None  # rule 5's read again of a store that cannot be read (F12)
    shutil.copy(FIX / "state_pass.json", director / "state.json")
    good = run(src.snapshot(T0)).state
    (director / "state.json").write_text('{"last_full_monitor_pass": {')
    def locked(*args):
        raise RouterUnavailable("locked")
    monkeypatch.setattr("agent_inbox.sources.read_rows", locked)
    stale = run(src.snapshot(T0 + 5))
    assert (stale.router_rows, stale.router_source, stale.state, stale.state_changed, stale.state_source) == (
        None, "locked", good, False, "stale")

def test_live_sources_read_a_last_response_by_its_content_version(tmp_path):
    replies = [{"success": True, "content": RESPONSE, "content_version": "v1"},
               {"success": True, "unchanged": True, "content_version": "v1"},
               {"success": True, "content": "Q nix-6: drop the overlay: A drop, B keep?", "content_version": "v2"},
               {"success": False, "error": "no such session"},
               {"success": True, "content": "pane"}]
    seen = []
    async def runner(argv, *, stdin=None, timeout, env=None):
        seen.append((argv, timeout))
        reply = replies.pop(0)
        return RunResult(0 if reply["success"] else 1, reply if reply["success"] else None, 1, "0" * 64, False)
    cfg, src = live(tmp_path, runner)
    steward = SESSIONS[NIX]
    remote = dataclasses.replace(SESSIONS[ARES], host="clio", remote="clio")
    got = [run(src.last_response(steward)) for _ in range(3)] + [run(src.last_response(remote)), run(src.pane(remote))]
    assert got == [RESPONSE, RESPONSE, "Q nix-6: drop the overlay: A drop, B keep?", None, "pane"]
    assert [argv[1:] for argv, _ in seen] == [
        ["session", "output", "--json", NIX], ["session", "output", "--json", "--if-version", "v1", NIX],
        ["session", "output", "--json", "--if-version", "v1", NIX],
        ["remote", "clio", "session", "output", "--json", ARES],
        ["remote", "clio", "session", "output", "--pane", "--json", ARES]]
    assert [timeout for _, timeout in seen] == [15, 15, 15, 30, 30]

def test_the_stewards_are_the_conductors_in_production_and_the_fleets_in_development(tmp_path):
    for env in ("prod", "dev"):
        (tmp_path / env).mkdir()
        (tmp_path / env / "gateway.toml").write_text(REQUIRED_KEYS + 'conductor_dir = "/c"\n')
    assert stewards_dir(load_config("prod", state_dir=tmp_path / "prod")) == Path("/c")
    assert stewards_dir(load_config("dev", state_dir=tmp_path / "dev")) == tmp_path / "dev" / "fleet" / "conductor"

def test_an_unchanged_reply_of_another_version_drops_the_kept_response(tmp_path):
    # The coordinator's ruling on Task 25: agent-deck answering `unchanged` for a version other than the one kept says
    # the kept response is no longer the transcript's; it is dropped, so the next call reads the response in full.
    replies = [{"success": True, "content": RESPONSE, "content_version": "v1"},
               {"success": True, "unchanged": True, "content_version": "v2"},
               {"success": True, "content": "Q nix-6: drop the overlay: A drop, B keep?", "content_version": "v3"}]
    seen = []
    async def runner(argv, *, stdin=None, timeout, env=None):
        seen.append(argv[1:])
        return RunResult(0, replies.pop(0), 1, "0" * 64, False)
    cfg, src = live(tmp_path, runner)
    got = [run(src.last_response(SESSIONS[NIX])) for _ in range(3)]
    assert got == [RESPONSE, None, "Q nix-6: drop the overlay: A drop, B keep?"]
    assert seen == [["session", "output", "--json", NIX], ["session", "output", "--json", "--if-version", "v1", NIX],
                    ["session", "output", "--json", NIX]]


# The coordinator's rulings on Tasks 21, 22, 23 and 25 (applied in Task 25c): the engine's edges.

def nix4_row(files, **changes):
    """The steward's files with nix-4's Questions row changed."""
    questions = tuple(dataclasses.replace(q, **changes) if q.q == "nix-4" else q for q in files.ledger.questions)
    return dataclasses.replace(files, ledger=dataclasses.replace(files.ledger, questions=questions))

def test_a_steward_question_keeps_what_its_row_said_while_the_ledger_is_unread(tmp_path):
    ctx = make_ctx(tmp_path)
    files = FakeSources(now=T0).steward_files["nix-steward"]
    fake = FakeSources(now=T0, router_rows=[], sessions=SESSIONS, state=view(1),
                       stewards={"nix-steward": nix4_row(files, protected="yes")})
    engine = Engine(ctx, fake)
    run(engine.tick())
    shown = get_item(ctx.db, "stq:nix-steward:nix-4")
    said = {key: shown[key] for key in ("risk", "deadline", "default", "blocking")}
    assert said == {"risk": {"level": "protected", "rule": "steward-protected", "context_word": None},
                    "deadline": "2026-11-08T17:00:00.000Z", "default": {"text": "hold", "by_text": "17:00Z"},
                    "blocking": {"value": True, "how": "steward-items", "blocks": 1}}
    fake.now, fake.steward_files = T0 + 5, {"nix-steward": dataclasses.replace(files, ledger=None)}  # a torn read
    run(engine.tick())
    kept = get_item(ctx.db, "stq:nix-steward:nix-4")
    assert {key: kept[key] for key in said} == said and kept["options"] == shown["options"]
    fake.now, fake.steward_files = T0 + 10, {"nix-steward": files}  # read again: its row says no protection now
    run(engine.tick())
    assert get_item(ctx.db, "stq:nix-steward:nix-4")["risk"] == {"level": "routine", "rule": None,
                                                                  "context_word": None}

def test_a_shaper_that_raises_loses_only_its_own_item(tmp_path, caplog, monkeypatch):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    real = engine_module.shape_page
    def failing(page, **kw):
        if page.kind == "error":
            raise RuntimeError("one page no shaper reads")
        return real(page, **kw)
    monkeypatch.setattr(engine_module, "shape_page", failing)
    ctx = make_ctx(tmp_path)
    fake = sources([router_row()], state_changed=True)
    fake.hosts = LISTED_HOSTS
    report = run(Engine(ctx, fake).tick())
    failed = "page:78e37fae28ad5fe631e18a68288d7f83"
    assert get_item(ctx.db, failed) is None and get_item(ctx.db, "page:f3a6b69950122a7b95b648ffb8ad7214") is not None
    assert report.created == len(open_items(ctx.db)) >= 4
    assert [(e["item"], e["error"]) for e in events(caplog) if e["event"] == "shape.failed"] == [
        (failed, "runtimeerror")]

def test_the_first_start_ends_a_minute_after_its_first_tick_with_a_source_never_read(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    fake = FakeSources(now=T0, router_rows=[RouterRow(**by_policy("bbbbbbbbbbbb", T0 - 600))], discussions=None,
                       discussion_source="unreadable", stewards={}, state=view(1))
    engine = Engine(ctx, fake)
    for now in (T0, T0 + 30, T0 + 59):
        fake.now = now
        run(engine.tick())
        assert meta_get(ctx.db, "first_start_done") is None
    # Said once a minute, naming only the source unread and why.
    assert [{k: v for k, v in e.items() if k != "at"} for e in events(caplog)
            if e["event"] == "engine.first_start_waiting"] == [
        {"event": "engine.first_start_waiting", "discussion_store": "unreadable"}]
    fake.now = T0 + 60
    run(engine.tick())
    assert meta_get(ctx.db, "first_start_done") == "1"
    assert json.loads(meta_get(ctx.db, "first_start_rows")) == {"newest": [T0 - 600, "bbbbbbbbbbbb"], "open": []}
    run(engine.tick())
    assert get_item(ctx.db, "qna:bbbbbbbbbbbb") is None  # the first start read it closed

def test_the_first_start_records_the_router_rows_it_read_last_though_its_last_tick_read_none(tmp_path):
    ctx = make_ctx(tmp_path)
    fake = FakeSources(now=T0, router_rows=[RouterRow(**by_policy("bbbbbbbbbbbb", T0 - 600))], discussions=None,
                       stewards={}, state=view(1))
    engine = Engine(ctx, fake)
    run(engine.tick())
    fake.now, fake.router_rows = T0 + 60, None  # the router's store locked at the minute
    run(engine.tick())
    assert json.loads(meta_get(ctx.db, "first_start_rows")) == {"newest": [T0 - 600, "bbbbbbbbbbbb"], "open": []}

def test_a_q_line_page_of_a_steward_the_snapshot_lacks_is_logged_once(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    fake = FakeSources(now=T0, router_rows=[], sessions=SESSIONS, stewards={}, state=view(1))
    engine = Engine(ctx, fake)
    for now in (T0, T0 + 5, T0 + 10):
        fake.now = now
        run(engine.tick())
    assert [{k: v for k, v in e.items() if k != "at"} for e in events(caplog)
            if e["event"] == "engine.steward_unknown"] == [
        {"event": "engine.steward_unknown", "steward": "nix-steward"}]
    assert get_item(ctx.db, "stq:nix-steward:nix-4") is None  # no evidence of anything (the ruling on Task 26, (a))

def test_a_steps_re_read_that_joins_nothing_keeps_its_place_so_the_review_finds_its_form(tmp_path):
    # Task 25's re-review, N1 (its probe P3): tab 2's read held after its fingerprint moved, then the review registers
    # with a good read and the router supersedes tab 2. The form keeps its place meanwhile, and the review joins it.
    ctx = make_ctx(tmp_path)
    answered = router_row(status="recorded", reply="1")
    engine = Engine(ctx, form_sources([router_row()]))
    run(engine.tick())
    engine.sources = form_sources([answered, TAB2], T0 + 5)
    run(engine.tick())
    moved = {**TAB2, "fingerprint": "9" * 64, "snapshot": {**TAB2["snapshot"], "fingerprint": "9" * 64}}
    engine.sources = FakeSources(now=T0 + 10, router_rows=[RouterRow(**answered), RouterRow(**moved)],
                                 sessions=SESSIONS, stewards={}, question=HELD)
    run(engine.tick())
    held = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (held["form"], held["native"]["question_index"], held["native"]["tool_use_id"]) == (
        {"step": 2, "steps": 3, "review": False, "questions": None}, 1, "toolu_01FormFormFormFormFormFo")
    assert held["marks"]["needs_pane"] == AT_THE_TERMINAL  # it joined nothing: the pane meanwhile
    engine.sources = form_sources([answered, {**moved, "status": "resolved_elsewhere"}, REVIEW], T0 + 15)
    run(engine.tick())
    review = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (get_item(ctx.db, "qna:2b3b5c56de34"), review["native"]["router_id"], review["form"]) == (
        None, "2b3b5c56de34", {"step": 3, "steps": 3, "review": True, "questions": None})

def test_a_held_re_read_of_the_review_keeps_a_passed_tab_out_of_the_stream(tmp_path):
    # Task 25's re-review, N1 (its probe P4): tab 2 still pending at the review, then the review's fingerprint moves
    # and its read is held. Tab 2 is still a step the form has passed, at this tick and the next.
    ctx = make_ctx(tmp_path)
    answered = router_row(status="recorded", reply="1")
    engine = Engine(ctx, form_sources([router_row()]))
    run(engine.tick())
    engine.sources = form_sources([answered, TAB2], T0 + 5)
    run(engine.tick())
    engine.sources = form_sources([answered, TAB2, REVIEW], T0 + 10)
    run(engine.tick())
    moved = {**REVIEW, "fingerprint": "8" * 64, "snapshot": {**REVIEW["snapshot"], "fingerprint": "8" * 64}}
    engine.sources = FakeSources(now=T0 + 15, router_rows=[RouterRow(**r) for r in (answered, TAB2, moved)],
                                 sessions=SESSIONS, stewards={}, question=HELD)
    run(engine.tick())
    run(engine.tick())
    assert [item["id"] for item in open_items(ctx.db)] == ["qna:2b3b5c56de32"]
    form = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (form["native"]["router_id"], form["form"], form["native"]["tool_use_id"]) == (
        "2b3b5c56de34", {"step": 3, "steps": 3, "review": True, "questions": None}, "toolu_01FormFormFormFormFormFo")

def test_a_held_re_read_of_the_first_tab_keeps_its_place_so_tab_2_finds_its_form(tmp_path):
    # Task 25c's review, I3: the form's first tab is its own item and its form's current step, at step 1. Its read held
    # after its fingerprint moved keeps the form, its index and its call, so tab 2, read well once tab 1 is answered,
    # is the form's later tab, not a second item.
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, form_sources([router_row()]))
    run(engine.tick())
    tab1 = router_row()
    moved = {**tab1, "fingerprint": "9" * 64, "snapshot": {**tab1["snapshot"], "fingerprint": "9" * 64}}
    engine.sources = FakeSources(now=T0 + 5, router_rows=[RouterRow(**moved)], sessions=SESSIONS, stewards={},
                                 question=HELD)
    run(engine.tick())
    held = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (held["fingerprint"], held["form"], held["native"]["question_index"], held["native"]["tool_use_id"]) == (
        "9" * 64, {"step": 1, "steps": 3, "review": False, "questions": None}, 0, "toolu_01FormFormFormFormFormFo")
    assert held["marks"]["needs_pane"] == AT_THE_TERMINAL  # it joined nothing: the pane meanwhile
    engine.sources = form_sources([{**moved, "status": "recorded", "reply": "1"}, TAB2], T0 + 10)
    run(engine.tick())
    form = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (get_item(ctx.db, "qna:2b3b5c56de33"), form["native"]["router_id"], form["form"]) == (
        None, "2b3b5c56de33", {"step": 2, "steps": 3, "review": False, "questions": None})
    assert [item["id"] for item in open_items(ctx.db)] == ["qna:2b3b5c56de32"]

def test_an_item_a_later_tab_takes_out_of_sending_is_counted_as_closed(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, form_sources([router_row()]))
    run(engine.tick())
    first = get_item(ctx.db, "qna:2b3b5c56de32")
    put_item(ctx.db, {**first, "state": "sending", "stream": None}, T0 + 1, ctx.tag_key)
    answered = router_row(status="recorded", reply="1")
    engine.sources = form_sources([answered, TAB2], T0 + 5)
    assert dataclasses.astuple(run(engine.tick())) == (0, 1, 1)  # created, updated, closed
    engine.sources = form_sources([answered, TAB2, REVIEW], T0 + 10)
    assert run(engine.tick()).closed == 0  # it was open, so it left nothing

def test_a_chat_keeps_its_state_and_parked_whatever_its_shaper_says(tmp_path):
    ctx = make_ctx(tmp_path)
    fake = FakeSources(now=T0, router_rows=[], stewards={},
                       discussions=chat_parts(turns=[turn("1435990000000000000", T0 - 3000)]))
    engine = Engine(ctx, fake)
    run(engine.tick())
    chat = get_item(ctx.db, "chat:c3d4e5f6-1794010000")
    put_item(ctx.db, {**chat, "state": "held", "stream": None, "chat": {**chat["chat"], "parked": True}}, T0 + 1,
             ctx.tag_key)
    fake.now = T0 + 5
    fake.discussion_rows = chat_parts(turns=[turn("1435990000000000000", T0 - 3000), turn("1435990000000000001", T0)])
    run(engine.tick())
    chat = get_item(ctx.db, "chat:c3d4e5f6-1794010000")
    assert (chat["state"], chat["chat"]["parked"], chat["since"]) == ("held", True, ts(T0 + 10))

def test_a_locked_store_in_the_copy_check_leaves_the_tick_alive(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    class Locked:
        async def check_stores(self, now):
            raise sqlite3.OperationalError("database is locked")
    ctx.copy = Locked()
    run(Engine(ctx, sources([router_row()])).tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32") is not None
    assert [e["error"] for e in events(caplog) if e["event"] == "engine.copy_check_failed"] == ["operationalerror"]

def test_a_stale_steward_page_is_shaped_with_the_stewards_conductor_session(tmp_path):
    stale, error = "page:f3a6b69950122a7b95b648ffb8ad7214", "page:78e37fae28ad5fe631e18a68288d7f83"
    def tick(name, sessions):
        ctx = make_ctx(tmp_path / name)
        run(Engine(ctx, FakeSources(now=T0, router_rows=[], sessions=sessions, stewards={}, state=view(1),
                                    state_changed=True)).tick())
        return get_item(ctx.db, stale), get_item(ctx.db, error)
    page, err = tick("personal", SESSIONS)
    assert (page["asker"]["session_id"], page["asker"]["group"], page["asker"]["steward"], page["positron"]) == (
        NIX, "conductor", "nix-steward", False)
    assert (err["asker"]["session_id"], err["positron"]) == (None, False)  # clio's error names no session: by its host
    page, _ = tick("positron", {**SESSIONS, NIX: dataclasses.replace(SESSIONS[NIX], group="Positron")})
    assert page["positron"] is True  # Positron's only as the steward's session is

TRON = "9b8a7c6d-1794005000"  # catalog_list.json's tron-kernels, in the Positron group
FAR = "7c6d5e4f-1794006000"  # a Positron session of a remote's, for the remote's sub-locations

def test_an_error_under_a_positron_sessions_location_is_withheld_as_the_session_is(tmp_path):
    # The whole-branch review's F10 (treated as Critical): the scanner keys each error at a session's sub-location with
    # identity "", and the engine gives the page its owner's row, so that a Positron session's title and the scanner's
    # line about it reach neither the stored item's served form nor the event log; a personal session's are shown, a
    # steward's conductor error follows the steward's session, and a host's error is shown by its host alone.
    sessions = {**SESSIONS, FAR: dataclasses.replace(SESSIONS[TRON], id=FAR, title="tron-far", host="andoria-08",
                                                     remote="andoria-08")}
    wheres = {"local/tron-kernels/restart": True, "local/tron-kernels/direct-capture": True,
              "local/tron-kernels/attach": True, "andoria-08/tron-far/restart": True,
              "andoria-08/tron-far/direct-capture": True, "andoria-08/tron-far/attach": True,
              "local/tron-kernels-2/restart": True,  # no owner: a session's location the gateway cannot tell
              "local/ares-pipeline/restart": False, "local/ares-pipeline/attach": False,
              "steward/conductor-nix-steward": False, "clio/fallback/~/.local/bin/agent-deck": False}
    raw = {**RAW, "questions": [], "stalled_sessions": [], "steward_alerts": [], "actions": [],
           "errors": [{"where": where, "error": f"can't find session: {where}"} for where in wheres],
           "session_ids": {**RAW["session_ids"], "local/tron-kernels": TRON, "andoria-08/tron-far": FAR}}
    pages = {p.where: p for p in parse_pass(raw, "America/Los_Angeles").pages}

    def tick(name, listed):
        ctx = make_ctx(tmp_path / name)
        run(Engine(ctx, FakeSources(now=T0, router_rows=[], sessions=listed, stewards={},
                                    state=StateView(1, parse_pass(raw, "America/Los_Angeles"), {}),
                                    state_changed=True)).tick())
        return ctx, {where: get_item(ctx.db, pages[where].item_id) for where in wheres}

    ctx, items = tick("personal", sessions)
    assert {where: item["positron"] for where, item in items.items()} == wheres
    assert items["local/tron-kernels/restart"]["asker"]["session_id"] == TRON
    assert items["andoria-08/tron-far/attach"]["asker"]["session_id"] == FAR
    served = {e["data"]["id"]: e["data"] for e in events_after(ctx.db, 0, 100) if e["type"] == "item"}
    for where, positron in wheres.items():
        snapshot = served[pages[where].item_id]
        assert snapshot["withheld"] is positron
        if positron:
            assert (snapshot["ask"], snapshot["native"]["location"], snapshot["asker"]["title"]) == (None, None, None)
        else:
            assert snapshot["ask"] == f"can't find session: {where}"
    # A Positron steward's conductor error follows its conductor session, as its stale STATUS page does.
    _, items = tick("positron", {**sessions, NIX: dataclasses.replace(SESSIONS[NIX], group="Positron")})
    assert items["steward/conductor-nix-steward"]["positron"] is True
    assert items["steward/conductor-nix-steward"]["asker"]["session_id"] == NIX
    assert items["clio/fallback/~/.local/bin/agent-deck"]["positron"] is False

def test_a_missed_menu_is_read_from_the_store_after_its_pane_is_captured(tmp_path):
    # Task 25's review: every other path reads its stored item after its await. A write that lands while the pane is
    # captured (up to 15 s, 30 s from a remote) stands, and the menu is not reopened over it.
    ctx = make_ctx(tmp_path)
    marked = []
    class Capturing(FakeSources):
        async def pane(self, session):
            stored = get_item(ctx.db, f"menu:{session.id}")
            if stored is not None and not marked:
                read, _ = mark_read(stored, self.now, "America/Los_Angeles", noise=False)
                put_item(ctx.db, read, self.now, ctx.tag_key)
                marked.append(self.now)
            return await FakeSources.pane(self, session)
    fake = Capturing(now=T0, router_rows=[], stewards={}, sessions={ARES: SESSIONS[ARES]},
                     hosts={"hera": HostState(True, 0.0, T0)})
    engine = Engine(ctx, fake)
    for now in (T0, T0 + 180):
        fake.now = now
        run(engine.tick())
    menu = get_item(ctx.db, f"menu:{ARES}")
    put_item(ctx.db, close(menu, "resolved_elsewhere", "question_gone", T0 + 190, "America/Los_Angeles"), T0 + 190,
             ctx.tag_key)
    fake.now, fake.sessions = T0 + 200, {ARES: dataclasses.replace(SESSIONS[ARES], substate="idle-at-empty-prompt")}
    run(engine.tick())
    fake.sessions = {ARES: SESSIONS[ARES]}
    for now in (T0 + 210, T0 + 390):
        fake.now = now
        run(engine.tick())
    assert marked == [T0 + 390] and get_item(ctx.db, f"menu:{ARES}")["state"] == "marked_read"

def test_a_discussion_row_with_no_text_loses_only_its_chat(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    good, _ = chat_parts(turns=[turn("1435990000000000000", T0 - 3000)])
    def bad(n, **changes):  # a discussion of a session of its own, a column of it NULL
        return dataclasses.replace(good[0], id=f"{n:024x}", identity={"session": f"a{n}-1794010000"}, **changes)
    nameless, textless, silent = bad(1, location=None), bad(2, context=None), bad(3)
    turns = [turn("1435990000000000000", T0 - 3000),
             turn("1435990000000000003", T0 - 60, discussion=silent.id, body=None)]
    report = run(Engine(ctx, FakeSources(now=T0, router_rows=[], stewards={},
                                         discussions=([*good, nameless, textless, silent], turns))).tick())
    assert get_item(ctx.db, "chat:c3d4e5f6-1794010000") is not None and report.created == 1
    assert sorted(e["item"] for e in events(caplog) if e["event"] == "shape.failed") == [
        "chat:a1-1794010000", "chat:a2-1794010000", "chat:a3-1794010000"]

def test_a_saved_turn_of_a_stopped_session_reads_session_stopped(tmp_path):
    ctx = make_ctx(tmp_path)
    session = dataclasses.replace(SESSIONS[ARES], id="c3d4e5f6-1794010000", status="stopped",
                                  last_activity_at=T0 - 600)
    fake = FakeSources(now=T0, router_rows=[], stewards={}, sessions={session.id: session},
                       discussions=chat_parts(turns=[turn("app:x", T0 - 30, state="received")]))
    engine = Engine(ctx, fake)
    def delivery():
        (john,) = [m for m in get_messages(ctx.db, "chat:c3d4e5f6-1794010000", None, 10)[0] if m["from"] == "john"]
        return john["delivery"]["state"], john["delivery"]["line"]
    run(engine.tick())
    assert delivery() == ("session_stopped", "Session stopped 14:10; your message was not sent")
    fake.now, fake.sessions, fake.hosts = T0 + 5, {}, {"hera": HostState(False, T0, T0 - 600)}
    run(engine.tick())  # gone from a listing that was not got: nothing is known of it
    assert delivery()[0] == "saved"
    fake.now, fake.hosts = T0 + 10, {"hera": HostState(True, 0.0, T0 + 10)}
    run(engine.tick())  # gone from one clean listing of its host, which may predate the session
    assert delivery()[0] == "saved"
    fake.now = T0 + 15
    run(engine.tick())  # the same listing again counts once
    assert delivery()[0] == "saved"
    fake.now, fake.hosts = T0 + 20, {"hera": HostState(True, 0.0, T0 + 20)}
    run(engine.tick())  # gone from two clean listings in a row (the ruling on Task 25c, applied in Task 30c)
    assert delivery() == ("session_stopped", "Session stopped 14:19; your message was not sent")

def test_a_listing_that_names_the_session_again_starts_its_absence_over(tmp_path):
    ctx = make_ctx(tmp_path)
    session = dataclasses.replace(SESSIONS[ARES], id="c3d4e5f6-1794010000", status="waiting")
    fake = FakeSources(now=T0, router_rows=[], stewards={}, sessions={}, hosts={"hera": HostState(True, 0.0, T0)},
                       discussions=chat_parts(turns=[turn("app:x", T0 - 30, state="received")]))
    engine = Engine(ctx, fake)
    def delivery():
        (john,) = [m for m in get_messages(ctx.db, "chat:c3d4e5f6-1794010000", None, 10)[0] if m["from"] == "john"]
        return john["delivery"]["state"]
    run(engine.tick())
    assert delivery() == "saved"  # one listing lacks it
    fake.now, fake.sessions, fake.hosts = T0 + 10, {session.id: session}, {"hera": HostState(True, 0.0, T0 + 10)}
    run(engine.tick())  # the next names it
    assert delivery() == "saved"
    fake.now, fake.sessions, fake.hosts = T0 + 20, {}, {"hera": HostState(True, 0.0, T0 + 20)}
    run(engine.tick())  # one listing lacks it again: one, not two
    assert delivery() == "saved"
    fake.now, fake.hosts = T0 + 30, {"hera": HostState(False, T0 + 30, T0 + 20)}
    run(engine.tick())  # a listing that was not got says nothing
    assert delivery() == "saved"
    fake.now, fake.hosts = T0 + 40, {"hera": HostState(True, T0 + 40, T0 + 40)}
    run(engine.tick())  # the next clean one lacks it too: twice in a row of the listings got
    assert delivery() == "session_stopped"

def test_a_steward_line_in_colour_is_still_the_stewards_question(tmp_path):
    ctx = make_ctx(tmp_path)
    questions = [{**q, "question": "\x1b[1m" + q["question"] + "\x1b[0m"} if q["where"] == "local/conductor-nix-steward"
                 else q for q in RAW["questions"]]
    response = ("\x1b[2mA pins nixpkgs to 24.11; B follows unstable. My recommendation: A.\x1b[0m\n\n\x1b[1m" + LINE
                + "\x1b[0m")
    files = FakeSources(now=T0).steward_files["nix-steward"]
    run(Engine(ctx, FakeSources(now=T0, router_rows=[], sessions=SESSIONS, state=view(1, questions=questions),
                                state_changed=True, stewards={"nix-steward": dataclasses.replace(files, ledger=None)},
                                last_responses={NIX: response})).tick())
    item = get_item(ctx.db, "stq:nix-steward:nix-4")
    assert ([o["label"] for o in item["options"]], item["options"][0]["recommended"], item["context"]) == (
        ["pin", "follow unstable"], True, "A pins nixpkgs to 24.11; B follows unstable. My recommendation: A.")
    assert not any(i["native"]["location"] == "local/conductor-nix-steward" for i in open_items(ctx.db)
                   if i["id"].startswith("page:"))

# The coordinator's rulings on Tasks 25c and 27 (applied in Task 30c): who holds a session's place for a missed menu,
# the first start's cutoff when the router's store was never read, and a tick whose head cannot be read after it.

STALE_PAGE = "page:f3a6b69950122a7b95b648ffb8ad7214"  # the fixture pass's stale STATUS page of nix-steward

def test_a_stale_stewards_notice_holds_back_no_missed_menu_of_its_conductor_session(tmp_path):
    # The review's probe: the notice is shaped with the steward's conductor session, and only an item that asks holds a
    # session's place for §4.3 row 19, never a notice; nor does rule 6 take the notice for an item that asks.
    ctx = make_ctx(tmp_path)
    nix = dataclasses.replace(SESSIONS[NIX], status="waiting", substate="interactive-menu")
    fake = FakeSources(now=T0, router_rows=[], stewards={}, sessions={NIX: nix},
                       hosts={"hera": HostState(True, 0.0, T0)}, state=view(1), state_changed=True)
    engine = Engine(ctx, fake)
    run(engine.tick())
    notice = get_item(ctx.db, STALE_PAGE)
    assert (notice["kind"], notice["asker"]["session_id"], notice["stream"]) == ("notice", NIX, "rest")
    fake.state_changed = False
    for now in (T0 + 180, T0 + 185):
        fake.now = now
        run(engine.tick())
        menu = get_item(ctx.db, f"menu:{NIX}")
        assert (menu["state"], menu["stream"], menu["ask"]) == ("open", "blocking",
                                                                "Menu open 3 min, not read by the scanner")
    assert get_item(ctx.db, STALE_PAGE)["state"] == "open"

def test_a_steward_question_or_a_question_page_still_holds_its_sessions_place(tmp_path):
    ctx = make_ctx(tmp_path)
    nix = dataclasses.replace(SESSIONS[NIX], status="waiting", substate="interactive-menu")
    fake = FakeSources(now=T0, router_rows=[], sessions={NIX: nix}, hosts={"hera": HostState(True, 0.0, T0)},
                       state=view(1), state_changed=True)  # the fixture's steward, whose nix-4 its pane pages
    engine = Engine(ctx, fake)
    run(engine.tick())
    assert get_item(ctx.db, "stq:nix-steward:nix-4")["asker"]["session_id"] == NIX
    fake.now, fake.state_changed = T0 + 180, False
    run(engine.tick())
    assert get_item(ctx.db, f"menu:{NIX}") is None

def test_a_first_start_that_ends_by_its_bound_with_the_router_unread_imports_no_earlier_policy_answer(tmp_path):
    # The coordinator's ruling on Task 25c: with nothing read of the router's rows, the first start's end is the
    # history's cutoff, so the week of policy answers the router holds is not imported as new.
    ctx = make_ctx(tmp_path)
    fake = FakeSources(now=T0, router_rows=None, router_source="unreadable", stewards={}, state=view(1))
    engine = Engine(ctx, fake)
    for now in (T0, T0 + 30, T0 + 59):
        fake.now = now
        run(engine.tick())
        assert meta_get(ctx.db, "first_start_done") is None
    fake.now = T0 + 60
    run(engine.tick())
    assert json.loads(meta_get(ctx.db, "first_start_rows")) == {"newest": None, "open": [], "cutoff": T0 + 60}
    rows = [by_policy("bbbbbbbbbbbb", T0 - 600), by_policy("cccccccccccc", T0 + 60), by_policy("dddddddddddd", T0 + 61)]
    fake.now, fake.router_rows = T0 + 65, [RouterRow(**row) for row in rows]
    run(engine.tick())
    assert [get_item(ctx.db, f"qna:{c * 12}") for c in "bc"] == [None, None]
    assert get_item(ctx.db, "qna:dddddddddddd")["state"] == "policy"
    run(Engine(ctx, FakeSources(now=T0 + 70, router_rows=fake.router_rows, stewards={})).tick())  # after a restart
    assert [get_item(ctx.db, f"qna:{c * 12}") for c in "bc"] == [None, None]

def test_a_head_that_cannot_be_read_after_a_failed_tick_hides_no_error_of_the_ticks(tmp_path, monkeypatch):
    # The coordinator's ruling on Task 27: the tick's own error is the one `run` logs, and the streams are woken, since
    # whether the tick wrote cannot be told.
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, sources([]))
    heads = []
    def head_seq(db):
        heads.append(db)
        if len(heads) == 2:
            raise sqlite3.OperationalError("disk I/O error")
        return 0
    monkeypatch.setattr(engine_module, "head_seq", head_seq)
    async def failing():
        raise RuntimeError("the tick's own")
    engine._tick = failing
    async def go():
        woken = asyncio.create_task(ctx.bus.wait(30))
        await asyncio.sleep(0)
        with pytest.raises(RuntimeError, match="the tick's own"):
            await engine.tick()
        await asyncio.wait_for(woken, 1)
    run(go())
    assert len(heads) == 2


# M17 of the final review: each of the engine's own guards keeps a failure to its step and its item. The step raises
# for one item, its line is logged, the next item still settles, and the tick returns.

ANSWERED_AT = T0 + 5

def sending_question(ctx, n):
    """nix-steward's question nix-<n>, left `sending` with an answer of the app's, as its applier leaves it."""
    item = blank_item(f"stq:nix-steward:nix-{n}", "poll", "steward")
    item["native"].update(steward="nix-steward", q_id=f"nix-{n}")
    item["asker"].update(session_id="5e6f7a8b-1794003600", steward="nix-steward", conductor="nix-steward")
    receipt = {"state": "sending", "code": None, "text": "Sending A", "at": ts(T0)}
    item.update(since=ts(T0 - 600), ask=f"question {n}", state="sending", stream=None, answer={
        "answer_id": f"0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b1{n}", "by": "app", "device_id": "7c1e2b9a40d3", "via": None,
        "path": "screen", "choice": "A", "condition": None, "text": None, "given_at": ts(T0 - 5), "hold_id": None,
        "due_at": None, "receipt": receipt, "decision": None})
    return put_item(ctx.db, item, T0, ctx.tag_key)["id"]

def answered(item, now):
    return {"state": "answered", "answer": {**item["answer"], "receipt": {"state": "applied", "code": None,
                                                                         "text": "Applied", "at": ts(now)}}}

def steward_engine(ctx):
    """An engine whose snapshot holds no steward's files and whose read of them again, after the replies, holds
    nix-steward's, with a listener that records what it hears."""
    fake = FakeSources(now=ANSWERED_AT, router_rows=[], stewards={})
    async def stewards():
        return {"nix-steward": "its files"}
    fake.stewards = stewards
    engine = Engine(ctx, fake)
    heard = []
    engine.listeners.append(lambda item_id, winner: heard.append(item_id))
    return engine, heard

def settles(monkeypatch, failing=None, notice=None):
    """The settle of the sent answers, no answer cut off: `sent_answer` finds every question's answer, and `settle`
    raises for `failing` and answers each other, with `notice`."""
    monkeypatch.setattr(engine_module, "settle_cut_off", lambda ctx, item, files, now: None)
    monkeypatch.setattr(engine_module, "sent_answer", lambda db, item: (item["answer"], None))
    def settle(item, answer, files, reply, now, *, tz, reach):
        if item["id"] == failing:
            raise RuntimeError("one question's settle")
        return "answered", answered(item, now), notice
    monkeypatch.setattr(engine_module, "settle", settle)

def steward_lines(caplog):
    return [(e["event"], e.get("item", e.get("check")), e["error"]) for e in events(caplog)
            if e["event"].startswith(("steward.", "engine.listener"))]

def test_a_stewards_files_read_that_fails_settles_nothing_that_tick_and_the_tick_goes_on(tmp_path, caplog,
                                                                                         monkeypatch):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    first = sending_question(ctx, 1)
    engine, heard = steward_engine(ctx)
    async def unreadable():
        raise OSError("the conductor's directory went away")
    engine.sources.stewards = unreadable
    settles(monkeypatch)
    went_on = []
    monkeypatch.setattr(engine_module.idlewait, "due", lambda *args: went_on.append("later steps"))
    report = run(engine.tick())
    assert steward_lines(caplog) == [("steward.read_failed", None, "oserror")]
    assert (get_item(ctx.db, first)["state"], heard, went_on, report.closed) == ("sending", [], ["later steps"], 0)
    async def readable():
        return {"nix-steward": "its files"}
    engine.sources.stewards = readable  # the files readable again, at the next tick
    run(engine.tick())
    assert (get_item(ctx.db, first)["state"], heard) == ("answered", [first])

def test_one_sent_answers_settle_that_fails_keeps_no_other_from_its_settle(tmp_path, caplog, monkeypatch):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    first, second = sending_question(ctx, 1), sending_question(ctx, 2)
    engine, heard = steward_engine(ctx)
    settles(monkeypatch, failing=first)
    report = run(engine.tick())
    assert steward_lines(caplog) == [("steward.settle_failed", first, "runtimeerror")]
    assert (get_item(ctx.db, first)["state"], get_item(ctx.db, second)["state"]) == ("sending", "answered")
    assert (heard, report.closed) == ([second], 1)

def test_one_cut_off_answers_settle_that_fails_keeps_no_other_from_its_settle(tmp_path, caplog, monkeypatch):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    first, second = sending_question(ctx, 1), sending_question(ctx, 2)
    engine, heard = steward_engine(ctx)
    def cut_off(ctx, item, files, now):
        if item["id"] == first:
            raise RuntimeError("one question's settle")
        put_item(ctx.db, {**item, **answered(item, now)}, now, ctx.tag_key)
        return "answered", None
    monkeypatch.setattr(engine_module, "settle_cut_off", cut_off)
    monkeypatch.setattr(engine_module, "sent_answer", lambda db, item: None)  # nothing sent to settle after
    report = run(engine.tick())
    assert steward_lines(caplog) == [("steward.settle_failed", first, "runtimeerror")]
    assert (get_item(ctx.db, first)["state"], get_item(ctx.db, second)["state"]) == ("sending", "answered")
    assert (heard, report.closed) == ([second], 1)

def test_a_settles_notice_that_cannot_be_raised_is_logged_after_its_write_and_keeps_no_other_notice(tmp_path, caplog,
                                                                                                    monkeypatch):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    first, second = sending_question(ctx, 1), sending_question(ctx, 2)
    engine, heard = steward_engine(ctx)
    settles(monkeypatch, notice=("not-applied", {"q_id": "nix-1", "key": "A"}))
    raised = []
    def raise_notice(check, **args):
        raised.append((check, args))
        if len(raised) == 1:
            raise sqlite3.OperationalError("database is locked")
    ctx.raise_notice = raise_notice
    run(engine.tick())
    assert steward_lines(caplog) == [("steward.notice_failed", "not-applied", "operationalerror")]
    assert (get_item(ctx.db, first)["state"], get_item(ctx.db, second)["state"]) == ("answered", "answered")
    assert (len(raised), heard) == (2, [first, second])  # the second settle's notice raised all the same

def test_a_listener_that_fails_is_logged_and_keeps_no_other_listener_or_item_from_hearing(tmp_path, caplog,
                                                                                          monkeypatch):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    first, second = sending_question(ctx, 1), sending_question(ctx, 2)
    engine, heard = steward_engine(ctx)
    def failing(item_id, winner):
        raise RuntimeError("one listener's")
    engine.listeners.insert(0, failing)
    settles(monkeypatch)
    report = run(engine.tick())
    assert steward_lines(caplog) == [("engine.listener_failed", first, "runtimeerror"),
                                     ("engine.listener_failed", second, "runtimeerror")]
    assert (heard, report.closed) == ([first, second], 2)
    assert (get_item(ctx.db, first)["state"], get_item(ctx.db, second)["state"]) == ("answered", "answered")

def test_a_chat_message_the_store_refuses_keeps_no_other_message_of_the_chat_from_its_write(tmp_path, caplog,
                                                                                            monkeypatch):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    real, tried = engine_module.put_message, []
    def put_message(db, message, now, source_key, positron):
        tried.append(source_key)
        if len(tried) == 1:
            raise sqlite3.IntegrityError("one message the store refuses")
        return real(db, message, now, source_key, positron)
    monkeypatch.setattr(engine_module, "put_message", put_message)
    report = run(Engine(ctx, FakeSources(now=T0, router_rows=[], stewards={},
                                         discussions=chat_parts(turns=[turn("1435990000000000000", T0 - 3000)]))).tick())
    chat = get_item(ctx.db, "chat:c3d4e5f6-1794010000")
    messages, _ = get_messages(ctx.db, chat["id"], None, 10)
    assert [(e["event"], e["item"], e["error"]) for e in events(caplog) if e["event"] == "message.failed"] == [
        ("message.failed", chat["id"], "integrityerror")]
    assert (len(tried), len(messages), report.created) == (3, 2, 1)  # the chat and its two other messages written


def test_a_question_page_keeps_the_form_it_first_registered_in(tmp_path):
    # M11 of the whole-branch review: the page's session moves out of its menu and into it again; the page stays the
    # menu it first was, its kind, source and display digest with it. Amended for phase 2A's Task 6 (CC-9): a page
    # that first registered as prose is now its session's chat, so the form kept is a menu's.
    ctx = make_ctx(tmp_path)
    idle = {**SESSIONS, ARES: dataclasses.replace(SESSIONS[ARES], substate="idle-at-empty-prompt")}
    menu = {**SESSIONS, ARES: dataclasses.replace(SESSIONS[ARES], substate="interactive-menu")}
    raw = {**RAW, "questions": [{"where": "local/ares-pipeline", "question": "Which layout do you want?",
                                 "status": "waiting"}], "stalled_sessions": [], "steward_alerts": [], "errors": []}
    (page,) = parse_pass(raw, "America/Los_Angeles").pages
    engine = Engine(ctx, FakeSources(now=T0, router_rows=[], sessions=menu, stewards={}, state=view(1, **raw),
                                     state_changed=True))
    run(engine.tick())
    first = get_item(ctx.db, page.item_id)
    for mtime, sessions in ((2, idle), (3, menu)):
        engine.sources = FakeSources(now=T0 + mtime, router_rows=[], sessions=sessions, stewards={},
                                     state=view(mtime, **raw), state_changed=True)
        run(engine.tick())
        item = get_item(ctx.db, page.item_id)
        assert (item["kind"], item["source"], item["display_digest"]) == (
            "poll", "menu", first["display_digest"]), mtime
    assert get_item(ctx.db, f"chat:{ARES}") is None


def test_a_claude_cards_context_is_its_pane_above_the_menu_captured_once_a_fingerprint(tmp_path):
    # The whole-branch review's F9: the engine captures the card's pane once for each fingerprint of its row, as it
    # reads its transcript, so that the context and the item's rev do not move at every tick.
    from tests.helpers import MENU_BLOCK
    ctx = make_ctx(tmp_path)
    fake = sources([router_row()])
    fake.panes = {ARES: "⏺ I compared the two policies.\n\n" + MENU_BLOCK}
    engine = Engine(ctx, fake)
    run(engine.tick())
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["context"], item["context_format"]) == ("⏺ I compared the two policies.", "pane")
    fake.panes = {ARES: "⏺ Something else entirely.\n\n" + MENU_BLOCK}
    run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["rev"] == item["rev"] and len(calls(fake, "pane")) == 1
    # A moved fingerprint begins the card again, and its pane is captured again with it.
    fake.router_rows = [RouterRow(**router_row(fingerprint="e" * 64))]
    run(engine.tick())
    moved = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (moved["context"], len(calls(fake, "pane"))) == ("⏺ Something else entirely.", 2)


# Escapes (C1.2, C8.9).

from agent_inbox.copycaps import Capabilities
from tests.helpers import set_capabilities

R6 = Capabilities(True, True, True, False)
MARKED = router_row(snapshot={**router_row()["snapshot"], "escapes": {"text": "3", "chat": "4"}})
ROUTED = {"reply": {"enabled": True, "via": "router-text", "reason": None},
          "chat": {"enabled": True, "via": "router-chat", "reason": None}, "more": None, "drop": None}
APP_REPLY = "app:7c1e2b9a40d3:screen:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"  # an answer of the app's, not yet settled
PROSE = router_row(id="5b5b5b5b5b5b", snapshot={
    "body": "Should I run the tests?\n\n1. Yes\n2. No", "question": "Should I run the tests?",
    "options": {"1": "Yes", "2": "No"}, "selected": 1, "tool": "claude", "reply_mode": "text", "fingerprint": "b" * 64})

def test_a_closed_card_keeps_the_escapes_its_close_gave_it_while_its_row_stays_pending(tmp_path):
    ctx = make_ctx(tmp_path)
    set_capabilities(ctx, R6)
    engine = Engine(ctx, sources([MARKED]))
    run(engine.tick())
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    put_item(ctx.db, close(item, "resolved_elsewhere", "question_gone", T0, "America/Los_Angeles",
                           reach={"listed": True, "bound": False}), T0, ctx.tag_key)
    run(engine.tick())
    closed = get_item(ctx.db, "qna:2b3b5c56de32")
    assert closed["escapes"]["reply"] is None
    assert closed["escapes"]["chat"] == {"enabled": True, "via": "conductor", "reason": None}

def test_a_prose_yes_no_of_a_session_whose_chat_is_bound_chats_by_its_discussion(tmp_path):
    ctx = make_ctx(tmp_path)
    bound = Discussion(id="9a8b7c6d5e4f3a2b1c0d9e8f", location="local/ares-pipeline", identity={"session": ARES},
                       context="Which constraints matter to you?", state="active", thread=None, created=T0 - 60,
                       request="r1")
    fake = sources([PROSE])
    engine = Engine(ctx, fake)
    run(engine.tick())
    assert get_item(ctx.db, "qna:5b5b5b5b5b5b")["escapes"]["chat"]["via"] == "conductor"
    fake.discussion_rows = ([bound], [])
    run(engine.tick())
    assert get_item(ctx.db, "qna:5b5b5b5b5b5b")["escapes"]["chat"]["via"] == "discussion"

def test_a_session_whose_only_discussion_is_new_chats_by_the_direct_route(tmp_path):
    # C1.2: Chat via `discussion` is for a session whose chat holds an active binding, and R2's submit takes a
    # discussion only while it is `opening` or `active` (C8.4). One still `new` binds nothing: the session's chat goes
    # by the direct route (`newest_binding`), and so does the Chat of every item of the session.
    ctx = make_ctx(tmp_path)
    fake = sources([PROSE])
    engine = Engine(ctx, fake)
    for state, via in (("new", "conductor"), ("opening", "discussion"), ("active", "discussion")):
        made = Discussion(id="9a8b7c6d5e4f3a2b1c0d9e8f", location="local/ares-pipeline", identity={"session": ARES},
                          context="Which constraints matter to you?", state=state, thread=None, created=T0 - 60,
                          request="r1")
        fake.discussion_rows = ([made], [])
        run(engine.tick())
        assert get_item(ctx.db, "qna:5b5b5b5b5b5b")["escapes"]["chat"]["via"] == via, state
        assert get_item(ctx.db, f"chat:{ARES}")["chat"]["route"] == via, state

def test_a_rule_closes_a_card_with_the_ticks_catalog_and_bindings(tmp_path):
    ctx = make_ctx(tmp_path)
    set_capabilities(ctx, R6)
    engine = Engine(ctx, sources([MARKED]))
    run(engine.tick())
    engine.sources = sources([{**MARKED, "status": "resolved_elsewhere"}])
    run(engine.tick())
    gone = get_item(ctx.db, "qna:2b3b5c56de32")
    assert gone["state"] == "resolved_elsewhere" and gone["escapes"]["reply"] is None
    assert gone["escapes"]["chat"] == {"enabled": True, "via": "conductor", "reason": None}

def test_a_missed_menu_detected_again_takes_its_shaped_escapes(tmp_path):
    ctx = make_ctx(tmp_path)
    fake = FakeSources(now=T0, router_rows=[], stewards={}, sessions={ARES: SESSIONS[ARES]},
                       hosts={"hera": HostState(True, 0.0, T0)})
    engine = Engine(ctx, fake)
    for now in (T0, T0 + 180):
        fake.now = now
        run(engine.tick())
    menu = get_item(ctx.db, f"menu:{ARES}")
    put_item(ctx.db, close(menu, "resolved_elsewhere", "question_gone", T0 + 190, "America/Los_Angeles",
                           reach={"listed": True, "bound": False}), T0 + 190, ctx.tag_key)
    for now, substate in ((T0 + 200, "idle-at-empty-prompt"), (T0 + 210, "interactive-menu"),
                          (T0 + 390, "interactive-menu")):
        fake.now, fake.sessions = now, {ARES: dataclasses.replace(SESSIONS[ARES], substate=substate)}
        run(engine.tick())
    again = get_item(ctx.db, f"menu:{ARES}")
    assert (again["state"], again["escapes"]) == ("open", menu["escapes"])

# Prose questions (phase 2A, Task 6; CC-9, §4.3 row 10): a prose question whose session the catalog or the scanner's
# record names is a message of its session's chat, never a `page:` item.

from agent_inbox.shape.pages import shape_page as shape_a_page
from agent_inbox.executors import conductor
from agent_inbox.executors.conductor import empty
from agent_inbox.shape.chats import shape_session_chat
from tests.helpers import open_ids, session_item

PROSE_SESSION = "de0e0002-1794100000"  # the fixture fleet's dev-prose
PROSE_TEXT = ("The buffered append path is about 40% faster on the fixture store, and the synchronous one never loses "
              "a record when the host stops.\n\nHow would you weigh append speed against durability here, and why?")
PROSE_ASK = "How would you weigh append speed against durability here, and why?"
# no question_id, no discussion_id
PROSE_PAGE = {"where": "local/dev-prose", "question": PROSE_TEXT, "status": "waiting"}
DEV_PROSE = parse_session({**json.loads((FIX / "catalog_list.json").read_text())[0], "id": PROSE_SESSION,
                           "title": "dev-prose", "substate": "idle-at-empty-prompt"}, "hera", None)
PROSE_TZ = "America/Los_Angeles"


class ProseFleet:
    """A context and an engine over passes that page `questions` alone, each pass a new one a minute after the last,
    begun after the tick before it; the catalog lists `sessions`."""

    def __init__(self, tmp_path, sessions=None):
        self.ctx = make_ctx(tmp_path)
        self.sessions = {PROSE_SESSION: DEV_PROSE} if sessions is None else sessions
        self.minute = 20
        self.now = T0
        self.engine = Engine(self.ctx, self.sources([]))

    def sources(self, questions):
        raw = {**RAW, "timestamp": f"2026-11-07T14:{self.minute}:40", "completed_at": f"2026-11-07T14:{self.minute}:50",
               "questions": questions, "stalled_sessions": [], "steward_alerts": [], "errors": [], "actions": [],
               "session_ids": {"local/dev-prose": PROSE_SESSION, "andoria-08/glm-5.2": "98b49bcc-1792520694"}}
        return FakeSources(now=self.now, router_rows=[], stewards={}, sessions=self.sessions,
                           hosts={"hera": HostState(True, 0.0, self.now)},
                           state=StateView(self.minute, parse_pass(raw, PROSE_TZ), {}), state_changed=True)

    def tick(self, questions, *, new_pass=True):
        """A tick a minute after the last, over a new pass, or, not `new_pass`, over the pass the last tick read."""
        if new_pass:
            self.minute += 1
        self.now += 60
        self.engine.sources = self.sources(questions)
        self.engine.sources.state_changed = new_pass
        run(self.engine.tick())

    def restart(self):
        self.engine = Engine(self.ctx, self.sources([]))


def prose_page_of(fleet, question=PROSE_PAGE):
    return next(p for p in fleet.sources([question]).state.pass_result.pages if p.where == question["where"])

def agent_messages(ctx, chat_id):
    """The agent's messages that the store holds of the chat, newest first: all of them, where a read of the chat leaves out a
    page that the next one repeats (CC-257)."""
    rows = ctx.db.execute("SELECT data FROM messages WHERE chat_id = ? ORDER BY at DESC, seq DESC", (chat_id,))
    return [m for m in (json.loads(row["data"]) for row in rows) if m["from"] == "agent"]

def test_a_prose_page_of_a_listed_session_joins_its_chat(tmp_path):
    fleet = ProseFleet(tmp_path)
    fleet.tick([PROSE_PAGE])
    assert not [i for i in open_ids(fleet.ctx) if i.startswith("page:")]
    chat = get_item(fleet.ctx.db, f"chat:{PROSE_SESSION}")
    assert (chat["source"], chat["chat"]["route"], chat["chat"]["turn"], chat["stream"]) == (
        "conductor", "conductor", "john", "rest")
    assert chat["escapes"]["chat"] == {"enabled": True, "via": "conductor", "reason": None}
    assert (chat["native"]["location"], chat["native"]["kind"]) == ("local/dev-prose", "question")
    assert (chat["ask"], chat["since"], chat["chat"]["last_agent_at"]) == (PROSE_ASK, ts(fleet.now), ts(fleet.now))
    (newest,) = agent_messages(fleet.ctx, chat["id"])
    assert (newest["format"], newest["ask"], newest["text"], newest["at"]) == (
        "pane", PROSE_ASK, PROSE_TEXT, ts(fleet.now))

def test_a_stored_prose_page_closes_superseded_and_never_doubles(tmp_path):  # Review Focus 4
    fleet = ProseFleet(tmp_path)
    page = prose_page_of(fleet)
    first_read = T0 - 600
    put_item(fleet.ctx.db, merge(None, shape_a_page(page, session=DEV_PROSE, positron_hosts=(), first_seen=first_read)),
             first_read, fleet.ctx.tag_key)
    fleet.tick([PROSE_PAGE])
    fleet.tick([PROSE_PAGE])
    fleet.restart()
    fleet.tick([PROSE_PAGE])
    old = get_item(fleet.ctx.db, page.item_id)
    assert (old["state"], old["reason"]["code"], old["stream"]) == ("resolved_elsewhere", "superseded", None)
    (message,) = agent_messages(fleet.ctx, f"chat:{PROSE_SESSION}")
    assert message["at"] == ts(first_read)  # the page's first read, as the stored page kept it

def test_a_session_named_only_by_the_scanner_gets_a_pane_chat(tmp_path):
    fleet = ProseFleet(tmp_path, sessions={})
    fleet.tick([PROSE_PAGE])
    chat = get_item(fleet.ctx.db, f"chat:{PROSE_SESSION}")
    assert (chat["source"], chat["chat"]["route"], chat["stream"]) == ("conductor", "pane", "rest")
    assert chat["escapes"]["chat"] == {"enabled": False, "via": None, "reason": "Answer at the terminal: the session on hera"}
    assert (chat["marks"]["needs_pane"], chat["asker"]["session_id"], chat["asker"]["title"]) == (
        ANSWER_IN_PANE, PROSE_SESSION, "dev-prose")
    assert not [i for i in open_ids(fleet.ctx) if i.startswith("page:")]

def test_a_prose_page_with_no_session_stays_a_notice(tmp_path):
    fleet = ProseFleet(tmp_path, sessions={})
    nameless = {**PROSE_PAGE, "where": "local/nobody-knows"}
    fleet.tick([nameless])
    (item_id,) = open_ids(fleet.ctx)
    item = get_item(fleet.ctx.db, item_id)
    assert (item_id[:5], item["kind"], item["marks"]["needs_pane"], item["escapes"]["chat"]) == (
        "page:", "notice", "Answer at the terminal", None)

def test_a_question_page_of_a_session_in_its_menu_stays_a_page(tmp_path):
    fleet = ProseFleet(tmp_path, sessions={PROSE_SESSION: dataclasses.replace(DEV_PROSE, substate="interactive-menu")})
    fleet.tick([PROSE_PAGE])
    (item_id,) = open_ids(fleet.ctx)
    assert (item_id[:5], get_item(fleet.ctx.db, item_id)["source"]) == ("page:", "menu")

def test_a_done_chat_comes_back_with_the_next_prose_question(tmp_path):
    fleet = ProseFleet(tmp_path)
    fleet.tick([PROSE_PAGE])
    put_down(fleet)
    fleet.tick([PROSE_PAGE])  # the same question, still on screen, paged again: nothing new
    assert get_item(fleet.ctx.db, f"chat:{PROSE_SESSION}")["state"] == "done_for_now"
    fleet.tick([{**PROSE_PAGE, "question": "Which of the two paths should the fixture store keep?"}])
    back = get_item(fleet.ctx.db, f"chat:{PROSE_SESSION}")
    assert (back["state"], back["stream"], back["reason"], back["chat"]["turn"], back["chat"]["parked"]) == (
        "open", "rest", None, "john", False)
    assert back["ask"] == "Which of the two paths should the fixture store keep?"
    assert len(agent_messages(fleet.ctx, back["id"])) == 2


# A page that names a router card or a discussion which no store of the gateway's holds (CC-276): a page like any other.

NAMED = [{"question_id": "0123456789ab"}, {"discussion_id": "9a8b7c6d5e4f3a2b1c0d9e8f"}]

@pytest.mark.parametrize("named", NAMED)
@pytest.mark.parametrize("unread", [False, True])
def test_a_question_that_names_a_row_no_store_holds_is_in_its_sessions_chat_once(tmp_path, named, unread):
    fleet = ProseFleet(tmp_path)
    if unread:  # neither store can be read
        made = fleet.sources
        def sources(questions):
            fake = made(questions)
            fake.router_rows = fake.discussion_rows = None
            return fake
        fleet.sources = sources
    fleet.tick([{**PROSE_PAGE, **named}])
    chat = get_item(fleet.ctx.db, f"chat:{PROSE_SESSION}")
    assert (chat["state"], chat["stream"], chat["ask"]) == ("open", "rest", PROSE_ASK)
    fleet.tick([PROSE_PAGE])  # the scanner names the row no more, and names it again: the one question throughout
    fleet.tick([{**PROSE_PAGE, **named}])
    assert prose_chat(fleet) == ("open", "rest", 1)
    fleet.tick([])
    assert prose_chat(fleet)[:2] == ("resolved_elsewhere", None)  # and it leaves with its question

@pytest.mark.parametrize("tool", ["claude", "codex"])
@pytest.mark.parametrize("question,substate,source", [
    ("Which store?", "interactive-menu", "menu"),
    ("Bash command\n\n  rm -rf build\n\nDo you want to proceed?", None, "permission")])
def test_a_menu_and_a_permission_dialog_that_name_a_card_no_store_holds_are_page_items(
        tmp_path, tool, question, substate, source):
    fleet = ProseFleet(tmp_path, {PROSE_SESSION: dataclasses.replace(DEV_PROSE, tool=tool, substate=substate)})
    page = {**PROSE_PAGE, "question": question}
    fleet.tick([{**page, "question_id": "0123456789ab"}])
    (item_id,) = open_ids(fleet.ctx)
    item = get_item(fleet.ctx.db, item_id)
    assert (item_id[:5], item["source"], item["stream"], item["marks"]["needs_pane"][:22]) == (
        "page:", source, "blocking", "Answer at the terminal")
    fleet.tick([page])
    assert list(open_ids(fleet.ctx)) == [item_id]
    fleet.tick([])
    assert not open_ids(fleet.ctx) and get_item(fleet.ctx.db, item_id)["reason"]["code"] == "question_gone"


# The same prose question asked again (CC-9). A page's key is its session and its text, so a session that ends each
# step with "Shall I proceed?" pages one key again and again. The chat holds a key's message once while the question
# stays on screen; once the question has left the pane and come back, the same key is a new asking, a message of its
# own at its own time, and the chat comes back with it.

def put_down(fleet):
    """The prose session's chat as Done for now leaves it: out of the stream, parked on nothing."""
    chat = get_item(fleet.ctx.db, f"chat:{PROSE_SESSION}")
    put_item(fleet.ctx.db, {**chat, "state": "done_for_now", "stream": None,
                            "reason": {"code": "done_for_now", "text": "Done for now", "at": ts(fleet.now)},
                            "chat": {**chat["chat"], "parked": True, "turn": "agent"}}, fleet.now, fleet.ctx.tag_key)


def prose_chat(fleet):
    chat = get_item(fleet.ctx.db, f"chat:{PROSE_SESSION}")
    return chat["state"], chat["stream"], len(agent_messages(fleet.ctx, chat["id"]))


def test_the_same_question_asked_again_after_it_was_answered_in_the_pane_comes_back(tmp_path):
    fleet = ProseFleet(tmp_path)
    fleet.tick([PROSE_PAGE])
    fleet.tick([])  # a clean pass: answered at the desk
    closed = get_item(fleet.ctx.db, f"chat:{PROSE_SESSION}")
    assert (closed["state"], closed["reason"]["code"]) == ("resolved_elsewhere", "answered_in_pane")
    fleet.tick([PROSE_PAGE])  # and asked again, word for word
    back = get_item(fleet.ctx.db, f"chat:{PROSE_SESSION}")
    assert (back["state"], back["stream"], back["reason"], back["ask"], back["since"]) == (
        "open", "rest", None, PROSE_ASK, ts(fleet.now))
    newest, first = agent_messages(fleet.ctx, back["id"])
    assert (newest["text"], newest["at"], first["text"]) == (PROSE_TEXT, ts(fleet.now), PROSE_TEXT)
    assert parse_ts(first["at"]) < parse_ts(newest["at"])
    fleet.tick([PROSE_PAGE])  # paged again while it waits: the one asking
    fleet.tick([PROSE_PAGE], new_pass=False)  # and the pass read again
    fleet.restart()
    fleet.tick([PROSE_PAGE])
    assert prose_chat(fleet) == ("open", "rest", 2)


def test_a_question_asked_again_after_a_close_by_hand_comes_back_only_by_a_pass_begun_after_the_close(tmp_path):
    # the chat's own evidence: it closed `Answered at the terminal`, so its question had left, and a pass begun after
    # that close that pages the key pages a new asking, whether or not any clean pass was noted for the location
    fleet = ProseFleet(tmp_path)
    fleet.tick([PROSE_PAGE])
    chat = get_item(fleet.ctx.db, f"chat:{PROSE_SESSION}")
    put_item(fleet.ctx.db, close(chat, "resolved_elsewhere", "answered_in_pane", fleet.now + 120, PROSE_TZ),
             fleet.now + 120, fleet.ctx.tag_key)
    fleet.tick([PROSE_PAGE])  # this pass began before the close: the question it pages is the one answered
    assert prose_chat(fleet) == ("resolved_elsewhere", None, 1)
    fleet.tick([PROSE_PAGE])
    fleet.tick([PROSE_PAGE])  # begun after it
    assert prose_chat(fleet) == ("open", "rest", 2)


def test_a_chat_put_down_with_its_question_still_on_screen_stays_down(tmp_path):
    fleet = ProseFleet(tmp_path)
    fleet.tick([PROSE_PAGE])
    put_down(fleet)
    for _ in range(3):
        fleet.tick([PROSE_PAGE])
    fleet.tick([PROSE_PAGE], new_pass=False)
    fleet.restart()
    fleet.tick([PROSE_PAGE])
    assert prose_chat(fleet) == ("done_for_now", None, 1)


def test_a_chat_put_down_comes_back_when_its_question_left_and_is_asked_again(tmp_path):
    fleet = ProseFleet(tmp_path)
    fleet.tick([PROSE_PAGE])
    put_down(fleet)
    fleet.tick([])  # the question left the pane: a chat out of the stream is not closed for it, but the pass is noted
    assert prose_chat(fleet) == ("done_for_now", None, 1)
    fleet.tick([PROSE_PAGE])
    assert prose_chat(fleet) == ("open", "rest", 2)
    put_down(fleet)  # and put down again while it shows: it stays down
    fleet.tick([PROSE_PAGE])
    fleet.tick([PROSE_PAGE])
    assert prose_chat(fleet) == ("done_for_now", None, 2)
    fleet.tick([])
    fleet.tick([PROSE_PAGE])  # a third asking
    assert prose_chat(fleet) == ("open", "rest", 3)
    keys = [row["source_key"] for row in fleet.ctx.db.execute("SELECT source_key FROM messages ORDER BY seq")]
    key = prose_page_of(fleet).key
    assert keys == [f"prose:{key}", f"prose:{key}:1", f"prose:{key}:2"]


def test_a_new_asking_is_at_its_own_time_whatever_page_was_once_stored_for_its_key(tmp_path):
    # a `page:` item stored before the fold gives the first asking its time, and no later one
    fleet = ProseFleet(tmp_path)
    page = prose_page_of(fleet)
    put_item(fleet.ctx.db, merge(None, shape_a_page(page, session=DEV_PROSE, positron_hosts=(), first_seen=T0 - 600)),
             T0 - 600, fleet.ctx.tag_key)
    fleet.tick([PROSE_PAGE])
    fleet.tick([])
    fleet.tick([PROSE_PAGE])
    newest, first = agent_messages(fleet.ctx, f"chat:{PROSE_SESSION}")
    assert (first["at"], newest["at"]) == (ts(T0 - 600), ts(fleet.now))
    put_down(fleet)
    fleet.tick([PROSE_PAGE])
    assert prose_chat(fleet) == ("done_for_now", None, 2)


def test_a_page_that_closed_before_the_fold_gives_its_questions_next_asking_the_folds_own_time(tmp_path):
    # a store carried over from before the fold: the page closed when its question left the pane, a clean pass was
    # noted since, and the same words are asked again. The asking is a new one, at the fold's time, stored once
    fleet = ProseFleet(tmp_path)
    page = prose_page_of(fleet)
    shaped = merge(None, shape_a_page(page, session=DEV_PROSE, positron_hosts=(), first_seen=T0 - 600))
    put_item(fleet.ctx.db, close(shaped, "resolved_elsewhere", "question_gone", T0 - 300, PROSE_TZ), T0 - 300,
             fleet.ctx.tag_key)
    fleet.tick([])  # a clean pass, begun after the page's first read
    fleet.tick([PROSE_PAGE])  # the fold
    folded_at = fleet.now
    fleet.tick([PROSE_PAGE])  # and the question still on screen at the next pass
    fleet.tick([PROSE_PAGE], new_pass=False)
    (message,) = agent_messages(fleet.ctx, f"chat:{PROSE_SESSION}")
    assert message["at"] == ts(folded_at)
    assert prose_chat(fleet) == ("open", "rest", 1)
    assert prose_waits(fleet) == {**NO_WAITS, "waiting": 1}  # one wait in the report, not two


def test_a_question_asked_again_between_two_others_comes_back(tmp_path):
    other = {**PROSE_PAGE, "question": "Which of the two paths should the fixture store keep?"}
    fleet = ProseFleet(tmp_path)
    fleet.tick([PROSE_PAGE])
    fleet.tick([])
    fleet.tick([other])
    fleet.tick([])
    fleet.tick([PROSE_PAGE])
    chat = get_item(fleet.ctx.db, f"chat:{PROSE_SESSION}")
    assert (chat["state"], chat["ask"], len(agent_messages(fleet.ctx, chat["id"]))) == ("open", PROSE_ASK, 3)


def test_a_page_that_does_not_bring_its_chat_back_joins_it_once_while_it_stays_on_screen(tmp_path):
    """CC-254: it asks nothing (J93), so the chat stays closed `Answered at the terminal`. That close told of the
    question before it, and made a new asking of the page at every pass, a thousand times in a row."""
    fleet = ProseFleet(tmp_path)
    fleet.tick([PROSE_PAGE])
    fleet.tick([])
    fleet.tick([AT_WORK])
    head = head_seq(fleet.ctx.db)
    for new_pass in (True, False, True):
        fleet.tick([AT_WORK], new_pass=new_pass)
    fleet.restart()
    fleet.tick([AT_WORK])
    assert prose_chat(fleet) == ("resolved_elsewhere", None, 2) and head_seq(fleet.ctx.db) == head
    fleet.tick([])  # it left the pane, and then stands there again: a message of its own, once
    fleet.tick([AT_WORK])
    fleet.tick([AT_WORK])
    assert prose_chat(fleet) == ("resolved_elsewhere", None, 3)


AT_WORK = {**PROSE_PAGE, "question": "The fixture store is at step four of nine."}
FOLLOWING = {**PROSE_PAGE, "question": "Which of the two paths should the fixture store keep?"}


def a_moment_after_a_card(tmp_path, pages):
    """The prose session's chat closed as answered at the terminal, a card of the session answered since, and 15 s
    later a pass that pages `pages`: they are taken for that card's own box (C1.8, "One row for one question"). Each
    pass here begins before the tick that reads it, as in life, and after the tick before."""
    fleet = ProseFleet(tmp_path)
    fleet.now += 45
    fleet.tick([PROSE_PAGE])
    fleet.tick([])
    session_item(fleet.ctx, "qna:0a0b0c0d0e0f", "poll", "question", PROSE_SESSION, ts(fleet.now), stream="blocking")
    fleet.tick([])
    fleet.now -= 15
    fleet.tick([], new_pass=False)  # the card stands 45 s after that pass, and is answered
    card = get_item(fleet.ctx.db, "qna:0a0b0c0d0e0f")
    put_item(fleet.ctx.db, close(card, "answered", "answered", fleet.now, PROSE_TZ, key="1", secs=3), fleet.now,
             fleet.ctx.tag_key)
    fleet.now -= 45  # and the next pass is read 15 s later, a minute after the last
    fleet.tick(pages)
    assert prose_chat(fleet) == ("resolved_elsewhere", None, 1 + len(pages))
    return fleet


def test_the_agents_next_question_a_moment_after_an_answer_comes_in_at_the_next_pass_as_one_message(tmp_path):
    fleet = a_moment_after_a_card(tmp_path, [FOLLOWING])
    asked_at = fleet.now
    fleet.engine._pages_wait = True  # another page of that pass waits for its reading (J91), so it is read again
    fleet.tick([FOLLOWING], new_pass=False)  # which shows nothing new: the page may be the card's box still
    assert prose_chat(fleet) == ("resolved_elsewhere", None, 2)
    fleet.tick([FOLLOWING])
    assert prose_chat(fleet) == ("open", "rest", 2)
    chat = get_item(fleet.ctx.db, f"chat:{PROSE_SESSION}")
    assert (chat["ask"], chat["since"]) == (FOLLOWING["question"], ts(asked_at))
    fleet.tick([])
    assert prose_chat(fleet) == ("resolved_elsewhere", None, 2)
    fleet.tick([FOLLOWING])  # and asked again after that
    assert prose_chat(fleet) == ("open", "rest", 3)


def test_a_question_under_a_newer_message_of_the_agents_brings_no_chat_back(tmp_path):
    fleet = a_moment_after_a_card(tmp_path, [FOLLOWING])
    chat = get_item(fleet.ctx.db, f"chat:{PROSE_SESSION}")
    replied = {**chat, "native": {**chat["native"], "kind": None},  # as a reply of the direct route leaves it
               "chat": {**chat["chat"], "last_agent_at": ts(fleet.now + 1)}}
    put_item(fleet.ctx.db, replied, fleet.now, fleet.ctx.tag_key)
    fleet.tick([FOLLOWING])
    assert prose_chat(fleet) == ("resolved_elsewhere", None, 2)


def test_a_question_that_another_page_of_its_session_followed_brings_no_chat_back_for_that_one(tmp_path):
    fleet = a_moment_after_a_card(tmp_path, [FOLLOWING, AT_WORK])  # the newest is the report under it
    head = head_seq(fleet.ctx.db)
    fleet.tick([FOLLOWING, AT_WORK])
    fleet.tick([FOLLOWING, AT_WORK])
    assert prose_chat(fleet) == ("resolved_elsewhere", None, 3) and head_seq(fleet.ctx.db) == head


def test_a_prose_question_joins_the_chat_a_session_already_has(tmp_path):
    fleet = ProseFleet(tmp_path)
    made = empty(shape_session_chat(PROSE_SESSION, DEV_PROSE, host="hera", route="conductor", binding=None,
                                    positron_hosts=()), fleet.now)
    put_item(fleet.ctx.db, made, fleet.now, fleet.ctx.tag_key)  # opened by John, empty and out of the stream
    fleet.tick([PROSE_PAGE])
    chat = get_item(fleet.ctx.db, f"chat:{PROSE_SESSION}")
    assert (chat["state"], chat["stream"], chat["ask"]) == ("open", "rest", PROSE_ASK)

def test_a_listed_sessions_notice_offers_its_chat(tmp_path):
    fleet = ProseFleet(tmp_path)
    failed = {**RAW, "stalled_sessions": [], "questions": [], "steward_alerts": [],
              "errors": [{"where": "local/dev-prose", "error": "session status is error"}],
              "session_ids": {"local/dev-prose": PROSE_SESSION}}
    fleet.minute += 1
    fleet.engine.sources = FakeSources(now=fleet.now, router_rows=[], stewards={}, sessions=fleet.sessions,
                                       state=StateView(fleet.minute, parse_pass(failed, PROSE_TZ), {}),
                                       state_changed=True)
    run(fleet.engine.tick())
    (item_id,) = open_ids(fleet.ctx)
    assert get_item(fleet.ctx.db, item_id)["escapes"]["chat"] == {"enabled": True, "via": "conductor", "reason": None}


# Fix round 1 of Task 6's review: a folded key stays folded whatever the session's substate (M11), and a reply of the
# direct route that asks a question is the chat's one message of that question.

REPLY_TEXT = ("Then the synchronous path stays the default.\n\n"
              "Shall I write that into the fixture store's **README**?")
# the same turn as the pane shows it: the emphasis rendered away, the line wrapped
REPLY_PAGE = {"where": "local/dev-prose", "status": "waiting",
              "question": "Then the synchronous path stays the default.\n\nShall I write that into the fixture\n"
                          "store's README?"}


def johns_answer_sent(fleet, transcript):
    """A send of the gateway's direct route to dev-prose, John's answer, `sent` and awaiting its reply, which every
    poll of its transcript gives as `transcript`."""
    conductor._POLL_FAILED.clear()  # kept by the process, by a send's id that other tests use too
    fleet.ctx.run = fake_runner({"transcript": transcript}, [])
    baseline = {"identity": {"session": PROSE_SESSION, "tool": "claude"}, "state": {"cursor": 1}}
    with txn(fleet.ctx.db):
        fleet.ctx.db.execute(
            "INSERT INTO conductor_sends (send_id, session_id, chat_id, op, prompt, baseline, sent_at, state, "
            "created_at) VALUES ('s-1', ?, ?, 'message', 'Durability first.', ?, ?, 'sent', ?)",
            (PROSE_SESSION, f"chat:{PROSE_SESSION}", json.dumps(baseline), fleet.now, fleet.now))


def test_a_folded_prose_question_stays_its_chats_when_its_session_enters_a_menu(tmp_path):
    # M11 of the whole-branch review, its first scenario restored for CC-9: the session idle, then in a menu, then idle
    # again; the question stays its chat's one message, and no `page:` item is made for it.
    fleet = ProseFleet(tmp_path)
    page = prose_page_of(fleet)
    for substate in ("idle-at-empty-prompt", "interactive-menu", "idle-at-empty-prompt"):
        fleet.sessions = {PROSE_SESSION: dataclasses.replace(DEV_PROSE, substate=substate)}
        fleet.tick([PROSE_PAGE])
        assert get_item(fleet.ctx.db, page.item_id) is None, substate
        assert open_ids(fleet.ctx) == [f"chat:{PROSE_SESSION}"], substate
    assert len(agent_messages(fleet.ctx, f"chat:{PROSE_SESSION}")) == 1


def test_a_reply_that_asks_again_is_its_questions_one_message(tmp_path):
    fleet = ProseFleet(tmp_path)
    fleet.tick([PROSE_PAGE])
    johns_answer_sent(fleet, {"outcome": "completed", "content": REPLY_TEXT})
    # The reply matched by a tick that reads no new pass: this fleet's passes begin after their ticks, and a clean pass
    # begun after the reply would end its window (N1 of Task 6's second re-review), which a pass that pages it does not.
    fleet.tick([PROSE_PAGE], new_pass=False)
    fleet.tick([REPLY_PAGE])  # and paged by the scanner
    reply_page = prose_page_of(fleet, REPLY_PAGE)
    chat = get_item(fleet.ctx.db, f"chat:{PROSE_SESSION}")
    texts = [m["text"] for m in agent_messages(fleet.ctx, chat["id"])]
    assert texts == [REPLY_TEXT, PROSE_TEXT]
    assert (chat["native"]["location"], chat["native"]["kind"], chat["native"]["dedupe_key"]) == (
        "local/dev-prose", "question", reply_page.key)
    fleet.sessions = {PROSE_SESSION: dataclasses.replace(DEV_PROSE, substate="interactive-menu")}
    fleet.tick([REPLY_PAGE])  # the page key is the chat's whatever the substate
    assert open_ids(fleet.ctx) == [chat["id"]]
    assert len(agent_messages(fleet.ctx, chat["id"])) == 2


def test_a_prose_question_paged_while_johns_answer_awaits_its_reply_waits_for_it(tmp_path):
    fleet = ProseFleet(tmp_path)
    fleet.tick([PROSE_PAGE])
    johns_answer_sent(fleet, {"outcome": "pending", "state": {"cursor": 2}})
    fleet.tick([REPLY_PAGE])  # paged before the reply is matched: nothing yet
    assert open_ids(fleet.ctx) == [f"chat:{PROSE_SESSION}"]
    assert len(agent_messages(fleet.ctx, f"chat:{PROSE_SESSION}")) == 1
    fleet.ctx.run = fake_runner({"transcript": {"outcome": "completed", "content": REPLY_TEXT}}, [])
    fleet.tick([REPLY_PAGE])  # the reply matched after the pages were registered
    fleet.tick([REPLY_PAGE])
    assert [m["text"] for m in agent_messages(fleet.ctx, f"chat:{PROSE_SESSION}")] == [REPLY_TEXT, PROSE_TEXT]
    assert open_ids(fleet.ctx) == [f"chat:{PROSE_SESSION}"]


@pytest.mark.parametrize("state, there", [("sending", False), ("sent", True)])
def test_a_prose_question_waits_for_no_reply_to_the_gateways_own_goal_resume(tmp_path, state, there):
    """No reply is ever matched to that command, whose send reads `sent` for an hour (CC-247's review): the question
    that the goal ended its next turn with stayed out of the Inbox as long, and the goal blocked."""
    fleet = ProseFleet(tmp_path)
    with txn(fleet.ctx.db):
        fleet.ctx.db.execute(
            "INSERT INTO conductor_sends (send_id, session_id, chat_id, op, prompt, baseline, sent_at, state, "
            "created_at) VALUES ('s-1', ?, ?, ?, ?, '{}', ?, ?, ?)",
            (PROSE_SESSION, f"chat:{PROSE_SESSION}", SEND_OP, RESUME, fleet.now, state, fleet.now))
    fleet.tick([PROSE_PAGE])
    assert (open_ids(fleet.ctx) == [f"chat:{PROSE_SESSION}"]) is there
    if there:
        assert get_item(fleet.ctx.db, f"chat:{PROSE_SESSION}")["ask"] == PROSE_ASK


# The report's waits at idle prose questions (design §4.5, §16.1, §16.2), from the fold to the report: a prose question
# is a message of its session's chat, so its wait is read from the chat's messages and its leaving the stream.

from agent_inbox.health import measurements
from agent_inbox.model import blank_message
from agent_inbox.store import put_message

NO_WAITS = {"count": 0, "median_s": None, "p90_s": None, "waiting": 0}


def prose_waits(fleet):
    return measurements(fleet.ctx.db, fleet.now + 1, 14)["prose_waits"]


def test_a_folded_prose_question_is_counted_while_it_waits_and_once_it_was_answered_in_the_pane(tmp_path):
    fleet = ProseFleet(tmp_path)
    assert prose_waits(fleet) == NO_WAITS
    fleet.tick([PROSE_PAGE])
    assert prose_waits(fleet) == {**NO_WAITS, "waiting": 1}
    fleet.tick([PROSE_PAGE])
    assert prose_waits(fleet) == {**NO_WAITS, "waiting": 1}  # one question, however many passes page it
    fleet.tick([])  # a clean pass, two minutes after the fold
    assert get_item(fleet.ctx.db, f"chat:{PROSE_SESSION}")["reason"]["code"] == "answered_in_pane"
    assert prose_waits(fleet) == {"count": 1, "median_s": 120, "p90_s": 120, "waiting": 0}


def test_a_prose_questions_wait_ends_at_johns_next_message_in_its_chat(tmp_path):
    fleet = ProseFleet(tmp_path)
    fleet.tick([PROSE_PAGE])
    answer = blank_message(f"chat:{PROSE_SESSION}", "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "john", ts(fleet.now + 90))
    answer.update(via="app", text="Durability first.")
    with txn(fleet.ctx.db):
        put_message(fleet.ctx.db, answer, fleet.now + 90, "turn:app:7c1e2b9a40d3:x", False)
    fleet.now += 600  # the chat is still in the stream: its question waits no longer all the same
    assert prose_waits(fleet) == {"count": 1, "median_s": 90, "p90_s": 90, "waiting": 0}


def test_each_asking_of_a_question_asked_again_has_its_own_wait(tmp_path):
    fleet = ProseFleet(tmp_path)
    fleet.tick([PROSE_PAGE])
    fleet.tick([])  # answered at the desk a minute on
    fleet.tick([PROSE_PAGE])  # asked again: the chat is open once more, and its first asking's wait is still its own
    assert prose_waits(fleet) == {"count": 1, "median_s": 60, "p90_s": 60, "waiting": 1}
    fleet.tick([])
    assert prose_waits(fleet) == {"count": 2, "median_s": 60, "p90_s": 60, "waiting": 0}


def test_a_question_that_the_sessions_next_question_overtakes_waits_no_longer(tmp_path):
    # answered where no pass saw it leave: the session's next message in the chat ends its wait
    fleet = ProseFleet(tmp_path)
    fleet.tick([PROSE_PAGE])
    fleet.tick([{**PROSE_PAGE, "question": "Which of the two paths should the fixture store keep?"}])
    assert prose_waits(fleet) == {"count": 1, "median_s": 60, "p90_s": 60, "waiting": 1}


def test_a_chat_put_down_with_done_for_now_ends_its_questions_wait(tmp_path):
    fleet = ProseFleet(tmp_path)
    fleet.tick([PROSE_PAGE])
    chat = get_item(fleet.ctx.db, f"chat:{PROSE_SESSION}")
    put_item(fleet.ctx.db, close(chat, "done_for_now", "done_for_now", fleet.now + 45, PROSE_TZ), fleet.now + 45,
             fleet.ctx.tag_key)
    fleet.now += 600
    assert prose_waits(fleet) == {"count": 1, "median_s": 45, "p90_s": 45, "waiting": 0}


def test_a_page_stored_before_the_fold_is_counted_once_as_its_chats_question(tmp_path):
    # the stored `page:` item closes superseded when its question joins the chat: the question is the chat's
    # message from then on, at the page's own first read, and the page's close is no answer
    fleet = ProseFleet(tmp_path)
    page = prose_page_of(fleet)
    first_read = fleet.now - 600
    put_item(fleet.ctx.db, merge(None, shape_a_page(page, session=DEV_PROSE, positron_hosts=(), first_seen=first_read)),
             first_read, fleet.ctx.tag_key)
    fleet.tick([PROSE_PAGE])
    assert get_item(fleet.ctx.db, page.item_id)["reason"]["code"] == "superseded"
    assert prose_waits(fleet) == {**NO_WAITS, "waiting": 1}
    fleet.tick([])
    assert prose_waits(fleet) == {"count": 1, "median_s": 720, "p90_s": 720, "waiting": 0}  # from its first read
