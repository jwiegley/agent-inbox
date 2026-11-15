# Gateway Phase 2D (the transcript watch, held pages, steward records, declared questions) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The gateway closes a Claude menu that was answered in its pane within a minute, shows the scanner's withheld keys as notices, fills a steward question from the steward's own record and counts where the steward's line failed to page, and reads hera's spool of declared questions: a declaration decorates the menu it stands beside, makes an `ask:` poll for prose with options that is answered by the direct route, or makes its session's chat the declared question.

**Architecture:** Three groups, each on what the gateway already reads. D-a adds one rule to `withdrawal.py` (rule 7, a paced `question` read of an open card's session) and one page kind to `readers/scanstate.py` (`held`, cleared by `recovery_holds`). D-b adds a strict validator and reader, `readers/questionrecords.py`, whose valid record `shape/steward.py` takes six things from, and a counter, `stewardlines.py`, that only `agent-inbox report` shows. D-c adds a spool reader and validator (`readers/declarations.py`), one mixin of the engine (`declared.py`: binding, waiting, the verdict, how a declared question leaves), pure shaping (`shape/declared.py`: the `ask:` item and the overlay that decorates a card or a chat at every write of the engine's), and one executor (`executors/declared.py`) that types the chosen label through `executors.conductor.send` under a check made inside the session's lock. Every malformed input falls back to what the gateway does today, and nothing a record or a declaration says is logged.

