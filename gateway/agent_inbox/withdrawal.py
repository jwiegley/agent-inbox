"""Withdrawal and the lifecycle's timers (design §4.7, §4.8, §7.3, §8.3; contracts C1.4, C1.5, C1.8, C3.1, C8.1, C8.2,
C11.2): what the engine's tick does, once registration is done, to the items whose sources say they have left, and to
those whose time has come.

An item leaves only on positive evidence, never because a read failed (§4.8). A store that could not be read, a host
whose listing was not got, a pass that is not new or that read a location with errors, and a steward that the snapshot
lacks each say nothing, and a rule that would read them does nothing. The rules, in the order the tick applies them,
are private methods of the engine, each named for its row of §4.8, given the snapshot, and returning what it wrote:

1. `_router_left_pending`: a card whose router row has left `pending` (C8.1, C8.2).
2. `_superseded_with_continuity`: a card asked again at its location keeps the place of the one it superseded (UX-15).
3. `_question_gone`: a new pass that read a question's location cleanly and found no question there (§4.8), and so a
   prose question's chat, with no send of the gateway's to its session in flight (CC-9).
4. `_steward_evidence`: a DECISIONS.md line that names a steward's q-id, its ledger row gone, or its topic closed.
5. `_chat_evidence`: a human request the gateway did not send, and an agent's new message (§7.3), where a request
   that a later message or a message shown after a hold stands under is one the chat knows, while the approved copy
   carries the marker `handover` (C8.3, C8.9); and then `_declared_evidence`, the engine's other mixin's
   (`declared.Declared`): a declared question whose session has moved on, ended or asked again, or that John
   answered in his own words (C8.12).
6. `_notices_clear`: an error or a stale steward STATUS that cleared, a held key whose hold ended (C8.10), a missed
   menu that left (§8.3), and a stall's page of a store written before J92, which leaves at once.
7. `_transcript_watch`: a Claude card whose call a `question` read of its session no longer shows pending, while its
   router row still holds the question open: answered in its pane (C1.8's rule 7; G-15).
8. `_returns`: Mark read's return, once (§4.7).

After them come the rules of currency (`currency.Currency._current`, the engine's third mixin; C1.8's rules 9 on),
which take out of the stream what is no longer current and can no longer be acted on.

A session ends only by rule 1; an ended session's questions and pages leave by rule 3 on a clean pass and its missed
menu by rule 6 (§4.8, §16.1, §16.2), and its declared question by rule 5 on hera's listing. Every item that leaves
`open`, `held` or `sending` on such evidence is told to the engine's listeners with C3.1's winner, every key of it
present, when the router's row or a DECISIONS.md line names one, the pane's when rule 7 closed it (`pane_winner`),
John's message's when his own words closed a declared question (`declared.johns_words`), and with None otherwise.
"""
import copy
import dataclasses
import json
import re
import sqlite3
import zlib
from collections.abc import Callable
from datetime import UTC, datetime, time, timedelta
from typing import TYPE_CHECKING

from agent_inbox import copycaps
from agent_inbox.clock import parse_ts, ts, utc_hhmm
from agent_inbox.currency import answers_john, human_request, in_flight, waits_on_held, went_on
from agent_inbox.executors.router import (EXPIRED, answered_reason, body_typed_of_row, call_age, row_winner,
                                          settle_from_row)
from agent_inbox.lifecycle import close, reopen
from agent_inbox.logrule import log_event
from agent_inbox.notify.policy import arrive_again, level_of
from agent_inbox.piasks import is_native
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.discussions import ACTIVE, Discussion, Turn
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.readers.scanstate import HERA, PassResult, host_of, location_clean
from agent_inbox.readers.stewards import Decision, QuestionRow, StewardFiles, parse_receipt
from agent_inbox.receipts import holds_answer, line_receipt, record_receipt, with_receipt, writer_of
from agent_inbox.sanitize import sanitize, strip_ansi
from agent_inbox.shape.cards import pending_calls
from agent_inbox.shape.chats import binds
from agent_inbox.shape.risk import norm_label
from agent_inbox.sources import Snapshot
from agent_inbox.store import (IN_FLIGHT_STATES, due_returns, get_item, items_by_ids, open_items, put_item,
                               set_return_at, txn, written_at)
from agent_inbox.vocab import VIA_WORDS

if TYPE_CHECKING:  # the context's own module needs nothing of this one
    from agent_inbox.context import Context

OPEN_ROWS = ("pending", "publishing")  # the router row states that hold a question open (C8.1)
AWAITING_CONFIRMATION_S = 120.0  # C1.4: `awaiting_confirmation` unsettled this long is uncertain
# C8.1: a row still `submitting` under Discord's reply or the policy's is credited to it only once it has stayed so
# this long, the router's own longest run (`discord_qna.CLAIM_HOLD`): its call was killed before it settled the row
CLAIM_HOLD_S = 120.0
CONTINUITY_S = 600.0  # UX-15: a question asked again within 10 minutes of the last one leaving keeps its place
CHAT_READ_S = 60.0  # rule 5: one `question` read a minute for each open discussion chat, at its own second of it
WATCH_S = 60.0  # rule 7: one `question` read of a watched card in this long, counted from its last, its join's included
WATCH_READS = 4  # rule 7: at most this many of its reads start in one tick, the card longest unread first (C1.8)

_HEARD = ("open", "held", "sending")  # the states whose leaving the listeners hear
_ASKING = ("qna", "stq", "menu")  # the items that ask their session's question whatever they show (`asks`)
_TIMED = ("awaiting_confirmation", "submitting")  # the rows of the app's answers whose first sight starts a timer
_CLAIMS = ("discord", "policy")  # the replies that rule 1 credits by the row alone, once it has left `submitting`
_UNSETTLED = ("open", "held", "sending", "refused")  # no outcome yet: `awaiting_confirmation` may begin from these
_CONTINUED = ("superseded", "question_gone")  # the ways the router lets a question go when it is asked again
_BROUGHT_BACK = ("done_for_now", "resolved_elsewhere")  # the chats that an agent's new message brings back (§7.3)
_DECIDER = {"john": "pane", "default": "steward-default", "worker": "worker", "other": "unknown"}  # by, from a label
_STEWARD_CHECK = "steward_status"  # the `where` of a pass whose check of the stewards' STATUS failed whole
_HHMMZ = re.compile(r"([01][0-9]|2[0-3]):([0-5][0-9])Z")  # a Questions row's `since` (steward/CLAUDE.md section 11)
_ITEM_CHANGED = ("item_changed", {})  # C11.2's refusal of an answer whose steward question closed with no decision
_ROW_SETTLES = ("sending", "awaiting_confirmation")  # rule 1 settles their answer by a row that went elsewhere
_TYPED_RECEIPTS = ("sent", "uncertain")  # an answer's receipts once its text was typed to a steward, or may have been
_WATCHED = ("open", "held")  # the states rule 7 watches a card in, with `refused` in its run (C1.8)
_MENU_SUBSTATE = "interactive-menu"  # agent-deck's substate of a session whose pane shows a menu (§4.3 row 19)


