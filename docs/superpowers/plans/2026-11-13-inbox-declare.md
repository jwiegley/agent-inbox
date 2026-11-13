# inbox-declare (Phase 2D, D-c's tool) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A session that is about to ask John something runs `tools/inbox-declare`, which checks the declaration, finds whose it is by the caller's descent from a tmux pane's process, and writes one record of contracts C8.12 into the spool of its host, for the gateway to read.

**Architecture:** One executable Python file with no suffix, `tools/inbox-declare`, standard library only, that runs nothing when it is loaded. Its work is in pure functions: the command line into checked fields (`read_arguments`), the fields into the record (`build_record`), the record into the spool (`write_record`), and two text listings into an identity (`find_session`); `main` joins them and owns every exit code and every line printed. The process table and tmux are reached through one seam, `ask`, so that no test needs a tmux server; the gateway's development fleet loads the same file by its path and calls `build_record` and `write_record`.

**Tech Stack:** Python, standard library alone, written to run on 3.9 and later (the tests run it on hera's 3.14.8 and, where the host has one, on 3.9); `unittest`, as `tools/tests` already uses; `tmux list-panes` and `ps`, both faked in every test.

**Spec:** `/Users/johnw/Products/agent-inbox-docs-2b/docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` ("the contracts", `Cn`: C8.12 whole, with C0.3, C0.5, C4.6's `dev-fleet declare`, and CC-71) and `/Users/johnw/Products/agent-inbox-docs-2b/docs/superpowers/specs/2026-11-07-agent-inbox-design.md` ("the design", `§n`: §4.4, §12.3's R7, F1a and F1b rows, §12.4 E, §16.6), both on `work/docs-2b`. The coordinator's rulings bind both: `/Users/johnw/Products/agent-inbox-design/notes/scope-2/rulings-2d.md` (1, 3, 8, 10, 12) and the three before it. This plan builds the tool's part of D-c, and the file that holds F1a and F1b. The gateway's reading of the spool (acceptance, decoration, the `ask:` item, the answer; unit G-20) and the app's side are other plans'.

**Branch and worktree:** `work/tools-declare` in `/Users/johnw/Products/agent-inbox-tools-declare`, which the coordinator makes from `main` with the documents merged in. (`/Users/johnw/Products/agent-inbox-tools` is slice 1's worktree, on `work/tools`, and is left as it is.) Every path below is relative to the new worktree, and every command runs from its root: a shell that does not keep its directory from one command to the next begins each with `cd /Users/johnw/Products/agent-inbox-tools-declare`. If the coordinator names another path, that path stands for this one throughout, the commit blocks included.

## Global Constraints

- **Nothing touches hera's live state.** No `launchctl`; nothing under `~/.local/share/agent-inbox`; no write to the live conductor or to the live agent-mail tree; no tmux server but a test's own with `TMUX` emptied, and this plan's tests start none at all; no real agent-deck session sent to; no real mail sent; no device and no keychain.
- **No test and no step writes John's own spool**, `~/.local/state/agent-inbox/declarations/`. Every run of the program in a test builds its environment from nothing (`PATH`, `HOME` and `AGENT_INBOX_DECLARE_DIR` only, each under the test's temporary directory); every call of `main` in a test passes `env` and `home`, but the one that tests a missing home, which replaces `write_record` so that nothing can be written. No step runs `tools/inbox-declare` by hand except with `--help`.
- **No real tmux and no real process table in a test.** The identity's tests give `find_session` and `main` an `ask` of their own, and the program's tests put fake `tmux` and `ps` first, and alone, on `PATH`; the one test that runs the tool by its first line adds beside them a link named `python3` to the interpreter that runs the tests, and nothing else.
- **Standard library alone, Python 3.9 or later** (C8.12). No `match`, no `except*`, no `datetime.UTC`, no `X | Y` evaluated at run time (annotations only under `from __future__ import annotations`), no `zip(strict=)`, no `tomllib`. The first line is `#!/usr/bin/env python3`, and the file's mode is 0755.
- **Loading the file runs nothing** (C8.12): `main` is called only under `if __name__ == "__main__":`.
- **The command line, exactly** (C8.12): `--ask TEXT` (required), `--option 'LETTER|LABEL[|CONSEQUENCE]'` (not at all, or 2 to 4 times, letters from `A` in order, split at its first two bars), `--recommended LETTER`, `--blocking`, `--deadline N(m|h)` (1 minute to 7 days), `--default LETTER` (only with `--deadline`), `--protected`, `--risky`, `--time-sensitive`, `--help`. There is no flag that names a session.
- **The exits and their lines, exactly** (C8.12). 0: the record is written, and stdout is its id and a line feed, nothing else. 2: an argument is missing, repeated where it may not be, or out of its bounds; one line on stderr names it. 3: stderr is `inbox-declare: not in a tmux pane; nothing declared`. 4: stderr is `inbox-declare: cannot write the spool; nothing declared`. On 2, 3 and 4 nothing is written. `--help` prints the flags and exits 0; it asks tmux nothing and writes nothing.
- **The ask is printed nowhere** (C8.12), and no line the tool prints holds any value it was given: an exit-2 line names the flag, or the argument's place, and the rule.
- **Whose declaration** (C8.12, SEC-4): `tmux list-panes -a -F '#{pane_pid} #{session_name}'`, then the tool's own ancestry from its parent upward; the first ancestor that is a pane's process gives `tmux_session`. The tool reads no name, no title and no variable for the session.
- **The spool** (C8.12): `~/.local/state/agent-inbox/declarations/`, made with mode 0700 when it is missing; `AGENT_INBOX_DECLARE_DIR`, set to an absolute directory, is then the spool. A record is the file `<id>.json`, mode 0600, written whole as `.<id>.json.tmp` in the spool and renamed into place. The tool writes nothing but its record.
- **The record** (C8.12): one JSON object of exactly thirteen keys, `v`, `id`, `at`, `tmux_session`, `ask`, `options`, `recommended`, `blocking`, `deadline`, `default`, `protected`, `risky`, `time_sensitive`, in UTF-8, at most 8 KiB (8,192 bytes). `v` is `1`; `id` a lowercase UUID v4, `[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}`; `at` and `deadline` C0.3's timestamps, `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$`; `tmux_session` 1 to 128 characters, none a control; `ask` one line of 1 to 500 characters, not white space alone; each option exactly `{"letter", "label", "consequence"}`, `label` one line of 1 to 80 characters with no bar, whose first character that is not white space is neither `!` nor `/`, no two labels equal once each run of white space is one space, `consequence` one line of 1 to 200 characters or `null`; `deadline` after `at` and at most 7 days after it; `default` `null` unless `deadline` is given. "One line" is text with no line break, no tab and no other control character.
- **F1a and F1b are the contracts' two paragraphs, word for word** (C8.12, §4.4), in `docs/fleet-question-instructions.md`. Nothing in this plan places them in nix-config.
- **Commits** are signed and name their paths, from the worktree's root: `git add <paths> && git commit -S -m "<subject>" -m "$TRAILERS" -- <paths>`, with `TRAILERS` the two lines `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc`, so that every message ends with them. A shell variable does not outlive its command and the working directory is reset between commands: each commit block is run as one command, and begins with the `cd` and the assignment shown in Task 1. Its last line counts the two trailer lines in the commit just made and prints `2`; if the block stops before that line, or the count is not 2, stop and report. No push, rebase, reset, stash or amend.
- **Nothing is pushed, landed or activated:** that is John's word. The tool's packaging onto the hosts is nix-config's, and no step of this plan touches nix-config.
- **Models and reports.** Every agent that builds or reviews this plan runs on the model the coordinator names. Implementers write no report file: their structured result is the report.
- **TDD.** Each task writes its failing test first, sees it fail, implements, sees it pass, then commits.
- **No wall-clock bound a loaded hera can break.** No test sleeps, no test passes a timeout to a child, and the tool's own 10 s limit on `tmux` and `ps` is meant to be reached in tests only by a patched `subprocess.run` that raises. It still bounds the real children that `ask_tool` starts in `test_asking_a_tool` and in `ProgramTests`, each one start of Python: a failure there with exit 3 in place of 0 on a loaded hera is that bound, to be run again and reported, not repaired in the tool.
- **No invisible characters** in any file: `tools/inbox-declare` is printable ASCII and line feeds alone, which a test of Task 5 checks, and a test names any other character only as an escape (`\t`, `\u2028`, `\U0001f680`).

## Review Focus

1. **A question in a script beyond ASCII, at full length** (typographic quotes and dashes, Japanese, emoji: what sessions write every day). The record keeps it as given, counts characters and not bytes, and is written as UTF-8 itself: as `\u` escapes the largest record would be 21 KB and refused, and as UTF-8 it is under 8 KiB. The same text given to the program as an argument, under the bare environment of the tests (no `LANG`, no `LC_ALL`) and under 3.9, reaches the file unchanged. Tests `test_text_beyond_ascii_is_kept_as_given` in Task 2, `test_the_largest_record_the_bounds_allow_fits_as_utf_8` in Task 3, and `test_text_beyond_ascii_through_the_program` and `test_under_python_3_9_where_this_host_has_one` in Task 5.
2. **A value that looks like something else** (an ask that begins with `--`, a label `-1 day`, a consequence with a bar, quotes, `$` or `=` in the text, and the `--flag=VALUE` spelling that sessions write unasked). Each value is taken as it stands, and `--flag=VALUE` is the same as `--flag VALUE`. Test `test_a_value_is_taken_as_it_stands` in Task 1.
3. **The command slightly wrong** (a lower-case letter, one option, `--default` without `--deadline`, `--deadline 2d` or `30min`, an unquoted ask that spills into more arguments, an ask pasted with a line break, a flag that names a session). Exit 2 with one line that names the flag and the rule and never repeats the text, and nothing written. Tests `test_what_the_command_line_refuses` and `test_the_deadline_runs_from_the_records_own_at` in Task 1, `test_the_ask` and `test_no_refusal_echoes_what_was_given` in Task 2, `test_exit_2_names_the_argument_before_tmux_is_asked` in Task 5.
4. **No identity to be had** (run outside tmux, no `tmux` on `PATH`, a server that does not answer, a `ps` that a harness's sandbox denies, a pane that two sessions share because John attached through a grouped session, a session name with a form feed). Exit 3 with its one line, promptly, nothing written, never a traceback and never the wrong session's name. Tests `test_no_identity` and `test_asking_a_tool` in Task 4, `test_exit_3_outside_a_pane`, `test_exit_3_with_no_server_no_tmux_and_no_descent` and `test_an_unexpected_failure_is_one_line_without_the_ask` in Task 5.
5. **A spool that cannot be written** (a home the sandbox denies, a file where the directory should be, a disk that fills at the write, the sync or the rename, a hostile umask). Exit 4 with its one line, no temporary file left behind, no half record that the gateway could read, and modes 0700 and 0600 whatever the umask. Tests `test_a_write_that_fails_before_the_rename_leaves_nothing`, `test_a_failed_write_leaves_nothing`, `test_the_file_is_synced_before_it_is_renamed`, `test_a_spool_that_refuses_writes` and `test_a_record_is_one_file_0600_in_a_spool_made_0700` in Task 3, `test_exit_4_and_nothing_written` and `test_no_home_is_exit_4` in Task 5.

## What the gateway's plan may rely on

The gateway's D-c plan builds `dev-fleet declare` (C4.6) and reads the spool. It may rely on exactly this, and on nothing else of the file:

- **Loading.** The name has a hyphen and no `.py`, so `importlib.util.spec_from_file_location` returns `None` for it. The file is loaded with a named loader, and loading runs nothing and asks nothing:

  ```python
  from importlib.machinery import SourceFileLoader
  from importlib.util import module_from_spec, spec_from_loader

  loader = SourceFileLoader("inbox_declare", str(path))   # path: <checkout>/tools/inbox-declare
  module = module_from_spec(spec_from_loader("inbox_declare", loader))
  loader.exec_module(module)
  ```

- **`build_record(argv, tmux_session, now) -> dict`.** `argv` is the tool's arguments without the program's name. `now` is an aware `datetime`, or Unix seconds as an `int` or a `float` (the gateway's `clock.now()`); for a number `at` is `clock.ts(now)`, rounded to the millisecond, and for a `datetime` it is truncated to it. It returns the record, a `dict` of the thirteen keys in the table's order with a new `id`. It raises `module.Refused`, a `ValueError`, for everything exit 2 reports, a bad `tmux_session` and `--help` included; `str()` of it is the clause the tool prints between `inbox-declare: ` and `; nothing declared`, and holds no value given. It raises `TypeError` for a `datetime` with no zone. It reads and writes nothing.
- **`write_record(record, spool) -> pathlib.Path`.** `spool` is a path, `str` or `os.PathLike`. It makes the spool and any missing parent with mode 0700, writes `.<id>.json.tmp` with mode 0600, syncs it, renames it to `<id>.json` and returns that path. It raises `ValueError` when `record["id"]` is no lowercase UUID v4 or the text cannot be UTF-8, `module.Refused` when the record is over 8 KiB, and `OSError` when the spool cannot be made or written; after any of them the spool holds no file of this call.
- **The file's bytes** are `json.dumps(record, ensure_ascii=False)`, one line feed, in UTF-8: at most 8,192 bytes with the line feed. `.<id>.json.tmp` is the only other name the tool ever makes in a spool.
- **Constants:** `KEYS` (the thirteen names, in order), `MAX_BYTES` (8192), `SPOOL_ENV` (`"AGENT_INBOX_DECLARE_DIR"`).
- **What the tool refuses beyond the record's bounds**, which the gateway's validation must therefore not assume of a record, since any process can write one: a label of white space alone; a lone surrogate, U+2028 or U+2029 in any text.
- **What the tool does not check:** C0.4's sanitizer. An ask or a label that the sanitizer would change (a format character, the zero-width joiner of an emoji sequence among them, or text it masks as a credential) leaves the tool with exit 0 and is the gateway's to drop, `malformed`.

## What this plan needs from the other plans

- **The coordinator's merge of the documents** into the worktree: `docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` there must hold C8.12, since the tests read its command line, its example record and F1a and F1b from that file and copy none of them. Task 1's first step checks it.
- Nothing else. No other plan writes `tools/inbox-declare`, `tools/README.md`, `README.md`'s "Parts" line or `docs/fleet-question-instructions.md`. The gateway's D-c plan needs this branch's `tools/inbox-declare` in its own worktree before its `dev-fleet declare` task runs.

## Conventions

- **Tests:** `/etc/profiles/per-user/johnw/bin/python3 -I -m unittest discover -s tools/tests -p '<file>' -v` for one file, and without `-p` for all of `tools/tests`, the refresh script's 3 files included, which fake Xcode's tools on `PATH` and touch no device. Every task's pass step ends with the whole of `tools/tests`: `OK`, with no failure and no error. A skip is expected only where a task says so.
- **`tools/tests/declare_fakes.py`** (Task 1 makes it, Task 5 adds `install`) loads the tool once per test file (`d = declare_fakes.load()`) and holds what the test files share:

  ```python
  SCRIPT = Path(__file__).resolve().parents[1] / "inbox-declare"
  CONTRACTS = Path(__file__).resolve().parents[2] / "docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md"
  SESSION = "agentdeck_ares-pipeline_0a1b2c3d"
  NOW = datetime(2026, 11, 12, 22, 20, 5, 412999, tzinfo=timezone.utc)
  ARGV = ["--ask", "Push the ingest fix to origin/main now?", "--option", "A|Push now|CI starts",
          "--option", "B|Hold|nothing changes", "--recommended", "A", "--blocking", "--deadline", "2h",
          "--default", "B", "--protected"]
  ASK = ["--ask", "ZEBRA-QUESTION?"]
  WIDE_ASK = "Ship \u201cv2\u201d \u2014 \u65e5\u672c\u8a9e \U0001f680 caf\u00e9?"
  PANES = "4242 agentdeck_ares-pipeline_0a1b2c3d\n777 notes for john\n"
  TABLE = "    1     0\n 4242     1\n  800  4242\n  900   800\n  777     1\n"


  def load():
      """The tool as a fresh module: its name has a hyphen and no .py, so the loader is named."""
      loader = SourceFileLoader("inbox_declare", str(SCRIPT))
      module = module_from_spec(spec_from_loader("inbox_declare", loader))
      loader.exec_module(module)
      return module


  def c812_blocks():
      """The fenced blocks of contracts C8.12, in order: [0] the command line, [1] the example record."""
      text = CONTRACTS.read_text(encoding="utf-8")
      section = text[text.index("### 8.12 Declared questions"):text.index("## 9. Refresh and builds")]
      return re.findall(r"^```[a-z]*\n(.*?)^```$", section, flags=re.S | re.M)
  ```

  `ARGV` is the design's example (C8.12), `NOW` its moment with microseconds to be cut, and `EXAMPLE = json.loads(declare_fakes.c812_blocks()[1])` the record the contracts print for it. `WIDE_ASK` is an ask beyond ASCII (typographic quotes, a dash, Japanese, an emoji, an accent), written with escapes; Tasks 2 and 5 use it.
- **A refusal's clause.** Every exit-2 line is `inbox-declare: <clause>; nothing declared`. The clauses are fixed, and each task's tests give them exactly.
- **Commit subjects** begin `tools: `, as the repository's do.

## File map

| File | Made by | What it holds |
|---|---|---|
| `tools/inbox-declare` (0755) | Tasks 1 to 5 | the tool: constants, `Refused`, `one_line`, `read_arguments`, `build_record`, `spool_dir`, `write_record`, `pane_sessions`, `process_table`, `session_of`, `ask_tool`, `find_session`, `HELP`, `main` |
| `tools/tests/declare_fakes.py` | Tasks 1, 5 | the loader, the contracts' blocks, the shared vectors, fake `tmux` and `ps` |
| `tools/tests/test_declare_record.py` | Tasks 1, 2 | the command line and the record's bounds |
| `tools/tests/test_declare_spool.py` | Task 3 | the spool and the file |
| `tools/tests/test_declare_identity.py` | Task 4 | the descent |
| `tools/tests/test_declare_program.py` | Task 5 | exits, lines, `--help`, the program end to end |
| `tools/README.md`, `README.md` | Task 5 | the tool's section; the "Parts" line |
| `docs/fleet-question-instructions.md`, `tools/tests/test_fleet_instructions.py` | Task 6 | F1a and F1b, pinned to the documents |

---

### Task 1: The command line into the record: `read_arguments` and `build_record`

**Files:**
- Create: `tools/inbox-declare` (mode 0755)
- Create: `tools/tests/declare_fakes.py`
- Test: `tools/tests/test_declare_record.py`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `KEYS: tuple[str, ...]`, the thirteen names in the table's order.
  - `class Refused(ValueError)`: `str()` of it is the clause.
  - `read_arguments(argv: list[str]) -> dict | None`: `None` when `--help` stands where a flag may; else `{"ask": str, "options": [{"letter", "label", "consequence"}], "recommended": str | None, "blocking": bool, "deadline_minutes": int | None, "default": str | None, "protected": bool, "risky": bool, "time_sensitive": bool}`; raises `Refused`.
  - `build_record(argv, tmux_session: str, now) -> dict`: the record; raises `Refused`, and `TypeError` for a naive `datetime`.
  - Task 1 checks the command line's form and no text's bounds: those are Task 2's.

- [ ] **Step 1: Check the worktree, then write the failing tests**

Run: `git branch --show-current && grep -c '^### 8.12 Declared questions' docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md && ls tools`
Expected: `work/tools-declare`, `1`, and `tools` holding `README.md`, `agent_inbox_refresh.py`, the plist and `tests` (a `__pycache__`, which git ignores, may stand beside them). Anything else: stop and report to the coordinator.

Write `tools/tests/declare_fakes.py` as "Conventions" gives it, with its imports, and `tools/tests/test_declare_record.py`:

```python
"""inbox-declare: the command line into the record, and the record's bounds (contracts C8.12)."""
import json
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from unittest import mock

import declare_fakes
from declare_fakes import ARGV, ASK, NOW, SESSION

d = declare_fakes.load()
EXAMPLE = json.loads(declare_fakes.c812_blocks()[1])
TWO = ["--option", "A|one", "--option", "B|two"]
NO_FLAG = "argument 3 is no flag of inbox-declare"
LETTERS = "must be one of the options' letters"
DEADLINE = "--deadline must be whole minutes or hours, as 90m or 2h, from 1 minute to 7 days"


def refusal(argv, session=SESSION):
    """The clause that build_record refuses argv with, or None."""
    try:
        d.build_record(argv, session, NOW)
    except d.Refused as e:
        return str(e)
    return None


class CommandLineTests(unittest.TestCase):
    def test_the_contracts_example(self):
        with mock.patch.object(d.uuid, "uuid4", return_value=uuid.UUID(EXAMPLE["id"])):
            record = d.build_record(ARGV, SESSION, NOW)
        self.assertEqual(record, EXAMPLE)
        self.assertEqual(list(record), list(d.KEYS))
        self.assertEqual(d.KEYS, ("v", "id", "at", "tmux_session", "ask", "options", "recommended", "blocking",
                                  "deadline", "default", "protected", "risky", "time_sensitive"))

    def test_the_least_declaration(self):
        record = d.build_record(ASK, SESSION, NOW)
        self.assertEqual({key: record[key] for key in d.KEYS[4:]},
                         {"ask": "ZEBRA-QUESTION?", "options": [], "recommended": None, "blocking": False,
                          "deadline": None, "default": None, "protected": False, "risky": False, "time_sensitive": False})
        self.assertEqual((record["v"], record["at"], record["tmux_session"]), (1, "2026-11-12T22:20:05.412Z", SESSION))
        self.assertRegex(record["id"], r"\A[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\Z")
        self.assertNotEqual(record["id"], d.build_record(ASK, SESSION, NOW)["id"])

    def test_the_clock_is_a_datetime_or_unix_seconds(self):
        self.assertEqual(d.build_record(ASK, SESSION, 1794522005.412)["at"], "2026-11-12T22:20:05.412Z")
        self.assertEqual(d.build_record(ASK, SESSION, 1794522005)["at"], "2026-11-12T22:20:05.000Z")
        pst = datetime(2026, 11, 12, 14, 20, 5, 412000, tzinfo=timezone(timedelta(hours=-8)))
        self.assertEqual(d.build_record(ASK, SESSION, pst)["at"], "2026-11-12T22:20:05.412Z")
        with self.assertRaises(TypeError):
            d.build_record(ASK, SESSION, datetime(2026, 11, 12, 22, 20, 5))

    def test_the_deadline_runs_from_the_records_own_at(self):
        for given, deadline in (("1m", "2026-11-12T22:21:05.412Z"), ("90m", "2026-11-12T23:50:05.412Z"),
                                ("2h", "2026-11-13T00:20:05.412Z"), ("10080m", "2026-11-19T22:20:05.412Z"),
                                ("168h", "2026-11-19T22:20:05.412Z")):
            self.assertEqual(d.build_record(ASK + ["--deadline", given], SESSION, NOW)["deadline"], deadline)
        self.assertEqual(d.read_arguments(ASK + ["--deadline", "2h"])["deadline_minutes"], 120)
        for given in ("0m", "10081m", "169h", "2d", "30min", "2H", "02h", "1.5h", "h", "", " 2h", "-5m", "\u0662h"):
            with self.subTest(given=ascii(given)):
                self.assertEqual(refusal(ASK + ["--deadline", given]), DEADLINE)

    def test_the_flags(self):
        for flag, key in (("--blocking", "blocking"), ("--protected", "protected"), ("--risky", "risky"),
                          ("--time-sensitive", "time_sensitive")):
            record = d.build_record(ASK + [flag], SESSION, NOW)
            self.assertEqual([k for k in ("blocking", "protected", "risky", "time_sensitive") if record[k]], [key])
        four = TWO + ["--option", "C|three", "--option", "D|four|and its consequence"]
        record = d.build_record(ASK + four + ["--recommended", "D", "--deadline", "5m", "--default", "C"], SESSION, NOW)
        self.assertEqual([o["letter"] for o in record["options"]], ["A", "B", "C", "D"])
        self.assertEqual(record["options"][3], {"letter": "D", "label": "four", "consequence": "and its consequence"})
        self.assertEqual((record["recommended"], record["default"]), ("D", "C"))
        self.assertIsNone(d.build_record(ASK + ["--deadline", "5m"], SESSION, NOW)["default"])   # a deadline alone

    def test_a_value_is_taken_as_it_stands(self):   # Review Focus 2
        ask = "--force, or wait for \"CI\" | $HOME = a?"
        self.assertEqual(d.build_record(["--ask", ask], SESSION, NOW)["ask"], ask)
        self.assertEqual(d.build_record(["--ask=" + ask], SESSION, NOW)["ask"], ask)
        swallowed = d.build_record(["--ask", "--blocking"], SESSION, NOW)
        self.assertEqual((swallowed["ask"], swallowed["blocking"]), ("--blocking", False))
        record = d.build_record(ASK + ["--option=A|-1 day|a | b", "--option", "B|--help", "--deadline=2h", "--default=B"],
                                SESSION, NOW)
        self.assertEqual(record["options"], [{"letter": "A", "label": "-1 day", "consequence": "a | b"},
                                             {"letter": "B", "label": "--help", "consequence": None}])
        self.assertEqual(record["default"], "B")

    def test_help_where_a_flag_may_stand(self):
        self.assertIsNone(d.read_arguments(["--help"]))
        self.assertIsNone(d.read_arguments(ASK + ["--help", "stray"]))
        self.assertEqual(d.read_arguments(["--ask", "--help"])["ask"], "--help")
        self.assertEqual(refusal(["stray", "--help"]), "argument 1 is no flag of inbox-declare")
        self.assertEqual(refusal(ASK + ["--help"]), "--help makes no record")
        self.assertEqual(refusal(["--help=x"]), "--help takes no value")

    def test_what_the_command_line_refuses(self):   # Review Focus 3
        for argv, clause in (
                ([], "--ask is required"),
                (["--blocking"], "--ask is required"),
                (ASK + ASK, "--ask is given twice"),
                (ASK + ["--blocking", "--blocking"], "--blocking is given twice"),
                (ASK + ["--deadline", "1h", "--deadline=2h"], "--deadline is given twice"),
                (["--ask"], "--ask needs a value"),
                (ASK + ["--option"], "--option needs a value"),
                (ASK + ["--risky=yes"], "--risky takes no value"),
                (ASK + ["--help=x"], "--help takes no value"),
                (ASK + ["--help="], "--help takes no value"),
                (ASK + ["spilled", "words"], NO_FLAG),
                (["ZEBRA", "--ask", "x"], "argument 1 is no flag of inbox-declare"),
                (ASK + ["--rec", "A"], NO_FLAG),
                (ASK + ["--session", "agentdeck_other"], NO_FLAG),
                (ASK + ["-h"], NO_FLAG),
                (ASK + ["--"], NO_FLAG),
                (ASK + [""], NO_FLAG),
                (ASK + ["--option", "A|one"], "--option must be given not at all, or 2 to 4 times"),
                (ASK + TWO + ["--option", "C|three", "--option", "D|four", "--option", "E|five"],
                 "--option must be given not at all, or 2 to 4 times"),
                (ASK + ["--option", "A|one", "--option", "C|two"], "--option 2 must begin with the letter B and a bar"),
                (ASK + ["--option", "a|one", "--option", "B|two"], "--option 1 must begin with the letter A and a bar"),
                (ASK + ["--option", "A one", "--option", "B|two"], "--option 1 must begin with the letter A and a bar"),
                (ASK + ["--option", "B|two", "--option", "A|one"], "--option 1 must begin with the letter A and a bar"),
                (ASK + ["--recommended", "A"], "--recommended " + LETTERS),
                (ASK + TWO + ["--recommended", "C"], "--recommended " + LETTERS),
                (ASK + TWO + ["--recommended", "a"], "--recommended " + LETTERS),
                (ASK + TWO + ["--default", "A"], "--default is given only with --deadline"),
                (ASK + ["--deadline", "2h", "--default", "A"], "--default " + LETTERS),
                (ASK + TWO + ["--deadline", "2h", "--default", "C"], "--default " + LETTERS)):
            with self.subTest(argv=argv):
                self.assertEqual(refusal(argv), clause)

    def test_the_first_failure_is_the_one_named(self):
        wrong = ["--recommended", "Z", "--deadline", "nope", "--default", "Q"]
        self.assertEqual(refusal(["--blocking", "stray"]), "argument 2 is no flag of inbox-declare")   # the walk, then --ask
        self.assertEqual(refusal(ASK + ["--option", "A|one"] + wrong), "--option must be given not at all, or 2 to 4 times")
        self.assertEqual(refusal(ASK + TWO + wrong), "--recommended " + LETTERS)
        self.assertEqual(refusal(ASK + TWO + wrong[2:]), DEADLINE)
        self.assertEqual(refusal(ASK + TWO + ["--default", "Q"]), "--default is given only with --deadline")


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `/etc/profiles/per-user/johnw/bin/python3 -I -m unittest discover -s tools/tests -p 'test_declare_record.py' -v`
Expected: an error at import, `FileNotFoundError` for `tools/inbox-declare`.

- [ ] **Step 3: Implement `read_arguments` and `build_record` in `tools/inbox-declare`**

The file begins `#!/usr/bin/env python3`, a module docstring that says what the tool is and that loading it runs nothing, and `from __future__ import annotations`. Then `chmod 755 tools/inbox-declare`. It imports `os`, `subprocess` and `uuid` as modules (`import uuid`, never `from uuid import uuid4`), and `Path` by `from pathlib import Path`, because the tests patch `d.uuid.uuid4`, `d.os.write`, `d.os.fsync`, `d.os.replace`, `d.subprocess.run` and `d.Path.home`.

- `read_arguments` walks `argv` left to right with its own loop, not `argparse` (which reads a value that begins with `-` as a flag, takes abbreviations, and prints a usage block). The value flags are `--ask`, `--option`, `--recommended`, `--deadline`, `--default`; the others are `--blocking`, `--protected`, `--risky`, `--time-sensitive`. A token is split at its first `=` only to find the flag: `--flag=VALUE` gives a value flag its value, and after `--flag` the next argument is the value whatever it is. Every flag but `--option` may be given once. `--help` at a flag's place returns `None` at once. `--help=VALUE`, an empty value included, is refused as the four are: `--help takes no value`.
- After the walk the checks run in the record table's order, each raising at its first failure: `--ask` given; the options' count; each option in order (split with `value.split("|", 2)`, its letter `"ABCD"[n - 1]`, the consequence `None` when there is no second bar); `--recommended`; `--deadline`, by `re.fullmatch(r"([1-9][0-9]{0,4})([mh])", value)` and 1 to 10,080 minutes; `--default`, first that a deadline is given, then its letter.
- `build_record` refuses `None` from `read_arguments` as `--help makes no record`, then assembles: milliseconds since the epoch are `(now - datetime(1970, 1, 1, tzinfo=timezone.utc)) // timedelta(milliseconds=1)` for a `datetime` and `round(now * 1000)` for a number; `at` is those milliseconds as C0.3 writes them, and `deadline` the same milliseconds plus `deadline_minutes * 60000`, so that 7 days is exactly 7 days after `at`; `id` is `str(uuid.uuid4())`. A naive `datetime` raises `TypeError` by that subtraction.

- [ ] **Step 4: Run the tests to see them pass**

Run: `/etc/profiles/per-user/johnw/bin/python3 -I -m unittest discover -s tools/tests -p 'test_declare_record.py' -v`, then all of `tools/tests`.
Expected: `OK` twice; `CommandLineTests` runs 9 tests.

- [ ] **Step 5: Commit**

```bash
cd /Users/johnw/Products/agent-inbox-tools-declare &&
TRAILERS='Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc' &&
git add tools/inbox-declare tools/tests/declare_fakes.py tools/tests/test_declare_record.py &&
git commit -S -m "tools: inbox-declare reads its command line into C8.12's record" -m "$TRAILERS" -- tools/inbox-declare tools/tests/declare_fakes.py tools/tests/test_declare_record.py &&
git log -1 --format=%B | grep -c -e '^Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>$' -e '^Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc$'
```

The block is run whole, as one command: the `cd` and `TRAILERS` do not outlive it. Its last line prints `2`, the two trailer lines of the commit just made (`git log -1 --format=%B` ends with an empty line, so the lines are counted and not read with `tail`). If the block stops before that line, or the count is not 2, stop and report: nothing is amended. Every later commit step is made the same way and ends with the same check.

`git ls-files -s tools/inbox-declare`, run from the worktree's root, then begins `100755`.

---

### Task 2: The record's bounds on its texts

**Files:**
- Modify: `tools/inbox-declare` (`one_line`, and the checks of `read_arguments` and `build_record`)
- Test: `tools/tests/test_declare_record.py` (a second class, `BoundsTests`)

**Interfaces:**
- Consumes: `read_arguments`, `build_record`, `Refused` (Task 1); `refusal`, `TWO` and the vectors of the test file.
- Produces: `one_line(text: str) -> bool`, which Task 4 uses for a session's name: false for any character of the general categories `Cc` or `Cs`, and for U+2028 and U+2029. `build_record` now refuses a `tmux_session` out of its bounds.

- [ ] **Step 1: Write the failing tests**

```python
def options(first, second="B|two"):
    return ASK + ["--option", first, "--option", second]


class BoundsTests(unittest.TestCase):
    def test_the_ask(self):
        self.assertEqual(len(d.build_record(["--ask", "x" * 500], SESSION, NOW)["ask"]), 500)
        self.assertEqual(d.build_record(["--ask", "  padded?  "], SESSION, NOW)["ask"], "  padded?  ")
        for ask in ("", "x" * 501, "   ", "\u00a0", "two\nlines", "a\ttab", "a\rb", "bell\x07", "del\x7f", "nel\x85",
                    "ls\u2028", "ps\u2029", "half\udc80"):
            with self.subTest(ask=ascii(ask)):
                self.assertEqual(refusal(["--ask", ask]),
                                 "--ask must be one line of 1 to 500 characters, not white space alone")

    def test_text_beyond_ascii_is_kept_as_given(self):   # Review Focus 1
        ask = declare_fakes.WIDE_ASK
        record = d.build_record(["--ask", ask, "--option", "A|\u306f\u3044|\u2192 CI", "--option", "B|\u3044\u3044\u3048"],
                                SESSION, NOW)
        self.assertEqual(record["ask"], ask)
        self.assertEqual(record["options"][0], {"letter": "A", "label": "\u306f\u3044", "consequence": "\u2192 CI"})
        self.assertEqual(len(d.build_record(["--ask", "\U0001f680" * 500], SESSION, NOW)["ask"]), 500)   # characters, not bytes
        self.assertIsNotNone(refusal(["--ask", "\U0001f680" * 501]))

    def test_a_label(self):
        made = d.build_record(options("A|" + "x" * 80 + "|" + "y" * 200, "B|  padded  "), SESSION, NOW)["options"]
        self.assertEqual((len(made[0]["label"]), len(made[0]["consequence"]), made[1]["label"]), (80, 200, "  padded  "))
        self.assertEqual(d.build_record(options("A|go! /now"), SESSION, NOW)["options"][0]["label"], "go! /now")
        for first in ("A|", "A||then", "A|" + "x" * 81, "A|   ", "A|two\nlines", "A|a\tb", "A|half\udc80"):
            with self.subTest(first=ascii(first)):
                self.assertEqual(refusal(options(first)),
                                 "--option 1: its label must be one line of 1 to 80 characters, not white space alone")
        for first in ("A|!rm", "A|/clear", "A|  /compact", "A| !x|fine"):
            with self.subTest(first=first):
                self.assertEqual(refusal(options(first)), "--option 1: its label must not begin with ! or /")

    def test_no_two_labels_are_equal(self):
        for second in ("B|Push now", "B|Push   now", "B| Push now ", "B|Push\u00a0now"):
            with self.subTest(second=ascii(second)):
                self.assertEqual(refusal(options("A|Push now", second)), "--option 2: its label repeats another option's")
        self.assertIsNone(refusal(options("A|Push now", "B|push now")))   # case is not folded
        self.assertEqual(refusal(ASK + ["--option", "A|x", "--option", "B|y", "--option", "C|x"]),
                         "--option 3: its label repeats another option's")

    def test_a_consequence(self):
        self.assertIsNone(d.build_record(options("A|one"), SESSION, NOW)["options"][0]["consequence"])
        for second in ("B|two|", "B|two|" + "y" * 201, "B|two|a\nb", "B|two|a\tb", "B|two|half\udc80"):
            with self.subTest(second=ascii(second)):
                self.assertEqual(refusal(options("A|one", second)),
                                 "--option 2: its consequence must be one line of 1 to 200 characters")

    def test_the_tmux_sessions_name(self):
        self.assertEqual(d.build_record(ASK, "s" * 128, NOW)["tmux_session"], "s" * 128)
        self.assertEqual(d.build_record(ASK, "notes for john", NOW)["tmux_session"], "notes for john")
        for name in ("", "s" * 129, "a\x1bb", "a\nb", "a\x0cb", "half\udc80", None):
            with self.subTest(name=ascii(name)):
                self.assertEqual(refusal(ASK, session=name), "the tmux session's name is out of its bounds")

    def test_no_refusal_echoes_what_was_given(self):   # Review Focus 3
        z = "ZEBRA"
        for argv in ([z], ASK + [z], ASK + ["--" + z], ASK + ["--blocking=" + z], ["--ask", z + "\n" + z],
                     ASK + ["--option", z], ASK + ["--option", "A|" + z * 20, "--option", "B|x"],
                     ASK + ["--option", "A|/" + z, "--option", "B|x"], ASK + ["--option", "A|x|" + z + "\t", "--option", "B|x"],
                     ASK + ["--option", "A|" + z, "--option", "B|" + z], ASK + ["--recommended", z],
                     ASK + ["--deadline", z], ASK + ["--deadline", "1h", "--default", z], ASK + ["--default", z]):
            with self.subTest(argv=argv):
                clause = refusal(argv)
                self.assertIsNotNone(clause)
                self.assertNotIn(z, clause)
                self.assertTrue(d.one_line(clause))
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `/etc/profiles/per-user/johnw/bin/python3 -I -m unittest discover -s tools/tests -p 'test_declare_record.py' -v`
Expected: the 7 tests of `BoundsTests` fail or error; the 9 of `CommandLineTests` still pass.

- [ ] **Step 3: Implement the bounds**

`one_line` reads each character's `unicodedata.category`, and names U+2028 and U+2029 in the source by their escapes, never as the characters themselves (Task 5's test of the source fails on a literal one). In `read_arguments`, after the checks of Task 1 at the same places in the order: the ask (`1 <= len(ask) <= 500`, `one_line`, and `ask.strip()` not empty); per option, after its letter, the label's line (1 to 80, `one_line`, `label.strip()` not empty), then its first character (`label.strip()[0]` neither `!` nor `/`), then the consequence when there is one (1 to 200 and `one_line`), then that `" ".join(label.split())` equals that of no earlier option. `len` counts code points. Every text is kept exactly as given: nothing is trimmed, folded or normalized. `build_record` checks `tmux_session` first of all: a `str` of 1 to 128 characters that is `one_line`.

- [ ] **Step 4: Run the tests to see them pass**

Run: the same command, then all of `tools/tests`.
Expected: `OK` twice; the file runs 16 tests.

- [ ] **Step 5: Commit**

```bash
cd /Users/johnw/Products/agent-inbox-tools-declare &&
TRAILERS='Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc' &&
git add tools/inbox-declare tools/tests/test_declare_record.py &&
git commit -S -m "tools: inbox-declare holds each text to the record's bounds" -m "$TRAILERS" -- tools/inbox-declare tools/tests/test_declare_record.py &&
git log -1 --format=%B | grep -c -e '^Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>$' -e '^Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc$'
```

Run whole, as one command; its last line prints `2`. If it stops before that line, or the count is not 2, stop and report.

---

### Task 3: The spool: `spool_dir` and `write_record`

**Files:**
- Modify: `tools/inbox-declare`
- Test: `tools/tests/test_declare_spool.py`

**Interfaces:**
- Consumes: `build_record`, `Refused`, `KEYS` (Tasks 1, 2).
- Produces:
  - `SPOOL_ENV = "AGENT_INBOX_DECLARE_DIR"`, `MAX_BYTES = 8192`.
  - `spool_dir(env: Mapping[str, str], home: Path) -> Path`: `Path(env[SPOOL_ENV])` when that is set, not empty and absolute; `OSError` when it is set, not empty and not absolute; else `home / ".local" / "state" / "agent-inbox" / "declarations"`. It reads no other variable.
  - `write_record(record: dict, spool) -> Path`, as "What the gateway's plan may rely on" gives it.

- [ ] **Step 1: Write the failing tests**

```python
"""inbox-declare: the spool and the record's file (contracts C8.12)."""
import json
import os
import shutil
import stat
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import declare_fakes
from declare_fakes import ARGV, NOW, SESSION

d = declare_fakes.load()
DEFAULT = Path(".local") / "state" / "agent-inbox" / "declarations"


def mode(path):
    return stat.S_IMODE(os.stat(path).st_mode)


class SpoolTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="declare-test-"))
        self.addCleanup(shutil.rmtree, self.tmp)
        self.record = d.build_record(ARGV, SESSION, NOW)
        self.name = self.record["id"] + ".json"

    def test_where_the_spool_is(self):
        home = Path("/Users/someone")
        self.assertEqual(d.spool_dir({}, home), home / DEFAULT)
        self.assertEqual(d.spool_dir({"AGENT_INBOX_DECLARE_DIR": ""}, home), home / DEFAULT)
        self.assertEqual(d.spool_dir({"XDG_STATE_HOME": "/elsewhere", "HOME": "/other"}, home), home / DEFAULT)
        self.assertEqual(d.spool_dir({"AGENT_INBOX_DECLARE_DIR": "/var/tmp/spool"}, home), Path("/var/tmp/spool"))
        with self.assertRaises(OSError):
            d.spool_dir({"AGENT_INBOX_DECLARE_DIR": "relative/spool"}, home)

    def test_a_record_is_one_file_0600_in_a_spool_made_0700(self):   # Review Focus 5
        for umask in (0o000, 0o277):
            with self.subTest(umask=oct(umask)):
                top = self.tmp / ("umask-%o" % umask)
                spool = top / "state" / "agent-inbox" / "declarations"
                old = os.umask(umask)
                try:
                    path = d.write_record(self.record, spool)
                finally:
                    os.umask(old)
                self.assertEqual(path, spool / self.name)
                self.assertEqual(os.listdir(spool), [self.name])
                self.assertEqual(mode(path), 0o600)
                self.assertEqual([mode(p) for p in (top, top / "state", spool.parent, spool)], [0o700] * 4)
                self.assertEqual(path.read_bytes(), (json.dumps(self.record, ensure_ascii=False) + "\n").encode("utf-8"))
                self.assertEqual(list(json.loads(path.read_bytes().decode("utf-8"))), list(d.KEYS))

    def test_an_existing_spool_is_left_as_it_is(self):
        spool = self.tmp / "spool"
        spool.mkdir()
        os.chmod(spool, 0o755)
        d.write_record(self.record, str(spool))   # a str serves as a Path does
        self.assertEqual(mode(spool), 0o755)
        self.assertEqual(os.listdir(spool), [self.name])

    def test_the_file_is_written_whole_then_renamed(self):
        seen = []
        rename = os.replace

        def spy(src, dst):
            seen.append((Path(src).parent, Path(src).name, Path(dst).name, mode(src), Path(src).read_bytes()))
            rename(src, dst)

        spool = self.tmp / "spool"
        with mock.patch.object(d.os, "replace", spy):
            path = d.write_record(self.record, spool)
        self.assertEqual(seen, [(spool, "." + self.name + ".tmp", self.name, 0o600, path.read_bytes())])

    def test_a_failed_write_leaves_nothing(self):   # Review Focus 5
        spool = self.tmp / "spool"
        with mock.patch.object(d.os, "replace", side_effect=OSError(28, "No space left on device")):
            with self.assertRaises(OSError):
                d.write_record(self.record, spool)
        self.assertEqual(os.listdir(spool), [])
        blocker = self.tmp / "a-file"
        blocker.write_text("x")
        for where in (blocker, blocker / "declarations"):
            with self.assertRaises(OSError):
                d.write_record(self.record, where)
        self.assertEqual(blocker.read_text(), "x")

    def test_a_write_that_fails_before_the_rename_leaves_nothing(self):   # Review Focus 5
        spool = self.tmp / "spool"
        for name in ("write", "fsync"):
            with self.subTest(failing=name):
                with mock.patch.object(d.os, name, side_effect=OSError(28, "No space left on device")):
                    with self.assertRaises(OSError):
                        d.write_record(self.record, spool)
                self.assertEqual(os.listdir(spool), [])

    def test_the_file_is_synced_before_it_is_renamed(self):
        order = []
        sync, rename = os.fsync, os.replace
        with mock.patch.object(d.os, "fsync", side_effect=lambda fd: (order.append("fsync"), sync(fd))[1]), \
                mock.patch.object(d.os, "replace", side_effect=lambda a, b: (order.append("replace"), rename(a, b))[1]):
            d.write_record(self.record, self.tmp / "spool")
        self.assertEqual(order, ["fsync", "replace"])

    @unittest.skipIf(os.geteuid() == 0, "root writes anywhere")
    def test_a_spool_that_refuses_writes(self):   # Review Focus 5
        spool = self.tmp / "read-only"
        spool.mkdir()
        os.chmod(spool, 0o500)
        self.addCleanup(os.chmod, spool, 0o700)
        with self.assertRaises(OSError):
            d.write_record(self.record, spool)
        self.assertEqual(os.listdir(spool), [])

    def test_the_id_names_the_file_and_nothing_else(self):
        for bad in ("../escape", "3F2B8C1D-6A4E-4F70-9B21-5C8D7E6F0A14", "3f2b8c1d-6a4e-1f70-9b21-5c8d7e6f0a14",
                    self.record["id"] + "\n", "x", "", None):
            with self.subTest(bad=ascii(bad)):
                with self.assertRaises(ValueError):
                    d.write_record({**self.record, "id": bad}, self.tmp / "spool")
        self.assertEqual(os.listdir(self.tmp), [])

    def test_the_largest_record_the_bounds_allow_fits_as_utf_8(self):   # Review Focus 1
        wide = "\U0001f680"
        argv = ["--ask", wide * 500, "--recommended", "A", "--blocking", "--deadline", "168h", "--default", "D",
                "--protected", "--risky", "--time-sensitive"]
        for letter in "ABCD":
            argv += ["--option", letter + "|" + letter + wide * 79 + "|" + wide * 200]
        record = d.build_record(argv, wide * 128, NOW)
        data = d.write_record(record, self.tmp / "spool").read_bytes()
        self.assertEqual(d.MAX_BYTES, 8192)
        self.assertLessEqual(len(data), d.MAX_BYTES)
        self.assertGreater(len(data), 7000)
        self.assertNotIn(b"\\u", data)
        self.assertEqual(json.loads(data.decode("utf-8")), record)

    def test_a_record_over_8_kib_is_refused(self):
        with self.assertRaises(d.Refused) as caught:
            d.write_record({**self.record, "ask": "x" * 8192}, self.tmp / "spool")
        self.assertEqual(str(caught.exception), "the record is over 8 KiB")
        self.assertEqual(os.listdir(self.tmp), [])

    def test_text_that_cannot_be_utf_8_makes_nothing(self):
        with self.assertRaises(ValueError):
            d.write_record({**self.record, "ask": "half\udc80"}, self.tmp / "spool")
        self.assertEqual(os.listdir(self.tmp), [])


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `/etc/profiles/per-user/johnw/bin/python3 -I -m unittest discover -s tools/tests -p 'test_declare_spool.py' -v`
Expected: `Ran 12 tests` and `FAILED (errors=20)`, every one of the 12 in error with `AttributeError` for `spool_dir` or `write_record`. A test that loops under `subTest` reports one error for each pass of its loop, which is why the errors are more than the tests.

- [ ] **Step 3: Implement `spool_dir(env, home) -> Path` and `write_record(record, spool) -> Path`**

`write_record`, in this order, so that a refusal makes nothing: the id by `re.fullmatch` of C0.5's `<uuid>` (a value that is no `str` is a `ValueError` too); the bytes, `(json.dumps(record, ensure_ascii=False) + "\n").encode("utf-8")`, refused over `MAX_BYTES`; each missing directory from the top down by `os.mkdir(p, 0o700)` then `os.chmod(p, 0o700)`, never by changing the process's umask, an existing one left as it is; the temporary file by `os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)` then `os.fchmod(fd, 0o600)`, written with `os.write`, looped until every byte is taken, then `os.fsync`, then closed; `os.replace(tmp, final)`. The write goes through `os.write` and the sync through `os.fsync`, by those names on the `os` module, since the tests make each of them fail. Any exception after the temporary file exists, at the write, the sync or the rename, closes the descriptor, removes the temporary file and is raised again, as `agent_inbox_refresh.write_json_atomic` does. The text that cannot be UTF-8 is a `UnicodeEncodeError`, which is a `ValueError`, raised by the encoding before any directory is made.

- [ ] **Step 4: Run the tests to see them pass**

Run: the same command, then all of `tools/tests`.
Expected: `OK` twice; 12 tests in the file.

- [ ] **Step 5: Commit**

```bash
cd /Users/johnw/Products/agent-inbox-tools-declare &&
TRAILERS='Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc' &&
git add tools/inbox-declare tools/tests/test_declare_spool.py &&
git commit -S -m "tools: inbox-declare writes its record into the spool, 0600 and renamed into place" -m "$TRAILERS" -- tools/inbox-declare tools/tests/test_declare_spool.py &&
git log -1 --format=%B | grep -c -e '^Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>$' -e '^Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc$'
```

Run whole, as one command; its last line prints `2`. If it stops before that line, or the count is not 2, stop and report.

---

### Task 4: Whose declaration it is: the descent from a pane's process

**Files:**
- Modify: `tools/inbox-declare`
- Test: `tools/tests/test_declare_identity.py`

**Interfaces:**
- Consumes: `one_line` (Task 2).
- Produces:
  - `TMUX_ARGV = ["tmux", "list-panes", "-a", "-F", "#{pane_pid} #{session_name}"]`, `PS_ARGV = ["ps", "-A", "-o", "pid=", "-o", "ppid="]`, `TOOL_TIMEOUT_S = 10`.
  - `pane_sessions(text: str) -> dict[int, str | None]`: each pane's process and its session's name; `None` for a process listed under two different names.
  - `process_table(text: str) -> dict[int, int]`: each process and its parent.
  - `session_of(pid: int, parents: dict[int, int], panes: dict[int, str | None]) -> str | None`.
  - `ask_tool(argv: list[str]) -> str | None`: the command's stdout, or `None` when it could not be run, ran past `TOOL_TIMEOUT_S`, or ended with a status other than 0.
  - `find_session(ppid: int, ask=ask_tool) -> str | None`: the record's `tmux_session` for a tool whose parent is `ppid`, or `None`, which `main` makes exit 3.

- [ ] **Step 1: Write the failing tests**

```python
"""inbox-declare: whose declaration it is, by descent from a tmux pane's process (contracts C8.12; SEC-4)."""
import subprocess
import sys
import unittest
from unittest import mock

import declare_fakes
from declare_fakes import PANES, SESSION, TABLE

d = declare_fakes.load()


def asks(panes, table):
    """An `ask` that gives these two texts, and the list of the tools it was asked for."""
    calls = []

    def ask(argv):
        calls.append(argv)
        return panes if argv[0] == "tmux" else table

    return ask, calls


class DescentTests(unittest.TestCase):
    def test_the_two_listings_are_read_line_by_line(self):
        self.assertEqual(d.pane_sessions(PANES), {4242: SESSION, 777: "notes for john"})
        self.assertEqual(d.pane_sessions("x y\n12\n12 \n\n 7 lead\n-3 minus\n9 ok\n"), {9: "ok"})
        self.assertEqual(d.pane_sessions("5 one\n5 one\n6 one\n6 two\n6 one\n"), {5: "one", 6: None})
        self.assertEqual(d.pane_sessions("4242 a\x0cb\n"), {4242: "a\x0cb"})   # split at line feeds alone
        self.assertEqual(d.process_table(TABLE), {1: 0, 4242: 1, 800: 4242, 900: 800, 777: 1})
        self.assertEqual(d.process_table("junk\n5 x\n7\n 8 2 extra\n\n  9   3\n"), {9: 3})

    def test_the_first_ancestor_that_is_a_panes_process(self):
        parents, panes = d.process_table(TABLE), d.pane_sessions(PANES)
        self.assertEqual(d.session_of(900, parents, panes), SESSION)
        self.assertEqual(d.session_of(4242, parents, panes), SESSION)             # run at the pane's own shell
        self.assertEqual(d.session_of(900, parents, {**panes, 800: "inner"}), "inner")
        self.assertIsNone(d.session_of(900, parents, {777: "notes for john"}))    # another pane's, not an ancestor
        self.assertIsNone(d.session_of(900, {900: 800}, panes))                   # the table ends first
        self.assertIsNone(d.session_of(5, {5: 6, 6: 5}, panes))                   # a loop ends
        self.assertIsNone(d.session_of(900, parents, {**panes, 800: None}))       # shared by two sessions: nobody's
        self.assertIsNone(d.session_of(0, parents, {0: "kernel"}))

    def test_tmux_is_asked_then_the_process_table(self):
        ask, calls = asks(PANES, TABLE)
        self.assertEqual(d.find_session(900, ask), SESSION)
        self.assertEqual(calls, [["tmux", "list-panes", "-a", "-F", "#{pane_pid} #{session_name}"],
                                 ["ps", "-A", "-o", "pid=", "-o", "ppid="]])
        self.assertEqual((d.TMUX_ARGV, d.PS_ARGV), tuple(calls))

    def test_no_identity(self):   # Review Focus 4
        ask, calls = asks(None, TABLE)
        self.assertIsNone(d.find_session(900, ask))
        self.assertEqual([argv[0] for argv in calls], ["tmux"])   # tmux could not be asked: ps is not run
        self.assertIsNone(d.find_session(4242, asks(PANES, None)[0]))   # ps could not be asked, even at the pane's own process
        for panes, table in ((PANES, None), ("", TABLE), (PANES, ""), (PANES, "  900     1\n"),
                             ("4242 " + "s" * 129 + "\n", TABLE), ("4242 a\x0cb\n", TABLE), ("4242 a\x1bb\n", TABLE),
                             ("4242 half\udc80\n", TABLE), ("4242 one\n4242 two\n", TABLE)):
            with self.subTest(panes=ascii(panes), table=table):
                self.assertIsNone(d.find_session(900, asks(panes, table)[0]))
        self.assertEqual(d.find_session(900, asks("4242 " + "s" * 128 + "\n", TABLE)[0]), "s" * 128)

    def test_asking_a_tool(self):   # Review Focus 4
        python = [sys.executable, "-I", "-c"]
        self.assertEqual(d.ask_tool(python + ["print('7 s')"]), "7 s\n")
        self.assertIsNone(d.ask_tool(python + ["import sys; print('7 s'); sys.exit(1)"]))
        self.assertIsNone(d.ask_tool(["/nonexistent/inbox-declare-test-tool"]))
        self.assertEqual(d.ask_tool(python + ["import sys; sys.stdout.buffer.write(b'7 \\xff\\n')"]), "7 \udcff\n")
        with mock.patch.object(d.subprocess, "run", side_effect=subprocess.TimeoutExpired("tmux", 10)) as run:
            self.assertIsNone(d.ask_tool(["tmux", "list-panes"]))
        self.assertEqual(d.TOOL_TIMEOUT_S, 10)
        self.assertEqual((run.call_args.kwargs["timeout"], run.call_args.kwargs["stdin"]), (10, subprocess.DEVNULL))


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `/etc/profiles/per-user/johnw/bin/python3 -I -m unittest discover -s tools/tests -p 'test_declare_identity.py' -v`
Expected: 5 errors, `AttributeError` for the five names.

- [ ] **Step 3: Implement the five functions**

- Both readers split their text with `text.split("\n")`, never `splitlines()`, which also splits at a form feed and at U+2028 and would cut a name short into one that passes. A pane's line is one or more ASCII digits, one space, and a name that is not empty: `re.fullmatch(r"([0-9]+) (.+)", line, flags=re.S)`. A table's line is exactly two runs of ASCII digits, with white space before, between and after them and nothing else: `re.fullmatch(r"\s*([0-9]+)\s+([0-9]+)\s*", line)`. Neither reader uses `str.isdigit`, which takes characters that `int()` refuses. Any other line is passed over.
- `session_of` checks `pid` itself first, then its parent, and so on. At each `pid`, in this order: not above 0, or seen before, gives `None`; a key of `panes` gives `panes[pid]`, whatever its value; no row in `parents` gives `None`; else it goes on to the parent.
- `ask_tool` runs `subprocess.run(argv, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=TOOL_TIMEOUT_S)` with the tool's own environment unchanged, so that `tmux` finds its server as any client in that pane does; `OSError` and `subprocess.TimeoutExpired` give `None`; stdout is decoded as UTF-8 with `errors="surrogateescape"`, so that a name that is not UTF-8 fails `one_line` and no other pane's line is lost.
- `find_session` asks `TMUX_ARGV` and returns `None` when that is `None`, then asks `PS_ARGV` and returns `None` when that is `None` (a process table that could not be read is not an empty one: the tool's parent may be the pane's own process), then returns `session_of(ppid, ...)` when it is a name of 1 to 128 characters that is `one_line`, else `None`.

- [ ] **Step 4: Run the tests to see them pass**

Run: the same command, then all of `tools/tests`.
Expected: `OK` twice; 5 tests in the file.

- [ ] **Step 5: Commit**

```bash
cd /Users/johnw/Products/agent-inbox-tools-declare &&
TRAILERS='Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc' &&
git add tools/inbox-declare tools/tests/test_declare_identity.py &&
git commit -S -m "tools: inbox-declare takes its caller's session from its descent from a tmux pane" -m "$TRAILERS" -- tools/inbox-declare tools/tests/test_declare_identity.py &&
git log -1 --format=%B | grep -c -e '^Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>$' -e '^Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc$'
```

Run whole, as one command; its last line prints `2`. If it stops before that line, or the count is not 2, stop and report.

---

### Task 5: The program: exits, lines, `--help`, and its README

**Files:**
- Modify: `tools/inbox-declare` (`HELP`, `main`, the last two lines)
- Modify: `tools/tests/declare_fakes.py` (`install`)
- Modify: `tools/README.md` (the title, the first table, a new section before `## Tests`, and `## Tests`' last paragraph)
- Modify: `README.md` (the "Parts" line)
- Test: `tools/tests/test_declare_program.py`

**Interfaces:**
- Consumes: `read_arguments`, `build_record`, `Refused` (Tasks 1, 2); `spool_dir`, `write_record` (Task 3); `find_session`, `ask_tool` (Task 4).
- Produces:
  - `HELP: str`, the text `--help` prints.
  - `main(argv=None, *, env=None, home=None, ppid=None, ask=ask_tool, now=None, stdout=None, stderr=None) -> int`: the exit status. Each `None` is the process's own: `sys.argv[1:]`, `os.environ`, `Path.home()`, `os.getppid()`, `datetime.now(timezone.utc)` read just before the record is built, `sys.stdout`, `sys.stderr`.
  - `declare_fakes.install(bin_dir: Path, *, panes: str, table: str, tmux_rc: int = 0, ps_rc: int = 0) -> Path`: makes `bin_dir` and in it executable fakes `tmux` and `ps`, each beginning `#!<sys.executable> -I`, each appending one JSON line `{"tool": <its name>, "argv": <its arguments>}` to `bin_dir / "calls.jsonl"`; with status 0 a fake writes its text (`panes` for `tmux`, `table` for `ps`) to stdout, and with another it writes nothing to stdout and `no server running on /tmp/fake` to stderr. It returns the calls file, made empty.

- [ ] **Step 1: Write the failing tests**

```python
"""inbox-declare as a program: its exits, its lines, --help, and a run with fake tmux and ps (contracts C8.12)."""
import ast
import io
import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from unittest import mock

import declare_fakes
from declare_fakes import ARGV, NOW, PANES, SCRIPT, SESSION, TABLE

d = declare_fakes.load()
EXAMPLE = json.loads(declare_fakes.c812_blocks()[1])
NOT_IN_TMUX = "inbox-declare: not in a tmux pane; nothing declared\n"
NO_SPOOL = "inbox-declare: cannot write the spool; nothing declared\n"
DEFAULT = Path(".local") / "state" / "agent-inbox" / "declarations"
STAMP = "%Y-%m-%dT%H:%M:%S.%fZ"


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="declare-test-"))
        self.addCleanup(shutil.rmtree, self.tmp)
        self.spool = self.tmp / "spool"
        self.calls = []

    def ask(self, argv):
        self.calls.append(argv)
        return PANES if argv[0] == "tmux" else TABLE


class MainTests(Base):
    def main(self, argv, ask=None, env=None):
        out, err = io.StringIO(), io.StringIO()
        code = d.main(argv, env={"AGENT_INBOX_DECLARE_DIR": str(self.spool)} if env is None else env,
                      home=self.tmp / "home", ppid=900, ask=ask or self.ask, now=NOW, stdout=out, stderr=err)
        return code, out.getvalue(), err.getvalue()

    def test_exit_0_prints_the_id_and_nothing_else(self):
        code, out, err = self.main(ARGV)
        self.assertEqual((code, err), (0, ""))
        self.assertRegex(out, r"\A[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\n\Z")
        self.assertEqual(os.listdir(self.spool), [out.strip() + ".json"])
        record = json.loads((self.spool / (out.strip() + ".json")).read_text(encoding="utf-8"))
        self.assertEqual(record, {**EXAMPLE, "id": out.strip()})
        self.assertEqual(os.listdir(self.tmp), ["spool"])   # nothing but its record

    def test_exit_2_names_the_argument_before_tmux_is_asked(self):
        for argv, line in ((ARGV + ["--deadline", "1h"], "inbox-declare: --deadline is given twice; nothing declared\n"),
                           ([], "inbox-declare: --ask is required; nothing declared\n"),
                           (["--ask", "two\nlines"], "inbox-declare: --ask must be one line of 1 to 500 characters, "
                                                     "not white space alone; nothing declared\n")):
            with self.subTest(argv=argv):
                self.assertEqual(self.main(argv), (2, "", line))
        self.assertEqual((self.calls, os.listdir(self.tmp)), ([], []))

    def test_exit_3_outside_a_pane(self):   # Review Focus 4
        for ask in (lambda argv: None, lambda argv: PANES if argv[0] == "tmux" else None,
                    lambda argv: "777 notes for john\n" if argv[0] == "tmux" else TABLE,
                    lambda argv: "4242 one\n4242 two\n" if argv[0] == "tmux" else TABLE):
            self.assertEqual(self.main(ARGV, ask=ask), (3, "", NOT_IN_TMUX))
        self.assertEqual(os.listdir(self.tmp), [])

    def test_exit_4_and_nothing_written(self):   # Review Focus 5
        blocker = self.tmp / "a-file"
        blocker.write_text("x")
        for env in ({"AGENT_INBOX_DECLARE_DIR": str(blocker / "declarations")}, {"AGENT_INBOX_DECLARE_DIR": "relative/spool"}):
            self.assertEqual(self.main(ARGV, env=env), (4, "", NO_SPOOL))
        with mock.patch.object(d.os, "replace", side_effect=OSError(28, "No space left on device")):
            self.assertEqual(self.main(ARGV), (4, "", NO_SPOOL))
        self.assertEqual((sorted(os.listdir(self.tmp)), os.listdir(self.spool)), (["a-file", "spool"], []))

    def test_no_home_is_exit_4(self):   # the one call of main without a home: write_record is replaced, so nothing can be written
        out, err = io.StringIO(), io.StringIO()
        with mock.patch.object(d.Path, "home", side_effect=RuntimeError("no home")), \
                mock.patch.object(d, "write_record") as write:
            code = d.main(ARGV, env={}, home=None, ppid=900, ask=self.ask, now=NOW, stdout=out, stderr=err)
        self.assertEqual((code, out.getvalue(), err.getvalue()), (4, "", NO_SPOOL))
        write.assert_not_called()

    def test_the_default_spool_is_under_home(self):
        code, out, _ = self.main(ARGV, env={})
        spool = self.tmp / "home" / DEFAULT
        self.assertEqual((code, os.listdir(spool)), (0, [out.strip() + ".json"]))
        self.assertEqual([stat.S_IMODE(p.stat().st_mode) for p in (spool, spool.parent, spool.parent.parent, self.tmp / "home")],
                         [0o700] * 4)

    def test_help_asks_nothing_and_writes_nothing(self):
        for argv in (["--help"], ARGV + ["--help"], ["--help", "stray"]):
            self.assertEqual(self.main(argv), (0, d.HELP, ""))
        self.assertEqual((self.calls, os.listdir(self.tmp)), ([], []))
        self.assertIn(declare_fakes.c812_blocks()[0], d.HELP)   # the contracts' command line, its three lines whole
        for word in ("--ask TEXT", "--option 'LETTER|LABEL[|CONSEQUENCE]'", "--recommended LETTER", "--blocking",
                     "--deadline N(m|h)", "--default LETTER", "--protected", "--risky", "--time-sensitive", "--help",
                     "Exit 2", "Exit 3", "Exit 4", "ask your question all the same"):
            self.assertIn(word, d.HELP)
        self.assertTrue(d.HELP.endswith("\n") and "\t" not in d.HELP and max(map(len, d.HELP.split("\n"))) <= 100)

    def test_an_unexpected_failure_is_one_line_without_the_ask(self):
        def broken(argv):
            raise RuntimeError(ARGV[1])
        self.assertEqual(self.main(ARGV, ask=broken), (1, "", "inbox-declare: failed unexpectedly\n"))

    def test_the_ask_is_printed_nowhere(self):
        for argv, ask in ((ARGV, None), (ARGV + ["stray"], None), (ARGV, lambda argv: None), (ARGV + ["--help"], None)):
            _, out, err = self.main(argv, ask=ask)
            for given in ("Push the ingest fix", "Push now", "CI starts", "nothing changes"):
                self.assertNotIn(given, out + err)


class ProgramTests(Base):
    def run_tool(self, argv, *, panes=PANES, table=None, tmux_rc=0, ps_rc=0, env=None, python=sys.executable, tools=True):
        bin_dir = self.tmp / "bin"
        table = "%d 4242\n4242 1\n" % os.getpid() if table is None else table   # the tool's parent is this process
        calls = declare_fakes.install(bin_dir, panes=panes, table=table, tmux_rc=tmux_rc, ps_rc=ps_rc)
        if not tools:
            (bin_dir / "tmux").unlink()
        full = {"PATH": str(bin_dir), "HOME": str(self.tmp / "home"), "AGENT_INBOX_DECLARE_DIR": str(self.spool), **(env or {})}
        done = subprocess.run([python, "-I", str(SCRIPT), *argv], env=full, stdin=subprocess.DEVNULL,
                              capture_output=True, text=True)
        return done, [json.loads(line) for line in calls.read_text().splitlines()]

    def test_a_declaration_from_a_pane(self):
        done, calls = self.run_tool(ARGV)
        self.assertEqual((done.returncode, done.stderr), (0, ""))
        record = json.loads((self.spool / (done.stdout.strip() + ".json")).read_text(encoding="utf-8"))
        self.assertEqual({**record, "at": EXAMPLE["at"], "deadline": EXAMPLE["deadline"]}, {**EXAMPLE, "id": done.stdout.strip()})
        self.assertEqual(record["tmux_session"], SESSION)
        at, deadline = (datetime.strptime(record[key], STAMP) for key in ("at", "deadline"))
        self.assertEqual(deadline - at, timedelta(hours=2))
        self.assertEqual(calls, [{"tool": "tmux", "argv": ["list-panes", "-a", "-F", "#{pane_pid} #{session_name}"]},
                                 {"tool": "ps", "argv": ["-A", "-o", "pid=", "-o", "ppid="]}])
        self.assertEqual(stat.S_IMODE(self.spool.stat().st_mode), 0o700)

    def test_exit_3_with_no_server_no_tmux_and_no_descent(self):   # Review Focus 4
        done, calls = self.run_tool(ARGV, tmux_rc=1)
        self.assertEqual((done.returncode, done.stdout, done.stderr), (3, "", NOT_IN_TMUX))
        self.assertEqual([call["tool"] for call in calls], ["tmux"])
        done, calls = self.run_tool(ARGV, tools=False)
        self.assertEqual((done.returncode, done.stdout, done.stderr, calls), (3, "", NOT_IN_TMUX, []))
        done, calls = self.run_tool(ARGV, ps_rc=1)   # a ps that the sandbox denies
        self.assertEqual((done.returncode, done.stdout, done.stderr), (3, "", NOT_IN_TMUX))
        self.assertEqual([call["tool"] for call in calls], ["tmux", "ps"])
        done, _ = self.run_tool(ARGV, table="%d 1\n4242 1\n" % os.getpid())
        self.assertEqual((done.returncode, done.stdout, done.stderr), (3, "", NOT_IN_TMUX))
        self.assertFalse(self.spool.exists())

    def test_exits_2_and_4_and_help(self):
        done, calls = self.run_tool([])
        self.assertEqual((done.returncode, done.stdout, done.stderr, calls),
                         (2, "", "inbox-declare: --ask is required; nothing declared\n", []))
        (self.tmp / "a-file").write_text("x")
        done, _ = self.run_tool(ARGV, env={"AGENT_INBOX_DECLARE_DIR": str(self.tmp / "a-file" / "declarations")})
        self.assertEqual((done.returncode, done.stdout, done.stderr), (4, "", NO_SPOOL))
        done, calls = self.run_tool(["--help"])
        self.assertEqual((done.returncode, done.stdout, done.stderr, calls), (0, d.HELP, "", []))
        self.assertFalse(self.spool.exists())

    def test_the_default_spool_is_in_the_callers_home(self):
        done, _ = self.run_tool(ARGV, env={"AGENT_INBOX_DECLARE_DIR": ""})
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(os.listdir(self.tmp / "home" / DEFAULT), [done.stdout.strip() + ".json"])

    def assert_wide_ask_is_kept(self, python):
        done, _ = self.run_tool(["--ask", declare_fakes.WIDE_ASK], python=python)
        self.assertEqual((done.returncode, done.stderr), (0, ""))
        data = (self.spool / (done.stdout.strip() + ".json")).read_bytes()
        self.assertIn(json.dumps(declare_fakes.WIDE_ASK, ensure_ascii=False).encode("utf-8"), data)
        self.assertNotIn(b"\\u", data)

    def test_text_beyond_ascii_through_the_program(self):   # Review Focus 1
        self.assert_wide_ask_is_kept(sys.executable)

    def test_it_runs_by_its_own_first_line(self):
        self.assertEqual(SCRIPT.read_text(encoding="utf-8").split("\n")[0], "#!/usr/bin/env python3")
        self.assertTrue(os.access(SCRIPT, os.X_OK))
        bin_dir = self.tmp / "bin"
        calls = declare_fakes.install(bin_dir, panes=PANES, table=TABLE)
        (bin_dir / "python3").symlink_to(sys.executable)   # the one python3 that /usr/bin/env can find
        env = {"PATH": str(bin_dir), "HOME": str(self.tmp / "home"), "AGENT_INBOX_DECLARE_DIR": str(self.spool)}
        done = subprocess.run([str(SCRIPT), "--help"], env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True)
        self.assertEqual((done.returncode, done.stdout, done.stderr, calls.read_text()), (0, d.HELP, "", ""))
        self.assertEqual(os.listdir(self.tmp), ["bin"])

    def test_loading_the_file_runs_nothing(self):
        out = io.StringIO()
        with mock.patch.object(subprocess, "run", side_effect=AssertionError("ran a tool")), \
                mock.patch.object(sys, "argv", ["inbox-declare", "--ask", "x"]), mock.patch.object(sys, "stdout", out):
            module = declare_fakes.load()
        self.assertEqual(out.getvalue(), "")
        self.assertTrue(callable(module.build_record) and callable(module.write_record))

    def test_the_source_is_the_standard_librarys_and_python_3_9s(self):
        source = SCRIPT.read_text(encoding="utf-8")
        tree = ast.parse(source, feature_version=(3, 9))
        imported = {alias.name.split(".")[0] for node in ast.walk(tree) if isinstance(node, ast.Import) for alias in node.names}
        imported |= {node.module.split(".")[0] for node in ast.walk(tree) if isinstance(node, ast.ImportFrom)}
        self.assertEqual(imported - set(sys.stdlib_module_names), set())
        self.assertNotIn("argparse", imported)
        self.assertEqual(sorted({c for c in source if not (c == "\n" or " " <= c <= "~")}), [])

    def test_under_python_3_9_where_this_host_has_one(self):
        old = "/usr/bin/python3"   # on a Mac with Xcode this is Xcode's own, 3.9.6 on hera; without Xcode it is a stub
        if not (Path("/Applications/Xcode.app").exists() and Path(old).exists()):
            self.skipTest("no Xcode python on this host")
        version = subprocess.run([old, "-c", "import sys; print('%d.%d' % sys.version_info[:2])"],
                                 stdin=subprocess.DEVNULL, capture_output=True, text=True).stdout.strip()
        if version != "3.9":
            self.skipTest("this host's /usr/bin/python3 is %s" % version)
        done, _ = self.run_tool(ARGV, python=old)
        self.assertEqual((done.returncode, done.stderr), (0, ""))
        self.assertEqual(os.listdir(self.spool), [done.stdout.strip() + ".json"])
        self.assert_wide_ask_is_kept(old)   # Review Focus 1
        self.assertEqual(self.run_tool(["--ask", "two\nlines"], python=old)[0].returncode, 2)


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `/etc/profiles/per-user/johnw/bin/python3 -I -m unittest discover -s tools/tests -p 'test_declare_program.py' -v`
Expected: errors for `d.main`, `d.HELP` and `declare_fakes.install`; `test_loading_the_file_runs_nothing` and `test_the_source_is_the_standard_librarys_and_python_3_9s` may already pass.

- [ ] **Step 3: Implement `HELP`, `main` and `declare_fakes.install`**

`HELP` is this text, exactly, each line ending in a line feed:

```
Declare the shape of the question you are about to ask John. Run it just before you ask, then end
your reply with the ask, word for word.

inbox-declare --ask TEXT [--option 'LETTER|LABEL[|CONSEQUENCE]']... [--recommended LETTER]
              [--blocking] [--deadline N(m|h)] [--default LETTER]
              [--protected] [--risky] [--time-sensitive]

  --ask TEXT            required: the question, word for word as you are about to write it; one
                        line of 1 to 500 characters
  --option 'LETTER|LABEL[|CONSEQUENCE]'
                        an option: give none, or 2 to 4 with the letters from A in order. LABEL
                        is what John sees: one line of 1 to 80 characters, not beginning with !
                        or /. CONSEQUENCE is what choosing it brings about: one line of 1 to 200
                        characters
  --recommended LETTER  the option you recommend
  --blocking            other work waits on the answer
  --deadline N(m|h)     when you will act alone, from now: N minutes or hours, from 1 minute to
                        7 days
  --default LETTER      the option you will then take; given only with --deadline
  --protected           the answer authorizes a protected action: a push, publish, activation or
                        switch, deletion, history rewrite, spending, scope change, or a touch on
                        another session's files
  --risky               the answer authorizes a risky action
  --time-sensitive      the question is time-sensitive
  --help                print this and exit

With no --option, the question is one that John answers in his own words.

It prints the declaration's id and exits 0. Exit 2: an argument is missing, repeated or out of
its bounds. Exit 3: it was not run from a tmux pane. Exit 4: the spool could not be written. On
exits 2, 3 and 4 nothing is declared: ask your question all the same.
```

`main`, in this order, each failure printing its one line to `stderr` and returning its status:

1. `read_arguments(argv)`: `None` prints `HELP` to `stdout` and returns 0; `Refused` prints `inbox-declare: <clause>; nothing declared` and returns 2.
2. `find_session(ppid, ask)`: `None` returns 3.
3. The record from those fields, the session and `now`, without reading the arguments a second time: Task 1's `build_record` becomes `read_arguments` and then one private function that `main` calls too.
4. `write_record(record, spool_dir(env, home))`: `OSError`, and `RuntimeError` from `Path.home()`, return 4; `Refused` returns 2 with its clause. When `home` is `None`, `Path.home()` is called at this step and not before, by that name, so that a wrong command is exit 2 and a caller outside a pane exit 3 whatever the home is; `test_no_home_is_exit_4` makes it raise.
5. The id and a line feed to `stdout`; return 0.

The whole of it is inside one `try` whose `except Exception` prints `inbox-declare: failed unexpectedly` and returns 1, so that no traceback carries an argument's text. The file ends:

```python
if __name__ == "__main__":
    sys.exit(main())
```

- [ ] **Step 4: Run the tests to see them pass**

Run: the same command, then all of `tools/tests`.
Expected: `OK` twice; 18 tests in the file, none skipped on hera (its `/usr/bin/python3` is 3.9.6). On another host the one skip there can be is `test_under_python_3_9_where_this_host_has_one`.

- [ ] **Step 5: Write the README's section, and the two lines that name the tool**

`README.md`: in the line that begins `Parts:`, `` `tools/` (the refresh script and its LaunchAgent) `` becomes `` `tools/` (the refresh script and its LaunchAgent, and `inbox-declare`) ``.

`tools/README.md`:
- The title becomes `# tools: the refresh script, its LaunchAgent, and inbox-declare`, and the first table gains the row `` | `inbox-declare` | the command a session runs to declare a question's shape: Python standard library only, and nothing runs on load | ``.
- A new section, `## inbox-declare: declaring a question`, directly before `## Tests`, says each of these, and nothing beyond the contracts but this plan's decisions 10 to 13, each marked as the tool's own choice: what it is for, in two sentences, with the design's example command (C8.12) and the id it prints; that it runs from the checkout, `/Users/johnw/src/sys/agent-inbox/tools/inbox-declare`, under the `python3` of the host's `PATH`, 3.9 or later, until nix-config packages it, which is John's word; C8.12's flag table as it stands; the exits 0, 2, 3 and 4 with their two fixed lines, that an exit-2 line names the flag and never the text, and exit 1 with `inbox-declare: failed unexpectedly` for a failure the tool did not foresee (not in the contracts; John's to confirm); that the identity is the caller's descent from a tmux pane's process, and that no flag and no variable names a session; as the tool's own choices, that it asks `tmux list-panes -a` and then `ps -A`, each given 10 s, and that outside a pane, in a pane that two sessions share, or under a session name out of the record's bounds, it exits 3; the spool's path, its modes 0700 and 0600, the temporary name, and `AGENT_INBOX_DECLARE_DIR` as the development fleet's and the tests' alone; that the gateway reads hera's spool only, so a remote host's record waits unread (§16.6); that the tool checks the record's bounds and not the gateway's sanitizer, so a declaration it takes may still be dropped there; `build_record` and `write_record` with the loading lines of "What the gateway's plan may rely on"; and that `docs/fleet-question-instructions.md` holds the text that tells the fleet to run it.
- `## Tests`' last paragraph gains: `The declare tool's tests put fake tmux and ps on a PATH of their own, with no real tool beside them (one test adds a link to the interpreter, for the tool's first line), give every run a HOME and a spool under a temporary directory, and start no tmux server.`

Run: `grep -c 'inbox-declare' tools/README.md README.md`, then `grep -o -F -e 'not in a tmux pane; nothing declared' -e 'cannot write the spool; nothing declared' -e 'failed unexpectedly' -e 'AGENT_INBOX_DECLARE_DIR' tools/README.md | sort -u | wc -l`, then all of `tools/tests`.
Expected: a count above 0 for each file; `4`, each of the four texts being in the section (the README's paragraphs are long lines, so the texts are counted and not the lines that hold them); `OK`.

- [ ] **Step 6: Commit**

```bash
cd /Users/johnw/Products/agent-inbox-tools-declare &&
TRAILERS='Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc' &&
git add tools/inbox-declare tools/tests/declare_fakes.py tools/tests/test_declare_program.py tools/README.md README.md &&
git commit -S -m "tools: inbox-declare as a program: its exits, its lines, --help, and its README" -m "$TRAILERS" -- tools/inbox-declare tools/tests/declare_fakes.py tools/tests/test_declare_program.py tools/README.md README.md &&
git log -1 --format=%B | grep -c -e '^Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>$' -e '^Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc$'
```

Run whole, as one command; its last line prints `2`. If it stops before that line, or the count is not 2, stop and report.

---

### Task 6: The fleet's instruction text, F1a and F1b

**Files:**
- Create: `docs/fleet-question-instructions.md`
- Test: `tools/tests/test_fleet_instructions.py`

**Interfaces:**
- Consumes: `declare_fakes.CONTRACTS`, `declare_fakes.load` (Task 1); `HELP` (Task 5).
- Produces: the file John hands to nix-config. Nothing in this repository reads it but its test.

- [ ] **Step 1: Write the failing test**

```python
"""The fleet's instruction text, F1a and F1b, word for word (contracts C8.12; design 4.4)."""
import re
import unittest

import declare_fakes

ROOT = declare_fakes.CONTRACTS.parents[3]
FILE = ROOT / "docs" / "fleet-question-instructions.md"
DESIGN = declare_fakes.CONTRACTS.with_name("2026-11-07-agent-inbox-design.md")
LEADS = ("> **The shape of a question.** ", "> **Declaring a question.** ")


class FleetInstructionTests(unittest.TestCase):
    def setUp(self):
        self.paragraphs = FILE.read_text(encoding="utf-8").strip("\n").split("\n\n")

    def test_the_two_paragraphs_are_the_contracts(self):
        quoted = [line[2:] for line in declare_fakes.CONTRACTS.read_text(encoding="utf-8").split("\n") if line.startswith(LEADS)]
        self.assertEqual(len(quoted), 2)
        self.assertEqual(self.paragraphs[2:], quoted)
        self.assertEqual(self.paragraphs[0], "# The fleet's question instructions (F1a, F1b)")
        self.assertEqual(len(self.paragraphs), 4)   # the title, one note, and the two

    def test_they_hold_the_designs_sentences(self):
        design = DESIGN.read_text(encoding="utf-8")
        f1a = re.search(r"\*\*F1a, the shape in the fleet's instructions\.\*\* \"([^\"]+)\"", design)[1]
        f1b = re.search(r"\*\*F1b's text\.\*\* \"([^\"]+)\"", design)[1]
        self.assertEqual(self.paragraphs[2], "**The shape of a question.** " + f1a)
        self.assertEqual(self.paragraphs[3], "**Declaring a question.** " + f1b)

    def test_what_f1b_promises_the_tool_keeps(self):
        self.assertIn("`inbox-declare --help` lists its flags.", self.paragraphs[3])
        self.assertIn("--ask TEXT", declare_fakes.load().HELP)
        self.assertEqual(sorted({c for c in "\n".join(self.paragraphs) if not " " <= c <= "~" and c != "\n"}), [])


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: Run the test to see it fail**

Run: `/etc/profiles/per-user/johnw/bin/python3 -I -m unittest discover -s tools/tests -p 'test_fleet_instructions.py' -v`
Expected: 3 errors, `FileNotFoundError` for `docs/fleet-question-instructions.md`.

- [ ] **Step 3: Write `docs/fleet-question-instructions.md`**

Four paragraphs, a blank line between each, and a line feed at the end. The first two are these, each one line:

```markdown
# The fleet's question instructions (F1a, F1b)

The two paragraphs below are the text for the fleet's instructions, word for word (contracts C8.12; design section 4.4): F1a, the shape of a question, and F1b, the sentence that names `inbox-declare`. John hands them to nix-config. Nothing else in this file binds, and nothing in this repository places them.
```

The third and fourth are the two quoted paragraphs that close contracts C8.12, the ones that begin `> **The shape of a question.**` and `> **Declaring a question.**`, each copied from the contracts whole and without its leading `> `.

- [ ] **Step 4: Run the test to see it pass**

Run: the same command, then all of `tools/tests`.
Expected: `OK` twice; 3 tests in the file.

- [ ] **Step 5: Commit**

```bash
cd /Users/johnw/Products/agent-inbox-tools-declare &&
TRAILERS='Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc' &&
git add docs/fleet-question-instructions.md tools/tests/test_fleet_instructions.py &&
git commit -S -m "docs: the fleet's question instructions, F1a and F1b, pinned to the contracts" -m "$TRAILERS" -- docs/fleet-question-instructions.md tools/tests/test_fleet_instructions.py &&
git log -1 --format=%B | grep -c -e '^Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>$' -e '^Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc$'
```

Run whole, as one command; its last line prints `2`. If it stops before that line, or the count is not 2, stop and report.

---

## Decisions this plan makes where the documents leave a choice

1. **The arguments are checked before tmux is asked.** A wrong command exits 2 wherever it runs, and exit 3 is reached only by a command that would have declared. `--help` is found by the same walk, at any place a flag may stand.
2. **The tool reads its own command line and does not use `argparse`,** so that a value is taken as it stands (an ask that begins with a dash), no abbreviation is a flag, and exit 2 is one line. `--flag=VALUE` is taken as `--flag VALUE` is. Every flag but `--option` may be given once, the four without a value included. A value given to a flag that takes none is refused, `--help=VALUE` as the four are.
3. **The exit-2 lines** are `inbox-declare: <clause>; nothing declared`, after the form of the contracts' two fixed lines, with the fixed clauses of Tasks 1 to 3. A clause names the flag, or the argument by its place, and never repeats a value: an unquoted ask spills into arguments, and the contracts say the ask is printed nowhere. The first failure named is the walk's, left to right, then the record table's order.
4. **"One line"** is no character of the categories `Cc` (line feed, tab, the C1 controls and DEL among them) or `Cs` (a lone surrogate, which an argument that is not UTF-8 becomes and which cannot be written as UTF-8), and neither U+2028 nor U+2029. **White space** is what Python's `str.isspace` says. Lengths count code points. No text is trimmed or normalized.
5. **Stricter than the record's bounds in two places:** a label of white space alone is refused (the bounds would let it through, and it would be typed as a blank answer), and two labels are compared after `" ".join(label.split())`, which trims the ends too. An empty consequence after a second bar is out of bounds, exit 2, and is not read as none.
6. **`--deadline`** is `[1-9][0-9]{0,4}` then `m` or `h`, ASCII digits, no leading zero, lower case, 1 to 10,080 minutes; the deadline is counted from `at` as written, to the millisecond.
7. **`build_record`'s `now`** is an aware `datetime` or Unix seconds, the two clocks this repository uses (the refresh script's and the gateway's), truncated and rounded to the millisecond as each of them writes C0.3.
8. **The record's file** is `json.dumps(record, ensure_ascii=False)` and a line feed. With `\u` escapes the largest record the bounds allow would be about 21 KB; as UTF-8 it is about 7.5 KB, so the 8 KiB bound cannot be reached from the command line and is checked in `write_record` for its other callers.
9. **The spool's home** is `Path.home()`, which is `HOME` and then the account's own. `XDG_STATE_HOME` is not read: the contracts fix the path, and the gateway reads that path. `AGENT_INBOX_DECLARE_DIR` empty is as unset, and a value that is not absolute is exit 4. Every directory the tool makes is 0700, the parents `~/.local` and `~/.local/state` included when they are missing; an existing directory's mode is left alone.
10. **The process table** is one run of `ps -A -o pid= -o ppid=`, which hera's `ps` prints as two columns of digits (read there, 2026-11-13) and procps on the Linux hosts is documented to print the same way (BSD `ps` reads `-o pid=,ppid=` as one header, so each keyword has its own `-o`). `tmux` and `ps` are found on `PATH`, each given 10 s; tmux is asked first, and a tmux that could not be asked ends it before `ps` runs. A `ps` that could not be asked ends it too, exit 3, and is not read as an empty table, even when the tool's parent is the pane's own process.
11. **A pane's process that tmux lists under two session names** (a grouped session, a linked window) is nobody's: exit 3, and no look further up the ancestry. The tool cannot tell which name the catalog holds, and it reads no name to guess.
12. **A session name out of the record's bounds** (over 128 characters, or with a control) is exit 3.
13. **An unexpected failure** exits 1 with `inbox-declare: failed unexpectedly`, in place of a traceback that could carry an argument's text. The contracts name no exit 1.
14. **`--help`'s text** is this plan's wording around the contracts' command line and flag table, with the design's list of what a protected action is (§4.4, point 8).
15. **The instruction file's test lives in `tools/tests`,** the repository's one standard-library suite, and pins the file to both documents.

## What stays open

- **For John, by hand, after the build:** one run from a real session's pane on hera of each harness (Claude Code, Codex, Pi), with `AGENT_INBOX_DECLARE_DIR` set to a scratch directory, to see that the harness's own sandbox lets `ps`, the tmux socket and the write through, and that the name written is the catalog's `tmux_session`; and one run on a Linux host, whose `ps` no one has read for this. This plan's author checked the descent read-only from one Claude Code pane on hera (the pane's process was the second ancestor); no test can show it.
- **The default spool under a sandbox.** A harness that denies writes outside its project makes every declaration exit 4, and the session asks all the same. Whether to allow `~/.local/state/agent-inbox/` in each harness's settings is nix-config's and John's.
- **`python3` on every host.** The tool needs a `python3` of 3.9 or later on the `PATH` of each host's sessions. Where there is none the command fails as "missing" does, and F1b's last sentence covers it. Packaging settles it, on John's word.
- **The gateway's sanitizer is not the tool's.** A declaration that the tool takes can still be dropped `malformed` by the gateway (a format character, a credential's shape). The session is not told. If John wants the session told, the tool would carry C0.4's list of code points; it cannot carry the masking.
- **For the gateway's plan and the contracts:** the record's bounds admit a label of white space alone, which this tool refuses and another writer of the spool would not; and "no two labels equal once each run of white space is one space" does not say whether the ends are trimmed. The gateway's validation should settle both for itself.
- **A grouped tmux session** attached to an agent's session makes that session's declarations exit 3 while it lasts (decision 11). If John works that way, the choice between the two names needs a rule the contracts do not give.
- **Exit 1** (decision 13) and **the owner** of `inbox-declare` (ruling 3, a departure from the design's owner) are John's to confirm.
