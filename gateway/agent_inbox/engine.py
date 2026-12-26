"""The engine (design §4.3, §4.8, §12.2 item 4, §12.11; contracts C1.1, C1.4): a tick every 5 s reads one snapshot of
the sources, shapes each thing they hold open into its item, merges that with what the store holds of the item, and
writes only what changed; then it withdraws what the sources say has left, and runs the lifecycle's timers. A tick
that appended any event tells the bus when it is done, which wakes the event streams (Task 27).

Registration is slice 1's rows of §4.3, as this module decides them; withdrawal and the timers are the rules of
`agent_inbox.withdrawal`, which the engine mixes in and the tick applies once registration is done.
- A router row that is `pending` or `publishing` is `qna:<id>`. A Claude menu or review is joined with its session's
  transcript (§4.9), read once for each fingerprint of the row, and shaped from the snapshot first seen under that
  fingerprint, so that what the router counts as noise in the body changes nothing. Pi and Codex rows rest on the
  router's parse. The rows of one Claude call are one form, `qna:<first tab's id>`, at the step of its newest row
  (§4.3 row 12). A row older than its form's current step, whose join names the form's call, is a step the form has
  passed, and shapes nothing while the router holds it pending; one whose read joins nothing cannot be placed, and is
  an item of its own. A row the standing policy answered goes straight to the history; a permission dialog waits
  until a pass has completed after it registered, so that the policy has had its turn before John is asked (rows 6
  to 8).
- A Questions row with rung `john`, and a Q line paged from a steward's own conductor session, are that steward's
  question (row 11, §12.4 B).
- Each page of a new pass that no router row, discussion or steward holds is a `page:` item (§8.2), shaped with its
  owner's session, the one whose location the page's `where` is or lies under; a stale steward STATUS page, and an
  error at a steward's conductor, with that steward's own conductor session. But a prose question whose session the
  catalog or the scanner's record names is a message of that session's chat, once for each asking of its page key,
  the same key paged again being a new asking only once its question has left the pane (`_asked_anew`), and no `page:`
  item, whatever its session's substate later says; a `page:` item stored for it before then closes `superseded`
  (§4.3 row 10, CC-9). One paged while a send to the session awaits its reply waits for a later pass, and one that
  asks what the chat's newest agent message asks is that message (Task 6's review).
- The discussions of a session with one open are one chat, its messages upserted by their source keys (§7.1).
  A new chat that is not current, its session gone, its turn the agent's, or asking nothing, is stored closed, in the
  history and never in the stream (`currency.Currency._entering`; C1.8, "Nothing enters to leave at once").
- Each stored chat whose session the catalog lists follows that row, at every tick and before anything is registered
  (`_follow_chats`, C1.2, C1.6): its Positron flag; the direct route, for one made with no text path while the catalog
  lacked its session; and, for a steward's own session, its steward's name. A prose question whose session only the
  scanner's record names waits for the first listing of its host, for at most `HOST_WAIT_S` from the first tick.
- A menu that the scanner did not read is a `menu:` item (row 19), while no open item asks its session's question.
- The replies to the conductor route's sends, which no source holds, are read from each send's transcript and joined to
  their chats (`executors.conductor.match_replies`, §7.5), once a tick, by this one scheduler (ruling F-10).
- An answer that the conductor route has typed to a steward, its question still `sending`, is settled from the
  steward's reply to it and its files (`executors.steward.settle`, §12.4 B step 4), read again once the replies are in
  and before withdrawal, so that a closed topic's rule 4 finds an answer that its own evidence settled already; and
  first, one whose executor was cut off, from its steward's lines and then its send's row
  (`executors.steward.settle_cut_off`, §4.7). A settle's notice is raised once its write has landed.
- A declared poll's answer left `sending` with no executor of this process at work on it, its executor cut off, is
  settled from its send's row once the replies' own settle of the cut-off sends has run
  (`executors.declared.settle_cut_off`; C8.12), `Not sent` or `Uncertain`, so that none waits for the next start.
- A message of John's that the discussion route carries, left `sending` with no executor of this process at work on
  it, is settled from its turn's row once R2's bound has passed since its call began, and at once when no call began
  (`executors.discussion.settle_left`), so that none waits for the next start.
- The gateway's health checks (`health.Health.evaluate`, §8.1, §12.10), when the context has them, run last, over the
  tick's snapshot, so that the reconciliation finds the items that the tick registered.
- A declared question (C8.12) is judged once the cards are registered (`declared.Declared`): each record of the
  spool that the sources read is bound to its session and waits for that session's next ask. A menu's card that
  answers it, read from the store, is decorated by it, and no item is made; else it is accepted only when the
  session's next completed response holds its ask word for word, with options as an `ask:` item, and with none on
  its session's chat, which takes the response as its message. A card or a chat that a declaration stands on is
  written, at every write of the engine's, as that declaration decorates it (`_store`), so no shaper learns of
  declarations. A judging that fails is logged as `engine.declarations_failed`, and the tick goes on.
- One wait makes one row (C8.12): while a session has an `ask:` item whose declaration stands, open or marked read,
  or a declaration stands on its chat, the scanner's page of that question, known by its letters and its window,
  is the question's own and makes nothing (`Declared._takes_page`), and a prose
  yes/no card of the session from a router row created since the question was asked is stored closed,
  `superseded`, and never enters the stream (`_register_card`). The page of a declared question that has ended
  makes nothing either while the pass that pages it began before that end (CC-215; `declared._seen_while_asked`):
  a pass is the scanner's sight of the panes at its own time, read again whenever `state.json` is written.
- The decision-89 signal (`stewardlines.observe`, C8.11) reads each tick's snapshot once the pages are registered: the
  stewards' lines and the pass's pages of them, counted in the store for `agent-inbox report` and nowhere else. It
  makes no item, and what it passed over is kept in memory, by ids and hashes alone.
Registration notes for withdrawal what only it sees: each card registered as an item of its own, each chat that took
an agent's new message, and a steward's q-id asked again in a new topic, whose old question it closes first. The notes
are kept until withdrawal's rule 5 has used them, so a tick that fails before then leaves them to the next.
The first start imports only what is open at its sources, as unread, and none of it is ever notified (§12.11). It
lasts until each of the three stores has been read once, or a minute from its first tick, and records what it read of
the router's rows, so that no policy answer it read closed is imported later; one that never read them records its
end, before which no policy answer is imported.

Each source's unit is shaped alone: one whose shaping raises, whatever it raises, is logged as `shape.failed` and passed
over, and the tick goes on. The shapers read no stored state and sanitize what they take (§12.2 item 2); `merge` keeps
what the gateway owns, the lifecycle's state and a chat's `parked` among it.
"""
import asyncio
import contextlib
import copy
import dataclasses
import json
import re
import sqlite3
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass

from agent_inbox import copycaps, flags, route, stewardlines
from agent_inbox.executors import goalresume, idlewait, ownsubmit
from agent_inbox.clock import parse_ts
from agent_inbox.context import Context
from agent_inbox.currency import Currency, _letters, folded_question, his_newest
from agent_inbox.declared import Declared, asked_since, standing
from agent_inbox.executors.conductor import (REPLY_KEY, _turn_of, _with_reply, asking, conductor_name_of, empty,
                                             following, made_chat, match_replies, readings_of, sent_again,
                                             session_of_conductor)
from agent_inbox.executors.declared import settle_cut_off as settle_declared_cut_off
from agent_inbox.executors.discussion import back_undelivered, note_held, settle_left
from agent_inbox.executors.native import settle_cut_off as settle_native_cut_off
from agent_inbox.executors.router import EXPIRED
from agent_inbox.executors.steward import answer_in_call, answer_typed, sent_answer, settle, settle_cut_off
from agent_inbox.ids import STEWARD
from agent_inbox.lifecycle import ESCAPES_KEPT, close, reopen, stream_of
from agent_inbox.logrule import log_event
from agent_inbox.piasks import NativeAsks, is_native
from agent_inbox.readers.catalog import REMOTE_TIMEOUT_S, Session
from agent_inbox.readers.discussions import ACTIVE, Discussion, Turn
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.readers.scanstate import Page, PassResult, StateView, host_of, location_clean
from agent_inbox.readers.stewards import QLine, QuestionRow, StewardFiles, parse_q_line
from agent_inbox.receipts import record_receipt, writer_of
from agent_inbox.sanitize import sanitize, strip_ansi
from agent_inbox.shape.cards import JoinResult, classify, join_claude, shape_card
from agent_inbox.shape.chats import (RETENTION_S, around_ask, prose_parts, quick_replies, row_messages,
                                     shape_discussion_chat, shape_session_chat)
from agent_inbox.shape.declared import overlay
from agent_inbox.shape.pages import (form_of, local_only_page, missed_menus, page_form, prose_message,
                                     recorded_session, shape_missed_menu, shape_page, steward_of)
from agent_inbox.shape.piask import asks_its_call
from agent_inbox.shape.risk import assess
from agent_inbox.shape.steward import shape_steward_question, steward_line_and_detail
from agent_inbox.sources import Snapshot, Sources
from agent_inbox.store import (get_item, head_seq, holds_message, items_by_ids, meta_get, meta_set, newest_message,
                               open_items, put_item, put_message, txn)
from agent_inbox.withdrawal import (_BROUGHT_BACK, OPEN_ROWS, Withdrawal, _as_served, _session_of, asked_again,
                                    asked_sessions, is_open, send_in_flight)

TICK_S = 5.0  # the stores' cadence (§12.2): the router's, the discussions' and state.json's
# A reader that reads a question wakes the engine (`Engine.wake`; CC-155), whose next tick then comes at once
# instead of TICK_S after the one before, but no sooner than this after that one began: many wakes together
# cost one tick, and a question read while a tick runs waits for that tick and this at the most.
WAKE_GAP_S = 1.0
# How long after a steward's question closed on its delivered answer the steward's own word is still read for it,
# its `applied` line or the line of DECISIONS.md that recorded it (`Engine._delivered_questions`).
RECORDED_WITHIN_S = 86400.0
FIRST_START = "first_start_done"  # meta's key, "1" once the first start has imported what was open (§12.11)
FIRST_START_ROWS = "first_start_rows"  # meta's key: what the first start read of the router's rows (`_rows_read`)
# meta's key: for each location, when the newest pass began that read it cleanly and found no question there
# (`_clean_passes`), which ends the window in which a page is the reply that the direct route has just matched
# (`_asks_again`; N1 of Task 6's second re-review)
CLEAN_PASSES = "prose_clean_passes"
HELD_READ_RETRY_S = 60.0  # a transcript read that came back held, which joins nothing, is made again this long after
FIRST_START_WAIT_S = 60.0  # the first start ends this long after its first tick, its stores read or not (Task 25c)
# A prose question whose session only the scanner's record names waits this long from the engine's first tick for the
# first listing of its host, a remote's round and the tick that reads it, before it is folded with no text path
# (`_fold_prose`).
HOST_WAIT_S = REMOTE_TIMEOUT_S + TICK_S
_READS = ("pending", "completed")  # `thread_transcript.py`'s outcomes of a `question` read that read the transcript
_JOINED = ("menu", "review")  # the card sources joined with their transcript (§4.9), but for Pi's and Codex's
_UNJOINED_TOOLS = ("pi", "codex")  # whose cards rest on the router's parse, as `shape_card` reads them (§4.9)
_LEAVING = ("held", "sending")  # the states that a form's later tab takes an item out of, which the listeners hear
_MENU_SUBSTATE = "interactive-menu"  # agent-deck's substate of a session whose pane shows a menu (§4.3 row 19)
_REDETECTED = "resolved_elsewhere"  # the state of a missed menu that closed; a new one in its session reopens it
_STEWARD_PANE = re.compile(rf"local/conductor-({STEWARD.pattern})")  # a steward's own conductor session (UX-7, SEC-5)
# An answer on its way, kept for another try among them, or not delivered (C8.21): the item keeps its escapes (C1.2)
_IN_FLIGHT = ("held", "sending", "awaiting_confirmation", "delivering", "undelivered")
# The statuses of a row under the policy's reply that the history takes no approval from (C8.1): `expired`, no Enter
# sent, and `submitting`, the router still at its walk, which may yet end `expired`
_UNAPPROVED = (EXPIRED, "submitting")
# The source keys of a chat's messages that the director's rows make, a later message's and a shown message's (C8.3)
_ROW_KEYS = ("later:", "shown:")

# What a shaper decides of an item, every field that its source says; the stored item keeps the rest (`merge`).
_SHAPED = ("kind", "source", "positron", "asker", "ask", "context", "context_format", "options", "select", "escapes",
           "blocking", "time_sensitive", "deadline", "default", "risk", "command", "fingerprint", "native", "form",
           "chat", "notice_action", "direct", "options_via")
# What a steward question's ledger says of it, its row and its Items rows: a stored item keeps these while the ledger
# cannot be read, since a page or a line alone says none of them (the coordinator's ruling on Task 21).
_LEDGER_SAYS = ("risk", "deadline", "default", "blocking")


@dataclass(frozen=True)
class TickReport:
    created: int  # items the store did not hold before the tick
    updated: int  # items whose stored form the tick changed
    closed: int  # items the tick took out of `open`, `held` or `sending` on outside evidence: each told to the listeners


