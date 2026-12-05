"""The fleet collector (design §10, §12.2 item 8; contracts C3.7, C3.8, CC-51): the one snapshot that `GET /v1/fleet`
serves, of every host, session, conductor, steward and topic, and `fleet_rev`, which counts its changes.

The collector's own loop (`run`) reads agent-mail alone: the topics every 60 s and hera's mail pause every 300 s
(PERIODS), the two periods the snapshot's `sources` name. The engine feeds it each tick's stewards' files and scanner
state (`feed`); the catalog, the store and the mail reader are read as they stand whenever a snapshot is built
(`refresh`): at the end of each tick, after each read of agent-mail, and at each `GET /v1/fleet` (the coordinator's
ruling 23 of phase 2B). A build awaits nothing and writes nothing: it is made whole, in memory, from one read of the
store's open items and one of its chats' ids.

`fleet_rev` is 0 before the first build, 1 at it, and one more at each build whose content (`content_of`) differs from
the last build's: everything but `at`, the `as_of` of a source, a host or a session, and a session's
`last_activity_at`. So a session's activity and a listing that finds nothing new move nothing, and the passing of time
moves it only where a value turns on it, a steward's `stale` and a limit's reset time (C3.7). Each move wakes the
event streams (`Bus.notify`), which send its `fleet` frame (CC-52; `api.reads`).

Every string that a session, a steward or agent-mail wrote is served through the sanitizer (§12.2 item 2; C0.4), a
purpose then cut at PURPOSE_MOST. A session's word and reason are C3.8's (`shape.fleet.word_of`), fixed text that
quotes nothing a session wrote; the snapshot holds no said line, no doing text and no last response of any session,
and every title whole with `positron` marked (C1.6; ruling 5 of phase 2B). Nothing of it is logged.

No time that a reader hands on can fail a build (F2 and M25 of the dashboard's whole-branch review). The readers keep
only a time that C0.3 can carry (`clock.carried`), and the collector holds to that by itself: a time it cannot carry
is served as no time (`_time`), so that its row is served without it and every other row whole. A STATUS so stamped
is out of its form (`_status`), a pause so stamped is no pause, a limit's reset and a pane's last change so timed take
their rows' second lines (C3.8), a decision so stamped is no line the reader keeps, and a DIGEST.md whose mtime is
such a time is one that cannot be read.

A steward's detail (`steward_detail`; CC-55) is that steward's Conductor as the snapshot serves it, with what the
snapshot leaves out of the files held: TOPIC.md's members and the newest of DECISIONS.md's lines. DIGEST.md is in no
snapshot and is read by no build: the detail reads it, bounded and off the event loop, only when it is asked for, and
serves it cut at DIGEST_MOST."""
import asyncio
import json
import sqlite3
from collections.abc import Awaitable, Callable, Iterable
from pathlib import Path
from typing import TYPE_CHECKING

from agent_inbox.clock import carried, is_timestamp, parse_ts, ts
from agent_inbox.executors.conductor import conductor_name_of, session_of_conductor
from agent_inbox.ids import STEWARD
from agent_inbox.logrule import log_event
from agent_inbox.model import CLOSED_STATES
from agent_inbox.readers.agentmail import CHANNELS_PERIOD_S, DOCTOR_PERIOD_S, Channel, MailReader
from agent_inbox.readers.catalog import (CONDUCTOR_PERIOD_S, LOCAL_PERIOD_S, REMOTE_PERIOD_S, HostState, Session,
                                         is_positron)
from agent_inbox.readers.said import SaidReader
from agent_inbox.readers.scanstate import HERA, StateView
from agent_inbox.readers.stewards import Decision, StewardFiles, StewardStatus, read_digest, ready, stale
from agent_inbox.sanitize import cut, cut_bytes, sanitize
from agent_inbox.shape.fleet import Around, goal_block, limit_at, location, stalled, word_of
from agent_inbox.sources import Snapshot
from agent_inbox.store import open_items

if TYPE_CHECKING:  # the context holds its collector, so its module is imported only for the annotations
    from agent_inbox.context import Context

