# gateway/tests/test_declared_answer.py
"""A declared poll's answer (phase 2D, Task 10; contracts C3.1, C3.3, C7.3, C8.6, C8.12's "The answer"; G-20): the
chosen option's label typed into the session by the direct route, once, under the session's lock, and only while the
response that asked is still the session's last, as one `question` read proves it whatever the 10 s pace; the receipt
and the item by C8.12's table of the send, row for row; nothing typed where John has written to the session since the
question (the coordinator's ruling 3 on the plan), the answer then ending as the hold that his message's close drops;
the session's reply joining its chat only where the store holds one; and an answer from a notification going the same
way, not held."""
import asyncio
import dataclasses
import json
import sqlite3
import uuid

import pytest

from agent_inbox import redelivery
from agent_inbox.api import ha, writes
from agent_inbox.api.app import build_app
from agent_inbox.clock import ts
from agent_inbox.engine import Engine
from agent_inbox.executors import conductor, declared, steward
from agent_inbox.lifecycle import close
from agent_inbox.readers.catalog import Catalog, HostState
from agent_inbox.readers.transcripts import LAUNCHER_FAILED
from agent_inbox.executors.declared import settle_cut_off
from agent_inbox.receipts import line_receipt, record_receipt, with_receipt
from agent_inbox.redelivery import DELAYS_S, read_waits
from agent_inbox.server import startup
from agent_inbox.sources import Output
from agent_inbox.store import get_item, put_item, txn
from tests.fakes import FakeSources
from tests.helpers import (CTX_NOW, blocking_chat, client_for, enrol, fake_runner, ha_ctx, ha_due, make_ctx, run,
                           settled, signed)
from tests.helpers import scripted_polls  # noqa: F401  (autouse: this file scripts what a poll answers)

# Test helpers
from tests.test_conductor_route import LISTED, NOT_FOUND, STATUS, answering, failed, relisted   # that file's runner, and its failed exits
from tests.test_claudenative import CLAUDE_ID, asst, prompt, text as said_block
from tests.test_claudenative import write as write_transcript
from tests.test_declared_accept import ARES, ARGV, BODY, HERA_UP, SESSIONS, declare, moved, said, verdict_of
from tests.test_declared_accept import no_judging_failed  # noqa: F401  (autouse here too: no judging of this file fails)
from tests.test_declared_chat import CHAT
from tests.test_declared_leave import GONE, READS, johns_message_sent, stood
from tests.test_declared_leave import no_evidence_failed  # noqa: F401  (autouse here too: no evidence of this file fails)
from tests.test_ha_dispatch import dispatch_failures, never_begun, press, tapped   # a card's button, its tap awaited to its task's end, and an answer accepted with no task
from tests.test_redelivery import act, notices, turn          # a look of the tries' loop, and a notice's two acts
from tests.test_steward_answers import Readings, cut_off, no_waits  # noqa: F401  (a reader of transcripts, an executor at work cancelled as a shutdown would, and a fixture)

# The tests whose executor is made to fail, each with the events that say so (`tests.test_declared_accept`'s guard).
FAILED = {"test_an_answer_from_a_notification_whose_executor_fails_is_settled_at_once": ["ha.dispatch_failed"],
          "test_a_settle_that_fails_too_is_kept_and_made_again_at_the_next_look": ["ha.dispatch_failed", "ha.settle_failed"],
          "test_an_answer_from_a_notification_whose_first_write_fails_leaves_its_item_open_at_once": ["ha.dispatch_failed"]}

IDENTITY = {"session": ARES, "tool": "claude"}
SENT = {"success": True, "tagged": False, "submitted": True}
SEND_ARGV = ["session", "send", "--json", "--no-tag", "--message-file", "-", "--no-wait", "--require-input-prompt", "--", ARES]

def accept_poll(ctx, tmp_path, *, sent=SENT, version="v1"):
    """C8.12's example accepted on `ctx`, its response standing: `(made, item)`. The context's sources are made the
    engine's FakeSources, so that the executor's check reads what the test sets; its runner answers the launcher's
    `identity` and `transcript` and agent-deck's send with `sent`, each call recorded in `ctx.calls`; `ctx.engine` is
    the engine, the hold manager attached to it. The record is declared 6 s before the context's clock and said 2 s
    before it, and accepted by a tick where that clock stands; `version` is the response's, None for a session whose
    `session output` carries none, a Pi session's."""
    now = ctx.clock.now()
    ctx.sources = sources = FakeSources(now=now, sessions=dict(SESSIONS), hosts=dict(HERA_UP), stewards={}, spool=tmp_path / "spool")
    ctx.engine = Engine(ctx, sources)
    ctx.holds.attach(ctx.engine)
    made = declare(sources.spool().path, ARGV, now=now - 6)
    said(sources, BODY, at=now - 2, version=version); run(ctx.engine.tick())
    ctx.calls = []
    ctx.run = answering(ctx.calls, identity=IDENTITY, sent=sent)
    return made, get_item(ctx.db, "ask:" + made["id"])

def declared_poll(tmp_path, *, sent=SENT, version="v1"):
    """C8.12's example accepted on a context made with the fixture fleet, its response standing (`accept_poll`):
    `(ctx, made, item)`, accepted at CTX_NOW, where the context's clock stands; `ctx.device` is an enrolled device."""
    ctx = make_ctx(tmp_path / "state", with_fixture_fleet=True)
    made, item = accept_poll(ctx, tmp_path, sent=sent, version=version)
    ctx.device = enrol(ctx)
    return ctx, made, item

def answer(ctx, item, choice, *, hold_ms=0, settle=True, **over):
    """The item answered through the signed API by `ctx.device`: `(status, body)`. For a 202 the answer's outcome is
    waited for (`helpers.settled`) unless `settle` is false. The answer's id is kept as `ctx.answer_id`."""
    ctx.answer_id = str(uuid.uuid4())
    body = {"answer_id": ctx.answer_id, "choice": choice, "condition": None, "display_digest": item["display_digest"],
            "given_at": ts(ctx.clock.now()), "hold_ms": hold_ms, "outbox": False, "path": "screen", **over}

    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", f"/v1/items/{item['id']}/answer", body=json.dumps(body).encode(),
                             keyid=ctx.device + ".sig", scalar=1, created=int(ctx.clock.now()))
            got = await r.json()
            if r.status == 202 and settle:
                await settled(ctx, ctx.device, ctx.answer_id)
            return r.status, got
    return run(go())