class Withdrawal:
    """The rules of withdrawal and the timers, mixed into the engine as its private methods. They use the engine's
    context and sources, its `_store`, `_tell`, `_raise`, `_answer_in_call` and `_answer_typed`, and what registration
    noted in the
    tick: the cards it registered as items of their own (`_new_cards`), the chats that took an agent's new message
    (`_new_agent_messages`) and the sessions it last saw in a menu on a host whose listing is current
    (`_first_menu_at`). The cards and the chats stay noted until rule 5 has run, which uses the last of them, so that a
    tick that fails before then leaves them to the next (the coordinator's ruling on Task 26). Rule 7 reads the
    engine's `_cards` too, for the time of a card's join read. What the rules keep between ticks is in memory and
    costs nothing to lose but a timer's start: when each row was first seen in a timed status, when each chat was last
    read, and, for each card that rule 7 watches, when its transcript was last read and whether its session's leaving
    its menu will read it again. Rule 5's second half is the engine's other mixin's (`declared.Declared`), which
    `_withdraw` calls in its place."""

    def __init__(self) -> None:
        self._row_first_seen: dict[tuple[str, str], float] = {}  # by (row id, status), for the two timed statuses
        self._chat_read_at: dict[str, float] = {}  # by chat id: when its session was last read
        # By chat id, for rule 3: the key of the page that the chat stands on, when the pass last counted began, and
        # how many clean passes in a row have paged no question at its place (`_missed_again`)
        self._page_missed: dict[str, tuple[str | None, float, int]] = {}
        # By chat id, for rule 10: the chat's `since` and the request and the message of the first completed read of
        # its session made since that message (`currency.went_on`).
        self._chat_said: dict[str, tuple[str, str, str]] = {}
        self._watch_read_at: dict[str, float] = {}  # by watched card's item id: its last `question` read (rule 7)
        self._watch_armed: dict[str, bool] = {}  # by watched card's item id: its session's leaving its menu reads it
        self._new_cards: list[tuple[RouterRow, str]] = []  # rows registered as items of their own, until rule 5 ran
        self._new_agent_messages: set[str] = set()  # chats that took an agent's new message, until rule 5 ran
        self._listed: frozenset[str] = frozenset()  # the sessions that the tick's catalog lists
        self._bound_sessions: frozenset[str] = frozenset()  # those whose chat an active discussion binds, this tick

    def _read_reach(self, snap: Snapshot) -> None:
        """What a closed item's Chat can reach this tick (C1.2), read once from its snapshot: the sessions its catalog
        lists, and those with a discussion that binds its chat (`shape.chats.binds`), as the chat's own shaper and
        the calls read it: one in `opening` or `active`, or one that is `new` while the director moves it to a
        thread; any other discussion still `new` binds nothing, and its session's Chat goes by the direct route. A
        discussion store that could not be read binds none."""
        self._listed = frozenset(snap.sessions)
        discussions = () if snap.discussions is None else snap.discussions[0]
        self._bound_sessions = frozenset(discussion.identity.get("session") for discussion in discussions
                                         if binds(discussion))

    def _bound(self, session_id: object) -> bool:
        """Whether this tick's discussions bind the chat of `session_id`; false for no session."""
        return session_id is not None and session_id in self._bound_sessions

    def _reach(self, item: dict) -> dict:
        """`lifecycle.close`'s reach for `item`, by this tick's catalog and bindings (`_read_reach`)."""
        session_id = item["asker"]["session_id"]
        return {"listed": session_id is not None and session_id in self._listed, "bound": self._bound(session_id)}

    async def _withdraw(self, snap: Snapshot) -> None:
        """The rules, in their order (§4.8, C1.8); the cards that registration noted are done with once rule 5's
        first half has run, and its second, the declared questions' (`declared.Declared._declared_evidence`, which
        the engine mixes in beside this class), follows it, and then rule 13, the Pi sessions' `ask_user` calls
        (`piasks.NativeAsks._native_evidence`), before rule 6, so that a missed menu leaves in the tick in which
        the call's item first asks its session's question. The rules of currency, 9 to 12, come last
        (`currency.Currency._current`)."""
        self._router_left_pending(snap)
        self._superseded_with_continuity(snap)
        self._question_gone(snap)
        self._steward_evidence(snap)
        await self._chat_evidence(snap)
        self._new_cards = []
        await self._declared_evidence(snap)
        self._native_evidence(snap)
        self._notices_clear(snap)
        await self._transcript_watch(snap)
        self._returns(snap)
        self._current(snap)

    def _close(self, item: dict, state: str, code: str, now: float, winner: dict | None, *, variant: int = 0,
               receipt: dict | None = None, decision: str | None = None,
               then: Callable[[dict], None] | None = None, **args: object) -> dict:
        """`item` in `state` for the reason `code` (`lifecycle.close`, with this tick's reach, `_reach`), written, and
        told to the listeners with `winner` when it left `open`, `held` or `sending`. `receipt`, when one is given, is
        the receipt of the item's answer, given it by the shared helpers (`receipts`) in the item's own transaction: on
        the answer's row of `answers`, as the answer call's replay returns it (C3.1), the row that the store keeps
        under the answer's writer, the pseudo device for one from a notification (`receipts.writer_of`), and on the
        item while the item holds that answer, with `decision`, when one is given, as the answer's `D-<n>`. `then`,
        when given, is called with the item as written, in the same transaction."""
        closed = close(item, state, code, now, self.ctx.cfg.tz, variant=variant, reach=self._reach(item), **args)
        answer = item["answer"]
        with txn(self.ctx.db):
            if receipt is not None and answer is not None:
                record_receipt(self.ctx.db, writer_of(answer), answer["answer_id"], receipt)
                closed = with_receipt(closed, writer_of(answer), answer["answer_id"], receipt)
                if decision is not None and closed["answer"] is not None:
                    closed["answer"]["decision"] = decision
            written = self._store(closed, item, now)
            if then is not None:
                then(written)
        if item["state"] in _HEARD and state != item["state"]:
            self._tell(item["id"], winner)
        return written

    def _refused_in_sending(self, item: dict, code: str, now: float, **args: object) -> dict | None:
        """C11.2's receipt `refused` for `code`, filled from `args`, of the answer of a steward question that closes
        while the answer is still being sent (the coordinator's ruling on Task 26); for an answer already typed, its
        receipt `sent`, whose question a closed topic or its q-id asked again closes (`item_changed`), or John's line
        for another letter decides (`closed`), `uncertain` in its place, since the steward may have applied the letter,
        or recorded it as a change, unless the steward's reply to the send says S2's `closed <q-id> D-<n>, nothing
        applied` (`_closed_by_reply`), its own word that nothing was applied, which refuses it `closed` with that
        decision (the coordinator's rulings on Task 35, in 35c, and on Task 40d); typed already is also an answer
        whose line its session's record does not show yet, `Sending` still (`_answer_typed`; the ruling of
        2026-12-02 on J99); None for an item in any other state,
        whose answer keeps its receipt, a hold that the listeners drop included."""
        if item["state"] != "sending":
            return None
        if ((item["answer"] or {}).get("receipt") or {}).get("state") == "sent" or self._answer_typed(item):
            closed = _closed_by_reply(self.ctx.db, item)
            if closed is not None:
                return line_receipt("refused", "closed", now, self.ctx.cfg.tz, decision=closed)
            return line_receipt("uncertain", None, now, self.ctx.cfg.tz)
        return line_receipt("refused", code, now, self.ctx.cfg.tz, **args)

    # Rule 1 (§4.7, §4.8; C8.1, C8.2).

    def _router_left_pending(self, snap: Snapshot) -> list[dict]:
        """Each open card whose current row has left `pending`, by the row's status and its winner (`_row_outcome`).
        Nothing is done while the router's store cannot be read, nor for a card whose row the read lacks."""
        if snap.router_rows is None:
            return []
        rows = {row.id: row for row in snap.router_rows}
        timed: dict[tuple[str, str], float] = {}
        written = []
        for item in open_items(self.ctx.db):
            row = rows.get(item["native"]["router_id"]) if item["id"].startswith("qna:") else None
            if row is None or row.status in OPEN_ROWS:
                continue
            try:
                outcome = self._row_outcome(item, row, snap, timed)
                if outcome is not None:
                    state, code, winner, variant, args, receipt = outcome
                    then = self._chat_recorded(item, row, winner, snap.now) if state == "answered" else None
                    written.append(self._close(item, state, code, snap.now, winner, variant=variant, receipt=receipt,
                                               then=then, **args))
            except Exception as error:  # one item that no rule can read is not the others'
                log_event("withdraw.failed", item=item["id"], error=type(error).__name__.lower())
        self._row_first_seen = timed
        return written

    def _chat_recorded(self, item: dict, row: RouterRow, winner: dict | None, now: float
                       ) -> Callable[[dict], None] | None:
        """For a held Chat of the item's own that its row settles `recorded`, what opens its session's chat on the
        question in the close's transaction (`api.dialog.chat_recorded`, C3.3), with the baseline that its applier
        kept with the write, and for a No, then chat the row's word on whether R8 typed John's text
        (`executors.router.body_typed_of_row`), held uncertain when it cannot tell. None for any other answer, and
        while this process's call of the router for it is in flight (`call_age`), whose applier opens the chat itself
        once its call returns, by R8's own word."""
        answer = item["answer"] or {}
        if (answer.get("path") != "chat" or winner is None
                or not holds_answer(item, winner.get("device_id"), winner.get("answer_id"))
                or call_age(self.ctx, writer_of(answer), answer.get("answer_id")) is not None):
            return None
        from agent_inbox.api.dialog import chat_recorded  # the web layer's, which imports this module
        typed = None if answer.get("text") is None else body_typed_of_row(row)
        return lambda closed: chat_recorded(self.ctx, closed, body_typed=typed, now=now)

    def _row_outcome(self, item: dict, row: RouterRow, snap: Snapshot, timed: dict[tuple[str, str], float]
                     ) -> tuple[str, str, dict | None, int, dict, dict | None] | None:
        """What `row`, which has left `pending`, makes of `item`: (state, C1.5 code, winner, variant, the reason's
        arguments, the receipt of the item's own answer or None), or None for nothing yet.

        A row `resolved_elsewhere` was superseded when a newer row shares its location, ended its session when the
        catalog lists the session's host and not the session, or lists it stopped, and is gone otherwise; when its reply
        names the item's own answer, still `sending` or `awaiting_confirmation`, that answer is left uncertain
        (`settle_from_row`; the coordinators' rulings on Task 30, and on Tasks 30c and 31 in 35c), never sending, and
        any other keeps its receipt. A row `expired` (C8.1) was ended by its dialog's own timer with no Enter sent,
        whoever's reply claimed it, Discord's, the standing policy's or the app's: the item goes out with its question,
        `resolved_elsewhere`, `question_gone`, with no winner, so that nobody is credited with an answer that was never
        entered, and the item's own answer, when the reply names it and no hold holds the item, is refused Not sent,
        as the executor settles it (C8.2). For any other status, a Discord reply is `answered_on_discord` and a
        `policy:` one `policy`, but not while the row is still `submitting`: the router claims a row so before its
        walk and may yet end it `expired`, so such a row says nothing yet, and the reply is credited once the row has
        left `submitting`, or has stayed so for CLAIM_HOLD_S from the engine's first sight of it, the router's own
        longest run, after which its call was killed before it settled the row and the card must not wait on it for
        good. An answer of the app's is read as the router executor reads its row
        (`executors.router.settle_from_row`): `answered` once `recorded`, as the executor itself normally settles it
        first; `uncertain` once `unconfirmed`; `awaiting_confirmation` while the row is, until 120 s after the engine
        first saw it so, and `uncertain` then; and `uncertain` once `submitting` has lasted 90 s, counted while the
        item is sending from the start of this process's call of R1 for its own answer, while one is in flight
        (`executors.router.call_age`, on the monotonic clock, under the answer's writer, `receipts.writer_of`; M44 of
        the whole-branch review), else from the item's
        entry into `sending` (its latest event), and else from the first tick that saw the row submitting, never from
        the row's `created` (P-F3). When the reply names the item's own answer, that answer takes the receipt of the
        same reading (C11.2), as it would from the executor, so the strip follows the row (§12.4 A step 7); but while
        the item is still `held` by the answer's own hold, pending (`_own_hold_pending`), such a reply credits the
        answer nothing, since R1 is called for an answer only once its hold is applied and no call of the gateway's
        wrote it: the item is answered in the pane, with no winner, so that the listeners drop the answer's hold at
        once, Not sent (the residual round's ruling on F6's extras); an item that a later Mark read or Done holds after
        the answer's hold was applied is read as above (the R2 round's ruling).
        The first sight of a timed status is kept in `timed` for the next tick. A reply that names no one the router
        knows is answered in the pane, as C11 reads an unknown winner, and so is a row with no reply, whose listeners
        are told of no winner (F-7; the coordinator's ruling on Task 26). An item never goes back: an uncertain one
        stays so while its row waits, since `awaiting_confirmation` begins only before any outcome."""
        winner = row_winner(row.reply, row.choice, snap.now)
        if row.status == EXPIRED:  # nothing was entered, whoever claimed the row: nobody won
            own = (winner is not None and item["state"] != "held"
                   and holds_answer(item, winner.get("device_id"), winner.get("answer_id")))
            receipt = line_receipt("refused", "not_sent", snap.now, self.ctx.cfg.tz) if own else None
            return "resolved_elsewhere", "question_gone", None, 0, {}, receipt
        if row.status == "resolved_elsewhere":
            code = ("superseded" if _newer_at(row, snap.router_rows) else
                    "session_ended" if _session_ended(row, snap) else "question_gone")
            receipt = None
            if (item["state"] in _ROW_SETTLES and winner is not None
                    and holds_answer(item, winner.get("device_id"), winner.get("answer_id"))):
                settled = settle_from_row(row, snap.now, None, launcher_dead=False)
                receipt = None if settled is None else line_receipt(settled[0], None, snap.now, self.ctx.cfg.tz)
            return "resolved_elsewhere", code, winner, 0, {}, receipt
        named = winner or {"by": "unknown", "device_id": None, "via": None, "choice": _choice(row), "at": ts(snap.now)}
        receipt = None
        if named["by"] in _CLAIMS and row.status == "submitting":  # the router at its walk: it may yet read `expired`
            seen = (row.id, row.status)
            timed[seen] = self._row_first_seen.get(seen, snap.now)
            if snap.now - timed[seen] < CLAIM_HOLD_S:
                return None
        if named["by"] == "discord":
            outcome = "answered_on_discord", "answered_on_discord", 0, {}
        elif named["by"] == "policy":
            outcome = "policy", "policy", 0, {}
        elif named["by"] not in ("app", "ha"):
            outcome = "resolved_elsewhere", "answered_in_pane", 0 if named["choice"] is None else 1, {
                "key": named["choice"]}
        elif (item["state"] == "held" and holds_answer(item, named.get("device_id"), named.get("answer_id"))
              and _own_hold_pending(self.ctx.db, item)):
            # A reply in the name of the item's own answer while its hold is pending, which no call of the gateway's
            # wrote, since R1 is called for an answer only once its hold is applied: the gateway never pressed, so the
            # answer is credited nothing, and the item resolved elsewhere with no winner, which drops its hold, Not
            # sent (the residual round's ruling on F6's extras). An item that a later Mark read or Done holds, its
            # answer's hold applied, is read as any answer of the app's (the R2 round's ruling).
            return "resolved_elsewhere", "answered_in_pane", None, 0, {}, None
        else:  # an answer of the app's: its state is one of C1.5's codes too
            first = None
            if row.status in _TIMED:
                seen = (row.id, row.status)
                first = timed[seen] = self._row_first_seen.get(seen, snap.now)
            called_at = first
            if row.status == "submitting" and item["state"] == "sending":
                own = item["answer"] or {}
                age = call_age(self.ctx, writer_of(own), own.get("answer_id"))
                entered = written_at(self.ctx.db, item) if age is None else snap.now - age
                called_at = first if entered is None else entered
            settled = settle_from_row(row, snap.now, called_at, launcher_dead=False)  # rule 1 reads no row still open
            if settled is None:  # submitting, within 90 s; or a status outside C8.1's seven, which says nothing
                return None
            receipt_state, state = settled
            if state == "awaiting_confirmation" and snap.now - first >= AWAITING_CONFIRMATION_S:
                receipt_state = state = "uncertain"
            outcome = _answered(item, row, named, snap.now) if state == "answered" else (state, state, 0, {})
            if holds_answer(item, named.get("device_id"), named.get("answer_id")):  # the reply names its own answer
                receipt = line_receipt(receipt_state, None, snap.now, self.ctx.cfg.tz)
        state, code, variant, args = outcome
        if state == item["state"] or (state == "awaiting_confirmation" and item["state"] not in _UNSETTLED):
            return None
        return state, code, winner, variant, args, receipt

    # Rule 2 (§4.8, UX-15).

    def _superseded_with_continuity(self, snap: Snapshot) -> list[dict]:
        """Each card registered in this tick as an item of its own, at a location whose previous card was superseded
        or went (`_CONTINUED`), closing at most 600 s before the new row's `created`, and asked with the same ask and
        option labels under C8.2's normalization: it takes that card's `since`, and so its place in the stream, and
        is marked re-read now. A question answered and then asked again is a new wait, and keeps its own."""
        written = []
        for row, item_id in self._new_cards:
            try:
                item = get_item(self.ctx.db, item_id)
                if item is None or item["state"] != "open" or item["marks"]["reread_at"] is not None:
                    continue
                again = self._continued(row, item, snap)
                if again is not None:
                    written.append(self._store(again, item, snap.now))
            except Exception as error:
                log_event("withdraw.failed", item=item_id, error=type(error).__name__.lower())
        return written

    def _continued(self, row: RouterRow, item: dict, snap: Snapshot) -> dict | None:
        """`item`, the card of `row`, as rule 2 gives it the place of the card before it at its location: its
        `since` that card's, and marked re-read now; None where no card before it was superseded or went within
        CONTINUITY_S of the row's `created` with the same ask and option labels. The engine's registration asks
        it too, for a card that it is about to store for the first time, so that such a card's first version is
        the one that keeps the place, and no second version follows it in the same tick (J91)."""
        if snap.router_rows is None:
            return None
        earlier = sorted((other for other in snap.router_rows if other.location == row.location
                          and (other.created, other.id) < (row.created, row.id)),
                         key=lambda other: (other.created, other.id))
        found = items_by_ids(self.ctx.db, [f"qna:{other.id}" for other in earlier])
        previous = found[-1] if found else None
        reason = None if previous is None else previous["reason"]
        if (reason is None or previous["state"] != "resolved_elsewhere" or reason["code"] not in _CONTINUED
                or parse_ts(reason["at"]) < row.created - CONTINUITY_S or _asked(previous) != _asked(item)):
            return None
        again = copy.deepcopy(item)
        again["since"] = previous["since"]
        again["marks"]["reread_at"] = ts(snap.now)
        return again

    # Rule 3 (§4.8; C8.2, UX-15).

    def _question_gone(self, snap: Snapshot) -> list[dict]:
        """On a new pass only: each card whose row is still `pending`, and each question page, at a location that the
        pass read cleanly (`location_clean`) and where it found no question, is gone, provided the pass began after the
        question did (`_waiting_since`). A chat that holds a prose question's message, its location and kind kept in
        `native` (CC-9), leaves the same way as `Answered at the terminal`, but not while a send of the gateway's to its
        session is `sending` or `sent` (`send_in_flight`), since John's own answer may be what took the question
        away. A card that a router refusal marked `rereading` has the mark cleared by the first such pass that began
        after the refusal and found its question still there. Locations are compared as the items hold them, sanitized
        (the ruling carried to Task 26, (d)). A card being sent is the executor's.

        A chat leaves so only at the second such pass in a row (`_missed_again`; the coordinator's ruling of
        2026-12-04): one pass that pages no question at a place is the scanner missing it once as well as John
        answering it, and nothing but the pass says which. A pass that did not read the place cleanly, one begun
        before the question and one read while a send is in flight neither count nor end the run; a pass that
        pages a question at the place ends it. A card and a question's page leave at the first, as before."""
        if not snap.state_changed or snap.state is None or snap.state.pass_result is None:
            return []
        p = snap.state.pass_result
        served = _as_served(p)
        rows = None if snap.router_rows is None else {row.id: row for row in snap.router_rows}
        written = []
        standing = set()  # the open chats that stand on a page: the others' runs are forgotten
        for item in open_items(self.ctx.db):
            try:
                begun, location = _waiting_since(item, rows), item["native"]["location"]
                if item["state"] == "sending" or begun is None or location is None:
                    continue
                if item["id"].startswith("chat:"):
                    standing.add(item["id"])
                if not location_clean(served, location):
                    continue
                if location not in served.question_locations:
                    if p.started_at <= begun:
                        continue
                    if not item["id"].startswith("chat:"):
                        written.append(self._close(item, "resolved_elsewhere", "question_gone", snap.now, None))
                    elif not send_in_flight(self.ctx.db, item["chat"]["session_id"]) and self._missed_again(item, p):
                        written.append(self._close(item, "resolved_elsewhere", "answered_in_pane", snap.now, None))
                    continue
                self._page_missed.pop(item["id"], None)  # a question is paged there: no run of passes without one
                if item["marks"]["rereading"] and p.started_at > _refused_at(item):
                    cleared = copy.deepcopy(item)
                    cleared["marks"]["rereading"] = False
                    written.append(self._store(cleared, item, snap.now))
            except Exception as error:
                log_event("withdraw.failed", item=item["id"], error=type(error).__name__.lower())
        for gone in self._page_missed.keys() - standing:
            del self._page_missed[gone]
        return written

    def _missed_again(self, chat: dict, p) -> bool:
        """Whether the pass `p`, which read the place of `chat`'s page cleanly and paged no question there, is the
        second such pass in a row for that page, by the page's key: each pass counts once, by when it began,
        however often it is read. The run is kept in memory, by chat, with the key and the pass last counted; a
        restart begins it again, which costs a page that was answered one pass more."""
        key = chat["native"].get("dedupe_key")
        kept = self._page_missed.get(chat["id"])
        if kept is not None and kept[:2] == (key, p.started_at):
            return kept[2] >= 2
        run = kept[2] + 1 if kept is not None and kept[0] == key else 1
        self._page_missed[chat["id"]] = (key, p.started_at, run)
        return run >= 2

    # Rule 4 (§4.8, §12.4 B; C1.5, C8.5, C11.2).

    def _steward_evidence(self, snap: Snapshot) -> list[dict]:
        """Each open steward question that its steward's files close (`steward_outcome`); a question already put back
        in its run as `not_applied` is the settle's to show (Task 35). A steward the snapshot lacks says nothing (the
        ruling carried to Task 26, (a)). The answer of a question closed in `sending` is refused, on the item and on the
        answer's row of `answers` (`_close`): `closed`, `Already decided: D-<n>`, by John's line for another letter,
        and `item_changed`, `Not sent: item changed`, by a closed topic or its q-id asked again (C11.2; the
        coordinator's ruling on Task 26), or once it was typed `uncertain`, or `closed` by the steward's own S2 line
        (`_refused_in_sending`); but an answer that agent-deck is called for now, whose letter may land, is left
        `sending` by every close of rule 4's, the item_changed close and the decided close alike, for its executor's
        own receipt to settle first (`_answer_in_call`; the coordinator's rulings on Task 35c, in 40d, and on Task 40d).
        The app's own answer, typed, that John's line for its letter records is `applied` with the line's `D-<n>`,
        whatever the item's state, the item answered (`_credited`); and a default stamped after such an answer was sent
        raises the `not-applied` notice, once the close is written, as the settle raises it from `sending`
        (`_late_default`; the coordinator's rulings on Task 35, C1 and C2, in 35c)."""
        written = []
        for item in open_items(self.ctx.db):
            files = snap.stewards.get(item["native"]["steward"]) if item["id"].startswith("stq:") else None
            if files is None or item["state"] == "not_applied":
                continue
            try:
                outcome = steward_outcome(item, files, snap.now)
                if outcome is None:
                    continue
                state, code, winner, variant, args, (refused, refusal) = outcome
                if self._answer_in_call(item):  # its letter may land: the executor's receipt settles it first
                    continue
                if state == "answered":  # the app's own answer, which the steward applied
                    receipt = line_receipt("applied", None, snap.now, self.ctx.cfg.tz)
                    decision = refusal["decision"]
                else:
                    receipt, decision = self._refused_in_sending(item, refused, snap.now, **refusal), None
                notice = self._late_default(item, winner)
                written.append(self._close(item, state, code, snap.now, winner, variant=variant, receipt=receipt,
                                           decision=decision, **args))
                self._raise(notice)
            except Exception as error:
                log_event("withdraw.failed", item=item["id"], error=type(error).__name__.lower())
        return written

    def _late_default(self, item: dict, winner: dict | None) -> tuple[str, dict] | None:
        """The `not-applied` notice of a steward's default, named by `winner`, that closes a question whose answer of
        the app's was typed, or may have been, its receipt `sent` or `uncertain`, when the default is stamped after the
        send, as the settle raises it from `sending` (the coordinator's ruling on Task 35, C2, in 35c); None otherwise.
        The send's time is when it returned, as the answer's row of `answers` keeps it, under the answer's writer
        (`receipts.writer_of`), else, for a send that never returned, the time of its receipt, after which the default
        was surely stamped after the send."""
        answer = item["answer"]
        if (winner is None or winner["by"] != "steward-default" or answer is None
                or (answer.get("receipt") or {}).get("state") not in _TYPED_RECEIPTS):
            return None
        row = self.ctx.db.execute("SELECT payload FROM answers WHERE device_id = ? AND answer_id = ?",
                                  (writer_of(answer), answer["answer_id"])).fetchone()
        returned = None if row is None else json.loads(row["payload"]).get("sent_at")
        sent_at = parse_ts(answer["receipt"]["at"] if returned is None else returned)
        if parse_ts(winner["at"]) <= sent_at:
            return None
        return "not-applied", {"q_id": item["native"]["q_id"], "key": answer["choice"]}

    # Rule 5 (§4.8, §7.3; UX-2, UX-9).

    async def _chat_evidence(self, snap: Snapshot) -> list[dict]:
        """Once in each minute of its own (`_read_due`), each open discussion chat whose session shows a human request
        the gateway did not send leaves as `Answered at the terminal` (`_chat_read`); a chat first seen counts as read
        then, so that its first read too falls at its own second of the minute. Then each chat done for now, or
        answered in the pane, that took an agent's new message since rule 5 last ran comes back to the stream, unread
        and no longer parked: a reply to John's turn, a new bound question (§7.3), or a later message or a message
        shown after a hold that was then the chat's newest agent message, which is the only row's message that
        registration notes (C8.3). Each comes back on its own: one whose write fails is logged, and noted again for
        the next tick. A chat comes back only where it is then current (`currency.Currency._kept_out`; C1.8,
        "Nothing enters to leave at once"): one whose session is gone stays out, and so does one whose newest
        agent turn asks nothing, no longer parked, since the turn that parked it is finished; and one whose turn
        is the agent's, or whose reading by the model is still to come, is noted again, and comes back once that
        turn is finished, or once the reading says that it asks; and one that a question of its session keeps out
        is noted in the store as well (`Currency._note_taken_out`), so that it comes back when the question has
        gone though a restart came between (`Currency._question_back`). A chat that comes back with the reply to
        a message of John's own (`currency.answers_john`; the coordinator's ruling 11), and that notifies as it then stands
        (`notify.policy.level_of`: blocking or time-sensitive, as a declaration makes a chat), arrives again for
        the notifier (`notify.policy.arrive_again`), in the write's own transaction, so that the answer he waited
        for is notified as an arrival is, once (C7.8). A chat that does not notify takes no arrival."""
        written = []
        if snap.discussions is not None:
            discussions, turns = snap.discussions
            reads = {}
            for item in open_items(self.ctx.db):
                if not item["id"].startswith("chat:") or item["source"] != "discussion" or item["state"] != "open":
                    continue
                reads[item["id"]] = self._chat_read_at.get(item["id"], snap.now)
                try:
                    closed = await self._chat_read(item, discussions, turns, snap, reads)
                    if closed is not None:
                        written.append(closed)
                except Exception as error:
                    log_event("withdraw.failed", item=item["id"], error=type(error).__name__.lower())
            self._chat_read_at = reads
            self._chat_said = {chat_id: said for chat_id, said in self._chat_said.items() if chat_id in reads}
        again = set()
        for chat_id in sorted(self._new_agent_messages):
            try:
                item = get_item(self.ctx.db, chat_id)
                if item is not None and item["state"] in _BROUGHT_BACK:
                    back = reopen(item)
                    code, waits = self._kept_out(back, snap)
                    if code is None and not waits:
                        with txn(self.ctx.db):
                            stored = self._store(back, item, snap.now)
                            written.append(stored)
                            if level_of(stored) is not None and answers_john(self.ctx.db, stored, discussions=(
                                    None if snap.discussions is None else snap.discussions[0])):
                                # The answer to his own message: an arrival for the notifier, as its first was
                                arrive_again(self.ctx.db, chat_id, snap.now)
                    elif waits:
                        again.add(chat_id)
                        if code == "superseded":  # under a question: noted in the store too, against a restart
                            self._note_taken_out(chat_id, out=True)
                    elif item["chat"]["parked"]:  # the turn that parked it is finished, with nothing to come back for
                        unparked = {**item, "chat": {**item["chat"], "parked": False}}
                        written.append(self._store(unparked, item, snap.now))
            except Exception as error:  # one chat that cannot come back is not the others'
                log_event("withdraw.failed", item=chat_id, error=type(error).__name__.lower())
                again.add(chat_id)
        self._new_agent_messages = again
        return written

    async def _chat_read(self, item: dict, discussions: list[Discussion], turns: list[Turn], snap: Snapshot,
                         reads: dict[str, float]) -> dict | None:
        """The chat closed when a `question` read of its session finds a newest request that is neither one of its
        discussions' requests nor one of their turns', else None. The read is of the newest discussion that is open,
        bound to its identity, and is made once in each minute of the chat's own (`_read_due`, from its last read in
        `reads`). It is not made for a chat whose newest discussion's request, or a sent turn's, is not on record, since
        any request would read as new (`_unjudged`); a read that held, or that found no request, says nothing. Once the
        read is back, the discussions and their turns are read again, in one read (`Sources.discussions`), and the chat
        is judged by that read alone, its guard and its known requests made again from it, so that a turn of John's
        that the bridge's worker sent while the read ran, `submitting` or `waiting` with its request not yet kept, or
        saved since the snapshot, is never taken for a request the gateway did not send (the whole-branch review's F12);
        a re-read that fails closes nothing. While the approved copy carries the marker `handover` (C8.9), the
        request of every row of the chat's discussions, a later message's and a shown message's, whether Discord holds
        its post yet or not, is one that the chat knows too: a later message can stand under a request that no
        discussion and no turn owns (C8.3, "Withdrawal's rule 5"); without the marker no row counts. And the request
        of every send of the gateway's own direct route to the session is one that the chat knows, whatever the
        send's state, as a poll of its reply gave it (`own_requests`): John's own message under a message that the
        director does not hold is typed so into a session that a discussion binds (C3.4), and so is the label of a
        declared poll's option; while a send that may have typed has no request on record the chat is not judged,
        since any request would read as one that the gateway did not send. The chat is read again from the store
        too.

        The same read is judged for rule 10 (C1.8, "By rule 5's read"; `currency.went_on`, `currency.human_request`):
        a newest request that the chat does not know, under a newest human request that it does, is no request of
        John's, and closes the chat `moved_on` in place of `Answered at the terminal`; and under a newest request that
        the chat knows, a session at work again, or one that said more and stopped, closes it `moved_on` too, but
        for a chat that a declaration stands on, and for one that shows a message of John's that ended held and
        that nothing has answered (`currency.waits_on_held`): its session is then still at work on his own
        message, which is not a session that went on. No chat leaves as `moved_on` while a write of John's to it
        is in flight (`currency.in_flight`)."""
        session_id = item["chat"]["session_id"]
        mine, bound, theirs = _chat_of(session_id, discussions, turns)
        if _unjudged(bound, theirs) or not _read_due(item["id"], reads[item["id"]], snap.now):
            return None
        reads[item["id"]] = snap.now
        session = snap.sessions.get(session_id)
        read = await self.sources.question(bound.identity, None if session is None else session.tool)
        observed = _observed_request(read)
        if observed is None:
            return None
        fresh = await self.sources.discussions()
        if fresh is None:
            return None
        mine, bound, theirs = _chat_of(session_id, *fresh)
        known = {discussion.request for discussion in mine} | {turn.request for turn in theirs}
        if copycaps.of(self.ctx.db).handover:
            known |= {row.request for discussion in mine for row in discussion.rows}
        own = own_requests(self.ctx.db, session_id)
        if _unjudged(bound, theirs) or own is None:
            return None
        current = get_item(self.ctx.db, item["id"])
        if current is None or current["state"] != "open":
            return None
        if observed not in known | own:
            human = human_request(read)
            if human is None or human not in known | own:  # John typed it, or the read cannot say who did
                return self._close(current, "resolved_elsewhere", "answered_in_pane", snap.now, None)
        elif (self._declared_on(current) or waits_on_held(self.ctx.db, current)
              or not went_on(read, current, self._chat_said)):
            return None
        if in_flight(self.ctx.db, current):
            return None
        return self._close(current, "resolved_elsewhere", "moved_on", snap.now, None)

    def _declared_on(self, chat: dict) -> bool:
        """Whether a declaration stands on `chat`, whose own rule then judges whether its session went on
        (`declared.Declared._declared_chat_evidence`; C8.12)."""
        from agent_inbox.declared import standing  # the engine's other mixin's module, which imports this one
        return standing(self.ctx.db, chat["id"]) is not None

    # Rule 6 (§8.3, §4.3 row 19).

    def _notices_clear(self, snap: Snapshot) -> list[dict]:
        """Each notice whose condition cleared, `cleared` with its own line: on a new pass, an error page that the pass
        no longer lists, its location read cleanly, its host's listing with it, so that a session that fails again with
        another text keeps its page
        (`Running again`; the coordinator's ruling on Task 26), and a stale steward page that the pass no longer lists,
        its check of the stewards clean (`STATUS fresh again`); and a held key's page once a new pass that read its
        location cleanly carries its hold no more: the pass does not list the page, and none of its `recovery_holds`
        is the page's hold (`PassResult.holds`), so that the page stands through the passes that carry the hold
        without paging it, and through one that pages it under a key that no `recovery_holds` entry derives, the
        scanner's own listing being the evidence that the hold stands; a `recovery_holds` out of its form, which says
        nothing of any hold, clears none (`Hold ended`; C8.10). And a missed menu leaves as gone once another open
        item asks its session's question (`asked_sessions`: a notice of the session's asks none, nor does an item
        that cannot be read), or once a current listing of its host shows the session out of its menu, or not at all
        (`_menu_left`).

        A stall page is no item any more (John's ruling of 2026-12-01, J92; `Engine._register_pages`): one stored
        before that ruling is closed here at the first tick that meets it, `cleared` as `expired`, whatever its pane
        did, and the notifier says nothing of that close (`notify.policy.withdraw`)."""
        state = snap.state
        p = None if state is None else state.pass_result
        new = snap.state_changed and p is not None
        listed = set() if p is None else {page.item_id for page in p.pages}
        served = None if p is None else _as_served(p)
        items = open_items(self.ctx.db)
        asked = asked_sessions([item for item in items if not item["id"].startswith("menu:")], "withdraw.failed")
        written = []
        for item in items:
            try:
                variant = None
                if item["id"].startswith("menu:"):
                    if self._menu_left(item, snap, asked):
                        written.append(self._close(item, "resolved_elsewhere", "question_gone", snap.now, None))
                    continue
                kind = _page_kind(item) if item["id"].startswith("page:") else None
                if kind == "stall":
                    written.append(self._close(item, "cleared", "expired", snap.now, None))
                    continue
                if (kind == "error" and new and item["id"] not in listed
                      and location_clean(served, item["native"]["location"])):
                    variant = 1
                elif (kind == "steward" and new and item["id"] not in listed
                      and location_clean(served, item["native"]["location"])
                      and _STEWARD_CHECK not in served.failed_locations):
                    variant = 2
                elif (kind == "held" and new and item["id"] not in listed and served.holds is not None
                      and item["native"]["dedupe_key"] not in served.holds
                      and location_clean(served, item["native"]["location"])):
                    variant = 3
                if variant is not None:
                    written.append(self._close(item, "cleared", "cleared", snap.now, None, variant=variant))
            except Exception as error:
                log_event("withdraw.failed", item=item["id"], error=type(error).__name__.lower())
        return written

    def _menu_left(self, item: dict, snap: Snapshot, asked: set[str | None]) -> bool:
        """Whether a missed menu's session no longer waits in it: another open item asks its session's question
        (`asked`), or a current listing of its host shows the session out of its menu, or not at all, as registration
        has just kept it (`_first_menu_at`). A host whose listing was not got says nothing."""
        session_id = item["asker"]["session_id"]
        if session_id in asked:
            return True
        host = snap.hosts.get(item["asker"]["host"])
        return host is not None and host.reachable and session_id not in self._first_menu_at

    # Rule 7 (§4.8; C1.8, CC-67; G-15).

    async def _transcript_watch(self, snap: Snapshot) -> list[dict]:
        """Each card that its transcript's reader no longer shows pending while its router row still holds it open,
        withdrawn as `Answered at the terminal` with the pane as its winner (`_watch_read`).

        A card is watched while C1.8's rule 7 applies to it by this tick's snapshot: a `qna:` item whose join named
        its call, `open`, `held`, or `refused` in its run (`_watchable`), its current row `pending` or `publishing` in
        a router store that was read, and its host's last listing got. A card `sending` or `awaiting_confirmation` is
        its executor's and rule 1's. For each watched card two things are kept, by its item's id: the time of its
        last read, begun at its join's own read where the engine keeps one (`_cards`), else at the tick that first
        sees it; and whether its trigger is armed, as it is at the card's first sight and again whenever the listing
        shows its session in its menu. Both are dropped once the card is watched no more: its item no longer one the
        rule applies to, or its row gone from `pending` and `publishing`, or from the store, by a store that was
        read. A tick that cannot judge the card, the router store unread or its host's listing not got, reads
        nothing of it and keeps both as they are, so that the 60 s and the one trigger hold through a flap of either
        (the coordinator's ruling on Task 2's parked finding).

        A card's read is due when its trigger fires, the listing showing its session out of its menu while the
        trigger is armed, or once WATCH_S has passed since its last read. Of the cards due, WATCH_READS are read, the
        longest unread first, one after another, and the rest wait for the next tick; a trigger is spent by the read
        it brought, so that a card the cap passed over is read at the next tick. Pace, trigger and order are judged by
        the snapshot's time, as every rule of the tick is. Each card is judged, and read, in a guard of its own."""
        rows = {row.id: row for row in snap.router_rows or ()}
        read_at: dict[str, float] = {}
        armed: dict[str, bool] = {}
        due = []
        for item in open_items(self.ctx.db):
            try:
                if not _watchable(item):
                    continue
                row, host = rows.get(item["native"]["router_id"]), snap.hosts.get(item["asker"]["host"])
                if snap.router_rows is not None and (row is None or row.status not in OPEN_ROWS):
                    continue  # the store was read, and holds its question open no more: watched no more
                if snap.router_rows is None or host is None or not host.reachable:
                    for kept, was in ((read_at, self._watch_read_at), (armed, self._watch_armed)):
                        if item["id"] in was:  # not judged in this tick: what the watch keeps of it stays
                            kept[item["id"]] = was[item["id"]]
                    continue
                card = self._cards.get(row.id)
                joined_at = card.read_at if card is not None and card.transcript is not None else snap.now
                last = read_at[item["id"]] = self._watch_read_at.get(item["id"], joined_at)
                session = _session_of(row, snap)
                in_menu = session is not None and session.substate == _MENU_SUBSTATE
                armed[item["id"]] = in_menu or self._watch_armed.get(item["id"], True)
                left = armed[item["id"]] and session is not None and not in_menu
                if left or snap.now - last >= WATCH_S:
                    due.append((last, item, row, session, left))
            except Exception as error:  # one item that the rule cannot read is not the others'
                log_event("withdraw.failed", item=item["id"], error=type(error).__name__.lower())
        self._watch_read_at, self._watch_armed = read_at, armed
        written = []
        for _, item, row, session, left in sorted(due, key=lambda entry: entry[0])[:WATCH_READS]:
            try:
                self._watch_read_at[item["id"]] = snap.now  # whatever the read gives, and if it fails
                if left:
                    self._watch_armed[item["id"]] = False
                closed = await self._watch_read(item, row, session)
                if closed is not None:
                    written.append(closed)
            except Exception as error:
                log_event("withdraw.failed", item=item["id"], error=type(error).__name__.lower())
        return written

    async def _watch_read(self, item: dict, row: RouterRow, session: Session | None) -> dict | None:
        """The card closed when a `question` read of its session, the read that joined it (C8.7), proves its call
        answered: the read read the transcript and gives its pending calls in the reader's form (`pending_calls`),
        none of them the card's `tool_use_id`. A read that held, a launcher that failed, a result out of that form and
        a call still pending each prove nothing, and give None.

        After such a read the card's row is read again (`Sources.rows_again`), and the card from the store, and it is
        closed only while that row still reads `pending` or `publishing` and the stored item is still one that the
        rule applies to, at the same row and call: a row that has left them is rule 1's at the next tick, with the
        winner its `reply` names, so that an answer from Discord or a device is never credited to the pane, and an
        answer of John's whose hold was applied while the read ran is its executor's. A store that could not be read
        again, or that lacks the row, closes nothing. The close's time, its reason's `at` and its winner's, is the
        context's clock's once the read is back, C1.8's "the time of the read", which a slow read may put after the
        snapshot's. No option is named: the reader says nothing of an answered call's result (ruling 6)."""
        call = item["native"]["tool_use_id"]
        calls = pending_calls(await self.sources.question(row.identity, None if session is None else session.tool))
        now = self.ctx.clock.now()
        if calls is None or any(pending["tool_use_id"] == call for pending in calls):
            return None
        fresh = await self.sources.rows_again([row.id])
        again = next((other for other in fresh or () if other.id == row.id), None)
        current = get_item(self.ctx.db, item["id"])
        if (again is None or again.status not in OPEN_ROWS or current is None or not _watchable(current)
                or (current["native"]["router_id"], current["native"]["tool_use_id"]) != (row.id, call)):
            return None
        return self._close(current, "resolved_elsewhere", "answered_in_pane", now, pane_winner(now))

    # Rule 8 (§4.7; C1.4, UX-1).

    def _returns(self, snap: Snapshot) -> list[dict]:
        """Each item whose return has come (`store.due_returns`) is back in the stream, once, with `marks.returned`,
        when it is still marked read, was not reported as Not a question, has not come back before (the coordinator's
        ruling on Task 24), and its source still holds it open (`_held_open`). The return is then spent, as it is when
        the source has let the question go or the item is none to return; it stays due only while its source cannot be
        read, so that the return waits for a read."""
        written = []
        for item_id in due_returns(self.ctx.db, snap.now):
            try:
                item = get_item(self.ctx.db, item_id)
                held = False if item is None or not _returnable(item) else self._held_open(item, snap)
                if held is None:  # its source unread: the return waits for a read
                    continue
                with txn(self.ctx.db):
                    if held:
                        written.append(self._store(reopen(item, returned=True), item, snap.now))
                    set_return_at(self.ctx.db, item_id, None)
            except Exception as error:
                log_event("withdraw.failed", item=item_id, error=type(error).__name__.lower())
        return written

    def _held_open(self, item: dict, snap: Snapshot) -> bool | None:
        """Whether the source of a marked-read item still holds its question open, or None while it cannot tell: a
        card's row still `pending` or `publishing`; a steward question that its steward's files close nothing of, its
        ledger read; the item of a Pi session's `ask_user` call while the reading of its session's file shows that
        call pending, None while the reading proves nothing (C8.13); a page that the latest pass still lists, never a
        stall's (J92), and a held key's page that it does not list whose hold its `recovery_holds` still carries,
        None while that pass's `recovery_holds` is out of its form (C8.10); a missed menu whose session a current
        listing shows in its menu; and a declared question's `ask:` item while its declaration stands, no read
        having shown its session moved on (rule 5 has judged it in this tick already), and hera's listing holds the
        session, not `stopped`, None while hera's last listing failed (C8.12). A row the read lacks has left the
        router's window, and holds nothing open. Nothing else returns."""
        kind = item["id"].partition(":")[0]
        if kind == "qna":
            if snap.router_rows is None:
                return None
            row = next((row for row in snap.router_rows if row.id == item["native"]["router_id"]), None)
            return row is not None and row.status in OPEN_ROWS
        if kind == "stq":
            files = snap.stewards.get(item["native"]["steward"])
            if files is None:
                return None
            if steward_outcome(item, files, snap.now) is not None:
                return False
            return None if files.ledger is None else True
        if kind == "page" and is_native(item):  # a Pi session's `ask_user` call: by its session's own file (C8.13)
            return self._native_held(item)
        if kind == "page":
            if _page_kind(item) == "stall":  # J92: nothing of a stall is shown again, whatever the pass lists
                return False
            p = None if snap.state is None else snap.state.pass_result
            if p is None:
                return None
            listed = item["id"] in {page.item_id for page in p.pages}
            if _page_kind(item) == "held" and not listed:  # by its hold, carried through the passes that do not page it
                return None if p.holds is None else item["native"]["dedupe_key"] in p.holds
            return listed
        if kind == "menu":
            host = snap.hosts.get(item["asker"]["host"])
            return None if host is None or not host.reachable else item["asker"]["session_id"] in self._first_menu_at
        if kind == "ask":
            from agent_inbox.declared import standing  # the engine's other mixin's module, which imports this one
            hera = snap.hosts.get(HERA)
            if hera is None or not hera.reachable:
                return None
            session = snap.sessions.get(item["asker"]["session_id"])
            return (standing(self.ctx.db, item["id"]) is not None and session is not None
                    and session.status != "stopped")
        return False