# C3.7's `sources`: each one's refresh period, in seconds. The stewards' files are checked with each of hera's rounds;
# the collector's loop reads `channels` and `mail_doctor` by theirs.
PERIODS = {"conductors": CONDUCTOR_PERIOD_S, "stewards": LOCAL_PERIOD_S, "channels": CHANNELS_PERIOD_S,
           "mail_doctor": DOCTOR_PERIOD_S}
PURPOSE_MOST = 500  # CC-24: the most characters of a steward's purpose that is served
DIGEST_MOST = 32 * 1024  # CC-24: the most bytes of UTF-8 of a steward's DIGEST.md that are served
DECISIONS_MOST = 5  # CC-24: the most decisions that a steward's detail serves, its newest
DIRECTOR = "director"  # the director's conductor; a steward's is named by C0.5's `<steward>` (CC-22)
_RUNNING = ("running", "waiting", "idle")  # the statuses of a conductor's session that agent-deck calls running
_ASKING = ("poll", "yesno", "chat")  # C3.8: the kinds of an item that asks John something
_CARD_FLIGHT_S = 3600.0  # `_cards_closed` looks no further back than this before the oldest listing for a card that
# left the stream, held or with its answer on its way, and closed after that listing
_SESSION_TIMES = ("as_of", "last_activity_at")  # of a Session, what the revision ignores
_sleep = asyncio.sleep  # the loop's wait between rounds (`_every`): a name of its own, so that a test can read the wait


def content_of(snapshot: dict) -> dict:
    """What of `snapshot` the revision counts (CC-51): the snapshot without `fleet_rev`, `at`, each source's, host's
    and session's `as_of`, and each session's `last_activity_at`. The snapshot is left as it is."""
    return {"sources": {name: _without(source, ("as_of",)) for name, source in snapshot["sources"].items()},
            "hosts": [_without(host, ("as_of",)) for host in snapshot["hosts"]],
            "sessions": [_without(row, _SESSION_TIMES) for row in snapshot["sessions"]],
            "conductors": snapshot["conductors"], "topics": snapshot["topics"]}


def _cards_closed(db: sqlite3.Connection, since: float) -> dict[str, float]:
    """By session id, when the last of its cards to close did: the `qna:` items in one of C1.4's closed states,
    answered by any route or in the pane among them, by their reason's `at`, the moment of the close. A card marked
    read is not closed, its menu standing in the pane. Only the cards that left the stream no earlier than
    _CARD_FLIGHT_S before `since` are read, the oldest listing that a close is to be compared with, so that the
    history is not: a card leaves the stream, held or with its answer on its way, seconds or minutes before it
    closes. A reason with no time that C0.3 can carry is passed over."""
    rows = db.execute("SELECT session_id, json_extract(data, '$.reason.at') AS at FROM items WHERE id >= 'qna:' "
                      "AND id < 'qna;' AND session_id IS NOT NULL AND closed_at >= ? "
                      "AND state IN (SELECT value FROM json_each(?))",
                      (since - _CARD_FLIGHT_S, json.dumps(sorted(CLOSED_STATES))))
    closed: dict[str, float] = {}
    for row in rows:
        if isinstance(row["at"], str) and is_timestamp(row["at"]):
            closed[row["session_id"]] = max(parse_ts(row["at"]), closed.get(row["session_id"], 0.0))
    return closed


def _without(row: dict, names: tuple[str, ...]) -> dict:
    return {key: value for key, value in row.items() if key not in names}


def _time(t: float | None) -> str | None:
    """`t` as C0.3's timestamp; None for a time not known, and for one that C0.3 cannot carry (`clock.carried`),
    whatever reader handed it on."""
    kept = carried(t)
    return None if kept is None else ts(kept)


def _status(files: StewardFiles | None) -> StewardStatus | None:
    """STATUS's line of the steward's files as held; None for no files, for no line, and for a line whose stamp C0.3
    cannot carry, which is out of its form (C3.7)."""
    status = None if files is None else files.status
    return None if status is None or carried(status.stamp) is None else status


def _text(value: str | None) -> str | None:
    """What agent-deck listed of a session, or a steward wrote in a decision's line, sanitized; None for none."""
    return None if value is None else sanitize(value)


