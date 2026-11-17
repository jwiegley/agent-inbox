"""The dispatcher (the design of 2026-11-16, 10.3, "One policy, two carriers"): what the policy queues with,
`ctx.notifier.sender`.

One policy decides, once for an item, that a notification is due, of what kind and at what level (`policy`). Each
carrier, Home Assistant and each device that holds a push subscription, delivers that decision by itself and keeps
its own queue, its own card state and its own outage. The dispatcher's sender interface is Home Assistant's
`Sender`'s own, every method and attribute of it read from and written to that sender and nothing added, because
seven of the policy's ten callers and the whole of the existing suite queue with it for Home Assistant alone: a
clear, a changed item's fresh card, an answer's line, the card behind a refused tap and what a turning on owes the
iPhone are never another carrier's. The decisions, `unsent`, `card`, `again`, `join` and `all_out`, are the only
places where a second carrier is queued for, and the pump the one place where its queue is sent.

A card, a re-page and a join are queued for Home Assistant as the policy queued them before the dispatcher stood
here, and beside it for each device that holds a push subscription (`PushSender.devices`), in the caller's
transaction: a card for every device, a re-page for each device whose own card stands, and a join as that device's
own row and its own summary. What one call queues for the devices shares one decision number (`push.next_decision`),
which is taken only where a device is queued for, and counts toward the day only while Home Assistant is no carrier:
while it is one the day's count is its own, each body that it accepts (C7.8). The pump is Home Assistant's, as it
was, and then each device's.

With Home Assistant alone behind it, no push sender given or no device subscribed, each decision comes to what the
policy did before the dispatcher stood here, and nothing of web push is written.
"""
import sqlite3
from collections.abc import Callable
from typing import TYPE_CHECKING

from agent_inbox.notify import policy
from agent_inbox.notify.push import PushSender, next_decision
from agent_inbox.notify.sender import Sender
from agent_inbox.store import notification

if TYPE_CHECKING:  # the context names the notifier, so its module is imported only for the annotations
    from agent_inbox.context import Context

# For each carrier, the id prefix of the notice of its own outage (C11.8), which it is never given to send: a
# carrier cannot carry word of its own failure.
OWN_NOTICES = {"ha": "pipe:ha-down:", "push": "pipe:push-down:"}
# A `notifications` row's `result` while Home Assistant has no card of its own under the tag: the item only joined
# the summary, or a push device's acceptance made the row (the design's 10.3, "`notified` on the wire").
_NO_HA_CARD = ("summarized", "pushed")


def _of_ha(name: str) -> property:
    """A property that is the attribute `name` of Home Assistant's sender: read from it, and assigned to it."""
    return property(lambda self: getattr(self.ha, name), lambda self, value: setattr(self.ha, name, value))


