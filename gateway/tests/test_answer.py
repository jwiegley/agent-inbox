# gateway/tests/test_answer.py
import copy
import json
from pathlib import Path
import pytest
from agent_inbox import copycaps
from agent_inbox.api.app import build_app
from agent_inbox.store import put_item, get_item
from agent_inbox.model import blank_item, option
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.readers.stewards import StewardReader, parse_q_line
from agent_inbox.engine import Engine
from agent_inbox.shape.cards import join_claude, shape_card
from agent_inbox.shape.steward import shape_steward_question
from tests.fakes import FakeSources
from tests.helpers import ARES, ASKED, run, client_for, signed, make_ctx, enrol, fake_runner, poll, real_launcher, router_row, kept_as
from tests.test_conductor_route import IDENTITY, answering

FIX = Path(__file__).parent / "fixtures"
NOW = 1794090010
D1 = "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a"

def setup(tmp_path, **changes):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    item = json.loads((FIX / "item_d1.json").read_text())
    item.update(seq=0, rev=0, display_digest="", tag="", **changes)
    put_item(ctx.db, item, float(NOW), ctx.tag_key)
    ctx.calls = []
    ctx.run = fake_runner({}, ctx.calls)
    return ctx, enrol(ctx), enrol(ctx, sig=4)

def setup_asked(tmp_path, **changes):
    """`setup` with D1's question as its session's own declaration (`helpers.poll`), which the gateway's own executor
    answers, agent-deck's calls answered and kept in `ctx.calls`; and that item."""
    ctx, d, ipad = setup(tmp_path)
    ctx.run = answering(ctx.calls, identity={**IDENTITY, "session": ARES})
    return ctx, d, ipad, poll(ctx, ASKED, **changes)

def body(**kw):
    b = {"answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "choice": "1", "condition": None, "display_digest": D1,
         "given_at": "2026-11-07T22:20:05.123Z", "hold_ms": 3000, "outbox": False, "path": "screen"}
    return json.dumps({**b, **kw}).encode()

def post(c, d, scalar=1, **kw):
    return signed(c, "POST", "/v1/items/qna:2b3b5c56de32/answer", body=body(**kw), keyid=d + ".sig", scalar=scalar, created=NOW)

def post_asked(c, d, item, scalar=1, **kw):
    return post_to(c, d, item["id"], scalar=scalar, **{"display_digest": item["display_digest"], **kw})

def routed(ctx):
    """The lines that agent-deck was given to type."""
    return [stdin for argv, stdin in ctx.calls if "send" in argv]

def test_accept_hold_then_owner(tmp_path):
    ctx, d, _, item = setup_asked(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post_asked(c, d, item)
            got = await r.json()
            assert (r.status, got["op"], got["replayed"], got["receipt"]["state"]) == (202, "answer", False, "held")
            assert stored(ctx, ASKED)["state"] == "held"
            again = await (await post_asked(c, d, item)).json()
            assert again["replayed"] is True and again["hold_id"] == got["hold_id"]
            r = await post_asked(c, d, item, choice="2")
            assert (r.status, (await r.json())["error"]["code"]) == (422, "idempotency_mismatch")
            await ctx.holds.tick(NOW + 4)
            assert routed(ctx) == ["File (2) only"] and stored(ctx, ASKED)["state"] == "answered"
    run(go())

@pytest.mark.parametrize("kw,status,code", [
    ({"answer_id": "0F8E5A52-3C1D-4B8E-9A77-5D2C8E1F6B10"}, 400, "malformed"),
    ({"display_digest": "0" * 64}, 409, "item_changed"),
    ({"choice": "9"}, 422, "invalid_choice"),
    ({"condition": "only on hera"}, 422, "condition_not_allowed"),
    ({"hold_ms": 10001}, 422, "invalid_hold")])
def test_refusals(tmp_path, kw, status, code):
    ctx, d, _ = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d, **kw)
            assert (r.status, (await r.json())["error"]["code"]) == (status, code)
    run(go())

def test_risky_paths_and_switches(tmp_path):
    ctx, d, _ = setup(tmp_path, risk={"level": "protected", "rule": "vocab:push", "context_word": None})
    async def go():
        async with client_for(build_app(ctx)) as c:
            # each under an id of its own: an id is bound to the answer its first record refused (C3.1; the fix wave's
            # Task 50), and these are three answers
            assert (await (await post(c, d, path="swipe")).json())["error"]["code"] == "risky_path"
            assert (await (await post(c, d, answer_id=OTHER_ID, outbox=True)).json())["error"]["code"] == "risky_outbox"
            ctx.cfg.kill_switch_path.write_text("")
            r = await post(c, d, answer_id=THIRD_ID)
            assert (r.status, (await r.json())["error"]["code"]) == (503, "writes_disabled")
    run(go())

@pytest.mark.parametrize("which", ["card", "steward"])
def test_an_item_protected_by_a_word_in_one_option_alone_refuses_the_swipe(tmp_path, which):
    # M56: the shapers' own risk, from a word of VOCAB in one option alone, carried through POST /answer: a swipe is a
    # risky path (§12.7 check 8) and nothing is held, while the same answer from the screen is taken.
    ctx, d, _ = setup(tmp_path)
    if which == "card":
        snapshot = copy.deepcopy(router_row()["snapshot"])
        snapshot["options"]["2"] = "Delete skipped lanes"
        transcript = json.loads((FIX / "transcript_menu.json").read_text())
        transcript["pending_questions"][0]["questions"][0]["options"][1]["label"] = "Delete skipped lanes"
        shaped = shape_card(RouterRow(**router_row(id="5a5a5a5a5a5a", snapshot=snapshot)),
                            join=join_claude(snapshot, transcript), session=None, positron_hosts=(),
                            caps=copycaps.Capabilities(True, True, False, False))
        item_id, choice = "qna:5a5a5a5a5a5a", "1"
    else:
        steward = StewardReader(ctx.cfg.conductor_dir).scan()["nix-steward"]
        line = parse_q_line("Q nix-4: settle the pin: A push it to origin, B hold?")
        shaped = shape_steward_question(steward, q_id="nix-4", row=next(q for q in steward.ledger.questions
                                                                        if q.q == "nix-4"),
                                        qline=line, page=None, detail=None, session=None, positron_hosts=(),
                                        first_seen=float(NOW))
        item_id, choice = "stq:nix-steward:nix-4", "A"
    assert shaped["risk"]["level"] == "protected" and shaped["risk"]["rule"] in ("vocab:delete", "vocab:push")
    shaped.update(seq=0, rev=0, display_digest="", tag="")
    digest = put_item(ctx.db, shaped, float(NOW), ctx.tag_key)["display_digest"]
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post_to(c, d, item_id, choice=choice, display_digest=digest, path="swipe")
            assert await refusal(r) == (422, "risky_path")
            assert ctx.db.execute("SELECT count(*) FROM holds").fetchone()[0] == 0
            # from the screen it is another answer, its path being of its tuple, and goes under an id of its own (C3.1)
            r = await post_to(c, d, item_id, answer_id=OTHER_ID, choice=choice, display_digest=digest)
            assert r.status == 202, await r.text()
    run(go())


