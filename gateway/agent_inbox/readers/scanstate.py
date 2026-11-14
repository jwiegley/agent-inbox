"""The scanner's state (design §8.2 and §12.2 item 1; contracts C1.2 and C8.10): `director/state.json`, read and never
written.

The scanner writes the file whole: it writes the text to a temporary file beside it and renames that over it
(`write_state`, since KP4), so a read finds the file of the pass before or the new one, and never half of either. A
read that does not parse still leaves the last good view standing, and the file's stamp is recorded only for a read
that parsed, so the next poll reads the file again. Five parts of it are kept:

- the pass result, `last_full_monitor_pass`, whose pages are the items `deliver_attention` builds from it, so a page
  that Discord failed to take is here as well as one it took, each keyed as the scanner keys it, the pages of its
  `held_keys`, the keys the scanner withheld, among them;
- the pass's `recovery_holds`, every hold the scanner carries, paged or not, each as the key of the page it is the
  hold of (`PassResult.holds`), by which a held page stands while its hold does (C8.10);
- `attention_delivery`, the receipts of the pages Discord confirmed, each kept to the five fields reconciliation reads
  and its text never kept;
- `progress_watch`, when each session's pane last changed;
- `session_limit_continue_jobs`, when the scanner means to continue each session that met its usage limit (C3.8's
  Limited): of a job only its `where` and its `scheduled_for`.

A page's text is kept as the scanner wrote it; the shaper sanitizes it at ingestion, before it shapes or assesses
anything (§12.2 item 2). The scanner writes its times as `datetime.now().isoformat(timespec="seconds")`, naive and in
hera's zone, so they are read in the zone the caller names; a limit job's time names its own offset."""
import hashlib
import json
import os
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from agent_inbox.clock import carried, zoned_seconds

HERA = "hera"
_HERA_SEGMENTS = ("local", "local_scan", "steward")  # the first segment of a `where` that is hera's own
_STALL_DETAIL = "No meaningful pane progress for the policy threshold."  # `deliver_attention`'s detail for a stall
_STATUS_ERROR = "session status is error"  # what the scanner records for a session in error, before it restarts it
_RECOVERED = ("Continue", "errored-session recovery")  # the action and reason it records once the restart has worked
_QUESTION_IDS = ("observation_id", "question_id", "discussion_id")  # what a question entry may carry, `where` aside
# What the scanner adds to a hold's reason to make the detail of its `held_keys` entry (its `withhold`; C8.10)
HOLD_TAIL = "; answer or recover it in the session."


@dataclass(frozen=True)
class Page:
    key: str  # the scanner's dedupe key, 64 hex
    item_id: str  # `page:` and the key's first 32 hex (C0.5)
    where: str  # `local/<title>`, `<remote>/<title>`, `steward`, or the `where` of an error
    host: str  # `host_of(where)`
    kind: str  # question, stall, steward, held or error
    # the question, or the scanner's own line for a stall, a stale steward STATUS, a withheld key or an error
    detail: str
    session_id: str  # the agent-deck id the scanner keyed the page by; "" where `where` is no monitored location
    question_id: str | None  # the router's card, for a question it registered
    discussion_id: str | None  # the discussion store's, for a question it opened a discussion for
    # The agent-deck id of the session whose location `where` is or lies under (`_owner`), "" for none: the scanner keys
    # an error at a session's sub-location (`/restart`, `/attach`, `/direct-capture`) with identity "", and the page is
    # that session's all the same (the whole-branch review's F10).
    owner: str = ""


@dataclass(frozen=True)
class PassResult:
    started_at: float  # Unix seconds
    completed_at: float
    # questions, stalls, stale steward STATUS lines, held keys, then errors: `deliver_attention`'s order
    pages: tuple[Page, ...]
    failed_hosts: frozenset[str]  # the hosts the pass could not list (`_lists_a_host`)
    failed_locations: frozenset[str]  # the `where` of every other error
    question_locations: frozenset[str]  # the `where` of every question, whatever became of its page
    session_ids: dict[str, str]  # each `where` the pass monitored, and the agent-deck id of its session
    # The keys of the held pages whose holds the pass's `recovery_holds` carries (`_holds`), a hold that is settling
    # or not paged among them; None for a `recovery_holds` out of its form, which says nothing of any hold (C8.10).
    holds: frozenset[str] | None = frozenset()


