# gateway/tests/test_stewards.py
import dataclasses, json, os, shutil, threading
from pathlib import Path
import pytest
from agent_inbox.readers.stewards import (parse_status, parse_ledger, parse_decisions, parse_state, ready, parse_q_line,
                                          parse_default_by, parse_receipt, parse_topic, read_digest, stale,
                                          StewardReader, Decision, Digest, Ledger, Member, QuestionRow, StewardState,
                                          StewardStatus, DIGEST_READ_MOST, S1_TEXT_VERSION, read_s1)
from agent_inbox.readers import stewards as stewards_module
from tests.helpers import contract_section

FIXTURES = Path(__file__).parent / "fixtures"
FIX = FIXTURES / "conductor/nix-steward"
T0 = 1794090000.0

def test_status_and_ledger():
    s = parse_status((FIX / "STATUS").read_text())
    assert (s.stamp, s.tick, s.open, s.waiting_john, s.last_post, s.doorbell) == (1794091200.0, 15, 2, 1, 1794088800.0, "ok")
    led = parse_ledger((FIX / "LEDGER.md").read_text())
    assert [q.q for q in led.questions] == ["nix-4", "nix-5"] and led.questions[0].rung == "john"
    assert led.questions[0].default_by == "hold 17:00Z" and led.items[0].state == "waiting-john"
    assert parse_status("not a status line") is None

def test_decisions():
    d1, d2, d3 = parse_decisions((FIX / "DECISIONS.md").read_text())
    assert (d1.n, d1.q_id, d1.letter, d1.option, d1.who_kind) == (1, "nix-1", "A", "wait", "default")
    assert (d2.q_id, d2.letter, d2.who_kind) == ("nix-3", "B", "john")
    assert (d3.q_id, d3.letter, d3.who_kind) == (None, None, "worker")

@pytest.mark.parametrize("text,is_ready", [('{"text_version": 1}', True), ('{"text_version": "2"}', True), ("{}", False),
    ('{"text_version": 0}', False), ('{"text_version": 1, "closed": "20261107T230000Z"}', False), ("{broken", False)])
def test_text_version_gate(text, is_ready):
    assert ready(parse_state(text)) is is_ready

def test_q_lines():
    q = parse_q_line("Q nix-1: no backlog, 2 idle (pi, pi-agent-mail): A wait, B seed backlog?")
    assert (q.q_id, q.text, q.options, q.still_open) == ("nix-1", "no backlog, 2 idle (pi, pi-agent-mail)",
                                                         (("A", "wait"), ("B", "seed backlog")), False)
    q = parse_q_line("Q ingest-3 still open 4h: HF org for glm-5.3-fp8: A positron-internal, B positron-ai?")
    assert (q.text, q.still_open) == ("HF org for glm-5.3-fp8", True)
    assert parse_q_line("Should I push now?") is None

def test_default_by_cells():
    assert parse_default_by("hold 17:00Z", T0) == ("hold", "17:00Z", 1794157200.0)
    assert parse_default_by("A wait by 20261106T064000Z", T0) == ("A wait", "20261106T064000Z", 1793947200.0)
    assert parse_default_by("B wait by 2026-11-06T22:40Z", T0) == ("B wait", "2026-11-06T22:40Z", 1794004800.0)
    assert parse_default_by("17:00Z", T0) == (None, "17:00Z", 1794157200.0)
    assert parse_default_by("-", T0) == (None, None, None)

def test_receipts():
    assert parse_receipt("Relayed.\napplied nix-4 A at 22:41Z") == ("applied", "nix-4", "A", "22:41")
    assert parse_receipt("closed nix-4 D-3, nothing applied") == ("closed", "nix-4", None, "D-3")
    assert parse_receipt("applied nix-4 A") is None

def test_reader_rereads_on_mtime(tmp_path):
    shutil.copytree(FIX, tmp_path / "nix-steward")
    r = StewardReader(tmp_path)
    files = r.scan()["nix-steward"]
    assert files.channel == "nix-config" and ready(files.state) and len(files.decisions) == 3
    with open(tmp_path / "nix-steward/DECISIONS.md", "a") as f:
        f.write("D-4 20261107T231000Z nix-4 drop hold | by: John, in my session (pane or Discord, not distinguishable), 20261107T231000Z | post: - | mail: -\n")
    assert r.scan()["nix-steward"].decisions[-1].letter == "drop"


# The dashboard's reads (C3.7, C8.5): TOPIC.md's purpose and members, S4's `paused`, staleness, DIGEST.md on request.

TOPIC = """# +nix-config
Steward: conductor-nix-steward on hera. Question prefix: nix.

## Purpose

Keep nix-config's pins and host rollouts agreed across the fleet (John, in this pane, 20261102T180000Z)
second line

## Purpose history
- an older purpose

## Members
| name | host | harness |
|---|---|---|
| nix-1 | hera | claude |
| ares-1 | andoria-08 | pi |
"""

def test_topic_gives_its_channel_its_purpose_and_its_members():
    assert parse_topic(TOPIC) == (
        "nix-config", "Keep nix-config's pins and host rollouts agreed across the fleet (John, in this pane, "
        "20261102T180000Z)\nsecond line", (Member("nix-1", "hera", "claude"), Member("ares-1", "andoria-08", "pi")))
    assert parse_topic("# +nix-config\n") == ("nix-config", None, ())
    assert parse_topic("# +nix-config\n## Purpose\n\n## Members\nnone yet\n") == ("nix-config", None, ())
    assert parse_topic("no heading\n## Members\n| name | host | harness |\n|---|---|---|\n| a | b |\n") == (None, None, ())

@pytest.mark.parametrize("paused,since", [
    ("20261112T210500Z", 1794517500.0), ("2026-11-12T13:05:00-08:00", 1794517500.0),
    (True, None), ("yes", None), ("2026-11-12T13:05:00", None), (None, None)])
def test_paused_is_s4s_stamp_or_nothing(paused, since):
    state = parse_state(json.dumps({"text_version": 1, **({} if paused is None else {"paused": paused})}))
    assert state.paused_since == since and state.text_version == 1

def test_stale_is_a_status_older_than_two_ticks():
    status = parse_status("20261112T221100Z tick=15 open=6 active=2 waiting-john=1 last-post=20261112T220012Z doorbell=ok")
    assert [stale(status, status.stamp + s) for s in (0, 1800, 1800.5, 86400)] == [False, False, True, True]
    assert stale(None, 1794522005.0) is False

