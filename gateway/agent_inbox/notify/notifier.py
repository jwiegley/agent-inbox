"""The notifier (design §9, §12.2 item 3; C7.6 to C7.9, C10.1): the one object that holds the policy and the sender
together, and its loop.

A step is everything the notifier does at one moment, in one order: it sees whether it is on (C7.7); where it has
just turned on, what was already waiting is settled (C7.8); the hosts it has seen unreachable are brought up to
date; the items newly in the stream are noted, and those whose time has come fall due, each queued for a
notification of its own or joined to the summary; the summary is queued where one was owed and its hour has ended,
and its clear where none of its items is left; a steward's re-page is queued, and the fresh notification of an item
that changed under its own (`policy`); the queue is pumped (`sender`); and the episodes of its notices are brought up
to date. While it is off a step forgets that it was on, does that upkeep, and nothing else: nothing is noted,
composed, queued or posted, and no nonce is issued.

The sender's `compose` is the notifier's: a row of the queue becomes a body, and its buttons take their nonces, at
each attempt and never before (C7.5, C7.9), each new body voiding the nonces of the one before it under its tag.
What the summary counts, the host it names and its level are judged then too, since each depends on the moment.
And the sender's `on_outage` is the policy's: when an outage of Home Assistant's opens, the blocking items whose
first notification is still queued join the summary (C7.9).
"""
import asyncio
import json
import sqlite3
from collections.abc import Awaitable, Callable
from typing import TYPE_CHECKING

from agent_inbox.clock import ts
from agent_inbox.config import Webhook
from agent_inbox.health import NOTIFIER_OFF
from agent_inbox.logrule import log_event
from agent_inbox.model import summary_tag
from agent_inbox.notify import nonces, policy, webhook
from agent_inbox.notify.compose import compose_clear, compose_item
from agent_inbox.notify.sender import LIMIT, Composed, Sender
from agent_inbox.pairing import roster
from agent_inbox.store import txn

if TYPE_CHECKING:  # the context names the notifier, so its module is imported only for the annotations
    from agent_inbox.context import Context


