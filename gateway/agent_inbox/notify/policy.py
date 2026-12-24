"""The notifier's policy (design §9.1, §9.2, §12.11; C7.8; CC-57, CC-64). Its first part: which items notify, the
20 s that each waits first, what presence holds back, and what turning the notifier on does to what was already
waiting. Its second: what a blocking item that falls due gets, a place of its group's window and so a notification of
its own, or a part in the one summary, by the day's mode. Its third: the outages, Home Assistant's, a host's and the
scanner's, during which and for 180 s after which the items they concern join the summary; the steward's re-page;
and the fresh notification of an item that changed under its own. Its fourth (§9.3, §9.7; C7.9, C11.5): the
withdrawal of a card whose item closed, by a clear, after the line that says how only where the close says that an act
of John's did not go through, by its reason or by his answer that it left unsent (J261; CC-232); and the one line that
says how an answer or a reply from a card ended, where it did not end well.

What the policy remembers of an item is its row of `ha_arrivals`, beside the queue and outside the item as it is
served, so that a restart loses none of it: `seen_at`, the moment the store was first seen to hold the item in the
unread stream as one that notifies, from which its 20 s run; `held`, once presence has held it back; `state`,
`waiting` until the item falls due or never will, and `settled` from then on; `still_open`, the item's
`marks.still_open` as the policy last saw it, so that each turn of the steward's mark is re-paged once; and
`closed_at`, the moment the item's close was dealt with, by the withdrawal or by the intake whose Mark read or Done
for now closed it, null again once the item is back in the stream, so that each close is dealt with once. A row is
never made `waiting` again, which is why an item notifies once: one that comes back into the stream finds its row
settled. A session's own question that comes back after an answer to it was not delivered notifies once more, in
place of the notice of that (`redelivery.returned`; C8.21). The other item that notifies again is a chat: one that a declaration makes notify (C8.12), whose row is set
back to `waiting` for it, in the acceptance's own transaction (`arrive_again`), and one that the reply to a message
of John's own brings back to the stream, whose row is set back in the write that brings it back (C7.9). The row is
never removed, so that a close of the chat always finds it.

What it remembers of an answer or a reply from a card is in that write's own row of `answers`, under the pseudo
device: `lined` in its payload, once its outcome has been dealt with, the code of the line queued for it or `none`
where the outcome sends no line.

The rest of what it remembers is under keys of `meta`. The moment the notifier last turned on is `ha_on_since`,
absent while it is off: whatever was in the stream at that moment, with a row or without one, is settled then and
never falls due, and whatever the time off left to be acted on is settled with it (`turn_on`). The device it was
last on with is `ha_on_device`, the iPhone's id or, while web push was its one carrier, the word `push`
(`Notifier.on_device`), kept while it is off, by which a turning on tells the phone that has the cards already sent
from one that never had them. The windows still open are `ha_windows`. `ha_summary_owed` is there
while the mode `health_only` has held a summary back. `ha_hosts_down` names the hosts the notifier has seen
unreachable, which the catalog alone cannot tell from the hosts it has only just tried for the first time. And
`ha_cards_owed` names the tags of the standing cards that a drop of the queue left with no button that works, until
the next turning on has dealt with them. And `ha_phone_cards` holds what a turning on by push alone ended of the
cards of a phone that `ha_iphone` names by its pairing's name, until the turning on that finds a phone again: the
same name is the same phone, and its cards are then given back (`turn_on`).

An item that joins the summary is told from the others by its `notifications` row, whose `result` is `summarized`:
the summary counts those of them that are still in the unread stream, each time its body is made. The summary's own
row, under its own tag, says when Home Assistant last accepted one and whether it stands on the phone.
"""
import json
import sqlite3
from typing import TYPE_CHECKING

from agent_inbox.clock import parse_ts
from agent_inbox.health import Notices
from agent_inbox.lifecycle import FLAGGED_SQL, UNLISTED_SQL, flagged, unlisted
from agent_inbox.model import group_of, summary_tag, tag_of
from agent_inbox.notify import nonces
from agent_inbox.notify.compose import carries_nonce, compose_summary, line_or_not_sent, replacement_text
from agent_inbox.notify.sender import drop_queue
from agent_inbox.readers import catalog
from agent_inbox.receipts import GATEWAY_DEVICE, HA_DEVICE, writer_of
from agent_inbox.store import get_item, meta_get, meta_set, notification, set_notified, txn
from agent_inbox.vocab import RECEIPTS, REVIEW_FINISHED

if TYPE_CHECKING:  # the context names the notifier, and the notifier's sender is what a due item is queued with
    from agent_inbox.context import Context
    from agent_inbox.notify.carriers import Dispatcher
    from agent_inbox.notify.sender import Sender

DEBOUNCE_S = 20.0  # C7.8: an item's notification falls due this long after its arrival
PRESENCE_S = 60.0  # C7.8, CC-16: a device in front whose last touch is under this old means John is at the app
WINDOW_S = 180.0  # C7.8: a group's window lasts this long from the moment it opens
PLACES = 5  # C7.8: a window's places, the first `active` and the second to the fifth `passive`
SUMMARY_GAP_S = 180.0  # C7.8: a summary is `passive` while the one that stands was accepted under this long ago
HEALTH_ONLY_GAP_S = 3600.0  # C7.8: in the mode `health_only` the summary is posted at most once in this long
RETURN_S = 180.0  # C7.8: after an outage ends, the items it concerned still join the summary for this long

ON_SINCE_KEY = "ha_on_since"  # meta: the moment the notifier last turned on (C7.8), absent while it is off
# meta: the device the notifier was last on with (C7.7, C7.8; `Notifier.on_device`), the id of the iPhone or the
# word `push` where web push was alone, kept while it is off and absent only in a store it has never been on in.
ON_DEVICE_KEY = "ha_on_device"
# meta: the windows still open (C7.8), `{"<group>": {"opened_at": <the moment it opened>, "taken": <its places
# taken>}}`.
WINDOWS_KEY = "ha_windows"
# meta: the moment of the first join for which the mode `health_only` posted no summary (C7.8), absent while none is
# owed: the summary is queued when the 3,600 s since the last one accepted end.
OWED_KEY = "ha_summary_owed"
# meta: the hosts the notifier has seen unreachable (C7.8), a sorted JSON list of their names: a host joins it while
# its `reachable` is false and leaves it once it has been reachable for 180 s, or the catalog has it no longer. A
# reachable host's `since` is when it returned only for a host of this list: for any other it is when the host was
# first tried, which is no return.
HOSTS_DOWN_KEY = "ha_hosts_down"
# meta: the tags of the cards that stand and were owed a card again when the queue was dropped (`drop_unposted`), a
# sorted JSON list, absent while there is none: the next turning on queues each on the iPhone that has it, or ends
# it on another, and forgets the list (`_queue_owed_cards`). A start without the keys leaves it for that turning on.
CARDS_OWED_KEY = "ha_cards_owed"
# meta: the cards that stood on the phone when Home Assistant's path went off under a pairing's name while web push
# stayed on (C7.8; `_keep_phone_cards`): `{"name": <the name `ha_iphone` held>, "at": <the moment of that turning
# on>, "cards": {"<tag>": <the row's `result` then, `sent` or `replaced`>}}`. It is kept while the notifier is on by
# push alone, or off, and through a restart, and forgotten at the next turning on with a phone, which gives the rows
# back where the key holds that name still (`_stand_again`). Absent otherwise.
PHONE_CARDS_KEY = "ha_phone_cards"
_PUSH = "push"  # the word the notifier is on with while web push is its one carrier (`Notifier.on_device`)
_BLOCKING_KINDS = ("poll", "yesno", "chat")  # C7.8: the kinds that notify for being blocking
_HA_DOWN = "pipe:ha-down:"  # the one health notice that is never sent: Home Assistant cannot carry word of its failure
_SCANNER_SILENT = "scanner-silent"  # C11.8: the check whose open episode is the scanner's outage
_STEWARD_QUESTION = "stq:"  # a steward's question, which the gateway reads from the steward's own files (C7.8)
_HOST_NOTICE = "pipe:host-"  # C11.8: the notice of an unreachable host, `pipe:host-<host>:<episode>`

# C7.9: the states an item closes into when it leaves the unread stream; `refused` is one more, once its question is
# gone (`closed`).
CLOSES = frozenset({"answered", "resolved_elsewhere", "answered_on_discord", "defaulted", "policy", "marked_read",
                    "done_for_now", "cleared"})
# C1.5's reasons that say an act of John's did not go through (J261; CC-232): an answer refused, its question changed
# or answered at the terminal, and a goal draft's Confirm that its session refused, which are the two a close carries;
# and an answer uncertain, not applied, not sent at a restart or not delivered, the reasons of states that are no
# close (C1.4), named so that a close which ever carries one is said too. A close for one of these is the one that
# sends its line (`failed`); he needs to know of each, and of no outcome that went well.
FAILED = frozenset({"refused", "not_done", "uncertain", "not_applied", "not_sent_restart", "not_delivered"})
# C11.2's receipts that a close may leave his own answer in and that say it was not sent, or may not have been:
# `refused`, as the executor's `expired` row leaves it (`executors.router._EXPIRED`) and the withdrawal's row `expired`,
# and `uncertain`, as a row resolved elsewhere leaves one still on its way (CC-232 round 2). A close that leaves his
# answer so failed, whatever its reason (`left_unsent`).
UNSENT = frozenset({"refused", "uncertain"})
# CC-237: the closes in which his answer dropped from its hold as its question ended (`dropped`, `resolved`) was
# taken with it, the question gone, superseded or its session ended; never one that he or another answer settled
# (`answered_in_pane`, `answered_on_discord`, `answered_text`; J261) (`left_unsent`).
DROPPED_WITH = frozenset({"question_gone", "superseded", "session_ended"})
# The words that end the receipt `review_finished` (vocab.RECEIPTS) where the Confirm of a task list's whole review
# found, under its walk, the review confirmed at the terminal: REVIEW_FINISHED's `confirmed` in the line's `{what}`
# (`executors.native._FINISHED`, `nativegoalask._finished`; C8.29). That end alone says his act was done another way, by
# him, and no notification says it (J261; CC-232's third and fourth rounds). The same code says two more ends there,
# `kept` and `ended`, in which his Confirm set no list, and `changed`, no input sent, and `review_stopped`, nothing
# confirmed, are failures as well: each of them is said.
REVIEW_CONFIRMED_THERE = RECEIPTS[("refused", "review_finished")].split(": ", 1)[1].format(
    what=REVIEW_FINISHED["confirmed"])