def test_hold_dropped_when_router_row_leaves_pending(tmp_path):
    ctx, d, _ = setup(tmp_path)
    discord = RouterRow(**router_row(status="recorded", reply="1435990000000000000", choice=2))
    engine = Engine(ctx, FakeSources(now=NOW + 1, router_rows=[discord], stewards={}))
    ctx.holds.attach(engine)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post(c, d)).status == 202
            await engine.tick()                          # the Discord answer lands inside the hold
            await ctx.holds.tick(NOW + 4)
            assert routed(ctx) == []
            got = await (await post(c, d)).json()
            assert got["receipt"]["state"] == "dropped" and got["receipt"]["text"] == "Not sent: already answered on Discord: 2"
    run(go())

def test_second_device_inside_hold_gets_409_with_winner(tmp_path):
    ctx, d, ipad, item = setup_asked(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post_asked(c, d, item)).status == 202
            r = await post_asked(c, ipad, item, scalar=4, answer_id="1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", choice="2")
            got = await r.json()
            assert (r.status, got["error"]["code"], got["winner"]["by"], got["winner"]["device_id"]) == (409, "already_answered", "app", d)
            assert got["error"]["reason"] == "Already answered on iPhone: 1."
            assert set(got["winner"]) == {"by", "device_id", "via", "choice", "at"} and got["winner"]["at"] == "2026-11-07T22:20:05.123Z"
            await ctx.holds.tick(NOW + 4)
            assert routed(ctx) == ["File (2) only"]
    run(go())

@pytest.mark.parametrize("host", ["clio", "hera"])
def test_answer_refused_on_unreachable_host(tmp_path, host):
    # M58: refused for an item of any host whose last listing failed: a card on clio, and the fixture's steward
    # question, whose host is hera, while hera's own listing has failed. Nothing is held, bound or sent.
    asker = {**json.loads((FIX / "item_d1.json").read_text())["asker"], "host": "clio"}
    ctx, d, _ = setup(tmp_path, **({"asker": asker} if host == "clio" else {}))
    item_id, choice = (ITEM, "1") if host == "clio" else ("stq:nix-steward:nix-4", "A")
    digest = D1 if host == "clio" else steward_question(ctx)
    up, down = HostState(True, 0.0, NOW), HostState(False, NOW - 600, None)
    ctx.catalog.set_hosts({"hera": down if host == "hera" else up, "clio": down if host == "clio" else up})
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post_to(c, d, item_id, choice=choice, display_digest=digest)
            got = await r.json()
            assert (r.status, got["error"]["code"], got["error"]["args"]["host"]) == (503, "host_unreachable", host)
    run(go())
    assert ctx.calls == [] and answers(ctx) == []
    assert ctx.db.execute("SELECT count(*) FROM holds").fetchone()[0] == 0

def test_permission_dialog_needs_the_pane(tmp_path):
    three = [option("1", "Yes"), option("2", "Yes, and don't ask again for git push commands"), option("3", "No")]
    ctx, d, _ = setup(tmp_path, source="permission", kind="yesno", options=three,
                      command={"text": "git push origin main", "warning": None, "clipped": False},
                      marks={"needs_pane": "Answer at the terminal", "still_open": False, "reread_at": None,
                             "rereading": False, "returned": False})
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d)
            assert (r.status, (await r.json())["error"]["code"]) == (422, "needs_pane") and routed(ctx) == []
    run(go())

def test_condition_with_a_line_break_is_malformed(tmp_path):
    ctx, d, _ = setup(tmp_path)
    stq = blank_item("stq:nix-steward:nix-4", "poll", "steward")
    stq.update(since="2026-11-07T22:10:00.000Z", stream="rest", ask="pin nixpkgs to 24.11",
               options=[option("A", "pin"), option("B", "follow unstable")])
    stq["asker"].update(session_id="5e6f7a8b-1794003600", title="nix-steward", steward="nix-steward", conductor="nix-steward")
    stq["native"].update(steward="nix-steward", q_id="nix-4")
    digest = put_item(ctx.db, stq, float(NOW), ctx.tag_key)["display_digest"]    # the fixture's nix-steward is ready
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", "/v1/items/stq:nix-steward:nix-4/answer", keyid=d + ".sig", scalar=1, created=NOW,
                             body=body(choice="A", condition="only if CI passes\nand on hera", display_digest=digest))
            assert (r.status, (await r.json())["error"]["code"]) == (400, "malformed")
    run(go())

def test_positron_receipt_leaves_out_the_title(tmp_path):
    ctx, d, _ = setup(tmp_path, positron=True)
    async def go():
        async with client_for(build_app(ctx)) as c:
            got = await (await post(c, d)).json()
            assert got["receipt"]["text"] == "Answered 1 · Undo"
            assert get_item(ctx.db, "qna:2b3b5c56de32")["answer"]["receipt"]["text"] == "Answered 1 · Undo"
            assert "ares-pipeline" not in ctx.db.execute("SELECT receipt FROM answers").fetchone()[0]
    run(go())


# Beyond the brief: the body's shape, the binding and the 202; the records and the answer's row; the applier, its
# receipts, a hold of 0, an item that left its hold and an answer that no executor carries; the switches before the
# item; the winners of decided items and of cards marked read (the rulings carried to Task 31); an option refused by its
# own reason; a form's later tab; the steward's gate and the condition, typed by Task 35's executor; and the device's
# rate, taken last.

import hashlib
from agent_inbox.api import writes
from agent_inbox.api.writes import binding_sha256
from agent_inbox.clock import ts
from agent_inbox.lifecycle import close, mark_read

ITEM = "qna:2b3b5c56de32"
ANSWER_ID = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
OTHER_ID = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d"
THIRD_ID = "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e"
TZ = "America/Los_Angeles"
DISCORD = "1435990000000000000"

async def refusal(r):
    got = await r.json()
    return r.status, got["error"]["code"]

def stored(ctx, item_id=ITEM):
    return get_item(ctx.db, item_id)

def rewrite(ctx, item_id=ITEM, **changes):
    """The stored item with `changes`, written back, as the engine or the lifecycle would leave it."""
    return put_item(ctx.db, {**stored(ctx, item_id), **changes}, float(NOW), ctx.tag_key)