def again(ctx, n):
    """One more poll of ARES's on the same context, its n-th: declared at CTX_NOW + 20 n, said 4 s later and accepted
    a second after that, on both clocks: `(made, item)`."""
    t = CTX_NOW + 20 * n
    made = declare(ctx.sources.spool().path, ARGV, now=t)
    said(ctx.sources, BODY, at=t + 4, version=f"v{n}", request=f"r{n}", message=f"m{n}")
    ctx.clock.t = ctx.sources.now = t + 5
    run(ctx.engine.tick())
    return made, get_item(ctx.db, "ask:" + made["id"])

def sends(ctx):
    """Each `session send` made, as its words after the program and its stdin."""
    return [(argv[1:], stdin) for argv, stdin in ctx.calls if "send" in argv]

def receipt(ctx):
    """The receipt of the last answer, from its row of `answers`."""
    return json.loads(ctx.db.execute("SELECT receipt FROM answers WHERE answer_id = ?", (ctx.answer_id,)).fetchone()["receipt"])

def now_item(ctx, item):
    return get_item(ctx.db, item["id"])

async def unlisted(ctx, session_id):
    """The context's catalog read again from a listing of agent-deck's that no longer holds `session_id`."""
    listed = [row for row in LISTED if row["id"] != session_id]
    catalog = Catalog(ctx.cfg, ctx.clock, run=fake_runner({("list",): listed, ("conductor", "status"): STATUS}, []))
    await catalog.refresh_local()
    await catalog.refresh_conductors()
    ctx.catalog = catalog


def test_the_chosen_options_label_is_typed_verbatim_and_the_item_is_answered(tmp_path):
    ctx, made, item = declared_poll(tmp_path)
    status, _ = answer(ctx, item, "B")
    assert status == 202 and sends(ctx) == [(SEND_ARGV, "Hold")]              # the label as the item serves it, and nothing with it
    after = now_item(ctx, item)
    assert (after["state"], after["stream"], after["reason"]["code"]) == ("answered", None, "answered")
    assert after["reason"]["text"] == "Answered B · 0 s"         # counted from the tap, as any answer of the app's
    assert (receipt(ctx)["state"], receipt(ctx)["text"]) == ("recorded", "✓ Recorded") and after["answer"]["receipt"] == receipt(ctx)
    row = ctx.db.execute("SELECT op, prompt, item_id, chat_id, state FROM conductor_sends").fetchone()
    assert tuple(row) == ("answer", "Hold", item["id"], CHAT, "sent")
    assert verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW    # its declaration ended with it, in the outcome's own write

def test_the_held_and_sending_lines_are_an_answers(tmp_path):
    ctx, made, item = declared_poll(tmp_path)
    status, body = answer(ctx, item, "B", hold_ms=3000, settle=False)
    assert (status, body["receipt"]["state"], body["receipt"]["text"]) == (202, "held", f"Answered B · {item['asker']['title']} · Undo")
    seen = []                                                    # the receipt as it stands while agent-deck is called
    typed = ctx.run

    async def watching(argv, **kw):
        if "send" in argv:
            seen.append(receipt(ctx)["text"])
        return await typed(argv, **kw)
    ctx.run = watching
    run(ctx.holds.tick(CTX_NOW + 4))
    assert seen == ["Sending B"] and sends(ctx) == [(SEND_ARGV, "Hold")]

REFUSED = {"condition_not_allowed": dict(condition="only on hera"), "invalid_choice": dict(choice="C"),
           "item_changed": dict(display_digest="0" * 64), "risky_path": dict(path="swipe"), "risky_outbox": dict(outbox=True)}

@pytest.mark.parametrize("code", sorted(REFUSED))
def test_the_answer_calls_own_checks_refuse_before_anything_is_held(tmp_path, code):
    ctx, made, item = declared_poll(tmp_path)                    # a protected item: the swipe and the outbox are refused
    over = dict(REFUSED[code])
    status, body = answer(ctx, item, over.pop("choice", "A"), **over)
    assert status != 202 and body["error"]["code"] == code
    assert sends(ctx) == [] and ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0 and now_item(ctx, item)["state"] == "open"

def test_the_kill_switch_and_heras_reach_refuse_before_anything(tmp_path):
    ctx, made, item = declared_poll(tmp_path / "off")
    ctx.cfg.kill_switch_path.touch()
    status, body = answer(ctx, item, "A")
    assert (status, body["error"]["code"]) == (503, "writes_disabled")
    down, _, item2 = declared_poll(tmp_path / "unreachable")
    down.catalog.set_hosts({"hera": HostState(False, CTX_NOW - 600, None)})
    status, body = answer(down, item2, "A")
    assert (status, body["error"]["code"], body["error"]["args"]["host"]) == (503, "host_unreachable", "hera")
    for each in (ctx, down):
        assert sends(each) == [] and each.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0

def test_the_label_is_not_typed_once_the_session_moved_on(tmp_path):
    ctx, made, item = declared_poll(tmp_path)
    moved(ctx.sources, GONE)                                     # John typed in the pane a moment before
    answer(ctx, item, "A")
    after = now_item(ctx, item)
    assert sends(ctx) == [] and ctx.calls == []                  # nothing of C8.6's own was begun: no identity, no baseline
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "changed")
    assert receipt(ctx)["text"] == "That question changed or was answered locally. No input sent."
    assert (after["state"], after["stream"], after["reason"]["code"]) == ("refused", None, "refused")
    assert verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW    # its question gone: the declaration ended with the refusal
    row = ctx.db.execute("SELECT op, state, baseline FROM conductor_sends").fetchone()
    assert tuple(row) == ("answer", "refused", None)             # the send's own row says so too

def test_a_declaration_that_ended_meanwhile_is_the_response_changed(tmp_path):
    ctx, made, item = declared_poll(tmp_path)
    status, _ = answer(ctx, item, "A", hold_ms=3000, settle=False)
    assert status == 202
    with ctx.db:                                                 # as an acceptance that superseded it would end it
        ctx.db.execute("UPDATE declarations SET ended_at = ? WHERE id = ?", (CTX_NOW + 1, made["id"]))
    ctx.sources.calls.clear()
    run(ctx.holds.tick(CTX_NOW + 4))
    assert sends(ctx) == [] and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "changed")
    assert not [call for call in ctx.sources.calls if call[0] in READS]      # no read is spent on a question that is gone
    assert (now_item(ctx, item)["state"], now_item(ctx, item)["stream"]) == ("refused", None)