_CARD_MAY_STAND = ("sent", "replaced")  # C7.9: a `notifications` row's `result` while a card of it may be on the phone
# C7.9: the receipts of an answer from a notification that closed its item itself: recorded, applied, and for a
# steward's question delivered, `sent`, which answers its item (C8.17; John's ruling of 2026-12-02 on J99).
_OWN_ENDS = ("recorded", "applied", "sent")
NO_LINE = "none"  # an `answers` row's `lined` for an outcome that sends no line
# C11.5: what the outcome of an answer from a notification sends, by the state its receipt ended in: the code of its
# line, as `Notifier.send_line` takes it, or None for an end that sends none. A state that is no key is no end yet.
_ANSWER_LINES = {"unconfirmed": "unconfirmed", "uncertain": "receipt", "refused": "receipt", "not_applied": "receipt",
                 "dropped": "receipt", "recorded": None, "applied": None}
# C11.5: the same for a reply from a notification, by the state of its message's delivery (C2.2).
_REPLY_LINES = {"held_unsent": "delivery", "held_uncertain": "delivery", "held_no_reply": "delivery",
                "session_stopped": "delivery", "refused": "delivery", "sent": None, "replied": None}
_OF_ONE_WRITE = ("receipt", "delivery")  # the lines whose text is one write's own, read by its id at each attempt
# The ends of an answer and of a reply from a notification that went through: an answer recorded or applied, or
# delivered to its steward, `sent` (C11.2; `_OWN_ENDS`); a reply's message sent, or replied to (C2.2; `_REPLY_LINES`'s
# ends that send no line). A line of one write that waits for its attempt says nothing once that write has come to one
# of them, whatever it was when the line was queued (`Notifier._line_text`; J261, CC-232's fourth round).
ANSWER_WENT_THROUGH = frozenset(_OWN_ENDS)
REPLY_WENT_THROUGH = frozenset(state for state, code in _REPLY_LINES.items() if code is None)


def level_of(item: dict, unsent: tuple[str, ...] = (_HA_DOWN,)) -> str | None:
    """Whether `item` notifies, and as what, by C7.8's table: `time-sensitive` while its `time_sensitive.value` is
    true; else `blocking` while its `blocking.value` is true and it is a `poll`, a `yesno` or a `chat`; else None.
    None too for an item out of the unread stream, for one whose id begins with one of `unsent`, the notices
    that no carrier is on to carry (`Dispatcher.unsent`): an `ha-down` notice alone, unless given; and for whatever
    a conductor or a steward asks or says (`lifecycle.said`; John's word of 2026-12-03), a question, a chat or a
    notice, time-sensitive or not: it never arrives, so it takes no card, no place and no part in a summary, and
    one that waited from before falls due as one that notifies no longer. So too every item of a session that he
    flagged (`lifecycle.unlisted`; J272, CC-248), until the flag goes."""
    if item["stream"] is None or unlisted(item) or item["id"].startswith(unsent):
        return None
    if item["time_sensitive"]["value"]:
        return "time-sensitive"
    if item["blocking"]["value"] and item["kind"] in _BLOCKING_KINDS:
        return "blocking"
    return None


def withholds_host(ctx: Context, item: dict) -> bool:
    """Whether `item` is the notice of an unreachable host whose name is kept from what goes through Home
    Assistant (M12 of the whole-branch review, as ruled): `pipe:host-<host>:<n>`, where the host is one that
    gateway.toml lists as Positron's, or every row it has in the unread stream is a Positron item's. The notice's
    ask names the host and counts its open items, and a Positron item's own notification and the summary both
    withhold that host (C1.6, C7.8); so the notifier composes such a notice as a Positron item is composed, the
    fixed words alone, with Later and Open. The item, and what the app shows of it, are as they were."""
    if not item["id"].startswith(_HOST_NOTICE):
        return False
    host = item["id"][len(_HOST_NOTICE):].rpartition(":")[0]
    if host in ctx.cfg.positron_hosts:
        return True
    rows = ctx.db.execute("SELECT COUNT(*) AS n, COALESCE(SUM(positron), 0) AS positron FROM items "
                          "WHERE host = ? AND stream IS NOT NULL", (host,)).fetchone()
    return rows["n"] > 0 and rows["positron"] == rows["n"]


def present(ctx: Context, item: dict, now: float) -> bool:
    """Whether John is where he would see `item` without a notification (§9.2): at its session, one of whose viewers
    was active within 60 s (`readers.catalog.present`), or at the app on any device, in front with a touch under
    60 s old (CC-16). A touch stamped 60 s or more ahead of `now` is none, as a viewer's activity so stamped is none,
    so that a device's bad clock cannot hold a notification back for good; and neither is a report without a touch."""
    session_id = item["asker"]["session_id"]
    session = None if ctx.catalog is None or session_id is None else ctx.catalog.session(session_id)
    if session is not None and catalog.present(session, now):
        return True
    return any(report["foreground"] and report["touched_at"] is not None
               and abs(now - parse_ts(report["touched_at"])) < PRESENCE_S for report in ctx.presence.values())


def concerned(ctx: Context, item: dict, now: float) -> bool:
    """Whether an outage concerns `item` at `now` (C7.8): one that is open, or one that ended under 180 s ago, a
    return. The outages are three. The carriers', while every carrier that is on is in its outage or its return
    (`Dispatcher.all_out`), concerns every item: with Home Assistant alone that is Home Assistant's, open from its
    opening by unaccepted posts or by a start that found notifications unsent until a post is accepted
    (`Sender.outage`). A host's, while the catalog has the host unreachable, concerns the items whose `asker.host`
    it is; its return is the 180 s from the `since` of a host the notifier has seen unreachable (`note_hosts_down`),
    and a host the catalog has not tried concerns nothing. The scanner's, while a `scanner-silent` episode is open
    and for the 180 s after it is cleared, concerns every item but a steward's question, which is read from the
    steward's own files."""
    db = ctx.db
    if ctx.notifier.sender.all_out(now):
        return True
    host = item["asker"]["host"]
    state = None if ctx.catalog is None else ctx.catalog.hosts().get(host)
    if state is not None and (not state.reachable or (host in _hosts_down(db) and now - state.since < RETURN_S)):
        return True
    if item["id"].startswith(_STEWARD_QUESTION):
        return False
    if _SCANNER_SILENT in Notices(ctx).open_checks():
        return True
    episode = db.execute("SELECT cleared_at FROM checks WHERE name = ?", (_SCANNER_SILENT,)).fetchone()
    return episode is not None and episode["cleared_at"] is not None and now - episode["cleared_at"] < RETURN_S


def turn_off(db: sqlite3.Connection) -> None:
    """The notifier is off: the moment it was on is forgotten, in a transaction of its own, so that the next time it
    is on it turns on afresh (C7.8). The device it was on with is kept (`meta.ha_on_device`), an iPhone's id or the
    word `push` (`Notifier.on_device`). Nothing is written while that moment is forgotten already."""
    if meta_get(db, ON_SINCE_KEY) is not None:
        with txn(db):
            db.execute("DELETE FROM meta WHERE key = ?", (ON_SINCE_KEY,))


def on_with(db: sqlite3.Connection, iphone: str) -> bool:
    """Whether the store has the notifier on, and on with `iphone`: it was on when it last stepped, with the device
    that gateway.toml now names, or with the word `push` where that is what it is on with now
    (`Notifier.on_device`). Where it does not, the notifier's next step that is on is a turning on."""
    return meta_get(db, ON_SINCE_KEY) is not None and meta_get(db, ON_DEVICE_KEY) == iphone