def merge(stored: dict | None, shaped: dict, *, keep: tuple[str, ...] = ()) -> dict:
    """The item to store, as a new dict: `shaped` for an item the store does not hold; otherwise the stored item with
    everything its source says taken from `shaped`: the fields of `_SHAPED`, but those that `keep` names this time,
    `marks.needs_pane` and `marks.still_open`. The stored item keeps its `since`, its state and reason, its answer,
    `notified` and its other marks, which are the lifecycle's, never a shaper's, and a chat's `chat.parked` too, which
    only the lifecycle sets and clears (Tasks 24 and 26), so a parked chat stays parked and a held or uncertain one
    keeps its state. Two things are the shaper's all the same. A chat's `since` is its newest agent message (C1.1,
    §7.3). And the needs-pane mark is the shaper's (§4.9), but while the stored answer's receipt is R1's
    `label_mismatch` refusal and the item still shows the router row and fingerprint it refused, the item keeps its
    own, since another answer would be refused the same (C8.2). The stored item keeps its escapes while an answer is
    on its way, `held`, `sending` or `awaiting_confirmation`, and once it has left its run, answered or closed, but for
    a chat's, whose route the shaper says: the escapes its close gave it are read at the close and never again (C1.2).
    Either way the stream is the one the item's state puts it in (`lifecycle.stream_of`)."""
    if stored is None:
        out = copy.deepcopy(shaped)
    else:
        out = copy.deepcopy(stored)
        # A failed broker probe can leave the same opening terminal-only, or recover
        # on a later round. Never carry a stale editor across this transition.
        if "direct" not in keep and stored["state"] not in ("sending", "uncertain"):
            out.pop("direct", None)
        # How a tap on an option is carried is the shaper's word of this round, and an item has the key only while
        # its shaper says it (C1.1, `options_via`; CC-196): one that says nothing takes it away.
        if "options_via" not in keep:
            out.pop("options_via", None)
        out.update({key: copy.deepcopy(shaped[key]) for key in _SHAPED if key in shaped and key not in keep})
        if out["id"].startswith("chat:"):
            out["since"] = shaped["since"]
        if stored.get("chat") and out.get("chat"):
            out["chat"]["parked"] = stored["chat"]["parked"]
        marks = shaped["marks"]
        out["marks"] = {**stored["marks"], "needs_pane": marks["needs_pane"], "still_open": marks["still_open"]}
        if _label_refusal_stands(stored, shaped):
            out["marks"]["needs_pane"] = stored["marks"]["needs_pane"]
        if stored["state"] in _IN_FLIGHT or (stored["state"] not in ESCAPES_KEPT and stored["chat"] is None):
            out["escapes"] = copy.deepcopy(stored["escapes"])
    out["stream"] = stream_of(out)
    return out


def _label_refusal_stands(stored: dict, shaped: dict) -> bool:
    """Whether the stored answer was refused `label_mismatch` and the shaped item is still what was refused: the same
    router row at the same fingerprint (C8.2)."""
    receipt = (stored.get("answer") or {}).get("receipt") or {}
    return ((receipt.get("state"), receipt.get("code")) == ("refused", "label_mismatch")
            and shaped.get("fingerprint") == stored.get("fingerprint")
            and (shaped.get("native") or {}).get("router_id") == (stored.get("native") or {}).get("router_id"))


@dataclass
class _Card:
    """What the engine keeps of a router row while it is open: the fingerprint it last had, its snapshot as first seen
    under that fingerprint, its transcript's `question` read, with the time of the read, and its session's pane, as
    captured once under that fingerprint, from which a Claude card's context is cut (the whole-branch review's F9)."""
    fingerprint: str | None
    snapshot: dict
    transcript: dict | None = None
    read_at: float = 0.0
    pane: str | None = None
    pane_read: bool = False