def test_a_later_answer_to_an_item_whose_question_is_gone_is_already_answered(tmp_path):
    ctx, made, item = declared_poll(tmp_path)                    # F3 of the review: C8.12's `changed` row closed it, `refused`
    moved(ctx.sources, GONE)                                     # out of the stream, its declaration ended
    answer(ctx, item, "A")
    gone = now_item(ctx, item)
    assert (gone["state"], gone["stream"], gone["display_digest"]) == ("refused", None, item["display_digest"])
    holds = ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0]
    first = ctx.answer_id
    status, body = answer(ctx, gone, "B", hold_ms=3000, settle=False)        # another device's stale screen, or an outbox entry
    assert (status, body["error"]["code"], body["error"]["reason"]) == (409, "already_answered", "Already answered at the terminal.")
    assert body["winner"] == {"by": "unknown", "device_id": None, "via": None, "choice": None, "at": gone["reason"]["at"]}
    assert ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == holds and now_item(ctx, item) == gone      # nothing held, nothing moved
    assert ctx.db.execute("SELECT COUNT(*) FROM answers WHERE answer_id != ?", (first,)).fetchone()[0] == 0

def test_a_moved_version_under_the_same_response_still_types_the_label(tmp_path):
    ctx, made, item = declared_poll(tmp_path)
    said(ctx.sources, BODY, at=CTX_NOW - 2, version="v2")        # a hook's record: another version under the same r1 and m1
    answer(ctx, item, "A")
    assert sends(ctx) == [(SEND_ARGV, "Push now")] and now_item(ctx, item)["state"] == "answered"
    assert json.loads(verdict_of(ctx, made["id"])["response"])["content_version"] == "v2"

def test_the_response_is_read_under_the_lock_whatever_the_10_s_pace(tmp_path):
    ctx, made, item = declared_poll(tmp_path)                    # the accepting `question` read was made 0 s ago
    ctx.sources.calls.clear()
    answer(ctx, item, "A")
    assert [call[0] for call in ctx.sources.calls if call[0] in READS] == ["output", "identity", "question"]
    assert len(sends(ctx)) == 1 and [argv[2] for argv, _ in ctx.calls][:2] == ["output", "send"]   # then the send's own, then the send
    quiet, _, item2 = declared_poll(tmp_path / "unchanged")
    stood(quiet.sources); quiet.sources.calls.clear()
    answer(quiet, item2, "A")
    assert [call[0] for call in quiet.sources.calls if call[0] in READS] == ["output"] and len(sends(quiet)) == 1   # `unchanged`: it stands

def test_a_session_whose_output_carries_no_version_gets_the_question_read_at_the_answer(tmp_path):
    ctx, made, item = declared_poll(tmp_path / "at_work", version=None)      # a Pi session's read: no version (F1 of the review)
    ctx.sources.transcripts[ARES] = dict(GONE)                   # its last response the same, by time and content; the session at work
    ctx.sources.calls.clear()
    answer(ctx, item, "A")
    assert [call[0] for call in ctx.sources.calls if call[0] in READS] == ["output", "identity", "question"]    # the tick's shortcut is not the answer's
    assert sends(ctx) == [] and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "changed")
    assert (now_item(ctx, item)["state"], now_item(ctx, item)["stream"]) == ("refused", None)
    quiet, _, item2 = declared_poll(tmp_path / "stands", version=None)
    quiet.sources.calls.clear()
    answer(quiet, item2, "A")                                    # and where that read says the response stands, the label goes
    assert [call[0] for call in quiet.sources.calls if call[0] in READS] == ["output", "identity", "question"]
    assert sends(quiet) == [(SEND_ARGV, "Push now")] and now_item(quiet, item2)["state"] == "answered"
    held, _, item3 = declared_poll(tmp_path / "held", version=None)
    held.sources.transcripts[ARES] = {"outcome": "held", "reason": "x"}
    answer(held, item3, "A")                                     # a read that proves nothing sends nothing
    assert sends(held) == [] and (receipt(held)["code"], now_item(held, item3)["state"]) == ("not_sent", "open")

def test_a_context_with_no_sources_types_nothing(tmp_path):
    ctx, made, item = declared_poll(tmp_path)
    ctx.sources = None                                           # nothing to read the response by: no evidence that it stands (M21)
    answer(ctx, item, "A")
    assert sends(ctx) == [] and ctx.calls == [] and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "not_sent")
    assert (now_item(ctx, item)["state"], verdict_of(ctx, made["id"])["ended_at"]) == ("open", None)

UNPROVED = {"question_held": lambda s: s.transcripts.update({ARES: {"outcome": "held", "reason": "x"}}),
            "launcher_failed": lambda s: s.transcripts.update({ARES: dict(LAUNCHER_FAILED)}),
            "output_failed": lambda s: s.outputs.update({ARES: Output("failed")}),
            "identity_failed": lambda s: s.identities.update({ARES: None})}

@pytest.mark.parametrize("read", sorted(UNPROVED))
def test_reads_that_prove_nothing_send_nothing_and_put_the_item_back(tmp_path, read):
    ctx, made, item = declared_poll(tmp_path)
    back = {**item["marks"], "returned": True}                   # an item that came back once after Mark read (rule 8)
    item = put_item(ctx.db, {**item, "marks": back}, CTX_NOW, ctx.tag_key)
    said(ctx.sources, BODY, at=CTX_NOW - 2, version="v2"); UNPROVED[read](ctx.sources)
    answer(ctx, item, "A")
    after = now_item(ctx, item)
    assert sends(ctx) == [] and (receipt(ctx)["state"], receipt(ctx)["code"], receipt(ctx)["text"]) == ("refused", "not_sent", "Not sent")
    assert (after["state"], after["stream"], after["reason"]) == ("open", "blocking", None)
    assert after["marks"]["returned"] is True                    # put back as it was: it comes back no second time
    assert verdict_of(ctx, made["id"])["ended_at"] is None       # its question stands: it can be answered again
    stood(ctx.sources); ctx.sources.identities.clear()           # and it is, once a read proves the response again
    said(ctx.sources, BODY, at=CTX_NOW - 2, version="v2")
    assert answer(ctx, after, "B")[0] == 202
    assert sends(ctx) == [(SEND_ARGV, "Hold")] and now_item(ctx, item)["state"] == "answered"

# C8.12's table of the send, row for row; its fourth row, the response changed, is the moved-on test above.
@pytest.mark.parametrize("sent, state, code, text, item_state", [
    (SENT, "recorded", None, "✓ Recorded", "answered"),                                                          # sent
    ({"success": True, "tagged": False, "delivery": "queued"}, "uncertain", None, "Uncertain: check the session", "uncertain"),   # queued
    (failed(1, {"success": False, "delivery": "composer_blocked", "error": "input prompt unavailable; no keys typed"}),
     "refused", "not_sent", "Not sent", "open"),                                                                 # nothing typed
    (failed(1, {"success": False, "delivery": "menu_open", "error": "interactive menu open; no keys typed"}),
     "refused", "not_sent", "Not sent", "open"),                                                                 # nothing typed
    (failed(2, NOT_FOUND), "refused", "not_sent", "Not sent", "open"),                                           # nothing typed
    ({"success": True, "tagged": True, "submitted": True}, "uncertain", None, "Uncertain: check the session", "uncertain"),      # any other
    (failed(1, {"success": False, "delivery": "typed_not_submitted", "error": "Enter lost"}),
     "uncertain", None, "Uncertain: check the session", "uncertain")])                                           # any other
