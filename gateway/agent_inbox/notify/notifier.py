"""The notifier (design §9, §12.2 item 3; C7.6 to C7.10, C10.1): the one object that holds the policy and the sender
together, and its loop. What the policy queues with, `Notifier.sender`, is the dispatcher (`carriers`; the design of
2026-11-16, 10.3), whose sender's interface is that of `Notifier.ha`, Home Assistant's sender, which is the one
carrier behind it until the push sender is given.

The notifier is on while any carrier is on (`Notifier.on`): Home Assistant, while its configuration is there and the
device it names is active (`ha_on`), or web push, while there is a push sender and a device holds a subscription
(`push_on`). Push alone is a whole configuration (C7.10): every rule of the policy holds with it, and the device the
notifier is on with is then the word `push` (`on_device`).

A step is everything the notifier does at one moment, in one order: it sees whether it is on (C7.7); where it has
just turned on, what was already waiting is settled (C7.8); the hosts it has seen unreachable are brought up to
date; the items newly in the stream are noted, and those whose time has come fall due, each queued for a
notification of its own or joined to the summary; the summary is queued where one was owed and its hour has ended,
Home Assistant's and then each push device's own (`PushSender.queue_owed`), and Home Assistant's clear where none
of its items is left; a steward's re-page is queued, and the fresh notification of an item that changed under its
own; an item back in the stream is one whose next close will be dealt with; the card of an item that closed is
withdrawn, Home Assistant's by a clear and then each push device's own (`PushSender.withdraw`), and only a close
that failed is said, by its line, before Home Assistant's clear and as the one push a device is sent of the close
(`policy.failed`; John's J261 of 2026-12-21); the outcome of an answer or a reply from a card that did not end well
is queued as its line (`policy`); the queue is pumped, and then each push device's (`sender`, the dispatcher's
pump); and the episodes of its notices are brought up to date. While it is off a step forgets that it was on, does that
upkeep, and nothing else: nothing is noted, composed, queued or posted, and no nonce is issued.

The episodes are `ha-down`'s, the sender's (C7.9), and two of the notifier's own (C7.4). `ha-refused`'s: the intake
tells it of each call refused for the secret, the host or the user (`refused`), and the upkeep ends the episode once
a day has passed without one. And `ha-limit`'s: a report that names the relay's rate limit opens it (`limited`), one
episode a UTC day, and the upkeep ends it at midnight UTC. While Home Assistant is not on, the notifier off or on by
push alone, a step also ends Home Assistant's outage, so that unaccepted posts hold `ha-down` open no longer (C7.7):
nothing is down while nothing is sent. Where there is a push sender the upkeep brings its notice up to date too,
`push-down`'s (C7.10;
`PushSender.check_down`), which the push devices' own outages open and end.

The sender's `compose` is the notifier's: a row of the queue becomes a body, and its buttons take their nonces, at
each attempt and never before (C7.5, C7.9), each new body voiding the nonces of the one before it under its tag.
What the summary counts, the host it names and its level are judged then too, since each depends on the moment, and
so is the text of a replacement's line: the queue holds the line's code and the keys and ids it takes, never words.
And the sender's `on_outage` is the policy's: when an outage of Home Assistant's opens, the blocking items whose
first notification is still queued join the summary (C7.9). In both, and wherever this module says the sender, it is
Home Assistant's: the dispatcher's own decisions are the policy's to call.
"""
import asyncio
import contextlib
import json
import sqlite3
from collections.abc import Awaitable, Callable
from typing import TYPE_CHECKING

from agent_inbox.clock import ts
from agent_inbox.config import Webhook
from agent_inbox.health import NOTIFIER_OFF, PUSH_OFF, Notices
from agent_inbox.logrule import log_event
from agent_inbox.model import summary_tag
from agent_inbox.notify import nonces, policy, webhook
from agent_inbox.notify.carriers import Dispatcher
from agent_inbox.notify.compose import (compose_clear, compose_item, compose_replacement, line_or_not_sent,
                                        replacement_text)
from agent_inbox.notify.push import PushSender
from agent_inbox.notify.sender import (DOWN_KEY, LIMIT, OUTAGE_KEY, RETRY_S, RETRY_THEN_S, Composed, Sender,
                                       _utc_day)
from agent_inbox.notify.webhook import NotAccepted
from agent_inbox.pairing import newest, phones
from agent_inbox.receipts import HA_DEVICE
from agent_inbox.store import meta_get, meta_set, txn
from agent_inbox.vocab import HA_REFUSED_WORDS, REPLACEMENTS, without_status
from agent_inbox.vocab import line as vocab_line