def test_digest_is_read_on_request_only_and_bounded(tmp_path, monkeypatch):    # Review Focus 5
    d = tmp_path / "nix-steward"; d.mkdir()
    assert read_digest(d) is None
    (d / "DIGEST.md").write_text("# Digest\n\n- one\n"); os.utime(d / "DIGEST.md", (1794522000, 1794522000))
    assert read_digest(d) == Digest("# Digest\n\n- one\n", 1794522000.0, True)
    opened = []; real = os.open
    monkeypatch.setattr(os, "open", lambda path, *a, **k: (opened.append(str(path)), real(path, *a, **k))[1])
    StewardReader(tmp_path).scan()
    assert not [path for path in opened if path.endswith("DIGEST.md")]          # a scan never opens it
    (d / "DIGEST.md").write_bytes(b"x" * (DIGEST_READ_MOST + 5))
    got = read_digest(d); assert (len(got.text), got.whole) == (DIGEST_READ_MOST, False)
    (d / "DIGEST.md").write_bytes(b"x" + "é".encode() * (DIGEST_READ_MOST // 2))   # the bound falls inside the last é read
    got = read_digest(d); assert (got.text, got.whole) == ("x" + "é" * (DIGEST_READ_MOST // 2 - 1), False)
    (d / "DIGEST.md").write_bytes("é".encode() + b"\xc3"); assert read_digest(d) is None   # cut short within the bound
    (d / "DIGEST.md").write_bytes(b"\xff\xfe not text"); assert read_digest(d) is None
    (d / "DIGEST.md").unlink(); os.mkfifo(d / "pipe"); os.symlink(d / "pipe", d / "DIGEST.md")
    assert read_digest(d) is None                                                # and never waits on a FIFO

def test_a_stewards_files_out_of_form_read_as_none_of_them(tmp_path):            # Review Focus 5
    d = tmp_path / "x-steward"; d.mkdir()
    (d / "STATUS").write_text("20261112T2211")                                   # caught half written
    (d / "TOPIC.md").write_bytes(b"\xff# +x\n")                                  # not UTF-8
    (d / "steward-state.json").write_text('{"text_version": 1, "paused": true}')
    files = StewardReader(tmp_path).scan()["x-steward"]
    assert (files.status, files.channel, files.purpose, files.members, files.state.paused_since) == (None, None, None, (), None)

def test_the_fixture_stewards_purpose_and_members_are_read_with_its_files():
    files = StewardReader(FIXTURES / "conductor").scan()["nix-steward"]
    assert files.purpose == "Keep every host's Nix configuration building and pinned (John, in this pane, 20261107T213000Z)"
    assert files.members == (Member("nix-worker-1", "hera", "claude"), Member("nix", "hera", "claude"), Member("pi", "hera", "pi"))


# What follows is not the brief's: what it leaves open, the stewards' carried rulings (both relay labels, the topic's
# own DECISIONS.md lines, the text's version line) and the formats of steward/CLAUDE.md sections 9 to 12.

STATUS_LINE = "20261107T224000Z tick=15 open=2 active=1 waiting-john=1 last-post=20261107T220000Z doorbell=ok"
JOHN = "John, in my session (pane, Discord or app, not distinguishable)"  # the relay label since S3 (C8.5)
STATE = "steward-state.json"
DEEP = "[" * 1_000_000 + "]" * 1_000_000  # nested deeper than the JSON decoder's stack: a RecursionError


def copy(root, changes=None):
    """The fixture steward copied to `root / "nix-steward"`, each of `changes` written over it (text) or taken away
    (None); its directory."""
    d = root / "nix-steward"
    shutil.copytree(FIX, d)
    for name, text in (changes or {}).items():
        if text is None:
            (d / name).unlink()
        else:
            (d / name).write_text(text)
    return d


def scan(root, changes=None):
    copy(root, changes)
    return StewardReader(root).scan()["nix-steward"]


# STATUS, steward/CLAUDE.md section 12: one line, its key=value words as the director's scanner reads them.

def test_status_fields():
    assert parse_status(STATUS_LINE + "\n") == StewardStatus(1794091200.0, 15, 2, 1, 1, 1794088800.0, "ok")

def test_status_words_in_any_order_with_others_beside_them_and_only_the_first_line():
    s = parse_status("20261107T224000Z doorbell=missing last-post=20261107T220000Z waiting-john=0 active=3 open=4 "
                     "tick=30 next=20261107T231000Z\n20261107T230000Z tick=15")
    assert (s.tick, s.open, s.active, s.waiting_john, s.doorbell) == (30, 4, 3, 0, "missing")

def test_status_last_post_that_is_no_stamp_and_a_stamp_with_a_fraction():
    assert parse_status(STATUS_LINE.replace("last-post=20261107T220000Z", "last-post=-")).last_post is None
    assert parse_status(STATUS_LINE.replace("20261107T224000Z", "20261107T224000.250000Z")).stamp == 1794091200.25

@pytest.mark.parametrize("line", [
    "", "   ",
    "\n" + STATUS_LINE,  # the line is the file's first
    STATUS_LINE.replace("20261107T224000Z", "2026-11-07T22:40:00Z"),
    STATUS_LINE.replace("20261107T224000Z", "20261307T224000Z"),  # no thirteenth month
    STATUS_LINE.replace("tick=15", "tick=0"),  # a tick is always armed
    STATUS_LINE.replace("tick=15", "tick=15m"),
    STATUS_LINE.replace("open=2", "open=two"),
    STATUS_LINE.replace("open=2", "open=1234567"),
    STATUS_LINE.replace("active=1 ", ""),
    STATUS_LINE.replace("waiting-john=1", "waiting_john=1"),
    STATUS_LINE.replace(" last-post=20261107T220000Z", ""),
    STATUS_LINE.replace(" doorbell=ok", ""),
    STATUS_LINE.replace("doorbell=ok", "doorbell="),
])
def test_status_out_of_form_is_none(line):
    assert parse_status(line) is None

# M3 of the dashboard's whole-branch review: a stamp that C0.3 cannot carry is no stamp, wherever a steward wrote it.
UNCARRIED_STAMPS = ["99991231T235959.999999Z", "99991231T235959Z", "99990101T000000Z", "00010101T000000Z",
                    "19691231T235959Z", "19691231T235959.999999Z"]
UNCARRIED_ISO = ["0001-01-01T00:00:00+14:00", "9999-12-31T23:59:59-12:00", "0001-01-01T00:00:00Z", "1969-12-31T23:59:59Z",
                 "9999-01-01T00:00:00Z", "9999-12-31T23:59:59.999999Z"]

@pytest.mark.parametrize("stamp", UNCARRIED_STAMPS)
def test_a_stamp_c0_3_cannot_carry_is_no_stamp(stamp):
    assert parse_status(STATUS_LINE.replace("20261107T224000Z", stamp)) is None          # STATUS out of its form
    assert parse_status(STATUS_LINE.replace("last-post=20261107T220000Z", "last-post=" + stamp)).last_post is None
    assert parse_decisions(f"D-9 {stamp} nix-4 A hold | by: steward default | post: - | mail: -\n") == []
    state = parse_state(json.dumps({"text_version": 1, "paused": stamp, "topic_since": stamp}))
    assert (state.paused_since, state.topic_since, ready(state)) == (None, None, True)
    assert parse_default_by("A wait by " + stamp, T0) == ("A wait by " + stamp, None, None)

@pytest.mark.parametrize("text", UNCARRIED_ISO)
def test_an_iso_time_c0_3_cannot_carry_is_no_pause_and_no_topics_start(text):
    state = parse_state(json.dumps({"text_version": 1, "paused": text, "topic_since": text}))
    assert (state.paused_since, state.topic_since, ready(state)) == (None, None, True)

def test_the_first_and_the_last_stamps_carried_are_kept_and_a_default_by_out_of_them_is_its_words():
    assert parse_status(STATUS_LINE.replace("20261107T224000Z", "19700101T000000Z")).stamp == 0.0
    assert parse_status(STATUS_LINE.replace("20261107T224000Z", "99981231T235959Z")).stamp == 253370764799.0
    state = parse_state('{"paused": "9998-12-31T23:59:59Z", "topic_since": "1970-01-01T00:00:00Z"}')
    assert (state.paused_since, state.topic_since) == (253370764799.0, 0.0)
    assert parse_default_by("B wait by 9999-11-06T22:40Z", T0) == ("B wait by 9999-11-06T22:40Z", None, None)
    assert parse_default_by("B wait by 0001-11-06T22:40Z", T0) == ("B wait by 0001-11-06T22:40Z", None, None)
    assert parse_default_by("B wait by 9998-11-06T22:40Z", T0)[1:] == ("9998-11-06T22:40Z", 253366008000.0)


# LEDGER.md, steward/CLAUDE.md section 11.

ITEMS = ("| slug | owner | what | writes | holds | state | first-seen | updated | waiting on | refs |\n"
         "|---|---|---|---|---|---|---|---|---|---|\n")
QUESTIONS = "| q | from | protected | since | rung | default by | summary | refs |\n|---|---|---|---|---|---|---|---|\n"
ROWS = ("| nix-4 | nix-worker-1 | no | 22:10Z | john | hold 17:00Z | pin nixpkgs to 24.11 | - |\n"
        "| nix-5 | pi | perhaps | 22:20Z | routed | - | seed the backlog | - |\n")
TITLE = "# +nix-config ledger (conductor-nix-steward on hera)\n"


def ledger(questions=QUESTIONS + ROWS, items=ITEMS):
    return f"{TITLE}\n## Items\n{items}## Questions\n{questions}## Workers\n## Watch\n"


def test_ledger_rows_keep_their_cells():
    led = parse_ledger((FIX / "LEDGER.md").read_text())
    assert [(i.slug, i.owner, i.state) for i in led.items] == [("nix-pin", "nix-worker-1", "waiting-john"),
                                                                ("conductor-false-pages", "nix", "active")]
    cells = led.items[0].cells
    assert len(cells) == 10 and cells[0] == "nix-pin" and cells[8] == "John, nix-4"
    assert led.questions == (
        QuestionRow("nix-4", "nix-worker-1", "no", "22:10Z", "john", "hold 17:00Z", "pin nixpkgs to 24.11",
                    "nix-config_20261107T221000.000000Z_from-nix-worker-1_a1b2c3d4"),
        QuestionRow("nix-5", "pi", "perhaps", "22:20Z", "routed", "-", "seed the backlog", "-"))

def test_a_ledger_with_no_open_question_is_empty_tables_not_an_error():
    assert parse_ledger(ledger(questions=QUESTIONS, items=ITEMS)) == Ledger((), ())

def test_a_questions_row_whose_cells_do_not_match_its_header_is_no_ledger():
    # The coordinator's ruling on Task 16: a skipped Questions row would read as a question gone, which §4.8 forbids, so
    # a row one cell too wide (a bar in a cell) or too short makes the ledger unreadable, which withdraws nothing.
    bar_in_a_cell, short = "| nix-6 | pi | no | 22:30Z | john | hold | a | b | - |\n", "| nix-7 | pi |\n"
    for row in (bar_in_a_cell, short):
        with pytest.raises(ValueError):
            parse_ledger(ledger(questions=QUESTIONS + row + ROWS))
    # An Items row of the wrong width only feeds the counts, so it is still passed over.
    item = "| nix-pin | nix-worker-1 | pin | - | - | waiting-john | 22:05Z | 22:10Z | John, nix-4 | - |\n"
    wide = "| odd | pi | a | bar | in a cell | active | 22:00Z | 22:00Z | - | - | - |\n"
    led = parse_ledger(ledger(items=ITEMS + wide + item))
    assert [i.slug for i in led.items] == ["nix-pin"] and [q.q for q in led.questions] == ["nix-4", "nix-5"]

def test_a_ledger_cut_inside_its_questions_table_is_no_ledger():
    # The coordinator's ruling on Task 16: the template's `## Workers` heading must follow the Questions table, so that
    # a read cut inside the table is no ledger rather than a shorter one whose later rows read as gone.
    whole = ledger()
    with pytest.raises(ValueError):
        parse_ledger(whole[:whole.index("| nix-5")])  # nix-4's row whole, nix-5's never read
    with pytest.raises(ValueError):
        parse_ledger(whole.replace("## Workers\n", ""))  # a heading after the table, but not the template's
    assert [q.q for q in parse_ledger(whole).questions] == ["nix-4", "nix-5"]

def test_columns_are_found_by_their_header_in_any_case():
    header = ("| Rung | Q | From | Protected | Since | Default  By | Summary | Refs |\n"
              "| :-- | --- | --- | --- | --- | --- | --- | ---: |\n")
    row = "| john | nix-4 | nix-worker-1 | no | 22:10Z | hold 17:00Z | pin | - |\n"
    (q,) = parse_ledger(ledger(questions=header + row)).questions
    assert (q.q, q.frm, q.rung, q.default_by) == ("nix-4", "nix-worker-1", "john", "hold 17:00Z")

@pytest.mark.parametrize("text", [
    "",
    TITLE,  # caught as the steward rewrites it
    ledger().replace("## Questions\n", ""),
    ledger().replace("## Items\n", ""),
    ledger().replace(QUESTIONS + ROWS, ""),  # a heading with no table
    ledger().replace("| rung |", "| step |"),
    ledger() + "## Questions\n" + QUESTIONS,  # given twice
    ledger(questions=QUESTIONS + ROWS.replace("\n| nix-5", "\n\n| nix-5")),  # a blank line inside the table
], ids=["empty", "title", "no-questions", "no-items", "no-table", "no-rung-column", "twice", "broken-table"])
def test_a_ledger_without_its_tables_is_unreadable(text):
    with pytest.raises(ValueError):
        parse_ledger(text)


# DECISIONS.md, steward/CLAUDE.md section 11.

def test_a_decision_keeps_its_fields():
    d1, d2, d3 = parse_decisions((FIX / "DECISIONS.md").read_text())
    assert d1 == Decision(1, 1793949244.0, "nix-1", "A", "wait", "steward default", "default", "-",
                          "pi_20261106T071351.977079Z_from-conductor-nix-steward_3054f9a1")
    assert (d2.n, d2.at, d2.option, d2.who, d2.post, d2.mail) == (2, 1794092400.0, "follow unstable",
                                                                  JOHN + ", 20261107T230000Z", "-", "-")
    assert (d3.n, d3.at, d3.option, d3.who) == (3, 1793916057.0, "one KDA path",
                                                "glm-5.3-flash, asserted (reports John in its own pane)")

@pytest.mark.parametrize("who,kind", [
    (JOHN, "john"),
    (JOHN + ", 20261107T230000Z", "john"),
    ("John, in my session (pane or Discord, not distinguishable), 20261107T230000Z", "john"),  # the label before S3
    ("John, in my session (pane or Discord)", "john"),  # its short form, as the stewards' review quotes it
    ("steward default", "default"),
    ("steward default, no answer by 17:00Z", "default"),
    ("glm-5.3-flash, asserted (reports John in its own pane)", "worker"),
    ("nix, asserted", "worker"),
    ("John", "other"),
    ("John, in my session (pane)", "other"),
    ("john, in my session (pane, Discord or app, not distinguishable)", "other"),
    ("my steward default", "other"),
    ("nix asserted", "other"),
])
def test_who_decided(who, kind):
    (d,) = parse_decisions(f"D-9 20261107T231000Z nix-4 A hold | by: {who} | post: - | mail: -\n")
    assert (d.who, d.who_kind) == (who, kind)

@pytest.mark.parametrize("line", [
    "D-4 20261107T231000Z nix-4 A hold",
    "D-4 2026-11-07T23:10:00Z nix-4 A hold | by: steward default | post: - | mail: -",
    "D-4 20261107T231000Z nix-4 | by: steward default | post: - | mail: -",  # no letter
    "D4 20261107T231000Z nix-4 A hold | by: steward default | post: - | mail: -",
    "D-x 20261107T231000Z nix-4 A hold | by: steward default | post: - | mail: -",
    "D-1234567890 20261107T231000Z nix-4 A hold | by: steward default | post: - | mail: -",  # past nine digits
    "- D-4 20261107T231000Z nix-4 A hold | by: steward default | post: - | mail: -",
    "D-4 20261107T231000Z nix-4 A hold | by: steward default | mail: -",
])
def test_a_line_out_of_form_is_no_decision(line):
    assert parse_decisions(line + "\n") == []

def test_decisions_pass_over_other_lines_and_keep_the_files_order():
    text = "# Decisions\n\n" + (FIX / "DECISIONS.md").read_text() + "\nnot a decision\n"
    assert [d.n for d in parse_decisions(text)] == [1, 2, 3]

def test_a_drop_with_no_option_text():
    (d,) = parse_decisions(f"D-7 20261107T231000Z nix-4 drop | by: {JOHN} | post: - | mail: -")
    assert (d.letter, d.option, d.who_kind) == ("drop", "", "john")

def test_who_is_taken_without_the_space_around_it():
    (d,) = parse_decisions("D-7 20261107T231000Z nix-4 A hold | by:  steward default  | post: - | mail: -")
    assert (d.who, d.who_kind) == ("steward default", "default")


# steward-state.json, steward/CLAUDE.md section 11, and C8.5's gate.

@pytest.mark.parametrize("text,version", [
    ('{"text_version": 3}', 3), ('{"text_version": "02"}', 2), ('{"text_version": -1}', -1),
    ('{"text_version": true}', None), ('{"text_version": 1.0}', None), ('{"text_version": " 1"}', None),
    ('{"text_version": "1a"}', None), ('{"text_version": "\\u0661"}', None), ('{"text_version": null}', None),
    ("[1]", None), ("", None)])
def test_text_version_is_an_integer_or_a_string_of_ascii_digits(text, version):
    state = parse_state(text)
    assert state.text_version == version and ready(state) is (version is not None and version >= 1)

def test_a_state_nested_past_the_parsers_depth_is_no_state():
    assert parse_state(DEEP) == StewardState(None, False)

@pytest.mark.parametrize("closed", ['"20261107T230000Z"', "null", "false", '""'])
def test_any_closed_key_closes(closed):
    state = parse_state('{"text_version": 1, "closed": %s}' % closed)
    assert state.closed and not ready(state)

@pytest.mark.parametrize("value,since", [
    ('"20261105T213904Z"', 1793914744.0), ('"2026-11-05T21:38Z"', 1793914680.0), ('"2026-11-05T21:38"', None),
    ('"soon"', None), ("1793914744", None)])
def test_topic_since_is_a_stamp_or_an_iso_time_with_its_zone(value, since):
    assert parse_state('{"topic_since": %s}' % value).topic_since == since


# The Q line, steward/CLAUDE.md section 9.

def test_q_line_with_four_options_and_the_scanners_page():
    q = parse_q_line("Q ares-12: which lane next: A gold, B qwen, C cuda (after gold), D none?")
    assert q.options == (("A", "gold"), ("B", "qwen"), ("C", "cuda (after gold)"), ("D", "none"))
    q = parse_q_line("  Q nix-4: pin nixpkgs to 24.11: A pin, B follow unstable?  ")  # Task 15's page, indented
    assert (q.q_id, q.text, q.options, q.still_open) == ("nix-4", "pin nixpkgs to 24.11",
                                                         (("A", "pin"), ("B", "follow unstable")), False)
    assert parse_q_line("Q nix-4: pin: A  pin, B  follow?").options == (("A", "pin"), ("B", "follow"))
    assert parse_q_line("Q nix-4: pin: A pin, E follow?").options == (("A", "pin, E follow"),)  # letters A to D

@pytest.mark.parametrize("line", [
    "Q nix-4: pin nixpkgs to 24.11: A pin, B follow unstable",
    "Q nix-4: pin nixpkgs to 24.11: B pin, A follow unstable?",
    "Q nix-4: pin nixpkgs to 24.11: A pin, C follow unstable?",
    "Q nix-4: pin: A , B follow?",
    "Q nix-0: pin: A pin, B follow?",
    "Q Nix-4: pin: A pin, B follow?",
    "Q nix-4 still open 2h: pin: A pin, B follow?",
    "Q nix-4: A pin, B follow?",
    "Q nix-4: pin: A pin, B follow?\nQ nix-5: seed: A seed?",
    "NEED(local/conductor-nix-steward): Q nix-4: pin: A pin, B follow?",
])
def test_a_line_out_of_the_template_is_no_q_line(line):
    assert parse_q_line(line) is None


# The `default by` cell.

@pytest.mark.parametrize("cell,expected", [
    ("", (None, None, None)),
    ("hold", ("hold", None, None)),
    ("hold by 17:00Z", ("hold", "17:00Z", 1794157200.0)),
    ("by 17:00Z", (None, "17:00Z", 1794157200.0)),
    ("bye 17:00Z", ("bye", "17:00Z", 1794157200.0)),
    ("wait by noon 17:00Z", ("wait by noon", "17:00Z", 1794157200.0)),  # only a `by` just before the stamp goes
    ("hold 17:00Z then skip", ("hold then skip", "17:00Z", 1794157200.0)),
    ("hold 17:00Z or by 18:00Z", ("hold or by 18:00Z", "17:00Z", 1794157200.0)),
    ("wait by 22:20Z", ("wait", "22:20Z", T0)),
    ("wait by 22:19Z", ("wait", "22:19Z", 1794176340.0)),
    ("skip by 20261107T120000Z", ("skip", "20261107T120000Z", 1794052800.0)),
    ("hold 25:00Z", ("hold 25:00Z", None, None)),
    ("hold 2026-11-31T17:00Z", ("hold 2026-11-31T17:00Z", None, None)),
    ("hold by 17:00z", ("hold by 17:00z", None, None)),
    ("hold ١٧:٠٠Z", ("hold ١٧:٠٠Z", None, None)),
])
def test_default_by_cases(cell, expected):
    assert parse_default_by(cell, T0) == expected


# The steward's receipts, C8.5, searched on each line of the reply.

def test_receipts_are_found_on_any_line():
    assert parse_receipt("applied nix-4 A at 22:41Z\n\nQ nix-5 still open 4h: seed the backlog: A seed, B wait?") == (
        "applied", "nix-4", "A", "22:41")
    assert parse_receipt("Nothing to relay.\nclosed nix-4 D-3, nothing applied\n\nQ nix-5: seed: A seed, B wait?") == (
        "closed", "nix-4", None, "D-3")
    assert parse_receipt("applied nix-4 drop at 22:41Z") == ("applied", "nix-4", "drop", "22:41")
    assert parse_receipt("  applied nix-4 B at 09:05Z  ") == ("applied", "nix-4", "B", "09:05")
    assert parse_receipt("applied nix-4 A at 22:41Z\napplied nix-5 B at 22:41Z") == ("applied", "nix-4", "A", "22:41")

@pytest.mark.parametrize("text", [
    "", "applied nix-4 a at 22:41Z", "applied nix-4 A at 22:41", "applied nix-4 A at 22:41Z.",
    "I applied nix-4 A at 22:41Z",
    "applied nix-4 AB at 22:41Z", "applied nix-4 A at 22:61Z", "applied nix-4 A at 22:41Z and B", "closed nix-4 D-3",
    "closed nix-4 3, nothing applied", "closed nix-4 D-3, nothing applied.",
])
def test_anything_else_is_no_receipt(text):
    assert parse_receipt(text) is None


# The reader.

def test_reader_reads_each_file(tmp_path):
    d = copy(tmp_path)
    os.utime(d / "STATUS", ns=(1794091200_000000000, 1794091200_500000000))
    files = StewardReader(tmp_path).scan()["nix-steward"]
    assert (files.name, files.dir, files.channel) == ("nix-steward", d, "nix-config")
    assert files.status == parse_status(STATUS_LINE) and files.status_mtime == 1794091200.5
    assert files.ledger == parse_ledger((FIX / "LEDGER.md").read_text())
    assert files.decisions == tuple(parse_decisions((FIX / "DECISIONS.md").read_text()))
    assert files.state == StewardState(1, False, None)

def test_the_fixture_directory_read_in_place_holds_one_question_for_john():
    found = StewardReader(FIX.parent).scan()  # as Task 25's FakeSources reads it
    assert list(found) == ["nix-steward"]
    assert [q.q for q in found["nix-steward"].ledger.questions if q.rung == "john"] == ["nix-4"]

@pytest.mark.parametrize("make", [
    lambda p: p.unlink(),
    lambda p: p.write_text(""),
    lambda p: p.write_text(TITLE),
    lambda p: p.write_bytes((FIX / "LEDGER.md").read_bytes() + b"- \xff\n"),
    lambda p: (p.unlink(), p.mkdir()),
    lambda p: p.write_text(p.read_text().replace("| seed the backlog |", "| seed | the backlog |")),
    lambda p: p.write_text(p.read_text().partition("| nix-5")[0]),
], ids=["missing", "empty", "title-only", "not-utf-8", "a-directory", "a-questions-row-too-wide",
        "cut-inside-questions"])
def test_a_ledger_that_cannot_be_read_is_none_never_an_empty_ledger(tmp_path, make):
    d = copy(tmp_path)
    make(d / "LEDGER.md")
    files = StewardReader(tmp_path).scan()["nix-steward"]
    assert files.ledger is None and files.channel == "nix-config" and len(files.decisions) == 3 and ready(files.state)

def test_any_other_file_missing_reads_as_empty(tmp_path):
    files = scan(tmp_path, {"STATUS": None, "DECISIONS.md": None, STATE: None, "TOPIC.md": None})
    assert (files.status, files.status_mtime, files.channel, files.decisions) == (None, None, None, ())
    assert files.state == StewardState(None, False) and files.ledger is not None

def test_a_fifo_is_never_waited_on(tmp_path):
    d = copy(tmp_path)
    for name in ("STATUS", "LEDGER.md", STATE):
        (d / name).unlink()
        os.mkfifo(d / name)
    found = []
    reader = threading.Thread(target=lambda: found.append(StewardReader(tmp_path).scan()), daemon=True)
    reader.start()
    reader.join(10)
    assert found, "the scan is still waiting on a FIFO"
    files = found[0]["nix-steward"]
    assert (files.status, files.ledger, ready(files.state)) == (None, None, False)

def test_only_a_regular_file_is_read(tmp_path):
    d = copy(tmp_path)
    (d / "STATUS").unlink()
    (d / "STATUS").symlink_to("/dev/null")
    files = StewardReader(tmp_path).scan()["nix-steward"]
    assert (files.status, files.status_mtime) == (None, None)

def test_a_file_is_read_again_only_when_its_stamp_moves(tmp_path):
    path = copy(tmp_path) / "STATUS"
    r = StewardReader(tmp_path)
    assert r.scan()["nix-steward"].status.tick == 15
    before = path.stat()
    path.write_text(STATUS_LINE.replace("tick=15", "tick=16") + "\n")  # the same size
    os.utime(path, ns=(before.st_atime_ns, before.st_mtime_ns))
    assert r.scan()["nix-steward"].status.tick == 15  # neither the mtime nor the size moved: the last read stands
    assert r.scan()["nix-steward"].status.tick == 15  # and goes on standing
    os.utime(path, ns=(before.st_atime_ns, before.st_mtime_ns + 1_000_000))
    assert r.scan()["nix-steward"].status.tick == 16
    path.write_text(STATUS_LINE.replace("tick=15", "tick=150") + "\n")
    os.utime(path, ns=(before.st_atime_ns, before.st_mtime_ns + 1_000_000))
    assert r.scan()["nix-steward"].status.tick == 150  # the size moved

def test_a_state_that_does_not_parse_keeps_the_last_good_read(tmp_path):
    path = copy(tmp_path) / STATE
    r = StewardReader(tmp_path)
    assert ready(r.scan()["nix-steward"].state)
    path.write_text('{"text_version": 1, "closed": ')  # caught half written
    assert ready(r.scan()["nix-steward"].state)
    path.write_text('{"text_version": 1, "closed": "20261108T000000Z"}')
    assert r.scan()["nix-steward"].state == StewardState(1, True, None)
    path.unlink()
    assert r.scan()["nix-steward"].state == StewardState(None, False)  # a missing file reads as empty

@pytest.mark.parametrize("text", ["{broken", DEEP], ids=["broken", "nested"])
def test_a_state_that_has_never_parsed_is_not_ready(tmp_path, text):
    assert scan(tmp_path, {STATE: text}).state == StewardState(None, False)

@pytest.mark.parametrize("heading,channel", [
    ("# +nix-config", "nix-config"), ("# +ares.fleet-2", "ares.fleet-2"), ("# +" + "a" * 64, "a" * 64),
    ("# +" + "a" * 65, None), ("# +nix--config", None), ("# +nix-", None), ("# +Nix", None), ("# nix-config", None),
    ("## +nix-config", None), ("# +nix-config ledger", None), ("", None)])
def test_the_channel_is_the_heading_of_topic_md(tmp_path, heading, channel):
    assert scan(tmp_path, {"TOPIC.md": heading + "\nSteward: conductor-nix-steward on hera.\n"}).channel == channel

def test_a_closed_topic_has_no_channel_and_takes_no_answers(tmp_path):
    files = scan(tmp_path, {STATE: '{"text_version": 1, "closed": "20261108T000000Z"}'})
    assert files.channel is None and files.state.closed and not ready(files.state)

def test_a_closed_topic_keeps_its_purpose_and_its_members(tmp_path):
    open_topic = StewardReader(FIX.parent).scan()["nix-steward"]
    files = scan(tmp_path, {STATE: '{"text_version": 1, "closed": "20261108T000000Z"}'})
    assert files.purpose == open_topic.purpose and files.members == open_topic.members and len(files.members) == 3

def test_a_topic_md_that_is_missing_or_rewritten_is_read_as_it_stands(tmp_path):
    path = copy(tmp_path) / "TOPIC.md"
    r = StewardReader(tmp_path)
    assert len(r.scan()["nix-steward"].members) == 3
    path.write_text("# +nix-config\n\n## Purpose\nA new purpose\n\n## Members\n| name | host | harness |\n"
                    "|---|---|---|\n| nix | hera | claude |\n")
    files = r.scan()["nix-steward"]
    assert (files.channel, files.purpose, files.members) == ("nix-config", "A new purpose",
                                                             (Member("nix", "hera", "claude"),))
    path.unlink()
    files = r.scan()["nix-steward"]
    assert (files.channel, files.purpose, files.members) == (None, None, ())


# TOPIC.md's purpose and members, steward/CLAUDE.md section 3 (C3.7, C8.5).

MEMBERS = "## Members\n| name | host | harness |\n|---|---|---|\n| nix-1 | hera | claude |\n"


def topic(purpose="## Purpose\nKeep the pins agreed\n", members=MEMBERS):
    return f"# +nix-config\nSteward: conductor-nix-steward on hera.\n\n{purpose}\n## Purpose history\n\n{members}"


@pytest.mark.parametrize("section,purpose", [
    ("## Purpose\nKeep the pins agreed\n", "Keep the pins agreed"),
    ("##  purpose \n\n \t\nKeep the pins agreed\n\n  \n", "Keep the pins agreed"),  # a heading as `_table` reads one
    ("## Purpose\n  one \n\n- two\n", "  one \n\n- two"),  # its lines as written, a blank one between them kept
    ("## Purpose\none\n### A note\ntwo\n", "one"),  # up to the next heading, whatever its level
    ("## Purpose\none\n  # an indented heading\ntwo\n", "one"),  # which `_table` knows by its first mark
    ("## Purpose\n", None),
    ("## Purpose\n \n\t\n", None),
    ("", None),
    ("## Purpose: keep the pins agreed\n", None),  # the heading holds nothing else
    ("## Purpose\none\n\n## Purpose\ntwo\n", None),  # given twice: neither is the purpose
], ids=["plain", "any-case-and-blank-ends", "as-written", "next-heading", "indented-heading", "empty", "blank", "none",
        "not-the-heading", "twice"])
def test_the_purpose_is_the_text_under_its_one_heading(section, purpose):
    assert parse_topic(topic(purpose=section)) == ("nix-config", purpose, (Member("nix-1", "hera", "claude"),))

def test_the_purpose_runs_to_the_end_of_a_file_with_no_later_heading():
    assert parse_topic("# +nix-config\n## Purpose\nKeep the pins agreed\n\n") == (
        "nix-config", "Keep the pins agreed", ())

@pytest.mark.parametrize("table,members", [
    (MEMBERS, (Member("nix-1", "hera", "claude"),)),
    ("## members\n| Harness | Joined | Name | Host |\n| :-- | --- | --- | --: |\n"
     "|  pi  | 22:00Z | ares-1 | andoria-08 |\n",
     (Member("ares-1", "andoria-08", "pi"),)),  # each column by its header, in any case and order, others beside them
    (MEMBERS + "| ares-1 | andoria-08 |\n| pi | hera | pi | - |\n| nix | hera | codex |\n",
     (Member("nix-1", "hera", "claude"), Member("nix", "hera", "codex"))),  # a row of another width is passed over
    (MEMBERS + "|  | hera |  |\n", (Member("nix-1", "hera", "claude"), Member("", "hera", ""))),  # each cell as written
    ("## Members\n| name | host | harness |\n|---|---|---|\n", ()),
    ("## Members\nnone yet\n", ()),
    ("", ()),
    ("## Members\n| name | host |\n|---|---|\n| nix-1 | hera |\n", ()),  # no harness column
    (MEMBERS + "\n| nix | hera | codex |\n", ()),  # a blank line inside the table, which the steward's helper refuses
    (MEMBERS + MEMBERS, ()),  # the heading given twice
], ids=["plain", "by-header", "odd-widths", "empty-cells", "no-rows", "no-table", "no-heading", "no-column", "broken",
        "twice"])
def test_the_members_are_the_rows_of_the_one_members_table(table, members):
    assert parse_topic(topic(members=table)) == ("nix-config", "Keep the pins agreed", members)

def test_a_topic_with_no_channel_still_gives_its_purpose_and_members():
    assert parse_topic(topic().replace("# +nix-config", "# nix-config")) == (
        None, "Keep the pins agreed", (Member("nix-1", "hera", "claude"),))
    assert parse_topic("") == (None, None, ())


# S4's `paused` (C8.5) and the two ticks of C3.7's `stale`.

def test_a_pause_is_kept_through_a_state_caught_half_written_and_goes_with_its_key(tmp_path):
    path = copy(tmp_path, {STATE: '{"text_version": 1, "paused": "20261112T210500Z"}'}) / STATE
    r = StewardReader(tmp_path)
    assert r.scan()["nix-steward"].state == StewardState(1, False, None, paused_since=1794517500.0)
    path.write_text('{"text_version": 1, "paused": ')
    assert r.scan()["nix-steward"].state.paused_since == 1794517500.0
    path.write_text('{"text_version": 1}')  # `resume` removes the key
    assert r.scan()["nix-steward"].state.paused_since is None

@pytest.mark.parametrize("paused", ['""', "null", "1794517500", '"20261332T210500Z"', '["20261112T210500Z"]'])
def test_a_paused_that_holds_no_time_shows_nothing_and_leaves_the_steward_ready(paused):
    state = parse_state('{"text_version": 1, "paused": %s}' % paused)
    assert state.paused_since is None and ready(state)

def test_a_paused_steward_still_takes_answers():
    assert ready(parse_state('{"text_version": 1, "paused": "20261112T210500Z"}'))  # C8.5's gate names no pause

@pytest.mark.parametrize("tick,fresh_for", [(1, 120), (15, 1800), (30, 3600)])
def test_stale_counts_two_of_the_statuss_own_ticks(tick, fresh_for):
    status = parse_status(STATUS_LINE.replace("tick=15", f"tick={tick}"))
    assert not stale(status, status.stamp + fresh_for) and stale(status, status.stamp + fresh_for + 0.001)
    assert not stale(status, status.stamp - 60)  # a stamp ahead of the clock is not old


# DIGEST.md, read on request (C3.7).

SMILE = "\U0001f600".encode()  # four bytes of UTF-8


def digest(tmp_path, data):
    (tmp_path / "DIGEST.md").write_bytes(data)
    return read_digest(tmp_path)


@pytest.mark.parametrize("kept", [1, 2, 3])
def test_a_character_the_bound_cuts_is_left_out_whatever_its_length(tmp_path, monkeypatch, kept):
    monkeypatch.setattr(stewards_module, "DIGEST_READ_MOST", 8)
    got = digest(tmp_path, b"x" * (8 - kept) + SMILE + b"more")
    assert (got.text, got.whole) == ("x" * (8 - kept), False)

def test_a_bound_between_two_characters_cuts_none(tmp_path, monkeypatch):
    monkeypatch.setattr(stewards_module, "DIGEST_READ_MOST", 8)
    assert digest(tmp_path, b"xxxx" + SMILE + SMILE).text == "xxxx\U0001f600"
    got = digest(tmp_path, b"xxxx" + SMILE)  # a file of just the bound's length is whole
    assert (got.text, got.whole) == ("xxxx\U0001f600", True)
    got = digest(tmp_path, b"")
    assert (got.text, got.whole) == ("", True)

@pytest.mark.parametrize("data", [
    b"xxxxxxx\x80more",  # at the bound, a continuation byte that continues nothing
    b"xxxxxxx\xffmore",  # and a byte that starts no character
    b"xxxxx\xc3xxmore",  # a character left unfinished before the bound, not by it
    b"xx\xffxx" + SMILE + b"more",  # a cut character at the bound excuses nothing before it
], ids=["continuation", "no-start-byte", "unfinished-inside", "bad-and-cut"])
def test_bytes_that_are_no_text_anywhere_else_are_no_digest(tmp_path, monkeypatch, data):
    monkeypatch.setattr(stewards_module, "DIGEST_READ_MOST", 8)
    assert digest(tmp_path, data) is None

@pytest.mark.parametrize("data", [b"xxxxx" + SMILE[:3], b"xx" + SMILE[:1], SMILE[:2]],
                         ids=["at-the-bounds-length", "short", "nothing-else"])
def test_a_character_cut_by_the_files_own_end_is_no_text(tmp_path, monkeypatch, data):
    monkeypatch.setattr(stewards_module, "DIGEST_READ_MOST", 8)
    assert digest(tmp_path, data) is None

def test_a_long_digest_is_read_one_byte_past_the_bound_and_no_further(tmp_path, monkeypatch):
    monkeypatch.setattr(stewards_module, "DIGEST_READ_MOST", 100_000)  # more than one read's chunk
    (tmp_path / "DIGEST.md").write_bytes(b"x" * 300_000)
    sizes, real = [], os.read
    monkeypatch.setattr(os, "read", lambda fd, n: (sizes.append(len(data := real(fd, n))), data)[1])
    got = read_digest(tmp_path)
    assert (len(got.text), got.whole, sum(sizes)) == (100_000, False, 100_001)

@pytest.mark.parametrize("make", [
    lambda p: None,
    lambda p: p.mkdir(),
    lambda p: p.symlink_to("/dev/null"),
    lambda p: p.symlink_to(p.parent / "gone.md"),
], ids=["missing", "a-directory", "a-device", "dangling-link"])
def test_only_a_regular_digest_is_read(tmp_path, make):
    make(tmp_path / "DIGEST.md")
    assert read_digest(tmp_path) is None

def test_a_digests_mtime_is_the_files_and_reading_it_changes_nothing(tmp_path):
    path = tmp_path / "DIGEST.md"
    path.write_text("# Digest\n")
    os.utime(path, ns=(1794522000_000000000, 1794522000_250000000))
    assert read_digest(tmp_path) == Digest("# Digest\n", 1794522000.25, True)
    assert (path.read_text(), path.stat().st_mtime_ns) == ("# Digest\n", 1794522000_250000000)

@pytest.mark.parametrize("topic_since,kept", [
    ("20261106T000000Z", [1, 2]),
    ("20261106T071404Z", [1, 2]),  # a line stamped as the topic began is the topic's
    ("20261106T071405Z", [2]),
    ("soon", [1, 2, 3]),  # no time: nothing to go by, so nothing is set aside
])
def test_decisions_older_than_the_topic_are_another_topics(tmp_path, topic_since, kept):
    files = scan(tmp_path, {STATE: json.dumps({"text_version": 1, "topic_since": topic_since})})
    assert [d.n for d in files.decisions] == kept


# The steward's own text, through its link: C1.7's gate requires its version line once the file can be read.

@pytest.mark.parametrize("text,is_ready", [
    ("# Topic steward\nText version: 1\n\nYou are the steward of one agent-mail topic.\n", True),
    ("# Topic steward\nText version: 3\n", True),
    ("# Topic steward\n\nYou are the steward of one agent-mail topic.\n", False),  # a text from before S3
    ("# Topic steward\nText version: 0\n", False),
    ("# Topic steward\nText version: one\n", False),
    ("# Topic steward\nMerge the number on this file's `Text version:` line.\n", False),
    ("# Topic steward\n\n    Text version: 1\n", False),  # the line holds more than the version (steward-signals)
])
def test_a_readable_text_must_carry_its_version_line(tmp_path, text, is_ready):
    target = tmp_path / "agent-mail/steward/CLAUDE.md"
    target.parent.mkdir(parents=True)
    target.write_text(text)
    (copy(tmp_path / "conductor") / "CLAUDE.md").symlink_to(target)
    state = StewardReader(tmp_path / "conductor").scan()["nix-steward"].state
    assert ready(state) is is_ready and (state.text_version, state.text_ok) == (1, is_ready)

def test_a_text_without_its_version_line_is_not_ok_and_keeps_the_states_version(tmp_path):
    # The coordinator's ruling on Task 16: the gate is a field of its own, so that text_version stays as
    # steward-state.json gives it (the fleet view reports both) while the steward's own text lacks its version line.
    target = tmp_path / "agent-mail/steward/CLAUDE.md"
    target.parent.mkdir(parents=True)
    target.write_text("# Topic steward\n\nYou are the steward of one agent-mail topic.\n")
    (copy(tmp_path / "conductor", {STATE: '{"text_version": 3}'}) / "CLAUDE.md").symlink_to(target)
    state = StewardReader(tmp_path / "conductor").scan()["nix-steward"].state
    # amended for phase 2D: the state also holds its text's line, 0 for a text that can be read and has none
    assert state == StewardState(3, False, None, text_ok=False, text_line=0) and not ready(state)
    assert ready(StewardState(3, False)) and not ready(StewardState(3, False, text_ok=False))

@pytest.mark.parametrize("make", [
    lambda link, tmp: link.symlink_to(tmp / "gone/CLAUDE.md"),
    lambda link, tmp: link.mkdir(),
    lambda link, tmp: link.write_bytes(b"# Topic steward\n\xff\n"),
], ids=["dangling-link", "a-directory", "not-utf-8"])
def test_a_text_that_cannot_be_read_leaves_the_state_to_decide(tmp_path, make):
    make(copy(tmp_path / "conductor") / "CLAUDE.md", tmp_path)
    assert ready(StewardReader(tmp_path / "conductor").scan()["nix-steward"].state)


# Phase 2D (C8.11, "The text version"; CC-165): a steward has read S1 when its steward-state.json holds a
# `text_version` of 3 or more and its own CLAUDE.md a `Text version:` line of 3 or more, a text that cannot be read
# leaving the state to decide, as for answers (C8.5). Version 2 is agent-mail's host-routing revision, which brings
# no records: a steward at 2 has not read S1, whatever either number's other says.

@pytest.mark.parametrize("text_version,text_line,read", [
    (3, 3, True), (3, None, True), (3, 2, False), (2, 3, False), (None, 3, False), (4, 3, True), (3, 4, True),
    (2, 2, False), (2, None, False), (3, 1, False), (1, 3, False), (3, 0, False)])
def test_a_steward_has_read_s1_by_its_states_version_and_its_own_texts_line(text_version, text_line, read):
    assert read_s1(StewardState(text_version, False, text_line=text_line)) is read

@pytest.mark.parametrize("text,text_line,read", [
    ("# Topic steward\nText version: 3\n", 3, True),
    ("# Topic steward\nText version: 4\n", 4, True),
    ("# Topic steward\nText version: 2\n", 2, False),  # the host-routing revision: no S1 in it
    ("# Topic steward\nText version: 1\n", 1, False),
    ("# Topic steward\nText version: 0\n", 0, False),
    ("# Topic steward\n\nYou are the steward of one agent-mail topic.\n", 0, False),  # readable, and no line at all
    (None, None, True),  # no CLAUDE.md to read: steward-state.json decides
])
def test_the_reader_gives_the_texts_own_line_and_none_for_a_text_it_cannot_read(tmp_path, text, text_line, read):
    steward = copy(tmp_path, {STATE: '{"text_version": 3}'})
    if text is not None:
        (steward / "CLAUDE.md").write_text(text)
    state = StewardReader(tmp_path).scan()["nix-steward"].state
    assert (state.text_version, state.text_line, read_s1(state)) == (3, text_line, read)

@pytest.mark.parametrize("text", ["# Topic steward\nText version: 2\n", "# Topic steward\nText version: 3\n", None])
def test_a_steward_whose_state_says_2_has_not_read_s1_whatever_its_text_says(tmp_path, text):
    steward = copy(tmp_path, {STATE: '{"text_version": 2}'})
    if text is not None:
        (steward / "CLAUDE.md").write_text(text)
    state = StewardReader(tmp_path).scan()["nix-steward"].state
    assert state.text_version == 2 and ready(state) and not read_s1(state)   # answers need version 1 alone (C8.5)

@pytest.mark.parametrize("make", [
    lambda link, tmp: link.symlink_to(tmp / "gone/CLAUDE.md"),
    lambda link, tmp: link.mkdir(),
    lambda link, tmp: link.write_bytes(b"# Topic steward\n\xff\n"),
], ids=["dangling-link", "a-directory", "not-utf-8"])
def test_a_text_that_cannot_be_read_has_no_line_and_leaves_s1_to_the_state(tmp_path, make):
    make(copy(tmp_path / "conductor", {STATE: '{"text_version": 3}'}) / "CLAUDE.md", tmp_path)
    state = StewardReader(tmp_path / "conductor").scan()["nix-steward"].state
    assert state.text_line is None and read_s1(state)

def test_the_texts_line_follows_the_text_while_the_state_stands(tmp_path):
    steward = copy(tmp_path, {STATE: '{"text_version": 3}'})
    (steward / "CLAUDE.md").write_text("# Topic steward\nText version: 2\n")
    reader = StewardReader(tmp_path)
    assert not read_s1(reader.scan()["nix-steward"].state)
    (steward / "CLAUDE.md").write_text("# Topic steward\nText version: 3\n\nS1 and S4.\n")
    assert read_s1(reader.scan()["nix-steward"].state)

def test_the_contracts_say_the_version_that_the_rule_reads():
    # CC-165: C8.11's "The text version" and C8.5 name version 3 for S1 and S4, and version 2 as the host-routing
    # revision that brings no records; C4.6's fixture steward, which keeps a record, stands at 3.
    (said,) = [p for p in contract_section("8.11").split("\n\n") if p.startswith("**The text version.**")]
    n = S1_TEXT_VERSION
    assert n == 3 and f"a `text_version` of {n} or more and its own CLAUDE.md a `Text version:` line of {n} or more" in said
    assert "Version 2 is agent-mail's host-routing revision and brings no records" in said
    assert "`text_version` of 2" not in said and "version 2 (C8.11)" not in contract_section("8.5")
    assert f"one change on top of it, and version {n} (C8.11" in contract_section("8.5")
    assert f"which land with S1 as version {n}" in contract_section("8.5")
    (fixture,) = [p for p in contract_section("4.6").split("\n") if p.startswith("- **A record.**")]
    assert f"holds `text_version` {n}" in fixture and f"`Text version: {n}`" in fixture

def test_only_steward_directories_are_read(tmp_path):
    copy(tmp_path)
    (tmp_path / "director").mkdir()
    (tmp_path / "ares-steward").mkdir()
    (tmp_path / "note-steward").write_text("a file")
    found = StewardReader(tmp_path).scan()
    assert list(found) == ["ares-steward", "nix-steward"]
    ares = found["ares-steward"]
    assert (ares.ledger, ares.decisions, ares.status, ares.channel, ready(ares.state)) == (None, (), None, None, False)

def test_a_conductor_directory_that_is_not_there_has_no_stewards(tmp_path):
    assert StewardReader(tmp_path / "nowhere").scan() == {}

def test_a_conductor_directory_that_cannot_be_listed_withdraws_no_steward(tmp_path):
    root = tmp_path / "conductor"
    copy(root)
    r = StewardReader(root)
    assert list(r.scan()) == ["nix-steward"]
    root.chmod(0)
    try:
        found = r.scan()
    finally:
        root.chmod(0o755)
    assert list(found) == ["nix-steward"] and found["nix-steward"].ledger is None

def test_overlapping_scans_keep_only_their_own_stamps(tmp_path, monkeypatch):
    # The coordinator's ruling on Task 16: Task 25 runs the readers in an executor, so two scans of one reader may
    # overlap. Each keeps what it read in a dict of its own, and the cache a scan leaves is that scan's, whole.
    copy(tmp_path)
    shutil.copytree(FIX, tmp_path / "ares-steward")
    reader, real, started, inner = StewardReader(tmp_path), stewards_module._read_regular, [], []
    def read_regular(path, known):
        if not started:  # the outer scan's first read: a whole scan runs here, as another thread's would
            started.append(path)
            inner.append(reader.scan())
            (tmp_path / "ares-steward" / "DECISIONS.md").unlink()  # gone before the outer scan reaches it
        return real(path, known)
    monkeypatch.setattr(stewards_module, "_read_regular", read_regular)
    outer = reader.scan()
    assert len(inner[0]["ares-steward"].decisions) == 3 and outer["ares-steward"].decisions == ()
    read = {path for steward in ("ares-steward", "nix-steward") for path in (tmp_path / steward).iterdir()}
    assert set(reader._cache) == read  # the outer scan's stamps alone, none that only the inner scan read

def test_reading_changes_nothing(tmp_path):
    d = copy(tmp_path)
    before = {p.name: (p.read_bytes(), p.stat().st_mtime_ns) for p in d.iterdir()}
    StewardReader(tmp_path).scan()
    assert {p.name: (p.read_bytes(), p.stat().st_mtime_ns) for p in d.iterdir()} == before

def test_the_records_are_frozen(tmp_path):
    files = scan(tmp_path)
    records = (files, files.status, files.ledger, files.ledger.items[0], files.ledger.questions[0], files.decisions[0],
               files.state, parse_q_line("Q nix-4: pin: A pin, B follow?"), files.members[0], Digest("", T0, True))
    for record in records:
        with pytest.raises(dataclasses.FrozenInstanceError):
            setattr(record, dataclasses.fields(record)[0].name, None)