@dataclass(frozen=True)
class Receipt:
    key: str  # the page's dedupe key
    kind: str
    where: str
    question_id: str | None
    discussion_id: str | None
    sent_at: float  # Unix seconds, when Discord confirmed the page


@dataclass(frozen=True)
class StateView:
    mtime_ns: int  # of the file this was read from
    pass_result: PassResult | None  # None for a file that holds no pass yet
    receipts: dict[str, Receipt]  # by dedupe key
    progress: dict[str, float]  # each `where` to its `last_change_epoch`
    # each `where` of `session_limit_continue_jobs` to its jobs' `scheduled_for` times, ascending, past ones included
    limit_jobs: dict[str, tuple[float, ...]] = field(default_factory=dict)


def dedupe_key(identity: str, item: dict) -> str:
    """The scanner's key for an attention item, as `deliver_attention` makes it: the SHA-256, in hex, of `[identity,
    item]` as json.dumps writes it with sorted keys, its default separators and its ASCII escapes. `identity` is the
    session's agent-deck id, "" where the item's `where` names no session; `item` is what the scanner hashes (see
    `_page`)."""
    return hashlib.sha256(json.dumps([identity, item], sort_keys=True).encode()).hexdigest()


def host_of(where: str) -> str:
    """The host a `where` belongs to: hera for `local/<title>`, `local_scan` and `steward`, otherwise the first
    segment."""
    first = where.split("/", 1)[0]
    return HERA if first in _HERA_SEGMENTS else first


def _lists_a_host(where: str) -> bool:
    """Whether an error at `where` says that a host's sessions could not be listed, as against trouble with one session:
    `local_scan` for hera, and for a remote `<host>/list` (agent-deck's own listing) and `<host>/fallback` with whatever
    is under it (the direct ssh listing's errors, `<host>/fallback/<binary>`)."""
    if where == "local_scan":
        return True
    rest = where.partition("/")[2]
    return host_of(where) != HERA and (rest in ("list", "fallback") or rest.startswith("fallback/"))


def names_a_session(where: str) -> bool:
    """Whether `where` is a session's location or lies under one, as the scanner names them: `local/<title>` and
    `<remote>/<title>`, with what it puts under them (`/restart`, `/attach`, the `direct-` steps), as against the
    wheres that name no session: the scanner's own and a host's, with no `/` (`local_scan`, `steward`,
    `inbox_initial`), a host's listing (`<host>/list`, `<host>/fallback...`, `_lists_a_host`) and a steward's conductor
    (`steward/conductor-<name>`), whose session the engine finds by the steward's name."""
    first, _, rest = where.partition("/")
    return bool(rest) and first != "steward" and not _lists_a_host(where)


def _owner(where: str, session_ids: dict[str, str]) -> str:
    """The agent-deck id of the session whose location `where` is or lies under: the longest key of the pass's
    `session_ids` that `where` equals or that it begins with and a `/` (`local/<title>/restart` lies under
    `local/<title>`, `local/ares-pipeline` under no `local/ares`), "" for none."""
    owning = [key for key in session_ids if where == key or where.startswith(key + "/")]
    return session_ids[max(owning, key=len)] if owning else ""


def host_clean(p: PassResult, host: str) -> bool:
    """Whether the pass listed `host` without error: none at `local_scan` for hera, none at `<host>/fallback...` or
    `<host>/list` for a remote. A host that is not clean withdraws nothing (§4.8)."""
    return host not in p.failed_hosts


def location_clean(p: PassResult, where: str) -> bool:
    """Whether the pass read the session at `where` cleanly: its host is clean and no error was recorded at `where` or
    under it (`<where>/direct-capture`, `<where>/restart`). An error at `where` itself counts: the scanner skips a
    remote session in error that pass, so the session's pane was not read and a question missing from it is no
    evidence. A name that only begins like `where` (`local/ares` and `local/ares-pipeline`) is another location."""
    return host_clean(p, host_of(where)) and not any(
        failed == where or failed.startswith(where + "/") for failed in p.failed_locations)