def turn_on(ctx: Context, now: float) -> None:
    """The notifier is on at `now`, with the device it is on with (`Notifier.on_device`): the iPhone that
    gateway.toml names while Home Assistant is a carrier, and the word `push` while web push is alone. Nothing is
    written while it was on already, with that device (`on_with`). Where it was off before, or on with another
    device, a change between an iPhone and `push` among them, this is a turning on: the moment and the device are
    kept and, in the same transaction, everything that the time off left to be acted on is settled, so that the
    first step posts nothing for it (C7.8, §12.11; rulings-2c.md, 16; F4 of the whole-branch review). One rule,
    whatever the notifier was off for:

    - every row still `waiting` is `settled`, and every item now in the unread stream that has no row takes one
      that is `settled`: none of them falls due;
    - what the queue holds is dropped unposted, each row a `dropped` record (`drop_unposted`): nothing wanted before
      the turning on is posted after it, but what a card that stands is owed, below;
    - where there is a push sender, what the push devices' queues hold is dropped too and the summaries they were
      owed are forgotten (`PushSender.turned_on`); the devices' own cards stand, each withdrawn when its item
      closes;
    - each row's `still_open` is brought up to its item's mark, so that a mark that turned meanwhile is no re-page;
    - a summary that was owed, and the windows, are forgotten;
    - each answer and each reply from a card whose outcome has not been dealt with is marked as sending no line
      (`lined` `none`): what an answer came to meanwhile is not said now;
    - and the close of each item that closed with no card of its own standing is stamped as dealt with, its unused
      nonces voided (C7.5), as the withdrawal would.

    The cards that stand, the `notifications` rows whose `result` is `sent` or `replaced`, the summary's among
    them, go by the iPhone (the coordinator's ruling on F4). On the iPhone the notifier was last on with, they are
    on that phone: their rows stand, and the steps withdraw each when its item closes, one that closed meanwhile at
    the first of them, and refresh one whose item changed, as they would have. On another iPhone, which never had
    them, every one of those rows is ended with no body sent, before the closes are stamped: its `result` is
    `cleared` and its `cleared_at` this moment, its item's `notified` with it, and every unused nonce is voided, so
    that nothing is withdrawn from, refreshed on or cleared from a phone that shows none of it. The word `push` is
    another device than any iPhone, so a change between the two ends them likewise: with push alone Home Assistant
    can send no line to the phone that had them. A store that has never had the notifier on names no last device,
    and no card stands in it.

    One other device is the same phone (M1 of the whole-branch review, as ruled and as `_same_phone` narrows it): in
    the web mode the device is the pairing of the phone's browser, and where that pairing was revoked and the phone
    paired again under its name, `ha_iphone` names a new id for the phone that still shows the cards. The rows then
    stand as on the iPhone the notifier was last on with: the steps withdraw each when its item closes, and each
    card whose buttons the revocation voided, for an item still in the stream, is owed a card again
    (`_owe_voided_cards`), so that a question that still waits has buttons that work.

    Where `ha_iphone` holds a pairing's name the same name is the same phone (John's decision of 2026-11-17, which
    takes the place of that narrower rule there): the device the notifier was last on with carried the name, and
    the one it is on with now does. That holds across a time by push alone too. Where Home Assistant's path goes
    off under the name while a device holds a push subscription, by the revocation of the last active pairing of
    the name, that is a turning on by push alone, which ends the cards as on another iPhone since
    nothing can reach the phone; but what it ended is kept (`meta.ha_phone_cards`, `_keep_phone_cards`), and the
    turning on that finds a phone of that name again gives the rows back as they stood (`_stand_again`), so that
    they go by the rule above: a card whose item still waits is posted again with buttons that work, and one whose
    item closed meanwhile is withdrawn at the first step, by its clear and, for a close that failed, its line before it.
    Under another name, or a device's id, what was kept is forgotten and nothing is sent: those cards were never that
    phone's.

    And where the phone only moves from one pairing of its name to another while the notifier is on, a newer
    pairing confirmed beside the older, or the newer of two revoked, there is no turning on at all
    (`phone_moved`): the same phone was reached before and is reached now, so nothing that waits is settled and no
    queue is dropped, here or by the revocation of the newer of two, which keeps the queue where a phone of the name
    is left (`pairing.revoke_device`). The store's device follows, and each card whose buttons that revocation
    voided is owed a card again, as above.

    So the drop of the queue takes nothing from a card on the same iPhone that its item is still owed (round R of
    the fix wave, R1; `drop_unposted`). A withdrawal that the queue held, of an item that closed before the time
    off, is made again at the first step: the drop itself gives the close back to be taken, here or at a start
    without the keys before this. And a card that the drop left with no button that works, for an item still in the
    stream, is queued again (`_queue_owed_cards`): the one behind a re-page's row that had an attempt, or behind a
    line that the queue held with the card that was to follow it."""
    db, iphone = ctx.db, ctx.notifier.on_device()
    if on_with(db, iphone):
        return
    if phone_moved(ctx, iphone):
        with txn(db):
            meta_set(db, ON_DEVICE_KEY, iphone)
            _owe_voided_cards(db)
            _queue_owed_cards(ctx, now)
        return
    last = meta_get(db, ON_DEVICE_KEY)
    name = None if ctx.cfg.ha is None else ctx.cfg.ha.phone_name
    with txn(db):
        meta_set(db, ON_SINCE_KEY, repr(now))
        meta_set(db, ON_DEVICE_KEY, iphone)
        db.execute("UPDATE ha_arrivals SET state = 'settled' WHERE state = 'waiting'")
        for item in _unseen(db):
            _note(db, item, now, "settled")
        drop_unposted(db, now)
        if ctx.notifier.push is not None:
            ctx.notifier.push.turned_on(now)
        db.execute("UPDATE ha_arrivals SET still_open = (SELECT COALESCE(json_extract(items.data, "
                   "'$.marks.still_open'), 0) FROM items WHERE items.id = ha_arrivals.item_id) "
                   "WHERE item_id IN (SELECT id FROM items)")
        db.execute("DELETE FROM meta WHERE key IN (?, ?)", (OWED_KEY, WINDOWS_KEY))
        db.execute("UPDATE answers SET payload = json_set(payload, '$.lined', ?) WHERE device_id = ? "
                   "AND op IN ('answer', 'message') AND json_extract(payload, '$.lined') IS NULL",
                   (NO_LINE, HA_DEVICE))
        if last is not None and last != iphone:
            if _same_phone(db, last, iphone, name):
                _stand_again(ctx, now)
                _owe_voided_cards(db)
            else:
                stood = db.execute("SELECT tag, result FROM notifications WHERE result IN (?, ?)",
                                   _CARD_MAY_STAND).fetchall()
                for row in stood:
                    set_notified(db, row["tag"], None, now, ctx.tag_key, result="cleared", cleared_at=now)
                nonces.void_all(db)
                _keep_phone_cards(db, last, iphone, name, stood, now)
        if iphone != _PUSH:  # on with a phone: what a time by push alone kept of one is used by now, or not its own
            db.execute("DELETE FROM meta WHERE key = ?", (PHONE_CARDS_KEY,))
        _queue_owed_cards(ctx, now)  # after the rows of another iPhone are ended: none of them is `sent` by now
        unstamped = db.execute(
            "SELECT items.data FROM ha_arrivals JOIN items ON items.id = ha_arrivals.item_id "
            "WHERE items.stream IS NULL AND ha_arrivals.closed_at IS NULL AND NOT EXISTS (SELECT 1 FROM notifications "
            "WHERE notifications.item_id = items.id AND notifications.result IN (?, ?))", _CARD_MAY_STAND).fetchall()
        for item in (json.loads(row["data"]) for row in unstamped):
            if closed(item):
                nonces.void_item(db, item["id"])
                db.execute("UPDATE ha_arrivals SET closed_at = ? WHERE item_id = ?", (now, item["id"]))


def phone_moved(ctx: Context, iphone: str | None) -> bool:
    """Whether the notifier, on with `iphone` now, was on at its last step with another pairing of the same phone
    (John's decision of 2026-11-17: under a pairing's name the newest active device of the name is the phone, and
    the same name is the same phone): the store has it on (`meta.ha_on_since`), with a device other than `iphone`;
    `ha_iphone` holds a pairing's name; and both are devices of the roster that carry that name, `iphone` by being
    the phone and the other by its entry, whatever its state (`_carried`). So it is when a browser is paired again
    under the name while the older entry is still active, the phone moving to the newer at its confirmation, and
    when the newer of two is revoked, the phone moving back to the older.

    That is no turning on (`turn_on`): Home Assistant reached this phone before the move and reaches it after, and
    no time off lies between. The word `push` on either side, a device of another name, a key that holds an id,
    and a store that has the notifier off are no move, and go by the turning on's own rule."""
    db = ctx.db
    name = None if ctx.cfg.ha is None else ctx.cfg.ha.phone_name
    last = meta_get(db, ON_DEVICE_KEY)
    if name is None or iphone is None or last is None or last == iphone or _PUSH in (last, iphone):
        return False
    return meta_get(db, ON_SINCE_KEY) is not None and _carried(db, last, name)


def drop_unposted(db: sqlite3.Connection, now: float) -> None:
    """Drop everything the queue holds, unposted, in the caller's transaction, each row one `ha-notify` record with
    the result `dropped` (`sender.drop_queue`; C7.7), and void the unused nonces under the tag of each first
    notification among them, an `item` row under whose tag no body was ever accepted: an attempt of it that was
    posted and never recorded as accepted may be on the phone, and no `notifications` row would lead a close to its
    nonces (C7.5).

    Under a tag whose card stands, the drop keeps what the card is owed (round R of the fix wave, R1, the
    coordinator's ruling), for the turning on to act on by the iPhone (`turn_on`).

    A `replacement` or a `clear` dropped for an item that has closed, while its `notifications` row is still `sent`
    or `replaced`, is a withdrawal that was never made, or never ended: the item's `closed_at` is set null again, so
    that the first step of the notifier on that iPhone takes the close as it took it before, with its clear and, for a
    close that failed, its line (`withdraw`). On another iPhone the turning on ends the row first and stamps the close
    itself. An item that has not closed holds no `closed_at` to lose.

    An `item` row dropped under a `sent` card whose buttons carry a nonce (`carries_nonce`) leaves that card with no
    button that works where the row has had an attempt, a re-page's or a fresh card's, whose composed body voided
    the standing card's nonces, or where no unused nonce is kept under the tag, a line's or a change's having voided
    them (`Notifier.line_then_card`, `refresh_changed`). Its tag is kept in `meta.ha_cards_owed`. A row that has had
    no attempt, over a card whose nonces are unused, is dropped as any other: that card works."""
    owed = []
    for row in drop_queue(db, now):
        stands = notification(db, row["tag"])
        if stands is None or stands["count"] == 0:
            if row["what"] == "item":
                nonces.void_tag(db, row["tag"])
        elif row["what"] == "item":
            if (stands["result"] == "sent" and carries_nonce(json.loads(stands["buttons"]))
                    and (row["attempts"] or not _unused_under(db, row["tag"]))):
                owed.append(row["tag"])
        elif stands["result"] in _CARD_MAY_STAND:  # a replacement or a clear; the summary's row has no item
            db.execute("UPDATE ha_arrivals SET closed_at = NULL WHERE item_id = ?", (stands["item_id"],))
    if owed:
        meta_set(db, CARDS_OWED_KEY, json.dumps(sorted({*_cards_owed(db), *owed})))


