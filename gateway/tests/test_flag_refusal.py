"""A flagged session refuses every answer from the app (John's J274 of 2026-12-24, CC-261): while it is flagged no
button sends it anything, and the one way in is its chat, whose messages go as always. The refusal is `needs_pane`,
which keeps a form's answers on the page; it reads the store's `session_flags`, not an item's stamp, so a chat out of
the stream or an item written before the stamp is refused too. A replay of an answer accepted before the flag still
gets its 202."""
import json
import uuid

import pytest

from agent_inbox import flags
from agent_inbox.api.writes import bind_write
from agent_inbox.receipts import HA_DEVICE, new_receipt
from agent_inbox.store import session_flags, txn
from agent_inbox.vocab import GatewayError
from tests.helpers import ARES, ha_ctx, poll


def flag(ctx, session=ARES):
    return flags.flag(ctx, session, at=ctx.clock.now(), by="7c1e2b9a40d3", host="hera", now=ctx.clock.now())


def bound(ctx, op, target, device="7c1e2b9a40d3"):
    """One `bind_write` of `op` to `target` by `device`: None where it binds, else the refusal's code."""
    try:
        with txn(ctx.db):
            bind_write(ctx.db, device, str(uuid.uuid4()), op, target, "0" * 64, None,
                       new_receipt("accepted", None, None, ctx.clock.now()), {}, None, ctx.clock.now())
    except GatewayError as error:
        return error.code
    return None