def test_c8_12s_table_of_the_send(tmp_path, sent, state, code, text, item_state):
    ctx, made, item = declared_poll(tmp_path, sent=sent)
    answer(ctx, item, "B")
    after = now_item(ctx, item)
    assert (receipt(ctx)["state"], receipt(ctx)["code"], receipt(ctx)["text"]) == (state, code, text)
    assert after["state"] == item_state and len(sends(ctx)) == 1 and after["answer"]["receipt"] == receipt(ctx)
    if item_state == "open":
        assert (after["stream"], after["reason"]) == ("blocking", None)      # back in its run
        assert verdict_of(ctx, made["id"])["ended_at"] is None               # and its declaration stands
    if item_state == "uncertain":
        assert (after["stream"], after["reason"]["text"]) == ("blocking", "Uncertain: check the session")

@pytest.mark.parametrize("sent, state, text", [
    (SENT, "answered", "✓ Recorded"),
    ({"success": True, "tagged": False, "delivery": "queued"}, "uncertain", "Uncertain: check the session")])
def test_a_label_that_the_sessions_record_shows_late_is_settled_by_agent_decks_answer(tmp_path, no_waits, sent, state, text):
    ctx, made, item = declared_poll(tmp_path, sent=sent)         # a session whose own transcript the gateway reads
    record = lambda *more: write_transcript(tmp_path / "claude", [prompt(), asst(said_block("Done."), stop="end_turn"), *more])
    ctx.catalog._local[ARES] = dataclasses.replace(ctx.catalog._local[ARES], claude_session_id=CLAUDE_ID, transcript_path=str(record()))
    ctx.pinative = Readings(claude_roots=(tmp_path / "claude",))
    answer(ctx, item, "B")
    row = ctx.db.execute("SELECT state, baseline FROM conductor_sends").fetchone()
    assert json.loads(row["baseline"])["state"]["after"]     # the record was read before the send
    assert (row["state"], conductor.watched(row["baseline"])) == ("sent", None)        # and no watch is kept, as a steward's line has
    assert (now_item(ctx, item)["state"], receipt(ctx)["text"], len(sends(ctx))) == (state, text, 1)
    record(prompt("Hold"))                                       # shown now, after the confirmation's bound
    ctx.clock.t = ctx.sources.now = CTX_NOW + 20
    run(ctx.engine.tick())
    assert (now_item(ctx, item)["state"], receipt(ctx)["text"], len(sends(ctx))) == (state, text, 1)

def test_a_session_stopped_or_gone_at_the_send_is_not_sent(tmp_path):
    ctx, made, item = declared_poll(tmp_path / "stopped")
    status, _ = answer(ctx, item, "A", hold_ms=3000, settle=False)

    async def go():                                              # the listing shows it stopped inside the hold
        await relisted(ctx, others={ARES: {"status": "stopped"}})     # the catalog read again, ARES's row `stopped`
        await ctx.holds.tick(CTX_NOW + 4)
    run(go())
    assert sends(ctx) == [] and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "not_sent")
    assert now_item(ctx, item)["state"] == "open"                # rule 5 closes it `session_ended` at the next tick, not the answer
    gone, _, item2 = declared_poll(tmp_path / "gone")
    answer(gone, item2, "A", hold_ms=3000, settle=False)
    gone.sources.calls.clear()

    async def go():                                              # the listing holds it no longer
        await unlisted(gone, ARES)
        await gone.holds.tick(CTX_NOW + 4)
    run(go())
    assert sends(gone) == [] and gone.calls == [] and gone.sources.calls == []                   # nothing read, nothing run
    assert gone.db.execute("SELECT COUNT(*) FROM conductor_sends").fetchone()[0] == 0            # and no send begun
    assert (receipt(gone)["state"], receipt(gone)["code"], now_item(gone, item2)["state"]) == ("refused", "not_sent", "open")

def test_an_answer_settled_while_its_send_waited_for_the_sessions_lock_types_nothing(tmp_path):
    ctx, made, item = declared_poll(tmp_path)
    answer(ctx, item, "A", hold_ms=3000, settle=False)
    uncertain = line_receipt("uncertain", None, CTX_NOW + 4, ctx.cfg.tz)

    async def go():
        async with ctx.locks.lock(ARES):                         # another send to the session holds its lock
            due = asyncio.create_task(ctx.holds.tick(CTX_NOW + 4))
            for _ in range(20):                                  # the hold applied, its send's row written, the send at the lock
                await asyncio.sleep(0)
            assert now_item(ctx, item)["state"] == "sending"
            assert ctx.db.execute("SELECT state FROM conductor_sends").fetchone()["state"] == "sending"
            with txn(ctx.db):                                    # and the answer is settled meanwhile, as a failure's settle leaves one
                stored = now_item(ctx, item)
                put_item(ctx.db, with_receipt(close(stored, "uncertain", "uncertain", CTX_NOW + 4, ctx.cfg.tz), ctx.device, ctx.answer_id,
                                              uncertain), CTX_NOW + 4, ctx.tag_key)
                record_receipt(ctx.db, ctx.device, ctx.answer_id, uncertain)
        await due
    run(go())
    assert sends(ctx) == [] and receipt(ctx) == uncertain        # read again just before agent-deck is called: no longer wanted
    assert (now_item(ctx, item)["state"], now_item(ctx, item)["answer"]["receipt"]) == ("uncertain", uncertain)
    assert tuple(ctx.db.execute("SELECT state FROM conductor_sends").fetchone()) == ("refused",)

def test_the_label_is_never_sent_again(tmp_path):
    ctx, made, item = declared_poll(tmp_path, sent={"success": True, "tagged": False, "delivery": "queued"})
    answer(ctx, item, "B")
    assert now_item(ctx, item)["state"] == "uncertain" and len(sends(ctx)) == 1
    for t in (20, 40, 700):
        ctx.clock.t = ctx.sources.now = CTX_NOW + t
        run(ctx.engine.tick())
    run(Engine(ctx, ctx.sources).tick())                         # nor at a new start
    assert len(sends(ctx)) == 1 and now_item(ctx, item)["state"] == "uncertain"

