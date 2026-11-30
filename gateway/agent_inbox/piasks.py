"""The items of the Pi sessions' pending `ask_user` calls (the contracts' C8.13; C1.8's rule 13): registration and
withdrawal of what `readers.pinative` reads of each session's own file, as a mixin of the engine's.

**What is registered.** The reader keeps, in the background, a reading of each listed Pi session, with the time of
its read; a tick takes them as they stand and never waits for a read. A session whose reading is `pending` has the
call's item (`shape.piask.shape_pi_ask`), in the blocking run, unless the box has a row already (below). A reading of
`none`, one of `unknown`, and no reading at all open nothing.

**One row, not two.** While a session is stopped inside `ask_user` it shows one box, so an open router card of that
session, a `qna:` item whose asker is the session, in the stream or with its answer on its way, is that same box as
the director's scanner read it. The card can be answered and the call's item cannot, so the card is the one row:
while one stands no item is made for the call, and one that stands already closes `superseded`. When the card has
gone and a read of the session's file that began after the gateway saw it gone still finds the call pending, the
call's item is made, or comes back; a reading older than that may be of the box that the card's own answer has since
closed, and brings nothing. The scanner's own page of the box, a question's `page:` item of the session, cannot be
answered either and says less, so it closes `superseded` while the call's item stands.

**What withdraws it** (rule 13). A reading that shows the item's call pending no more, `none`, or `pending` with
another call, closes it `Answered in the pane`: the call's result is in the file, an answer or a cancel, or the
session has gone on. A reading of `unknown`, and none, close nothing. An item that left so comes back when a later
read shows the same call pending again, which only a read that was wrong can be followed by (`_BACK_FROM`). A session that is gone takes its item by rule 9,
and gives it back while the call still stands (`Withdrawal._held_open`, which reads `held` here). Rules 10 to 12
never judge it: it is a `poll`, no chat and no notice.

What the mixin keeps between ticks is in memory and costs nothing to lose: for each session whose box had a card, when
the card was first seen gone.
"""
import copy

from agent_inbox.lifecycle import reopen
from agent_inbox.logrule import log_event
from agent_inbox.readers.pinative import Reading
from agent_inbox.shape.piask import native_id, shape_pi_ask
from agent_inbox.sources import Snapshot
from agent_inbox.store import get_item, open_items

# The closes that the call's item comes back from at registration, when a read shows its call pending: the card
# that took its place has gone, and a read that said `none` wrongly, as where the directory's newest file was for a
# moment another Pi process's while the box stood open, is followed by one that shows the same call pending again.
_BACK_FROM = ("superseded", "answered_in_pane")


def is_native(item: dict) -> bool:
    """Whether `item` is the item of a Pi session's `ask_user` call: a `page:` item that names its call, as no page
    of the scanner's does."""
    return item["id"].startswith("page:") and item["native"].get("tool_use_id") is not None


def _carded(items: list[dict]) -> set[str]:
    """The sessions that have an open router card among `items`, the open items."""
    return {item["asker"]["session_id"] for item in items if item["id"].startswith("qna:")}


def _merged(stored: dict | None, item: dict) -> dict:
    """`item` as it is stored over `stored` (`engine.merge`): what the call says, and the lifecycle's own kept."""
    from agent_inbox.engine import merge  # the engine's module, which mixes this one in
    return merge(stored, item)


