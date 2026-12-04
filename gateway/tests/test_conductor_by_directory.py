# gateway/tests/test_conductor_by_directory.py
"""A conductor's session where agent-deck names no row for it (the contracts' C3.7, CC-135; the coordinator's ruling
of 2026-12-04, which amends the ruling on Task 35c): agent-deck's bridge makes a conductor's session again with
`agent-deck add`, which never sets the flag that gives a row its `conductor_name` (agent-deck 1.16.42,
internal/session/conductor_bridge.py, `ensure_conductor_running`), so the catalog reads such a row as the conductor's
by its title AND its directory, on hera alone, where exactly one row has both and agent-deck names none."""
import dataclasses, json, logging, os
from pathlib import Path

import pytest

from agent_inbox.engine import _steward_session
from agent_inbox.executors.conductor import _Send, _still_its, conductor_name_of, session_of_conductor
from agent_inbox.readers.catalog import (FOUND, NO_DIRECTORY, PATH_DIFFERS, TWO_ROWS, Session, by_directory,
                                         parse_session)
from tests.helpers import run
from tests.test_catalog import make_catalog, replies_for, scripted

STEWARD = "ares-steward"


def base_of(tmp_path: Path, *names: str) -> Path:
    """A conductor base under the test's directory with a directory for each of `names`."""
    base = tmp_path / "conductor"
    base.mkdir()
    for name in names:
        (base / name).mkdir()
    return base


def row(number: int, title: str, path: object, conductor: str | None = None, **more) -> dict:
    """A row of `list --json` as agent-deck gives one: its id, title and path, and its `conductor_name` only where
    agent-deck flags it."""
    given = {"id": f"{number:08x}-1796419847", "title": title, "path": path, "group": "conductor", "tool": "claude",
             "status": "waiting", **more}
    return given if conductor is None else {**given, "conductor_name": conductor}


def listing(*rows: dict, remote: str | None = None) -> dict[str, Session]:
    return {one["id"]: parse_session(one, "hera" if remote is None else remote, remote) for one in rows}


def read(base: Path, *rows: dict) -> tuple[dict[str, Session], dict[str, str]]:
    """hera's listing of `rows` as the catalog reads it: parsed, then read for the conductors that it names no row
    for, from the same rows."""
    return by_directory(listing(*rows), list(rows), base)


def named(sessions: dict[str, Session]) -> dict[str, tuple[str | None, bool]]:
    """Each row that names a conductor, by id: the name, and whether the catalog read it by title and directory."""
    return {one.id: (one.conductor_name, one.by_directory) for one in sessions.values() if one.conductor_name}


def test_a_row_is_no_conductors_by_itself_and_a_session_keeps_no_path(tmp_path):
    session = parse_session(row(1, f"conductor-{STEWARD}", "/LEAK-path"), "hera", None)
    assert (session.conductor_name, session.by_directory) == (None, False)
    assert "LEAK" not in repr(session) and not hasattr(session, "path")  # SEC-11: a path is compared, never kept


def test_the_title_and_the_directory_together_find_the_one_row(tmp_path):
    base = base_of(tmp_path, STEWARD, "other")
    given = [row(1, f"conductor-{STEWARD}", str(base / STEWARD)), row(2, "ares-pipeline", "/Users/johnw/src")]
    rows = listing(*given)
    found, verdicts = by_directory(rows, given, base)
    assert named(found) == {"00000001-1796419847": (STEWARD, True)} and verdicts == {STEWARD: FOUND}
    assert found["00000002-1796419847"] is rows["00000002-1796419847"]  # every other row is the listing's own
    assert named(rows) == {}  # the listing given is not changed
    assert str(base) not in repr(found)  # and the row found keeps no path either
    session = session_of_conductor(found.values(), STEWARD)
    assert session is not None and session.id == "00000001-1796419847" and conductor_name_of(session) == STEWARD
    assert _steward_session(STEWARD, found) is session


def test_a_title_alone_proves_nothing(tmp_path):
    base = base_of(tmp_path, STEWARD, "other")
    for elsewhere in (str(base / "other"), str(tmp_path), str(base), str(base / STEWARD / "work"), "/"):
        found, verdicts = read(base, row(1, f"conductor-{STEWARD}", elsewhere))
        assert named(found) == {} and verdicts == {STEWARD: PATH_DIFFERS}, elsewhere
        assert session_of_conductor(found.values(), STEWARD) is None