def pane_winner(at: float) -> dict:
    """C3.1's winner of a card that rule 7 closed (C1.8): the pane, with no device and no choice, since the
    transcript's reader names no option of an answered call, at `at`, the time of the read that proved it."""
    return {"by": "pane", "device_id": None, "via": None, "choice": None, "at": ts(at)}


def _watchable(item: dict) -> bool:
    """Whether an item is one that rule 7 applies to, by the item alone (C1.8): a `qna:` item whose join named its
    call, a Claude menu, a form or its review, which is `open`, `held`, or `refused` in its run. A Pi or Codex card
    has no `tool_use_id`."""
    return (item["id"].startswith("qna:") and item["native"]["tool_use_id"] is not None
            and (item["state"] in _WATCHED or (item["state"] == "refused" and item["stream"] is not None)))


def _session_of(row: RouterRow, snap: Snapshot) -> Session | None:
    """The catalog's row of the session that a card's router row is bound to (C8.1's identity), None when the
    catalog lacks it, as registration reads it for the card's join."""
    session_id = row.identity.get("session")
    return snap.sessions.get(session_id) if isinstance(session_id, str) else None


def _chat_of(session_id: str, discussions: list[Discussion], turns: list[Turn]
             ) -> tuple[list[Discussion], Discussion | None, list[Turn]]:
    """What rule 5 reads of the chat of `session_id` in one read of the discussion store: the session's discussions;
    the newest of them that is open, the one bound to its identity, or None; and their turns."""
    mine = [discussion for discussion in discussions if discussion.identity.get("session") == session_id]
    bound = max((discussion for discussion in mine if discussion.state in ACTIVE),
                key=lambda discussion: (discussion.created, discussion.id), default=None)
    ids = {discussion.id for discussion in mine}
    return mine, bound, [turn for turn in turns if turn.discussion in ids]