if TYPE_CHECKING:  # the context names the notifier, so its module is imported only for the annotations
    from agent_inbox.context import Context

# The codes of a replacement's line beyond `vocab.REPLACEMENTS`' own (C11.5): the three whose text is no template's
# but is read where it stands at each attempt, a receipt's, a delivery's and a winner's line.
_READ_AT_THE_ATTEMPT = frozenset({"receipt", "delivery", "resolved"})
_REFUSED = "ha-refused"  # C11.8: the check whose episode is a run of calls refused for the secret, the host or the user
# meta: the open `ha-refused` episode (C7.4), `{"at": <its latest refusal>, "word": <the furthest check that one of
# its refusals failed, a word of `vocab.HA_REFUSED_WORDS`>}`; absent while none is open.
REFUSED_KEY = "ha_refused"
REFUSED_ENDS_S = 86400.0  # C7.4: the episode ends once this long has passed without such a refusal
_LIMIT = "ha-limit"  # C11.8: the check whose episode is a UTC day in which a report named the relay's rate limit
# meta: the `ha-limit` episode of a UTC day (C7.4), `{"day": "<the UTC date>", "n": <the day's count when its first
# such report came>}`, kept from that report until the day has ended; absent otherwise.
LIMITED_KEY = "ha_limited"
_UNREAD = object()  # what a notifier holds as the phone a name last chose before its first read (`Notifier.phone`)