def test_a_directory_alone_proves_nothing(tmp_path):
    base = base_of(tmp_path, STEWARD)
    for title in ("ares-steward", "conductor-ares", f"conductor-{STEWARD} ", f"Conductor-{STEWARD}",
                  f"x conductor-{STEWARD}", f"conductor-{STEWARD}-2", None):
        found, verdicts = read(base, row(1, title, str(base / STEWARD)))
        assert named(found) == {} and STEWARD not in verdicts, title


def test_two_rows_with_the_title_and_the_directory_find_none(tmp_path):
    base = base_of(tmp_path, STEWARD)
    found, verdicts = read(base, row(1, f"conductor-{STEWARD}", str(base / STEWARD)),
                           row(2, f"conductor-{STEWARD}", str(base / STEWARD), archived=True))
    assert named(found) == {} and verdicts == {STEWARD: TWO_ROWS}


def test_of_two_rows_with_the_title_the_one_in_the_directory_is_found(tmp_path):
    base = base_of(tmp_path, STEWARD)
    found, verdicts = read(base, row(1, f"conductor-{STEWARD}", str(tmp_path)),
                           row(2, f"conductor-{STEWARD}", str(base / STEWARD)))
    assert named(found) == {"00000002-1796419847": (STEWARD, True)} and verdicts == {STEWARD: FOUND}


def test_a_remotes_row_is_never_found(tmp_path):
    base = base_of(tmp_path, STEWARD)
    its, mine = row(1, f"conductor-{STEWARD}", str(base / STEWARD)), row(2, f"conductor-{STEWARD}", str(base / STEWARD))
    theirs = listing(its, remote="clio")
    found, verdicts = by_directory(theirs, [its], base)
    assert named(found) == {} and verdicts == {}
    # and beside hera's own row a remote's is no second one: hera's is the one row
    found, verdicts = by_directory({**theirs, **listing(mine)}, [its, mine], base)
    assert named(found) == {"00000002-1796419847": (STEWARD, True)} and verdicts == {STEWARD: FOUND}
    # nor is a remote's row that names the conductor agent-deck's word for a row of hera's
    flagged = listing(row(3, "renamed", "/elsewhere", conductor=STEWARD), remote="clio")
    found, verdicts = by_directory({**flagged, **listing(mine)}, [mine], base)
    assert named(found) == {"00000003-1796419847": (STEWARD, False), "00000002-1796419847": (STEWARD, True)}
    assert verdicts == {STEWARD: FOUND} and session_of_conductor(found.values(), STEWARD).id == "00000002-1796419847"


def test_a_row_that_agent_deck_names_for_another_conductor_is_never_found(tmp_path):
    base = base_of(tmp_path, STEWARD, "nix-steward")
    found, verdicts = read(base, row(1, f"conductor-{STEWARD}", str(base / STEWARD), conductor="nix-steward"))
    assert named(found) == {"00000001-1796419847": ("nix-steward", False)} and verdicts == {}
    assert session_of_conductor(found.values(), STEWARD) is None


def test_where_agent_deck_names_a_row_nothing_changes(tmp_path):
    base = base_of(tmp_path, STEWARD)
    given = [row(1, f"conductor-{STEWARD}", str(base / STEWARD)),
             row(2, "renamed by John", "/elsewhere", conductor=STEWARD, group="Positron")]
    found, verdicts = read(base, *given)
    assert found == listing(*given) and verdicts == {}
    assert session_of_conductor(found.values(), STEWARD).id == "00000002-1796419847"
    # a stopped row that agent-deck names is still its word: the row by title and directory is not taken beside it
    stopped = [row(1, f"conductor-{STEWARD}", str(base / STEWARD)),
               row(2, f"conductor-{STEWARD}", str(base / STEWARD), conductor=STEWARD, status="stopped")]
    found, verdicts = read(base, *stopped)
    assert found == listing(*stopped) and verdicts == {}


def test_the_paths_compared_are_real_paths_whole(tmp_path, monkeypatch):
    base = base_of(tmp_path, STEWARD, f"{STEWARD}-old")
    monkeypatch.chdir(tmp_path)  # so that a path that is not absolute would lead to the directory, were it read
    (tmp_path / "link").symlink_to(base / STEWARD)
    (tmp_path / "based").symlink_to(base)
    for same in (str(tmp_path / "link"), str(base / STEWARD) + "/", str(base / "." / STEWARD),
                 str(base / f"{STEWARD}-old" / ".." / STEWARD)):
        found, verdicts = read(base, row(1, f"conductor-{STEWARD}", same))
        assert named(found) == {"00000001-1796419847": (STEWARD, True)}, same
    # the base itself through a link, as a conductor base that home-manager links
    found, _ = read(tmp_path / "based", row(1, f"conductor-{STEWARD}", str(base / STEWARD)))
    assert named(found) == {"00000001-1796419847": (STEWARD, True)}
    for other in (str(base / f"{STEWARD}-old"), str(base / STEWARD)[:-1], f"conductor/{STEWARD}", STEWARD, "", None,
                  f"~/{STEWARD}", str(base / STEWARD) + "\0"):
        found, verdicts = read(base, row(1, f"conductor-{STEWARD}", other))
        assert named(found) == {} and verdicts == {STEWARD: PATH_DIFFERS}, other