def note_hosts_down(ctx: Context, now: float) -> None:
    """Each step that is on, before its arrivals: `meta.ha_hosts_down` brought up to the catalog at `now` (C7.8). A
    host whose `reachable` is false is of it; one of it that is reachable stays for the 180 s from its `since`, its
    return, and leaves it then; and so does one the catalog has no longer. Nothing is written while it stays as it
    is."""
    db = ctx.db
    kept = _hosts_down(db)
    hosts = {} if ctx.catalog is None else ctx.catalog.hosts()
    seen = sorted(name for name, state in hosts.items()
                  if not state.reachable or (name in kept and now - state.since < RETURN_S))
    if seen != kept:
        with txn(db):
            meta_set(db, HOSTS_DOWN_KEY, json.dumps(seen))


def newest(db: sqlite3.Connection) -> int:
    """The seq of the store's newest event, 0 before any: every item as it now stands has a `seq` at or below it,
    since an item's seq is its last change's event's (`store.put_item`). A step keeps it once it has judged the
    items, and its next reads only those that changed after it (`note_arrivals`, `repage`)."""
    return db.execute("SELECT COALESCE(MAX(seq), 0) FROM events").fetchone()[0]


def note_arrivals(db: sqlite3.Connection, now: float, *, after: int = 0,
                  unsent: tuple[str, ...] = (_HA_DOWN,)) -> None:
    """Each item in the unread stream that notifies (`level_of`, with `unsent` the notices that no carrier is on to
    carry) and has no row yet takes one, `waiting`, its 20 s running from `now` (C7.8). Nothing is written while
    there is none.

    `after` is the seq up to which a step before this one has judged the items (`newest`), 0 for none: only the
    items changed since are read, and a row of the stream that does not notify, which has no row to mark it as seen,
    is not parsed again at every step (M6 of the whole-branch review). Whether an item notifies is in its own
    fields, so one that did not, unchanged, still does not; but for the notice of a carrier's own outage, which
    notifies or not by `unsent`, the carriers that are on at the step. One that was passed over while no carrier
    was on to carry it, unchanged, is not read again when a second carrier comes on, as a browser that subscribes
    during the outage, until it changes or the gateway starts again: it is not sent to that carrier (M8 of the
    whole-branch review, parked: the page itself shows health). An item that a declaration makes arrive again needs
    no reading here: its row waits already (`arrive_again`), and `fall_due` judges every row that waits."""
    arrived = [item for item in _unseen(db, after) if level_of(item, unsent) is not None]
    if not arrived:
        return
    with txn(db):
        for item in arrived:
            _note(db, item, now, "waiting")


def arrive_again(db: sqlite3.Connection, item_id: str, now: float) -> None:
    """In the caller's transaction: the item `item_id` arrives again at `now` (C8.12, "an arrival of its own"). Its
    row of `ha_arrivals` is set back to `waiting`, first seen at `now` and not held, and for an item that has no row
    yet one is made so (`_note`); an item that the store does not hold takes none. The row is never removed, so that
    whatever closes the item between this and the notifier's next step finds it: the withdrawal of the card that
    stood (`withdraw`), and the stamp of an intake that closed it from its own card, each with the row's
    `closed_at` as it was (the coordinator's ruling on Task 7b's parked finding).

    The arrival depends on nothing else: `fall_due` judges every row that waits at each step that is on, whether
    or not the caller's transaction changed the item. Where the item then notifies, its 20 s run from `now`, a
    blocking one is held back for presence, and it is posted under its own tag with new nonces and takes its place
    as any arrival of its level does; one that left the stream meanwhile, or notifies no longer, is settled with
    nothing sent. A step that is a turning on settles it with the rest of the stream first, and it does not fall
    due (`turn_on`). Only three things arrive so: a chat that a declaration makes notify, a chat that the reply
    to a message of John's own brings back to the stream (`Withdrawal._chat_evidence`,
    `executors.conductor._replied`; C7.9), and a session's own question that comes back because an answer to it
    was not delivered, where its notice had not told him so (`redelivery.returned`; C8.21). Any other item
    notifies once."""
    set_back = db.execute("UPDATE ha_arrivals SET state = 'waiting', seen_at = ?, held = 0 WHERE item_id = ?",
                          (now, item_id)).rowcount
    if not set_back:
        item = get_item(db, item_id)
        if item is not None:
            _note(db, item, now, "waiting")


def fall_due(ctx: Context, sender: Dispatcher, now: float) -> None:
    """Judge each `waiting` row at `now` (C7.8). An item that is gone, out of the stream or notifies no longer is
    `settled`, with nothing sent. One whose 20 s have not passed waits. A blocking one that John is present for
    (`present`) is marked `held` and waits; a time-sensitive one is never held back. Any other falls due: its row is
    `settled` and, in the same transaction, a time-sensitive item's own notification is queued with `sender`,
    `time-sensitive` whatever the mode and whatever outage, and a blocking item either takes a place, its own
    notification queued at the place's level, or joins the summary (`_place`, `join_summary`), by the mode, then the
    outages that concern it, then its group's window. Both are the dispatcher's decisions, a card and a join
    (`Dispatcher.card`, `Dispatcher.join`), and the notice of a carrier's own outage that no other carrier is on
    to carry notifies no longer (`Dispatcher.unsent`). Those that fall due together are taken in the order of their
    `since`, ties by id. Nothing is written while nothing changes, and the bus is told when an item joined, since
    its `notified` changed."""
    db = ctx.db
    over, held, due = [], [], []
    flagging = {row[0] for row in db.execute("SELECT items.session_id FROM holds JOIN items ON items.id = holds.target "
                                             "WHERE holds.state = 'held' AND holds.op = 'flag'")}
    for row in db.execute("SELECT item_id, seen_at, held FROM ha_arrivals WHERE state = 'waiting'").fetchall():
        item = get_item(db, row["item_id"])
        if item is not None and flagged(item):
            continue  # it waits with its session's flag, and has its 20 s anew as that goes (`flags.unflag`; CC-248)
        if item is not None and item["asker"]["session_id"] in flagging:
            continue  # his flag is in its Undo: judged as that ends, either way
        level = None if item is None else level_of(item, sender.unsent())
        if level is None:
            over.append(row["item_id"])
        elif now - row["seen_at"] < DEBOUNCE_S:
            continue
        elif level == "blocking" and present(ctx, item, now):
            if not row["held"]:
                held.append(row["item_id"])
        else:
            due.append((item, level))
    if not (over or held or due):
        return
    due.sort(key=lambda entry: (entry[0]["since"], entry[0]["id"]))
    mode = sender.mode(now)
    joined = False
    with txn(db):
        db.executemany("UPDATE ha_arrivals SET held = 1 WHERE item_id = ?", [(item_id,) for item_id in held])
        db.executemany("UPDATE ha_arrivals SET state = 'settled' WHERE item_id = ?",
                       [(item_id,) for item_id in over] + [(item["id"],) for item, _ in due])
        for item, level in due:
            place = "time-sensitive" if level == "time-sensitive" else _place(ctx, item, now, mode)
            if place is None:
                sender.join(item, now)
                joined = True
            else:
                sender.card(item, now, level=place)
    if joined:
        ctx.bus.notify()


def take_place(db: sqlite3.Connection, group: str, now: float, *, mode: str) -> str | None:
    """The level of the next place of `group`'s window at `now` (C7.8), which is taken with it, in the caller's
    transaction where there is one: `active` for the first and `passive` for the second to the fifth; None, and
    nothing written, when the five are taken or, in the mode `summaries`, the one. A window lasts 180 s from the
    moment it opened, and where the group has none open one opens at `now`: the windows that have ended, any
    group's, are dropped from `meta.ha_windows` then, so that the value holds only the windows still open. A place
    once taken is never given again, whatever comes of the post it was taken for. The mode `health_only`, in which
    no item takes a place, and the outages are tried by the caller before this (`_place`)."""
    with txn(db):
        kept = meta_get(db, WINDOWS_KEY)
        windows = {} if kept is None else json.loads(kept)
        window = windows.get(group)
        if window is None or now - window["opened_at"] >= WINDOW_S:
            windows = {name: other for name, other in windows.items() if now - other["opened_at"] < WINDOW_S}
            window = windows[group] = {"opened_at": now, "taken": 0}
        if window["taken"] >= (1 if mode == "summaries" else PLACES):
            return None
        window["taken"] += 1
        meta_set(db, WINDOWS_KEY, json.dumps(windows))
        return "active" if window["taken"] == 1 else "passive"


def join_summary(ctx: Context, sender: Sender | None, item: dict, now: float) -> None:
    """`item` joins the summary at `now` (C7.8), in the caller's transaction: its `notifications` row, and so its
    `notified`, is C7.5's for an item with no notification of its own, the result `summarized`, `first_at` the
    moment it joined, no level, no button, nothing counted. The summary's row is queued with `sender`, Home
    Assistant's, whose mode is asked, so that it is posted for this join, but in the mode `health_only` while Home
    Assistant accepted a summary under 3,600 s ago: nothing is posted then, and one is owed from the first such join
    (`queue_owed_summary`). With no `sender` the item's row is written and nothing is queued or owed."""
    db, tag = ctx.db, summary_tag(ctx.tag_key)
    with txn(db):
        set_notified(db, item["tag"], item["id"], now, ctx.tag_key, level=None, buttons=[], first_at=now, last_at=None,
                     count=0, result="summarized", cleared_at=None)
        if sender is None:
            return
        age = _summary_age(db, tag, now)
        if sender.mode(now) == "health_only" and age is not None and age < HEALTH_ONLY_GAP_S:
            if meta_get(db, OWED_KEY) is None:
                meta_set(db, OWED_KEY, repr(now))
        else:
            sender.enqueue(tag, "summary", now)
            db.execute("DELETE FROM meta WHERE key = ?", (OWED_KEY,))  # the one queued is the one that was owed


