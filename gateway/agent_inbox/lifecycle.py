"""The item's lifecycle (design §4.7, §5.1, §5.3, §9.8; contracts C1.4, C1.5 and C2.6): the run of the unread stream
that an item's state puts it in, a change of state with its reason, the return to the stream, Mark read, and the counts
that sync and the event stream serve.

The gateway decides the stream (C1.1, CC-8), and these are its rules. No function here changes its argument: each
returns a copy, for the engine and the writes to store. Nothing here assumes that an item which left the stream stays
out of it: `reopen` brings any item back, and the store clears its `closed_at` when it does.
"""
import copy
from collections.abc import Iterable

from agent_inbox.clock import ts
from agent_inbox.vocab import REASONS, line

# C1.4's states, and the three that keep an item in its run of the unread stream. `refused` stays in its run only
# while its question is open (`stream_of`).
_STATES = frozenset({"open", "held", "sending", "answered", "awaiting_confirmation", "uncertain", "refused",
                     "not_applied", "resolved_elsewhere", "answered_on_discord", "defaulted", "policy", "marked_read",
                     "done_for_now", "cleared"})
RUN_STATES = frozenset({"open", "uncertain", "not_applied"})

# §4.7: a question or a prose chat that John marks read comes back to the stream once, 4 hours on, the stewards' own
# re-page rhythm; a notice never does.
MARK_READ_RETURN_S = 14400

# The part of a C1.5 text that quotes the item's default. A Positron item's reason never quotes its asker (C1.5, C1.6,
# C11.0), so for one this part is left out whole and the rest of the line stands as it is: `Default applied 17:00Z:
# hold; your B was not applied` becomes `Default applied 17:00Z; your B was not applied` (the coordinator's ruling on
# Task 3).
_DEFAULT_PART = ": {default}"


def stream_of(item: dict, *, question_open: bool = True) -> str | None:
    """The run of the unread stream that `item`'s state puts it in (C1.4): `blocking` when its `blocking.value` holds,
    else `rest`, for a state of RUN_STATES, and for `refused` while its question is open, which only the caller can
    tell (`question_open`); None, out of the stream, for every other state. Nothing else moves an item between the two
    runs: a time-sensitive item and an uncertain answer keep the one their blocking gives them (§4.5, §5.1)."""
    state = item["state"]
    if state in RUN_STATES or (state == "refused" and question_open):
        return "blocking" if item["blocking"]["value"] else "rest"
    return None


def close(item: dict, state: str, code: str, now: float, tz: str, *, variant: int = 0, **args: object) -> dict:
    """`item` in `state` for the reason `code` (C1.5), as a copy: its `stream` follows the new state (`stream_of`, its
    question taken as open), and its `reason` is `{code, text, at}`, stamped `now`. `uncertain`, `not_applied`,
    `refused` and `open` keep the item in its run, as `open` does with `not_sent_restart` when a restart dropped the
    item's hold (C1.4, §4.7); every other state takes it out of the stream.

    The text is the code's C1.5 text number `variant`, in the table's order (`vocab.REASONS`), filled from `args` by
    `vocab.line`; `{time}` is `now` unless `args` gives it, and prints as `HH:MM` in the zone `tz`. `reason.code` is the
    C1.5 code whatever the variant (C0.2). For a Positron item the part `: {default}` is left out, the only part of a
    C1.5 text that quotes the asker, so a default given is not printed (C1.6). A state outside C1.4 is a ValueError, a
    code outside C1.5 a KeyError, a variant that its code lacks an IndexError, and a placeholder with no value a
    KeyError."""
    if state not in _STATES:
        raise ValueError(f"not a state of C1.4: {state!r}")
    if variant < 0:  # the row refuses a variant past its end itself, but would take a negative one from its end
        raise IndexError(f"no variant {variant} of {code!r}: C1.5's texts are numbered from 0")
    template = REASONS[code][variant]
    if item["positron"]:
        template = template.replace(_DEFAULT_PART, "")
    out = copy.deepcopy(item)
    out["state"] = state
    out["stream"] = stream_of(out)
    out["reason"] = {"code": code, "text": line(template, tz, **{"time": ts(now), **args}), "at": ts(now)}
    return out


def reopen(item: dict, *, returned: bool = False) -> dict:
    """`item` back in its run of the unread stream, as a copy: state `open` with no reason (C1.4: back after an undo,
    an agent's new message, or Mark read's 4 hours). `marks.returned` says whether this is Mark read's return
    (`returned`), so the mark holds only while the item is back for that reason. A chat is no longer parked, since only
    a chat done for now is (C1.2, C1.4)."""
    out = copy.deepcopy(item)
    out.update(state="open", reason=None)
    out["marks"]["returned"] = returned
    if out["chat"] is not None:
        out["chat"]["parked"] = False
    out["stream"] = stream_of(out)
    return out


def mark_read(item: dict, now: float, tz: str, *, noise: bool) -> tuple[dict, float | None]:
    """`item` marked read, as a copy in state `marked_read` with the reason `Marked read`, or `Noise` for Not a question
    (`noise`, §6.10); and when it comes back to the stream: 4 hours on for a question or a prose chat, which its session
    still waits on (§4.7), None for a notice, which never returns."""
    out = close(item, "marked_read", "noise" if noise else "marked_read", now, tz)
    return out, None if item["kind"] == "notice" else now + MARK_READ_RETURN_S


def counts(items: Iterable[dict], unreachable: set[str]) -> dict:
    """C2.6's counts over `items`, from each item's stored `stream`, never from its state (C1.1): `unread`, every row of
    the unread stream, those on unreachable hosts included; `blocking` and `rest`, each run's rows; `badge`, the rows
    that are blocking or time-sensitive on a host not in `unreachable` (§5.3, §9.8); `check`, the rows in state
    `uncertain`; and `unreachable`, the number of rows of each host in `unreachable` that has any, by host. The keys are
    in C2.4's order. A stream outside the two runs is a KeyError."""
    runs = {"blocking": 0, "rest": 0}
    badge = check = 0
    away: dict[str, int] = {}
    for item in items:
        if item["stream"] is None:
            continue
        runs[item["stream"]] += 1
        if item["state"] == "uncertain":
            check += 1
        host = item["asker"]["host"]
        if host in unreachable:
            away[host] = away.get(host, 0) + 1
        elif item["blocking"]["value"] or item["time_sensitive"]["value"]:
            badge += 1
    return {"unread": runs["blocking"] + runs["rest"], **runs, "badge": badge, "check": check,
            "unreachable": dict(sorted(away.items()))}
