# gateway/tests/test_stewards.py
import dataclasses, json, os, shutil, threading
from pathlib import Path
import pytest
from agent_inbox.readers.stewards import (parse_status, parse_ledger, parse_decisions, parse_state, ready, parse_q_line,
                                          parse_default_by, parse_receipt, StewardReader,
                                          Decision, Ledger, QuestionRow, StewardState, StewardStatus)
from agent_inbox.readers import stewards as stewards_module

FIX = Path(__file__).parent / "fixtures/conductor/nix-steward"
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
    assert state == StewardState(3, False, None, text_ok=False) and not ready(state)
    assert ready(StewardState(3, False)) and not ready(StewardState(3, False, text_ok=False))

@pytest.mark.parametrize("make", [
    lambda link, tmp: link.symlink_to(tmp / "gone/CLAUDE.md"),
    lambda link, tmp: link.mkdir(),
    lambda link, tmp: link.write_bytes(b"# Topic steward\n\xff\n"),
], ids=["dangling-link", "a-directory", "not-utf-8"])
def test_a_text_that_cannot_be_read_leaves_the_state_to_decide(tmp_path, make):
    make(copy(tmp_path / "conductor") / "CLAUDE.md", tmp_path)
    assert ready(StewardReader(tmp_path / "conductor").scan()["nix-steward"].state)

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
               files.state, parse_q_line("Q nix-4: pin: A pin, B follow?"))
    for record in records:
        with pytest.raises(dataclasses.FrozenInstanceError):
            setattr(record, dataclasses.fields(record)[0].name, None)