def _unjudged(bound: Discussion | None, theirs: list[Turn]) -> bool:
    """Whether a chat cannot be judged by a read of its session (`_chat_of`): no open discussion, its request not on
    record, or a turn past `received` whose request is not, since any request would then read as new."""
    return (bound is None or bound.request is None
            or any(turn.request is None and turn.state != "received" for turn in theirs))


def _choice(row: RouterRow) -> str | None:
    """The option the router keyed for `row`, as an option key (C1.2); None when it keyed none."""
    return None if row.choice is None else str(row.choice)


def _answered(item: dict, row: RouterRow, winner: dict, now: float) -> tuple[str, str, int, dict]:
    """`answered`, C1.5's code, variant and arguments for an answer of the app's that the router recorded. A Reply or
    a held Chat closes by its path (`executors.router.answered_reason`, C8.8): the item's own answer when the reply
    names it, else the winner's path, whose text the item does not hold. Any other answer is `answered`: from a
    notification, the option and the iPhone or the Watch; else the option and the seconds from the tap to now, the
    answer's `given_at` when the item holds that answer, the one its device gave under its id (`holds_answer`), else
    from the row's `created`."""
    answer = item["answer"] or {}
    key = _choice(row) or answer.get("choice")
    held = holds_answer(item, winner.get("device_id"), winner.get("answer_id"))
    code, variant, args = answered_reason(
        item if held else {**item, "answer": {"path": winner.get("path"), "text": None}}, key)
    if code != "answered":
        return "answered", code, variant, args
    if winner["by"] == "ha":
        return "answered", "answered", 1, {"key": key, "via": VIA_WORDS.get(winner["via"], winner["via"])}
    given = parse_ts(answer["given_at"]) if held and answer.get("given_at") else row.created
    return "answered", "answered", 0, {"key": key, "secs": max(0, round(now - given))}