class Engine(Withdrawal, Declared, Currency, NativeAsks):
    """Registration over the sources, with the judging of the declared questions that wait (`Declared`) and the Pi
    sessions' pending `ask_user` calls (`NativeAsks`), and then
    withdrawal (`Withdrawal`) and the rules of currency (`Currency`), a tick at a time. What it keeps between ticks is
    in memory and costs nothing to lose:
    each card's snapshot and transcript read, each steward's last response, each chat's inputs, when each session was
    first seen in a menu, the timers' starts that withdrawal keeps, and each declaring session's last response and
    the time of its last read."""

    def __init__(self, ctx: Context, sources: Sources) -> None:
        super().__init__()
        self._declared_begin()
        self._currency_begin()
        self._native_begin()
        self.ctx = ctx
        self.sources = sources
        # Each is called with an item's id and C3.1's winner, or None, when an item leaves `open`, `held` or `sending`
        # on outside evidence; Task 29's hold manager is one.
        self.listeners: list[Callable[[str, dict | None], None]] = []
        self._cards: dict[str, _Card] = {}  # by router row id
        self._responses: dict[str, tuple[tuple, str | None]] = {}  # by steward session id: (its stamps, the response)
        self._chats: dict[str, tuple] = {}  # by session id: what the chat was last shaped from
        # By a chat's session id, while the catalog lacks it: by host, the time of the latest clean listing that lacked
        # it, and how many clean listings in a row have (the coordinator's ruling on Task 25c).
        self._absent: dict[str, dict[str, tuple[float, int]]] = {}
        self._first_menu_at: dict[str, float] = {}  # by session id
        # By session id, while `_first_menu_at` holds it: the time of the last tick at which an open item asked its
        # question, from which its missed menu counts (§4.3 row 19).
        self._asked_until: dict[str, float] = {}
        self._unknown_stewards: set[str] = set()  # those whose Q line was paged with no files read, logged once each
        # The decision-89 signal's lines met with no row made, each as (steward, q-id, the line's SHA-256): no text,
        # and a restart forgets them (`stewardlines.observe`, C8.11).
        self._lines_passed: set[tuple[str, str, str]] = set()
        # The first start: when its first tick was, the stores it has read since, what it last read of the router's
        # rows, and when it last said that it waits.
        self._first_tick_at: float | None = None
        self._first_read: set[str] = set()
        self._first_rows: dict | None = None
        self._first_waiting_at: float | None = None
        self._report: Counter = Counter()
        self._caps = copycaps.NONE  # the approved copy's capabilities, read once a tick (C8.9)
        self._routes: route.Routes | None = None  # the routes of an answer, read once a tick (C1.9); None before one
        self._began_at: float | None = None  # the engine's first tick
        # When the approved copy's capabilities, recorded unread, were last read again, on the monotonic clock (C8.9).
        self._caps_read_at: float | None = None
        # Whether the pass last registered left a prose question unfolded for want of its host's first listing: the
        # pass is then read again at the next tick, changed or not (`_fold_prose`).
        self._pages_wait = False
        # The keys of the last pass's pages that were the director's local-only notice (J148), each said in the log
        # once while the passes go on paging it.
        self._local_only: set[str] = set()
        # Set by a wake while the engine runs (`wake`), and cleared as each tick begins; None while it does not run.
        self._woken: asyncio.Event | None = None

    async def run(self, stop: asyncio.Event) -> None:
        """A tick every 5 s until `stop` is set, each starting 5 s after the one before it started, or at once when that
        one ran longer; and sooner after a wake (`wake`, `_rest`). A tick that fails is logged, and the next one tries
        again. At the stop, the model's reading that is under way, if any, is cancelled and waited for
        (`asksmodel.AsksReader.aclose`)."""
        loop = asyncio.get_running_loop()
        self._woken = woken = asyncio.Event()
        try:
            while not stop.is_set():
                started = loop.time()
                woken.clear()  # before the tick takes its readings: a wake from here on is the next tick's
                effect = self.ctx.drain.admit()
                if effect is not None:
                    try:
                        with effect.track():
                            await self.tick()
                    except Exception as error:
                        log_event("engine.tick_failed", error=type(error).__name__.lower())
                await self._rest(stop, woken, started)
        finally:
            self._woken = None
            if self.ctx.asks is not None:  # the model's reading under way, which only the ticks ask for
                await self.ctx.asks.aclose()

    def wake(self) -> None:
        """Bring the next tick now, not TICK_S after the one before (CC-155): a reader's word that it has read a
        question, which the tick makes its item of. Called in the engine's own loop. The tick comes no sooner than
        WAKE_GAP_S after the one before began, and after a tick that runs; many wakes bring one. An engine that does
        not run takes none: its first tick reads all there is."""
        if self._woken is not None:
            self._woken.set()

    @staticmethod
    async def _rest(stop: asyncio.Event, woken: asyncio.Event, started: float) -> None:
        """Wait between two ticks, the first begun at `started` on the loop's clock: until TICK_S after it, or until
        `stop`; or, where `woken` is set by then or meanwhile, until WAKE_GAP_S after it, or until `stop`."""
        loop = asyncio.get_running_loop()
        waits = [asyncio.ensure_future(stop.wait()), asyncio.ensure_future(woken.wait())]
        try:
            await asyncio.wait(waits, timeout=max(0.0, TICK_S - (loop.time() - started)),
                               return_when=asyncio.FIRST_COMPLETED)
        finally:
            for one in waits:
                one.cancel()
            await asyncio.gather(*waits, return_exceptions=True)
        if woken.is_set() and not stop.is_set():
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(stop.wait(), max(0.0, WAKE_GAP_S - (loop.time() - started)))

    async def tick(self) -> TickReport:
        """One tick (`_tick`), and then, when it appended any event to the log, a word on the bus (Task 27), so that the
        event streams send at once what it wrote. Any event counts, whichever step wrote it, so a step needs no count
        of its own; and a tick that fails part way still tells of what it wrote before it failed. A head that cannot be
        read after the tick wakes the streams too, which read the log themselves, and never stands in the place of the
        tick's own error, which is the one `run` logs (the coordinator's ruling on Task 27)."""
        head = head_seq(self.ctx.db)
        try:
            return await self._tick()
        finally:
            try:
                moved = head_seq(self.ctx.db) != head
            except sqlite3.Error:
                moved = True
            if moved:
                self.ctx.bus.notify()

    async def _tick(self) -> TickReport:
        """One pass: the router copy's check of the stores, and its capabilities read again while their last read
        failed (`_read_capabilities`); then one snapshot, the stored chats made to follow its
        catalog (`_follow_chats`), and the snapshot registered source by source, the declared questions that wait
        judged once the cards are registered, whether or not the router's store was read
        (`Declared._judge_declarations`, C8.12), the pages of a pass whenever
        `state.json` changed and again while one of them waits for its host's first listing (`_pages_wait`), then the
        Pi sessions' pending `ask_user` calls as their reader last read them (`NativeAsks._register_native`, C8.13),
        the sessions that now have a question standing noted for the chats (`Currency._note_questions`),
        and after them the decision-89 signal's reading of the stewards' lines (`_observe_steward_lines`); while the
        first start lasts, then its count of the stores read (`_first_start`); then the conductor route's replies
        (`_match_replies`), and the steward answers that they and the stewards' files, read again after them, settle
        (`_settle_steward_answers`); then the declared polls' answers whose executor was cut off
        (`_settle_declared_answers`), and those to the Pi sessions' own questions (`_settle_native_answers`, C8.15);
        then John's discussion messages left `sending` (`_settle_messages`); then the
        rules of withdrawal and the timers, in their order (`Withdrawal._withdraw`); then the flags that clear by
        themselves (`flags.due`), after the withdrawal, so that a question answered at the terminal has left before
        its session's flag goes, and the gateway does not take it (CC-269); then each question in the stream
        written as its route offers it now (`_reroute`; C1.9); then the sweep of the held Chats
        that rule 1, or an applier, closed answered without opening their chats (`_sweep_held_chats`); then the
        gateway's health checks (`_check_health`); and last the snapshot fed to the fleet collector (`_feed_fleet`),
        once every item of the tick is written. Every write of the tick, a matched reply's, a settle's and a
        notice's included, moves the head, so `tick` wakes the streams for it."""
        self._report = Counter()
        await self._check_stores(self.ctx.clock.now())
        await self._read_capabilities()
        snap = await self.sources.snapshot(self.ctx.clock.now(), self._named_rows())
        self._caps = copycaps.of(self.ctx.db)
        self._routes = route.read(self.ctx, self._caps)
        self._read_reach(snap)
        if self._began_at is None:
            self._began_at = snap.now
        self._follow_chats(snap)
        seen = _first_start_read(self.ctx.db)
        self._read_native()
        try:
            self._tell_menus(snap)
        except Exception as error:  # the reader's hint of where to look: its failure stops nothing of the tick
            log_event("engine.menus_failed", error=type(error).__name__.lower())
        if snap.router_rows is not None:
            await self._register_cards(snap, seen)
        try:
            await self._judge_declarations(snap)
        except Exception as error:  # a declaration decorates what the sources hold: its failure stops none of it
            log_event("engine.declarations_failed", error=type(error).__name__.lower())
        await self._register_steward_questions(snap)
        if ((snap.state_changed or self._pages_wait) and snap.state is not None
                and snap.state.pass_result is not None):
            self._register_pages(snap)
        try:
            self._register_native(snap)
        except Exception as error:  # a source of its own: its failure stops no other's registration
            log_event("engine.native_failed", error=type(error).__name__.lower())
        self._note_questions(snap)
        try:
            self._note_boxes(snap)
        except Exception as error:  # Health's word of a box: its failure stops nothing of the tick
            log_event("engine.boxes_failed", error=type(error).__name__.lower())
        self._observe_steward_lines(snap)
        if snap.discussions is not None:
            await self._register_chats(snap)
        await self._register_missed_menus(snap)
        if seen is None:
            self._first_start(snap)
        await self._match_replies(snap.now)
        await self._settle_steward_answers(snap.now)
        self._settle_declared_answers(snap.now)
        self._settle_native_answers(snap.now)
        try:
            goalresume.due(self.ctx, self._native, snap.sessions, snap.now)  # a goal resumed after its reply (CC-234)
        except Exception as error:  # its failure stops nothing of the tick
            log_event("engine.goalresume_failed", error=type(error).__name__.lower())
        try:
            idlewait.due(self.ctx, snap.sessions, snap.now)  # Pi's idle dialog that has stood five minutes (CC-266)
        except Exception as error:  # its failure stops nothing of the tick
            log_event("engine.idlewait_failed", error=type(error).__name__.lower())
        await self._settle_messages()
        await self._withdraw(snap)
        try:
            flags.due(self.ctx, self._native, snap.sessions, snap.now,  # a flag cleared by output or his chat (CC-261)
                      lambda session_id, host: self._session_gone({"asker": {"session_id": session_id, "host": host}},
                                                                  snap))
        except Exception as error:  # its failure stops nothing of the tick
            log_event("engine.flags_failed", error=type(error).__name__.lower())
        self._reroute(snap.now)
        await self._sweep_held_chats(snap.now)
        await self._check_health(snap)
        self._feed_fleet(snap)
        return TickReport(self._report["created"], self._report["updated"], self._report["closed"])

    def _follow_chats(self, snap: Snapshot) -> None:
        """Each stored chat whose session the tick's catalog lists, made to follow that row as it reads now
        (`executors.conductor.following`), before anything of the tick is registered or matched, so that the fold of
        a prose question and a matched reply write their messages by the chat's Positron flag as it now is (C1.6):
        its Positron flag; for a chat made with no text path while the catalog lacked its session, the direct route
        (C1.2), whatever its state; for a steward's, its steward's name (SEC-1); and for a chat of the direct route,
        whether its session stands in a call's dialog by the reader's readings as they are now, so that it takes
        no text while it does and takes it again after (`executors.conductor.under_question`; CC-170). It reads
        the store's chats at every tick, whether or not `state.json` changed, and writes only what moved. One chat
        that cannot be read or written is logged as `shape.failed` and is not the others'."""
        listed = json.dumps(sorted(snap.sessions))
        rows = self.ctx.db.execute("SELECT id, data FROM items WHERE id >= 'chat:' AND id < 'chat;' AND session_id IN "
                                   "(SELECT value FROM json_each(?)) ORDER BY seq", (listed,)).fetchall()
        readings = readings_of(self.ctx) if rows else None
        for row in rows:
            try:
                chat = json.loads(row["data"])
                if chat["chat"] is None:
                    continue
                session = snap.sessions[chat["chat"]["session_id"]]
                out = following(chat, session, _steward_files(session, snap.stewards),
                                positron_hosts=self.ctx.cfg.positron_hosts, stands=asking(readings, session.id))
                if out is not chat:
                    self._store(out, chat, snap.now)
            except Exception as error:
                log_event("shape.failed", item=row["id"], error=type(error).__name__.lower())

    async def _sweep_held_chats(self, now: float) -> None:
        """The held Chats that closed their items answered and whose chats have yet to open on the question, opened
        (`api.dialog.sweep_recorded`, C3.3): one whose chat write failed after the router's record, and one that rule
        1 closed while its applier's call was still out. A failure, which the sweep keeps to one write where it can,
        is logged, and the tick goes on."""
        from agent_inbox.api.dialog import sweep_recorded  # the web layer's, which imports withdrawal's module
        try:
            await sweep_recorded(self.ctx, now)
        except Exception as error:
            log_event("engine.sweep_failed", error=type(error).__name__.lower())

    async def _check_health(self, snap: Snapshot) -> None:
        """The gateway's health checks over the tick's snapshot (`health.Health.evaluate`, Task 36), when the context
        has them (`Context.attach_health`), once registration and withdrawal are written, so that the reconciliation
        finds the items that the tick registered. A failure, which the checks keep to one check where they can, is
        logged, and the tick ends as it would."""
        if self.ctx.health_checks is None:
            return
        try:
            await self.ctx.health_checks.evaluate(snap, snap.now)
        except Exception as error:
            log_event("engine.health_failed", error=type(error).__name__.lower())

    def _feed_fleet(self, snap: Snapshot) -> None:
        """The tick's snapshot fed to the fleet collector, when the context has one (`fleet.FleetCollector.feed`): its
        stewards' files and its scanner state, from which, with the catalog and the items as the tick left them, the
        collector builds C3.7's snapshot again (ruling 23 of phase 2B), at the clock's time as the tick ends, not at
        the snapshot's, when it began. A failure is logged by its class, and the tick ends as it would."""
        if self.ctx.fleet is None:
            return
        try:
            self.ctx.fleet.feed(snap)
        except Exception as error:
            log_event("engine.fleet_failed", error=type(error).__name__.lower())

    def _first_start(self, snap: Snapshot) -> None:
        """The first start's end (§12.11; the coordinator's ruling on Task 25): once each of the router's store, the
        discussion store and `state.json` has been read, at whichever tick, or a minute after the first tick, whichever
        comes first, so that a store that is not there yet holds it for no longer. The tick that ends it records what
        it last read of the router's rows with `first_start_done`, in one transaction; a first start that never read
        them records its end as the cutoff instead, so that the policy answers the router held from before it are not
        imported later as new (the coordinator's ruling on Task 25c). Until then it says, once a minute, which stores it
        waits on, and why each was not read."""
        if self._first_tick_at is None:
            self._first_tick_at = snap.now
        if snap.router_rows is not None:
            self._first_rows = _rows_read(snap.router_rows)
        sources = {"router_store": (snap.router_rows, snap.router_source),
                   "discussion_store": (snap.discussions, snap.discussion_source),
                   "state_json": (snap.state, snap.state_source)}
        self._first_read |= {name for name, (read, _) in sources.items() if read is not None}
        unread = {name: cause for name, (_, cause) in sources.items() if name not in self._first_read}
        if unread and snap.now - self._first_tick_at < FIRST_START_WAIT_S:
            if self._first_waiting_at is None or snap.now - self._first_waiting_at >= FIRST_START_WAIT_S:
                log_event("engine.first_start_waiting", **unread)
                self._first_waiting_at = snap.now
            return
        read = self._first_rows if self._first_rows is not None else {**_rows_read([]), "cutoff": snap.now}
        with txn(self.ctx.db):
            meta_set(self.ctx.db, FIRST_START, "1")
            meta_set(self.ctx.db, FIRST_START_ROWS, json.dumps(read))

    async def _check_stores(self, now: float) -> None:
        """The router copy's check of the live stores against its schema, once a tick, so that a refresh approved at the
        terminal resumes the paused paths without a restart (the coordinator's ruling on Task 18). The guard keeps the
        schema and the counts while HEAD and the copy stand still. A check that fails, a store the settle found locked
        (`sqlite3.OperationalError`) among them, is logged, and the tick goes on."""
        if self.ctx.copy is None:
            return
        try:
            await self.ctx.copy.check_stores(now)
        except Exception as error:
            log_event("engine.copy_check_failed", error=type(error).__name__.lower())

    async def _read_capabilities(self) -> None:
        """The approved copy's capabilities read again while their record is marked unread (`copycaps.pending`,
        C8.9): a read that failed at a start or at an approval recorded none, and is made again here, at the first
        tick and then no more often than every `copycaps.RETRY_S` on the monotonic clock, until one succeeds, so
        that a launcher's passing failure does not leave every router card needing the pane until the next start.
        A failure of the reading itself is logged, and the tick goes on."""
        try:
            if not copycaps.pending(self.ctx):
                return
            at = self.ctx.clock.monotonic()
            if self._caps_read_at is not None and at - self._caps_read_at < copycaps.RETRY_S:
                return
            self._caps_read_at = at
            await copycaps.refresh(self.ctx)
        except Exception as error:
            log_event("engine.capabilities_failed", error=type(error).__name__.lower())

    async def _match_replies(self, now: float) -> None:
        """The conductor route's replies, matched into their chats (`match_replies`): writes of the tick like any
        other, each moving the head, so that `tick` wakes the streams for them (Task 27). A failure there, which
        `match_replies` keeps to one send where it can, is logged, and the tick goes on to its withdrawal."""
        try:
            await match_replies(self.ctx, now)
        except Exception as error:
            log_event("engine.replies_failed", error=type(error).__name__.lower())

    async def _settle_messages(self) -> None:
        """John's messages that the discussion route carries, left `sending` with no executor of this process at work
        on them, settled from their turns' rows once R2's bound has passed since their calls began
        (`executors.discussion.settle_left`, which keeps one message's failure to that message); a failure of the
        whole is logged as `engine.messages_failed`, and the tick goes on to its withdrawal."""
        try:
            await settle_left(self.ctx)
        except Exception as error:
            log_event("engine.messages_failed", error=type(error).__name__.lower())

    def _named_rows(self) -> list[str]:
        """The router rows that open `qna:` items name, read whatever their age: each item's own and its current step's
        (§4.8)."""
        named = []
        for item in open_items(self.ctx.db):
            if item["id"].startswith("qna:"):
                named += [item["id"].removeprefix("qna:"), item["native"]["router_id"]]
        return list(dict.fromkeys(row_id for row_id in named if row_id))

    def _store(self, item: dict, stored: dict | None, now: float) -> dict:
        """Write `item` and count it: created when the store held none, updated when the write changed what it held.
        A chat and a router card are written as the declaration that stands on them decorates them
        (`shape.declared.overlay`, `declared.standing`; C8.12), a card only while its current router row is the one
        that the declaration matched, so that every shaping of them that the engine stores carries what was
        declared, and no shaper learns of declarations. And every question is written as its route offers it now
        (`route.routed`; C1.9): its options live only where the gateway can deliver an answer.

        And a form's review whose one option submits it is not written `open` at all: the gateway takes it to
        submit by itself (`executors.ownsubmit`; John's word of 2026-12-03), writes it `sending` with its own
        answer, and hands that answer on, so that no tick leaves such a review in its run: one that a gateway
        before this rule stored, one that comes back, and one whose route opens again."""
        if item["id"].startswith(("chat:", "qna:")):
            item = overlay(item, standing(self.ctx.db, item["id"]))
        if self._routes is not None:  # offered only where its answer can be delivered now (J99; `route`)
            item = route.routed(self._routes, self.ctx, item, now)
        with txn(self.ctx.db):
            own = ownsubmit.take(self.ctx, item, now)
            written = put_item(self.ctx.db, item if own is None else own, now, self.ctx.tag_key)
        if own is not None:
            ownsubmit.dispatch(self.ctx, written)
        if stored is None:
            self._report["created"] += 1
        elif written["rev"] != stored["rev"]:
            self._report["updated"] += 1
        if (stored is None or written["rev"] != stored["rev"]) and not asks_its_call(written):
            log_event("piasks.form_fault", item=written["id"])  # the page sends him to the terminal (CC-259)
        return written

    def _reroute(self, now: float) -> None:
        """Each question in the stream written as its route offers it now (`route.routed`; John's J99, C1.9), once a
        tick, after everything else is registered and withdrawn: for the items that this tick did not shape again,
        so that a route that closed or opened since they were stored, a switch set or a host lost, shows on them
        too. An item that already stands as offered is written by nothing."""
        if self._routes is None:
            return
        for item in open_items(self.ctx.db):
            try:
                offered = route.routed(self._routes, self.ctx, item, now)
                if offered is not item:
                    self._store(offered, item, now)
            except Exception as error:
                log_event("route.failed", item=item["id"], error=type(error).__name__.lower())

    def awaits_reading(self, chat_id: str) -> None:
        """Note the chat `chat_id` as one that took an agent's new message, for withdrawal's rule 5 to bring back
        where it is current: the direct route's reply, which would have brought it back itself but for the
        model's reading of that reply, still to come (`executors.conductor._replied`; C1.8's rule 11)."""
        self._new_agent_messages.add(chat_id)

    def _tell(self, item_id: str, winner: dict | None) -> None:
        """Call each listener with an item that left `open`, `held` or `sending` on outside evidence, and its winner or
        None; the tick counts it as closed."""
        self._report["closed"] += 1
        for listener in self.listeners:
            try:
                listener(item_id, winner)
            except Exception as error:  # one listener's failure is no other's
                log_event("engine.listener_failed", item=item_id, error=type(error).__name__.lower())

    # Router cards (§4.3 rows 1 to 8, 12 and 13).

    async def _register_cards(self, snap: Snapshot, seen: dict | None) -> None:
        """Each router row that holds a question open, as its card or a step of its form, once the policy has had its
        turn; and each row the standing policy answered, into the history once. The first start imports nothing
        closed, so a policy answer waits for its end (`seen`, what it read of the router's rows, None while it lasts),
        and one that it read closed is never imported (§12.11). Nor is a row that the policy claimed and that then
        `expired`, its dialog's timer having ended it with no Enter sent (C8.1): nothing was approved. A row that the
        policy has claimed and that is still `submitting` may yet end so, and is imported only once it has left
        `submitting`."""
        rows = snap.router_rows
        open_rows = {row.id for row in rows if row.status in OPEN_ROWS}
        for gone in self._cards.keys() - open_rows:
            del self._cards[gone]
        for key in [key for key in self._waiting_since if key[:5] in ("card:", "join:") and key[5:] not in open_rows]:
            del self._waiting_since[key]  # a card that was never shown, its row open no more (J91)
        for row in rows:
            try:
                if row.reply is not None and row.reply.startswith("policy:"):
                    if (seen is not None and row.status not in _UNAPPROVED and not _read_closed(row, seen)
                            and get_item(self.ctx.db, f"qna:{row.id}") is None):
                        self._register_policy(row, snap)
                elif row.status in OPEN_ROWS and not _awaits_policy(row, snap.state):
                    await self._register_card(row, snap)
            except Exception as error:  # a row in a form no shaper reads (RouterRow promises only JSON objects)
                log_event("shape.failed", row=row.id, error=type(error).__name__.lower())

    def _register_policy(self, row: RouterRow, snap: Snapshot) -> None:
        """A card that the standing policy answered, straight into the history, never into the stream (§4.3 row 6)."""
        item = shape_card(row, join=None, session=_session_of(row, snap), positron_hosts=self.ctx.cfg.positron_hosts,
                          caps=self._caps, bound=self._bound(row.identity.get("session")))
        self._store(close(item, "policy", "policy", snap.now, self.ctx.cfg.tz, reach=self._reach(item)), None,
                    snap.now)

    async def _register_card(self, row: RouterRow, snap: Snapshot) -> None:
        """Shape `row` as its own item, as the current step of its form, or as a later tab of its form, which returns
        the form to `open` at that step (§4.3 row 12). A Claude call's rows are one form when their joins name its
        `tool_use_id`. A row with an item of its own keeps it, and an item that shows a row as its current step keeps
        that row, whatever the row's join now says, and keeps its place in the form, its `form`, `question_index` and
        `tool_use_id`, while a read of the row joins nothing: a form's later step, and its first tab, whose item is its
        own (Task 25's re-review, N1; Task 25c's review, I3). A row older than its form's current step, whose join
        names the form's call, is a step the form has passed, its first tab included, and shapes nothing while the
        router holds it pending; a passed row whose read joins nothing cannot be placed, and is its own item. A newer
        row is a later tab only when its question's index passes the form's step, the review's last; one at or before
        that step asks a question again, as its own item, for withdrawal's rules 1 and 2 (§4.8; `_place`). A card
        registered as an item of its own is noted for rule 2 (`_new_cards`). But a new prose yes/no card of a
        session with a declared question standing, from a row created at or after that question's `since`
        (`declared.asked_since`), is the router's sight of the declared question: it is stored closed,
        `resolved_elsewhere`, `superseded`, straight into the history, and noted for nothing (C8.12, "One wait, one
        row"). And so is a new card of a session whose own call's item stands and is the row of the box
        (`NativeAsks._row_before`; C8.13, "One row, not two"): it never enters the stream. Nor does one whose row
        the router made while such an item stood, though its call was answered before the card came to be judged
        (`NativeAsks._copy_of_call`; C8.13, "An answered question does not come back")."""
        card = self._card(row)
        row = dataclasses.replace(row, snapshot=card.snapshot)
        source, _ = classify(row.snapshot)
        session = _session_of(row, snap)
        join = pane = None
        if source in _JOINED and row.snapshot.get("tool") not in _UNJOINED_TOOLS:
            join = join_claude(row.snapshot, await self._transcript(row, card, session, snap.now),
                               review=source == "review")
            pane = await self._pane(card, session)
        stored = get_item(self.ctx.db, f"qna:{row.id}")
        first = None  # the form's item, for its current step or a later tab
        if stored is not None:
            if stored["native"]["router_id"] != row.id:
                return
        else:
            place, form = self._place(row, join, snap.router_rows)
            if place == "passed":
                return
            stored = first = form
        own = stored is None  # the row is an item of its own, new in this tick
        # Settled before it is shown (J91; `NativeAsks._awaits_reading`): a new card of a session whose own record
        # the gateway reads is not stored until a reading newer than the row says whether the box is a call's, and a
        # new card of a Claude menu not before its transcript's join was read, each within its host's bound.
        if own:
            unjoined = source in _JOINED and row.snapshot.get("tool") not in _UNJOINED_TOOLS \
                and (join is None or not join.ok)
            if self._awaits_reading("card:" + row.id, row.created, session, snap.now) or (
                    unjoined and self._awaits_reading("join:" + row.id, snap.now + 1.0, session, snap.now)):
                return
            self._waiting_since.pop("join:" + row.id, None)
        item = shape_card(row, join=join, session=session, positron_hosts=self.ctx.cfg.positron_hosts,
                          first_id=None if first is None else first["id"].removeprefix("qna:"),
                          first_created=None if first is None else parse_ts(first["since"]), capture=pane,
                          caps=self._caps, bound=self._bound(row.identity.get("session")))
        if (stored is not None and stored["form"] is not None and stored["native"]["router_id"] == row.id
                and (join is None or not join.ok)):
            # A form's current step re-read to no join, a later step's (`stored` is then `first`) or the first tab's,
            # whose item is its own: nothing says it has left its place (N1; Task 25c's review, I3).
            item["form"] = copy.deepcopy(stored["form"])
            item["native"].update(question_index=stored["native"]["question_index"],
                                  tool_use_id=stored["native"]["tool_use_id"])
        if own and ((source == "prose-yesno" and _asked_before(self.ctx.db, row)) or self._row_before(item)
                    or self._call_claims(item, session, row.created, snap)
                    or self._copy_of_call(item, row.created)):
            self._store(close(item, "resolved_elsewhere", "superseded", snap.now, self.ctx.cfg.tz,
                              reach=self._reach(item)), None, snap.now)
            return
        if own:
            # A card that comes into the stream says in the log why no call's own item claims its box
            log_event("card.unclaimed", item=item["id"], why=self._unclaimed(session, row.created, snap))
            # A card asked again at its location keeps the place of the one before it (rule 2, UX-15): known here
            # already where that card has closed, so that this card's first version is the one it keeps (J91).
            item = self._continued(row, item, snap) or item
        merged = merge(stored, item)
        later = first is not None and first["native"]["router_id"] != row.id
        if later:  # back in its run at a new step, with that step's escapes
            merged = {**reopen(merged), "escapes": copy.deepcopy(item["escapes"])}
        written = self._store(merged, stored, snap.now)
        if later and first["state"] in _LEAVING:
            self._tell(written["id"], None)
        if own:
            self._new_cards.append((row, written["id"]))

    def _card(self, row: RouterRow) -> _Card:
        """What is kept of `row`, begun again whenever its fingerprint moves."""
        card = self._cards.get(row.id)
        if card is None or card.fingerprint != row.fingerprint:
            card = self._cards[row.id] = _Card(row.fingerprint, row.snapshot)
        return card

    async def _transcript(self, row: RouterRow, card: _Card, session: Session | None, now: float) -> dict:
        """The `question` read of the card's session, made once for each fingerprint of its row (§4.9). A read that did
        not read the transcript, held by the reader or failed by the launcher, is made again a minute on."""
        if card.transcript is None or (card.transcript.get("outcome") not in _READS
                                       and now - card.read_at >= HELD_READ_RETRY_S):
            card.transcript = await self.sources.question(row.identity, None if session is None else session.tool)
            card.read_at = now
        return card.transcript

    async def _pane(self, card: _Card, session: Session | None) -> str | None:
        """The pane of a Claude card's session, captured once for each fingerprint of its row, as its transcript is
        read, so that the context cut from it and the item's rev stay as they are from tick to tick (the whole-branch
        review's F9); None while the catalog lacks the session, which is captured once the catalog lists it, and for a
        capture that failed, after which the card keeps the router's body."""
        if not card.pane_read and session is not None:
            card.pane = await self.sources.pane(session)
            card.pane_read = True
        return card.pane

    def _place(self, row: RouterRow, join: JoinResult | None, rows: list[RouterRow]) -> tuple[str, dict | None]:
        """Where `row`, which has no item of its own, stands among the items of the rows before it at its location, in
        the read's order: `("step", item)` when an item shows `row` as its current step, whatever `row`'s join now
        says, since a read held after its fingerprint moved joins nothing; else, for a row whose join names a Claude
        form's call, by the form that call began, the newest form item that names the call's `tool_use_id` and `row`'s
        session: `("passed", form)` when `row` is older than the form's current step, a step the form has passed while
        the router holds its row pending; `("later", form)` when `row`'s question passes the form's step; and
        `("own", None)` for a row with an item of its own to come: a newer question at the location, and a row whose
        join names no call, which cannot be placed."""
        earlier = [f"qna:{other.id}" for other in rows
                   if other.location == row.location and (other.created, other.id) < (row.created, row.id)]
        items = items_by_ids(self.ctx.db, earlier)
        shown = next((item for item in items if item["native"]["router_id"] == row.id), None)
        if shown is not None:
            return "step", shown
        if join is None or join.tool_use_id is None or join.steps is None:
            return "own", None
        forms = [item for item in items
                 if item["form"] is not None and item["native"]["tool_use_id"] == join.tool_use_id
                 and item["asker"]["session_id"] == row.identity.get("session")]
        if not forms:
            return "own", None
        form = forms[-1]
        step = next((other for other in rows if other.id == form["native"]["router_id"]), None)
        if step is not None and (row.created, row.id) < (step.created, step.id):
            return "passed", form
        return ("later", form) if join.question_index > form["native"]["question_index"] else ("own", None)

    # Steward questions (§4.3 row 11, §12.4 B).

    async def _register_steward_questions(self, snap: Snapshot) -> None:
        """Each steward's questions to John: its Questions rows with rung `john` and the Q lines paged from its own
        session. A steward missing from the snapshot is no evidence of anything, and gives nothing here; a Q line paged
        for one is logged as `engine.steward_unknown`, once for each steward (the coordinator's ruling on Task 25)."""
        paged = _steward_pages(snap.state)
        for name in sorted({steward for steward, _ in paged} - snap.stewards.keys() - self._unknown_stewards):
            log_event("engine.steward_unknown", steward=name)
            self._unknown_stewards.add(name)
        for name, files in snap.stewards.items():
            try:
                rows: dict[str, QuestionRow] = {}
                for row in () if files.ledger is None else files.ledger.questions:
                    rows.setdefault(row.q, row)
                asked = [q_id for q_id, row in rows.items() if sanitize(row.rung) == "john"]
                asked += [q_id for steward, q_id in paged if steward == name and q_id not in asked]
                if not asked:
                    continue
                session = _steward_session(name, snap.sessions)
                response = await self._last_response(session, files, snap)
            except Exception as error:
                log_event("shape.failed", steward=name, error=type(error).__name__.lower())
                continue
            for q_id in asked:
                try:
                    self._register_steward_question(files, q_id, rows.get(q_id), paged.get((name, q_id)), response,
                                                    session, snap)
                except Exception as error:
                    log_event("shape.failed", item=f"stq:{name}:{q_id}", error=type(error).__name__.lower())

    def _register_steward_question(self, files: StewardFiles, q_id: str, row: QuestionRow | None,
                                   paged: tuple[Page, QLine] | None, response: str | None, session: Session | None,
                                   snap: Snapshot) -> None:
        """Question `q_id` of the steward whose files are `files`. Its line is the current page's, else the last line of
        the steward's last response that is that question's (ruling S2130-14), else its record's own (C8.11), else the
        one its item shows; its detail is what stands above that line in the last response, else what its item shows
        (`_shown_line`). The question's record is taken only while it is open: `files.records` holds the valid ones of
        the current topic, open and closed, and a closed one fills nothing. A record makes no item and closes none:
        it only fills the item of a question that its row or its page asks (`shape_steward_question`). The item's
        `since` is the `first_seen` of every shaping, from which a deadline of `HH:MMZ` is counted. The page that
        brought the line keys the item while no newer one shows. While the steward's ledger cannot be read, the item
        keeps what its ledger said of it, its risk, deadline, default and blocking (`_LEDGER_SAYS`). A row that asks
        the q-id again in a new topic (`withdrawal.asked_again`) is a new question under the old id: the old one, still
        open, is closed as gone first, an answer still being sent to it refused `item_changed` (the coordinator's ruling
        on Task 26), and the new one registers in its place (the ruling carried to Task 26); but while agent-deck is
        called for that answer, whose letter may land, the old one is left `sending` and the new one waits, so that the
        executor's own receipt settles the answer first (`_answer_in_call`; the coordinator's ruling on Task 35c, in
        40d)."""
        item_id = f"stq:{files.name}:{q_id}"
        stored = before = get_item(self.ctx.db, item_id)
        if stored is not None and asked_again(stored, row, files, snap.now):
            if self._answer_in_call(stored):
                return
            if is_open(stored):
                before = self._close(stored, "resolved_elsewhere", "question_gone", snap.now, None,
                                     receipt=self._refused_in_sending(stored, "item_changed", snap.now))
            stored = None
        page, line = paged if paged is not None else (None, None)
        shown_line, shown_detail = _shown_line(stored, q_id)
        said, detail = steward_line_and_detail(response, q_id)
        record = files.records.get(q_id)
        if record is not None and not record.open:
            record = None
        item = shape_steward_question(files, q_id=q_id, row=row, page=page, session=session,
                                      qline=line or said or (None if record is None else record.qline) or shown_line,
                                      detail=shown_detail if said is None else detail,
                                      positron_hosts=self.ctx.cfg.positron_hosts,
                                      first_seen=snap.now if stored is None else parse_ts(stored["since"]),
                                      record=record)
        if page is None and stored is not None:
            item["native"]["dedupe_key"] = stored["native"]["dedupe_key"]
        self._store(merge(stored, item, keep=_LEDGER_SAYS if files.ledger is None else ()), before, snap.now)

    async def _last_response(self, session: Session | None, files: StewardFiles, snap: Snapshot) -> str | None:
        """The steward's last response, its escape sequences stripped, asked of its session again only when its STATUS
        or `state.json` has moved since it was last asked: a steward rewrites STATUS at the end of every turn, and the
        scanner's next pass follows the turn, so a quiet steward costs no call a tick. None for a steward whose session
        the catalog lacks."""
        if session is None:
            return None
        stamps = (files.status_mtime, None if snap.state is None else snap.state.mtime_ns)
        kept = self._responses.get(session.id)
        if kept is None or kept[0] != stamps:
            response = await self.sources.last_response(session)
            kept = self._responses[session.id] = (stamps, None if response is None else strip_ansi(response))
        return kept[1]

    # Steward answers (§12.4 B step 4; UX-4).

    async def _settle_steward_answers(self, now: float) -> None:
        """The stewards' files read again, after the replies, so that a line written since the tick's snapshot is seen
        (the coordinator's ruling on Task 35, in 35c); then first the answers whose executor was cut off, and those
        whose line their session's record came to show, or did not within its bound (`_settle_cut_off_answers`);
        then each steward question whose answer was delivered (`_delivered_questions`, `steward.sent_answer`),
        settled by its steward's reply to the send and its files (`steward.settle`), its reason printed in the
        context's zone: the answer's receipt, with the `D-<n>` that recorded it, on the item and on its row of
        `answers`, in one transaction, and the item's state where the steward's word changes it, a default applied
        in its place among them; and then the settle's notice raised (`_raise`), never before its write has
        landed. The item was answered when its line was delivered (John's ruling of 2026-12-02 on J99), so the
        steward's word comes to it later, minutes or an hour, and its absence is told to no one. A settle that
        says what the item says already writes nothing. The listeners are told only of an item that left
        `sending`, with no winner: the hold of the answer settled was applied already, and a More's or a Drop's
        still pending on the question drops as a plain `Not sent`. An answer still being sent is its executor's,
        and a steward that the read lacks says nothing (the ruling carried to Task 26, (a)); a read that fails
        settles nothing this tick. One question that cannot be settled is logged, and keeps no other from its
        settle."""
        try:
            stewards = await self.sources.stewards()
        except Exception as error:
            log_event("steward.read_failed", error=type(error).__name__.lower())
            return
        self._settle_cut_off_answers(stewards, now)
        for item in self._delivered_questions(now):
            files = stewards.get(item["native"]["steward"])
            if files is None:
                continue
            try:
                found = sent_answer(self.ctx.db, item)
                if found is None:
                    continue
                answer, reply = found
                settled = settle(item, answer, files, reply, now, tz=self.ctx.cfg.tz, reach=self._reach(item))
                if settled is None:
                    continue
                _, fields, notice = settled
                receipt, said = fields["answer"]["receipt"], (item["answer"] or {}).get("receipt") or {}
                if fields["state"] == item["state"] and (receipt["state"], receipt["code"]) == (said.get("state"),
                                                                                              said.get("code")):
                    continue  # the steward's word as the item has it already
                with txn(self.ctx.db):
                    record_receipt(self.ctx.db, answer["device_id"], answer["answer_id"], receipt)
                    self._store({**item, **fields}, item, now)
                if item["state"] == "sending":
                    self._tell(item["id"], None)
                self._raise(notice)
            except Exception as error:
                log_event("steward.settle_failed", item=item["id"], error=type(error).__name__.lower())

    def _delivered_questions(self, now: float) -> list[dict]:
        """The steward questions whose answer of the app's may still take the steward's word: each one closed
        `answered` in the last RECORDED_WITHIN_S whose receipt is `sent`, delivered, or `applied` with no line of
        DECISIONS.md known for it yet; and each one still `sending`, as an earlier version left a delivered
        answer's item."""
        rows = self.ctx.db.execute(
            "SELECT data FROM items WHERE id >= 'stq:' AND id < 'stq;' AND (state = 'sending' OR (state = 'answered' "
            "AND closed_at >= ? AND json_extract(data, '$.answer.receipt.state') IN ('sent', 'applied') "
            "AND json_extract(data, '$.answer.decision') IS NULL)) ORDER BY seq", (now - RECORDED_WITHIN_S,))
        return [json.loads(row["data"]) for row in rows]

    def _settle_cut_off_answers(self, stewards: dict[str, StewardFiles], now: float) -> None:
        """Each steward question still `sending` whose answer no executor of this process holds any more, its executor
        cut off by a restart, a crash or its task's cancellation, or held past its bound with agent-deck not called for
        its send, or called past the conductor route's own bound (the review of Task 35c), settled by its steward's
        lines in `stewards` and then from its send's row of `conductor_sends`, which `_match_replies` settled first
        when the send was cut off too (`steward.settle_cut_off`,
        §4.7): its answer `applied` or `not_applied` by a line, or `Not sent` or `uncertain` by the row, the item
        answered or back in its run, and the listeners told that it left `sending`, as the settle tells them, and then
        the settle's notice raised; or its answer delivered, `sent`, the item answered, for the settle of the
        delivered answers, which follows in the same tick; an answer whose typed line its session's record does not
        show yet is left `sending` (John's ruling of 2026-12-02 on J99). One question that cannot be settled
        is logged, and keeps no other from its settle."""
        self._settle_sending(lambda item: item["id"].startswith("stq:"),
                             lambda item: settle_cut_off(self.ctx, item, stewards.get(item["native"]["steward"]), now),
                             "steward.settle_failed", notice=True)

    def _settle_sending(self, mine: Callable[[dict], bool], settle: Callable[[dict], object], failed: str, *,
                        notice: bool = False) -> None:
        """The loop of the three settles of cut-off answers: each open item that `mine` takes and that is still
        `sending`, settled by `settle`, which gives None where it settled nothing. An item whose rev the settle moved
        counts as updated in the tick's report; the listeners are told of one that left `sending`, with no winner;
        and then, with `notice`, the settle's notice, its second member, is raised. One that cannot be settled is
        logged as `failed`, and keeps no other from its settle."""
        for item in open_items(self.ctx.db):
            if not mine(item) or item["state"] != "sending":
                continue
            try:
                settled = settle(item)
                if settled is None:
                    continue
                stored = get_item(self.ctx.db, item["id"])
                if stored["rev"] != item["rev"]:
                    self._report["updated"] += 1
                if stored["state"] != "sending":
                    self._tell(item["id"], None)
                if notice:
                    self._raise(settled[1])
            except Exception as error:
                log_event(failed, item=item["id"], error=type(error).__name__.lower())

    def _settle_declared_answers(self, now: float) -> None:
        """Each declared poll's `ask:` item still `sending` whose answer no executor of this process holds any more,
        its executor cut off by its task's cancellation or a failure, or held past its bound, settled from its
        send's row of `conductor_sends`, which `_match_replies` settled first when the send was cut off too
        (`executors.declared.settle_cut_off`; C8.12; the coordinator's ruling on Task 10's parked finding): `Not
        sent`, the item back `open` in its run, or `Uncertain: check the session`, never sent again; and the
        listeners told that it left `sending`, as the steward answers' settle tells them. One that cannot be
        settled is logged as `declared.settle_failed`, and keeps no other from its settle."""
        self._settle_sending(lambda item: item["id"].startswith("ask:"),
                             lambda item: settle_declared_cut_off(self.ctx, item, now), "declared.settle_failed")

    def _settle_native_answers(self, now: float) -> None:
        """Each Pi call's own item still `sending` whose answer no executor of this process holds any more, settled
        from the audit's records of it (`executors.native.settle_cut_off`; C8.15): `Not sent`, the item back `open`
        in its run, where no key was sent, and `Uncertain: check the session` where one may have been; never sent
        again; and the listeners told that it left `sending`. One that
        cannot be settled is logged as `native.settle_failed`, and keeps no other from its settle."""
        self._settle_sending(is_native, lambda item: settle_native_cut_off(self.ctx, item, now),
                             "native.settle_failed")

    def _answer_typed(self, item: dict) -> bool:
        """Whether the app's answer that the steward question `item` holds in `sending` was typed already, its line
        not yet in its session's record (`executors.steward.answer_typed`): a close of its question gives it
        `uncertain`, never `Not sent` (`withdrawal.Withdrawal._refused_in_sending`)."""
        return answer_typed(self.ctx, item)

    def _answer_in_call(self, item: dict) -> bool:
        """Whether agent-deck is called now for the send of the app's answer that the steward question `item` holds in
        `sending` (`executors.steward.answer_in_call`), which registration's asked-again close and withdrawal's rule 4
        leave to its executor's own receipt (the coordinator's ruling on Task 35c, in 40d)."""
        return answer_in_call(self.ctx, item)

    def _raise(self, notice: tuple[str, dict] | None) -> None:
        """A settle's notice, `(check, args)`, raised by the context's `raise_notice` once the settle is written, so
        that a write that fails raises nothing and the next tick's settle raises it once. A notice that cannot be
        raised is logged."""
        if notice is None:
            return
        check, args = notice
        try:
            self.ctx.raise_notice(check, **args)
        except Exception as error:
            log_event("steward.notice_failed", check=check, error=type(error).__name__.lower())

    # Pages (§4.3 rows 7, 8, 10, 13 and 14; §8.2).

    def _register_pages(self, snap: Snapshot) -> None:
        """Each page of the pass just read that is no one else's: a page with a `question_id` is the router's card, one
        with a `discussion_id` is in its session's chat, and a steward's Q line is that steward's question. A page is
        shaped with the catalog's row of its owner, the session whose location its `where` is or lies under
        (`Page.owner`), so that an error at a session's `/restart`, `/attach` or `direct-` step, which the scanner keys
        with no session, is Positron's as that session is (the whole-branch review's F10); a stale steward STATUS page,
        and an error at `steward/conductor-<name>`, which name no session, with the steward's own conductor session
        (`steward_of`), so that each is Positron's only as that session is (the coordinator's ruling on Tasks 23 and
        25). A page stored already keeps the form it first took (`pages.page_form`; M11 of the whole-branch
        review). A notice of a session the catalog lists offers its chat, via its discussion while this tick's
        discussions bind it (`_bound`). A prose question whose session the catalog or the scanner's record names is
        no `page:` item but a message of that session's chat (`_fold_prose`, CC-9); and a page whose key its chat
        holds already (`_folded`) stays the chat's whatever form its session's substate would now give it, so that a
        folded question never becomes a menu's `page:` item beside its chat (M11, Task 6's review), and adds nothing
        to it while its question has stayed on screen; once the question has left the pane and the same key is paged
        again, it is a new asking, folded as one (`_asked_anew`, CC-9). But before any of that a prose question's
        page that a declared question of its session takes, an `ask:` item whose declaration stands, open or
        marked read, or the declared message of a declared chat, is that question's own (`Declared._takes_page`;
        C8.12, "One wait, one row"): it is folded nowhere and makes no `page:` item, and a `page:` item stored for
        it before then closes `superseded`, as a fold closes one. The same holds, with nothing taken, for the page
        of a declared question that has ended, of a pass begun before that end (CC-215). So is the page of a
        session whose own call a reading shows pending, a Pi session's `ask_user` or a Claude session's
        `AskUserQuestion`: it is the
        scanner's reading of that call's box, and stays so while the passes go on listing it
        (`NativeAsks._calls_page`; C8.13, "One row, not two"). The pass's pages
        are read against the clean passes before it (`_clean_passes`), and then the pass is noted among them. A prose
        question left unfolded for want of its host's first listing (`_fold_prose`) has the pass read again at the
        next tick (`_pages_wait`).

        A stall, the scanner's `No meaningful pane progress for the policy threshold.`, is no page of the gateway's at
        all (John's ruling of 2026-12-01, J92): it makes no item, so it is in no stream, on no card and in no count,
        and the Fleet's word for its session is read from the pass itself (`fleet.stalled`; C3.8's row 6). A stall
        item stored before that ruling leaves at the next tick, with no word to anyone (rule 6).

        Nor is the director's notice that it could not verify a Pi session's goal draft (John's J148 of
        2026-12-04; `pages.local_only_page`, by the director's fixed words at the end of the page's text): the page
        is passed over here, before anything is made of it, so it is no message of its session's chat, no `page:`
        item and no row of the history, it is counted nowhere and nothing notifies of it. All that is kept is one
        log line for each run of passes that page it, `page.local_only` with the page's id, an id of the scanner's
        key and no word of the session's. A chat that an earlier gateway left standing on such a page leaves by
        rule 11, as asking nothing (`currency.asks`)."""
        p = snap.state.pass_result
        clean = _clean_passes(self.ctx.db)
        self._pages_wait = False
        listed: set[tuple[str, str]] = set()  # the pass's pages of a named session, as session and key
        local_only: set[str] = set()  # the keys of the pass's pages that are the director's local-only notice (J148)
        for page in p.pages:
            try:
                if page.kind == "stall":  # J92: never an item
                    continue
                if local_only_page(page):  # J148: nor is the director's notice of a goal draft it could not verify
                    local_only.add(page.key)
                    if page.key not in self._local_only:
                        log_event("page.local_only", item=page.item_id)
                    continue
                if page.question_id or page.discussion_id or _steward_question_page(page) is not None:
                    continue
                stored = get_item(self.ctx.db, page.item_id)
                steward = steward_of(page)
                session = (snap.sessions.get(page.owner) if steward is None
                           else _steward_session(steward, snap.sessions))
                kept = None if stored is None else page_form(stored)
                named = session.id if session is not None else recorded_session(page)
                if named is not None:
                    listed.add((named, page.key))
                held = named is not None and _folded(self.ctx.db, page, named)
                folded = held and not _asked_anew(self.ctx.db, page, named, p, clean)
                joined = _left_closed(self.ctx.db, page, named, p) if folded else None
                # Settled before it is shown (J91): a question that the scanner pages anew, of a session whose own
                # record the gateway reads, is neither folded nor made an item until a reading newer than this
                # gateway's first sight of the page says whether it is a call's box; the pass is read again meanwhile.
                if page.kind == "question" and stored is None and not held and session is not None:
                    key = "scan:" + page.item_id
                    if self._awaits_reading(key, self._waiting_since.get(key, snap.now), session, snap.now):
                        self._pages_wait = True
                        continue
                    if self._pending(session.id) is not None:
                        self._boxes_paged.setdefault(session.id, set()).add(page.key)
                        continue  # the call's box as the scanner read it: the call's item, or its card, is the row
                if held or (named is not None and form_of(page, session, kept) == "prose"):
                    if self._takes_page(page, named, snap) or self._calls_page(named, page.key):
                        if stored is not None and (stored["reason"] or {}).get("code") != "superseded":
                            self._close(stored, "resolved_elsewhere", "superseded", snap.now, None)
                        continue
                    self._fold_prose(page, named, session, stored, snap, folded=folded, anew=held and not folded,
                                     joined=joined, clean=clean)
                    continue
                item = shape_page(page, session=session, positron_hosts=self.ctx.cfg.positron_hosts,
                                  first_seen=snap.now if stored is None else parse_ts(stored["since"]), form=kept,
                                  bound=session is not None and self._bound(session.id))
                self._store(merge(stored, item), stored, snap.now)
            except Exception as error:
                log_event("shape.failed", item=page.item_id, error=type(error).__name__.lower())
        self._pages_listed(listed)
        self._local_only = local_only  # said in the log once for each run of passes that page it
        paged = {"scan:" + page.item_id for page in p.pages}
        for key in [key for key in self._waiting_since if key.startswith("scan:") and key not in paged]:
            del self._waiting_since[key]  # a page that was never shown, and that the pass lists no more (J91)
        try:
            with txn(self.ctx.db):
                meta_set(self.ctx.db, CLEAN_PASSES, json.dumps(_noted_clean(clean, p), separators=(",", ":")))
        except sqlite3.Error as error:
            log_event("shape.failed", item=CLEAN_PASSES, error=type(error).__name__.lower())

    def _observe_steward_lines(self, snap: Snapshot) -> None:
        """The decision-89 signal's reading of the tick's snapshot (`stewardlines.observe`, C8.11), once a tick, after
        the pages are registered, over `_lines_passed`, the lines it met and made no row for. It has no log line of
        its own: a failure is logged as `shape.failed`, as a shaping's is, and the tick goes on."""
        try:
            stewardlines.observe(self.ctx.db, snap, self._lines_passed)
        except Exception as error:
            log_event("shape.failed", item="steward_lines", error=type(error).__name__.lower())

    def _fold_prose(self, page: Page, session_id: str, session: Session | None, stored: dict | None,
                    snap: Snapshot, *, folded: bool, anew: bool = False, joined: float | None = None,
                    clean: dict[str, float]) -> None:
        """A prose question of the session `session_id` folded into its chat, `chat:<session_id>` (§4.3 row 10, CC-9):
        the agent's message of the page (`pages.prose_message`), stored once for each page key, so that a pass that
        pages the question again, and a restart, add nothing, and with it the chat, John's turn, its newest agent
        message the question, back in the stream when it was done for now or answered in the pane (§7.3), keeping the
        page's location, kind and key for withdrawal's rule 3 and for `_folded`; in one transaction. The chat is the
        stored one, as the catalog's row of its session now has it (`executors.conductor.following`), or else one made
        now (`executors.conductor.empty`): while the catalog lists the session (`session`), by the maker that a call's
        chat has too (`executors.conductor.made_chat`), so that a steward's own session's chat is its steward's, with
        the tick's files of that steward for its topic; else with no text path, the pane's (`shape_session_chat`),
        which the first tick that finds the session listed gives the direct route (`_follow_chats`). The message is at
        the page's first read: the `since` of a `page:` item stored for it before then, `stored`, while that item is
        still in its run, else the snapshot's time; a stored page that has left the stream, its question gone or
        marked read, gives no time, since a clean pass noted after it would make of the asking a second one at the
        next pass (`_asked_anew`). The stored page then closes `superseded`, once. A page that the chat holds already,
        `folded`, adds nothing; one whose key the chat holds from an earlier asking, the question having left the pane
        since (`anew`, `_asked_anew`), is a message of its own, at the snapshot's time whatever page was once stored
        for its key, under the key's next source key (`_asking_key`), so that each asking keeps its own time. And a
        folded one that left its chat closed when it joined it, at `joined` (`_left_closed`), is folded again as it
        was then, its message stored already.

        A page whose session only the scanner's record names waits, unfolded, while its host has never been listed in
        this process, the snapshot lacking the host or holding no listing of it, for at most HOST_WAIT_S from the
        engine's first tick: the remotes' first listing comes after the first tick, and a question folded before it
        would be withheld as a Positron item's and take no text. The pass is read again at each tick meanwhile
        (`_pages_wait`), and past the bound the page is folded as it stands.

        Two cases add no message (Task 6's review). A page paged while a send of the gateway's to the session is
        `sending` or `sent` (`withdrawal.send_in_flight`) waits for a later pass: it is most likely the reply that the
        send awaits, which the direct route stores itself. And a page of the reply that the direct route has just
        matched, not yet paged and still in its window (`_asks_again`, `clean` the clean passes before this one), is
        that reply: the chat takes only its location, kind and key, so that rule 3 holds while it is unanswered, and
        comes back when it was parked, since its session asks John something. Any other page whose ask repeats an
        older one, a session's "Shall I proceed?" after each step, is a new question (N1 of Task 6's re-reviews)."""
        chat_id = f"chat:{session_id}"
        now = snap.now
        waiting = stored is not None and stored["stream"] is not None and not anew  # the page's own wait goes on
        _, message = prose_message(page, chat_id, joined or (parse_ts(stored["since"]) if waiting else now))
        db = self.ctx.db
        if not folded or joined is not None:
            if send_in_flight(db, session_id):
                return
            location = sanitize(page.where)
            if session is None and self._host_unlisted(host_of(location), snap):
                self._pages_wait = True
                return
            files = _steward_files(session, snap.stewards)
            with txn(db):
                chat = before = get_item(db, chat_id)
                if chat is None and session is not None:
                    chat = empty(made_chat(session, files, now, binding=None,
                                           positron_hosts=self.ctx.cfg.positron_hosts), now)
                elif chat is None:  # the scanner's record names the session, and the location its title
                    made = shape_session_chat(session_id, None, host=host_of(location), route="pane", binding=None,
                                              positron_hosts=self.ctx.cfg.positron_hosts)
                    made["asker"]["title"] = location.partition("/")[2] or None
                    chat = empty(made, now)
                else:
                    chat = following(chat, session, files, positron_hosts=self.ctx.cfg.positron_hosts)
                # Either way the chat comes into the stream only where it is then current (`Currency._folding`):
                # a page that asks nothing which needs John's own words joins its chat and shows no row (J93).
                if _asks_again(chat, newest_message(db, chat_id, "agent"), message["text"], clean.get(location)):
                    self._store(self._folding(_asking_at(chat, location, page.key), before, snap), before, now)
                else:
                    key = _asking_key(db, page.key)
                    handover = copycaps.of(db).handover
                    # A tap from a discussion's chat is typed under its discussion's newest question while the
                    # copy has no marker (C8.3, C8.4): the page's ask stands there with no chips to invite one.
                    chips = handover or chat["source"] != "discussion"
                    folded = self._folding(_with_prose(chat, message, location, page.key, chips=chips), before,
                                           snap, message["text"], key)
                    folded = _as_shaped(folded, before, handover)
                    written = self._store(folded, before, now)
                    if joined is None:
                        put_message(db, message, now, key, written["positron"])
        if stored is not None and (stored["reason"] or {}).get("code") != "superseded":
            self._close(stored, "resolved_elsewhere", "superseded", now, None)

    def _host_unlisted(self, host: str, snap: Snapshot) -> bool:
        """Whether `host` has never been listed in this process, the snapshot's catalog lacking it or holding no
        listing of it, while the engine is no more than HOST_WAIT_S from its first tick: a prose question whose
        session only the scanner's record names waits out that first listing (`_fold_prose`)."""
        state = snap.hosts.get(host)
        return (state is None or state.listed_at is None) and snap.now - self._began_at < HOST_WAIT_S

    # Chats (§7.1, §7.3, §7.5).

    async def _register_chats(self, snap: Snapshot) -> None:
        """One chat for each session with a discussion in `new`, `opening` or `active`, from all of its discussions. A
        discussion counts while its newest turn, or its creation, is within 30 days: the director never moves one out
        of `active`, and the store prunes what is older (the coordinator's ruling on Task 14). While the approved
        copy carries the marker `handover` (C8.9), it counts by the newest of its rows that make a message too
        (`_row_within`), so that a later message under a surface older than that, with no turn since, still has a
        chat to join (C8.3, "The message")."""
        discussions, turns = snap.discussions
        handover = copycaps.of(self.ctx.db).handover
        cutoff = snap.now - RETENTION_S
        newest: dict[str, float] = {}
        by_discussion: dict[str, list[Turn]] = {}
        for turn in turns:
            newest[turn.discussion] = max(turn.created, newest.get(turn.discussion, turn.created))
            by_discussion.setdefault(turn.discussion, []).append(turn)
        sessions: dict[str, list[Discussion]] = {}
        for discussion in discussions:
            session_id = discussion.identity.get("session")
            if isinstance(session_id, str) and (
                    max(discussion.created, newest.get(discussion.id, 0.0)) >= cutoff
                    or handover and _row_within(discussion, by_discussion.get(discussion.id, []), snap.now, cutoff)):
                sessions.setdefault(session_id, []).append(discussion)
        for gone in self._chats.keys() - sessions.keys():
            del self._chats[gone]
        for gone in self._absent.keys() - sessions.keys():
            del self._absent[gone]
        for session_id, group in sessions.items():
            if not any(discussion.state in ACTIVE for discussion in group):
                continue
            try:
                theirs = [turn for discussion in group for turn in by_discussion.get(discussion.id, ())]
                await self._register_chat(session_id, group, theirs, snap)
            except Exception as error:  # a row the reader passed with a NULL text, or an id outside C0.5
                log_event("shape.failed", item=f"chat:{session_id}", error=type(error).__name__.lower())

    async def _register_chat(self, session_id: str, discussions: list[Discussion], turns: list[Turn],
                             snap: Snapshot) -> None:
        """The chat of one session and its messages, each message stored under its one source key. The shaper sanitizes
        every text of the chat, about 0.12 s a megabyte, so it runs in a thread, and only when something it reads has
        moved since it last ran: a discussion, a turn, the session's row (but for its activity times, which move with
        every keystroke and which no chat shows), the hosts that the session is absent from (`_absent_from`), or the
        clock while a turn of John's is `received`, whose delivery line counts its age (C11.4) or says that its session
        stopped (§7.6). A turn held before its send offers Send again by its row alone, so a message of John's that
        a Send again names, accepted and neither undone nor dropped (`executors.conductor.sent_again`), is stored
        offering none, however often it is shaped (C3.4). A message of John's that the director holds before its
        send, `held_unsent`, is noted for the log where its turn was handed over with what the chat showed, once for
        a message however often it is shaped (`executors.discussion.note_held`; C8.4). The chat is shaped with the
        approved copy's marker `handover` (C8.9), which shows the discussions' later messages and the messages shown
        after a hold (C8.3), and again when the marker is gained or lost; a row gained and a receipt that moved stand
        on the discussions themselves, and a message that the store took under the marker stays when it is lost.
        The shaper's newest agent message is the newest of the discussions' own, and while the copy carries the marker
        the chat is stored reading from the newest that it holds of any source, a prose question's or a reply of the
        direct route among them (`_reading_newest`); without the marker it is stored as shaped, as before the handover,
        since a reply is then typed under the discussion's newest question whatever the chat ends with (C8.3, "Without
        the marker"). The shaper's turn is the agent's while a turn of John's in a discussion is unfinished, and the
        chat is stored as the agent's turn too while a send of the direct route's to it waits for its reply
        (`executors.conductor._turn_of`), as that send's own settle left it: a reply of John's that goes by the direct
        route in a chat that a discussion binds is no turn of the shaper's (C3.4). A chat that takes an agent's message
        the store did not hold is noted for withdrawal's rule 5 (`_new_agent_messages`), but for a row's message, under
        a source key `later:` or `shown:`, only where one of them is, once the shaping's messages are stored, the chat's
        newest agent message of any source as the store holds it (`store.newest_message`): a row that joins the chat
        before a message it already holds, as one made long before the copy carried the marker may, or one older than a
        prose question's page that John has since read, takes the place its time gives it and brings nothing back (C8.3,
        "When the chat is shaped again"). And a chat that had left as `moved_on` is noted so too when a message of
        John's in it is stored held in this tick, his turn ended with no reply to come (C1.8's rule 10). A message
        of his that parked its chat, stored in this tick held unsent or held with its landing in doubt, brings the
        chat back itself (`executors.discussion.back_undelivered`; C3.4, CC-180); a turn that the director still has
        for a stopped session does not, since its chat would leave again by its turn in this same tick."""
        session = snap.sessions.get(session_id)
        unproven = not self.ctx.cfg.remote_delivery_proven
        absent = self._absent_from(session_id, snap)
        handover = copycaps.of(self.ctx.db).handover
        read = (discussions, turns, None if session is None else dataclasses.replace(
            session, last_activity_at=None, viewer_activity=()), unproven, absent, handover)
        if self._chats.get(session_id) == read and not any(turn.state == "received" for turn in turns):
            return
        head = head_seq(self.ctx.db)  # a message first stored from here on is new
        item, messages = await asyncio.to_thread(
            shape_discussion_chat, session_id, discussions, turns, session=session,
            positron_hosts=self.ctx.cfg.positron_hosts, tz=self.ctx.cfg.tz, now=snap.now, remote_unproven=unproven,
            absent_from=absent, handover=handover)
        stored = get_item(self.ctx.db, item["id"])
        if handover:  # C8.3: without the marker a chat reads from its discussions' own newest, as before the handover
            item = _reading_newest(self.ctx.db, item, messages)
        if _turn_of(self.ctx.db, item["id"]) == "agent":  # a send of the direct route's waits for its reply (C3.4)
            item = {**item, "chat": {**item["chat"], "turn": "agent"}}
        item = _fold_kept(self.ctx.db, stored, item, messages, handover=handover)
        merged = merge(stored, item)
        if stored is None:  # a chat that is not current is never shown in the stream (C1.8, "Currency")
            merged = self._entering(merged, snap, *_newest_said(item, messages))
        written = self._store(merged, stored, snap.now)
        rows = set()  # the rows' messages that the store did not hold
        owed = False  # a chat's return that could not be written: the shaping is made again at the next tick
        for source_key, message in messages:
            try:
                if (message["delivery"] or {}).get("resend") and sent_again(self.ctx.db, item["id"],
                                                                            message["message_id"]):
                    message = {**message, "delivery": {**message["delivery"], "resend": False}}
                with txn(self.ctx.db):
                    kept = put_message(self.ctx.db, message, snap.now, source_key, written["positron"])
                    if (kept["from"] == "john" and kept["seq"] > head
                            and str((kept["delivery"] or {}).get("state")).startswith("held_")):
                        # A turn that parked its chat and that the director holds unsent, or cannot say that it
                        # sent, brings the chat back, once, for its line to be seen (C3.4, CC-180). Only a turn
                        # held: one that waits on a stopped session is the director's still, and its chat leaves
                        # by its turn (C1.8). In the message's own transaction (CC-180): a tick that cannot bring
                        # the chat back has not stored the delivery either, and the next one does both
                        try:
                            back_undelivered(self.ctx, written["id"], writer_of(kept), kept["message_id"],
                                             kept["delivery"], snap.now)
                        except Exception:
                            owed = True
                            raise
            except Exception as error:  # one message the store refuses is not the chat's others
                log_event("message.failed", item=written["id"], error=type(error).__name__.lower())
                continue
            if kept["from"] == "john" and (kept["delivery"] or {}).get("state") == "held_unsent":
                note_held(self.ctx.db, written["id"], kept)  # logged once, by the write's own row (C8.4)
            if (kept["from"] == "john" and kept["seq"] > head and _left_as_moved_on(stored)
                    and str((kept["delivery"] or {}).get("state")).startswith("held_")):
                # His turn ended held in this tick, with no reply to come: the chat that left while its session
                # worked on it is noted, for rule 5 to bring back where it is current, so that the hold's line is
                # seen on the page (C1.8's rule 10)
                self._new_agent_messages.add(written["id"])
            if kept["from"] == "agent" and kept["rev"] == 1 and kept["seq"] > head:
                if source_key.startswith(_ROW_KEYS):
                    rows.add(source_key)
                else:
                    self._new_agent_messages.add(written["id"])
        if rows and (newest := newest_message(self.ctx.db, written["id"], "agent")) is not None and newest[0] in rows:
            self._new_agent_messages.add(written["id"])
        if owed:
            self._chats.pop(session_id, None)
        else:
            self._chats[session_id] = read

    def _absent_from(self, session_id: str, snap: Snapshot) -> frozenset[str]:
        """The hosts whose last listing was got and whose last two clean listings, or more in a row, lacked the session
        (§7.6; the coordinator's ruling on Task 25c): a session that one listing lacks may be newer than it, or have a
        row in it that did not parse, so one alone stops nothing. Each clean listing counts once, by the time it was
        got, however many ticks read it; a listing that was not got neither counts nor breaks the run; and a listing
        that names the session starts it over. None at all while the catalog lists the session."""
        if session_id in snap.sessions:
            self._absent.pop(session_id, None)
            return frozenset()
        counts = self._absent.setdefault(session_id, {})
        for host, state in snap.hosts.items():
            if state.reachable and state.listed_at is not None:
                at, run = counts.get(host, (None, 0))
                if at != state.listed_at:
                    counts[host] = (state.listed_at, run + 1)
        return frozenset(host for host, (_, run) in counts.items()
                         if run >= 2 and (state := snap.hosts.get(host)) is not None and state.reachable)

    # Missed menus (§4.3 row 19).

    async def _register_missed_menus(self, snap: Snapshot) -> None:
        """A `menu:` item for each session that `missed_menus` finds, among the sessions of hosts whose listing is
        current: a remote that is down keeps its last listing, in which a session would sit in its menu for good. When
        each session entered its menu is kept here, from the first snapshot that showed it there to the first that
        does not, and with it the last tick at which an open item asked the session's question, since the three
        minutes count from the later of the two (§4.3 row 19). A session holds its place only by an open item that
        asks its question (`withdrawal.asks`), an open `menu:` item among them, since it is shaped once; a notice of
        the session's asks nothing, so a stale steward's notice, shaped with its conductor session, never holds back
        that session's menu (the coordinator's ruling on Task 25c). Nor does an item that cannot be read, which is
        logged as `shape.failed` and passed over (`withdrawal.asked_sessions`), so that it stops no menu's
        registration and no tick (the review of Task 30c)."""
        listed = {session_id: session for session_id, session in snap.sessions.items()
                  if (host := snap.hosts.get(session.host)) is not None and host.reachable}
        for session_id in [session_id for session_id in self._first_menu_at
                           if session_id not in listed or listed[session_id].substate != _MENU_SUBSTATE]:
            del self._first_menu_at[session_id]
            self._asked_until.pop(session_id, None)
        for session_id, session in listed.items():
            if session.substate == _MENU_SUBSTATE:
                self._first_menu_at.setdefault(session_id, snap.now)
        asked = asked_sessions(open_items(self.ctx.db), "shape.failed")
        for session_id in asked & self._first_menu_at.keys():
            self._asked_until[session_id] = snap.now
        for session, minutes in missed_menus(listed, asked, self._first_menu_at, snap.now,
                                             asked_until=self._asked_until):
            try:
                await self._register_menu(session, minutes, snap)
            except Exception as error:
                log_event("shape.failed", item=f"menu:{session.id}", error=type(error).__name__.lower())

    async def _register_menu(self, session: Session, minutes: int, snap: Snapshot) -> None:
        """The missed menu of `session`, shaped once, with the minutes first counted and the pane as it then stood: an
        ask that counted on would change the item's digest every minute (Task 23). A menu missed again after its item
        closed is a new wait, back in the stream from now (C1.1); an item in any other state stays as it is. The pane is
        captured only for an item that would be written, and the item is read again once the capture is back, since a
        write may have landed meanwhile (Task 25's review)."""
        item_id = f"menu:{session.id}"
        if not _menu_due(get_item(self.ctx.db, item_id)):
            return
        pane_text = await self.sources.pane(session)
        stored = get_item(self.ctx.db, item_id)
        if not _menu_due(stored):
            return
        item = shape_missed_menu(session, minutes=minutes, pane_text=pane_text,
                                 positron_hosts=self.ctx.cfg.positron_hosts, first_seen=snap.now)
        merged = merge(stored, item)
        if stored is not None:  # a new wait, with its escapes as shaped
            merged = {**reopen(merged), "since": item["since"], "escapes": copy.deepcopy(item["escapes"])}
        self._store(merged, stored, snap.now)


