"""John's chat messages as the store keeps them (design §7.4, §7.6; contracts C2.2, C3.4, C11.4), whichever call or
executor writes one: the source key of each, its delivery, its row of `answers`, and what the end of one makes of its
chat, unparked, or brought back where the message did not reach its session.

A message is stored under the source key that the chat shaper gives a discussion's turn, `turn:<event>` (Task 22), one
key for each message, so that no second copy is made. A reply from a notification (C7.3, C7.7) is John's message with
`via` `ha` and no device: the store keeps its write under the pseudo device (`receipts.writer_of`), and its event is
`app:ha:<via>:<answer_id>` (`ha_event`, `event_of`), the via the one that its row of `answers` keeps.

Every message goes by the direct route (`executors.conductor`), in a chat that a discussion binds too. (Until CC-271 one
could be submitted to the director's queue instead, by R2 of the approved copy. None ever was.)"""
import copy
import json
import sqlite3

from agent_inbox.context import Context
from agent_inbox.lifecycle import reopen
from agent_inbox.logrule import log_event
from agent_inbox.notify.policy import arrive_again, level_of
from agent_inbox.receipts import HA_DEVICE, new_receipt, record_receipt, writer_of
from agent_inbox.store import get_item, put_item
from agent_inbox.vocab import DELIVERY, RECEIPTS

# The source key's head of a reply to a send of the direct route's, `<it><send_id>` (`executors.conductor.REPLY_KEY`,
# which is this)
SEND_REPLY_KEY = "reply:send:"
# The lines that John's message takes on its way, defined here once for the routes and the chat calls (the coordinator's
# ruling on Task 33, in 35c): C11.2's plain "Not sent", which the app reads "Not sent · Send", and C11.4's "Sending".
NOT_SENT_LINE = RECEIPTS[("refused", "not_sent")]
SENDING_LINE = DELIVERY[("sending", None)]
# The delivery states of John's message while its turn is unfinished (C2.2): the gateway's own before agent-deck
# has the message, those of the director's received, submitting and sent turns and the direct route's sent ones, whose
# reply is still to come (§7.3, UX-9). A chat done for now while one is unfinished is parked on it.
UNFINISHED = ("in_hold", "sending", "saved", "waiting", "not_picked_up", "sent")
_HA_VIA = "iphone"  # C7.3: the via of a tap that no Watch is named for, and of a write whose row keeps none


def app_event(device_id: str, message_id: str) -> str:
    """The event of John's turn from the app's device `device_id` (C8.4): `app:<device>:<message_id>`."""
    return f"app:{device_id}:{message_id}"


def ha_event(via: str, answer_id: str) -> str:
    """The event of John's reply from a notification (C8.4, C7.3): `app:ha:<via>:<answer_id>`, `via` `iphone` or
    `watch` and `answer_id` the id the gateway gave the reply, its `message_id`."""
    return f"app:{HA_DEVICE}:{via}:{answer_id}"


def write_event(db: sqlite3.Connection, writer: str | None, message_id: str) -> str:
    """The event of John's turn whose write the store keeps under `writer` and `message_id`, as a send's row or a
    message names it (`receipts.writer_of`): for the pseudo device, `ha_event` with the via that the write's row of
    `answers` keeps in its payload, the iPhone's for a row that keeps none or is gone; else `app_event`."""
    if writer != HA_DEVICE:
        return app_event(writer, message_id)
    row = db.execute("SELECT CASE WHEN json_valid(payload) THEN json_extract(payload, '$.via') END AS via "
                     "FROM answers WHERE device_id = ? AND answer_id = ?", (HA_DEVICE, message_id)).fetchone()
    via = None if row is None else row["via"]
    return ha_event(via if isinstance(via, str) else _HA_VIA, message_id)


def event_of(db: sqlite3.Connection, message: dict) -> str:
    """The event of the turn that John's `message` is (C8.4): for one from a notification, its `via` `ha`,
    `app:ha:<via>:<message_id>` with the via that its row of `answers` (`ha`, `message_id`) keeps in its payload;
    else `app:<device>:<message_id>` (`write_event` of the message's writer). Its source key is `turn_key` of it."""
    return write_event(db, writer_of(message), message["message_id"])


def turn_key(event: str) -> str:
    """The source key of John's message in the turn whose event is `event`: the chat shaper's own for that turn,
    `turn:<event>` (`shape.chats.shape_discussion_chat`), so that a turn of the director's store and the
    message that the gateway stored for it are one."""
    return f"turn:{event}"


def delivery(state: str, line: str | None, *, hold_id: str | None = None, due_at: str | None = None,
             saved_at: str | None = None) -> dict:
    """C2.2's Delivery as the gateway sets it, every key in its order, with `hold_id` and `due_at` only while the
    gateway's hold holds the message: no wait, no send and no reply, and no Send again, which only a turn held before
    its send offers."""
    return {"state": state, "wait": None, "line": line, "hold_id": hold_id, "due_at": due_at, "saved_at": saved_at,
            "sent_at": None, "replied_at": None, "resend": False}


def stored_message(db: sqlite3.Connection, source_key: str) -> dict | None:
    """The chat message stored under `source_key`, whole, or None."""
    row = db.execute("SELECT data FROM messages WHERE source_key = ?", (source_key,)).fetchone()
    return None if row is None else json.loads(row["data"])


def record_delivery(db: sqlite3.Connection, device_id: str, message_id: str, given: dict, code: str | None,
                    now: float) -> None:
    """In the caller's transaction: the message's row of `answers`, keyed by the device that the store keeps it under
    (`receipts.writer_of` of the message) and its id, given its delivery `given` as a receipt is given
    (`receipts.record_receipt`): its state, and its line, with `code` the reason of a refusal or a drop. No replay
    returns it, since C3.4's 202 carries no receipt; it says how far the gateway carried the message."""
    record_receipt(db, device_id, message_id, new_receipt(given["state"], code, given["line"], now))