def _decision(decision: Decision) -> dict:
    """C3.7's decision of one of DECISIONS.md's lines as the reader kept it: its `D-<n>`; its stamp; its q-id and its
    letter, each None where the line gives `-`; its option's text; `by`, the kind of its `by:` field (C8.5); and
    `who`, that field. Each word of the steward's is sanitized, the q-id and the letter too, which the reader keeps
    as whatever word stands in their place."""
    return {"decision": f"D-{decision.n}", "at": ts(decision.at), "q_id": _text(decision.q_id),
            "letter": _text(decision.letter), "option": sanitize(decision.option), "by": decision.who_kind,
            "who": sanitize(decision.who)}


def _digest(steward_dir: Path) -> dict | None:
    """C3.7's `digest` of the steward whose directory is `steward_dir`: its DIGEST.md, read now
    (`readers.stewards.read_digest`), sanitized and then cut at DIGEST_MOST bytes (`sanitize.cut_bytes`); `at` the
    file's mtime; `truncated` when that cut it, and when the file is longer than the read's own bound, however little
    of what was read is left. None when there is no such file to read, or its bytes are no text, or its mtime is no
    time that C0.3 can carry. Called off the event loop: the read may take a megabyte."""
    read = read_digest(steward_dir)
    at = None if read is None else _time(read.mtime)
    if at is None:
        return None
    text, shortened = cut_bytes(sanitize(read.text), DIGEST_MOST)
    return {"text": text, "at": at, "truncated": shortened or not read.whole}


def _shown(session: Session | None) -> Session | None:
    """A conductor's picked session, when the snapshot lists it: None for no pick and for one that agent-deck lists
    `archived`, which `sessions` leaves out, so that no Conductor's `session_id` or `chat_id` names a session the
    snapshot does not hold (M20 of the dashboard's whole-branch review). The pick itself is not made again among the
    sessions shown: it is the conductor route's own, and a Conductor that named another session than that route
    types into would point the app at a chat whose sends go elsewhere."""
    return None if session is None or session.archived else session


def _role_of(name: str) -> str | None:
    """The role of the conductor named `name` (CC-22): `director`, `steward` for C0.5's `<steward>`, and None for any
    other conductor, which is no Conductor (ruling 6 of phase 2B)."""
    if name == DIRECTOR:
        return "director"
    return "steward" if STEWARD.fullmatch(name) else None


def _goals(reader: object | None) -> dict:
    """What the reader of the sessions' own records last witnessed of each session's goal, by session id
    (`readers.pinative.PiNative.goals`); none with no reader, with one that says none, and where it fails: the
    fleet is served all the same, its rows without a goal."""
    said = getattr(reader, "goals", None)
    if not callable(said):
        return {}
    try:
        found = said()
    except Exception as error:
        log_event("fleet.goals_failed", error=type(error).__name__.lower())
        return {}
    return found if isinstance(found, dict) else {}