def _left_as_moved_on(stored: dict | None) -> bool:
    """Whether the stored chat is out of the stream because its session had moved on (C1.8's rule 10)."""
    return (stored is not None and stored["state"] == "resolved_elsewhere"
            and (stored["reason"] or {}).get("code") == "moved_on")


def _newest_said(chat: dict, messages: list[tuple[str, dict]]) -> tuple[str | None, str | None]:
    """The text and the source key of the newest agent message of `chat` among `messages`, a chat's shaping, before
    the store holds them: the last of the agent's at the chat's `last_agent_at`, as the shaper takes its newest;
    (None, None) where the chat reads from a message that is not among them (`_reading_newest`), which the store
    holds already."""
    at = chat["chat"]["last_agent_at"]
    found = [(made["text"], key) for key, made in messages if made["from"] == "agent" and made["at"] == at]
    return found[-1] if found else (None, None)


def _reading_newest(db: sqlite3.Connection, chat: dict, messages: list[tuple[str, dict]]) -> dict:
    """`chat`, a discussion's chat as its shaper made it with `messages`, reading from the chat's newest agent
    message of any source, as it is stored while the approved copy carries the marker `handover` and only then
    (C8.3, "When the chat is shaped again" and "Without the marker"; C1.1, C1.2). The shaper reads the discussion store
    alone, so its newest is the newest of the openings, the replies and the rows' messages; the chat may also hold a
    prose question's message, a reply of the direct route, or a message that the shaper no longer makes, a reply
    past its 30 days among them. Where the newest agent message that the store holds (`store.newest_message`) is
    none of `messages` and stands after each of them, the chat is returned as a copy with its `since`, its ask, its
    chips, its risk and `chat.last_agent_at` that message's, as its executor read them when it stored it
    (`executors.conductor._with_reply`), so that shaping the chat again writes an older question's over none of
    them; everything else stays the shaper's, the route, the binding and the turn among it. Else `chat` as it is.
    The place is the store's own, `at` and then `seq`: of two at one time the stored message stands after a shaped
    one that the store holds already, which it took earlier, and before one that it has yet to take."""
    found = newest_message(db, chat["id"], "agent")
    if found is None:
        return chat
    source_key, message = found
    shaped = [key for key, made in messages if made["from"] == "agent"]
    last = chat["chat"]["last_agent_at"]
    if source_key in shaped or message["at"] < last:
        return chat
    if message["at"] == last:
        newest = [key for key, made in messages if made["from"] == "agent" and made["at"] == last][-1]
        if not holds_message(db, newest):
            return chat
    return _with_reply(chat, message, chat["chat"]["turn"], bring_back=False)


