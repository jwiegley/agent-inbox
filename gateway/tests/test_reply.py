# gateway/tests/test_reply.py
# Task 9 of the dialog plan: the Reply call (C3.3 reply, CC-50) and its applier, which types John's one line into a
# menu's "Type something." row through R6 (C8.8).
#
# Each test's context carries R6 (`set_capabilities(ctx, Capabilities(True, True, True, False))`) before its menu is
# registered; the `reply_disabled` case registers it without.
import json
from pathlib import Path
from unittest.mock import ANY

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.limits import TYPED_BURST  # the device's burst of typed operations (CC-146)
from agent_inbox.clock import ts
from agent_inbox.copycaps import Capabilities
from agent_inbox.engine import Engine
from agent_inbox.model import blank_item
from agent_inbox.readers.catalog import parse_session
from agent_inbox.readers.routerstore import RouterRow, RouterUnavailable
from agent_inbox.readers.scanstate import StateView, parse_pass
from agent_inbox.sanitize import one_line, reads_as_empty
from agent_inbox.store import events_after, get_item, put_item
from agent_inbox.vocab import GatewayError
from tests.fakes import FakeSources
from tests.helpers import (CTX_NOW, client_for, enrol, fake_runner, make_ctx, router_row, run, set_capabilities,
                           signed, until)

FIX = Path(__file__).parent / "fixtures"
NOW = int(CTX_NOW)
MID = "8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f"
OTHER_MID = "5a9c2e7b-3d1f-4a6e-8b0c-9d2e4f6a8b1c"
MENU_ID = "qna:2b3b5c56de32"
STQ = "stq:nix-steward:nix-4"
TEXT = "Rename the columns only; keep the index as it is."
BODY = {"message_id": MID, "text": TEXT, "display_digest": None, "hold_ms": 3000}
R6 = Capabilities(True, True, True, False)
# The menu's router row with its escapes marked, "Type something." row 3 and "Chat about this" row 4 (C8.1).
MARKED = router_row(snapshot={**router_row()["snapshot"], "escapes": {"text": "3", "chat": "4"}})
SESSIONS = {s.id: s for s in (parse_session(r, "hera", None)
                              for r in json.loads((FIX / "catalog_list.json").read_text()))}
PASS = parse_pass(json.loads((FIX / "state_pass.json").read_text())["last_full_monitor_pass"], "America/Los_Angeles")
TRANSCRIPT = json.loads((FIX / "transcript_menu.json").read_text())
RECORDED = {"handled": True, "status": "recorded", "reason": None, "op": "text", "replayed": False}


def menu_ctx(tmp_path, caps=R6, router=RECORDED):
    """A context whose copy carries `caps`, the menu registered by the engine from its marked router row, the row read
    as it stands at apply time, the launcher's router answering `router`; and an enrolled device."""
    ctx = make_ctx(tmp_path)
    set_capabilities(ctx, caps)
    sources = FakeSources(now=CTX_NOW, router_rows=[RouterRow(**MARKED)], sessions=SESSIONS,
                          state=StateView(1, PASS, {}, {}), question=TRANSCRIPT)
    run(Engine(ctx, sources).tick())
    ctx.read_row = lambda qid: RouterRow(**MARKED)
    ctx.calls = []
    ctx.run = fake_runner({"router": router}, ctx.calls)
    return ctx, enrol(ctx)


def post(c, d, path, payload, scalar=1):
    return signed(c, "POST", path, body=json.dumps(payload).encode(), keyid=d + ".sig", scalar=scalar, created=NOW)


def reply(c, d, payload, item_id=MENU_ID, scalar=1):
    return post(c, d, f"/v1/items/{item_id}/reply", payload, scalar)


def body_for(ctx, **kw):
    return {**BODY, "display_digest": get_item(ctx.db, MENU_ID)["display_digest"], **kw}


def holds(ctx):
    return [dict(row) for row in ctx.db.execute("SELECT op, target, state FROM holds")]


def router_payloads(ctx):
    return [json.loads(stdin) for argv, stdin in ctx.calls if argv[-1] == "router"]


def records(ctx, op):
    return [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit WHERE op = ? ORDER BY seq",
                                                               (op,))]


async def answered(r):
    return r.status, await r.json()