def test_a_conductor_with_no_directory_has_no_session_by_it(tmp_path):
    base = base_of(tmp_path)
    found, verdicts = read(base, row(1, f"conductor-{STEWARD}", str(base / STEWARD)))
    assert named(found) == {} and verdicts == {STEWARD: NO_DIRECTORY}
    (base / STEWARD).write_text("a file is no directory")
    found, verdicts = read(base, row(1, f"conductor-{STEWARD}", str(base / STEWARD)))
    assert named(found) == {} and verdicts == {STEWARD: NO_DIRECTORY}


@pytest.mark.parametrize("name", ["..", ".", "a/b", "", "-x", ".hidden", "a b", "x" * 65, "é"])
def test_a_title_that_names_no_conductor_is_passed_over(tmp_path, name):
    base = base_of(tmp_path, "a")
    (base / "a" / "b").mkdir()
    path = os.path.normpath(base / name) if name else str(base)
    found, verdicts = read(base, row(1, f"conductor-{name}", path))
    assert named(found) == {} and verdicts == {}


def test_the_director_is_found_by_the_same_rule(tmp_path):
    base = base_of(tmp_path, "director", STEWARD)
    found, verdicts = read(base, row(1, "conductor-director", str(base / "director"), tool="codex"),
                           row(2, f"conductor-{STEWARD}", str(base / STEWARD)))
    assert named(found) == {"00000001-1796419847": ("director", True), "00000002-1796419847": (STEWARD, True)}
    assert verdicts == {"director": FOUND, STEWARD: FOUND}


# The catalog: hera's listing is read so, by gateway.toml's `conductor_dir`, and the route's own checks agree

def by_directory_lines(caplog) -> list[dict]:
    lines = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    return [line for line in lines if line["event"] == "conductor.by_directory"]