def _as_shaped(folded: dict, before: dict | None, handover: bool) -> dict:
    """`folded`, a chat with a prose question's page folded into it (`_with_prose`), reading as its discussions'
    shaper will have it at the next shaping, where it stays out of the stream: a chat that discussions fill
    (`source` `discussion`), under a copy that carries no marker `handover`, stored out of the stream as `before`
    and still out of it, keeps the `since`, the ask, the risk, `chat.last_agent_at` and the chips that `before`
    has, as a copy. Without the marker such a chat reads those from its discussions' own newest message at each
    shaping (C8.3, "Without the marker"; `Engine._register_chat`), so the page's would stand only until the next
    change of its session's row, and each page of a session at work made two events of a chat that John had
    dismissed, the second undoing the first (the coordinator's ruling of 2026-12-04). The fold itself is the
    page's all the same: its place, its kind and its key in `native`.

    Any other chat is returned as it is: one that the fold brings into the stream, or that is in it, shows its
    page's ask as before; under the marker the shaper reads from the chat's newest message of any source
    (`_reading_newest`), which is the page; and a chat that no discussion fills has no shaper to disagree."""
    if (handover or before is None or before["stream"] is not None or folded["stream"] is not None
            or before["source"] != "discussion"):
        return folded
    out = copy.deepcopy(folded)
    out.update(since=before["since"], ask=before["ask"], risk=copy.deepcopy(before["risk"]))
    out["chat"].update(last_agent_at=before["chat"]["last_agent_at"],
                       quick_replies=copy.deepcopy(before["chat"]["quick_replies"]))
    return out