def test_no_refusal_of_it_counts_toward_the_sessions_pause(tmp_path):
    ctx, made, item = declared_poll(tmp_path)
    for n in range(5):                                           # five answers refused `changed`, each on a declared poll of ARES's
        if n:
            made, item = again(ctx, n)
        moved(ctx.sources, GONE)
        answer(ctx, item, "A")
        assert receipt(ctx)["code"] == "changed"
    assert ctx.switches.target_paused(ARES, ctx.clock.now()) is False

def test_the_sessions_reply_joins_its_chat_only_where_the_store_holds_one(tmp_path):
    for case in ("no_chat", "a_chat"):
        ctx, made, item = declared_poll(tmp_path / case)
        if case == "a_chat":
            blocking_chat(ctx)                                   # helpers': ARES's chat, stored
        answer(ctx, item, "B")
        ctx.run = answering(ctx.calls, identity=IDENTITY, transcript={"outcome": "completed", "content": "Holding."})
        ctx.clock.t = ctx.sources.now = CTX_NOW + 10
        run(ctx.engine.tick())                                   # the route matches the reply to the send's row
        assert ctx.db.execute("SELECT state FROM conductor_sends").fetchone()["state"] == "replied", case
        johns = ctx.db.execute("SELECT COUNT(*) FROM messages WHERE json_extract(data, '$.from') = 'john'").fetchone()[0]
        agents = ctx.db.execute("SELECT COUNT(*) FROM messages WHERE chat_id = ?", (CHAT,)).fetchone()[0]
        assert johns == 0, case                                  # the label is no message of John's
        assert (agents, get_item(ctx.db, CHAT) is not None) == ((1, True) if case == "a_chat" else (0, False)), case
        assert now_item(ctx, item)["state"] == "answered", case  # a steward answer's settle is not run on it

@pytest.mark.parametrize("state, code, back", [("resolved_elsewhere", "superseded", True),      # out of the stream for the poll: its answer's reply brings it back
                                               ("done_for_now", "done_for_now", False),          # put down by John: a label is no ask of his
                                               ("resolved_elsewhere", "answered_in_pane", False)])
def test_the_reply_to_a_polls_label_brings_back_the_chat_that_the_poll_superseded(tmp_path, state, code, back):
    ctx, made, item = declared_poll(tmp_path)
    chat = blocking_chat(ctx)
    put_item(ctx.db, close(chat, state, code, CTX_NOW, ctx.cfg.tz), CTX_NOW, ctx.tag_key)
    answer(ctx, item, "B")
    ctx.run = answering(ctx.calls, identity=IDENTITY, transcript={"outcome": "completed", "content": "Holding. Shall I rebase meanwhile?"})
    ctx.clock.t = ctx.sources.now = CTX_NOW + 10
    run(ctx.engine.tick())                                       # the session's next message: the reply to the label
    after = get_item(ctx.db, CHAT)
    assert ctx.db.execute("SELECT state FROM conductor_sends").fetchone()["state"] == "replied"
    assert (after["state"], after["stream"]) == (("open", "blocking") if back else (state, None))
    assert (after["chat"]["turn"], after["ask"]) == ("john", "Shall I rebase meanwhile?")

def test_a_reply_that_says_nothing_brings_no_superseded_chat_back(tmp_path):
    ctx, made, item = declared_poll(tmp_path)
    chat = blocking_chat(ctx)
    put_item(ctx.db, close(chat, "resolved_elsewhere", "superseded", CTX_NOW, ctx.cfg.tz), CTX_NOW, ctx.tag_key)
    answer(ctx, item, "B")
    ctx.run = answering(ctx.calls, identity=IDENTITY, transcript={"outcome": "completed", "content": "  "})
    ctx.clock.t = ctx.sources.now = CTX_NOW + 10
    run(ctx.engine.tick())                                       # matched, and no message of the agent's: nothing has come
    assert ctx.db.execute("SELECT state FROM conductor_sends").fetchone()["state"] == "replied"
    assert (get_item(ctx.db, CHAT)["state"], get_item(ctx.db, CHAT)["stream"]) == ("resolved_elsewhere", None)

def test_an_uncertain_answers_reply_runs_no_steward_settle_on_it(tmp_path, monkeypatch):
    ctx, made, item = declared_poll(tmp_path, sent={"success": True, "tagged": False, "delivery": "queued"})
    blocking_chat(ctx)
    answer(ctx, item, "B")                                       # queued: `uncertain`, its send's row `sent` and polled
    settle, settled_for = conductor.settle_unapplied, []         # the steward answer's settle as it is, its calls noted

    def noting(ctx, item_id, *args):
        settled_for.append(item_id)
        return settle(ctx, item_id, *args)
    monkeypatch.setattr(conductor, "settle_unapplied", noting)
    ctx.run = answering(ctx.calls, identity=IDENTITY, transcript={"outcome": "completed", "content": "closed nix-4 D-9, nothing applied"})
    ctx.clock.t = ctx.sources.now = CTX_NOW + 10
    run(ctx.engine.tick())                                       # the reply says a steward's S2 line, which is nothing to an `ask:` item
    assert ctx.db.execute("SELECT state FROM conductor_sends").fetchone()["state"] == "replied" and settled_for == []
    assert (now_item(ctx, item)["state"], receipt(ctx)["state"], receipt(ctx)["text"]) == ("uncertain", "uncertain", "Uncertain: check the session")
    assert ctx.db.execute("SELECT COUNT(*) FROM messages WHERE chat_id = ?", (CHAT,)).fetchone()[0] == 1     # its reply joined the chat

def test_johns_words_sent_since_the_question_stop_the_label_and_the_answer_ends_as_a_dropped_hold(tmp_path):
    ctx, made, item = declared_poll(tmp_path)                    # the coordinator's ruling 3: his message against a tap on the same poll
    status, _ = answer(ctx, item, "A", hold_ms=3000, settle=False)
    assert status == 202 and now_item(ctx, item)["state"] == "held"
    johns_message_sent(ctx, ARES, at=CTX_NOW, device=ctx.device)     # sent at CTX_NOW + 1, inside the hold, and no tick since
    stood(ctx.sources); ctx.sources.calls.clear()                # the response stands still, by any read
    run(ctx.holds.tick(CTX_NOW + 4))
    after = now_item(ctx, item)
    assert sends(ctx) == [] and ctx.calls == []                  # nothing typed, and nothing of the session read for it
    assert not [call for call in ctx.sources.calls if call[0] in READS]
    assert (receipt(ctx)["state"], receipt(ctx)["code"], receipt(ctx)["text"]) == ("dropped", "resolved", "Not sent: already answered on iPhone")
    assert after["answer"]["receipt"] == receipt(ctx)
    assert (after["state"], after["stream"], after["reason"]["code"], after["reason"]["text"]) == ("answered", None, "answered_text", "Answered (text)")
    assert after["reason"]["at"] == ts(CTX_NOW + 1)              # the send's time, as the tick's close has it
    won = {"by": "app", "device_id": ctx.device, "via": None, "choice": None, "at": ts(CTX_NOW + 1)}
    row = verdict_of(ctx, made["id"])
    assert (row["ended_at"], json.loads(row["winner"])) == (CTX_NOW, won)
    status, body = answer(ctx, after, "B")                       # his words won, not the answer that the item still holds
    assert (status, body["error"]["code"], body["winner"]) == (409, "already_answered", won)