def test_the_catalog_reads_heras_listing_so_and_says_it_once(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    base = base_of(tmp_path, STEWARD, "director")
    replies = replies_for()
    mine = row(1, f"conductor-{STEWARD}", str(base / STEWARD))
    replies[("list",)] = [mine, row(3, "conductor-director", str(base / "director"), conductor="director")]
    cat, clock = make_catalog(tmp_path, scripted(replies), conductor_dir=base)
    run(cat.refresh_local())
    session = cat.session(mine["id"])
    assert (session.conductor_name, session.by_directory, session.remote) == (STEWARD, True, None)
    assert session_of_conductor(cat.sessions().values(), STEWARD) is session
    assert cat.session("00000003-1796419847").by_directory is False  # agent-deck's own word is no reading of ours
    # the send's own check under the lock reads the same row as the conductor's
    send = _Send(session.id, f"chat:{session.id}", "answer", None, None, None, None, STEWARD, "hera")
    assert _still_its(cat.session(session.id), send) is None
    assert by_directory_lines(caplog) == [{"at": by_directory_lines(caplog)[0]["at"],
                                           "event": "conductor.by_directory", "conductor": STEWARD, "code": FOUND}]
    clock.advance(10)
    run(cat.refresh_local())
    assert len(by_directory_lines(caplog)) == 1  # the same reading at the next listing is not said again
    replies[("list",)] = [mine, row(2, f"conductor-{STEWARD}", str(base / STEWARD))]
    run(cat.refresh_local())
    assert cat.session(mine["id"]).conductor_name is None and session_of_conductor(cat.sessions().values(),
                                                                                    STEWARD) is None
    assert [(line["conductor"], line["code"]) for line in by_directory_lines(caplog)] == [
        (STEWARD, FOUND), (STEWARD, TWO_ROWS)]
    assert _still_its(cat.session(session.id), send) == "session_changed"
    replies[("list",)] = [mine, row(2, "renamed", "/elsewhere", conductor=STEWARD)]
    run(cat.refresh_local())  # agent-deck names a row again: its word, and nothing is said of it
    assert session_of_conductor(cat.sessions().values(), STEWARD).id == "00000002-1796419847"
    replies[("list",)] = [mine]
    run(cat.refresh_local())  # and found by the directory once more: said again, since it had ceased
    assert [line["code"] for line in by_directory_lines(caplog)] == [FOUND, TWO_ROWS, FOUND]
    replies[("list",)] = [mine, row(2, "renamed", "/elsewhere", conductor=STEWARD)]
    run(cat.refresh_local())
    replies[("list",)] = [mine]
    run(cat.refresh_local())  # found, named by agent-deck, found: the same reading is said again after it ceased
    assert [line["code"] for line in by_directory_lines(caplog)] == [FOUND, TWO_ROWS, FOUND, FOUND]
    for line in by_directory_lines(caplog):
        assert set(line) == {"at", "event", "conductor", "code"}  # the conductor's name and a code, and no path


def test_a_remotes_row_under_a_hera_sessions_id_is_no_conductors(tmp_path):
    base = base_of(tmp_path, STEWARD)
    replies = replies_for()
    mine = row(1, f"conductor-{STEWARD}", str(base / STEWARD))
    replies[("list",)] = [mine]
    replies[("remote", "sessions", "clio")] = {"sessions": [mine], "errors": []}
    cat, _ = make_catalog(tmp_path, scripted(replies), conductor_dir=base)

    async def go():
        await cat.refresh_local()
        await cat.refresh_remotes()
    run(go())
    assert cat.session(mine["id"]).remote == "clio" and conductor_name_of(cat.session(mine["id"])) is None
    assert session_of_conductor(cat.sessions().values(), STEWARD) is None


def test_a_listing_that_failed_keeps_the_last_reading(tmp_path):
    base = base_of(tmp_path, STEWARD)
    replies = replies_for()
    mine = row(1, f"conductor-{STEWARD}", str(base / STEWARD))
    replies[("list",)] = [mine]
    cat, _ = make_catalog(tmp_path, scripted(replies), conductor_dir=base)
    run(cat.refresh_local())
    replies[("list",)] = {"not": "a list"}
    run(cat.refresh_local())
    assert cat.session(mine["id"]).conductor_name == STEWARD


class ReadsByKey(dict):
    """A row that records each key read of it, and can be read by its keys alone."""

    def __init__(self, data):
        super().__init__(data)
        self.reads = []

    def get(self, key, default=None):
        self.reads.append(key)
        return super().get(key, default)

    def whole(self, *args, **kwargs):
        raise AssertionError("a row is read by the names of its fields, never as a whole")

    __iter__ = keys = values = items = copy = __getitem__ = __contains__ = whole


def test_a_path_is_read_only_of_a_row_that_bears_an_unnamed_conductors_title(tmp_path):
    base = base_of(tmp_path, STEWARD, "nix-steward")
    plain = [row(1, f"conductor-{STEWARD}", str(base / STEWARD), command="LEAK", env={"LEAK": "1"}),
             row(2, "ares-pipeline", "/Users/johnw/src/ares"),
             row(3, "conductor-nix-steward", str(base / "nix-steward"), conductor="nix-steward"),
             row(4, "conductor-x", "/Users/johnw/src/x", conductor="nix-steward")]
    given = [*map(ReadsByKey, plain), "no row at all", None,
             ReadsByKey({"id": 7, "title": f"conductor-{STEWARD}", "path": str(base / STEWARD)})]
    found, verdicts = by_directory(listing(*plain), given, base)
    assert named(found)["00000001-1796419847"] == (STEWARD, True) and verdicts == {STEWARD: FOUND}
    assert sorted(given[0].reads) == ["id", "path"]
    assert [one.reads for one in given[1:4]] == [["id"], ["id"], ["id"]] and given[6].reads == ["id"]


def test_a_listing_that_names_no_conductors_title_reads_no_row_and_no_file(tmp_path, monkeypatch):
    from agent_inbox.readers import catalog
    monkeypatch.setattr(catalog, "_real", lambda path: pytest.fail("no path is read"))
    plain = row(2, "ares-pipeline", "/Users/johnw/src/ares")
    given, sessions = [ReadsByKey(plain)], listing(plain)
    assert by_directory(sessions, given, tmp_path) == (sessions, {}) and given[0].reads == []


def test_the_last_row_of_an_id_is_the_one_read_as_the_listing_keeps_the_last(tmp_path):
    base = base_of(tmp_path, STEWARD)
    first, last = row(1, f"conductor-{STEWARD}", str(base / STEWARD)), row(1, f"conductor-{STEWARD}", "/elsewhere")
    assert read(base, first, last)[1] == {STEWARD: PATH_DIFFERS} and read(base, last, first)[1] == {STEWARD: FOUND}


def test_a_session_made_without_it_has_no_reading():
    fields = {field.name: field.default for field in dataclasses.fields(Session)}
    assert fields["by_directory"] is False and "path" not in fields  # so that every Session made before stands