def test_a_reply_is_held_with_its_receipt(tmp_path):
    ctx, d = menu_ctx(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await answered(await reply(c, d, body_for(ctx)))
    status, body = run(go())
    assert status == 202
    assert body == {"hold_id": ANY, "due_at": ANY, "op": "reply", "target": MENU_ID, "answer_id": None,
                    "message_id": MID, "replayed": False,
                    "receipt": {"state": "held", "code": "reply", "text": "Replied · ares-pipeline · Undo", "at": ANY}}
    stored = get_item(ctx.db, MENU_ID)
    assert stored["state"] == "held" and stored["answer"]["path"] == "text" and stored["answer"]["answer_id"] == MID
    assert stored["answer"]["choice"] == "3" and stored["answer"]["given_at"] == ts(CTX_NOW)
    assert stored["answer"] == {"answer_id": MID, "by": "app", "device_id": d, "via": None, "path": "text",
                                "choice": "3", "choices": None, "condition": None, "text": TEXT,
                                "given_at": ts(CTX_NOW),
                                "hold_id": body["hold_id"], "due_at": body["due_at"], "receipt": body["receipt"],
                                "decision": None}
    assert holds(ctx) == [{"op": "reply", "target": MENU_ID, "state": "held"}]
    (row,) = ctx.db.execute("SELECT op, target, hold_id, receipt FROM answers WHERE answer_id = ?", (MID,))
    assert (row["op"], row["target"], row["hold_id"], json.loads(row["receipt"])) == (
        "reply", MENU_ID, body["hold_id"], body["receipt"])
    (record,) = records(ctx, "reply")
    assert (record["verdict"], record["message_id"], record["target"], record["device_id"]) == (
        "accepted", MID, MENU_ID, d)
    assert TEXT not in json.dumps(record) and "body_base64" not in record  # a record holds no text (§12.9)


@pytest.mark.parametrize("change,status,code", [
    ({"message_id": MID.upper()}, 400, "malformed"), ({"display_digest": "x"}, 400, "malformed"),
    ({"text": None}, 400, "malformed"),
    ({"hold_ms": 10001}, 422, "invalid_hold"), ("writes_disabled", 503, "writes_disabled"),
    ("no_item", 404, "not_found"), ("held_by_another", 409, "already_answered"),
    ("reply_disabled", 422, "not_answerable"), ("steward", 422, "use_answer_bar"),
    ("steward_disabled", 422, "not_answerable"),  # a disabled escape is `not_answerable` whatever its via (C3.3)
    ({"display_digest": "0" * 64}, 409, "item_changed"), ({"text": "   "}, 422, "empty_text"),
    ({"text": "x" * 2001}, 422, "text_too_long"), ({"text": "   \n"}, 422, "empty_text"),
    ({"text": "x" * 2001 + "\n"}, 422, "text_too_long"),  # one_line comes after the length
    ({"display_digest": "0" * 64, "text": "a\nb"}, 409, "item_changed"),  # the digest comes before the text
    ({"text": "Type something."}, 422, "placeholder_text"),  # the field's own placeholder (C8.8)
    ({"text": "  Type   something.  "}, 422, "placeholder_text"),  # as it would be typed
    ({"text": "Type something.\n"}, 422, "one_line"),  # after the text's other checks
    ("writes_disabled_and_malformed", 400, "malformed"),  # the shape comes before the switches
])
def test_reply_checks_in_order(tmp_path, change, status, code):
    ctx, d = menu_ctx(tmp_path, caps=Capabilities(True, True, False, False) if change == "reply_disabled" else R6)
    payload, item_id = body_for(ctx), MENU_ID
    if isinstance(change, dict):
        payload.update(change)
    elif change.startswith("writes_disabled"):
        ctx.cfg.kill_switch_path.write_text("")
        if change == "writes_disabled_and_malformed":
            payload["message_id"] = None
    elif change == "no_item":
        item_id = "qna:00000000000f"
    elif change.startswith("steward"):
        item_id = STQ
        stq = blank_item(STQ, "poll", "menu")
        stq.update(since=ts(CTX_NOW), stream="rest")
        stq["escapes"]["reply"] = {"enabled": change == "steward", "via": "steward-condition",
                                   "reason": None if change == "steward" else "Answer at the terminal: ares-pipeline on hera"}
        payload["display_digest"] = put_item(ctx.db, stq, CTX_NOW, ctx.tag_key)["display_digest"]
    async def go():
        async with client_for(build_app(ctx)) as c:
            if change == "held_by_another":
                ipad = enrol(ctx, sig=4, roster=5)
                assert (await reply(c, ipad, {**payload, "message_id": OTHER_MID}, scalar=4)).status == 202
            return await answered(await reply(c, d, payload, item_id))
    got_status, body = run(go())
    assert (got_status, body["error"]["code"]) == (status, code)
    if code == "text_too_long":
        assert body["error"]["reason"] == "Too long: at most 2000 characters."
    if code == "placeholder_text":
        assert body["error"]["reason"] == "That is the field's own placeholder: word it differently."
    if code == "already_answered":  # the winner is the other device's Reply: no option of the card, so no key
        assert body["winner"]["by"] == "app" and body["winner"]["choice"] is None
        assert body["error"]["reason"].startswith("Already answered on ") and ":" not in body["error"]["reason"]
        assert get_item(ctx.db, MENU_ID)["answer"]["choice"] == "3"  # the "Type something." row, kept on the answer
        return
    assert holds(ctx) == [] and get_item(ctx.db, MENU_ID)["state"] == "open"
    if code != "malformed":
        (record,) = records(ctx, "reply")
        assert (record["verdict"], record["code"]) == ("refused", code)


def test_an_item_changed_counts_toward_the_breaker(tmp_path):
    ctx, d = menu_ctx(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            return [(await reply(c, d, body_for(ctx, display_digest="0" * 64, message_id=mid))).status
                    for mid in (MID, OTHER_MID, "1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e")]
    assert run(go()) == [409, 409, 409]
    assert ctx.switches.breaker()["tripped"] is True


def unread(qid):
    raise RouterUnavailable("locked")


@pytest.mark.parametrize("read_row", [unread, lambda qid: None, lambda qid: RouterRow(**router_row())])
def test_a_reply_whose_rows_mark_cannot_be_read_is_refused_before_the_hold(tmp_path, read_row):
    # the Reply's `choice` is the "Type something." row's number as the row's snapshot marks it at acceptance (C3.3):
    # with no row read, or no mark in it, the call is 409 `item_changed`, which counts nothing toward the breaker
    ctx, d = menu_ctx(tmp_path)
    ctx.read_row = read_row
    async def go():
        async with client_for(build_app(ctx)) as c:
            return [await answered(await reply(c, d, body_for(ctx, message_id=mid)))
                    for mid in (MID, OTHER_MID, "1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e")]
    assert [(status, body["error"]["code"]) for status, body in run(go())] == [(409, "item_changed")] * 3
    assert ctx.switches.breaker()["tripped"] is False
    assert holds(ctx) == [] and get_item(ctx.db, MENU_ID)["state"] == "open"


def test_the_rows_mark_is_checked_after_the_text_and_before_the_rate(tmp_path):
    ctx, d = menu_ctx(tmp_path)
    ctx.read_row = unread
    for _ in range(TYPED_BURST):  # the device's burst of typed operations, spent (§13.9; CC-146)
        ctx.switches.take_typed(d, False, CTX_NOW)
    async def go():
        async with client_for(build_app(ctx)) as c:
            text = await answered(await reply(c, d, body_for(ctx, text="a\nb")))
            # another text is another Reply, under an id of its own (C3.1; the fix wave's Task 50)
            mark = await answered(await reply(c, d, body_for(ctx, message_id=OTHER_MID)))
            return text[1]["error"]["code"], mark[0], mark[1]["error"]["code"]
    assert run(go()) == ("one_line", 409, "item_changed")


@pytest.mark.parametrize("text", ["a\nb", "a\rb", "a\tb", "a\u2028b", "a\u2029b", "a\x0bb", "a\x1bb", "a\x85b",
                                  "a\r\nb", "trailing\n"])
def test_reply_refuses_every_line_break_and_control_character(tmp_path, text):  # Review Focus 1
    ctx, d = menu_ctx(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await answered(await reply(c, d, body_for(ctx, text=text)))
    status, body = run(go())
    assert (status, body["error"]["code"], body["error"]["reason"]) == (
        422, "one_line", "One line only: no line break or tab.")
    assert get_item(ctx.db, MENU_ID)["state"] == "open" and holds(ctx) == []


def test_the_device_rate_comes_last_and_a_refused_reply_spends_no_token(tmp_path):
    ctx, d = menu_ctx(tmp_path)
    for _ in range(TYPED_BURST):  # the device's burst of typed operations, spent (§13.9; CC-146)
        ctx.switches.take_typed(d, False, CTX_NOW)
    async def go():
        async with client_for(build_app(ctx)) as c:
            refused = await answered(await reply(c, d, body_for(ctx, text="a\nb")))
            # another text is another Reply, under an id of its own (C3.1; the fix wave's Task 50)
            rated = await answered(await reply(c, d, body_for(ctx, message_id=OTHER_MID)))
            return refused[1]["error"]["code"], rated[0], rated[1]["error"]["code"]
    assert run(go()) == ("one_line", 429, "device_rate")
    assert holds(ctx) == []


def test_a_replay_answers_202_and_another_text_is_a_mismatch(tmp_path):
    ctx, d = menu_ctx(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            digest = get_item(ctx.db, MENU_ID)["display_digest"]
            first = await answered(await reply(c, d, {**BODY, "display_digest": digest}))
            again = await answered(await reply(c, d, {**BODY, "display_digest": digest}))
            other = await answered(await reply(c, d, {**BODY, "display_digest": digest, "text": "Something else."}))
            return first, again, other
    (s1, first), (s2, again), (s3, other) = run(go())
    assert (s1, s2) == (202, 202)
    assert again == {**first, "replayed": True}
    assert (s3, other["error"]["code"]) == (422, "idempotency_mismatch")
    assert len(holds(ctx)) == 1
    assert [(r["verdict"], r.get("replayed"), r.get("code")) for r in records(ctx, "reply")] == [
        ("accepted", False, None), ("accepted", True, None), ("refused", None, "idempotency_mismatch")]


@pytest.mark.parametrize("change,status,code", [
    ({"display_digest": "0" * 64}, 422, "idempotency_mismatch"),  # the digest is of the tuple (CC-18)
    ("another_item", 422, "idempotency_mismatch"),  # and so is the item
    ("bound_to_an_answer", 422, "idempotency_mismatch"),  # an id bound to another op
    ("as_a_chat", 422, "idempotency_mismatch"),  # the same item, text and digest, by another call
    ("item_gone", 202, None),  # idempotency comes before the item's checks
    ("writes_disabled", 503, "writes_disabled"),  # and after the switches
])
def test_a_replys_id_is_bound_to_its_item_and_its_digest_too(tmp_path, change, status, code):
    ctx, d = menu_ctx(tmp_path)
    other = blank_item("qna:0000000000d1", "poll", "menu")
    other.update(since=ts(CTX_NOW), stream="rest")
    other["native"].update(router_id="2b3b5c56de32")
    other["escapes"]["reply"] = {"enabled": True, "via": "router-text", "reason": None}
    other = put_item(ctx.db, other, CTX_NOW, ctx.tag_key)
    answer_id = "1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e"
    async def go():
        async with client_for(build_app(ctx)) as c:
            payload, item_id = body_for(ctx), MENU_ID
            if change == "bound_to_an_answer":
                item = get_item(ctx.db, other["id"])
                given = {"answer_id": answer_id, "choice": "1", "condition": None, "path": "screen", "outbox": False,
                         "display_digest": item["display_digest"], "given_at": ts(CTX_NOW), "hold_ms": 3000}
                put_item(ctx.db, {**item, "kind": "poll", "options": [
                    {"key": "1", "label": "Yes", "description": None, "enabled": True, "disabled_reason": None,
                     "recommended": False}]}, CTX_NOW, ctx.tag_key)
                given["display_digest"] = get_item(ctx.db, other["id"])["display_digest"]
                assert (await post(c, d, f"/v1/items/{other['id']}/answer", given)).status == 202
                return 202, None, await answered(await reply(c, d, {**payload, "message_id": answer_id}))
            first = await answered(await reply(c, d, payload))
            if isinstance(change, dict):
                payload = {**payload, **change}
            elif change == "another_item":  # the same id, text and digest: only the item differs
                item_id = other["id"]
            elif change == "as_a_chat":
                return *first, await answered(await post(c, d, f"/v1/items/{MENU_ID}/chat",
                                                         {**payload, "as_command": False}))
            elif change == "item_gone":
                ctx.db.execute("DELETE FROM items WHERE id = ?", (MENU_ID,))
            else:
                ctx.cfg.kill_switch_path.write_text("")
            return *first, await answered(await reply(c, d, payload, item_id))
    first_status, first, (got_status, body) = run(go())
    assert (first_status, got_status) == (202, status)
    if code is None:
        assert body == {**first, "replayed": True}
    else:
        assert body["error"]["code"] == code
    assert len(holds(ctx)) == 1


def test_a_risky_item_takes_a_reply_on_its_screen(tmp_path):
    ctx, d = menu_ctx(tmp_path)
    item = get_item(ctx.db, MENU_ID)
    item["risk"] = {"level": "risky", "rule": "vocab:delete", "context_word": None}
    put_item(ctx.db, item, CTX_NOW, ctx.tag_key)
    async def go():
        async with client_for(build_app(ctx)) as c:
            return (await reply(c, d, body_for(ctx))).status
    assert run(go()) == 202


def test_a_positron_reply_withholds_its_text_in_events(tmp_path):
    ctx, d = menu_ctx(tmp_path)
    item = get_item(ctx.db, MENU_ID)
    item["positron"] = True
    put_item(ctx.db, item, CTX_NOW, ctx.tag_key)
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await answered(await reply(c, d, body_for(ctx)))
    status, body = run(go())
    assert (status, body["receipt"]["text"]) == (202, "Replied · Undo")  # C1.6: no title in any stored form
    assert get_item(ctx.db, MENU_ID)["answer"]["text"] == TEXT  # the item keeps it, for the applier
    pushed = [e["data"] for e in events_after(ctx.db, 0, 1000) if e["type"] == "item"
              and e["data"]["id"] == MENU_ID and e["data"]["state"] == "held"]
    assert pushed and all(e["answer"]["text"] is None for e in pushed)
    assert TEXT not in json.dumps(events_after(ctx.db, 0, 1000))


def test_the_text_is_trimmed_and_its_runs_of_spaces_collapsed_before_the_hold(tmp_path):
    # the coordinator's ruling: the router refuses a body with spaces at its ends or two in a row (C8.8), so the
    # gateway sends the text so trimmed, and the item's answer shows it as sent
    ctx, d = menu_ctx(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await answered(await reply(c, d, body_for(ctx, text="  Rename   the columns  only.  ")))
    assert run(go())[0] == 202
    assert get_item(ctx.db, MENU_ID)["answer"]["text"] == "Rename the columns only."


def test_the_applier_types_through_r6_and_closes_answered_text(tmp_path):
    ctx, d = menu_ctx(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await reply(c, d, body_for(ctx, hold_ms=0))).status == 202
            await until(lambda: get_item(ctx.db, MENU_ID)["state"] == "answered")
            return await answered(await reply(c, d, body_for(ctx, hold_ms=0)))
    status, replayed = run(go())
    payload = router_payloads(ctx)[0]
    assert (payload["op"], payload["text"], payload["body"]) == (
        "text", "3", "Rename the columns only; keep the index as it is.")
    assert (payload["expected_label"], payload["message"]) == ("Type something.", f"app:{d}:text:{MID}")
    assert len(router_payloads(ctx)) == 1
    stored = get_item(ctx.db, MENU_ID)
    assert stored["reason"]["text"] == "Answered (text)"
    assert stored["answer"]["receipt"]["state"] == "recorded"
    assert (status, replayed["replayed"], replayed["receipt"]["state"]) == (202, True, "recorded")


def test_the_applier_sets_the_item_sending_before_it_calls_the_router(tmp_path):
    ctx, d = menu_ctx(tmp_path)
    seen = []
    called = ctx.run
    async def watching(argv, **kw):
        item = get_item(ctx.db, MENU_ID)
        seen.append((item["state"], item["answer"]["receipt"]["text"], item["answer"]["hold_id"]))
        return await called(argv, **kw)
    ctx.run = watching
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await reply(c, d, body_for(ctx, hold_ms=0))).status == 202
            await until(lambda: get_item(ctx.db, MENU_ID)["state"] == "answered")
    run(go())
    assert seen == [("sending", "Sending", None)]


def test_a_draft_mismatch_ends_the_replys_tries_at_once_and_it_is_never_typed_again(tmp_path):
    # A draft that did not verify is never typed again unseen: its item is `undelivered`, its notice raised, and
    # the question does not come back by itself (C8.21; J90).
    ctx, d = menu_ctx(tmp_path, router={**RECORDED, "status": "refused", "reason": "draft_mismatch"})
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await reply(c, d, body_for(ctx, hold_ms=0))).status == 202
            await until(lambda: get_item(ctx.db, MENU_ID)["state"] == "undelivered")
            return await answered(await reply(c, d, body_for(ctx, hold_ms=0)))
    status, replayed = run(go())
    item = get_item(ctx.db, MENU_ID)
    assert (item["state"], item["stream"], item["reason"]["code"]) == ("undelivered", None, "not_delivered")
    assert (replayed["receipt"]["state"], replayed["receipt"]["code"]) == ("undelivered", "draft_mismatch")
    assert len(router_payloads(ctx)) == 1  # never typed again


def test_undo_returns_the_item_and_types_nothing(tmp_path):
    ctx, d = menu_ctx(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            placed = (await answered(await reply(c, d, body_for(ctx))))[1]
            r = await signed(c, "DELETE", f"/v1/holds/{placed['hold_id']}", keyid=d + ".sig", scalar=1, created=NOW)
            assert r.status == 200
            await ctx.holds.tick(CTX_NOW + 4)
            return await answered(await reply(c, d, body_for(ctx)))
    status, replayed = run(go())
    item = get_item(ctx.db, MENU_ID)
    assert (item["state"], item["stream"] is not None) == ("open", True)
    assert router_payloads(ctx) == [] and replayed["receipt"]["state"] == "cancelled"


def test_a_reply_whose_item_no_longer_holds_it_is_not_sent(tmp_path):
    ctx, d = menu_ctx(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await reply(c, d, body_for(ctx))).status == 202
            item = get_item(ctx.db, MENU_ID)
            put_item(ctx.db, {**item, "answer": {**item["answer"], "answer_id": OTHER_MID}}, CTX_NOW, ctx.tag_key)
            await ctx.holds.tick(CTX_NOW + 4)
            return await answered(await reply(c, d, body_for(ctx)))
    status, replayed = run(go())
    assert router_payloads(ctx) == []
    assert (replayed["receipt"]["state"], replayed["receipt"]["text"]) == ("dropped", "Not sent")


# sanitize.one_line (CC-50): C3.3's order, on the text as John sent it.

@pytest.mark.parametrize("text,code", [
    ("   \n", "empty_text"), ("\n", "empty_text"), ("x" * 2001 + "\t", "text_too_long"), ("x\ty", "one_line"),
    ("x\u2028y", "one_line"), ("x\x00y", "one_line"), ("x\x7fy", "one_line"), ("x\x9fy", "one_line"),
])
def test_one_line_refuses_in_c3_3s_order(text, code):
    with pytest.raises(GatewayError) as refused:
        one_line(text)
    assert refused.value.code == code


@pytest.mark.parametrize("op,line,empty", [
    ("text", "Type something.", True), ("text", "Type something", False), ("text", "type something.", False),
    ("text", "and tell Claude what to do differently", False),
    ("no-then-chat", "and tell Claude what to do differently", True),
    ("no-then-chat", "and tell Claude what to do differently (esc)", True),
    ("no-then-chat", "and tell Claude what to do differently.", False), ("no-then-chat", "Type something.", False),
])
def test_reads_as_empty_is_the_routers_rule(op, line, empty):
    # discord_qna.reads_as_empty at the approved copy: such a draft cannot be told from the field's empty drawing
    assert reads_as_empty(op, line) is empty


def test_one_line_returns_the_sanitized_line_trimmed_with_single_spaces():
    assert one_line("  a  b   c ") == "a b c"
    assert one_line("x" * 2000) == "x" * 2000
    assert one_line("caf\u00e9 \u200bok") == "caf\u00e9 ok"  # the sanitizer's work kept: a zero-width space gone