**Tech Stack:** Python 3.14, aiohttp, SQLite (the gateway's store, two new tables), pytest (`filterwarnings = error`), the standard library alone for everything new; `tools/inbox-declare` (Python 3.9, standard library) loaded by path in the development fleet and the tests.

**Spec:** `/Users/johnw/Products/agent-inbox-docs-2b/docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` ("the contracts", `Cn`: C1.8 with rule 7, C8.9, C8.10, C8.11, C8.12, C4.6's block "The development fleet's holds, records and declarations", and what they touch: C0.4, C0.5, C1.1 to C1.5, C3.1, C3.3, C5.1, C7.8, C8.5, C8.6, C8.7, C10.1, CC-67 to CC-73) and `/Users/johnw/Products/agent-inbox-docs-2b/docs/superpowers/specs/2026-11-07-agent-inbox-design.md` ("the design", `§n`: §4.4, §4.5, §4.8, §7.3, §8.2, §12.3, §12.4 E, §13.12, §16.1, §16.3, §18), both on `work/docs-2b`. The coordinator's rulings bind both: `/Users/johnw/Products/agent-inbox-design/notes/scope-2/rulings-2d.md` (1 to 15), with `rulings.md`, `rulings-2b.md` and `rulings-2c.md` beside it. This plan builds the gateway's units of ruling 1: G-15, the held pages, C8.9's markers and the stale docstring (D-a); G-19 and G-21 (D-b); G-20 (D-c). The build worktree holds the two documents merged, at `docs/superpowers/specs/`.

**Branch and worktree:** `work/phase-2d` in `/Users/johnw/Products/agent-inbox-2d`, which the coordinator makes from the integration of `work/gateway-4`, `work/app-3`, `work/tools-declare` and `work/docs-2b`. Every command starts with `cd /Users/johnw/Products/agent-inbox-2d/gateway`, and every path below is relative to that `gateway/` unless it begins `tools/`, `docs/` or `/`. The gateway's venv is `gateway/.venv` there, a link the coordinator makes; nothing is installed. This plan was written against `work/gateway-4` while its last fixes were landing in `notify/`, `api/ha.py`, `devfleet/` and the READMEs, so it names functions and files and gives no line number: "as it stands" means as the build worktree holds it, and an implementer who finds a named function moved or renamed follows the code and says so in his result.

## Global Constraints

- **Nothing touches hera's live state.** No `launchctl`; nothing under `~/.local/share/agent-inbox`; no write to the live conductor (`~/.local/share/agent-deck/conductor`: `git log`, `git show` and reads only) or to the live agent-mail tree; nothing under `~/.local/state/agent-inbox` (the production spool: no test and no step reads, lists or writes it; every test's spool is under its `tmp_path`. The engine never names a spool itself: it takes its sources' (`Sources.spool`, Task 7a); a `FakeSources` has none unless a test gives it one, and every `LiveSources` that a test makes, over a production configuration too, is given one under its `tmp_path`: `helpers.fixture_sources` and `tests/test_engine_register.py`'s `live` are the two there are); no tmux server but a test's own or the fixture fleet's, with `TMUX` emptied; no real agent-deck session sent to and no real mail sent, by any test or any step; no device and no keychain. The development gateway (`--env dev`, state under `~/.local/share/agent-inbox-dev`, port 7444) runs only in Task 12, the coordinator's.
- **Not in this plan** (ruling 2): the director's R3, R4 and R9, the scanner's collection of remote spools, G-16, G-17, G-18, the launchd agent, anything in nix-config, and the app. Nothing here imports from, runs or writes `/Users/johnw/Products/agent-inbox-steward-text-2` or the agent-mail repository: Task 3 reads one file there and copies data out of it by hand.
- **Commits** are signed and name their paths, from the worktree's root: `git add <paths> && git commit -S -m "<subject>" -m "$TRAILERS" -- <paths>`, with `TRAILERS` the two lines `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc`, so that every message ends with them. No push, rebase, reset, stash or amend. Nothing is pushed, landed or activated: that is John's word.
- **Models and reports.** Every agent that builds or reviews this plan runs on the model the coordinator names. Implementers write no report file: their structured result is the report.
- **Every line John reads that the gateway composes is a vocabulary row** of `agent_inbox/vocab.py`, pinned to the contracts by `tests/test_vocab.py`, in the commit that first uses it. This plan adds two: C1.5's fourth `cleared` text, `Hold ended {time}` (Task 1), and C8.11's terminal line, `Steward lines: {lines} from {stewards} stewards · missed {missed} · paged twice {paged_twice} · undecided {undecided}` (Task 5). Every other line of phase 2D is a row that stands: `Answered in the pane`, `Resolved in the session`, `Superseded`, `Session ended`, `Answered (text)`, `Not sent`, `Uncertain: check the session`, `That question changed or was answered locally. No input sent.`, and C11.1's `already_answered` lines. No line is written inline in another module.
- **TDD.** Each task writes its failing test first, sees it fail, implements, sees it pass, then commits. Task 12 is a run, not code, and says what stands in the test's place.
- **Tests:** `cd /Users/johnw/Products/agent-inbox-2d/gateway && .venv/bin/python -m pytest -W error <files> -q`. Fixture-fleet tests are marked `hera` and run as `env -u TMUX .venv/bin/python -m pytest -W error -m hera <files> -q`; the end-to-end ones of Tasks 2, 4 and 11 skip while `AGENT_INBOX_DIALOG_COMMIT` is unset and run as `AGENT_INBOX_DIALOG_COMMIT=<id> env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_e2e_2d.py -q`, `<id>` a commit of the director's line that carries R1 and R2 (`gateway/README.md`, "Set up and test"). Every task's pass step ends with the whole suite but the fixture fleet's, `.venv/bin/python -m pytest -W error -q -m 'not hera'`. An existing test whose expectation this plan changes is amended in the task that changes it, and the task names it. Every CLI call in a test passes `--state-dir` under its `tmp_path`.
- **No wall-clock bound a loaded hera can break.** Time in a test is the `FakeClock`'s (`ctx.clock.t`) and the snapshot's `now` (`sources.now`), which are two clocks: `make_ctx`'s stands at `CTX_NOW` until a test moves it, and a `FakeSources` gives each snapshot its own `now`. A test whose code under test reads both moves both, by the one helper its file gives for it (`at` in Task 2, `tick_at` from Task 7a on). The engine's rules judge a tick's times by `snap.now`; the context's clock is read only where a step says so. No test sleeps to let time pass. There is no pytest-asyncio: a test is a plain function that drives its coroutine with `helpers.run`, and a positive wait in a `hera` test is `await ticked(d.ctx, done, timeout_s=60)` inside that coroutine (`tests/test_e2e_dialog.py`'s `ticked`, imported: it reads the catalog and ticks the engine until `done()`); `helpers.until`, which only polls and must be awaited, waits only on what another process does. A record's or a file's age is set with `os.utime`, never waited for.
- **The log in a test.** `log_event` writes at INFO on the logger `agent_inbox`, which a test does not see by default: every test that reads the log begins `caplog.set_level(logging.INFO, logger="agent_inbox")` and reads its events as the suite does, `[json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]` (each new test file names that `events(caplog)`). A negative assertion on the log (no ask, no label) is made only beside a positive one that found the event.
- **The fixture fleet's rules.** Development-only code has no path in production: `dev-fleet declare` and `dev-fleet set ... hold=` are refused, exit 1 with the reason on stderr, by a production configuration (`fleet._development`), and the launcher's `dev-scan` stays refused for a `--data` inside the live conductor (C8.7). The fleet's tmux server is its own, under the state directory's `tmux/`. `tools/inbox-declare` is loaded by its path in the checkout and only by `devfleet/` and the tests; no production module loads it.
- **No invisible characters** in any file: no U+00A0, no zero-width or bidi characters, no tabs in Python sources. A test names such a character only as an escape (`\t`, `\u2028`).
- **Positive evidence only** (C1.8). An item leaves, a declaration is accepted, and a held page clears only on a read that proves it. A store not read, a host whose listing failed, a `held` transcript read, a launcher that failed, a `recovery_holds` out of its form and a `session output` that failed each prove nothing: the item stays, the record waits, and the read is made again.
- **Strict, and failing back** (ruling 8). A steward's record and a declaration are validated field by field; one bad field sets the whole of it aside. A record set aside leaves today's item; a declaration set aside is dropped and changes nothing. The field named in a log is one of a fixed list, never a name read from the file.
- **Nothing a record or a declaration says is logged**, in any log or in the audit: no ask, no line, no label, no consequence, no tmux session name, no value of any field and no name of a key the file chose. The events are `steward.record_malformed` (steward, q-id, field), `declare.accepted` (id, the session's agent-deck id, verdict, and one keyword `True` for each of `options`, `recommended`, `blocking`, `deadline`, `default`, `protected`, `risky`, `time_sensitive` that the record states), `declare.dropped` (id, reason, and for `malformed` the field), `declare.capped` (id, session id) and `declare.spool_unreadable` (nothing else). Their keywords, which the tests read, are `steward`, `q` and `field`; `id`, `session` and `verdict`; `id`, `reason` and `field`; `id` and `session`. Each value is one that `logrule` writes as it stands: an id of C0.5, a code, or `True`.
- **The numbers**, exact (ruling 12). Transcript watch: one read of an item in 60 s, at most 4 reads started in a tick. Steward records: 17 keys, 16 KiB (16,384 bytes), 64 files of `questions/`, a line of at most 120 characters, an `ask`, an option's `text` and a `consequence` of at most 300, 20 slugs of at most 64, 10 refs of at most 128. Decision-89 signal: a line is counted when its file's stamp is at most 120 s old at the first read; missed after 600 s; at most 8 dedupe keys kept. Declarations: 13 keys, 8 KiB (8,192 bytes), 64 files read a tick in name order, an `ask` of at most 500, a label of at most 80, a consequence of at most 200, a tmux session name of at most 128, a deadline at most 7 days after `at`; a record more than 60 s ahead of the gateway's clock or more than 600 s behind it is `expired`; at most 4 records of one session wait; one `question` read of a session in 10 s; a `declarations` row pruned 30 days after its verdict.
- **The readings of a steward's record are the steward helper's own** (rulings 8 and 15): nothing is trimmed from `line`, `ask` or an option's `text`; `ask` and an option's `text` are compared with the line's words once each run of white space is one space; an option's `text` is one line of at most 300; a key given twice is refused; types are exact, so neither `true` nor `1.0` is the integer 1.
- **A declaration's labels** (ruling 14) are compared with their ends trimmed and each run of white space as one space; a label of white space alone is malformed; the ask and every label must pass `sanitize.sanitize` unchanged.
- **The cap** (ruling 11, as written): while an open item of a session has `time_sensitive.how` `declared`, a later declaration of that session is taken with `{"value": false, "how": null}`, a superseding one included. It is judged in one function, `declared.capped`, the one place to reverse.
- **Protection and risk only rise.** A record's `protected` and a declaration's `protected` or `risky` set a floor; neither lowers what the row, the card or the vocabulary gives.

## Review Focus

1. **A menu answered in its pane while another answer is on its way** (John taps the card as he answers in the terminal; Discord answers in the same minute): the card leaves as `Answered in the pane` only while its router row still reads `pending` or `publishing` after the read, a held answer is dropped with `Not sent: already answered in the pane`, an answer `sending` is never touched, and a row that Discord or a device settled is rule 1's with its own winner. Tests `test_a_row_that_left_pending_after_the_read_is_never_credited_to_the_pane` and `test_a_hold_on_the_card_is_dropped_with_the_panes_line` in Task 2.
2. **A steward's record with one thing wrong** (a model wrote it: a space after the ask, `time_sensitive` as `"yes"`, a key twice, a file cut short by a crash, last topic's file left behind): the question's item is exactly the one made without the record, nothing of the bad record shows, and the log names the field once for that stamp of the file and no value. Tests `test_every_vector_of_the_stewards_helper_reads_the_same` and `test_a_malformed_record_is_logged_once_for_each_stamp_and_names_no_value` in Task 3, `test_a_record_set_aside_leaves_the_item_made_without_it` in Task 4.
3. **A declaration the session did not then ask** (it rephrased the question, asked something else first, declared the same ask twice, or was a different session's process writing into the spool): no item, no decoration, nothing typed; the record is dropped `not_asked` or `unbound`, and of two that one response would accept, only the later stands. Tests `test_a_paraphrased_ask_is_dropped_not_asked`, `test_two_records_that_one_response_accepts_leave_the_later`, `test_a_record_of_no_listed_session_or_of_two_is_dropped_unbound` and, for a record that names one session while only another says the ask, `test_an_ask_said_by_another_session_accepts_nothing`, all in Task 7a.
4. **John answers a declared poll after the session moved on, or while its transcript only grew** (he answered in the pane a moment before; a hook appended a record and `content_version` moved under the same response): the label is typed only when a fresh `question` read shows the response still standing; a moved version with the same `request_id` and `message_id` withdraws nothing and types the label; a session that moved on gets nothing, and the receipt says the question changed. Tests `test_a_moved_version_under_the_same_response_withdraws_nothing` in Task 9, and `test_the_label_is_not_typed_once_the_session_moved_on` and `test_a_moved_version_under_the_same_response_still_types_the_label` in Task 10.
5. **A restart, a spool file that will not go away, and a pass that cannot be read** (the gateway stops with records waiting; a judged file cannot be removed; `recovery_holds` arrives as a list): a waiting record is still its file and counts its 600 s from the same `at`; a judged id is passed over however often its file returns; a held page stands through a pass whose `recovery_holds` is out of its form. Tests `test_a_judged_id_is_passed_over_though_its_file_stays_or_returns` in Task 6, `test_a_restart_judges_a_waiting_record_by_the_same_at` in Task 7a, `test_a_recovery_holds_out_of_form_clears_no_held_page` in Task 1.

## What this plan needs from the other plans, and what the app's plan may rely on

- **The integration, first.** The build worktree must hold `work/gateway-4` (phase 2A, the dashboard, the notifier, their fix waves), `work/tools-declare` (`tools/inbox-declare` with `build_record(argv, tmux_session, now)` and `write_record(record, spool)`, `tools/tests/declare_fakes.py`, `docs/fleet-question-instructions.md`) and `work/docs-2b` (C1.5 with four `cleared` texts, C1.8 with rule 7, C8.9 to C8.12, C4.6's block). Of `work/gateway-4` it leans on two files by name: `gateway/tests/test_e2e_ha.py`, the notifier's last task, for Task 11's test of a declared chat's notification, and `tools/tests/declare_fakes.py` of `work/tools-declare`, whose way of loading the tool `helpers.declare` follows. Task 1's Step 1 checks each by one command and stops for the coordinator if one is missing.
- **Two things that are the coordinator's, before the build.** (a) Ruling 13's first check, that `agent-deck session output --json` carries a `timestamp` for a Claude, a Codex and a Pi session: it is Task 1's Step 0, a read of hera's own agent-deck that no implementer makes; the coordinator made it on 2026-11-13 by reading one waiting session of each tool in hera's listing: `timestamp` is present for the Claude, the Codex and the Pi session (and `content_version` for Claude and Codex, not for Pi), so C8.12's reading stands and Step 0 is done. (b) One sentence in C4.6's "A hold." on `work/docs-2b`: `` `dev-fleet set <title> hold=<reason>` makes the fixture session's next passes carry the hold, and `hold=none` ends it. `` Ruling 9 gives contract amendments to that branch and its one writer, so no task here edits a contract; Task 1's Step 1 checks that the sentence is there.
- **The steward text's plan** (`2026-11-13-steward-records.md`, built in `/Users/johnw/Products/agent-inbox-steward-text-2` at `128f79b`): Task 3 reads `steward/steward-signals` there for its vectors and needs nothing else of it. The gateway reads whatever valid record it finds, whether or not that text has landed.
- **The director**: nothing changes. The transcript reads are the launcher's `transcript` with `{"op": "question"}` (C8.7) as the approved copy answers it today.
- **The app's plan** (`2026-11-13-app-phase-2d.md`) may rely on exactly this, and this plan relies on nothing of the app:
  - **a declared item** is C8.12's table "Prose with options: the `ask:` item" and its example: `id` `ask:<uuid>`, `kind` `poll`, `source` and `shape` `declared`, options keyed by letter with `description` and `recommended`, `escapes.reply`, `more` and `drop` `null`, `blocking.how` `declared` or `null`, `time_sensitive.how` `declared` or `null`, `deadline` and `default` `{"text", "by_text": null}`, `native` all `null` until a page joins it, `asker.session_id` the session whose chat pins it (C1.1 to C1.3, C5.1); its answer is `POST /v1/items/{id}/answer` with a letter and `condition` `null` (C3.3), its receipts C8.12's five rows, and its reasons `answered`, `answered_text`, `resolved_in_session`, `session_ended`, `superseded` and `refused` (C1.5);
  - **a decorated `qna:` card** is the card as before with C8.12's "Beside a native menu" bullets applied: `shape` `declared`, `time_sensitive`, `deadline`, `default`, one option's `recommended`, a raised `risk`; its `id`, `source`, `ask`, `options`' keys and labels, `escapes`, `blocking` and `display_digest` unchanged;
  - **a declared chat** is its `chat:` item with `shape` `declared`, `blocking.how` `declared` or `null`, `time_sensitive`, `deadline` and a raised `risk` while the declaration stands, and `derived` again after (C8.12);
  - **a held page** is C8.10's "The item": a `page:` item of kind `notice` whose `native.kind` is `held`, never blocking, never time-sensitive, cleared with `Hold ended {time}`;
  - **a steward question with a record** is its `stq:` item with C8.11's table applied: options' `description`, `blocking.how` `steward-record`, `time_sensitive.how` `steward-record`;
  - **a card closed by rule 7** is `resolved_elsewhere` with the reason `answered_in_pane`, text `Answered in the pane`, and the 409's winner `{"by": "pane", ..., "choice": null}` (C1.8).

## Conventions

- **The test clock and fixtures** are the earlier plans': `make_ctx` stands at `CTX_NOW`, 1794090010.0, 2026-11-07T22:20:10Z; `T0 = 1794090010.0`; `ARES = "0a1b2c3d-1794000000"`, a session of `tests/fixtures/catalog_list.json` whose row there holds the `tmux_session` `agentdeck_ares-pipeline_0a1b2c3d` (the fixture's other session of hera's own, `TRON = "9b8a7c6d-1794005000"`, is in the group `Positron` with the `tmux_session` `agentdeck_tron-kernels_9b8a7c6d`); `ROW = router_row()`, the card `qna:2b3b5c56de32` at `local/ares-pipeline`; `FakeSources` (`tests/fakes.py`), which this plan extends and never redefines.
- **The contracts' examples are read, never copied**: `helpers.contract_blocks` gives a section's fenced `json` blocks alone, so `contract_blocks("8.11")[0]` is the record `nix-4`, `contract_blocks("8.12")[0]` the declaration `3f2b8c1d-...`, and `contract_blocks("8.12")[1]` the `ask:` item's example (C8.12's command line is a block with no language and is not counted; the count that includes it is `tools/tests/declare_fakes.c812_blocks`'s, which the gateway's tests do not load). `tests/test_vocab.py`'s `contract_table(section)` gives every table row of a section less its first two lines, so a section with two tables is sliced to the one meant.
- **The example's arguments** are written out where a test needs them, since `tools/tests` is not on the gateway tests' path: `ARGV = ["--ask", "Push the ingest fix to origin/main now?", "--option", "A|Push now|CI starts", "--option", "B|Hold|nothing changes", "--recommended", "A", "--blocking", "--deadline", "2h", "--default", "B", "--protected"]`, the list C8.12's sentence gives.
- **Test helpers.** Each new test file opens with a block headed `# Test helpers`, which this plan gives: every helper a test below calls is defined there, in `tests/helpers.py`, or in the earlier test file the block imports it from (the suite's test modules import one another as `from tests.test_x import ...`). `T0` differs between files (`tests/test_steward_shape.py` and `tests/test_stewards.py` stand at 1794090000.0): a new file uses `CTX_NOW`, or says which `T0` it imports.
- **A declaration for a test** is made by the tool's own code, loaded as `tools/tests/declare_fakes.py` loads it: `helpers.declare(spool, argv, *, tmux_session=..., now=...) -> dict` (Task 6 adds it) loads `tools/inbox-declare` by `SourceFileLoader` from `Path(__file__).resolve().parents[2] / "tools" / "inbox-declare"`, calls `build_record(argv, tmux_session, now)` and `write_record(record, spool)`, and returns the record. A malformed one is written by the test as bytes.
- **`helpers.record_file(steward_dir, record, *, age_s=0, now=CTX_NOW) -> Path`** (Task 3 adds it) writes `questions/<q>.json` as `json.dumps(record)` and sets its mtime to `now - age_s` with `os.utime`.
- **One tick** in a test is `run(engine.tick())` over a `FakeSources` the test set; nothing else moves the engine.
- **hera's file systems fold case** (APFS, as the build host's temporary directory is): `NIX-4.json` and `nix-4.json` are one file there. A test that writes an upper-case name beside lower-case ones gives it an id that no other file of the test has.

## File map

- Modify `agent_inbox/vocab.py` (two rows), `agent_inbox/readers/scanstate.py` (the docstring, `held_keys`, `recovery_holds`), `agent_inbox/shape/pages.py` (a held notice), `agent_inbox/withdrawal.py` (rule 6's fourth clearing, rule 7, rule 8's two new kinds, the call of the declared evidence), `agent_inbox/engine.py` (the calls, in the tick's order), `agent_inbox/sources.py` and `tests/fakes.py` (four reads more: `rows_again` in Task 2; `output`, `identity` and `spool` in Task 7a), `agent_inbox/readers/transcripts.py` (`identity_for`, the launcher's `identity` as a read), `launcher.py` (`dev-scan`'s `held`).
- Create `agent_inbox/readers/questionrecords.py` (C8.11's record: validate, parse), and modify `agent_inbox/readers/stewards.py` (read `questions/`, `StewardFiles.records`, `read_s1`) and `agent_inbox/shape/steward.py` (the fill).
- Create `agent_inbox/stewardlines.py` (the decision-89 signal: observe, report), and modify `agent_inbox/store.py` (two tables, two migrations), `agent_inbox/health.py` (`measurements`; in Task 8 `_held_pages` and `_held_first_in`, the reconciliation's reading of the pages an item holds) and `agent_inbox/cli.py` (the report's line; `dev-fleet declare`; `dev-fleet set`'s `hold=`).
- Create `agent_inbox/readers/declarations.py` (C8.12's record: validate, parse, the spool), `agent_inbox/shape/declared.py` (word for word, the `ask:` item, the overlay), `agent_inbox/declared.py` (the engine's mixin and the store's rows), `agent_inbox/executors/declared.py` (the answer), and modify `agent_inbox/executors/conductor.py` (`send`'s `before`; `_identity` by `readers.transcripts.identity_for`), `agent_inbox/api/writes.py` (the executor, the switches, the winner), `agent_inbox/notify/policy.py` (`arrive_again`).
- Modify `agent_inbox/devfleet/fleet.py`, `fixture_steward.py`, `fake_cli.py` and `talkback.py` as Tasks 1, 4 and 11 say; `gateway/README.md`.
- Tests: `tests/test_held_pages.py`, `test_transcript_watch.py`, `test_question_records.py` with `tests/data/steward_record_vectors.json`, `test_steward_record_shape.py`, `test_steward_lines.py`, `test_declarations_read.py`, `test_declared_accept.py`, `test_declared_chat.py`, `test_declared_cap.py`, `test_declared_cards.py`, `test_declared_leave.py`, `test_declared_answer.py`, `test_e2e_2d.py`; amended: `test_vocab.py`, `test_scanstate.py`, `test_launcher.py`, `test_copycaps.py`, `test_health.py`, `test_store.py`, `test_stewards.py`, `test_devfleet.py`, `test_talkback.py`, `test_fleet_reads.py`, `test_said.py`, `test_engine_register.py`, and `helpers.py` and `fakes.py`.

---

## The coordinator's rulings after the builder's check (2026-11-13; they bind every task)

1. **Step 0 is done** (above), and C4.6's sentence on `dev-fleet set <title> hold=<reason>` is in the contracts on `work/docs-2b`, so Task 1's Step 1 finds it.
2. **Which `ask:` items a message of John's closes** (C8.12 as amended with this plan): those in the state `open`, and those `held` under a hold still pending, whose hold the close drops with `Not sent: already answered on {device name}`. An `ask:` item that is `uncertain`, `refused` or marked read is left for the session's own evidence. The app's plan and its fake follow the same sentence.
3. **The race between John's message and a tap on the same poll** is closed on hera's side, in Task 10: under the session's lock and before anything is typed, the answer's executor applies the tick's own test for John's words (his newest sent message in the session's chat against the declaration's acceptance); where he has written since, nothing is typed and the answer ends as C8.12's dropped hold does. Task 9's tick drops a pending hold in the same transaction as the close. A test for each.
4. **Accepted as the plan decides:** Decision 18 (an `uncertain` `ask:` item's declaration ends, the item leaves by Mark read alone and counts for the cap while it is in the stream); Decision 19 (one false `missed` is possible after a restart); Decision 21 (a valid record fills by letter where its line lags the page's).
5. **The helpers and test bodies were written from reading and never run.** Where one does not meet the code as it stands, the implementer follows the code, keeps the assertion's meaning and exact values, and names each such place in the report; that is no finding against the task. The counts of the steward helper's vectors are re-counted at the steward branch's commit 128f79b.
6. **Ruling 13's second check stays open** (what a `question` read reports while a Pi or Codex questionnaire is open): `declared.reading` is the one place to change, and it is listed for John.

### Task 1: Held pages, `Hold ended`, the five markers pinned, and the scanner reader's docstring (D-a)

**Files:**
- Modify: `agent_inbox/vocab.py` (`REASONS["cleared"]`), `agent_inbox/readers/scanstate.py`, `agent_inbox/shape/pages.py`, `agent_inbox/withdrawal.py` (`_notices_clear`, `_held_open`, `_as_served`, the module docstring's rule 6), `launcher.py` (`SCAN_KINDS`, `run_dev_scan`, its docstring), `agent_inbox/devfleet/fleet.py` (`set_words`, `questions`, a new `holds`), `agent_inbox/cli.py` (`dev-fleet set`'s help), `gateway/README.md` (one sentence in the development runbook's `dev-fleet set` paragraph). No contract is edited: C4.6's sentence on `hold=` is the coordinator's, on `work/docs-2b`, and Step 1 checks it.
- Test: `tests/test_held_pages.py` (new), `tests/test_vocab.py`, `tests/test_scanstate.py`, `tests/test_launcher.py`, `tests/test_copycaps.py`, `tests/test_health.py`, `tests/test_devfleet.py`, `tests/helpers.py` (`contract_section`)

**Interfaces:**
- Consumes: `scanstate.dedupe_key(identity, item)`, `_objects`, `_text`, `_page`; `withdrawal._page_kind`, `location_clean`; `shape.pages.shape_page`; `copycaps.KEYS`; `helpers.contract_blocks`, `contract_table` (as `tests/test_vocab.py` has it).
- Produces:
  - `REASONS["cleared"] == ("Progress resumed {time}", "Running again {time}", "STATUS fresh again {time}", "Hold ended {time}")`; a held page clears with `variant=3`.
  - `scanstate.HOLD_TAIL = "; answer or recover it in the session."`
  - `PassResult.holds: frozenset[str] | None`, a new last field, default `frozenset()`: the dedupe keys of the held pages whose holds the pass's `recovery_holds` carries; `None` for a `recovery_holds` out of its form.
  - `Page.kind` may be `held`; a held page's `detail` is the entry's `detail`.
  - `fleet.holds(cfg: Config) -> list[dict]` and `dev-fleet set <title> hold=<reason>` / `hold=none`.

- [x] **Step 0 (done by the coordinator, 2026-11-13: `true` for a Claude, a Codex and a Pi session): What `session output --json` gives for each harness (ruling 13; the coordinator's, before any implementer is dispatched; no implementer runs it).** A read of hera's own agent-deck that types nothing and shows nothing of a session's text: for one listed session of each tool, a Claude, a Codex and a Pi one of `agent-deck list --json`,

```bash
agent-deck session output --json <id> | jq 'has("timestamp")'
```

Expected: `true` three times. On a `false`, or where hera lists no session of a tool, stop for a ruling: acceptance needs `out.timestamp` for every harness (C8.12, step 5), and without it a declaration of that harness can only expire. The coordinator records the three results, the date and `agent-deck --version` (v1.16.38 when this plan was written) in the dispatch of Task 7a.

- [ ] **Step 1: Check the integration** (no test; stop for the coordinator when a line prints 0 or a file is missing).

```bash
cd /Users/johnw/Products/agent-inbox-2d && grep -c 'Hold ended {time}' docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md \
  && grep -c '^### 8.12 Declared questions' docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md \
  && grep -c 'hold=<reason>' docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md \
  && grep -c '^def build_record' tools/inbox-declare && grep -c 'no_then_chat' gateway/agent_inbox/copycaps.py \
  && grep -c 'ha_arrivals' gateway/agent_inbox/store.py && test -f gateway/tests/test_e2e_ha.py \
  && test -f tools/tests/declare_fakes.py && test -x gateway/.venv/bin/python && echo ready
```

Expected: six counts of 1 or more, then `ready`. The third count is C4.6's sentence on `dev-fleet set <title> hold=<reason>`, which the coordinator adds on `work/docs-2b` before the build (ruling 9): a 0 there stops this task until it has been merged in.

- [ ] **Step 2: Write the failing tests**

`tests/test_vocab.py`: `test_reasons_are_c1_5` keeps its assertions (C1.5 still has 21 rows); it fails now because the contract's `cleared` row has four texts. `tests/test_copycaps.py` gains the pin of C8.9's markers:

```python
def test_every_surface_reports_c8_9s_five_markers_and_no_other():
    c89 = contract_section("8.9")  # helpers: the text of the contracts' section, by its number (add it beside contract_blocks)
    named = re.findall(r"^- `([a-z0-9_]+)`: ", c89, flags=re.M)
    assert named == ["r1", "r2", "r6", "r8", "no_then_chat"]
    assert list(NONE.as_json()) == named                                    # the record and the health snapshot (C10.1)
    assert list(json.loads(contract_blocks("10.1")[0])["router_copy"]["capabilities"]) == named
    assert f'{{"r1", "r2", "r6", "r8", "no_then_chat"}}' in Path(launcher.__file__).read_text()  # the launcher's own word
```

`tests/test_held_pages.py`:

```python
# Test helpers
from tests.test_engine_withdraw import ARES, RAW, SESSIONS, T0, TZ     # the fixture pass and sessions; T0 is 1794090010.0

SINCE = "2026-11-07T14:10:00"
REASON = "composer holds a draft"
DETAIL = REASON + "; answer or recover it in the session."
HOLD = {"where": "local/ares-pipeline", "key": "Continue", "detail": DETAIL, "since": SINCE}
HOLDS = {"local/ares-pipeline|Continue": {"reason": REASON, "since": SINCE}}

def held_pass(held_keys=(HOLD,), recovery_holds=HOLDS, **over):
    """The fixture pass with nothing paged but `held_keys`: its one steward alert, its stall and its errors emptied too."""
    raw = {**RAW, "questions": [], "stalled_sessions": [], "steward_alerts": [], "errors": [],
           "held_keys": list(held_keys), **over}
    if recovery_holds is not None:
        raw["recovery_holds"] = recovery_holds
    return raw

def stamp(n, s=0):
    """The scanner's naive local time at minute 20 + n, second s: every such pass begins after the fixture's (14:12:08)."""
    return "2026-11-07T14:%02d:%02d" % (20 + n, s)

def tick_pass(engine, raw):
    """One tick over `raw` as a new pass, the engine's k-th, 5 s after the one before."""
    k = engine.passes = getattr(engine, "passes", 0) + 1
    engine.sources = FakeSources(now=T0 + 5 * k, sessions=SESSIONS, hosts={"hera": HostState(True, 0.0, T0)},
                                 state=StateView(k, parse_pass(raw, TZ), {}, {}), state_changed=True)
    run(engine.tick())

def ticked(tmp_path, *passes):
    """A context and an engine that has taken each of `passes`, one tick each."""
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, FakeSources(now=T0))
    for raw in passes:
        tick_pass(engine, raw)
    return ctx, engine

def page_ids(ctx):
    """The ids of the stored `page:` items whose `native.kind` is `held`, oldest first: no other page counts here."""
    rows = ctx.db.execute("SELECT id FROM items WHERE id >= 'page:' AND id < 'page;' "
                          "AND json_extract(data, '$.native.kind') = 'held' ORDER BY seq")
    return [row["id"] for row in rows]

def only_page(ctx):
    (item_id,) = page_ids(ctx)
    return item_id

def test_a_held_key_is_a_page_keyed_as_the_scanner_keys_it():
    p = parse_pass(held_pass(), TZ)
    identity = RAW["session_ids"]["local/ares-pipeline"]
    key = dedupe_key(identity, {"where": "local/ares-pipeline", "kind": "held", "detail": DETAIL, "since": SINCE})
    assert [(page.kind, page.key, page.detail, page.item_id) for page in p.pages] == [("held", key, DETAIL, "page:" + key[:32])]
    assert p.holds == frozenset({key})

def test_held_pages_stand_between_the_steward_alerts_and_the_errors():
    raw = held_pass(steward_alerts=[{"where": "steward", "kind": "steward", "detail": "x"}],
                    errors=[{"where": "local/ares-pipeline/attach", "error": "y"}])
    assert [page.kind for page in parse_pass(raw, TZ).pages] == ["steward", "held", "error"]

@pytest.mark.parametrize("bad", ["x", [1], [{"where": "local/a", "detail": DETAIL}], [{**HOLD, "since": 5}],
                                 [{**HOLD, "detail": None}], [{**HOLD, "where": 7}]])
def test_a_held_keys_out_of_form_makes_the_pass_unreadable(bad):
    with pytest.raises(ValueError):
        parse_pass(held_pass(held_keys=bad), TZ)

def test_a_pass_with_no_held_keys_and_no_recovery_holds_reads_as_none_of_either():
    p = parse_pass({key: value for key, value in RAW.items() if key not in ("held_keys", "recovery_holds")}, TZ)
    assert p.holds == frozenset() and all(page.kind != "held" for page in p.pages)

@pytest.mark.parametrize("bad", [[], "x", {"local/a|Continue": "x"}, {"local/a|Continue": {"reason": REASON}},
                                 {"local/a|Continue": {"reason": 1, "since": SINCE}}])
def test_a_recovery_holds_out_of_form_reads_the_rest_and_knows_no_hold(bad):
    p = parse_pass(held_pass(recovery_holds=bad), TZ)
    assert p.holds is None and [page.kind for page in p.pages] == ["held"]

def test_a_settling_hold_and_one_not_paged_are_holds_all_the_same():
    quiet = {"local/ares-pipeline|Continue": {"reason": REASON, "since": SINCE, "settling": True}}
    p = parse_pass(held_pass(held_keys=(), recovery_holds=quiet), TZ)
    assert p.pages == () and len(p.holds) == 1

def test_the_item_is_a_notice_that_blocks_nothing(tmp_path):
    ctx, engine = ticked(tmp_path, held_pass())            # one tick over a FakeSources whose state is the pass, changed
    item = get_item(ctx.db, only_page(ctx))
    assert (item["kind"], item["source"], item["native"]["kind"], item["native"]["location"]) == ("notice", "page", "held", "local/ares-pipeline")
    assert item["ask"] == DETAIL and item["asker"]["session_id"] == ARES and item["native"]["dedupe_key"] == parse_pass(held_pass(), TZ).pages[0].key
    assert item["blocking"] == {"value": False, "how": None, "blocks": None} and item["time_sensitive"] == {"value": False, "how": None}
    assert item["escapes"]["chat"]["enabled"] is True and level_of(item) is None    # its session's chat; it never notifies (C7.8)
    assert asks(item) is False                 # it holds no session's place, and makes none Needs you or Stale (C3.8)

def test_the_same_hold_through_ten_passes_is_one_item_and_a_later_hold_another(tmp_path):
    ctx, engine = ticked(tmp_path, *[held_pass(timestamp=stamp(n), completed_at=stamp(n, 30)) for n in range(10)])
    assert len(page_ids(ctx)) == 1
    later = {**HOLD, "since": "2026-11-07T15:00:00"}
    tick_pass(engine, held_pass(held_keys=(later,), recovery_holds={"local/ares-pipeline|Continue": {"reason": REASON, "since": later["since"]}},
                                timestamp=stamp(11), completed_at=stamp(11, 30)))
    assert len(page_ids(ctx)) == 2

def test_it_stands_while_its_hold_does_and_clears_with_hold_ended(tmp_path):
    ctx, engine = ticked(tmp_path, held_pass())
    item_id = only_page(ctx)
    tick_pass(engine, held_pass(held_keys=(), timestamp=stamp(1), completed_at=stamp(1, 30)))   # carried, not paged
    assert get_item(ctx.db, item_id)["state"] == "open"
    tick_pass(engine, held_pass(held_keys=(), recovery_holds={}, timestamp=stamp(2), completed_at=stamp(2, 30)))
    item = get_item(ctx.db, item_id)
    assert (item["state"], item["reason"]["code"]) == ("cleared", "cleared") and re.fullmatch(r"Hold ended [0-2][0-9]:[0-5][0-9]", item["reason"]["text"])

def test_a_recovery_holds_out_of_form_clears_no_held_page(tmp_path):
    ctx, engine = ticked(tmp_path, held_pass())
    tick_pass(engine, held_pass(held_keys=(), recovery_holds=[], timestamp=stamp(1), completed_at=stamp(1, 30)))
    assert get_item(ctx.db, only_page(ctx))["state"] == "open"

def test_a_pass_that_did_not_read_the_location_cleanly_clears_nothing(tmp_path):
    ctx, engine = ticked(tmp_path, held_pass())
    item_id = only_page(ctx)                               # taken once: each pass below adds an error's page of its own
    for n, errors in enumerate(([{"where": "local/ares-pipeline/direct-capture", "error": "x"}],
                                [{"where": "local_scan", "error": "x"}]), start=1):
        tick_pass(engine, held_pass(held_keys=(), recovery_holds={}, errors=errors, timestamp=stamp(n), completed_at=stamp(n, 30)))
        assert get_item(ctx.db, item_id)["state"] == "open"

def test_a_changed_reason_ends_the_hold_of_the_old_page(tmp_path):
    ctx, engine = ticked(tmp_path, held_pass())
    old = only_page(ctx)
    other = {"local/ares-pipeline|Continue": {"reason": "a menu is open", "since": SINCE}}
    tick_pass(engine, held_pass(held_keys=(), recovery_holds=other, timestamp=stamp(1), completed_at=stamp(1, 30)))
    assert get_item(ctx.db, old)["state"] == "cleared"

def test_a_marked_read_held_page_returns_only_while_its_hold_stands(tmp_path):
    # Rule 8's `_held_open`. A notice schedules no return (`lifecycle.mark_read`), so one is forced, as
    # tests/test_engine_withdraw.py's `marked` forces one: True while the latest pass's holds carry the page's key,
    # False once they do not, None, the return left waiting, while `recovery_holds` is out of its form.
    for case, holds, state in (("stands", HOLDS, "open"), ("ended", {}, "marked_read"), ("unreadable", [], "marked_read")):
        ctx, engine = ticked(tmp_path / case, held_pass())
        item = get_item(ctx.db, only_page(ctx))
        read, _ = mark_read(item, T0 + 6, TZ, noise=False)
        put_item(ctx.db, read, T0 + 6, ctx.tag_key); set_return_at(ctx.db, item["id"], T0 + 7)
        tick_pass(engine, held_pass(held_keys=(), recovery_holds=holds, timestamp=stamp(1), completed_at=stamp(1, 30)))
        assert get_item(ctx.db, item["id"])["state"] == state, case
        assert due_returns(ctx.db, T0 + 99) == ([item["id"]] if case == "unreadable" else []), case
```

`tests/test_health.py` gains, on its own `check`, `receipt` and `page_item`:

```python
def test_a_held_receipt_reconciles_with_its_page(tmp_path):
    ctx = make_ctx(tmp_path); h = Health(ctx); check(h, T0)
    key = "a" * 64
    page = page_item(ctx, key, T0 + 10)
    put_item(ctx.db, {**page, "native": {**page["native"], "kind": "held"}}, T0 + 10, ctx.tag_key)
    check(h, T0 + 60, state=StateView(1, PASS, {key: receipt(key, kind="held")}, {}), state_changed=True)
    day = h.snapshot(T0 + 60)["reconciliation"]
    assert (day["discord_pages"], day["app_items"], day["missing"], day["app_only"]) == (1, 1, 0, 0)   # by its key, as any page's (C8.10)
```

`tests/test_scanstate.py` gains nothing but the amended docstring's claim, pinned as `assert "os.replace" in scanstate.__doc__ or "renames" in scanstate.__doc__`. `tests/test_launcher.py`, on the file's own pair for repeated runs, `code_and_data` and `launcher` (`launch` makes its directories anew and returns no exit code):

```python
MONITORED = {"local/dev-limited": X_ID}
HELD_ENTRY = {"where": "local/dev-limited", "session": {"id": X_ID}, "text": "", "question": "a draft", "kind": "held"}

def test_dev_scan_writes_a_hold_as_the_scanner_does_and_keeps_its_since(tmp_path):
    code, data = code_and_data(tmp_path, STUBS)             # a `held` entry registers nothing with the copy

    def scan(questions):
        out = launcher(code, data, "dev-scan", {"questions": questions, "sessions": MONITORED})
        assert out.returncode == 0, out.stderr
        return json.loads((data / "state.json").read_text())["last_full_monitor_pass"]

    first, again, last = scan([HELD_ENTRY]), scan([HELD_ENTRY]), scan([])
    assert first["held_keys"] == [{"where": "local/dev-limited", "key": "Continue",
                                   "detail": "a draft; answer or recover it in the session.", "since": first["timestamp"]}]
    assert first["recovery_holds"] == {"local/dev-limited|Continue": {"reason": "a draft", "since": first["timestamp"]}}
    assert again["held_keys"][0]["since"] == first["timestamp"] == again["recovery_holds"]["local/dev-limited|Continue"]["since"]
    assert last["held_keys"] == [] and last["recovery_holds"] == {}
    assert [page.kind for page in parse_pass(first, "America/Los_Angeles").pages] == ["held"]      # as readers.scanstate reads it
```

(`HELD_ENTRY`, since the file already has a `HELD`, the launcher's failed read.)

`tests/test_devfleet.py`: `test_dev_fleet_set_hold_pages_a_held_key_and_none_ends_it` (after `dev-fleet set dev-limited hold=a draft`, `fleet.holds(cfg) == [{"where": "local/dev-limited", "session": <its row>, "text": "", "question": "a draft", "kind": "held"}]` and `fleet.questions(cfg)[-1]["kind"] == "held"`; after `dev-fleet set dev-limited status=waiting hold=a draft key=value`, the hold's `question` is `a draft key=value` and the row's status `waiting`; after `hold=none`, `fleet.holds(cfg) == []`; `hold=x` with `--remote` or `--mail`, and any `hold=` under a production configuration, exit 1 with the reason on stderr and write nothing).

- [ ] **Step 3: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_held_pages.py tests/test_vocab.py::test_reasons_are_c1_5 tests/test_copycaps.py tests/test_launcher.py -q`
Expected: FAIL (`test_reasons_are_c1_5` on the fourth text; `PassResult` has no `holds`; `dev-scan: not a page kind: held`). The markers' test may pass at once: the code carries the five already, and the test is the pin ruling 1 asks for.

- [ ] **Step 4: Implement**

- `vocab.REASONS["cleared"]`: the fourth text, with the comment that names C8.10.
- `readers/scanstate.py`: the module docstring's first paragraph now says that the scanner writes `state.json` whole, by a temporary file and a rename (`write_state`, since KP4), that a read that does not parse still leaves the last good view standing, and that five parts are kept, the pass's `held_keys` and `recovery_holds` among them. `_pass` appends, after the steward alerts and before the errors, one item `{"where", "kind": "held", "detail", "since"}` for each entry of `_objects(raw, "held_keys", required=False)`, each of the three read by `_text` (the entry's `key` is not read). `holds` is made by `_holds(raw.get("recovery_holds"), session_ids) -> frozenset[str] | None`: `frozenset()` for a missing key; `None` for anything but an object whose every value is an object with text `reason` and `since`; else, for each name, `where = name.partition("|")[0]` and the key `dedupe_key(session_ids.get(where, ""), {"where": where, "kind": "held", "detail": reason + HOLD_TAIL, "since": since})`. `Page`'s and `PassResult`'s comments name the new kind and field.
- `shape/pages.py`: a `held` page takes the notice form as a stall does (`form_of`, `_FORMS`), keeps `native.kind` `held`, and offers its session's chat as any notice of a listed session; the docstring's lists of kinds gain it. Where the code as it stands already shapes any non-question kind as a notice, the change is the docstrings and the test.
- `withdrawal.py`: `_as_served` carries `holds` through unchanged. `_notices_clear` gains, beside the error's and the steward's branches: `kind == "held" and new and served.holds is not None and item["native"]["dedupe_key"] not in served.holds and location_clean(served, item["native"]["location"])` gives `variant = 3`. `_held_open` for a `page:` item whose `_page_kind` is `held`: `None` while there is no pass or `p.holds is None`, else `item["native"]["dedupe_key"] in p.holds`. `_page_kind`'s docstring and the module docstring's rule 6 name the hold.
- `launcher.py`: `SCAN_KINDS` gains `held`; `run_dev_scan` starts every pass with `"held_keys": []` and `"recovery_holds": {}` and, for a `held` entry, writes both as C8.7 gives them, the `since` taken from the pass that `STATE` holds when that pass's `recovery_holds` has the slot `<where>|Continue` with the same reason, else this pass's `timestamp`; the module docstring's `dev-scan` paragraph says so.
- `devfleet/fleet.py`: fleet.json gains a top-level `holds`, an object of title to reason, absent for none; `set_words` takes `hold=<reason>` and `hold=none` for a session of hera's, and rejects it for `--remote` and `--mail`. `hold=` is the last assignment of the line: every word after it belongs to the reason, a word of the form `<key>=<value>` among them, and the reason is the text after the `=` and those words, joined by one space (`dev-fleet set dev-limited status=waiting hold=a draft key=value` sets the status and holds for `a draft key=value`); `holds(cfg)` gives one `dev-scan` question of kind `held` for each title of `holds` that hera's rows list unarchived; `questions` ends with `stalls(cfg) + holds(cfg)`. `cli.py`'s `dev-fleet set` help and the README's sentence name it.
- No contract is edited here. C4.6's sentence on `dev-fleet set <title> hold=<reason>` is the coordinator's, on `work/docs-2b` (ruling 9), and Step 1 found it there; this task's code and README sentence say what it says.

- [ ] **Step 5: Run to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_held_pages.py tests/test_vocab.py tests/test_scanstate.py tests/test_copycaps.py tests/test_launcher.py tests/test_pages.py tests/test_engine_withdraw.py tests/test_health.py -q && env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_devfleet.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS, no warning.

- [ ] **Step 6: Commit**

Subject: `gateway: the scanner's held keys are notices that clear when their hold ends`. Paths: the files above.

### Task 2: The transcript watch: a card answered in its pane withdraws itself (G-15, rule 7)

**Files:**
- Modify: `agent_inbox/withdrawal.py` (the module docstring, `Withdrawal.__init__`, `_withdraw`, a new `_transcript_watch`), `agent_inbox/sources.py` (`Sources.rows_again`, `LiveSources.rows_again`), `agent_inbox/shape/cards.py` (a public `pending_calls`), `agent_inbox/api/writes.py` (`_winner`), `tests/fakes.py` (`FakeSources.rows_again`, `rows_now`)
- Test: `tests/test_transcript_watch.py` (new), `tests/test_e2e_2d.py` (new, its helpers and its first test)

**Interfaces:**
- Consumes: `Engine._cards` (`_Card.read_at`), `self.sources.question(identity, tool)`, `withdrawal.OPEN_ROWS`, `Withdrawal._close`, `readers.routerstore.read_rows`, `clock.ts`, `vocab.REASONS["answered_in_pane"][0]`.
- Produces:
  - `withdrawal.WATCH_S = 60.0`, `withdrawal.WATCH_READS = 4`.
  - `async def Withdrawal._transcript_watch(self, snap: Snapshot) -> list[dict]`, called in `_withdraw` after `_notices_clear` and before `_returns`.
  - `async def Sources.rows_again(self, ids: list[str]) -> list[RouterRow] | None`: the rows `ids` name, read now; `None` for a store that could not be read. (Not `router_rows`: `FakeSources` holds an attribute of that name, the snapshot's rows, which would shadow a method.)
  - `shape.cards.pending_calls(result: dict) -> list[dict] | None`: the read's `pending_questions` when its `outcome` is `pending` or `completed` and the list is in the reader's form (each a dict whose `tool_use_id` is text in the reader's form and whose `questions` are dicts, as `join_claude` requires); `None` for anything else.
  - `withdrawal.pane_winner(at: float) -> dict`: `{"by": "pane", "device_id": None, "via": None, "choice": None, "at": ts(at)}`.

- [ ] **Step 1: Write the failing tests** (`tests/test_transcript_watch.py`)

The card is `ROW` joined with `tests/fixtures/transcript_menu.json`. Two clocks stand in these tests, the snapshot's (`sources.now`) and the context's (`ctx.clock`, which `make_ctx` leaves at `CTX_NOW`): `at` moves both.

```python
# Test helpers
from tests.test_engine_withdraw import ARES, ROW, SESSIONS, T0, TRANSCRIPT      # T0 is 1794090010.0, CTX_NOW

CARD = "qna:2b3b5c56de32"
CALL = TRANSCRIPT["pending_questions"][0]
TOOL = CALL["tool_use_id"]
ANSWERED = {**TRANSCRIPT, "outcome": "completed", "pending_questions": []}

def listed(sessions, session_id, substate):
    return {**sessions, session_id: dataclasses.replace(sessions[session_id], substate=substate)}

def watch(tmp_path, *, substate=None, case=None, fleet=False):
    """The card registered by one tick at T0, its join's read made then; `(ctx, engine, sources)`, the sources' calls
    emptied, so that `question_calls` counts the watch's reads alone. `substate` is ARES's in the listing. `fleet` makes
    the context with the fixture fleet, for a test that posts to the API. `case` leaves one thing otherwise:
    `pi`, the row's snapshot names the tool `pi`, so its card has no `tool_use_id`; `held`, `sending`,
    `awaiting_confirmation`, the stored item put in that state, out of the stream, after the tick; `refused_in_its_run`,
    put in `refused` with its stream kept; `host_down`, hera's HostState not reachable from then on; `router_unread`,
    `sources.router_rows = None` from then on."""
    ctx = make_ctx(tmp_path, with_fixture_fleet=fleet)
    row = {**ROW, "snapshot": {**ROW["snapshot"], "tool": "pi"}} if case == "pi" else ROW
    sources = FakeSources(now=T0, router_rows=[RouterRow(**row)], sessions=dict(SESSIONS), question=TRANSCRIPT,
                          hosts={"hera": HostState(True, 0.0, T0)}, stewards={})
    if substate is not None:
        sources.sessions = listed(sources.sessions, ARES, substate)
    engine = Engine(ctx, sources)
    run(engine.tick())
    item = get_item(ctx.db, CARD)
    if case in ("held", "sending", "awaiting_confirmation"):
        put_item(ctx.db, {**item, "state": case, "stream": None}, T0, ctx.tag_key)
    elif case == "refused_in_its_run":
        put_item(ctx.db, {**item, "state": "refused"}, T0, ctx.tag_key)
    elif case == "host_down":
        sources.hosts = {"hera": HostState(False, T0, None)}
    elif case == "router_unread":
        sources.router_rows = None
    sources.calls.clear()
    return ctx, engine, sources

def at(ctx, sources, t, *, substate=None, **over):
    """Both clocks at `t`; each of `over` set on the sources; with `substate`, ARES listed in it."""
    ctx.clock.t = sources.now = t
    for name, value in over.items():
        setattr(sources, name, value)
    if substate is not None:
        sources.sessions = listed(sources.sessions, ARES, substate)

def question_calls(sources):
    """The `question` reads made since the scene returned."""
    return sum(1 for call in sources.calls if call[0] == "question")

SESSIONS_OF = [f"{n:08x}-1794000000" for n in range(1, 7)]

def watch_many(tmp_path, n):
    """`n` Claude menus of `n` sessions, each registered by a tick of its own at T0 + i, so that their join reads are a
    second apart, each call under an id of its own, so that no two cards read as one form. The reads then prove
    nothing, and the join reads are cleared from the calls: they are not the watch's."""
    ctx = make_ctx(tmp_path)
    sessions = {sid: dataclasses.replace(SESSIONS[ARES], id=sid, title=f"s{i}") for i, sid in enumerate(SESSIONS_OF[:n])}
    rows = [RouterRow(**router_row(id=f"{i + 1:012x}", location=f"local/s{i}", created=ROW["created"] + i,
                                   identity={**ROW["identity"], "session": sid})) for i, sid in enumerate(SESSIONS_OF[:n])]
    sources = FakeSources(now=T0, router_rows=[], sessions=sessions, hosts={"hera": HostState(True, 0.0, T0)}, stewards={})
    engine = Engine(ctx, sources)
    for i in range(n):
        call = {**CALL, "tool_use_id": TOOL[:-1] + str(i)}
        at(ctx, sources, T0 + i, router_rows=rows[:i + 1], transcript={**TRANSCRIPT, "pending_questions": [call]})
        run(engine.tick())
    sources.transcript = dict(LAUNCHER_FAILED)
    sources.calls.clear()
    return ctx, engine, sources

def answer_call(ctx, item_id, choice, *, hold_ms=0, device=None, answer_id=None):
    """C3.3's answer posted to the signed API, as tests/test_answer.py's `post_to` posts one, by `device` or a device
    enrolled now: `(status, body)`. The context is one made with the fixture fleet."""
    device = device or enrol(ctx)
    body = {"answer_id": answer_id or str(uuid.uuid4()), "choice": choice, "condition": None,
            "display_digest": get_item(ctx.db, item_id)["display_digest"], "given_at": ts(ctx.clock.now()),
            "hold_ms": hold_ms, "outbox": False, "path": "screen"}

    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", f"/v1/items/{item_id}/answer", body=json.dumps(body).encode(),
                             keyid=device + ".sig", scalar=1, created=int(ctx.clock.now()))
            return r.status, await r.json()
    return run(go())

def answer_receipt(ctx, answer_id):
    return json.loads(ctx.db.execute("SELECT receipt FROM answers WHERE answer_id = ?", (answer_id,)).fetchone()["receipt"])
```

```python
def test_a_read_that_no_longer_shows_the_call_withdraws_the_card(tmp_path):
    ctx, engine, sources = watch(tmp_path)
    at(ctx, sources, T0 + 60, transcript=ANSWERED)
    run(engine.tick())
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["state"], item["stream"]) == ("resolved_elsewhere", None)
    assert item["reason"] == {"code": "answered_in_pane", "text": "Answered in the pane", "at": ts(T0 + 60)}   # no option named (ruling 6)

def test_nothing_is_read_before_60_s_and_then_once_in_60_s(tmp_path):
    ctx, engine, sources = watch(tmp_path)
    for t, reads in ((T0 + 5, 0), (T0 + 55, 0), (T0 + 60, 1), (T0 + 65, 1), (T0 + 115, 1), (T0 + 120, 2)):
        at(ctx, sources, t)
        run(engine.tick())
        assert question_calls(sources) == reads          # counted from the join's own read at T0

def test_the_session_leaving_its_menu_is_the_trigger(tmp_path):
    ctx, engine, sources = watch(tmp_path, substate="interactive-menu")
    at(ctx, sources, T0 + 10, substate="waiting", transcript=ANSWERED)      # the first listing that shows it out of the menu
    run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["reason"]["code"] == "answered_in_pane"
    assert question_calls(sources) == 1

def test_one_trigger_for_each_time_the_session_leaves_its_menu(tmp_path):
    ctx, engine, sources = watch(tmp_path, substate="interactive-menu")
    at(ctx, sources, T0 + 10, substate="waiting"); run(engine.tick())       # the call still pending: read once, nothing proved
    at(ctx, sources, T0 + 15); run(engine.tick())
    assert question_calls(sources) == 1 and get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "open"

def test_at_most_four_reads_start_in_a_tick_the_longest_unread_first(tmp_path):
    ctx, engine, sources = watch_many(tmp_path, 6)      # six Claude menus of six sessions, joined at T0, T0+1, ... T0+5
    at(ctx, sources, T0 + 100); run(engine.tick())
    assert [call[1]["session"] for call in sources.calls if call[0] == "question"] == SESSIONS_OF[:4]
    at(ctx, sources, T0 + 105); run(engine.tick())
    assert [call[1]["session"] for call in sources.calls if call[0] == "question"][4:] == SESSIONS_OF[4:]

@pytest.mark.parametrize("read", [
    {"outcome": "held", "reason": "conversation changed"}, dict(LAUNCHER_FAILED),
    {"outcome": "completed", "pending_questions": "x"}, {"outcome": "completed", "pending_questions": [{"tool_use_id": 7}]},
    {"outcome": "completed"}, {"outcome": "pending", "pending_questions": [{**CALL}]},       # the call itself, still pending
    {"outcome": "other", "pending_questions": []}])
def test_what_proves_nothing_leaves_the_card_and_is_read_again_60_s_on(tmp_path, read):
    ctx, engine, sources = watch(tmp_path)
    at(ctx, sources, T0 + 60, transcript=read); run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "open"
    at(ctx, sources, T0 + 119); run(engine.tick())
    at(ctx, sources, T0 + 120); run(engine.tick())
    assert question_calls(sources) == 2

def test_a_row_that_left_pending_after_the_read_is_never_credited_to_the_pane(tmp_path):
    ctx, engine, sources = watch(tmp_path)
    sources.rows_now = [RouterRow(**{**ROW, "status": "recorded", "reply": "1435990000000000000"})]   # what rows_again() reads
    at(ctx, sources, T0 + 60, transcript=ANSWERED); run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "open"            # this tick's snapshot still said pending
    at(ctx, sources, T0 + 65, router_rows=sources.rows_now); run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["reason"]["text"] == "Answered on Discord"      # rule 1, with its own winner

def test_a_router_store_that_cannot_be_read_again_withdraws_nothing(tmp_path):
    ctx, engine, sources = watch(tmp_path)
    sources.rows_now = None
    at(ctx, sources, T0 + 60, transcript=ANSWERED); run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "open"

def test_no_read_for_a_card_with_no_tool_use_id_a_sending_one_or_a_host_whose_listing_failed(tmp_path):
    for case in ("pi", "sending", "awaiting_confirmation", "host_down", "router_unread"):
        ctx, engine, sources = watch(tmp_path / case, case=case)
        at(ctx, sources, T0 + 300, transcript=ANSWERED); run(engine.tick())
        assert question_calls(sources) == 0, case

@pytest.mark.parametrize("case", ["held", "refused_in_its_run"])
def test_a_held_and_a_refused_card_in_its_run_are_watched(tmp_path, case):
    ctx, engine, sources = watch(tmp_path, case=case)
    at(ctx, sources, T0 + 60, transcript=ANSWERED); run(engine.tick())
    item = get_item(ctx.db, CARD)
    assert (item["state"], item["reason"]["code"], question_calls(sources)) == ("resolved_elsewhere", "answered_in_pane", 1)

def test_a_hold_on_the_card_is_dropped_with_the_panes_line(tmp_path):
    ctx, engine, sources = watch(tmp_path, substate="interactive-menu", fleet=True)
    ctx.holds.attach(engine)
    answer_id = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
    status, _ = answer_call(ctx, CARD, "1", hold_ms=10000, answer_id=answer_id)          # placed, its hold still waiting
    assert status == 202 and get_item(ctx.db, CARD)["state"] == "held"
    at(ctx, sources, T0 + 5, substate="waiting", transcript=ANSWERED); run(engine.tick())  # John answered in the pane meanwhile
    receipt = answer_receipt(ctx, answer_id)
    assert (receipt["state"], receipt["code"], receipt["text"]) == ("dropped", "resolved", "Not sent: already answered in the pane")
    item = get_item(ctx.db, CARD)
    assert (item["state"], item["reason"]["code"]) == ("resolved_elsewhere", "answered_in_pane")

def test_an_answer_that_is_sending_is_never_touched(tmp_path):
    ctx, engine, sources = watch(tmp_path, case="sending", substate="interactive-menu")
    at(ctx, sources, T0 + 5, substate="waiting", transcript=ANSWERED); run(engine.tick())
    assert (get_item(ctx.db, CARD)["state"], question_calls(sources)) == ("sending", 0)   # its executor's, and rule 1's

def test_a_later_answer_is_409_with_the_pane_as_its_winner(tmp_path):
    ctx, engine, sources = watch(tmp_path, fleet=True)
    at(ctx, sources, T0 + 60, transcript=ANSWERED); run(engine.tick())
    device = enrol(ctx)
    status, body = answer_call(ctx, CARD, "1", device=device)
    assert (status, body["error"]["code"], body["error"]["reason"]) == (409, "already_answered", "Already answered in the pane.")
    assert body["winner"] == {"by": "pane", "device_id": None, "via": None, "choice": None, "at": ts(T0 + 60)}
    ctx.read_row = lambda qid: RouterRow(**{**ROW, "status": "recorded", "reply": "1435990000000000000", "choice": 2})
    assert answer_call(ctx, CARD, "1", device=device)[1]["winner"]["by"] == "pane"       # whatever its row has become since

def test_registration_never_reopens_it_and_the_row_leaving_pending_changes_nothing(tmp_path):
    ctx, engine, sources = watch(tmp_path)
    at(ctx, sources, T0 + 60, transcript=ANSWERED); run(engine.tick())
    before = get_item(ctx.db, "qna:2b3b5c56de32")
    at(ctx, sources, T0 + 65); run(engine.tick())                                    # the row still pending: registered again
    at(ctx, sources, T0 + 130, router_rows=[RouterRow(**{**ROW, "status": "resolved_elsewhere"})]); run(engine.tick())
    after = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (after["state"], after["reason"]) == (before["state"], before["reason"])

def test_its_notification_is_replaced_by_answered_in_the_pane(tmp_path):
    ctx, posts = ha_ctx(tmp_path)                             # the notifier on, its posts recorded; the clock at CTX_NOW
    sources = FakeSources(now=T0, router_rows=[RouterRow(**ROW)], sessions=dict(SESSIONS), question=TRANSCRIPT,
                          hosts={"hera": HostState(True, 0.0, T0)}, stewards={})
    engine = Engine(ctx, sources); run(engine.tick())
    ha_due(ctx)                                               # the card's notification stands, 20 s on
    at(ctx, sources, T0 + 60, transcript=ANSWERED); run(engine.tick())
    ha_step(ctx)
    item = get_item(ctx.db, CARD)
    assert [p["op"] for p in posts[-2:]] == ["notify", "clear"] and posts[-2]["tag"] == posts[-1]["tag"] == item["tag"]
    assert re.fullmatch(r"Answered in the pane · [0-2][0-9]:[0-5][0-9]", posts[-2]["body"])    # C11.5's `{reason} · {time}`
```

`tests/test_e2e_2d.py`, marked `hera` (`pytestmark = pytest.mark.hera`), on `tests/test_e2e_dialog.py`'s own scene, which it imports: `dialog` (the fleet up on the director's commit, scanned once, the development gateway's context over it, the fleet brought down and `nothing_posted` checked after), `begin` (the engine begun, a device enrolled), `ticked`, `post`, `answer_body`, `new_id`, `pane_keys`, `STQ`, and `settled`, `client_for`, `run` of `tests/helpers.py`. Each test is a plain function whose waits are awaited inside its own `go()`, as that file's are.

```python
# Test helpers
def router_status(cfg, row_id):
    """The row's `status` as the fixture fleet's router store holds it now."""
    return read_row(data_dir(cfg) / "discord-qna.sqlite3", row_id).status

def state_of(d, item_id):
    item = get_item(d.ctx.db, item_id)
    return None if item is None else item["state"]


def test_a_menu_answered_in_its_pane_closes_itself(tmp_path):
    with dialog(tmp_path) as d:
        begin(d)                                               # dev-menu's card registered by the one scan and one tick
        card_id = f"qna:{d.rows['dev-menu']}"
        assert state_of(d, card_id) == "open"
        pane_keys(d.cfg, "dev-menu", "Enter")                  # its first option, chosen in the pane

        async def go():
            await ticked(d.ctx, lambda: state_of(d, card_id) == "resolved_elsewhere", timeout_s=60)

        run(go())
        assert get_item(d.ctx.db, card_id)["reason"]["text"] == "Answered in the pane"
        assert router_status(d.cfg, d.rows["dev-menu"]) in ("pending", "publishing")   # no scan ran since: the watch, not rule 1
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_transcript_watch.py -q`
Expected: FAIL (the card stays `open`; `FakeSources` has no `rows_again`).

- [ ] **Step 3: Implement `Withdrawal._transcript_watch` and what it reads**

The rule keeps, in memory and by item id, the time of the item's last watch read (`_watch_read_at`, begun at the card's join read, `self._cards[<router id>].read_at`, where the engine keeps one, else at the tick that first sees the item) and whether the trigger is armed (`_watch_armed`, true at the item's first sight and again whenever a current listing shows its session in `interactive-menu`). An item is watched when C1.8's rule 7 applies to it by this tick's snapshot: a `qna:` item, `native.tool_use_id` not `None`, state `open` or `held`, or `refused` with a stream, its current row (`native.router_id` among `snap.router_rows`) `pending` or `publishing`, its host's last listing got (`snap.hosts[host].reachable`). It is due when the trigger fires (armed, and the catalog lists its session with a substate other than `interactive-menu`: the trigger is then disarmed) or when `snap.now - last >= WATCH_S`. The due items are taken the longest unread first, `WATCH_READS` of them, and read one after another: `self.sources.question(row.identity, <the session's tool or None>)`, the time of the read recorded whatever it gives. A read proves the call answered when `pending_calls(result)` is a list none of whose calls has the item's `tool_use_id`. Then `self.sources.rows_again([row.id])` and the item are read again: only when that read gives the row `pending` or `publishing` and the stored item is still one the rule applies to is it closed, `self._close(item, "resolved_elsewhere", "answered_in_pane", now, pane_winner(now))` with `now = self.ctx.clock.now()` taken after the read. **Which clock:** the pace, the trigger and the order of the due items are judged by `snap.now`, as every rule of the tick is; only the close's time, the reason's `at` and the winner's, is `self.ctx.clock.now()`, C1.8's "the time of the read", which a slow read may put after the snapshot's. Entries of items no longer watched are dropped from both maps each tick. Each item is read in a guard of its own, logged as `withdraw.failed`.

`api.writes._winner`: a `qna:` item `resolved_elsewhere` whose reason is `answered_in_pane` with the reason's first text is the pane's, with no choice, at the reason's `at`, whatever its row has become since (C1.8, "The row after it"); it is checked before the row is read.

`LiveSources.rows_again` reads `read_rows(self._router_path, <now + 1>, ids)` in a thread, a cutoff past every row so that only the rows named are read, and gives `None` on `RouterUnavailable`. `FakeSources` gains the attribute `rows_now`, the module's `_EMPTY` until a test sets it; `FakeSources.rows_again` gives the rows of `self.rows_now` that `ids` name when a test set `rows_now` (`None` when it set `None`), else those of the attribute `self.router_rows`, `None` when that is `None`; it appends `("rows_again", tuple(ids))` to `calls`.

`tests/test_e2e_2d.py` is made here with its helpers; `ticked` and the rest stay in `tests/test_e2e_dialog.py` and are imported (`dialog`, `begin`, `ticked`, `post`, `answer_body`, `new_id`, `pane_keys`, `by`, `STQ`, `MENU_ID`), as the suite's test modules import one another.

- [ ] **Step 4: Run to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_transcript_watch.py tests/test_engine_withdraw.py tests/test_engine_register.py tests/test_answer.py -q && AGENT_INBOX_DIALOG_COMMIT=<id> env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_e2e_2d.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: a Claude menu answered in its pane withdraws itself within a minute`. Paths: the files above.

### Task 3: The steward's question record: validated strictly and read with the steward's other files (G-19, the reader)

**Files:**
- Create: `agent_inbox/readers/questionrecords.py`, `tests/data/steward_record_vectors.json`, `tests/test_question_records.py`
- Modify: `agent_inbox/readers/stewards.py` (`StewardFiles.records`, `StewardReader._steward`, a new `_records`, the module docstring), `tests/helpers.py` (`record_file`)

**Interfaces:**
- Consumes: `readers.stewards._read_regular(path, known, most)`, `QLine`, `_stamp_seconds`; `logrule.log_event`; `ids.QID`.
- Produces:

```python
# agent_inbox/readers/questionrecords.py
KEYS = ("v", "q", "steward", "channel", "opened", "line", "ask", "options", "recommended", "default", "blocks",
        "protected", "time_sensitive", "asked_by", "refs", "state", "closed")       # C8.11's table, in its order
FAILURES = ("file", "json", "keys") + KEYS      # every name a failure can have: never a name read from the file
MAX_BYTES = 16 * 1024
MAX_FILES = 64

@dataclass(frozen=True)
class Record:
    q: str
    opened: float                 # Unix seconds of `opened`
    line: str                     # as written: the pane's line
    qline: QLine                  # the line parsed: its text, its (letter, words) and whether it is the 4-hour form
    consequences: tuple[str | None, ...]   # one for each of the line's options, in order
    recommended: str | None
    default_kind: str | None      # `hold`, `wait` or `skip`; None for no default
    default_at: float | None      # the default's `at`, Unix seconds
    blocks: int                   # the number of slugs
    protected: bool
    time_sensitive: bool
    open: bool                    # `state` is `open`
    mtime: float                  # the file's stamp, Unix seconds

def failure(raw: bytes, q_id: str, steward_title: str) -> str | None   # None, or one of FAILURES; raises nothing
def parse(raw: bytes, q_id: str, steward_title: str, mtime: float) -> Record   # ValueError(<one of FAILURES>) where failure() names one
```

  - `StewardFiles.records: dict[str, Record]`, a new last field, default empty: the valid records of the steward's current topic, open and closed, by q-id.
  - `helpers.record_file(steward_dir, record, *, age_s=0, now=CTX_NOW) -> Path`.

- [ ] **Step 1: Carry the helper's vectors into `tests/data/steward_record_vectors.json`, by reading them**

Read `/Users/johnw/Products/agent-inbox-steward-text-2/steward/steward-signals` (read-only; `git -C /Users/johnw/Products/agent-inbox-steward-text-2 show 128f79b:steward/steward-signals` gives the same): `RECORD_GOOD`, `RECORD_CLOSED`, `RECORD_STILL`, and in `test_question_record_failure_names_the_first_field_that_fails` the tuples `vectors` and `others`. Write them out as data, importing nothing and running nothing of that file:

```json
{"source": "steward/steward-signals at 128f79b, test_question_record_failure_names_the_first_field_that_fails",
 "q": "ingest-3", "steward": "conductor-ingest-steward",
 "good": { "...": "RECORD_GOOD, key for key" },
 "edited": [{"what": "the example's record", "edits": [], "expect": null},
            {"what": "an ask with a space at each end", "edits": [[["ask"], " HF org for glm-5.3-fp8 "]], "expect": "ask"}],
 "raw": [{"what": "a record that gives a key twice", "replace": ["{\"v\": 1,", "{\"v\": 2, \"v\": 1,"], "expect": "keys"},
         {"what": "a file of 16 KiB and one byte", "repeat": [" ", 16385], "expect": "file"}],
 "gateway": [{"what": "an empty file", "bytes": "", "expect": "json"},
             {"what": "two values", "twice": true, "expect": "json"},
             {"what": "a line of the mark alone", "edits": [[["line"], "?"]], "expect": "line"}]}
```

`edited` holds every entry of `vectors`, in its order, each edit as `[path, value]` with `{"drop": true}` for the helper's `DROP` and the helper's lambdas (`closed(...)`, `long_line(n)`) written out as the edits they make; `raw` holds every entry of `others`, each as the bytes it is made from: `replace` (one replacement in `json.dumps(good)`), `repeat`, `prefix` (hex), `cut` (the first n bytes), `literal`, with its own `q` and `steward` where the helper gives others. This plan counted 74 entries of `vectors` and 11 of `others` at `128f79b`; the implementer counts them again and the test pins the two numbers he found. `gateway` holds ruling 15's three, which the helper's reading gives as shown (an empty file and two values are no one JSON object; `?` is no line of the question).

- [ ] **Step 2: Write the failing tests** (`tests/test_question_records.py`)

```python
# Test helpers
VECTORS = json.loads((Path(__file__).parent / "data" / "steward_record_vectors.json").read_text(encoding="utf-8"))
EXAMPLE = json.loads(contract_blocks("8.11")[0])        # the record nix-4, of conductor-nix-steward
TOPIC = "20261112T220000Z"                              # before the example's `opened`, 20261112T221100Z

def steward_dir(tmp_path, topic_since=TOPIC):
    """A copy of the fixture steward at `tmp_path / "nix-steward"`, its steward-state.json given `topic_since`, or
    none for None; `StewardReader(tmp_path)` then reads it as `nix-steward`."""
    steward = tmp_path / "nix-steward"
    shutil.copytree(Path(__file__).parent / "fixtures" / "conductor" / "nix-steward", steward)
    state = {"next_q": 6, "text_version": 1} | ({} if topic_since is None else {"topic_since": topic_since})
    (steward / "steward-state.json").write_text(json.dumps(state) + "\n")
    return steward

def numbered(n):
    """The example as question nix-<n>'s record."""
    return {**EXAMPLE, "q": f"nix-{n}", "line": EXAMPLE["line"].replace("nix-4", f"nix-{n}")}

def set_in(record, path, value):
    """A deep copy of `record` with `value` at `path`, a list of keys and indexes; `{"drop": true}` removes the key."""

def cases(vectors):
    """Each vector as `(what, raw, q, steward, expect)`, `q` and `steward` the vector's own or the file's. An `edited`
    or `gateway` entry with `edits`: `json.dumps` of `good` after each `[path, value]` by `set_in`, as bytes. `twice`:
    that record's bytes given twice. `bytes`: the text as UTF-8. A `raw` entry, from `json.dumps(good)`: `replace`
    (its one replacement), `repeat` (`[text, n]`, the text n times, appended), `prefix` (hex bytes put before it),
    `cut` (its first n bytes), `literal` (the text itself, as bytes)."""

def events(caplog):
    return [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]

def malformed(caplog):
    return [(e["steward"], e["q"], e["field"]) for e in events(caplog) if e["event"] == "steward.record_malformed"]


def test_every_vector_of_the_stewards_helper_reads_the_same():
    assert (len(VECTORS["edited"]), len(VECTORS["raw"]), len(VECTORS["gateway"])) == (74, 11, 3)   # as counted in Step 1
    for vector in cases(VECTORS):                 # each as (what, raw bytes, q, steward title, expect)
        assert failure(vector.raw, vector.q, vector.steward) == vector.expect, vector.what

def test_the_names_a_failure_can_have_are_the_contracts_fixed_list():
    assert FAILURES == ("file", "json", "keys") + KEYS and len(KEYS) == 17 and MAX_BYTES == 16384 and MAX_FILES == 64
    rows = contract_table("8.11")[:17]            # C8.11 has two tables: the first, Key | Type | Bounds, is seventeen rows
    assert rows[16][0] == "`closed`" and tuple(quoted(row[0])[0] for row in rows) == KEYS

def test_the_contracts_example_is_a_valid_open_record():
    raw = contract_blocks("8.11")[0].encode()
    record = parse(raw, "nix-4", "conductor-nix-steward", mtime=CTX_NOW)
    assert failure(raw, "nix-4", "conductor-nix-steward") is None
    assert (record.q, record.qline.text, record.qline.options) == ("nix-4", "pin nixpkgs to 24.11", (("A", "pin"), ("B", "follow unstable")))
    assert record.consequences == ("hosts rebuild once and stay on 24.11", "a rebuild each week on every host")
    assert (record.recommended, record.default_kind, record.blocks, record.protected, record.time_sensitive, record.open) == ("A", "hold", 2, False, False, True)
    assert (record.opened, record.default_at) == (1794521460.0, 1794589200.0)    # 20261112T221100Z and 20261113T170000Z

def test_nothing_raises_for_any_bytes():
    for raw in (b"", b"\xff", b"[" * 16384, b"{" * 9, b"null", b"1e999", b'{"v": NaN}', b"\x00" * 10):
        assert failure(raw, "nix-4", "conductor-nix-steward") in FAILURES

def test_the_reader_reads_the_records_of_the_current_topic(tmp_path):
    steward = steward_dir(tmp_path)
    record_file(steward, EXAMPLE)                                                # opened 20261112T221100Z
    record_file(steward, {**numbered(5), "opened": "20261112T215959Z"})
    closed = {**numbered(6), "state": "closed", "closed": {"at": "20261112T230000Z", "how": "john", "letter": "A", "decision": "D-9"}}
    record_file(steward, closed)
    files = StewardReader(tmp_path).scan()["nix-steward"]
    assert list(files.records) == ["nix-4", "nix-6"]                             # nix-5 was opened before the topic began (ruling 7)
    assert (files.records["nix-4"].open, files.records["nix-6"].open) == (True, False)
    assert files.records["nix-4"].mtime == CTX_NOW                               # the file's stamp, as record_file set it

def test_no_topic_since_reads_no_record(tmp_path):
    steward = steward_dir(tmp_path, topic_since=None)
    record_file(steward, EXAMPLE)
    assert StewardReader(tmp_path).scan()["nix-steward"].records == {}

def test_other_names_are_passed_over_and_at_most_64_files_are_read(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    steward = steward_dir(tmp_path)
    (steward / "questions").mkdir()
    # hera's file systems fold case: the odd names use ids that the loop below never writes
    for name in (".nix-99.json.tmp", "nix-99.json.bak", "NIX-99.json", "notes.txt", "nix-0.json"):
        (steward / "questions" / name).write_bytes(b"not a record")
    for n in range(1, 71):
        record_file(steward, numbered(n))
    records = StewardReader(tmp_path).scan()["nix-steward"].records
    assert len(records) == 64 and set(records) == set(sorted(f"nix-{n}" for n in range(1, 71))[:64])   # in name order
    assert malformed(caplog) == []                                               # a name passed over is not read, so not logged

def test_a_file_that_is_no_regular_file_or_over_16_kib_is_malformed_file(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    steward = steward_dir(tmp_path)
    (steward / "questions" / "nix-1.json").mkdir(parents=True)                   # a directory
    os.mkfifo(steward / "questions" / "nix-2.json")                              # a FIFO: opened without waiting, never read
    (steward / "questions" / "nix-3.json").write_bytes(json.dumps(numbered(3)).encode() + b" " * 16384)   # over 16 KiB
    record_file(steward, EXAMPLE)
    assert list(StewardReader(tmp_path).scan()["nix-steward"].records) == ["nix-4"]
    assert malformed(caplog) == [("nix-steward", f"nix-{n}", "file") for n in (1, 2, 3)]

def test_a_malformed_record_is_logged_once_for_each_stamp_and_names_no_value(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    steward = steward_dir(tmp_path)
    path = record_file(steward, {**EXAMPLE, "time_sensitive": "SECRET-WORD", "zebra_key": 1})
    reader = StewardReader(tmp_path)
    reader.scan(); reader.scan()
    assert malformed(caplog) == [("nix-steward", "nix-4", "keys")]                # once for the stamp, the first field that failed
    assert "SECRET-WORD" not in caplog.text and "zebra_key" not in caplog.text and "pin nixpkgs" not in caplog.text
    os.utime(path, (CTX_NOW + 5, CTX_NOW + 5)); reader.scan()
    assert malformed(caplog) == [("nix-steward", "nix-4", "keys")] * 2            # a new stamp, logged again

def test_a_record_that_turns_malformed_leaves_no_record(tmp_path):
    steward = steward_dir(tmp_path)
    record_file(steward, EXAMPLE)
    reader = StewardReader(tmp_path)
    assert list(reader.scan()["nix-steward"].records) == ["nix-4"]
    record_file(steward, {**EXAMPLE, "ask": EXAMPLE["ask"] + " "}, age_s=-5)      # rewritten bad, under a new stamp
    assert reader.scan()["nix-steward"].records == {}                            # no last good record is kept

def test_a_missing_questions_directory_is_no_record_and_no_log(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    steward_dir(tmp_path)
    assert StewardReader(tmp_path).scan()["nix-steward"].records == {} and malformed(caplog) == []
```

- [ ] **Step 3: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_question_records.py -q`
Expected: FAIL with `ModuleNotFoundError: agent_inbox.readers.questionrecords`.

- [ ] **Step 4: Implement `failure` and `parse`, and the reader's `_records`**

`failure` makes its checks in this order and returns the first name that fails: more than `MAX_BYTES` bytes, or bytes that are not UTF-8, `file`; text that `json.loads` refuses (a `RecursionError` among it), or that is no JSON object, `json`; an object that names one of its own keys twice (read with an `object_pairs_hook`), or whose keys are not exactly the seventeen, `keys`; then the first of `KEYS`, in order, whose value fails, a key given twice inside `options`, `default` or `closed` failing as that key. The value checks are the helper's, one for one (`question_record_failure` in the file Step 1 read; the gateway keeps its own copy and imports nothing): the line matched whole, not stripped, by `Q (?P<q>[a-z0-9][a-z0-9-]{0,40}-[1-9][0-9]{0,5})(?P<still> still open 4h)?: (?P<text>.+): (?P<opts>A .+)\?`, one line of at most 120, its options split before each `, ` that a `B `, `C ` or `D ` follows, the letters from `A` in order and each with words; "one line" is 1 or more characters none of which is in U+0000 to U+001F, U+007F to U+009F, U+2028 or U+2029; `ask` and an option's `text` one line of at most 300 and equal to the line's once `re.sub(r"\s+", " ", ...)` is applied to both, nothing trimmed; a stamp `[0-9]{8}T[0-9]{6}Z` that `strptime` takes; `channel` `[a-z0-9](?:[a-z0-9.]|-(?!-))*`, at most 64, not ending in a hyphen; a decision `D-[1-9][0-9]{0,5}`; every type exact (`type(v) is int`, `is bool`, `is str`, `is list`, `is dict`). `parse` returns the `Record` of bytes that `failure` passes.

`StewardReader._steward` calls `_records(path, kept, state.topic_since)` after the state is read. `_records` lists `path / "questions"` (a missing or unlistable directory is none), keeps the names that are a q-id (`ids.QID`) and `.json`, sorts them, takes the first `MAX_FILES`, and reads each through the reader's cache by its stamp, as every steward file is read, with `_read_regular(..., most=MAX_BYTES)`: a file that is no regular file, or longer, is `file`. A file whose stamp is new and that fails is logged once, `log_event("steward.record_malformed", steward=<the directory's name>, q=<the name less .json>, field=<the failure>)`, and its failure is what the cache keeps for that stamp, so that the same stamp is neither read nor logged again. The steward's title is `"conductor-" + <the directory's name>`. A valid record is in `records` only while `topic_since` is a time and `record.opened >= topic_since`.

- [ ] **Step 5: Run to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_question_records.py tests/test_stewards.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

Subject: `gateway: a steward's question record is validated field by field and read with its other files`. Paths: the files above.

### Task 4: A valid record fills the steward question's item, and the fixture steward writes real ones (G-19, the shaper)

**Files:**
- Modify: `agent_inbox/shape/steward.py` (`shape_steward_question`), `agent_inbox/engine.py` (`_register_steward_question`), `agent_inbox/devfleet/fleet.py` (`_steward_files`, the writer of the steward's files), `agent_inbox/devfleet/fixture_steward.py` (`_apply`, the drop), `gateway/README.md` (the development runbook's steward paragraph: the record, version 2)
- Test: `tests/test_steward_record_shape.py` (new), `tests/test_devfleet.py`, `tests/test_talkback.py`, `tests/test_fleet_reads.py`, `tests/test_e2e_2d.py`

**Interfaces:**
- Consumes: `questionrecords.Record`, `failure`; `StewardFiles.records`; `shape.steward.recommendation`, `_blocks`, `_PROTECTION`; `clock.ts`, `clock.utc_hhmm`.
- Produces: `shape_steward_question(steward, *, q_id, row, qline, page, detail, session, positron_hosts, first_seen, record: Record | None = None) -> dict`. The engine gives `record` only for one that is `open`, and gives the shaper the line by this order: the current page's, else the last response's, else the record's `qline`, else the one the stored item shows. A record fills by letter: where the line in use is not the record's own (the page's, say, while the record lags a turn), each option that both have takes the record's consequence and star for its letter.

- [ ] **Step 1: Write the failing tests** (`tests/test_steward_record_shape.py`, on `tests/test_steward_shape.py`'s `files`, `session`, `build` and `LINE`, and a copy of `tests/test_engine_register.py`'s `nix4_row(files, **changes)`)

In that file `build(f, **kw)` takes the steward's files, `files(tmp_path)` copies the fixture steward to `tmp_path / "nix-steward"` and reads it, and `T0` is 1794090000.0, not this plan's: these tests name `CTX_NOW` where they need a time. `nix4_row` is the helper that changes nix-4's Questions row and returns the files; `test_steward_shape.nix4(f)` returns the row and is not used here.

```python
# Test helpers
from tests.test_steward_shape import build, files, session, LINE
from tests.test_question_records import numbered, steward_dir, TOPIC

EXAMPLE = json.loads(contract_blocks("8.11")[0])
RECORD = parse(contract_blocks("8.11")[0].encode(), "nix-4", "conductor-nix-steward", mtime=CTX_NOW)
SESSIONS = {s.id: s for s in (parse_session(r, "hera", None) for r in json.loads((FIXTURES / "catalog_list.json").read_text()))}

def nix4_row(files, **changes):
    """The steward's files with nix-4's Questions row changed (tests/test_engine_register.py's)."""
    questions = tuple(dataclasses.replace(q, **changes) if q.q == "nix-4" else q for q in files.ledger.questions)
    return dataclasses.replace(files, ledger=dataclasses.replace(files.ledger, questions=questions))

def registered(tmp, record, *, pages=False):
    """One engine tick at CTX_NOW over a copy of the fixture steward whose topic began at TOPIC, `record` written by
    `record_file` when one is given: the `stq:nix-steward:nix-4` item. With `pages`, the snapshot holds the fixture
    pass, whose third question is nix-4's line; without, no pass, so that no page and no response holds the line."""
    steward = steward_dir(tmp)
    if record is not None:
        record_file(steward, record)
    ctx = make_ctx(tmp / "state")
    state = StateView(1, parse_pass(json.loads((FIXTURES / "state_pass.json").read_text())["last_full_monitor_pass"],
                                    "America/Los_Angeles"), {}, {}) if pages else None
    sources = FakeSources(now=CTX_NOW, sessions=SESSIONS, stewards=StewardReader(tmp).scan(), state=state,
                          state_changed=pages, hosts={"hera": HostState(True, 0.0, CTX_NOW)})
    run(Engine(ctx, sources).tick())
    return get_item(ctx.db, "stq:nix-steward:nix-4")

def without_ids(item):
    """The item less `seq` and `rev`, which a store numbers for itself."""
    return {key: value for key, value in item.items() if key not in ("seq", "rev")}


def test_the_record_fills_c8_11s_fields_and_nothing_else(tmp_path):
    plain = build(files(tmp_path / "plain"))                 # `files` copies the fixture: a directory of its own each time
    item = build(files(tmp_path / "record"), record=RECORD)
    assert [(o["key"], o["description"], o["recommended"]) for o in item["options"]] == [
        ("A", "hosts rebuild once and stay on 24.11", True), ("B", "a rebuild each week on every host", False)]
    assert item["blocking"] == {"value": True, "how": "steward-record", "blocks": 2}
    assert item["time_sensitive"] == {"value": False, "how": None}
    filled = ("options", "blocking")
    assert {k: v for k, v in item.items() if k not in filled} == {k: v for k, v in plain.items() if k not in filled}
    assert display_digest(item) == display_digest(plain)     # `model.display_digest`: it covers keys and labels alone

def test_with_a_valid_record_the_detail_is_not_read_for_a_recommendation(tmp_path):
    item = build(files(tmp_path), record=replace(RECORD, recommended=None), detail="I recommend B.")
    assert [o["recommended"] for o in item["options"]] == [False, False]

def test_time_sensitive_only_when_the_record_says_so(tmp_path):
    item = build(files(tmp_path), record=replace(RECORD, time_sensitive=True))
    assert item["time_sensitive"] == {"value": True, "how": "steward-record"}

def test_no_slugs_leaves_blocking_to_the_items_rows(tmp_path):
    item = build(files(tmp_path / "record"), record=replace(RECORD, blocks=0))
    assert item["blocking"] == build(files(tmp_path / "plain"))["blocking"] == {"value": True, "how": "steward-items", "blocks": 1}

@pytest.mark.parametrize("cell, protected, expect", [
    ("no", True, ("protected", "steward-protected")), ("no", False, ("routine", None)),
    ("yes", False, ("protected", "steward-protected")),                      # the record never lowers the row's floor
    ("maybe", False, ("protected", "steward-protection-unparsed")), ("maybe", True, ("protected", "steward-protection-unparsed"))])
def test_protection_only_rises(tmp_path, cell, protected, expect):
    item = build(nix4_row(files(tmp_path), protected=cell), record=replace(RECORD, protected=protected))
    assert (item["risk"]["level"], item["risk"]["rule"]) == expect

def test_the_default_is_the_rows_first_and_the_records_only_where_the_row_gives_none(tmp_path):
    bare = nix4_row(files(tmp_path / "bare"), default_by="-")
    item = build(bare, record=RECORD)                        # the record's default: hold, at 20261113T170000Z
    assert item["deadline"] == "2026-11-13T17:00:00.000Z" and item["default"] == {"text": "hold", "by_text": "17:00Z"}
    item = build(bare, record=replace(RECORD, default_at=None))
    assert item["deadline"] is None and item["default"] == {"text": "hold", "by_text": None}
    item = build(bare, record=replace(RECORD, default_kind=None, default_at=None))
    assert (item["deadline"], item["default"]) == (build(bare)["deadline"], build(bare)["default"])   # no default in either
    worded = nix4_row(files(tmp_path / "worded"), default_by="hold 18:00Z")
    assert build(worded, record=RECORD)["default"] == build(worded)["default"] == {"text": "hold", "by_text": "18:00Z"}
    assert build(worded, record=RECORD)["deadline"] == build(worded)["deadline"]

def test_a_consequence_is_served_sanitized(tmp_path):
    hidden = "paste\u202e it \u200bnow"                      # a bidi override and a zero-width space, which C0.4 removes
    item = build(files(tmp_path), record=replace(RECORD, consequences=(hidden, None)))
    assert [o["description"] for o in item["options"]] == [sanitize(hidden), None] and sanitize(hidden) != hidden

def test_the_records_line_gives_the_ask_only_where_no_page_and_no_response_holds_it(tmp_path):
    other = "Q nix-4: pin nixpkgs to 25.05: A pin, B wait a week?"
    record = {**EXAMPLE, "line": other, "ask": "pin nixpkgs to 25.05",
              "options": [{**EXAMPLE["options"][0]}, {**EXAMPLE["options"][1], "text": "wait a week"}]}
    item = registered(tmp_path / "record", record)           # no page and no last response: the record's line
    assert (item["ask"], [o["label"] for o in item["options"]]) == ("pin nixpkgs to 25.05", ["pin", "wait a week"])
    paged = registered(tmp_path / "paged", record, pages=True)   # the fixture pass pages the pane's line: the page's stands
    assert (paged["ask"], [o["label"] for o in paged["options"]]) == ("pin nixpkgs to 24.11", ["pin", "follow unstable"])

def test_a_record_set_aside_leaves_the_item_made_without_it(tmp_path):
    for pages in (False, True):
        without = registered(tmp_path / f"none{pages}", None, pages=pages)
        for n, bad in enumerate(({**EXAMPLE, "ask": EXAMPLE["ask"] + " "}, {**EXAMPLE, "time_sensitive": "yes"},
                                 {**EXAMPLE, "state": "closed", "closed": {"at": "20261112T230000Z", "how": "john", "letter": "A", "decision": "D-9"}},
                                 {**EXAMPLE, "opened": "20261101T000000Z"})):      # malformed twice, closed, another topic's
            with_bad = registered(tmp_path / f"bad{pages}{n}", bad, pages=pages)
            assert without_ids(with_bad) == without_ids(without), (pages, n)       # the stq: item, whole, but for seq and rev

def test_the_ledger_unread_keeps_what_it_said_and_takes_nothing_of_the_record_for_those(tmp_path):
    # tests/test_engine_register.py's test of `_LEDGER_SAYS`, with a record: two ticks, the second over a torn ledger
    steward = steward_dir(tmp_path); record_file(steward, {**EXAMPLE, "protected": True})
    read = StewardReader(tmp_path).scan()["nix-steward"]
    ctx = make_ctx(tmp_path / "state")
    sources = FakeSources(now=CTX_NOW, sessions=SESSIONS, stewards={"nix-steward": read}, hosts={"hera": HostState(True, 0.0, CTX_NOW)})
    engine = Engine(ctx, sources); run(engine.tick())
    shown = get_item(ctx.db, "stq:nix-steward:nix-4")
    said = {key: shown[key] for key in ("risk", "deadline", "default", "blocking")}
    assert said["risk"]["rule"] == "steward-protected" and said["blocking"]["how"] == "steward-record"
    changed = dataclasses.replace(read.records["nix-4"], protected=False, blocks=0)     # the record says otherwise now
    sources.now, sources.steward_files = CTX_NOW + 5, {"nix-steward": dataclasses.replace(read, ledger=None, records={"nix-4": changed})}
    run(engine.tick())
    kept = get_item(ctx.db, "stq:nix-steward:nix-4")
    assert {key: kept[key] for key in said} == said and kept["options"] == shown["options"]
```

`tests/test_devfleet.py` and `tests/test_fleet_reads.py`, on the fleet's files written with no tmux started (`up_files(tmp_path)` here is `helpers.dev_state(tmp_path)`, which writes them by `fleet.write_fleet`):

```python
def test_the_fixture_steward_keeps_a_valid_record_of_dev_1(tmp_path):
    cfg = up_files(tmp_path)
    steward = stewards_dir(cfg) / "dev-steward"
    raw = (steward / "questions" / "dev-1.json").read_bytes()
    assert failure(raw, "dev-1", "conductor-dev-steward") is None
    record, state = json.loads(raw), json.loads((steward / "steward-state.json").read_text())
    assert (record["line"], record["recommended"], record["blocks"], record["time_sensitive"]) == (panes.STEWARD_LINE, "A", ["dev-pin"], False)
    assert all(option["consequence"] for option in record["options"])
    assert state["text_version"] == 2 and record["opened"] == state["topic_since"]
    assert "Text version: 2" in (steward / "CLAUDE.md").read_text()
    assert not (stewards_dir(cfg) / "dev-quiet-steward" / "questions").exists()
    read = StewardReader(stewards_dir(cfg)).scan()["dev-steward"]
    assert list(read.records) == ["dev-1"]
    assert [decision.n for decision in read.decisions] == [1, 2]      # stamped the topic's first second: still the topic's own

@pytest.mark.parametrize("typed, how, letter, line", [
    ("dev-1 A", "john", "A", "dev-1 A pin 24.11 | by: " + fixture_steward.JOHN),
    ("dev-1 drop", "drop", None, "dev-1 drop hold | by: " + fixture_steward.JOHN)])
def test_the_fixture_steward_closes_its_record_with_its_decision_line(tmp_path, typed, how, letter, line):
    cfg = up_files(tmp_path)
    steward = stewards_dir(cfg) / "dev-steward"
    now = time.time()                                       # after the topic began, at the fleet's making
    fixture_steward.respond(steward, typed, now)
    stamp = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime(now))
    assert (steward / "DECISIONS.md").read_text().splitlines()[-1] == f"D-3 {stamp} {line} | post: - | mail: -"
    raw = (steward / "questions" / "dev-1.json").read_bytes()
    record = json.loads(raw)
    assert failure(raw, "dev-1", "conductor-dev-steward") is None
    assert (record["state"], record["closed"]) == ("closed", {"at": stamp, "how": how, "letter": letter, "decision": "D-3"})
    assert not (steward / "questions" / ".dev-1.json.tmp").exists()
```

`tests/test_e2e_2d.py` (marked `hera`):

```python
def test_the_fixture_stewards_record_shapes_its_question(tmp_path):
    with dialog(tmp_path) as d:
        device = begin(d)                                      # the fleet up, one tick
        item = get_item(d.ctx.db, STQ)
        assert [(o["key"], bool(o["description"]), o["recommended"]) for o in item["options"]] == [("A", True, True), ("B", True, False)]
        assert item["blocking"] == {"value": True, "how": "steward-record", "blocks": 1}
        answer_id = new_id()

        async def go():
            async with client_for(build_app(d.ctx)) as c:
                await post(c, d, device, f"/v1/items/{STQ}/answer", answer_body(d.ctx, item, "A", answer_id))
                await settled(d.ctx, device, answer_id)
                await ticked(d.ctx, lambda: state_of(d, STQ) == "answered", timeout_s=60)

        run(go())                                              # applied as before, by its decision line
        record = json.loads((stewards_dir(d.cfg) / "dev-steward" / "questions" / "dev-1.json").read_text())
        assert (record["state"], record["closed"]["how"], record["closed"]["letter"]) == ("closed", "john", "A")
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_steward_record_shape.py -q`
Expected: FAIL (`shape_steward_question() got an unexpected keyword argument 'record'`).

- [ ] **Step 3: Implement**

- `shape_steward_question`: with a `record`, each option's `description` is its consequence, sanitized; `recommended` is the record's letter and the detail is not read for one; `blocking` is `{"value": True, "how": "steward-record", "blocks": record.blocks}` when `record.blocks` is above 0, else the Items rows' as before; `time_sensitive` `{"value": True, "how": "steward-record"}` when the record says so; a routine floor with `record.protected` becomes `("protected", "steward-protected")`, and no other floor moves; where the row's `default by` gives neither words nor a stamp (`parse_default_by` gives no words and no deadline, and so too with no row) and the record has a default, `deadline` is `ts(record.default_at)` or `None` and `default` is `{"text": record.default_kind, "by_text": <default_at as HH:MMZ, or None>}`. Nothing else of the item changes; the docstring gains C8.11's table by reference.
- `Engine._register_steward_question`: `record = files.records.get(q_id)`, kept only when `record.open`; `qline=line or said or (record.qline if record else None) or shown_line`; `record=record` to the shaper. A record makes no item and closes none: `asked` is as it was.
- `devfleet/fleet.py`, `_steward_files`: `CLAUDE.md` says `Text version: 2`; `steward-state.json` is `{"next_q": 2, "text_version": 2, "topic_since": <stamp>}`; and a new entry `questions/dev-1.json`, the record of C4.6: `v` 1, `q` `dev-1`, `steward` `conductor-dev-steward`, `channel` `dev-fleet`, `opened` the stamp, `line` `panes.STEWARD_LINE`, `ask` `pin the fixture fleet's nixpkgs`, options A `pin 24.11` with the consequence `the fixture lock stays on 24.11` and B `follow unstable` with `the fixture lock moves every week`, `recommended` `A`, `default` `null`, `blocks` `["dev-pin"]`, `protected` and `time_sensitive` `false`, `asked_by` `dev-worker`, `refs` `[]`, `state` `open`, `closed` `null`. `DECISIONS.md`'s two lines are stamped `stamp`, the topic's first second, in place of two hours and one hour before it, so that they stay the topic's own (`decision.at >= topic_since`) and the steward's detail still serves D-2 and D-1: C4.6's dashboard block lists the fixture's DIGEST.md and DECISIONS.md lines among what the fleet shows the app, `tests/test_e2e_fleet.py` pins `[("D-2", "default"), ("D-1", "worker")]` and stands, and DIGEST.md still names both. `tests/test_devfleet.py`'s pins of the two lines' stamps are amended to `stamp`, and `_steward_files`' docstring says so. The writer of the files makes `questions/` as it makes the steward's directory, and the tests' own writers of `_steward_files` (`tests/test_devfleet.py`'s `steward`, `tests/test_talkback.py`'s `steward_files`) make each file's parent first. `_quiet_steward_files` is unchanged.
- `devfleet/fixture_steward.py`: `_apply` rewrites the record, by a temporary file `questions/.dev-1.json.tmp` and a rename, with `state` `closed` and `closed` `{"at": <stamp>, "how": "john", "letter": <letter>, "decision": "D-<n>"}`, in the same call that appends the line. The drop now appends its own line, `D-<n> <stamp> dev-1 drop hold | by: <JOHN> | post: - | mail: -` (steward/CLAUDE.md section 10: a drop's letter is `drop` and its text the default that applies), and closes the record with `how` `drop` and `letter` `null`; its reply is unchanged. The tests of the fixture's drop that pinned no decision line are amended here: `tests/test_devfleet.py` and `tests/test_talkback.py` hold them; the item of a dropped dev-1 now leaves by its line, with the reason `Dropped: hold applies`.
- The existing tests that read the fixture steward's `text_version` 1, the stamps of its two decision lines, or its files' names are amended in this task: run the suite and amend each failure that this change explains, naming each in the commit's body. No test of what the fleet serves of the steward's decisions changes: a failure there means the two lines were dropped, and is this task's own mistake.

- [ ] **Step 4: Run to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_steward_record_shape.py tests/test_steward_shape.py tests/test_engine_register.py tests/test_fleet_reads.py -q && env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_devfleet.py tests/test_talkback.py -q && AGENT_INBOX_DIALOG_COMMIT=<id> env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_e2e_2d.py tests/test_e2e_dialog.py tests/test_e2e_fleet.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: a steward's valid record gives its question the consequences, the star, what it blocks and its default`. Paths: the files above.

### Task 5: The decision-89 signal: lines the scanner never paged, or paged twice, counted for the report (G-21)

**Files:**
- Create: `agent_inbox/stewardlines.py`, `tests/test_steward_lines.py`
- Modify: `agent_inbox/store.py` (`SCHEMA`, `SCHEMA_VERSION` up by one, a migration), `agent_inbox/readers/stewards.py` (`StewardState.text_line`, `read_s1`), `agent_inbox/engine.py` (`__init__`, `_tick`), `agent_inbox/health.py` (`measurements`), `agent_inbox/cli.py` (`_show_report`), `agent_inbox/vocab.py` (`REPORT_LINES`), `gateway/README.md` (the `report` paragraph)
- Test: `tests/test_steward_lines.py`, `tests/test_store.py` (the migration), `tests/test_vocab.py`, `tests/test_stewards.py`

**Interfaces:**
- Consumes: `StewardFiles.records`, `Record.line`, `.open`, `.mtime`; `Snapshot.state`, `PassResult.pages`, `.started_at`, `scanstate.location_clean`; `sanitize.strip_ansi`.
- Produces:

```python
# agent_inbox/stewardlines.py
MISSED_AFTER_S = 600.0     # no page this long after the line was first read: missed
FRESH_S = 120.0            # a line counts only when its file's stamp is at most this old at its first read
KEYS_MOST = 8
def observe(db: sqlite3.Connection, snap: Snapshot, passed: set[tuple[str, str, str]]) -> None
    # one tick's reading; writes only what changed. `passed`: the (steward, q, line_sha256) of each line met with no row made, kept by the caller
def report(db: sqlite3.Connection, since: float) -> dict           # {"stewards", "lines", "missed", "paged_twice", "undecided"}
```

  - the store's table `steward_lines (steward TEXT NOT NULL, q TEXT NOT NULL, line_sha256 TEXT NOT NULL, first_read REAL NOT NULL, keys TEXT NOT NULL, missed INTEGER NOT NULL, PRIMARY KEY (steward, q, line_sha256))`, `keys` a JSON list of at most 8 dedupe keys. It holds no text.
  - `StewardState.text_line: int | None = None` (the number on the steward's own `Text version:` line; `None` when its CLAUDE.md cannot be read) and `stewards.read_s1(state: StewardState) -> bool`: `text_version` 2 or more, and `text_line` 2 or more or `None` (C8.5: a file that cannot be read leaves steward-state.json to decide).
  - `vocab.REPORT_LINES = {"steward_lines": "Steward lines: {lines} from {stewards} stewards · missed {missed} · paged twice {paged_twice} · undecided {undecided}"}`.
  - `health.measurements(...)["steward_lines"]`, the dict of `report`.

- [ ] **Step 1: Write the failing tests** (`tests/test_steward_lines.py`)

```python
# Test helpers
from tests.test_question_records import EXAMPLE, steward_dir, TOPIC

T0 = CTX_NOW
LINE = EXAMPLE["line"]                                   # "Q nix-4: pin nixpkgs to 24.11: A pin, B follow unstable?"
STILL = LINE.replace("Q nix-4:", "Q nix-4 still open 4h:")
WHERE = "local/conductor-nix-steward"
CLOSED = {"state": "closed", "closed": {"at": "20261112T230000Z", "how": "john", "letter": "A", "decision": "D-9"}}

def scene(tmp_path, *, version=2, age_s=0, state="open"):
    """A context, and on it `steward`, a copy of the fixture steward: its topic begun at TOPIC, its steward-state.json's
    `text_version` and its CLAUDE.md's `Text version:` line at `version`, and its record nix-4, open or closed, written
    `age_s` before T0; `reader`, the reader of that copy; and `passed`, the set the engine would keep for `observe`."""
    ctx = make_ctx(tmp_path / "state")
    ctx.steward = steward_dir(tmp_path)
    (ctx.steward / "steward-state.json").write_text(json.dumps({"next_q": 6, "text_version": version, "topic_since": TOPIC}) + "\n")
    (ctx.steward / "CLAUDE.md").write_text(f"# Steward\n\nText version: {version}\n")
    record_file(ctx.steward, {**EXAMPLE, **(CLOSED if state == "closed" else {})}, age_s=age_s, now=T0)
    ctx.reader, ctx.passed = StewardReader(tmp_path), set()
    return ctx

def tick(ctx, now, pages=(), *, pass_started=None, clean=True, where=WHERE, kind="question"):
    """`observe` over a snapshot at `now`: the steward's files as they stand, and a pass begun at `pass_started`,
    `now - 30` unless given, that holds `pages`, each `(detail, key)`, of `kind` at `where`. With `clean` false the pass
    has an error at the steward's own location."""
    started = now - 30 if pass_started is None else pass_started
    made = tuple(Page(key, "page:" + key[:32], where, "hera", kind, detail, NIX, None, None) for detail, key in pages)
    p = PassResult(started, started + 20, made, frozenset(), frozenset() if clean else frozenset({WHERE}),
                   frozenset(), {WHERE: NIX})
    observe(ctx.db, FakeSources(now=now, stewards=ctx.reader.scan(), state=StateView(1, p, {}, {})).snapshot_now(), ctx.passed)

def rows(ctx):
    return ctx.db.execute("SELECT * FROM steward_lines ORDER BY first_read").fetchall()

def report_out(ctx, capsys, *more):
    """`agent-inbox report --days 3650`, as tests/test_health.py's `test_report_command` runs it: its stdout. The days
    are more than the machine's clock can be off by, so that the clock decides nothing."""
    assert main(["--env", "prod", "--state-dir", str(ctx.cfg.state_dir), "report", "--days", "3650", *more]) == 0
    return capsys.readouterr().out


def test_a_line_first_read_fresh_and_open_gets_a_row_that_holds_no_text(tmp_path):
    ctx = scene(tmp_path); tick(ctx, T0)
    assert [(r["steward"], r["q"], r["line_sha256"], r["first_read"], r["keys"], r["missed"]) for r in rows(ctx)] == [
        ("nix-steward", "nix-4", hashlib.sha256(LINE.encode()).hexdigest(), T0, "[]", 0)]
    assert "pin nixpkgs" not in json.dumps([dict(r) for r in rows(ctx)])

@pytest.mark.parametrize("over", [dict(state="closed"), dict(age_s=121), dict(version=1)])
def test_a_line_first_met_closed_late_or_before_s1_gets_no_row_ever(tmp_path, over):
    ctx = scene(tmp_path, **over); tick(ctx, T0); tick(ctx, T0 + 700)
    assert rows(ctx) == []

def test_a_line_first_met_late_gets_no_row_when_its_file_is_rewritten(tmp_path):
    ctx = scene(tmp_path, age_s=121); tick(ctx, T0)                          # met in an older file: paged before the gateway looked
    record_file(ctx.steward, {**EXAMPLE, "blocks": ["hera-rollout"]}, now=T0 + 60)   # the same line, its file fresh again
    tick(ctx, T0 + 60); tick(ctx, T0 + 700)
    assert rows(ctx) == []                                                   # never counted, so never judged missed (C8.11)
    ctx.passed.clear()                                                       # a new process remembers nothing of it
    record_file(ctx.steward, {**EXAMPLE, "blocks": []}, now=T0 + 800); tick(ctx, T0 + 800)
    assert len(rows(ctx)) == 1                                               # the residue after a restart, which Decisions names

def test_a_file_120_s_old_still_counts(tmp_path):
    ctx = scene(tmp_path, age_s=120); tick(ctx, T0)
    assert report(ctx.db, 0)["lines"] == 1

def test_a_page_of_the_line_is_found_by_its_text_stripped_and_trimmed(tmp_path):
    ctx = scene(tmp_path); tick(ctx, T0)
    tick(ctx, T0 + 60, pages=[("  \x1b[1m" + LINE + "\x1b[0m \n", "k1")])
    assert report(ctx.db, 0) == {"stewards": 1, "lines": 1, "missed": 0, "paged_twice": 0, "undecided": 0}

def test_a_page_from_another_session_or_of_another_kind_is_no_page_of_the_line(tmp_path):
    ctx = scene(tmp_path); tick(ctx, T0)
    tick(ctx, T0 + 60, pages=[(LINE, "k1")], where="local/ares-pipeline")     # another session printed the same text
    tick(ctx, T0 + 61, pages=[(LINE, "k2")], kind="error")                    # at the steward's location, and no question
    tick(ctx, T0 + 62, pages=[("Q nix-4: something else: A x, B y?", "k3"), (LINE + " ", "k4")])   # other words; its own, trimmed
    assert json.loads(rows(ctx)[0]["keys"]) == ["k4"]

def test_missed_needs_600_s_and_a_clean_pass_begun_after_the_first_read(tmp_path):
    ctx = scene(tmp_path); tick(ctx, T0)
    tick(ctx, T0 + 599); assert report(ctx.db, 0)["undecided"] == 1
    tick(ctx, T0 + 600, pass_started=T0 - 5); assert report(ctx.db, 0)["undecided"] == 1        # the pass began before the read
    tick(ctx, T0 + 600, clean=False); assert report(ctx.db, 0)["undecided"] == 1               # the location not read cleanly
    tick(ctx, T0 + 600); assert report(ctx.db, 0) == {"stewards": 1, "lines": 1, "missed": 1, "paged_twice": 0, "undecided": 0}
    tick(ctx, T0 + 660, pages=[(LINE, "k1")]); assert report(ctx.db, 0)["missed"] == 1          # judged missed, it stays so (ruling 12)

def test_two_dedupe_keys_are_paged_twice_and_at_most_eight_are_kept(tmp_path):
    ctx = scene(tmp_path); tick(ctx, T0)
    for n in range(10):
        tick(ctx, T0 + 60 + n, pages=[(LINE, f"k{n}")])
    assert report(ctx.db, 0)["paged_twice"] == 1
    assert json.loads(rows(ctx)[0]["keys"]) == [f"k{n}" for n in range(8)]

def test_the_4_hour_line_is_a_line_of_its_own(tmp_path):
    ctx = scene(tmp_path); tick(ctx, T0)
    record_file(ctx.steward, {**EXAMPLE, "line": STILL}, now=T0 + 14400); tick(ctx, T0 + 14400)   # rewritten in its 4-hour form
    assert [(r["line_sha256"], r["first_read"]) for r in rows(ctx)] == [
        (hashlib.sha256(LINE.encode()).hexdigest(), T0), (hashlib.sha256(STILL.encode()).hexdigest(), T0 + 14400)]

def test_it_changes_no_item_raises_no_notice_and_appends_no_event(tmp_path):
    ctx = scene(tmp_path); head = head_seq(ctx.db)
    tick(ctx, T0); tick(ctx, T0 + 600)
    assert head_seq(ctx.db) == head and "steward_lines" not in Health(ctx).snapshot(T0 + 600)

def test_the_report_counts_the_lines_first_read_in_its_days_and_prints_c8_11s_line(tmp_path, capsys):
    ctx = scene(tmp_path); tick(ctx, T0); tick(ctx, T0 + 600)                # one line, judged missed
    counts = {"stewards": 1, "lines": 1, "missed": 1, "paged_twice": 0, "undecided": 0}
    assert measurements(ctx.db, ctx.cfg.tz, T0 + 700, 1)["steward_lines"] == counts
    assert measurements(ctx.db, ctx.cfg.tz, T0 + 3 * 86400, 1)["steward_lines"]["lines"] == 0    # first read before its days
    assert json.loads(report_out(ctx, capsys, "--json"))["steward_lines"] == counts
    assert report_out(ctx, capsys).splitlines()[-1] == "Steward lines: 1 from 1 stewards · missed 1 · paged twice 0 · undecided 0"
```

`tests/test_vocab.py`: `test_the_reports_steward_line_is_c8_11s`: `REPORT_LINES["steward_lines"]` is among the back-quoted texts of the contracts' section 8.11. `tests/test_store.py`: a store of the version before opens with the table added and empty, in the form of the last migration's test. `tests/test_stewards.py`: `read_s1` over `(text_version, text_line)` in `((2, 2), True), ((2, None), True), ((2, 1), False), ((1, 2), False), ((None, 2), False), ((3, 2), True)`.

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_steward_lines.py -q`
Expected: FAIL with `ModuleNotFoundError: agent_inbox.stewardlines`.

- [ ] **Step 3: Implement**

`observe`, for each steward of `snap.stewards` and each record of its `records`: the line's SHA-256 is of `record.line` in UTF-8. A row is inserted only when none exists for (steward, q, hash), the triple is not in `passed`, the record is `open`, `snap.now - record.mtime <= FRESH_S` and `read_s1(files.state)`; its `first_read` is `snap.now`. A line met with no row and no row made for it, its record closed, its file older, or its steward not yet at S1, has its `(steward, q, line_sha256)` added to `passed`, and gets no row while the process lives, though its file is written again with the same line (C8.11: "gets no row and is never counted"). `passed` is the engine's, in memory, `self._lines_passed: set[tuple[str, str, str]]`, made empty in `Engine.__init__`: it holds hashes and ids, no text, and a restart forgets it. Then, while the snapshot holds a pass, each of its pages of kind `question` at `local/conductor-<steward>` whose detail, `strip_ansi` applied and its ends trimmed, hashes to a row's `line_sha256` adds its key to that row's `keys` when it is not there and fewer than `KEYS_MOST` are. Then each row with no key and `missed` 0 becomes `missed` 1 when `snap.now - first_read >= MISSED_AFTER_S`, the pass's `started_at` is after `first_read` and `location_clean(pass, "local/conductor-<steward>")`. A row judged missed stays so (ruling 12 accepts one false `missed`). `report(db, since)` counts the rows whose `first_read >= since`: `lines` all of them, `stewards` the distinct stewards among them, `missed` those marked, `paged_twice` those with two keys or more, `undecided` those with no key and not marked.

The engine calls `stewardlines.observe(self.ctx.db, snap, self._lines_passed)` once a tick, after the pages are registered, in a guard that logs a failure as `shape.failed` with `item="steward_lines"`: the signal has no log line of its own. `measurements` adds `"steward_lines": stewardlines.report(db, <the start of its days>)`, and `_show_report` prints `REPORT_LINES["steward_lines"]` filled from it, last. The rows are not pruned: they hold no text, and the report's days go back as far as John asks.

- [ ] **Step 4: Run to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_steward_lines.py tests/test_store.py tests/test_vocab.py tests/test_stewards.py tests/test_health.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: the report counts a steward's lines that were never paged, or paged twice`. Paths: the files above.

### Task 6: A declaration's record, the spool, word for word, and the store's rows (G-20, what is read)

**Files:**
- Create: `agent_inbox/readers/declarations.py`, `agent_inbox/shape/declared.py` (its first part: `prose_text`, `holds_ask`, `norm_declared`), `agent_inbox/declared.py` (its first part: the rows and `sweep`), `tests/test_declarations_read.py`
- Modify: `agent_inbox/store.py` (`SCHEMA`, `SCHEMA_VERSION` up by one, a migration, `prune`), `tests/helpers.py` (`declare`), `tests/test_store.py`

**Interfaces:**
- Consumes: `readers.stewards._read_regular`; `sanitize.sanitize`; `shape.risk.norm_label`; `clock.parse_ts` or the C0.3 reader the store's times use; `logrule.log_event`; `config.Config.env`, `.state_dir`.
- Produces:

```python
# agent_inbox/readers/declarations.py
KEYS = ("v", "id", "at", "tmux_session", "ask", "options", "recommended", "blocking", "deadline", "default",
        "protected", "risky", "time_sensitive")                     # C8.12's table, in its order
FAILURES = ("file", "json", "keys") + KEYS
MAX_BYTES = 8192
FILES_A_TICK = 64

@dataclass(frozen=True)
class Declaration:
    id: str
    at: float                                       # Unix seconds
    tmux_session: str
    ask: str
    options: tuple[tuple[str, str, str | None], ...]    # (letter, label, consequence), none or 2 to 4
    recommended: str | None
    blocking: bool
    deadline: float | None
    default: str | None
    protected: bool
    risky: bool
    time_sensitive: bool
    def stated(self) -> tuple[str, ...]             # of options, recommended, blocking, deadline, default, protected, risky, time_sensitive: those the record states
    def as_json(self) -> dict                       # the record as C8.12 writes it, for the store

def failure(raw: bytes, file_id: str) -> str | None             # None, or one of FAILURES; raises nothing
def parse(raw: bytes, file_id: str) -> Declaration              # ValueError(<one of FAILURES>)
def from_json(record: dict) -> Declaration                      # of a record the store kept
def spool_dir(cfg: Config) -> Path      # prod: Path.home() / ".local/state/agent-inbox/declarations"; dev: cfg.state_dir / "declarations"

class Spool:
    def __init__(self, path: Path | None) -> None       # kept as `self.path`; a Spool of no path lists nothing, reads nothing, removes nothing, and touches no file system
    def names(self) -> list[str]                # the ids of the entries named `<lowercase UUID v4>.json`, by name alone, in name order; [] for a missing spool
    def read(self, record_id: str) -> bytes | None      # the file's bytes, at most MAX_BYTES + 1 of them; None for what is no regular file (a directory, a FIFO, a link)
    def remove(self, record_id: str) -> None            # unlinked; a failure is passed over

# agent_inbox/shape/declared.py
def prose_text(text: str) -> str
def holds_ask(ask: str, other: str) -> bool     # both sanitized, both through prose_text; False for an ask that leaves nothing
def norm_declared(label: str) -> str            # C8.2's normalization, `shape.risk.norm_label`

# agent_inbox/declared.py
AHEAD_S = 60.0
WAIT_S = 600.0
def judged(db: sqlite3.Connection, record_id: str) -> bool
def drop(ctx: Context, spool: Spool, record_id: str, reason: str, now: float, *, session_id: str | None = None, field: str | None = None) -> None
def sweep(ctx: Context, spool: Spool, now: float) -> list[Declaration]     # the records that wait: well formed, in their time, not judged; by (at, id)
```

  - the store's table `declarations (id TEXT PRIMARY KEY, session_id TEXT, at REAL NOT NULL, verdict TEXT NOT NULL, reason TEXT, item_id TEXT, judged_at REAL NOT NULL, record TEXT, response TEXT, router_id TEXT, capped INTEGER NOT NULL DEFAULT 0, prior TEXT, winner TEXT, ended_at REAL)`: `verdict` `item`, `card`, `chat` or `dropped`; `record` the declaration's JSON for an accepted one and `NULL` for a dropped one; `response`, `router_id`, `prior`, `winner` and `ended_at` as Tasks 7 to 9 fill them.
  - `helpers.declare(spool, argv, *, tmux_session="agentdeck_ares-pipeline_0a1b2c3d", now=CTX_NOW) -> dict`.

- [ ] **Step 1: Write the failing tests** (`tests/test_declarations_read.py`)

```python
# Test helpers
EXAMPLE = json.loads(contract_blocks("8.12")[0])          # the declaration 3f2b8c1d-...; [1] is the item's example
ID = EXAMPLE["id"]
IDS = [f"{n:08x}-0000-4000-8000-000000000000" for n in range(1, 71)]      # seventy lowercase UUID v4s, in name order

def raw(record=EXAMPLE, **over):
    return (json.dumps({**record, **over}, ensure_ascii=False) + "\n").encode()

def labels(first, second):
    """The example's two options under these labels."""
    return [{**EXAMPLE["options"][0], "label": first}, {**EXAMPLE["options"][1], "label": second}]

def at_time(seconds):
    """C0.3's timestamp of `seconds` (`clock.ts`), for a record's `at`."""
    return ts(seconds)

def record_at(record_id, seconds, **over):
    """A valid record's bytes under `record_id`, made at `seconds`, with no deadline and no default."""
    return raw(id=record_id, at=at_time(seconds), deadline=None, default=None, **over)

def declared_ctx(tmp_path):
    """A context and a spool under `tmp_path`, made: `sweep` takes the spool it is given."""
    spool = Spool(tmp_path / "spool")
    spool.path.mkdir()
    return make_ctx(tmp_path / "state"), spool

def put(spool, record_id, data):
    (spool.path / f"{record_id}.json").write_bytes(data)

def row_of(ctx, record_id):
    return ctx.db.execute("SELECT * FROM declarations WHERE id = ?", (record_id,)).fetchone()

def events(caplog):
    return [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]


def test_the_contracts_example_and_the_tools_own_record_are_valid(tmp_path):
    assert failure(raw(), ID) is None
    d = parse(raw(), ID)
    assert (d.ask, d.options, d.recommended, d.blocking, d.default, d.protected) == (
        "Push the ingest fix to origin/main now?", (("A", "Push now", "CI starts"), ("B", "Hold", "nothing changes")), "A", True, "B", True)
    assert d.deadline - d.at == 7200 and d.stated() == ("options", "recommended", "blocking", "deadline", "default", "protected")
    made = declare(tmp_path / "spool", ["--ask", "Ship it?"])                 # by tools/inbox-declare's own two functions
    assert failure((tmp_path / "spool" / (made["id"] + ".json")).read_bytes(), made["id"]) is None

def test_the_table_names_the_thirteen_keys_in_order():
    assert tuple(EXAMPLE) == KEYS and len(KEYS) == 13          # the contracts' example writes its keys in the table's order
    assert FAILURES == ("file", "json", "keys") + KEYS and MAX_BYTES == 8192 and FILES_A_TICK == 64

@pytest.mark.parametrize("what, data, expect", [
    ("over 8 KiB", raw(ask="x" * 500) + b" " * 8192, "file"), ("not UTF-8", b"\xff" + raw(), "file"),
    ("an empty file", b"", "json"), ("an array", b"[]\n", "json"), ("two values", raw() + raw(), "json"),
    ("no final line feed", raw()[:-1], "json"), ("two final line feeds", raw() + b"\n", "json"),
    ("a key missing", raw({k: v for k, v in EXAMPLE.items() if k != "risky"}), "keys"), ("a key more", raw(note="x"), "keys"),
    ("a key twice", raw().replace(b'{"v": 1,', b'{"v": 2, "v": 1,', 1), "keys"),
    ("v as true", raw(v=True), "v"), ("v as 2", raw(v=2), "v"),
    ("an id that is not the file's", raw(id="3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a15"), "id"), ("an upper-case id", raw(id=ID.upper()), "id"),
    ("at with no zone", raw(at="2026-11-12T22:20:05.412"), "at"), ("at that names no real time", raw(at="2026-13-40T22:20:05.412Z"), "at"),
    ("an empty session name", raw(tmux_session=""), "tmux_session"), ("a session name of 129", raw(tmux_session="x" * 129), "tmux_session"),
    ("a session name with a control", raw(tmux_session="a\x07b"), "tmux_session"),
    ("an ask of 501", raw(ask="x" * 501), "ask"), ("an ask of white space", raw(ask="   "), "ask"), ("an ask of two lines", raw(ask="a\nb"), "ask"),
    ("an ask the sanitizer changes", raw(ask="Use \u202egnp.exe now?"), "ask"),
    ("one option", raw(options=EXAMPLE["options"][:1], recommended=None, default=None), "options"),
    ("five options", raw(options=[{"letter": c, "label": c * 2, "consequence": None} for c in "ABCDE"]), "options"),
    ("letters out of order", raw(options=[{**EXAMPLE["options"][0], "letter": "B"}, EXAMPLE["options"][1]]), "options"),
    ("a label of 81", raw(options=labels("x" * 81, "Hold")), "options"), ("a label with a bar", raw(options=labels("Push|now", "Hold")), "options"),
    ("a label that begins with a slash", raw(options=labels("  /compact", "Hold")), "options"),
    ("a label that begins with a bang", raw(options=labels("!rm", "Hold")), "options"),
    ("a label of white space alone", raw(options=labels("   ", "Hold")), "options"),                           # ruling 14
    ("two labels equal once trimmed and squeezed", raw(options=labels("Push  now ", " Push now")), "options"),  # ruling 14
    ("a label the sanitizer changes", raw(options=labels("Push\u200b now", "Hold")), "options"),
    ("a consequence of 201", raw(options=[{**EXAMPLE["options"][0], "consequence": "x" * 201}, EXAMPLE["options"][1]]), "options"),
    ("a fourth key in an option", raw(options=[{**EXAMPLE["options"][0], "note": 1}, EXAMPLE["options"][1]]), "options"),
    ("an option's key twice", raw().replace(b'{"letter": "A",', b'{"letter": "B", "letter": "A",', 1), "options"),
    ("a recommendation outside the letters", raw(recommended="C"), "recommended"), ("blocking as a word", raw(blocking="yes"), "blocking"),
    ("a deadline before at", raw(deadline="2026-11-12T22:20:05.411Z"), "deadline"), ("a deadline 7 days and 1 ms on", raw(deadline="2026-11-19T22:20:05.413Z"), "deadline"),
    ("a default with no deadline", raw(deadline=None), "default"), ("a default outside the letters", raw(default="C"), "default"),
    ("protected as 1", raw(protected=1), "protected"), ("risky as null", raw(risky=None), "risky"), ("time_sensitive as a word", raw(time_sensitive="no"), "time_sensitive")])
def test_the_first_field_that_fails_is_named(what, data, expect):
    assert failure(data, ID) == expect, what

def test_a_deadline_exactly_7_days_on_and_a_record_with_no_options_are_valid():
    assert failure(raw(deadline="2026-11-19T22:20:05.412Z"), ID) is None
    assert failure(raw(options=[], recommended=None, default=None), ID) is None

@pytest.mark.parametrize("text, expect", [
    ("Push the **ingest** fix to `origin/main` now?", "Push the ingest fix to origin/main now?"),
    ("See [the plan](https://example.org/p) first", "See the plan first"), ("[t](u) and [v](w)", "t and v"),
    ("a\n\n  b\tc ", "a b c"), ("__init__ stays", "init stays"), ("*one* _two_", "*one* _two_"),
    ("[a]b](x)", "[a]b](x)"), ("[text](two words)", "[text](two words)"), ("[multi\nline](u)", "[multi line](u)"),
    ("[a](b))", "a)"), ("****", ""),
    ("_**_", "__"), ("*`*", "**")])       # one pass: what removing a mark leaves beside it is not removed again
def test_prose_text_is_c8_12s_three_steps(text, expect):
    assert prose_text(text) == expect

def test_word_for_word_folds_nothing_else():
    said = "The fix passes.\n\n**Push the ingest fix** to [origin/main](https://x.example/y) now?"
    assert holds_ask("Push the ingest fix to origin/main now?", said)
    assert not holds_ask("push the ingest fix to origin/main now?", said)      # case
    assert not holds_ask("Push the *ingest* fix to origin/main now?", said)    # a single asterisk is not folded
    assert not holds_ask("Push the ingest fix to origin/main now!", said)      # punctuation
    assert not holds_ask("**", said) and not holds_ask("` `", said)            # an ask that leaves nothing appears nowhere

def test_the_spool_lists_by_name_alone_in_name_order_and_a_missing_or_absent_one_is_empty(tmp_path):
    assert Spool(tmp_path / "none").names() == []
    assert (Spool(None).names(), Spool(None).read(ID), Spool(None).remove(ID)) == ([], None, None)   # no path: no file system
    ctx, spool = declared_ctx(tmp_path)
    for record_id in (IDS[2], IDS[0], IDS[1]):
        put(spool, record_id, record_at(record_id, CTX_NOW))
    (spool.path / f"{IDS[3]}.json").mkdir()                              # a directory under a record's name
    # hera's file systems fold case: the upper-case name is of an id that is none of the others
    for name in (f".{IDS[4]}.json.tmp", "notes.json", "ABCDEF01-0000-4000-8000-000000000000.json", f"{IDS[6]}.json.bak",
                 f"{IDS[7][:-1]}.json"):
        (spool.path / name).write_bytes(b"x")
    assert spool.names() == IDS[:4]                                      # by name alone: the directory is listed
    assert spool.read(IDS[3]) is None and spool.read(IDS[0]) == record_at(IDS[0], CTX_NOW)
    assert [d.id for d in sweep(ctx, spool, CTX_NOW)] == IDS[:3]
    row = row_of(ctx, IDS[3])
    assert (row["verdict"], row["reason"]) == ("dropped", "malformed")   # `file`: judged, though it cannot be removed
    sweep(ctx, spool, CTX_NOW + 5)                                       # and passed over from then on
    assert ctx.db.execute("SELECT COUNT(*) FROM declarations").fetchone()[0] == 1 and (spool.path / f"{IDS[3]}.json").is_dir()

def test_a_spool_that_cannot_be_listed_is_logged_once_and_listed_again(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    place = tmp_path / "spool"
    place.write_text("a file where the directory should be")
    spool = Spool(place)
    assert spool.names() == [] and spool.names() == []
    assert [e["event"] for e in events(caplog)] == ["declare.spool_unreadable"] and set(events(caplog)[0]) == {"at", "event"}
    place.unlink(); place.mkdir(); put(spool, IDS[0], record_at(IDS[0], CTX_NOW))
    assert spool.names() == [IDS[0]]
    (place / f"{IDS[0]}.json").unlink(); place.rmdir(); place.write_text("again")
    assert spool.names() == [] and [e["event"] for e in events(caplog)] == ["declare.spool_unreadable"] * 2   # once more, after a listing that worked

def test_sweep_drops_a_malformed_record_by_its_field_and_keeps_no_text(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, spool = declared_ctx(tmp_path)
    put(spool, ID, raw(ask="SECRET-ASK\nline two"))
    assert sweep(ctx, spool, CTX_NOW) == []
    row = row_of(ctx, ID)
    assert (row["verdict"], row["reason"], row["record"], row["item_id"], row["judged_at"]) == ("dropped", "malformed", None, None, CTX_NOW)
    assert not (spool.path / f"{ID}.json").exists()
    assert [(e["event"], e["id"], e["reason"], e["field"]) for e in events(caplog)] == [("declare.dropped", ID, "malformed", "ask")]
    assert "SECRET-ASK" not in caplog.text and "agentdeck_ares" not in caplog.text and "SECRET-ASK" not in json.dumps(dict(row))

@pytest.mark.parametrize("offset, waits", [(0, True), (-600, True), (-600.5, False), (60, True), (60.5, False)])
def test_a_record_out_of_its_time_is_expired_whenever_it_is_read(tmp_path, offset, waits):
    ctx, spool = declared_ctx(tmp_path)
    put(spool, IDS[0], record_at(IDS[0], CTX_NOW + offset))
    assert [d.id for d in sweep(ctx, spool, CTX_NOW)] == ([IDS[0]] if waits else [])
    assert (spool.path / f"{IDS[0]}.json").exists() is waits             # a waiting record is still its file
    if not waits:
        assert (row_of(ctx, IDS[0])["verdict"], row_of(ctx, IDS[0])["reason"]) == ("dropped", "expired")

def test_at_most_64_files_are_read_in_a_tick_in_name_order(tmp_path):
    ctx, spool = declared_ctx(tmp_path)
    for record_id in reversed(IDS):                                      # seventy records, written in no order
        put(spool, record_id, raw(id=record_id, v=2))                    # each malformed, so that each one read is judged
    assert sweep(ctx, spool, CTX_NOW) == []
    assert [row["id"] for row in ctx.db.execute("SELECT id FROM declarations ORDER BY id")] == IDS[:64]
    assert sorted(path.stem for path in spool.path.glob("*.json")) == IDS[64:]    # six files untouched until the next tick
    sweep(ctx, spool, CTX_NOW + 5)
    assert list(spool.path.glob("*.json")) == []

def test_a_judged_id_is_passed_over_though_its_file_stays_or_returns(tmp_path, monkeypatch):
    ctx, spool = declared_ctx(tmp_path)
    monkeypatch.setattr(Spool, "remove", lambda self, record_id: None)        # the file cannot be removed
    put(spool, ID, raw(v=2))
    sweep(ctx, spool, CTX_NOW); sweep(ctx, spool, CTX_NOW + 5)
    assert ctx.db.execute("SELECT COUNT(*) FROM declarations").fetchone()[0] == 1
    put(spool, ID, raw())                                                      # written again under the same id, valid this time
    assert sweep(ctx, spool, CTX_NOW + 10) == [] and judged(ctx.db, ID)

def test_sweep_returns_the_waiting_records_by_at_then_id(tmp_path):
    ctx, spool = declared_ctx(tmp_path)
    for record_id, offset in ((IDS[0], 3), (IDS[1], 1), (IDS[2], 1), (IDS[3], 0)):
        put(spool, record_id, record_at(record_id, CTX_NOW + offset))
    assert [d.id for d in sweep(ctx, spool, CTX_NOW + 5)] == [IDS[3], IDS[1], IDS[2], IDS[0]]

def test_a_dropped_rows_30_days_and_an_accepted_rows_closed_item(tmp_path):
    ctx, spool = declared_ctx(tmp_path)
    put(spool, IDS[0], raw(id=IDS[0], v=2)); sweep(ctx, spool, CTX_NOW)       # dropped at CTX_NOW
    item = put_item(ctx.db, {**blank_item("ask:" + IDS[1], "poll", "declared"), "stream": "rest"}, CTX_NOW, ctx.tag_key)
    with txn(ctx.db):                                                         # an accepted record's row, as Task 7a writes one
        ctx.db.execute("INSERT INTO declarations (id, session_id, at, verdict, item_id, judged_at, record) "
                       "VALUES (?, ?, ?, 'item', ?, ?, ?)", (IDS[1], ARES, CTX_NOW, item["id"], CTX_NOW, json.dumps(EXAMPLE)))
    month = 30 * 86400
    prune(ctx.db, CTX_NOW + month - 1); assert row_of(ctx, IDS[0]) is not None
    prune(ctx.db, CTX_NOW + month + 1); assert row_of(ctx, IDS[0]) is None and row_of(ctx, IDS[1]) is not None   # its item is still open
    put_item(ctx.db, close(item, "resolved_elsewhere", "session_ended", CTX_NOW + month + 2, ctx.cfg.tz), CTX_NOW + month + 2, ctx.tag_key)
    prune(ctx.db, CTX_NOW + month + 3); assert row_of(ctx, IDS[1]) is None
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_declarations_read.py -q`
Expected: FAIL with `ModuleNotFoundError: agent_inbox.readers.declarations`.

- [ ] **Step 3: Implement**

- `failure`: `file` for more than `MAX_BYTES` bytes or bytes that are not UTF-8; `json` for text that is not one JSON object followed by exactly one line feed (the text ends with one `\n` and not two, and what stands before it parses as one object; a `RecursionError` is `json`); `keys` for a key of the record's own given twice or a set of keys that is not the thirteen; then the first of `KEYS` whose value fails, a failure inside `options`, a key given twice there among it, as `options`. The bounds are C8.12's table: types exact; `id` a lowercase UUID v4 and the file's; `at` and `deadline` C0.3's timestamp, `YYYY-MM-DDTHH:MM:SS.mmmZ`, a real time; "one line" as `tools/inbox-declare`'s `one_line` reads it (no character of the categories Cc and Cs, no U+2028, no U+2029); a label 1 to 80 characters, one line, no bar, not white space alone, its first character that is not white space neither `!` nor `/`, no two labels equal under `" ".join(label.split())`; the ask and every label equal to `sanitize.sanitize` of themselves; `deadline` after `at` and at most 7 days after it; `default` `null` unless `deadline` is given.
- `prose_text` is the contracts' code, its middle step in one pass as the director's line is: `text = re.sub(r"\[([^\]\n]+)\]\([^\s)]+\)", r"\1", text)`, then ``" ".join(re.sub(r"\*\*|__|`", "", text).split())``. One pass and three passes differ (`_**_` leaves `__` in one, nothing in three), and the two vectors added to the table tell them apart. `holds_ask(ask, other)`: `found = prose_text(sanitize(ask))`; true when `found` is not empty and stands in `prose_text(sanitize(other))`. The vectors' results were worked from those three steps; before committing, the implementer reads the director's own function, `git -C ~/.local/share/agent-deck/conductor show <AGENT_INBOX_DIALOG_COMMIT>:director/direct_threads.py` (a read; `prose_text`), and where one vector would differ under it he stops and reports the vector, and changes neither.
- `Spool.names` lists the directory at each call, by name alone: a directory, a FIFO or a link named `<uuid>.json` is listed like a file. A `FileNotFoundError` is an empty spool; any other `OSError` is logged once, `declare.spool_unreadable`, until a listing succeeds again, and gives `[]`. `Spool.read` opens as `readers.stewards._read_regular` does, so a FIFO is never waited on, and gives `None` for anything but a regular file. A `Spool(None)` returns `[]`, `None` and `None` before it touches anything.
- `sweep`: over `spool.names()`, the ids already judged are passed over, their files removed again; of the rest the first `FILES_A_TICK` are read; one that `read` gives `None` for is dropped `malformed` with the field `file`, and its id is then a judged one, passed over at every later tick though the entry cannot be removed; `failure` names a malformed one, dropped with its field; one whose `at` is more than `AHEAD_S` after `now` or more than `WAIT_S` before it is dropped `expired`; the rest are returned by `(at, id)`. `drop` writes the row (`verdict` `dropped`, `reason`, `session_id` when known, `at` from the record or `now` for one that could not be read, no record), removes the file, and logs `declare.dropped` with the id, the reason and, for `malformed`, the field.
- `store.prune` removes a `declarations` row 30 days after `judged_at`: a dropped one then, an accepted one only when its `item_id` names no item that is still open (`open_items`' reading).

- [ ] **Step 4: Run to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_declarations_read.py tests/test_store.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: a declaration is validated field by field, read from hera's spool, and judged once`. Paths: the files above.

### Task 7a: Binding, waiting, and the session's next response: the `ask:` item (G-20, the verdict)

Task 7 is three tasks, each with its own test file and its own commit: 7a, a record bound, waiting and judged by a completed response, and the `ask:` item; 7b, a declaration with no options on its session's chat; 7c, the cap.

**Files:**
- Modify: `agent_inbox/declared.py` (the mixin `Declared`, `reading`), `agent_inbox/shape/declared.py` (`shape_ask`), `agent_inbox/engine.py` (`class Engine(Withdrawal, Declared)`, `__init__`, `_tick`), `agent_inbox/sources.py` (`Sources.output`, `Sources.identity`, `Sources.spool`; `LiveSources`), `agent_inbox/readers/transcripts.py` (`identity_for`, `Transcripts.identity`), `agent_inbox/executors/conductor.py` (`_identity`, now a call of `identity_for`), `tests/fakes.py` (`FakeSources`: `outputs`, `identities`, `transcripts`, `spool`), `tests/helpers.py` (`fixture_sources`), `tests/test_engine_register.py` (`live`)
- Test: `tests/test_declared_accept.py` (new)

**Interfaces:**
- Consumes: `sweep`, `drop`, `Declaration`, `Spool`, `spool_dir`, `holds_ask` (Task 6); `sources.read_output`, `Output`; `launch.call_launcher`; `shape.escapes.session_chat_escape`; `shape.risk.assess`; `model.blank_item`, `option`; `catalog.is_positron`.
- Produces:

```python
# agent_inbox/declared.py
WAITING_MOST = 4
QUESTION_PACE_S = 10.0

@dataclass(frozen=True)
class Reading:
    kind: str                      # "completed", "pending" or "nothing"
    request_id: str | None = None
    message_id: str | None = None
    body: str | None = None

def reading(result: dict) -> Reading

class Declared:                    # mixed into the engine, as Withdrawal is
    def _declared_begin(self) -> None                              # what the mixin keeps between ticks, made empty
    async def _judge_declarations(self, snap: Snapshot) -> None    # one tick's judging of hera's spool

# agent_inbox/shape/declared.py
def shape_ask(d: Declaration, *, session: Session, since: float, body: str, positron_hosts: tuple[str, ...], bound: bool, capped: bool) -> dict

# agent_inbox/sources.py: three reads more, on the protocol, on LiveSources and on FakeSources
async def Sources.output(self, session: Session, known: str | None) -> Output      # `sources.read_output`, by the sources' runner
async def Sources.identity(self, session: Session) -> dict | None                  # the launcher's `identity` for the session; None while no copy is approved or the launcher fails
def Sources.spool(self) -> Spool                                                   # the spool these sources read: the engine never names one

# agent_inbox/readers/transcripts.py
async def identity_for(cfg: Config, run, copy_dir: Path, session: Session) -> dict | None    # what `executors.conductor._identity` did, for any caller
async def Transcripts.identity(self, session: Session) -> dict | None                        # from the copy that `copy_dir()` names; None while it names none
```

`reading` is **the one place that says what a `question` read means for a declared question**, and the one function to change if a Pi or Codex questionnaire turns out to report otherwise than C8.12 assumes (ruling 13; the coordinator could not stage that read): `completed` with text `request_id`, `message_id` and `body` is `Reading("completed", ...)`; `pending` is `Reading("pending")`; `held`, a launcher's failure, and anything else are `Reading("nothing")`.

- [ ] **Step 1: Write the failing tests** (`tests/test_declared_accept.py`)

Tasks 7b to 10 import this file's helpers.

```python
# Test helpers
ARGV = ["--ask", "Push the ingest fix to origin/main now?", "--option", "A|Push now|CI starts", "--option", "B|Hold|nothing changes",
        "--recommended", "A", "--blocking", "--deadline", "2h", "--default", "B", "--protected"]       # C8.12's sentence
ASK = ARGV[1]
BODY = "The fix passes the ingest suite, and main has not moved since I rebased.\n\nPush the ingest fix to origin/main now?"
SESSIONS = {s.id: s for s in (parse_session(r, "hera", None) for r in json.loads((FIXTURES / "catalog_list.json").read_text()))}
TRON = "9b8a7c6d-1794005000"                   # the fixture's other session of hera's own, in the group Positron
HERA_UP = {"hera": HostState(True, 0.0, CTX_NOW)}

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
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_declared_accept.py -q`
Expected: FAIL (`FakeSources.__init__() got an unexpected keyword argument 'spool'`).

- [ ] **Step 3: Implement**

- **The sources.** `Sources` gains `output`, `identity` and `spool`. `LiveSources.__init__` takes `spool: Path | None = None` after `run` and keeps `Spool(spool_dir(cfg) if spool is None else spool)`; `server.py` passes nothing. `LiveSources.output` is `read_output(self._cfg, self._run, session, known)`, and `LiveSources.identity` is `self._transcripts.identity(session)`. `FakeSources.__init__` takes `spool: Path | None = None` and keeps `Spool(spool)`, which with no path touches no file system; it gains `outputs: dict[str, Output]`, `identities: dict[str, dict | None]` and `transcripts: dict[str, dict]`, each empty. `FakeSources.output` gives `self.outputs.get(session.id, Output("failed"))` and appends `("output", session.id, known)` to `calls`. `FakeSources.identity` gives `self.identities.get(session.id, {"session": session.id, "thread": "thread-" + session.id, "tool": session.tool})` and appends `("identity", session.id)`; a test sets `identities[ARES] = None` for a launcher that failed. `FakeSources.question` gives `self.transcripts.get(identity.get("session"), self.transcript)`, recorded as before, so that two sessions can say different things; a test that sets no `transcripts` reads as it did.
- **No test's engine reaches the home.** `helpers.fixture_sources` passes `spool=ctx.cfg.state_dir / "declarations"`, and `tests/test_engine_register.py`'s `live` passes `spool=tmp_path / "declarations"`: with those two, no `LiveSources` of the suite is made over a production configuration without a spool of its own (`grep -n 'LiveSources(' tests/` shows these two and no other; a third found there is given one the same way).
- **The identity as a read.** `readers.transcripts.identity_for(cfg, run, copy_dir, session)` is the body of `executors.conductor._identity`, moved with `_where` and its log `conductor.no_identity`: the launcher's `identity` with `{"where": <local/ or remote/ and the title>, "session": {"id": session.id}}`, `None` when the launcher fails or names another session. `conductor._identity(ctx, copy_dir, session)` becomes `identity_for(ctx.cfg, ctx.run, copy_dir, session)`, and a send behaves as before. `Transcripts.identity(session)` calls it with the copy that `self._copy_dir()` names and gives `None` while that names none. It never calls `writable_copy`: a read has no write path to pause, as no transcript read has one.
- **The engine.** `Engine` gains the mixin; `__init__` calls `self._declared_begin()`, which makes `self._outputs: dict[str, Output]`, each session's last `read` Output, and `self._question_at: dict[str, float]`, the time of each session's last `question` read. Both are in memory and cost nothing to lose but a read. The engine never calls `spool_dir`: `Declared` reads `self.sources.spool()` at each tick. In `_tick`, `await self._judge_declarations(snap)` stands right after the `_register_cards` block, whether or not the router's store was read, and before `_register_steward_questions`, in a guard that logs `engine.declarations_failed`.
- **`_judge_declarations`.** Every time it judges is `snap.now`: `waiting = sweep(self.ctx, spool, snap.now)`, the 10 s pace, each row's `judged_at`, each item's write. While hera's last listing failed (`snap.hosts.get("hera")` absent or not reachable) nothing more is done. Each waiting record is bound: the sessions of hera's own listing (`remote is None`) whose `tmux_session` is the record's, not `stopped` and not `archived`; none or more than one, `unbound`; one that `conductor_name` names, `conductor`. Of each session's bound records, taken by `(at, id)`, those past the fourth are dropped `too_many`, the latest `at` first. Then for each session with records still waiting: `out = await self.sources.output(session, <the version of the Output kept for the session, or None>)`; an `unchanged` answer is the Output kept; a `read` is kept in its place; one with no `timestamp`, or `failed` or `unconfirmed`, proves nothing. The records the response can decide are those whose `at <= out.timestamp`; with none, no further read is made. For them the identity and one `question` read are made together, at most once in `QUESTION_PACE_S` for the session, a failed identity counting as the read made: `identity = await self.sources.identity(session)`, then `self.sources.question(identity, session.tool)`. It decides only when `reading(...)` is `completed` and its body holds the response (`" ".join(out.content.split()) in " ".join(body.split())`). Then, of those records, the ones whose ask the body holds word for word (`holds_ask`) are candidates: the one with the latest `at`, ties the greater id, is accepted, and every other decidable record of the session is dropped `not_asked`; with no candidate, all of them are.
- **Acceptance**, in one transaction: the row of `declarations` (`verdict`, `session_id`, `item_id`, `judged_at`, `record` `d.as_json()`, and `response` `{"timestamp", "request_id", "message_id", "content_version", "content_sha256"}`, the last the SHA-256 of `out.content` only where the read carried no version, else `None`); the item; the file removed; `log_event("declare.accepted", id=d.id, session=session.id, verdict=<the verdict>, **dict.fromkeys(d.stated(), True))`. With options the item is `shape_ask(..., capped=False)`, stored through `self._store`: the cap is Task 7c's, and until it lands a declaration is taken as it states. With none, the record is left to wait in this task, by one line that Task 7b replaces with the chat's acceptance.
- **`shape_ask`** is C8.12's table, field for field: options `option(letter, sanitize(label), sanitize(consequence) or None, recommended=letter == d.recommended, enabled=True)`; `since` `ts(since)`; `context` the body, `context_format` `markdown`; `positron` by `is_positron(session, session.host, positron_hosts)`; `escapes.chat` `session_chat_escape(True, bound)`, and `reply`, `more` and `drop` `None`; `blocking` `{"value": d.blocking, "how": "declared" if d.blocking else None, "blocks": None}`; `risk` `assess(ask=..., options=..., command=None, context=None, floor=..., floor_rule=...)`, over the ask and the options' labels and descriptions alone as the table says, with the floor `("protected", "declared-protected")` for `protected`, else `("risky", "declared-risky")` for `risky`, else routine; `deadline` `ts(d.deadline)` or `None`; `default` `{"text": <the default option's label>, "by_text": None}` or `None`; `time_sensitive` `{"value": True, "how": "declared"}` only when declared and not `capped`; `stream` by `lifecycle.stream_of`.

- [ ] **Step 4: Run to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_declared_accept.py tests/test_declarations_read.py tests/test_engine_register.py tests/test_conductor_route.py tests/test_launcher.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: a declared question is accepted only when its session asks it word for word`. Paths: the files above.

### Task 7b: No options: the session's chat becomes the declared question (G-20, the chat)

**Files:**
- Modify: `agent_inbox/declared.py` (`Declared._accept_chat`, `standing`, `end`), `agent_inbox/shape/declared.py` (`decorate_chat`, `undecorate`, `overlay`), `agent_inbox/engine.py` (`_store`), `agent_inbox/notify/policy.py` (`arrive_again`)
- Test: `tests/test_declared_chat.py` (new)

**Interfaces:**
- Consumes: Task 7a's `Declared`, its acceptance and its test helpers; `executors.conductor.made_chat`, `empty`, `following`; `model.blank_message`; `store.put_message`, `newest_message`; `lifecycle.reopen`, `stream_of`; `shape.risk`'s levels.
- Produces:

```python
# agent_inbox/declared.py
def standing(db: sqlite3.Connection, item_id: str) -> sqlite3.Row | None   # the accepted declaration that stands on the item: verdict item, card or chat, `ended_at` NULL, the newest by judged_at
def end(db: sqlite3.Connection, declaration_id: str, now: float, *, winner: dict | None = None) -> None   # `ended_at` set, and the winner kept as JSON; in the caller's transaction

# agent_inbox/shape/declared.py
PRIOR = ("shape", "blocking", "time_sensitive", "deadline", "risk")        # what a declaration changes on a chat, kept from before it
def decorate_chat(chat: dict, d: Declaration, *, capped: bool) -> dict
def undecorate(item: dict, prior: dict) -> dict                    # the item with each of PRIOR as `prior` holds it, and, for an item in the stream, the run its blocking then gives
def overlay(item: dict, row: sqlite3.Row | None) -> dict           # the item as the declaration that stands on it decorates it; `item` itself for none

# agent_inbox/notify/policy.py
def arrive_again(db: sqlite3.Connection, item_id: str) -> None     # the item's row of `ha_arrivals` removed, in the caller's transaction
```

- [ ] **Step 1: Write the failing tests** (`tests/test_declared_chat.py`)

```python
# Test helpers
from tests.test_declared_accept import (ARES, HERA_UP, SESSIONS, declare, message_count, page_pass, said, scene, tick_at,
                                        verdict_of)

CHAT = f"chat:{ARES}"
CANARY = ["--ask", "Which host should take the canary?"]
SAID = "Two are free.\n\nWhich host should take the canary?"
PLAIN = {"value": False, "how": None, "blocks": None}

def accepted_chat(tmp_path, *flags):
    """A declaration with no options and `flags`, declared at CTX_NOW, said at CTX_NOW + 4 and accepted by a tick at
    CTX_NOW + 5: the scene and the record. The response is kept at version v1, request r1, message m1."""
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, [*CANARY, *flags], now=CTX_NOW)
    said(sources, SAID, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)
    return ctx, engine, sources, spool, made


def test_no_options_makes_the_sessions_chat_the_declared_question(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")
    chat = get_item(ctx.db, CHAT)
    assert (chat["shape"], chat["blocking"], chat["stream"]) == ("declared", {"value": True, "how": "declared", "blocks": None}, "blocking")
    assert (chat["time_sensitive"], chat["deadline"], chat["chat"]["turn"]) == ({"value": False, "how": None}, None, "john")
    source_key, message = newest_message(ctx.db, CHAT, "agent")
    assert (message["text"], message["format"], message["ask"], message["at"]) == (SAID, "markdown", CANARY[1], ts(CTX_NOW + 4))
    assert source_key == "declared:" + made["id"]
    row = verdict_of(ctx, made["id"])
    assert (row["verdict"], row["item_id"], row["ended_at"]) == ("chat", CHAT, None) and open_ids(ctx) == [CHAT]
    prior = json.loads(row["prior"])
    assert set(prior) == set(PRIOR) and (prior["shape"], prior["blocking"], prior["deadline"]) == ("derived", PLAIN, None)
    assert standing(ctx.db, CHAT)["id"] == made["id"] and not (spool.path / (made["id"] + ".json")).exists()

def test_a_declaration_that_says_neither_leaves_the_chat_out_of_the_blocking_run(tmp_path):
    ctx, *_ = accepted_chat(tmp_path)
    chat = get_item(ctx.db, CHAT)
    assert (chat["shape"], chat["blocking"], chat["stream"]) == ("declared", PLAIN, "rest")

def test_a_deadline_time_sensitivity_and_a_declared_floor_show_on_the_chat(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--deadline", "1h", "--risky", "--time-sensitive")
    chat = get_item(ctx.db, CHAT)
    assert (chat["deadline"], chat["time_sensitive"]) == (made["deadline"], {"value": True, "how": "declared"})
    assert (chat["risk"]["level"], chat["risk"]["rule"]) == ("risky", "declared-risky")

def test_the_decoration_survives_the_engines_next_shaping_of_the_chat(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")
    chat = get_item(ctx.db, CHAT)
    prior = json.loads(verdict_of(ctx, made["id"])["prior"])
    reshaped = undecorate(chat, prior)                           # the chat as any shaper would give it, knowing no declaration
    assert (reshaped["shape"], reshaped["stream"]) == ("derived", "rest")
    again = engine._store(reshaped, chat, CTX_NOW + 6)           # the engine's one write: the overlay decorates it again
    assert (again["shape"], again["blocking"], again["stream"]) == ("declared", {"value": True, "how": "declared", "blocks": None}, "blocking")
    for t in (10, 15):                                           # and through its own ticks
        tick_at(ctx, engine, sources, CTX_NOW + t)
    assert get_item(ctx.db, CHAT)["shape"] == "declared"
    assert json.loads(verdict_of(ctx, made["id"])["prior"]) == prior    # what stood before it is kept once, never the decorated chat's

def test_a_page_that_came_first_is_the_declared_message(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, [*CANARY, "--blocking"], now=CTX_NOW)
    page_pass(sources, where="local/ares-pipeline", question=CANARY[1], at=CTX_NOW + 5)
    tick_at(ctx, engine, sources, CTX_NOW + 6)                   # the scanner's page is folded into the chat (CC-9); no output yet
    assert message_count(ctx, CHAT, "agent") == 1 and verdict_of(ctx, made["id"]) is None
    sources.state_changed = False
    said(sources, SAID, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 11)
    chat = get_item(ctx.db, CHAT)
    assert message_count(ctx, CHAT, "agent") == 1 and newest_message(ctx.db, CHAT, "agent")[1]["format"] == "pane"   # no message added
    assert (chat["shape"], chat["stream"], verdict_of(ctx, made["id"])["verdict"]) == ("declared", "blocking", "chat")

def test_a_page_read_before_the_response_is_not_that_questions(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    page_pass(sources, where="local/ares-pipeline", question="An earlier question?", at=CTX_NOW - 9)
    tick_at(ctx, engine, sources, CTX_NOW - 8)                   # folded before the response that asks
    sources.state_changed = False
    made = declare(spool.path, CANARY, now=CTX_NOW)
    said(sources, SAID, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert message_count(ctx, CHAT, "agent") == 2 and newest_message(ctx.db, CHAT, "agent")[1]["text"] == SAID

def test_each_declaration_that_makes_a_chat_notify_is_an_arrival_of_its_own(tmp_path):
    ctx, posts = ha_ctx(tmp_path)                                # the notifier on, its posts recorded
    sources = FakeSources(now=CTX_NOW, sessions=dict(SESSIONS), hosts=dict(HERA_UP), stewards={}, spool=tmp_path / "spool")
    engine = Engine(ctx, sources)
    notified = lambda: [p for p in posts if p["op"] == "notify" and p.get("tag") == get_item(ctx.db, CHAT)["tag"]]
    for n in range(2):
        t = CTX_NOW + 100 * n
        declare(sources.spool().path, [*CANARY, "--blocking"], now=t)
        said(sources, SAID, at=t + 4, version=f"v{n}", request=f"r{n}", message=f"m{n}"); tick_at(ctx, engine, sources, t + 5)
        assert ctx.db.execute("SELECT COUNT(*) FROM ha_arrivals WHERE item_id = ?", (CHAT,)).fetchone()[0] == 0   # an arrival again
        ha_due(ctx)                                              # 20 s on: it falls due, and is posted under the chat's tag
        assert len(notified()) == n + 1

def test_a_declaration_that_says_neither_is_no_arrival(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    sources = FakeSources(now=CTX_NOW, sessions=dict(SESSIONS), hosts=dict(HERA_UP), stewards={}, spool=tmp_path / "spool")
    engine = Engine(ctx, sources)
    declare(sources.spool().path, CANARY, now=CTX_NOW)
    said(sources, SAID, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5); ha_due(ctx)
    assert get_item(ctx.db, CHAT)["shape"] == "declared" and posts == []          # C7.8: it notifies nothing

def test_a_second_declaration_on_a_chat_ends_the_first_and_takes_its_prior(tmp_path):
    ctx, engine, sources, spool, first = accepted_chat(tmp_path, "--blocking")
    second = declare(spool.path, ["--ask", "And which one after that?", "--blocking"], now=CTX_NOW + 20)
    said(sources, "Noted.\n\nAnd which one after that?", at=CTX_NOW + 24, version="v2", request="r2", message="m2")
    tick_at(ctx, engine, sources, CTX_NOW + 25)
    one, two = verdict_of(ctx, first["id"]), verdict_of(ctx, second["id"])
    assert (one["ended_at"], two["ended_at"], standing(ctx.db, CHAT)["id"]) == (CTX_NOW + 25, None, second["id"])
    assert json.loads(two["prior"]) == json.loads(one["prior"]) and json.loads(two["prior"])["blocking"] == PLAIN
    chat = get_item(ctx.db, CHAT)                                # never the decorated chat's fields: undecorated, it blocks nothing
    assert (undecorate(chat, json.loads(two["prior"]))["shape"], undecorate(chat, json.loads(two["prior"]))["blocking"]) == ("derived", PLAIN)
    assert message_count(ctx, CHAT, "agent") == 2 and chat["shape"] == "declared"
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_declared_chat.py -q`
Expected: FAIL (the record with no options waits; `chat:<ARES>` is not stored).

- [ ] **Step 3: Implement**

- **`_accept_chat`**, in place of Task 7a's line that left such a record waiting, in the acceptance's one transaction. The chat is the stored `chat:<session>`, as the catalog's row of its session now has it (`executors.conductor.following`), or one made as `made_chat` and `empty` make one when the store holds none. **Where a declaration already stands on the chat** (`standing(db, chat["id"])`), it is ended first: the chat is undecorated with that row's `prior`, `end(db, <its id>, snap.now)`, and the new row's `prior` is that same `prior`, never the decorated chat's fields. Otherwise `prior` is the chat's own `{key: chat[key] for key in PRIOR}` as they stood. Unless the page came first (the chat's newest agent message has `format` `pane`, is kept with its page's key, and its `at`, the page's first read, is at or after `out.timestamp`), the response joins the chat as the agent's message (`text` the `question` read's body, `format` `markdown`, `ask` the declared ask, `at` `ts(out.timestamp)`, source key `declared:<id>`), the chat John's turn and back in the stream (`lifecycle.reopen` where it had left it). Then the row (`verdict` `chat`, `item_id` the chat's, `prior` as JSON, and what Task 7a's row holds), the chat stored through `self._store`, which decorates it, the file removed and `declare.accepted` logged. Where the declaration says `--blocking` or `--time-sensitive`, `policy.arrive_again(db, chat["id"])`.
- **`decorate_chat(chat, d, capped=...)`**: C8.12's bullets. `shape` `declared`; `blocking` `{"value": d.blocking, "how": "declared" if d.blocking else None, "blocks": None}`; `time_sensitive` `{"value": True, "how": "declared"}` when declared and not `capped`, else `{"value": False, "how": None}`; `deadline` `ts(d.deadline)` or `None`; `risk` raised to the declared floor as a card's is in Task 8 (`protected` then `risky`; a higher level of the chat's own stands with its own rule, an equal one names the declared rule); and, for a chat in the stream, `stream` as its blocking then gives it (`lifecycle.stream_of`). `undecorate(item, prior)` puts back each of `PRIOR` and, for an item in the stream, the run its blocking then gives; an item out of the stream stays out of it.
- **`overlay(item, row)`** returns `item` itself for no row, and for a `chat:` item `decorate_chat(item, from_json(json.loads(row["record"])), capped=bool(row["capped"]))` (Task 8 adds the card's branch). **`Engine._store`** calls `item = overlay(item, standing(self.ctx.db, item["id"]))` before it writes an item whose id begins `chat:` (and from Task 8 `qna:`), so that every shaping the engine stores carries the decoration and no shaper learns of declarations. A chat's `prior` is taken once, at acceptance, from the chat before any decoration; nothing takes it from a stored, decorated chat.
- **`standing`** reads `declarations` for the item: `verdict` `item`, `card` or `chat`, `ended_at` NULL, the newest by `judged_at`. **`end`** sets `ended_at` and `winner`. Nothing in this task ends a declaration but a second one's acceptance: the four ways a declared chat's question ends are Task 9's.
- **`policy.arrive_again`** deletes the item's row of `ha_arrivals`, so that the notifier's next step sees the chat arrive as one that notifies (C8.12: "an arrival of its own"), with the 20 s debounce and new nonces as for any arrival.
- The capped flag is `False` here, as in Task 7a, until Task 7c.

- [ ] **Step 4: Run to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_declared_chat.py tests/test_declared_accept.py tests/test_engine_register.py tests/test_session_chats.py tests/test_policy.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: a declaration with no options makes its session's chat the declared question`. Paths: the files above.

### Task 7c: The cap: one time-sensitive declared item of a session at a time (G-20; ruling 11)

**Files:**
- Modify: `agent_inbox/declared.py` (`capped`, and the two acceptances' use of it)
- Test: `tests/test_declared_cap.py` (new)

**Interfaces:**
- Consumes: Tasks 7a and 7b's acceptances, which pass `capped=False`; `shape_ask` and `decorate_chat`'s `capped`; `store.IN_FLIGHT_STATES`.
- Produces: `declared.capped(db: sqlite3.Connection, session_id: str) -> bool`: an open item of the session is time-sensitive by declaration. It is the one function ruling 11 names to reverse.

- [ ] **Step 1: Write the failing tests** (`tests/test_declared_cap.py`)

```python
# Test helpers
from tests.test_declared_accept import ARES, TRON, declare, events, said, scene, tick_at, verdict_of

TS = ["--option", "A|Now", "--option", "B|Later", "--time-sensitive", "--blocking"]
DECLARED = {"value": True, "how": "declared"}
NOT = {"value": False, "how": None}

def accept(ctx, engine, sources, spool, argv, n):
    """One more declaration of ARES's, its n-th: declared at CTX_NOW + 20 n, said 4 s later, judged a second after that."""
    t = CTX_NOW + 20 * n
    made = declare(spool.path, argv, now=t)
    said(sources, "So.\n\n" + argv[1], at=t + 4, version=f"v{n}", request=f"r{n}", message=f"m{n}")
    tick_at(ctx, engine, sources, t + 5)
    return made


def test_the_cap_takes_a_second_time_sensitive_declaration_without_it(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, engine, sources, spool = scene(tmp_path)
    one = accept(ctx, engine, sources, spool, ["--ask", "First?", *TS], 0)
    two = accept(ctx, engine, sources, spool, ["--ask", "Second?", *TS], 1)
    first, second = (get_item(ctx.db, "ask:" + record["id"]) for record in (one, two))
    assert first["time_sensitive"] == DECLARED and first["state"] == "open"
    assert second["time_sensitive"] == NOT and second["blocking"] == {"value": True, "how": "declared", "blocks": None}   # everything else as declared
    assert (verdict_of(ctx, one["id"])["capped"], verdict_of(ctx, two["id"])["capped"]) == (0, 1)
    assert [(e["id"], e["session"]) for e in events(caplog) if e["event"] == "declare.capped"] == [(two["id"], ARES)]
    read, _ = mark_read(first, CTX_NOW + 30, ctx.cfg.tz, noise=False)
    put_item(ctx.db, read, CTX_NOW + 30, ctx.tag_key)            # marked read: it counts no more
    three = accept(ctx, engine, sources, spool, ["--ask", "Third?", *TS], 2)
    assert get_item(ctx.db, "ask:" + three["id"])["time_sensitive"] == DECLARED

@pytest.mark.parametrize("state, counts", [("open", True), ("uncertain", True), ("held", True), ("sending", True),
                                           ("awaiting_confirmation", True), ("marked_read", False), ("answered", False),
                                           ("resolved_elsewhere", False)])
def test_which_items_count_as_open_for_the_cap(tmp_path, state, counts):
    ctx = make_ctx(tmp_path)
    item = {**blank_item("ask:3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a14", "poll", "declared"), "time_sensitive": DECLARED, "state": state}
    item["asker"]["session_id"] = ARES
    item["stream"] = stream_of(item)                             # in the unread stream, or out of it, as its state gives
    put_item(ctx.db, item, CTX_NOW, ctx.tag_key)
    assert capped(ctx.db, ARES) is counts and capped(ctx.db, TRON) is False

def test_time_sensitivity_that_no_declaration_gave_caps_nothing(tmp_path):
    ctx = make_ctx(tmp_path)
    item = {**blank_item("stq:nix-steward:nix-4", "poll", "steward"), "time_sensitive": {"value": True, "how": "steward-record"}}
    item["asker"]["session_id"] = ARES
    item["stream"] = stream_of(item)
    put_item(ctx.db, item, CTX_NOW, ctx.tag_key)
    assert capped(ctx.db, ARES) is False

def test_a_time_sensitive_chat_caps_the_sessions_next_declaration(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    accept(ctx, engine, sources, spool, ["--ask", "Which host first?", "--time-sensitive"], 0)     # no options: on the chat
    assert get_item(ctx.db, f"chat:{ARES}")["time_sensitive"] == DECLARED
    two = accept(ctx, engine, sources, spool, ["--ask", "Second?", *TS], 1)
    assert get_item(ctx.db, "ask:" + two["id"])["time_sensitive"] == NOT

def test_a_second_chat_declaration_is_capped_by_the_first_though_it_ends_it(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    accept(ctx, engine, sources, spool, ["--ask", "Which host first?", "--time-sensitive"], 0)
    two = accept(ctx, engine, sources, spool, ["--ask", "And then which?", "--time-sensitive", "--blocking"], 1)
    chat = get_item(ctx.db, f"chat:{ARES}")                      # the cap is judged before the first is ended (C8.12)
    assert (chat["time_sensitive"], chat["blocking"]["value"], verdict_of(ctx, two["id"])["capped"]) == (NOT, True, 1)
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_declared_cap.py -q`
Expected: FAIL with `ImportError: cannot import name 'capped'`.

- [ ] **Step 3: Implement**

`capped(db, session_id)`: an item whose `asker.session_id` is the session's, in the unread stream (`stream` not NULL) or `held`, `sending` or `awaiting_confirmation`, whose `time_sensitive.how` is `declared`: an `ask:` item, a decorated card or the session's chat (C8.12, "Which items count as open"). One marked read does not count, nor one that left the stream any other way.

Both acceptances judge it first in their transaction, against the store as it then stands, before the acceptance ends or supersedes anything: `capped_now = d.time_sensitive and capped(db, session.id)`. It is given to `shape_ask` and kept in the row's `capped`, which `overlay` reads for a chat and, from Task 8, a card; when it is true, `log_event("declare.capped", id=d.id, session=session.id)`.

- [ ] **Step 4: Run to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_declared_cap.py tests/test_declared_accept.py tests/test_declared_chat.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: at most one open declared item of a session is time-sensitive`. Paths: the files above.

### Task 8: Beside a native menu the card is decorated, and one wait makes one row (G-20, the menu and the scanner's sight)

**Files:**
- Modify: `agent_inbox/declared.py` (`_judge_declarations`, which now calls the cards first; `_judge_by_cards`, `_takes_page`, `_supersede_prose_cards`), `agent_inbox/shape/declared.py` (`decorate_card`, `overlay`'s card branch), `agent_inbox/engine.py` (`_register_pages`, `_register_card`, `_store`), `agent_inbox/health.py` (`_held_pages`, `_held_first_in`)
- Test: `tests/test_declared_cards.py` (new), `tests/test_health.py`

**Interfaces:**
- Consumes: Tasks 7a to 7c's `Declared`, `standing`, `end`, `capped`, `overlay`; `norm_declared`, `holds_ask`; the stored `qna:` item's `source`, `form`, `options`, `native.router_id`; `RouterRow.created`; `Withdrawal._close`; `lifecycle.close`.
- Produces:
  - `decorate_card(item: dict, d: Declaration, *, capped: bool) -> dict`.
  - `Declared._judge_by_cards(self, snap: Snapshot, waiting: dict[str, list[Declaration]]) -> None`: `waiting` is the bound records by session id; each record a card decides is taken out of it. Run in `_judge_declarations` before the responses are read: the menu and the response are judged in that order within a tick, and whichever a record meets first decides it. With `snap.router_rows` `None` it does nothing.
  - `Declared._takes_page(self, page: Page, session_id: str, snap: Snapshot) -> bool`: whether a declared question of the session takes this prose question's page, having written what it takes.
  - `Declared._supersede_prose_cards(self, session_id: str, since: float, now: float) -> None`: each open `qna:` item of source `prose-yesno` of the session whose router row was created at or after `since` closes `resolved_elsewhere`, `superseded`.
  - `health._held_pages` and `health._held_first_in` read `ask:` items as they read `stq:` ones.

- [ ] **Step 1: Write the failing tests** (`tests/test_declared_cards.py`)

The fixture row is made 720 s before the scenes' clock, so a record made beside it would be `expired` before any card is judged: these scenes use a row made 3 s before it.

```python
# Test helpers
from tests.test_cards import TWO, menu_snapshot, transcript_of
from tests.test_declared_accept import (ARES, ARGV, ASK, BODY, HERA_UP, SESSIONS, accepted_ask, declare, message_count,
                                        page_pass, said, scene, tick_at, verdict, verdict_of)
from tests.test_declared_chat import CANARY, CHAT, accepted_chat
from tests.test_engine_register import PROSE          # a prose yes/no's row, its snapshot's `reply_mode` `text`

CARD = "qna:2b3b5c56de32"
TRANSCRIPT = json.loads((FIXTURES / "transcript_menu.json").read_text())
ROW2 = router_row(created=CTX_NOW - 3)                # the fixture menu's row, made 3 s before the clock
CARD_ASK = "Which policy should be used for this evaluation?"
DECLARED = ("--recommended", "B", "--deadline", "2h", "--default", "B", "--protected", "--time-sensitive")

def card_scene(tmp_path, row=ROW2, transcript=TRANSCRIPT, *, tick=True):
    """Task 7a's scene with the menu's row in the router's store and its call in the transcript; with `tick`, the card
    registered by one tick at CTX_NOW."""
    ctx, engine, sources, spool = scene(tmp_path)
    sources.router_rows, sources.transcript = [RouterRow(**row)], transcript
    if tick:
        tick_at(ctx, engine, sources, CTX_NOW)
    return ctx, engine, sources, spool

def declare_for_card(spool, *, ask=CARD_ASK, first="Strict", second="Permissive", more=DECLARED, now=ROW2["created"] - 2):
    """A declaration that the fixture menu's card answers, made 2 s before the card's row. The card's own first label
    is `Strict (Recommended)`, which `Strict` answers to by C8.2's normalization."""
    return declare(spool.path, ["--ask", ask, "--option", f"A|{first}", "--option", f"B|{second}|nothing changes", *more], now=now)

def undecorated_card(tmp_path, row=ROW2, transcript=TRANSCRIPT):
    """The card as one tick registers it with no declaration."""
    ctx, *_ = card_scene(tmp_path / "plain", row, transcript)
    return get_item(ctx.db, CARD)

def declaration(tmp_path, *flags):
    """A Declaration of the tool's own making, with no options and `flags`."""
    return from_json(declare(tmp_path / "made", ["--ask", CARD_ASK, *flags], now=CTX_NOW))


def test_a_declaration_that_the_menus_card_answers_decorates_it_and_makes_no_item(tmp_path):
    ctx, engine, sources, spool = card_scene(tmp_path)
    made = declare_for_card(spool); tick_at(ctx, engine, sources, CTX_NOW + 5)
    item, plain = get_item(ctx.db, CARD), undecorated_card(tmp_path)
    row = verdict_of(ctx, made["id"])
    assert open_ids(ctx) == [CARD] and (row["verdict"], row["item_id"], row["router_id"]) == ("card", CARD, "2b3b5c56de32")
    assert (item["shape"], item["time_sensitive"], item["deadline"]) == ("declared", {"value": True, "how": "declared"}, made["deadline"])
    assert item["default"] == {"text": plain["options"][1]["label"], "by_text": None}
    assert [o["recommended"] for o in item["options"]] == [True, False] == [o["recommended"] for o in plain["options"]]   # the menu's own mark stands
    assert (item["risk"]["level"], item["risk"]["rule"]) == ("protected", "declared-protected")
    assert item["blocking"] == {"value": True, "how": "modal", "blocks": None}
    for key in ("id", "source", "ask", "escapes", "native", "display_digest", "kind", "form"):
        assert item[key] == plain[key], key
    assert [(o["key"], o["label"], o["description"]) for o in item["options"]] == [(o["key"], o["label"], o["description"]) for o in plain["options"]]
    assert not (spool.path / (made["id"] + ".json")).exists() and get_item(ctx.db, "ask:" + made["id"]) is None

def test_a_declared_recommendation_marks_a_card_that_marks_none(tmp_path):
    labels = ["Strict", "Permissive"]                             # a menu that marks none of its own
    row = router_row(created=CTX_NOW - 3, snapshot=menu_snapshot(CARD_ASK, labels))
    ctx, engine, sources, spool = card_scene(tmp_path, row, transcript_of(CARD_ASK, labels))
    assert [o["recommended"] for o in get_item(ctx.db, CARD)["options"]] == [False, False]
    declare_for_card(spool); tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert [o["recommended"] for o in get_item(ctx.db, CARD)["options"]] == [False, True]

def test_it_is_decorated_in_the_tick_that_registers_the_card(tmp_path):
    ctx, engine, sources, spool = card_scene(tmp_path, tick=False)     # the record and the row both there before the first tick
    made = declare_for_card(spool); tick_at(ctx, engine, sources, CTX_NOW)
    assert get_item(ctx.db, CARD)["shape"] == "declared" and verdict(ctx, made["id"]) == ("card", None)

def test_a_higher_level_of_the_cards_own_keeps_its_rule_and_an_equal_one_names_the_declared(tmp_path):
    card = undecorated_card(tmp_path)                            # routine by its own rules
    own = {**card, "risk": {"level": "protected", "rule": "destructive-word", "context_word": "delete"}}
    assert decorate_card(own, declaration(tmp_path / "a", "--risky"), capped=False)["risk"] == own["risk"]
    equal = decorate_card(own, declaration(tmp_path / "b", "--protected"), capped=False)["risk"]
    assert (equal["level"], equal["rule"]) == ("protected", "declared-protected")
    raised = decorate_card(card, declaration(tmp_path / "c", "--risky"), capped=False)["risk"]
    assert (raised["level"], raised["rule"]) == ("risky", "declared-risky")
    assert decorate_card(card, declaration(tmp_path / "d"), capped=False)["risk"] == card["risk"]
    capped_card = decorate_card(card, declaration(tmp_path / "e", "--time-sensitive"), capped=True)
    assert (capped_card["shape"], capped_card["time_sensitive"]) == ("declared", card["time_sensitive"])

CHANGES = {"another_ask": dict(ask="Which policy?"), "a_label_the_card_lacks": dict(second="Lenient"),
           "two_declared_options_for_one_of_the_cards": dict(first="Strict", second="Strict (Recommended)"),
           "a_multi_question_form": {}}

@pytest.mark.parametrize("change", sorted(CHANGES))
def test_a_card_that_does_not_answer_to_the_declaration_drops_it_not_asked(tmp_path, change):
    transcript = TWO if change == "a_multi_question_form" else TRANSCRIPT       # tests/test_cards.py's form of two questions
    ctx, engine, sources, spool = card_scene(tmp_path, transcript=transcript)
    made = declare_for_card(spool, **CHANGES[change]); tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert verdict(ctx, made["id"]) == ("dropped", "not_asked") and get_item(ctx.db, CARD)["shape"] == "derived"
    assert open_ids(ctx) == [CARD]

def test_labels_are_compared_by_c8_2s_normalization_without_its_prefix_clause():
    assert norm_declared("Pin   24.11 ") == norm_declared("Pin 24.11 (Recommended)") == "Pin 24.11"
    assert norm_declared("Pin") != norm_declared("Pin 24.11")              # a prefix is no answer: no pane wrapped a declared label

def test_a_card_from_a_row_created_before_the_record_decides_nothing(tmp_path):
    ctx, engine, sources, spool = card_scene(tmp_path)
    made = declare_for_card(spool, now=ROW2["created"] + 1); tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert verdict(ctx, made["id"]) is None and get_item(ctx.db, CARD)["shape"] == "derived"     # it waits for the response

def test_a_declaration_with_no_options_beside_a_menu_decorates_it_too(tmp_path):
    ctx, engine, sources, spool = card_scene(tmp_path)
    made = declare(spool.path, ["--ask", CARD_ASK, "--blocking", "--deadline", "1h"], now=ROW2["created"] - 2)
    tick_at(ctx, engine, sources, CTX_NOW + 5)
    item = get_item(ctx.db, CARD)
    assert (item["shape"], item["deadline"], item["default"]) == ("declared", made["deadline"], None)
    assert verdict(ctx, made["id"]) == ("card", None) and get_item(ctx.db, CHAT) is None

def test_overlay_leaves_a_card_whose_row_is_not_the_one_matched(tmp_path):
    ctx, engine, sources, spool = card_scene(tmp_path)
    made = declare_for_card(spool); tick_at(ctx, engine, sources, CTX_NOW + 5)
    row, plain = verdict_of(ctx, made["id"]), undecorated_card(tmp_path)
    assert plain["native"]["router_id"] == row["router_id"] and overlay(plain, row)["shape"] == "declared"
    later = {**plain, "native": {**plain["native"], "router_id": "dddddddddddd"}}     # the item's current step is another row
    assert overlay(later, row) is later

def test_the_cards_notification_is_time_sensitive_from_its_first_post(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    sources = FakeSources(now=CTX_NOW, sessions=dict(SESSIONS), hosts=dict(HERA_UP), stewards={}, spool=tmp_path / "spool",
                          router_rows=[RouterRow(**ROW2)], question=TRANSCRIPT)
    engine = Engine(ctx, sources)
    declare_for_card(sources.spool()); tick_at(ctx, engine, sources, CTX_NOW)       # registered and decorated in one tick
    ha_due(ctx)
    assert [(p["op"], p["level"], p["tag"]) for p in posts] == [("notify", "time-sensitive", get_item(ctx.db, CARD)["tag"])]

def test_a_prose_page_under_an_ask_item_makes_no_message_and_no_page_item(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)               # Task 7a's item, open
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    item = get_item(ctx.db, "ask:" + made["id"])
    assert (item["native"]["kind"], item["native"]["location"], len(item["native"]["dedupe_key"])) == ("question", "local/ares-pipeline", 64)
    assert open_ids(ctx) == [item["id"]] and get_item(ctx.db, CHAT) is None
    assert item["native"]["dedupe_key"] == sources.state.pass_result.pages[0].key

def test_rule_3_never_closes_an_ask_item_whose_page_left(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    sources.outputs[ARES] = Output("unchanged", version="v1")                # the response stands
    page_pass(sources, where="local/ares-pipeline", question=None, at=CTX_NOW + 12); tick_at(ctx, engine, sources, CTX_NOW + 13)
    assert get_item(ctx.db, "ask:" + made["id"])["state"] == "open"          # it leaves by C8.12's evidence alone (Task 9)

def test_a_prose_page_under_a_declared_chat_is_the_declared_messages_own(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")
    page_pass(sources, where="local/ares-pipeline", question=CANARY[1], at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    chat = get_item(ctx.db, CHAT)
    assert message_count(ctx, CHAT, "agent") == 1 and newest_message(ctx.db, CHAT, "agent")[1]["format"] == "markdown"   # no second message
    assert (chat["native"]["location"], chat["native"]["dedupe_key"]) == ("local/ares-pipeline", sources.state.pass_result.pages[0].key)
    assert open_ids(ctx) == [CHAT] and chat["shape"] == "declared"

def test_a_prose_yesno_card_of_the_declared_question_goes_straight_to_the_history(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)               # its `since` is CTX_NOW + 4
    after = {**PROSE, "created": CTX_NOW + 6}
    before = {**PROSE, "id": "4a4a4a4a4a4a", "created": CTX_NOW + 3}
    sources.router_rows = [RouterRow(**before), RouterRow(**after)]; tick_at(ctx, engine, sources, CTX_NOW + 7)
    card = get_item(ctx.db, "qna:" + PROSE["id"])
    assert (card["state"], card["reason"]["code"], card["stream"]) == ("resolved_elsewhere", "superseded", None)
    assert get_item(ctx.db, "qna:4a4a4a4a4a4a")["state"] == "open"           # a row from before the question is another question's

def test_a_prose_yesno_card_already_open_closes_when_the_declaration_is_accepted(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, ARGV, now=CTX_NOW)
    sources.router_rows = [RouterRow(**{**PROSE, "created": CTX_NOW + 4.5})]; tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert get_item(ctx.db, "qna:" + PROSE["id"])["state"] == "open"         # the scanner's card came first
    said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 10)
    card = get_item(ctx.db, "qna:" + PROSE["id"])
    assert (card["state"], card["reason"]["code"]) == ("resolved_elsewhere", "superseded") and open_ids(ctx) == ["ask:" + made["id"]]

def test_a_chat_whose_newest_message_is_that_questions_page_leaves_when_the_ask_item_is_accepted(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, ARGV, now=CTX_NOW)
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 5); tick_at(ctx, engine, sources, CTX_NOW + 6)
    assert get_item(ctx.db, CHAT)["state"] == "open"                         # the page came first, folded into the chat (CC-9)
    sources.state_changed = False
    said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 11)
    chat = get_item(ctx.db, CHAT)
    assert (chat["state"], chat["reason"]["code"]) == ("resolved_elsewhere", "superseded") and open_ids(ctx) == ["ask:" + made["id"]]

def test_any_other_newest_message_leaves_the_chat_as_it_is(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    page_pass(sources, where="local/ares-pipeline", question="An earlier question?", at=CTX_NOW - 9)
    tick_at(ctx, engine, sources, CTX_NOW - 8)                               # folded before the response that asks
    sources.state_changed = False
    made = declare(spool.path, ARGV, now=CTX_NOW)
    said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert get_item(ctx.db, CHAT)["state"] == "open" and get_item(ctx.db, "ask:" + made["id"])["state"] == "open"
```

`tests/test_health.py` gains, in the form of Task 1's `test_a_held_receipt_reconciles_with_its_page`:

```python
def test_a_receipt_for_the_page_an_ask_item_took_reconciles_with_it(tmp_path):
    ctx = make_ctx(tmp_path); h = Health(ctx); check(h, T0)
    key = "a" * 64
    native = {**blank_item("ask:x", "poll", "declared")["native"], "dedupe_key": key, "location": "local/ares-pipeline", "kind": "question"}
    stored(ctx, "ask:3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a14", source="declared", since=T0 + 10, native=native)
    check(h, T0 + 60, state=StateView(1, PASS, {key: receipt(key, kind="question")}, {}), state_changed=True)
    day = h.snapshot(T0 + 60)["reconciliation"]
    assert (day["discord_pages"], day["missing"], day["app_only"]) == (1, 0, 0) and notices(ctx) == {}    # no `reconcile` notice
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_declared_cards.py tests/test_health.py -q`
Expected: FAIL (the record is judged by the response alone; the card stays `derived`; the receipt counts as `missing`).

- [ ] **Step 3: Implement**

- `_judge_declarations` calls `self._judge_by_cards(snap, waiting)` after the binding and the `too_many` drops and before any response is read, and reads responses only for the records left in `waiting`.
- `_judge_by_cards`: for each session with waiting records, the card that decides is the first `qna:` item of source `menu` whose asker is the session and whose current row, among `snap.router_rows`, was created at or after a record's `at`, by `(created, id)`: read from the store, not from this tick's registrations, so that a restart between the card and the record's judging loses nothing. The records it decides are those with `at <= created`. A record is answered by the card when `holds_ask(d.ask, item["ask"])`, `item["form"] is None`, and each declared option's `norm_declared(label)` equals that of exactly one of the card's options, no two the same one. Of the answered ones the latest `at`, ties the greater id, is accepted, in the acceptance's one transaction as Task 7a's: the cap judged first (Task 7c), then the row with `verdict` `card`, `item_id` the card's, `router_id` the row's, `record`, `capped`, the file removed, `declare.accepted` logged; the rest it decides are dropped `not_asked`. The card is then stored again through `self._store`, which decorates it.
- `decorate_card`: C8.12's bullets. `shape` `declared`; `time_sensitive` `{"value": True, "how": "declared"}` when declared and not capped, else the card's own; `deadline` the record's; `default` `{"text": <the label of the card's option that the declared default answers to>, "by_text": None}`, or the card's own where none is declared; the card's option that the declared `recommended` answers to marked only when no option of the card is marked; `risk` raised to the declared floor when the card's level is below it or equal to it (the declared rule then named), left alone when above; `blocking` and everything else the card's own. `overlay` applies it to a `qna:` item only while `item["native"]["router_id"] == row["router_id"]`, and returns the item itself otherwise; `Engine._store` passes `qna:` items through `overlay` as it passes chats.
- `Engine._register_pages`: before a prose question is folded, `if self._takes_page(page, named, snap): continue`. `_takes_page`: with an open `ask:` item of the session, the item takes `native.dedupe_key`, `native.location` and `native.kind` `question` (written only when they change) and the page makes nothing; with a declaration standing on the session's chat, the chat takes the page's location and key as `_asking_at` gives them and no message is added; else false.
- `Engine._register_card`: a row of source `prose-yesno` for a session with a declared question standing (an open `ask:` item, or a declared chat), created at or after that question's `since`, is stored closed, `close(item, "resolved_elsewhere", "superseded", ...)`, and never enters the stream. At an acceptance of an `ask:` item or a chat, `self._supersede_prose_cards(session.id, <the response's timestamp>, snap.now)` closes each such card already open, by `self._close` with no winner; and for an `ask:` item the chat whose newest agent message is that question's page (Task 7b's reading of "came first") closes `resolved_elsewhere`, `superseded`.
- `health._held_pages` and `health._held_first_in` read `ask:` items as they read `stq:` ones, each of the two queries over both prefixes: the item's `native.dedupe_key` now, and each key its events showed, so that a Discord receipt for the page an `ask:` item took is matched to that item and counts neither as `missing` nor toward the `reconcile` notice (C8.12, "the daily reconciliation matches the page to it"; C10.1). Their docstrings name both kinds.

- [ ] **Step 4: Run to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_declared_cards.py tests/test_declared_accept.py tests/test_declared_chat.py tests/test_declared_cap.py tests/test_cards.py tests/test_engine_register.py tests/test_pages.py tests/test_health.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: a declaration beside a menu decorates the menu's card, and one wait makes one row`. Paths: the files above.

### Task 9: How a declared question leaves when John does not answer it in the app (G-20, rule 5 and rule 8)

**Files:**
- Modify: `agent_inbox/declared.py` (`_declared_evidence`, `stands`, `winner_of`, and the two acceptances, which now supersede), `agent_inbox/withdrawal.py` (`_withdraw`, `_held_open`, the module docstring's rule 5), `agent_inbox/api/writes.py` (`_taken`, `_winner`)
- Test: `tests/test_declared_leave.py` (new), `tests/test_declared_cap.py` (one test amended, named in Step 1)

**Interfaces:**
- Consumes: Task 7a's `reading`, `Sources.output`, `Sources.identity`, `QUESTION_PACE_S`, the engine's `_question_at`; Task 7b's `standing`, `end`, `undecorate`; `withdrawal.send_in_flight`; `Withdrawal._close`; `store.newest_message`.
- Produces:

```python
# agent_inbox/declared.py
async def Declared._declared_evidence(self, snap: Snapshot) -> list[dict]   # rule 5's second half, called in _withdraw right after _chat_evidence
async def stands(ctx: Context, sources: Sources, row: sqlite3.Row, session: Session, *, now: float,
                 read_at: dict[str, float] | None) -> bool | None
    # True: the response that asked is still the session's last; False: the session has moved on; None: nothing proved.
    # `now` is the caller's time for the pace: the tick's `snap.now`, or `ctx.clock.now()` under the lock in Task 10.
    # `read_at` is the pace: each session's last `question` read, by session id, which the engine keeps and passes; None for no pace.
def winner_of(db: sqlite3.Connection, item: dict) -> dict | None           # C3.1's winner of an ask: item closed by a message of John's
```

  `stands` is a function of the module, needing no engine, so that Task 10's answer reads the same thing under the session's lock, with `read_at=None`. It reads no clock itself.

- [ ] **Step 1: Write the failing tests** (`tests/test_declared_leave.py`)

```python
# Test helpers
from tests.test_declared_accept import (ARES, ARGV, BODY, SESSIONS, accepted_ask, declare, moved, question_calls, said,
                                        scene, tick_at, verdict_of)
from tests.test_declared_chat import CHAT, PLAIN, accepted_chat
from tests.test_transcript_watch import answer_call, answer_receipt

GONE = dict(outcome="pending")                         # a `question` read that shows the session at work on something new
READS = ("output", "identity", "question")

def ask_item(ctx, made):
    return get_item(ctx.db, "ask:" + made["id"])

def stood(sources, version="v1"):
    """`session output` answers `unchanged` for the version kept: the response stands, and no other read is made."""
    sources.outputs[ARES] = Output("unchanged", version=version)

def johns_message_sent(ctx, session_id, at, *, device="7c1e2b9a40d3", via=None):
    """A message of John's in the session's chat, made at `at` and sent a second later, as the chats' call and a route
    leave one: `from` john, its `device_id` `device`, or None with a `via` for a reply from a notification, its
    delivery `sent` with its `sent_at`. The device."""
    message = {**blank_message(f"chat:{session_id}", str(uuid.uuid4()), "john", ts(at)), "text": "Hold it until Monday.",
               "device_id": device, "via": via, "delivery": {**delivery("sent", None), "sent_at": ts(at + 1)}}
    put_message(ctx.db, message, at + 1, "john:" + message["message_id"], False)
    return device

def in_flight(ctx, state):
    """A send of the gateway's direct route to ARES in `state`, as a row of `conductor_sends`."""
    with txn(ctx.db):
        ctx.db.execute("INSERT OR REPLACE INTO conductor_sends (send_id, session_id, chat_id, op, prompt, state, created_at) "
                       "VALUES ('5d2c8e1f-6b10-4c1d-8b8e-0f8e5a529a77', ?, ?, 'message', 'x', ?, ?)", (ARES, CHAT, state, CTX_NOW + 6))


def test_unchanged_says_the_response_stands_and_costs_no_question_read(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    before = question_calls(sources)
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 20)
    assert ask_item(ctx, made)["state"] == "open" and question_calls(sources) == before
    assert [call for call in sources.calls if call[0] == "output"][-1] == ("output", ARES, "v1")     # asked after by the version kept

def test_a_moved_version_under_the_same_response_withdraws_nothing(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    said(sources, BODY, at=CTX_NOW + 4, version="v2", request="r1", message="m1")        # a hook's record moved the transcript
    tick_at(ctx, engine, sources, CTX_NOW + 20)
    assert ask_item(ctx, made)["state"] == "open"
    assert json.loads(verdict_of(ctx, made["id"])["response"])["content_version"] == "v2"   # kept, so the next tick reads unchanged
    tick_at(ctx, engine, sources, CTX_NOW + 25)
    assert [call for call in sources.calls if call[0] == "output"][-1] == ("output", ARES, "v2")

@pytest.mark.parametrize("read", [dict(outcome="pending"), dict(outcome="completed", request_id="r2", message_id="m9", body="x"),
                                  dict(outcome="completed", request_id="r1", message_id="m2", body="x")])
def test_a_session_that_moved_on_resolves_the_item_in_the_session(tmp_path, read):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    moved(sources, read); tick_at(ctx, engine, sources, CTX_NOW + 20)
    item = ask_item(ctx, made)
    assert (item["state"], item["reason"]["code"], item["reason"]["text"]) == ("resolved_elsewhere", "resolved_in_session", "Resolved in the session")
    assert (item["reason"]["at"], verdict_of(ctx, made["id"])["ended_at"]) == (ts(CTX_NOW + 20), CTX_NOW + 20)

@pytest.mark.parametrize("read", [dict(outcome="held", reason="x"), dict(LAUNCHER_FAILED), dict(outcome="completed"), None])
def test_a_read_that_proves_nothing_leaves_the_item(tmp_path, read):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    if read is None:
        sources.outputs[ARES] = Output("failed")                 # a failed `session output`
    else:
        moved(sources, read)
    tick_at(ctx, engine, sources, CTX_NOW + 20)
    assert ask_item(ctx, made)["state"] == "open" and verdict_of(ctx, made["id"])["ended_at"] is None

def test_the_question_read_is_paced_at_10_s_and_made_for_a_versionless_read_only_when_it_differs(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, ARGV, now=CTX_NOW)
    said(sources, BODY, at=CTX_NOW + 4, version=None); tick_at(ctx, engine, sources, CTX_NOW + 5)   # a Pi session's read: no version
    sources.calls.clear()
    for t in (10, 15, 20, 25):
        tick_at(ctx, engine, sources, CTX_NOW + t)
    assert question_calls(sources) == 0                          # the same content and time: the response stands, unread
    sources.transcripts[ARES] = dict(outcome="held", reason="x")
    sources.outputs[ARES] = Output("read", "Another block.", None, CTX_NOW + 26)        # it differs: one read, then the pace
    for t, reads in ((30, 1), (35, 1), (39, 1), (40, 2)):
        tick_at(ctx, engine, sources, CTX_NOW + t)
        assert question_calls(sources) == reads, t
    assert ask_item(ctx, made)["state"] == "open"

def test_no_leaving_while_a_send_of_the_gateways_to_the_session_is_in_flight(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    in_flight(ctx, "sent"); moved(sources, GONE); tick_at(ctx, engine, sources, CTX_NOW + 20)
    assert ask_item(ctx, made)["state"] == "open"                # most likely the reply that the send awaits
    in_flight(ctx, "replied"); tick_at(ctx, engine, sources, CTX_NOW + 30)
    assert ask_item(ctx, made)["reason"]["code"] == "resolved_in_session"

def test_a_declared_chat_whose_session_moved_on_is_answered_in_the_pane_and_comes_back_derived(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")
    moved(sources, GONE); tick_at(ctx, engine, sources, CTX_NOW + 20)
    chat = get_item(ctx.db, CHAT)
    assert (chat["state"], chat["reason"]["text"]) == ("resolved_elsewhere", "Answered in the pane")
    assert (chat["shape"], chat["blocking"], chat["time_sensitive"]["value"], chat["deadline"]) == ("derived", PLAIN, False, None)
    assert verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 20

@pytest.mark.parametrize("how", ["johns_message_sent", "the_agents_next_message", "done_for_now", "session_moved_on"])
def test_what_was_declared_on_a_chat_ends_four_ways(tmp_path, how):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking", "--risky", "--deadline", "1h")
    prior = json.loads(verdict_of(ctx, made["id"])["prior"])
    stood(sources)                                               # the response stands, but for the last case
    if how == "johns_message_sent":
        johns_message_sent(ctx, ARES, at=CTX_NOW + 8)
    elif how == "the_agents_next_message":
        put_message(ctx.db, {**blank_message(CHAT, None, "agent", ts(CTX_NOW + 8)), "text": "On it."}, CTX_NOW + 8, "reply:send:test", False)
    elif how == "done_for_now":
        chat = get_item(ctx.db, CHAT)
        put_item(ctx.db, close(chat, "done_for_now", "done_for_now", CTX_NOW + 8, ctx.cfg.tz), CTX_NOW + 8, ctx.tag_key)
    else:
        moved(sources, GONE)
    tick_at(ctx, engine, sources, CTX_NOW + 20)
    chat = get_item(ctx.db, CHAT)
    assert verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 20
    assert {key: chat[key] for key in PRIOR} == prior            # derived again, nothing blocking, no deadline, the risk it had before

def test_a_second_declaration_on_a_chat_leaves_it_derived_when_it_ends(tmp_path):
    ctx, engine, sources, spool, first = accepted_chat(tmp_path, "--blocking")
    second = declare(spool.path, ["--ask", "And which one after that?", "--blocking"], now=CTX_NOW + 20)
    said(sources, "Noted.\n\nAnd which one after that?", at=CTX_NOW + 24, version="v2", request="r2", message="m2")
    tick_at(ctx, engine, sources, CTX_NOW + 25)
    assert get_item(ctx.db, CHAT)["blocking"] == {"value": True, "how": "declared", "blocks": None}
    johns_message_sent(ctx, ARES, at=CTX_NOW + 30); stood(sources, "v2")
    tick_at(ctx, engine, sources, CTX_NOW + 35)
    chat = get_item(ctx.db, CHAT)
    assert (chat["shape"], chat["blocking"]) == ("derived", PLAIN)           # no declaration stands: it blocks nothing and rings nothing
    assert (verdict_of(ctx, first["id"])["ended_at"], verdict_of(ctx, second["id"])["ended_at"]) == (CTX_NOW + 25, CTX_NOW + 35)

def test_the_session_ended_closes_the_item(tmp_path):
    gone = {session_id: session for session_id, session in SESSIONS.items() if session_id != ARES}
    for case, sessions in (("not_listed", gone), ("stopped", {**SESSIONS, ARES: replace(SESSIONS[ARES], status="stopped")})):
        ctx, engine, sources, spool, made = accepted_ask(tmp_path / case)
        sources.sessions = sessions; tick_at(ctx, engine, sources, CTX_NOW + 10)
        item = ask_item(ctx, made)
        assert (item["state"], item["reason"]["code"], item["reason"]["text"]) == ("resolved_elsewhere", "session_ended", "Session ended"), case
    ctx, engine, sources, spool, made = accepted_ask(tmp_path / "listing_failed")
    sources.sessions, sources.hosts = {}, {"hera": HostState(False, CTX_NOW + 6, CTX_NOW)}
    tick_at(ctx, engine, sources, CTX_NOW + 10)
    assert ask_item(ctx, made)["state"] == "open"                # a listing that failed is no evidence
    ctx, engine, sources, spool, made = accepted_chat(tmp_path / "chat", "--blocking")
    sources.sessions = gone; tick_at(ctx, engine, sources, CTX_NOW + 10)
    chat = get_item(ctx.db, CHAT)
    assert (chat["state"], chat["reason"]["code"], chat["shape"]) == ("resolved_elsewhere", "session_ended", "derived")

def test_a_later_declaration_of_the_session_supersedes_its_open_ask_items(tmp_path):
    for case, argv in (("as_an_item", ["--ask", "Second?", "--option", "A|Now", "--option", "B|Later"]), ("on_its_chat", ["--ask", "Second?"])):
        ctx, engine, sources, spool, made = accepted_ask(tmp_path / case)
        second = declare(spool.path, argv, now=CTX_NOW + 20)
        said(sources, "So.\n\nSecond?", at=CTX_NOW + 24, version="v2", request="r2", message="m2")
        tick_at(ctx, engine, sources, CTX_NOW + 25)
        first = ask_item(ctx, made)
        assert (first["state"], first["reason"]["code"], first["reason"]["text"]) == ("resolved_elsewhere", "superseded", "Superseded"), case
        assert (verdict_of(ctx, made["id"])["ended_at"], verdict_of(ctx, second["id"])["ended_at"]) == (CTX_NOW + 25, None), case

@pytest.mark.parametrize("state", ["uncertain", "sending"])
def test_an_uncertain_item_stays_uncertain_when_its_session_moves_on(tmp_path, state):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    item = ask_item(ctx, made)                                   # its answer's label may have been typed, or is being typed
    put_item(ctx.db, {**item, "state": state, "stream": stream_of({**item, "state": state})}, CTX_NOW + 6, ctx.tag_key)
    moved(sources, GONE); tick_at(ctx, engine, sources, CTX_NOW + 20)
    assert (ask_item(ctx, made)["state"], ask_item(ctx, made)["reason"]) == (state, None)       # it is its answer's, never closed here
    ended = verdict_of(ctx, made["id"])["ended_at"]
    assert ended == (CTX_NOW + 20 if state == "uncertain" else None)         # an uncertain one is read no more; a sending one's stands
    if state == "uncertain":
        seen = len(sources.calls); tick_at(ctx, engine, sources, CTX_NOW + 40)
        assert not {call[0] for call in sources.calls[seen:]} & set(READS)

def test_johns_own_words_close_the_item_answered_text_with_his_device_as_the_winner(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path, fleet=True)
    device = enrol(ctx)
    johns_message_sent(ctx, ARES, at=CTX_NOW + 7, device=device)             # a message of his to the session, its delivery `sent`
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 10)
    item = ask_item(ctx, made)
    assert (item["state"], item["reason"]["code"], item["reason"]["text"]) == ("answered", "answered_text", "Answered (text)")
    assert item["reason"]["at"] == ts(CTX_NOW + 8)                           # the send's time
    status, body = answer_call(ctx, item["id"], "A", device=device)
    assert (status, body["error"]["code"]) == (409, "already_answered") and body["error"]["reason"].startswith("Already answered on ")
    assert body["winner"] == {"by": "app", "device_id": device, "via": None, "choice": None, "at": ts(CTX_NOW + 8)}

def test_a_message_from_before_the_question_closes_nothing(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    johns_message_sent(ctx, ARES, at=CTX_NOW - 30)                           # sent before the session asked
    made = declare(spool.path, ARGV, now=CTX_NOW)
    said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 10)
    assert ask_item(ctx, made)["state"] == "open"

def test_a_reply_from_a_notification_wins_as_ha_with_its_via(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path, fleet=True)
    johns_message_sent(ctx, ARES, at=CTX_NOW + 7, device=None, via="iphone")
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 10)
    status, body = answer_call(ctx, "ask:" + made["id"], "A")
    assert (status, body["error"]["reason"]) == (409, "Already answered from a notification.")
    assert (body["winner"]["by"], body["winner"]["device_id"], body["winner"]["via"], body["winner"]["choice"]) == ("ha", None, "iphone", None)

def test_an_item_that_left_with_no_winner_reads_already_answered_in_the_pane_and_drops_a_hold_as_not_sent(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path, fleet=True)
    ctx.holds.attach(engine); device = enrol(ctx)
    answer_id = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
    assert answer_call(ctx, "ask:" + made["id"], "A", hold_ms=10000, device=device, answer_id=answer_id)[0] == 202
    assert ask_item(ctx, made)["state"] == "held"                # an answer placed, its hold still waiting
    moved(sources, GONE); tick_at(ctx, engine, sources, CTX_NOW + 20)
    receipt = answer_receipt(ctx, answer_id)
    assert (receipt["state"], receipt["text"]) == ("dropped", "Not sent")    # no winner is known: the line alone
    status, body = answer_call(ctx, "ask:" + made["id"], "A", device=device)
    assert (status, body["winner"]["by"], body["winner"]["choice"], body["error"]["reason"]) == (409, "unknown", None, "Already answered in the pane.")
    assert body["winner"]["at"] == ts(CTX_NOW + 20)              # the time of the item's reason

def test_mark_read_returns_after_4_hours_only_while_the_declared_question_still_stands(tmp_path):
    def marked(tmp):
        ctx, engine, sources, spool, made = accepted_ask(tmp, fleet=True)
        stood(sources)
        read, at = mark_read(ask_item(ctx, made), CTX_NOW + 6, ctx.cfg.tz, noise=False)
        put_item(ctx.db, read, CTX_NOW + 6, ctx.tag_key); set_return_at(ctx.db, read["id"], at)
        tick_at(ctx, engine, sources, CTX_NOW + 10)
        assert verdict_of(ctx, made["id"])["ended_at"] is None   # Mark read ends nothing: the declaration stands, and is read on
        return ctx, engine, sources, made, at

    ctx, engine, sources, made, at = marked(tmp_path / "stands")
    tick_at(ctx, engine, sources, at - 1); assert ask_item(ctx, made)["state"] == "marked_read"
    tick_at(ctx, engine, sources, at); item = ask_item(ctx, made)
    assert (item["state"], item["marks"]["returned"], item["stream"]) == ("open", True, "blocking")     # back, once

    ctx, engine, sources, made, at = marked(tmp_path / "moved")
    moved(sources, GONE); tick_at(ctx, engine, sources, CTX_NOW + 30)
    assert ask_item(ctx, made)["state"] == "marked_read" and verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 30
    assert answer_call(ctx, "ask:" + made["id"], "A")[0] == 409              # from the history: taken, its question gone
    tick_at(ctx, engine, sources, at)
    assert ask_item(ctx, made)["state"] == "marked_read" and due_returns(ctx.db, at + 1) == []   # the return is spent

    ctx, engine, sources, made, at = marked(tmp_path / "listing_failed")
    sources.hosts = {"hera": HostState(False, at - 5, CTX_NOW)}
    tick_at(ctx, engine, sources, at)
    assert due_returns(ctx.db, at + 1) == ["ask:" + made["id"]]              # it waits for a listing
```

Two of these tests post an answer to an `ask:` item through the API before Task 10 registers its executor: the 409s need none, and the hold of `test_an_item_that_left_with_no_winner...` needs only that the answer call holds an answer for an item whose executor it has not yet looked up, as it does for every kind today. An implementer who finds that the call as it stands refuses an `ask:` item before it holds it moves that one test, in these words, to Task 10's file and says so.

`tests/test_declared_cap.py`: `test_the_cap_takes_a_second_time_sensitive_declaration_without_it` is amended. After the second acceptance the first item is superseded, so `first["state"] == "open"` becomes `(first["state"], first["reason"]["code"]) == ("resolved_elsewhere", "superseded")`, read after `two` is accepted; the second is still taken without time-sensitivity and with `capped` 1, since the cap was judged before the acceptance superseded anything; the Mark read step goes; and the third declaration with `--time-sensitive` is taken time-sensitive, the first closed and the second not time-sensitive. `test_a_time_sensitive_chat_caps_the_sessions_next_declaration` and `test_a_second_chat_declaration_is_capped_by_the_first_though_it_ends_it` stand as they are.

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_declared_leave.py -q`
Expected: FAIL (a declared item never leaves; `_held_open` returns False for `ask`).

- [ ] **Step 3: Implement**

- `stands(ctx, sources, row, session, now=..., read_at=...)`: `out = await sources.output(session, <the content_version the row keeps>)`. `unchanged`: True. `failed` or `unconfirmed`: None. Otherwise, where the read carries no version, the response stands without a `question` read while its `timestamp` and the SHA-256 of its content are those the row keeps. Otherwise the identity and one `question` read are made (with a `read_at`, at most once in `QUESTION_PACE_S` for the session, by `now`, else None for this call, and the read's time kept in `read_at`; with none, at once): by `reading`, `completed` with the row's `request_id` and `message_id` is True, and the row's `response` then takes this read's `content_version`, or its content's hash where it has none; `pending`, or `completed` with another `request_id` or another `message_id`, is False; `nothing`, and a failed identity, is None.
- `_declared_evidence`, called with the tick's snapshot, every time of it `snap.now`, for each declaration that stands (`ended_at` NULL, verdict `item` or `chat`; a `card`'s decoration lasts while its card's row is the one it matched), each in a guard of its own that logs `withdraw.failed`:
  - **While hera's last listing failed** (`snap.hosts.get("hera")` absent or not reachable) nothing of this rule is judged: no read is made of any session and nothing leaves.
  - **What ends a declaration with nothing closed.** Its `ask:` item is gone from the store, or is `answered`, `resolved_elsewhere`, or `refused` out of the stream: `end`. Its `ask:` item is `uncertain`: `end` too, since its answer's label may have been typed and nothing more is read of the session for it; the item stays `uncertain` until John marks it read. A chat that is gone from the store: `end`.
  - **Which items the closes below apply to:** one that is `open`, `held`, or `refused` in its run, as rule 7's do. An item `sending` or `awaiting_confirmation` is its answer's: it is never closed here, and its declaration stands meanwhile. A `marked_read` item's declaration stands and is read at each tick as an open one's is, so that Mark read never ends it; where a bullet below would close an open item, a `marked_read` one stays `marked_read` and its declaration ends, which spends its return (rule 8) and makes a later answer from the history taken (`_taken`).
  - a chat's decoration ends, `undecorate(chat, prior)` stored and `end`, when John's next message in it is sent (the newest message of his, made after the acceptance, whose delivery has left `in_hold` and `sending` for `sent` or beyond), when the agent's newest message is no longer the declared one (nor the page that came first), and when the chat has left the stream;
  - John's message, sent after the question's `since`, closes each `ask:` item of the session the same way: `self._close(item, "answered", "answered_text", <the send's time>, winner)`, the send's time the message's `delivery.sent_at`, `winner` `{"by": "app", "device_id": <the message's device>, "via": None, "choice": None, "at": <the send>}`, or for a message with a `via`, a reply from a notification, `by` `ha` with `device_id` `None` and that via, kept by `end(..., winner=winner)`;
  - while hera's listing is current: a session it no longer holds, or holds `stopped`, closes the item `resolved_elsewhere`, `session_ended`, and a declared chat leaves the stream the same way, undecorated;
  - otherwise `stands(self.ctx, self.sources, row, session, now=snap.now, read_at=self._question_at)`: on False, and while `send_in_flight(db, session_id)` is false, an `ask:` item closes `resolved_elsewhere`, `resolved_in_session`, and a declared chat `resolved_elsewhere`, `answered_in_pane` (its first text), undecorated; each with no winner, and each declaration ended.
- At an acceptance (Tasks 7a and 7b's transaction), every other `ask:` item of the session that is `open`, `held`, or `refused` in its run closes `resolved_elsewhere`, `superseded`, and its declaration ends; a `marked_read` one stays so and its declaration ends; the cap was judged before this (C8.12, "When it is judged").
- `Withdrawal._held_open`: kind `ask` is `None` while hera's listing failed, False once its declaration has ended or the listing lacks the session or holds it stopped, else True; a `page:` of kind `held` is Task 1's.
- `api.writes._taken`: an `ask:` item marked read is taken once its declaration has ended (it reads the store: the function, or its caller, is given the row). `_winner`: for an `ask:` item that holds no answer of its own, `winner_of(db, item)` when it gives one, the winner that `end` kept, else the unknown winner at the reason's time, as the function gives it today.

- [ ] **Step 4: Run to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_declared_leave.py tests/test_declared_accept.py tests/test_declared_chat.py tests/test_declared_cap.py tests/test_declared_cards.py tests/test_engine_withdraw.py tests/test_answer.py tests/test_item_writes.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: a declared question leaves when its session moves on, ends, asks again, or John answers in words`. Paths: the files above.

### Task 10: A declared poll's answer: the chosen label typed by the direct route (G-20, the answer)

**Files:**
- Create: `agent_inbox/executors/declared.py`, `tests/test_declared_answer.py`
- Modify: `agent_inbox/executors/conductor.py` (`send` and `_send`'s `before`, `_replied`, the module docstring), `agent_inbox/api/writes.py` (`_EXECUTORS`, `_check_switches`), `agent_inbox/executors/__init__.py`'s docstring where it lists the executors

**Interfaces:**
- Consumes: `executors.conductor.send(ctx, session, text, *, chat_id, op, item_id, device_id, hold_id, send_id, wanted, conductor, host)`; Task 9's `declared.stands(ctx, sources, row, session, *, now, read_at)` and Task 7b's `standing`, with `ctx.sources`; `receipts.line_receipt`, `record_receipt`, `with_receipt`, `writer_of`; `lifecycle.close`; `store.put_item`, `txn`.
- Produces:

```python
# agent_inbox/executors/conductor.py: one keyword more
async def send(..., before: Callable[[Session], Awaitable[str | None]] | None = None) -> dict
    # awaited under the session's lock, after the session is read again in the catalog and before its identity and baseline are taken;
    # a code it returns ends the send `refused` with that code and nothing typed; None lets it go on

# agent_inbox/executors/declared.py
async def send_declared_answer(ctx: Context, item: dict, answer: dict) -> dict     # the receipt the answer then has
```

  - `api.writes._EXECUTORS["ask"] = send_declared_answer`; `_check_switches` checks the `conductor` path for an `ask:` item, as for a steward question.

- [ ] **Step 1: Write the failing tests** (`tests/test_declared_answer.py`, through the signed API, with a runner that records each launcher call and each `session send` with its stdin)

```python
# Test helpers
from tests.test_conductor_route import NOT_FOUND, answering, failed, relisted    # that file's runner, and its failed exits
from tests.test_declared_accept import ARES, ARGV, BODY, HERA_UP, SESSIONS, declare, moved, said, verdict_of
from tests.test_declared_chat import CHAT
from tests.test_declared_leave import GONE, READS, stood

IDENTITY = {"session": ARES, "tool": "claude"}
SENT = {"success": True, "tagged": False, "submitted": True}
SEND_ARGV = ["session", "send", "--json", "--no-tag", "--message-file", "-", "--no-wait", "--require-input-prompt", "--", ARES]

def declared_poll(tmp_path, *, sent=SENT):
    """C8.12's example accepted on a context made with the fixture fleet, its response standing: `(ctx, made, item)`.
    The context's sources are the engine's FakeSources, so that the executor's check reads what the test sets; its
    runner answers the launcher's `identity` and `transcript` and agent-deck's send with `sent`, each call recorded in
    `ctx.calls`; `ctx.device` is an enrolled device, and `ctx.engine` the engine, the hold manager attached to it."""
    ctx = make_ctx(tmp_path / "state", with_fixture_fleet=True)
    ctx.sources = sources = FakeSources(now=CTX_NOW, sessions=dict(SESSIONS), hosts=dict(HERA_UP), stewards={}, spool=tmp_path / "spool")
    ctx.engine = Engine(ctx, sources)
    ctx.holds.attach(ctx.engine)
    made = declare(sources.spool().path, ARGV, now=CTX_NOW - 6)
    said(sources, BODY, at=CTX_NOW - 2); run(ctx.engine.tick())      # accepted at CTX_NOW, where the context's clock stands
    ctx.calls = []
    ctx.run = answering(ctx.calls, identity=IDENTITY, sent=sent)
    ctx.device = enrol(ctx)
    return ctx, made, get_item(ctx.db, "ask:" + made["id"])

def answer(ctx, item, choice, *, hold_ms=0, settle=True, **over):
    """The item answered through the signed API by `ctx.device`: `(status, body)`. For a 202 the answer's outcome is
    waited for (`helpers.settled`) unless `settle` is false. The answer's id is kept as `ctx.answer_id`."""
    ctx.answer_id = str(uuid.uuid4())
    body = {"answer_id": ctx.answer_id, "choice": choice, "condition": None, "display_digest": item["display_digest"],
            "given_at": ts(ctx.clock.now()), "hold_ms": hold_ms, "outbox": False, "path": "screen", **over}

    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", f"/v1/items/{item['id']}/answer", body=json.dumps(body).encode(),
                             keyid=ctx.device + ".sig", scalar=1, created=int(ctx.clock.now()))
            got = await r.json()
            if r.status == 202 and settle:
                await settled(ctx, ctx.device, ctx.answer_id)
            return r.status, got
    return run(go())

def again(ctx, n):
    """One more poll of ARES's on the same context, its n-th: declared at CTX_NOW + 20 n, said 4 s later and accepted
    a second after that, on both clocks: `(made, item)`."""
    t = CTX_NOW + 20 * n
    made = declare(ctx.sources.spool().path, ARGV, now=t)
    said(ctx.sources, BODY, at=t + 4, version=f"v{n}", request=f"r{n}", message=f"m{n}")
    ctx.clock.t = ctx.sources.now = t + 5
    run(ctx.engine.tick())
    return made, get_item(ctx.db, "ask:" + made["id"])

def sends(ctx):
    """Each `session send` made, as its words after the program and its stdin."""
    return [(argv[1:], stdin) for argv, stdin in ctx.calls if "send" in argv]

def receipt(ctx):
    """The receipt of the last answer, from its row of `answers`."""
    return json.loads(ctx.db.execute("SELECT receipt FROM answers WHERE answer_id = ?", (ctx.answer_id,)).fetchone()["receipt"])

def now_item(ctx, item):
    return get_item(ctx.db, item["id"])


def test_the_chosen_options_label_is_typed_verbatim_and_the_item_is_answered(tmp_path):
    ctx, made, item = declared_poll(tmp_path)
    status, _ = answer(ctx, item, "B")
    assert status == 202 and sends(ctx) == [(SEND_ARGV, "Hold")]              # the label as the item serves it, and nothing with it
    after = now_item(ctx, item)
    assert (after["state"], after["reason"]["code"]) == ("answered", "answered")
    assert (receipt(ctx)["state"], receipt(ctx)["text"]) == ("recorded", "✓ Recorded") and after["answer"]["receipt"] == receipt(ctx)
    row = ctx.db.execute("SELECT op, prompt, item_id, chat_id, state FROM conductor_sends").fetchone()
    assert tuple(row) == ("answer", "Hold", item["id"], CHAT, "sent")

def test_the_held_and_sending_lines_are_an_answers(tmp_path):
    ctx, made, item = declared_poll(tmp_path)
    status, body = answer(ctx, item, "B", hold_ms=3000, settle=False)
    assert (status, body["receipt"]["state"], body["receipt"]["text"]) == (202, "held", f"Answered B · {item['asker']['title']} · Undo")
    seen = []                                                    # the receipt as it stands while agent-deck is called
    typed = ctx.run

    async def watching(argv, **kw):
        if "send" in argv:
            seen.append(receipt(ctx)["text"])
        return await typed(argv, **kw)
    ctx.run = watching
    run(ctx.holds.tick(CTX_NOW + 4))
    assert seen == ["Sending B"] and sends(ctx) == [(SEND_ARGV, "Hold")]

REFUSED = {"condition_not_allowed": dict(condition="only on hera"), "invalid_choice": dict(choice="C"),
           "item_changed": dict(display_digest="0" * 64), "risky_path": dict(path="swipe"), "risky_outbox": dict(outbox=True)}

@pytest.mark.parametrize("code", sorted(REFUSED))
def test_the_answer_calls_own_checks_refuse_before_anything_is_held(tmp_path, code):
    ctx, made, item = declared_poll(tmp_path)                    # a protected item: the swipe and the outbox are refused
    over = dict(REFUSED[code])
    status, body = answer(ctx, item, over.pop("choice", "A"), **over)
    assert status != 202 and body["error"]["code"] == code
    assert sends(ctx) == [] and ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0 and now_item(ctx, item)["state"] == "open"

def test_the_conductor_paths_pause_and_heras_reach_refuse_before_anything(tmp_path):
    ctx, made, item = declared_poll(tmp_path / "paused")
    ctx.switches.pause_path("conductor", "router_drift", CTX_NOW)
    status, body = answer(ctx, item, "A")
    assert (body["error"]["code"], body["error"]["args"]["path"]) == ("router_drift", "conductor")
    down, _, item2 = declared_poll(tmp_path / "unreachable")
    down.catalog.set_hosts({"hera": HostState(False, CTX_NOW - 600, None)})
    status, body = answer(down, item2, "A")
    assert (status, body["error"]["code"], body["error"]["args"]["host"]) == (503, "host_unreachable", "hera")
    for each in (ctx, down):
        assert sends(each) == [] and each.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0

def test_the_label_is_not_typed_once_the_session_moved_on(tmp_path):
    ctx, made, item = declared_poll(tmp_path)
    moved(ctx.sources, GONE)                                     # John typed in the pane a moment before
    answer(ctx, item, "A")
    after = now_item(ctx, item)
    assert sends(ctx) == []
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "changed")
    assert receipt(ctx)["text"] == "That question changed or was answered locally. No input sent."
    assert (after["state"], after["stream"], after["reason"]["code"]) == ("refused", None, "refused")

def test_a_moved_version_under_the_same_response_still_types_the_label(tmp_path):
    ctx, made, item = declared_poll(tmp_path)
    said(ctx.sources, BODY, at=CTX_NOW - 2, version="v2")        # a hook's record: another version under the same r1 and m1
    answer(ctx, item, "A")
    assert sends(ctx) == [(SEND_ARGV, "Push now")] and now_item(ctx, item)["state"] == "answered"
    assert json.loads(verdict_of(ctx, made["id"])["response"])["content_version"] == "v2"

def test_the_response_is_read_under_the_lock_whatever_the_10_s_pace(tmp_path):
    ctx, made, item = declared_poll(tmp_path)                    # the accepting `question` read was made 0 s ago
    ctx.sources.calls.clear()
    answer(ctx, item, "A")
    assert [call[0] for call in ctx.sources.calls if call[0] in READS] == ["output", "identity", "question"]
    assert len(sends(ctx)) == 1 and [argv[-1] for argv, _ in ctx.calls][:2] == ["identity", "transcript"]   # then C8.6's own, then the send
    quiet, _, item2 = declared_poll(tmp_path / "unchanged")
    stood(quiet.sources); quiet.sources.calls.clear()
    answer(quiet, item2, "A")
    assert [call[0] for call in quiet.sources.calls if call[0] in READS] == ["output"] and len(sends(quiet)) == 1   # `unchanged`: it stands

UNPROVED = {"question_held": lambda s: s.transcripts.update({ARES: {"outcome": "held", "reason": "x"}}),
            "launcher_failed": lambda s: s.transcripts.update({ARES: dict(LAUNCHER_FAILED)}),
            "output_failed": lambda s: s.outputs.update({ARES: Output("failed")}),
            "identity_failed": lambda s: s.identities.update({ARES: None})}

@pytest.mark.parametrize("read", sorted(UNPROVED))
def test_reads_that_prove_nothing_send_nothing_and_put_the_item_back(tmp_path, read):
    ctx, made, item = declared_poll(tmp_path)
    said(ctx.sources, BODY, at=CTX_NOW - 2, version="v2"); UNPROVED[read](ctx.sources)
    answer(ctx, item, "A")
    after = now_item(ctx, item)
    assert sends(ctx) == [] and (receipt(ctx)["state"], receipt(ctx)["code"], receipt(ctx)["text"]) == ("refused", "not_sent", "Not sent")
    assert (after["state"], after["stream"], after["reason"]) == ("open", "blocking", None)
    assert verdict_of(ctx, made["id"])["ended_at"] is None       # its question stands: it can be answered again

# C8.12's table of the send, row for row; its fourth row, the response changed, is the moved-on test above.
@pytest.mark.parametrize("sent, state, code, text, item_state", [
    (SENT, "recorded", None, "✓ Recorded", "answered"),                                                          # sent
    ({"success": True, "tagged": False, "delivery": "queued"}, "uncertain", None, "Uncertain: check the session", "uncertain"),   # queued
    (failed(1, {"success": False, "delivery": "composer_blocked", "error": "input prompt unavailable; no keys typed"}),
     "refused", "not_sent", "Not sent", "open"),                                                                 # nothing typed
    (failed(1, {"success": False, "delivery": "menu_open", "error": "interactive menu open; no keys typed"}),
     "refused", "not_sent", "Not sent", "open"),                                                                 # nothing typed
    (failed(2, NOT_FOUND), "refused", "not_sent", "Not sent", "open"),                                           # nothing typed
    ({"success": True, "tagged": True, "submitted": True}, "uncertain", None, "Uncertain: check the session", "uncertain"),      # any other
    (failed(1, {"success": False, "delivery": "typed_not_submitted", "error": "Enter lost"}),
     "uncertain", None, "Uncertain: check the session", "uncertain")])                                           # any other
def test_c8_12s_table_of_the_send(tmp_path, sent, state, code, text, item_state):
    ctx, made, item = declared_poll(tmp_path, sent=sent)
    answer(ctx, item, "B")
    after = now_item(ctx, item)
    assert (receipt(ctx)["state"], receipt(ctx)["code"], receipt(ctx)["text"]) == (state, code, text)
    assert after["state"] == item_state and len(sends(ctx)) == 1
    if item_state == "open":
        assert (after["stream"], after["reason"]) == ("blocking", None)      # back in its run

def test_a_session_stopped_or_gone_at_the_send_is_not_sent(tmp_path):
    ctx, made, item = declared_poll(tmp_path / "stopped")
    status, _ = answer(ctx, item, "A", hold_ms=3000, settle=False)

    async def go():                                              # the listing shows it stopped inside the hold
        await relisted(ctx, others={ARES: {"status": "stopped"}})     # the catalog read again, ARES's row `stopped`
        await ctx.holds.tick(CTX_NOW + 4)
    run(go())
    assert sends(ctx) == [] and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "not_sent")
    assert now_item(ctx, item)["state"] == "open"                # rule 5 closes it `session_ended` at the next tick, not the answer

def test_the_label_is_never_sent_again(tmp_path):
    ctx, made, item = declared_poll(tmp_path, sent={"success": True, "tagged": False, "delivery": "queued"})
    answer(ctx, item, "B")
    assert now_item(ctx, item)["state"] == "uncertain" and len(sends(ctx)) == 1
    for t in (20, 40, 700):
        ctx.clock.t = ctx.sources.now = CTX_NOW + t
        run(ctx.engine.tick())
    run(Engine(ctx, ctx.sources).tick())                         # nor at a new start
    assert len(sends(ctx)) == 1 and now_item(ctx, item)["state"] == "uncertain"

def test_no_refusal_of_it_counts_toward_the_sessions_pause(tmp_path):
    ctx, made, item = declared_poll(tmp_path)
    for n in range(5):                                           # five answers refused `changed`, each on a declared poll of ARES's
        if n:
            made, item = again(ctx, n)
        moved(ctx.sources, GONE)
        answer(ctx, item, "A")
        assert receipt(ctx)["code"] == "changed"
    assert ctx.switches.target_paused(ARES, ctx.clock.now()) is False

def test_the_sessions_reply_joins_its_chat_only_where_the_store_holds_one(tmp_path):
    for case in ("no_chat", "a_chat"):
        ctx, made, item = declared_poll(tmp_path / case)
        if case == "a_chat":
            blocking_chat(ctx)                                   # helpers': ARES's chat, stored
        answer(ctx, item, "B")
        ctx.run = answering(ctx.calls, identity=IDENTITY, transcript={"outcome": "completed", "content": "Holding."})
        ctx.clock.t = ctx.sources.now = CTX_NOW + 10
        run(ctx.engine.tick())                                   # the route matches the reply to the send's row
        assert ctx.db.execute("SELECT state FROM conductor_sends").fetchone()["state"] == "replied", case
        johns = ctx.db.execute("SELECT COUNT(*) FROM messages WHERE json_extract(data, '$.from') = 'john'").fetchone()[0]
        agents = ctx.db.execute("SELECT COUNT(*) FROM messages WHERE chat_id = ?", (CHAT,)).fetchone()[0]
        assert johns == 0, case                                  # the label is no message of John's
        assert (agents, get_item(ctx.db, CHAT) is not None) == ((1, True) if case == "a_chat" else (0, False)), case
        assert now_item(ctx, item)["state"] == "answered", case  # a steward answer's settle is not run on it

def test_an_answer_from_a_notification_goes_the_same_way_not_held(tmp_path):
    ...   # on helpers.ha_ctx, in the form of tests/test_ha_dispatch.py's test of a card's button: the poll's
    #       notification carries one button for each letter; the tap of B through POST /v1/ha/answer
    assert sends(ctx) == [(SEND_ARGV, "Hold")] and ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0
    assert now_item(ctx, item)["reason"]["text"] == "Answered B from the iPhone"

def test_the_audit_records_it_as_any_answer_and_holds_no_label(tmp_path):
    ctx, made, item = declared_poll(tmp_path)
    answer(ctx, item, "B")
    bodies = [row["body"] for row in ctx.db.execute("SELECT body FROM audit ORDER BY seq")]
    assert any('"answer"' in body and ctx.answer_id in body for body in bodies)      # as any answer of the app's
    assert all("Hold" not in body and "nothing changes" not in body and "Push" not in body for body in bodies)
```

One test above is given by its assertions and not its set-up, `test_an_answer_from_a_notification_goes_the_same_way_not_held`: its set-up is `tests/test_ha_dispatch.py`'s own for a card's button, on `helpers.ha_ctx` with that file's `tapped(ctx, c, button)`, with a declared poll accepted in the card's place as `declared_poll` accepts one (the same sources, runner and engine on the `ha_ctx` context) and the notifier run due (`helpers.ha_due`). It is the only ellipsis of this file, and it stands because the notifier's files were still moving when this plan was written (`api/ha.py`, `notify/`): the implementer follows that file as the build worktree holds it and says in his result which of its helpers he used.

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_declared_answer.py -q`
Expected: FAIL (the answer's applier finds no executor for `ask`, and the hold drops `Not sent`).

- [ ] **Step 3: Implement**

`send_declared_answer(ctx, item, answer)`: the session is `ctx.catalog`'s row of `item["asker"]["session_id"]` (none: `refused`, `not_sent`); the label is the `label` of the item's option whose key is `answer["choice"]`, exactly as the item serves it; the send is `conductor.send(ctx, session, label, chat_id=f"chat:{session.id}", op="answer", item_id=item["id"], device_id=<the answer's writer>, hold_id=answer.get("hold_id"), wanted=<the answer still unsettled, as the steward executor's>, before=check)`, where `check(session)` reads the declaration's row again (`standing(ctx.db, item["id"])`) and gives `None` when the response stands, `"changed"` when the session has moved on, and `"not_sent"` when nothing was proved. The reading is Task 9's, `declared.stands(ctx, ctx.sources, row, session, now=ctx.clock.now(), read_at=None)`, whatever the 10 s pace, so that there is one reading of "the response stands"; an item whose declaration has ended meanwhile is `"changed"`. The outcome is written in one transaction, on the item and on the answer's row, as the steward executor writes its own:

| `send`'s result | Receipt | Item |
|---|---|---|
| `sent`, code `None` | `recorded` | `answered`, reason `answered`; its declaration ended |
| `sent`, code `queued` | `uncertain` | `uncertain` |
| `refused`, code `changed` | `refused`, `changed` | `refused`, out of the stream, reason `refused`; its declaration ended |
| `refused`, any other code (`working`, `menu`, `session_changed`, `session_stopped`, `not_sent`, `router_drift`) | `refused`, `not_sent` | back `open` in its run, reason `None`; its declaration stands |
| `uncertain` | `uncertain` | `uncertain` |

Nothing is sent again. The executor notes no refusal with the switches. `send`'s `before` is awaited in `_locked` right after `_still_its` passes and before `writable_copy`; the code it returns settles the send `refused` with that code.

The send's row and its reply are the direct route's own (`match_replies`), with two things an `ask:` item's row does not do, which `_replied` is taught: it stores the reply as the agent's message only where the store holds the row's chat, and makes none; and it does not run `settle_unapplied`, a steward answer's settle, on an item that is no `stq:` one. The label is the row's prompt and no message of John's, as the route already leaves an `answer` row's.

- [ ] **Step 4: Run to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_declared_answer.py tests/test_declared_leave.py tests/test_conductor_route.py tests/test_steward_answers.py tests/test_answer.py tests/test_ha_intake.py tests/test_ha_dispatch.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: a declared poll is answered by typing its option's label, only while its question still stands`. Paths: the files above.

### Task 11: The development fleet declares, its stand-in's `content_version` is the transcript's, and the paths run end to end (C4.6; ruling 13)

**Files:**
- Modify: `agent_inbox/devfleet/fake_cli.py` (`content_version`, `_output`, the module docstring), `agent_inbox/devfleet/fleet.py` (a new `declare`), `agent_inbox/cli.py` (`dev-fleet declare`), `gateway/README.md` ("Set up and test": `tests/test_e2e_2d.py`; the development runbook: holds, the record, `dev-fleet declare`; the `report` line)
- Test: `tests/test_devfleet.py`, `tests/test_talkback.py`, and whichever of `tests/test_said.py`, `tests/test_fleet_reads.py` and `tests/test_engine_register.py` fail by the stand-in's new version; `tests/test_e2e_2d.py`

**Interfaces:**
- Consumes: `tools/inbox-declare`'s `build_record(argv, tmux_session, now)` and `write_record(record, spool)`; `talkback.assistant_record`, `append`, `last_uuid`, `write_live`; `readers.declarations.spool_dir`; `fleet._development`, `_listed`, `_fixture`.
- Produces:
  - `fake_cli.content_version(transcript: Path) -> str | None`: `v1-<the first 8 hex of the SHA-256 of the path>-<size>-<mtime in ns>`, in `sources.VERSION`'s form; `None` for a session with no transcript file, whose answer then carries no `content_version` and is never `unchanged`.
  - `fleet.declare(cfg: Config, title: str, argv: list[str], *, menu: bool = False) -> str`, the record's id; `agent-inbox --env dev dev-fleet declare <title> [--menu] <inbox-declare's arguments>` prints it.

- [ ] **Step 1: Write the failing tests**

`tests/test_devfleet.py` and `tests/test_talkback.py` (amended where they pinned the version to the words: `fake_cli.content_version("RECORDED 2", ...)`, `content_version("Noted.", ...)`, `len(...) == 16`, and the `--if-version` round trips). The new tests stand on these, beside each file's own `answered(capsys, *argv)`:

```python
# Test helpers
PROSE_TITLE = "dev-prose"
BARE_ID = fleet.LISTED[0].id                             # a session the fleet lists and runs no pane for: it has no transcript

def up_files(tmp_path, monkeypatch):
    """The fleet's files written and no tmux started (`helpers.dev_state`), and the stand-in agent-deck pointed at them
    as these files' other tests point it."""
    cfg = dev_state(tmp_path)
    monkeypatch.setenv("AGENT_INBOX_STATE", str(cfg.state_dir))
    return cfg

def output(capsys, session_id, *flags):
    """The stand-in's `session output --json` for the session, exit 0, as JSON."""
    code, out = answered(capsys, "session", "output", "--json", *flags, session_id)
    assert code == 0
    return out

def transcript_of(cfg, title):
    return fleet._transcript(cfg, fleet._fixture(title))

def hook_record(transcript):
    """A record that is no response, as a hook's or the harness's own after a turn: it only makes the file longer."""
    return {"type": "system", "subtype": "stop_hook_summary", "uuid": str(uuid.uuid4()), "parentUuid": talkback.last_uuid(transcript)}

def declared(cfg, capsys, *words):
    """`agent-inbox --env dev dev-fleet declare <words>`: its exit code, its stdout and its stderr."""
    code = main(["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "declare", *words])
    out = capsys.readouterr()
    return code, out.out.strip(), out.err

SHIP = ("--ask", "Ship the fixture build now?", "--option", "A|Ship", "--option", "B|Hold|nothing changes", "--recommended", "A", "--blocking")


def test_the_stand_ins_version_is_the_transcripts_size_and_time_not_its_words(tmp_path, capsys, monkeypatch):
    cfg = up_files(tmp_path, monkeypatch)
    transcript = transcript_of(cfg, PROSE_TITLE)
    before = output(capsys, PROSE_ID)
    assert before["content_version"] == fake_cli.content_version(transcript) and VERSION.fullmatch(before["content_version"])
    assert output(capsys, PROSE_ID, "--if-version", before["content_version"]) == {
        "success": True, "unchanged": True, "content_version": before["content_version"]}
    talkback.append(transcript, [hook_record(transcript)])       # the file grows; the response does not change
    after = output(capsys, PROSE_ID, "--if-version", before["content_version"])
    assert (after["content"], after["timestamp"]) == (before["content"], before["timestamp"])
    assert after["content_version"] != before["content_version"]         # the version moved under an unchanged response
    assert after["content_version"] == fake_cli.content_version(transcript)

def test_a_session_with_no_transcript_carries_no_version_and_is_never_unchanged(tmp_path, capsys, monkeypatch):
    up_files(tmp_path, monkeypatch)
    out = output(capsys, BARE_ID)
    assert "content_version" not in out and parse_time(out["timestamp"]) is not None and isinstance(out["content"], str)
    again = output(capsys, BARE_ID, "--if-version", "v1-00000000-1-1")
    assert "unchanged" not in again and again == out

def test_dev_fleet_declare_writes_the_tools_own_record_and_the_response_that_asks(tmp_path, capsys, monkeypatch):
    cfg = up_files(tmp_path, monkeypatch)
    before = output(capsys, PROSE_ID)
    code, record_id, _ = declared(cfg, capsys, PROSE_TITLE, *SHIP)
    raw = (cfg.state_dir / "declarations" / f"{record_id}.json").read_bytes()
    assert code == 0 and failure(raw, record_id) is None          # the gateway's own validation takes it
    record = json.loads(raw)
    assert record["tmux_session"] == fleet._listed(cfg, PROSE_TITLE)["tmux_session"] and record["ask"] == SHIP[1]
    out = output(capsys, PROSE_ID)
    assert out["content"].endswith("Ship the fixture build now?") and parse_time(out["timestamp"]) > parse_ts(record["at"])
    assert out["content_version"] != before["content_version"]    # the transcript took the response that asks

def test_dev_fleet_declare_menu_writes_the_record_alone(tmp_path, capsys, monkeypatch):
    cfg = up_files(tmp_path, monkeypatch)
    before = output(capsys, MENU_ID)
    code, record_id, _ = declared(cfg, capsys, "dev-menu", "--menu", "--ask", panes.MENU_QUESTION, "--deadline", "2h")
    assert code == 0 and (cfg.state_dir / "declarations" / f"{record_id}.json").exists()
    assert output(capsys, MENU_ID) == before                      # the session's output as it was: its menu asks, later

def test_dev_fleet_declare_passes_the_tools_refusals_on_and_is_refused_in_production(tmp_path, capsys, monkeypatch):
    cfg = up_files(tmp_path / "dev", monkeypatch)
    code, out, err = declared(cfg, capsys, PROSE_TITLE, "--option", "A|Ship", "--option", "B|Hold")       # no `--ask`
    assert (code, out) == (1, "") and "--ask" in err and not list((cfg.state_dir / "declarations").glob("*"))
    code, out, err = declared(cfg, capsys, "no-such-session", *SHIP)
    assert (code, out) == (1, "") and not list((cfg.state_dir / "declarations").glob("*"))
    (tmp_path / "prod").mkdir(); (tmp_path / "prod" / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "127.0.0.1"\n')
    assert main(["--env", "prod", "--state-dir", str(tmp_path / "prod"), "dev-fleet", "declare", PROSE_TITLE, *SHIP]) == 1
    assert "development" in capsys.readouterr().err and not (tmp_path / "prod" / "declarations").exists()
```

`tests/test_e2e_2d.py`, marked `hera`, on Task 2's imports and helpers, each test in `tests/test_e2e_dialog.py`'s own form: the fleet up over the approved copy and the two stand-ins (`dialog`), read at the wall clock by the gateway's own runners, its waits awaited in its own `go()`, and `nothing_posted` checked by `dialog` as it leaves.

```python
# Test helpers, beside Task 2's
SHIP = ["--ask", "Ship the fixture build now?", "--option", "A|Ship", "--option", "B|Hold", "--blocking"]

def open_asks(d):
    return [item_id for item_id in open_ids(d.ctx) if item_id.startswith("ask:")]

def spool_files(d):
    return list((d.cfg.state_dir / "declarations").glob("*.json"))


def test_a_declared_prose_poll_is_accepted_and_answered_from_the_app(tmp_path):
    with dialog(tmp_path) as d:
        device = begin(d)
        item_id = "ask:" + fleet.declare(d.cfg, "dev-prose", SHIP)
        answer_id = new_id()

        async def go():
            async with client_for(build_app(d.ctx)) as c:
                await ticked(d.ctx, lambda: state_of(d, item_id) == "open", timeout_s=60)     # the copy's own `question` read confirmed it
                await post(c, d, device, f"/v1/items/{item_id}/answer", answer_body(d.ctx, get_item(d.ctx.db, item_id), "B", answer_id))
                await settled(d.ctx, device, answer_id)
                await ticked(d.ctx, lambda: state_of(d, item_id) == "answered", timeout_s=60)

        run(go())
        item = get_item(d.ctx.db, item_id)
        assert (item["kind"], item["shape"], item["blocking"]["how"]) == ("poll", "declared", "declared")
        assert item["answer"]["receipt"]["state"] == "recorded" and "> Hold" in fleet.capture(d.cfg, "dev-prose")   # the label, typed into the pane
        assert spool_files(d) == []

def test_a_declaration_before_the_fixture_menu_decorates_its_card(tmp_path):
    with dialog(tmp_path) as d:                               # its one scan registered dev-menu's first menu, before any record
        begin(d)
        pane_keys(d.cfg, "dev-menu", "Enter")                  # that menu answered at its pane; then declare, open it again, scan
        until_sync(lambda: talkback.read_live(d.cfg.state_dir, MENU_ID).get("substate") == IDLE)
        fleet.declare(d.cfg, "dev-menu", ["--ask", panes.MENU_QUESTION, "--deadline", "2h", "--blocking"], menu=True)
        fleet.rearm_menu(d.cfg, "dev-menu")
        row_id = dict((asked["session"]["title"], question_id) for asked, question_id in fleet._scan(d.cfg))["dev-menu"]

        async def go():
            await ticked(d.ctx, lambda: (get_item(d.ctx.db, f"qna:{row_id}") or {}).get("shape") == "declared", timeout_s=60)

        run(go())
        card = get_item(d.ctx.db, f"qna:{row_id}")
        assert card["deadline"] is not None and card["source"] == "menu" and open_asks(d) == [] and spool_files(d) == []

def test_a_declared_poll_leaves_when_the_fixture_session_is_typed_into(tmp_path):
    with dialog(tmp_path) as d:
        begin(d)
        item_id = "ask:" + fleet.declare(d.cfg, "dev-prose", SHIP)

        async def go():
            await ticked(d.ctx, lambda: state_of(d, item_id) == "open", timeout_s=60)
            pane_keys(d.cfg, "dev-prose", "Never mind, I will look myself.", "Enter")        # John, in the pane
            await ticked(d.ctx, lambda: state_of(d, item_id) == "resolved_elsewhere", timeout_s=60)

        run(go())
        assert get_item(d.ctx.db, item_id)["reason"]["text"] == "Resolved in the session"

def test_a_declared_chat_carries_reply_and_done_for_now_to_the_fake_home_assistant(tmp_path):
    ...   # on `tests/test_e2e_ha.py`'s set-up as the build worktree holds it (the fake Home Assistant joined to the gateway,
    #       `fakeha.standing`, `fakeha.tap`), with the fleet up as above: `fleet.declare(cfg, "dev-prose", ["--ask",
    #       "Which host takes the canary?", "--blocking"])`, ticks until `chat:<dev-prose>` has `shape` `declared`,
    #       then the notifier stepped past its 20 s
    assert [button["id"] for button in standing_card["buttons"]] == ["reply", "done"]          # C7.2's, under the chat's tag
    assert john[-1]["text"] == "clio" and state_of(d, chat_id) == "open" and get_item(d.ctx.db, chat_id)["shape"] == "derived"
```

The last test is the one end-to-end test given by its assertions and a set-up in words: `tests/test_e2e_ha.py` is the notifier's last task and was not yet in `work/gateway-4` when this plan was written, so its helpers' names are read from the build worktree, where Task 1's Step 1 found the file. Its two assertions are fixed: the standing notification of the declared chat has C7.2's Reply and Done for now, and a tap of Reply with the text `clio` is John's message in the chat, whose sending ends the declaration.


- [ ] **Step 2: Run them to see them fail**

Run: `env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_devfleet.py tests/test_talkback.py -q`
Expected: FAIL (`content_version()` takes two arguments; `dev-fleet declare` is no command).

- [ ] **Step 3: Implement**

- `fake_cli`: `_output` makes the version from the row's transcript file as it stands (`os.stat`: size and `st_mtime_ns`); a row with no `transcript_path`, or whose file is missing, answers without the key and never `unchanged`. The docstring's sentence on the version says that it names the transcript, not the response (C8.12).
- `fleet.declare`: `_development(cfg)`; the tool loaded by `SourceFileLoader` from `Path(__file__).resolve().parents[3] / "tools" / "inbox-declare"` (a missing file is a `FleetError` that names the path); `record = build_record(argv, <the fixture's tmux_session>, now)`, the tool's `Refused` passed on as a `FleetError` with its clause; `write_record(record, spool_dir(cfg))`; then, unless `menu`, an assistant record whose text is `"Declared by the development fleet.\n\n" + record["ask"]`, stamped one second after `now`, appended to the session's transcript, and the same text written as the session's live response with that time (`talkback`), as the stand-in's `session send` appends a reply. Where the approved copy's reader gives `held` for a response with no request before it (the end-to-end test of the poll shows it), the fixture appends the pair as `fake_cli._talk_back` does, the prompt the text `dev-fleet declare`.
- `cli.py`: `dev-fleet declare`, its `title`, `--menu`, and the rest of the line taken as it stands (`argparse.REMAINDER`) for the tool; before `dev-fleet status`.
- The README: the three test commands' table gains `tests/test_e2e_2d.py`; the runbook's sixth step and after gain a paragraph each for a hold (`dev-fleet set dev-limited hold=<reason>`), the steward's record, and `dev-fleet declare`, with what the app then shows; the `report` paragraph names the steward-lines line.

- [ ] **Step 4: Run to see them pass**

Run: `env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_devfleet.py tests/test_talkback.py -q && AGENT_INBOX_DIALOG_COMMIT=<id> env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_e2e_2d.py tests/test_e2e_dialog.py tests/test_e2e_fleet.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS; the end-to-end file skipped whole, and said so, while `AGENT_INBOX_DIALOG_COMMIT` is unset.

- [ ] **Step 5: Commit**

Subject: `gateway: the development fleet declares questions, and its stand-in's version is its transcript's`. Paths: the files above.

### Task 12: The three groups seen once on the development gateway (the coordinator's)

**Files:**
- Modify: `gateway/README.md` (a section `### Phase 2D's run` at the end of "The development gateway": a table `# | What was done | What the app and the terminal showed | Result (date)`)

**Interfaces:**
- Consumes: Tasks 1 to 11 merged in the worktree; the app's phase 2D plan built, for the rows that name the Simulator; an approved copy in the development store that carries R1 and R2; the development gateway's state under `~/.local/share/agent-inbox-dev`; a paired Simulator device.
- Produces: the table, filled, and a list of what failed, for the coordinator's next ruling. No code.

This task is run by the coordinator, never by an implementer, and it is the only one that starts anything: the development gateway, its fixture fleet on its own tmux socket with `TMUX` emptied, `dev-fleet run` in a terminal of its own, and the app in the Simulator. Nothing of production, of the live conductor, of `~/.local/state/agent-inbox` or of the keychain is touched. No test stands in its place: it is the look that the tests cannot take.

- [ ] **Step 1: Bring it up.** `agent-inbox --env dev dev-fleet reset`, the development gateway started, `dev-fleet run` left running. Expected: the stream shows the fixture fleet's items; `stq:dev-steward:dev-1` among them.

- [ ] **Step 2: Run the table, one row at a time, and record what the Simulator and the terminal showed:**

| # | Group | How | Expected |
|---|---|---|---|
| 1 | D-a: answered in the pane | `dev-fleet menu dev-menu`; once its card shows, type `1` and Enter into the fixture pane on the fleet's own tmux server (the runbook's attach line) | within a minute, and with no scan between, the card leaves the stream; its history row reads `Answered in the pane`; a tap on a stale card reads `Already answered in the pane.` |
| 2 | D-a: a withheld key | `dev-fleet set dev-limited hold=the composer holds a draft`; after the next scan, `dev-fleet set dev-limited hold=none` | a notice for dev-limited with that reason and `; answer or recover it in the session.`, in the rest run, no badge and no notification; after the scan that follows, `Hold ended HH:MM` in the history |
| 3 | D-b: a record shapes its item | open `stq:dev-steward:dev-1` | each option with its consequence, A starred, `blocks 1`; then answer A: `Sent`, then `Applied`; `jq -c '.state, .closed' ~/.local/share/agent-inbox-dev/fleet/conductor/dev-steward/questions/dev-1.json` prints `"closed"` and the decision |
| 4 | D-b: the signal | `agent-inbox --env dev report`, ten minutes and one scan after row 1's reset | its last line is `Steward lines: 1 from 1 stewards · missed 1 · paged twice 0 · undecided 0`: the fixture scanner never pages the steward's line, and the report says so |
| 5 | D-c: a declared prose poll, answered from the Simulator | `dev-fleet declare dev-prose --ask "Ship the fixture build now?" --option "A|Ship" --option "B|Hold|nothing changes" --recommended A --blocking`; answer B in the app | a `POLL` with A starred and B's consequence, in the blocking run, pinned in dev-prose's chat; after the answer the pane holds `Hold`, the receipt reads `Recorded`, the history `Answered B` |
| 6 | D-c: a declared chat | `dev-fleet declare dev-prose --ask "Which host takes the canary?" --blocking` | dev-prose's chat in the blocking run with the question as its newest message; with `dev-fleet ha` up, a notification with Reply and Done for now; John's reply returns the chat to the rest |
| 7 | D-c: beside a menu | `dev-fleet declare dev-menu --menu --ask "<the fixture menu's question>" --deadline 2h --time-sensitive`, then `dev-fleet menu dev-menu` | one card, the menu's own, with `Deadline HH:MM` and a time-sensitive notification; no `ask:` item |
| 8 | D-c: the session moved on | row 5's declaration again; then type a line into dev-prose's pane | the poll leaves as `Resolved in the session`; a tap on it reads `Already answered in the pane.` |
| 9 | D-c: a declaration never asked | `dev-fleet declare dev-prose --menu --ask "Never asked?"`, and wait ten minutes | nothing in the app; the gateway's log holds `declare.dropped` with the id and `expired`, and no word of the ask; the spool is empty |

A malformed record, a paraphrased ask, the cap, a moved `content_version`, the 64-file bound and a `recovery_holds` out of its form are not rows: the fleet has no way to stage them, and `tests/test_question_records.py`, `test_declarations_read.py`, `test_declared_accept.py`, `test_declared_leave.py` and `test_held_pages.py` are where they run.

- [ ] **Step 3: Record and commit.** The table goes into `gateway/README.md` with the date and each row's result. Subject: `gateway: phase 2D's run on the development gateway`. Path: `gateway/README.md`.

---

## Decisions this plan makes where the documents leave a choice

1. **One overlay, applied where the engine stores.** C8.12 says a declaration is "applied at each shaping". No shaper learns of declarations: `Engine._store` passes each `qna:` and `chat:` item through `shape.declared.overlay` with the declaration that stands on it, so every path that reshapes a card or a chat keeps the decoration, and the calls and executors, which copy stored fields, keep it by themselves. A chat's fields before the decoration are kept in the row (`prior`) and put back when it ends. The `prior` is taken once, at an acceptance, from the chat before any decoration; a second declaration on a chat that still carries one ends the first and takes its `prior`, so that what is put back is never a declared chat's fields.
2. **The two tables' columns** (`steward_lines`, `declarations`) are this plan's; the contracts name the tables and what they hold. Each task raises the store's version by one. `steward_lines` is never pruned: it holds no text.
3. **The steward record's default fills where the row gives none, a missing row included**; while the ledger cannot be read, the stored item keeps what its ledger said (`_LEDGER_SAYS`) and takes nothing of the record for those four fields.
4. **A steward has read S1** when `text_version` is 2 or more and its own text's line is 2 or more or cannot be read, by C8.5's rule for an unreadable CLAUDE.md.
5. **A declaration's file must end with exactly one line feed**, and a key given twice is refused, as a steward's record is (ruling 8's "the same way"); C8.12's list for `keys` names the missing and the extra key alone.
6. **The menu that decides a record is read from the store**, the earliest `qna:` card of source `menu` for the session whose row was created at or after the record's `at`, not from the tick's own registrations, so that a restart between the two loses nothing.
7. **John's words are found at the tick**, by his newest sent message in the session's chat, not by a hook in each route: an `ask:` item closes `answered_text` at most one tick after the send, and an answer tapped in between is refused by the response no longer standing.
8. **`send`'s `before`** is how a check that reads a transcript runs inside the session's lock; `wanted`, which is synchronous and reads the store, could not carry it.
9. **A session's ending closes a declared chat as it closes an `ask:` item**, `resolved_elsewhere`, `session_ended`: C8.12's bullet names the reason once for "a declared question".
10. **The fixture steward's drop writes a decision line**, `D-<n> <stamp> dev-1 drop hold | ...`, since C4.6 has it close its record "in the write that appends its DECISIONS.md line"; a dropped dev-1 now leaves by that line.
11. **`dev-fleet set <title> hold=<reason>`** is how the fleet stages a withheld key; the hold is paged for the slot `Continue`, and `hold=` is the last assignment of its line. C4.6's sentence on it is the coordinator's to add on `work/docs-2b` (ruling 9): Task 1 checks that it is there and edits no contract.
12. **The pin of C8.9** is a test over the three places the gateway reports the markers (the launcher's word, the record, the health snapshot's example); the code carried the five already, and nothing else of it changes.
13. **`reading` reads `pending` as the session having moved on and as nothing proved at acceptance**, as C8.12 says of a Claude session; whether a Pi or Codex questionnaire reads so is not known (ruling 13), and that function is the one place to change.
14. **The spool is the sources' to give** (`Sources.spool`), and the engine never calls `spool_dir`: a `FakeSources` has none unless a test gives one, and each `LiveSources` of the suite is given one under its `tmp_path`, so that no test's tick lists hera's production spool.
15. **The launcher's `identity` is a read of the sources** (`Sources.identity`), made from the copy that the transcripts' own `copy_dir()` names, by `readers.transcripts.identity_for`, which is `executors.conductor._identity` moved to where a reader can call it. It is not read through `routercopy.current(db, cfg)`: `LiveSources` holds no store, and the transcripts already name the approved copy. It never calls `writable_copy`, and it is paced with the `question` read it serves.
16. **Two clocks, named.** A tick's rules judge by `snap.now`: the transcript watch's pace and trigger, a declaration's 600 s, the 10 s pace, each `judged_at` and `ended_at`. `ctx.clock.now()` is read in two places only: the time of rule 7's close, which C1.8 gives as the time of the read, and the pace's `now` under the session's lock in Task 10, where no snapshot stands.
17. **Task 7 is three tasks**, 7a to 7c, each with its own test file and commit. Between them the branch holds two stated gaps: after 7a a record with no options waits, and until 7c no declaration is capped.
18. **An `uncertain` `ask:` item's declaration ends**, and the item stays `uncertain` until John marks it read: its label may have been typed, so nothing more is read of its session for it and no rule closes it. It counts for the cap while it is in the stream, as C8.12's list of open items has it. A `sending` item's declaration stands, and a `marked_read` item's stands until its session moves on or ends, which then ends the declaration and leaves the item marked read.
19. **A line the signal passed over is remembered for the life of the process**, by its steward, q-id and hash, in the engine's memory. A restart forgets it, so a line first met late, whose file is written again fresh after a restart, can be counted and judged `missed` once: the same kind of false `missed` that ruling 12 accepts, and listed for the coordinator below.
20. **`prose_text` removes `**`, `__` and the backtick in one pass**, as the director's line does (`director/direct_threads.py` at the live HEAD, read on 2026-11-13); the contracts' sentence allows three passes too, and two vectors tell them apart.
21. **A steward's record fills by letter.** Where the line in use is the page's or the last response's and differs from the record's own, each option that both have takes the record's consequence and star for its letter; C8.11 joins a record to its page by `line` and says nothing of a record that lags its page by a turn.
22. **The end-to-end tests keep the suite's form**: a plain test function whose waits are awaited in its own `go()`, driven by `helpers.run`, since the suite has no pytest-asyncio; and `ticked` is imported from `tests/test_e2e_dialog.py`, not moved, as the suite's test modules import one another.

## What stays open

- **Ruling 13's second check** (what a `question` read reports while a Pi or Codex questionnaire is open) could not be staged by the coordinator. The plan builds to C8.12's assumption behind `declared.reading`. Until a real questionnaire is read, a declared poll of a Pi or Codex session that opens a questionnaire after asking may leave as `Resolved in the session` early, or stay until its session ends; neither types anything.
- **`prose_text`'s vectors** were worked from the contracts' steps and from the director's function as the live conductor's HEAD holds it (one pass for the three marks). Task 6 still has the implementer read the function at the commit the build runs on before committing. No test runs the director's code, since the launcher has no subcommand for it and adding one is a director's change (ruling 2).
- **The count of the helper's vectors** (74 and 11) is this plan's reading of `128f79b`; Task 3's implementer counts again and pins what he finds. If the steward text's branch moves before the build, the coordinator names the commit to read.
- **Whether the fixture's response with no request before it reads `completed`** through the approved copy is settled by Task 11's first end-to-end test, with the fallback its Step 3 gives.
- **For John, listed by the rulings and unchanged here:** the cap's one place to reverse (`declared.capped`); `inbox-declare`'s home in this repository; `time_sensitive` in a steward's record only on the worker's or his own word; one run of the tool from a real pane of each harness, which no task here makes.
- **Remote sessions' declarations** are read by nobody (ruling 2): the spool reader takes hera's alone, and a remote's record changes nothing.
- **For the coordinator, before the build:** Task 1's Step 0, ruling 13's first check, which this plan's writer did not run against the live agent-deck; and C4.6's sentence on `dev-fleet set <title> hold=<reason>`, which Task 1's Step 1 will not pass without.
- **For the coordinator, to rule or to accept:** how an `uncertain` `ask:` item leaves, which is by Mark read alone here (Decision 18), C8.12 saying only that it is never retried; the false `missed` after a restart (Decision 19); and what a record whose line lags its page fills (Decision 21).
- **Two tests are given by their assertions and a set-up in words**, both on the notifier's test files, which were still landing when this plan was written: Task 10's `test_an_answer_from_a_notification_goes_the_same_way_not_held` (`tests/test_ha_dispatch.py`'s tap) and Task 11's `test_a_declared_chat_carries_reply_and_done_for_now_to_the_fake_home_assistant` (`tests/test_e2e_ha.py`'s set-up). Each implementer names the helpers he used.
- **Helpers this plan writes against code it could read but not run.** The test helpers are given with their bodies, written from the code of `work/gateway-4` as it stood on 2026-11-13, with no test run. Where a helper's body meets a signature that has moved (the fix wave was still landing in `notify/`, `api/ha.py` and `devfleet/`), the implementer keeps the helper's name and what it returns, changes its body, and says so.