class Notifier:
    """The notifier of one context. `hook` is the webhook's address, read once at the start (C7.6); `sender` the
    queue and its poster, whose `post` is `post`, or for want of one the webhook call to `hook`, and whose
    `on_outage` has the blocking items whose first notification is still queued join the summary
    (`policy.join_queued`)."""

    STEP_S = 1.0  # a step this often, and at each word on the bus

    def __init__(self, ctx: Context, hook: Webhook,
                 post: Callable[[bytes], Awaitable[None]] | None = None) -> None:
        self.ctx = ctx
        self.hook = hook
        self.sender = Sender(ctx, self._compose, post or (lambda body: webhook.post(hook, ctx.cfg.ha, body)),
                             on_outage=lambda now: policy.join_queued(ctx, self.sender, now))

    def on(self) -> bool:
        """Whether the notifier works (C7.6, C7.7): the configuration is there, and the device it names as the
        iPhone is `active` with the platform `ios`, or in development `ios` or `simulator`. A device that is
        pending, revoked, of another platform or unknown to the roster leaves it off."""
        ha = self.ctx.cfg.ha
        if ha is None:
            return False
        iphone = next((device for device in roster(self.ctx.db) if device["device_id"] == ha.iphone), None)
        platforms = ("ios", "simulator") if self.ctx.cfg.env == "dev" else ("ios",)  # C4.6: the Simulator's iPhone
        return iphone is not None and iphone["state"] == "active" and iphone["platform"] in platforms

    async def step(self, now: float | None = None) -> None:
        """One step at `now`, the clock's time unless given (see the module's docstring). The upkeep of the notices'
        episodes runs in every step, on or off, and last: here `ha-down`'s, so that a failed-notify report opens it
        and its 600 s end it while the iPhone is not active too (C7.4)."""
        now = self.ctx.clock.now() if now is None else now
        db = self.ctx.db
        if not self.on():
            policy.turn_off(db)
            self._upkeep(now)
            return
        policy.turn_on(db, now)
        policy.note_hosts_down(self.ctx, now)
        policy.note_arrivals(db, now)
        policy.fall_due(self.ctx, self.sender, now)
        policy.queue_owed_summary(self.ctx, self.sender, now)
        policy.clear_summary(self.ctx, self.sender, now)
        policy.repage(self.ctx, self.sender, now)
        policy.refresh_changed(self.ctx, self.sender, now)
        await self.sender.pump(now)
        self._upkeep(now)

    async def run(self, stop: asyncio.Event) -> None:
        """A step every STEP_S, and at each word on the bus, until `stop` is set, which ends the wait at once. A step
        that fails is logged by its error's class, and the next one runs."""
        stopped = asyncio.ensure_future(stop.wait())
        try:
            while not stop.is_set():
                try:
                    await self.step()
                except Exception as error:
                    log_event("notifier.step_failed", error=type(error).__name__.lower())
                word = asyncio.ensure_future(self.ctx.bus.wait(self.STEP_S))
                try:
                    await asyncio.wait({word, stopped}, return_when=asyncio.FIRST_COMPLETED)
                finally:
                    word.cancel()
        finally:
            stopped.cancel()

    def at_start(self, now: float) -> None:
        """What a start does with the queue it finds: the sender's (`Sender.at_start`, C7.9)."""
        self.sender.at_start(now)

    def health(self, now: float) -> dict:
        """C10.1's `notifier` at `now`: off, whatever the upkeep holds open, while the notifier is not on; else
        `down`, with the time of what opened the episode, while `ha-down` is open (C7.9), and `ok` otherwise, with
        the day's count, the relay's limit and the mode the count gives (C7.8)."""
        if not self.on():
            return dict(NOTIFIER_OFF)
        since = self.sender.down_since(now)
        return {"state": "ok" if since is None else "down", "since": None if since is None else ts(since),
                "sent_today": self.sender.sent_today(now), "limit": LIMIT, "mode": self.sender.mode(now)}

    def _upkeep(self, now: float) -> None:
        """The episodes of the notifier's notices brought up to `now`: `ha-down`'s (`Sender.check_down`)."""
        self.sender.check_down(now)

    def _compose(self, row: sqlite3.Row, now: float) -> Composed | None:
        """The body of `row`, a row of the queue, for one attempt at `now` (the sender's `Compose`), or None, so that
        the row is dropped unposted (C7.9).

        An `item` row's is its item's own notification, the item read from the store by its tag as it now stands, at
        the row's level: in one transaction the nonces issued before under the tag are voided (C7.5) and the body's
        own are issued, their hashes kept for the audit. None for an item that is gone or has left the stream.

        A `summary` row's is the summary as it stands at `now` (`policy.summary`): None when no item that joined it
        is still in the stream. A `clear` row's is the clear of its tag; None for the summary's own while an item
        that joined it is in the stream, so that a clear queued before that join never takes the summary of it off
        the phone (C7.8). None too for a `replacement` row, which this notifier cannot compose."""
        db = self.ctx.db
        if row["what"] == "summary":
            body = policy.summary(self.ctx, now)
            return None if body is None else Composed(body)
        if row["what"] == "clear":
            wanted = row["tag"] != summary_tag(self.ctx.tag_key) or not policy.summarized(db)
            return Composed(compose_clear(row["tag"])) if wanted else None
        if row["what"] != "item":
            return None
        stored = db.execute("SELECT data FROM items WHERE tag = ? AND stream IS NOT NULL", (row["tag"],)).fetchone()
        if stored is None:
            return None
        item = json.loads(stored["data"])
        hashes: list[str] = []

        def issue(choice: str, kind: str, auth: bool, destructive: bool) -> str:
            nonce = nonces.issue(db, item, choice, kind, auth=auth, destructive=destructive, now=now)
            hashes.append(nonces.hash_of(nonce))
            return nonce

        with txn(db):
            nonces.void_tag(db, row["tag"])
            body = compose_item(item, level=row["level"], key=self.ctx.tag_key, tz=self.ctx.cfg.tz, issue=issue)
        return Composed(body, tuple(hashes), item["id"], item["display_digest"])