def test_a_message_of_johns_from_before_the_question_stops_nothing(tmp_path):
    ctx, made, item = declared_poll(tmp_path)                    # the question's `since` is CTX_NOW - 2
    johns_message_sent(ctx, ARES, at=CTX_NOW - 30, device=ctx.device)
    answer(ctx, item, "A")
    assert sends(ctx) == [(SEND_ARGV, "Push now")] and receipt(ctx)["state"] == "recorded"

def test_an_answer_from_a_notification_goes_the_same_way_not_held(tmp_path):
    ctx, posts = ha_ctx(tmp_path / "state")                      # tests/test_ha_dispatch.py's set-up for a card's button,
    made, item = accept_poll(ctx, tmp_path)                      # with a declared poll accepted in the card's place
    ha_due(ctx)                                                  # the notifier run due: the poll's card stands
    body = posts[-1]
    assert [button["id"].split(":")[2] for button in body["buttons"] if button["kind"] == "answer"] == ["A", "B"]     # a button a letter

    async def go():
        async with client_for(build_app(ctx)) as c:
            return await tapped(ctx, c, press(body, "B"))
    ctx.answer_id = run(go())
    assert sends(ctx) == [(SEND_ARGV, "Hold")] and ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0
    assert now_item(ctx, item)["reason"]["text"] == "Answered B from the iPhone"
    assert (now_item(ctx, item)["state"], receipt(ctx)["state"], receipt(ctx)["text"]) == ("answered", "recorded", "✓ Recorded")
    row = ctx.db.execute("SELECT op, prompt, item_id, device_id, hold_id, state FROM conductor_sends").fetchone()
    assert tuple(row) == ("answer", "Hold", item["id"], "ha", None, "sent")  # the pseudo device's write, by the same route

# The parked finding of Task 10: an answer whose executor is cut off, by a stop, a crash or its task's cancellation,
# left its item `sending` for good. It is settled from the direct route's own row of the send, and never sent again.

def blocked_at(ctx, where, started):
    """`accept_poll`'s runner, but that a call of `where`, the launcher's `identity` or agent-deck's `send`, is
    recorded and then never answered: `started` is set once it is there, for the test to cut its executor off."""
    answers = answering(ctx.calls, identity=IDENTITY)

    async def runner(argv, *, stdin=None, timeout, env=None):
        if ("send" if "send" in argv else "output" if "output" in argv else argv[-1]) == where:
            ctx.calls.append((list(argv), stdin))
            started.set()
            await asyncio.Event().wait()
        return await answers(argv, stdin=stdin, timeout=timeout, env=env)
    return runner

async def cut_off_at(ctx, item, where):
    """The held answer of `ctx.answer_id` applied at CTX_NOW + 4 and its executor cut off at `where`
    (`blocked_at`), a tick of the engine having found it at work first: the send's row as that leaves it."""
    started = asyncio.Event()
    ctx.run = blocked_at(ctx, where, started)
    applying = asyncio.create_task(ctx.holds.tick(CTX_NOW + 4))
    await started.wait()
    ctx.clock.t = ctx.sources.now = CTX_NOW + 5
    await ctx.engine.tick()
    assert (now_item(ctx, item)["state"], receipt(ctx)["text"]) == ("sending", "Sending A")       # its executor's still
    await cut_off(applying)
    return ctx.db.execute("SELECT send_id, state, baseline FROM conductor_sends").fetchone()

@pytest.mark.parametrize("by", ["tick", "restart"])
@pytest.mark.parametrize("where, state, code, text, item_state", [
    ("output", "refused", "not_sent", "Not sent", "open"),                          # before its baseline: nothing was typed
    ("send", "uncertain", None, "Uncertain: check the session", "uncertain")])        # agent-deck called: it cannot be known
def test_an_answer_whose_executor_is_cut_off_is_settled_from_its_sends_row_and_never_sent_again(tmp_path, by, where, state, code,
                                                                                                text, item_state):
    ctx, made, item = declared_poll(tmp_path)
    assert answer(ctx, item, "A", hold_ms=3000, settle=False)[0] == 202

    async def go():
        row = await cut_off_at(ctx, item, where)
        linked = json.loads(ctx.db.execute("SELECT payload FROM answers WHERE answer_id = ?", (ctx.answer_id,)).fetchone()["payload"])
        assert (row["state"], row["baseline"] is None, linked["send_id"]) == ("sending", where == "output", row["send_id"])
        ctx.clock.t = ctx.sources.now = CTX_NOW + 10
        if by == "restart":                                      # a new process awaits no send: its start settles what the stop left
            conductor._FLIGHTS.clear()
            assert (await startup(ctx))["sends_settled"] == 1
        else:                                                    # within the run, the engine's tick does
            await ctx.engine.tick()
    run(go())
    after = now_item(ctx, item)
    assert (receipt(ctx)["state"], receipt(ctx)["code"], receipt(ctx)["text"]) == (state, code, text) and after["answer"]["receipt"] == receipt(ctx)
    assert (after["state"], after["stream"]) == (item_state, "blocking")             # back in its run, or in it uncertain
    assert ctx.db.execute("SELECT state FROM conductor_sends").fetchone()["state"] == ("refused" if where == "output" else "uncertain")
    typed = len(sends(ctx))                                      # the one call that was cut off, or none
    assert typed == (1 if where == "send" else 0)
    ctx.run = answering(ctx.calls, identity=IDENTITY)
    for t in (20, 40, 700):
        ctx.clock.t = ctx.sources.now = CTX_NOW + t
        run(ctx.engine.tick())
    run(Engine(ctx, ctx.sources).tick())
    assert len(sends(ctx)) == typed and now_item(ctx, item)["state"] == item_state   # never sent again, by a tick or a new start
    if item_state == "open":
        assert (after["reason"], verdict_of(ctx, made["id"])["ended_at"]) == (None, None)        # its question stands: answered again,
        assert answer(ctx, now_item(ctx, item), "B")[0] == 202                                    # it is typed once
        assert sends(ctx) == [(SEND_ARGV, "Hold")] and now_item(ctx, item)["state"] == "answered"
    else:
        assert after["reason"]["text"] == text and verdict_of(ctx, made["id"])["ended_at"] is not None
        assert answer(ctx, now_item(ctx, item), "B")[0] == 409   # the answer whose outcome is unknown holds it (C3.1)