def answers(ctx):
    return [dict(row) for row in ctx.db.execute("SELECT * FROM answers ORDER BY created_at, rowid")]

def records(ctx, op="answer"):
    rows = ctx.db.execute("SELECT body FROM audit WHERE op = ? ORDER BY seq", (op,))
    return [json.loads(row["body"]) for row in rows]

def card(ctx, n, **changes):
    """Another copy of D1, `qna:<n>`, a card of its own row, stored; its display digest."""
    item = json.loads((FIX / "item_d1.json").read_text())
    item.update(seq=0, rev=0, display_digest="", tag="", id=f"qna:{n:012x}", **changes)
    item["native"] = {**item["native"], "router_id": f"{n:012x}"}
    return put_item(ctx.db, item, float(NOW), ctx.tag_key)["display_digest"]

def steward_question(ctx, **changes):
    """The test's own nix-4 of the fixture's nix-steward, stored, open; its display digest."""
    stq = blank_item("stq:nix-steward:nix-4", "poll", "steward")
    stq.update(since="2026-11-07T22:10:00.000Z", stream="rest", ask="pin nixpkgs to 24.11",
               options=[option("A", "pin"), option("B", "follow unstable")], **changes)
    stq["asker"].update(session_id="5e6f7a8b-1794003600", title="nix-steward", steward="nix-steward",
                        conductor="nix-steward")
    stq["native"].update(steward="nix-steward", q_id="nix-4")
    return put_item(ctx.db, stq, float(NOW), ctx.tag_key)["display_digest"]

def post_to(c, d, item_id, scalar=1, **kw):
    return signed(c, "POST", f"/v1/items/{item_id}/answer", body=body(**kw), keyid=d + ".sig", scalar=scalar,
                  created=NOW)

from tests.helpers import until  # the whole-branch review's M64

# The body, the binding and the 202.

@pytest.mark.parametrize("kw", [{"answer_id": None}, {"choice": 1}, {"condition": 5}, {"display_digest": "3AD3"},
                                {"display_digest": None}, {"given_at": "2026-11-07T22:20:05Z"}, {"outbox": "no"},
                                {"path": "text"}, {"path": None}])
def test_a_body_out_of_c3_3s_shape_is_malformed(tmp_path, kw):
    ctx, d, _ = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refusal(await post(c, d, **kw)) == (400, "malformed")
            r = await signed(c, "POST", f"/v1/items/{ITEM}/answer", body=b"[]", keyid=d + ".sig", scalar=1, created=NOW)
            assert await refusal(r) == (400, "malformed")
    run(go())
    assert answers(ctx) == [] and stored(ctx)["state"] == "open"

@pytest.mark.parametrize("hold_ms", [-1, "3000", True, None, 3000.5])
def test_a_hold_outside_0_to_10_s_is_invalid_and_nothing_is_held(tmp_path, hold_ms):
    ctx, d, _ = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d, hold_ms=hold_ms)
            assert await refusal(r) == ((400, "malformed") if hold_ms == 3000.5 else (422, "invalid_hold"))
    run(go())
    assert ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0

def test_the_binding_is_the_sha256_of_the_canonical_json_of_its_tuple():
    text = f'["{ITEM}","1",null,"{D1}","screen"]'.encode()
    assert binding_sha256(ITEM, "1", None, D1, "screen") == hashlib.sha256(text).hexdigest()

def test_the_202_is_c3_1s_body_with_the_receipt_and_the_item_holds_the_answer(tmp_path):
    ctx, d, _ = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await (await post(c, d)).json()
    got = run(go())
    held = {"state": "held", "code": None, "text": "Answered 1 · ares-pipeline · Undo", "at": ts(NOW)}
    assert list(got) == ["hold_id", "due_at", "op", "target", "answer_id", "message_id", "replayed", "receipt"]
    assert got == {"hold_id": got["hold_id"], "due_at": "2026-11-07T22:20:13.000Z", "op": "answer", "target": ITEM,
                   "answer_id": ANSWER_ID, "message_id": None, "replayed": False, "receipt": held}
    item = stored(ctx)
    assert (item["state"], item["stream"], item["reason"]) == ("held", None, None)
    assert item["answer"] == {"answer_id": ANSWER_ID, "by": "app", "device_id": d, "via": None, "path": "screen",
                              "choice": "1", "choices": None, "condition": None, "text": None,
                              "given_at": "2026-11-07T22:20:05.123Z",
                              "hold_id": got["hold_id"], "due_at": got["due_at"], "receipt": held, "decision": None}

# The records and the answer's row.

def test_each_answer_and_each_refusal_is_recorded_with_the_requests_signature(tmp_path):
    ctx, d, _ = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            # under an id of its own: the answer that follows is another, its digest being of its tuple (C3.1)
            assert (await post(c, d, answer_id=THIRD_ID, display_digest="0" * 64)).status == 409
            assert (await post(c, d)).status == 202
            assert (await post(c, d)).status == 202  # the replay
            assert (await post(c, d, path="keyboard")).status == 422  # another tuple
            assert (await post(c, d, answer_id="not-a-uuid", path="sideways")).status == 400
            r = await signed(c, "POST", f"/v1/items/{ITEM}/answer", body=b"{", keyid=d + ".sig", scalar=1, created=NOW)
            assert await refusal(r) == (400, "malformed")
            # a bound id names its item too: sent to another one it is no replay (CC-18), before the item is looked for
            r = await signed(c, "POST", "/v1/items/qna:x/answer", body=body(), keyid=d + ".sig", scalar=1, created=NOW)
            assert await refusal(r) == (422, "idempotency_mismatch")
            r = await signed(c, "POST", "/v1/items/qna:x/answer", body=body(answer_id=OTHER_ID), keyid=d + ".sig",
                             scalar=1, created=NOW)
            assert await refusal(r) == (404, "not_found")
    run(go())
    got = records(ctx)
    assert [(r["verdict"], r.get("code"), r.get("replayed"), r["answer_id"], r["target"], r["path"]) for r in got] == [
        ("refused", "item_changed", None, THIRD_ID, ITEM, "screen"),
        # the first accepted says it is no replay (amended for the coordinator's ruling on Tasks 30c and 31, in 35c)
        ("accepted", None, False, ANSWER_ID, ITEM, "screen"),
        ("accepted", None, True, ANSWER_ID, ITEM, "screen"),
        ("refused", "idempotency_mismatch", None, ANSWER_ID, ITEM, "keyboard"),
        ("refused", "malformed", None, None, ITEM, None),
        ("refused", "malformed", None, None, ITEM, None),  # a body that is no JSON names nothing
        ("refused", "idempotency_mismatch", None, ANSWER_ID, None, "screen"),
        ("refused", "not_found", None, OTHER_ID, None, "screen")]
    assert all(r["device_id"] == d and r["keyid"] == d + ".sig" and r["signature"].startswith("inbox=:")
               and r["signature_input"].startswith("inbox=(") and r["content_digest"].startswith("sha-256=:")
               for r in got)
    (row,) = answers(ctx)
    receipt = json.loads(row["receipt"])
    assert (row["op"], row["target"], row["state"], receipt["state"]) == ("answer", ITEM, "held", "held")
    assert row["binding_sha256"] == binding_sha256(ITEM, "1", None, D1, "screen")
    assert json.loads(row["signature"])["keyid"] == d + ".sig"
    assert json.loads(row["payload"]) == {"choice": "1", "choices": None, "condition": None, "display_digest": D1,
                                          "given_at": "2026-11-07T22:20:05.123Z", "hold_ms": 3000, "outbox": False,
                                          "path": "screen"}