def _newer_at(row: RouterRow, rows: list[RouterRow]) -> bool:
    """Whether a row newer than `row` shares its location, as the router supersedes a question when it registers
    another at the same place."""
    return any(other.location == row.location and (other.created, other.id) > (row.created, row.id) for other in rows)


def _session_ended(row: RouterRow, snap: Snapshot) -> bool:
    """Whether the catalog says that the session of `row` ended: a current listing of the location's host lacks it, or
    lists it stopped. A host whose listing was not got, a remote that cannot be reached among them, says nothing."""
    session_id = row.identity.get("session")
    host = snap.hosts.get(host_of(row.location))
    if not isinstance(session_id, str) or host is None or not host.reachable:
        return False
    session = snap.sessions.get(session_id)
    return session is None or session.status == "stopped"


def _asked(item: dict) -> tuple[str, tuple[str, ...]]:
    """An item's ask and option labels as C8.2 normalizes a label, to tell a question asked again."""
    return norm_label(item["ask"] or ""), tuple(norm_label(option["label"] or "") for option in item["options"] or ())


def _as_served(p: PassResult) -> PassResult:
    """`p` with its locations sanitized, as an item's `native.location` holds them, so that the two compare (the ruling
    carried to Task 26, (d)). Two places that sanitize alike count as one, which only ever keeps an item. Its `holds`
    are carried as they stand: they are keys, which an item's `native.dedupe_key` holds as the scanner made them."""
    return dataclasses.replace(p, failed_locations=frozenset(map(sanitize, p.failed_locations)),
                               question_locations=frozenset(map(sanitize, p.question_locations)))


