# Gateway Dashboard (Phase 2B) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The gateway serves the dashboard of design section 10: one snapshot of every host, session, conductor, steward and topic with the status word and reason it derives for each session, a revision and a stream frame that follow only what the snapshot shows, the said and doing lines of the rows on screen, a session's and a steward's detail, and a development fleet that reaches every status word, so that the app can be built and run against it with nothing live touched.

**Architecture:** The readers keep a little more of what they already read (the catalog a row's background work, `archived` and `exit_code`; the scanner state its limit jobs; the steward reader purpose, members and S4's stamp), and two new readers run agent-mail's `channels` and `doctor` and agent-deck's `session output` under their own paces. A pure module, `shape/fleet.py`, turns one row and what stands around it into C3.8's word, its reason and C11.9's doing line; one collector, `agent_inbox/fleet.py`, fed by the engine's tick, builds C3.7's snapshot from the catalog, the stewards, the scanner state, the store and the mail reader, and owns `fleet_rev`, while `api/fleet.py` serves the snapshot and the three new reads and the stream sends a `fleet` frame when the revision moves. The development fleet gains listed-only fixtures, a remote, a stand-in `agent-mail` and `dev-fleet set`.

**Tech Stack:** Python 3.14, aiohttp, SQLite (the gateway's store), pytest (`filterwarnings = error`), tmux on the fixture fleet's own socket, the conductor venv's interpreter for the launcher.

**Spec:** `/Users/johnw/Products/agent-inbox-docs-2b/docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` ("the contracts", `Cn`: C3.7, C3.8, C1.6, C2.4, C3.1, C3.2, C4.6, C8.5, C10.1, C10.2, C11.1, C11.9, C11.10 above all) and `/Users/johnw/Products/agent-inbox-docs-2b/docs/superpowers/specs/2026-11-07-agent-inbox-design.md` ("the design", `§n`: §10, §12.2, §13.13), both on `work/docs-2b`. Where that copy and `/Users/johnw/Products/agent-inbox-int`'s differ in a section phase 2A amended (C1.2, C3.1, C3.3, C3.4, C8, C10.1, C11.1 to C11.7), the latter is the newer; the worktree this plan is built in holds the two merged, at `docs/superpowers/specs/`. The coordinator's rulings bind both: `/Users/johnw/Products/agent-inbox-design/notes/scope-2/rulings-2b.md` (1 to 22) and `rulings.md` beside it. This plan implements units D1 to D14 and D16 to D20 of `/Users/johnw/Products/agent-inbox-design/notes/scope-2/gateway-dashboard.md`; D0 is the contracts, and D15 (steward Pause and Resume) is not built (ruling 7).

**Branch and worktree:** `work/gateway-3` in `/Users/johnw/Products/agent-inbox-gateway-3`, which the coordinator makes from the merged phase 2A tree (`work/integration-2a` at a0333d2) with the dashboard's documents merged in. Every path below is relative to that worktree; the line numbers are a0333d2's. Every command runs from `/Users/johnw/Products/agent-inbox-gateway-3/gateway`. If `gateway/.venv` is absent, make it as `gateway/README.md` ("Set up and test") says.

## Global Constraints

- **Nothing touches hera's live state.** No `launchctl`; nothing under `~/.local/share/agent-inbox`; no write to the live conductor (`~/.local/share/agent-deck/conductor`: `git log`, `git show` and reads only); no tmux server but a test's own or the fixture fleet's, with `TMUX` emptied; no real agent-deck and no real agent-mail, by any test or any step; no device and no keychain. The development gateway (`--env dev`, state under `~/.local/share/agent-inbox-dev`, port 7444) is where things run, and only in Task 15, the coordinator's.
- **Commits** are signed and name their paths, from the worktree's root, where the paths begin `gateway/`: `git add <paths> && git commit -S -m "<subject>" -m "$TRAILERS" -- <paths>`, with `TRAILERS` the two lines `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc`, so that every message ends with them. No push, rebase, reset, stash or amend.
- **Models and reports.** Every agent that builds or reviews this plan runs on the model the coordinator names. Implementers write no report file: their structured result is the report.
- **Every line John reads is a vocabulary row** of `agent_inbox/vocab.py`, pinned row for row to its contract table by `tests/test_vocab.py`: here C3.8's reasons, C11.9's doing lines and C11.1's `session_not_listed`. No line is written inline in another module. The app composes C11.10's lines; the gateway serves none of them.
- **TDD.** Each task writes its failing test first, sees it fail, implements, sees it pass, then commits.
- **Tests:** `.venv/bin/python -m pytest -W error <files> -q`. Fixture-fleet tests are marked `hera` and run as `env -u TMUX .venv/bin/python -m pytest -W error -m hera <files> -q`. Every task's pass step ends with the whole suite but the fixture fleet's, `.venv/bin/python -m pytest -W error -q -m 'not hera'`. An existing test whose expectation this plan changes is amended in the task that changes it, and the task names it. Every CLI call in a test passes `--state-dir` under its `tmp_path`.
- **No wall-clock bound a loaded hera can break.** Time in a test is the `FakeClock`'s; a read that must be "still running" waits on an `asyncio.Event` the test sets; no test sleeps to let time pass, and a positive wait is `helpers.until(..., timeout=60)`.
- **Development-only code has no path in production.** `devfleet/` is reached only from the `dev-fleet` commands, each refused, exit 1 with its reason on stderr, by a production configuration (`fleet._development`); `agent_mail` is the stand-in's only while `env == "dev"`; `devbin/agent-mail` runs nothing without `TMUX_TMPDIR`.
- **No invisible characters** in any file: no U+00A0, no zero-width or bidi characters, no tabs in Python sources. A test names such a character only as an escape (`\u200b`, `\u2028`).
- **The status word** (C3.8, ruling 1): nine `status` values, `unreachable`, `needs_you`, `error`, `limited`, `paused`, `stale`, `working`, `idle`, `stopped`, in that precedence; 26 reason codes; every `reason.text` fixed text that quotes no session's words; `{time}` hera's local `HH:MM`, `{HH:MM}` a steward's UTC time. Working and Idle are R2's one rule (`director/direct_threads.py` at 38a1822), a remote's row read by its `substate_detail` alone (ruling 2).
- **What the gateway runs** (C3.7): `agent-deck list --json` every 10 s, `remote sessions <name> --json --with-errors` every 60 s, `conductor status --json` every 30 s (all three as built); `<agent_mail> channels` every 60 s and `<agent_mail> doctor` every 300 s, exactly those two command lines, each with a 15 s timeout; `session output --json [--if-version <v>] <id>` (through `remote <name>` for a remote's session) only for the two session reads. Never `agent-mail pending`, `steward-signals signals` or `probe`, and never agent-deck's `health --json`.
- **`fleet_rev`** (CC-51) counts from 1 at the gateway's start, in memory, and grows by one whenever the snapshot's content changes: any value except `fleet_rev`, `at`, the `as_of` of a source, a host or a session, and a session's `last_activity_at`. The `fleet` frame (CC-52) is `{"fleet_rev", "at"}` alone, with no `id:`, at most one every 10 s to a stream, the newest revision; a stream that opens gets none until the next move.
- **The session reads** (CC-53, CC-54): at most 50 ids; a session's `session output` for the on-screen read at most once in 60 s for all devices together, for the detail when the cached read is older than 10 s; at most 4 calls to remote hosts and 8 to hera at once; the call waits at most 5 s; a session on an unreachable host is not read. Budgets per device (C3.2): the on-screen read 30 a minute, a minute's worth at once, on a fourth budget; the two details 30 a minute likewise on a fifth; the fleet itself is not paced.
- **Caps** (CC-24): `said` 200 characters, a task 80, a `substate_detail` 200, a purpose 500, each cut ending in `…`; a last response 64 KiB and DIGEST.md 32 KiB of UTF-8, cut at the last line end within it; five decisions.
- **SEC-11** (ruling 13). Of a row the catalog reads only its named fields; of `background_work` only `kind`, `count`, `task`, `step`, `steps`, `elapsed` and `source`; a task passes the sanitizer and its cap; for a shell, a monitor or a watcher only the kind is kept and shown, never its task or its command line. `command` and any environment are never read.
- **Positron** (C1.6, ruling 5). The snapshot, the frame and the steward detail serve every title whole with `positron` marked, and no said line, doing text or last response of any session; `GET /v1/sessions?ids=` and `GET /v1/sessions/{session_id}` serve a Positron session's words whole, as any other's. No log line of the gateway's holds a title, a said line, a doing line, a response, a purpose, a member, a decision or a digest: `log_event` is given ids, codes and counts alone.
- **Health** (C10.1): `sources.channels` is `unreadable` before the first good read and while the last run failed, `stale` while the last good read is more than 180 s old; `sources.mail_doctor` likewise, `stale` past 15 minutes; `sources.session_output` is `unreadable` while the last three `session output` calls to sessions on hera, made for two sessions or more, all failed, and `ok` before any call and once one succeeds.
- **Not built** (rulings 7 and 8): no pause, resume, stop, restart or launch call. Paused is shown only while a steward's `steward-state.json` holds `paused` (S4), which no production steward writes until agent-mail's own change lands.

## Review Focus

1. **An agent-mail whose text is not the form the parser knows** (an upgrade on hera adds a mark or moves a field; a purpose that holds `; `; sixty channels cut at 8 KB): the Topics are never served empty in place of a failed read; the last good topics stay, with their time, and `sources.channels` says `unreadable`. Tests `test_channels_are_read_from_the_right` and `test_a_failed_read_keeps_the_last_topics_and_says_unreadable` in Task 6, `test_a_failed_channels_read_never_empties_the_topics` in Task 8.
2. **A fleet at work watched from a quiet phone**: sessions that work move `last_activity_at`, a workflow's step and its elapsed time at every listing; none of it moves `fleet_rev`, so no frame is sent and the app reads nothing again. Tests `test_activity_elapsed_and_an_unchanged_listing_move_no_revision` in Task 8 and `test_no_frame_follows_a_listing_that_changes_only_activity` in Task 9.
3. **A remote that hangs while John scrolls the Fleet** (clio asleep, andoria-08's ssh stalled): the on-screen read answers after its wait from the cache, starts at most four remote reads, none for a host whose listing failed, and never a second read of a session whose first still runs. Tests `test_a_hung_remote_costs_one_read_each_and_the_call_answers_without_it` in Task 7 and `test_the_onscreen_read_answers_while_a_read_still_runs` in Task 10.
4. **A shell's command line that carries a secret** (`export TOKEN=… && ./run` as a background shell's task, or in a remote row's `substate_detail`, a detail that names a shell: it begins `bash`, or `N shell`, or holds one of C3.8's shell words), and a Positron title on its way to the log: the task is never kept, the doing line says `background shell`, and no log line holds a session's words. A remote row's bare command line that names no shell is the boundary: C3.8 reads it as a tool's and C11.9 serves it as `{detail}`, sanitized, with the credentials masked and its other words shown. Tests `test_background_work_keeps_its_named_sub_keys_and_never_a_shells_task` in Task 2, `test_a_detail_that_names_a_shell_never_reaches_the_doing_line` and `test_a_remote_rows_command_line_that_names_no_shell_is_a_tools_detail_and_is_served_sanitized` in Task 3 and `test_no_log_line_carries_a_title_a_said_line_or_a_response` in Task 10.
5. **A steward's files caught half written or out of their form** (STATUS mid-rewrite, `"paused": true`, a TOPIC.md with no Members, a DIGEST.md of megabytes or not UTF-8, a steward with no directory at all): its row shows what can be read, nothing is refused and nothing waits. Tests `test_a_stewards_files_out_of_form_read_as_none_of_them` and `test_digest_is_read_on_request_only_and_bounded` in Task 5, `test_a_steward_whose_files_cannot_be_read_is_served_with_nulls` in Task 11.

## What this plan needs from the other plans, and in what order

- **The coordinator's merge, first.** `docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` in the worktree must hold both `work/docs-2b`'s dashboard sections (C3.7, C3.8, C11.9, C11.10, C11.1's `session_not_listed`) and phase 2A's amendments (C11.1's `placeholder_text` among them), because `tests/test_vocab.py` pins the vocabulary to that file. C11.1 then has 70 rows; Task 1's first step checks it. The merged file is `work/docs-2b` as of 27b2f50 (the dashboard's contract, 69 rows of C11.1 with `session_not_listed`) with phase 2A's amendments, and without the notifier's contract, which another hand is writing into the same file, uncommitted while this plan is written: C7.6 to C7.9, C10.1's notifier rows, C11.11, C4.6's `dev-fleet ha` and `dev-fleet tap`, and nine rows of C11.1 (`ha_action`, `ha_secret`, `ha_source`, `ha_user`, `ha_device`, `unknown_tag`, `nonce_invalid`, `nonce_used`, `nonce_expired`).
- **The notifier's gateway plan** (being written; its contract is the one named above). Nothing here needs its code, and it needs none of this plan's but the vocabulary's counts. `test_refusals_are_c11_1_row_for_row` holds `REFUSALS` equal to the whole of C11.1, so a worktree's contracts may hold a plan's C11.1 rows only once that plan's vocabulary task is built there: with the notifier's nine in the file and not in `vocab.py`, Task 1 cannot pass, for a reason no task of this plan owns, and its first step stops. Where the coordinator has both plans built on one branch, the contracts gain each plan's rows with that plan's vocabulary task, and the second of the two reads every count of C11.1 as the first's plus its own: 79 where this plan says 70, should the notifier's vocabulary task be built first.
- **The app's dashboard plan** (`docs/superpowers/plans/2026-11-13-app-dashboard.md` on `work/docs-2b`): Tasks 1 to 14 here need nothing of it. Task 15 needs its Tasks 1 to 12 built on `work/app-3` and runs its Task 13's table, in this order of what the gateway gives it: (1) `GET /v1/fleet` whole with `fleet_rev` and the `fleet` frame (Tasks 8 and 9); (2) `GET /v1/sessions?ids=`, `GET /v1/sessions/{session_id}` and `GET /v1/stewards/{name}` with `?digest=1`, their refusals `malformed`, `session_not_listed`, `not_a_steward` and `rate_limited`, on the fourth and fifth budgets (Tasks 10 and 11); (3) health's `sources.channels`, `sources.mail_doctor` and `sources.session_output` (Task 9); (4) the development fleet (Tasks 12a, 12b and 13).
- **One vector for both** (ruling 22). Task 8 serves C3.7's first example from the collector and compares it with the contracts' own block; once the app's `app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/fleet-full.json` is in the same tree, the same test file compares it with that example moved five days back. Task 10 serves the on-screen example with its doing line `workflow: ledger-check · 3/5 · 6m12s` (ruling 20).
- **Two rows of the app's Task 13 read differently against this fleet**, for the coordinator to carry into its run: row 4 is run on `dev-idle`, since `dev-menu` holds an open poll and Needs you precedes Working, and its row turns Working within about 15 s, not 10 (the next listing, then the engine's next tick: Decision 1); row 13's session is titled `conductor-dev-ops`, its conductor `dev-ops`.
- **Merging:** the gateway first, as in phase 2A. An app before the dashboard ignores the snapshot's new keys and the `fleet` frame.

## Conventions

- **The test clock.** `make_ctx` stands at `CTX_NOW`, 2026-11-07T22:20:10Z. C3.7's examples are dated 2026-11-12; a test that serves one sets `ctx.clock.t = parse_ts("2026-11-12T22:20:05.000Z")` (which leaves the monotonic reading where it was) and signs with that time: the new test modules define `get(ctx, c, d, path, query="", scalar=1)` as `tests/test_reads.py:17` does, with `created=int(ctx.clock.now())`. hera's zone is `America/Los_Angeles`: 20:14Z is `12:14`.
- **Ids.** `ARES = "0a1b2c3d-1794000000"`, `POSITRON = "9b8a7c6d-1794005000"`, `DIRECTOR = "3c4d5e6f-1794001200"`, `NIX = "5e6f7a8b-1794003600"`, `LEDGER = "7f6e5d4c-1794002400"`, `PI = "1a2b3c4d-1794000600"` (C3.7's); the first, second and fourth are also `tests/fixtures/catalog_list.json`'s three.
- **A row for a pure test.** `S(remote=None, **row)` is `parse_session({"id": ARES, "title": "ares-pipeline", **row}, remote or "hera", remote)`: `row` holds agent-deck's own keys (`status`, `substate`, `substate_detail`, `background_work`, `exit_code`, `conductor_name`).
- **From `tests/test_reads.py`:** `listed_catalog`, `director_row`, `remote_catalog`, `NIX_ROW`, `ANDORIA`, `CLIO`, `refusal`, `add`; from `tests/test_sync.py`: `frames`. New test modules import them.
- **The fixture steward has a STATUS.** `tests/fixtures/conductor/nix-steward/STATUS`, which `make_ctx(with_fixture_fleet=True)` copies, is `20261107T224000Z tick=15 open=2 active=1 waiting-john=1 last-post=20261107T220000Z doorbell=ok`, stamped twenty minutes after the test clock: in every such context `nix-steward`'s `steward.status` is that line's, it is not stale, and its session reads `needs_you`, `1 waiting on you`, until a test writes another STATUS.
- **Two modules are named `fleet`.** In a test of the development fleet, `fleet` is `agent_inbox.devfleet.fleet`, as those tests import it today; the collector's module is `agent_inbox.fleet`, and a test reaches the collector as `ctx.fleet`.
- **The contracts' examples** are read from the contracts, never copied: `helpers.contract_blocks("3.7")` gives section 3.7's fenced `json` blocks in order: `[0]` the on-screen read, `[1]` the steward detail's shape (no JSON: it holds `{…}`), `[2]` the snapshot, `[3]` the session detail.

## File map

- Create `agent_inbox/shape/fleet.py`: the background kind, busy, the doing line, the status word, the said line, the last response's block. Pure.
- Create `agent_inbox/readers/agentmail.py`: the two agent-mail command lines, their parsers, the reader and its two health states.
- Create `agent_inbox/readers/said.py`: the last-response cache, its pace and its caps, `sources.session_output`.
- Create `agent_inbox/fleet.py`: the collector, the snapshot's serializers, `fleet_rev`, the steward detail.
- Create `agent_inbox/api/fleet.py`: `GET /v1/fleet`, `GET /v1/sessions`, `GET /v1/sessions/{session_id}`, `GET /v1/stewards/{name}`.
- Create `agent_inbox/devfleet/fake_mail.py` and `devbin/agent-mail`: agent-mail's stand-in.
- Modify `agent_inbox/vocab.py`, `sanitize.py`, `ids.py`, `logrule.py`, `config.py`, `context.py`, `limits.py`, `health.py`, `engine.py`, `server.py`, `readers/{catalog,scanstate,stewards,run}.py`, `api/{app,reads}.py`, `devfleet/{fleet,fake_cli,panes,talkback,fixture_steward}.py`, `cli.py`, `README.md`.
- Tests: new `tests/test_fleet_shape.py`, `tests/test_agentmail.py`, `tests/test_said.py`, `tests/test_fleet.py`, `tests/test_fleet_reads.py`, `tests/test_fake_mail.py`, `tests/test_e2e_fleet.py`; extended `tests/helpers.py` and the existing `tests/test_*.py` named per task.

---

### Task 1: The dashboard's vocabulary, pinned to the contracts

**Files:**
- Modify: `gateway/agent_inbox/vocab.py:15-86` (REFUSALS: one row, after `not_a_steward`), and new tables after `CONTROL_EFFECTS` (`:249-259`)
- Test: `gateway/tests/test_vocab.py` (new tests; `:20`, `:99` and `:450`'s counts)

**Interfaces:**
- Consumes: the merged contracts; `tests/test_vocab.py`'s `contract_table`, `quoted`, `CONTRACTS`.
- Produces:
  - `REFUSALS["session_not_listed"] = (404, "Session not listed.")`.
  - `FLEET_STATUSES: tuple[str, ...]`, the nine in C3.8's order.
  - `FLEET_REASONS: dict[str, tuple[str, tuple[str, ...]]]`: each reason code's `status` and its lines, in C3.8's row order; a row with two lines holds both, the one with a placeholder first. `{HH:MM}` is `{hhmm}`, as everywhere in `vocab.py`.
  - `DOING: dict[str, str]`, C11.9's eleven lines in its order, keyed `workflow_task`, `workflow`, `agent_task`, `agent`, `shell`, `monitor`, `watcher`, `other`, `progress`, `elapsed`, `detail`.
  - `FLEET_SOURCES: tuple[str, ...] = ("channels", "mail_doctor", "session_output")`: C10.1's three sources of the fleet, the keys Task 9's health serves.

- [ ] **Step 1: Check that the worktree's contracts are the merged ones**

Run: `grep -cE '^\| .session_not_listed. |^\| .placeholder_text. |^### 3\.8 The status word|^### 11\.9 The doing line' ../docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md`
Expected: `4`. Anything else: stop and tell the coordinator which side of the merge is missing.

Then run: `grep -cE '^\| .(ha_(action|secret|source|user|device)|nonce_(invalid|used|expired)|unknown_tag). \|' ../docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md`
Expected: `0` (the nine names are spelled out because C11.1 has a `nonce_replayed` of its own, and C7.6's table has `ha_host` and `ha_iphone`). Anything else: stop and tell the coordinator that the notifier's refusals are in the contracts and not in `vocab.py` ("What this plan needs from the other plans").

- [ ] **Step 2: Write the failing tests**

In `tests/test_vocab.py` every pinned count of C11.1 becomes 70: `test_refusal_table_is_c11_1`'s (`:20`), `test_refusals_are_c11_1_row_for_row`'s (`:99`, its comment gaining `phase 2B: session_not_listed`) and `test_phase_2a_refusals`'s two (`:450`). Then add:

```python
def test_fleet_reasons_are_c3_8_row_for_row():
    rows = contract_table("3.8")
    assert len(rows) == 26 == len(FLEET_REASONS)
    # the usage_limit row's When cell holds an escaped bar, which contract_table splits: a row is read from its two ends
    assert [quoted(row[-2])[0] for row in rows] == list(FLEET_REASONS)
    for row in rows:
        status, code = quoted(row[1])[0], quoted(row[-2])[0]
        assert FLEET_REASONS[code] == (status, tuple(quoted(row[-1])))
        assert int(row[0]) == FLEET_STATUSES.index(status) + 1 and row[2] == status.replace("_", " ").capitalize()
    assert FLEET_STATUSES == ("unreachable", "needs_you", "error", "limited", "paused", "stale", "working", "idle",
                              "stopped")
    assert FLEET_REASONS["host_unreachable"] == ("unreachable", ("{host} unreachable since {time}",))
    assert FLEET_REASONS["waiting_on_you"] == ("needs_you", ("{n} waiting on you",))
    assert FLEET_REASONS["process_exited"] == ("error", ("process exited with code {n}", "process exited"))
    assert FLEET_REASONS["usage_limit"] == ("limited", ("usage limit, resets {time}", "usage limit"))
    assert FLEET_REASONS["paused"] == ("paused", ("paused since {hhmm}Z",))
    assert FLEET_REASONS["status_old"] == ("stale", ("no STATUS since {hhmm}Z",))
    assert FLEET_REASONS["no_progress"] == ("stale", ("no pane progress since {time}", "no pane progress for 30 min"))
    assert FLEET_REASONS["queued"] == ("stopped", ("queued; starts when its group has room",))

def test_doing_lines_are_c11_9_row_for_row():
    assert [quoted(row[1])[0] for row in contract_table("11.9")] == list(DOING.values())
    assert DOING == {"workflow_task": "workflow: {task}", "workflow": "workflow", "agent_task": "agent: {task}",
                     "agent": "agent", "shell": "background shell", "monitor": "monitor", "watcher": "watcher armed",
                     "other": "background work", "progress": " · {step}/{steps}", "elapsed": " · {elapsed}",
                     "detail": "{detail}"}

def test_session_not_listed_is_c11_1s_row():
    assert len(REFUSALS) == 70 and len(contract_table("11.1")) == 70
    assert REFUSALS["session_not_listed"] == (404, "Session not listed.")
    assert list(REFUSALS)[list(REFUSALS).index("not_a_steward") + 1] == "session_not_listed"

def test_the_fleet_headers_failure_lines_name_the_sources_health_serves():
    text = CONTRACTS.read_text(encoding="utf-8")
    lines = {"channels": "Topics unreadable: agent-mail channels failed",
             "mail_doctor": "Mail pause unknown: agent-mail doctor failed",
             "session_output": "Last responses unreadable: agent-deck session output failed"}
    assert FLEET_SOURCES == tuple(lines)
    header = next(line for line in text.split("\n") if line.startswith("**The Fleet's header line**"))
    row = next(row for row in contract_table("11.10") if row[0].startswith("a fleet source that is"))
    for source, said in lines.items():
        assert f"`{source}`, `{said}`" in header and f"`{said}`" in row[1] and f"| `sources.{source}` |" in text
```

- [ ] **Step 3: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_vocab.py -q`
Expected: FAIL (`ImportError: cannot import name 'FLEET_STATUSES'`).

- [ ] **Step 4: Add the tables to `agent_inbox/vocab.py`**

Copy each row verbatim from C3.8, C11.9 and C11.1. The module's docstring gains one sentence: the fleet's reasons and doing lines are C3.8's and C11.9's, and C11.10's lines are the app's.

- [ ] **Step 5: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_vocab.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /Users/johnw/Products/agent-inbox-gateway-3
TRAILERS='Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc'
git add gateway/agent_inbox/vocab.py gateway/tests/test_vocab.py
git commit -S -m "gateway: the dashboard's vocabulary, pinned to C3.8, C11.9 and C11.1" -m "$TRAILERS" -- gateway/agent_inbox/vocab.py gateway/tests/test_vocab.py
```

Every later commit step gives its subject and its paths; it is made the same way, from the worktree's root.

---

### Task 2: What the readers keep: a row's background work, `archived` and `exit_code`; the scanner's limit jobs

**Files:**
- Modify: `gateway/agent_inbox/sanitize.py` (two functions after `sanitize`, `:313`)
- Modify: `gateway/agent_inbox/readers/catalog.py:1-4` (docstring), `:27-30` (KEEP), `:35-53` (Session), `:89-100` (`parse_session`), `:214-220` and `:265-270` (the conductors' read time), and two methods beside `sessions()` (`:286`)
- Modify: `gateway/agent_inbox/readers/scanstate.py:70-75` (StateView), `:260-272` (`parse_view`)
- Test: `gateway/tests/test_catalog.py` (`:295-302` rewritten, `:340-347` amended), `gateway/tests/test_sanitize.py`, `gateway/tests/test_scanstate.py`

**Interfaces:**
- Consumes: `sanitize.sanitize`.
- Produces:
  - `sanitize.cut(text: str, most: int) -> str`: `text` when it has `most` characters or fewer, else its first `most - 1` and `…`.
  - `sanitize.cut_bytes(text: str, most: int) -> tuple[str, bool]`: `(text, False)` when its UTF-8 is `most` bytes or fewer; else the text up to and including the last LF within the first `most` bytes, or with no LF there the whole characters within them, and `True`.
  - `catalog.BACKGROUND_KEYS = ("kind", "count", "task", "step", "steps", "elapsed", "source")`, `catalog.BACKGROUND_KINDS = ("workflow", "agent", "bash", "monitor", "watcher")`, `catalog.TASK_MOST = 80`, `catalog.ELAPSED = re.compile(r"[0-9]+[hms](?: ?[0-9]+[hms])*")`.
  - `catalog.Background(kind: str, count: int | None, task: str | None, step: int | None, steps: int | None, elapsed: str | None, source: str | None)`, frozen. `kind` is one of BACKGROUND_KINDS or `unknown`.
  - `catalog.parse_background(value: object) -> Background | None`:
    - nothing, or anything falsy (`{}`, `""`, `[]`), is `None`; anything else that is no dict is `Background("unknown", …)` with every other field `None` (R2's rule);
    - a dict is read by `{name: value.get(name) for name in BACKGROUND_KEYS}`, its only reads; a kind outside BACKGROUND_KINDS is `unknown`; `count`, `step` and `steps` are kept when an `int` that is no `bool` and not negative; `task` only for `workflow` and `agent`, a string, sanitized, its runs of white space one space, cut at TASK_MOST, `None` when empty; `elapsed` only when it fullmatches ELAPSED; `source` only when `pane`, `transcript` or `pane+transcript`.
  - `Session` gains its last three fields, each with a default so that every existing construction stands: `background: Background | None = None`, `archived: bool = False` (true only for JSON `true`), `exit_code: int | None = None` (an `int` that is no `bool`).
  - `Catalog.by_host() -> list[tuple[str, list[Session]]]`: each host of `hosts()`, hera first, then each remote in agent-deck's order, then any other; each with its sessions in its listing's order, a session that a remote lists left out of hera's. Archived sessions are in it; `sessions()` and `session()` are unchanged.
  - `Catalog.conductors_at() -> float | None`: the clock's time at the last `conductor status` read that was got; `None` before one.
  - `StateView.limit_jobs: dict[str, tuple[float, ...]] = field(default_factory=dict)`: for each `where` of `session_limit_continue_jobs`, its entries' `scheduled_for` times, ascending.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_catalog.py: `test_no_field_outside_keep_is_read_and_a_viewer_gives_its_activity_only` (:295) becomes
BASH = {"kind": "bash", "source": "transcript", "pid": 4242, "command": "LEAK-command", "env": {"LEAK": "1"},
        "task": "export TOKEN=sk-ant-api03-LEAKLEAKLEAKLEAKLEAK && agent-mail watch x --doorbell --parent 4242"}

def test_background_work_keeps_its_named_sub_keys_and_never_a_shells_task():
    others = ("command", "env", "environment", "extra_args", "path", "account", "profile", "model", "model_id",
              "created_at", "status_source", "skip_permissions", "parent_project_path")
    viewer = {"name": "LEAK-name", "tty": "LEAK-tty", "user": "LEAK-user", "width": 137, "height": 43,
              "activity": "2026-11-06T19:14:47-08:00"}
    work = ReadsByKeyOnly(BASH)
    row = {**ROWS[0], **{name: "LEAK-" + name for name in others}, "viewers": [viewer], "background_work": work,
           "archived": True, "exit_code": 137}
    session = parse_session(row, "hera", None)
    assert session.background == Background("bash", None, None, None, None, None, "transcript")
    assert sorted(work.reads) == sorted(BACKGROUND_KEYS)            # each named sub-key once, and nothing else of it
    assert (session.archived, session.exit_code, session.viewer_activity) == (True, 137, (1794021287.0,))
    assert "LEAK" not in repr(session)

@pytest.mark.parametrize("given,kept", [
    (None, None), ({}, None), ("", None), ([], None),
    ("yes", Background("unknown", None, None, None, None, None, None)),
    (["sleep"], Background("unknown", None, None, None, None, None, None)),
    ({"kind": "workflow", "task": "ledger-check", "step": 3, "steps": 5, "elapsed": "6m12s", "source": "pane"},
     Background("workflow", None, "ledger-check", 3, 5, "6m12s", "pane")),
    ({"kind": "workflow", "task": "audit  ghp_" + "A1b2C3d4" * 5 + "\nline two", "step": 0, "steps": 5},
     Background("workflow", None, "audit ghp_⟨masked 44⟩C3d4 line two", 0, 5, None, None)),
    ({"kind": "agent", "task": "x" * 200}, Background("agent", None, "x" * 79 + "…", None, None, None, None)),
    ({"kind": "monitor", "count": 1, "task": "1 monitor", "source": "pane"},
     Background("monitor", 1, None, None, None, None, "pane")),
    ({"kind": "watcher", "task": "Wait for the build marker"}, Background("watcher", None, None, None, None, None, None)),
    ({"kind": "teammate", "task": "1 shell"}, Background("unknown", None, None, None, None, None, None)),
    ({"task": "tail -f x"}, Background("unknown", None, None, None, None, None, None)),
    ({"kind": "workflow", "step": True, "steps": "5", "elapsed": "soon; rm -rf /", "source": "LEAK", "task": " "},
     Background("workflow", None, None, None, None, None, None))])
def test_parse_background(given, kept):
    assert parse_background(given) == kept

def test_archived_and_exit_code_are_read_only_in_their_own_types():
    got = [(s.archived, s.exit_code) for s in (parse_session({**ROWS[0], "archived": a, "exit_code": e}, "hera", None)
                                               for a, e in ((True, 0), ("true", "1"), (None, True), (1, 2.5)))]
    assert got == [(True, 0), (False, None), (False, None), (False, None)]

def test_by_host_lists_hera_first_then_each_remote_and_says_when_the_conductors_were_read(tmp_path):
    cat = ...  # as test_refresh_lists_hosts_and_marks_failures (:28) builds and refreshes it, at FakeClock(1794090000.0)
    assert cat.conductors_at() == 1794090000.0
    assert [(host, [s.id for s in rows]) for host, rows in cat.by_host()] == [
        ("hera", ["0a1b2c3d-1794000000", "5e6f7a8b-1794003600"]),    # 9b8a7c6d is andoria-08's, whatever hera lists
        ("andoria-08", ["9b8a7c6d-1794005000"]), ("clio", [])]
```

`test_keep_and_the_session_fields_are_the_ones_the_contract_names` (`:340`) is amended: `KEEP` ends with `background_work`, `archived`, `exit_code`, and `Session`'s fields with `background`, `archived`, `exit_code`. `test_a_row_is_read_by_the_names_in_keep_and_a_viewer_by_its_activity_alone` (`:328`) stands as it is. A second case of the last test above: before any `refresh_conductors`, and after one that fails, `conductors_at()` is `None` and the earlier time.

```python
# tests/test_sanitize.py
def test_cut_and_cut_bytes():
    assert (cut("abc", 3), cut("abcd", 3), cut("", 3)) == ("abc", "ab…", "")
    assert cut_bytes("one\ntwo\n", 8) == ("one\ntwo\n", False)
    assert cut_bytes("one\ntwo\nthree", 10) == ("one\ntwo\n", True)
    assert cut_bytes("é" * 10, 7) == ("ééé", True)                   # no line end: the whole characters within it

# tests/test_scanstate.py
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
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_catalog.py tests/test_sanitize.py tests/test_scanstate.py -q`
Expected: FAIL (`ImportError: cannot import name 'Background'`).

- [ ] **Step 3: Implement**

`KEEP` gains `background_work`, `archived` and `exit_code`; `parse_session` still reads the row only by `row.get(name) for name in KEEP`. A job's `scheduled_for` is read as `catalog.parse_time` reads a time, an ISO 8601 text that names its offset; `scanstate` cannot import `catalog`, which imports it, so it keeps the same rule in a private `_zoned(text: object) -> float | None`. The catalog's docstring says what is now kept of `background_work`, and that a shell's task never is.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_catalog.py tests/test_sanitize.py tests/test_scanstate.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: the catalog keeps a row's background work, archived and exit code, and the scanner state its limit jobs`. Paths: `gateway/agent_inbox/sanitize.py gateway/agent_inbox/readers/catalog.py gateway/agent_inbox/readers/scanstate.py gateway/tests/test_catalog.py gateway/tests/test_sanitize.py gateway/tests/test_scanstate.py`.

---
### Task 3: The background kind, busy, and the doing line (C3.8's terms, C11.9)

**Files:**
- Create: `gateway/agent_inbox/shape/fleet.py`
- Test: create `gateway/tests/test_fleet_shape.py`

**Interfaces:**
- Consumes: `catalog.Session` with `background` (Task 2), `sanitize.sanitize`, `sanitize.cut`, `vocab.DOING` (Task 1).
- Produces:
  - `shape.fleet.DETAIL_MOST = 200`.
  - `shape.fleet.background_kind(session: Session) -> str | None`: `session.background.kind` when the row carries one; else `watching` for substate `watching`; else, for substate `background-work`, the kind its `substate_detail` begins with, else `shell` or `tool`; `None` when nothing names it. One of `workflow`, `agent`, `bash`, `monitor`, `watcher`, `unknown`, `watching`, `shell`, `tool`, or `None`.
  - `shape.fleet.halted(session: Session) -> bool`: status `stopped` or `queued`.
  - `shape.fleet.busy(session: Session) -> bool`: C3.8's Busy.
  - `shape.fleet.doing_line(session: Session) -> str | None`: C11.9's line, `None` when the session does nothing the line names.

- [ ] **Step 1: Write the failing tests**

The kind's and busy's vectors are R2's own, `director/test_app_turns.py:589-690` at 38a1822 in `/Users/johnw/Products/agent-inbox-director-changes` (`git show 38a1822:director/test_app_turns.py`, read only): copy every row of its three tests, each as agent-deck's row.

```python
from agent_inbox.readers.catalog import parse_session
from agent_inbox.shape.fleet import background_kind, busy, doing_line, halted

ARES = "0a1b2c3d-1794000000"
DOORBELL = "agent-mail watch conductor-nix-steward --doorbell --parent 4242"

def S(remote=None, **row):
    return parse_session({"id": ARES, "title": "ares-pipeline", **row}, remote or "hera", remote)

KINDS = [  # R2's test_background_kind_reads_agent_decks_kind_first, all 30 rows; these and the rest of them
    ({}, None), ({"background_work": {}}, None), ({"status": "running"}, None),
    ({"background_work": {"kind": "bash", "task": "tail -f build.log"}}, "bash"),
    ({"substate": "watching", "background_work": {"kind": "workflow", "task": "landing"}}, "workflow"),
    ({"background_work": {"kind": "shell", "task": "build"}}, "unknown"), ({"background_work": ["sleep"]}, "unknown"),
    ({"substate": "watching", "substate_detail": "1 watching · CI"}, "watching"),
    ({"substate": "background-work", "substate_detail": "workflow landing 1/3 · 2m"}, "workflow"),
    ({"substate": "background-work", "substate_detail": "1 shell · npm test"}, "bash"),
    ({"substate": "background-work", "substate_detail": "2 shells, 1 monitor"}, "bash"),
    ({"substate": "background-work", "substate_detail": "2 watching · CI"}, "watching"),
    ({"substate": "background-work", "substate_detail": "tail -f build.log"}, "shell"),
    ({"substate": "background-work", "substate_detail": "tailscale-audit 2/5"}, "tool"),
    ({"substate": "background-work", "substate_detail": "agent-inbox-understand 1/7"}, "tool"),
    ({"substate": "background-work", "substate_detail": ""}, None), ({"substate": "background-work"}, None)]

@pytest.mark.parametrize("row,kind", KINDS)
def test_the_background_kind_is_r2s(row, kind):
    assert background_kind(S(**row)) == kind

BUSY = [  # R2's test_source_busy_reads_agent_decks_kind_first, all 20 rows, and :690's; these and the rest of them
    ({"status": "waiting"}, False), ({"status": "running"}, True), ({"status": "waiting", "substate": "running"}, True),
    ({"status": "waiting", "substate": "idle-at-empty-prompt", "background_work": {"kind": "agent", "task": "Explore"}}, True),
    ({"status": "waiting", "substate": "watching"}, False),
    ({"status": "running", "substate": "background-work", "substate_detail": "bash 1 shell",
      "background_work": {"kind": "bash", "task": "1 shell", "source": "pane"}}, False),
    ({"status": "running", "substate": "background-work", "substate_detail": "agent Collect the details"}, True),
    ({"status": "running", "substate": "background-work", "substate_detail": "1 shell"}, False),
    ({"status": "waiting", "substate": "background-work"}, False), ({"status": "running", "substate": "background-work"}, True),
    ({"status": "running", "substate": "background-work", "background_work": "yes"}, True),
    ({"status": "running", "substate": "background-work", "background_work": {"kind": "teammate", "task": "1 shell"}}, True)]

@pytest.mark.parametrize("row,expected", BUSY)
def test_busy_is_r2s_and_a_halted_session_never_is(row, expected):
    assert busy(S(**row)) is expected
    for status in ("stopped", "queued"):
        assert busy(S(**{**row, "status": status})) is False and halted(S(status=status))

DOING_ROWS = [
    ({"background_work": {"kind": "workflow", "task": "ledger-check", "step": 3, "steps": 5, "elapsed": "6m12s"}},
     "workflow: ledger-check · 3/5 · 6m12s"),                         # C3.7's on-screen example (ruling 20)
    ({"background_work": {"kind": "workflow", "task": "ledger-check", "step": 0, "steps": 5}}, "workflow: ledger-check · 0/5"),
    ({"background_work": {"kind": "workflow", "elapsed": "18m32s"}}, "workflow · 18m32s"),
    ({"background_work": {"kind": "workflow", "step": 2}}, "workflow"),          # a step with no steps is no progress
    ({"background_work": {"kind": "agent", "task": "Explore the archive"}}, "agent: Explore the archive"),
    ({"background_work": {"kind": "agent"}}, "agent"),
    ({"background_work": {"kind": "bash", "task": DOORBELL}}, "background shell"),
    ({"background_work": {"kind": "monitor", "count": 1, "task": "1 monitor"}}, "monitor"),
    ({"background_work": {"kind": "watcher", "task": "Wait for the build marker"}}, "watcher armed"),
    ({"background_work": {"kind": "teammate", "task": "x"}}, "background work"), ({"background_work": "yes"}, "background work"),
    ({"substate": "watching"}, "watcher armed"), ({"substate": "watching", "substate_detail": "1 watching · " + DOORBELL}, "watcher armed"),
    ({"substate": "background-work", "substate_detail": "bash " + DOORBELL}, "background shell"),
    ({"substate": "background-work", "substate_detail": "tail -f build.log"}, "background shell"),
    ({"substate": "background-work", "substate_detail": "monitor CI"}, "monitor"),
    ({"substate": "background-work", "substate_detail": "watcher Wait for CI"}, "watcher armed"),
    ({"substate": "background-work", "substate_detail": "2 watching · CI"}, "watcher armed"),
    ({"substate": "background-work", "substate_detail": "workflow ledger-check 3/5 · 6m12s"},
     "workflow ledger-check 3/5 · 6m12s"),                            # a remote's workflow: its detail as it stands
    ({"substate": "background-work", "substate_detail": "agent  Collect\nthe details"}, "agent Collect the details"),
    ({"substate": "usage-limit", "substate_detail": "resets 4pm (America/Los_Angeles)"}, "resets 4pm (America/Los_Angeles)"),
    ({"substate": "background-work", "substate_detail": "d" * 300}, "d" * 199 + "…"),
    ({"substate": "background-work"}, None), ({"substate": "running"}, None), ({}, None),
    ({"substate": "idle-at-empty-prompt", "substate_detail": "  "}, None)]

@pytest.mark.parametrize("row,line", DOING_ROWS)
def test_the_doing_line_is_c11_9s(row, line):
    assert doing_line(S(**row)) == line

def test_a_shells_command_line_never_reaches_the_doing_line():      # Review Focus 4
    secret = "export TOKEN=sk-ant-api03-LEAKLEAKLEAKLEAKLEAK && sh -c ./run"
    for row in ({"background_work": {"kind": "bash", "task": secret}},
                {"substate": "background-work", "substate_detail": "bash " + secret},
                {"substate": "background-work", "substate_detail": secret},
                {"substate": "background-work", "substate_detail": "1 shell · " + secret}):
        assert doing_line(S(**row)) == "background shell"
    shown = doing_line(S(substate="background-work", substate_detail="agent Use sk-ant-api03-LEAKLEAKLEAKLEAKLEAK"))
    assert shown.startswith("agent Use sk-a⟨masked") and "LEAKLEAK" not in shown
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_fleet_shape.py -q`
Expected: FAIL (`ModuleNotFoundError: No module named 'agent_inbox.shape.fleet'`).

- [ ] **Step 3: Implement the four functions in `agent_inbox/shape/fleet.py`**

The detail's rule is R2's, copied (C3.8), read on the detail stripped and case-folded:

```python
DETAIL_KIND = re.compile(r"(?:(?P<kind>workflow|agent|bash|monitor|watcher)|[0-9]+ (?P<counter>shells?|watching))(?![\w-])")
SHELL_WORD = re.compile(r"\b(?:sleep|watch|sh -c|bash -c|tail|shell)\b")
IDLE_WORK = ("bash", "monitor", "watcher", "watching", "shell")
```

`DETAIL_KIND` is matched at the detail's start: its `kind`, else `watching` for the counter `watching`, else `bash`; with no match, `shell` when `SHELL_WORD` is found, else `tool`. Busy: substate `running`; else, with no kind, status `running`; else a kind outside IDLE_WORK; never while halted. The doing line, from `session.background` when the row carries one: its kind's line of `DOING` (`workflow_task` or `agent_task` with a task), then `progress` for a workflow whose `step` and `steps` are both given, then `elapsed` when given; else by substate and detail as C11.9 says, `{detail}` being the detail sanitized, its runs of white space one space, cut at DETAIL_MOST, and a detail that holds only white space none. The module's docstring names C3.8, C11.9 and R2's commit.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_fleet_shape.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: R2's background kind and busy rule, and the doing line of C11.9`. Paths: `gateway/agent_inbox/shape/fleet.py gateway/tests/test_fleet_shape.py`.

---

### Task 4: The status word (C3.8's table, total and deterministic)

**Files:**
- Modify: `gateway/agent_inbox/shape/fleet.py`
- Test: `gateway/tests/test_fleet_shape.py`

**Interfaces:**
- Consumes: `background_kind`, `busy`, `halted` (Task 3); `vocab.FLEET_REASONS`, `vocab.line` (`:305`), `clock.ts`, `clock.utc_hhmm`; `scanstate.StateView` with `limit_jobs` (Task 2).
- Produces:
  - `shape.fleet.Around`, frozen, what a session's word turns on beside its own row, every field defaulted: `reachable: bool = True` (its host's last listing was got), `since: float = 0.0` (the host's `since`), `asked: int = 0` (its items in the unread stream of kind `poll`, `yesno` or `chat`), `asking_open: bool = False` (one of its `open_items` is of those kinds), `stalled: bool = False` (a `page:` item whose `native.kind` is `stall` is among its `open_items`), `steward: bool = False` (its `role` is `steward`), `waiting_john: int = 0`, `paused_since: float | None = None`, `stale: bool = False`, `status_at: float | None = None` (STATUS's stamp), `limit_at: float | None = None`, `progress_at: float | None = None`.
  - `shape.fleet.word_of(session: Session, around: Around, tz: str) -> tuple[str, str, str]`: `(status, reason code, reason text)`, the first row of C3.8's table whose condition holds. The text is `vocab.line(FLEET_REASONS[code][1][i], tz, …)`: `host=session.host`, `time=ts(<seconds>)` for hera's local `HH:MM`, `hhmm=utc_hhmm(<seconds>)`, `n=<int>`; a row with two lines takes its second when its time, or the exit code, is not known.
  - `shape.fleet.location(session: Session, state: StateView | None) -> str | None`: the first `where` that the last pass's `session_ids` maps to the session's id, else `local/<title>` on hera or `<remote>/<title>`; `None` when neither names it (no title).
  - `shape.fleet.limit_at(state: StateView | None, where: str | None, now: float) -> float | None`: the earliest of `state.limit_jobs[where]` at or after `now`.

- [ ] **Step 1: Write the failing tests: every row of the table, then the whole of its domain**

```python
TZ = "America/Los_Angeles"
T = parse_ts
STEWARD = {"status": "waiting", "conductor_name": "nix-steward"}
MENU = {"status": "waiting", "substate": "interactive-menu"}
SINCE = T("2026-11-12T20:14:00.000Z")       # 12:14 on hera
RESET = T("2026-11-13T00:00:00.000Z")       # 16:00 on hera

WORDS = [  # row, around, what it reads: in C3.8's order, a comment where a row is reached by its precedence
    (dict(status="running", substate="running"), Around(reachable=False, since=SINCE, asked=2, asking_open=True),
     ("unreachable", "host_unreachable", "hera unreachable since 12:14")),
    (MENU, Around(asked=1, asking_open=True), ("needs_you", "waiting_on_you", "1 waiting on you")),
    (dict(status="error", substate="auth-401"), Around(asked=3, asking_open=True),
     ("needs_you", "waiting_on_you", "3 waiting on you")),                         # Needs you precedes Error
    (STEWARD, Around(steward=True, asked=1, asking_open=True, waiting_john=2), ("needs_you", "waiting_on_you", "2 waiting on you")),
    (STEWARD, Around(steward=True, waiting_john=1), ("needs_you", "waiting_on_you", "1 waiting on you")),
    ({**STEWARD, "status": "stopped"}, Around(steward=True, waiting_john=3), ("stopped", "stopped", "stopped")),  # ruling 18
    ({**STEWARD, "status": "stopped"}, Around(steward=True, waiting_john=3, asked=1, asking_open=True),
     ("needs_you", "waiting_on_you", "1 waiting on you")),                         # its asked items still do
    (MENU, Around(), ("needs_you", "menu_open", "menu open, not yet in the inbox")),
    (MENU, Around(stalled=True, progress_at=None), ("needs_you", "menu_open", "menu open, not yet in the inbox")),  # a notice hides no menu
    (MENU, Around(asking_open=True), ("idle", "at_prompt", "at its prompt")),      # answered and in flight
    (dict(status="error", substate="auth-401"), Around(), ("error", "auth_failed", "authentication failed")),
    (dict(status="running", substate="auth-401"), Around(), ("error", "auth_failed", "authentication failed")),
    (dict(status="waiting", substate="account-blocked"), Around(), ("error", "account_blocked", "account blocked")),
    (dict(status="error", substate="model-unavailable"), Around(), ("error", "model_unavailable", "model unavailable")),
    (dict(status="error", substate="process-exited", exit_code=137), Around(), ("error", "process_exited", "process exited with code 137")),
    (dict(status="error", substate="process-exited", exit_code=0), Around(), ("error", "process_exited", "process exited with code 0")),
    (dict(status="error", substate="process-exited"), Around(), ("error", "process_exited", "process exited")),
    (dict(status="error", substate="unknown-exit"), Around(), ("error", "exited_unknown", "exited for an unknown reason")),
    (dict(status="error"), Around(), ("error", "error", "agent-deck reports an error")),
    (dict(status="error", substate="hook-lag"), Around(), ("error", "error", "agent-deck reports an error")),
    (dict(), Around(), ("error", "status_unknown", "agent-deck status not known")),
    (dict(status="paused"), Around(), ("error", "status_unknown", "agent-deck status not known")),
    (dict(status="stopped", substate="auth-401"), Around(), ("stopped", "stopped", "stopped")),       # halted: no Error
    (dict(status="waiting", substate="usage-limit"), Around(limit_at=RESET), ("limited", "usage_limit", "usage limit, resets 16:00")),
    (dict(status="error", substate="usage-limit"), Around(), ("limited", "usage_limit", "usage limit")),
    (dict(status="waiting", substate="model-limit"), Around(limit_at=RESET), ("limited", "model_limit", "model limit, resets 16:00")),
    (dict(status="error", substate="model-limit"), Around(), ("limited", "model_limit", "model limit")),
    (dict(status="queued", substate="usage-limit"), Around(limit_at=RESET), ("stopped", "queued", "queued; starts when its group has room")),
    (STEWARD, Around(steward=True, paused_since=T("2026-11-12T21:05:00.000Z"), stale=True, status_at=T("2026-11-12T19:30:00.000Z")),
     ("paused", "paused", "paused since 21:05Z")),                                  # Paused precedes Stale (ruling 22)
    (STEWARD, Around(steward=True, stale=True, status_at=T("2026-11-12T19:30:00.000Z")), ("stale", "status_old", "no STATUS since 19:30Z")),
    (dict(status="running", substate="running"), Around(stalled=True, progress_at=T("2026-11-12T21:48:00.000Z")),
     ("stale", "no_progress", "no pane progress since 13:48")),
    (dict(status="running", substate="running"), Around(stalled=True), ("stale", "no_progress", "no pane progress for 30 min")),
    (dict(status="starting"), Around(), ("working", "starting", "starting")),
    (dict(status="running", substate="running"), Around(), ("working", "turn_running", "turn running")),
    (dict(status="waiting", substate="running"), Around(), ("working", "turn_running", "turn running")),
    (dict(status="running", substate="hook-lag"), Around(), ("working", "turn_running", "turn running")),
    (dict(status="running", substate="running", background_work={"kind": "workflow"}), Around(), ("working", "turn_running", "turn running")),
    (dict(status="running", substate="background-work", background_work={"kind": "workflow", "task": "x"}), Around(),
     ("working", "background_workflow", "background workflow running")),
    (dict(status="waiting", substate="idle-at-empty-prompt", background_work={"kind": "agent", "task": "Explore"}), Around(),
     ("working", "background_agent", "background agent running")),
    (dict(status="running", substate="background-work", background_work="yes"), Around(), ("working", "background_work", "background work running")),
    (dict(status="waiting", substate="background-work", substate_detail="tailscale-audit 2/5"), Around(),
     ("working", "background_work", "background work running")),
    (dict(status="running", substate="background-work", background_work={"kind": "bash", "task": "1 shell"}), Around(),
     ("idle", "at_prompt_shell", "at its prompt; a background shell runs")),
    (dict(status="idle", substate="background-work", background_work={"kind": "monitor"}), Around(), ("idle", "at_prompt_monitor", "at its prompt; a monitor runs")),
    (dict(status="waiting", substate="background-work", background_work={"kind": "watcher"}), Around(), ("idle", "at_prompt_watcher", "at its prompt; a watcher is armed")),
    (dict(status="waiting", substate="watching"), Around(), ("idle", "at_prompt_watcher", "at its prompt; a watcher is armed")),
    (dict(status="waiting"), Around(), ("idle", "at_prompt", "at its prompt")),
    (dict(status="idle", substate="idle-at-empty-prompt"), Around(), ("idle", "at_prompt", "at its prompt")),
    (dict(status="waiting", substate="background-work"), Around(), ("idle", "at_prompt", "at its prompt")),
    (dict(status="queued"), Around(), ("stopped", "queued", "queued; starts when its group has room")),
    (dict(status="stopped"), Around(), ("stopped", "stopped", "stopped"))]

@pytest.mark.parametrize("row,around,reads", WORDS)
def test_every_row_of_c3_8(row, around, reads):
    assert word_of(S(**row), around, TZ) == reads

def test_a_remotes_row_is_read_by_its_detail_alone():
    remote = lambda **row: word_of(S("clio", status="running", substate="background-work", **row), Around(), TZ)[:2]
    assert remote(substate_detail="workflow ledger-check 3/5 · 6m12s") == ("working", "background_workflow")
    assert remote(substate_detail="1 shell") == ("idle", "at_prompt_shell")
    assert remote(substate_detail="tail -f build.log") == ("idle", "at_prompt_shell")
    assert word_of(S("clio", status="waiting"), Around(reachable=False, since=SINCE), TZ)[2] == "clio unreachable since 12:14"

def test_every_reason_code_is_reached_by_some_row():
    assert {reads[1] for _, _, reads in WORDS} == set(FLEET_REASONS)

def test_the_rule_is_total_and_deterministic():
    statuses = (None, "running", "waiting", "idle", "starting", "queued", "stopped", "error", "zzz")
    substates = (None, "running", "idle-at-empty-prompt", "interactive-menu", "background-work", "watching",
                 "model-unavailable", "auth-401", "usage-limit", "model-limit", "account-blocked", "unknown-exit",
                 "process-exited", "hook-lag", "zzz")
    works = (None, "yes", *({"kind": kind} for kind in ("workflow", "agent", "bash", "monitor", "watcher", "zzz")))
    details = (None, "1 shell", "workflow x 1/2", "Collect the details", "2 watching")
    stewards = (Around(), Around(steward=True, waiting_john=1), Around(steward=True, paused_since=1.0),
                Around(steward=True, stale=True, status_at=1.0))
    arounds = [dataclasses.replace(steward, asked=asked, asking_open=bool(asked) or opened, stalled=stalled)
               for steward in stewards for asked in (0, 1) for opened in (False, True) for stalled in (False, True)]
    arounds.append(Around(reachable=False, since=1.0))
    for status, substate, work, detail in itertools.product(statuses, substates, works, details):
        session = S(status=status, substate=substate, background_work=work, substate_detail=detail)
        for around in arounds:
            got = word_of(session, around, TZ)
            assert FLEET_REASONS[got[1]][0] == got[0] and got[2] and "{" not in got[2]
            assert got == word_of(session, around, TZ)

def test_a_sessions_location_and_its_limits_reset():
    state = StateView(0, PassResult(0.0, 0.0, (), frozenset(), frozenset(), frozenset(), {"local/renamed": ARES}), {}, {},
                      {"local/renamed": (10.0, 20.0, 30.0)})
    assert location(S(), state) == "local/renamed" and location(S(), None) == "local/ares-pipeline"
    assert location(S("clio"), None) == "clio/ares-pipeline" and location(S(title=None), None) is None
    assert [limit_at(state, "local/renamed", now) for now in (5.0, 20.0, 20.5, 31.0)] == [10.0, 20.0, 30.0, None]
    assert limit_at(state, None, 5.0) is None and limit_at(None, "local/renamed", 5.0) is None
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_fleet_shape.py -q`
Expected: FAIL (`ImportError: cannot import name 'word_of'`).

- [ ] **Step 3: Implement `Around`, `word_of`, `location` and `limit_at`**

`word_of` is one function that walks the table top to bottom and returns at the first row that holds; it reads no clock and no store, so the same arguments give the same word. In row 2, `n` is `around.asked`, and for a steward's session that is not halted the greater of that and `around.waiting_john`.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_fleet_shape.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: the status word of C3.8, one row of its table at a time`. Paths: `gateway/agent_inbox/shape/fleet.py gateway/tests/test_fleet_shape.py`.

---

### Task 5: The steward reader: purpose, members, DIGEST.md on request, S4's stamp and staleness

**Files:**
- Modify: `gateway/agent_inbox/readers/stewards.py:1-13` (docstring), `:213-251` (StewardState, `_state`), `:353-361` (`_channel` gives way to `parse_topic`), `:373-382` (StewardFiles), `:463-486` (`_steward`)
- Test: `gateway/tests/test_stewards.py`

**Interfaces:**
- Consumes: the reader's own `_table`, `_since`, `_read_regular`, `_HEADING`.
- Produces:
  - `StewardState.paused_since: float | None = None`: steward-state.json's `paused`, read by `_since`'s rule (a steward's stamp, or an ISO 8601 time that names its zone); `None` when the key is absent or holds anything else (C8.5's S4).
  - `stewards.Member(name: str, host: str, harness: str)`, frozen.
  - `stewards.parse_topic(text: str) -> tuple[str | None, str | None, tuple[Member, ...]]`: TOPIC.md's channel (as `_channel` read it); the text under its one `## Purpose` heading up to the next line that begins with `#`, its blank lines at either end removed, `None` when there is none; and the rows of the table under `## Members`, by its header's `name`, `host` and `harness`, each cell as written, `()` when the heading or the table is missing.
  - `StewardFiles.purpose: str | None = None`, `StewardFiles.members: tuple[Member, ...] = ()`: as written; whoever serves them sanitizes and cuts them. They stay as read while the topic is closed.
  - `stewards.stale(status: StewardStatus | None, now: float) -> bool`: `now - status.stamp > 2 * status.tick * 60`; `False` with no status.
  - `stewards.DIGEST_READ_MOST = 1 << 20`, `stewards.Digest(text: str, mtime: float, whole: bool)`, frozen, and `stewards.read_digest(steward_dir: Path) -> Digest | None`: DIGEST.md read now, at most DIGEST_READ_MOST bytes of it (`whole` false when it is longer), by `_read_regular`'s opening, so that a FIFO is never waited on. When the file is longer than the bound, the read's last bytes that begin a character the bound cut (one to three of them) are dropped before decoding, so that a long digest in any script is read; `None` when there is no regular file, or when its bytes are not UTF-8 anywhere else, the end of a file within the bound included. No scan reads DIGEST.md.

- [ ] **Step 1: Write the failing tests**

```python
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
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_stewards.py -q`
Expected: FAIL (`ImportError: cannot import name 'parse_topic'`).

- [ ] **Step 3: Implement**

`_steward` reads TOPIC.md once, through `parse_topic`; a TOPIC.md that cannot be read or decoded gives no channel, no purpose and no members. `_table`'s ValueError for a missing heading or table is caught in `parse_topic` alone. The docstring's list of what is read gains the purpose, the members, `paused` and DIGEST.md on request (C8.5).

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_stewards.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: the steward reader keeps the topic's purpose and members and S4's stamp, and reads DIGEST.md on request`. Paths: `gateway/agent_inbox/readers/stewards.py gateway/tests/test_stewards.py`.

---

### Task 6: The topics and the mail pause: agent-mail's two command lines

**Files:**
- Create: `gateway/agent_inbox/readers/agentmail.py`
- Modify: `gateway/agent_inbox/readers/run.py` (`TextResult`, `run_text`; `run_json` on the same child-handling, its behaviour unchanged)
- Modify: `gateway/agent_inbox/config.py:17-18` (DEV_AGENT_MAIL), `:28-29` (KEYS), `:110-125` (Config), `:167-175` and `:180-197` (`load_config`)
- Modify: `gateway/agent_inbox/ids.py:13-41` (CHANNEL, in PATTERNS after STEWARD), `gateway/agent_inbox/logrule.py:19-21` (`_LOGGABLE` without CHANNEL), `gateway/agent_inbox/context.py:44` (`run_text`)
- Modify: `gateway/README.md:39-52` (the table's `agent_mail` row)
- Modify: `gateway/tests/helpers.py` (`fake_text_runner`; `make_ctx`, `:381`, gives its context one that refuses every program)
- Test: create `gateway/tests/test_agentmail.py`; `gateway/tests/test_foundation.py:208-230` (thirteen identifiers), `:246-250` (unchanged, and it must go on passing), `:377` (the listed keys); `gateway/tests/test_catalog.py` (`run_text`, beside `run_json`'s at `:53-143`)

**Interfaces:**
- Consumes: `launch.development_env`, `stewards._stamp_time`, `Context`.
- Produces:
  - `run.TextResult(code: int | None, text: str | None, timed_out: bool)`, frozen, and `async run.run_text(argv: list[str], *, timeout: float, env: dict[str, str] | None = None) -> TextResult`: the program's stdout as UTF-8 text, whatever its exit; `text` is `None` for a program that never exited or printed bytes that are not UTF-8. It logs what `run_json` logs (`argv[0]`, the code, stdout's length and SHA-256) and nothing of the text.
  - `Config.agent_mail: str`: `gateway.toml`'s `agent_mail`, default `"agent-mail"`; in development always `str(config.DEV_AGENT_MAIL)`, `gateway/devbin/agent-mail`, whatever the file says.
  - `ids.CHANNEL = re.compile(r"[a-z0-9](?:[a-z0-9.]|-(?!-)){0,63}(?<!-)")` (C0.5's `<channel>`), the thirteenth of `ids.PATTERNS`, and no part of `logrule._LOGGABLE`: any lowercase word of up to 64 characters matches it, so `safe_value` goes on refusing what it refused.
  - `Context.run_text: Callable[..., Awaitable[TextResult]] = run_text`.
  - `agentmail.CHANNELS_PERIOD_S = 60`, `DOCTOR_PERIOD_S = 300`, `TIMEOUT_S = 15`, `CHANNELS_STALE_S = 180`, `DOCTOR_STALE_S = 900`, `CUT_MARKER = "[... the rest is cut at 8 KB]"`, `CALLS = ("channels", "doctor")`.
  - `agentmail.argv(cfg: Config, call: str) -> list[str]`: `[cfg.agent_mail, call]`; a ValueError for any `call` outside CALLS. It is the only place a command line of agent-mail's is made.
  - `agentmail.Channel(name: str, purpose: str, posts_7d: int, last_post: float | None, subscribers: tuple[str, ...])`, frozen.
  - `agentmail.parse_channels(text: str) -> tuple[list[Channel], bool]`: the channels in the text's order and whether the cut marker stands in it; a ValueError for text out of C3.7's form.
  - `agentmail.parse_doctor(text: str) -> bool | None`: `False` for a line `paused: no`, `True` for a line that begins `finding: paused: `, `None` for neither.
  - `class agentmail.MailReader`: `__init__(self, ctx: Context)`; `async refresh_channels(self) -> None`; `async refresh_doctor(self) -> None`; `channels(self) -> list[Channel]`; `truncated(self) -> bool`; `channels_at(self) -> float | None`; `paused(self) -> bool | None`; `doctor_at(self) -> float | None`; `channels_status(self, now: float) -> str`; `doctor_status(self, now: float) -> str`. Each read runs `ctx.run_text(argv(ctx.cfg, call), timeout=TIMEOUT_S, env=development_env(ctx.cfg))`, `ctx.run_text` read at each call.
  - `helpers.fake_text_runner(replies: dict[str, str | TextResult], calls: list) -> Callable[..., Awaitable[TextResult]]`: appends `(argv, timeout, env)` to `calls` and answers by `argv[1]`, a string as `TextResult(0, <it>, False)`; a call that no key answers is a KeyError.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_agentmail.py
TEXT = """agent-mail: 3 channel(s)
+fleet: Fleet-wide notices; every host reads them; 3 post(s) in 7 days; last post 20261111T170244Z; subscribers listed: none
+nix-config (you, wake, write) (pinned): nix-config changes, pins and host rollouts; 12 post(s) in 7 days; last post 20261112T184803.250000Z; subscribers listed: ares-1, nix-1, nix-steward
+odd: a purpose; 9 post(s) in 7 days; last post none; subscribers listed: x: and more; 0 post(s) in 7 days; last post none; subscribers listed: none
known sessions (approximate; member records are written by peers): nix-1 on hera, checked 20261112T221000Z
bound name none; host hera; watch backend poll; mailbox on NFS: no (apfs)
"""

def test_channels_are_read_from_the_right():                                    # Review Focus 1
    assert parse_channels(TEXT) == ([
        Channel("fleet", "Fleet-wide notices; every host reads them", 3, 1794416564.0, ()),
        Channel("nix-config", "nix-config changes, pins and host rollouts", 12, 1794509283.25, ("ares-1", "nix-1", "nix-steward")),
        Channel("odd", "a purpose; 9 post(s) in 7 days; last post none; subscribers listed: x: and more", 0, None, ())], False)

def test_the_cut_marker_sets_truncated_and_excuses_the_count():
    text = ("agent-mail: 60 channel(s)\n+fleet: notices; 3 post(s) in 7 days; last post none; subscribers listed: none\n"
            + CUT_MARKER + "\nbound name none; host hera; watch backend poll; mailbox on NFS: not checked\n")
    assert parse_channels(text) == ([Channel("fleet", "notices", 3, None, ())], True)

LINE = "+fleet: n; 0 post(s) in 7 days; last post none; subscribers listed: none\n"

@pytest.mark.parametrize("text", [
    "", LINE, "agent-mail (bound name nix@hera): 1 channel(s)\n" + LINE,
    "agent-mail: 2 channel(s)\n" + LINE,                                         # a count other than the first line's
    "agent-mail: 1 channel(s)\n" + LINE.replace(" post(s) in 7 days", " posts"),
    "agent-mail: 1 channel(s)\n" + LINE.replace("post none", "post yesterday"),
    "agent-mail: 1 channel(s)\n" + LINE.replace("+fleet:", "+Fleet:"),
    "agent-mail: 1 channel(s)\n" + LINE.replace("+fleet:", "+fleet"),
    "agent-mail: 1 channel(s)\n" + LINE.replace("0 post(s)", "x post(s)"),
    "agent-mail: 1 channel(s)\n" + LINE.replace("; subscribers listed: none", "")])
def test_text_out_of_form_is_a_value_error(text):
    with pytest.raises(ValueError):
        parse_channels(text)

@pytest.mark.parametrize("text,paused", [
    ("agent-mail doctor: 0 finding(s)\nmailbox: /Users/johnw/Mailbox\npaused: no\nconfig: x (read)\n", False),
    ("agent-mail doctor: 2 finding(s)\nfinding: stale lock\nfinding: paused: ~/x exists, so this host sends nothing and "
     "rings no doorbell\n", True),
    ("agent-mail doctor: 1 finding(s)\nfinding: stale lock\n", None), ("", None), ("paused: nope\n", None)])
def test_doctor_reads_its_paused_line(text, paused):
    assert parse_doctor(text) is paused

def test_the_two_command_lines_and_no_other(tmp_path):
    ctx = make_ctx(tmp_path); calls = []
    ctx.run_text = fake_text_runner({"channels": TEXT, "doctor": TextResult(1, "finding: paused: p exists, so this host "
                                                                           "sends nothing and rings no doorbell\n", False)}, calls)
    mail = MailReader(ctx)
    run(mail.refresh_channels()); run(mail.refresh_doctor())
    assert calls == [(["agent-mail", "channels"], 15, None), (["agent-mail", "doctor"], 15, None)]
    assert (len(mail.channels()), mail.truncated(), mail.paused(), mail.channels_at(), mail.doctor_at()) == (3, False, True, CTX_NOW, CTX_NOW)
    for call in ("pending", "signals", "probe", "channels nix", "doctor nix", "send", ""):
        with pytest.raises(ValueError):
            argv(ctx.cfg, call)

@pytest.mark.parametrize("bad", [
    TextResult(2, "usage", False), TextResult(None, None, True), TextResult(None, None, False), TextResult(0, None, False),
    TextResult(0, TEXT.replace("3 channel(s)", "4 channel(s)"), False),
    TextResult(0, TEXT.replace("; last post 20261111T170244Z", ""), False)])
def test_a_failed_read_keeps_the_last_topics_and_says_unreadable(tmp_path, bad):   # Review Focus 1
    ctx = make_ctx(tmp_path); replies = {"channels": TEXT}
    ctx.run_text = fake_text_runner(replies, []); mail = MailReader(ctx)
    assert (mail.channels(), mail.channels_at(), mail.channels_status(CTX_NOW)) == ([], None, "unreadable")
    run(mail.refresh_channels()); kept = mail.channels()
    assert len(kept) == 3 and mail.channels_status(CTX_NOW) == "ok"
    ctx.clock.advance(60); replies["channels"] = bad; run(mail.refresh_channels())
    assert (mail.channels(), mail.channels_at(), mail.channels_status(ctx.clock.now())) == (kept, CTX_NOW, "unreadable")
    replies["channels"] = TEXT; run(mail.refresh_channels())
    assert mail.channels_status(ctx.clock.now()) == "ok" and mail.channels_status(ctx.clock.now() + 180.5) == "stale"

def test_doctor_reads_exit_0_and_1_and_keeps_its_mark_through_a_failure(tmp_path):
    ctx = make_ctx(tmp_path); replies = {"doctor": "paused: no\n"}
    ctx.run_text = fake_text_runner(replies, []); mail = MailReader(ctx)
    assert (mail.paused(), mail.doctor_status(CTX_NOW)) == (None, "unreadable")
    run(mail.refresh_doctor()); assert (mail.paused(), mail.doctor_status(CTX_NOW)) == (False, "ok")
    replies["doctor"] = TextResult(1, "finding: paused: p exists, so this host sends nothing and rings no doorbell\n", False)
    run(mail.refresh_doctor()); assert mail.paused() is True
    for bad in (TextResult(2, "paused: no\n", False), TextResult(1, "finding: stale lock\n", False), TextResult(None, None, True)):
        replies["doctor"] = bad; run(mail.refresh_doctor())
        assert (mail.paused(), mail.doctor_at(), mail.doctor_status(CTX_NOW)) == (True, CTX_NOW, "unreadable")
    replies["doctor"] = "paused: no\n"; run(mail.refresh_doctor())
    assert (mail.doctor_status(CTX_NOW + 900), mail.doctor_status(CTX_NOW + 900.5)) == ("ok", "stale")
```

In `tests/test_foundation.py`: `IDENTIFIERS` gains, after `STEWARD`, `"CHANNEL": (["nix-config", "fleet", "a", "a.b-c", "a" * 64], ["-a", "a--b", "a-", "Fleet", "a" * 65, "+fleet", ""])`, and the count in `test_ids_has_the_twelve_c05_lines_in_order` becomes 13 (the test is renamed for thirteen); `test_safe_value_refuses_everything_else` (`:246-250`) stands as it is and goes on passing, its `"z" * 41` and `"1.5"` being values a loggable CHANNEL would let through; the config tests gain `agent_mail`: `"agent-mail"` by default, `agent_mail = "/opt/bin/agent-mail"` taken in production, a number refused, and under `load_config("dev", …)` always `str(DEV_AGENT_MAIL)`. In `tests/test_catalog.py`, beside `run_json`'s tests and with the same small programs: `run_text` gives `TextResult(0, "café\n", False)` for a program that prints it, keeps the text of one that exits 1, gives `TextResult(None, None, True)` at a timeout and `TextResult(None, None, False)` for one that cannot be started, gives `text` `None` for bytes that are not UTF-8, and logs none of the text.

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_agentmail.py tests/test_foundation.py tests/test_catalog.py -q`
Expected: FAIL (`ModuleNotFoundError: No module named 'agent_inbox.readers.agentmail'`).

- [ ] **Step 3: Implement**

`parse_channels`, as C3.7 says: the first line fullmatches `agent-mail: ([0-9]+) channel\(s\)`; a later line that does not begin with `+` is passed over, CUT_MARKER setting the mark; a `+` line is read from its right end: the subscribers after the last `; subscribers listed: ` (`none` is `()`, else split on `, `), the stamp after the last `; last post ` before that (`none`, or a steward's stamp by `stewards._stamp_time`), the count before ` post(s) in 7 days` after the last `; ` before it, and before that the head, which fullmatches `\+(?P<name>…)(?: \(you, (?:wake|quiet)(?:, write)?\))?(?: \(pinned\))?: (?P<purpose>.*)` with `name` an `ids.CHANNEL`. Without the marker, the number of `+` lines is the first line's. A read is good when the run exits 0 (for `doctor`, 0 or 1), its text is there and it parses (for `doctor`, to `True` or `False`); a good read keeps its result and the clock's time; any other keeps what was there and marks the last run failed. `channels_status` and `doctor_status` are C10.1's rows. CHANNEL joins `ids.PATTERNS` for C0.5's order (`ids.py`'s comment says thirteen lines), and is not loggable: `logrule._LOGGABLE = (_CODE, *(p for p in ids.PATTERNS if p not in (ids.NONCE, ids.CHANNEL)))`, its comment saying that C0.5 names thirteen identifiers and each may be logged but the nonce and the channel, whose pattern any lowercase word matches (SEC-11: a code's 40 characters stay the bound). The README's table gains: `agent_mail` | `"agent-mail"` | the agent-mail command, in production; the gateway runs `channels` and `doctor` of it and nothing else. Development always runs `gateway/devbin/agent-mail`, the fixture fleet's stand-in.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_agentmail.py tests/test_foundation.py tests/test_catalog.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: the topics and hera's mail pause, read by agent-mail's channels and doctor alone`. Paths: `gateway/agent_inbox/readers/agentmail.py gateway/agent_inbox/readers/run.py gateway/agent_inbox/config.py gateway/agent_inbox/ids.py gateway/agent_inbox/logrule.py gateway/agent_inbox/context.py gateway/README.md gateway/tests/helpers.py gateway/tests/test_agentmail.py gateway/tests/test_foundation.py gateway/tests/test_catalog.py`.

---

### Task 7: The said read: one `session output` a session a minute, under its caps

**Files:**
- Create: `gateway/agent_inbox/readers/said.py`
- Modify: `gateway/agent_inbox/shape/fleet.py` (`said_line`, `response_block`)
- Test: create `gateway/tests/test_said.py`; `gateway/tests/test_fleet_shape.py`

**Interfaces:**
- Consumes: `sources.session_call` (`sources.py:175`), `catalog.parse_time`, `sanitize.strip_ansi`, `sanitize.sanitize`, `sanitize.cut`, `sanitize.cut_bytes`, `Context` (`ctx.run`, `ctx.clock`, `ctx.catalog`).
- Produces:
  - `said.FLOOR_S = 60.0`, `said.DETAIL_FRESH_S = 10.0`, `said.WAIT_S = 5.0`, `said.REMOTE_AT_ONCE = 4`, `said.HERA_AT_ONCE = 8`.
  - `said.Said(content: str | None, version: str | None, at: float | None, as_of: float)`, frozen: the last response as agent-deck gave it (`None` when the session has none), its `content_version`, its `timestamp` by `parse_time`, and when the read it comes from was made.
  - `class said.SaidReader`: `__init__(self, ctx: Context)`; `async ensure(self, sessions: Iterable[Session], *, fresh_s: float, wait_s: float = WAIT_S) -> None`; `get(self, session_id: str) -> Said | None`; `status_of_source(self) -> str`; `in_flight(self) -> int`; `async aclose(self) -> None`, which cancels the reads still running.
  - `shape.fleet.SAID_MOST = 200`, `shape.fleet.RESPONSE_MOST = 64 * 1024`.
  - `shape.fleet.said_line(content: str | None) -> str | None`: the first line holding more than white space of `sanitize(strip_ansi(content))`, its ends trimmed, cut at SAID_MOST; `None` when there is none.
  - `shape.fleet.response_block(said: Said | None) -> dict | None`: `{"text", "format": "markdown", "at", "truncated"}` from `cut_bytes(sanitize(strip_ansi(content)), RESPONSE_MOST)`, `at` C0.3's or `None`; `None` when `said` or its content is `None`.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_said.py
REPLY = {"success": True, "content": "\x1b[1m\n\n  Pushed a59751f: the ledger check now reads both archive formats.\x1b[0m\nmore\n",
         "content_version": "v1", "timestamp": "2026-11-12T21:39:12Z"}
OUT = ("session", "output")

def test_a_session_is_read_once_in_sixty_seconds_and_then_by_its_version(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); calls = []; replies = {OUT: REPLY}
    ctx.run = fake_runner(replies, calls); reader = SaidReader(ctx); ares = ctx.catalog.session(ARES)
    async def go():
        await reader.ensure([ares, ares], fresh_s=FLOOR_S); await reader.ensure([ares], fresh_s=FLOOR_S)
        assert [argv[1:] for argv, _ in calls] == [["session", "output", "--json", ARES]]
        assert reader.get(ARES) == Said(REPLY["content"], "v1", 1794519552.0, CTX_NOW)
        ctx.clock.advance(59.5); await reader.ensure([ares], fresh_s=FLOOR_S); assert len(calls) == 1
        ctx.clock.advance(0.5); replies[OUT] = {"success": True, "unchanged": True, "content_version": "v1"}
        await reader.ensure([ares], fresh_s=FLOOR_S)
        assert calls[1][0][1:] == ["session", "output", "--json", "--if-version", "v1", ARES]
        assert reader.get(ARES) == Said(REPLY["content"], "v1", 1794519552.0, CTX_NOW + 60)   # the kept line, the new as_of
        ctx.clock.advance(10); await reader.ensure([ares], fresh_s=DETAIL_FRESH_S); assert len(calls) == 3   # the detail's 10 s
        replies[OUT] = {"success": True, "unchanged": True, "content_version": "v9"}          # another version than the one kept
        ctx.clock.advance(60); await reader.ensure([ares], fresh_s=FLOOR_S)
        assert reader.get(ARES).content == REPLY["content"]                                   # the cache as it was
        ctx.clock.advance(60); await reader.ensure([ares], fresh_s=FLOOR_S)
        assert calls[-1][0][1:] == ["session", "output", "--json", ARES]                      # and the next read whole
    run(go())

FAILED = RunResult(1, {"success": False, "error": "failed to get response"}, 0, "0" * 64, False)

@pytest.mark.parametrize("reply,kept", [
    ({"content": "x", "timestamp": ""}, Said("x", None, None, CTX_NOW)),
    ({"content": "x", "timestamp": "2026-11-12T13:39:12"}, Said("x", None, None, CTX_NOW)),           # names no zone
    ({"content": "x", "content_version": "v", "timestamp": "2026-11-12T13:39:12-08:00"}, Said("x", "v", 1794519552.0, CTX_NOW)),
    ({"content": ""}, Said(None, None, None, CTX_NOW)),                                               # it has no last response
    ({"success": True}, None), ("junk", None), (FAILED, None), (RunResult(None, None, 0, "0" * 64, True), None)])
def test_what_one_read_keeps(tmp_path, reply, kept):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); ctx.run = fake_runner({OUT: reply}, []); reader = SaidReader(ctx)
    run(reader.ensure([ctx.catalog.session(ARES)], fresh_s=FLOOR_S))
    assert reader.get(ARES) == kept

def test_a_runner_that_raises_is_a_failed_read_and_leaves_no_read_behind(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); reader = SaidReader(ctx)
    async def boom(argv, *, stdin=None, timeout, env=None):
        raise RuntimeError("boom: secret")
    ctx.run = boom
    run(reader.ensure([ctx.catalog.session(ARES)], fresh_s=FLOOR_S))
    assert reader.get(ARES) is None and reader.in_flight() == 0
    events = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
    assert [(e["session"], e["code"]) for e in events if e["event"] == "fleet.said_read"] == [(ARES, "failed")]
    assert "boom" not in caplog.text and "runtimeerror" not in caplog.text.lower()

REMOTE_OUT = ("remote", "andoria-08", "session", "output")   # a remote's call begins with `remote <name>` (`session_call`)

def test_a_read_that_fails_leaves_the_cache_and_three_of_two_hera_sessions_say_unreadable(tmp_path):
    ctx = make_ctx(tmp_path); remote_catalog(ctx); replies = {OUT: REPLY, REMOTE_OUT: FAILED}; ctx.run = fake_runner(replies, [])
    reader = SaidReader(ctx); ares, nix, remote = (ctx.catalog.session(i) for i in (ARES, NIX, ANDORIA))
    async def read(*sessions):
        ctx.clock.advance(60); await reader.ensure(sessions, fresh_s=FLOOR_S)
    async def go():
        assert reader.status_of_source() == "ok"                       # before any call
        await read(ares); kept = reader.get(ARES); replies[OUT] = FAILED
        await read(ares); await read(ares); await read(ares)
        assert reader.get(ARES) == kept and reader.status_of_source() == "ok"       # three, but of one session
        await read(remote); await read(remote); await read(remote)     # each answered FAILED, by REMOTE_OUT
        assert reader.get(ANDORIA) is None and reader.status_of_source() == "ok"    # a remote's failures are not health's
        await read(nix); assert reader.status_of_source() == "unreadable"           # the last three: ares, ares, nix
        replies[OUT] = REPLY; await read(nix); assert reader.status_of_source() == "ok"
    run(go())

def test_a_hung_remote_costs_one_read_each_and_the_call_answers_without_it(tmp_path):    # Review Focus 3
    ctx = make_ctx(tmp_path); remote_catalog(ctx); release = asyncio.Event(); calls = []
    async def hung(argv, *, stdin=None, timeout, env=None):
        calls.append(argv); await release.wait()
        return RunResult(0, {"content": "late", "content_version": "v"}, 1, "0" * 64, False)
    ctx.run = hung; reader = SaidReader(ctx)
    six = [dataclasses.replace(ctx.catalog.session(ANDORIA), id=f"{n:08x}-1794000000") for n in range(6)]
    async def go():
        await reader.ensure([*six, ctx.catalog.session(CLIO)], fresh_s=FLOOR_S, wait_s=0.01)   # returns though no read ended
        assert len(calls) == REMOTE_AT_ONCE == reader.in_flight() and all(reader.get(s.id) is None for s in six)
        assert not any(CLIO in argv for argv in calls)                                          # clio's listing failed: not read
        assert all(argv[1:3] == ["remote", "andoria-08"] for argv in calls)
        await reader.ensure(six, fresh_s=FLOOR_S, wait_s=0.01); assert len(calls) == 4          # none twice, none past the cap
        release.set(); await until(lambda: reader.in_flight() == 0, timeout=60)
        assert reader.get(six[0].id).content == "late"                                          # it finished into the cache
        await reader.ensure(six, fresh_s=FLOOR_S, wait_s=0.01); assert len(calls) == 6          # the two the cap held back
        await reader.aclose()
    run(go())

def test_at_most_eight_reads_of_heras_sessions_run_at_once(tmp_path): ...
    # as above with nine copies of hera's ARES: eight calls, in_flight() == 8; aclose() cancels them, in_flight() == 0
```

```python
# tests/test_fleet_shape.py
@pytest.mark.parametrize("content,line", [
    (None, None), ("", None), (" \n\t\n", None),
    ("\x1b[1m\n\n  Pushed a59751f: the ledger check now reads both archive formats.\x1b[0m\nmore",
     "Pushed a59751f: the ledger check now reads both archive formats."),
    ("token ghp_" + "A1b2C3d4" * 5, "token ghp_⟨masked 44⟩C3d4"), ("x" * 300, "x" * 199 + "…"), ("a\u200bb\nc", "ab")])
def test_said_is_the_first_line_that_holds_more_than_white_space(content, line):
    assert said_line(content) == line

def test_the_last_response_is_cut_at_a_line_end_within_64_kib():
    assert response_block(None) is None and response_block(Said(None, None, None, 1.0)) is None
    assert response_block(Said("\x1b[1mhi\x1b[0m\n| a |\n", "v", 1794519552.0, 1.0)) == {
        "text": "hi\n| a |\n", "format": "markdown", "at": "2026-11-12T21:39:12.000Z", "truncated": False}
    got = response_block(Said("line\n" * 13107 + "tail" * 100, None, None, 1.0))          # 65,535 bytes of lines, then more
    assert (got["text"], got["truncated"], got["at"]) == ("line\n" * 13107, True, None)
    got = response_block(Said("é" * 40000, None, None, 1.0)); assert (got["text"], got["truncated"]) == ("é" * 32768, True)
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_said.py tests/test_fleet_shape.py -q`
Expected: FAIL (`ModuleNotFoundError: No module named 'agent_inbox.readers.said'`).

- [ ] **Step 3: Implement**

`ensure`, for each session once, in the order given: it is passed over when its host's last listing failed (`ctx.catalog.hosts()`), when a read of it is in flight, when its last read began under `fresh_s` ago by `ctx.clock.monotonic()`, or when the reads in flight of its class (a remote's, `session.remote is not None`, or hera's) are at their cap; else its read starts as a task the reader keeps. Then `await asyncio.wait(started, timeout=wait_s)` for the tasks this call started, cancelling none. One read is `session_call(ctx.cfg, ctx.run, session, ["session", "output", "--json", *(["--if-version", version] if version else []), session.id])`:

| The answer | The cache | For `status_of_source`, a hera session's |
|---|---|---|
| exit 0, `content` a string | `Said(content or None, content_version or None, parse_time(timestamp), now)` | a success |
| exit 0, `unchanged` true, `content_version` the one kept | the kept entry with `as_of` now | a success |
| exit 0, `unchanged` true, another version | the kept entry with no version, so that the next read is whole | a success |
| any other exit, a timeout, or JSON with neither | as it was | a failure |
| the runner raises | as it was | a failure; the error is caught in the read's own task, and neither its class nor its text is kept or logged |

`status_of_source` keeps the last three hera outcomes with their sessions: `unreadable` when there are three, all failures, of two sessions or more; else `ok`. Each read logs `log_event("fleet.said_read", session=session.id, host=session.host, code=<"read", "unchanged" or "failed">)` and nothing of what it read; a read that ends in any row of the table, the last included, is no longer in flight.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_said.py tests/test_fleet_shape.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: the said read, one session output a session a minute, four remote and eight local at once`. Paths: `gateway/agent_inbox/readers/said.py gateway/agent_inbox/shape/fleet.py gateway/tests/test_said.py gateway/tests/test_fleet_shape.py`.

---
### Task 8: The fleet collector, the snapshot of `GET /v1/fleet`, and `fleet_rev`

**Files:**
- Create: `gateway/agent_inbox/fleet.py`, `gateway/agent_inbox/api/fleet.py`
- Modify: `gateway/agent_inbox/api/reads.py:5` and `:26-34` (docstring), `:50-59` (imports), `:69-70`, `:125-127`, `:199-214`, `:224`, `:460-490`: the fleet's route, its closure's `fleet_rev` and `_conductor` leave for the two new modules
- Modify: `gateway/agent_inbox/api/app.py:89-102` (`build_app` gives a context with no collector one, and adds the new routes; import the routes' module as `fleet_api`), `gateway/agent_inbox/context.py:56` (`fleet`), `gateway/agent_inbox/server.py:182-190` (`build_context`), `gateway/agent_inbox/engine.py:259-298` (the feed, after `_check_health`)
- Modify: `gateway/tests/helpers.py` (`make_ctx` gives its context a collector; `contract_blocks`, `feed`, `example_fleet`)
- Test: create `gateway/tests/test_fleet.py`; amend `gateway/tests/test_reads.py:490-516`, `:630-636`, `:783-800`

**Interfaces:**
- Consumes: `Catalog.by_host`, `hosts`, `conductors`, `conductors_enabled`, `conductors_at` (Task 2); `is_positron`; `executors.conductor.session_of_conductor` and `conductor_name_of` (`:951-968`); `stewards.StewardFiles`, `stale`, `ready`; `scanstate.StateView`; `shape.fleet.word_of`, `Around`, `location`, `limit_at` (Task 4); `agentmail.MailReader` (Task 6); `said.SaidReader` (Task 7); `store.open_items`; `sources.Snapshot`; `ids.STEWARD`.
- Produces:
  - `fleet.PERIODS = {"conductors": 30, "stewards": 10, "channels": 60, "mail_doctor": 300}`, `fleet.PURPOSE_MOST = 500`, `fleet.DIRECTOR = "director"`.
  - `class fleet.FleetCollector`:
    - `__init__(self, ctx: Context)`; `mail: MailReader`; `said: SaidReader`; `rev: int`, 0 before the first build.
    - `feed(self, snap: Snapshot) -> None`: keeps the tick's `snap.stewards`, `snap.now` as their time and `snap.state`, then `refresh(snap.now)`.
    - `refresh(self, now: float) -> dict`: C3.7's snapshot at `now` from what is held, the catalog, the store and `mail`; `rev` one more, and `ctx.bus.notify()`, when `content_of` it differs from the last build's (the first build is revision 1).
    - `async snapshot(self, now: float) -> dict`: `refresh(now)`; before the first `feed`, and only while `conductor status` names a steward and the context has sources, it first reads the stewards' files itself (`await ctx.sources.stewards()`, their time `now`), as slice 1's route did. Before the first `feed`, each `snapshot` takes the stewards anew: what that read gives while a steward is named and the context has sources, else none at all, with `sources.stewards.as_of` `null`; it never serves an earlier call's read (`tests/test_reads.py:783` sets `ctx.sources = None` after a good read and expects no steward's fields). After the first `feed` it reads none itself and serves the tick's.
    - `async session_row(self, session_id: str, now: float) -> dict | None`: the Session of that id in `await snapshot(now)`; `None` for a session not listed, an archived one included.
    - `async conductor_row(self, name: str, now: float) -> dict | None`: the Conductor of that name in it.
  - `fleet.content_of(snapshot: dict) -> dict`: the snapshot without `fleet_rev`, `at`, each source's, host's and session's `as_of`, and each session's `last_activity_at`.
  - `Context.fleet: FleetCollector | None = None`.
  - `api.fleet.routes(ctx: Context) -> list[web.RouteDef]`: here `GET /v1/fleet` alone, not paced, `json_response(await ctx.fleet.snapshot(ctx.clock.now()))`.
  - `helpers.contract_blocks(section: str) -> list[str]`: the fenced `json` blocks of the contracts' `### <section> `, in order.
  - `helpers.feed(ctx: Context, state: StateView | None = None) -> None`: feeds `ctx.fleet` a `Snapshot` at the clock's time whose stewards are `ctx.sources.stewards()` read now, whose `state` is `state`, and whose sessions and hosts are the catalog's.
  - `helpers.CHANNELS_TEXT: str`, the five lines below, and `helpers.example_fleet(tmp_path: Path) -> SimpleNamespace`: `.ctx`, a context that serves C3.7's first example; `.deck`, the dict of its catalog's agent-deck replies (`("list",)`, `("remote", "list")`, `("remote", "sessions", <name>)`, `("conductor", "status")`); `.mail`, the dict of its agent-mail replies by call.

**What each value is made of** (C3.7; every string a session, a steward or agent-mail wrote goes through `sanitize`):
- `sources`: `{"conductors": {"period_s": 30, "as_of": conductors_at}, "stewards": {"period_s": 10, "as_of": <the stewards' time>}, "channels": {"period_s": 60, "as_of": mail.channels_at(), "truncated": mail.truncated()}, "mail_doctor": {"period_s": 300, "as_of": mail.doctor_at()}}`, each time C0.3's or `null`.
- `hosts`: one for each host of `by_host()`: `host`, `reachable`, `since`, `as_of` (its `listed_at`), `period_s` (10 for hera, 60 for any other), `listed` (its sessions served), `archived` (those left out), `mail_paused` (`mail.paused()` for hera, `null` for any other).
- `sessions`: each unarchived session of `by_host()`, in its order, with keys `id`, `host`, `title`, `tool`, `group`, `positron`, `role`, `conductor`, `status`, `reason` (`{"code", "text"}`), `as_of` (its host's), `last_activity_at`, `open_items`, `chat_id`, in that order. `role` and `conductor` by C3.7's rule: for each name `conductor status` gives that is `director` or an `ids.STEWARD`, the one session `session_of_conductor(<hera's sessions>, name)` picks has that role; every other session `conductor_name_of` names has `conductor`; all others `null`. `open_items`: the ids of `store.open_items` whose `asker.session_id` is the session, oldest `since` first, ties by id. `chat_id`: `chat:<id>` when the store holds that item. `status` and `reason` are `word_of`'s, with `Around` filled from the host's state, those items (`asked`: the ones with a `stream` and kind `poll`, `yesno` or `chat`; `asking_open`: any of those kinds; `stalled`: a `page:` id whose `native.kind` is `stall`), its Conductor's steward fields when its role is `steward`, and `limit_at` and `progress` of the held state for its `location`.
- `conductors`: for each name `conductor status` gives that is `director` or an `ids.STEWARD`, CC-22's eleven keys exactly as `reads._conductor` (`:460-490`) builds them today, moved here, and `steward`: `null` for the director; for a steward `{"status", "stale", "paused_since", "open_questions", "purpose"}`: `status` `{"at", "tick", "open", "active", "waiting_john", "last_post_at", "doorbell"}` (`doorbell` `ok` for `ok`, else `missing`) or `null` with no STATUS read; `stale` by `stewards.stale(status, now)`; `paused_since` its state's; `open_questions` the open items whose id begins `stq:<name>:`, ordered as `open_items`; `purpose` cut at PURPOSE_MOST, `null` with none. A steward whose files were not read has `status` `null`, `stale` `false`, `paused_since` `null`, `purpose` `null`.
- `topics`: for each `mail.channels()`, `channel`, `purpose`, `posts_7d`, `last_post_at`, `subscribers`, and `steward`: the first steward, by name, whose files' `channel` is this one (it is `None` while its topic is closed), else `null`.

**`example_fleet`'s inputs** (C3.7's first example, made by the readers themselves):
- hera's `list --json`: `ares-pipeline` (ARES, `claude`, `my-sessions`, `waiting`, `idle-at-empty-prompt`, last active 2026-11-12T22:08:10Z); `positron-eval-harness` (POSITRON, `claude`, `Positron`, `running`, substate `running`, 22:19:58Z); `conductor-director` (DIRECTOR, `codex`, `conductor`, `idle`, `conductor_name` `director`, 22:19:24Z); `conductor-nix-steward` (NIX, `claude`, `conductor`, `waiting`, `conductor_name` `nix-steward`, 22:11:02Z); and two rows with `"archived": true`, ids `aaaaaaa1-1794000001` and `aaaaaaa2-1794000002`.
- `remote list`: `andoria-08`, `clio`. andoria-08: `ledger-semantics` (LEDGER, `claude`, `my-sessions`, `running`, `background-work`, `substate_detail` `workflow ledger-check 3/5 · 6m12s`, 22:19:01Z). clio: `pi-translate` (PI, tool `pi`, `my-sessions`, `waiting`, 20:05:40Z), read once; then `.deck`'s reply for clio is the error envelope, so that a later round fails as the last did.
- `conductor status`: enabled, `director` then `nix-steward`, read with the clock at 22:19:50Z.
- `ctx.catalog.set_hosts`: hera `HostState(True, 16:00:01Z, 22:20:01Z)`, andoria-08 `HostState(True, 16:00:03Z, 22:19:12Z)`, clio `HostState(False, 20:14:00Z, 20:13:02Z)`, all of 2026-11-12.
- The steward's files (`make_ctx(with_fixture_fleet=True)`'s copy): STATUS `20261112T221100Z tick=15 open=6 active=2 waiting-john=1 last-post=20261112T220012Z doorbell=ok`; TOPIC.md's Purpose line `Keep nix-config's pins and host rollouts agreed across the fleet (John, in this pane, 20261102T180000Z)`; fed (`feed(ctx)`) with the clock at 22:20:01Z.
- The store: `qna:2b3b5c56de32`, a poll in the blocking run whose `asker.session_id` is ARES, `since` 22:08:10Z; `stq:nix-steward:nix-4`, a poll in the blocking run whose `asker.session_id` is NIX; and the chats `chat:<DIRECTOR>` and `chat:<NIX>`, out of the stream (`stream` `None`, state `open`).
- agent-mail: `doctor` answers `agent-mail doctor: 0 finding(s)\npaused: no\n`, read at 22:17:00Z; `channels` answers `CHANNELS_TEXT`, read at 22:19:31Z:

  ```
  agent-mail: 2 channel(s)
  +fleet: Fleet-wide notices; every host reads them; 3 post(s) in 7 days; last post 20261111T170244Z; subscribers listed: none
  +nix-config: nix-config changes, pins and host rollouts; 12 post(s) in 7 days; last post 20261112T184803Z; subscribers listed: ares-1, nix-1, nix-steward
  known sessions (approximate; member records are written by peers): none
  bound name none; host hera; watch backend poll; mailbox on NFS: no (apfs)
  ```
- Last, the clock at 2026-11-12T22:20:05Z.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_fleet.py
def body_of(ctx):
    return ctx.fleet.refresh(ctx.clock.now())

def relist(ex, session_id, **changes):
    """hera listed again, the row of `session_id` changed."""
    ex.deck[("list",)] = [{**row, **changes} if row["id"] == session_id else row for row in ex.deck[("list",)]]
    run(ex.ctx.catalog.refresh_local())

def test_the_collector_serves_c3_7s_first_example(tmp_path):                    # ruling 22: the vector the app's fixture is
    ex = example_fleet(tmp_path); ctx = ex.ctx; d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await (await get(ctx, c, d, "/v1/fleet")).json()
    body, example = run(go()), json.loads(contract_blocks("3.7")[2])
    assert {**body, "fleet_rev": example["fleet_rev"]} == example and body["fleet_rev"] >= 1
    assert list(body) == ["fleet_rev", "at", "sources", "hosts", "sessions", "conductors", "topics"]
    assert all(list(row) == list(example["sessions"][0]) for row in body["sessions"])      # the keys in C3.7's order
    assert list(body["conductors"][1]) == list(example["conductors"][1])

APP_VECTOR = Path(__file__).resolve().parents[2] / "app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/fleet-full.json"

def test_the_apps_vector_is_this_example_five_days_back():
    if not APP_VECTOR.exists():
        pytest.skip("the app's dashboard is not in this tree yet")
    moved = contract_blocks("3.7")[2].replace("2026-11-12", "2026-11-07").replace("2026-11-11", "2026-11-06")
    assert json.loads(APP_VECTOR.read_text(encoding="utf-8")) == json.loads(moved)

def test_activity_elapsed_and_an_unchanged_listing_move_no_revision(tmp_path):   # Review Focus 2
    ex = example_fleet(tmp_path); ctx = ex.ctx; first = body_of(ctx)["fleet_rev"]
    ctx.clock.advance(5); relist(ex, ARES); relist(ex, ARES, last_activity_at="2026-11-12T22:20:09Z")
    relist(ex, POSITRON, background_work={"kind": "workflow", "task": "t", "step": 4, "steps": 5, "elapsed": "7m"})
    relist(ex, POSITRON, background_work={"kind": "workflow", "task": "t", "step": 5, "steps": 5, "elapsed": "8m12s"})
    for read in (ctx.catalog.refresh_remotes, ctx.catalog.refresh_conductors, ctx.fleet.mail.refresh_channels, ctx.fleet.mail.refresh_doctor):
        run(read())
    feed(ctx); after = body_of(ctx)
    assert after["fleet_rev"] == first and after["at"] == "2026-11-12T22:20:10.000Z"
    assert after["hosts"][0]["as_of"] == "2026-11-12T22:20:10.000Z" and after["sessions"][0]["last_activity_at"] == "2026-11-12T22:20:09.000Z"

def test_exactly_what_moves_fleet_rev(tmp_path):
    ex = example_fleet(tmp_path); ctx = ex.ctx; first = body_of(ctx)["fleet_rev"]
    def status_file(line):
        (ctx.cfg.conductor_dir / "nix-steward" / "STATUS").write_text(line + "\n"); feed(ctx)
    def remote_down(name):
        ex.deck[("remote", "sessions", name)] = {"sessions": [], "errors": [{"name": name, "error": "ssh: timed out"}]}
        run(ctx.catalog.refresh_remotes())
    def mail(call, reply):
        ex.mail[call] = reply; run(getattr(ctx.fleet.mail, "refresh_" + call)())
    moves = [
        lambda: relist(ex, ARES, title="ares-pipeline-2"),                                       # a title
        lambda: relist(ex, POSITRON, status="waiting", substate="idle-at-empty-prompt"),         # a word and its reason
        lambda: relist(ex, ARES, archived=True),                                                 # a session gone from the rows
        lambda: put_item(ctx.db, {**get_item(ctx.db, "stq:nix-steward:nix-4"), "stream": None, "state": "answered"},
                         ctx.clock.now(), ctx.tag_key),                                          # an item closed
        lambda: status_file("20261112T222000Z tick=15 open=5 active=2 waiting-john=0 last-post=20261112T220012Z doorbell=ok"),
        lambda: mail("channels", CHANNELS_TEXT.replace("12 post(s)", "13 post(s)")),             # a post on a topic
        lambda: mail("doctor", TextResult(1, "finding: paused: p exists, so this host sends nothing and rings no doorbell\n", False)),
        lambda: remote_down("andoria-08")]                                                       # a host's reach
    for n, move in enumerate(moves, 1):
        move()
        assert body_of(ctx)["fleet_rev"] == first + n == body_of(ctx)["fleet_rev"]

def test_time_alone_moves_it_only_at_a_stale_steward_and_a_limits_reset(tmp_path):
    ex = example_fleet(tmp_path); ctx = ex.ctx
    relist(ex, POSITRON, status="waiting", substate="usage-limit")
    feed(ctx, StateView(0, None, {}, {}, {"local/positron-eval-harness": (parse_ts("2026-11-13T00:00:00.000Z"),)}))
    def at(stamp):
        ctx.clock.t = parse_ts(stamp); body = body_of(ctx)
        return (body["fleet_rev"], next(r for r in body["sessions"] if r["id"] == POSITRON)["reason"]["text"],
                body["conductors"][1]["steward"]["stale"])
    first, text, stale = at("2026-11-12T22:40:59.000Z")
    assert (text, stale) == ("usage limit, resets 16:00", False)
    assert at("2026-11-12T22:41:00.500Z") == (first + 1, "usage limit, resets 16:00", True)       # its second tick lapsed
    assert at("2026-11-12T23:59:59.000Z") == (first + 1, "usage limit, resets 16:00", True)
    assert at("2026-11-13T00:00:01.000Z") == (first + 2, "usage limit", True)                     # the reset time passed

def test_a_failed_channels_read_never_empties_the_topics(tmp_path):              # Review Focus 1
    ex = example_fleet(tmp_path); ctx = ex.ctx; before = body_of(ctx)
    ctx.clock.advance(60); ex.mail["channels"] = TextResult(0, "agent-mail 9: channels\n", False)
    run(ctx.fleet.mail.refresh_channels()); after = body_of(ctx)
    assert after["topics"] == before["topics"] != [] and after["sources"]["channels"] == before["sources"]["channels"]
    assert after["fleet_rev"] == before["fleet_rev"] and ctx.fleet.mail.channels_status(ctx.clock.now()) == "unreadable"

def test_a_purpose_is_cut_at_500_and_what_a_steward_or_agent_mail_wrote_is_sanitized(tmp_path):   # CC-24, C3.7
    ex = example_fleet(tmp_path); ctx = ex.ctx; token = "ghp_" + "A1b2C3d4" * 5
    (ctx.cfg.conductor_dir / "nix-steward" / "TOPIC.md").write_text("# +nix-config\n\n## Purpose\n" + "p" * 600 + "\n")
    feed(ctx); assert body_of(ctx)["conductors"][1]["steward"]["purpose"] == "p" * 499 + "…"
    (ctx.cfg.conductor_dir / "nix-steward" / "TOPIC.md").write_text(f"# +nix-config\n\n## Purpose\nPins {token}\n")
    feed(ctx); assert body_of(ctx)["conductors"][1]["steward"]["purpose"] == "Pins ghp_⟨masked 44⟩C3d4"
    ex.mail["channels"] = CHANNELS_TEXT.replace("Fleet-wide notices; every host reads them", "notes " + token).replace(
        "ares-1", token)
    run(ctx.fleet.mail.refresh_channels()); topics = body_of(ctx)["topics"]
    assert topics[0]["purpose"] == "notes ghp_⟨masked 44⟩C3d4" and topics[1]["subscribers"][0] == "ghp_⟨masked 44⟩C3d4"

def test_roles_and_the_conductors_that_are_neither(tmp_path):                    # ruling 6
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    ops = {"id": "aaaa0001-1794000001", "title": "conductor-ops", "group": "conductor", "tool": "claude",
           "status": "waiting", "conductor_name": "ops"}
    second = director_row(title="conductor-director-2", session_id="aaaa0002-1794000002")
    ctx.catalog = listed_catalog(ctx, [{"name": "director"}, NIX_ROW, {"name": "ops"}], director_row(), second, ops)
    body = body_of(ctx)
    assert {row["id"]: (row["role"], row["conductor"]) for row in body["sessions"]} == {
        ARES: (None, None), POSITRON: (None, None), NIX: ("steward", "nix-steward"),
        "0d1e2c3f-1793990000": ("director", "director"), "aaaa0002-1794000002": ("conductor", "director"),
        "aaaa0001-1794000001": ("conductor", "ops")}
    assert [c["name"] for c in body["conductors"]] == ["director", "nix-steward"]          # `ops` is no Conductor
    ctx.catalog = listed_catalog(ctx, [{"name": "director"}, NIX_ROW], director_row(), enabled=False)
    body = body_of(ctx)
    assert [c["session_id"] for c in body["conductors"]] == [None, None]                   # not enabled: no session
    assert sorted(str(row["role"]) for row in body["sessions"]) == ["None", "None", "director", "steward"]

def test_a_remotes_row_has_no_role_whatever_it_names(tmp_path): ...
    # remote_catalog(ctx) with andoria-08's row given "conductor_name": "director": its role and conductor are None

def test_the_snapshot_holds_no_said_doing_or_response_and_a_positron_title_whole(tmp_path):   # C1.6, ruling 5
    ex = example_fleet(tmp_path); body = body_of(ex.ctx); text = json.dumps(body)
    assert not any(key in text for key in ('"said"', '"doing"', '"last_response"', "substate_detail", "background_work"))
    assert "ledger-check" not in text                                            # a remote's detail is no part of it
    positron = next(row for row in body["sessions"] if row["id"] == POSITRON)
    assert (positron["title"], positron["positron"]) == ("positron-eval-harness", True)
    relist(ex, ARES, group=None)
    assert next(row for row in body_of(ex.ctx)["sessions"] if row["id"] == ARES)["positron"] is True   # one it cannot place

def test_open_items_are_the_open_ones_oldest_first_and_a_notice_never_asks(tmp_path):
    ex = example_fleet(tmp_path); ctx = ex.ctx
    # stored: page:aaaa…a (32), a notice whose native.kind is "stall", asker.session_id POSITRON, in the stream since 22:10:00Z;
    # qna:bbbbbbbbbbbb, a poll of ARES's, out of the stream, state "sending", since 22:01:00Z;
    # qna:cccccccccccc, a poll of ARES's, out of the stream, state "answered"
    rows = {row["id"]: row for row in body_of(ctx)["sessions"]}
    assert rows[ARES]["open_items"] == ["qna:bbbbbbbbbbbb", "qna:2b3b5c56de32"]            # oldest since first; the answered one gone
    assert rows[ARES]["reason"] == {"code": "waiting_on_you", "text": "1 waiting on you"}  # the one in flight asks no more
    assert (rows[POSITRON]["status"], rows[POSITRON]["reason"]["text"], rows[POSITRON]["open_items"]) == (
        "stale", "no pane progress for 30 min", ["page:" + "a" * 32])
    assert rows[ARES]["chat_id"] is None and rows[DIRECTOR]["chat_id"] == "chat:" + DIRECTOR

def test_before_the_first_tick_a_read_reads_the_stewards_itself_and_then_serves_the_ticks(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    body = run(ctx.fleet.snapshot(CTX_NOW))
    assert (body["conductors"][0]["text_version"], body["sources"]["stewards"]) == (1, {"period_s": 10, "as_of": "2026-11-07T22:20:10.000Z"})
    feed(ctx); ctx.clock.advance(4)
    (ctx.cfg.conductor_dir / "nix-steward" / "steward-state.json").write_text('{"text_version": 2}')
    body = run(ctx.fleet.snapshot(ctx.clock.now()))                              # the tick's read stands until the next
    assert (body["conductors"][0]["text_version"], body["sources"]["stewards"]["as_of"]) == (1, "2026-11-07T22:20:10.000Z")
    ctx.clock.advance(1); feed(ctx)
    assert run(ctx.fleet.snapshot(ctx.clock.now()))["conductors"][0]["text_version"] == 2

def test_the_engine_feeds_the_collector_at_the_end_of_each_tick(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    engine = Engine(ctx, FakeSources(now=CTX_NOW, sessions=ctx.catalog.sessions(), hosts=ctx.catalog.hosts()))
    assert ctx.fleet.rev == 0
    run(engine.tick())
    assert ctx.fleet.rev == 1 and body_of(ctx)["sources"]["stewards"]["as_of"] == "2026-11-07T22:20:10.000Z"

def test_content_of_leaves_out_exactly_what_the_revision_ignores(tmp_path):
    body = body_of(example_fleet(tmp_path).ctx); content = content_of(body)
    assert list(content) == ["sources", "hosts", "sessions", "conductors", "topics"]
    assert content["sources"]["channels"] == {"period_s": 60, "truncated": False}
    assert "as_of" not in content["hosts"][0] and not {"as_of", "last_activity_at"} & set(content["sessions"][0])
    assert content["hosts"][0]["since"] == body["hosts"][0]["since"] and body["sessions"][0]["as_of"] is not None   # the body untouched
```

Amend `tests/test_reads.py`: in `test_the_fleet_lists_the_director_and_the_stewards_each_with_every_key_and_its_title_cleaned` (`:490`) the body's keys are the seven, and each expected Conductor gains `"steward"`: `None` for the director; `{"status": {"at": "2026-11-07T22:40:00.000Z", "tick": 15, "open": 2, "active": 1, "waiting_john": 1, "last_post_at": "2026-11-07T22:00:00.000Z", "doorbell": "ok"}, "stale": False, "paused_since": None, "open_questions": [], "purpose": "Keep every host's Nix configuration building and pinned (John, in this pane, 20261107T213000Z)"}` for `nix-steward` (the fixture's STATUS, stamped twenty minutes after the test clock, so not stale); `{"status": None, "stale": False, "paused_since": None, "open_questions": [], "purpose": None}` for `ares-steward`, whose files were not read. In `test_with_no_catalog_the_fleet_has_no_conductors` (`:630`) the body is `{"fleet_rev": 1, "at": "2026-11-07T22:20:10.000Z", "sources": {"conductors": {"period_s": 30, "as_of": None}, "stewards": {"period_s": 10, "as_of": None}, "channels": {"period_s": 60, "as_of": None, "truncated": False}, "mail_doctor": {"period_s": 300, "as_of": None}}, "hosts": [], "sessions": [], "conductors": [], "topics": []}`. `test_the_fleet_reads_the_stewards_files_through_the_engines_sources_and_makes_no_reader_of_its_own` (`:783`) patches `StewardReader` in `agent_inbox.fleet` in place of `reads`. Every other fleet test of that file stands as it is, `test_the_fleets_rev_moves_only_when_its_conductors_change…` (`:537`) and `test_a_conductor_is_on_its_sessions_host_and_no_stewards_files_are_read_while_none_is_named` (`:552`) among them.

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_fleet.py tests/test_reads.py -q`
Expected: FAIL (`ImportError` for `example_fleet`, then `KeyError: 'sources'`).

- [ ] **Step 3: Implement**

`refresh` builds the whole snapshot each time, in memory, with one read of `store.open_items` and one of the store's `chat:` ids; it awaits nothing. The engine's `_tick` ends, after `_check_health(snap)`, with the feed, in a guard of its own that logs `engine.fleet_failed` with the error's class. `build_context` and `make_ctx` set `ctx.fleet = FleetCollector(ctx)`; the collector reads `ctx.catalog`, `ctx.sources` and `ctx.run` when it uses them, never at its making, since tests replace them. `api/reads.py`'s docstring names the fleet's new home.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_fleet.py tests/test_reads.py tests/test_engine_register.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS; `test_the_apps_vector_is_this_example_five_days_back` SKIPPED until the app's branch is merged beside this one.

- [ ] **Step 5: Commit**

Subject: `gateway: the fleet collector serves C3.7's snapshot, and fleet_rev moves only with what it shows`. Paths: `gateway/agent_inbox/fleet.py gateway/agent_inbox/api/fleet.py gateway/agent_inbox/api/reads.py gateway/agent_inbox/api/app.py gateway/agent_inbox/context.py gateway/agent_inbox/server.py gateway/agent_inbox/engine.py gateway/tests/helpers.py gateway/tests/test_fleet.py gateway/tests/test_reads.py`.

---

### Task 9: The `fleet` frame, the collector's loop, and the fleet's three health sources

**Files:**
- Modify: `gateway/agent_inbox/api/reads.py:265-267` (`sse_frame`'s docstring), `:270-309` (`_send_live`)
- Modify: `gateway/agent_inbox/fleet.py` (`run`), `gateway/agent_inbox/server.py:546-568` (`_loops`), `gateway/agent_inbox/health.py:521-552` (`snapshot`)
- Modify: `gateway/README.md:244` (the sentence on what runs while it serves)
- Test: `gateway/tests/test_sync.py`, `gateway/tests/test_fleet.py`, `gateway/tests/test_health.py` (`:484-486` and `:512-513` amended), `gateway/tests/test_server.py` (`:515-521`, `:990` amended)

**Interfaces:**
- Consumes: `FleetCollector.rev`, `refresh`, `mail`, `said` (Task 8); `vocab.FLEET_SOURCES` (Task 1); `agentmail.CHANNELS_PERIOD_S`, `DOCTOR_PERIOD_S`.
- Produces:
  - `reads.FLEET_FRAME_GAP_S = 10.0`; `_send_live` sends `sse_frame("fleet", {"fleet_rev": <rev>, "at": ts(ctx.clock.now())})`.
  - `async FleetCollector.run(self, stop: asyncio.Event) -> None`: until `stop` is set, `mail.refresh_channels()` every 60 s and `mail.refresh_doctor()` every 300 s, each at once and each followed by `refresh(ctx.clock.now())`; a round that fails is logged as `fleet.refresh_failed` with its source and the error's class, and the next one tries again; at the end, `await said.aclose()`.
  - `server._loops(...)` gains `"fleet": ctx.fleet.run(stop)`.
  - `Health.snapshot(now)["sources"]` gains, after `stewards` and in `FLEET_SOURCES`' order: `channels` (`mail.channels_status(now)`), `mail_doctor` (`mail.doctor_status(now)`), `session_output` (`said.status_of_source()`); with no collector on the context, `unreadable`, `unreadable` and `ok`.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_sync.py
async def next_event(resp):
    """The next frame that is no comment."""
    while True:
        (frame,) = await frames(resp, 1)
        if not frame[0].startswith(":"):
            return frame

def test_a_fleet_frame_follows_each_move_at_most_one_in_ten_seconds(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx); ctx.keepalive_s = 30.0
    rows = json.loads((FIXTURES / "catalog_list.json").read_text())
    ctx.catalog = Catalog(ctx.cfg, ctx.clock, run=fake_runner({("list",): rows}, []))
    async def move(title):                                    # hera listed again with a session retitled, and the fleet built
        rows[0]["title"] = title; await ctx.catalog.refresh_local(); ctx.fleet.refresh(ctx.clock.now())
    async def go():
        async with client_for(build_app(ctx)) as c:
            await move("a")                                   # revision 1, before the stream opens
            r = await get(c, d, "/v1/stream", "after=2")
            assert [f[0] for f in await frames(r, 2)] == ["event: counts", "event: health"]    # a stream that opens gets none
            await move("b")                                   # the collector wakes the bus itself
            assert await next_event(r) == ["event: fleet", 'data: {"fleet_rev":2,"at":"2026-11-07T22:20:10.000Z"}']   # no id:
            await move("c"); await move("d")                  # revisions 3 and 4, inside the 10 s
            ctx.clock.advance(10); ctx.bus.notify()
            assert await next_event(r) == ["event: fleet", 'data: {"fleet_rev":4,"at":"2026-11-07T22:20:20.000Z"}']   # the newest alone
            ctx.fleet.refresh(ctx.clock.now()); ctx.clock.advance(10); add(ctx, 1); ctx.bus.notify()
            assert (await next_event(r))[1] == "event: item"  # no move, no frame
    run(go())

def test_no_frame_follows_a_listing_that_changes_only_activity(tmp_path): ...    # Review Focus 2
    # as above to revision 1 and the open stream; then hera listed again with every row's last_activity_at moved and a
    # background_work whose step and elapsed moved, the fleet built, the clock 10 s on, one item added, the bus told:
    # the next event is the item's, and ctx.fleet.rev == 1

def test_a_revoked_device_gets_no_fleet_frame(tmp_path): ...
    # the stream open; ctx.bus.close_device(d); a move: the response ends, and nothing read from it begins "event: fleet"
```

In `tests/test_fleet.py`:

```python
def test_the_collectors_loop_reads_both_at_once_and_builds_after_each(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); calls = []; stop = asyncio.Event()
    ctx.run_text = fake_text_runner({"channels": CHANNELS_TEXT, "doctor": "paused: no\n"}, calls)
    async def go():
        loop = asyncio.create_task(ctx.fleet.run(stop))
        await until(lambda: len(calls) == 2 and ctx.fleet.rev >= 1, timeout=60)
        assert sorted(argv[1] for argv, _, _ in calls) == ["channels", "doctor"]
        assert [t["channel"] for t in ctx.fleet.refresh(ctx.clock.now())["topics"]] == ["fleet", "nix-config"]
        stop.set(); await asyncio.wait_for(loop, 60)
    run(go())

def test_a_round_of_the_loop_that_fails_is_logged_by_its_class_and_tried_again(tmp_path, caplog): ...
    # ctx.run_text raises RuntimeError("boom: secret") for channels: `fleet.refresh_failed` names source "channels" and
    # error "runtimeerror", "boom" is nowhere in caplog.text, and the doctor's round is read all the same
```

In `tests/test_health.py`: the two expected `sources` (`:484-486`, `:512-513`) gain `"channels": "unreadable", "mail_doctor": "unreadable", "session_output": "ok"`, and:

```python
def test_the_fleets_three_sources_follow_their_readers(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); h = Health(ctx); replies = {"channels": CHANNELS_TEXT, "doctor": "paused: no\n"}
    ctx.run_text = fake_text_runner(replies, [])
    assert list(h.snapshot(T0)["sources"]) == ["router_store", "discussion_store", "state_json", "catalog", "stewards",
                                               "channels", "mail_doctor", "session_output"]
    run(ctx.fleet.mail.refresh_channels()); run(ctx.fleet.mail.refresh_doctor())
    now = ctx.clock.now(); sources = lambda t: {k: h.snapshot(t)["sources"][k] for k in FLEET_SOURCES}
    assert sources(now) == {"channels": "ok", "mail_doctor": "ok", "session_output": "ok"}
    assert sources(now + 181) == {"channels": "stale", "mail_doctor": "ok", "session_output": "ok"}
    replies["doctor"] = TextResult(2, "", False); run(ctx.fleet.mail.refresh_doctor())
    assert sources(now)["mail_doctor"] == "unreadable"
    ctx.fleet = None; assert sources(now) == {"channels": "unreadable", "mail_doctor": "unreadable", "session_output": "ok"}
```

In `tests/test_server.py`: the loops that `:990` names as ended gain `fleet`; and `serving_ctx` (`:515`) gives its context an agent-mail that answers, `ctx.run_text = fake_text_runner({"channels": CHANNELS_TEXT, "doctor": "paused: no\n"}, [])`, so that no serving test's log gains a failed round.

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_sync.py tests/test_fleet.py tests/test_health.py tests/test_server.py -q`
Expected: FAIL (no `event: fleet` frame comes: the first new stream test reads an item's or a keepalive in its place; `AttributeError: 'FleetCollector' object has no attribute 'run'`).

- [ ] **Step 3: Implement**

In `_send_live`, beside `shown_counts` and `shown_health`: the revision last sent, which starts as the collector's revision when the stream begins, and the monotonic time of the last `fleet` frame. Each round, after the health frame: when the collector's revision differs from the one sent, and no `fleet` frame went out in the last FLEET_FRAME_GAP_S by `ctx.clock.monotonic()`, it sends the frame. A round that holds a frame back waits for the bus at most the rest of the gap, never longer than `keepalive_s`. A context with no collector sends none. The loop's two cadences follow `readers.catalog._every`'s form (a round starts one period after the last one started).

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_sync.py tests/test_fleet.py tests/test_health.py tests/test_server.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: a fleet frame when the revision moves, the collector's agent-mail loop, and the fleet's health sources`. Paths: `gateway/agent_inbox/api/reads.py gateway/agent_inbox/fleet.py gateway/agent_inbox/server.py gateway/agent_inbox/health.py gateway/README.md gateway/tests/test_sync.py gateway/tests/test_fleet.py gateway/tests/test_health.py gateway/tests/test_server.py`.

---

### Task 10: The on-screen read and the session's detail

**Files:**
- Modify: `gateway/agent_inbox/api/fleet.py` (two routes), `gateway/agent_inbox/limits.py:91-135` (ReadPacer: two budgets)
- Modify: `gateway/agent_inbox/api/reads.py:1-6` (docstring: C1.6's six calls)
- Test: create `gateway/tests/test_fleet_reads.py`; `gateway/tests/test_limits.py`

**Interfaces:**
- Consumes: `FleetCollector.session_row`, `said` (Tasks 7 and 8); `shape.fleet.doing_line`, `said_line`, `response_block`; `said.FLOOR_S`, `DETAIL_FRESH_S`; `ids.SESSION_ID`; `GatewayError`; `REFUSALS["session_not_listed"]` (Task 1).
- Produces:
  - `ReadPacer.take_onscreen_read(self, device_id: str, now: float) -> None` and `ReadPacer.take_detail_read(self, device_id: str, now: float) -> None`: C3.2's fourth and fifth budgets, each `READS_PER_MINUTE` with `READS_BURST`, on buckets of their own; `api.fleet.routes` makes one `ReadPacer` for its three paced reads.
  - `api.fleet.IDS_MOST = 50`.
  - `GET /v1/sessions?ids=<id>,<id>` returns `{"sessions": [{"id", "said", "said_at", "doing", "as_of"}], "at"}`. Its checks, in order: `ids` given once, 1 to 50 ids, each an `ids.SESSION_ID`, else 400 `malformed`; the device's on-screen budget, else 429 `rate_limited`. Then, for the listed, unarchived sessions among them, in the request's order and each once: `await ctx.fleet.said.ensure(<them>, fresh_s=FLOOR_S)`; each row from the cache (`said_line`, `said.at`, `said.as_of`) and from its row (`doing_line`); `at` the clock once the wait is over.
  - `GET /v1/sessions/{session_id}` returns `{"session", "said", "said_at", "doing", "last_response", "as_of", "at"}`. Its checks, in order: the id's form, else 400 `malformed`; `await ctx.fleet.session_row(...)`, else 404 `session_not_listed`; the device's detail budget, else 429. Then `ensure([session], fresh_s=DETAIL_FRESH_S)`, and the row, the on-screen read's four values and `response_block`.
  - Both are `web.get(..., allow_head=False)`, signed as every read; neither writes anything.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_fleet_reads.py
SAID = "Pushed a59751f: the ledger check now reads both archive formats."
LEDGER_ROW = {"id": LEDGER, "title": "ledger-semantics", "tool": "claude", "group": "my-sessions", "status": "running",
              "substate": "background-work", "last_activity_at": "2026-11-12T22:19:01Z",
              "background_work": {"kind": "workflow", "task": "ledger-check", "step": 3, "steps": 5, "elapsed": "6m12s"}}

def test_the_onscreen_read_serves_c3_7s_example_from_its_cache(tmp_path):        # ruling 20
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx); calls = []
    ctx.catalog = listed_catalog(ctx, [], LEDGER_ROW)    # on hera here: only a hera row carries background_work (see the open items)
    ctx.run = fake_runner({("session", "output"): {"content": SAID + "\n\nNext: the index.", "content_version": "v1",
                                                   "timestamp": "2026-11-12T21:39:12Z"}}, calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            ctx.clock.t = parse_ts("2026-11-12T22:19:40.000Z"); await get(ctx, c, d, "/v1/sessions", f"ids={LEDGER}")
            ctx.clock.t = parse_ts("2026-11-12T22:20:05.000Z")
            body = await (await get(ctx, c, d, "/v1/sessions", f"ids={LEDGER},ffffffff-1,{LEDGER}")).json()
            assert body == json.loads(contract_blocks("3.7")[0]) and len(calls) == 1      # an unknown id left out, each once
    run(go())

def test_the_session_detail_serves_c3_7s_example(tmp_path):
    example = json.loads(contract_blocks("3.7")[3])
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    # hera lists ares-pipeline alone (ARES, claude, my-sessions, waiting, last active 2026-11-12T22:08:10Z), its listing got
    # at 22:20:11Z (set_hosts); the store holds qna:2b3b5c56de32, a poll of its in the blocking run; `session output`
    # answers {"content": example["last_response"]["text"], "content_version": "v", "timestamp": "2026-11-12T22:08:09Z"}
    ctx.clock.t = parse_ts("2026-11-12T22:20:12.000Z")
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await (await get(ctx, c, d, f"/v1/sessions/{ARES}")).json() == example
    run(go())

@pytest.mark.parametrize("query", ["", "ids=", "ids=" + ",".join([ARES] * 51), "ids=0A1B2C3D-1794000000", f"ids={ARES},",
                                   f"ids={ARES}&ids={ARES}", f"id={ARES}"])
def test_an_onscreen_query_out_of_form_is_malformed_and_spends_nothing(tmp_path, query): ...
    # 400 `malformed` thirty-one times over, then a good read still answers 200 (32 requests a case: under the address
    # limiter's 60 at once, which every request spends before it is authenticated, `api/app.py:333`)

def test_each_read_has_its_own_budget_and_two_devices_cost_one_call_a_session(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d1 = enrol(ctx); d2 = enrol(ctx, 3, 4); calls = []
    ctx.addresses = AddressLimiter(burst=200)   # 64 requests from one address at a standing clock: its 60 at once are not what this test counts
    ctx.run = fake_runner({("session", "output"): {"content": SAID, "content_version": "v"}}, calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for _ in range(30):
                assert (await get(ctx, c, d1, "/v1/sessions", f"ids={ARES}")).status == 200
            r = await get(ctx, c, d1, "/v1/sessions", f"ids={ARES}")
            assert (r.status, (await r.json())["error"]["code"]) == (429, "rate_limited")
            assert (await get(ctx, c, d2, "/v1/sessions", f"ids={ARES},{NIX}", scalar=3)).status == 200   # the other device's own
            assert sorted(argv[-1] for argv, _ in calls) == [ARES, NIX]                # one call a session, for both devices
            for _ in range(30):                                                         # the fifth budget, untouched by the fourth
                assert (await get(ctx, c, d1, f"/v1/sessions/{ARES}")).status == 200
            assert (await get(ctx, c, d1, f"/v1/sessions/{ARES}")).status == 429
            assert (await get(ctx, c, d1, "/v1/items", "state=open")).status == 200     # and the item reads by neither
            assert len(calls) == 2                                                      # the details read within their 10 s
    run(go())

def test_a_session_not_listed_an_archived_one_and_an_id_out_of_form(tmp_path): ...
    # GET /v1/sessions/ffffffff-1: 404 `session_not_listed`, "Session not listed."; an archived row's id: the same, and it is
    # left out of ?ids=; /v1/sessions/NOT-AN-ID: 400 `malformed`; none of the three spends the budget or runs a program

def test_an_unreachable_hosts_session_is_served_from_its_listing_and_never_read(tmp_path):
    ctx = make_ctx(tmp_path); remote_catalog(ctx); d = enrol(ctx); calls = []; ctx.run = fake_runner({}, calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(ctx, c, d, f"/v1/sessions/{CLIO}")).json()
            assert (body["session"]["status"], body["said"], body["last_response"], body["as_of"]) == ("unreachable", None, None, None)
            listed = await (await get(ctx, c, d, "/v1/sessions", f"ids={CLIO}")).json()
            assert listed["sessions"] == [{"id": CLIO, "said": None, "said_at": None, "doing": None, "as_of": None}] and calls == []
    run(go())

def test_the_onscreen_read_answers_while_a_read_still_runs(tmp_path, monkeypatch):   # Review Focus 3
    monkeypatch.setattr(said, "WAIT_S", 0.01)            # the route's wait, shortened; the read itself is held by the event
    ctx = make_ctx(tmp_path); remote_catalog(ctx); d = enrol(ctx); release = asyncio.Event(); calls = []
    async def hung(argv, *, stdin=None, timeout, env=None):
        calls.append(argv); await release.wait()
        return RunResult(0, {"content": SAID, "content_version": "v"}, 1, "0" * 64, False)
    ctx.run = hung
    async def go():
        async with client_for(build_app(ctx)) as c:
            for _ in range(3):                                                      # three asks, one read
                body = await (await get(ctx, c, d, "/v1/sessions", f"ids={ANDORIA}")).json()
                assert body["sessions"] == [{"id": ANDORIA, "said": None, "said_at": None, "doing": None, "as_of": None}]
            assert len(calls) == 1
            release.set(); await until(lambda: ctx.fleet.said.in_flight() == 0, timeout=60)
            body = await (await get(ctx, c, d, "/v1/sessions", f"ids={ANDORIA}")).json()
            assert body["sessions"][0]["said"] == SAID and len(calls) == 1
    run(go())

def test_a_positron_sessions_words_are_served_by_these_two_reads_alone(tmp_path): ...   # C1.6: two of its six calls
    # POSITRON's row with substate_detail "running tests", `session output` answering "Positron secret plan\nmore":
    # ?ids= gives said "Positron secret plan" and doing "running tests"; the detail gives last_response.text whole;
    # json.dumps of GET /v1/fleet's body holds neither "secret plan" nor "running tests", and its title whole

def test_no_log_line_carries_a_title_a_said_line_or_a_response(tmp_path, caplog): ...    # Review Focus 4
    # caplog at INFO for "agent_inbox"; GET /v1/fleet, ?ids=LEDGER and the detail of LEDGER, as the first test sets them up:
    # caplog.text holds none of "ledger-semantics", "ledger-check", "Pushed", "archive formats"; and one record's event is
    # "fleet.said_read" with "session": LEDGER and "code": "read"
```

`AddressLimiter` is imported from `agent_inbox.limits`. No other test of this file sends more than 60 requests from its one address while the clock stands; one that would gives its context a wider limiter in the same way, and never advances the clock to get by, since that also refills the device's budgets and passes the said read's floor.

In `tests/test_limits.py`: `take_onscreen_read` and `take_detail_read` each take 30 at once, refuse the 31st `rate_limited` with whole seconds in `retry_after_s` and `n`, spend nothing of each other's nor of `take_item_read`'s, and refill at 30 a minute.

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_fleet_reads.py tests/test_limits.py -q`
Expected: FAIL (404 `not_found` from both routes; `AttributeError: 'ReadPacer' object has no attribute 'take_onscreen_read'`).

- [ ] **Step 3: Implement the two routes and the two budgets**

The said reader's wait is read from `said.WAIT_S` at each call (`ensure(..., wait_s=said.WAIT_S)`), so that the test above can shorten it. The detail builds its body from one `session_row`, read before the budget is spent and not again. `api/reads.py`'s docstring says six calls where it says four, naming these two.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_fleet_reads.py tests/test_limits.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: the on-screen read and the session's detail, each on its own budget`. Paths: `gateway/agent_inbox/api/fleet.py gateway/agent_inbox/api/reads.py gateway/agent_inbox/limits.py gateway/tests/test_fleet_reads.py gateway/tests/test_limits.py`.

---

### Task 11: The steward's detail, and DIGEST.md on request

**Files:**
- Modify: `gateway/agent_inbox/fleet.py` (`steward_detail`), `gateway/agent_inbox/api/fleet.py` (one route)
- Test: `gateway/tests/test_fleet_reads.py`

**Interfaces:**
- Consumes: `FleetCollector.conductor_row` (Task 8); `stewards.read_digest`, `Digest`, `Member`, `Decision` (Task 5, `stewards.py:164-174`); `sanitize.cut_bytes`; `ReadPacer.take_detail_read` (Task 10); `clock.ts`.
- Produces:
  - `fleet.DIGEST_MOST = 32 * 1024`, `fleet.DECISIONS_MOST = 5`.
  - `async FleetCollector.steward_detail(self, name: str, now: float, *, digest: bool) -> dict | None`: `None` unless `name` is an `ids.STEWARD` that `conductor status` names; else `{"conductor", "members", "decisions", "digest"}`: `conductor` is `conductor_row(name, now)`; `members` each `{"name", "host", "harness"}`, each cell through `sanitize`; `decisions` the last DECISIONS_MOST of the steward's kept lines, the last first, each `{"decision": "D-<n>", "at", "q_id", "letter", "option", "by", "who"}` with `by` the line's `who_kind` and `option` and `who` through `sanitize` (C3.7: every string a steward wrote is the sanitizer's output; `q_id` and `letter` are served as the reader kept them); `digest` `None` unless asked, then `read_digest` in a thread: `{"text", "at", "truncated"}` from `cut_bytes(sanitize(text), DIGEST_MOST)`, `truncated` also true when the file was longer than the read's bound, `at` its mtime; `None` when the file is missing or cannot be read. The steward's files are those the collector holds.
  - `GET /v1/stewards/{name}` and `GET /v1/stewards/{name}?digest=1`. Its checks, in order: the query is empty or exactly `digest=1`, else 400 `malformed`; the steward, else 404 `not_a_steward`; the device's detail budget, else 429.

- [ ] **Step 1: Write the failing tests**

```python
STEWARD_KEYS = {"status": None, "stale": False, "paused_since": None, "open_questions": [], "purpose": None}

def test_the_steward_detail_serves_its_conductor_its_members_and_its_newest_decisions(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(ctx, c, d, "/v1/stewards/nix-steward")).json()
            fleet = await (await get(ctx, c, d, "/v1/fleet")).json()
            assert list(body) == ["conductor", "members", "decisions", "digest"] and body["conductor"] == fleet["conductors"][0]
            assert body["members"] == [{"name": "nix-worker-1", "host": "hera", "harness": "claude"},
                                       {"name": "nix", "host": "hera", "harness": "claude"}, {"name": "pi", "host": "hera", "harness": "pi"}]
            assert body["decisions"] == [
                {"decision": "D-3", "at": "2026-11-05T22:00:57.000Z", "q_id": None, "letter": None, "option": "one KDA path",
                 "by": "worker", "who": "glm-5.3-flash, asserted (reports John in its own pane)"},
                {"decision": "D-2", "at": "2026-11-07T23:00:00.000Z", "q_id": "nix-3", "letter": "B", "option": "follow unstable",
                 "by": "john", "who": "John, in my session (pane, Discord or app, not distinguishable), 20261107T230000Z"},
                {"decision": "D-1", "at": "2026-11-06T07:14:04.000Z", "q_id": "nix-1", "letter": "A", "option": "wait",
                 "by": "default", "who": "steward default"}]
            assert body["digest"] is None
    run(go())

def test_only_the_last_five_decisions_and_digest_md_only_when_asked(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx); nix = ctx.cfg.conductor_dir / "nix-steward"
    with (nix / "DECISIONS.md").open("a") as f:
        f.write("".join(f"D-{n} 20261107T23{n:02d}00Z - - opt {n} | by: someone else | post: - | mail: -\n" for n in range(4, 9)))
    async def go():
        async with client_for(build_app(ctx)) as c:
            read = lambda query="": get(ctx, c, d, "/v1/stewards/nix-steward", query)
            body = await (await read()).json()
            assert [(x["decision"], x["by"]) for x in body["decisions"]] == [("D-8", "other"), ("D-7", "other"), ("D-6", "other"),
                                                                             ("D-5", "other"), ("D-4", "other")]
            assert (await (await read("digest=1")).json())["digest"] is None                 # no DIGEST.md
            (nix / "DIGEST.md").write_text("# Digest\n\n- token ghp_" + "A1b2C3d4" * 5 + "\n"); os.utime(nix / "DIGEST.md", (1794090000, 1794090000))
            assert (await (await read()).json())["digest"] is None                           # read only when asked
            assert (await (await read("digest=1")).json())["digest"] == {
                "text": "# Digest\n\n- token ghp_⟨masked 44⟩C3d4\n", "at": "2026-11-07T22:20:00.000Z", "truncated": False}
            (nix / "DIGEST.md").write_text("line\n" * 8000)                                  # 40,000 bytes
            got = (await (await read("digest=1")).json())["digest"]
            assert (got["text"], got["truncated"]) == ("line\n" * 6553, True)                # the last line end within 32 KiB
    run(go())

def test_a_token_in_a_members_cell_or_a_decisions_option_or_who_is_served_masked(tmp_path):   # C3.7
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx); nix = ctx.cfg.conductor_dir / "nix-steward"
    token = "ghp_" + "A1b2C3d4" * 5; masked = "ghp_⟨masked 44⟩C3d4"
    with (nix / "TOPIC.md").open("a") as f:
        f.write(f"| {token} | hera | claude |\n")                                # a fourth row of its Members table
    with (nix / "DECISIONS.md").open("a") as f:
        f.write(f"D-4 20261107T230400Z - - opt {token} | by: {token}, asserted | post: - | mail: -\n")
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(ctx, c, d, "/v1/stewards/nix-steward")).json()
            assert body["members"][3] == {"name": masked, "host": "hera", "harness": "claude"}
            assert (body["decisions"][0]["decision"], body["decisions"][0]["option"], body["decisions"][0]["by"],
                    body["decisions"][0]["who"]) == ("D-4", "opt " + masked, "worker", masked + ", asserted")
            assert token not in json.dumps(body)
    run(go())

@pytest.mark.parametrize("path,query,refused", [
    ("/v1/stewards/ares-1", "", (404, "not_a_steward")), ("/v1/stewards/zzz-steward", "", (404, "not_a_steward")),
    ("/v1/stewards/nix-steward", "digest=2", (400, "malformed")), ("/v1/stewards/nix-steward", "digest=1&x=1", (400, "malformed")),
    ("/v1/stewards/nix-steward", "x=1", (400, "malformed")), ("/v1/stewards/nix-steward", "digest=1&digest=1", (400, "malformed"))])
def test_the_steward_details_refusals(tmp_path, path, query, refused): ...
    # each (status, error.code); and thirty-one of them spend nothing: the next good read answers 200 (32 requests a
    # case, under the address limiter's 60 at once)

def test_a_steward_whose_files_cannot_be_read_is_served_with_nulls(tmp_path):    # Review Focus 5
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    ctx.catalog = listed_catalog(ctx, [NIX_ROW, {"name": "ares-steward"}])       # named by conductor status, with no directory
    nix = ctx.cfg.conductor_dir / "nix-steward"
    (nix / "STATUS").write_text("20261107T2219"); (nix / "TOPIC.md").write_text("# +nix-config\n")
    (nix / "steward-state.json").write_text('{"text_version": 1, "paused": true}'); (nix / "DIGEST.md").write_bytes(b"\xff\xfe")
    async def go():
        async with client_for(build_app(ctx)) as c:
            ares = await (await get(ctx, c, d, "/v1/stewards/ares-steward", "digest=1")).json()
            assert (ares["conductor"]["steward"], ares["members"], ares["decisions"], ares["digest"]) == (STEWARD_KEYS, [], [], None)
            got = await (await get(ctx, c, d, "/v1/stewards/nix-steward", "digest=1")).json()
            assert (got["conductor"]["steward"], got["members"], got["digest"]) == (STEWARD_KEYS, [], None) and len(got["decisions"]) == 3
    run(go())

def test_the_detail_budget_is_the_session_details_too(tmp_path): ...
    # thirty steward details, then a session detail of the same device: 429 `rate_limited`

def test_a_positron_stewards_purpose_members_and_decisions_are_served_whole(tmp_path): ...
    # the steward's session listed in the group "Positron": conductor.steward.purpose, members and decisions as above (C1.6)
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_fleet_reads.py -q`
Expected: FAIL (404 `not_found` where 200 is expected).

- [ ] **Step 3: Implement `steward_detail` and the route**

The route goes in `api/fleet.py`, with the session reads and their pacer; `api/chats.py` is not touched. `POST /v1/stewards/{name}/digest` (`api/chats.py`, its handler at `:179` and its route at `:203`) stays as it is; the two do not share a pattern. The typed Digest is untouched (ruling 11). `steward_detail` sanitizes each member's three cells and each decision's `option` and `who` where it serializes them; the reader keeps them as written (Task 5).

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_fleet_reads.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: the steward's detail, with DIGEST.md read only when asked`. Paths: `gateway/agent_inbox/fleet.py gateway/agent_inbox/api/fleet.py gateway/tests/test_fleet_reads.py`.

---
### Task 12a: The development fleet's sessions and files: `dev-positron`, the listed fixtures, a remote, two stewards, the stall and the seeded state

**Files:**
- Modify: `gateway/agent_inbox/devfleet/fleet.py:1-29` (docstring), `:75-114` (the fixtures), `:117-143` (`write_fleet`), `:146-176` (`up`), `:191-237` (`questions`, `_scan`), `:333-335`, `:412-420` (`_written`), `:465-475` (`session_id`, `_listed`), `:510-590` (`_row`, `_conductor`, `_steward_files`)
- Modify: `gateway/agent_inbox/devfleet/panes.py:119-124` (a response for `dev-positron`), `:239-242` (`_last_response`); `gateway/agent_inbox/devfleet/fake_cli.py:160` (`_output` reads the output's `content`, and nothing else of it here); `gateway/agent_inbox/devfleet/fixture_steward.py:25` and `:29-62` (the decision's number)
- Modify: `gateway/tests/helpers.py` (`dev_state`)
- Test: `gateway/tests/test_devfleet.py` (new tests; the amendments named below), `gateway/tests/test_talkback.py:18-19`, `:88-95`, `:181`, `:198`, `gateway/tests/test_e2e_dialog.py:378-379`

**Interfaces:**
- Consumes: Tasks 2 to 5 (`parse_session`, `parse_time`, `word_of`, `doing_line`, `parse_view`, `StewardReader`, `stale`, `read_digest`); `launch.data_dir`; `sources.stewards_dir`.
- Produces:
  - `fleet.Listed`, frozen: a session the fleet lists and runs no pane for: `title`, `id`, `status`, `substate: str | None`, `tool: str = "claude"`, `group: str = "dev-fleet"`, `detail: str | None = None`, `background: dict | None = None`, `archived: bool = False`, `exit_code: int | None = None`, `conductor: str | None = None`, `response: str = ""`.
  - `panes.POSITRON = "The fixture evaluation passed on every lane.\n\nNothing waits on you."`, and `fleet.FLEET` gains its fifth pane fixture, `dev-positron`, whose response it is; `fleet.LISTED: tuple[Listed, ...]`, hera's; `fleet.REMOTE = "dev-remote"` and `fleet.REMOTE_LISTED: tuple[Listed, ...]`; `fleet.QUIET = "dev-quiet-steward"`; `fleet.DIRECTOR = "director"`; `fleet.OPS = "dev-ops"`.
  - `fleet.json` in C4.6's form: `sessions` (the pane fixtures' rows as today, then the listed ones', each with the keys agent-deck lists and the catalog keeps, a key left out when the fixture has no value for it, and no `tmux_session`, `transcript_path` or `claude_session_id`); `remotes`: `[{"name": "dev-remote", "reachable": true, "sessions": [<row>]}]`, whose rows carry neither `background_work` nor `conductor_name`; `outputs`: `{<id>: {"content", "timestamp"}}` for every session, a remote's included: `content` a pane fixture's `response`, a listed session's `response`, or with none `f"{title}: nothing new since the fleet was written."`, and `timestamp` the fleet's writing, as its rows' `last_activity_at` gives it (`…Z`); `conductors`: the director's, `dev-steward`'s, `dev-quiet-steward`'s and `dev-ops`'s, in that order, each as `_conductor` gives a steward's today, with its own session's id and title; `conductors_enabled`: `true`.
  - `fleet.stalls(cfg: Config) -> list[dict]`: `[{"where": "local/dev-stalled", "session": <its row>, "text": "", "question": "", "kind": "stall"}]` while that row is listed `running` and not archived, else `[]`; `questions` ends with them, and `_scan` names every unarchived hera session, listed-only ones too, in `sessions`.
  - `fleet.seed_state(cfg: Config, now: float) -> None`: merged into the fleet's `state.json`, every other key kept: `session_limit_continue_jobs`, one entry keyed `local/dev-limited|<its time to the minute>` with `where` `local/dev-limited`, `title`, `remote` `null` and `scheduled_for` two hours after `now`, ISO 8601 with its offset; and `progress_watch["local/dev-stalled"] = {"last_change_epoch": now - 2400}`. `up` calls it whenever it wrote the fleet.
  - `fleet.session_id(cfg, title)` and the lookups by title take any session of hera's or the remote's.
  - `fixture_steward`: dev-1's decision takes the number after DECISIONS.md's highest, not always 1; its replies name that number, and dev-1 is decided once a line of DECISIONS.md names it as its question.
  - `helpers.dev_state(tmp_path: Path) -> Config`: a development configuration over `tmp_path` (`lan` and `wg` `127.0.0.1`) with `fleet.write_fleet` done: no tmux, no approval, no store.

This task writes the fleet; what agent-deck's stand-in answers for the remote, for a session with no pane and with a `timestamp` is Task 12b's. Between the two the stand-in lists every hera session, names four conductors, answers `remote list --json` with `[]` as it does today, and has no answer for a pane or a send of a listed-only session.

**The fixtures** (ids `de0e00NN-1794100000`; group `dev-fleet` and tool `claude` unless said):

| Title | NN | Listed as | Reads (C3.8) |
|---|---|---|---|
| `dev-positron` (a pane, program `prose`) | 05 | `waiting`, `idle-at-empty-prompt`, group `Positron` | Idle `at_prompt`, `positron` true |
| `dev-idle` | 10 | `waiting`, `idle-at-empty-prompt` | Idle `at_prompt`; the row `dev-fleet set` is tried on |
| `dev-running` | 11 | `running`, `running` | Working `turn_running` |
| `dev-workflow` | 12 | `running`, `background-work`, detail `workflow ledger-check 3/5 · 6m12s`, background `{"kind": "workflow", "task": "ledger-check", "step": 3, "steps": 5, "elapsed": "6m12s", "source": "pane"}` | Working `background_workflow`; doing `workflow: ledger-check · 3/5 · 6m12s` |
| `dev-doorbell` | 13 | `waiting`, `background-work`, detail `bash agent-mail watch dev-doorbell --doorbell --parent 4242`, background `{"kind": "bash", "task": <that detail>, "source": "transcript"}` | Idle `at_prompt_shell`; doing `background shell` |
| `dev-limited` | 14 | `waiting`, `usage-limit` | Limited `usage_limit`, with the seeded reset time |
| `dev-auth` | 15 | `error`, `auth-401` | Error `auth_failed` |
| `dev-exited` | 16 | `error`, `process-exited`, `exit_code` 137 | Error `process exited with code 137` |
| `dev-stopped` | 17 | `stopped` | Stopped `stopped` |
| `dev-queued` | 18 | `queued` | Stopped `queued` |
| `dev-archived` | 19 | `waiting`, `archived` true | hidden, counted |
| `dev-hooklag` | 1a | `running`, `hook-lag` | Working `turn_running` |
| `dev-stalled` | 1b | `running`, `running`; a stall page and a progress entry | Stale `no_progress` once the pass is registered |
| `conductor-dev-director` | 1c | tool `codex`, group `conductor`, `conductor_name` `director`, `waiting`, `idle-at-empty-prompt` | Idle; `role` `director` |
| `conductor-dev-ops` | 1d | group `conductor`, `conductor_name` `dev-ops`, `waiting`, `idle-at-empty-prompt` | Idle; `role` `conductor`, no Conductor |
| `conductor-dev-quiet-steward` | 1e | group `conductor`, `conductor_name` `dev-quiet-steward`, `waiting`, `idle-at-empty-prompt` | Paused (ruling 22) |
| `dev-remote-workflow`, on `dev-remote` | 20 | `running`, `background-work`, detail `workflow ledger-check 3/5 · 6m12s` | Working `background_workflow`; doing the detail as it stands |
| `dev-remote-shell`, on `dev-remote` | 21 | `waiting`, `background-work`, detail `1 shell` | Idle `at_prompt_shell`; doing `background shell` |

No fixture of the table gives a `response` of its own: each listed session's output is the default line.

`dev-steward`'s files gain `DIGEST.md` (a heading and three lines of Markdown) and two DECISIONS.md lines, stamped two hours and one hour before the fleet's writing: `D-1 <stamp> - - adopt the fixture fleet's lock file | by: dev-worker, asserted | post: - | mail: -` and `D-2 <stamp> - - keep the pins weekly | by: steward default | post: - | mail: -`. `dev-quiet-steward`'s directory holds: `CLAUDE.md` with `Text version: 1`; `TOPIC.md` headed `# +dev-quiet`, with a Purpose and a Members table of one row; `STATUS` stamped three hours before the writing, `tick=15 open=0 active=0 waiting-john=0`, `last-post` the same stamp, `doorbell=missing`; `steward-state.json` `{"next_q": 1, "text_version": 1, "paused": "<the stamp of an hour before>"}`; a `LEDGER.md` with the three tables and no rows; an empty `DECISIONS.md`.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_devfleet.py (none of these needs tmux)
WORDS = {  # title: (status, reason code, doing), by its row alone
    "dev-menu": ("needs_you", "menu_open", None), "dev-permission": ("needs_you", "menu_open", None),
    "dev-prose": ("idle", "at_prompt", None), "conductor-dev-steward": ("idle", "at_prompt", None),
    "dev-positron": ("idle", "at_prompt", None), "dev-idle": ("idle", "at_prompt", None),
    "dev-running": ("working", "turn_running", None),
    "dev-workflow": ("working", "background_workflow", "workflow: ledger-check · 3/5 · 6m12s"),
    "dev-doorbell": ("idle", "at_prompt_shell", "background shell"),
    "dev-limited": ("limited", "usage_limit", None), "dev-auth": ("error", "auth_failed", None),
    "dev-exited": ("error", "process_exited", None), "dev-stopped": ("stopped", "stopped", None),
    "dev-queued": ("stopped", "queued", None), "dev-hooklag": ("working", "turn_running", None),
    "dev-stalled": ("working", "turn_running", None),                 # Stale once its page is an item (Task 14)
    "conductor-dev-director": ("idle", "at_prompt", None), "conductor-dev-ops": ("idle", "at_prompt", None),
    "conductor-dev-quiet-steward": ("idle", "at_prompt", None),       # Paused by its files (below)
    "dev-remote-workflow": ("working", "background_workflow", "workflow ledger-check 3/5 · 6m12s"),
    "dev-remote-shell": ("idle", "at_prompt_shell", "background shell")}

def fleet_doc(cfg):
    return json.loads((cfg.state_dir / "fleet" / "fleet.json").read_text())

def test_every_fixture_is_written_as_a_row_the_catalog_parses_and_reads_its_word(tmp_path):
    cfg = dev_state(tmp_path); doc = fleet_doc(cfg); (remote,) = doc["remotes"]
    hera = [parse_session(row, "hera", None) for row in doc["sessions"]]
    there = [parse_session(row, "dev-remote", "dev-remote") for row in remote["sessions"]]
    every = {s.title: s for s in (*hera, *there)}
    assert (remote["name"], remote["reachable"], doc["conductors_enabled"]) == ("dev-remote", True, True)
    assert [c["name"] for c in doc["conductors"]] == ["director", "dev-steward", "dev-quiet-steward", "dev-ops"]
    assert [s.title for s in hera[:5]] == [f.title for f in fleet.FLEET] and len(hera) == 20 and len(there) == 2
    assert {t: (*word_of(s, Around(), "UTC")[:2], doing_line(s)) for t, s in every.items() if not s.archived} == WORDS
    assert [t for t, s in every.items() if s.archived] == ["dev-archived"]
    assert word_of(every["dev-exited"], Around(), "UTC")[2] == "process exited with code 137"
    assert is_positron(every["dev-positron"], "hera", ()) and every["conductor-dev-director"].tool == "codex"
    assert all(s.background is None and s.conductor_name is None for s in there)
    assert every["dev-doorbell"].background == Background("bash", None, None, None, None, None, "transcript")
    paneless = [*doc["sessions"][5:], *remote["sessions"]]             # a listed session has no pane and no transcript
    assert not any({"tmux_session", "transcript_path", "claude_session_id"} & set(row) for row in paneless)
    assert set(doc["outputs"]) == {s.id for s in every.values()}
    assert all(set(out) == {"content", "timestamp"} and parse_time(out["timestamp"]) is not None
               for out in doc["outputs"].values())
    assert doc["outputs"][every["dev-positron"].id]["content"] == panes.POSITRON
    assert doc["outputs"][every["dev-idle"].id]["content"] == "dev-idle: nothing new since the fleet was written."
    assert fleet.session_id(cfg, "dev-remote-shell") == "de0e0021-1794100000"

def test_the_two_stewards_files_read_as_one_live_and_one_stale_and_paused(tmp_path):
    cfg = dev_state(tmp_path); files = StewardReader(stewards_dir(cfg)).scan(); now = time.time()
    live, quiet = files["dev-steward"], files["dev-quiet-steward"]
    assert [(d.n, d.who_kind) for d in live.decisions] == [(1, "worker"), (2, "default")]
    assert read_digest(live.dir).text.startswith("# ") and live.members == (Member("dev-worker", "hera", "claude"),)
    assert live.purpose.startswith("Keep the fixture fleet's pins agreed") and not stale(live.status, now)
    assert (quiet.channel, quiet.status.doorbell, len(quiet.members)) == ("dev-quiet", "missing", 1) and quiet.ledger is not None
    assert stale(quiet.status, now) and quiet.state.paused_since is not None and live.state.paused_since is None

def test_the_fleet_seeds_its_limit_job_and_progress_watch_and_keeps_the_rest(tmp_path):
    cfg = dev_state(tmp_path); state = data_dir(cfg) / "state.json"
    state.write_text('{"last_full_monitor_pass": {"kept": 1}, "other": 2}')
    fleet.seed_state(cfg, 1794090000.0); raw = json.loads(state.read_text())
    assert (raw["other"], raw["last_full_monitor_pass"]) == (2, {"kept": 1})
    view = parse_view({k: v for k, v in raw.items() if k != "last_full_monitor_pass"}, 0, cfg.tz)
    assert view.limit_jobs == {"local/dev-limited": (1794097200.0,)} and view.progress == {"local/dev-stalled": 1794087600.0}

def test_the_stall_is_asked_of_the_scanners_stand_in_while_its_session_runs(tmp_path):
    cfg = dev_state(tmp_path); (stall,) = fleet.stalls(cfg)
    assert (stall["where"], stall["kind"], stall["session"]["id"]) == ("local/dev-stalled", "stall", "de0e001b-1794100000")
    assert (stall["text"], stall["question"]) == ("", "")
    # with fleet.json's row of dev-stalled written "status": "waiting", and again with "archived": true: fleet.stalls(cfg) == []

def test_the_fixture_stewards_decision_takes_the_next_number(tmp_path): ...
    # over fleet._steward_files' files: "dev-1 A" answers "applied dev-1 A at <HH:MM>Z" and DECISIONS.md's last line begins
    # "D-3 "; again: "closed dev-1 D-3, nothing applied"; "digest": "Digest: one item, dev-pin, is settled by D-3."
    # over an empty DECISIONS.md the number is D-1, as before; and before any answer, with the two seeded lines there,
    # "digest" still answers "Digest: one item, dev-pin, waits on dev-1."
```

Amend, each for what this task changes; the line numbers are a0333d2's.

In `tests/test_devfleet.py`:

- **Five panes.** `:82` unpacks five ids, `MENU_ID, PROSE_ID, STEWARD_ID, PERMISSION_ID, POSITRON_ID`. Every `sessions` count of the running fleet reads 5 (`:46`, `:525`, `:532`, `:633`, `:1261`, `:1268`, `:1274`, `:1278`, `:1285`, `:1302`, `:1308`, `:1324`, `:1475`), and a pinned list of the running titles ends with `dev-positron` (`:525-526`, `:1267`). `:966-967`'s drawn list ends with `panes.POSITRON.split("\n")[-1]`.
- **Twenty rows on hera.** `:24`'s listed titles are `sorted([*(f.title for f in fleet.FLEET), *(s.title for s in fleet.LISTED)])`, twenty of them (`:25`'s `remote list` stands until Task 12b). `test_the_fleet_s_rows_are_hera_s_sessions_to_the_catalog_and_none_is_positron_s` (`:459-467`) is renamed for what it now says and reads: the first five rows are the panes', their titles `:463-464`'s four and `dev-positron`; `dev-positron` alone of all the rows is Positron's; the five's `conductor_name` are `[None, None, "dev-steward", None, None]`; each of the five has its transcript file, and no later row's session has a `transcript_path`.
- **Four conductors, two seeded decisions, the outputs' form.** `:364`'s names are `["director", "dev-steward", "dev-quiet-steward", "dev-ops"]`, and `dev-steward`'s triple is still `("dev-steward", STEWARD_ID, True)`. `:450` reads `[d.n for d in steward.decisions] == [1, 2]`. `:453` reads `["outputs"][STEWARD_ID]["content"]`.
- **The seeded state.** Where a test reads `state.json` as `{}` after an `up` that wrote the fleet (`:534`, `:1323`, `:1476`), it holds the two seeded keys and no pass: `set(json.loads(...)) == {"session_limit_continue_jobs", "progress_watch"}`.
- **The stall.** Every pinned `fleet.questions(cfg)` ends with the stall of `local/dev-stalled`: `:1271` ends with `"local/dev-stalled"`; `:1434-1437` gains `("local/dev-stalled", listed(tmp_path, "dev-stalled"), "", "stall")`; `:1442` is `["local/dev-permission", "local/dev-stalled"]`; `:1445-1447` gains `("local/dev-stalled", "")`. Every pinned `fleet.scan(cfg)` gains a last `None` (`:1324`, `:1463`, `:1464`). `:590-595`'s `registered.jsonl` stands, a stall being offered to no `register`; `:599-603`'s pages gain a fourth, `("local/dev-stalled", "stall", "No meaningful pane progress for the policy threshold.", None, "de0e001b-1794100000")`; and `:605-607`'s `session_ids` are `{f"local/{row['title']}": row["id"] for row in <fleet.json's sessions> if not row.get("archived")}`, nineteen. In `:1336-1348`, where all three askers have answered, `wheres` is those nineteen `local/<title>`, `fleet.questions(cfg)` is the stall alone, `fleet.scan(cfg) == [None]`, the pass's pages are that one stall page, and `session_ids` and `_noted_clean` name the nineteen. `:766-767`: the open item whose `native.location` is `local/dev-stalled`, a `page:` id, is taken out with the three known ids before `permission` is unpacked, and stands in the sorted list.

In `tests/test_talkback.py`: `:18` unpacks five (`MENU_ID, PROSE_ID, STEWARD_ID, _, _`); `:19`'s decision begins `D-3`; `:88` and `:92` compare DECISIONS.md's last line with it; `:91` reads `closed dev-1 D-3, nothing applied`; `:93-95` read the reader's last decision, `steward.decisions[-1]`; `:181` reads that last decision alone, `(3, "dev-1", "B", "follow unstable")`; `:198` reads `is settled by D-3.`. In `tests/test_e2e_dialog.py:378-379`, the assertion reads the file's last line: it begins `D-3 ` and holds ` dev-1 `.

A pin of the four-pane fleet that the pass step still finds, of one of these kinds (a count of four, a list of four titles or ids, a `questions` or `scan` list without the stall, a `state.json` read as empty), is amended in this task in the same way.

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_devfleet.py tests/test_talkback.py -q -m 'not hera'`
Expected: FAIL (`ImportError` for `dev_state`; then `KeyError: 'remotes'`).

- [ ] **Step 3: Implement**

`write_fleet` writes the two stewards' directories and, for each listed session, nothing but its row and its output: no transcript and no live state. `up` starts a pane for each of FLEET's five and for no listed session, and calls `seed_state` after it has written the fleet and made `state.json`. `_running`, `status` and `_written` go on counting FLEET alone; `_written` also wants `fleet.json` to hold `remotes`, so that a fleet left up by a build before this one is refused as today, naming `dev-fleet down`. `panes._last_response` and `fake_cli._output` read `outputs[<id>]["content"]`, the one change to `fake_cli` here. `fixture_steward` finds dev-1 decided by a line of DECISIONS.md whose question is `dev-1`, in place of any `D-1` line, and numbers its own after the highest `D-<n>` the file holds.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_devfleet.py tests/test_talkback.py -q -m 'not hera' && env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_devfleet.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS (the `hera` run skips where hera has no approved copy, as it does today).

- [ ] **Step 5: Commit**

Subject: `devfleet: a Positron pane, listed fixtures for every status word, a remote, a quiet steward, the stall and the seeded state`. Paths: `gateway/agent_inbox/devfleet/fleet.py gateway/agent_inbox/devfleet/panes.py gateway/agent_inbox/devfleet/fake_cli.py gateway/agent_inbox/devfleet/fixture_steward.py gateway/tests/helpers.py gateway/tests/test_devfleet.py gateway/tests/test_talkback.py gateway/tests/test_e2e_dialog.py`.

---

### Task 12b: agent-deck's stand-in answers for the whole fleet: the remote, the timestamps and the sessions with no pane

**Files:**
- Modify: `gateway/agent_inbox/devfleet/fake_cli.py:1-33` (docstring), `:148-165` (`_output`), `:168-186` (`_send`), `:206-221` (`_answer`); `gateway/agent_inbox/devfleet/talkback.py:20` and `:66-72` (`response_at`)
- Modify: `gateway/tests/helpers.py` (`stand_in_runner`)
- Test: `gateway/tests/test_devfleet.py` (new tests; `:25` and `:566-567` amended), `gateway/tests/test_talkback.py:121-122`, `:165`

**Interfaces:**
- Consumes: Task 12a's `fleet.json` (`remotes` with `reachable`, each output's `timestamp`, `conductors_enabled`, the rows with no `tmux_session`), `helpers.dev_state` and `tests/test_devfleet.py`'s `WORDS`; `Catalog.by_host` (Task 2); `word_of`, `doing_line`, `parse_time`.
- Produces:
  - agent-deck's stand-in, beside its calls of today (C4.6):
    - `remote list --json`: `[{"name": <each remote's>}]`;
    - `remote sessions <name> --json --with-errors`: `{"sessions": [<its rows>], "errors": []}`, or while the remote is not `reachable`, `{"sessions": null, "errors": [{"remote": <name>, "error": "<name> unreachable (development fleet)"}]}`, exit 0 either way; exit 2 for a remote the fleet lacks, as today;
    - `remote <name> session output --json [--if-version <v>] <id>` and `remote <name> session output --pane --json <id>`, the session looked up among that remote's rows: exit 1 while the remote is not `reachable`, exit 2 for a remote the fleet lacks, and exit 2 for any other call through `remote <name>`, a send among them;
    - `timestamp` beside `content` and `content_version` in `session output --json`: the live response's `response_at`, else the output's own;
    - `conductor status --json` with `enabled` from `conductors_enabled`;
    - for a session with no pane (its row has no `tmux_session`): `session output --pane --json` answered with its last response as the pane's text, `role` `pane`, and `session send` refused with exit 2 before anything is read or typed.
    - Anything else is still exit 2.
  - `talkback.LIVE_KEYS` gains `response_at`; `write_live` stamps it, as a transcript's record time (`talkback._timestamp` of the wall clock), whenever it is given a `response`, and a caller gives it none.
  - `helpers.stand_in_runner(cfg: Config) -> Callable[..., Awaitable[RunResult]]`: `run_json`'s shape, answered by `fake_cli.main(argv[1:])` in this process with `AGENT_INBOX_STATE` the state directory and its stdout captured.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_devfleet.py (neither needs tmux)
def test_the_catalog_reads_the_whole_fleet_through_the_stand_in(tmp_path):
    cfg = dev_state(tmp_path); catalog = Catalog(cfg, FakeClock(1794090000.0), run=stand_in_runner(cfg))
    run(catalog.refresh_local()); run(catalog.refresh_remotes()); run(catalog.refresh_conductors())
    hosts = dict(catalog.by_host()); every = {s.title: s for rows in hosts.values() for s in rows}
    assert list(hosts) == ["hera", "dev-remote"] and catalog.conductors_enabled()
    assert catalog.conductors() == ["director", "dev-steward", "dev-quiet-steward", "dev-ops"]
    assert {t: (*word_of(s, Around(), "UTC")[:2], doing_line(s)) for t, s in every.items() if not s.archived} == WORDS
    assert [s.title for s in hosts["dev-remote"]] == ["dev-remote-workflow", "dev-remote-shell"]
    assert all(s.remote == "dev-remote" for s in hosts["dev-remote"]) and catalog.hosts()["dev-remote"].reachable

def test_the_stand_in_answers_the_remote_the_timestamps_and_the_conductors(tmp_path):
    cfg = dev_state(tmp_path); deck = stand_in_runner(cfg); ask = lambda *argv: run(deck(["agent-deck", *argv], timeout=5))
    assert ask("remote", "list", "--json").data == [{"name": "dev-remote"}]
    listed = ask("remote", "sessions", "dev-remote", "--json", "--with-errors").data
    assert [row["title"] for row in listed["sessions"]] == ["dev-remote-workflow", "dev-remote-shell"] and listed["errors"] == []
    out = ask("remote", "dev-remote", "session", "output", "--json", "de0e0020-1794100000").data
    assert out["content"] and parse_time(out["timestamp"]) is not None and out["content_version"]
    assert ask("remote", "dev-remote", "session", "output", "--json", "--if-version", out["content_version"],
               "de0e0020-1794100000").data == {"success": True, "unchanged": True, "content_version": out["content_version"]}
    assert ask("remote", "dev-remote", "session", "output", "--pane", "--json", "de0e0020-1794100000").data["role"] == "pane"
    assert parse_time(ask("session", "output", "--json", "de0e0010-1794100000").data["timestamp"]) is not None
    assert ask("session", "output", "--pane", "--json", "de0e0010-1794100000").data["content"]     # no pane: its last response
    menu = fleet.session_id(cfg, "dev-menu"); written = ask("session", "output", "--json", menu).data["timestamp"]
    talkback.write_live(cfg.state_dir, menu, response="said since")
    live = talkback.read_live(cfg.state_dir, menu)
    assert set(live) == {"response", "response_at"} and parse_ts(live["response_at"]) >= parse_time(written)
    assert ask("session", "output", "--json", menu).data["timestamp"] == live["response_at"]      # the live one over the output's
    status = ask("conductor", "status", "--json").data
    assert status["enabled"] is True and [c["name"] for c in status["conductors"]] == ["director", "dev-steward", "dev-quiet-steward", "dev-ops"]
    for refused in (("remote", "other", "session", "output", "--json", "de0e0020-1794100000"), ("health", "--json"),
                    ("remote", "other", "sessions", "--json", "--with-errors"), ("remote", "sessions", "other", "--json", "--with-errors"),
                    ("remote", "dev-remote", "session", "send", "--json", "de0e0020-1794100000"),
                    ("session", "send", "--json", "--no-tag", "--message-file", "-", "--", "de0e0010-1794100000")):
        assert ask(*refused).code == 2
    # with fleet.json's `conductors_enabled` written false: `conductor status` answers "enabled": false
    # with fleet.json's remote written "reachable": false:
    #   remote sessions answers {"sessions": None, "errors": [{"remote": "dev-remote", "error": "dev-remote unreachable (development fleet)"}]}, exit 0;
    #   both of its session output calls exit 1; and a Catalog over the stand-in then holds dev-remote unreachable, its two rows kept
```

Amend, each for what this task changes: in `tests/test_devfleet.py`, `:25`'s `remote list --json` answers `[{"name": "dev-remote"}]`, and `:374`'s `remote sessions andoria-08` stands, refused for a remote the fleet lacks; where a test compares a session's whole live state after a `response` was written (`tests/test_devfleet.py:566-567`, `tests/test_talkback.py:121-122` and `:165`), the state gains `response_at`: the test compares the state without that key and asserts `parse_ts(<state>["response_at"])` is a time.

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_devfleet.py tests/test_talkback.py -q -m 'not hera'`
Expected: FAIL (`ImportError` for `stand_in_runner`; then exit 2 where `remote sessions dev-remote` is asked).

- [ ] **Step 3: Implement**

`_answer` takes `remote list` and `remote sessions <name>` from `fleet["remotes"]`, and for `remote <name> session output …` answers `_output` over that remote's rows, whose sessions have no pane and no live state of their own beyond what `talkback` holds for their ids. `_output` reads the output's `timestamp` with its `content`; with `--pane`, a row with no `tmux_session` is answered from the last response, and tmux is not run. `_send` refuses a row with no `tmux_session` before it reads stdin. The stand-in's docstring lists its calls as C4.6 does.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_devfleet.py tests/test_talkback.py -q -m 'not hera' && env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_devfleet.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS (the `hera` run skips where hera has no approved copy, as it does today).

- [ ] **Step 5: Commit**

Subject: `devfleet: the stand-in's remote and timestamp calls, and its answers for a session with no pane`. Paths: `gateway/agent_inbox/devfleet/fake_cli.py gateway/agent_inbox/devfleet/talkback.py gateway/tests/helpers.py gateway/tests/test_devfleet.py gateway/tests/test_talkback.py`.

---

### Task 13: agent-mail's stand-in, `dev-fleet set`, and the dashboard's runbook

**Files:**
- Create: `gateway/devbin/agent-mail` (mode 0755), `gateway/agent_inbox/devfleet/fake_mail.py`
- Modify: `gateway/agent_inbox/devfleet/fleet.py` (`MAIL`, `write_fleet`'s `mail`, the three setters), `gateway/agent_inbox/devfleet/talkback.py` (`clear_live`), `gateway/agent_inbox/cli.py:849` (a command before `dev-fleet status`)
- Modify: `gateway/README.md:5-21` (the run table), `:246-288` (the development gateway's runbook)
- Test: create `gateway/tests/test_fake_mail.py`; `gateway/tests/test_devfleet.py`

**Interfaces:**
- Consumes: `agentmail.parse_channels`, `parse_doctor` (Task 6); `fleet.Listed`, `LISTED`, `REMOTE`, `helpers.dev_state` (Task 12a); `helpers.stand_in_runner` and the stand-in's listing of a set row (Task 12b); `fleet._development`, `fleet._write`; `cli._dev_fleet`.
- Produces:
  - `fleet.MAIL = {"channels": [{"name": "fleet", "purpose": "Fleet-wide notices; every host reads them", "posts_7d": 3, "last_post": "20261112T184803Z", "subscribers": []}, {"name": "dev-fleet", "purpose": "The fixture fleet's pins", "posts_7d": 12, "last_post": "20261112T184803Z", "subscribers": ["dev-worker", "dev-steward"]}, {"name": "dev-quiet", "purpose": "A topic nobody posts on", "posts_7d": 0, "last_post": None, "subscribers": []}], "paused": False}`: a channel's `last_post` is a steward's stamp, as agent-mail prints one, or `None`. `write_fleet` writes it as `fleet.json`'s `mail`, with the stamp of the writing in place of each of the constant's two stamps, and `None` left `None`.
  - `fake_mail.channels_text(mail: dict, host: str) -> str`: agent-mail's own text with no name (C3.7): `agent-mail: <n> channel(s)`, a line a channel, the `known sessions (approximate; member records are written by peers): none` line, and last `bound name none; host <host>; watch backend poll; mailbox on NFS: not checked`.
  - `fake_mail.doctor_text(mail: dict, where: Path) -> tuple[str, int]`: `("agent-mail doctor: 0 finding(s)\npaused: no\n", 0)`, or while `mail["paused"]`, `("agent-mail doctor: 1 finding(s)\nfinding: paused: <where> exists, so this host sends nothing and rings no doorbell\n", 1)`.
  - `fake_mail.main(argv: list[str]) -> int`: `["channels"]` and `["doctor"]` exactly, answered from `<state>/fleet/fleet.json`'s `mail`, `<state>` being `$AGENT_INBOX_STATE`: `channels` by `channels_text(mail, "hera")`, the host the fleet stands in for, and `doctor` by `doctor_text(mail, <state>/fleet/fleet.json)`, its text printed and its code returned; anything else, and a state with no `tmux` directory or no fleet, exit 2 with one line on stderr and nothing written. Standard library alone.
  - `devbin/agent-mail`: `devbin/agent-deck`'s own lines, running `agent_inbox.devfleet.fake_mail`: nothing without `TMUX_TMPDIR`, whose parent is the state directory unless `AGENT_INBOX_STATE` names it.
  - `talkback.clear_live(state: Path, session_id: str, keys: tuple[str, ...]) -> None`: those keys taken out of the session's live state, written whole; nothing when it has none.
  - `fleet.set_session(cfg: Config, title: str, changes: dict[str, str]) -> dict`: the row of that title, hera's or the remote's, changed and `fleet.json` written whole (`_write`: a temporary file and a rename); the row. Keys: `status` and `substate` (text; `none` for no substate), `detail` (`substate_detail`; an empty value removes it), `background` (`<kind>` or `<kind>:<task>`, written `{"kind", "task", "source": "pane"}`, the task left out with none; `none` removes `background_work`; refused for a remote's row), `archived` (`true` or `false`). It also clears the session's live `status` and `substate`, so that the row's own are the ones listed. A FleetError for no assignment at all, a key outside these, a value out of form and a title the fleet lacks.
  - `fleet.set_remote(cfg: Config, name: str, *, reachable: bool) -> None` and `fleet.set_mail(cfg: Config, *, paused: bool) -> None`, likewise whole.
  - `agent-inbox --env dev dev-fleet set <title> <key>=<value>…`, `dev-fleet set --remote <name> reachable=<bool>`, `dev-fleet set --mail paused=<bool>` (C4.6): exit 0 and one line of JSON, what was written; exit 1 with the reason on stderr for a FleetError, a production configuration's among them.

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_fake_mail.py
def test_the_stand_ins_text_is_read_as_agent_mails(tmp_path):
    text = fake_mail.channels_text(fleet.MAIL, "hera"); lines = text.splitlines()
    assert lines[0] == "agent-mail: 3 channel(s)" and lines[-2].startswith("known sessions (approximate")
    assert lines[-1] == "bound name none; host hera; watch backend poll; mailbox on NFS: not checked"
    channels, cut = parse_channels(text)
    assert cut is False and [(c.name, c.purpose, c.posts_7d, c.subscribers) for c in channels] == [
        ("fleet", "Fleet-wide notices; every host reads them", 3, ()),
        ("dev-fleet", "The fixture fleet's pins", 12, ("dev-worker", "dev-steward")), ("dev-quiet", "A topic nobody posts on", 0, ())]
    assert channels[0].last_post is not None and channels[2].last_post is None
    quiet, paused = (fake_mail.doctor_text({"paused": p}, tmp_path / "fleet.json") for p in (False, True))
    assert (parse_doctor(quiet[0]), quiet[1], parse_doctor(paused[0]), paused[1]) == (False, 0, True, 1)
    assert paused[0].splitlines()[1] == f"finding: paused: {tmp_path / 'fleet.json'} exists, so this host sends nothing and rings no doorbell"

@pytest.mark.parametrize("argv", [["pending", "nix"], ["signals"], ["probe"], ["channels", "nix"], ["doctor", "nix"],
                                  ["send"], [], ["channels", "--dir", "/x"], ["watch", "x", "--doorbell"]])
def test_the_stand_in_refuses_everything_else_and_writes_nothing(tmp_path, monkeypatch, capsys, argv):
    cfg = dev_state(tmp_path); monkeypatch.setenv("AGENT_INBOX_STATE", str(cfg.state_dir))
    before = sorted((p, p.stat().st_mtime_ns) for p in cfg.state_dir.rglob("*"))
    assert fake_mail.main(argv) == 2 and capsys.readouterr().out == ""
    assert sorted((p, p.stat().st_mtime_ns) for p in cfg.state_dir.rglob("*")) == before

def test_the_stand_in_answers_from_the_fleets_mail_and_the_mail_reader_reads_it(tmp_path, monkeypatch, capsys):
    cfg = dev_state(tmp_path); monkeypatch.setenv("AGENT_INBOX_STATE", str(cfg.state_dir))
    assert fake_mail.main(["channels"]) == 0 and len(parse_channels(capsys.readouterr().out)[0]) == 3
    assert fake_mail.main(["doctor"]) == 0 and parse_doctor(capsys.readouterr().out) is False
    fleet.set_mail(cfg, paused=True)
    assert fake_mail.main(["doctor"]) == 1 and parse_doctor(capsys.readouterr().out) is True
    monkeypatch.delenv("AGENT_INBOX_STATE"); assert fake_mail.main(["channels"]) == 2
    assert cfg.agent_mail == str(DEV_AGENT_MAIL) and os.access(DEV_AGENT_MAIL, os.X_OK)

# tests/test_devfleet.py
DEV = lambda tmp_path: ["--env", "dev", "--state-dir", str(tmp_path)]

def test_dev_fleet_set_rewrites_fleet_json_whole_in_its_three_forms(tmp_path, capsys):
    cfg = dev_state(tmp_path); cli = lambda *words: main([*DEV(tmp_path), "dev-fleet", "set", *words])
    doc = lambda: json.loads((cfg.state_dir / "fleet" / "fleet.json").read_text())
    row = lambda title: next(r for r in [*doc()["sessions"], *doc()["remotes"][0]["sessions"]] if r["title"] == title)
    assert cli("dev-idle", "status=running", "substate=background-work", "detail=agent Explore", "background=agent:Explore the archive") == 0
    assert {k: row("dev-idle").get(k) for k in ("status", "substate", "substate_detail", "background_work")} == {
        "status": "running", "substate": "background-work", "substate_detail": "agent Explore",
        "background_work": {"kind": "agent", "task": "Explore the archive", "source": "pane"}}
    assert cli("dev-idle", "background=none", "detail=", "substate=none", "archived=true") == 0
    assert not {"background_work", "substate_detail"} & set(row("dev-idle")) and row("dev-idle")["archived"] is True
    assert cli("dev-remote-shell", "status=running", "detail=workflow x 1/2") == 0 and row("dev-remote-shell")["status"] == "running"
    assert cli("--remote", "dev-remote", "reachable=false") == 0 and doc()["remotes"][0]["reachable"] is False
    assert cli("--mail", "paused=true") == 0 and doc()["mail"]["paused"] is True
    for bad in (["dev-idle"], ["dev-idle", "colour=red"], ["dev-idle", "archived=maybe"], ["no-such", "status=idle"],
                ["dev-remote-shell", "background=bash"], ["--remote", "other", "reachable=true"], ["--mail", "paused=1"],
                ["--remote", "dev-remote", "status=idle"], ["--mail"]):
        before = doc(); assert cli(*bad) == 1 and doc() == before
    # and against a production state directory, set up as test_dev_fleet_commands_refuse_production sets one: exit 1,
    # its refusal on stderr, nothing written

def test_a_set_row_is_the_one_listed_whatever_its_live_state_says(tmp_path):
    cfg = dev_state(tmp_path); menu = fleet.session_id(cfg, "dev-menu")
    talkback.write_live(cfg.state_dir, menu, status="waiting", substate="idle-at-empty-prompt", response="said")
    fleet.set_session(cfg, "dev-menu", {"status": "running", "substate": "running"})
    assert talkback.read_live(cfg.state_dir, menu).keys() == {"response", "response_at"}
    listed = run(stand_in_runner(cfg)(["agent-deck", "list", "--json"], timeout=5)).data
    assert [(r["status"], r["substate"]) for r in listed if r["title"] == "dev-menu"] == [("running", "running")]

def test_what_set_can_show_that_the_fleet_does_not_show_at_its_start(tmp_path):
    cfg = dev_state(tmp_path); deck = stand_in_runner(cfg)
    def reads(**changes):
        fleet.set_session(cfg, "dev-idle", {"status": "waiting", "substate": "none", "detail": "", "background": "none", **changes})
        rows = run(deck(["agent-deck", "list", "--json"], timeout=5)).data
        return word_of(parse_session(next(r for r in rows if r["title"] == "dev-idle"), "hera", None), Around(), "UTC")[1]
    assert [reads(substate="account-blocked"), reads(substate="model-unavailable"), reads(substate="unknown-exit"),
            reads(status="error"), reads(status="zzz"), reads(substate="model-limit"), reads(status="starting"),
            reads(substate="background-work", background="agent:Explore"), reads(substate="background-work", background="teammate"),
            reads(substate="background-work", background="monitor"), reads(substate="watching", background="watcher"),
            reads(substate="interactive-menu")] == [
        "account_blocked", "model_unavailable", "exited_unknown", "error", "status_unknown", "model_limit", "starting",
        "background_agent", "background_work", "at_prompt_monitor", "at_prompt_watcher", "menu_open"]
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_fake_mail.py tests/test_devfleet.py -q -m 'not hera'`
Expected: FAIL (`ModuleNotFoundError: No module named 'agent_inbox.devfleet.fake_mail'`; `invalid choice: 'set'`).

- [ ] **Step 3: Implement, then write the runbook**

`dev-fleet set` takes `words` (`nargs="*"`), `--remote NAME` and `--mail`: with neither flag the first word is the title and the rest are its changes. `gateway/README.md`'s development section changes as follows.

1. Step 1 names the five panes and says what else the fleet lists: the sessions of Task 12a's table, `dev-remote` with its two, the director, `dev-ops`, the two stewards, and three topics; that a listed session has no pane, so its Pane shows its last response, a message to it is refused, and `dev-positron`, `dev-prose` and the steward are the ones to chat with; and that the stand-in for agent-mail is `gateway/devbin/agent-mail`.
2. A new step after the dialog paths, "The dashboard", one line a row: what each fixture reads at the start (Task 12a's table); that `dev-stalled` reads Stale, and `dev-menu`, `dev-prose`, `dev-permission` and the steward Needs you, once `dev-fleet run` has made its first pass; and what `dev-fleet set` shows, each as a command and the word it gives: `dev-fleet set dev-idle status=running substate=running` (Working, within about 15 s, the next listing and then the next tick, and with no pull); the twelve of the last test above; `dev-fleet set dev-idle archived=true` (the row leaves, the host's `1 archived` becomes 2); `dev-fleet set --remote dev-remote reachable=false` (its sessions Unreachable within a minute, the header's line); `dev-fleet set --mail paused=true` (`mail paused on hera` within 5 minutes). That `dev-idle` shows `menu open, not yet in the inbox` for three minutes and then its missed-menu item's `1 waiting on you`.
3. Three things for John, beside the two that stand there. **Paused is the fixture's alone**: `dev-quiet-steward` reads Paused because its `steward-state.json` holds `paused` (S4); no production steward writes it until agent-mail's own change lands on John's word, and until then a paused steward reads Idle or Stale (rulings 8 and 22). To see `no STATUS since …Z` instead, take `paused` out of `~/.local/share/agent-inbox-dev/fleet/conductor/dev-quiet-steward/steward-state.json` by hand. **No Pause or Resume** on the dashboard: John types `pause` or `resume` in the steward's chat, behind the control's confirmation (ruling 7; a decision he may reverse). **`agent_mail` in production** names the agent-mail command the LaunchAgent can find.
4. "Set up and test": the table's dialog row becomes `AGENT_INBOX_DIALOG_COMMIT=<id> env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_e2e_dialog.py tests/test_e2e_fleet.py`, and the sentence under it says the dashboard's end-to-end test (Task 14) needs no more than R1 and R2's commit.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_fake_mail.py tests/test_devfleet.py -q -m 'not hera' && env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_devfleet.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `devfleet: agent-mail's stand-in for channels and doctor, dev-fleet set, and the dashboard's runbook`. Paths: `gateway/devbin/agent-mail gateway/agent_inbox/devfleet/fake_mail.py gateway/agent_inbox/devfleet/fleet.py gateway/agent_inbox/devfleet/talkback.py gateway/agent_inbox/cli.py gateway/README.md gateway/tests/test_fake_mail.py gateway/tests/test_devfleet.py`.

---

### Task 14: The whole snapshot and each detail, end to end on the fixture fleet

**Files:**
- Create: `gateway/tests/test_e2e_fleet.py`

**Interfaces:**
- Consumes: everything above. From `tests/helpers.py`: `dialog_config`, `enrol`, `client_for`, `signed`, `run`, `nothing_posted`; from `tests/test_e2e.py`: `begun`; from `tests/test_sync.py`: `frames`. `fleet.up` (inside `dialog_config`), `fleet.scan`, `fleet.set_session`, `fleet.set_remote`, `fleet.set_mail`, `fleet.down`.
- Produces: nothing a later task consumes.

Both tests are marked `hera`. Each calls `dialog_config(tmp_path)`, which skips while `AGENT_INBOX_DIALOG_COMMIT` is unset and else brings the fleet up over the stand-ins (`devbin/agent-deck`, `devbin/agent-mail`), with the real `run_json` and `run_text` and the wall clock; then `fleet.scan(cfg)`, `ctx = build_context(cfg)`, `begun(ctx)`, `ctx.catalog.refresh_remotes()`, the mail's two reads, and one more `ctx.engine.tick()`, which registers the pass's pages and feeds the collector. Requests are signed with `created=int(time.time())`. `fleet.down(cfg)` and `ctx.db.close()` run in the `finally`.

- [ ] **Step 1: Write the tests**

```python
pytestmark = pytest.mark.hera

READS = {  # title: (status, reason code, role), once one pass is registered
    "dev-menu": ("needs_you", "waiting_on_you", None), "dev-permission": ("needs_you", "waiting_on_you", None),
    "dev-prose": ("needs_you", "waiting_on_you", None), "conductor-dev-steward": ("needs_you", "waiting_on_you", "steward"),
    "dev-positron": ("idle", "at_prompt", None), "dev-idle": ("idle", "at_prompt", None),
    "dev-running": ("working", "turn_running", None), "dev-workflow": ("working", "background_workflow", None),
    "dev-doorbell": ("idle", "at_prompt_shell", None), "dev-limited": ("limited", "usage_limit", None),
    "dev-auth": ("error", "auth_failed", None), "dev-exited": ("error", "process_exited", None),
    "dev-stopped": ("stopped", "stopped", None), "dev-queued": ("stopped", "queued", None),
    "dev-hooklag": ("working", "turn_running", None), "dev-stalled": ("stale", "no_progress", None),
    "conductor-dev-director": ("idle", "at_prompt", "director"), "conductor-dev-ops": ("idle", "at_prompt", "conductor"),
    "conductor-dev-quiet-steward": ("paused", "paused", "steward"),
    "dev-remote-workflow": ("working", "background_workflow", None), "dev-remote-shell": ("idle", "at_prompt_shell", None)}

def test_the_whole_snapshot_and_each_detail(tmp_path):
    ...  # the set-up above; then, through the signed API:
    body = ...  # GET /v1/fleet
    rows = {row["title"]: row for row in body["sessions"]}
    assert list(body) == ["fleet_rev", "at", "sources", "hosts", "sessions", "conductors", "topics"]
    assert {t: (r["status"], r["reason"]["code"], r["role"]) for t, r in rows.items()} == READS
    assert [(h["host"], h["reachable"], h["listed"], h["archived"], h["mail_paused"]) for h in body["hosts"]] == [
        ("hera", True, 19, 1, False), ("dev-remote", True, 2, 0, None)]
    assert all(source["as_of"] is not None for source in body["sources"].values())
    assert rows["dev-positron"]["positron"] is True and rows["dev-exited"]["reason"]["text"] == "process exited with code 137"
    assert re.fullmatch(r"usage limit, resets [0-2][0-9]:[0-5][0-9]", rows["dev-limited"]["reason"]["text"])
    assert re.fullmatch(r"no pane progress since [0-2][0-9]:[0-5][0-9]", rows["dev-stalled"]["reason"]["text"])
    assert re.fullmatch(r"paused since [0-2][0-9]:[0-5][0-9]Z", rows["conductor-dev-quiet-steward"]["reason"]["text"])
    assert rows["dev-stalled"]["open_items"][0].startswith("page:") and rows["dev-menu"]["open_items"][0].startswith("qna:")
    assert rows["conductor-dev-steward"]["open_items"] == ["stq:dev-steward:dev-1"]
    assert not any(key in json.dumps(body) for key in ('"said"', '"doing"', '"last_response"'))
    assert [c["name"] for c in body["conductors"]] == ["director", "dev-steward", "dev-quiet-steward"]
    quiet = body["conductors"][2]["steward"]
    assert (quiet["stale"], quiet["status"]["doorbell"], quiet["open_questions"]) == (True, "missing", []) and quiet["paused_since"]
    assert body["conductors"][1]["steward"]["open_questions"] == ["stq:dev-steward:dev-1"]
    assert [(t["channel"], t["posts_7d"], t["steward"]) for t in body["topics"]] == [
        ("fleet", 3, None), ("dev-fleet", 12, "dev-steward"), ("dev-quiet", 0, "dev-quiet-steward")]
    assert {k: ctx.health()["sources"][k] for k in FLEET_SOURCES} == {"channels": "ok", "mail_doctor": "ok", "session_output": "ok"}

    ids = [rows[t]["id"] for t in ("dev-workflow", "dev-doorbell", "dev-remote-workflow", "dev-positron")]
    seen = ...  # GET /v1/sessions?ids=<those four>,<dev-archived's id>
    assert [s["id"] for s in seen["sessions"]] == ids and all(s["said"] and s["said_at"] and s["as_of"] for s in seen["sessions"])
    assert [s["doing"] for s in seen["sessions"]] == ["workflow: ledger-check · 3/5 · 6m12s", "background shell",
                                                      "workflow ledger-check 3/5 · 6m12s", None]
    prose = ...  # GET /v1/sessions/<dev-prose's id>
    assert (prose["session"]["title"], prose["session"]["status"], prose["doing"]) == ("dev-prose", "needs_you", None)
    assert prose["last_response"] == {"text": panes.PROSE, "format": "markdown", "at": prose["said_at"], "truncated": False}
    positron = ...  # GET /v1/sessions/<dev-positron's id>
    assert positron["session"]["positron"] is True and positron["last_response"]["text"] == panes.POSITRON
    assert ...  # GET /v1/sessions/<dev-archived's id>: (404, "session_not_listed")
    steward = ...  # GET /v1/stewards/dev-steward
    assert steward["members"] == [{"name": "dev-worker", "host": "hera", "harness": "claude"}] and steward["digest"] is None
    assert [(x["decision"], x["by"]) for x in steward["decisions"]] == [("D-2", "default"), ("D-1", "worker")]
    assert (...)["digest"]["text"].startswith("# ")  # GET /v1/stewards/dev-steward?digest=1
    assert ...  # GET /v1/stewards/dev-quiet-steward: 200; GET /v1/stewards/dev-ops: (404, "not_a_steward")
    nothing_posted(cfg)

def test_what_dev_fleet_set_changes_reaches_the_snapshot_and_the_stream(tmp_path):
    ...  # the set-up above, the fleet read once (its revision `first`), and GET /v1/stream open at the store's head
    fleet.set_session(cfg, "dev-idle", {"status": "running", "substate": "running"})
    ...  # await ctx.catalog.refresh_local(); await ctx.engine.tick()
    frame = ...  # the stream's next frame that is no comment and not `counts` or `health`
    assert frame[0] == "event: fleet" and json.loads(frame[1][6:])["fleet_rev"] > first
    assert ...  # GET /v1/fleet: dev-idle reads ("working", "turn_running")
    fleet.set_remote(cfg, "dev-remote", reachable=False)
    ...  # await ctx.catalog.refresh_remotes(); the fleet read again
    assert ...  # its host: reachable False; both its sessions "unreachable", their text beginning "dev-remote unreachable since "
    assert ...  # GET /v1/sessions?ids=<dev-remote-workflow's id>: 200, served with no new read (ctx.fleet.said.in_flight() == 0)
    fleet.set_mail(cfg, paused=True)
    ...  # await ctx.fleet.mail.refresh_doctor(); the fleet read again
    assert ...  # hosts[0]["mail_paused"] is True
    fleet.set_session(cfg, "dev-idle", {"status": "waiting", "substate": "interactive-menu"})
    ...  # await ctx.catalog.refresh_local(); the fleet read again
    assert ...  # dev-idle reads ("needs_you", "menu_open"), its text "menu open, not yet in the inbox"
```

- [ ] **Step 2: Run them**

Run: `env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_e2e_fleet.py -q`
Expected: with no `AGENT_INBOX_DIALOG_COMMIT`, both SKIPPED. Then `AGENT_INBOX_DIALOG_COMMIT=38a1822cd22d4762d20dd04d98e71a5d5d1d2a85 env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_e2e_fleet.py tests/test_e2e_dialog.py -q`: both PASS, and the dialog's tests as they did before this plan (those marked `needs_r6r8` skip on this commit).

- [ ] **Step 3: Fix what they find**

Fix in the task that owns the code, with that task's test and its own commit, and run again.

- [ ] **Step 4: Run the whole suite**

Run: `.venv/bin/python -m pytest -W error -q -m 'not hera' && env -u TMUX .venv/bin/python -m pytest -W error -q -m hera`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: the dashboard end to end on the fixture fleet, its snapshot, its reads and its frame`. Paths: `gateway/tests/test_e2e_fleet.py`.

---

### Task 15: The dashboard served from the development gateway to the app in the Simulator (the coordinator's)

Kept for the coordinator's session. It runs once Tasks 1 to 14 are reviewed on `work/gateway-3` and the app's dashboard plan's Tasks 1 to 12 on `work/app-3`. It is the only task that runs anything under `~/.local/share/agent-inbox-dev`. Nothing under `~/.local/share/agent-inbox`, no `launchctl`, no live tmux server, no real agent-deck or agent-mail; the Mac app is not launched.

**Files:**
- Modify: `gateway/README.md` (a section `### Phase 2B's dashboard run` at the end of "The development gateway": a table `# | What the gateway showed | Result (date)`)

**Interfaces:**
- Consumes: everything above; the app plan's Task 13 and its table of 17 rows.
- Produces: the run table, each row's result and date.

- [ ] **Step 1: Run the full suites** as Task 14's Step 4 does, and Task 14's Step 2 with its commit. Expected: PASS.

- [ ] **Step 2: Bring up the development gateway** from this worktree, as its README's "The development gateway" says: `gateway/bin/agent-inbox --env dev dev-fleet down`, then `dev-fleet up` (`dev-fleet reset` if `up` names an earlier build's fleet), `dev-fleet run` in a terminal of its own, `serve` in another. Expected: `dev-fleet status` lists five sessions; `gateway.log` shows `server.started` and no `server.loop_failed`.

- [ ] **Step 3: Pair the iPhone 17 (26.4.1) Simulator** with the app built from `work/app-3`, as phase 2A's run did (`pair --name Simulator`, `xcrun simctl openurl booted '<link>'`, John's `y` at hera's terminal).

- [ ] **Step 4: Run the app plan's Task 13 table**, rows 1 to 17, with two changes: row 4 on `dev-idle` (`dev-fleet set dev-idle status=running substate=running`), its "within about 10 s" read as about 15 s (Decision 1), and row 13's session by its title, `conductor-dev-ops`. Record in this README's table what the gateway showed:

| # | What the gateway showed |
|---|---|
| 1 | Every fixture's word and reason as Task 12a's table gives it; `dev-archived` absent and hera's `1 archived` |
| 2 | With a row left on screen for three minutes: `fleet.said_read` in `gateway.log` for the sessions on screen alone, each at most once in 60 s |
| 3 | `dev-fleet set dev-idle status=running substate=running`: the row Working within about 15 s (the next listing, then the next tick), with no pull |
| 4 | `dev-fleet set --remote dev-remote reachable=false`: both its rows Unreachable within a minute, and back with `reachable=true` |
| 5 | `dev-fleet set --mail paused=true`: `mail paused on hera` within 5 minutes |
| 6 | `serve` stopped and started: the app reads the snapshot again on the first frame, whose revision is the lower |
| 7 | `dev-quiet-steward` Paused, its detail's STATUS line and `DIGEST.md`-less detail; `dev-steward`'s detail with D-2 and D-1, `Read DIGEST.md`, and its question answered inline, after which its newest decision is D-3 |
| 8 | `grep -c -e dev-positron -e 'fixture evaluation' ~/.local/share/agent-inbox-dev/gateway.log` prints 0: no title and no said line in the log |
| 9 | The health view's three fleet sources `ok` throughout, and `gateway.log` with no `fleet.refresh_failed` |

- [ ] **Step 5: Tear down** with Ctrl-C on `serve` and on `dev-fleet run`, then `dev-fleet down`.

- [ ] **Step 6: Commit**

Subject: `docs: phase 2B's dashboard run against the development gateway`. Paths: `gateway/README.md`.

---

## Decisions this plan makes where the documents leave a choice

1. **When the snapshot is built.** At the end of each engine tick (every 5 s), fed that tick's stewards and scanner state; after each agent-mail read; and at each `GET /v1/fleet`. A change a listing found therefore shows, and its frame follows, within 5 s of that listing; a `dev-fleet set` within about 15 s (up to 10 s to hera's next listing, then up to 5 s to the next tick). This reads C3.7's "after each read of any of these, and after each change to an item" as "at the engine's next tick after it", at most 5 s later: no catalog round and no store write calls the collector, so a listing's change or an item's close reaches the revision up to 5 s after it. It departs from the contract's sentence as written, and the coordinator may have the contract say so. `sources.stewards.as_of` is the tick's time; before the first tick a read reads the stewards itself, as slice 1's route did, so that no steward is served without its fields at a start.
2. **Where things live.** The collector in `agent_inbox/fleet.py`, its routes in `api/fleet.py` with a `ReadPacer` of their own for the two new budgets, the rule in `shape/fleet.py`; `reads._conductor` and the route's closure counter move out of `api/reads.py`.
3. **A cut text** counts its `…`: `cut(text, 200)` is at most 200 characters. A cut by bytes keeps the text up to and including the last line end within the bound.
4. **The elapsed time** is appended to the line of whatever kind gives one ("either's" in C11.9 read as: with its progress or without).
5. **What is kept of `background_work`.** A task only for a workflow or an agent, sanitized and cut when the row is read; nothing but the kind for a shell, a monitor, a watcher or a kind agent-deck does not define; a `background_work` that is no table reads `unknown`, as R2 reads it.
6. **The said reader is its own**, beside `LiveSources.last_response`, which the engine reads for a steward's reply with no pace; both make their command line by `sources.session_call`. Its floor counts from when a session's last read began, by the monotonic clock. An `unchanged` answer that names another version keeps the cached line and drops the version. A `content` of no characters is "no last response"; agent-deck's exit 1 for a session with none is a failed read.
7. **Order of checks in the three reads:** the request's form, then the session or the steward, then the device's budget, so that a refusal spends nothing, as the pane's.
8. **DIGEST.md** is sanitized, then cut at 32 KiB; at most 1 MiB of the file is read. `not_a_steward` for the detail follows C3.7 (a name `conductor status` does not name), which is narrower than the digest call's (a name with no directory).
9. **The frame's 10 s** are counted on the monotonic clock, and a stream that holds a frame back wakes when they end.
10. **`ids.CHANNEL`** joins C0.5's patterns, the thirteenth; the log rule does not take it (`logrule._LOGGABLE` leaves it out with the nonce, since any lowercase word of up to 64 characters matches it), and no line of this plan logs a channel.
11. **A topic's steward** is the first steward by name whose open topic's TOPIC.md names the channel. **A steward's `stale`** compares STATUS's stamp with the build's time. **`doorbell`** is `ok` only for `ok`.
12. **Archived sessions** stay in `Catalog.sessions()`, so the engine, withdrawal and the chats see what they saw; the fleet and its three reads alone leave them out.
13. **The header's failure lines** are the app's; the gateway keeps only the three source names (`vocab.FLEET_SOURCES`), and `test_vocab.py` pins them to C10.2's and C11.10's lines.
14. **The development fleet.** One new pane, `dev-positron`; every other new fixture is listed only, with no tmux session: its Pane is its last response, a send to it is refused, and a chat with a `dev-remote` session is refused too. Titles follow agent-deck's (`conductor-dev-ops`, `conductor-dev-quiet-steward`, `conductor-dev-director`). `dev-idle` is the row for `dev-fleet set`. The limit job and the progress entry are seeded into `state.json` whenever `up` writes the fleet; the job's time passes after two hours, and `dev-fleet reset` renews it. `dev-fleet set` clears a session's live `status` and `substate`. The fixture steward numbers its decision after the file's highest, so that DECISIONS.md can hold seeded lines.
15. **The end-to-end test** runs under `AGENT_INBOX_DIALOG_COMMIT`, as the dialog's does, and needs no more than R1 and R2's commit.
16. **A log line for each said read**, `fleet.said_read` with the session's id, its host and an outcome code, so that the coordinator's run can see that only rows on screen are read. A runner that raises is a failed read like any other, and its error's class and text are logged nowhere.
17. **Where the development fleet's work is cut.** Task 12a writes the fleet (its sessions, `fleet.json` in its whole new form, the stewards' files, the stall, the seeded state) and Task 12b what agent-deck's stand-in answers for it. Two things cross the cut because the suite must pass after each: the fixture steward's decision number is 12a's, since `dev-steward`'s seeded DECISIONS.md lines make its `D-1` wrong at once; and the one-line reads of `outputs[<id>]["content"]` in `panes` and `fake_cli` are 12a's, since `fleet.json`'s `outputs` change form there. The stand-in's `doctor` names `<state>/fleet/fleet.json` as the file that pauses it.

## What stays open

1. **C3.7's on-screen example and C11.9 disagree by one session.** The example's id is andoria-08's session, and its doing line is in the form only a hera row can give: C11.9 reads a remote's workflow from its `substate_detail` and serves that detail as it stands (`workflow ledger-check 3/5 · 6m12s`). Task 10 serves the example from a hera row of that id, and Tasks 3, 12a and 14 pin the remote's form. The coordinator may change the example's id, or widen C11.9 to parse a remote's workflow detail.
2. **`status_old` is not reached by `dev-fleet set`**: the quiet steward is both stale and paused (C4.6, ruling 22), so `no STATUS since …Z` shows only with `paused` taken out by hand (the runbook says how), and in Task 4's and Task 8's tests.
3. **A session with no last response** answers agent-deck's exit 1, which counts toward `sources.session_output`: three such reads of two fresh sessions, with no good read between, show `Last responses unreadable` until one succeeds. The contract's rule is kept as written.
4. **No check against the live agent-deck's rows.** The field names `background_work`, `archived` and `exit_code` and the remote's envelope are taken from the fork's source; this plan runs no real agent-deck, so a drift there shows first in production's `Background` readings. A read-only check of hera's own listing, as `tests/test_e2e.py` has for other fields, is the coordinator's to allow.
5. **Production's `agent_mail`.** Under launchd the default, `agent-mail`, must be on the LaunchAgent's PATH, or `gateway.toml` must name it; until then production shows `Topics unreadable` and `Mail pause unknown`. John's act at install.
6. **Not built, by ruling:** steward Pause and Resume (D15, ruling 7), and S4 in the steward's own text (ruling 8), without which production shows no Paused.
7. **The app's Task 13, rows 4 and 13**, read as this plan's "What this plan needs" says.
8. **C3.7's sentence on when the snapshot is built** ("after each read of any of these, and after each change to an item") is built as "at the engine's next tick after it" (Decision 1). Ruled (rulings-2b.md, 23): the contract sentence is amended to say this, and the plan stands.
9. **The notifier's contract in the same file.** Which C11.1 the merged contracts hold when Task 1 is built, and in which order the two plans' vocabulary tasks run on a shared branch, is the coordinator's to settle ("What this plan needs from the other plans"); every 70 of Task 1 follows from it.