def test_a_refused_answer_binds_its_id_to_what_was_refused_and_the_answer_corrected_takes_a_new_id(tmp_path):
    # Turned by the fix wave's Task 50 (the whole-branch review's G1; C3.1, "The first record binds"): this test held
    # that a refusal binds nothing and that its id is taken once the answer is corrected. A sync serves the refused
    # id to whoever holds the device's key, so the id is bound to what was refused: the same answer is judged again
    # under it, another answer is `idempotency_mismatch`, and the answer corrected goes under an id of its own.
    ctx, d, _ = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refusal(await post(c, d, choice="9")) == (422, "invalid_choice")
            assert await refusal(await post(c, d)) == (422, "idempotency_mismatch")
            assert await refusal(await post(c, d, choice="9")) == (422, "invalid_choice")
            assert ctx.db.execute("SELECT count(*) FROM holds").fetchone()[0] == 0 and answers(ctx) == []
            got = await (await post(c, d, answer_id=OTHER_ID)).json()
            assert (got["replayed"], got["receipt"]["state"]) == (False, "held")
    run(go())

def test_an_answer_id_is_bound_for_its_own_device_only(tmp_path):
    ctx, d, ipad = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post(c, d)).status == 202
            r = await post(c, ipad, scalar=4)  # the iPhone's answer id from the iPad is no replay of it
            assert await refusal(r) == (409, "already_answered")
    run(go())

# The applier.

def test_the_item_is_sending_with_its_receipt_before_its_owner_is_called_and_answered_after(tmp_path):
    ctx, d, _, item = setup_asked(tmp_path)
    seen = []
    typed = ctx.run
    async def runner(argv, *, stdin=None, **kw):
        if "send" in argv:
            held, (row,) = stored(ctx, ASKED), answers(ctx)
            seen.append((held["state"], held["answer"]["receipt"]["text"], held["answer"]["hold_id"], row["state"],
                         stdin))
        return await typed(argv, stdin=stdin, **kw)
    ctx.run = runner
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post_asked(c, d, item)).status == 202
            await ctx.holds.tick(NOW + 4)
    run(go())
    assert seen == [("sending", "Sending 1", None, "sending", "File (2) only")]
    item = stored(ctx, ASKED)
    assert (item["state"], item["reason"]["text"], item["answer"]["receipt"]["text"]) == (
        "answered", "Answered 1 · 5 s", "✓ Recorded")
    assert json.loads(answers(ctx)[0]["receipt"])["state"] == "recorded"

def test_an_answer_from_the_outbox_is_sending_with_the_time_it_was_given(tmp_path):
    ctx, d, _, item = setup_asked(tmp_path)
    texts = []
    typed = ctx.run
    async def runner(argv, **kw):
        if "send" in argv:
            texts.append(stored(ctx, ASKED)["answer"]["receipt"]["text"])
        return await typed(argv, **kw)
    ctx.run = runner
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post_asked(c, d, item, outbox=True)).status == 202
            await ctx.holds.tick(NOW + 4)
    run(go())
    assert texts == ["Sending 1, given 14:20 offline"]  # 22:20:05Z in hera's zone

def test_a_hold_of_0_is_carried_without_waiting_for_the_loop(tmp_path):
    ctx, d, _, item = setup_asked(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            got = await (await post_asked(c, d, item, hold_ms=0)).json()
            assert (got["due_at"], got["receipt"]["state"]) == (ts(NOW), "held")
            await until(lambda: stored(ctx, ASKED)["state"] == "answered")
    run(go())
    assert routed(ctx) == ["File (2) only"]

def test_an_item_that_left_its_hold_before_it_fell_due_is_sent_nothing(tmp_path):
    ctx, d, _ = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post(c, d)).status == 202
            # closed by outside evidence that no listener heard, so the hold is still pending when it falls due
            rewrite(ctx, **close(stored(ctx), "answered_on_discord", "answered_on_discord", NOW, TZ))
            await ctx.holds.tick(NOW + 4)
    run(go())
    # Amended for the coordinator's ruling on Tasks 30c and 31 (in 35c): an applier that sent nothing says so, and the
    # hold manager drops its hold `not_sent` through its release, the answer's receipt `dropped` as any drop's.
    not_sent = {"state": "dropped", "code": "not_sent", "text": "Not sent", "at": ts(NOW)}
    item = stored(ctx)
    assert routed(ctx) == [] and (item["state"], item["answer"]["receipt"]) == ("answered_on_discord", not_sent)
    assert (answers(ctx)[0]["state"], json.loads(answers(ctx)[0]["receipt"])) == ("dropped", not_sent)
    assert ctx.db.execute("SELECT state FROM holds").fetchone()["state"] == "dropped"

# The switches, before the item.

@pytest.mark.parametrize("cause", ["no_copy", "paused"])
def test_no_answer_asks_for_an_approved_router_copy(tmp_path, cause):
    # John's J99 (2026-12-01), and CC-271 for every answer: the gateway types each itself (C8.17).
    ctx, d, _ = setup(tmp_path)
    if cause == "no_copy":
        ctx.copy = None
    else:
        ctx.switches.pause_path("router", "router_drift", NOW)
        ctx.switches.pause_path("conductor", "router_drift", NOW)
    digest = steward_question(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post(c, d)).status == 202
            r = await post_to(c, d, "stq:nix-steward:nix-4", choice="A", display_digest=digest,
                              answer_id="6a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d")
            got = await r.json()
            assert (r.status, got["op"], got["receipt"]["state"]) == (202, "answer", "held")
    run(go())
    assert get_item(ctx.db, "stq:nix-steward:nix-4")["state"] == "held"