class Dispatcher:
    """The carriers of one notifier. `ha` is Home Assistant's `Sender`; `push` the push sender, None while there is
    none; `ha_on` says whether Home Assistant is a carrier that is on (`Notifier.ha_on`), which a decision asks only
    where it queues for a push device, whose acceptance counts toward the day while Home Assistant is not on.

    Whoever holds the dispatcher as a sender reads and writes exactly what `Sender` does: `post`, `compose` and
    `on_outage` are `ha`'s own attributes, and each method of the sender's interface below is `ha`'s, with its
    signature and its rule; `pump` alone goes on, after `ha`'s, to the push devices' queues."""

    post = _of_ha("post")
    compose = _of_ha("compose")
    on_outage = _of_ha("on_outage")

    def __init__(self, ctx: Context, ha: Sender, push: PushSender | None = None, *,
                 ha_on: Callable[[], bool]) -> None:
        self.ctx = ctx
        self.ha = ha
        self.push = push
        self._ha_on = ha_on

    # The sender's interface: Home Assistant's own.

    def enqueue(self, tag: str, what: str, now: float, *, level: str | None = None, line: dict | None = None) -> None:
        """`Sender.enqueue`: one post queued for Home Assistant, and for no other carrier."""
        self.ha.enqueue(tag, what, now, level=level, line=line)

    def queued(self, what: str | None = None) -> list[sqlite3.Row]:
        """`Sender.queued`: the rows of Home Assistant's queue."""
        return self.ha.queued(what)

    def drop(self, *, tag: str | None = None, what: str | None = None) -> list[sqlite3.Row]:
        """`Sender.drop`: rows of Home Assistant's queue dropped unposted."""
        return self.ha.drop(tag=tag, what=what)

    async def pump(self, now: float) -> int:
        """`Sender.pump`, Home Assistant's pump, and then the push sender's where there is one, each device's queue
        in turn (`PushSender.pump`): how many bodies and messages the two pumps had accepted."""
        accepted = await self.ha.pump(now)
        if self.push is not None:
            accepted += await self.push.pump(now)
        return accepted

    def at_start(self, now: float) -> int:
        """`Sender.at_start`: what a start does with the queue it finds for Home Assistant."""
        return self.ha.at_start(now)

    def sent_today(self, now: float) -> int:
        """`Sender.sent_today`: the bodies that Home Assistant accepted in the UTC day of `now`."""
        return self.ha.sent_today(now)

    def mode(self, now: float) -> str:
        """`Sender.mode`: C7.8's mode at `now`, by that count."""
        return self.ha.mode(now)

    def outage(self) -> bool:
        """`Sender.outage`: whether Home Assistant's outage is open."""
        return self.ha.outage()

    def outage_ended_at(self) -> float | None:
        """`Sender.outage_ended_at`: when Home Assistant's last outage ended."""
        return self.ha.outage_ended_at()

    def note_failed_report(self, now: float) -> None:
        """`Sender.note_failed_report`: a report of Home Assistant's read as a failed notify."""
        self.ha.note_failed_report(now)

    def down_since(self, now: float) -> float | None:
        """`Sender.down_since`: the time of the open `ha-down` episode."""
        return self.ha.down_since(now)

    def check_down(self, now: float) -> None:
        """`Sender.check_down`: the `ha-down` notice brought up to `now`."""
        self.ha.check_down(now)

    # The decisions: the only places where more than one carrier is reached, each in the caller's transaction.

    def unsent(self) -> tuple[str, ...]:
        """The id prefixes of the notices that no carrier is on to carry (10.3, item 6): the notice of a carrier's
        own outage goes by the other carrier, where one is on. With Home Assistant alone that is both of
        OWN_NOTICES, its own and the one that no push device is there to raise."""
        return tuple(OWN_NOTICES.values())

    def card(self, item: dict, now: float, *, level: str) -> None:
        """A due item's own notification (10.3, item 1), queued at `level` for each carrier: for Home Assistant, an
        `item` row under the item's tag; and for each push device an `item` row of its own queue under that tag."""
        self.ha.enqueue(item["tag"], "item", now, level=level)
        self._card_for(self._devices(), item, now, level)

    def again(self, item: dict, now: float, *, level: str) -> None:
        """A re-page of `item` (10.3, item 3), queued at `level` for each carrier whose own card it is to follow:
        for Home Assistant, where the tag's `notifications` row exists and its `result` is neither `summarized` nor
        `pushed`, a row that Home Assistant reads as it reads none; and for each push device whose own row of the
        tag reads `sent` or `replaced` (`PushSender.carded`), and for no other: a device that only joined its
        summary, or that subscribed after the card went, gets no re-page."""
        stands = notification(self.ctx.db, item["tag"])
        if stands is not None and stands["result"] not in _NO_HA_CARD:
            self.ha.enqueue(item["tag"], "item", now, level=level)
        self._card_for([device for device in self._devices() if self.push.carded(device, item["tag"])], item, now,
                       level)

    def join(self, item: dict, now: float) -> None:
        """`item` joins the summary by the decision (10.3, item 2), the mode's, a full window's or an outage's that
        concerns it: its `notifications` row reads `summarized`, and each carrier's own summary is queued, Home
        Assistant's by `policy.join_summary`; and each push device takes its own row `summarized` and its own
        summary, which counts that device's joined items (`PushSender.join`)."""
        policy.join_summary(self.ctx, self.ha, item, now)
        devices = self._devices()
        if devices:
            decision, counts = next_decision(self.ctx.db), not self._ha_on()
            for device in devices:
                self.push.join(device, item, now, decision=decision, counts=counts)

    def _devices(self) -> list[str]:
        """The push devices, those that hold a subscription which has not expired, the oldest subscription first
        (`PushSender.devices`); none where there is no push sender."""
        return [] if self.push is None else self.push.devices()

    def _card_for(self, devices: list[str], item: dict, now: float, level: str) -> None:
        """Queue `item`'s card at `level` for each of `devices`, in the caller's transaction, as one decision: its
        number is taken once for the call (`push.next_decision`), and only where there is a device, so that Home
        Assistant alone writes no `notify_decision`; and the first of the rows that a push service accepts counts
        toward the day only while Home Assistant is not on, whose own count the day's otherwise is (C7.8)."""
        if not devices:
            return
        decision, counts = next_decision(self.ctx.db), not self._ha_on()
        for device in devices:
            self.push.enqueue(device, item["tag"], "item", now, level=level, decision=decision, counts=counts)

    def all_out(self, now: float) -> bool:
        """Whether every carrier that is on is in its outage or within 180 s of its return (10.3, "A carrier's
        outage does nothing to the other"), which concerns every item (`policy.concerned`). With Home Assistant
        alone that is its outage open, or ended under `policy.RETURN_S` ago."""
        ended_at = self.ha.outage_ended_at()
        return self.ha.outage() or (ended_at is not None and now - ended_at < policy.RETURN_S)
