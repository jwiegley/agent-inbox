# gateway/tests/test_scanstate.py
import dataclasses, json, os
from datetime import UTC, datetime
from pathlib import Path
from zoneinfo import ZoneInfoNotFoundError
import pytest
from agent_inbox.readers.scanstate import (dedupe_key, parse_pass, parse_view, host_clean, host_of, location_clean,
                                           location_read, names_a_session, Receipt, StateReader, StateView)

TZ = "America/Los_Angeles"
RAW = json.loads((Path(__file__).parent / "fixtures/state_pass.json").read_text())

def test_dedupe_key_is_the_scanners():
    item = {"where": "local/ares-pipeline", "kind": "stall", "detail": "No meaningful pane progress for the policy threshold."}
    assert dedupe_key("0a1b2c3d-1794000000", item) == "43d7c292c192d038f8dc63e7bc0d86d97d9ae5b7017f7b3c03ab4b9a0a7143ae"

def test_parse_pass():
    p = parse_pass(RAW["last_full_monitor_pass"], TZ)
    assert (p.started_at, p.completed_at) == (1794089528.0, 1794090005.0)
    kinds = sorted((pg.kind, pg.where) for pg in p.pages)
    assert kinds == [("error", "clio/fallback/~/.local/bin/agent-deck"), ("question", "andoria-08/glm-5.2"),
                     ("question", "local/ares-pipeline"), ("question", "local/conductor-nix-steward"),
                     ("stall", "local/ares-pipeline"), ("steward", "steward")]
    stale = next(pg for pg in p.pages if pg.kind == "steward")
    assert stale.key == "f3a6b69950122a7b95b648ffb8ad7214fa0a1f0576b982bc834fb47e2bbd61c1" and stale.host == "hera"
    stall = next(pg for pg in p.pages if pg.kind == "stall")
    assert stall.item_id == "page:43d7c292c192d038f8dc63e7bc0d86d9"
    steward_q = next(pg for pg in p.pages if pg.where == "local/conductor-nix-steward")
    assert steward_q.key == "f6ada6777b195f3ed973acc30ef07cbe46e26af71767272cbdb89b634c7930ed"
    assert not host_clean(p, "clio") and host_clean(p, "hera") and host_clean(p, "andoria-08")
    assert location_clean(p, "local/ares-pipeline") and not location_clean(p, "clio/huquq-dryrun")
    assert "local/conductor-nix-steward" in p.question_locations