def _waiting_since(item: dict, rows: dict[str, RouterRow] | None) -> float | None:
    """When an item's question began, for rule 3: a card's while its row is still `pending`, the later of its `since`
    and its row's `created`, since a form's later step and a card asked again have rows newer than their `since`; a
    question page's, its `since`; and a prose question's chat's (CC-9), its `since`, while its newest agent message
    is a question that the scanner paged, `native.kind` `question`, which the engine sets with that message and the
    direct route clears with the session's reply to John (`executors.conductor`), so that the reply never leaves as
    answered in the pane (Task 6's review). None for any other item, and for a card while the router's store cannot be
    read."""
    since = parse_ts(item["since"])
    if item["id"].startswith("qna:"):
        row = None if rows is None else rows.get(item["native"]["router_id"])
        return None if row is None or row.status != "pending" else max(since, row.created)
    if item["id"].startswith("chat:"):
        return since if item["native"].get("kind") == "question" else None
    return since if item["id"].startswith("page:") and _page_kind(item) == "question" else None


def send_in_flight(db: sqlite3.Connection, session_id: str) -> bool:
    """Whether a send of the gateway's direct route to the session `session_id` is `sending` or `sent`, its reply not
    yet matched (CC-9)."""
    return db.execute("SELECT 1 FROM conductor_sends WHERE session_id = ? AND state IN ('sending', 'sent') LIMIT 1",
                      (session_id,)).fetchone() is not None