def location_read(p: PassResult, where: str) -> bool:
    """Whether the pass monitored the session at `where` and read it cleanly: `where` is among the locations the pass
    names a session for (`session_ids`), and `location_clean`. For a reader that takes the pass's silence about a
    location as evidence that nothing was there to page, as the decision-89 signal does (C8.11): a pass that never
    looked at the location says nothing of it, though it recorded no error there."""
    return where in p.session_ids and location_clean(p, where)


def _objects(raw: dict, name: str, *, required: bool = True) -> list[dict]:
    """The list of JSON objects that `raw` holds under `name`; a ValueError where it holds anything else, or nothing and
    `required`. The scanner starts a pass with every list but `steward_alerts` and `held_keys`, which it reads with
    `.get`."""
    value = raw.get(name)
    if value is None and not required:
        return []
    if not isinstance(value, list) or not all(isinstance(entry, dict) for entry in value):
        raise ValueError(f"a pass's {name} is a list of objects")
    return value


def _text(entry: dict, name: str) -> str:
    value = entry.get(name)
    if not isinstance(value, str):
        raise ValueError(f"{name} is text")
    return value


def _epoch(text: object, zone: ZoneInfo) -> float:
    """Unix seconds for a time as the scanner writes it: naive, so in `zone`; one that names its offset keeps it."""
    if not isinstance(text, str):
        raise ValueError("a time is text")
    when = datetime.fromisoformat(text)
    return (when if when.tzinfo else when.replace(tzinfo=zone)).timestamp()


def _session_ids(raw: object) -> dict[str, str]:
    if raw is None:  # the scanner reads it with `.get(..., {})`
        return {}
    if not isinstance(raw, dict) or not all(isinstance(session_id, str) for session_id in raw.values()):
        raise ValueError("a pass's session_ids maps each where to a session id")
    return dict(raw)


def _page(item: dict, session_ids: dict[str, str]) -> Page:
    """The page for `item`, keyed as `deliver_attention` keys it: by the session's identity and the item itself, or for
    an item that carries an `observation_id`, a question the scanner held unverified, by its `where`, `kind` and
    `observation_id` alone, so that the page keeps its key while the held text and ids under it change. A held key's
    item carries its hold's `since`, hashed as the text it is and never parsed, so that each hold is a page of its
    own (C8.10). Its owner is the session whose location its `where` is or lies under (`_owner`)."""
    where = item["where"]
    identity = session_ids.get(where, "")
    keyed = {name: item[name] for name in ("where", "kind", "observation_id")} if item.get("observation_id") else item
    key = dedupe_key(identity, keyed)
    return Page(key, "page:" + key[:32], where, host_of(where), item["kind"], item["detail"], identity,
                item.get("question_id") or None, item.get("discussion_id") or None, _owner(where, session_ids))


def _holds(raw: object, session_ids: dict[str, str]) -> frozenset[str] | None:
    """The holds of a pass's `recovery_holds`, `raw`, each as the key of the held page it is the hold of (C8.10): for
    the entry `<where>|<key>`, the `where` ending at the first bar, with `{"reason", "since"}`, the key of the item
    `{"where", "kind": "held", "detail": <reason> + HOLD_TAIL, "since"}` under the pass's identity for that `where`,
    which is the key of its `held_keys` entry's page in every pass that pages it. None of them for a pass with no
    `recovery_holds`, as the scanner reads one. None, no evidence of any hold, for anything but an object whose every
    value is an object with text `reason` and `since`: a hold that cannot be read has not been shown to have ended."""
    if raw is None:
        return frozenset()
    if not isinstance(raw, dict):
        return None
    keys = set()
    for name, entry in raw.items():
        reason, since = (entry.get("reason"), entry.get("since")) if isinstance(entry, dict) else (None, None)
        if not (isinstance(reason, str) and isinstance(since, str)):
            return None
        where = name.partition("|")[0]
        keys.add(dedupe_key(session_ids.get(where, ""),
                            {"where": where, "kind": "held", "detail": reason + HOLD_TAIL, "since": since}))
    return frozenset(keys)