class Notifier:
    """The notifier of one context. `hook` is the webhook's address, read once at the start (C7.6), None where
    there is none; `ha` Home Assistant's queue and its poster, whose `post` is `post`, or for want of one the
    webhook call to `hook`, or for want of both a post that is never accepted (`_no_webhook`), and whose `on_outage`
    has the blocking items whose first notification is still queued join its summary (`policy.join_queued`); `push`
    the push sender, kept as given; and `sender` the dispatcher over the two, which is what the policy queues with
    (`carriers.Dispatcher`)."""

    STEP_S = 1.0  # a step this often, and at each word on the bus
    # After a step that failed, the wait before the next, by the failures in a row, the last of them going on: C7.9's
    # waits. No word on the bus cuts one short, so that a step that fails each time is not run, and logged, at every
    # word.
    FAILED_S = (*RETRY_S, RETRY_THEN_S)

    def __init__(self, ctx: Context, hook: Webhook | None, post: Callable[[bytes], Awaitable[None]] | None = None,
                 *, push: PushSender | None = None) -> None:
        self.ctx = ctx
        self.hook = hook
        if post is None:
            post = _no_webhook if hook is None else (lambda body: webhook.post(hook, ctx.cfg.ha, body))
        self.ha = Sender(ctx, self._compose, post, on_outage=lambda now: policy.join_queued(ctx, self.ha, now))
        self.push = push
        self.sender = Dispatcher(ctx, self.ha, push, ha_on=self.ha_on)
        # The seq up to which a step of this notifier has judged the items (`policy.newest`): its next reads only
        # those changed since. A new notifier has judged none, so a start's first step reads them all.
        self.judged = 0
        # The device that the pairing's name `ha_iphone` holds last chose as the phone, None while it chose none,
        # and `_UNREAD` before any read: what `notifier.phone_chosen` was last logged for, so that the line is
        # written once for a start and once for a change of what is chosen, and not at every read (`phone`).
        self._chosen: str | None | object = _UNREAD

    def on(self) -> bool:
        """Whether the notifier works (C7.6, C7.7, C7.10): while any carrier is on, Home Assistant (`ha_on`) or web
        push (`push_on`). With Home Assistant alone that is `ha_on`."""
        return self.ha_on() or self.push_on()

    def push_on(self) -> bool:
        """Whether web push is a carrier that is on (C7.10): there is a push sender, and a device holds a
        subscription which has not expired (`PushSender.on`)."""
        return self.push is not None and self.push.on()

    def on_device(self) -> str | None:
        """The device the notifier is on with (C7.8; `meta.ha_on_device`): the id of the device that is the phone
        (`phone`), the one `ha_iphone` names by its id or by its pairing's name, while Home Assistant is a carrier
        that is on, whatever web push does; the word `push`, which is no device's id, while web push is on alone;
        and None while the notifier is off. A change from one to another is a turning on (`policy.turn_on`), but
        for the phone's move from one pairing of its name to another while the notifier is on, which is none
        (`policy.phone_moved`)."""
        named = self.phone()
        if named is not None:
            return named["device_id"]
        return "push" if self.push_on() else None

    def ha_on(self) -> bool:
        """Whether Home Assistant's path works (C7.6, C7.7): the configuration is there, and there is a device that
        is the phone (`phone`), the device that `ha_iphone` names, `active`. Its platform is not asked, in either
        environment (CC-86): in the web mode the device a notification's link leads to is the pairing of the
        phone's browser, a `web` device (the design of 2026-11-16, D3), and revoking it stops the path. A device
        that is pending, revoked or unknown to the roster leaves it off, and so does a pairing's name that no
        active device carries. The intake's device check asks `phone`, whatever else is on (`api.ha`)."""
        return self.phone() is not None

    def phone(self) -> dict | None:
        """The device that is the phone now, as the roster's entry (C6.5), while Home Assistant's path is on; None
        with no configuration of Home Assistant's, and where `ha_iphone` names no active device. It is read at the
        call through the one reading of the key against the roster (`pairing.phones`, `pairing.newest`), which the
        terminal's commands share, and never kept: a pairing or a revocation at the terminal is another process's.
        A key that holds a device's id names that device while it is `active`. One that holds a pairing's name
        (C7.6; John's decision of 2026-11-17) names the active device of that name that was paired most recently,
        so that a browser paired again under the name is the phone from its confirmation, with no change of
        configuration, whether or not the older entry is ever revoked; where no active device carries the name
        there is no phone, and the path is off as it is with a device that is not active.

        What a name chose is said in the log, since the roster may hold several devices of it, or none:
        `notifier.phone_chosen`, with `count`, the active devices of the name, and `device`, the chosen one's id,
        and no name. It is logged once for a start and once for a change of what is chosen: at this notifier's
        first read, and at each read that chooses otherwise than the read before it did. Where no active device
        carries the name the line reads `count` 0 and `device` null, at a start and at a change to none (M-2 of
        the review of the phone by its name): a name mistyped, or in another case, is a name all the same, and
        nothing else in the log would say why Home Assistant's path is off. Nothing is logged under a device's
        id."""
        ha = self.ctx.cfg.ha
        if ha is None:
            return None
        named = phones(self.ctx.db, ha.iphone)
        chosen = newest(named)
        if ha.phone_name is not None:
            device = None if chosen is None else chosen["device_id"]
            if device != self._chosen:
                self._chosen = device
                log_event("notifier.phone_chosen", count=len(named), device=device)
        return chosen

    async def step(self, now: float | None = None) -> None:
        """One step at `now`, the clock's time unless given (see the module's docstring). The upkeep of the notices'
        episodes runs in every step, on or off, and last: `ha-down`'s, so that a failed-notify report opens it and
        its 600 s end it while the iPhone is not active too, and `ha-refused`'s and `ha-limit`'s, whose day runs
        out likewise (C7.4). A step in which Home Assistant is not on, the notifier off or on by push alone, first
        ends Home Assistant's outage (`_forget_outage`), so that the upkeep clears an `ha-down` that only unaccepted
        posts held open (C7.7).

        The upkeep runs though the step before it failed (F6 of the whole-branch review), so that no error of the
        policy's or the pump's keeps an outage from being said or an episode from ending; the step's own error is
        then the one raised, whatever the upkeep came to after it."""
        now = self.ctx.clock.now() if now is None else now
        db = self.ctx.db
        if not self.on():
            policy.turn_off(db)
            self._forget_outage()
            self._upkeep(now)
            return
        try:
            if not self.ha_on():
                self._forget_outage()
            newest = policy.newest(db)
            policy.turn_on(self.ctx, now)
            policy.note_hosts_down(self.ctx, now)
            policy.note_arrivals(db, now, after=self.judged, unsent=self.sender.unsent())
            policy.fall_due(self.ctx, self.sender, now)
            policy.queue_owed_summary(self.ctx, self.sender, now)
            if self.push is not None:
                self.push.queue_owed(now)
            policy.clear_summary(self.ctx, self.sender, now)
            policy.repage(self.ctx, self.sender, now, after=self.judged)
            policy.refresh_changed(self.ctx, self.sender, now)
            policy.note_returns(db)
            policy.withdraw(self.ctx, now)
            if self.push is not None:
                self.push.withdraw(now)
            policy.say_outcomes(self.ctx, now)
            self.judged = newest  # read before any of it, so that what a step itself writes is judged at the next
            await self.sender.pump(now)
        except Exception:
            with contextlib.suppress(Exception):  # the step's error is the one that is raised, and logged
                self._upkeep(now)
            raise
        self._upkeep(now)

    async def run(self, stop: asyncio.Event) -> None:
        """A step every STEP_S, and at each word on the bus, until `stop` is set, which ends the wait at once. A step
        that fails is logged by its error's class, in one line, and the next one runs after the next of FAILED_S, by
        the failures in a row, whatever is said on the bus meanwhile; the first step that does not fail brings the
        loop back to its second and the bus's words."""
        stopped = asyncio.ensure_future(stop.wait())
        failures = 0
        try:
            while not stop.is_set():
                effect = self.ctx.drain.admit()
                if effect is not None:
                    try:
                        with effect.track():
                            await self.step()
                        failures = 0
                    except Exception as error:
                        log_event("notifier.step_failed", error=type(error).__name__.lower())
                        failures += 1
                if failures:
                    wait = self._failed_wait(self.FAILED_S[min(failures, len(self.FAILED_S)) - 1])
                else:
                    wait = self.ctx.bus.wait(self.STEP_S)
                word = asyncio.ensure_future(wait)
                try:
                    await asyncio.wait({word, stopped}, return_when=asyncio.FIRST_COMPLETED)
                finally:
                    word.cancel()
        finally:
            stopped.cancel()

    async def _failed_wait(self, seconds: float) -> None:
        """The loop's wait after a step that failed: `seconds`, which nothing but the stop ends. It is a method of
        its own so that a test can stand in for the time."""
        await asyncio.sleep(seconds)

    def send_line(self, tag: str, code: str, now: float, **args: object) -> None:
        """Queue one line of C11.5 under `tag`, wanted at `now`, in the caller's transaction: the tag's unused nonces
        are voided, since a replacement goes out under it (C7.5), and a `replacement` row is queued whose `line` is
        `{"code": code, "args": args}`, which removes a card still queued for the tag (`Sender.enqueue`). The text is
        made when the row is posted (`_line_text`), so `args` are keys, ids and times and never an item's words.

        `code` is a row of `vocab.REPLACEMENTS`, `withdrawn` taking nothing and the others what their line names,
        or one of three whose text is read where it stands at the attempt: `receipt`, with `answer_id`, the
        `receipt.text` of the answer that `answers` keeps under the pseudo device and that id; `delivery`, with
        `answer_id`, the `delivery.line` of the message of that id in the tag's chat; and `resolved`, with `winner`,
        C3.1's winner or None, the line of an answer that lost to it (`Holds.resolved_line`). Any other code is a
        ValueError, and a line of the vocabulary that `args` cannot fill a KeyError, each before anything is
        written: a row that could never be composed would hold the queue behind it for good."""
        if code not in REPLACEMENTS and code not in _READ_AT_THE_ATTEMPT:
            raise ValueError(f"no line of a replacement: {code!r}")
        if code in REPLACEMENTS and code != "withdrawn":
            vocab_line(REPLACEMENTS[code], self.ctx.cfg.tz, **args)
        db = self.ctx.db
        with txn(db):
            nonces.void_tag(db, tag)
            self.sender.enqueue(tag, "replacement", now, line={"code": code, "args": args})

    def line_then_card(self, tag: str, code: str, now: float, **args: object) -> bool:
        """Queue a refusal's line under `tag` (`send_line`, which this is in everything else) and, where that line
        takes the place of a card whose buttons worked or drops one still on its way, the item's own notification
        behind it, in one transaction; whether the card was queued (C7.3's H6 paragraph: "The fresh notification of
        C7.8 then takes the place of either line"; F5 with F9 of the whole-branch review, and R2 of its round R).

        It is for the intake's refusal of a tap that did not come from the card that stands: the tap of an old
        card's button, delivered after the changed item's fresh card or a re-page took its place, is refused, and
        its line, as any replacement, voids the tag's nonces and replaces what stands. Without the card again the
        phone would end on `Not sent` with every button void, for an item that still waits. The card is queued
        where one stood that worked (`policy.card_works`, judged before the line voids anything): `passive`, taking
        no place and opening no window, counted, in every mode, as a changed item's fresh notification is; its body
        and its new nonces are made when it is posted, after the line.

        And it is queued where a card of the item is still on its way (`policy.card_on_its_way`), which the line
        would drop from the queue (`Sender.enqueue`): the card behind an earlier such line, a second late tap of
        the tag having come before the step that posts it, when no card works any more, the first line having
        voided the nonces; or a re-page's. That card goes behind this line at the level it was queued with.

        A line over neither, a card whose buttons were void already with none queued, a card with Later and Open
        alone, or an item out of the stream, is the line alone."""
        db = self.ctx.db
        with txn(db):
            coming = policy.card_on_its_way(db, tag)
            card = coming is not None or policy.card_works(db, tag)
            self.send_line(tag, code, now, **args)
            if card:
                self.sender.enqueue(tag, "item", now, level="passive" if coming is None else coming["level"])
        return card

    def refused(self, word: str, now: float) -> None:
        """A call from Home Assistant was refused at `now` for `word`, its secret, its host or its user (`secret`,
        `host`, `user`: C7.4's `ha-refused`, raised by `ha_secret`, `ha_source` and `ha_user` and by no other
        refusal). The episode's notice is opened, `pipe:ha-refused:<n>`, or the open one kept, and its ask names the
        furthest check that a refusal of the episode failed: the word moves only forward in
        `vocab.HA_REFUSED_WORDS`, since a call refused at a later check passed the ones before it. The time of the
        latest refusal is kept with the word (`meta.ha_refused`), from which the episode's day runs
        (`_end_refused`). It is called whether the notifier is on or not, a refusal coming while the iPhone is
        revoked too. Any other word is a ValueError, and nothing is written."""
        place = HA_REFUSED_WORDS.index(word)
        db = self.ctx.db
        with txn(db):
            kept = meta_get(db, REFUSED_KEY)
            if kept is not None:
                word = HA_REFUSED_WORDS[max(place, HA_REFUSED_WORDS.index(json.loads(kept)["word"]))]
            meta_set(db, REFUSED_KEY, json.dumps({"at": now, "word": word}))
            Notices(self.ctx).open(_REFUSED, now, what=word)

    def limited(self, now: float) -> None:
        """A report that names the relay's rate limit came at `now` (C7.4's `ha-limit`). The first of a UTC day
        opens the day's episode, `pipe:ha-limit:<n>`, its ask's `{n}` the bodies accepted that day until then
        (`Sender.sent_today`), and the day and that number are kept (`meta.ha_limited`); an episode still open from
        a day before, where no step has run since its midnight, is ended first (`_end_limit`). A later one that day
        changes nothing: the number stays the one John first read, and a notice he has read is not raised again. It
        changes nothing in what is sent either, since the mode follows the gateway's own count (C7.8). It is called
        whether the notifier is on or not, a report being taken while the iPhone is revoked too."""
        db, day = self.ctx.db, _utc_day(now)
        with txn(db):
            self._end_limit(now)
            if meta_get(db, LIMITED_KEY) is not None:
                return
            n = self.sender.sent_today(now)
            meta_set(db, LIMITED_KEY, json.dumps({"day": day, "n": n}))
            Notices(self.ctx).open(_LIMIT, now, n=n)

    def at_start(self, now: float) -> None:
        """What a start does with the queues it finds, and only where the notifier is on as the last run left it, on
        with the same device (`policy.on_with` of `on_device`): Home Assistant's sender's start where Home Assistant
        is on (`Sender.at_start`, C7.9), and the push sender's where there is one (`PushSender.at_start`), which
        makes every device's rows due. While it is off nothing is taken up. And where the last run ended with it
        off, or on with another device, its first step is a turning on, which drops what the queues hold
        (`policy.turn_on`; C7.8): no `ha-unsent` is raised and no outage opened for rows that will never be posted
        (F4 of the whole-branch review). A phone that only moved to another pairing of its name while the gateway
        was stopped, as by the revocation of the newer of two, is the device the last run was on with
        (`policy.phone_moved`): the queues are taken up, and the first step follows the phone with no turning on."""
        device = self.on_device()
        if device is None or not (policy.on_with(self.ctx.db, device) or policy.phone_moved(self.ctx, device)):
            return
        if self.ha_on():
            self.sender.at_start(now)
        if self.push is not None:
            self.push.at_start(now)

    def health(self, now: float) -> dict:
        """C10.1's `notifier` at `now`: the whole of `health.NOTIFIER_OFF`, whatever the upkeep holds open, while
        the notifier is not on, no carrier being on. While it is on, by either carrier:

        `state` and `since` are Home Assistant's own: `off` and None while Home Assistant is not on, the notifier
        then being on by push alone; else `down`, with the time of what opened the episode, while `ha-down` is open
        (C7.9), and `ok` with None otherwise.

        `sent_today`, `limit` and `mode` are the day's, whichever carrier counted (C7.8): the day's count, the
        relay's limit and the mode the count gives.

        `device` is Home Assistant's own, as `state` is: the name that the roster holds (C6.5) for the device that
        is the phone now (`phone`), the word given at the terminal, read from the roster at each call by the rule
        that `ha_on` asks, so that a revocation, a new name or a pairing made again under the name shows at the
        next read. It is None in three cases and no other: `gateway.toml` holds no configuration of Home
        Assistant's; the key names no device of the roster; and what it names is no active device, a device
        pending or revoked, or a pairing's name that no active device carries. Nothing else of the device is
        said, not its id, its platform or its state, and whether web push is on changes nothing of it.

        `push` is the push carrier's (`PushSender.health`), as its sender reports it whatever Home Assistant's own
        state; with no push sender it is `health.PUSH_OFF`, which it also reads while the notifier is off, no
        device then holding a subscription."""
        if not self.on():
            return {**NOTIFIER_OFF, "push": dict(PUSH_OFF)}
        named = self.phone()
        since = None if named is None else self.sender.down_since(now)
        return {"state": "off" if named is None else "ok" if since is None else "down",
                "since": None if since is None else ts(since), "sent_today": self.sender.sent_today(now),
                "limit": LIMIT, "mode": self.sender.mode(now), "device": None if named is None else named["name"],
                "push": dict(PUSH_OFF) if self.push is None else self.push.health()}

    def _upkeep(self, now: float) -> None:
        """The episodes of the notifier's notices brought up to `now`: `ha-down`'s (`Sender.check_down`),
        `ha-refused`'s (`_end_refused`) and `ha-limit`'s (`_end_limit`), and where there is a push sender
        `push-down`'s (`PushSender.check_down`; C7.10)."""
        self.sender.check_down(now)
        self._end_refused(now)
        self._end_limit(now)
        if self.push is not None:
            self.push.check_down(now)

    def _forget_outage(self) -> None:
        """Home Assistant is not on, the notifier being off or on by push alone (C7.7; rulings-2c.md, 13): what
        the sender keeps of Home Assistant's outage (`meta.ha_outage`) is forgotten, whatever went unaccepted
        before, since nothing is down while nothing is sent. `Sender.outage` is false from then and `ha-down` is
        held open by nothing but a failed-notify report inside its 600 s, so that the upkeep clears its notice at
        this step, or at the report's end; and a later turning on of Home Assistant starts clean, with no outage
        open and none just ended. Nothing is written while nothing is kept, and `ha-unsent` is left as it is: John
        reads it."""
        db = self.ctx.db
        if meta_get(db, OUTAGE_KEY) is not None:
            with txn(db):
                db.execute("DELETE FROM meta WHERE key = ?", (OUTAGE_KEY,))

    def _end_limit(self, now: float) -> None:
        """The `ha-limit` episode ends at midnight UTC, when the relay's count begins again (C7.4): in the first
        step at or past it, on or off, its notice is settled, not cleared (`Notices.settle`), with the number it was
        raised with, so that it stays in the stream until John reads it, and the day is forgotten, so that the next
        such report opens a new episode. Nothing is written while no day is kept or the kept day is still on."""
        db = self.ctx.db
        kept = meta_get(db, LIMITED_KEY)
        if kept is None or json.loads(kept)["day"] == _utc_day(now):
            return
        notices = Notices(self.ctx)
        with txn(db):
            if _LIMIT in notices.open_checks():
                notices.settle(_LIMIT, now, n=json.loads(kept)["n"])
            db.execute("DELETE FROM meta WHERE key = ?", (LIMITED_KEY,))

    def _end_refused(self, now: float) -> None:
        """The `ha-refused` episode ends once 86,400 s have passed since its latest refusal (C7.4): its notice is
        settled, not cleared (`Notices.settle`), so that the one sign of a forged call stays in the stream until
        John reads it, and the word is forgotten, so that the next such refusal opens a new episode with its own.
        Nothing is written while no episode is kept or its day has not passed."""
        db = self.ctx.db
        kept = meta_get(db, REFUSED_KEY)
        if kept is None or now - json.loads(kept)["at"] < REFUSED_ENDS_S:
            return
        notices = Notices(self.ctx)
        with txn(db):
            if _REFUSED in notices.open_checks():
                notices.settle(_REFUSED, now, what=json.loads(kept)["word"])
            db.execute("DELETE FROM meta WHERE key = ?", (REFUSED_KEY,))

    def _compose(self, row: sqlite3.Row, now: float) -> Composed | None:
        """The body of `row`, a row of the queue, for one attempt at `now` (the sender's `Compose`), or None, so that
        the row is dropped unposted (C7.9).

        An `item` row's is its item's own notification, the item read from the store by its tag as it now stands, at
        the row's level: in one transaction the nonces issued before under the tag are voided (C7.5) and the body's
        own are issued, their hashes kept for the audit. None for an item that is gone or has left the stream, or
        that a conductor or a steward asks or says (`policy.card_item`), and
        the nonces issued under the tag are voided then too: those of a body that was posted and never recorded as
        accepted, which may be on the phone all the same, and which a close could not void, the item having no
        `notifications` row to be found by (C7.5; M4 and M10 of the whole-branch review). The notice of an
        unreachable host whose name is withheld (`policy.withholds_host`) is composed as a Positron item is: an
        empty title, `Positron item`, Later and Open, and so no nonce.

        A `summary` row's is the summary as it stands at `now` (`policy.summary`): None when no item that joined it
        is still in the stream. A `clear` row's is the clear of its tag; None for the summary's own while an item
        that joined it is in the stream, so that a clear queued before that join never takes the summary of it off
        the phone (C7.8).

        A `replacement` row's is its line under its item's title (`_replacement`)."""
        db = self.ctx.db
        if row["what"] == "summary":
            body = policy.summary(self.ctx, now)
            return None if body is None else Composed(body)
        if row["what"] == "clear":
            wanted = row["tag"] != summary_tag(self.ctx.tag_key) or not policy.summarized(db)
            return Composed(compose_clear(row["tag"])) if wanted else None
        if row["what"] == "replacement":
            return self._replacement(row)
        item = policy.card_item(db, row["tag"])
        if item is None:
            with txn(db):
                nonces.void_tag(db, row["tag"])
            return None
        digest = item["display_digest"]
        if policy.withholds_host(self.ctx, item):  # a Positron host's notice goes as a Positron item does
            item = {**item, "positron": True}
        hashes: list[str] = []

        def issue(choice: str, kind: str, auth: bool, destructive: bool) -> str:
            nonce = nonces.issue(db, item, choice, kind, auth=auth, destructive=destructive, now=now)
            hashes.append(nonces.hash_of(nonce))
            return nonce

        with txn(db):
            nonces.void_tag(db, row["tag"])
            body = compose_item(item, level=row["level"], key=self.ctx.tag_key, tz=self.ctx.cfg.tz, issue=issue,
                                origin=self.ctx.cfg.origin)
        return Composed(body, tuple(hashes), item["id"], digest)

    def _replacement(self, row: sqlite3.Row) -> Composed | None:
        """The body of the `replacement` row `row` for one attempt: C7.2's replacement for the item of its tag, read
        from the store as it now stands, in the stream or out of it, with the row's line as its text (`_line_text`):
        passive, with no button, and so with no nonce. None for an item the store no longer holds, and for a line
        that is no longer to be said."""
        stored = self.ctx.db.execute("SELECT data FROM items WHERE tag = ?", (row["tag"],)).fetchone()
        if stored is None:
            return None
        item = json.loads(stored["data"])
        text = self._line_text(item, json.loads(row["line"]))
        if text is None:
            return None
        return Composed(compose_replacement(item, text, key=self.ctx.tag_key, origin=self.ctx.cfg.origin))

    def _line_text(self, item: dict, line: dict) -> str | None:
        """The text of `line`, a replacement row's `{"code", "args"}` (`send_line`), for `item` as it now stands, or
        None for a line that is no longer to be said.

        A code of `vocab.REPLACEMENTS` is `compose.replacement_text`'s. `withdrawn`, the line of a close, is said only
        while the item's close failed (`policy.failed`; J261), as `policy.failed_line` says it: the item's reason and
        its time, or the receipt of his answer that the close left unsent. The withdrawal judged whether to queue it
        (`policy.withdrawal_says`); the attempt judges the close again. One that came back into the stream while its
        withdrawal waited in the queue has closed no longer, nor has one that came back and closed again meanwhile
        failed where that close went well, and None drops the row; the clear queued behind it still takes the card,
        whose buttons are void, off the phone.

        The three read at the attempt are taken as they stand (C11.5): `receipt`, the `receipt.text` of the answer
        (`ha`, `args["answer_id"]`) in `answers`; `delivery`, the `delivery.line` of the message of that id in the
        item's chat; and `resolved`, the line of an answer that lost to `args["winner"]` (`Holds.resolved_line`).
        A `receipt` whose answer has since gone through, recorded, applied or delivered (`policy.ANSWER_WENT_THROUGH`),
        or reads as his act done another way (`policy.done_otherwise`: a whole review confirmed at the terminal), and a
        `delivery` whose message has since been sent or replied to (`policy.REPLY_WENT_THROUGH`), say nothing, and None
        drops the row: a line queued while the write stood otherwise would say that an answer went through (J261;
        CC-232's fourth and fifth rounds). The card is not left for it: a close of the item queues its clear.
        Each goes through the composer's one rule for a replacement's line (`compose.line_or_not_sent`): one that is
        not to be had, is empty, holds a tab or a line break, passes 1,500 characters, or makes the webhook body
        pass its 3,000 bytes is `Not sent`, and nothing is guessed."""
        code, args = line["code"], line["args"]
        if code == "withdrawn":
            failed = policy.failed(item)
            return policy.failed_line(item, self.ctx.cfg.tz, origin=self.ctx.cfg.origin) if failed else None
        if code in REPLACEMENTS:
            return replacement_text(item, code, self.ctx.cfg.tz, origin=self.ctx.cfg.origin, **args)
        db = self.ctx.db
        if code == "receipt":
            row = db.execute("SELECT receipt FROM answers WHERE device_id = ? AND answer_id = ?",
                             (HA_DEVICE, args.get("answer_id"))).fetchone()
            receipt = None if row is None else json.loads(row["receipt"])
            if receipt is not None and (receipt.get("state") in policy.ANSWER_WENT_THROUGH
                                        or policy.done_otherwise(receipt)):
                return None
            text = None if receipt is None else receipt.get("text")
        elif code == "delivery":
            row = db.execute("SELECT json_extract(data, '$.delivery.state') AS state, "
                             "json_extract(data, '$.delivery.line') AS text FROM messages WHERE chat_id = ? "
                             "AND message_id = ?", (item["id"], args.get("answer_id"))).fetchone()
            if row is not None and row["state"] in policy.REPLY_WENT_THROUGH:
                return None
            text = None if row is None else row["text"]
        else:
            text = self.ctx.holds.resolved_line(args.get("winner"), item["id"])
        if item["positron"]:  # a Positron chat's line says no status of an error, whenever it was said (CC-212)
            text = without_status(text)
        return line_or_not_sent(item, text, origin=self.ctx.cfg.origin)


