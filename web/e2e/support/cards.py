"""The run's gateway, with an owner for the fixture fleet's cards.

dev-menu's menu and dev-permission's dialog are router cards, and the gateway answers no card (CC-271): it serves
each `Answer at the terminal`, and the page lists none of them. Most specs need some question that a tap answers, and
those two are what the fleet has always at hand. So the run's `serve` is started through this file, which has a card
shaped with its options and its Reply live and hands each to the approved copy's own router, as `helpers.card_owner`
stands in for one in the gateway's tests; and a menu's Chat opens its session's chat, as a steward's question's does.
Nothing of it is the product's, so a case that answers one of those two cards shows what the page does with an
answer, and proves nothing of how the gateway delivers one: that is proved by the questions that a session asks in a
call of its own. It is a bridge to CC-272, whose first step, before the copy's readers go, is to have the fleet ask
those two questions as calls of the sessions' own, as dev-approve does, and to delete this file.

    python -P cards.py --env dev --state-dir DIR serve
"""
import asyncio
import json

from agent_inbox import cli, copycaps, engine, route
from agent_inbox.api import dialog, writes
from agent_inbox.clock import parse_ts
from agent_inbox.launch import call_launcher
from agent_inbox.lifecycle import close
from agent_inbox.receipts import HA_DEVICE, holds_answer, line_receipt, record_receipt, with_receipt
from agent_inbox.routercopy import current
from agent_inbox.store import get_item, put_item, txn
from agent_inbox.withdrawal import Withdrawal

LIVE = copycaps.Capabilities(r1=True, r6=True, r8=True)
TRIES = 60  # a second apart, while the row is still being published
VIA = {"iphone": "iPhone", "watch": "Watch"}

shape_card, via, row_outcome = engine.shape_card, route.via, Withdrawal._row_outcome
send_native_answer, is_native = dialog.send_native_answer, dialog.is_native


def live_card(*args, **more):
    item = shape_card(*args, **{**more, "caps": LIVE})
    if (item["escapes"]["chat"] or {}).get("via") == "router-chat":
        item["escapes"]["chat"]["via"] = "conductor"             # opens the session's chat, and types nothing
    if (item["escapes"]["reply"] or {}).get("enabled"):
        item["escapes"]["reply"]["via"] = dialog.NATIVE_TEXT     # the via by which the page and the gateway take one
    return item


def is_card(item):
    return item["id"].startswith("qna:")


def card_via(item):
    return "card" if is_card(item) else via(item)


def outcome_after_its_call(self, item, row, *rest):
    """Rule 1's reading of a row, but for a card whose answer is with `answer_card` now, which closes it itself."""
    return None if item["state"] == "sending" else row_outcome(self, item, row, *rest)


async def answer_native(ctx, item, answer):
    """`executors.native.send_native_answer`, but for a card's Reply, which the copy's router types (C8.8)."""
    if not is_card(item):
        return await send_native_answer(ctx, item, answer)
    (signature,) = ctx.db.execute("SELECT signature FROM answers WHERE device_id = ? AND answer_id = ?",
                                  (answer["device_id"], answer["answer_id"])).fetchone()
    return await answer_card(ctx, item, {**answer, "path": "text", "signature": json.loads(signature)})


async def answer_card(ctx, item, answer):
    """John's option, or his words, typed by the copy's router, and the item and its receipt written by what it says."""
    device_id, answer_id, choice, words = (answer.get(key) for key in ("device_id", "answer_id", "choice", "text"))
    labels = {option["key"]: option["label"] for option in item["options"]}
    payload = {"principal": "app", "question_id": item["native"]["router_id"], "text": choice,
               "expected_label": labels[choice] if words is None else "Type something.",
               "message": f"app:{device_id}:{answer['path']}:{answer_id}", "signature": answer["signature"],
               **({} if words is None else {"op": "text", "body": words})}
    async with ctx.locks.lock(item["asker"]["session_id"]):
        for _ in range(TRIES):
            done = await call_launcher(ctx.cfg, current(ctx.db, ctx.cfg).dir, "router", payload, 90, ctx.run)
            said = done.data if isinstance(done.data, dict) else {}
            if said.get("reason") != "publishing":
                break
            await asyncio.sleep(1)
    now, tz = ctx.clock.now(), ctx.cfg.tz
    took = said.get("status") in ("recorded", "awaiting_confirmation")
    code = said.get("reason") if said.get("reason") in ("changed", "session_changed") else "not_sent"
    receipt = line_receipt("recorded", None, now, tz) if took else line_receipt("refused", code, now, tz)
    with txn(ctx.db):
        stored = get_item(ctx.db, item["id"])
        if stored["state"] == "sending" and holds_answer(stored, device_id, answer_id):
            if not took:
                stored = close(stored, "refused", "refused", now, tz)
            elif words is not None:
                stored = close(stored, "answered", "answered_text", now, tz)
            elif device_id == HA_DEVICE:
                stored = close(stored, "answered", "answered", now, tz, variant=1, key=choice, via=VIA[answer["path"]])
            else:
                secs = max(0, round(now - parse_ts(answer["given_at"])))
                stored = close(stored, "answered", "answered", now, tz, key=choice, secs=secs)
            put_item(ctx.db, with_receipt(stored, device_id, answer_id, receipt), now, ctx.tag_key)
        record_receipt(ctx.db, device_id, answer_id, receipt)
    ctx.bus.notify()


engine.shape_card, route.via, Withdrawal._row_outcome = live_card, card_via, outcome_after_its_call
writes._EXECUTORS["qna"] = answer_card
dialog.send_native_answer, dialog.is_native = answer_native, lambda item: is_card(item) or is_native(item)
raise SystemExit(cli.main())
