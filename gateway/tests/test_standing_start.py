"""CC-281: a request goes on standing when the session writes more than a tail's 256 KiB after it. On 2026-12-29 a Pi
session asked for `confirm <code>`, went on by itself, and wrote 268,198 bytes within two minutes: the poll closed while
John's answer waited for the session's prompt, and nothing was sent. A read that shows a request is made again from the
same place of the record on (`readers.pinative.Reading.start`), here and on another host, till the request ends or the
span meets its bound. The records are made here, and another host's are read by the real command, in a shell of this one."""
import dataclasses
import json

import pytest

from agent_inbox.config import load_config
from agent_inbox.engine import Engine
from agent_inbox.readers import pinative
from agent_inbox.readers.piheld import HeldRecords
from agent_inbox.readers.pinative import (HEADER_MOST, STEP_MOST, TAIL_BYTES, PiNative, read_local, remote_argv,
                                          remote_readings)
from agent_inbox.readers.run import RunResult
from agent_inbox.readers.wardenheld import HOLD_CALL, WardenHeld
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from agent_inbox.suggested import REPLY_CALL, Suggested
from tests import test_suggested_answer as poll
from tests import test_warden_answer as warden
from tests.fakes import FakeSources
from tests.helpers import enrol, make_ctx, run
from tests.test_goal_earlier import event, record
from tests.test_native_answer import Catalog, answer, receipt
from tests.test_piasks import PI, SID
from tests.test_pinative import CLIO, SHELLS, header, part, pi, reader_of, remote_reader, script, user
from tests.test_redelivery import turn
from tests.test_standing import A, B, by_itself, push
from tests.test_suggested import said_pi
from tests.test_warden_reading import call, calls, ran

no_waits = poll.no_waits
ASKS = said_pi(f"The push waits for you. Type `confirm {A}` in chat.")


def work(results, name="w"):
    """The calls of a turn that runs, `results` results of 40,000 characters: seven are more than a tail."""
    return [one for n in range(results) for one in (calls(call(f"{name}{n}", command=f"ls {name}{n}")),
                                                    ran(f"{name}{n}", text="x" * 40_000))]


# The incident's record: the hold itself lies before the tail that shows the request, so that the reader takes the
# agent's words for a poll; a longer tail shows that hold too, and reads another request, with another id
POLL = [header(), user(), *push(1, A), *work(7, "v"), ASKS]
HOLD = [header(), user(), *work(7, "v"), *push(1, A), said_pi("Shall I run it?")]
# And one whose tail holds a result, but not the message that called for it (`Reading.short`)
SHORT = [header(), user(), *push(1, A), calls(call("p1", command="ls p1"), call("p2", command="ls p2")),
         ran("p1", text="x" * 300_000), ran("p2", text="ok"), ASKS]


class Deck(poll.Session):
    """The scripted session; where it is another host's, its record is read by the real command under a home here."""

    def __init__(self, home, entries, far):
        self.home = home
        super().__init__(home / ".config" / "pi" / "agent-deck", entries, turn=[])
        self.far = far

    async def run(self, argv, *, stdin=None, **more):
        if argv[0] == pinative.SSH and stdin == pinative.REMOTE_SCRIPT:
            self.calls.append((list(argv), stdin))
            return await pinative_script(self.home, argv[10:])
        return await super().run(argv, stdin=stdin, **more)

    def writes(self, *entries):
        self.entries += entries
        self.save()

    def words(self):
        """What the last command that read the record named the session by."""
        return [argv for argv, stdin in self.calls if stdin == pinative.REMOTE_SCRIPT][-1][-1]


async def pinative_script(home, words):
    from agent_inbox.readers.run import run_json
    return await run_json([SHELLS[0], "-s", "--", *words], stdin=pinative.REMOTE_SCRIPT, timeout=30,
                          env={"HOME": str(home), "PATH": "/usr/bin:/bin"})


class Directory(HeldRecords):
    """The look at hera's Pi processes that the live gateway's reader has (CC-134), with nothing seen by it: each
    record is its directory's, and is chosen by `HeldRecords.find`."""

    async def look(self, ctx, sessions):
        pass


