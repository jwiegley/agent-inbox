# gateway/tests/test_declared_accept.py
"""A declared question bound, waiting and judged (phase 2D, Task 7a; contracts C8.12; G-20, the verdict): a record is
bound to the one session of hera's own listing whose tmux session is its own, waits for that session to say something
after it, and is accepted only when the session's next completed response holds its ask word for word, as C8.12's
`ask:` item; what proves nothing leaves it waiting, and the `question` read is made at most once in 10 s for a
session. Tasks 7b to 10 import this file's helpers."""
import hashlib
import json
import logging
from dataclasses import replace
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

from agent_inbox.clock import parse_ts, ts
from agent_inbox.declared import Reading, reading
from agent_inbox.engine import Engine
from agent_inbox.model import display_digest
from agent_inbox.readers.catalog import HostState, parse_session
from agent_inbox.readers.declarations import Spool, from_json, spool_dir
from agent_inbox.readers.scanstate import StateView, parse_pass
from agent_inbox.readers.transcripts import LAUNCHER_FAILED, Transcripts
from agent_inbox.shape.declared import shape_ask
from agent_inbox.shape.risk import find_action
from agent_inbox.sources import Output
from agent_inbox.store import get_item
from tests.fakes import FIXTURES, FakeSources
from tests.helpers import ARES, CTX_NOW, contract_blocks, declare, fake_runner, make_ctx, open_ids, run

# Test helpers
from tests.test_engine_register import live as live_sources                    # a LiveSources under tmp_path

ARGV = ["--ask", "Push the ingest fix to origin/main now?", "--option", "A|Push now|CI starts", "--option", "B|Hold|nothing changes",
        "--recommended", "A", "--blocking", "--deadline", "2h", "--default", "B", "--protected"]       # C8.12's sentence
ASK = ARGV[1]
BODY = "The fix passes the ingest suite, and main has not moved since I rebased.\n\nPush the ingest fix to origin/main now?"
SESSIONS = {s.id: s for s in (parse_session(r, "hera", None) for r in json.loads((FIXTURES / "catalog_list.json").read_text()))}
TRON = "9b8a7c6d-1794005000"                   # the fixture's other session of hera's own, in the group Positron
HERA_UP = {"hera": HostState(True, 0.0, CTX_NOW)}
# The app's fixture of a declared poll, C8.12's example on C1.7's first asker with its times alone moved, and the
# display digest that the app's plan gives for it ("One vector for both"): the app's tests pin both on their side.
APP_POLL = Path(__file__).resolve().parents[2] / "app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/declared-poll.json"
APP_POLL_DIGEST = "f78048fae7442542339c3bcb8dc2509d1183336c165bce741dbea0aa0f380ff8"
APP_POLL_AT, APP_POLL_SINCE = "2026-11-07T22:08:05.412Z", "2026-11-07T22:08:09.000Z"     # the fixture's times: declared, and said
FAILED = {"test_a_judging_that_fails_is_logged_and_the_tick_goes_on": ["engine.declarations_failed"]}     # its judging is made to fail

def failures(caplog):
    """The names of the events of the test's own log that end `failed`, each a guard's word that something raised or
    could not be read, in the log's order: the engine's, the reply matcher's, withdrawal's and every other's."""
    logged = [json.loads(r.getMessage()) for r in caplog.get_records("call") if r.name == "agent_inbox"]    # the test's own
    return [e["event"] for e in logged if e["event"].endswith("failed")]

@pytest.fixture(autouse=True)
def no_judging_failed(request, caplog):
    """The engine's guard would hide a judging that raised, and the record would only seem to wait; and so would
    every other guard of the tick hide its own failure (M16 of the review). So every test of this file, and of each
    file that takes this guard as its own (`noqa: F401`), ends with no event in its log whose name ends `failed`,
    but those that its module's FAILED names, each with the events that it makes."""
    caplog.set_level(logging.INFO, logger="agent_inbox")
    yield
    assert failures(caplog) == getattr(request.module, "FAILED", {}).get(request.node.name, [])

