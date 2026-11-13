# Steward Records and the Paused Key (Phase 2D, D-b's steward text) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Version 2 of the stewards' text: a steward keeps a record `questions/<q-id>.json` for each question it opens (S1), `pause` and `resume` write and remove `paused` in steward-state.json (S4), and the helper's self-test pins every sentence of both, with their regressions, and checks that the text's own example record validates under contracts C8.11 (S5), all on a branch that only John lands.

**Architecture:** The change is text in `steward/CLAUDE.md` and test code in `steward/steward-signals`, nothing else of the program: every new line of the helper lies between its `# ---- self-test ----` and `# ---- main ----` marks, so the commands a steward runs are byte for byte what they were. Each task pins its sentences in the helper first, sees the docs section fail, then writes the text, word for word the pinned constants. The record is written by one fixed call at the end of the closing Bash call: a here-document piped through `jq` into `questions/.<q-id>.json.tmp` and renamed only when `jq` took it, with the question mark of `line` put back by `jq`, so that the call's text holds no question mark at all.

**Tech Stack:** Markdown (the steward's text, the README, the conductors spec, the handoff record); Python 3.12 or later, standard library alone, for the helper's self-test (hera's `python3` is 3.14.8); `sh` and `zsh`, `jq` (1.8.2 on hera) and `find` for the text's two commands; git with GnuPG signing on hera.

**Spec:** `/Users/johnw/Products/agent-inbox-docs-2b/docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` ("the contracts", `Cn`: C8.11 whole, C8.5's S4 paragraphs and its text-version sentence, C0.5, CC-69) and `/Users/johnw/Products/agent-inbox-docs-2b/docs/superpowers/specs/2026-11-07-agent-inbox-design.md` ("the design", `§n`: §4.4's Stewards bullet, §4.5, §12.3's rows S1, S4 and S5 and the paragraph under its table), both on `work/docs-2b` at 967ddb6. The coordinator's rulings bind both: `/Users/johnw/Products/agent-inbox-design/notes/scope-2/rulings-2d.md` (1's D-b, 7, 8, 10, 12, 13). The scoping report behind them is `phase-2d.md` beside it.

**Branch and worktree:** `work/steward-s1-s4` of the agent-mail repository, in the worktree `/Users/johnw/Products/agent-inbox-steward-text-2`, which the coordinator makes from agent-mail's `main`. Every path below is relative to that worktree, written `$W` in commands. The live tree `/Users/johnw/src/sys/agent-mail` is only read, and never by a test.

**What was read, and at which commit.**
- agent-mail `main` at be0d761 (the steward's text last changed at b40dcff, S3). `steward/CLAUDE.md` is 66,043 bytes there and carries `Text version: 1`. The helper's docs section passes 578 checks and its whole self-test 1737, measured on a copy of that commit.
- The live conductor's scanner, `/Users/johnw/.local/share/agent-deck/conductor/director/monitor_sessions.py`, as it runs (the repository's HEAD b400e10; the file last changed at 8f14fb9): `is_tool_call_bullet` `:1438`, `visible_prompt_or_question` `:1529`, `scan_question` `:1799`.
- The gateway's reading of a steward's question line, `/Users/johnw/Products/agent-inbox-int/gateway/agent_inbox/readers/stewards.py:278-294` at 40035c3 (`_Q_LINE`, `parse_q_line`).
- The three live stewards' directories, read only: each `CLAUDE.md` there is a link to `/Users/johnw/src/sys/agent-mail/steward/CLAUDE.md`, and each steward-state.json holds `text_version` 1.

## Global Constraints

- **Nothing touches hera's live state.** No `launchctl`; nothing under `~/.local/share/agent-inbox`; no write to the live conductor (`~/.local/share/agent-deck/conductor`: `grep`, `cat`, `git log` and `git show` only); no write to the live agent-mail tree (`/Users/johnw/src/sys/agent-mail`: `cat`, `grep`, `git log` and `git show` only, and never `git -C` it for anything else; the branch's commits are made with `git -C "$W"` alone, which adds objects and the branch's own ref to the repository's store, as S2 and S3's branch did, and moves neither `main` nor a file of the live tree); no tmux server but a test's own with `TMUX` emptied, and this plan starts none; no real agent-deck session sent to; no real mail sent; no device and no keychain. No real steward is started, typed into or messaged, and no test reads a live steward's directory.
- **Nothing is pushed, landed or activated: that is John's word** (rulings 1 and 10; C8.5: "lands only on John's word"). The builder never merges, fast-forwards, pushes, or touches `main`. Every steward's `CLAUDE.md` is a link into the live checkout, so the fast-forward of its `main` is the activation.
- **Commits** are signed and name their paths: `git -C "$W" add <paths> && git -C "$W" commit -S -m "<subject>" -m "$TRAILERS" -- <paths>`, with `TRAILERS` the two lines `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc`, so that every message ends with them. No push, rebase, reset, stash or amend.
- **Models and reports.** Every agent that builds or reviews this plan runs on the model the coordinator names. Implementers write no report file: their structured result is the report.
- **TDD.** Each task pins its text or its code in the helper first, sees the docs section fail, writes the text or the code, sees it pass, then commits. Task 7 writes a record and has no failing test of its own; its checks are named there.
- **The self-test runs from a temporary copy**, never in place and never against a live steward directory: the commands of Conventions copy the worktree's `steward/*.md`, `steward/steward-signals`, `README.md` and `agent-mail` to a new temporary directory and run the copy, each section in a temporary home of its own. A run names its sections, or none for all; an unknown section exits 2 and is no failure of a check.
- **No wall-clock bound a loaded hera can break.** No test sleeps or times anything. The one child process a new test starts (`find`, Task 2) runs under `timeout=120`, the bound the helper's own child runs already have, as a guard against a hang and nothing else.
- **No invisible characters** in any file: no U+00A0, no zero-width or bidi characters, no tabs. A test names such a character only as an escape in a Python string (`"\t"`, and U+2028 and U+2029 by their escapes), and this plan writes those two only by their names.
- **The helper's commands do not change.** `steward/steward-signals` changes only between its `# ---- self-test ----` and `# ---- main ----` marks; the program `agent-mail` does not change at all (rollout decision 69 as extended by 85: steward text and docs only). Task 7 checks both.
- **What stays as it is** (C8.11, decision 89): the pane line, its template `Q <prefix>-<n>: <text>: A <x>, B <y>?`, its cap (at most 80 characters, kept under 76), its alphabet, the 4-hour re-page, the detail above the line, the answer grammar and the relays. The line is still the page; the record adds to it.
- **The record** (C8.11), exact: the file `questions/<q-id>.json` in the steward's own directory, written whole to `questions/.<q-id>.json.tmp` and renamed into place in the closing Bash call that writes STATUS; written in the turn that opens the question, in the turn in which its line changes to the 4-hour form, in a turn that changes anything else the record states, and in the turn that closes the question, with `state` `closed` and `closed` filled; never removed singly; every file under `questions/` removed when section 3's reset sets `next_q` to 1. One JSON object of exactly seventeen keys, in UTF-8, at most 16 KiB: `v`, `q`, `steward`, `channel`, `opened`, `line`, `ask`, `options`, `recommended`, `default`, `blocks`, `protected`, `time_sensitive`, `asked_by`, `refs`, `state`, `closed`, in that order in the contract's table.
- **The record's bounds** (C8.11's table, C0.5), exact: `v` the integer `1`; `q` matches `[a-z0-9][a-z0-9-]{0,40}-[1-9][0-9]{0,5}` and is the file's name less `.json`; `steward` is `conductor-` and the directory's name; `channel` matches `[a-z0-9](?:[a-z0-9.]|-(?!-))*`, at most 64 characters, never ending in `-`; a stamp is `YYYYMMDDTHHMMSSZ` and names a real time; `line` one line of at most 120 characters that reads as question `q`'s line; `ask` one line of 1 to 300 characters, the line's `<text>` once each run of white space is one space; `options` 2 to 4 objects, each exactly `{"letter", "text", "consequence"}`, letters from `A` in order as the line's, `text` the line's words compared as `ask` is, `consequence` one line of 1 to 300 characters or `null`; `recommended` one of the letters or `null`; `default` `null` or exactly `{"letter", "kind", "at"}` with `kind` `hold`, `wait` or `skip`, `letter` one of the letters or `null`, `at` a stamp or `null`; `blocks` 0 to 20 strings of 1 to 64 characters with no white space and no bar; `protected` and `time_sensitive` booleans; `asked_by` 1 to 64 characters with no white space and no bar, or `null`; `refs` 0 to 10 strings of 1 to 128 characters with no white space; `state` `open` or `closed`; `closed` `null` exactly while `state` is `open`, else exactly `{"at", "how", "letter", "decision"}` with `at` a stamp, `how` `john`, `default` or `drop`, `letter` one of the letters, or `null` for a drop and for a default that amounts to no option, and `decision` matching `D-[1-9][0-9]{0,5}`. "One line" is text with no line break, no tab and no other control character.
- **A failure's name** (C8.11) is one of a fixed list, never a name read from the file: `file`, `json`, `keys`, or the first of the seventeen keys, in the table's order, whose value fails.
- **S4** (C8.5), exact: `pause` writes `paused` into steward-state.json, merged as every other key, the UTC stamp `date -u +%Y%m%dT%H%M%SZ` of the pause; `resume` removes the key. Three changes of the text: the `pause`, `resume` row of section 9's controls says what each writes; `paused` joins section 11's list of steward-state.json's keys; section 3's reset for a new topic removes `paused` with the closed topic's other keys. A steward that comes back to a fresh context stays paused while the key is there.
- **The text version** (C8.5, C8.11): S1 and S4 are one change and version 2. The line under the title reads `Text version: 2`, alone on its line, and `TEXT_VERSION_LINE` in the helper moves in the same commit. Answers still need version 1 alone.
- **S5** (C8.11): the helper's docs section pins, with regressions, the seventeen keys by name, the sentence that the record is written to a temporary file and renamed in the closing call that writes STATUS, the removal of `questions/` at a new topic, what `pause` and `resume` write, and `Text version: 2`. It pins the text, not what a steward writes.
- **No question mark** in anything the steward prints but the question line (steward/CLAUDE.md section 1), and none in the prose of CLAUDE.md outside its code blocks and the template (the helper's `test_claude_md`). The record's call holds none either (ruling 13).

## Review Focus

1. **A record that does not parse, at the end of a turn** (a comma lost, a double quote inside a consequence): the turn's STATUS, steward-state.json and metrics are written all the same, the earlier record of that question still stands under its name, and the steward sees the failure and writes the record again. A STATUS left unwritten would page `NEED(steward): ... STATUS unchanged` for a healthy steward. A turn that writes several records ends with the status of the last one: a record that does not parse, followed by one that does, leaves status 0, `jq`'s error on stderr, that record's temporary file, and its earlier record standing (run with `/bin/sh`), so the text names `jq`'s error beside the call's failure as the sign to write the record again. Tests: `test_claude_md_shows_a_record_call_that_holds_no_question_mark` with its regressions "the record's lines put before STATUS", "the record renamed whether or not jq took it" and "no way back from a call that failed" (Task 5), and Task 5's Step 6, which runs a broken record through the text's own call. The sentence on `jq`'s error is pinned whole with its paragraph, `RECORD_FAILS_PARAGRAPH`; Step 6 and the example run one record only.
2. **The call that writes the record paged as a second question** (ruling 13): the record holds the question line, and the scanner pages a pane line that holds a question mark. Expected: no line of the call holds one, whatever the scanner reads. Tests: the same check's `not any("?" in line for line in block)` with the regressions "a question mark in the record's call" and "the mark written into the call" (Task 5); Task 5's Step 1, the reading of the scanner as it runs; row 11 of the runbook, for John's test steward (Task 6).
3. **A steward that takes version 2 in the middle of a topic**: questions already open, and no `questions/` directory. Expected: the first record's call makes the directory; a question opened before the text gets no record, ever, and no invented `opened`. A steward takes the text at a fresh context, where it remembers no earlier turn and cannot tell when it first read it, so the text also gives the rule it can apply from its files: a question whose line changes or which closes while no record of it is there gets none (`RECORD_WRITE_PARAGRAPH`'s last sentence, pinned whole with its paragraph). Tests: `test_a_record_written_as_the_text_says_validates_in_a_conductor_directory` (Task 5), on the helper's conductor fixture with no `questions/`, with the regression "the questions directory taken as given"; the regression "a record made up for a question opened before the text" (Task 2).
4. **A new topic on a conductor that had one**: q-ids begin again at 1, the closed topic's records and a temporary file a failed call left are still there, and the steward was paused when John closed it. Expected: every file under `questions/` is gone, the dot files too, the directory and every other file stay, and no topic begins paused. Tests: `test_the_new_topics_reset_clears_the_records_and_nothing_else` (Task 2), which runs the text's own command on a fixture directory, and on one with no `questions/`; the regression "a new topic that begins paused" (Task 1).
5. **A steward that calls its own question time-sensitive**: the item then breaks through John's Focus (§4.5). Expected: `true` only when the worker that asked or John said so, never for a near deadline, and never a number or a word in place of the boolean. Tests: the regressions "time-sensitivity left to the steward's own judgement" and "a deadline that makes a question time-sensitive" (Task 3); the vector "time_sensitive as a number" (Task 4).

---

## What the gateway's reader of these records may rely on

The gateway's plan for G-19 and G-21 is written separately. From a steward that follows this text (its steward-state.json holds `text_version` 2 or more) it may rely on these, and on nothing else:

- **The place and the names.** `questions/` in the steward's own directory, made by `mkdir -p` at the first record and absent until then. A record is `<q-id>.json`. The only other name the text makes there is `.<q-id>.json.tmp`, which begins with a dot, lies in the same directory, and can stay behind after a call that failed.
- **A record under its name is never half written.** It appears and changes only by a rename from the temporary name, in the same directory, and only after `jq` read the whole here-document without an error and wrote it again: so it is whatever `jq -c` wrote for the whole here-document, which for a steward that follows the text is one JSON object on one line with a final newline. `jq` (1.8.2, each case run) refuses text that is no JSON, an array, a string, and a `line` that is a number, a boolean, an array or an object; it does not refuse an empty here-document (an empty file is renamed into place), two values (two lines), a missing or `null` `line` (which becomes the mark alone), or the value `null` (which becomes an object of `line` alone). The reader treats each of those as C8.11's `json`, `keys` or `line` failure. Nothing else is promised of its content.
- **When it moves.** In the closing Bash call of the turn that opens the question, of the turn that first prints the 4-hour line, of a turn that changes anything else it states, and of the turn that closes the question. The record's lines are the call's last, after STATUS, and the turn's final text, which ends with the question line, comes after the call: a record's stamp is at or after its turn's STATUS stamp and before the pane shows that turn's line. A call that failed, or in which `jq` printed an error for one record while a later one went through, is followed by one more call in the same turn.
- **What never happens.** A record is never removed alone. `opened` never changes after the first write. Every file under `questions/` goes at once, the temporary ones too, only when a new topic starts on a conductor whose steward-state.json held `closed`; the directory stays. A conductor whose state file John moved away by hand (the README's clean-up after day zero) may keep an older topic's records until their q-ids are used again: `opened` before `topic_since` is what tells them apart, as C8.11 says.
- **Which questions have one.** Only a question opened after the steward first read version 2. A question that was open before has none and gets none, and the same holds for any question that has no record when its line changes or it closes (one whose first record never parsed and was not written again, for instance): the steward writes none for it then, so the item made without a record is the lasting state for it, not a fault.
- **`text_version` 2** is merged at the steward's first fresh context after the landing while a topic is open; a steward whose topic is closed stops before the merge and keeps its older number. The line `Text version: 2` shows through every steward's link from the moment `main` is fast-forwarded, before any steward has read it: C8.11's test of both is the right one.
- **`paused`** is merged in the closing call of the turn that took `pause`, a stamp as `date -u +%Y%m%dT%H%M%SZ` prints it, removed in the closing call of the turn that took `resume`, and removed by section 3's reset. `close` leaves it. A second `pause` writes a newer stamp.

It may not rely on any field's validity: a model writes the record, so C8.11's strict validation and its fall back stand. The mark at the end of `line` reaches the file as a plain question mark, by `jq`; a reader parses the JSON and never scans the raw bytes. The helper checks nothing a steward writes.

**A vector the two plans can share.** The example record of `steward/CLAUDE.md` section 9 (Task 5), the same record closed by the text's own `closed` object, and the same record with its 4-hour line each validate under C8.11 by this plan's `question_record_failure`, and the 67 vectors of Task 4 say which field fails for each fault. The gateway's tests may take them from the branch by `git show`.

## Conventions

Set in every shell call, since a call keeps no state:

```bash
W=/Users/johnw/Products/agent-inbox-steward-text-2
TRAILERS='Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc'
```

**DOCS**, the docs section on a temporary copy:

```bash
T=$(mktemp -d) && mkdir "$T/steward" && cp "$W"/steward/*.md "$W/steward/steward-signals" "$T/steward/" && cp "$W/README.md" "$W/agent-mail" "$T/" && python3 -I "$T/steward/steward-signals" self-test docs; s=$?; rm -rf "$T"; echo "exit $s"
```

**WHOLE** is the same line without the word `docs`. A pass prints `steward-signals self-test: N checks passed`; a failure prints `steward-signals self-test FAILED: <the check's text>` on stderr, the first failure only. The last line printed is `exit N`, the self-test's own status, taken before the copy is removed: 0 for a pass, 1 for a failed check or a traceback, 2 for an unknown section.

**The helper's forms this plan adds to** (line numbers at be0d761):
- `DOCS_CHECKS` (`steward/steward-signals:6696-6714`): the tuple of check functions that `docs_checks(repo_dir)` runs on any checkout, each given `None` for its directory, so a function in it never writes. New CLAUDE.md checks go after `test_claude_md_states_its_text_version`, in task order; the README check goes last.
- The CLAUDE.md regressions: the tuple `regressions` of `test_docs_checks_catch_each_pinned_regression` (`:6773-7149`), entries `(what, old, new, failure)`: a copy of the checkout with the first `old` in CLAUDE.md replaced by `new` must make `docs_checks` list a failure that starts with `failure`, and `old` must be in the text. New entries go at the tuple's end, each task's under a comment that names the agent inbox's phase 2D and the contract section.
- The README regressions: the tuple of `test_docs_checks_catch_each_regression_in_the_readme` (`:7317-`), entries `(what, old, new, count, failure)`.
- A check that writes files is not in `DOCS_CHECKS`: it is called from `section_docs` (`:7507-7521`), after `test_docs_checks_keeps_to_its_limits(d)`.
- **Row 5's size.** `steward/README.md:257` says `CLAUDE.md is about 64 KB.`, and `test_steward_readme_matches_the_steward` computes the number from the file. Each task that lengthens CLAUDE.md ends with DOCS failing on `docs: steward/README.md's row 5 gives CLAUDE.md's size as about N KB ...`: set the number to the one the failure names and run again. With the text word for word as pinned it is 65 after Task 1, 66 after Task 2, 68 after Task 3 and 70 after Task 5.
- **Counts.** Each pass step gives the increase over the count before its task, so that a baseline other than 578 and 1737 carries.

## File map

| File | What changes | Task |
|---|---|---|
| `steward/CLAUDE.md` | sections 3, 4, 9 and 11, and the version line | 1, 2, 3, 5, 6 |
| `steward/steward-signals` | the docs section of the self-test: constants, checks, regressions, and `question_record_failure` | 1 to 6 |
| `steward/README.md` | row 5's size (1, 2, 3, 5); the files, section 5, rows 11 and 17, the clean-up after day zero (6) | 1, 2, 3, 5, 6 |
| `docs/superpowers/specs/2026-10-31-agent-mail-conductors-design.md` | three dated amendments | 6 |
| `docs/superpowers/handoff-stewards.md` | the record for John | 7 |

---

### Task 1: S4, `paused` in the steward's state

**Files:**
- Modify: `steward/steward-signals` (`START_RESET_SENTENCE` `:5929-5932`; new `PAUSE_ROW` and `test_claude_md_records_a_pause_in_its_state` after `test_claude_md_states_its_text_version` `:6413-6420`; `DOCS_CHECKS`; five regressions)
- Modify: `steward/CLAUDE.md:59` (section 3's reset), `:316` (the `pause`, `resume` row), `:409` (the key list)
- Modify: `steward/README.md:257` (row 5's number)

**Interfaces:**
- Consumes: `claude_md()`, `claude_section(text, number)`, `sentences(text)`, `ok(cond, what)`, `without_question_marks(text)`, `START_RESET_SENTENCE`, the forms of Conventions.
- Produces: `PAUSE_ROW` (str); `START_RESET_SENTENCE` with `` `paused`, `` in it; the failure prefixes `docs: section 9 of CLAUDE.md has pause write paused`, `docs: section 11 of CLAUDE.md lists paused`, `docs: section 3 of CLAUDE.md removes paused`. For the gateway: `paused` in steward-state.json, a stamp `YYYYMMDDTHHMMSSZ`, present exactly while John has the steward paused.

- [ ] **Step 0: Check the worktree and take the baseline**

```bash
git -C "$W" rev-parse --abbrev-ref HEAD && git -C "$W" rev-parse HEAD && git -C "$W" status --short
```

Expected: `work/steward-s1-s4`, a commit id, and no line of status. Then run DOCS and WHOLE. Expected: `578 checks passed` and `1737 checks passed` when the branch starts at be0d761; if `main` has moved and the counts differ, record the two found.

- [ ] **Step 1: Pin S4 in the helper**

In `START_RESET_SENTENCE`, `the default deadlines, `note_reminder_post`` becomes ``the default deadlines, `paused`, `note_reminder_post` ``; nothing else of it changes, and its comment gains: `S4 of the agent inbox design (contracts C8.5) adds paused, so that a new topic never begins paused.` Then, after `test_claude_md_states_its_text_version`:

```python
# S4 of the agent inbox design (contracts C8.5): pause writes paused, the pause's UTC stamp, into steward-state.json, merged as every other key, and resume
# removes it, so that the agent inbox's gateway shows the steward Paused while the key holds a stamp. A steward that comes back to a fresh context reads
# the key with the rest of the file and stays paused while it is there. The row is pinned whole.
PAUSE_ROW = ("| `pause`, `resume` | `pause`: post `STEWARD paused: mail each other directly`, and merge `paused`, the time of the pause as "
             "`date -u +%Y%m%dT%H%M%SZ` prints it, into steward-state.json; `resume`: post `STEWARD resumed`, and remove `paused` from "
             "steward-state.json. While steward-state.json holds `paused`, a fresh context included, keep filing but send no NUDGE or OFFER |")


def test_claude_md_records_a_pause_in_its_state(d):
    t = claude_md()
    rows = [line for line in claude_section(t, 9).splitlines() if line.startswith("| `pause`")]
    ok(rows == [PAUSE_ROW],
       "docs: section 9 of CLAUDE.md has pause write paused, the pause's stamp, into steward-state.json, has resume remove it, and keeps a steward "
       f"paused while the key is there, a fresh context included, as pinned (got {without_question_marks(repr(rows))})")
    state = [s for s in sentences(t) if s.startswith("`steward-state.json` holds")]
    ok(len(state) == 1 and "`relays_suspended`, `paused`, `closed`, " in state[0],
       "docs: section 11 of CLAUDE.md lists paused among the keys of steward-state.json")
    reset = [s for s in sentences(claude_section(t, 3)) if "`paused`" in s]
    ok(reset == [START_RESET_SENTENCE],
       "docs: section 3 of CLAUDE.md removes paused with the closed topic's other keys when a new topic starts, so that no topic begins paused")
```

Add the function to `DOCS_CHECKS`, and to the CLAUDE.md regressions:

```python
        ("a pause that writes nothing", ", and merge `paused`, the time of the pause as `date -u +%Y%m%dT%H%M%SZ` prints it, into steward-state.json", "",
         "docs: section 9 of CLAUDE.md has pause write paused"),
        ("a resume that leaves the key", ", and remove `paused` from steward-state.json", "", "docs: section 9 of CLAUDE.md has pause write paused"),
        ("a pause forgotten at a fresh context", "holds `paused`, a fresh context included, keep filing", "holds `paused`, keep filing",
         "docs: section 9 of CLAUDE.md has pause write paused"),
        ("paused left out of the state's keys", "`relays_suspended`, `paused`, `closed`, ", "`relays_suspended`, `closed`, ",
         "docs: section 11 of CLAUDE.md lists paused"),
        ("a new topic that begins paused", "the default deadlines, `paused`, `note_reminder_post`", "the default deadlines, `note_reminder_post`",
         "docs: section 3 of CLAUDE.md removes paused"),
```

- [ ] **Step 2: Run DOCS and see it fail**

Expected: `exit 1`, `steward-signals self-test FAILED: docs: section 3 of CLAUDE.md removes closed when a new topic starts, ...` (the existing check of section 3's two sentences on `closed` meets the changed constant first).

- [ ] **Step 3: Write S4 into the text, three edits**

- `steward/CLAUDE.md:59`: ``the default deadlines, `note_reminder_post` `` becomes ``the default deadlines, `paused`, `note_reminder_post` ``.
- `:316`: the row that begins ``| `pause`, `resume` |`` becomes `PAUSE_ROW`, word for word.
- `:409`: `` `next_q`, `relays_suspended`, `closed`, `` becomes `` `next_q`, `relays_suspended`, `paused`, `closed`, ``. The place is chosen so that no existing regression's text is disturbed.

- [ ] **Step 4: Run DOCS, set row 5's number, run again**

Expected: first the row-5 failure of Conventions, naming 65; then `checks passed`, 8 above the count before this task (three checks, five regressions).

- [ ] **Step 5: Commit**

```bash
git -C "$W" add steward/steward-signals steward/CLAUDE.md steward/README.md && git -C "$W" commit -S -m "S4: pause writes paused into steward-state.json, and resume removes it" -m "$TRAILERS" -- steward/steward-signals steward/CLAUDE.md steward/README.md
```

### Task 2: S1, a record of each question: where it lives and when it is written

**Files:**
- Modify: `steward/steward-signals` (`START_RESET_SENTENCE`; new `RECORD_PARAGRAPH`, `RECORD_WRITE_PARAGRAPH`, `CLOSING_CALL_SENTENCE`, `RECORD_FILES_ROW`, `test_claude_md_keeps_a_record_of_each_question`, `test_the_new_topics_reset_clears_the_records_and_nothing_else`; `DOCS_CHECKS`; `section_docs`; ten regressions)
- Modify: `steward/CLAUDE.md` (section 3's reset; step 6 of section 4, `:101`; section 9, two paragraphs before `**What John types**`, `:297`; section 11's table of files, after the `steward-state.json` row, `:363`)
- Modify: `steward/README.md:257` (row 5's number)

**Interfaces:**
- Consumes: Task 1's `START_RESET_SENTENCE`; `conductor_dir(d)` (a new directory named `ingest-steward` holding TOPIC.md, POLICY.md, SENT.log and NOTES.log), `tree(d)` (a snapshot whose difference from an earlier one is the set of paths made, changed or removed), `write(d, name, text)`; `shlex`, `subprocess`, which the helper imports.
- Produces: the four constants; `START_RESET_SENTENCE` in its final form; the failure prefixes `docs: section 9 of CLAUDE.md keeps one record for each question`, `docs: step 6 of section 4 of CLAUDE.md writes each question record`, `docs: section 11 of CLAUDE.md lists questions/<q-id>.json`, `docs: section 3 of CLAUDE.md removes every file under questions/`.

- [ ] **Step 1: Pin the record's place and its moments**

`START_RESET_SENTENCE` becomes, whole (its comment gains: `S1 (contracts C8.11) adds the records under questions/, whose q-ids the new topic uses again.`):

```text
If steward-state.json holds `closed`, then before anything else set `next_q` to 1 and `relays_suspended` to false, and remove the nudges and offers per worker, the default deadlines, `paused`, `note_reminder_post`, `last_summary_date` and `topic_since`, which were the closed topic's, and every file under `questions/` (`find <dir>/questions -type f -delete`, when the directory is there), since the new topic numbers its questions from 1 again, but keep `closed` until step 3 has written TOPIC.md, so that your channel stays the one John named.
```

Then, after Task 1's check:

```python
# S1 of the agent inbox design (contracts C8.11): a steward keeps one record for each question it opens, questions/<q-id>.json, which the agent inbox's
# gateway reads for what the line cannot hold. The record is written whole to a temporary file and renamed in the closing Bash call that writes STATUS,
# at the open, at the 4-hour line, at a stated change and at the close; it is never removed alone, and a question opened before the steward read this
# text gets none: since a steward at a fresh context cannot tell when it first read the text, the rule it applies is that a question with no record
# when its line changes or it closes gets none. The two paragraphs, the closing call's sentence and the row of the files are pinned whole.
RECORD_PARAGRAPH = ("**The question record.** For each question you open, keep one record beside its Questions row, `<dir>/questions/<q-id>.json`, which "
                    "the agent inbox reads for what the line cannot hold. It says in your own words what the detail above the line says, never a peer's "
                    "subject or body. The line is still the page and the row is still what you act by: a record changes neither, nor the detail, the "
                    "grammar or the relays.")
RECORD_WRITE_PARAGRAPH = ("Write the record whole to `questions/.<q-id>.json.tmp` and rename it over `questions/<q-id>.json`, in the closing Bash call that "
                          "writes STATUS (step 6 of section 4), so that a reader never meets half of one: in the turn that opens the question, in the turn "
                          "that changes its line to the 4-hour form, in a turn that changes anything else the record states, and in the turn that closes "
                          "the question, by John's answer, a drop or its default, with `state` `closed` and `closed` filled. Never remove a record by "
                          "itself: section 3 removes them all when a new topic starts. A question that you opened before you first read this section has "
                          "no record and gets none. When a question's line changes or it closes and no record of it is there, write none for it.")
CLOSING_CALL_SENTENCE = ("Then, in one Bash call after the ledger edits, write `STATUS`, merge your keys into `steward-state.json` with `last_turn` set to "
                         "now, run `steward-signals metrics`, and write the record of each question that this turn opened, changed or closed (sections 9, "
                         "11 and 12).")
RECORD_FILES_ROW = ("| `questions/<q-id>.json` | one record for each question you open, which the agent inbox reads | section 9: written whole and "
                    "renamed into place, and all removed when a new topic starts (section 3) |")


def test_claude_md_keeps_a_record_of_each_question(d):
    t = claude_md()
    found = [line for line in claude_section(t, 9).splitlines() if line.startswith(("**The question record.**", "Write the record whole"))]
    ok(found == [RECORD_PARAGRAPH, RECORD_WRITE_PARAGRAPH],
       "docs: section 9 of CLAUDE.md keeps one record for each question, written whole to a temporary file and renamed in the closing Bash call that "
       f"writes STATUS, at the open, the 4-hour line, a stated change and the close, as pinned (got {without_question_marks(repr(found))})")
    closing = [s for s in sentences(claude_section(t, 4)) if "one Bash call" in s]
    ok(closing == [CLOSING_CALL_SENTENCE], "docs: step 6 of section 4 of CLAUDE.md writes each question record in the closing Bash call, as pinned")
    rows = [line for line in claude_section(t, 11).splitlines() if line.startswith("| `questions/")]
    ok(rows == [RECORD_FILES_ROW], "docs: section 11 of CLAUDE.md lists questions/<q-id>.json among the steward's files, as pinned")
    reset = [s for s in sentences(claude_section(t, 3)) if "`questions/`" in s]
    ok(reset == [START_RESET_SENTENCE],
       "docs: section 3 of CLAUDE.md removes every file under questions/ when a new topic starts, since its questions are numbered from 1 again")


def test_the_new_topics_reset_clears_the_records_and_nothing_else(d):
    command = re.search(r"\(`(find <dir>/questions [^`]*)`, when the directory is there\)", START_RESET_SENTENCE)
    where, bare = conductor_dir(d), conductor_dir(d)
    names = ("ingest-1.json", "ingest-2.json", ".ingest-2.json.tmp")
    os.mkdir(os.path.join(where, "questions"))
    for name in names:
        write(os.path.join(where, "questions"), name, "{}\n")
    before, untouched = tree(where), tree(bare)
    for each in (where, bare):
        argv = shlex.split(command[1].replace("<dir>", each)) if command else ["false"]
        subprocess.run(argv, capture_output=True, encoding="utf-8", timeout=120, check=False)  # the status is not read: with no questions/ it is not 0
    ok(command is not None and tree(where) - before == {os.path.join(where, "questions", name) for name in names},
       "docs: the reset's command, run on a conductor directory, removes every record and every temporary file under questions/, keeps the directory "
       "and touches nothing else")
    ok(tree(bare) == untouched, "docs: on a conductor directory that has no questions/, the reset's command writes and removes nothing")
```

Add the first function to `DOCS_CHECKS` and a call of the second to `section_docs`. Regressions:

```python
        ("a record written in place, with no temporary file", "whole to `questions/.<q-id>.json.tmp` and rename it over `questions/<q-id>.json`",
         "to `questions/<q-id>.json`", "docs: section 9 of CLAUDE.md keeps one record for each question"),
        ("a record written in a call of its own, apart from STATUS", ", in the closing Bash call that writes STATUS (step 6 of section 4),", ",",
         "docs: section 9 of CLAUDE.md keeps one record for each question"),
        ("a record left as it was at the 4-hour line", " in the turn that changes its line to the 4-hour form,", "",
         "docs: section 9 of CLAUDE.md keeps one record for each question"),
        ("a record left open at the close", ", and in the turn that closes the question, by John's answer, a drop or its default, with `state` `closed` and "
         "`closed` filled", "", "docs: section 9 of CLAUDE.md keeps one record for each question"),
        ("a record removed when its question closes", "Never remove a record by itself: section 3 removes them all when a new topic starts.",
         "Remove a record when its question closes.", "docs: section 9 of CLAUDE.md keeps one record for each question"),
        ("a record made up for a question opened before the text", " A question that you opened before you first read this section has no record and gets none.",
         "", "docs: section 9 of CLAUDE.md keeps one record for each question"),
        ("a peer's words allowed in a record", " what the detail above the line says, never a peer's subject or body.", " what the detail above the line says.",
         "docs: section 9 of CLAUDE.md keeps one record for each question"),
        ("the closing call without the records", ", run `steward-signals metrics`, and write the record of each question that this turn opened, changed or "
         "closed (sections 9, 11 and 12).", ", and run `steward-signals metrics` (sections 11 and 12).",
         "docs: step 6 of section 4 of CLAUDE.md writes each question record"),
        ("questions/ left out of the steward's files", RECORD_FILES_ROW + "\n", "", "docs: section 11 of CLAUDE.md lists questions/<q-id>.json"),
        ("a new topic that keeps the closed topic's records", ", and every file under `questions/` (`find <dir>/questions -type f -delete`, when the directory "
         "is there), since the new topic numbers its questions from 1 again", "", "docs: section 3 of CLAUDE.md removes every file under questions/"),
```

- [ ] **Step 2: Run DOCS and see it fail**

Expected: `exit 1`, `... FAILED: docs: section 3 of CLAUDE.md removes closed when a new topic starts, ...`.

- [ ] **Step 3: Write the record's place and moments into the text, four edits**

- Section 3 (`:59`): the reset sentence becomes `START_RESET_SENTENCE`, word for word.
- Step 6 of section 4 (`:101`): its last sentence, `Then, in one Bash call ... (sections 11 and 12).`, becomes `CLOSING_CALL_SENTENCE`.
- Section 9: between the bullet that ends `it never starts work.` and `**What John types**`, two paragraphs of their own, `RECORD_PARAGRAPH` then `RECORD_WRITE_PARAGRAPH`, each one line followed by a blank line.
- Section 11: `RECORD_FILES_ROW` as a row of the files' table, directly after the row that begins ``| `steward-state.json` |``.

- [ ] **Step 4: Run DOCS, set row 5's number, run again**

Expected: the row-5 failure naming 66; then `checks passed`, 16 above the count before this task (four checks, ten regressions, the fixture's two).

- [ ] **Step 5: Commit**

```bash
git -C "$W" add steward/steward-signals steward/CLAUDE.md steward/README.md && git -C "$W" commit -S -m "S1: a steward keeps a record of each question, written in the closing call" -m "$TRAILERS" -- steward/steward-signals steward/CLAUDE.md steward/README.md
```

### Task 3: S1, the record's seventeen keys

**Files:**
- Modify: `steward/steward-signals` (new `RECORD_KEYS`, `RECORD_INTRO`, `RECORD_ROWS`, `test_claude_md_gives_the_records_seventeen_keys`; `DOCS_CHECKS`; eight regressions)
- Modify: `steward/CLAUDE.md` (section 9: a paragraph and a table after Task 2's two paragraphs)
- Modify: `steward/README.md:257` (row 5's number)

**Interfaces:**
- Consumes: Task 2's text; `itertools`, which the helper imports.
- Produces: `RECORD_KEYS` (the seventeen names, a tuple of str in C8.11's order), which Task 4 uses; `RECORD_ROWS` (seventeen rows, whole); the failure prefixes `docs: section 9 of CLAUDE.md gives the record as one JSON object` and `docs: section 9 of CLAUDE.md gives the record's keys as pinned`.

- [ ] **Step 1: Pin the keys**

After Task 2's checks:

```python
# The record's seventeen keys, as the contracts' C8.11 names and bounds them, each row of section 9's table pinned whole. What the table says beyond the
# contract: protection follows the Questions row's cell, and a steward states time-sensitivity only when the worker that asked or John said so, since a
# time-sensitive item breaks through John's Focus (the agent inbox design, 4.5).
RECORD_KEYS = ("v", "q", "steward", "channel", "opened", "line", "ask", "options", "recommended", "default", "blocks", "protected", "time_sensitive",
               "asked_by", "refs", "state", "closed")
RECORD_INTRO = ("The record is one JSON object of exactly these seventeen keys, at most 16 KiB, and each of its texts is one line. A stamp is a time as "
                "`date -u +%Y%m%dT%H%M%SZ` prints it.")
RECORD_ROWS = (
    "| `v` | `1` |",
    "| `q` | the q-id, which is also the file's name |",
    "| `steward` | `<steward>` |",
    "| `channel` | `<channel>` |",
    "| `opened` | the stamp of the turn that opened the question, never changed after |",
    "| `line` | the question's line exactly as you last printed it, the 4-hour form once you have printed that |",
    "| `ask` | the line's `<text>`, word for word |",
    "| `options` | 2 to 4 objects, each exactly `{\"letter\", \"text\", \"consequence\"}`: the line's letters from `A` in order, each with the line's own "
    "words for it and with what choosing it brings about, in one line of at most 300 characters, or `null` |",
    "| `recommended` | the letter you recommend, or `null` when you recommend none |",
    "| `default` | exactly `{\"letter\", \"kind\", \"at\"}`, or `null` when the question has no default: `kind` is `hold`, `wait` or `skip`, `letter` the "
    "option that the default amounts to, or `null` when it amounts to none, and `at` the deadline as a stamp, or `null` |",
    "| `blocks` | the slugs of the Items rows that wait on the answer, at most 20, or `[]` |",
    "| `protected` | `true` when the answer would authorize a protected action, as the Questions row's `protected` cell says, else `false` |",
    "| `time_sensitive` | `true` only when your detail above the line states that the question is time-sensitive, which it states only when the worker "
    "that asked or John said so, else `false`: a deadline, however near, never makes it so |",
    "| `asked_by` | the worker whose question it carries, by its agent-mail name, or `null` when the question is your own |",
    "| `refs` | the ids of the posts and mails the question rests on, at most 10, or `[]` |",
    "| `state` | `open`, or `closed` from the turn that closes the question |",
    "| `closed` | `null` while `state` is `open`, else exactly `{\"at\", \"how\", \"letter\", \"decision\"}`: the closing turn's stamp, then `john`, "
    "`default` or `drop`, then the letter of the option applied, or `null` for a drop and for a default that amounts to no option, then the `D-<n>` of the "
    "question's line in DECISIONS.md |")


def test_claude_md_gives_the_records_seventeen_keys(d):
    nine = claude_section(claude_md(), 9).splitlines()
    ok([line for line in nine if line.startswith("The record is one JSON object")] == [RECORD_INTRO],
       "docs: section 9 of CLAUDE.md gives the record as one JSON object of exactly seventeen keys, at most 16 KiB, each of its texts one line, as pinned")
    start = nine.index("| Key | Value |") if "| Key | Value |" in nine else len(nine)
    rows = tuple(itertools.takewhile(lambda line: line.startswith("|"), nine[start + 2:]))
    ok(rows == RECORD_ROWS, f"docs: section 9 of CLAUDE.md gives the record's keys as pinned, row for row (got {without_question_marks(repr(rows))})")
    ok(tuple(row.split("`")[1] for row in RECORD_ROWS) == RECORD_KEYS and len(set(RECORD_KEYS)) == 17,
       "docs: the pinned rows name the seventeen keys of the agent inbox contracts' C8.11, each once and in the table's order")
```

Add it to `DOCS_CHECKS`. Regressions:

```python
        ("a key dropped from the record", RECORD_ROWS[14] + "\n", "", "docs: section 9 of CLAUDE.md gives the record's keys as pinned"),
        ("a key outside the seventeen", RECORD_ROWS[16] + "\n", RECORD_ROWS[16] + "\n| `note` | anything else you want to say |\n",
         "docs: section 9 of CLAUDE.md gives the record's keys as pinned"),
        ("a fifth option allowed", "| `options` | 2 to 4 objects", "| `options` | 2 to 5 objects", "docs: section 9 of CLAUDE.md gives the record's keys as pinned"),
        ("time-sensitivity left to the steward's own judgement", ", which it states only when the worker that asked or John said so", "",
         "docs: section 9 of CLAUDE.md gives the record's keys as pinned"),
        ("a deadline that makes a question time-sensitive", ", else `false`: a deadline, however near, never makes it so |", ", else `false` |",
         "docs: section 9 of CLAUDE.md gives the record's keys as pinned"),
        ("a line that may differ from the pane's", "exactly as you last printed it, the 4-hour form once you have printed that", "in your own words",
         "docs: section 9 of CLAUDE.md gives the record's keys as pinned"),
        ("protection that the record may set below the row's", ", as the Questions row's `protected` cell says", "",
         "docs: section 9 of CLAUDE.md gives the record's keys as pinned"),
        ("the record's size left open", "seventeen keys, at most 16 KiB, and", "seventeen keys, and",
         "docs: section 9 of CLAUDE.md gives the record as one JSON object"),
```

- [ ] **Step 2: Run DOCS and see it fail**

Expected: `exit 1`, `... FAILED: docs: section 9 of CLAUDE.md gives the record as one JSON object of exactly seventeen keys, ...`.

- [ ] **Step 3: Write the keys into the text**

Section 9, after `RECORD_WRITE_PARAGRAPH` and its blank line and before `**What John types**`: `RECORD_INTRO` as a paragraph, a blank line, the header `| Key | Value |`, its rule `|---|---|`, the seventeen `RECORD_ROWS` in order, and a blank line. No cell holds a question mark or a bar.

- [ ] **Step 4: Run DOCS, set row 5's number, run again**

Expected: the row-5 failure naming 68; then `checks passed`, 11 above the count before this task.

- [ ] **Step 5: Commit**

```bash
git -C "$W" add steward/steward-signals steward/CLAUDE.md steward/README.md && git -C "$W" commit -S -m "S1: the question record's seventeen keys" -m "$TRAILERS" -- steward/steward-signals steward/CLAUDE.md steward/README.md
```

### Task 4: S5, the self-test's own reading of C8.11: `question_record_failure`

**Files:**
- Modify: `steward/steward-signals` (in the docs section, after Task 3's check: `RECORD_MAX_BYTES`, `RECORD_FAILURES`, `RECORD_LINE_RE`, `RECORD_GOOD`, `RECORD_CLOSED`, `question_record_failure`, `DROP`, `record_with`, `test_question_record_failure_names_the_first_field_that_fails`; `section_docs`)

**Interfaces:**
- Consumes: `RECORD_KEYS` (Task 3); `json`, `re`, `datetime`, which the helper imports.
- Produces, for Task 5:
  - `question_record_failure(raw, q_id, steward)`: `raw` the file's bytes, `q_id` the file's name less `.json`, `steward` the title `conductor-` and the directory's name, both str; returns `None` for a record that C8.11 takes, else the name, a str of `RECORD_FAILURES`, of the first field that fails. It reads nothing but its arguments and raises nothing for any bytes.
  - `RECORD_GOOD` (dict), the record that section 9's example call writes; `RECORD_CLOSED` (dict), the closed object of the text's closing sentence.
  - `RECORD_MAX_BYTES = 16 * 1024`; `RECORD_FAILURES = ("file", "json", "keys") + RECORD_KEYS`.

- [ ] **Step 1: Write the failing test**

```python
RECORD_GOOD = {"v": 1, "q": "ingest-3", "steward": "conductor-ingest-steward", "channel": "ingest", "opened": "20261102T181000Z",
               "line": "Q ingest-3: HF org for glm-5.3-fp8: A positron-internal, B positron-ai?", "ask": "HF org for glm-5.3-fp8",
               "options": [{"letter": "A", "text": "positron-internal", "consequence": "the upload stays private to the org"},
                           {"letter": "B", "text": "positron-ai", "consequence": "the upload is public at once"}],
               "recommended": "A", "default": {"letter": None, "kind": "hold", "at": "20261103T020000Z"}, "blocks": ["glm53-fp8"],
               "protected": True, "time_sensitive": False, "asked_by": "glm-5.2",
               "refs": ["ingest_20261102T180200.120554Z_from-glm-5.2_0aa3b9d8"], "state": "open", "closed": None}
RECORD_CLOSED = {"at": "20261102T204000Z", "how": "john", "letter": "A", "decision": "D-2"}
DROP = object()  # in an edit of record_with, removes the key instead of setting it


def record_with(edits):
    """A deep copy of RECORD_GOOD with EDITS made in order: each is (path, value), the path a tuple of keys and indexes into the record, and the value
    what to put there, or DROP to remove that key."""
    record = json.loads(json.dumps(RECORD_GOOD))
    for path, value in edits:
        at = record
        for step in path[:-1]:
            at = at[step]
        if value is DROP:
            del at[path[-1]]
        else:
            at[path[-1]] = value
    return record


def test_question_record_failure_names_the_first_field_that_fails(d):
    closed = lambda **over: [(("state",), "closed"), (("closed",), {**RECORD_CLOSED, **over})]
    long_line = lambda n: [(("line",), "Q ingest-3: " + "x" * n + ": A y, B z?"), (("ask",), "x" * n), (("options", 0, "text"), "y"), (("options", 1, "text"), "z")]
    third = {"letter": "C", "text": "neither", "consequence": None}
    vectors = (  # (what, the edits, the field that fails or None)
        ("the example's record", [], None),
        ("its 4-hour line", [(("line",), "Q ingest-3 still open 4h: HF org for glm-5.3-fp8: A positron-internal, B positron-ai?")], None),
        ("an ask with runs of spaces", [(("ask",), "HF  org for   glm-5.3-fp8")], None),
        ("a text that holds a colon and A", [(("line",), "Q ingest-3: pick: A or B: A x, B y?"), (("ask",), "pick: A or B"), (("options", 0, "text"), "x"),
                                             (("options", 1, "text"), "y")], None),
        ("a line of 120 characters", long_line(97), None),
        ("three options", [(("line",), "Q ingest-3: HF org: A positron-internal, B positron-ai, C neither?"), (("ask",), "HF org"),
                           (("options",), RECORD_GOOD["options"] + [third])], None),
        ("no consequence", [(("options", 0, "consequence"), None)], None),
        ("no recommendation", [(("recommended",), None)], None),
        ("no default", [(("default",), None)], None),
        ("the steward's own question", [(("asked_by",), None)], None),
        ("twenty blocked items", [(("blocks",), [f"item-{i}" for i in range(20)])], None),
        ("closed by John's answer", closed(), None),
        ("closed by a drop", closed(how="drop", letter=None), None),
        ("closed by a default that amounts to no option", closed(how="default", letter=None), None),
        ("closed by a default that amounts to B", closed(how="default", letter="B"), None),
        ("a key missing", [(("refs",), DROP)], "keys"),
        ("a key outside the seventeen", [(("note",), "x")], "keys"),
        ("v as true", [(("v",), True)], "v"),
        ("v as 2", [(("v",), 2)], "v"),
        ("v as 1.0", [(("v",), 1.0)], "v"),
        ("a channel with its plus", [(("channel",), "+ingest")], "channel"),
        ("a channel that ends in a hyphen", [(("channel",), "ingest-")], "channel"),
        ("a stamp that names no real time", [(("opened",), "20261340T250000Z")], "opened"),
        ("a stamp with a fraction", [(("opened",), "20261102T181000.000000Z")], "opened"),
        ("a line without its mark", [(("line",), RECORD_GOOD["line"][:-1])], "line"),
        ("another question's line", [(("line",), RECORD_GOOD["line"].replace("ingest-3", "ingest-4"))], "line"),
        ("a line of 121 characters", long_line(98), "line"),
        ("a line with a tab", [(("line",), RECORD_GOOD["line"].replace("HF org", "HF\torg"))], "line"),
        ("a line with two marks", [(("line",), RECORD_GOOD["line"] + "?")], "options"),
        ("an ask that is not the line's", [(("ask",), "HF org")], "ask"),
        ("an ask of 301 characters", [(("ask",), "x" * 301)], "ask"),
        ("an option the line lacks", [(("options",), RECORD_GOOD["options"] + [third])], "options"),
        ("letters out of order", [(("options", 1, "letter"), "C")], "options"),
        ("an option's words that are not the line's", [(("options", 1, "text"), "positron")], "options"),
        ("an empty consequence", [(("options", 0, "consequence"), "")], "options"),
        ("a consequence of two lines", [(("options", 0, "consequence"), "a\nb")], "options"),
        ("a consequence of 301 characters", [(("options", 0, "consequence"), "x" * 301)], "options"),
        ("a fourth key in an option", [(("options", 0, "note"), "x")], "options"),
        ("a recommendation outside the letters", [(("recommended",), "C")], "recommended"),
        ("a default that starts work", [(("default", "kind"), "start")], "default"),
        ("a default's letter outside the letters", [(("default", "letter"), "C")], "default"),
        ("a default's deadline in words", [(("default", "at"), "17:00Z")], "default"),
        ("a default without its at", [(("default", "at"), DROP)], "default"),
        ("twenty-one blocked items", [(("blocks",), [f"item-{i}" for i in range(21)])], "blocks"),
        ("a slug with a bar", [(("blocks",), ["a|b"])], "blocks"),
        ("a slug with a space", [(("blocks",), ["a b"])], "blocks"),
        ("an empty slug", [(("blocks",), [""])], "blocks"),
        ("protected as a word", [(("protected",), "yes")], "protected"),
        ("time_sensitive as a number", [(("time_sensitive",), 1)], "time_sensitive"),
        ("an asker with a space", [(("asked_by",), "glm 5.2")], "asked_by"),
        ("eleven refs", [(("refs",), [f"ref-{i}" for i in range(11)])], "refs"),
        ("a ref of 129 characters", [(("refs",), ["x" * 129])], "refs"),
        ("a state outside the two", [(("state",), "done")], "state"),
        ("closed filled while open", [(("closed",), RECORD_CLOSED)], "closed"),
        ("closed empty while closed", [(("state",), "closed")], "closed"),
        ("John's answer with no letter", closed(letter=None), "closed"),
        ("a drop with a letter", closed(how="drop"), "closed"),
        ("a decision that is no D-n", closed(decision="D-0"), "closed"),
        ("a how outside the three", closed(how="steward"), "closed"),
        ("a closing time in words", closed(at="20:40Z"), "closed"))
    for what, edits, expected in vectors:
        found = question_record_failure(json.dumps(record_with(edits)).encode(), "ingest-3", "conductor-ingest-steward")
        ok(found == expected, f"docs: question_record_failure gives {expected} for {what} (got {found})")
    good = json.dumps(RECORD_GOOD).encode()
    others = (("a file of 16 KiB and one byte", b" " * (RECORD_MAX_BYTES + 1), "ingest-3", "conductor-ingest-steward", "file"),
              ("a file of 16 KiB that is no JSON", b" " * RECORD_MAX_BYTES, "ingest-3", "conductor-ingest-steward", "json"),
              ("a file that is not UTF-8", b"\xff" + good, "ingest-3", "conductor-ingest-steward", "file"),
              ("a JSON array", b"[]", "ingest-3", "conductor-ingest-steward", "json"),
              ("half a record", good[:40], "ingest-3", "conductor-ingest-steward", "json"),
              ("a record under another question's file name", good, "ingest-4", "conductor-ingest-steward", "q"),
              ("a record in another steward's directory", good, "ingest-3", "conductor-nix-steward", "steward"))
    for what, raw, q_id, steward, expected in others:
        found = question_record_failure(raw, q_id, steward)
        ok(found == expected, f"docs: question_record_failure gives {expected} for {what} (got {found})")
    ok(RECORD_FAILURES == ("file", "json", "keys") + RECORD_KEYS and RECORD_MAX_BYTES == 16 * 1024,
       "docs: the names a failure can have are the contracts' fixed list, file, json, keys and the seventeen keys in the table's order, and the cap is 16 KiB")
```

Call it from `section_docs`, after Task 2's fixture check.

- [ ] **Step 2: Run DOCS and see it fail**

Expected: `exit 1` and a traceback that ends `NameError: name 'question_record_failure' is not defined`.

- [ ] **Step 3: Implement `question_record_failure(raw, q_id, steward)`, with `RECORD_MAX_BYTES`, `RECORD_FAILURES` and `RECORD_LINE_RE`**

Under a comment that says it is the self-test's own reading of the agent inbox contracts' C8.11, that the gateway's validation is the check on what a steward writes, and that no command of the helper calls it. The bounds are Global Constraints' "The record's bounds". What the contract's words leave to this reading, each pinned by a vector above:

- **Order.** `file` (more than `RECORD_MAX_BYTES` bytes, or not UTF-8), then `json` (not JSON, or not one object), then `keys` (the set of keys is not exactly the seventeen), then each key in `RECORD_KEYS`' order; the first that fails is returned. A check of one key against another, the file's name, the directory or the line fails as the key checked.
- **Types are exact.** `v` passes only as `type(v) is int and v == 1`, so `true` and `1.0` fail; a boolean key passes only as `type(v) is bool`.
- **One line**: a str with no character below U+0020, none from U+007F to U+009F, and neither U+2028 nor U+2029, written in the pattern by their escapes.
- **A stamp**: `[0-9]{8}T[0-9]{6}Z` whole, and `datetime.datetime.strptime(v, "%Y%m%dT%H%M%SZ")` takes it.
- **The line** is read as the gateway reads it (`readers/stewards.py:278-294` of the app's repository): `RECORD_LINE_RE = re.compile(r"Q (?P<q>[a-z0-9][a-z0-9-]{0,40}-[1-9][0-9]{0,5})(?P<still> still open 4h)?: (?P<text>.+): (?P<opts>A .+)\?")`, matched whole; the options are `opts` split at `r", (?=[B-D] )"`, each a letter and its words; the letters must run from `A` in order and each must have words. `line` passes when it is one line of at most 120 characters, parses so, and its `q` is the record's `q`.
- **Compared as `ask` is**: both sides with each run of white space made one space and the ends trimmed, `" ".join(text.split())`.
- **`options`** must be as many as the line's options, each with the line's letter in its place.
- **`closed.letter`**: for `how` `john` one of the letters; for `drop` `null`; for `default` one of the letters or `null`.
- A JSON object that repeats a key is read as Python's `json.loads` reads it; the function does not look for repeats.

- [ ] **Step 4: Run DOCS, then WHOLE**

Expected: DOCS prints `checks passed`, 68 above the count before this task (60 vectors, 7 others, 1); WHOLE prints `checks passed`, 103 above the count of Task 1's Step 0 (8, 16, 11 and this task's 68), which is 1840 from a baseline of 1737: no step has run WHOLE since Step 0.

- [ ] **Step 5: Commit**

```bash
git -C "$W" add steward/steward-signals && git -C "$W" commit -S -m "S5: the self-test reads a question record as the agent inbox contracts bound it" -m "$TRAILERS" -- steward/steward-signals
```

### Task 5: S1, the record's call, which holds no question mark

**Files:**
- Modify: `steward/steward-signals` (new `RECORD_CALL_PARAGRAPH`, `RECORD_CALL_LINES`, `RECORD_FAILS_PARAGRAPH`, `record_example`, `test_claude_md_shows_a_record_call_that_holds_no_question_mark`, `test_a_record_written_as_the_text_says_validates_in_a_conductor_directory`; `DOCS_CHECKS`; `section_docs`; nine regressions)
- Modify: `steward/CLAUDE.md` (section 9: a paragraph, a code block and a paragraph, after Task 3's table)
- Modify: `steward/README.md:257` (row 5's number)

**Interfaces:**
- Consumes: `question_record_failure`, `RECORD_GOOD`, `RECORD_CLOSED` (Task 4); `fenced_parts(text)` (the text cut into `(fenced, part)` pairs, a fenced block whole with its fence lines), `question_line_examples(text)` (the example question lines in a text's code blocks), `conductor_dir(d)`, `write`.
- Produces: `record_example(section)`, which returns `(the block's lines, the record)`: the one fenced block of section 9 that holds a here-document, and the object its body gives with the mark put back on its `line`, or `([], None)` when there is not exactly one such block, and `(lines, None)` when its body is no JSON object with a str `line`. The failure prefixes `docs: section 9 of CLAUDE.md puts the record's lines last`, `docs: the example call of section 9 makes questions/`, `docs: the example's record is the one this helper checks`, `docs: the example's record validates`.

- [ ] **Step 1: Read the scanner as it runs, and record what was read**

```bash
C=/Users/johnw/.local/share/agent-deck/conductor
git -C "$C" log -1 --format=%h -- director/monitor_sessions.py
grep -n 'def is_tool_call_bullet\|def visible_prompt_or_question\|if is_tool_call_bullet(lines\[index\])\|lines, indents = lines\[index:\], indents\[index:\]\|for line in reversed(lines\[-15:\])' "$C/director/monitor_sessions.py"
```

Expected at 8f14fb9: five lines, `:1438`, `:1529`, `:1633`, `:1635`, `:1655`. Read `visible_prompt_or_question` from `:1529` to `:1797` and confirm three things, which Task 7 records with the commit read: (1) it cuts the pane's rows at Claude's last message bullet and reads only the rows from that bullet on, in its role reading and its legacy reading alike; (2) when that bullet is a tool call's, `is_tool_call_bullet`, it returns nothing; (3) the line it pages is the last of the final 15 rows that holds a question mark. So the rows of a Bash call are read only while the call is the pane's last bullet, and then nothing is paged. If one of the three is no longer there, go on, since the call holds no question mark whatever the scanner reads, and say in the task's result which of them changed, for the coordinator.

- [ ] **Step 2: Pin the call**

After Task 4's test:

````python
# How the record is written (contracts C8.11; the coordinator's ruling 13 of phase 2D): its lines come last in the closing call, so that a record that
# fails keeps STATUS, the state file and the metrics from nothing; a here-document goes through jq into the temporary file, which is renamed only when jq
# took it; a call that writes several records ends with the status of the last, so jq's error for an earlier one is a failure's sign too; and the call's
# text holds no question mark, since the mark that ends the line is left off and jq puts it back, so that no row of the call can
# be a question line for John's scanner, whatever rows it reads. The two paragraphs and the call's two command lines are pinned whole.
RECORD_CALL_PARAGRAPH = ("The record's lines come last in the closing call, after its STATUS, steward-state.json and metrics lines, so that a record that "
                         "fails keeps none of those from being written. The call's text holds no question mark: leave the mark off the end of `line` in "
                         "what you write, and the call's `jq` puts it back, `[63] | implode` being the mark. Use no double quote and no backslash in any "
                         "text of the record. For example:")
RECORD_CALL_LINES = ("mkdir -p <dir>/questions",
                     "jq -c '.line += ([63] | implode)' > <dir>/questions/.ingest-3.json.tmp <<'EOF' && mv <dir>/questions/.ingest-3.json.tmp "
                     "<dir>/questions/ingest-3.json")
RECORD_FAILS_PARAGRAPH = ("When that call fails, or its `jq` prints an error for one record while a later one goes through, that record did not parse, "
                          "and the one before it, if any, still stands: write it again, corrected, in one more Bash call before your final text. At the "
                          "close the record is written again with `\"state\": \"closed\"` and, for John's answer A recorded as D-2, `\"closed\": "
                          "{\"at\": \"20261102T204000Z\", \"how\": \"john\", \"letter\": \"A\", \"decision\": \"D-2\"}`.")


def record_example(section):
    """The record that the example call of SECTION, section 9 of a CLAUDE.md, writes, as (the block's lines, the record): the one fenced block that holds a
    here-document, and the object its body gives with the mark put back on its line, as the call's jq does; ([], None) when there is not exactly one such
    block, and (the lines, None) when its body is no JSON object with a text for its line."""
    blocks = [part.splitlines() for fenced, part in fenced_parts(section) if fenced and "<<'EOF'" in part]
    if len(blocks) != 1:
        return [], None
    try:
        record = json.loads("\n".join(blocks[0][3:-2]))
    except ValueError:
        return blocks[0], None
    if type(record) is not dict or type(record.get("line")) is not str:
        return blocks[0], None
    return blocks[0], dict(record, line=record["line"] + "?")


def test_claude_md_shows_a_record_call_that_holds_no_question_mark(d):
    nine = claude_section(claude_md(), 9)
    lines = nine.splitlines()
    ok([line for line in lines if line.startswith("The record's lines come last")] == [RECORD_CALL_PARAGRAPH]
       and [line for line in lines if line.startswith("When that call fails")] == [RECORD_FAILS_PARAGRAPH],
       "docs: section 9 of CLAUDE.md puts the record's lines last in the closing call, keeps the question mark out of the call's text, and says what to do "
       "when the call fails, as pinned")
    block, record = record_example(nine)
    ok(tuple(block[:3]) == ("```sh", *RECORD_CALL_LINES) and block[-2:] == ["EOF", "```"] and not any("?" in line for line in block),
       "docs: the example call of section 9 makes questions/, writes the record through jq to the temporary file, renames it only when jq took it, "
       "and holds no question mark on any line")
    ok(record is not None and record == RECORD_GOOD and record["line"] in question_line_examples(nine),
       "docs: the example's record is the one this helper checks, and its line, with the mark that jq puts back, is the section's own example line")
    still = RECORD_GOOD["line"].replace("Q ingest-3:", "Q ingest-3 still open 4h:")
    raws = [json.dumps(each).encode() for each in (record, dict(record or {}, state="closed", closed=RECORD_CLOSED), dict(record or {}, line=still))]
    found = [question_record_failure(raw, "ingest-3", "conductor-ingest-steward") for raw in raws]
    ok(found == [None, None, None] and json.dumps(RECORD_CLOSED) in RECORD_FAILS_PARAGRAPH,
       "docs: the example's record validates under the contracts' C8.11 as written, as closed by the text's own closed object, and with its 4-hour "
       f"line (got {found})")


def test_a_record_written_as_the_text_says_validates_in_a_conductor_directory(d):
    _, record = record_example(claude_section(claude_md(), 9))
    where = conductor_dir(d)  # ingest-steward, with no questions/ yet: a steward that takes the text in the middle of a topic
    questions = os.path.join(where, "questions")
    os.makedirs(questions, exist_ok=True)  # the call's mkdir -p
    temporary = write(questions, ".ingest-3.json.tmp", json.dumps(record, separators=(",", ":")) + "\n")  # what jq -c writes
    os.replace(temporary, os.path.join(questions, "ingest-3.json"))  # the call's mv
    names = os.listdir(questions)
    with open(os.path.join(questions, "ingest-3.json"), "rb") as f:
        raw = f.read()
    ok(names == ["ingest-3.json"] and question_record_failure(raw, names[0][:-len(".json")], "conductor-" + os.path.basename(where)) is None,
       "docs: the example's record, written to its temporary name and renamed in a conductor directory, leaves one file, whose name gives its q and whose "
       "directory gives its steward, and it validates")
````

Add the first test to `DOCS_CHECKS` and a call of the second to `section_docs`, after Task 4's. Regressions:

```python
        ("a question mark in the record's call", "B positron-ai\",\n \"ask\"", "B positron-ai?\",\n \"ask\"",
         "docs: the example call of section 9 makes questions/"),
        ("the record written in place", " > <dir>/questions/.ingest-3.json.tmp <<'EOF' && mv <dir>/questions/.ingest-3.json.tmp <dir>/questions/ingest-3.json",
         " > <dir>/questions/ingest-3.json <<'EOF'", "docs: the example call of section 9 makes questions/"),
        ("the record renamed whether or not jq took it", "<<'EOF' && mv", "<<'EOF'; mv", "docs: the example call of section 9 makes questions/"),
        ("the questions directory taken as given", "mkdir -p <dir>/questions\n", "", "docs: the example call of section 9 makes questions/"),
        ("the record's lines put before STATUS", "come last in the closing call, after its STATUS, steward-state.json and metrics lines,",
         "come first in the closing call,", "docs: section 9 of CLAUDE.md puts the record's lines last"),
        ("the mark written into the call", "leave the mark off the end of `line` in what you write, and the call's `jq` puts it back", "write `line` with its mark",
         "docs: section 9 of CLAUDE.md puts the record's lines last"),
        ("no way back from a call that failed", "write it again, corrected, in one more Bash call before your final text", "leave it",
         "docs: section 9 of CLAUDE.md puts the record's lines last"),
        ("an example record that C8.11 refuses", "\"recommended\": \"A\",", "\"recommended\": \"C\",", "docs: the example's record is the one this helper checks"),
        ("a closed example without its decision", ", \"decision\": \"D-2\"}`.", "}`.", "docs: section 9 of CLAUDE.md puts the record's lines last"),
```

- [ ] **Step 3: Run DOCS and see it fail**

Expected: `exit 1`, `... FAILED: docs: section 9 of CLAUDE.md puts the record's lines last in the closing call, ...`.

- [ ] **Step 4: Write the call into the text**

Section 9, after Task 3's table and its blank line and before `**What John types**`: `RECORD_CALL_PARAGRAPH` as a paragraph, a blank line, this block exactly, a blank line, `RECORD_FAILS_PARAGRAPH` as a paragraph, and a blank line.

````text
```sh
mkdir -p <dir>/questions
jq -c '.line += ([63] | implode)' > <dir>/questions/.ingest-3.json.tmp <<'EOF' && mv <dir>/questions/.ingest-3.json.tmp <dir>/questions/ingest-3.json
{"v": 1, "q": "ingest-3", "steward": "conductor-ingest-steward", "channel": "ingest",
 "opened": "20261102T181000Z",
 "line": "Q ingest-3: HF org for glm-5.3-fp8: A positron-internal, B positron-ai",
 "ask": "HF org for glm-5.3-fp8",
 "options": [{"letter": "A", "text": "positron-internal", "consequence": "the upload stays private to the org"},
             {"letter": "B", "text": "positron-ai", "consequence": "the upload is public at once"}],
 "recommended": "A",
 "default": {"letter": null, "kind": "hold", "at": "20261103T020000Z"},
 "blocks": ["glm53-fp8"], "protected": true, "time_sensitive": false,
 "asked_by": "glm-5.2", "refs": ["ingest_20261102T180200.120554Z_from-glm-5.2_0aa3b9d8"],
 "state": "open", "closed": null}
EOF
```
````

- [ ] **Step 5: Run DOCS, set row 5's number, run again**

Expected: the row-5 failure naming 70; then `checks passed`, 14 above the count before this task (four checks, nine regressions, the fixture's one).

- [ ] **Step 6: Run the text's own call by hand, whole and broken, in a temporary directory**

```bash
R=$(mktemp -d) && mkdir "$R/ingest-steward" && python3 -I - "$W/steward/CLAUDE.md" "$R/ingest-steward" > "$R/call.sh" <<'PY'
import re, sys
text = open(sys.argv[1], encoding="utf-8").read()
block = next(b for b in re.findall(r"^```sh\n(.*?)^```$", text, re.M | re.S) if "<<'EOF'" in b)
sys.stdout.write(block.replace("<dir>", sys.argv[2]))
PY
grep -c '?' "$R/call.sh"
for sh in /bin/sh zsh; do rm -rf "$R/ingest-steward/questions"; $sh "$R/call.sh"; echo "$sh: $?"; ls -A "$R/ingest-steward/questions"; done
jq -r .line "$R/ingest-steward/questions/ingest-3.json"
python3 -I -c 'import importlib.machinery, importlib.util, sys
sys.dont_write_bytecode = True
loader = importlib.machinery.SourceFileLoader("steward_signals_under_test", sys.argv[1])
module = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
loader.exec_module(module)
print(module.question_record_failure(open(sys.argv[2], "rb").read(), "ingest-3", "conductor-ingest-steward"))' "$W/steward/steward-signals" "$R/ingest-steward/questions/ingest-3.json"
shasum -a 256 "$R/ingest-steward/questions/ingest-3.json"
sed 's/"recommended": "A",/"recommended": "A"/' "$R/call.sh" > "$R/broken.sh"; /bin/sh "$R/broken.sh"; echo "broken: $?"
ls -A "$R/ingest-steward/questions"; shasum -a 256 "$R/ingest-steward/questions/ingest-3.json"; rm -rf "$R"
```

Expected, in order: `0` (and `grep`'s status 1, which is no failure); `/bin/sh: 0` and `ingest-3.json` alone; `zsh: 0` and `ingest-3.json` alone; the line `Q ingest-3: HF org for glm-5.3-fp8: A positron-internal, B positron-ai?`; `None`; a checksum; `jq`'s parse error on stderr and `broken: 5` (any status but 0 passes); then `.ingest-3.json.tmp` and `ingest-3.json`, and the same checksum as before: the record that stood still stands.

- [ ] **Step 7: Commit**

```bash
git -C "$W" add steward/steward-signals steward/CLAUDE.md steward/README.md && git -C "$W" commit -S -m "S1: the record's call, which holds no question mark and renames only what jq took" -m "$TRAILERS" -- steward/steward-signals steward/CLAUDE.md steward/README.md
```

### Task 6: Version 2 of the text, and what John reads of it: the README and the conductors spec

**Files:**
- Modify: `steward/steward-signals` (`TEXT_VERSION_LINE` `:6410` and its comment; new `README_RECORD_SENTENCE`, `README_ROW_11_RECORD`, `README_ROW_17_RECORD`, `test_steward_readme_tells_john_of_the_records`; `DOCS_CHECKS`; one CLAUDE.md regression and five README regressions)
- Modify: `steward/CLAUDE.md:2`
- Modify: `steward/README.md:18`, `:178`, `:263`, `:269`, `:418`
- Modify: `docs/superpowers/specs/2026-10-31-agent-mail-conductors-design.md:290`, `:443` (and a row after `:290`)

**Interfaces:**
- Consumes: Tasks 1 to 5; `read`, `REPO`, `sentences`, `fenced_parts`.
- Produces: `TEXT_VERSION_LINE = "Text version: 2"`; the key `text_version` 2 that a steward merges at its next fresh context with an open topic (section 13, unchanged); the failure prefixes `docs: steward/README.md lists questions/`, `docs: steward/README.md section 5 says what version 2`, `docs: rows 11 and 17 of the runbook check the question's record`, `docs: the clean-up after day zero moves questions/`.

- [ ] **Step 1: Pin version 2 and the README's lines**

`TEXT_VERSION_LINE` becomes `"Text version: 2"`, and its comment gains: `Version 2 is the text with S1, the question records, and S4, the paused key (contracts C8.5 and C8.11).` After `test_steward_readme_matches_the_steward`:

```python
# What steward/README.md tells John of version 2 of the text (the agent inbox's phase 2D): the records among the steward's files, one sentence in section 5,
# the record in rows 11 and 17 of the runbook, where his test steward shows that the call that writes it pages nothing, and questions/ in the clean-up
# after day zero, so that day zero's records do not lie under the real topic.
README_RECORD_SENTENCE = ("From version 2 of its text a steward also keeps a record of each question it opens, `questions/<q-id>.json` in its directory, "
                          "from which the agent inbox takes each option's consequence, the steward's recommendation, what the question blocks and whether "
                          "it is time-sensitive, and `pause` writes `paused` into its steward-state.json, which the agent inbox shows as Paused until "
                          "`resume` removes it.")
README_ROW_11_RECORD = ("From version 2 of the steward's text, `jq -r '.line, .state' ~/.local/share/agent-deck/conductor/ingest-steward/questions/ingest-1.json` "
                        "prints the line as paged and `open`, `ls -A` of that directory shows no `.ingest-1.json.tmp`, and Discord still shows the one page: "
                        "the call that wrote the record pages nothing. |")
README_ROW_17_RECORD = ("From version 2, `jq -c '.state, .closed' ~/.local/share/agent-deck/conductor/ingest-steward/questions/ingest-1.json` prints "
                        "`\"closed\"` and `{\"at\":\"<UTC>\",\"how\":\"john\",\"letter\":\"A\",\"decision\":\"D-<n>\"}`. |")


def test_steward_readme_tells_john_of_the_records(d):
    r = read(os.path.join(REPO, "steward", "README.md"))
    files = [s for s in sentences(r) if s.startswith("A steward keeps its own files in")]
    ok(len(files) == 1 and "steward-state.json, `log/`, `metrics/` and `questions/`, beside its POLICY.md" in files[0],
       "docs: steward/README.md lists questions/ among the steward's files")
    ok(r.count(README_RECORD_SENTENCE) == 1, "docs: steward/README.md section 5 says what version 2 of the text adds for the agent inbox, the records and paused, once")
    rows = [line for line in r.splitlines() if line.startswith(("| 11. ", "| 17. "))]
    ok(len(rows) == 2 and rows[0].endswith(" " + README_ROW_11_RECORD) and rows[1].endswith(" " + README_ROW_17_RECORD),
       "docs: rows 11 and 17 of the runbook check the question's record, open with the line as paged and one page, then closed by John's answer")
    moved = [part for fenced, part in fenced_parts(r) if fenced and 'mkdir "$A" && mv -n' in part]
    ok(len(moved) == 1 and '"$D/metrics" "$D/questions" ' in moved[0], "docs: the clean-up after day zero moves questions/ into the dated directory with the other files")
```

Add it to `DOCS_CHECKS`, last. To the CLAUDE.md regressions:

```python
        ("the text's version left at 1", f"# Topic steward\n{TEXT_VERSION_LINE}\n", "# Topic steward\nText version: 1\n",
         "docs: CLAUDE.md gives its text version directly under its title"),
```

To the README regressions:

```python
        ("questions/ left out of the steward's files", "`log/`, `metrics/` and `questions/`, beside", "`log/` and `metrics/`, beside", 1,
         "docs: steward/README.md lists questions/"),
        ("version 2 left out of section 5", " " + README_RECORD_SENTENCE, "", 1, "docs: steward/README.md section 5 says what version 2"),
        ("row 11 no longer checking the record", " " + README_ROW_11_RECORD, " |", 1, "docs: rows 11 and 17 of the runbook check the question's record"),
        ("row 17 no longer checking the closed record", " " + README_ROW_17_RECORD, " |", 1, "docs: rows 11 and 17 of the runbook check the question's record"),
        ("day zero's records left under the real topic", '"$D/metrics" "$D/questions" ', '"$D/metrics" ', 1, "docs: the clean-up after day zero moves questions/"),
```

- [ ] **Step 2: Run DOCS and see it fail**

Expected: `exit 1`, `... FAILED: docs: CLAUDE.md gives its text version directly under its title, alone on its line, once`.

- [ ] **Step 3: Move the version, and write the README's five edits**

- `steward/CLAUDE.md:2`: `Text version: 1` becomes `Text version: 2`.
- `steward/README.md:18`: ``steward-state.json, `log/` and `metrics/`, beside its POLICY.md`` becomes ``steward-state.json, `log/`, `metrics/` and `questions/`, beside its POLICY.md``.
- `:178` (section 5): after the sentence that ends `until then the app shows them with "Answer in the pane or on Discord".`, a space and `README_RECORD_SENTENCE`.
- `:263` (row 11): its last cell ends `Later turns end with the same line and page nothing more. |`; the ` |` becomes a space and `README_ROW_11_RECORD`.
- `:269` (row 17): its last cell ends `deletes the file, and does nothing more. |`; the ` |` becomes a space and `README_ROW_17_RECORD`.
- `:418` (the clean-up after day zero): `"$D/log" "$D/metrics" "$D"/LEDGER-final-*` becomes `"$D/log" "$D/metrics" "$D/questions" "$D"/LEDGER-final-*`. The sentence under the block already says that `mv` reports a file day zero never made and moves the rest.

- [ ] **Step 4: Amend the conductors spec, three edits, each dated**

In `docs/superpowers/specs/2026-10-31-agent-mail-conductors-design.md`, which no check reads:
- `:290`, the `steward-state.json` row of the steward's files: `default deadlines; not agent-deck's` becomes ``default deadlines, and from the text's version 2 `paused`, the stamp of John's `pause` (amended 2026-11-13; agent inbox contracts C8.5); not agent-deck's``.
- A row after it: ``| `questions/<q-id>.json` | one record for each question the steward opens, which the agent inbox reads: seventeen keys, written whole to a temporary file and renamed in the closing call (added 2026-11-13 with the text's version 2; agent inbox contracts C8.11) | steward |``.
- `:443`, the `Pause, resume` row: `stops nudging and offering, keeps filing |` becomes ``stops nudging and offering, keeps filing; from the text's version 2 it writes `paused` into steward-state.json, which `resume` removes (amended 2026-11-13) |``.

- [ ] **Step 5: Run DOCS, then WHOLE**

Expected: DOCS prints `checks passed`, 10 above the count before this task (four checks, six regressions), which is 705 from a baseline of 578; WHOLE prints `checks passed`, 1864 from a baseline of 1737. Row 5's number stays 70: the version line's length did not change.

- [ ] **Step 6: Commit**

```bash
git -C "$W" add steward/steward-signals steward/CLAUDE.md steward/README.md docs/superpowers/specs/2026-10-31-agent-mail-conductors-design.md && git -C "$W" commit -S -m "The steward text's version 2: S1 and S4, the README's lines and the conductors spec's amendments" -m "$TRAILERS" -- steward/steward-signals steward/CLAUDE.md steward/README.md docs/superpowers/specs/2026-10-31-agent-mail-conductors-design.md
```

### Task 7: The record for John, and the branch's last checks

**Files:**
- Modify: `docs/superpowers/handoff-stewards.md` (one bullet, the last of the section `## After the close: the stewards went live (2026-11-05)`, after the bullet `**S2 and S3 for the agent inbox (2026-11-07, John's answer 3).**` and whatever bullets `main` has added since)

**Interfaces:**
- Consumes: the six commits of Tasks 1 to 6, the counts their pass steps printed, and Task 5's reading of the scanner.
- Produces: the bullet; the branch, handed to the coordinator and through the coordinator to John.

- [ ] **Step 1: Check the branch against its limits**

```bash
BASE=$(git -C "$W" merge-base main HEAD) && echo "$BASE"
git -C "$W" diff --stat "$BASE" HEAD -- agent-mail
for r in "$BASE" HEAD; do git -C "$W" show "${r}:steward/steward-signals" | awk '/^# ---- self-test ----$/{skip=1} /^# ---- main ----$/{skip=0} !skip' | shasum -a 256; done
git -C "$W" diff --name-only "$BASE" HEAD
git -C "$W" diff "$BASE" HEAD -- steward docs | python3 -I -c 'import sys
bad = {0x9, 0xA0, 0xFEFF} | set(range(0x200B, 0x2010)) | set(range(0x2028, 0x202F)) | set(range(0x2060, 0x206A))
lines = sys.stdin.buffer.read().decode("utf-8").split("\n")
print([n for n, line in enumerate(lines, 1) if line.startswith("+") and any(ord(c) in bad for c in line)])'
git -C "$W" show HEAD:steward/CLAUDE.md | python3 -I -c 'import sys; t = sys.stdin.buffer.read().decode("utf-8"); print(len(t.encode()), t.splitlines()[1])'
```

The limits are measured from `$BASE`, the commit the branch started from, and not from the tip of `main`, which moves several times a day and would add its own files to the names. The object path is written `"${r}:steward/steward-signals"`, with braces: hera's shell is zsh, where `"$r:s..."` is a substitution modifier and leaves the revision alone.

Expected: `$BASE` is the commit Task 1's Step 0 printed; the `diff --stat` prints nothing (the program is unchanged); the two checksums are equal (the helper outside its self-test is unchanged); the names are `docs/superpowers/specs/2026-10-31-agent-mail-conductors-design.md`, `steward/CLAUDE.md`, `steward/README.md` and `steward/steward-signals`; the check of the added lines prints `[]` (no tab and no invisible character in an added line; a number there is a line of the diff to mend); the last prints `71877 Text version: 2` when the text is the constants' word for word, and otherwise the size that row 5 gives in KB.

- [ ] **Step 2: Write the bullet**

One bullet, `**S1, S4 and S5 for the agent inbox (2026-11-13, phase 2D).**`, in the form of the S2 and S3 bullet above it, with no question mark in it. It says, in this order:

1. **What it is.** Version 2 of the steward's text, for the agent inbox's phase 2D (its design's S1, S4 and S5; its contracts' C8.5 and C8.11; the coordinator's rulings of 2026-11-13), one change in six commits on `work/steward-s1-s4` in `/Users/johnw/Products/agent-inbox-steward-text-2`, from `main` at the commit Task 1's Step 0 printed, with this record as a seventh commit of its own.
2. **What changes for a running steward**, each from its next fresh context after the landing and not before: it merges `text_version` 2; for each question it opens from then on it writes `questions/<q-id>.json` in its closing Bash call, last in the call, through `jq` to a temporary file renamed into place, and writes it again at the 4-hour line, at a stated change and at the close; a question already open then has no record and gets none, by the text's rule that a question with no record when its line changes or it closes gets none; a call in which `jq` refused a record is followed by one more call that writes it again; `pause` merges `paused`, a stamp, into steward-state.json and `resume` removes it; a new topic's reset removes `paused` and every file under `questions/`.
3. **What does not change:** the question line, its cap, the 4-hour re-page, the detail, the grammar, the relays, STATUS, and every command of the helper (the two checksums of Step 1); the program `agent-mail`.
4. **One thing to know of `pause`:** a steward paused before the landing holds the pause only in its conversation, as today; after its next fresh context it is paused only if John types `pause` again.
5. **The size.** CLAUDE.md goes from 66,043 bytes to the size Step 1 printed, about 70 KB in the README's row 5, which names the start's large-file warning as the sign to split the file.
6. **The helper's pins:** the constants and checks by name (`PAUSE_ROW`, `START_RESET_SENTENCE`, `RECORD_PARAGRAPH`, `RECORD_WRITE_PARAGRAPH`, `CLOSING_CALL_SENTENCE`, `RECORD_FILES_ROW`, `RECORD_ROWS`, `RECORD_CALL_PARAGRAPH`, `RECORD_CALL_LINES`, `RECORD_FAILS_PARAGRAPH`, `TEXT_VERSION_LINE`, the README's three), their 33 regressions in CLAUDE.md and 5 in the README, `question_record_failure` with its 67 vectors, the two fixture checks, and the counts before and after for the docs section and the whole self-test, as the pass steps printed them. It says in one sentence that these pin the text and its example, not what a steward writes, which the gateway validates.
7. **The scanner, by reading:** the commit Task 5's Step 1 printed, the three things confirmed there, and that the record's call holds no question mark whatever the scanner reads. Rows 11 and 17 of the README's runbook now check the record on John's test steward: one page for the question, the record open with the line as paged, then closed by his answer.
8. **Landing is John's word, and nothing is landed.** How, when he gives it: in `/Users/johnw/src/sys/agent-mail`, a fast-forward of `main` to the branch if `main` has not moved, and otherwise the seven commits re-created over `main`, signed, keeping `main`'s newer bullets of this file and putting this one last; `git diff --stat <old main> main -- agent-mail` must print nothing, as rollout decision 69 as extended by 85 requires of a steward-and-docs landing; then the push to GitHub and the five fleet checkouts, as that decision's pushes go. The fast-forward of the live checkout is the activation, since each steward's CLAUDE.md is a link into it: from that moment `Text version: 2` shows through every link, and each steward takes the text at its next fresh context (a compaction, a restart, or `agent-deck session command conductor-<name> /clear`, the runbook's row 21), which `jq .text_version` of its steward-state.json then shows as 2. The agent inbox's gateway reads whatever valid record it finds and counts a steward as having read S1 only at 2 in both places (C8.11).
9. **Rolling back:** revert the six commits together, newest first, since version 2 means S1 and S4 both; each steward then merges `text_version` 1 again at its next fresh context, which a `/clear` forces; the records already written stay in each `questions/` and are John's to remove by hand, with `paused` if a steward holds it (`jq 'del(.paused)'` into a temporary file moved over the state file, while no turn runs, as the runbook's block F does). A revert keeps this record, which is a commit of its own.

- [ ] **Step 3: Check the record, and commit**

```bash
git -C "$W" diff -- docs/superpowers/handoff-stewards.md | grep '^+' | grep -c '?'
git -C "$W" diff -- docs/superpowers/handoff-stewards.md | python3 -I -c 'import sys
bad = {0x9, 0xA0, 0xFEFF} | set(range(0x200B, 0x2010)) | set(range(0x2028, 0x202F)) | set(range(0x2060, 0x206A))
lines = sys.stdin.buffer.read().decode("utf-8").split("\n")
print([n for n, line in enumerate(lines, 1) if line.startswith("+") and any(ord(c) in bad for c in line)])'
git -C "$W" add docs/superpowers/handoff-stewards.md && git -C "$W" commit -S -m "Record S1, S4 and S5 for the agent inbox app" -m "$TRAILERS" -- docs/superpowers/handoff-stewards.md
git -C "$W" log --oneline main..HEAD && git -C "$W" status --short
```

Expected: `0` (with `grep`'s status 1, which is no failure); `[]`; seven commits, Task 1's lowest and this one on top; no line of status. Mend the bullet before the commit if the first two are not so.

- [ ] **Step 4: Hand the branch over**

Return, as the structured result: the branch and its seven commit ids, the counts, the size, what Task 5's Step 1 found, and that landing, pushing and any steward's `/clear` are John's. Leave the worktree in place.

---

## Decisions this plan makes where the documents leave a choice

1. **The mark is kept out of the call by `jq`.** The record's `line` is written without its question mark and `jq -c '.line += ([63] | implode)'` puts it back; the same `jq` is the gate before the rename. A JSON escape for the mark in the here-document was tried while this plan was written and set aside: the tool call that carries the command is JSON too, and its decoding turned the escape back into the mark before the shell saw it.
2. **The record's lines are the closing call's last**, and a failed call is repaired in one more call before the final text, so that a record can never cost a turn its STATUS. The sign of a failure is the call's status or an error of `jq` for any one record, since a call that writes several records ends with the status of the last: the text gives one record's two command lines, which a steward repeats for each record, and they are left unchained, so that one bad record never keeps a later good one from being written.
3. **A question opened before the steward read version 2 gets no record**, at its 4-hour line or its close either: its `opened` would be a turn the steward no longer holds, and the item made without a record is C8.11's fall back anyway. The rule the steward applies is by its files, not its memory, since it takes the text at a fresh context: a question with no record when its line changes or it closes gets none. That also covers a question opened under version 2 whose first record never parsed and was never written again: it stays without one, which C8.11's fall back covers the same way.
4. **`time_sensitive` is `true` only when the worker that asked or John said so.** C8.11 says "only when the steward states"; this plan has the steward state it only on another's word, never of its own accord, since it breaks through a Focus.
5. **`protected` follows the Questions row's cell**, the one place the steward already decides it.
6. **The reset's command is `find <dir>/questions -type f -delete`**: it takes the dot files, keeps the directory, and has no glob for zsh to refuse when nothing matches.
7. **`mkdir -p` in every record call**, in place of a change to section 3's step 4, which is pinned whole and which a steward in the middle of a topic never runs again.
8. **`paused` stands after `relays_suspended` in the key list and after the default deadlines in the reset**, the two places where no existing regression's text is disturbed.
9. **A reading of C8.11 in the helper, in its self-test alone**, so that the text's example cannot drift into a record the gateway would set aside. No command of the helper writes or checks a steward's records; a helper command that would write them was weighed and left out, as a change to a program every steward runs.
10. **Where C8.11's words leave the reading open** (Task 4's list): exact types, the one-line rule's characters, the gateway's own parse of the line, both sides squeezed before a comparison, `closed.letter` by its `how`, and no search for a repeated key.
11. **The runbook's rows 11 and 17 are extended**, not a new row, so that no row's number moves; the clean-up after day zero moves `questions/` away with the rest.
12. **One commit for each task, and no fold.** The earlier plan folded its commits with a reset; this one may not reset, so the handover says that the six land and revert together. The version line moves in the last of them.
13. **The handover is a bullet of `docs/superpowers/handoff-stewards.md`**, a commit of its own, as S2 and S3's was.
14. **No hand-mutant run of the validator.** The in-file regressions are the text's mutants, as for `TEXT_VERSION_LINE`, and the 67 vectors each name the one field that must fail.
15. **The conductors spec is amended in three dated places**; no check reads it.

## What stays open

1. **Decision 4 is John's to confirm or reverse**: whether a steward may ever call a question of its own time-sensitive, as for a forged file in its name. One row of `RECORD_ROWS` is the place.
2. **No steward has run this text.** The checks pin the text, its example and its two commands. Whether a steward writes valid records turn after turn shows first in the gateway's `steward.record_malformed` lines and at John's next test-steward run of rows 11 and 17.
3. **The scanner was read at one commit**, and it moves often. The call's lack of a question mark does not depend on it; the three things Task 5 confirms do.
4. **A steward paused when the text lands** is paused in its conversation only (the handover's point 4). The text has no way to recover a pause it never wrote down.
5. **A second `pause` replaces the stamp.** C8.5 does not say whether the first should stand.
6. **CLAUDE.md at about 70 KB.** Whether to split it is the README's row 5's question, not this plan's.
7. **WORKER.md gives a worker no word for time-sensitivity**; a worker says so in its QUESTION's body in its own words. A field for it would be a change to the members' conventions.
8. **The documents' line citations into `steward/CLAUDE.md`** (C8.5's `:332`, `:335`, `:390`, `:393`, `:406`, `:477`; the design's `:406`, `:475`) move with this text, by about 35 lines from section 9 on. They are the documents' writer's to refresh after the landing.
9. **A repeated key in a record** is not looked for here; whether the gateway refuses one is its plan's.
10. **A call that writes several records** is neither shown in the text nor run by a step: the text gives one record's two command lines and names the two signs of a failure, the call's status and an error of `jq`. That a bad record before a good one leaves status 0 was run by hand with `/bin/sh` while this plan was checked; whether a steward notices `jq`'s error in a long call's output shows only in use, as item 2 says of the records themselves.
11. **What `jq` lets through** (an empty here-document, two values, a missing or `null` `line`) reaches the record's name; the text does not guard against it, and the gateway's validation is what sets such a file aside.

## What this plan needs from the other plans

Nothing to be built: it stands on agent-mail's `main` and the contracts alone, and no other plan's code runs in it. What the others take from it:

- **The gateway's plan for D-b (G-19, G-21)** reads the records under "What the gateway's reader of these records may rely on", and its fixture steward (C4.6: `dev-steward`'s `questions/dev-1.json`) should write as the text does: the temporary name `.dev-1.json.tmp` in the same directory, a rename, and the record closed in the write that appends the DECISIONS.md line.
- **The coordinator** makes the worktree before Task 1 (`git worktree add -b work/steward-s1-s4 /Users/johnw/Products/agent-inbox-steward-text-2 main`, run in the agent-mail repository, the one command this plan needs there) and carries the branch to John.
- **If C8.11's table changes** before the build (a key, a bound, the failure names), Tasks 3 and 4 change with it: `RECORD_ROWS`, the bounds of Global Constraints and the vectors are its copy.