def _fold_kept(db: sqlite3.Connection, stored: dict | None, chat: dict, messages: list[tuple[str, dict]], *,
               handover: bool = False) -> dict:
    """`chat`, a discussion's chat as it is shaped again with `messages`, keeping the fold of the prose question
    that the scanner paged and the engine folded into the stored chat, `stored` (`_with_prose`, `_asking_at`): the
    page's location, the kind `question` and the page's key in `native`, as a copy. The shaper reads the discussion
    store alone and knows no page, so a chat stored as it shaped it lost the fold at the next change of a row, a
    turn or the session's listing; rule 11 then read a page's yes or no as a discussion's turn, which asks nothing,
    and the question left the Inbox while its page still stood, and rule 3 could no longer tell when it left the
    pane (C1.8; the coordinator's ruling of 2026-12-04).

    The fold is kept for as long as the page's message is the chat's newest: the store's newest agent message is
    one stored for the page's key (`prose:<key>`, or `prose:<key>:<n>` for a later asking), or is the direct
    route's reply that the page was matched to (`_asks_again`), which is the newest still, since any reply after it
    cleared the kind when it was stored (`executors.conductor._with_reply`). It is let go, `chat` returned as it
    is, when anything stands after that message: an agent's message or one of John's among `messages`, the
    shaping's own, or a message of John's that the store holds, his reply by either route; and when the page was
    withdrawn, the stored chat closed `Answered at the terminal` by rule 3. So `_with_reply` goes on clearing the
    kind for a reply, and a shaping with no reply and no newer message clears nothing.

    **And with the fold, the reading** (the coordinator's ruling of 2026-12-04 on J132), under a copy that
    carries no marker `handover`: while the fold is kept the chat also keeps what the store holds of what it reads
    from its newest agent message, its `since`, its ask, its risk and `chat.last_agent_at`, as copies. The
    shaper reads those from its discussions' own newest message at each shaping (C8.3, "Without the marker"), so
    a listed chat showed its page's ask until its session's row next changed, then its discussion's older one,
    and the next page's after that: one row, three readings, by no act of his or of the session's. Now the row
    has one reading, which only a newer message changes. **But no chips under a page's ask:** a tap from such a
    chat is still typed under its discussion's newest question (C8.4), so where the stored reading is the
    page's, its time the newest message's, the chat has no chips at all; `_fold_prose` stores none either. A
    chat that the fold left out of the stream holds its discussion's own reading (`_as_shaped`), and keeps that
    whole, its chips with it: they stand under the question that a tap of them answers. Under the marker the
    chat reads from its newest message of any source already (`_reading_newest`), and only the fold is kept."""
    native = None if stored is None else stored["native"]
    if native is None or native.get("kind") != "question" or chat["native"].get("kind") is not None:
        return chat
    if (stored["reason"] or {}).get("code") == "answered_in_pane":
        return chat
    newest = newest_message(db, chat["id"], "agent")
    key = native.get("dedupe_key")
    if newest is None or not key:
        return chat
    source_key, message = newest
    if not (source_key == f"prose:{key}" or source_key.startswith((f"prose:{key}:", REPLY_KEY))):
        return chat
    johns = his_newest(db, chat["id"])  # one that he took back is no message of his (CC-181)
    if johns is not None and johns["at"] > message["at"]:
        return chat
    if any(made["at"] > message["at"] for _, made in messages):
        return chat
    out = copy.deepcopy(chat)
    out["native"].update(location=native.get("location"), kind="question", dedupe_key=key)
    if not handover:
        paged = stored["chat"]["last_agent_at"] == message["at"]  # the stored reading is the page's own
        out.update(since=stored["since"], ask=stored["ask"], risk=copy.deepcopy(stored["risk"]))
        out["chat"].update(last_agent_at=stored["chat"]["last_agent_at"],
                           quick_replies=[] if paged else copy.deepcopy(stored["chat"]["quick_replies"]))
    return out