def scene(tmp_path, *, sessions=SESSIONS, hosts=HERA_UP, fleet=False):
    """A context, an engine over a FakeSources at CTX_NOW with hera listed and a spool under `tmp_path`, those
    sources, and that spool. With `fleet` the context is made with the fixture fleet, whose catalog lists ARES, for a
    test that posts to the API or sends by the direct route."""
    ctx = make_ctx(tmp_path / "state", with_fixture_fleet=fleet)
    sources = FakeSources(now=CTX_NOW, sessions=dict(sessions), hosts=dict(hosts), stewards={}, spool=tmp_path / "spool")
    return ctx, Engine(ctx, sources), sources, sources.spool()

def said(sources, text, *, at, version="v1", request="r1", message="m1", session=ARES):
    """`session`'s last response is `text`, completed at `at`: what `session output` gives of it, its last block,
    and what a `question` read gives, the message whole."""
    sources.outputs[session] = Output("read", text.split("\n\n")[-1], version, at)
    sources.transcripts[session] = {"outcome": "completed", "request_id": request, "message_id": message, "body": text}

def moved(sources, read, *, session=ARES):
    """`session` has said something later, and its `question` read is `read`."""
    sources.outputs[session] = Output("read", "Something later.", "v9", CTX_NOW + 30)
    sources.transcripts[session] = dict(read)

def tick_at(ctx, engine, sources, t):
    """One tick with both clocks at `t`."""
    ctx.clock.t = sources.now = t
    run(engine.tick())

def waits(spool, made):
    return (spool.path / (made["id"] + ".json")).exists()

def verdict_of(ctx, record_id):
    return ctx.db.execute("SELECT * FROM declarations WHERE id = ?", (record_id,)).fetchone()

def verdict(ctx, record_id):
    row = verdict_of(ctx, record_id)
    return None if row is None else (row["verdict"], row["reason"])

def question_calls(sources):
    return sum(1 for call in sources.calls if call[0] == "question")

def message_count(ctx, chat_id, sender):
    return ctx.db.execute("SELECT COUNT(*) FROM messages WHERE chat_id = ? AND json_extract(data, '$.from') = ?",
                          (chat_id, sender)).fetchone()[0]

def events(caplog):
    return [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]

def page_pass(sources, *, where, question, at):
    """A new pass, begun at `at` and read cleanly, whose one page is a prose question at `where`, ARES's location;
    with `question` None it pages nothing and names the location all the same."""
    local = datetime.fromtimestamp(at, ZoneInfo("America/Los_Angeles")).replace(tzinfo=None)
    raw = {"timestamp": local.isoformat(timespec="seconds"), "completed_at": (local + timedelta(seconds=1)).isoformat(timespec="seconds"),
           "questions": [] if question is None else [{"where": where, "question": question, "status": "waiting"}], "stalled_sessions": [],
           "steward_alerts": [], "actions": [], "errors": [], "session_ids": {where: ARES}}
    sources.state = StateView(int(at), parse_pass(raw, "America/Los_Angeles"), {}, {})
    sources.state_changed = True

def accepted_ask(tmp_path, argv=ARGV, *, fleet=False):
    """C8.12's example declared at CTX_NOW, said at CTX_NOW + 4 and accepted by a tick at CTX_NOW + 5: the scene and
    the record. The response is kept at version v1, request r1, message m1."""
    ctx, engine, sources, spool = scene(tmp_path, fleet=fleet)
    made = declare(spool.path, argv, now=CTX_NOW)
    said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)
    return ctx, engine, sources, spool, made


def test_a_record_waits_until_its_session_says_something_after_it(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, ARGV, now=CTX_NOW)
    said(sources, BODY, at=CTX_NOW - 1); tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert open_ids(ctx) == [] and verdict(ctx, made["id"]) is None and waits(spool, made)   # the response is older than the record
    assert question_calls(sources) == 0                          # nothing it could decide: no read is spent

def test_a_response_at_the_records_own_instant_decides_it(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, ARGV, now=CTX_NOW)
    said(sources, BODY, at=CTX_NOW); tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert verdict(ctx, made["id"]) == ("item", None)            # "at or after the record's `at`": the instant itself counts (M21)