def join_queued(ctx: Context, sender: Sender, now: float) -> None:
    """An outage of Home Assistant's opens at `now` (C7.9; the sender's `on_outage`, in the transaction that opens
    it): the queued notifications of blocking items are dropped unposted, and their items, those still in the unread
    stream, join the summary (`join_summary`), whose own row is then what the queue tries again. Replacements,
    clears and time-sensitive notifications stay queued as they are.

    The rows dropped are the `item` rows whose level is not `time-sensitive` and under whose tag no body was ever
    accepted: an item's first notification. A row of an item whose card is on the phone, a re-page or a changed
    item's fresh notification, stays queued as a replacement does, and goes when Home Assistant is back. Such an
    item cannot join the summary: its `notified` is its card's, by which the card is withdrawn when the item closes.
    And where the item changed, or the row has had an attempt, the nonces of the card that stands are void already
    (C7.5; `refresh_changed`, the notifier's compose), so that only the row's own post gives that card buttons that
    work again; a re-page's row that has had no attempt leaves the card's buttons working meanwhile. The bus is told
    when an item joined, since its `notified` changed.

    A row dropped for an item that has left the stream joins nothing, and the nonces issued under its tag are
    voided here: those of an attempt that was not accepted, which no `notifications` row would lead a close to
    (C7.5). An item that joins keeps them until it closes, when the withdrawal voids them by its row."""
    db = ctx.db
    joined = False
    for row in sender.queued("item"):
        stands = notification(db, row["tag"])
        if row["level"] == "time-sensitive" or (stands is not None and stands["count"] > 0):
            continue
        sender.drop(tag=row["tag"], what="item")
        stored = card_item(db, row["tag"])
        if stored is not None:
            join_summary(ctx, sender, stored, now)
            joined = True
        else:
            nonces.void_tag(db, row["tag"])
    if joined:
        ctx.bus.notify()


def queue_owed_summary(ctx: Context, sender: Sender, now: float) -> None:
    """Each step, after what falls due: where a summary is owed (`join_summary`) and the 3,600 s since Home Assistant
    last accepted one have ended at `now`, it is owed no longer, and its row is queued if an item that joined
    meanwhile is still in the unread stream (C7.8). Nothing is written while none is owed or the time has not come."""
    db = ctx.db
    owed = meta_get(db, OWED_KEY)
    if owed is None:
        return
    tag = summary_tag(ctx.tag_key)
    age = _summary_age(db, tag, now)
    if age is not None and age < HEALTH_ONLY_GAP_S:
        return
    with txn(db):
        db.execute("DELETE FROM meta WHERE key = ?", (OWED_KEY,))
        if any(row["joined_at"] >= float(owed) for row in summarized(db)):
            sender.enqueue(tag, "summary", now)


def clear_summary(ctx: Context, sender: Sender, now: float) -> None:
    """Each step, after what falls due: a clear is queued for the summary's tag while a summary stands on the phone,
    its `notifications` row's `result` being `sent`, and none of its items is left in the unread stream (C7.8).
    Nothing is written while that is not so, or while such a clear is queued already."""
    tag = summary_tag(ctx.tag_key)
    stands = notification(ctx.db, tag)
    if stands is None or stands["result"] != "sent" or summarized(ctx.db):
        return
    if any(row["tag"] == tag for row in sender.queued("clear")):
        return
    with txn(ctx.db):
        sender.enqueue(tag, "clear", now)


def repage(ctx: Context, sender: Dispatcher, now: float, *, after: int = 0) -> None:
    """Each step, after the summary's clear: the steward's re-page (C7.8). Each row of `ha_arrivals` whose
    `still_open` is not its item's `marks.still_open` is brought up to it, so that a turn of the mark is dealt with
    once. Where the mark turned true on an item in the unread stream that has had a notification of its own, from
    any carrier (`_carded`), that notification is queued again under its tag for each carrier whose own card it
    follows (`Dispatcher.again`), at the level of the place it takes at `now` (`_place`), with no debounce and no
    hold for presence; its body, and its new nonces, are made when it is posted. With no place left, in the mode
    `health_only` and during an outage that concerns the item, nothing is queued and the card stands. And a
    re-page takes its place only where a carrier would carry it: the dispatcher is asked first which carriers it
    would follow (`Dispatcher.follows`), and where there is none, as where the one device that had the card has
    subscribed anew and the row reads `pushed`, no place is taken and no window opened (M12 of the whole-branch
    review). Items whose marks turned together take places in the order of their `since`, ties by id, as arrivals
    do. Nothing is written while no mark has turned.

    `after` is the seq up to which a step before this one has judged the items (`newest`), 0 for none: a mark turns
    only by a change to its item, so only the items changed since are compared, and the JSON of every item the
    notifier has ever had a row for is not read at every step (M6 of the whole-branch review)."""
    db = ctx.db
    rows = db.execute("SELECT items.data FROM ha_arrivals JOIN items ON items.id = ha_arrivals.item_id "
                      "WHERE items.seq > ? "
                      "AND ha_arrivals.still_open != COALESCE(json_extract(items.data, '$.marks.still_open'), 0)",
                      (after,)).fetchall()
    if not rows:
        return
    turned = sorted((json.loads(row["data"]) for row in rows), key=lambda item: (item["since"], item["id"]))
    mode = sender.mode(now)
    with txn(db):
        for item in turned:
            marked = bool(item["marks"]["still_open"])
            db.execute("UPDATE ha_arrivals SET still_open = ? WHERE item_id = ?", (int(marked), item["id"]))
            if not marked or item["stream"] is None or unlisted(item) or not _carded(db, item["tag"]):
                continue  # and nothing of a conductor's or a steward's is paged again, though its card stood before
            if not any(sender.follows(item)):  # Home Assistant's yes or no, and the devices: no carrier, no place
                continue
            level = _place(ctx, item, now, mode)
            if level is not None:
                sender.again(item, now, level=level)


def refresh_changed(ctx: Context, sender: Sender, now: float) -> None:
    """Each step, after the re-page: the changed item (C7.8, C7.5). Where an item in the unread stream has another
    `display_digest` than the one its `notifications` row holds, the one its card shows, while that row's `result`
    is `sent` and its buttons carry a nonce (`carries_nonce`), the item's unused nonces are voided and a fresh
    notification is queued under the same tag: `passive`, at once, in every mode, taking no place and opening no
    window. It is composed from the item as it stands when it is posted, and the row then holds that digest, so one
    change is one fresh card. A card with Later and Open alone carries no nonce and does not change with its item.

    The voiding does not wait on the queue. A tag that has an `item` row queued already, a re-page's or an earlier
    change's, takes no second row: that row keeps its place and its level, and its body will be the item as it then
    stands, with new nonces. But that row may wait behind a post that Home Assistant does not accept for as long as
    an outage lasts, so the nonces issued under the digest the item had are voided at this step all the same,
    whether the row has had an attempt or none: the standing card's, and those of a body that was posted and not
    accepted, which may be on the phone. The unused nonces of an item are those of the last body composed under its
    tag, since each compose voids the earlier ones, and so are of one digest: where that is the item's own, a body
    composed since the change, they are left. Nothing is written while there is nothing to void and nothing to
    queue, which is every step while a fresh notification waits its turn."""
    db = ctx.db
    rows = db.execute("SELECT notifications.tag, notifications.buttons, items.id, "
                      "EXISTS (SELECT 1 FROM ha_nonces WHERE ha_nonces.item_id = items.id "
                      "AND ha_nonces.state = 'unused' AND ha_nonces.display_digest != items.display_digest) AS live, "
                      "EXISTS (SELECT 1 FROM ha_queue WHERE ha_queue.tag = notifications.tag "
                      "AND ha_queue.what = 'item') AS queued "
                      "FROM notifications JOIN items ON items.id = notifications.item_id "
                      "WHERE notifications.result = 'sent' AND items.stream IS NOT NULL "
                      f"AND NOT {UNLISTED_SQL} "  # a card of a conductor's or a steward's from before stays as it is
                      "AND items.display_digest != notifications.display_digest "
                      "ORDER BY items.seq").fetchall()
    changed = [row for row in rows if (row["live"] or not row["queued"]) and carries_nonce(json.loads(row["buttons"]))]
    if not changed:
        return
    with txn(db):
        for row in changed:
            if row["live"]:
                nonces.void_item(db, row["id"])
            if not row["queued"]:
                sender.enqueue(row["tag"], "item", now, level="passive")


def card_works(db: sqlite3.Connection, tag: str) -> bool:
    """Whether a card stands under `tag` whose buttons work, for an item still in the unread stream: the tag's
    `notifications` row has the `result` `sent`, its buttons carry a nonce (`carries_nonce`), its item is in the
    stream, and an unused nonce is kept under the tag, within its day or past it: a nonce that has expired is still
    `unused`, and its card is one that the line would leave with nothing. It is what a line that goes out under the
    tag would destroy (`Notifier.line_then_card`)."""
    row = db.execute("SELECT notifications.buttons FROM notifications JOIN items ON items.id = notifications.item_id "
                     "WHERE notifications.tag = ? AND notifications.result = 'sent' AND items.stream IS NOT NULL "
                     "AND EXISTS (SELECT 1 FROM ha_nonces WHERE ha_nonces.tag = notifications.tag "
                     "AND ha_nonces.state = 'unused')", (tag,)).fetchone()
    return row is not None and carries_nonce(json.loads(row["buttons"]))


def card_on_its_way(db: sqlite3.Connection, tag: str) -> sqlite3.Row | None:
    """The `item` row that the queue holds under `tag` for an item still in the unread stream, as its `level`, or
    None: a card that is yet to be posted, which a line queued under the tag would drop
    (`Notifier.line_then_card`)."""
    return db.execute("SELECT ha_queue.level FROM ha_queue JOIN items ON items.tag = ha_queue.tag "
                      "WHERE ha_queue.tag = ? AND ha_queue.what = 'item' AND items.stream IS NOT NULL",
                      (tag,)).fetchone()