def _row_within(discussion: Discussion, turns: list[Turn], now: float, cutoff: float) -> bool:
    """Whether the newest of `discussion`'s rows that make a message of its chat (`shape.chats.row_messages`, over
    `turns`, the discussion's own) was made at `cutoff` or since: the term that a discussion counts toward its
    session's chat by while the approved copy carries the marker `handover` (C8.3, "The message"). A discussion
    whose rows cannot be read so counts by none of them, logged as `shape.failed` under its session's chat, and the
    tick goes on, as for any unit whose shaping raises."""
    try:
        made = row_messages(discussion, turns, now)
    except Exception as error:  # a row the reader passed with a value outside its form
        log_event("shape.failed", item=f"chat:{discussion.identity.get('session')}", error=type(error).__name__.lower())
        return False
    return bool(made) and made[-1].created >= cutoff


def _folded(db: sqlite3.Connection, page: Page, session_id: str) -> bool:
    """Whether the chat of the session `session_id` holds the prose question that `page` pages: its message, stored
    under `prose:<the page's key>` (`pages.prose_message`), or the key kept in its `native.dedupe_key`, where the page
    asked again what the direct route's reply just matched asks (`_asks_again`) and no message was stored for it."""
    if holds_message(db, f"prose:{page.key}"):
        return True
    chat = get_item(db, f"chat:{session_id}")
    return chat is not None and chat["native"].get("dedupe_key") == page.key


def _askings(db: sqlite3.Connection, key: str) -> list[float]:
    """When each asking of the prose question whose page key is `key` was stored, oldest first: its message under
    `prose:<key>`, and one under `prose:<key>:<n>` for each time the same key was asked anew (`_asking_key`)."""
    rows = db.execute("SELECT at FROM messages WHERE source_key = ? OR (source_key >= ? AND source_key < ?) "
                      "ORDER BY at", (f"prose:{key}", f"prose:{key}:", f"prose:{key};"))
    return [parse_ts(row["at"]) for row in rows]