class NativeAsks:
    """Registration and withdrawal of the Pi sessions' `ask_user` items, mixed into the engine as its private
    methods. They use the engine's context, its `_store` and its `_close`."""

    def _native_begin(self) -> None:
        self._native: dict[str, tuple[Reading, float]] = {}  # this tick's readings, by session id
        # By session id, while its box has had a router card: None while the card stands, then the time of the
        # tick that first saw it gone.
        self._card_gone_at: dict[str, float | None] = {}

    def _read_native(self) -> None:
        """Take the reader's readings as they stand, for this tick; none where the context has no reader, or where
        it fails."""
        reader = self.ctx.pinative
        try:
            self._native = {} if reader is None else reader.readings()
        except Exception as error:
            log_event("piasks.readings_failed", error=type(error).__name__.lower())
            self._native = {}

    def _pending(self, session_id: object) -> tuple[str, float] | None:
        """The id of the item of the call that this tick's reading shows pending for the session, and the time of
        that reading; None for any other reading and for none."""
        reading, at = self._native.get(session_id, (None, 0.0))
        if reading is None or reading.state != "pending":
            return None
        return native_id(session_id, reading.asked.call_id), at

    def _register_native(self, snap: Snapshot) -> None:
        """The item of each pending call of a session that the catalog lists, where its box has no card (the
        module's "One row, not two"), each session in a guard of its own; and the scanner's question pages of a
        session whose call's item stands, closed `superseded`. An item stored already takes what the call now says;
        one that closed `superseded`, or `Answered in the pane` on a read that this one contradicts, comes back, in
        the stream with its own escapes (`_BACK_FROM`); one closed for any other reason, or marked read, stays as
        it is."""
        self._read_native()
        items = open_items(self.ctx.db)
        carded = _carded(items)
        for session_id in carded:
            self._card_gone_at[session_id] = None
        for session_id in [session_id for session_id in self._card_gone_at if session_id not in carded]:
            if self._pending(session_id) is None:
                del self._card_gone_at[session_id]  # no call pending and no card: nothing left to tell apart
            elif self._card_gone_at[session_id] is None:
                self._card_gone_at[session_id] = snap.now
        standing = set()
        for session_id, (reading, at) in self._native.items():
            try:
                session = snap.sessions.get(session_id)
                if session is None or reading.state != "pending" or session_id in carded:
                    continue
                gone_at = self._card_gone_at.get(session_id)
                if gone_at is not None and at < gone_at:
                    continue  # read before the card was seen gone: it may be the box that the card's answer closed
                item = shape_pi_ask(session, reading.asked, positron_hosts=self.ctx.cfg.positron_hosts,
                                    first_seen=snap.now)
                stored = get_item(self.ctx.db, item["id"])
                if stored is not None and stored["stream"] is None:
                    if stored["state"] != "resolved_elsewhere" or stored["reason"]["code"] not in _BACK_FROM:
                        continue
                    back = reopen(_merged(stored, item))
                    self._store({**back, "escapes": copy.deepcopy(item["escapes"])}, stored, snap.now)
                else:
                    self._store(_merged(stored, item), stored, snap.now)
                standing.add(session_id)
            except Exception as error:
                log_event("shape.failed", item=f"pi-ask:{session_id}", error=type(error).__name__.lower())
        for item in items:
            try:
                if (item["id"].startswith("page:") and not is_native(item) and item["stream"] is not None
                        and item["state"] == "open" and item["native"].get("kind") == "question"
                        and item["asker"]["session_id"] in standing):
                    self._close(item, "resolved_elsewhere", "superseded", snap.now, None)
            except Exception as error:
                log_event("shape.failed", item=item["id"], error=type(error).__name__.lower())

    def _native_evidence(self, snap: Snapshot) -> list[dict]:
        """Rule 13: each call's item that is `open` in the stream, closed `Answered in the pane`, with the pane as
        its winner, once this tick's reading of its session shows its call pending no more; and closed `superseded`
        while its call is pending and its session's box has a router card. A reading of `unknown`, and none, say
        nothing. Each item is judged in a guard of its own."""
        from agent_inbox.withdrawal import pane_winner  # the engine's other mixin's module, which imports this one
        written = []
        items = open_items(self.ctx.db)
        carded = _carded(items)
        for item in items:
            try:
                if not is_native(item) or item["state"] != "open" or item["stream"] is None:
                    continue
                session_id = item["asker"]["session_id"]
                reading, _ = self._native.get(session_id, (None, 0.0))
                if reading is None or reading.state == "unknown":
                    continue
                if reading.state != "pending" or native_id(session_id, reading.asked.call_id) != item["id"]:
                    written.append(self._close(item, "resolved_elsewhere", "answered_in_pane", snap.now,
                                               pane_winner(snap.now)))
                elif session_id in carded:
                    written.append(self._close(item, "resolved_elsewhere", "superseded", snap.now, None))
            except Exception as error:
                log_event("withdraw.failed", item=item["id"], error=type(error).__name__.lower())
        return written

    def _native_held(self, item: dict) -> bool | None:
        """Whether the call of `item`, a call's item out of the stream, is still pending by this tick's reading of
        its session; None while that reading proves nothing, or there is none."""
        session_id = item["asker"]["session_id"]
        reading, _ = self._native.get(session_id, (None, 0.0))
        if reading is None or reading.state == "unknown":
            return None
        return reading.state == "pending" and native_id(session_id, reading.asked.call_id) == item["id"]