class FleetCollector:
    """C3.7's snapshot, built from what the engine last fed and what the context's catalog, store and mail reader
    hold; and its revision. The context's catalog, sources and runners are read when they are used, never kept, since
    whoever made the context may give it others."""

    def __init__(self, ctx: Context) -> None:
        self._ctx = ctx
        self.mail = MailReader(ctx)  # the topics and hera's mail pause (C3.7)
        self.said = SaidReader(ctx)  # the sessions' last responses, for the two session reads (CC-53, CC-54)
        self.rev = 0  # `fleet_rev`: 0 before the first build
        self._began = ctx.clock.now()  # when it was made: hera's `since` until hera's first listing (`_build`)
        self._fed = False  # whether a tick has fed it
        self._stewards: dict[str, StewardFiles] = {}  # the stewards' files held, and when they were read
        self._stewards_at: float | None = None
        self._state: StateView | None = None  # the scanner's state, as the last tick read it
        self._content: dict | None = None  # the last build's content

    def feed(self, snap: Snapshot) -> None:
        """Take a tick's snapshot: its stewards' files, as of its time, and its scanner state; then build, at the
        clock's time as every build is. The tick's own time, when it began, is its stewards' `as_of` and nothing else:
        a build at it would be behind any read that landed during the tick, and a value that turns on the time, a
        steward's `stale` or a limit's reset, would turn, turn back at the tick's end and turn again at the next, the
        revision moving three times for the one change (M6 and M26 of the dashboard's whole-branch review)."""
        self._fed = True
        self._stewards, self._stewards_at, self._state = snap.stewards, snap.now, snap.state
        self.refresh(self._ctx.clock.now())

    def refresh(self, now: float) -> dict:
        """C3.7's snapshot at `now`, from what is held, the catalog, the store and the mail reader. `rev` is one more,
        and the streams are woken, when its content differs from the last build's; the first build is revision 1."""
        body = self._build(now)
        content = content_of(body)
        if content != self._content:
            self._content = content
            self.rev += 1
            self._ctx.bus.notify()
        return {"fleet_rev": self.rev, **body}

    async def run(self, stop: asyncio.Event) -> None:
        """Read agent-mail until `stop` is set, or this is cancelled: its `channels` every 60 s and its `doctor` every
        300 s (PERIODS), each as soon as this starts and each followed by a build at the clock's time (`_every`). At
        the end a call in flight is cancelled, which kills its child, and so are the said reads still running
        (`SaidReader.aclose`)."""
        rounds = (("channels", self.mail.refresh_channels), ("mail_doctor", self.mail.refresh_doctor))
        tasks = [asyncio.create_task(self._every(source, read)) for source, read in rounds]
        try:
            await stop.wait()
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            await self.said.aclose()

    async def _every(self, source: str, read: Callable[[], Awaitable[None]]) -> None:
        """Read `source`, one of PERIODS, and build, over and over, each round starting one period after the one
        before it started, or at once if that one ran longer (as `readers.catalog._every`). A read that agent-mail
        failed is no failed round: the mail reader keeps what it had, and health says so (C10.1). A round that
        raises, its runner or its build, is logged as `fleet.refresh_failed` with its source and the error's class,
        never its text, and the next one tries again."""
        loop = asyncio.get_running_loop()
        while True:
            started = loop.time()
            try:
                await read()
                self.refresh(self._ctx.clock.now())
            except Exception as error:
                log_event("fleet.refresh_failed", source=source, error=type(error).__name__.lower())
            await _sleep(max(0.0, PERIODS[source] - (loop.time() - started)))

    async def snapshot(self, now: float) -> dict:
        """`refresh(now)`, for a read. Once a tick has fed the collector it serves the tick's stewards' files and
        reads none. Before the first tick each call takes them anew, as slice 1's route did: read through the
        engine's sources (`Sources.stewards`), off the event loop, as of `now`, while `conductor status` names a
        steward and the context has sources; else none at all, as of no time, whatever an earlier call read."""
        if not self._fed:
            catalog, sources = self._ctx.catalog, self._ctx.sources
            named = catalog is not None and any(STEWARD.fullmatch(name) for name in catalog.conductors())
            read = await sources.stewards() if named and sources is not None else None
            if not self._fed:  # a tick that fed it while the files were read stands
                self._stewards, self._stewards_at = ({}, None) if read is None else (read, now)
        return self.refresh(now)

    async def session_row(self, session_id: str, now: float) -> dict | None:
        """The Session of `session_id` in `snapshot(now)`; None for a session not listed, an archived one included."""
        body = await self.snapshot(now)
        return next((row for row in body["sessions"] if row["id"] == session_id), None)

    async def conductor_row(self, name: str, now: float) -> dict | None:
        """The Conductor named `name` in `snapshot(now)`; None for a name that is none's."""
        body = await self.snapshot(now)
        return next((row for row in body["conductors"] if row["name"] == name), None)

    async def steward_detail(self, name: str, now: float, *, digest: bool) -> dict | None:
        """C3.7's detail of the steward named `name` (CC-55), its keys in C3.7's order; None unless `name` is C0.5's
        `<steward>` and `conductor status` names it, so that the director and any other conductor have none.

        `conductor` is its Conductor in `snapshot(now)`. `members` and `decisions` are of its files as that snapshot
        held them: the rows of TOPIC.md's Members table, each cell sanitized, and the last DECISIONS_MOST of the lines
        the reader keeps of DECISIONS.md, the last first (`_decision`), a line whose stamp C0.3 cannot carry being
        none of them; none of either for a steward whose files are not held. `digest` is None unless it is asked for:
        then DIGEST.md, read in that steward's directory off the event loop (`_digest`), None when it cannot be read
        and for a steward whose files are not held."""
        conductor = await self.conductor_row(name, now) if STEWARD.fullmatch(name) else None
        if conductor is None:
            return None
        files = self._stewards.get(name)  # the snapshot's own: nothing has run since it was built
        members = () if files is None else files.members
        stamped = [] if files is None else [one for one in files.decisions if carried(one.at) is not None]
        decisions = stamped[-DECISIONS_MOST:]
        return {"conductor": conductor,
                "members": [{"name": sanitize(member.name), "host": sanitize(member.host),
                             "harness": sanitize(member.harness)} for member in members],
                "decisions": [_decision(decision) for decision in reversed(decisions)],
                "digest": await asyncio.to_thread(_digest, files.dir) if digest and files is not None else None}

    def _build(self, now: float) -> dict:
        """The snapshot at `now` but its `fleet_rev`, its keys in C3.7's order."""
        ctx = self._ctx
        catalog = ctx.catalog
        hosts = {} if catalog is None else catalog.hosts()
        by_host = [] if catalog is None else catalog.by_host()
        if catalog is not None and HERA not in hosts:
            # C3.7's `hosts` is hera first, and the app's header reads `hosts[0]` as hera. Until hera's first listing
            # has returned the catalog names no hera, though a remote's round may have ended: its row is served all
            # the same, not reached since the collector was made, with no listing (M29 of the whole-branch review).
            hosts[HERA] = HostState(False, self._began, None)
            by_host.insert(0, (HERA, []))
        listed = {} if catalog is None else catalog.sessions()
        # The Conductors: the director and the stewards among the conductors named, each with the listing's session
        # whose row names it, by agent-deck's own word or, where agent-deck names none, by its title and directory
        # (CC-135), picked by the one evidence rule whether or not conductors are enabled. A pick that is archived is
        # no session of the snapshot, so its Conductor names none (`_shown`).
        picked = {name: _shown(session_of_conductor(listed.values(), name))
                  for name in ([] if catalog is None else catalog.conductors()) if _role_of(name) is not None}
        enabled = catalog is not None and catalog.conductors_enabled()
        roles = {session.id: name for name, session in picked.items() if session is not None}
        opened = sorted(open_items(ctx.db), key=lambda item: (item["since"] or "", item["id"]))
        asked_by: dict[str, list[dict]] = {}
        for item in opened:
            asked_by.setdefault(item["asker"]["session_id"], []).append(item)
        chats = {row["id"] for row in ctx.db.execute("SELECT id FROM items WHERE id >= 'chat:' AND id < 'chat;'")}
        closed = _cards_closed(ctx.db, min((carried(state.listed_at) or now for state in hosts.values()), default=now))
        goals = _goals(ctx.pinative)

        host_rows, session_rows = [], []
        for host, sessions in by_host:
            state = hosts[host]
            shown = [session for session in sessions if not session.archived]
            host_rows.append({"host": host, "reachable": state.reachable, "since": ts(state.since),
                              "as_of": _time(state.listed_at),
                              "period_s": LOCAL_PERIOD_S if host == HERA else REMOTE_PERIOD_S, "listed": len(shown),
                              "archived": len(sessions) - len(shown),
                              "mail_paused": self.mail.paused() if host == HERA else None})
            session_rows.extend(self._session(session, state, roles.get(session.id), asked_by.get(session.id, []),
                                              chats, closed.get(session.id), now, goals.get(session.id))
                                for session in shown)
        return {"at": ts(now),
                "sources": {
                    "conductors": {"period_s": PERIODS["conductors"],
                                   "as_of": _time(None if catalog is None else catalog.conductors_at())},
                    "stewards": {"period_s": PERIODS["stewards"], "as_of": _time(self._stewards_at)},
                    "channels": {"period_s": PERIODS["channels"], "as_of": _time(self.mail.channels_at()),
                                 "truncated": self.mail.truncated()},
                    "mail_doctor": {"period_s": PERIODS["mail_doctor"], "as_of": _time(self.mail.doctor_at())}},
                "hosts": host_rows, "sessions": session_rows,
                "conductors": [self._conductor(name, session if enabled else None, opened, now)
                               for name, session in picked.items()],
                "topics": [self._topic(channel, picked) for channel in self.mail.channels()]}

    def _session(self, session: Session, host: HostState, conductor: str | None, items: list[dict], chats: set[str],
                 closed: float | None, now: float, goal: object | None = None) -> dict:
        """C3.7's Session of a catalog row on `host`: `conductor` the director or the steward whose session it is, by
        the pick; `items` its open items, oldest first; `chats` the store's chats; `closed` when the last of its
        cards to close did (`_cards_closed`), None for none of late; `goal` what the reader last witnessed of its
        goal in its own record (`readers.pigoal.Goal`), None for nothing.

        Its `role` and `conductor`: the pick's; else `conductor` with the name its row gives, sanitized, for any other
        session agent-deck names a conductor's (`conductor_name_of`, which names none for a remote's row); else none.
        Its word and reason are `word_of`'s, given what stands around the row (C3.8): its host's reach; its asked
        items, those in the stream that ask (`_ASKING`); whether one of its cards closed at or after its host's last
        listing, as C0.3 carries the two times, so that the menu which that listing shows is taken as that card's
        until the host is listed again (C3.8's `menu_open`); whether the scanner's last pass lists a stall of it
        (`shape.fleet.stalled`: a stall is no item, J92); its Conductor's
        steward values when it is a steward's; and, of the scanner's state held, when its limit resets and when its
        pane last changed, by its location. Each time among them is one that C0.3 can carry, or none (`_status`,
        `clock.carried`), so that the word's lines can print it."""
        if conductor is not None:
            role, named = _role_of(conductor), conductor
        else:
            other = conductor_name_of(session)
            role, named = (None, None) if other is None else ("conductor", sanitize(other))
        files = self._stewards.get(conductor) if role == "steward" else None
        status = _status(files)
        asking = [item for item in items if item["kind"] in _ASKING]
        where = location(session, self._state)
        listed = _time(host.listed_at)
        around = Around(
            reachable=host.reachable, since=host.since,
            asked=sum(1 for item in asking if item["stream"] is not None), asking_open=bool(asking),
            card_closed=closed is not None and listed is not None and closed >= parse_ts(listed),
            stalled=stalled(session, self._state),
            steward=role == "steward", waiting_john=0 if status is None else status.waiting_john,
            paused_since=None if files is None else carried(files.state.paused_since), stale=stale(status, now),
            status_at=None if status is None else status.stamp, limit_at=carried(limit_at(self._state, where, now)),
            progress_at=None if self._state is None or where is None else carried(self._state.progress.get(where)))
        word, code, text = word_of(session, around, self._ctx.cfg.tz)
        chat = f"chat:{session.id}"
        return {"id": session.id, "host": session.host, "title": _text(session.title), "tool": _text(session.tool),
                "group": _text(session.group),
                "positron": is_positron(session, session.host, self._ctx.cfg.positron_hosts), "role": role,
                "conductor": named, "status": word,
                "reason": {"code": code, "text": text}, "as_of": _time(host.listed_at),
                "last_activity_at": _time(session.last_activity_at), "open_items": [item["id"] for item in items],
                "chat_id": chat if chat in chats else None, "goal": goal_block(goal)}

    def _conductor(self, name: str, session: Session | None, opened: list[dict], now: float) -> dict:
        """CC-22's Conductor for the director or a steward that `conductor status` names, with C3.7's `steward`.
        `session` is the listing's session that agent-deck names the conductor's
        (`executors.conductor.session_of_conductor`, the one evidence rule by which the conductor route types into
        it), never the one `conductor status` names, so that the fleet never points the app at a chat whose sends
        would type elsewhere; none where that pick is archived, since the snapshot leaves such a session out
        (`_shown`); and none at all while `conductor status` says conductors are not enabled (the residual round's
        ruling on the conductor-status clause). Its `title` is as the conductor's chat shows it (C1.2,
        `shape_conductor_chat`): a steward under its own name, the director by its session's title, sanitized (§12.2
        item 2), else by its name. Its `host` is its session's, else hera's, whose sessions the conductors are; it is
        `running` while its session is running, waiting or idle, as agent-deck itself judges a conductor's; its chat
        is `chat:<session>`, None with no session. A steward's `topic` is its channel while its topic is open,
        sanitized, as the steward's chat shows it (the coordinator's ruling on Task 34, in 35c), and its
        `text_version` is steward-state.json's, beside `text_ok`, the gate on its own CLAUDE.md (the coordinator's
        ruling on Task 16); `answers_enabled` is whether its state is `ready` (C8.5). A steward whose files were not
        read has neither, and takes no answers; the director takes none."""
        steward = name != DIRECTOR
        files = self._stewards.get(name) if steward else None
        state = None if files is None else files.state
        return {"name": name, "role": "steward" if steward else "director",
                "session_id": None if session is None else session.id,
                "title": sanitize(name if steward or session is None else session.title or name),
                "host": self._ctx.cfg.name if session is None else session.host,
                "topic": None if files is None or files.channel is None else sanitize(files.channel),
                "text_version": None if state is None else state.text_version,
                "text_ok": None if state is None else state.text_ok,
                "answers_enabled": state is not None and ready(state),
                "running": session is not None and session.status in _RUNNING,
                "chat_id": None if session is None else f"chat:{session.id}",
                "steward": self._steward(name, files, opened, now) if steward else None}

    def _steward(self, name: str, files: StewardFiles | None, opened: list[dict], now: float) -> dict:
        """C3.7's `steward` of the steward `name`'s Conductor, from its files as held: STATUS's line, `doorbell` as
        `ok` or, for any other word, `missing`; whether that line is more than two of its ticks old at `now`; S4's
        stamp of a pause; and its purpose, sanitized and cut at PURPOSE_MOST. `open_questions` are the store's: the
        open items whose id is one of its `stq:` ids, oldest first. A steward whose files were not read has no
        status, is not stale and has no stamp and no purpose; and a STATUS whose stamp C0.3 cannot carry is no status
        (`_status`)."""
        status = _status(files)
        purpose = None if files is None else files.purpose
        prefix = f"stq:{name}:"
        return {"status": None if status is None else {
                    "at": ts(status.stamp), "tick": status.tick, "open": status.open, "active": status.active,
                    "waiting_john": status.waiting_john, "last_post_at": _time(status.last_post),
                    "doorbell": "ok" if status.doorbell == "ok" else "missing"},
                "stale": stale(status, now),
                "paused_since": None if files is None else _time(files.state.paused_since),
                "open_questions": [item["id"] for item in opened if item["id"].startswith(prefix)],
                "purpose": None if purpose is None else cut(sanitize(purpose), PURPOSE_MOST)}

    def _topic(self, channel: Channel, conductors: Iterable[str]) -> dict:
        """C3.7's Topic of one channel that agent-mail listed, what it printed sanitized. Its `steward` is the first
        steward, by name, among `conductors`, the snapshot's Conductors' names, whose files are held and whose
        TOPIC.md names the channel while its topic is open; None when none does. So a Topic names no steward that
        the snapshot has no Conductor for, such as one whose directory was left behind with its topic open, whose
        detail would answer `not_a_steward` (M27 of the dashboard's whole-branch review)."""
        steward = next((name for name in sorted(conductors) if STEWARD.fullmatch(name) and name in self._stewards
                        and self._stewards[name].channel == channel.name), None)
        return {"channel": sanitize(channel.name), "purpose": sanitize(channel.purpose), "posts_7d": channel.posts_7d,
                "last_post_at": _time(channel.last_post),
                "subscribers": [sanitize(name) for name in channel.subscribers], "steward": steward}