def test_reader_keeps_the_last_good_read(tmp_path):
    path = tmp_path / "state.json"
    path.write_text(json.dumps(RAW))
    r = StateReader(path, TZ)
    view = r.read()
    assert view.pass_result is not None and r.status == "ok" and r.read() is None
    (key,) = view.receipts
    assert view.receipts[key].kind == "stall" and view.progress["local/ares-pipeline"] == 1794088100.0
    whole = json.dumps(RAW)
    path.write_text(whole[: len(whole) // 2])
    assert r.read() is None and r.status == "stale" and r.last_good is view
    assert r.read() is None
    path.write_text(json.dumps(RAW)); os.utime(path, ns=(1, 2))
    assert r.read() is not None and r.status == "ok"


# What follows is not the brief's: what it leaves open, and what the live state.json shows.

PASS = RAW["last_full_monitor_pass"]
ARES = "0a1b2c3d-1794000000"  # local/ares-pipeline's session id in the fixture
NO_PAGES = {"questions": [], "stalled_sessions": [], "steward_alerts": [], "errors": []}
GOOD_RECEIPT = {"kind": "question", "where": "local/x", "detail": "Shall I go on?", "sent_at": "2026-11-07T14:20:04"}

def with_pass(**changes):
    """The fixture's pass with `changes` made to its keys; a key set to None is taken out."""
    return {name: value for name, value in {**PASS, **changes}.items() if value is not None}

def pages_of(**changes):
    return parse_pass(with_pass(**changes), TZ).pages

def question(**fields):
    return {"where": "local/ares-pipeline", "question": "Shall I go on?", "status": "waiting", **fields}

def put(path, content, mtime_ns):
    """Write `content` and give the file an mtime of its own: no test leans on the clock's resolution."""
    path.write_text(content if isinstance(content, str) else json.dumps(content))
    os.utime(path, ns=(mtime_ns, mtime_ns))
    return path

def test_the_pass_as_the_fixture_gives_it():
    p = parse_pass(PASS, TZ)
    assert [(pg.kind, pg.where) for pg in p.pages] == [  # deliver_attention's order, not sorted
        ("question", "local/ares-pipeline"), ("question", "andoria-08/glm-5.2"),
        ("question", "local/conductor-nix-steward"), ("stall", "local/ares-pipeline"), ("steward", "steward"),
        ("error", "clio/fallback/~/.local/bin/agent-deck")]
    assert p.failed_hosts == {"clio"} and p.failed_locations == {"local/x"}  # local/x was recovered, not read clean
    assert not location_clean(p, "local/x") and location_clean(p, "local/ares-pipeline")
    assert p.question_locations == {"local/ares-pipeline", "andoria-08/glm-5.2", "local/conductor-nix-steward"}
    assert p.session_ids == PASS["session_ids"] and p.session_ids is not PASS["session_ids"]

def test_page_fields():
    card, prose, steward_q, stall, stale, error = parse_pass(PASS, TZ).pages
    assert (card.question_id, card.discussion_id, card.session_id, card.host) == ("2b3b5c56de32", None, ARES, "hera")
    assert card.detail == "Which policy should be used for this evaluation?"
    assert (prose.question_id, prose.discussion_id, prose.session_id, prose.host) == (
        None, None, "98b49bcc-1792520694", "andoria-08")
    assert (steward_q.session_id, stall.session_id) == ("5e6f7a8b-1794003600", ARES)
    assert (stale.session_id, stale.detail) == (
        "", "conductor-nix-steward STATUS unchanged since 20261107T120000Z (tick 15m, 1 open)")
    assert (error.session_id, error.host, error.detail, error.kind) == ("", "clio", "ssh: timed out", "error")
    for page in (card, prose, steward_q, stall, stale, error):
        assert len(page.key) == 64 and page.item_id == "page:" + page.key[:32]

def test_dedupe_key_escapes_non_ascii_as_the_scanner_does():
    item = {"where": "local/x", "kind": "error", "detail": "caf\u00e9 \u2603"}
    assert dedupe_key("", item) == "19902fe05642b972bc0c9039fc478cfc8ec93a523db11da347dd47300eca9b25"

def test_a_question_keeps_its_discussion_id():
    (page,) = pages_of(**{**NO_PAGES, "questions": [question(discussion_id="9a8b7c6d5e4f3a2b1c0d9e8f")]})
    assert (page.question_id, page.discussion_id) == (None, "9a8b7c6d5e4f3a2b1c0d9e8f")
    item = {"where": "local/ares-pipeline", "kind": "question", "detail": "Shall I go on?",
            "discussion_id": "9a8b7c6d5e4f3a2b1c0d9e8f"}
    assert page.key == dedupe_key(ARES, item)

@pytest.mark.parametrize("empty", ["", None])
def test_an_empty_id_is_no_part_of_the_item(empty):
    (page,) = pages_of(**{**NO_PAGES, "questions": [question(question_id=empty, discussion_id=empty)]})
    assert (page.question_id, page.discussion_id) == (None, None)
    bare = {"where": "local/ares-pipeline", "kind": "question", "detail": "Shall I go on?"}
    assert page.key == dedupe_key(ARES, bare)

def test_a_held_observation_is_keyed_by_its_observation_id():
    held = question(question="Held A", observation_id="0123456789abcdef", question_id="2b3b5c56de32")
    (page,) = pages_of(**{**NO_PAGES, "questions": [held]})
    # the key of where, kind and observation_id alone:
    assert page.key == "29b56785d57397d79630bcce4f65c3ee20ecf1ccaff790b42bdd225582bbcaf3"
    (reworded,) = pages_of(**{**NO_PAGES, "questions": [{**held, "question": "Held B, reworded", "question_id": None}]})
    assert reworded.key == page.key
    assert (page.detail, page.question_id) == ("Held A", "2b3b5c56de32")

def test_a_steward_alert_is_keyed_as_the_scanner_wrote_it():
    alert = {**PASS["steward_alerts"][0], "tick": 15}
    (page,) = pages_of(**{**NO_PAGES, "steward_alerts": [alert]})
    assert (page.key, page.kind, page.where) == (dedupe_key("", alert), "steward", "steward")
    assert page.key != dedupe_key("", PASS["steward_alerts"][0])

def error(where, text="session status is error"):
    return {"where": where, "error": text}

def recovery(where, **changes):
    return {"where": where, "action": "Continue", "reason": "errored-session recovery", **changes}

@pytest.mark.parametrize("errors,actions,dropped", [
    ([error("local/x")], [recovery("local/x")], True),
    ([error("local/x")], [], False),
    ([error("local/x")], [recovery("local/y")], False),  # another session's recovery
    ([error("local/x")], [recovery("local/x", reason="user directive: continue until verified complete")], False),
    ([error("local/x")], [recovery("local/x", action="restart")], False),
    ([error("local/x", "restart failed")], [recovery("local/x")], False),  # only the status error is recovered
    ([error("andoria-08/glm-5.2")], [recovery("andoria-08/glm-5.2")], True),
])
def test_only_a_recovered_session_status_error_is_dropped(errors, actions, dropped):
    pages = pages_of(**{**NO_PAGES, "errors": errors, "actions": actions})
    assert [(pg.where, pg.detail) for pg in pages] == ([] if dropped else [(errors[0]["where"], errors[0]["error"])])

@pytest.mark.parametrize("where,host", [
    ("local_scan", "hera"), ("clio/fallback", "clio"), ("clio/fallback/~/.local/bin/agent-deck", "clio"),
    ("andoria-08/list", "andoria-08"),  # a host that could not be listed
    ("clio/ares", None), ("clio/ares/restart", None), ("clio/ares/direct-capture", None), ("clio/list/restart", None),
    ("local/x/restart", None), ("local/list", None), ("local/fallback", None),  # sessions of hera with those titles
    ("inbox_initial", None), ("steward_status", None), ("steward/conductor-nix-steward", None)])
def test_an_errors_where_says_whether_a_host_or_a_location_failed(where, host):
    p = parse_pass(with_pass(**{**NO_PAGES, "errors": [error(where, "boom")], "actions": []}), TZ)
    assert p.failed_hosts == (frozenset() if host is None else {host})
    assert p.failed_locations == ({where} if host is None else frozenset())

@pytest.mark.parametrize("where,host", [
    ("local/ares-pipeline", "hera"), ("local_scan", "hera"), ("steward", "hera"),
    ("steward/conductor-nix-steward", "hera"), ("clio/fallback/~/.local/bin/agent-deck", "clio"),
    ("andoria-08/glm-5.2", "andoria-08"), ("delphi-3bd4/lfm3", "delphi-3bd4")])
def test_host_of(where, host):
    assert host_of(where) == host

def test_a_location_is_clean_unless_it_or_something_under_it_failed():
    errors = [error("local/ares-pipeline/restart", "x"), error("local/x"), error("clio/ares/direct-capture", "y")]
    p = parse_pass(with_pass(**{**NO_PAGES, "errors": errors, "actions": []}), TZ)
    assert not location_clean(p, "local/ares-pipeline")  # an error under it
    assert not location_clean(p, "local/x")  # an error at it: a remote session in error is not scanned that pass
    assert location_clean(p, "local/ares") and location_clean(p, "local/ares-pipeline-2")  # names that only start alike
    assert not location_clean(p, "clio/ares") and location_clean(p, "clio/other")
    assert host_clean(p, "clio") and host_clean(p, "hera") and location_clean(p, "andoria-08/glm-5.2")

def test_a_location_is_read_only_when_the_pass_monitored_it_and_read_it_cleanly():
    p = parse_pass(with_pass(), TZ)                        # the fixture pass, which names three sessions
    assert sorted(p.session_ids) == ["andoria-08/glm-5.2", "local/ares-pipeline", "local/conductor-nix-steward"]
    assert location_read(p, "local/conductor-nix-steward") and location_read(p, "local/ares-pipeline")
    assert location_clean(p, "local/conductor-ares-steward") and not location_read(p, "local/conductor-ares-steward")
    failed = parse_pass(with_pass(errors=[error("local/conductor-nix-steward/direct-capture", "x")]), TZ)
    assert "local/conductor-nix-steward" in failed.session_ids and not location_read(failed, "local/conductor-nix-steward")

def test_hera_failing_leaves_none_of_its_locations_clean():
    p = parse_pass(with_pass(**{**NO_PAGES, "errors": [error("local_scan", "boom")]}), TZ)
    assert not host_clean(p, "hera") and not location_clean(p, "local/ares-pipeline")
    assert host_clean(p, "clio") and location_clean(p, "clio/ares")

def test_times_are_read_in_the_given_zone():
    summer = with_pass(timestamp="2026-07-01T12:00:00", completed_at="2026-07-01T12:00:30")
    assert parse_pass(summer, TZ).started_at == datetime(2026, 7, 1, 19, 0, tzinfo=UTC).timestamp()  # PDT, UTC-7
    assert parse_pass(summer, TZ).completed_at == datetime(2026, 7, 1, 19, 0, 30, tzinfo=UTC).timestamp()
    assert parse_pass(summer, "UTC").started_at == datetime(2026, 7, 1, 12, 0, tzinfo=UTC).timestamp()
    named = with_pass(timestamp="2026-11-07T14:12:08-08:00")  # a time that names its offset keeps it
    assert parse_pass(named, "UTC").started_at == 1794089528.0

@pytest.mark.parametrize("changes", [
    {"timestamp": None}, {"completed_at": None}, {"timestamp": "yesterday"}, {"completed_at": 1794090005},
    {"questions": None}, {"questions": {}}, {"questions": ["Which?"]}, {"questions": [{"where": "local/x"}]},
    {"questions": [{"where": 7, "question": "?"}]}, {"questions": [{"where": "local/x", "question": ["?"]}]},
    {"questions": [{"where": "local/x", "question": "?", "question_id": 7}]},
    {"questions": [{"where": "local/x", "question": "?", "observation_id": ["a"]}]},
    {"stalled_sessions": None}, {"stalled_sessions": [{"unchanged_seconds": 1}]},
    {"errors": None}, {"errors": [{"where": "local/x"}]}, {"errors": [{"error": "x"}]},
    {"actions": None}, {"actions": "none"}, {"actions": [7]},
    {"steward_alerts": {}}, {"steward_alerts": [{"where": "steward", "kind": "steward"}]},
    {"session_ids": []}, {"session_ids": {"local/x": 7}}], ids=repr)
def test_a_pass_that_is_not_what_the_scanner_writes_is_refused(changes):
    with pytest.raises(ValueError):
        parse_pass(with_pass(**changes), TZ)

@pytest.mark.parametrize("raw", [[], "pass", 7, None])
def test_a_pass_is_a_json_object(raw):
    with pytest.raises(ValueError):
        parse_pass(raw, TZ)

def test_a_pass_may_leave_out_session_ids_and_steward_alerts():
    p = parse_pass(with_pass(session_ids=None, steward_alerts=None), TZ)  # the scanner reads both with .get
    assert {pg.kind for pg in p.pages} == {"question", "stall", "error"}
    assert {pg.session_id for pg in p.pages} == {""} and p.session_ids == {}

def test_a_reader_that_has_read_nothing_is_unreadable(tmp_path):
    r = StateReader(tmp_path / "state.json", TZ)
    assert (r.status, r.last_good) == ("unreadable", None)
    assert r.read() is None and (r.status, r.last_good) == ("unreadable", None)  # there is no such file
    put(tmp_path / "state.json", RAW, 5)
    view = r.read()
    assert view is not None and r.status == "ok" and r.last_good is view

def test_a_failed_parse_leaves_the_stamp_unrecorded(tmp_path):
    whole = json.dumps(RAW)
    path = put(tmp_path / "state.json", "{" + "x" * (len(whole) - 1), 7)  # half written, but as long as the whole
    r = StateReader(path, TZ)
    assert r.read() is None and r.status == "unreadable"
    put(path, whole, 7)  # the same size and the same mtime: only a stamp never recorded lets this be read
    assert r.read() is not None and r.status == "ok"

def test_a_file_put_back_to_the_stamp_last_read_is_ok_again(tmp_path):
    whole = json.dumps(RAW)
    path = put(tmp_path / "state.json", whole, 7)
    r = StateReader(path, TZ)
    assert r.read() is not None
    put(path, whole[: len(whole) // 2], 8)
    assert r.read() is None and r.status == "stale"
    put(path, whole, 7)  # the stamp last read: there is nothing new to read, and nothing wrong
    assert r.read() is None and r.status == "ok"

def test_the_stamp_is_the_mtime_and_the_size(tmp_path):
    path = put(tmp_path / "state.json", RAW, 7)
    r = StateReader(path, TZ)
    assert r.read() is not None and r.read() is None
    put(path, json.dumps(RAW) + " ", 7)  # one byte longer, the same mtime
    assert r.read() is not None and r.read() is None
    os.utime(path, ns=(8, 8))  # the same size, a later mtime
    assert r.read() is not None and r.read() is None

class SavedAfterRead:
    """Stands in for the path of state.json: when its file has been read, `save` runs, as the scanner's save may land
    between a reader's read of the file and anything the reader does after it."""
    class Handle:
        def __init__(self, handle, save):
            self.handle, self.save = handle, save
        def __enter__(self):
            return self
        def __exit__(self, *exc):
            return self.handle.__exit__(*exc)
        def fileno(self):
            return self.handle.fileno()
        def read(self, *args):
            data = self.handle.read(*args)
            self.save()
            return data

    def __init__(self, path, save):
        self.path, self.save = path, save
    def open(self, mode):
        return self.Handle(self.path.open(mode), self.save)

def test_a_write_that_lands_after_the_read_is_not_missed(tmp_path):
    path = put(tmp_path / "state.json", RAW, 2)
    newer = {**RAW, "progress_watch": {"local/ares-pipeline": {"last_change_epoch": 1794090100}}}
    saves = []
    r = StateReader(SavedAfterRead(path, lambda: saves or saves.append(put(path, newer, 3))), TZ)
    first = r.read()
    assert first.progress["local/ares-pipeline"] == 1794088100.0 and first.mtime_ns == 2  # the file it read
    second = r.read()  # the stamp taken before that read is not the stamp of the save: the save is read now
    assert second is not None and second.progress["local/ares-pipeline"] == 1794090100.0 and second.mtime_ns == 3
    assert r.read() is None

def test_a_malformed_pass_is_a_failed_read_that_keeps_the_last_good_view(tmp_path):
    path = put(tmp_path / "state.json", RAW, 2)
    r = StateReader(path, TZ)
    view = r.read()
    put(path, {**RAW, "last_full_monitor_pass": {**PASS, "completed_at": "never"}}, 3)
    assert r.read() is None and r.status == "stale" and r.last_good is view
    put(path, RAW, 4)
    assert r.read() is not None and r.status == "ok"

def test_a_file_without_a_pass_is_a_view_without_one(tmp_path):
    for n, content in enumerate(({}, {"attention_delivery": {}, "progress_watch": {}})):
        view = StateReader(put(tmp_path / f"state{n}.json", content, 2), TZ).read()
        assert (view.mtime_ns, view.pass_result, view.receipts, view.progress) == (2, None, {}, {})

@pytest.mark.parametrize("content", [
    "", "null", "[]", "42", '"state"', "{", '{"a": ', '{"last_full_monitor_pass": null}',
    '{"last_full_monitor_pass": []}', '{"last_full_monitor_pass": {}}', '{"attention_delivery": []}',
    '{"attention_delivery": "none"}', '{"progress_watch": 5}', pytest.param("[" * 1_000_000, id="nested too deep"),
    pytest.param('{"a": ' + "9" * 5_000 + "}", id="an integer of 5000 digits")])
def test_content_that_cannot_be_used_is_a_failed_read_not_an_exception(tmp_path, content):
    r = StateReader(put(tmp_path / "state.json", content, 2), TZ)
    assert r.read() is None and (r.status, r.last_good) == ("unreadable", None)

def test_bytes_that_are_no_text_are_a_failed_read(tmp_path):
    path = tmp_path / "state.json"
    path.write_bytes(b'{"a": "\xff\xfe"}')
    r = StateReader(path, TZ)
    assert r.read() is None and r.status == "unreadable"

def test_a_directory_is_a_failed_read(tmp_path):
    r = StateReader(tmp_path, TZ)
    assert r.read() is None and r.status == "unreadable"

def test_a_zone_that_does_not_exist_fails_at_the_reader_not_in_a_read(tmp_path):
    with pytest.raises(ZoneInfoNotFoundError):
        StateReader(tmp_path / "state.json", "Nowhere/Nothing")

def test_a_view_carries_the_files_mtime(tmp_path):
    assert StateReader(put(tmp_path / "state.json", RAW, 2), TZ).read().mtime_ns == 2

def test_reading_changes_nothing(tmp_path):
    path = put(tmp_path / "state.json", RAW, 2)
    path.chmod(0o400)
    before = (path.read_bytes(), path.stat().st_mtime_ns, sorted(os.listdir(tmp_path)))
    r = StateReader(path, TZ)
    assert r.read() is not None and r.read() is None
    assert (path.read_bytes(), path.stat().st_mtime_ns, sorted(os.listdir(tmp_path))) == before

def test_a_receipt_keeps_five_fields_and_never_the_detail(tmp_path):
    view = StateReader(put(tmp_path / "state.json", RAW, 2), TZ).read()
    (key,) = view.receipts
    assert view.receipts[key] == Receipt(key, "stall", "local/ares-pipeline", None, None, 1794090004.0)
    assert [field.name for field in dataclasses.fields(Receipt)] == [
        "key", "kind", "where", "question_id", "discussion_id", "sent_at"]
    assert "No meaningful" not in repr(view.receipts) and "1435990000000000042" not in repr(view.receipts)

def test_a_receipt_carries_the_ids_of_a_card_and_of_a_discussion():
    raw = {"attention_delivery": {
        "a" * 64: {**GOOD_RECEIPT, "question_id": "2b3b5c56de32", "message_id": "1", "mentions": ["1"]},
        "b" * 64: {**GOOD_RECEIPT, "discussion_id": "9a8b7c6d5e4f3a2b1c0d9e8f", "thread_id": "5",
                   "sent_at": "2026-11-07T14:21:04"}}}
    receipts = parse_view(raw, 1, TZ).receipts
    assert receipts["a" * 64] == Receipt("a" * 64, "question", "local/x", "2b3b5c56de32", None, 1794090004.0)
    assert receipts["b" * 64] == Receipt(
        "b" * 64, "question", "local/x", None, "9a8b7c6d5e4f3a2b1c0d9e8f", 1794090064.0)

@pytest.mark.parametrize("entry", [
    {"kind": "question", "where": "local/x", "delivery_method": "manual"},  # a live one, by hand: no sent_at
    {**GOOD_RECEIPT, "sent_at": None}, {**GOOD_RECEIPT, "sent_at": "soon"}, {**GOOD_RECEIPT, "sent_at": 1794090004},
    {**GOOD_RECEIPT, "kind": None}, {**GOOD_RECEIPT, "kind": 5},
    {**GOOD_RECEIPT, "where": None}, {**GOOD_RECEIPT, "where": ["x"]},
    {**GOOD_RECEIPT, "question_id": 7}, {**GOOD_RECEIPT, "discussion_id": ["d"]},
    "text", 7, None, ["x"]], ids=repr)
def test_a_receipt_that_cannot_be_read_is_left_out_and_the_others_kept(entry):
    view = parse_view({"attention_delivery": {"f" * 64: entry, "e" * 64: GOOD_RECEIPT}}, 1, TZ)
    assert set(view.receipts) == {"e" * 64}

def test_progress_keeps_when_each_pane_last_changed():
    raw = {"progress_watch": {
        "local/a": {"fingerprint": "f", "last_alert_epoch": 0, "last_change_epoch": 1794088100},
        "local/b": {"last_change_epoch": 1794088200.5}, "local/c": {"last_change_epoch": "yesterday"},
        "local/d": {"fingerprint": "f"}, "local/e": "gone", "local/f": {"last_change_epoch": True},
        "local/g": {"last_change_epoch": 10**400}}}  # an integer no float can hold
    progress = parse_view(raw, 1, TZ).progress
    assert progress == {"local/a": 1794088100.0, "local/b": 1794088200.5}
    assert all(type(seconds) is float for seconds in progress.values())

@pytest.mark.parametrize("epoch", [float("nan"), float("inf"), float("-inf"), 1.79e12, -1, -0.5, 253370764800,
                                   10 ** 15])
def test_a_progress_time_c0_3_cannot_carry_is_left_out(epoch):               # M3 of the dashboard's whole-branch review
    text = json.dumps({"progress_watch": {"local/a": {"last_change_epoch": epoch}, "local/b": {"last_change_epoch": 0},
                                          "local/c": {"last_change_epoch": 253370764799}}})   # NaN and Infinity as JSON has them
    assert parse_view(json.loads(text), 1, TZ).progress == {"local/b": 0.0, "local/c": 253370764799.0}

@pytest.mark.parametrize("text", ["0001-01-01T00:00:00+14:00", "9999-12-31T23:59:59-12:00", "0001-01-01T00:00:00Z",
                                  "1969-12-31T23:59:59Z", "9999-01-01T00:00:00Z", "9999-12-31T23:59:59.999999Z"])
def test_a_limit_jobs_time_c0_3_cannot_carry_is_left_out(text):
    raw = {"session_limit_continue_jobs": {"a|1": {"where": "local/a", "scheduled_for": text},
                                           "a|2": {"where": "local/a", "scheduled_for": "9998-12-31T23:59:59Z"},
                                           "b|1": {"where": "local/b", "scheduled_for": text}}}
    assert parse_view(raw, 1, TZ).limit_jobs == {"local/a": (253370764799.0,)}

def test_limit_jobs_are_read_by_where_and_a_job_out_of_form_is_left_out():
    raw = {"session_limit_continue_jobs": {
        "local/pi-translate|2026-11-12T16:00-08:00": {"where": "local/pi-translate", "title": "pi-translate",
                                                      "scheduled_for": "2026-11-12T16:00:00-08:00", "pid": 1},
        "local/pi-translate|2026-11-11T16:00-08:00": {"where": "local/pi-translate",
                                                      "scheduled_for": "2026-11-11T16:00:00-08:00"},
        "clio/x|2026-11-12T09:00": {"where": "clio/x", "scheduled_for": "2026-11-12T09:00:00"},   # names no zone
        "junk": "soon", "local/y|z": {"where": 4, "scheduled_for": "2026-11-12T16:00:00-08:00"}}}
    view = parse_view(raw, 0, "America/Los_Angeles")
    assert view.limit_jobs == {"local/pi-translate": (1794441600.0, 1794528000.0)}
    assert parse_view({}, 0, "America/Los_Angeles").limit_jobs == {}
    with pytest.raises(ValueError):                                  # a section that is no object, as the other two
        parse_view({"session_limit_continue_jobs": []}, 0, "America/Los_Angeles")


def test_a_limit_jobs_time_is_read_as_the_catalog_reads_a_time_and_the_view_stands_without_the_section():
    forms = {"a|1": "2026-11-07T03:12:41Z", "a|2": "2026-11-06T19:15:08.61824-08:00", "a|3": "2026-11-06T19:15:08-08:00",
             "a|4": "2026-11-06T19:15:08", "a|5": "yesterday", "a|6": 1794021308, "a|7": None, "a|8": True}
    raw = {"session_limit_continue_jobs": {
        **{key: {"where": "local/a", "scheduled_for": text} for key, text in forms.items()},
        "b|1": {"where": "remote/b", "scheduled_for": "2026-11-07T03:12:41Z"}, "b|2": {"where": "remote/b"},
        "c|1": {"scheduled_for": "2026-11-07T03:12:41Z"}, "d|1": ["local/d", "2026-11-07T03:12:41Z"], "e|1": None}}
    jobs = parse_view(raw, 1, TZ).limit_jobs
    assert jobs == {"local/a": (1794021161.0, 1794021308.0, 1794021308.61824), "remote/b": (1794021161.0,)}
    assert all(type(at) is float for times in jobs.values() for at in times)
    assert parse_view({"session_limit_continue_jobs": None}, 1, TZ).limit_jobs == {}  # Go's and Python's "no section"
    assert StateView(1, None, {}, {}).limit_jobs == {}  # every earlier construction stands
    assert [f.name for f in dataclasses.fields(StateView)] == ["mtime_ns", "pass_result", "receipts", "progress",
                                                               "limit_jobs"]
    assert parse_view(RAW, 1, TZ).limit_jobs == {}  # the fixture's file holds no such section


def test_the_records_are_frozen():
    p = parse_pass(PASS, TZ)
    for record in (p, p.pages[0], Receipt("k", "stall", "local/x", None, None, 1.0), StateView(1, p, {}, {})):
        with pytest.raises(dataclasses.FrozenInstanceError):
            record.mtime_ns = 5


# The whole-branch review's F10 (treated as Critical): a page's owner is the session whose location its `where` is or
# lies under, so that an error the scanner keys with identity "" at a session's sub-location is still that session's.

POSITRON_WHERE = "local/tron-kernels"  # catalog_list.json's Positron-group session, 9b8a7c6d-1794005000
TRON = "9b8a7c6d-1794005000"

@pytest.mark.parametrize("where,owner", [
    ("local/tron-kernels", TRON), ("local/tron-kernels/restart", TRON), ("local/tron-kernels/attach", TRON),
    ("local/tron-kernels/direct-capture", TRON), ("andoria-08/glm-5.2/direct-recapture", "98b49bcc-1792520694"),
    ("local/tron", ""), ("local/tron-kernels-2/restart", ""),  # names that only begin alike are other locations
    ("local/x", ""), ("clio/fallback/~/.local/bin/agent-deck", ""), ("steward/conductor-nix-steward", ""),
    ("local_scan", "")])
def test_a_pages_owner_is_the_longest_session_location_its_where_is_or_lies_under(where, owner):
    ids = {**PASS["session_ids"], POSITRON_WHERE: TRON, "local/tron-kernels/x": "0f0f0f0f-1794000000"}
    (page,) = pages_of(**{**NO_PAGES, "session_ids": ids, "errors": [error(where, "boom")]})
    assert page.owner == owner
    # the scanner's own key is untouched: a sub-location's identity stays "" (scanstate's `session_id`)
    assert page.session_id == ids.get(where, "")
    assert page.key == dedupe_key(ids.get(where, ""), {"where": where, "kind": "error", "detail": "boom"})


def test_the_longest_owning_location_wins():
    ids = {POSITRON_WHERE: TRON, "local/tron-kernels/x": "0f0f0f0f-1794000000"}
    (page,) = pages_of(**{**NO_PAGES, "session_ids": ids, "errors": [error("local/tron-kernels/x/restart")]})
    assert page.owner == "0f0f0f0f-1794000000"


@pytest.mark.parametrize("where,named", [
    ("local/tron-kernels", True), ("local/tron-kernels/restart", True), ("andoria-08/glm-5.2/attach", True),
    ("local/list", True), ("local/fallback", True),  # sessions of hera with those titles
    ("local_scan", False), ("steward", False), ("steward_status", False), ("inbox_initial", False),
    ("andoria-08/list", False), ("clio/fallback", False), ("clio/fallback/~/.local/bin/agent-deck", False),
    ("steward/conductor-nix-steward", False), ("local", False), ("local/", False)])
def test_a_where_names_a_session_only_as_a_sessions_location(where, named):
    assert names_a_session(where) is named


# Phase 2D, Task 1: the module's own account of how the scanner saves its state, which KP4 changed.

from agent_inbox.readers import scanstate

def test_the_docstring_says_that_the_scanner_writes_its_state_whole():
    assert "os.replace" in scanstate.__doc__ or "renames" in scanstate.__doc__