def _pass(raw: object, zone: ZoneInfo) -> PassResult:
    if not isinstance(raw, dict):
        raise ValueError("a pass is a JSON object")
    session_ids = _session_ids(raw.get("session_ids"))
    items: list[dict] = []  # what `deliver_attention` lists to deliver, in its order
    for entry in _objects(raw, "questions"):
        ids = {name: _text(entry, name) for name in _QUESTION_IDS if entry.get(name)}  # kept only when it has one
        items.append({"where": _text(entry, "where"), "kind": "question", "detail": _text(entry, "question"), **ids})
    question_locations = frozenset(item["where"] for item in items)
    items.extend({"where": _text(entry, "where"), "kind": "stall", "detail": _STALL_DETAIL}
                 for entry in _objects(raw, "stalled_sessions"))
    for alert in _objects(raw, "steward_alerts", required=False):  # ready-made items, hashed as they stand
        for name in ("where", "kind", "detail"):
            _text(alert, name)
        items.append(alert)
    # A held key, less its `key`, which `deliver_attention` leaves out of what it hashes (C8.10).
    items.extend({"where": _text(entry, "where"), "kind": "held", "detail": _text(entry, "detail"),
                  "since": _text(entry, "since")} for entry in _objects(raw, "held_keys", required=False))
    recovered = {action["where"] for action in _objects(raw, "actions")
                 if isinstance(action.get("where"), str) and (action.get("action"), action.get("reason")) == _RECOVERED}
    errors = [(_text(entry, "where"), _text(entry, "error")) for entry in _objects(raw, "errors")]
    items.extend({"where": where, "kind": "error", "detail": text} for where, text in errors
                 if not (where in recovered and text == _STATUS_ERROR))
    return PassResult(
        started_at=_epoch(raw.get("timestamp"), zone), completed_at=_epoch(raw.get("completed_at"), zone),
        pages=tuple(_page(item, session_ids) for item in items),
        failed_hosts=frozenset(host_of(where) for where, _ in errors if _lists_a_host(where)),
        failed_locations=frozenset(where for where, _ in errors if not _lists_a_host(where)),
        question_locations=question_locations, session_ids=session_ids,
        holds=_holds(raw.get("recovery_holds"), session_ids))


def parse_pass(raw: dict, tz: str) -> PassResult:
    """The pass result `raw`, a `last_full_monitor_pass`, read as `deliver_attention` reads it: a page for each of its
    questions, stalls, stale steward STATUS lines, held keys and errors, in that order, keyed as the scanner keys it;
    the one error the scanner drops, a `session status is error` for a session that a `Continue` action of the same
    pass recovered, is no page. Its times are read in `tz`.

    `failed_hosts` and `failed_locations` come from every error, the recovered one too: the first holds the host of
    each error that says a host could not be listed (`_lists_a_host`), the second the `where` of all the others.
    `holds` comes from `recovery_holds` (`_holds`). A pass that is not what the scanner writes is a ValueError, a
    `held_keys` out of its form among the rest; a `recovery_holds` out of its form alone is none, and leaves the
    pass read with `holds` None (C8.10)."""
    return _pass(raw, ZoneInfo(tz))


def _receipt(entry: object, zone: ZoneInfo, key: str) -> Receipt | None:
    """A receipt, kept to its five fields; None for an entry that lacks one of them or has it in another shape, such as a
    receipt written by hand, which has no `sent_at` (the live file holds one): the scanner's history is no place to fail
    a whole read."""
    if not isinstance(entry, dict):
        return None
    kind, where = entry.get("kind"), entry.get("where")
    question_id, discussion_id = entry.get("question_id"), entry.get("discussion_id")
    try:
        sent_at = _epoch(entry.get("sent_at"), zone)
    except ValueError:
        return None
    if not (isinstance(kind, str) and isinstance(where, str)
            and all(page_id is None or isinstance(page_id, str) for page_id in (question_id, discussion_id))):
        return None
    return Receipt(key, kind, where, question_id or None, discussion_id or None, sent_at)


def _section(raw: dict, name: str) -> dict:
    value = raw.get(name)
    if value is None:
        return {}
    if not isinstance(value, dict):
        raise ValueError(f"{name} is a JSON object")
    return value