def test_a_card_that_an_older_gateway_stored_is_read_and_marked_read_and_types_nothing(tmp_path):
    # CC-271: its options closed by the mark for the terminal, its Reply and its Chat by the vias of the router's.
    terminal = "Answer at the terminal: ares-pipeline on hera"
    escapes = {"reply": {"enabled": True, "via": "router-text", "reason": None},
               "chat": {"enabled": True, "via": "router-chat", "reason": None}, "more": None, "drop": None}
    ctx, d, _ = setup(tmp_path)
    item = rewrite(ctx, escapes=escapes, marks={**stored(ctx)["marks"], "needs_pane": terminal})
    digest = item["display_digest"]
    reply_id, write_id = OTHER_ID, THIRD_ID
    async def go():
        async with client_for(build_app(ctx)) as c:
            call = lambda verb, body: signed(c, "POST", f"/v1/items/{ITEM}/{verb}", body=json.dumps(body).encode(),
                                             keyid=d + ".sig", scalar=1, created=NOW)
            r = await signed(c, "GET", f"/v1/items/{ITEM}", keyid=d + ".sig", scalar=1, created=NOW)
            read = r.status, (await r.json())["item"]["id"]
            refused = [await refusal(await post(c, d, display_digest=digest)),
                       await refusal(await call("reply", {"message_id": reply_id, "text": "Strict.", "hold_ms": 0,
                                                          "display_digest": digest})),
                       await refusal(await call("chat", {"write_id": write_id})),
                       await refusal(await call("chat", {"message_id": reply_id, "text": None, "hold_ms": 0,
                                                         "display_digest": digest}))]
            left = stored(ctx)["state"]
            marked = await call("read", {"read": True, "reason": "read", "hold_ms": 0})
            await ctx.holds.tick(NOW + 1)
            return read, refused, left, marked.status
    read, refused, left, marked = run(go())
    assert read == (200, ITEM) and left == "open"
    assert refused == [(422, "needs_pane"), (422, "not_answerable"), (409, "item_changed"), (400, "malformed")]
    assert marked == 202 and stored(ctx)["state"] == "marked_read"
    assert ctx.calls == []                                           # nothing typed, nothing launched


def test_a_paused_session_refuses_by_its_own_line(tmp_path):
    ctx, d, _ = setup(tmp_path)
    for _ in range(3):  # a third refusal within 10 minutes pauses answers to the session (13.9)
        ctx.switches.note_refusal("0a1b2c3d-1794000000", NOW)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d)
            assert (await r.json())["error"] == {
                "code": "target_paused", "reason": "Answers to ares-pipeline are paused for ten minutes: three in a row were refused. Answer at its terminal.",
                "args": {"title": "ares-pipeline", "positron": False}, "retry_after_s": None}
    run(go())


def test_a_host_the_catalog_has_not_tried_is_no_host_known_to_be_down(tmp_path):
    # As the counts read the catalog (C2.6): only a host whose last listing failed is unreachable.
    ctx, d, _ = setup(tmp_path, asker={**json.loads((FIX / "item_d1.json").read_text())["asker"], "host": "andoria-08"})
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d, display_digest=stored(ctx)["display_digest"])
            assert (r.status, "andoria-08" in ctx.catalog.hosts()) == (202, False)
    run(go())

def test_three_digest_mismatches_trip_the_breaker_and_the_next_answer_meets_it(tmp_path):
    ctx, d, _ = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for _ in range(3):
                assert await refusal(await post(c, d, display_digest="0" * 64)) == (409, "item_changed")
            assert await refusal(await post(c, d)) == (503, "breaker_tripped")
    run(go())
    assert ctx.switches.breaker()["cause"] == "digest"

# The winners of decided items, and cards marked read.

def test_a_card_decided_on_discord_names_the_router_rows_winner(tmp_path):
    ctx, d, _ = setup(tmp_path)
    rewrite(ctx, **close(stored(ctx), "answered_on_discord", "answered_on_discord", NOW - 30, TZ))
    ctx.read_row = lambda qid: RouterRow(**router_row(id=qid, status="recorded", reply=DISCORD, choice=2))
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await (await post(c, d)).json()
    got = run(go())
    assert got["winner"] == {"by": "discord", "device_id": None, "via": None, "choice": "2", "at": ts(NOW - 30)}
    assert got["error"] == {"code": "already_answered", "reason": "Already answered on Discord: 2.",
                            "args": {"key": "2", "default": None, "positron": False}, "retry_after_s": None}

def test_a_decided_card_whose_row_cannot_be_read_is_refused_all_the_same(tmp_path):
    ctx, d, _ = setup(tmp_path)  # make_ctx's router store is not there: no row can be read
    rewrite(ctx, **close(stored(ctx), "policy", "policy", NOW - 30, TZ))
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await (await post(c, d)).json()
    got = run(go())
    assert (got["error"]["reason"], got["winner"]) == ("Already answered at the terminal.", {
        "by": "unknown", "device_id": None, "via": None, "choice": None, "at": ts(NOW - 30)})

def test_a_card_marked_read_is_answerable_from_the_history_until_its_row_leaves_pending(tmp_path):
    ctx, d, _ = setup(tmp_path)
    rewrite(ctx, **mark_read(stored(ctx), NOW - 60, TZ, noise=False)[0])
    row = {"status": "pending", "reply": None, "choice": None}
    ctx.read_row = lambda qid: RouterRow(**router_row(id=qid, **row))
    async def go():
        async with client_for(build_app(ctx)) as c:
            row.update(status="recorded", reply=DISCORD, choice=2)
            r = await post(c, d)
            got = await r.json()
            assert (r.status, got["error"]["reason"], got["winner"]["at"]) == (
                409, "Already answered on Discord: 2.", ts(NOW - 60))
            row.update(status="pending", reply=None, choice=None)
            assert (await post(c, d)).status == 202
    run(go())
    assert stored(ctx)["state"] == "held" and stored(ctx)["reason"] is None

def test_an_uncertain_answer_is_the_winner_and_is_never_answered_again(tmp_path):
    ctx, d, ipad = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post(c, d)).status == 202
            rewrite(ctx, **close(stored(ctx), "uncertain", "uncertain", NOW, TZ))
            r = await post(c, ipad, scalar=4, answer_id=OTHER_ID)
            got = await r.json()
            assert (r.status, got["error"]["reason"], got["winner"]["at"]) == (
                409, "Already answered on iPhone: 1.", "2026-11-07T22:20:05.123Z")
    run(go())