def own_requests(db: sqlite3.Connection, session_id: str) -> set[str] | None:
    """The requests that the session `session_id` took the gateway's own direct-route sends as, for rule 5 (C1.8,
    C8.3; S5 of phase 2E's whole-branch review): of every send to the session that may have typed, whatever its
    state, `sending`, `sent`, `replied`, `uncertain` or `held`, the request that a poll gave for it, which its row
    keeps in its baseline (`executors.conductor._learned`). None where one of them has no request on record, or a
    baseline that cannot be read: the newest request that a read of the session finds may then be the gateway's
    own, and nothing can be judged by it. A send that typed nothing counts for nothing: one refused, and one whose
    row keeps no baseline yet, which is kept just before agent-deck is called."""
    known = set()
    for row in db.execute("SELECT baseline FROM conductor_sends WHERE session_id = ? AND baseline IS NOT NULL "
                          "AND state != 'refused'", (session_id,)):
        try:
            request = json.loads(row["baseline"]).get("request_id")
        except (ValueError, AttributeError):
            return None
        if not (isinstance(request, str) and request):
            return None
        known.add(request)
    return known


def _refused_at(item: dict) -> float:
    """When the router refused the item's answer, its receipt's time; the item's `since` where the receipt has none."""
    receipt = (item["answer"] or {}).get("receipt") or {}
    return parse_ts(receipt.get("at") or item["since"])


def _page_kind(item: dict) -> str:
    """What the scanner paged for a `page:` item, `question`, `stall`, `steward`, `held` (a key it withheld, whose
    page stands while its hold does; C8.10) or `error`, as `shape_page` keeps it in `native.kind`, whatever the item
    was shaped as (the coordinator's ruling on Task 26), and as the store gives it to a page stored before then
    (`store._kind_in_version_2`). A page without it is a KeyError, which each step that reads the page logs as it
    passes over that page alone (`asked_sessions`, and each rule's guard)."""
    return item["native"]["kind"]


def _read_due(chat_id: str, last: float, now: float) -> bool:
    """Whether a chat's `question` read is due at `now`, its last at `last`: once in each minute of the chat's own, a
    minute that starts at the second a CRC-32 of its id gives it, so that the reads of many chats spread over the minute
    rather than fall due in one tick, each a subprocess (the coordinator's ruling on Task 26)."""
    slot = zlib.crc32(chat_id.encode("utf-8")) % int(CHAT_READ_S)
    return (now - slot) // CHAT_READ_S > (last - slot) // CHAT_READ_S


def _observed_request(result: dict) -> str | None:
    """The newest request that a `question` read found in the session's transcript, which `thread_transcript.py` keeps
    in the read's `state`; None for a read that held, or that found none."""
    state = None if result.get("outcome") == "held" else result.get("state")
    observed = state.get("observed_request_id") if isinstance(state, dict) else None
    return observed if isinstance(observed, str) and observed else None


def _returnable(item: dict) -> bool:
    """Whether an item may come back as Mark read's return: still marked read, not as noise, and not back before."""
    return (item["state"] == "marked_read" and (item["reason"] or {}).get("code") != "noise"
            and not item["marks"]["returned"])


def _row_since(cell: str, ref: float) -> float | None:
    """The time a Questions row's `since` cell names, `HH:MMZ` as a steward writes it: the latest UTC instant with that
    time at or before `ref`. None for a cell in any other form."""
    found = _HHMMZ.fullmatch(cell.strip())
    if found is None:
        return None
    day = datetime.fromtimestamp(ref, UTC)
    at = datetime.combine(day.date(), time(int(found[1]), int(found[2])), UTC)
    return (at if at <= day else at - timedelta(days=1)).timestamp()


def _question_row(files: StewardFiles, q_id: str) -> QuestionRow | None:
    """The Questions row of `q_id` in a ledger that was read, the first that names it; None for none, or no ledger."""
    questions = () if files.ledger is None else files.ledger.questions
    return next((row for row in questions if row.q == q_id), None)


def asked_again(stored: dict, row: QuestionRow | None, files: StewardFiles, now: float) -> bool:
    """Whether the Questions row of a stored steward question's q-id is another question's: the topic began again
    after the item did (`topic_since` after its `since`) and the row says it was asked since then, its q-id used again,
    since q-ids start at 1 with each topic. The row's `HH:MMZ` names only its minute, so it is compared with the minute
    that `topic_since` falls in: a question asked in the topic's first minute, as a topic's first question often is,
    is the new topic's. Compared to the second, it would read as the old question, be merged into that item and keep
    its state, hidden for good when the old question had closed. A `topic_since` that a steward writes for the first
    time after the question was asked, in the same topic (steward/CLAUDE.md section 13, step 2), leaves the question
    as it is (§4.8) unless it was asked in that same minute; then the question is closed and registered afresh, losing
    its place and any answer held for it, but it is never hidden."""
    topic = files.state.topic_since
    if topic is None or row is None or parse_ts(stored["since"]) >= topic:
        return False
    asked = _row_since(row.since, now)
    return asked is not None and asked >= topic - topic % 60


def decision_line(q_id: str, since: float, files: StewardFiles, row: QuestionRow | None) -> Decision | None:
    """The newest DECISIONS.md line that names `q_id`, of those stamped at or after the question's `since` as its
    Questions row `row` gives it, read against `since`, when the gateway first saw the question, else `since` itself,
    since q-ids start again with each topic (the rulings carried to Tasks 26 and 35, (b)). Rule 4, the steward
    executor's last look and its settles read a question's lines through it (`question_evidence`)."""
    asked = None if row is None else _row_since(row.since, since)
    begun = since if asked is None else asked
    found = [line for line in files.decisions if line.q_id == q_id and line.at >= begun]
    return found[-1] if found else None


def decision_outcome(line: Decision, item: dict) -> tuple[str, str, int, dict]:
    """What a DECISIONS.md line that names a question makes of its item: C1.4's state, C1.5's code, the reason's
    variant and its arguments. `steward default` is defaulted, a `drop` dropped, John's label answered in the pane
    with the letter, and a worker's, or a label no one knows, resolved in the session. A default's words are the
    line's option text, else the default the item shows, else the line's letter. Rule 4 closes a question by it, and
    the steward executor's settle closes by it a question whose answer a worker's line beat, and quotes by it the
    default that beat one (Task 35)."""
    default = line.option or (item["default"] or {}).get("text") or line.letter
    if line.who_kind == "default":
        return "defaulted", "default_applied", 0, {"default": default, "hhmm": utc_hhmm(line.at)}
    if line.letter == "drop":
        return "resolved_elsewhere", "dropped", 0, {"default": default}
    if line.who_kind == "john":
        return "resolved_elsewhere", "answered_in_pane", 1, {"key": line.letter}
    return "resolved_elsewhere", "resolved_in_session", 0, {}


def _decision_winner(line: Decision) -> dict:
    """C3.1's winner as a DECISIONS.md line names it: `by` from its label, the letter as `choice` and its stamp as
    `at`; a steward's default adds the default's words, sanitized, and its UTC `HH:MM`."""
    winner = {"by": _DECIDER[line.who_kind], "device_id": None, "via": None, "choice": line.letter, "at": ts(line.at)}
    if line.who_kind == "default":
        winner.update(default=sanitize(strip_ansi(line.option)) or None, hhmm=utc_hhmm(line.at))
    return winner


def question_evidence(item: dict, files: StewardFiles, now: float) -> tuple[str, Decision | None] | None:
    """What a steward's `files` say of its question `item` at `now`, the first of these in the one order that rule 4
    (`steward_outcome`), the steward executor's last look and its settles read them in (the coordinator's ruling on
    Task 35, in 35c): `("asked_again", None)`, its q-id used again by a new topic (`asked_again`); `("decided", line)`,
    the newest DECISIONS.md line that names the q-id (`decision_line`); `("closed", None)`, its topic closed, its
    ledger read or not; `("gone", None)`, a ledger that was read and lacks its row; or None for none of these, a
    ledger that could not be read saying nothing (Task 16)."""
    q_id = item["native"]["q_id"]
    row = _question_row(files, q_id)
    if asked_again(item, row, files, now):
        return "asked_again", None
    line = decision_line(q_id, parse_ts(item["since"]), files, row)
    if line is not None:
        return "decided", line
    if files.state.closed:
        return "closed", None
    if files.ledger is not None and row is None:
        return "gone", None
    return None