@pytest.mark.parametrize("row, state", [(None, "refused"), ("refused", "refused"), ("uncertain", "uncertain"), ("sent", "uncertain"),
                                        ("replied", "uncertain"), ("held", "uncertain"), ("sending", None)])
def test_a_cut_off_answer_is_settled_by_what_its_sends_row_says(tmp_path, row, state):
    ctx, made, item = declared_poll(tmp_path)
    answer(ctx, item, "A", hold_ms=3000, settle=False)

    async def go():
        sent = await cut_off_at(ctx, item, "output")
        with txn(ctx.db):
            if row is None:                                      # cut off before its send's row was written
                ctx.db.execute("DELETE FROM conductor_sends")
            else:
                ctx.db.execute("UPDATE conductor_sends SET state = ?", (row,))
        if row == "sending":                                     # a send that this process still awaits is the route's
            conductor._FLIGHTS[sent["send_id"]].awaited = True
        steward._SENDING[(ctx.device, ctx.answer_id)] = ctx.clock.monotonic()        # while an executor of this process holds it,
        assert settle_cut_off(ctx, now_item(ctx, item), CTX_NOW + 10) is None        # within its bound, it is the executor's
        assert now_item(ctx, item)["state"] == "sending" and receipt(ctx)["state"] == "sending"
        del steward._SENDING[(ctx.device, ctx.answer_id)]
        return settle_cut_off(ctx, now_item(ctx, item), CTX_NOW + 10)
    assert run(go()) == state
    after = now_item(ctx, item)
    assert after["state"] == {"refused": "open", "uncertain": "uncertain", None: "sending"}[state]
    assert receipt(ctx)["state"] == (state or "sending") and after["answer"]["receipt"] == receipt(ctx)
    assert settle_cut_off(ctx, after, CTX_NOW + 11) is None      # settled once: an item no longer `sending` is left as it is
    conductor._FLIGHTS.clear()

# An answer whose hold a restart drops is kept and tried again (C8.21): the declaration stands meanwhile, the try's
# check reads it, and the question's own evidence closes the item, whose answer is then let go.

def kept_answer(tmp_path, monkeypatch, state):
    """The poll's answer `A`, still in its hold when a start dropped it, and a tick of the engine after: the item
    `delivering`, or `undelivered` with its notice where no try mends the cause. `(ctx, made, item)`."""
    if state == "undelivered":
        monkeypatch.setattr(redelivery, "NOT_DELIVERED_FINAL", frozenset({"restart"}))
    ctx, made, item = declared_poll(tmp_path)
    assert answer(ctx, item, "A", hold_ms=5000, settle=False)[0] == 202
    assert ctx.holds.drop_pending_at_start(ctx.clock.now()) == 1
    stood(ctx.sources)
    run(ctx.engine.tick())
    assert now_item(ctx, item)["state"] == state and verdict_of(ctx, made["id"])["ended_at"] is None
    assert len(notices(ctx)) == (state == "undelivered") and sends(ctx) == []
    return ctx, made, item

def test_an_answer_held_at_a_restart_is_delivered_by_the_next_try(tmp_path, monkeypatch):
    ctx, made, item = kept_answer(tmp_path, monkeypatch, "delivering")
    assert turn(ctx, DELAYS_S[0]) == [item["id"]] and sends(ctx) == [(SEND_ARGV, "Push now")]
    assert (now_item(ctx, item)["state"], receipt(ctx)["state"]) == ("answered", "recorded")
    assert verdict_of(ctx, made["id"])["ended_at"] is not None
    assert turn(ctx, 1) == [] and read_waits(ctx.db) == {} and len(sends(ctx)) == 1

@pytest.mark.parametrize("what", ["redeliver", "reanswer"])
def test_the_notices_two_acts_deliver_the_answer_or_open_the_declared_question_again(tmp_path, monkeypatch, what):
    ctx, made, item = kept_answer(tmp_path, monkeypatch, "undelivered")
    [notice] = notices(ctx)
    assert act(ctx, notice["id"], what)[0] == 200 and notices(ctx) == []
    if what == "redeliver":
        assert turn(ctx) == [item["id"]]
    else:
        run(ctx.engine.tick())
        assert (now_item(ctx, item)["state"], now_item(ctx, item)["stream"]) == ("open", "blocking") and turn(ctx) == []
        assert answer(ctx, now_item(ctx, item), "B")[0] == 202
    assert sends(ctx) == [(SEND_ARGV, "Push now" if what == "redeliver" else "Hold")]
    assert (now_item(ctx, item)["state"], receipt(ctx)["state"]) == ("answered", "recorded")
    assert verdict_of(ctx, made["id"])["ended_at"] is not None

@pytest.mark.parametrize("kept", ["delivering", "undelivered"])
@pytest.mark.parametrize("how, state, code", [("moved", "resolved_elsewhere", "resolved_in_session"),
                                              ("ended", "resolved_elsewhere", "session_ended"),
                                              ("again", "resolved_elsewhere", "superseded"),
                                              ("words", "answered", "answered_text")])
def test_a_kept_answer_is_let_go_when_its_declared_question_leaves(tmp_path, monkeypatch, kept, how, state, code):
    ctx, made, item = kept_answer(tmp_path, monkeypatch, kept)
    if how == "again":
        again(ctx, 1)
    else:
        ctx.clock.t = ctx.sources.now = CTX_NOW + 20
        if how == "moved":
            moved(ctx.sources, GONE)
        elif how == "ended":
            ctx.sources.sessions = {}
        else:
            johns_message_sent(ctx, ARES, CTX_NOW + 10)
        run(ctx.engine.tick())
    after = now_item(ctx, item)
    assert (after["state"], after["stream"], after["reason"]["code"]) == (state, None, code)
    assert verdict_of(ctx, made["id"])["ended_at"] is not None
    assert turn(ctx) == [] and read_waits(ctx.db) == {} and notices(ctx) == [] and sends(ctx) == []
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("undelivered", "resolved")