def _asking_key(db: sqlite3.Connection, key: str) -> str:
    """The source key of the next asking of the page key `key`: `prose:<key>` for the first (`pages.prose_message`),
    then `prose:<key>:<n>`, `n` the askings stored before it."""
    asked = len(_askings(db, key))
    return f"prose:{key}" if asked == 0 else f"prose:{key}:{asked}"


def _asked_anew(db: sqlite3.Connection, page: Page, session_id: str, p: PassResult, clean: dict[str, float]) -> bool:
    """Whether `page`, whose key the chat of the session `session_id` holds already (`_folded`), is a new asking of
    its question (CC-9): the page's key is its session and its text, so a session that asks the same words again,
    "Shall I proceed?" after each step, pages the same key. It is a new asking once the question has left the pane
    and come back, which either of these shows:
    - the chat closed `Answered at the terminal`, which says that its question left, the pass `p` that pages the key
      began after that close, so that a pass read again, or one begun before the close, reopens nothing, and no asking
      of the key was stored since: one that joined the chat and left it closed (`_left_closed`) is the same asking at
      every later pass, of which that close, which speaks of the question before it, says nothing (CC-254);
    - a pass begun after the key's newest asking read the page's location cleanly and found no question there (`clean`,
      the clean passes before `p`, `_clean_passes`).
    The newest asking is the newest message stored for the key (`_askings`), else, for a key that the chat holds
    only in `native.dedupe_key`, the reply of the direct route that the page first matched (`_asks_again`), the
    chat's newest agent message. A chat put down with Done for now whose question never left stays put: each new
    asking is stored at its own time, after which neither holds until the question leaves again."""
    chat = get_item(db, f"chat:{session_id}")
    if chat is None or chat["chat"] is None:
        return False
    closed_at, askings = _answered_at(chat), _askings(db, page.key)
    if closed_at is not None and p.started_at > closed_at and not (askings and askings[-1] > closed_at):
        return True
    newest = askings[-1] if askings else chat["chat"]["last_agent_at"] and parse_ts(chat["chat"]["last_agent_at"])
    clean_at = clean.get(sanitize(page.where))
    return clean_at is not None and newest is not None and clean_at > newest


def _answered_at(chat: dict) -> float | None:
    """When `chat` closed `Answered at the terminal`; None for one that stands otherwise."""
    reason = chat["reason"] or {}
    closed = (chat["state"], reason.get("code")) == ("resolved_elsewhere", "answered_in_pane")
    return parse_ts(reason["at"]) if closed else None


def _left_closed(db: sqlite3.Connection, page: Page, session_id: str, p: PassResult) -> float | None:
    """When `page` joined the chat of the session `session_id`, where it did so after that closed `Answered at the
    terminal`, left it closed (`Currency._folding`), and is its newest question still; None for any other page. Each
    pass `p` begun after that has the chat judged again, with no second message (CC-254): a page that came a moment
    after another question of the session was answered is taken for that one's own box, and a later pass that still
    pages it shows that it is not. The same pass read again shows nothing."""
    chat = get_item(db, f"chat:{session_id}")
    closed_at = None if chat is None or chat["chat"] is None else _answered_at(chat)
    if closed_at is None or not folded_question(chat) or chat["native"].get("dedupe_key") != page.key:
        return None
    joined = max(_askings(db, page.key), default=closed_at)
    return joined if closed_at < joined < p.started_at else None


def _asks_again(chat: dict, newest: tuple[str, dict] | None, text: str, clean_at: float | None, *,
                key: str = REPLY_KEY) -> bool:
    """Whether a prose question's page, `text` as the pane showed it, is the reply of the direct route that `chat` has
    just taken (Task 6's review: a reply that ends in a question, which the scanner then pages). Each of these holds:
    - the chat's newest agent message, `newest` (`store.newest_message`), is a reply to a send (`REPLY_KEY`), and no
      page has yet taken the chat's kind (the conductor executor's `_with_reply` clears it, `_asking_at` sets it);
      with `key` given, the message is the one stored under that source key instead, as the response that a
      declaration made the chat's message, which is read the same way (`Declared._takes_page`; C8.12);
    - the reply's window is open: no pass begun after the reply has read the page's location cleanly and found no
      question there, `clean_at` being when the newest such pass began (`_clean_passes`), None for none. Such a pass
      shows that the reply's question left the pane, answered there, so that a page after it is a new question;
    - the page is a part of the reply: its letters and digits stand among the reply's (`_letters`), since the pane
      wraps the message and renders its markdown, and the scanner pages the question's paragraph alone.
    So a session's new question that repeats an older ask, "Shall I proceed?" after each step, is a message of its
    own, whether that ask was paged and answered in the pane, or answered there before any pass paged it (N1 of Task
    6's re-reviews)."""
    if newest is None or chat["native"].get("kind") is not None:
        return False
    source_key, message = newest
    if not source_key.startswith(key) or (clean_at is not None and clean_at > parse_ts(message["at"])):
        return False
    letters = _letters(text)
    return bool(letters) and letters in _letters(message["text"] or "")


def _asking_at(chat: dict, location: str, key: str) -> dict:
    """`chat`, as a copy, whose newest agent message the scanner paged as a prose question at `location` under the
    page key `key` (`_asks_again`): the location, the kind `question` and the key in `native`, for withdrawal's rule 3
    and for `_folded`, and back in its run when it was done for now or answered in the pane (§7.3), since a reply to
    an op not John's own joins such a chat without bringing it back (`executors.conductor._with_reply`), and its
    session now asks John something (minor 1 of Task 6's second re-review); no message is stored, since the message
    is the one the chat holds already."""
    out = copy.deepcopy(chat)
    out["native"].update(location=location, kind="question", dedupe_key=key)
    return reopen(out) if out["state"] in _BROUGHT_BACK else out


def _clean_passes(db: sqlite3.Connection) -> dict[str, float]:
    """meta's `CLEAN_PASSES`: for each location, as an item's `native.location` holds it, sanitized, when the newest
    pass began that read it cleanly and found no question there (`_noted_clean`); empty when meta has none, or holds
    something else."""
    try:
        value = json.loads(meta_get(db, CLEAN_PASSES) or "{}")
    except ValueError:
        return {}
    if not isinstance(value, dict):
        return {}
    return {where: at for where, at in value.items() if isinstance(at, (int, float)) and not isinstance(at, bool)}


def _noted_clean(clean: dict[str, float], p: PassResult) -> dict[str, float]:
    """`clean` (`_clean_passes`) with the pass `p`: each location it monitored, read cleanly (`location_clean`) and with
    no question there, at `p.started_at`. Any other location keeps the time it had for the chats' 30 days
    (`RETENTION_S`), counted back from the pass, and then goes."""
    served = _as_served(p)
    out = {where: at for where, at in clean.items() if at >= p.started_at - RETENTION_S}
    for where in map(sanitize, p.session_ids):
        if location_clean(served, where) and where not in served.question_locations:
            out[where] = max(p.started_at, out.get(where, p.started_at))
    return out


def _with_prose(chat: dict, message: dict, location: str, key: str, *, chips: bool = True) -> dict:
    """`chat` with a prose question's `message` (`pages.prose_message`), its page's key `key`, as a copy (§4.3 row 10,
    CC-9): while no agent message of the chat is newer, John's turn; the question's location, its kind, `question`,
    and its page's key in `native`, which withdrawal's rule 3 and `_folded` read; and its `since`, its ask, its chips
    and its risk the message's, as a page of prose took them (`shape_page`), but no chips where `chips` says that
    none may stand under the ask (`_fold_prose`). Rule 3 thus holds only while the question
    is the chat's newest agent message (Task 6's review). And back in its run when it was done for now or answered in
    the pane (§7.3), no longer parked."""
    out = copy.deepcopy(chat)
    newest = out["chat"]["last_agent_at"]
    if newest is None or parse_ts(message["at"]) >= parse_ts(newest):
        ask, text = message["ask"], message["text"]
        out["native"].update(location=location, kind="question", dedupe_key=key)
        out["chat"]["turn"] = "john"
        out.update(since=message["at"], ask=ask,
                   risk=assess(ask=ask, options=[], command=None,
                               context=None if prose_parts(text)[0] is None else around_ask(text)))
        out["chat"].update(last_agent_at=message["at"], quick_replies=quick_replies(ask) if chips else [])
    if out["state"] in _BROUGHT_BACK:
        out = reopen(out)
    out["stream"] = stream_of(out)
    return out


def _menu_due(stored: dict | None) -> bool:
    """Whether a missed menu's item is to be written: there is none yet, or the one there closed and is detected
    again."""
    return stored is None or stored["state"] == _REDETECTED


def _awaits_policy(row: RouterRow, state: StateView | None) -> bool:
    """Whether `row` is a permission dialog that no pass has completed since it registered: the scanner's standing
    policy answers the dialogs it may in the pass that finds them, so John is asked only once a later pass has
    completed with the row still open (§4.3 rows 6 to 8)."""
    if not row.snapshot.get("command_permission"):
        return False
    result = None if state is None else state.pass_result
    return result is None or result.completed_at <= row.created


def _first_start_read(db: sqlite3.Connection) -> dict | None:
    """What the first start read of the router's rows (`_rows_read`), with its `cutoff` when it read none of them
    (`Engine._first_start`), or None while the first start lasts: until meta holds both `first_start_done` and that
    record, which the tick that ends the first start writes together. A store that holds the one without the other
    makes its first start again: one tick more takes no policy answer, and then records what it read."""
    if meta_get(db, FIRST_START) is None or (value := meta_get(db, FIRST_START_ROWS)) is None:
        return None
    return json.loads(value)


def _rows_read(rows: list[RouterRow]) -> dict:
    """The record of a read of the router's rows: the newest, in the read's own order of `created` and then id, or
    None when it read none; and the ids of the rows it read open (§12.11)."""
    return {"newest": max(((row.created, row.id) for row in rows), default=None),
            "open": [row.id for row in rows if row.status in OPEN_ROWS]}


def _read_closed(row: RouterRow, seen: dict) -> bool:
    """Whether the first start read `row` closed: a row no newer than the newest it read, in the read's order, was in
    its read, and closed there unless the record lists it open. A permission dialog that it read open, waiting for its
    pass, was answered after it, and a row newer than any it read is one it never read: the history takes both
    (§12.11). A first start that read none of the router's rows counts every row created by its end, its `cutoff`,
    as read closed; one that read the rows and found none counts none."""
    newest = seen["newest"]
    if newest is None:
        return seen.get("cutoff") is not None and row.created <= seen["cutoff"]
    return (row.created, row.id) <= tuple(newest) and row.id not in seen["open"]


def _asked_before(db: sqlite3.Connection, row: RouterRow) -> bool:
    """Whether a declared question stands for the session that `row` is bound to (C8.1's identity), asked at or
    before the row was created (`declared.asked_since`): a prose yes/no card from such a row is the router's own
    sight of that question (C8.12, "One wait, one row"). A row from before the question is another question's."""
    session_id = row.identity.get("session")
    since = asked_since(db, session_id) if isinstance(session_id, str) else None
    return since is not None and row.created >= since


def _steward_files(session: Session | None, stewards: dict[str, StewardFiles]) -> StewardFiles | None:
    """The files of the steward whose own conductor session `session` is, by the one evidence rule
    (`executors.conductor.conductor_name_of`), as the tick's snapshot read them; None for any other session, for a
    conductor that is no steward, and for a steward whose files the snapshot lacks."""
    name = conductor_name_of(session)
    return None if name is None else stewards.get(name)


def _steward_session(name: str, sessions: dict[str, Session]) -> Session | None:
    """The steward's own conductor session on hera: the one whose row names the steward as its conductor, by
    agent-deck's own word or, where agent-deck names none, by the row's title and directory together
    (`executors.conductor.conductor_name_of`; CC-135), the one not stopped where several are, by the one evidence
    helper that `conductor_of` and `conductor_session` read too (`executors.conductor.session_of_conductor`; the
    coordinator's ruling on Task 35c, in 40d)."""
    return session_of_conductor(sessions.values(), name)


def _steward_question_page(page: Page) -> tuple[str, QLine] | None:
    """(the steward, the line) for a page of a steward's question: a question paged from the steward's own conductor
    session, `local/conductor-<steward>`, whose text, its escape sequences stripped, is a Q line (§4.3 row 11; UX-7,
    SEC-5). A Q line in any other pane is that pane's question, and a page that the router or a discussion holds is
    theirs: None for each."""
    if page.kind != "question" or page.question_id or page.discussion_id:
        return None
    pane = _STEWARD_PANE.fullmatch(page.where)
    line = None if pane is None else parse_q_line(strip_ansi(page.detail))
    return None if line is None else (pane[1], line)


def _steward_pages(state: StateView | None) -> dict[tuple[str, str], tuple[Page, QLine]]:
    """The steward questions that the latest pass pages, by steward and q-id, each with its page and its line; for a
    q-id paged twice, the pass's last."""
    found = {}
    for page in () if state is None or state.pass_result is None else state.pass_result.pages:
        if (paged := _steward_question_page(page)) is not None:
            steward, line = paged
            found[(steward, line.q_id)] = (page, line)
    return found


def _shown_line(stored: dict | None, q_id: str) -> tuple[QLine | None, str | None]:
    """The line and the detail that a steward question's stored item shows, read back from it: its ask, its options and
    its still-open mark, and its context where that is the detail (Markdown). They stand while the line is in neither
    the pass nor the steward's last response: a steward ends each turn with the line of its most urgent question, so
    another question's line is in view only on the turn that opened it (steward/CLAUDE.md section 9), and an item that
    had its options would otherwise lose them. An item made from its row alone has no line to give back."""
    if stored is None:
        return None, None
    line = None
    if stored["options"]:
        line = QLine(q_id, stored["ask"], tuple((option["key"], option["label"]) for option in stored["options"]),
                     stored["marks"]["still_open"])
    return line, stored["context"] if stored["context_format"] == "markdown" else None