def test_a_steward_question_decided_by_its_default_prints_the_defaults_time(tmp_path):
    ctx, d, _ = setup(tmp_path)
    digest = steward_question(ctx, default={"text": "hold", "by_text": "17:00Z"})
    line = ("D-4 20261107T221500Z nix-4 A hold | by: steward default | post: - | mail: -\n")
    with (ctx.cfg.conductor_dir / "nix-steward/DECISIONS.md").open("a") as f:
        f.write(line)
    rewrite(ctx, "stq:nix-steward:nix-4", **close(stored(ctx, "stq:nix-steward:nix-4"), "defaulted",
                                                  "default_applied", NOW, TZ, default="hold", hhmm="22:15"))
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await (await post_to(c, d, "stq:nix-steward:nix-4", choice="B", display_digest=digest)).json()
    got = run(go())
    assert got["winner"] == {"by": "steward-default", "device_id": None, "via": None, "choice": "A",
                             "at": "2026-11-07T22:15:00.000Z"}
    assert got["error"]["reason"] == "Default applied 22:15Z: hold."

# The item.

def test_an_option_is_refused_by_its_own_reason_where_the_item_has_no_mark(tmp_path):
    options = json.loads((FIX / "item_d1.json").read_text())["options"]
    options[1] = {**options[1], "enabled": False, "disabled_reason": "Labels differ: answer at the terminal"}
    options[2] = {**options[2], "enabled": False, "disabled_reason": "This option needs the terminal."}
    ctx, d, _ = setup(tmp_path, options=options)  # a Pi card's: the keys and labels are D1's, so is its digest
    async def go():
        async with client_for(build_app(ctx)) as c:
            # three choices are three answers, each under an id of its own (C3.1; the fix wave's Task 50)
            assert await refusal(await post(c, d, choice="2")) == (409, "labels_differ")
            assert await refusal(await post(c, d, answer_id=OTHER_ID, choice="3")) == (422, "choice_needs_pane")
            assert (await post(c, d, answer_id=THIRD_ID, choice="1")).status == 202
    run(go())

def test_the_labels_mark_is_labels_differ_and_a_notice_is_not_answerable(tmp_path):
    marks = {"needs_pane": "Labels differ: answer at the terminal", "still_open": False, "reread_at": None,
             "rereading": False, "returned": False}
    ctx, d, _ = setup(tmp_path, marks=marks)
    card(ctx, 1, kind="notice", source="page", options=[])
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refusal(await post(c, d)) == (409, "labels_differ")
            assert await refusal(await post_to(c, d, "qna:000000000001", answer_id=OTHER_ID)) == (422, "not_answerable")
    run(go())

def test_a_forms_later_tab_is_answerable_though_it_carries_step_1s_recorded_receipt(tmp_path):
    ctx, d, _ = setup(tmp_path)
    step_1 = {"answer_id": OTHER_ID, "by": "app", "device_id": d, "via": None, "path": "screen", "choice": "2",
              "condition": None, "text": None, "given_at": ts(NOW - 60), "hold_id": None, "due_at": None,
              "receipt": {"state": "recorded", "code": None, "text": "✓ Recorded", "at": ts(NOW - 55)},
              "decision": None}
    rewrite(ctx, answer=step_1, form={"step": 2, "steps": 3, "review": False})
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post(c, d)).status == 202
    run(go())
    assert stored(ctx)["answer"]["answer_id"] == ANSWER_ID

def test_a_steward_that_has_not_read_s2_and_s3_or_could_not_be_read_takes_no_answer(tmp_path):
    ctx, d, _ = setup(tmp_path)
    digest = steward_question(ctx)
    (ctx.cfg.conductor_dir / "nix-steward/steward-state.json").write_text('{"text_version": 0}')
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post_to(c, d, "stq:nix-steward:nix-4", choice="A", display_digest=digest)
            got = await r.json()
            assert (r.status, got["error"]["reason"]) == (
                422, "Answer at the terminal or on Discord: the steward has not read the app's label yet.")
            (ctx.cfg.conductor_dir / "nix-steward/steward-state.json").write_text('{"text_version": 1}')
            ctx.sources = None  # no reader of the stewards' files: fails closed
            r = await post_to(c, d, "stq:nix-steward:nix-4", choice="A", display_digest=digest)
            assert await refusal(r) == (422, "steward_not_ready")
    run(go())

@pytest.mark.parametrize("condition,refused", [("x" * 301, (422, "text_too_long")), (" \n ", (422, "empty_text")),
                                               ("only if CI passes\r", (400, "malformed"))])