def closed(item: dict) -> bool:
    """Whether `item` has closed, as C7.9 reads a close: it is out of the unread stream in one of CLOSES, or in
    `refused` with its question gone, which is `refused` out of the stream. `held`, `sending` and
    `awaiting_confirmation` are no closes, though their `stream` is null too, and neither is any state of an item
    still in its run. But an item of a flagged session (`lifecycle.flagged`; J272, CC-248) reads as closed: it is in
    its run still, and its card is taken away as one that left, with no line, since it never failed (`failed`)."""
    return (item["stream"] is None and (item["state"] in CLOSES or item["state"] == "refused")) or flagged(item)


def failed(item: dict) -> bool:
    """Whether `item` has closed (`closed`) and the close says that an act of John's did not go through: its reason is
    one of FAILED, or it left his own answer unsent (`left_unsent`), as a question gone that took his answer with it,
    Not sent. It is the one close that a carrier is sent the line of (`failed_line`; C7.9, C11.5; John's J261 of
    2026-12-21, CC-232). Every other close, an answer from any device or at the terminal, an item resolved elsewhere,
    his own Mark read or Done for now, a default applied or a notice cleared, is said by no notification: its card is
    taken away with no word, Home Assistant's by the clear (`withdraw`) and a push device's by the device itself at
    its next push (`PushSender.withdraw`, `PushSender.payload`'s `stale`). An item that is no longer closed, back in
    its run as `uncertain` or `not_applied` or `open` again with `not_sent_restart`, failed no close, whatever its
    reason says, and a line of its earlier close waiting in a queue is said no more."""
    return closed(item) and not flagged(item) and ((item["reason"] or {}).get("code") in FAILED or left_unsent(item))


def left_unsent(item: dict) -> bool:
    """Whether the close of `item` left his own answer unsent, or perhaps unsent: the answer's receipt is one of UNSENT
    and was stamped at the close's own moment, its reason's `at`, as the executor and the withdrawal settle an answer
    in the write that closes its item (`executors.router._write`; `withdrawal`'s row `expired` and its rows resolved
    elsewhere), and the router's executor keeps such a receipt where its own write comes after that close, unless R1
    recorded the answer. An answer refused before, from which the item came back to be answered at the terminal or
    elsewhere, was stamped at an earlier moment and is not this close's, so that it makes no later close a failure; nor
    does a refusal that says his act was done another way, by him (`done_otherwise`), nor an answer that the gateway
    gave by itself (`writer_of`, GATEWAY_DEVICE), which is no answer of his (CC-237). And his answer dropped from its
    hold as its question ended (`dropped`, `resolved`), stamped when the drop was told, at or after the moment at
    which the close's read began, where the close is one of DROPPED_WITH (CC-237)."""
    receipt = (item["answer"] or {}).get("receipt") or {}
    at, reason = receipt.get("at"), item["reason"] or {}
    if at is None or writer_of(item["answer"] or {}) == GATEWAY_DEVICE:
        return False
    if receipt.get("state") == "dropped":  # C0.3's timestamps, of one width, compare as their times do
        return (receipt.get("code") == "resolved" and reason.get("code") in DROPPED_WITH
                and isinstance(reason.get("at"), str) and at >= reason["at"])
    return receipt.get("state") in UNSENT and not done_otherwise(receipt) and at == reason.get("at")


def done_otherwise(receipt: dict) -> bool:
    """Whether `receipt` refuses his answer because his act was done another way, by him: `review_finished` where the
    walk found the review confirmed at the terminal, its line ending in REVIEW_CONFIRMED_THERE. Its other two ends,
    kept and ended, are not, nor is any other refusal (CC-232's fourth round)."""
    return receipt.get("code") == "review_finished" and str(receipt.get("text") or "").endswith(REVIEW_CONFIRMED_THERE)


def withdrawal_says(db: sqlite3.Connection, item: dict) -> bool:
    """Whether Home Assistant's withdrawal of `item`'s card says a line before its clear (`withdraw`): where the close
    failed (`failed`), but not where its one failure is an answer from that card itself left unsent (`left_unsent`,
    the answer being the pseudo device's, `writer_of`) whose outcome is still to be said, its row of `answers` holding
    no `lined`: `say_outcomes` says that by its own line, so that the phone is told once (CC-232's third round). It
    says each answer's outcome once, at its first end, so an answer whose outcome was said already, as an earlier
    `Uncertain`, or that has no row to say it by, is said by the withdrawal's line (the fourth round). A push device,
    which is told no outcome of a card's answer, is sent the line all the same (`PushSender.withdraw`)."""
    if not failed(item):
        return False
    if (item["reason"] or {}).get("code") in FAILED or writer_of(item["answer"] or {}) != HA_DEVICE:
        return True
    row = db.execute("SELECT json_extract(payload, '$.lined') FROM answers WHERE device_id = ? AND answer_id = ?",
                     (HA_DEVICE, item["answer"].get("answer_id"))).fetchone()
    return row is None or row[0] is not None


def failed_line(item: dict, tz: str, *, origin: str) -> str:
    """The line that says how `item`'s close failed (`failed`; C11.5), a replacement's under its tag: where the reason
    is one of FAILED, its own, `{reason} · {time}` (`compose.replacement_text`, `withdrawn`); else, the close having
    left his answer unsent (`left_unsent`), that answer's receipt's text as it stands, `Not sent` or `Uncertain: check
    the session`, as C11.5 says an answer's outcome (`compose.line_or_not_sent`). The reason of such a close, as
    `Question gone`, says nothing of his answer. `origin` is where the replacement's link points."""
    if (item["reason"] or {}).get("code") in FAILED:
        return replacement_text(item, "withdrawn", tz, origin=origin)
    return line_or_not_sent(item, ((item["answer"] or {}).get("receipt") or {}).get("text"), origin)


def closed_by_own(db: sqlite3.Connection, item: dict) -> bool:
    """Whether the close of `item` is its own notification's (C7.9), for which nothing more is sent. It is in three
    cases.

    The item's answer is one from the card that stands, and ended `recorded` or `applied`, or delivered to its
    steward, `sent`, with no line of its own: its `by` is `ha`, its receipt is in one of the three, and its row of
    `answers`, the pseudo device's `answer` under
    its `answer_id`, has no line queued or sent for it, its `lined` absent or `none`, and was made at or after the
    `notifications` row's `last_at`. The row is what tells an answer that went well from one whose line went out
    first: an answer said `Uncertain: check the session` or `Unconfirmed: check the terminal` and recorded later holds
    that line's code, so its item's close is withdrawn as any other is: the clear takes that line, true no longer, off
    the phone, after the one that says how the item closed where that close failed. `lined` is still absent at the step
    of a close that came with its record, since the outcomes are judged after the withdrawals. And an answer older than
    the body that stands, one that a re-page or a fresh card has followed on an item that came back, is not that card's.

    The intake, whose Mark read or Done for now closed it, stamped its row's `closed_at` in closing it.

    `answers` holds a reply from the card that stands whose message was sent: a row of the pseudo device, a
    `message` to the item, whose `lined` is `none` and which was made at or after the `notifications` row's
    `last_at`, so that a reply from a card since replaced, by a line or by a re-page, is none. A chat stays open
    after John's message, so nothing can stamp it at the reply, and the row is what its close is judged by, however
    much later it comes.

    The withdrawal asks this before it stamps the row itself: the stamp of a close that it has dealt with reads here
    as the intake's does."""
    answer = item["answer"]
    if answer is not None and answer.get("by") == HA_DEVICE and answer["receipt"]["state"] in _OWN_ENDS:
        if db.execute("SELECT 1 FROM answers JOIN notifications ON notifications.tag = ? "
                      "WHERE answers.device_id = ? AND answers.op = 'answer' AND answers.answer_id = ? "
                      "AND COALESCE(json_extract(answers.payload, '$.lined'), ?) = ? "
                      "AND answers.created_at >= notifications.last_at",
                      (item["tag"], HA_DEVICE, answer["answer_id"], NO_LINE, NO_LINE)).fetchone() is not None:
            return True
    stamped = db.execute("SELECT closed_at FROM ha_arrivals WHERE item_id = ?", (item["id"],)).fetchone()
    if stamped is not None and stamped["closed_at"] is not None:
        return True
    return db.execute("SELECT 1 FROM answers JOIN notifications ON notifications.tag = ? "
                      "WHERE answers.device_id = ? AND answers.op = 'message' AND answers.target = ? "
                      "AND json_extract(answers.payload, '$.lined') = ? "
                      "AND answers.created_at >= notifications.last_at",
                      (item["tag"], HA_DEVICE, item["id"], NO_LINE)).fetchone() is not None


def note_returns(db: sqlite3.Connection) -> None:
    """Each step, after the changed item: each row of `ha_arrivals` that holds a `closed_at` while its item is back in
    the unread stream has it set null, so that the item's next close is dealt with as its first was (C7.9). Nothing
    is written while there is none."""
    back = ("FROM ha_arrivals WHERE closed_at IS NOT NULL "
            f"AND item_id IN (SELECT id FROM items WHERE stream IS NOT NULL AND NOT {FLAGGED_SQL})")
    if db.execute(f"SELECT 1 {back}").fetchone() is not None:
        with txn(db):
            db.execute(f"UPDATE ha_arrivals SET closed_at = NULL WHERE item_id IN (SELECT item_id {back})")