def test_an_answer_from_a_notification_whose_executor_fails_is_settled_at_once(tmp_path):
    ctx, posts = ha_ctx(tmp_path / "state")
    made, item = accept_poll(ctx, tmp_path)
    ha_due(ctx)
    body = posts[-1]

    async def failing(session, known):
        raise RuntimeError("the read failed")
    ctx.sources.output = failing                                 # the check under the lock raises: nothing was typed

    async def go():
        async with client_for(build_app(ctx)) as c:
            return await tapped(ctx, c, press(body, "B"))
    ctx.answer_id = run(go())
    after = now_item(ctx, item)                                  # settled by the intake's own settle of a failed task, within the run
    assert sends(ctx) == [] and (receipt(ctx)["state"], receipt(ctx)["code"], receipt(ctx)["text"]) == ("refused", "not_sent", "Not sent")
    assert (after["state"], after["stream"], after["reason"], verdict_of(ctx, made["id"])["ended_at"]) == ("open", "blocking", None, None)
    assert tuple(ctx.db.execute("SELECT state, baseline FROM conductor_sends").fetchone()) == ("refused", None)

def test_a_settle_that_fails_too_is_kept_and_made_again_at_the_next_look(tmp_path, monkeypatch, caplog):
    ctx, posts = ha_ctx(tmp_path / "state")
    made, item = accept_poll(ctx, tmp_path)
    ha_due(ctx)
    body, settle, tries = posts[-1], declared.settle_cut_off, []

    async def failing(session, known):
        raise ConnectionError("lost")

    def locked_once(ctx, item, now):                             # the store that failed the executor fails its settle too, once
        tries.append(now)
        if len(tries) == 1:
            raise sqlite3.OperationalError("database is locked")
        return settle(ctx, item, now)
    ctx.sources.output = failing
    monkeypatch.setattr(declared, "settle_cut_off", locked_once)

    async def go():
        async with client_for(build_app(ctx)) as c:
            return await tapped(ctx, c, press(body, "B"))
    ctx.answer_id = run(go())
    assert dispatch_failures(caplog, "ha.settle_failed") == [
        {"event": "ha.settle_failed", "target": item["id"], "answer": ctx.answer_id, "error": "operationalerror"}]
    assert now_item(ctx, item)["state"] == "sending" and ctx.ha_unsettled == {ctx.answer_id: item["id"]}
    assert run(ha.settle_left(ctx)) == 1 and ctx.ha_unsettled == {} and len(tries) == 2
    after = now_item(ctx, item)
    assert (after["state"], after["stream"], after["reason"], verdict_of(ctx, made["id"])["ended_at"]) == ("open", "blocking", None, None)
    assert (receipt(ctx)["state"], receipt(ctx)["code"], sends(ctx)) == ("refused", "not_sent", [])
    assert run(ha.settle_left(ctx)) == 0 and len(tries) == 2     # settled: nothing is looked at again

# The fix wave's slice B, concern 4, as ruled: an answer from a notification that was accepted and never handed to its
# executor is `Not sent` (C7.7), and its `ask:` item goes back `open`, as C8.12's table has an answer that typed
# nothing; a card stays `refused` in its run (tests/test_ha_dispatch.py).

@pytest.mark.parametrize("by", ["look", "start"])
@pytest.mark.parametrize("returned", [False, True])
def test_an_answer_from_a_notification_never_handed_to_its_executor_leaves_its_item_open_again(tmp_path, by, returned):
    ctx, posts = ha_ctx(tmp_path / "state")
    made, item = accept_poll(ctx, tmp_path)
    ha_due(ctx)
    with txn(ctx.db):                                            # back once already after Mark read, or not: kept either way
        put_item(ctx.db, {**item, "marks": {**item["marks"], "returned": returned}}, ctx.clock.now(), ctx.tag_key)
    ctx.answer_id = never_begun(ctx, item)                       # accepted, the item `sending`, and no task ever began
    if by == "look":
        assert run(ha.settle_left(ctx)) == 1 and run(ha.settle_left(ctx)) == 0
    else:
        assert run(startup(ctx))["sends_settled"] == 1
    after = now_item(ctx, item)
    assert (after["state"], after["stream"], after["reason"], after["marks"]["returned"]) == ("open", "blocking", None, returned)
    assert (receipt(ctx)["state"], receipt(ctx)["code"], receipt(ctx)["text"]) == ("refused", "not_sent", "Not sent")
    assert after["answer"]["receipt"] == receipt(ctx) and verdict_of(ctx, made["id"])["ended_at"] is None   # the question stands
    assert sends(ctx) == [] and ctx.db.execute("SELECT COUNT(*) FROM conductor_sends").fetchone()[0] == 0  # nothing was typed
    ctx.device = ctx.cfg.ha.iphone                               # and it takes an answer as any open item does
    status, _ = answer(ctx, after, "A")
    assert (status, sends(ctx), now_item(ctx, item)["state"]) == (202, [(SEND_ARGV, "Push now")], "answered")

def test_an_answer_from_a_notification_whose_first_write_fails_leaves_its_item_open_at_once(tmp_path, monkeypatch):
    ctx, posts = ha_ctx(tmp_path / "state")
    made, item = accept_poll(ctx, tmp_path)
    ha_due(ctx)
    body, sending = posts[-1], writes._sending_receipt

    def locked(write, now, tz):                                  # the task's first transaction fails: no executor is called
        monkeypatch.setattr(writes, "_sending_receipt", sending)
        raise sqlite3.OperationalError("database is locked")
    monkeypatch.setattr(writes, "_sending_receipt", locked)

    async def go():
        async with client_for(build_app(ctx)) as c:
            return await tapped(ctx, c, press(body, "B"))
    ctx.answer_id = run(go())
    after = now_item(ctx, item)                                  # with no look, and no tick of the engine
    assert (after["state"], after["stream"], after["reason"]) == ("open", "blocking", None)
    assert (receipt(ctx)["state"], receipt(ctx)["code"], after["answer"]["receipt"]) == ("refused", "not_sent", receipt(ctx))
    assert sends(ctx) == [] and verdict_of(ctx, made["id"])["ended_at"] is None and ctx.ha_unsettled == {}

def test_the_audit_records_it_as_any_answer_and_holds_no_label(tmp_path):
    ctx, made, item = declared_poll(tmp_path)
    answer(ctx, item, "B")
    bodies = [row["body"] for row in ctx.db.execute("SELECT body FROM audit ORDER BY seq")]
    assert any('"answer"' in body and ctx.answer_id in body for body in bodies)      # as any answer of the app's
    assert all("Hold" not in body and "nothing changes" not in body and "Push" not in body for body in bodies)
    sent = [json.loads(body) for body in bodies if '"conductor-send"' in body]
    assert [(r["send_op"], r["target"], r["device_id"], r["state"], r["code"]) for r in sent] == [("answer", item["id"], ctx.device, "sent", None)]