def _credited(answer: dict, line: Decision, now: float) -> tuple[str, str, dict, int, dict, tuple[str, dict]]:
    """Rule 4's outcome, as `steward_outcome` gives it, of the app's own answer `answer`, typed, that John's `line`
    for its letter records: the item `answered`, credited to the answer itself, its winner the app's, by its device
    and its answer id, at the line's stamp, or for a notification's answer `by` `ha` with no device, as C3.1 serves
    one and as a router row's winner names it, whatever its write's device; its reason the letter and the seconds
    from the tap to `now`, or for a notification's answer the iPhone or the Watch, as rule 1 credits a recorded answer
    (`_answered`); and the line's `D-<n>`, which `_steward_evidence` gives the answer beside its `applied` receipt."""
    by = answer.get("by") or "app"
    winner = {"by": by, "device_id": None if by == "ha" else answer.get("device_id"), "via": answer.get("via"),
              "choice": line.letter, "at": ts(line.at), "answer_id": answer.get("answer_id")}
    if by == "ha":
        variant, args = 1, {"key": line.letter, "via": VIA_WORDS.get(answer.get("via"), answer.get("via"))}
    else:
        given = answer.get("given_at")
        begun = line.at if given is None else parse_ts(given)
        variant, args = 0, {"key": line.letter, "secs": max(0, round(now - begun))}
    return "answered", "answered", winner, variant, args, ("closed", {"decision": f"D-{line.n}"})


def steward_outcome(item: dict, files: StewardFiles, now: float
                     ) -> tuple[str, str, dict | None, int, dict, tuple[str, dict]] | None:
    """What a steward's files make of its open question at `now`: (state, C1.5 code, winner, variant, the reason's
    arguments, and the C11.2 code and arguments of the receipt that refuses the question's answer if it is still
    being sent), or None for nothing; the files' evidence read in its one order (`question_evidence`).

    A question whose q-id a new topic has used again is gone, whatever rung the new question has reached, since an
    answer to the old one would be typed with the q-id and applied to the new. Else a DECISIONS.md line that names the
    q-id closes it as the line says (`decision_outcome`). In `sending` only John's line for another letter than the one
    sent closes it, and refuses the answer; every other line of a question in `sending` is the steward executor's
    settle's (Task 35). Outside `sending`, John's line for the letter of the app's own answer, typed or perhaps typed,
    its receipt `sent` or `uncertain`, is that answer applied (`_credited`), whatever the item's state (the
    coordinator's ruling on Task 35, C1, in 35c). With no line, a closed topic closes every question of the steward,
    its ledger read or not, and a ledger that was read and lacks the question's row closes it, but in `sending`, where
    the settle reads the answer's fate from its line or its clock; a ledger that could not be read closes nothing (Task
    16)."""
    found = question_evidence(item, files, now)
    if found is None:
        return None
    evidence, line = found
    sending = item["state"] == "sending"
    if evidence == "decided":
        if sending and (line.who_kind != "john" or line.letter == (item["answer"] or {}).get("choice")):
            return None
        answer = item["answer"]
        if (line.who_kind == "john" and answer is not None and line.letter == answer.get("choice")
                and (answer.get("receipt") or {}).get("state") in _TYPED_RECEIPTS):
            return _credited(answer, line, now)
        state, code, variant, args = decision_outcome(line, item)
        return state, code, _decision_winner(line), variant, args, ("closed", {"decision": f"D-{line.n}"})
    if evidence == "gone" and sending:
        return None
    return "resolved_elsewhere", "question_gone", None, 0, {}, _ITEM_CHANGED


def reply_receipt(reply: str | None, q_id: str) -> tuple[str, str, str | None, str | None] | None:
    """The steward's receipt for `q_id` in `reply`, its reply to a send, matched against each line of the reply's final
    text (`parse_receipt`), the first that names the q-id: `applied <q-id> <letter> at <HH:MM>Z`, or S2's `closed
    <q-id> D-<n>, nothing applied`; None for none, and for no reply. The steward executor's settle and rule 4 read a
    reply by it."""
    for text in () if reply is None else reply.splitlines():
        found = parse_receipt(text)
        if found is not None and found[1] == q_id:
            return found
    return None


def send_reply(db: sqlite3.Connection, send_id: str) -> tuple[str | None, str | None]:
    """The state of the send `send_id`'s row of `conductor_sends`, None for no row, and the text of the reply that
    `executors.conductor.match_replies` matched to it into the steward's chat, None while there is none: the one
    reading of a send's reply, which the steward executor's settle (`sent_answer`) and rule 4 share."""
    send = db.execute("SELECT s.state, m.data FROM conductor_sends AS s LEFT JOIN messages AS m ON s.state = 'replied' "
                      "AND m.chat_id = s.chat_id AND m.message_id = s.reply_message_id WHERE s.send_id = ?",
                      (send_id,)).fetchone()
    if send is None:
        return None, None
    return send["state"], None if send["data"] is None else json.loads(send["data"])["text"]


def _own_hold_pending(db: sqlite3.Connection, item: dict) -> bool:
    """Whether the hold of the answer that `item` holds is still pending: the answer's row of `answers` still `held`,
    or the hold that the item's answer, or else that row, names still `held` in `holds`; read in the caller's
    transaction. False once the hold is applied, dropped or cancelled, whatever later write holds the item, and for an
    answer from a notification, whose row, the pseudo device's (`receipts.writer_of`), never has a hold (C7.7)."""
    answer = item["answer"] or {}
    row = db.execute("SELECT hold_id, state FROM answers WHERE device_id = ? AND answer_id = ?",
                     (writer_of(answer), answer.get("answer_id"))).fetchone()
    if row is not None and row["state"] == "held":
        return True
    hold_id = answer.get("hold_id") or (None if row is None else row["hold_id"])
    hold = None if hold_id is None else db.execute("SELECT state FROM holds WHERE hold_id = ?", (hold_id,)).fetchone()
    return hold is not None and hold["state"] == "held"


def _closed_by_reply(db: sqlite3.Connection, item: dict) -> str | None:
    """The decision `D-<n>` that S2's `closed <q-id> D-<n>, nothing applied` names in the steward's reply to the send
    of the app's answer that the steward question `item` holds (`reply_receipt`), its send named by the answer's row
    of `answers`, under its writer (`receipts.writer_of`), read in the caller's transaction; None for none, an answer
    with no send, and a reply not matched yet."""
    answer = item["answer"]
    if answer is None:
        return None
    row = db.execute("SELECT payload FROM answers WHERE device_id = ? AND answer_id = ? AND op = 'answer'",
                     (writer_of(answer), answer["answer_id"])).fetchone()
    send_id = None if row is None else json.loads(row["payload"]).get("send_id")
    found = None if send_id is None else reply_receipt(send_reply(db, send_id)[1], item["native"]["q_id"])
    return found[3] if found is not None and found[0] == "closed" else None


def settle_unapplied(ctx: "Context", item_id: str, send_id: str, reply: str, now: float) -> bool:
    """In the caller's transaction, as the steward's `reply` to the send `send_id` of an answer to the steward question
    `item_id` is matched (`executors.conductor.match_replies`): the app's answer that the send carried, left
    `uncertain`, its letter typed after its question was decided for another or closed (rule 4,
    `_refused_in_sending`), or by §4.7's times, refused `closed`, `Already decided: D-<n>`, when the reply says S2's
    `closed <q-id> D-<n>, nothing applied` for its q-id, matched per line of its final text (`reply_receipt`): the
    steward's own word that nothing was applied (the executors reviewer's note on Task 40d, ruled yes). It is written
    on the answer's row of `answers` and on the item while the item holds that answer; the item keeps its state,
    which rule 4 closes by the decision's own line. Whether an answer was settled."""
    db = ctx.db
    row = db.execute("SELECT device_id, answer_id FROM answers WHERE op = 'answer' AND target = ? AND "
                     "state = 'uncertain' AND json_extract(payload, '$.send_id') = ?", (item_id, send_id)).fetchone()
    item = None if row is None else get_item(db, item_id)
    found = None if item is None else reply_receipt(reply, item["native"]["q_id"])
    if found is None or found[0] != "closed":
        return False
    receipt = line_receipt("refused", "closed", now, ctx.cfg.tz, decision=found[3])
    record_receipt(db, row["device_id"], row["answer_id"], receipt)
    if holds_answer(item, row["device_id"], row["answer_id"]):
        put_item(db, with_receipt(item, row["device_id"], row["answer_id"], receipt), now, ctx.tag_key)
    log_event("steward.closed_unapplied", target=item_id, answer=row["answer_id"])
    return True


def asks(item: dict) -> bool:
    """Whether an item asks its session's question, and so holds the session's place for §4.3 row 19: a router card,
    a steward question, a missed menu and a page of a question do; a notice of a stall, an error, a stale steward
    STATUS or a withheld key asks the session nothing (C8.10: what holds the composer is an item of its own), nor
    does a chat, which waits on John's words (the coordinator's ruling on Task 25c)."""
    kind = item["id"].partition(":")[0]
    return kind in _ASKING or (kind == "page" and _page_kind(item) == "question")


def asked_sessions(items: list[dict], failed: str) -> set[str | None]:
    """The sessions whose question one of `items` asks (`asks`). Each item is read in a guard of its own, as each rule
    reads each item: one that cannot be read, a page that holds no `native.kind` among them, is logged as `failed`, the
    caller's event, and asks nothing, so that it holds no session's place and stops the reading of no other item, nor
    the tick (the review of Task 30c)."""
    asked = set()
    for item in items:
        try:
            if asks(item):
                asked.add(item["asker"]["session_id"])
        except Exception as error:  # one item that cannot be read is not the others'
            log_event(failed, item=item["id"], error=type(error).__name__.lower())
    return asked


def is_open(item: dict) -> bool:
    """Whether an item is open as `store.open_items` reads it: in the stream, or out of it while its answer is on its
    way."""
    return item["stream"] is not None or item["state"] in IN_FLIGHT_STATES