def withdraw(ctx: Context, now: float) -> None:
    """Each step, after the rows back in the stream: withdrawal (C7.9, §9.7). Each item that has closed (`closed`),
    has a `notifications` row and has no `closed_at` in its row of `ha_arrivals` is dealt with once, in one
    transaction: its unused nonces are voided (C7.5), whoever closed it; `closed_at` is stamped `now`; and, where a
    card of it may stand on the phone, the `notifications` row's `result` being `sent` or `replaced`, and the close
    is not its own notification's (`closed_by_own`), a clear is queued under its tag, which takes the card off the
    phone and shows nothing. An item that only joined the summary, and one whose card was cleared or reported
    invalid, sends no clear. Items are taken in the order of their last change.

    Only a close that says an act of John's did not go through (`failed`: by its reason, as his answer refused or a
    goal draft's Confirm not done, or by his answer that it left unsent) is said: the line that says how it failed is
    queued under its tag before the clear (`Notifier.send_line`, the code `withdrawn`, whose text `failed_line` reads
    at each attempt: the reason's, or the receipt of that answer). But where the one failure is an answer from this
    card left unsent whose outcome is still to be said, its outcome's own line says it (`say_outcomes`), and the
    withdrawal sends the clear alone (`withdrawal_says`). Every other close sends
    the clear and no line (John's J261 of 2026-12-21, CC-232: "I do not ever want to receive notifications that an
    answer has been submitted. Just don't."): an answer from any device or at the terminal, an item resolved
    elsewhere, a chat that his own reply or its session took on or that asks nothing (C1.8's rules 10 and 11), his
    own Mark read or Done for now, a default applied, a notice cleared and a stall's page that stood before J92.

    A clear that still waits in the queue for the tag, an earlier withdrawal's that Home Assistant never took, is
    dropped first: the queue keeps one clear a tag, and this one's place is after this close's line, where it has
    one. A `notifications` row is made only for an item that fell due, which has its row of `ha_arrivals` from then
    on, so the item of every card has a row to stamp: a declaration that makes a chat arrive again sets its row back
    to `waiting` and never removes it (`arrive_again`). Nothing is written while no close waits."""
    db, sender = ctx.db, ctx.notifier.sender
    rows = db.execute("SELECT items.data, notifications.result FROM items "
                      "JOIN notifications ON notifications.item_id = items.id "
                      "JOIN ha_arrivals ON ha_arrivals.item_id = items.id "
                      f"WHERE (items.stream IS NULL OR {FLAGGED_SQL}) AND ha_arrivals.closed_at IS NULL "
                      "ORDER BY items.seq").fetchall()
    ended = [(item, row["result"]) for row in rows if closed(item := json.loads(row["data"]))]
    if not ended:
        return
    with txn(db):
        for item, result in ended:
            nonces.void_item(db, item["id"])
            own = closed_by_own(db, item)
            db.execute("UPDATE ha_arrivals SET closed_at = ? WHERE item_id = ?", (now, item["id"]))
            if result in _CARD_MAY_STAND and not own:
                sender.drop(tag=item["tag"], what="clear")
                if withdrawal_says(db, item):
                    ctx.notifier.send_line(item["tag"], "withdrawn", now)
                sender.enqueue(item["tag"], "clear", now)


def say_outcomes(ctx: Context, now: float) -> None:
    """Each step, after the withdrawals: the outcome lines (C7.9, C11.5, §9.3). Each answer and each reply from a
    notification, a row of `answers` under the pseudo device whose op is `answer` or `message`, is judged until its
    outcome is known, and then dealt with once: the row takes `lined` in its payload, the code of the line queued for
    it or `none`. An answer's outcome is the state its receipt ended in: `unconfirmed` queues the line of that code;
    `uncertain`, `refused`, `not_applied` and `dropped` the code `receipt`, the receipt's own text, read at each
    attempt; `recorded` and `applied` nothing; and nothing either for a refusal that says his act was done another
    way, by him (`done_otherwise`: a whole review confirmed at the terminal), which no notification says (J261;
    CC-232's fifth round). A reply's is the state of its message's delivery, the message of the
    chat that is the row's target whose `message_id` is the row's `answer_id`: `held_unsent`, `held_uncertain`,
    `held_no_reply`, `session_stopped` and `refused` queue the code `delivery`, the delivery's own line; `sent` and
    `replied` nothing. Any other state, and a message the store does not hold, is no outcome yet, and the row waits.

    A line goes under the tag of the row's target (`Notifier.send_line`, which voids the tag's nonces), with no clear
    after it, in the order the writes were made. Nothing here stamps a chat's `closed_at`: a chat is still open after
    a reply, and `closed_by_own` reads the row instead. Nothing is written while no outcome is newly known."""
    db = ctx.db
    rows = db.execute("SELECT rowid, answer_id, op, target, receipt FROM answers WHERE device_id = ? "
                      "AND op IN ('answer', 'message') AND json_extract(payload, '$.lined') IS NULL "
                      "ORDER BY created_at, rowid", (HA_DEVICE,)).fetchall()
    known = []
    for row in rows:
        if row["op"] == "answer":
            receipt = json.loads(row["receipt"])
            if done_otherwise(receipt):  # his own act, done another way: dealt with, and said by no line
                known.append((row, None))
                continue
            lines, state = _ANSWER_LINES, receipt["state"]
        else:
            lines, state = _REPLY_LINES, _delivery_state(db, row["target"], row["answer_id"])
        if state in lines:
            known.append((row, lines[state]))
    if not known:
        return
    with txn(db):
        for row, code in known:
            if code is not None:
                args = {"answer_id": row["answer_id"]} if code in _OF_ONE_WRITE else {}
                ctx.notifier.send_line(tag_of(row["target"], ctx.tag_key), code, now, **args)
            db.execute("UPDATE answers SET payload = json_set(payload, '$.lined', ?) WHERE rowid = ?",
                       (code or NO_LINE, row["rowid"]))


def summary(ctx: Context, now: float) -> dict | None:
    """The summary's body for an attempt at `now` (C7.2, C7.8), or None when no item that joined it is still in the
    unread stream, so that there is nothing to say. `{n}` counts those items. The host is named only when all of
    them are on one host and none of them is Positron's, whose own notification withholds it (C1.6). The level is
    `passive` while a summary stands that Home Assistant accepted under 180 s ago, and `active` otherwise: when the
    last one accepted is that old or more, when none ever was, and when the last was cleared since."""
    db = ctx.db
    rows = summarized(db)
    if not rows:
        return None
    hosts = {row["host"] for row in rows}
    host = next(iter(hosts)) if len(hosts) == 1 and not any(row["positron"] for row in rows) else None
    stands = notification(db, summary_tag(ctx.tag_key))
    quiet = stands is not None and stands["result"] == "sent" and now - stands["last_at"] < SUMMARY_GAP_S
    return compose_summary(ctx.tag_key, n=len(rows), host=host, level="passive" if quiet else "active",
                           origin=ctx.cfg.origin)


def summarized(db: sqlite3.Connection) -> list[sqlite3.Row]:
    """The items that joined the summary and are still in the unread stream (C7.8), each as its `host`, whether it
    is Positron's (`positron`) and the moment it joined (`joined_at`). One that a conductor or a steward asks or
    says (`lifecycle.said`), having joined before its asker named one, is counted no more."""
    return db.execute("SELECT items.host, items.positron, notifications.first_at AS joined_at FROM notifications "
                      "JOIN items ON items.id = notifications.item_id "
                      "WHERE notifications.result = 'summarized' AND items.stream IS NOT NULL "
                      f"AND NOT {UNLISTED_SQL}").fetchall()


def card_item(db: sqlite3.Connection, tag: str) -> dict | None:
    """The item under `tag`, whole, while a card may be made of it: it is in the unread stream and is not one that
    a conductor or a steward asks or says (`lifecycle.said`); else None. The one reading for every body that is
    made at its post, Home Assistant's and a push's, and for a queued card that an outage turns into a join: a
    row queued for an item that has left the stream, or that is theirs, is dropped unposted."""
    row = db.execute("SELECT data FROM items WHERE tag = ? AND stream IS NOT NULL", (tag,)).fetchone()
    item = None if row is None else json.loads(row["data"])
    return None if item is None or unlisted(item) else item


def _carded(db: sqlite3.Connection, tag: str) -> bool:
    """Whether any carrier has given the item of `tag` a card of its own (C7.8, the re-page's test; the design of
    2026-11-16, 10.3 item 3): the tag's `notifications` row exists with a `result` other than `summarized`, Home
    Assistant's card or the row a push device's acceptance made, or a row of `push_cards` under the tag reads `sent`
    or `replaced`, a device's own card."""
    had = notification(db, tag)
    if had is not None and had["result"] != "summarized":
        return True
    return db.execute("SELECT 1 FROM push_cards WHERE tag = ? AND result IN (?, ?)",
                      (tag, *_CARD_MAY_STAND)).fetchone() is not None


def _place(ctx: Context, item: dict, now: float, mode: str) -> str | None:
    """The due decision for the blocking `item` at `now`, in the day's `mode` (C7.8), in the caller's transaction:
    the level of the place it takes, for a notification of its own, or None for an item that gets none, which an
    arrival answers by joining the summary and a re-page by leaving its card as it stands. The three are tried in
    C7.8's order, the mode, the outage, the window: in `health_only`, and during an outage that concerns the item or
    its return (`concerned`), no item takes a place or opens a window."""
    if mode == "health_only" or concerned(ctx, item, now):
        return None
    return take_place(ctx.db, group_of(item["asker"]["session_id"], ctx.tag_key), now, mode=mode)


def _queue_owed_cards(ctx: Context, now: float) -> None:
    """In the turning on's transaction, after the queue is dropped (round R of the fix wave, R1): each card that
    the drop, this one or a start's without the keys, left with no button that works (`meta.ha_cards_owed`,
    `drop_unposted`) is queued again under its tag while its `notifications` row is `sent` and its item is in the
    unread stream: `passive`, taking no place and opening no window, as a changed item's fresh notification is
    (`refresh_changed`). The list is forgotten with it. On another iPhone every such row has been ended by now, and
    none is queued."""
    db, owed = ctx.db, _cards_owed(ctx.db)
    if not owed:
        return
    db.execute("DELETE FROM meta WHERE key = ?", (CARDS_OWED_KEY,))
    for tag in owed:
        if db.execute("SELECT 1 FROM notifications JOIN items ON items.id = notifications.item_id "
                      "WHERE notifications.tag = ? AND notifications.result = 'sent' "
                      "AND items.stream IS NOT NULL", (tag,)).fetchone() is not None:
            ctx.notifier.sender.enqueue(tag, "item", now, level="passive")