def settle_unconfigured(ctx: Context, now: float) -> None:
    """What a start does where gateway.toml holds no configuration of Home Assistant's (C7.6; rulings-2c.md, 13; F3
    and F8 of the whole-branch review). There is then no Notifier and no step, or with web push configured a
    notifier whose every step finds Home Assistant not on and posts nothing to it (C7.10, "Push alone"), so nothing
    would do in time, for a failed report's 600 s or an episode's day, what is done here; and with no configuration
    `/v1/ha/*` answers 404, so nothing new can arise. So it is done here, once and whatever the times, in one
    transaction:

    - what the sender kept of Home Assistant's outage and of `ha-down` is forgotten (`meta.ha_outage`,
      `meta.ha_down`), a failed report still inside its 600 s with it, and an open `ha-down` notice is cleared,
      `Running again`: nothing is down while nothing is sent, and a later start with the keys finds no outage open;
    - an open `ha-refused` and an open `ha-limit` episode are settled, each notice left in the stream for John to
      read with the word or the number it had (`Notices.settle`), and their keys forgotten;
    - and what the queue holds is dropped unposted, each row a `dropped` record, the nonces of a first card among
      them voided (`policy.drop_unposted`): nothing wanted before the keys went is posted when they return, but
      what a card that stands is owed, the withdrawal of an item that closed and working buttons for one that still
      waits, which that drop leaves for the turning on to find on the iPhone that has the card (`policy.turn_on`).

    `ha-unsent` is left as it is: John reads it. Nothing is written where nothing of this is kept, as at every later
    such start."""
    db, notices = ctx.db, Notices(ctx)
    episodes = ((_REFUSED, REFUSED_KEY, "what", "word"), (_LIMIT, LIMITED_KEY, "n", "n"))
    kept = [key for key in (OUTAGE_KEY, DOWN_KEY, REFUSED_KEY, LIMITED_KEY) if meta_get(db, key) is not None]
    queued = db.execute("SELECT 1 FROM ha_queue LIMIT 1").fetchone() is not None
    if not (kept or queued or notices.open_checks() & {"ha-down", _REFUSED, _LIMIT}):
        return
    with txn(db):
        policy.drop_unposted(db, now)
        notices.clear("ha-down", now)
        for check, key, takes, holds in episodes:
            episode = meta_get(db, key)
            if episode is not None and check in notices.open_checks():
                notices.settle(check, now, **{takes: json.loads(episode)[holds]})
        db.executemany("DELETE FROM meta WHERE key = ?", [(key,) for key in kept])


async def _no_webhook(body: bytes) -> None:
    """Home Assistant's post where the notifier was given no webhook and no post of its own: never accepted, as a
    connection that cannot be made (`NotAccepted("connect")`)."""
    raise NotAccepted("connect")