def test_the_declared_ask_in_the_next_response_makes_c8_12s_item(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    item = get_item(ctx.db, "ask:" + made["id"])
    want = json.loads(contract_blocks("8.12")[1])                # the item's example
    for key in ("kind", "source", "shape", "ask", "context", "context_format", "options", "escapes", "blocking", "time_sensitive",
                "default", "risk", "command", "fingerprint", "native", "form", "chat"):
        assert item[key] == want[key], key
    assert item["since"] == ts(CTX_NOW + 4) and item["deadline"] == made["deadline"] and item["asker"]["session_id"] == ARES
    assert (item["state"], item["stream"], item["positron"]) == ("open", "blocking", False)
    assert not waits(spool, made)
    row = verdict_of(ctx, made["id"])
    assert (row["verdict"], row["item_id"], row["session_id"], row["judged_at"]) == ("item", item["id"], ARES, CTX_NOW + 5)
    assert json.loads(row["record"]) == made
    assert json.loads(row["response"]) == {"timestamp": CTX_NOW + 4, "request_id": "r1", "message_id": "m1", "content_version": "v1", "content_sha256": None}

def test_c8_12s_example_shaped_is_the_apps_fixture_one_vector_for_both_sides():
    record = {**json.loads(contract_blocks("8.12")[0]), "at": APP_POLL_AT, "deadline": "2026-11-08T00:08:05.412Z"}    # two hours on
    item = shape_ask(from_json(record), session=SESSIONS[ARES], since=parse_ts(APP_POLL_SINCE), body=BODY, positron_hosts=(),
                     bound=False, capped=False)
    assert display_digest(item) == APP_POLL_DIGEST               # in any tree: a key that the two sides read differently fails here (M7)
    if APP_POLL.exists():                                        # and by the app's own file, field for field, where the tree holds it
        want = json.loads(APP_POLL.read_text(encoding="utf-8"))
        filled = ("seq", "rev", "display_digest", "tag")         # what the store fills
        assert want["display_digest"] == APP_POLL_DIGEST
        mine = {key: value for key, value in item.items() if key not in filled}
        # A key that the app's file does not name reads null there (C0.2), as `about` does, which J90 added (C8.21)
        assert mine == {**dict.fromkeys(mine), **{key: value for key, value in want.items() if key not in filled}}

def test_a_response_with_no_version_is_kept_by_its_contents_hash(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, ARGV, now=CTX_NOW)
    said(sources, BODY, at=CTX_NOW + 4, version=None); tick_at(ctx, engine, sources, CTX_NOW + 5)    # as a Pi session's read
    kept = json.loads(verdict_of(ctx, made["id"])["response"])
    assert (kept["content_version"], kept["content_sha256"]) == (None, hashlib.sha256(ASK.encode()).hexdigest())

def test_a_paraphrased_ask_is_dropped_not_asked(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, ARGV, now=CTX_NOW)
    said(sources, "The fix passes.\n\nShould we push the ingest fix to origin/main now?", at=CTX_NOW + 4)
    tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert open_ids(ctx) == [] and verdict(ctx, made["id"]) == ("dropped", "not_asked") and not waits(spool, made)

NOTHING = {
    "no_timestamp": lambda s: s.outputs.update({ARES: Output("read", ASK, "v1", None)}),
    "output_failed": lambda s: s.outputs.update({ARES: Output("failed")}),
    "response_of_no_text": lambda s: s.outputs.update({ARES: Output("read", " \n", "v1", CTX_NOW + 4)}),   # every body holds it
    "identity_failed": lambda s: s.identities.update({ARES: None}),
    "question_pending": lambda s: s.transcripts.update({ARES: {"outcome": "pending"}}),
    "question_held": lambda s: s.transcripts.update({ARES: {"outcome": "held", "reason": "conversation changed"}}),
    "launcher_failed": lambda s: s.transcripts.update({ARES: dict(LAUNCHER_FAILED)}),
    "body_lacks_the_response": lambda s: s.transcripts.update(
        {ARES: {"outcome": "completed", "request_id": "r1", "message_id": "m1", "body": "An older message."}})}

@pytest.mark.parametrize("why", sorted(NOTHING))
def test_what_proves_nothing_leaves_the_record_waiting(tmp_path, why):
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, ARGV, now=CTX_NOW)
    said(sources, BODY, at=CTX_NOW + 4); NOTHING[why](sources)
    tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert waits(spool, made) and verdict(ctx, made["id"]) is None and open_ids(ctx) == []
    said(sources, BODY, at=CTX_NOW + 4); sources.identities.clear()          # read again 10 s on, it is proved
    tick_at(ctx, engine, sources, CTX_NOW + 15)
    assert verdict(ctx, made["id"]) == ("item", None)