def _same_phone(db: sqlite3.Connection, last: str, iphone: str, name: str | None = None) -> bool:
    """Whether `iphone`, the device the notifier is on with now, is the phone that `last` was, the one it was last
    on with, under another pairing; `name` is the pairing's name that `ha_iphone` holds, None where it holds a
    device's id.

    Under an id (M1 of the whole-branch review): `last` is a device of the roster that is `revoked` and of platform
    `web`, and `iphone` a `web` device of the same name. That is the entry which `agent-inbox pair` offers to revoke
    as the older one of its name, and its successor (C6.1): a browser's pairing lost and made again on the phone
    that Home Assistant's notify action still reaches, which gateway.toml was then changed to name. Anything else is
    another phone, as it was before, so that the rule fails closed, its cards ended with nothing sent: a device
    named last that is still active, pending or unknown to the roster; another name; the word `push`, which is no
    device's id; and a native pairing on either side, which is the phone's own and whose revocation is a lost
    phone's (C7.7). The coordinator's ruling asked only that the device named last be revoked; the platform and the
    name are asked too because a lost iPhone revoked and a new one named is exactly that case with native devices,
    which is another iPhone.

    Under a name (John's decision of 2026-11-17): the same name is the same phone, whatever the platform of either
    pairing and whatever became of the earlier one. `iphone` carries the name, being the phone by it
    (`pairing.phone`). So it is the same phone where `last` is a device of the roster that carries the name too,
    the notifier having been off between the two, since a move between them while it is on is no turning on
    (`phone_moved`);
    and where `last` is the word `push`, where what a turning on by push alone kept of the phone's cards was kept
    under this name (`meta.ha_phone_cards`). A device of another name, as after the key was changed, the word
    `push` with nothing kept or with another name's cards, and the word `push` as what the notifier is on with now
    are another phone: the rule fails closed there as well."""
    if name is None:
        rows = {row["device_id"]: row for row in db.execute(
            "SELECT device_id, name, platform, state FROM devices WHERE device_id IN (?, ?)", (last, iphone))}
        was, named = rows.get(last), rows.get(iphone)
        return (was is not None and named is not None and was["state"] == "revoked"
                and was["platform"] == named["platform"] == "web" and was["name"] == named["name"])
    if iphone == _PUSH:
        return False
    if last == _PUSH:
        kept = _phone_cards(db)
        return kept is not None and kept["name"] == name
    return _carried(db, last, name)


def _carried(db: sqlite3.Connection, device_id: str, name: str) -> bool:
    """Whether the roster holds the device `device_id` under the name `name`, whatever its state: compared exactly,
    as the key is with an active device's name (`pairing.phones`)."""
    row = db.execute("SELECT name FROM devices WHERE device_id = ?", (device_id,)).fetchone()
    return row is not None and row["name"] == name


def _phone_cards(db: sqlite3.Connection) -> dict | None:
    """`meta.ha_phone_cards`, decoded: what a turning on by push alone kept of the phone's cards; None while there
    is none."""
    kept = meta_get(db, PHONE_CARDS_KEY)
    return None if kept is None else json.loads(kept)


def _keep_phone_cards(db: sqlite3.Connection, last: str, iphone: str, name: str | None, stood: list[sqlite3.Row],
                      now: float) -> None:
    """In the turning on's transaction, once the cards of another device have been ended at `now` (`turn_on`):
    where this is the turning on by push alone that follows the phone under the pairing's name `name`, `iphone`
    the word `push` and `last` a device that carried the name, what stood is kept (`meta.ha_phone_cards`): the
    name, the moment, and each ended row's tag with the `result` it had, `stood`. The phone still shows those
    cards, Home Assistant having been sent nothing, and a pairing made again under the name is that phone
    (`_stand_again`). In every other case nothing is kept, and what an earlier time kept is forgotten: under a
    device's id the successor is named by a change of gateway.toml, as it was."""
    if name is not None and iphone == _PUSH and _carried(db, last, name):
        meta_set(db, PHONE_CARDS_KEY, json.dumps({"name": name, "at": now,
                                                  "cards": {row["tag"]: row["result"] for row in stood}}))
    else:
        db.execute("DELETE FROM meta WHERE key = ?", (PHONE_CARDS_KEY,))


def _stand_again(ctx: Context, now: float) -> None:
    """In the turning on's transaction, on the same phone (`_same_phone`), before the cards that are owed are
    reckoned: what a turning on by push alone ended of this phone's cards and kept (`meta.ha_phone_cards`) is given
    back. Each kept tag whose `notifications` row is still as that turning on left it, `cleared` at its moment,
    takes the `result` it had, `sent` or `replaced`, with no clear standing, and its item's `notified` with it: the
    card is on the phone, and the store says so again. A row that anything has written since is left as it is.
    And where the item of a row given back has closed, with its close stamped at that moment or after it, by that
    turning on or by a step while nothing could reach the phone, the stamp is taken off, so that the first step
    deals with the close as it would have (`withdraw`): its clear, with its line before it where the close failed, or
    nothing where the close was the card's own. A close stamped before that moment was dealt with while the card could
    be reached, and stays so. Nothing is written while nothing was kept, which is every such turning on but the one
    after a time by push alone; the turning on then forgets what was kept."""
    db, kept = ctx.db, _phone_cards(ctx.db)
    if kept is None:
        return
    for tag, result in kept["cards"].items():
        row = notification(db, tag)
        if row is None or row["result"] != "cleared" or row["cleared_at"] != kept["at"]:
            continue
        set_notified(db, tag, None, now, ctx.tag_key, result=result, cleared_at=None)
        db.execute("UPDATE ha_arrivals SET closed_at = NULL WHERE item_id = ? AND closed_at >= ? "
                   "AND item_id IN (SELECT id FROM items WHERE stream IS NULL)", (row["item_id"], kept["at"]))


def _owe_voided_cards(db: sqlite3.Connection) -> None:
    """In the turning on's transaction, on the same phone paired again (`_same_phone`): each card that stands with
    buttons that carry a nonce (`carries_nonce`), its `notifications` row `sent`, and with no unused nonce kept
    under its tag, the revocation of the earlier pairing, or a turning on by push alone between the two, having
    voided them all (C7.5), is owed a card again
    (`meta.ha_cards_owed`), which `_queue_owed_cards` then queues for each whose item is still in the stream:
    `passive`, taking no place, as the card that a dropped queue left with no button is."""
    owed = [row["tag"] for row in db.execute("SELECT tag, buttons FROM notifications WHERE result = 'sent' "
                                             "AND item_id IS NOT NULL ORDER BY tag").fetchall()
            if carries_nonce(json.loads(row["buttons"])) and not _unused_under(db, row["tag"])]
    if owed:
        meta_set(db, CARDS_OWED_KEY, json.dumps(sorted({*_cards_owed(db), *owed})))


def _cards_owed(db: sqlite3.Connection) -> list[str]:
    """`meta.ha_cards_owed`: the tags of the standing cards owed a card again, sorted; none while it is absent."""
    kept = meta_get(db, CARDS_OWED_KEY)
    return [] if kept is None else json.loads(kept)


def _unused_under(db: sqlite3.Connection, tag: str) -> bool:
    """Whether an unused nonce is kept under `tag`."""
    return db.execute("SELECT 1 FROM ha_nonces WHERE tag = ? AND state = 'unused'", (tag,)).fetchone() is not None


def _hosts_down(db: sqlite3.Connection) -> list[str]:
    """`meta.ha_hosts_down`: the hosts the notifier has seen unreachable, sorted; none before it has seen one."""
    kept = meta_get(db, HOSTS_DOWN_KEY)
    return [] if kept is None else json.loads(kept)


def _delivery_state(db: sqlite3.Connection, chat_id: str, message_id: str) -> str | None:
    """The state of the delivery of the message `message_id` of the chat `chat_id` (C2.2), or None for a message
    the store does not hold or one with no delivery."""
    row = db.execute("SELECT json_extract(data, '$.delivery.state') AS state FROM messages "
                     "WHERE chat_id = ? AND message_id = ?", (chat_id, message_id)).fetchone()
    return None if row is None else row["state"]


def _summary_age(db: sqlite3.Connection, tag: str, now: float) -> float | None:
    """How long ago, at `now`, Home Assistant accepted the latest summary, under `tag`; None while it never has."""
    row = notification(db, tag)
    return None if row is None or row["last_at"] is None else now - row["last_at"]


def _unseen(db: sqlite3.Connection, after: int = 0) -> list[dict]:
    """The items in the unread stream that have no row of `ha_arrivals`, whole, oldest change first: all of them,
    or those changed after the seq `after`."""
    rows = db.execute("SELECT data FROM items WHERE stream IS NOT NULL AND seq > ? "
                      "AND id NOT IN (SELECT item_id FROM ha_arrivals) ORDER BY seq", (after,)).fetchall()
    return [json.loads(row["data"]) for row in rows]


def _note(db: sqlite3.Connection, item: dict, now: float, state: str) -> None:
    """In the caller's transaction: `item`'s row, first seen at `now` and in `state`, not held, with the item's
    `marks.still_open` as it stands and no close dealt with."""
    db.execute("INSERT INTO ha_arrivals (item_id, seen_at, state, held, still_open, closed_at) "
               "VALUES (?, ?, ?, 0, ?, NULL)", (item["id"], now, state, int(bool(item["marks"]["still_open"]))))