def unfinished(db: sqlite3.Connection, chat_id: str) -> bool:
    """Whether a turn of John's in the chat is unfinished (§7.3, UX-9): a message of his, from the app or elsewhere,
    whose delivery is still on its way (`UNFINISHED`), its reply still to come."""
    return db.execute("SELECT 1 FROM messages WHERE chat_id = ? AND json_extract(data, '$.from') = 'john' "
                      "AND json_extract(data, '$.delivery.state') IN (SELECT value FROM json_each(?)) LIMIT 1",
                      (chat_id, json.dumps(UNFINISHED))).fetchone() is not None


# C2.2's delivery states of a message of John's that hera cannot say reached its session (CC-180; the coordinator's
# ruling of 2026-12-09): held before anything was typed; held where the text may or may not have landed, which no
# reply is matched to after; and refused after its acceptance, a dropped hold's among them. With them
# `session_stopped` under the line that says it was not sent (`_STOPPED_UNSENT`). Not among them: `held_no_reply` and
# `session_stopped` under the line that says it was sent, which reached the session and got no reply; `cancelled`,
# his own Undo; `replied`; and every state on its way (`UNFINISHED`), `not_picked_up` among those.
UNDELIVERED = ("held_unsent", "held_uncertain", "refused")
_STOPPED_UNSENT = DELIVERY[("session_stopped", "not-sent")].rpartition("}")[2]  # "; your message was not sent"
_BACK = ("done_for_now", "resolved_elsewhere")  # the states that a chat is brought back from (`withdrawal._BROUGHT_BACK`)


def undelivered(given: dict | None) -> bool:
    """Whether the delivery `given` of a message of John's says that it did not reach its session, or that hera
    cannot say that it did (`UNDELIVERED`; C2.2): the end that brings back a chat which the message parked
    (`back_undelivered`)."""
    if not given:
        return False
    stopped = given["state"] == "session_stopped" and (given["line"] or "").endswith(_STOPPED_UNSENT)
    return given["state"] in UNDELIVERED or stopped


def back_undelivered(ctx: Context, chat_id: str, device_id: str | None, message_id: str | None, given: dict | None,
                     now: float) -> None:
    """In the caller's transaction, once John's message that the store keeps under `device_id` and `message_id`
    (`receipts.writer_of`) has been given the delivery `given`: where that says the message did not reach its
    session (`undelivered`) and the message is one that parked its chat (C3.4's `park`, kept in its row of
    `answers`; CC-180), the chat `chat_id`, out of the stream, comes back into its run, unparked (`lifecycle.reopen`),
    so that the line under his message is seen: he pressed a link, and must learn that it did not go. A chat that
    notifies as it then stands arrives again for the notifier, as one that a reply to his own message brings back
    (`notify.policy.arrive_again`). Once for a message: its row is marked `park_back`, so that a delivery written
    again in the same state, as the engine's shaping of a turn's row writes one, brings back no chat that he has
    put down since. A message that parked nothing, a Send again's and a notification's reply among them, brings
    nothing back. A chat that something else brought into the stream meanwhile is left where it is, its message's
    row marked all the same: the mark is what says that the chat stands for the message, and while it does no
    rule of the tick takes the chat out (`currency.stands_undelivered`; CC-180)."""
    if device_id is None or message_id is None or not undelivered(given):
        return
    row = ctx.db.execute("SELECT CASE WHEN json_valid(payload) THEN json_extract(payload, '$.park') END AS park, "
                         "CASE WHEN json_valid(payload) THEN json_extract(payload, '$.park_back') END AS back "
                         "FROM answers WHERE device_id = ? AND answer_id = ? AND op = 'message'",
                         (device_id, message_id)).fetchone()
    if row is None or row["park"] != 1 or row["back"] == 1:
        return
    chat = get_item(ctx.db, chat_id)
    if chat is None or chat["chat"] is None:
        return
    ctx.db.execute("UPDATE answers SET payload = json_set(payload, '$.park_back', json('true')) WHERE device_id = ? "
                   "AND answer_id = ?", (device_id, message_id))
    if chat["state"] not in _BACK:  # a row already, which now stands for the message as one brought back does
        return
    back = put_item(ctx.db, reopen(chat), now, ctx.tag_key)
    if level_of(back) is not None:
        arrive_again(ctx.db, chat_id, now)
    log_event("park.undelivered", chat=chat_id, message=message_id, state=given["state"])


def still_parked(db: sqlite3.Connection, chat: dict) -> bool:
    """Whether the stored `chat`, parked on a turn of John's when it was done for now, is parked still: while a turn of
    his is unfinished (`unfinished`), so that one refused, undone, or ended with no reply to come unparks it (UX-9;
    the coordinator's ruling on Task 33, in 35c)."""
    return chat["chat"]["parked"] and unfinished(db, chat["id"])


def repark(ctx: Context, chat_id: str, now: float) -> None:
    """In the caller's transaction, once a turn of John's in the chat `chat_id` has settled: the stored chat's
    `parked` as his turns now leave it (`still_parked`), written when that changed it."""
    chat = get_item(ctx.db, chat_id)
    if chat is not None and chat["chat"] is not None and chat["chat"]["parked"] != still_parked(ctx.db, chat):
        out = copy.deepcopy(chat)
        out["chat"]["parked"] = False
        put_item(ctx.db, out, now, ctx.tag_key)