def test_a_condition_is_outbound_text_of_one_line_of_at_most_300(tmp_path, condition, refused):
    ctx, d, _ = setup(tmp_path)
    digest = steward_question(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post_to(c, d, "stq:nix-steward:nix-4", choice="A", condition=condition, display_digest=digest)
            assert await refusal(r) == refused
    run(go())

def test_a_steward_answer_is_held_with_its_condition_sanitized_and_typed_with_it_once_its_hold_falls_due(tmp_path):
    # Task 35's executor types the answer, its condition as the answer call sanitized it, into the steward's session.
    ctx, d, _ = setup(tmp_path)
    ctx.run = fake_runner({("session", "send"): {"success": True, "tagged": False, "submitted": True},  # 40d's ruling
                           "identity": {"session": "5e6f7a8b-1794003600", "tool": "claude"},
                           "transcript": {"outcome": "pending", "state": {}}}, ctx.calls)
    digest = steward_question(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post_to(c, d, "stq:nix-steward:nix-4", choice="A", condition="only if CI\u200b passes",
                              display_digest=digest)
            assert (r.status, (await r.json())["receipt"]["text"]) == (202, "Answered A · nix-steward · Undo")
            assert stored(ctx, "stq:nix-steward:nix-4")["answer"]["condition"] == "only if CI passes"
            await ctx.holds.tick(NOW + 4)
    run(go())
    item = stored(ctx, "stq:nix-steward:nix-4")
    assert [stdin for argv, stdin in ctx.calls if "send" in argv] == ["nix-4 A only if CI passes"]
    # amended for the ruling of 2026-12-02 on J99: delivered, the item is answered, `Sent to <steward>`
    assert (item["state"], item["answer"]["receipt"]["text"]) == ("answered", "Sent to nix-steward")

# M61 of the whole-branch review: an answer carried through the real launcher, `ctx.run` the real run_json and the
# approved copy a stub that answers as the director does (`real_launcher`): a steward question's through the
# conductor route, its text typed by agent-deck's stand-in.

def test_a_steward_answer_through_the_real_launcher_is_typed_into_its_session_and_recorded(tmp_path):
    ctx, d, _ = setup(tmp_path)
    sends = real_launcher(ctx, tmp_path)
    digest = steward_question(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post_to(c, d, "stq:nix-steward:nix-4", choice="A", display_digest=digest)
            assert r.status == 202
            await ctx.holds.tick(NOW + 4)
    run(go())
    item = stored(ctx, "stq:nix-steward:nix-4")
    assert (item["state"], item["answer"]["receipt"]["text"]) == ("answered", "Sent to nix-steward")  # as above
    assert [json.loads(line) for line in sends.read_text().splitlines()] == [
        {"argv": ["session", "send", "--json", "--no-tag", "--message-file", "-", "--no-wait", "--require-input-prompt",
                  "--", "5e6f7a8b-1794003600"], "stdin": "nix-4 A"}]
    assert [(body["send_op"], body["state"], body["code"]) for body in records(ctx, "conductor-send")] == [
        ("answer", "sent", None)]


def test_an_answer_sent_nothing_puts_back_an_item_that_came_back_once_with_its_mark(tmp_path, monkeypatch):
    # One return per item, which `marks.returned` records (the coordinator's ruling on Task 24; the review of Task 32);
    # an answer that no executor carries is sent nothing.
    monkeypatch.delitem(writes._EXECUTORS, "stq")
    ctx, d, _ = setup(tmp_path)
    marks = {"needs_pane": None, "still_open": False, "reread_at": None, "rereading": False, "returned": True}
    digest = steward_question(ctx, marks=marks)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post_to(c, d, "stq:nix-steward:nix-4", choice="A", display_digest=digest)
            assert r.status == 202
            await ctx.holds.tick(NOW + 4)
    run(go())
    item = stored(ctx, "stq:nix-steward:nix-4")
    assert (item["state"], item["answer"]["receipt"]["text"], item["marks"]["returned"]) == ("open", "Not sent", True)

# The device's rate, taken last.

def test_the_devices_rate_is_taken_last_and_a_protected_answer_spends_no_risky_token(tmp_path):
    ctx, d, _ = setup(tmp_path)
    protected = {"level": "protected", "rule": "vocab:push", "context_word": None}
    digests = [card(ctx, n, risk=protected) for n in range(1, 17)] + [card(ctx, n) for n in range(17, 32)]
    async def go():
        async with client_for(build_app(ctx)) as c:
            for _ in range(5):  # refused before the rate: no token spent
                assert (await post_to(c, d, "qna:000000000001", choice="9", display_digest=digests[0])).status == 422
            statuses = []
            for n, digest in enumerate(digests, 1):
                r = await post_to(c, d, f"qna:{n:012x}", answer_id=f"{n:08x}-0000-4000-8000-000000000000",
                                  display_digest=digest)
                statuses.append(r.status if r.status == 202 else await refusal(r))
            # sixteen protected answers in a row pass the risky burst of 15: they count only in the first limit
            # (§13.9), whose thirty the thirty-first answer finds spent (CC-146's numbers)
            assert statuses == [202] * 30 + [(429, "device_rate")]
    run(go())


# The coordinator's ruling on Task 31 (applied in Task 35c): a condition's refusal for its length names its own limit.

def test_a_condition_too_long_is_refused_naming_its_limit_of_300(tmp_path):
    ctx, d, _ = setup(tmp_path)
    digest = steward_question(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post_to(c, d, "stq:nix-steward:nix-4", choice="A", condition="x" * 301, display_digest=digest)
            return r.status, (await r.json())["error"]
    status, error = run(go())
    assert (status, error["code"], error["reason"], error["args"]) == (
        422, "text_too_long", "Too long: at most 300 characters.", {"n": 300})

# The coordinator's rulings on Tasks 30c, 31 and 32 (applied in Task 35c): the answer's applier re-checks a paused target
# when its hold falls due; the first accepted answer's record says it is no replay; and a condition that U+2028 or
# U+2029 splits is on more than one line.

def test_an_answer_whose_target_is_paused_when_its_hold_falls_due_is_sent_nothing_with_the_paused_line(tmp_path):
    ctx, d, _, item = setup_asked(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post_asked(c, d, item)).status == 202
            for _ in range(3):  # three other answers to the session are refused meanwhile (§13.9)
                ctx.switches.note_refusal("0a1b2c3d-1794000000", NOW)
            await ctx.holds.tick(NOW + 4)
    run(go())
    # Sent nothing, and kept as his answer until the pause ends (C8.21; J90): never back to be answered again
    item = stored(ctx, ASKED)
    kept = json.loads(answers(ctx)[0]["receipt"])
    assert routed(ctx) == [] and item["answer"]["receipt"] == kept
    assert (item["state"], item["stream"], item["reason"]) == kept_as(kept, "target_paused")
    assert kept["text"] == "Answered 1, not delivered yet: answers to this session are paused; trying again"
    assert ctx.db.execute("SELECT state FROM holds").fetchone()["state"] == "applied"  # its hold took effect: kept

def test_the_first_accepted_answers_record_says_it_is_no_replay(tmp_path):
    ctx, d, _ = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post(c, d)).status == 202
            assert (await post(c, d)).status == 202
    run(go())
    assert [(record["verdict"], record["replayed"]) for record in records(ctx)] == [
        ("accepted", False), ("accepted", True)]

@pytest.mark.parametrize("separator", ["\u2028", "\u2029", "\n"])
def test_a_condition_on_more_than_one_line_is_malformed_whatever_splits_it(tmp_path, separator):
    ctx, d, _ = setup(tmp_path)
    digest = steward_question(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post_to(c, d, "stq:nix-steward:nix-4", choice="A", condition=f"only if CI{separator}passes",
                              display_digest=digest)
            return await refusal(r)
    assert run(go()) == (400, "malformed")
    assert answers(ctx) == []

@pytest.mark.parametrize("end", ["\u2028", "\u2029"])
def test_a_condition_that_ends_with_a_unicode_line_end_is_malformed(tmp_path, end):
    # The coordinator's ruling on Task 35c (in 40d): the check compares the condition at LF alone with its lines by
    # every line end that `str.splitlines` knows, as the grammar does, so that a line end that splitlines drops at the
    # end of the text, and that would be typed with it, fails closed too.
    ctx, d, _ = setup(tmp_path)
    digest = steward_question(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post_to(c, d, "stq:nix-steward:nix-4", choice="A", condition=f"only if CI passes{end}",
                              display_digest=digest)
            return await refusal(r)
    assert run(go()) == (400, "malformed")
    assert answers(ctx) == []

# The tests the coordinator's rulings on Tasks 30c and 31 ask for (in 35c): an undo and a restart replayed through the
# call, an applier that fails once its item is `sending`, a risky answer spending its token, and a 409 on an item
# being sent.

@pytest.mark.parametrize("end,receipt", [
    ("undo", {"state": "cancelled", "code": None, "text": None}),
    # a start drops the hold, and the answer is kept and tried again (C8.21; J90)
    ("restart", {"state": "retrying", "code": "restart",
                 "text": "Answered 1, not delivered yet: the gateway restarted; trying again"})])
def test_an_answer_undone_or_dropped_at_a_restart_replays_through_the_call_with_that_receipt(tmp_path, end, receipt):
    ctx, d, _ = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            placed = await (await post(c, d)).json()
            if end == "undo":
                r = await signed(c, "DELETE", f"/v1/holds/{placed['hold_id']}", keyid=d + ".sig", scalar=1,
                                 created=NOW)
                assert r.status == 200
            else:
                assert ctx.holds.drop_pending_at_start(NOW + 1) == 1
            r = await post(c, d)
            return r.status, await r.json()
    status, replay = run(go())
    assert (status, replay["replayed"]) == (202, True)
    assert {key: replay["receipt"][key] for key in ("state", "code", "text")} == receipt
    assert routed(ctx) == []

def test_an_answer_whose_executor_fails_once_it_is_sending_is_uncertain(tmp_path, monkeypatch):
    ctx, d, _ = setup(tmp_path)
    async def failing(c, item, answer):
        assert get_item(c.db, item["id"])["state"] == "sending"
        raise ConnectionError("lost")
    monkeypatch.setitem(writes._EXECUTORS, "qna", failing)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post(c, d)).status == 202
            await ctx.holds.tick(NOW + 4)
    run(go())
    item = stored(ctx)
    assert (item["state"], item["stream"], item["answer"]["receipt"]["state"]) == ("uncertain", "blocking", "uncertain")
    assert json.loads(answers(ctx)[0]["receipt"])["state"] == "uncertain"
    assert [record["code"] for record in records(ctx, "hold-uncertain")] == ["connectionerror"]

def test_a_risky_answer_spends_a_risky_token(tmp_path):
    ctx, d, _ = setup(tmp_path)
    risky = {"level": "risky", "rule": "vocab:delete", "context_word": None}
    digests = [card(ctx, n, risk=risky) for n in range(1, 17)]
    async def go():
        async with client_for(build_app(ctx)) as c:
            statuses = []
            for n, digest in enumerate(digests, 1):
                r = await post_to(c, d, f"qna:{n:012x}", answer_id=f"{n:08x}-0000-4000-8000-000000000000",
                                  display_digest=digest)
                statuses.append(r.status if r.status == 202 else await refusal(r))
            return statuses
    assert run(go()) == [202] * 15 + [(429, "device_rate")]  # a burst of 15 risky answers (§13.9; CC-146)

def test_an_item_being_sent_refuses_a_second_answer_naming_the_first(tmp_path):
    ctx, d, ipad = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post(c, d)).status == 202
            rewrite(ctx, state="sending")  # as its applier leaves it while R1 is called
            r = await post(c, ipad, scalar=4, answer_id="1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", choice="2")
            return r.status, await r.json()
    status, got = run(go())
    assert (status, got["error"]["code"], got["winner"]["by"], got["winner"]["device_id"]) == (
        409, "already_answered", "app", d)


# M37 and M53 of the whole-branch review (ruled): the accepted answer's record keeps the request's body as it was
# signed, in base64, so that off hera its Content-Digest, and then its signature, can be tied to the answer id and the
# choice it carried, and the tap's time and the outbox flag, which the row of `answers` holds only until prune.

def test_the_accepted_answers_record_keeps_its_signed_body_its_tap_and_its_outbox(tmp_path):
    import base64
    from agent_inbox.sigs import content_digest
    ctx, d, _ = setup(tmp_path)
    sent = body(given_at="2026-11-07T22:20:01.500Z", outbox=True)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", "/v1/items/qna:2b3b5c56de32/answer", body=sent, keyid=d + ".sig", scalar=1,
                             created=NOW)
            assert r.status == 202
            r = await signed(c, "POST", "/v1/items/qna:2b3b5c56de32/answer", body=sent, keyid=d + ".sig", scalar=1,
                             created=NOW)
            assert (await r.json())["replayed"] is True
    run(go())
    accepted, replayed = [json.loads(row["body"]) for row in ctx.db.execute(
        "SELECT body FROM audit WHERE op = 'answer' ORDER BY seq")]
    assert base64.b64decode(accepted["body_base64"], validate=True) == sent
    assert content_digest(base64.b64decode(accepted["body_base64"])) == accepted["content_digest"]
    assert (accepted["given_at"], accepted["outbox"], accepted["replayed"]) == ("2026-11-07T22:20:01.500Z", True, False)
    assert "body_base64" not in replayed  # the answer's record is the accepted one's


def test_an_always_allow_key_is_invalid_choice(tmp_path):
    # C1.2: the gateway drops a permission card's always-allow row whatever `one_time` says, so its key is no option of
    # the item: refused before any hold, though the card also needs the pane.
    from tests.helpers import set_capabilities
    ctx, d, _ = setup(tmp_path)
    set_capabilities(ctx, copycaps.Capabilities(True, True, True, True))
    snapshot = {"body": "Bash command\n\n  pytest -q gateway/tests\n\nDo you want to proceed?",
                "question": "Do you want to proceed?", "selected": 1, "command_permission": True,
                "options": {"1": "Yes", "2": "Yes, and don't ask again for pytest commands",
                            "3": "No, and tell Claude what to do differently (esc)"},
                "one_time": {"yes": "2", "no": "3"}, "fingerprint": "f" * 64}
    shaped = shape_card(RouterRow(**router_row(id="4e7a1c9b0d2f", snapshot=snapshot)), join=None, session=None,
                        positron_hosts=(), caps=copycaps.of(ctx.db))
    assert [o["key"] for o in shaped["options"]] == ["1", "3"]
    shaped.update(seq=0, rev=0, display_digest="", tag="")
    digest = put_item(ctx.db, shaped, float(NOW), ctx.tag_key)["display_digest"]
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post_to(c, d, "qna:4e7a1c9b0d2f", choice="2", display_digest=digest)
            assert await refusal(r) == (422, "invalid_choice")
            r = await post_to(c, d, "qna:4e7a1c9b0d2f", answer_id=OTHER_ID, choice="1", display_digest=digest)
            assert await refusal(r) == (422, "needs_pane")
    run(go())
    assert ctx.db.execute("SELECT count(*) FROM holds").fetchone()[0] == 0 and routed(ctx) == []