def _seconds(value: object) -> float | None:
    """A JSON number as a float, when it is a time that C0.3 can carry (`clock.carried`); None for anything else: a
    bool, text, an integer too large for a float, a NaN or an infinity, which Python's JSON reads, or an epoch out of
    all reason, as one in milliseconds is."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    try:
        return carried(float(value))
    except OverflowError:
        return None


def _limit_jobs(jobs: dict) -> dict[str, tuple[float, ...]]:
    """Each `where` of the scanner's limit jobs (keyed `<where>|<slot>`) with its jobs' `scheduled_for` times,
    ascending. Of a job only those two fields are read; one whose `where` is no text, or whose time is no time that
    names its offset and that C0.3 can carry (`clock.zoned_seconds`, as the catalog reads a time), is left out."""
    times: dict[str, list[float]] = {}
    for job in jobs.values():
        if not isinstance(job, dict):
            continue
        where, at = job.get("where"), zoned_seconds(job.get("scheduled_for"))
        if isinstance(where, str) and at is not None:
            times.setdefault(where, []).append(at)
    return {where: tuple(sorted(found)) for where, found in times.items()}


def parse_view(raw: object, mtime_ns: int, tz: str) -> StateView:
    """The view of a parsed state.json: its pass (None where the file holds none yet), its receipts, its progress and
    its limit jobs. A pass that is present and cannot be read, or a section that is no object, is a ValueError; a
    receipt, a progress entry or a limit job that cannot be read is left out, and the others are kept: a progress
    entry's `last_change_epoch` and a limit job's `scheduled_for` are kept only as times that C0.3 can carry."""
    if not isinstance(raw, dict):
        raise ValueError("state.json is a JSON object")
    zone = ZoneInfo(tz)
    receipts = {key: receipt for key, entry in _section(raw, "attention_delivery").items()
                if (receipt := _receipt(entry, zone, key)) is not None}
    progress = {where: seconds for where, entry in _section(raw, "progress_watch").items()
                if isinstance(entry, dict) and (seconds := _seconds(entry.get("last_change_epoch"))) is not None}
    pass_result = _pass(raw["last_full_monitor_pass"], zone) if "last_full_monitor_pass" in raw else None
    limit_jobs = _limit_jobs(_section(raw, "session_limit_continue_jobs"))
    return StateView(mtime_ns, pass_result, receipts, progress, limit_jobs)


class StateReader:
    """state.json, read when its stamp moves. `status` is `ok` while the file is the one last read, or has just been
    read; `stale` while the last read failed but an earlier one did not (`last_good` is that earlier view); and
    `unreadable` while no read has yet succeeded, as before the first. The stamp is the file's `(st_mtime_ns, st_size)`,
    taken from the handle before the file is read, so a save that lands during or after the read changes it and is
    read next time, never missed. A read opens the file read-only, reads it whole, and parses about a megabyte in a few
    milliseconds; it never waits."""

    def __init__(self, path: Path, tz: str) -> None:
        ZoneInfo(tz)  # a zone that does not exist fails here, and is not mistaken for a bad file in each read
        self._path, self._tz = path, tz
        self._stamp: tuple[int, int] | None = None  # the stamp of the read that produced `last_good`
        self.status = "unreadable"
        self.last_good: StateView | None = None

    def read(self) -> StateView | None:
        """A new view when the file's stamp is not the one last read and it parsed; None when the stamp has not moved,
        and when the file could not be read or parsed (`status` then says whether there is a `last_good` to go on
        with). A failed read records no stamp, so the next poll reads the file again."""
        try:
            with self._path.open("rb") as handle:
                info = os.fstat(handle.fileno())
                stamp = (info.st_mtime_ns, info.st_size)
                if stamp == self._stamp:
                    self.status = "ok"
                    return None
                view = parse_view(json.loads(handle.read()), info.st_mtime_ns, self._tz)
        except (OSError, ValueError, TypeError, RecursionError):  # no file, half a file, or not the scanner's file
            self.status = "stale" if self.last_good is not None else "unreadable"
            return None
        self._stamp, self.last_good, self.status = stamp, view, "ok"
        return view