def made(tmp_path, entries, far=False, held=None):
    """`(ctx, deck, item)`: the item that the engine made of the record `entries`."""
    session = dataclasses.replace(PI, host="clio", remote="clio") if far else PI
    ctx = make_ctx(tmp_path / "state")
    ctx.clock.t = poll.LATER
    deck = Deck(tmp_path / "home", entries, far)
    ctx.catalog = Catalog(session)
    ctx.run_text, ctx.run = deck.local, deck.run
    ctx.pinative = PiNative(ctx, roots=(deck.root,), claude_roots=(), held=held)
    ctx.sources = FakeSources(now=poll.LATER, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    look(ctx, far)
    ctx.device = enrol(ctx)
    call_id = HOLD_CALL + "c1" if entries is HOLD else REPLY_CALL + ASKS["id"]
    return ctx, deck, get_item(ctx.db, native_id(SID, call_id))


def look(ctx, far, dt=30.0):
    """One round of the reader, of this host or of the other, and of the engine."""
    ctx.clock.t = ctx.sources.now = ctx.clock.t + dt
    run(ctx.pinative.refresh_remotes() if far else ctx.pinative.refresh_local())
    run(ctx.engine.tick())


both_hosts = pytest.mark.parametrize("far", [False, True], ids=["hera", "far"])
each_kind = pytest.mark.parametrize("entries", [POLL, HOLD, SHORT], ids=["poll", "hold", "short"])


# End to end.

@pytest.mark.parametrize("far, held", [(False, None), (False, Directory), (True, None)], ids=["hera", "held", "far"])
@each_kind
def test_his_answer_waits_through_a_turn_of_more_than_a_tail_and_goes_once_at_its_end(tmp_path, entries, far, held):
    ctx, deck, item = made(tmp_path, entries, far, held and held())
    assert item["state"] == "open"
    deck.writes(by_itself())
    look(ctx, far)
    answer(ctx, item, "1")
    assert deck.sent == [] and receipt(ctx)["code"] == "working"
    for n in range(4):
        deck.writes(*work(3, f"t{n}"))                               # 480 KB in all, the request ever further back
        look(ctx, far)
        turn(ctx, 30)
        assert get_item(ctx.db, item["id"])["state"] == "delivering" and deck.sent == []
    deck.writes(said_pi("Nothing more to do till then."))
    look(ctx, far)
    turn(ctx, 30)
    assert deck.sent == [f"confirm {A}"] and receipt(ctx)["state"] == "recorded"
    look(ctx, far)
    turn(ctx, 60)
    assert deck.sent == [f"confirm {A}"] and get_item(ctx.db, item["id"])["state"] == "answered"


@both_hosts
@each_kind
def test_a_request_that_he_has_not_answered_keeps_its_row(tmp_path, entries, far):
    ctx, deck, item = made(tmp_path, entries, far)
    for more in ([by_itself(), *work(4)], work(4, "x"), [said_pi("The checks are done.")]):
        deck.writes(*more)
        look(ctx, far)
        stored = get_item(ctx.db, item["id"])
        assert (stored["state"], stored["stream"]) == ("open", item["stream"])
    answer(ctx, item, "1")
    assert deck.sent == [f"confirm {A}"]


@both_hosts
@pytest.mark.parametrize("ends", [
    [user("Leave it.")],
    [said_pi("Please reply `approve the other push`.")],
    [calls(call("c9", command=f"git push r{A}")), ran("c9")],
], ids=["his message", "a newer request", "its call run"])
def test_what_ends_a_request_ends_it_with_the_start_kept_too(tmp_path, far, ends):
    ctx, deck, item = made(tmp_path, HOLD, far)
    deck.writes(by_itself(), *work(8))
    look(ctx, far)
    assert get_item(ctx.db, item["id"])["state"] == "open"
    deck.writes(*ends)
    look(ctx, far)
    assert get_item(ctx.db, item["id"])["state"] == "resolved_elsewhere"


@both_hosts
def test_a_restart_of_the_gateway_forgets_no_request(tmp_path, far):
    ctx, deck, item = made(tmp_path, POLL, far)
    ctx.pinative = PiNative(ctx, roots=(deck.root,), claude_roots=(), starts=pinative.remembered_starts(ctx.db),
                            remember_starts=pinative.remember_starts_in(ctx.db))
    look(ctx, far)                                                   # the reader that keeps them has seen the request
    deck.writes(by_itself(), *work(8))
    ctx.pinative = PiNative(ctx, roots=(deck.root,), claude_roots=(), starts=pinative.remembered_starts(ctx.db))
    look(ctx, far)
    assert get_item(ctx.db, item["id"])["state"] == "open"


def test_the_gateway_keeps_the_starts_in_its_store(tmp_path):
    from agent_inbox.store import meta_set, txn
    ctx = make_ctx(tmp_path)
    starts = {SID: ((1, 2), 900, 7), "2b3c4d5e-1794000700": ("f.jsonl", 900, 0)}
    assert pinative.remembered_starts(ctx.db) == {}
    pinative.remember_starts_in(ctx.db)(starts)
    assert pinative.remembered_starts(ctx.db) == starts
    for odd in ("no json", "[]", '{"a": 1}', '{"a": ["f", 1]}', '{"a": ["f", 1, null]}'):
        with txn(ctx.db):
            meta_set(ctx.db, pinative.STARTS, odd)
        assert pinative.remembered_starts(ctx.db) == {}, odd


def test_the_gateways_own_reader_is_given_the_starts_and_keeps_them(tmp_path):
    from agent_inbox import server
    (tmp_path / "gateway.toml").write_text(f'conductor_dir = {json.dumps(str(tmp_path / "c"))}\n')
    cfg = load_config("dev", state_dir=tmp_path)
    kept = {SID: ("f.jsonl", 900, 0)}
    ctx = server.build_context(cfg)
    pinative.remember_starts_in(ctx.db)(kept)
    ctx.db.close()
    ctx = server.build_context(cfg)
    try:
        assert ctx.pinative._starts == kept
        ctx.pinative._note_start(SID, "f.jsonl", 950, pinative.NONE)     # the request ended
        assert pinative.remembered_starts(ctx.db) == {}
    finally:
        ctx.db.close()


def test_the_newest_starts_alone_are_kept(tmp_path, monkeypatch):
    monkeypatch.setattr(pinative, "STARTS_MOST", 2)
    ctx, reader = reader_of([], tmp_path)
    for n in range(3):
        reader._note_start(f"s{n}", "f.jsonl", 900, dataclasses.replace(pinative.judge(
            record(*POLL).splitlines(), whole=True), start=n))
    assert list(reader._starts) == ["s1", "s2"]


# The bytes that are read, and the file.

@pytest.fixture
def taken(monkeypatch):
    """The bytes that each read of a record of this host takes, its first line's apart."""
    got, real = [], pinative.opened

    class Counted:
        def __init__(self, file):
            self.file, self.seek = file, file.seek

        def __enter__(self):
            return self

        def __exit__(self, *_):
            self.file.close()

        def readline(self, most):
            assert most <= HEADER_MOST + 1
            return self.file.readline(most)

        def read(self, most):
            data = self.file.read(most)
            got.append(len(data))
            return data

    def opened(path, listed):
        found = real(path, listed)
        return found if isinstance(found, pinative.Reading) else (Counted(found[0]), found[1])
    monkeypatch.setattr(pinative, "opened", opened)
    return got


def reads(reader, taken):
    del taken[:]
    run(reader.refresh_local())
    return taken[0], reader.readings()[SID][0]


def test_a_read_goes_on_from_the_same_place_while_a_request_stands_and_an_ordinary_one_takes_its_tail(tmp_path, taken):
    ctx, reader = reader_of([pi()], tmp_path)
    path = poll.held.write_file(tmp_path, SID, entries=[header(), user(), *work(9)])

    def grows(*entries):
        with path.open("ab") as file:
            file.write(record(*entries))
        return path.stat().st_size
    assert reads(reader, taken)[0] == TAIL_BYTES
    size = grows(*work(2, "a"))
    assert reads(reader, taken)[0] == TAIL_BYTES                     # no request stands: its tail, and no byte more
    size = grows(ASKS)
    span, first = reads(reader, taken)
    assert span == TAIL_BYTES and isinstance(first.asked, Suggested) and first.start == size - TAIL_BYTES
    for name in "bcd":
        size = grows(by_itself(), *work(4, name))
        span, reading = reads(reader, taken)
        assert span == size - first.start and reading.standing == first.asked
        assert reading.start == first.start
    grows(user("Leave it."), *work(1, "e"))
    assert reads(reader, taken)[1].standing is None
    grows(*work(1, "f"))
    assert reads(reader, taken)[0] == TAIL_BYTES                     # it ended: the tail again


def test_a_span_past_its_bound_is_a_tail_again(tmp_path, taken, monkeypatch):
    monkeypatch.setattr(pinative, "STEP_MOST", 3 * TAIL_BYTES)
    ctx, reader = reader_of([pi()], tmp_path)
    poll.held.write_file(tmp_path, SID, entries=POLL)
    reads(reader, taken)
    poll.held.write_file(tmp_path, SID, entries=[*POLL, by_itself(), *work(9)])
    span, reading = reads(reader, taken)
    assert 2 * TAIL_BYTES < span <= 3 * TAIL_BYTES and reading.standing is not None
    poll.held.write_file(tmp_path, SID, entries=[*POLL, by_itself(), *work(14)])
    span, reading = reads(reader, taken)
    assert span == TAIL_BYTES and reading.standing is None


def test_a_first_read_from_a_start_kept_looks_further_back_for_the_goal_all_the_same(tmp_path):
    path = poll.held.write_file(tmp_path, SID, entries=[header(), event(0), *work(9), ASKS, by_itself(), *work(9)])
    status = path.stat()
    since = ((status.st_dev, status.st_ino), status.st_size, status.st_size - 2 * TAIL_BYTES)
    reading = read_local((tmp_path,), SID, earlier=True, since=since)[0]
    assert reading.start == since[2] and reading.standing is not None and reading.goal.state == "active"


@pytest.mark.parametrize("change", ["replaced", "shorter"])
def test_a_file_that_was_replaced_or_is_shorter_is_read_by_its_tail(tmp_path, taken, change):
    ctx, reader = reader_of([pi()], tmp_path)
    path = poll.held.write_file(tmp_path, SID, entries=[*POLL, by_itself(), *work(9)][:len(POLL)])
    reads(reader, taken)
    with path.open("ab") as file:
        file.write(record(by_itself(), *work(14)))
    span, reading = reads(reader, taken)
    assert span > 2 * TAIL_BYTES and reading.standing is not None
    if change == "replaced":                                         # another file by the same name, longer still
        other = tmp_path / "other"
        other.write_bytes(record(header(), user(), *work(40)))
        other.replace(path)
    else:                                                            # the same file, written anew and shorter
        path.write_bytes(record(header(), user(), *work(17)))
    span, reading = reads(reader, taken)
    assert span == TAIL_BYTES and reading.state == "none" and reading.standing is None


def test_a_read_that_proved_nothing_forgets_no_start(tmp_path, taken, monkeypatch):
    ctx, reader = reader_of([pi()], tmp_path)
    path = poll.held.write_file(tmp_path, SID, entries=POLL)
    reads(reader, taken)
    with path.open("ab") as file:
        file.write(record(by_itself(), *work(9)))
    with monkeypatch.context() as patch:
        patch.setattr(pinative, "read_local", lambda *args, **more: (pinative.unknown("file-unreadable"), None))
        run(reader.refresh_local())
    assert reader.readings()[SID][0].state == "unknown"
    hosts = ctx.catalog.states
    ctx.catalog.states = {"hera": dataclasses.replace(hosts["hera"], reachable=False)}
    run(reader.refresh_local())
    assert reader.readings() == {}                                   # nor did a listing that was not got
    ctx.catalog.states = hosts
    assert reads(reader, taken)[1].standing is not None


# Another host's.

SIZE = 9 * 1024 * 1024


def words(sent):
    return sent[-1][0][-1]


def test_a_remote_session_with_no_request_is_named_as_ever_and_one_with_a_request_by_its_start(tmp_path):
    replies = {CLIO: {SID: part(user(), *work(1), size=SIZE)}}
    ctx, reader, sent = remote_reader(tmp_path, replies, sessions=[pi(host="clio")])
    run(reader.refresh_remotes())
    run(reader.refresh_remotes())
    assert words(sent) == f"{SID}:{SIZE}"
    replies[CLIO] = {SID: part(user(), ASKS, size=SIZE + 100)}
    run(reader.refresh_remotes())
    start = SIZE + 100 - TAIL_BYTES
    replies[CLIO] = {SID: {"file": ["f.jsonl", ""], "state": "unchanged", "size": SIZE + 100}}
    run(reader.refresh_remotes())
    assert words(sent) == f"{SID}:{SIZE + 100}~+{start}"
    replies[CLIO] = {}                                               # a round that failed proves nothing
    run(reader.refresh_remotes())
    grown = SIZE + 100 + TAIL_BYTES
    replies[CLIO] = {SID: {**part(user(), ASKS, by_itself(), size=grown), "tailed": grown - start}}
    run(reader.refresh_remotes())
    assert words(sent) == f"{SID}:~+{start}" and reader.readings()[SID][0].standing is not None
    run(reader.refresh_remotes())
    assert words(sent) == f"{SID}:{grown}~+{start}"


@pytest.mark.parametrize("name, size", [("g.jsonl", SIZE + 5000), ("f.jsonl", SIZE - 5000)], ids=["another", "shorter"])
def test_a_remote_file_that_was_replaced_or_is_shorter_proves_nothing_and_is_then_read_by_its_tail(tmp_path, name, size):
    replies = {CLIO: {SID: part(user(), ASKS, size=SIZE)}}
    ctx, reader, sent = remote_reader(tmp_path, replies, sessions=[pi(host="clio")])
    run(reader.refresh_remotes())
    start = SIZE - TAIL_BYTES
    if size > SIZE:                                                  # the far side cannot tell: it sent from the start
        replies[CLIO] = {SID: {**part(user(), *push(2, B), said_pi("Well?"), size=size, name=name),
                               "tailed": size - start}}
        run(reader.refresh_remotes())
        assert reader.readings()[SID][0].cause == "record-moved"
    replies[CLIO] = {SID: part(user(), size=size, name=name)}
    run(reader.refresh_remotes())
    run(reader.refresh_remotes())
    assert "~" not in words(sent) and reader.readings()[SID][0] == pinative.NONE


def test_a_start_is_counted_against_the_commands_output_room(tmp_path, monkeypatch):
    other = "2b3c4d5e-1794000700"
    replies = {CLIO: {SID: part(user(), ASKS, size=SIZE), other: part(user(), size=SIZE)}}
    ctx, reader, sent = remote_reader(tmp_path, replies, sessions=[pi(host="clio"), pi(other, host="clio")])
    run(reader.refresh_remotes())
    for span, more in ((TAIL_BYTES, TAIL_BYTES), (1_000_000, 1_000_000), (4_100_000, pinative.START_FAR_MOST - TAIL_BYTES)):
        room = pinative.REMOTE_PI_BYTES * 2 + 2 * more               # a tail for what was written since, to the bound
        for most, named in ((room, 2), (room - 1, 1)):
            reader._starts[SID] = ("f.jsonl", SIZE, SIZE - span)
            monkeypatch.setattr(pinative, "REMOTE_OUTPUT_MOST", most)
            assert len(reader._chosen([pi(host="clio"), pi(other, host="clio")])) == named


def test_requests_whose_records_are_as_they_were_keep_no_session_of_their_host_from_a_round(tmp_path):
    """What a request may add to the output is what its record holds from its start on, and not the bound of that; but
    after a command that failed, maybe for all that it printed, it is counted at the bound till it is read again."""
    names = [f"1a2b3c4d-17940006{n:02}" for n in range(18)]
    replies = {CLIO: {name: part(user(), *([ASKS] if n < 8 else []), size=SIZE) for n, name in enumerate(names)}}
    ctx, reader, sent = remote_reader(tmp_path, replies, sessions=[pi(name, host="clio") for name in names])

    def named():
        ctx.clock.t += 30
        run(reader.refresh_remotes())
        argv = sent[-1][0]
        return [word.partition(":")[0] for word in argv[argv.index("--") + 1:]]
    named(), named()
    replies[CLIO] = {name: {"file": ["f.jsonl", ""], "state": "unchanged", "size": SIZE} for name in names}
    for _ in range(3):
        assert named() == names
    whole, replies[CLIO] = replies[CLIO], RunResult(None, None, 0, "", False)
    assert named() == names
    replies[CLIO] = {name: part(user(), ASKS, size=SIZE) for name in names}
    assert named() == names[:2]


def test_a_replaced_file_of_another_host_is_read_by_its_tail_a_round_later(tmp_path):
    ctx, deck, item = made(tmp_path, POLL, far=True)
    look(ctx, True)
    path = next((deck.root / SID).glob("*.jsonl"))
    path.with_name("2027" + path.name[4:]).write_bytes(record(header(), user(), *work(20)))
    look(ctx, True)
    assert ctx.pinative.readings()[SID][0].cause == pinative.MOVED
    look(ctx, True)
    assert ctx.pinative.readings()[SID][0] == pinative.NONE and "~" not in deck.words()


def test_the_command_names_a_start_only_in_its_form():
    def named(**more):
        return remote_argv("builder@clio", {SID: 7}, None, {SID: "ad_x"}, **more)[-1]
    assert named(starts={SID: 0}) == f"{SID}:7~+0:=ad_x" and named(starts={SID: 123}) == f"{SID}:7~+123:=ad_x"
    assert named(tails={SID: 2 * TAIL_BYTES}, starts={SID: 5}) == f"{SID}:7~{2 * TAIL_BYTES}:=ad_x"  # the step back
    for odd in (-1, True, "5", 1.5, None):
        assert named(starts={SID: odd}) == f"{SID}:7:=ad_x", odd


@pytest.mark.parametrize("shell", SHELLS)
def test_the_script_sends_the_record_from_the_start_that_it_is_given(tmp_path, shell):
    path = poll.held.write_file(tmp_path / ".config" / "pi" / "agent-deck", SID, entries=POLL)
    start = path.stat().st_size - TAIL_BYTES
    plain = script(shell, tmp_path, SID).data[SID]
    assert script(shell, tmp_path, f"{SID}:~+{start}").data[SID] == plain  # not longer than a tail: the tail
    with path.open("ab") as file:
        file.write(record(by_itself(), *work(9)))
    size = path.stat().st_size
    got = script(shell, tmp_path, f"{SID}:5~+{start}")
    sent = got.data[SID]
    assert (sent["state"], sent["size"], sent["tailed"]) == ("read", size, size - start)
    assert sent["tail"][:len(plain["tail"]) - 1] == plain["tail"][:-1]     # the lines that it gave, and the new ones
    reading = remote_readings(got, {SID: None}, {})[SID][2]
    here = read_local((tmp_path / ".config" / "pi" / "agent-deck",), SID, since=(
        (path.stat().st_dev, path.stat().st_ino), 0, start))[0]
    assert reading.start == here.start == start and reading.standing == here.standing is not None
    assert script(shell, tmp_path, f"{SID}:{size}~+{start}").data[SID]["state"] == "unchanged"
    whole = script(shell, tmp_path, f"{SID}:~+0").data[SID]
    assert json.loads(whole["tail"][0])["type"] == "session" and whole["tailed"] == size
    ordinary = script(shell, tmp_path, SID).data[SID]["tail"]
    for odd in ("", "x", "-5", f"{size}", f"{size + 9}", "5x", "9" * 16):
        refused = script(shell, tmp_path, f"{SID}:~+{odd}").data[SID]
        assert "tailed" not in refused and refused["tail"] == ordinary, odd
    with path.open("ab") as file:                                    # past the bound: the tail
        file.write(record(*work(100, "z")))
    assert "tailed" not in script(shell, tmp_path, f"{SID}:~+{start}").data[SID]


def test_the_far_bound_is_the_scripts():
    assert TAIL_BYTES < pinative.START_FAR_MOST <= STEP_MOST
    assert f'-le {pinative.START_FAR_MOST} ]; then want=' in pinative.REMOTE_SCRIPT


def test_a_longer_tail_would_read_another_request():
    """Why the start is kept, and the tail not merely made longer."""
    lines = record(*POLL).splitlines()
    assert isinstance(pinative.judge(lines, whole=True).asked, WardenHeld)
    assert isinstance(pinative.judge(lines[5:], whole=False).asked, Suggested)