def test_the_question_read_is_made_at_most_once_in_10_s_for_a_session(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    declare(spool.path, ARGV, now=CTX_NOW)
    said(sources, BODY, at=CTX_NOW + 4); sources.transcripts[ARES] = {"outcome": "held", "reason": "x"}
    for t, reads in ((5, 1), (10, 1), (14, 1), (15, 2), (20, 2)):
        tick_at(ctx, engine, sources, CTX_NOW + t)
        assert question_calls(sources) == reads, t
    outputs = [call for call in sources.calls if call[0] == "output"]
    assert outputs[0] == ("output", ARES, None) and outputs[1] == ("output", ARES, "v1")    # read at each tick, by its version

def test_a_record_of_no_listed_session_or_of_two_is_dropped_unbound(tmp_path):
    twin = replace(SESSIONS[ARES], id="0a1b2c3e-1794000001", title="ares-twin")            # a second row under the same tmux session
    cases = {"no_session": {TRON: SESSIONS[TRON]}, "two_sessions": {**SESSIONS, twin.id: twin},
             "stopped": {**SESSIONS, ARES: replace(SESSIONS[ARES], status="stopped")},
             "archived": {**SESSIONS, ARES: replace(SESSIONS[ARES], archived=True)},
             "a_remotes_row": {**SESSIONS, ARES: replace(SESSIONS[ARES], host="clio", remote="clio")}}
    for case, sessions in cases.items():
        ctx, engine, sources, spool = scene(tmp_path / case, sessions=sessions)
        made = declare(spool.path, ARGV, now=CTX_NOW)
        said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)
        assert verdict(ctx, made["id"]) == ("dropped", "unbound") and open_ids(ctx) == [] and not waits(spool, made), case
        assert not {call[0] for call in sources.calls} & {"output", "identity", "question"}, case    # nothing is read of any session

def test_a_conductors_session_takes_no_declaration(tmp_path):
    steward = replace(SESSIONS[ARES], conductor_name="nix-steward")
    ctx, engine, sources, spool = scene(tmp_path, sessions={**SESSIONS, ARES: steward})
    made = declare(spool.path, ARGV, now=CTX_NOW)
    said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert verdict(ctx, made["id"]) == ("dropped", "conductor") and open_ids(ctx) == []

def test_while_heras_listing_failed_the_record_waits(tmp_path):
    for case, hosts in (("unreachable", {"hera": HostState(False, CTX_NOW, None)}), ("never_tried", {})):
        ctx, engine, sources, spool = scene(tmp_path / case, sessions={}, hosts=hosts)
        made = declare(spool.path, ARGV, now=CTX_NOW)
        tick_at(ctx, engine, sources, CTX_NOW + 5)
        assert waits(spool, made) and verdict(ctx, made["id"]) is None, case      # not `unbound`: no listing says so
        tick_at(ctx, engine, sources, CTX_NOW + 601)
        assert verdict(ctx, made["id"]) == ("dropped", "expired"), case           # its 600 s run all the same

