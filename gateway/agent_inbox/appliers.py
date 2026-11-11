"""The held ops' effects (design §6.6, §12.5; contracts C2.3, C3.1): what each op of C2.3 does once its hold falls due,
and what is undone when its hold ends without taking effect. The hold manager (`holds.Holds`) applies them and the
writes register them, each task its own ops (Tasks 31 to 35), so that the hold manager, a domain module, imports no
part of the web layer (the coordinator's ruling on Task 29).

`HOLD_APPLIERS` gives an op its `Applier`: `apply`, a coroutine function that takes the context and the hold as the
hold manager applies it, C2.3's Hold with the `answer_id` it was placed under, its `note` and its `prior_state`, which
the write's call put on the hold (`Holds.place`), so that nothing of a write waits in the process, and that returns
None, or a `NotSent` when it sent nothing, as the answer's applier does for an item its hold no longer holds: the hold
manager then drops the hold `not_sent` after `applied`, through the release that every drop makes (the coordinator's
ruling on Tasks 30c and 31, in 35c); what an executor it called made of the write is that executor's outcome, and
leaves the hold applied, but for a steward call's, whose hold is all the app is told of it: a call that the conductor
route refused before typing anything sent nothing, and says so (`executors.conductor.apply_typed`); `on_drop`, None or a
function that the hold manager calls with the context and the hold, in its new state, whenever the hold ends without
taking effect, cancelled, dropped on outside evidence or dropped at a restart, within the transaction that ends it, so
that what the op left waiting on the hold is settled with it (Task 34's message, whose delivery is `in_hold`);
`drop_when_resolved`, true unless the op's applier passes over each item of its hold that left it, as a batch of
notices read does: `Holds.drop_for_target` then leaves its hold when its target resolves on outside evidence, so that
one item's end drops nothing of the others' (the review of Task 32); and `holds_target`, true unless the op's hold
never holds the items it names out of the stream, `held`, while it waits: More, Drop, Digest and D-n undo, which change
no item, a chat message, whose hold holds the message and not its chat, and an unread, which leaves its item marked
read. A cancel, a drop or a failed applier of such a hold then leaves every item it names as it finds it, since an item
`held` meanwhile is another write's, as an answer given to a question while its More waits is (the review of Task 34).
An op that no entry names can take no effect: its hold is dropped Not sent when it falls due (`Holds.tick`).
"""
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import TYPE_CHECKING

from agent_inbox.vocab import RECEIPTS

if TYPE_CHECKING:  # the context's own module needs nothing of this one
    from agent_inbox.context import Context


@dataclass(frozen=True)
class NotSent:
    """What an applier returns when it sent nothing: its hold is dropped after `applied`, code `not_sent`, with `text`
    as the drop's line, C11.2's plain `Not sent` unless the applier names why (`Holds._unsent`)."""
    text: str


NOT_SENT = NotSent(RECEIPTS[("dropped", "not_sent")])  # C11.2's drop of an applier that sent nothing: "Not sent"


@dataclass(frozen=True)
class Applier:
    apply: Callable[[Context, dict], Awaitable[NotSent | None]]  # the op's effect, awaited by the hold manager
    on_drop: Callable[[Context, dict], None] | None = None  # told of a hold that ended without taking effect
    drop_when_resolved: bool = True  # false: its target resolving leaves its hold, whose applier checks each item
    holds_target: bool = True  # false: its hold holds no item out of the stream, and its end returns none to it


HOLD_APPLIERS: dict[str, Applier] = {}


def apply_hold(ctx: Context, hold: dict) -> Awaitable[NotSent | None]:
    """`hold`'s effect, from its op's applier, for the hold manager to await: None, or a `NotSent` for a write that its
    applier sent nothing of. An op with no applier is a KeyError."""
    return HOLD_APPLIERS[hold["op"]].apply(ctx, hold)


def holds_target(op: str) -> bool:
    """Whether a hold of `op` may hold the items it names out of the stream while it waits (`Applier.holds_target`):
    an op that no entry names is taken to, as every op was before the flag, since its hold is dropped when it falls due
    and what it held must come back."""
    applier = HOLD_APPLIERS.get(op)
    return applier is None or applier.holds_target


def on_drop(ctx: Context, hold: dict) -> None:
    """Tell `hold`'s op that the hold ended without taking effect, when the op has a hook for it."""
    applier = HOLD_APPLIERS.get(hold["op"])
    if applier is not None and applier.on_drop is not None:
        applier.on_drop(ctx, hold)