def test_bind_write_refuses_an_answer_of_the_apps_to_a_flagged_session_and_lets_its_chat_through(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    item = poll(ctx)
    chat = "chat:" + ARES
    assert [bound(ctx, op, item["id"]) for op in ("answer", "reply", "chat")] == [None, None, None]
    flag(ctx)
    assert [bound(ctx, op, item["id"]) for op in ("answer", "reply", "chat")] == ["needs_pane"] * 3
    assert bound(ctx, "message", chat, device=HA_DEVICE) == "needs_pane"     # Home Assistant's reply
    assert bound(ctx, "answer", item["id"], device=HA_DEVICE) == "needs_pane"
    assert bound(ctx, "message", chat) is None and bound(ctx, "resend", chat) is None   # his chat: the way in
    assert bound(ctx, "read", item["id"]) is None and bound(ctx, "done", chat) is None
    other = poll(ctx, item_id="qna:00000000000b", asker={**item["asker"], "session_id": "9c8d7e6f-1794000001"})
    assert bound(ctx, "answer", other["id"]) is None                          # another session's
    assert ctx.db.execute("SELECT COUNT(*) FROM answers WHERE state = 'accepted' AND op IN ('answer', 'reply', "
                          "'chat') AND target = ?", (item["id"],)).fetchone()[0] == 3     # the three before the flag
    flags.unflag(ctx, ARES, ctx.clock.now())
    assert bound(ctx, "answer", item["id"]) is None


def test_an_answer_to_a_flagged_sessions_question_is_refused_and_a_replay_of_one_before_is_not(tmp_path):
    from tests.test_native_answer import SID, answer, made
    ctx, pane, item = made(tmp_path / "a")
    flag(ctx, SID)
    status, body = answer(ctx, item, "1", settle=False)
    assert (status, body["error"]["code"]) == (422, "needs_pane") and pane.keys == []
    assert ctx.db.execute("SELECT COUNT(*) FROM answers WHERE answer_id = ?", (ctx.answer_id,)).fetchone()[0] == 0
    ctx, pane, item = made(tmp_path / "b")
    before = str(uuid.uuid4())
    assert answer(ctx, item, "2", hold_ms=3000, settle=False, answer_id=before)[0] == 202
    flag(ctx, SID)
    assert answer(ctx, item, "2", hold_ms=3000, settle=False, again=False, answer_id=before)[0] == 202   # its replay


def test_a_message_in_a_flagged_sessions_chat_goes(tmp_path):
    from tests.test_chat_park import PATH, calls, in_the_stream, opened
    from tests.test_session_chats import WORKER, msg
    ctx, d = opened(tmp_path)
    in_the_stream(ctx)
    flag(ctx, WORKER)
    ((status, body),) = calls(ctx, d, (PATH, msg("Go on.", hold_ms=0)))
    assert status == 202, body


def test_try_again_on_the_notice_of_an_undelivered_answer_is_refused_while_its_session_is_flagged(tmp_path):
    from tests.test_claude_answer import made
    from tests.test_native_answer import answer
    from tests.test_redelivery import act, notices, turn, wait
    from agent_inbox.redelivery import NOTICE_AFTER_S
    ctx, pane, item = made(tmp_path)
    pane.mode = "1"
    answer(ctx, item, "2")
    from tests.test_claude_answer import state
    while state(ctx)[0] == "delivering":
        turn(ctx, wait(ctx)["next_at"] - ctx.clock.now())
    turn(ctx, NOTICE_AFTER_S)
    [notice] = notices(ctx)
    flag(ctx, item["asker"]["session_id"])
    status, body = act(ctx, notice["id"], "redeliver")
    assert (status, body["error"]["code"]) == (422, "needs_pane")
    assert state(ctx)[0] == "undelivered" and len(notices(ctx)) == 1
    assert act(ctx, notice["id"], "reanswer")[0] == 200                       # Answer differently sends nothing


def test_the_notice_of_an_undelivered_answer_waits_for_its_sessions_flag_to_go(tmp_path):
    # the review of 5760eb0a: a notice is a row with no session of its own, so it showed and notified while its
    # question's session was flagged; it is raised once the flag has gone
    from tests.test_claude_answer import made, state
    from tests.test_native_answer import SID, answer
    from tests.test_redelivery import notices, turn, wait
    ctx, pane, item = made(tmp_path)
    pane.mode = "1"
    answer(ctx, item, "2")
    flag(ctx, SID)
    while state(ctx)[0] == "delivering":
        turn(ctx, wait(ctx)["next_at"] - ctx.clock.now())
    turn(ctx, 15)
    turn(ctx, 3600)
    assert notices(ctx) == []
    flags.unflag(ctx, SID, ctx.clock.now())
    turn(ctx, 1)
    turn(ctx, 1)
    assert len(notices(ctx)) == 1


def test_an_answer_whose_tries_end_under_the_flag_raises_its_notice_later(tmp_path):
    # a question that is no session's own call raises its notice as its tries end; under the flag it waits for the
    # tick's next look after the flag has gone, as an own call's does
    from agent_inbox import redelivery
    from tests.helpers import ha_answer
    ctx, _ = ha_ctx(tmp_path)
    item = poll(ctx, answer=ha_answer("sending"))
    flag(ctx)
    with txn(ctx.db):
        redelivery.keep(ctx, item, {"device_id": "7c1e2b9a40d3", "answer_id": str(uuid.uuid4())}, "at_terminal",
                        ctx.clock.now())
    kept = redelivery.read_waits(ctx.db)[item["id"]]
    assert kept["notice"] is None and kept["notice_at"] is not None
    assert not [one for one in redelivery_notices(ctx)]
    flags.unflag(ctx, ARES, ctx.clock.now())
    with txn(ctx.db):
        other = poll(ctx, item_id="qna:00000000000b", answer=ha_answer("sending"))
        redelivery.keep(ctx, other, {"device_id": "7c1e2b9a40d3", "answer_id": str(uuid.uuid4())}, "at_terminal",
                        ctx.clock.now())
    assert len(redelivery_notices(ctx)) == 1                              # with no flag: at once, as before


def redelivery_notices(ctx):
    from agent_inbox.store import open_items
    return [one for one in open_items(ctx.db) if one["id"].startswith("pipe:not-delivered:")]