def test_a_fifth_waiting_record_drops_the_one_with_the_latest_at(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    made = [declare(spool.path, ["--ask", f"Question {n}?"], now=CTX_NOW + n) for n in (3, 0, 4, 1, 2)]   # written in no order
    made.sort(key=lambda record: record["at"])
    tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert [verdict(ctx, record["id"]) for record in made] == [None, None, None, None, ("dropped", "too_many")]

def test_a_record_that_waited_600_s_is_expired(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, ARGV, now=CTX_NOW)
    tick_at(ctx, engine, sources, CTX_NOW + 600); assert verdict(ctx, made["id"]) is None
    tick_at(ctx, engine, sources, CTX_NOW + 600.5); assert verdict(ctx, made["id"]) == ("dropped", "expired")

def test_a_restart_judges_a_waiting_record_by_the_same_at(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, ARGV, now=CTX_NOW); tick_at(ctx, engine, sources, CTX_NOW + 300)
    engine2 = Engine(ctx, sources)                               # a new process: nothing in memory
    tick_at(ctx, engine2, sources, CTX_NOW + 599); assert verdict(ctx, made["id"]) is None and waits(spool, made)
    tick_at(ctx, engine2, sources, CTX_NOW + 601); assert verdict(ctx, made["id"]) == ("dropped", "expired")

def test_two_records_that_one_response_accepts_leave_the_later(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    first = declare(spool.path, ARGV, now=CTX_NOW); second = declare(spool.path, ARGV, now=CTX_NOW + 1)   # the same ask, twice
    other = declare(spool.path, ["--ask", "Something never asked?"], now=CTX_NOW + 2)
    late = declare(spool.path, ["--ask", "Declared after it spoke?"], now=CTX_NOW + 4.5)
    said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert verdict(ctx, first["id"]) == ("dropped", "not_asked") == verdict(ctx, other["id"])
    assert verdict(ctx, second["id"]) == ("item", None) and open_ids(ctx) == ["ask:" + second["id"]]
    assert verdict(ctx, late["id"]) is None and waits(spool, late)     # this response is older than it: it waits for the next

def test_an_ask_said_by_another_session_accepts_nothing(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, ARGV, now=CTX_NOW)                # the record carries ARES's tmux session
    said(sources, BODY, at=CTX_NOW + 4, session=TRON)            # only the other session says the ask, word for word
    said(sources, "Still rebasing.", at=CTX_NOW + 4, request="r7", message="m7")
    tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert open_ids(ctx) == [] and verdict(ctx, made["id"]) == ("dropped", "not_asked")
    assert {call[1] for call in sources.calls if call[0] in ("output", "identity")} == {ARES}      # the other session is not read
    assert ctx.db.execute("SELECT COUNT(*) FROM items WHERE json_extract(data, '$.asker.session_id') = ?", (TRON,)).fetchone()[0] == 0

def test_declare_accepted_logs_ids_and_field_names_alone(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    (event,) = [e for e in events(caplog) if e["event"] == "declare.accepted"]
    assert {key: value for key, value in event.items() if key != "at"} == {
        "event": "declare.accepted", "id": made["id"], "session": ARES, "verdict": "item", "options": True, "recommended": True,
        "blocking": True, "deadline": True, "default": True, "protected": True}
    for said_by_record in ("Push the ingest fix", "Push now", "CI starts", "agentdeck_ares"):
        assert said_by_record not in caplog.text
    assert "Push" not in "".join(row["body"] for row in ctx.db.execute("SELECT body FROM audit"))

def test_a_positron_sessions_ask_item_is_withheld_as_any_item_of_that_session(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, ARGV, tmux_session=SESSIONS[TRON].tmux_session, now=CTX_NOW)
    said(sources, BODY, at=CTX_NOW + 4, session=TRON); tick_at(ctx, engine, sources, CTX_NOW + 5)
    item = get_item(ctx.db, "ask:" + made["id"])
    assert (item["positron"], item["asker"]["session_id"]) == (True, TRON)       # C1.6: its group is Positron

def test_an_engine_over_a_production_context_never_lists_the_home_spool(tmp_path, monkeypatch):
    home = tmp_path / "home"
    monkeypatch.setattr(Path, "home", classmethod(lambda cls: home))
    ctx = make_ctx(tmp_path / "state")                           # env prod, as nearly every test's context is
    live = home / ".local/state/agent-inbox/declarations"
    assert spool_dir(ctx.cfg) == live                            # where production's spool would be
    made = declare(live, ARGV, now=CTX_NOW)                      # one valid record there
    sources = FakeSources(now=CTX_NOW, sessions=dict(SESSIONS), hosts=dict(HERA_UP), stewards={})     # no spool given
    said(sources, BODY, at=CTX_NOW + 4)
    tick_at(ctx, Engine(ctx, sources), sources, CTX_NOW + 5)
    assert (live / (made["id"] + ".json")).exists() and open_ids(ctx) == []
    assert ctx.db.execute("SELECT COUNT(*) FROM declarations").fetchone()[0] == 0
    fleet = make_ctx(tmp_path / "fleet", with_fixture_fleet=True)                # and the context's own LiveSources
    assert fleet.sources.spool().path == fleet.cfg.state_dir / "declarations"

def test_a_judging_that_fails_is_logged_and_the_tick_goes_on(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, engine, sources, spool = scene(tmp_path)
    def no_spool():
        raise OSError("the spool's own failure")
    sources.spool = no_spool
    tick_at(ctx, engine, sources, CTX_NOW + 5)                   # the tick raises nothing, and ends
    assert [e["error"] for e in events(caplog) if e["event"] == "engine.declarations_failed"] == ["oserror"]
    assert [call[0] for call in sources.calls].count("snapshot") == 1

def test_the_live_sources_read_a_sessions_output_and_its_identity_by_their_runner(tmp_path):
    calls = []
    identity = {"session": ARES, "thread": "thread-1", "tool": "claude"}
    output = {"content": ASK, "content_version": "v1", "timestamp": "2026-11-07T22:20:14Z"}
    cfg, sources = live_sources(tmp_path, fake_runner({("session", "output"): output, "identity": identity}, calls))
    assert run(sources.output(SESSIONS[ARES], "v0")) == Output("read", ASK, "v1", CTX_NOW + 4)
    assert run(sources.identity(SESSIONS[ARES])) == identity
    (asked_output, _), (asked_identity, payload) = calls
    assert asked_output[1:] == ["session", "output", "--json", "--if-version", "v0", ARES]
    assert asked_identity[-1] == "identity" and str(tmp_path / "router" / "director") in asked_identity
    assert json.loads(payload) == {"where": "local/ares-pipeline", "session": {"id": ARES}}
    assert sources.spool().path == tmp_path / "declarations"     # the one it was given, not the home's

def test_the_identity_read_is_none_with_no_approved_copy_and_for_another_sessions(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    cfg, calls = make_ctx(tmp_path).cfg, []
    unapproved = Transcripts(cfg, lambda: None, run=fake_runner({"identity": {"session": ARES}}, calls))
    assert run(unapproved.identity(SESSIONS[ARES])) is None and calls == []      # no launcher is run
    another = Transcripts(cfg, lambda: tmp_path / "router", run=fake_runner({"identity": {"session": TRON}}, calls))
    assert run(another.identity(SESSIONS[ARES])) is None and len(calls) == 1
    assert [e["session"] for e in events(caplog) if e["event"] == "conductor.no_identity"] == [ARES]

def test_a_failed_identity_counts_as_the_sessions_question_read(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, ARGV, now=CTX_NOW)
    said(sources, BODY, at=CTX_NOW + 4); sources.identities[ARES] = None        # the launcher fails
    tick_at(ctx, engine, sources, CTX_NOW + 5)
    sources.identities.clear()                                                   # and answers from then on
    tick_at(ctx, engine, sources, CTX_NOW + 10)
    identities = [call for call in sources.calls if call[0] == "identity"]
    assert (len(identities), question_calls(sources), verdict(ctx, made["id"])) == (1, 0, None)     # paced out, 5 s on
    tick_at(ctx, engine, sources, CTX_NOW + 15)
    assert question_calls(sources) == 1 and verdict(ctx, made["id"]) == ("item", None)

def test_the_response_kept_is_dropped_by_an_unconfirmed_read_and_kept_through_a_failed_one(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, ARGV, now=CTX_NOW)
    said(sources, BODY, at=CTX_NOW - 1)                          # older than the record: it decides nothing
    for t, read in ((5, None), (10, Output("failed")), (15, Output("unconfirmed")), (20, None)):
        if read is not None:
            sources.outputs[ARES] = read
        tick_at(ctx, engine, sources, CTX_NOW + t)
    asked_by = [call[2] for call in sources.calls if call[0] == "output"]
    assert asked_by == [None, "v1", "v1", None]                  # a failed read keeps the version; an unconfirmed one drops it
    assert question_calls(sources) == 0 and verdict(ctx, made["id"]) is None and waits(spool, made)

def test_an_unchanged_read_is_the_response_kept(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, ARGV, now=CTX_NOW)
    said(sources, BODY, at=CTX_NOW + 4); sources.transcripts[ARES] = {"outcome": "held", "reason": "x"}
    tick_at(ctx, engine, sources, CTX_NOW + 5)                   # read in full and kept; its `question` read proves nothing
    said(sources, BODY, at=CTX_NOW + 4); sources.outputs[ARES] = Output("unchanged", version="v1")
    tick_at(ctx, engine, sources, CTX_NOW + 15)
    assert get_item(ctx.db, "ask:" + made["id"])["since"] == ts(CTX_NOW + 4)     # judged by the response kept
    assert json.loads(verdict_of(ctx, made["id"])["response"])["content_version"] == "v1"

def test_reading_takes_only_a_completed_read_that_names_its_request_its_message_and_its_body():
    completed = {"outcome": "completed", "request_id": "r1", "message_id": "m1", "body": BODY, "pending_questions": []}
    assert reading(completed) == Reading("completed", "r1", "m1", BODY)
    assert reading({"outcome": "pending", "request_id": "r1", "body": ""}) == Reading("pending")
    for proves_nothing in ({**completed, "message_id": None}, {**completed, "request_id": None}, {**completed, "body": None},
                           {"outcome": "held", "reason": "conversation changed"}, dict(LAUNCHER_FAILED), {}, {"outcome": "idle"}):
        assert reading(proves_nothing) == Reading("nothing"), proves_nothing

def test_shape_ask_carries_what_the_record_states_and_no_more(tmp_path):
    def shaped(argv, *, bound=False, capped=False):
        record = from_json(declare(tmp_path, argv, now=CTX_NOW))
        return shape_ask(record, session=SESSIONS[ARES], since=CTX_NOW + 4, body="Which way?", positron_hosts=(), bound=bound,
                         capped=capped)
    two = ["--ask", "Which way?", "--option", "A|Left", "--option", "B|Right|the long road"]
    plain = shaped(two, bound=True)
    assert (plain["blocking"], plain["time_sensitive"]) == ({"value": False, "how": None, "blocks": None}, {"value": False, "how": None})
    assert (plain["deadline"], plain["default"], plain["stream"]) == (None, None, "rest")
    assert plain["risk"] == {"level": "routine", "rule": None, "context_word": None}
    assert [(o["key"], o["label"], o["description"], o["recommended"]) for o in plain["options"]] == [
        ("A", "Left", None, False), ("B", "Right", "the long road", False)]
    assert plain["escapes"] == {"reply": None, "chat": {"enabled": True, "via": "discussion", "reason": None}, "more": None, "drop": None}
    urgent = two + ["--risky", "--time-sensitive"]
    assert shaped(urgent)["risk"] == {"level": "risky", "rule": "declared-risky", "context_word": None}
    assert shaped(urgent)["time_sensitive"] == {"value": True, "how": "declared"}
    assert shaped(urgent, capped=True)["time_sensitive"] == {"value": False, "how": None}       # the cap takes it (Task 7c)
    raised = shaped(["--ask", ASK, "--option", "A|Now", "--option", "B|Later", "--risky"])       # the vocabulary's own rule
    assert raised["risk"] == {"level": "protected", "rule": "vocab:" + find_action(ASK), "context_word": None}

def test_an_accepted_record_whose_file_stays_is_judged_no_second_time(tmp_path, monkeypatch, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    monkeypatch.setattr(Spool, "remove", lambda self, record_id: None)       # the spool's files cannot be removed
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    assert waits(spool, made) and verdict(ctx, made["id"]) == ("item", None)     # accepted, and its file still there, valid and in its time
    row, item = dict(verdict_of(ctx, made["id"])), get_item(ctx.db, "ask:" + made["id"])
    sources.outputs[ARES] = Output("unchanged", version="v1"); sources.calls.clear()
    tick_at(ctx, engine, sources, CTX_NOW + 20)                  # past the 10 s pace: a record judged again would be read for
    assert [call[0] for call in sources.calls if call[0] in ("output", "identity", "question")] == ["output"]   # the standing one's alone
    assert dict(verdict_of(ctx, made["id"])) == row and get_item(ctx.db, "ask:" + made["id"]) == item
    assert ctx.db.execute("SELECT COUNT(*) FROM declarations").fetchone()[0] == 1
    assert [e["event"] for e in events(caplog) if e["event"].startswith("declare.")] == ["declare.accepted"]    # logged once

