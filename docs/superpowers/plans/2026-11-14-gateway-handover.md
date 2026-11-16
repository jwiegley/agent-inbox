# Gateway Handover (phase 2E: what the chat showed, the director's later and shown messages, Discord stood in) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On the discussion route the gateway hands the director its own name for the message that John's chat showed when he sent, so that a reply is typed only under the question he had read, and it shows in the chat the two kinds of message that only Discord shows today: a session's later message, and the message shown after a hold.

**Architecture:** Three small groups on what the gateway already has. The marker `handover` joins C8.9's five and gates everything else. At acceptance, in the accepting transaction, `executors.discussion.capture` settles the director's name for the message named and keeps it in the write's row of `answers`; the submit adds C8.4's fourth key only while the copy carries the marker, and marks the row as handed over in the transaction of its `calling` record. `readers.discussions` reads `surface_messages`, `shown_messages` and their receipts in the one transaction that reads the discussions, carried on each `Discussion` as `rows`, and `shape.chats` makes one agent message of each row that Discord holds, an equal shown row making none. In development the launcher refuses every socket before the copy is imported and stands Discord in, so that the fixture fleet runs the copy's own `save`, `publish`, `post` and `show_current`.

**Tech Stack:** Python 3.14, aiohttp, SQLite (the gateway's store, no new table and no migration), pytest (`filterwarnings = error`), the standard library alone for everything new; `gateway/launcher.py` runs under the conductor venv's interpreter in isolated mode and imports the standard library and the copy alone.

**Spec:** `/Users/johnw/Products/agent-inbox-2e/docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` ("the contracts", `Cn`: C2.2, C3.3, C3.4, C4.6's block "The development fleet's discussions", C7.3, C8.3, C8.4, C8.7, C8.9, C8.12, C10.1, C11.4, CC-20, CC-39, CC-48, CC-74) and `/Users/johnw/Products/agent-inbox-2e/docs/superpowers/specs/2026-11-07-agent-inbox-design.md` ("the design", `§n`: §7.3 to §7.7, §9.3, §12.3, §18), both as committed on `work/phase-2e` at 5272e99. The coordinator's rulings bind both: `/Users/johnw/Products/agent-inbox-design/notes/scope-2/rulings-2e.md` (1 to 17), with John's decisions J1 to J4 at the end of `rulings-2d.md` beside it. The scope is `phase-2e.md` there; this plan builds its units G-1, G-2, G-3, F-1 and E-1, and ruling 11's carried item.

**Branch and worktree:** `work/phase-2e` in `/Users/johnw/Products/agent-inbox-2e`. Every command starts with `cd /Users/johnw/Products/agent-inbox-2e/gateway`, and every path below is relative to that `gateway/` unless it begins `docs/` or `/`. The venv is `gateway/.venv`, a link that is there; nothing is installed. Line numbers are those of 5272e99; where a named function has moved, the implementer follows the code and says so in his result.

## Global Constraints

- **Nothing touches hera's live state.** No `launchctl`; nothing under `~/.local/share/agent-inbox` or `~/.local/state/agent-inbox`; no write to the live conductor (`~/.local/share/agent-deck/conductor`: `git show`, `git rev-parse` and reads of its objects only, never a read for writing and never a run of its tree) or to the director's worktree `/Users/johnw/Products/agent-inbox-director-changes` (read-only here: its files and its git objects); no tmux server but a test's own or the fixture fleet's, with `TMUX` emptied; no real agent-deck session sent to and no real mail sent; no device, no keychain; the Mac app is never launched and no test runs on a Mac destination. The development gateway (`--env dev`, state under `~/.local/share/agent-inbox-dev`, port 7444) and the Simulator run only in Task 10, the coordinator's.
- **John's Discord is never read or reached** (rulings 10 and 14). Nothing this phase builds or runs opens `~/.config/agent-deck/config.toml` or a socket to Discord. Every test of Tasks 6 and 7 that runs a development subcommand against a copy that holds `notify_discord.py`, and Task 8's test of the dialog commit's own copy under the recorder, runs it with `HOME` at a directory under its `tmp_path` that holds a canary settings file (`helpers.fake_home`, Task 6), so that a stand-in that failed could open the canary alone. Task 8's other tests drive the fleet as every hera-marked test does, under the session's own `HOME`: the recorder's two proofs guard them, and Task 8 runs the recorder's test first and stops on its failure. `helpers.recorded` adds nothing but `HOME`: a caller that runs a real copy gives it the development gateway's whole launch environment, `development_env(cfg)` and the development `PATH` as `launch.call_launcher` makes it, so that the copy's `agent-deck` is the fleet's stand-in and never hera's own (C8.7). No test calls `launcher.refuse_sockets` in its own process: an audit hook cannot be taken out again, and pytest's own loop needs sockets.
- **Not in this plan** (ruling 14, the scope's last section): the director's commit (D-1) and the app's field (A-1), each its own plan; R3, R4 and R9; any change to `discord_qna.py`, `monitor_sessions.py` or `thread_transcript.py`; what a Discord turn does; a hold's reason shown or coded; C1.2's route rule and the direct route; reading messages from transcripts; removing the 20 s path; a surface for a thread's discussion without a thread. No contract and no design text is edited by any task: an amendment is the coordinator's.
- **Commits** are signed and name their paths, from the worktree's root: `git add <paths> && git commit -S -m "<subject>" -m "$TRAILERS" -- <paths>`, with `TRAILERS` the two lines `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc`, so that every message ends with them. No push, rebase, reset, stash or amend. Nothing is pushed, landed or activated: that is John's word.
- **Models and reports.** Every agent that builds or reviews this plan runs on the model the coordinator names. Implementers write no report file: their structured result is the report.
- **Every line John reads that the gateway composes is a vocabulary row** of `agent_inbox/vocab.py`, pinned by `tests/test_vocab.py`. This plan adds none and changes none: a turn that the director holds reads C11.4's `Held: nothing sent`, as today, and the gateway reads none of a hold's `result`.
- **TDD.** Each task writes its failing test first, sees it fail, implements, sees it pass, then commits. Tasks 8, 9 and 10 change no code under test: Task 8 is tests of what Tasks 1 to 7 built, and Tasks 9 and 10 are text and a run. Each says what stands in the red step's place.
- **Tests:** `cd /Users/johnw/Products/agent-inbox-2e/gateway && .venv/bin/python -m pytest -W error <files> -q`. Every task's pass step ends with the whole suite but the fixture fleet's, `.venv/bin/python -m pytest -W error -q -m 'not hera'`. An existing test whose expectation this plan changes is amended in the task that changes it, and the task names it. Every CLI call in a test passes `--state-dir` under its `tmp_path`.
- **Each hera-marked run is made twice** (Task 8): with `AGENT_INBOX_DIALOG_COMMIT` at 10abc17 (`10abc17e705dd4bc5f71e6e306f693fd80843f75`, which carries no marker) and at the tip of the director worktree's branch `work/agent-inbox-handover`, once the director's plan is built. The command is `AGENT_INBOX_DIALOG_COMMIT=<full id> env -u TMUX .venv/bin/python -m pytest -W error -m hera <files> -q`. Both runs name the same files, every file that holds a hera-marked test: `tests/test_e2e_handover.py`, `tests/test_e2e_dialog.py`, `tests/test_director_line.py`, `tests/test_devfleet.py`, `tests/test_e2e.py`, `tests/test_e2e_2d.py` and `tests/test_e2e_fleet.py` (`tests/test_e2e_ha.py` holds none, and runs with the suite). One run more is made before them, at 10abc17 on the worktree as Task 5 leaves it (Task 6, Step 1): the baseline that Task 8's run at 10abc17 is read against, since Tasks 6 and 7 change the launcher under every development subcommand.
- **No wall-clock bound a loaded hera can break.** A unit test's time is the `FakeClock`'s and the snapshot's `now`; a hera test waits with `ticked` and `until` and moves the context's clock with `tests/test_e2e_dialog.py`'s `Ahead`. No test sleeps to let time pass.
- **The log in a test.** A test that reads the log begins `caplog.set_level(logging.INFO, logger="agent_inbox")` and reads `[json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]`. A negative assertion on the log is made only beside a positive one.
- **The fixture fleet's rules.** Development-only code has no path in production: every `dev-fleet` command is refused, exit 1 with its reason on stderr, by a production configuration, and the launcher's development subcommands stay refused, exit 3, for a `--data` inside the live conductor, `dev-later` among them.
- **No invisible characters** in any file: no U+00A0, no zero-width or bidi characters, no tabs in Python sources.
- **Fail closed, by the marker** (C8.9). The launcher prints exactly six booleans, `r1`, `r2`, `r6`, `r8`, `no_then_chat`, `handover`; anything else, and a record kept under five keys, reads as none until the next start reads the copy again. With `handover` false the gateway sends C8.4's three keys alone, shows no row and counts none in rule 5: everything is as at 10abc17 but for the 400 of a malformed `shown_message_id`, the capture kept unsent, ruling 11 and the socket refusal in development.
- **The capture is made once** (C3.4, ruling 16): in the transaction that accepts the write and never after. Nothing reads the chat for it at the hold's end, at a replay, or after a restart.
- **`handover.held` carries ids and a kind alone** (C8.4): the fields `chat`, `message`, `discussion` and `kind`, the kind one of `other`, `another_discussion`, `own_discussion`. No word of John's or of a session's, and nothing of a hold's reason, is logged.
- **The exact values.** `shown_message_id`: `^m-[1-9][0-9]{0,18}$` or `null`, else 400 `malformed`; a missing key is accepted and is not `null`. C8.4's `shown`: `^(?:opening:[0-9a-f]{24}|answer:(?:[0-9]+|app:(?:[0-9a-f]{12}|ha:(?:iphone|watch)):<uuid>)|(?:later|shown):[0-9a-f]{24}:[0-9a-f]{16}|other)$`, `<uuid>` C0.5's lowercase UUID v4. A row older than 30 days makes no message. The stand-in's settings: `{"channel_id": "100", "user_id": "200", "guild_id": "300", "bot_token": "development"}`; its bot's id `400`; a post's id the milliseconds since 1420070400000 shifted left 22 bits with the count of the process's posts in the low bits, as a text of digits.

## Review Focus

1. **The development fleet reaching John's Discord** (the fleet's discussions now take replies, so the copy's `post` runs, and the copy's settings are his real ones): under every development subcommand no socket is opened and the settings file is never opened, proved on a copy that tries each, on one that imports `notify_discord` only inside a function, and on the dialog commit's own copy, which is run in the development gateway's whole launch environment so that its `agent-deck` is the fleet's stand-in. Tests `test_under_a_development_subcommand_no_socket_is_opened_and_the_settings_file_is_never_opened`, `test_where_nothing_is_stood_in_the_recorder_sees_the_socket_and_the_settings_file` and `test_a_copy_that_imports_notify_discord_only_inside_a_function_is_stood_in_all_the_same` in Task 6, `test_the_dialog_commits_own_copy_opens_no_socket_and_never_the_settings_file` in Task 8.
2. **A reply that leaves long after its tap** (the undo hold, the outbox up to 600 s, a confirmation's second tap, a replay, a restart between the hold and the submit): what is handed over is what was captured at acceptance, whatever the chat took since. Test `test_what_the_chat_takes_during_the_hold_and_a_replay_change_nothing_of_the_capture` in Task 2.
3. **A copy without the marker, or a marker that reads as none** (the live copy until the director's line lands; a five-key record after an upgrade; a capabilities read that failed): three keys alone go to R2, since such a copy refuses a fourth as `bad_request` and every message would read `Not sent`; no row is shown and none is counted. Tests `test_a_copy_without_the_marker_is_sent_three_keys_alone_and_the_capture_is_kept_unsent` in Task 2, `test_a_record_kept_before_handover_was_a_marker_carries_none` in Task 1, `test_without_the_marker_no_row_is_shown` in Task 3.
4. **A message that Discord does not hold yet, or holds in parts, or that repeats the chat's last message** (an outage, a post of two parts with one still `posting`, the message after every hold): no message until every receipt is `done` with a digit id, one message at the first tick that reads the last receipt done, none for an equal shown row, and never two. Tests `test_a_row_is_posted_only_while_every_receipt_of_it_is_done_with_a_digit_id` and `test_an_equal_shown_row_makes_no_message` in Task 3, `test_a_rows_message_joins_the_chat_at_the_first_tick_that_reads_its_last_receipt_done` in Task 4.
5. **A chat closed or brought back wrongly on the marker's first day** (a later message under a request that no discussion and no turn owns; rows of the last 30 days appearing at once inside old chats): rule 5 counts every row's request, and a row's message brings a chat back only when it is then the chat's newest agent message. Tests `test_rule_5_counts_the_request_of_every_row_while_the_copy_carries_the_marker` and `test_a_rows_message_brings_the_chat_back_only_when_it_is_the_chats_newest_agent_message` in Task 4.

## What this plan needs from the other plans, and what they may rely on

- **The director's plan** (D-1, built in a worktree of the conductor repository on the branch `work/agent-inbox-handover` off 10abc17). This plan needs of it, at that branch's tip: `direct_threads.APP_HANDOVER = True` as a module-level constant; `submit_main` taking stdin's three keys or the three and `shown`, by C8.4's one pattern; `turn_shown(event, shown)` made by the copy's own `connect()`; the constants `INBOX_AFTER_HOLD_SHOWN`, `SUPERSEDED` and `NOT_THIS_DISCUSSION` as module-level constant string expressions, which `tests/test_director_line.py` reads by `ast` and pins by name alone, their words being the director's; `INBOX_AFTER_HOLD`, `INBOX_NO_SURFACE`, `NOT_IN_INBOX`, `ANOTHER_TURNS_SEND`, `NEVER_SENT`, `UNCERTAIN` and `INBOX_SHOWN_AFTER` word for word as at 10abc17; `save(where, identity, body, source_key, *, request_key=None, human=None, kind='thread')` and `publish(key)` as at 10abc17; no call of `direct_threads.api` beyond `POST /channels/<id>/messages`, `GET /users/@me` and `GET /channels/<id>/messages` on a main-channel surface; no import outside the copy's files. Until that tip exists, every task but the second run of Task 8 and Task 10 is built and proved at 10abc17 and against fixtures.
- **The app's plan** (A-1): `shown_message_id` on a message's and a Send again's body as C3.4 words it. This plan relies on nothing of it: a body without the key is accepted. For Task 10 the Simulator's build carries it.
- **Two sentences that are the coordinator's, before Task 7.** C8.7's `dev-scan` row and C4.6's block, as committed at 5272e99, give a question's entry as `{"where", "session", "text", "question", "kind"}` and its page as `{"where", "question"}` with `question_id`: neither says that a `question` entry of the fleet's pass may carry `discussion_id`, which `dev-scan` writes on the question's page where the fleet finds the session's response to be a discussion's own message, as the scanner's page of one carries it (C8.3, "Nothing is shown twice"). Without it the fleet's pass pages a turn's reply that ends with a question as a prose question, and the reply joins the chat twice (the second run's surprise 4). Decision 9 below builds it, and **Task 7 is not begun until the two sentences are committed on `work/phase-2e`**. The text asked of the coordinator:
  - In C8.7's `dev-scan` row, after "each `where` with its agent-deck id": "a `question` entry may also carry `discussion_id`, 24 lowercase hex, the discussion whose own message the question is, which the pass writes on that question's entry beside `question_id`, as the scanner's page of a discussion's message carries one (C8.3); any other value ends it, exit 1, before any question is registered".
  - In C4.6's block "The development fleet's discussions", in its last bullet: "The fleet's pass names a question that is a discussion's own message, its opening, a turn's reply or a later message, by that discussion, so that it is the chat's own message and folds no second one (C8.3)."
  - If the coordinator refuses them, Task 7 is built without `own_discussion`, without the `discussion_id` of `fleet.questions` and of `launcher.run_dev_scan`, and without the four tests that name them (`test_a_question_that_is_a_discussions_own_message_is_paged_with_its_discussion`, `test_own_discussion_names_the_discussion_whose_message_the_response_is`, `test_own_discussion_is_none_while_the_store_is_not_there`, `test_dev_scan_writes_a_questions_discussion_on_its_page_and_refuses_one_out_of_form`), and Task 8's `test_a_reply_that_ends_with_a_question_joins_the_chat_once` changes with the ruling.
- **The director's and the app's plans may rely on exactly this:** the gateway sends `shown` only to a copy whose `capabilities` print `"handover": true`, and only C8.4's values; the capture's mapping is C3.4's (`disc:` to `opening:`, `reply:<event>` to `answer:<event>`, `later:` and `shown:` as they are, else `other`); a later or shown message's `message_id` is `m-<seq>` as any message of the gateway's, its `binding` its discussion; `router_copy.capabilities` in the health snapshot has six keys, `handover` last.

## Conventions

- **The helpers and test bodies below were written from reading and never run** (as the 2D plan's ruling 5). Where one does not meet the code as it stands, the implementer follows the code, keeps the assertion's meaning and exact values, and names each such place in his result; that is no finding against the task.
- **Test fixtures are the earlier plans'**: `make_ctx`, `set_capabilities`, `FakeSources`, `make_discussion_db`, `contract_section` and `contract_blocks` of `tests/helpers.py` and `tests/fakes.py`; `tests/test_session_chats.py`'s `setup`, `calls`, `msg`, `message`, `submits`, `held_original`, `held_turn_sources`, `resend_path` and its constants (`BOUND`, `WORKER`, `DISC`, `MID`, `ORIGINAL`, which is `MID`, `RESEND`, `AGAIN`, `NOW`); `tests/test_director_line.py`'s `line_store`, `read`, `app_event` and its constants (`SESSION`, which is `BOUND`, `DISCUSSION`, which is `DISC`, `OPENING`, `ANSWERED`, `MASKED_TOKEN`, `NOW`, `TZ`); `tests/test_engine_withdraw.py`'s `DISCUSSION`, `CHAT`, `T0`, `turn`, `slot_after`. A test module imports another as `from tests.test_x import ...`.
- **`HANDOVER = Capabilities(r1=True, r2=True, handover=True)`** in each new test file that needs the marker: what `make_ctx` gives, and the marker.
- **A store "written as the line writes it"** is `line_store`'s (`LINE_STORE`'s tables); a store "made before AR1" is `make_discussion_db`'s, which has neither `surface_messages` nor `shown_messages`.
- **Source keys** of a chat's messages: `disc:<discussion>`, `turn:<event>`, `reply:<event>`, and from this plan `later:<discussion>:<digest>` and `shown:<discussion>:<digest>`.

## File map

- Task 1: `launcher.py` (`run_capabilities`, its docstring), `agent_inbox/copycaps.py`, `agent_inbox/routercopy.py` (a docstring).
- Task 2: `agent_inbox/api/chats.py`, `agent_inbox/api/ha.py`, `agent_inbox/executors/discussion.py`, `agent_inbox/engine.py` (one call), `agent_inbox/logrule.py`; new `tests/test_handover.py`.
- Tasks 3 and 4: `agent_inbox/readers/discussions.py`, `agent_inbox/shape/chats.py`, `agent_inbox/engine.py`, `agent_inbox/withdrawal.py`; new `tests/test_chat_rows.py`.
- Task 5: `agent_inbox/api/writes.py` (`_markable`, `_apply_unread`).
- Tasks 6 and 7: `launcher.py`, `agent_inbox/devfleet/fleet.py`, `agent_inbox/cli.py`, `tests/helpers.py` (`fake_home`, `recorded`, `only_the_stand_in_posted`).
- Task 8: new `tests/test_e2e_handover.py`; `tests/test_e2e_dialog.py` (three skips).
- Task 9: `gateway/README.md`.

---

### Task 1: The sixth marker, `handover` (G-1)

**Files:**
- Modify: `launcher.py` (`run_capabilities` and the docstring's `capabilities` bullet, lines 32-35 and 182-191), `agent_inbox/copycaps.py` (the module docstring, `Capabilities`, `_shaped`, `parse`), `agent_inbox/routercopy.py` (the record's shape in its docstring, line 13)
- Test: `tests/test_copycaps.py`, `tests/test_launcher.py`, `tests/test_routercopy.py`, `tests/test_health.py`, `tests/test_router_executor.py`

**Interfaces:**
- Consumes: `helpers.contract_section`, `contract_blocks`; `copycaps.NONE`, `parse`.
- Produces: `Capabilities.handover: bool = False`, the dataclass's last field, so that `as_json()` and `KEYS` have six keys in C8.9's order and `Capabilities(r1=True, r2=True, handover=True)` is what later tasks build; the launcher's `capabilities` prints `{"r1", "r2", "r6", "r8", "no_then_chat", "handover"}`, `handover` being `getattr(direct_threads, "APP_HANDOVER", False) is True`.

- [ ] **Step 1: Write the failing tests**

`tests/test_copycaps.py`: the five-marker pin is renamed and takes the sixth, and a record of five keys is pinned as none.

```python
def test_every_surface_reports_c8_9s_six_markers_and_no_other():
    named = re.findall(r"^- `([a-z0-9_]+)`: ", contract_section("8.9"), flags=re.M)
    assert named == ["r1", "r2", "r6", "r8", "no_then_chat", "handover"]
    assert list(NONE.as_json()) == named                                    # the record and the health snapshot (C10.1)
    assert list(json.loads(contract_blocks("10.1")[0])["router_copy"]["capabilities"]) == named
    assert '{"r1", "r2", "r6", "r8", "no_then_chat", "handover"}' in Path(launcher.__file__).read_text()

def test_a_record_kept_before_handover_was_a_marker_carries_none():
    five = {"r1": True, "r2": True, "r6": True, "r8": True, "no_then_chat": True}
    assert parse(five) == NONE                                              # until the next start reads the copy again
    assert parse({**five, "handover": True}) == Capabilities(True, True, True, True, True, True)
    assert parse({**five, "handover": 1}) == NONE and parse({**five, "handover": True, "r9": True}) == NONE
```

`tests/test_launcher.py`, the table of `test_capabilities_reads_the_copys_markers_and_no_store`: every row's expectation gains `handover=F`, and four rows are added.

```python
    ("", "APP_HANDOVER = True\n", dict(r1=F, r2=F, r6=F, r8=F, no_then_chat=F, handover=T)),   # read by itself (C8.9)
    ("", "def submit_main(): pass\nAPP_HANDOVER = True\n", dict(r1=F, r2=T, r6=F, r8=F, no_then_chat=F, handover=T)),
    ("", "APP_HANDOVER = 1\n", dict(r1=F, r2=F, r6=F, r8=F, no_then_chat=F, handover=F)),      # only the value True
    ("", "APP_HANDOVER = 'yes'\n", dict(r1=F, r2=F, r6=F, r8=F, no_then_chat=F, handover=F)),
```

Every other pinned object of the five keys gains `"handover": False`: `tests/test_copycaps.py` (the records and the `NO_COPY` object it compares, and `test_a_launcher_that_prints_five_false_markers_is_a_reading`, renamed `..._six_false_markers_...`), `tests/test_routercopy.py` (`NONE_CAPS` and the two objects near its end), `tests/test_health.py` (three objects), `tests/test_router_executor.py` (one).

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_copycaps.py tests/test_launcher.py -q`
Expected: FAIL. The marker pin fails already at 5272e99, on `named` (the contracts say six, the code five); the table's rows fail on the sixth key.

- [ ] **Step 3: Implement**

- `launcher.run_capabilities`: the sixth key as Produces says; its docstring and the module docstring's bullet say six markers and carry the literal `{"r1", "r2", "r6", "r8", "no_then_chat", "handover"}`.
- `copycaps.Capabilities`: the field, with the comment `direct_threads.APP_HANDOVER is True: R2 takes `shown` and binds by it (C8.4)`; `_shaped` and `parse` say six in their docstrings; the module docstring's literal and `routercopy.py`'s move to six.

- [ ] **Step 4: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_copycaps.py tests/test_launcher.py tests/test_routercopy.py tests/test_health.py tests/test_router_executor.py tests/test_vocab.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS. `tests/test_vocab.py` passes unchanged: C11.4's `held_unsent` row changed its prose at 5272e99 and none of its three quoted lines. If it fails, stop and report the row: no vocabulary row is this plan's to change.

- [ ] **Step 5: Commit**

```bash
git add gateway/launcher.py gateway/agent_inbox/copycaps.py gateway/agent_inbox/routercopy.py gateway/tests/test_copycaps.py gateway/tests/test_launcher.py gateway/tests/test_routercopy.py gateway/tests/test_health.py gateway/tests/test_router_executor.py
git commit -S -m "gateway: the approved copy's sixth marker, handover" -m "$TRAILERS" -- <the same paths>
```

### Task 2: `shown_message_id`, the capture at acceptance, the fourth key and `handover.held` (G-2)

**Files:**
- Modify: `agent_inbox/api/chats.py` (`_message_given`, `_accept`, `_resend`, `_accept_resend`, the module docstring), `agent_inbox/api/ha.py` (`_reply`), `agent_inbox/executors/discussion.py` (`submit_payload`, `_carry`, `_calling`, and four new names), `agent_inbox/engine.py` (`_register_chat`: one call), `agent_inbox/logrule.py` (`_LOGGABLE`)
- Test: `tests/test_handover.py` (new), `tests/test_ha_dispatch.py`, `tests/test_session_chats.py`, `tests/test_discussion_chat.py`, `tests/test_director_line.py`, `tests/test_foundation.py`

**Interfaces:**
- Consumes: `copycaps.of(db).handover` (Task 1); `api.writes.bind_write`; `receipts.writer_of`; `ids.UUID4`.
- Produces, in `agent_inbox/executors/discussion.py`:
  - `SHOWN: re.Pattern[str]`, C8.4's one pattern, applied with `fullmatch`; `SHOWN_MESSAGE_ID = re.compile(r"m-[1-9][0-9]{0,18}")`.
  - `name_of(source_key: str) -> str`: the director's name for the message stored under `source_key`: `disc:<x>` gives `opening:<x>`, `reply:<x>` gives `answer:<x>`, a `later:` or `shown:` key itself; `other` for any other key and for a name that `SHOWN` does not match.
  - `capture(db: sqlite3.Connection, chat_id: str, discussion: str, named: bool, message_id: str | None) -> dict[str, str]`: `{"shown": <name>, "shown_kind": <kind>}`. With `named`, the message is this chat's agent message whose `message_id` is `message_id` (`other` for `None` and for an id of no agent message of this chat); without, the chat's newest agent message by `at`, then `seq` (`other` where it holds none). The kind is `other` for the name `other`; `another_discussion` where the named message's `binding` is not `discussion`; else `own_discussion`.
  - `submit_payload(discussion_id: str, body: str, event_id: str, shown: str | None = None) -> dict`: C8.4's three keys, and `shown` only where it is not `None`.
  - `handover_of(db: sqlite3.Connection, message: dict) -> str | None`: the `shown` that the row of `answers` of the message's write keeps in its payload; `None` for a row that is gone or keeps none.
  - `note_held(db: sqlite3.Connection, chat_id: str, message: dict) -> bool`: for John's `message` whose turn the director holds before its send, logs `handover.held` once and says whether it did.
- Produces, in the write's row: the payload of `answers` (JSON) gains `shown` and `shown_kind` at acceptance on the route `discussion`, `handed_over: true` from the submit that sends the fourth key, and `held_logged: true` once the line is logged. No column and no migration.
- Produces, in `agent_inbox/api/chats.py`: `_shown_given(body: dict) -> tuple[bool, str | None]`: `(False, None)` for a body without the key, `(True, None)` for `null`, `(True, <id>)` for an id in its form, and `GatewayError("malformed")` for anything else.

- [ ] **Step 1: Write the failing tests**

`tests/test_handover.py`:

```python
import json
import logging

import pytest

from agent_inbox.clock import ts
from agent_inbox.copycaps import Capabilities
from agent_inbox.engine import Engine
from agent_inbox.executors.discussion import SHOWN
from agent_inbox.logrule import log_event
from agent_inbox.model import blank_message
from agent_inbox.readers.discussions import Turn
from agent_inbox.store import put_message, txn
from tests.helpers import run, set_capabilities
from tests.test_session_chats import (AGAIN, BOUND, DISC, MID, NOW, ORIGINAL, RESEND, WORKER, calls, held_original,
                                      held_turn_sources, message, msg, resend_path, setup, submits)

# Test helpers
CHAT = f"chat:{BOUND}"
OTHER = "0f1e2d3c4b5a69788796a5b4"                       # another discussion than the chat binds
DIGEST = "0123456789abcdef"
DISCORD_EVENT = "1435990000000000123"                    # a Discord turn's event
APP_REPLY = "app:7c1e2b9a40d3:8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f"
HA_REPLY = "app:ha:watch:8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f"
HANDOVER = Capabilities(r1=True, r2=True, handover=True)
MESSAGES = f"/v1/chats/{CHAT}/messages"

def bound_chat(tmp_path, caps=None):
    """`setup`'s context with BOUND's chat opened, and the copy's capabilities `caps` where given."""
    ctx, d = setup(tmp_path)
    calls(ctx, d, ("/v1/chats", {"session": BOUND}))
    if caps is not None:
        set_capabilities(ctx, caps)
    return ctx, d

def said(ctx, key, at, *, binding=DISC, sender="agent", chat_id=CHAT):
    """A message stored under the source key `key` at `at`, the agent's unless `sender` says otherwise: its id."""
    stored = blank_message(chat_id, None, sender, ts(at))
    stored.update(text="words", binding=binding)
    with txn(ctx.db):
        return put_message(ctx.db, stored, at, key, False)["message_id"]

def payload(ctx, write_id):
    return json.loads(ctx.db.execute("SELECT payload FROM answers WHERE answer_id = ?", (write_id,)).fetchone()["payload"])

def named(shown, **over):
    return {**msg(**over), "shown_message_id": shown}

def events(caplog):
    return [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]

@pytest.mark.parametrize("bad", ["m-0", "m-", "48213", "M-5", " m-5", "m-12345678901234567890", "", 7, ["m-5"]])
def test_a_shown_message_id_out_of_its_form_is_malformed_on_either_route_and_nothing_is_held(tmp_path, bad):
    ctx, d = bound_chat(tmp_path)
    calls(ctx, d, ("/v1/chats", {"session": WORKER}))                       # a chat of the direct route's
    held_original(ctx, d, CHAT)
    for path, body in ((MESSAGES, named(bad)), (f"/v1/chats/chat:{WORKER}/messages", named(bad)),
                       (resend_path(CHAT), {**AGAIN, "shown_message_id": bad})):
        ((status, got),) = calls(ctx, d, (path, body))
        assert (status, got["error"]["code"]) == (400, "malformed")
    assert ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0

@pytest.mark.parametrize("key,binding,shown,kind", [
    (f"disc:{DISC}", DISC, f"opening:{DISC}", "own_discussion"),
    (f"reply:{APP_REPLY}", DISC, f"answer:{APP_REPLY}", "own_discussion"),
    (f"reply:{DISCORD_EVENT}", DISC, f"answer:{DISCORD_EVENT}", "own_discussion"),
    (f"reply:{HA_REPLY}", DISC, f"answer:{HA_REPLY}", "own_discussion"),
    (f"later:{DISC}:{DIGEST}", DISC, f"later:{DISC}:{DIGEST}", "own_discussion"),
    (f"shown:{DISC}:{DIGEST}", DISC, f"shown:{DISC}:{DIGEST}", "own_discussion"),
    (f"disc:{OTHER}", OTHER, f"opening:{OTHER}", "another_discussion"),      # handed over as it is: the director holds it
    ("prose:" + "a" * 64, None, "other", "other"),                           # a prose question's page
    ("reply:send:8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f", None, "other", "other"),   # a reply of the direct route's
    ("reply:app:not-a-device:x", DISC, "other", "other"),                    # an event in neither of C8.4's forms
    (f"later:{DISC}:0123", DISC, "other", "other"),                          # no name that the pattern refuses is kept
])
def test_the_message_named_is_captured_under_the_directors_name_with_its_kind(tmp_path, key, binding, shown, kind):
    ctx, d = bound_chat(tmp_path)
    ((status, _),) = calls(ctx, d, (MESSAGES, named(said(ctx, key, NOW - 60, binding=binding))))
    got = payload(ctx, MID)
    assert status == 202 and (got["shown"], got["shown_kind"]) == (shown, kind)
    assert SHOWN.fullmatch(got["shown"]) and "handed_over" not in got

@pytest.mark.parametrize("given,shown", [
    ("missing", f"answer:{DISCORD_EVENT}"),     # no key, an older build: the gateway's own newest agent message
    ("null", "other"),                          # null: the chat listed none
    ("opening", f"opening:{DISC}"),             # the message named, though a newer one stands
    ("johns", "other"), ("elsewhere", "other"), ("m-999999", "other"),      # no agent message of this chat
])
def test_what_the_body_names_decides_the_capture(tmp_path, given, shown):
    ctx, d = bound_chat(tmp_path)
    ids = {"opening": said(ctx, f"disc:{DISC}", NOW - 600), "reply": said(ctx, f"reply:{DISCORD_EVENT}", NOW - 60),
           "johns": said(ctx, f"turn:{DISCORD_EVENT}", NOW - 90, sender="john"),
           "elsewhere": said(ctx, f"disc:{OTHER}", NOW - 30, binding=OTHER, chat_id=f"chat:{WORKER}")}
    body = msg() if given == "missing" else named(None if given == "null" else ids.get(given, given))
    assert calls(ctx, d, (MESSAGES, body))[0][0] == 202 and payload(ctx, MID)["shown"] == shown

def test_a_body_without_the_key_in_a_chat_that_holds_no_agent_message_is_other(tmp_path):
    ctx, d = bound_chat(tmp_path)
    assert calls(ctx, d, (MESSAGES, msg()))[0][0] == 202
    assert (payload(ctx, MID)["shown"], payload(ctx, MID)["shown_kind"]) == ("other", "other")

def test_what_the_chat_takes_during_the_hold_and_a_replay_change_nothing_of_the_capture(tmp_path):   # Review Focus 2
    ctx, d = bound_chat(tmp_path, HANDOVER)
    opening = said(ctx, f"disc:{DISC}", NOW - 600)
    calls(ctx, d, (MESSAGES, named(opening)))
    newer = said(ctx, f"reply:{DISCORD_EVENT}", NOW + 1)                    # the session speaks during the undo hold
    ((status, again),) = calls(ctx, d, (MESSAGES, named(newer)))            # the same id and text, another value
    assert (status, again["replayed"]) == (202, True) and payload(ctx, MID)["shown"] == f"opening:{DISC}"
    calls(ctx, d, tick=NOW + 4)
    assert submits(ctx) == [{"discussion_id": DISC, "body": "Append speed most.", "event_id": f"app:{d}:{MID}",
                             "shown": f"opening:{DISC}"}]
    assert payload(ctx, MID)["handed_over"] is True

@pytest.mark.parametrize("caps", [None, Capabilities(r1=True, r2=True, r6=True, r8=True, no_then_chat=True)])
def test_a_copy_without_the_marker_is_sent_three_keys_alone_and_the_capture_is_kept_unsent(tmp_path, caps):  # Focus 3
    ctx, d = bound_chat(tmp_path, caps)
    calls(ctx, d, (MESSAGES, named(said(ctx, f"disc:{DISC}", NOW - 600))), tick=NOW + 4)
    assert submits(ctx) == [{"discussion_id": DISC, "body": "Append speed most.", "event_id": f"app:{d}:{MID}"}]
    got = payload(ctx, MID)
    assert got["shown"] == f"opening:{DISC}" and "handed_over" not in got

def test_the_row_is_marked_handed_over_before_the_launcher_is_called(tmp_path):
    ctx, d = bound_chat(tmp_path, HANDOVER)
    inner, seen = ctx.run, []

    async def watching(argv, **kw):
        if argv[-1] == "discussion-submit":
            seen.append(payload(ctx, MID).get("handed_over"))
        return await inner(argv, **kw)
    ctx.run = watching
    calls(ctx, d, (MESSAGES, named(said(ctx, f"disc:{DISC}", NOW - 600))), tick=NOW + 4)
    assert seen == [True]

def test_the_direct_route_captures_nothing(tmp_path):
    ctx, d = bound_chat(tmp_path, HANDOVER)
    calls(ctx, d, ("/v1/chats", {"session": WORKER}))
    assert calls(ctx, d, (f"/v1/chats/chat:{WORKER}/messages", named(None)))[0][0] == 202
    assert "shown" not in payload(ctx, MID) and "shown_kind" not in payload(ctx, MID)

def test_send_again_captures_what_the_chat_shows_at_its_tap_against_the_originals_discussion(tmp_path):   # ruling 5
    ctx, d = bound_chat(tmp_path, HANDOVER)
    held_original(ctx, d, CHAT, binding=OTHER)                              # the original was a turn of OTHER's
    newest = said(ctx, f"shown:{DISC}:{DIGEST}", NOW - 5)
    calls(ctx, d, (resend_path(CHAT), {**AGAIN, "shown_message_id": newest}), tick=NOW + 4)
    got = payload(ctx, RESEND)
    assert (got["shown"], got["shown_kind"], got["resend_of"], got["handed_over"]) == (
        f"shown:{DISC}:{DIGEST}", "another_discussion", ORIGINAL, True)
    assert submits(ctx) == [{"discussion_id": OTHER, "body": "Append speed most.", "event_id": f"app:{d}:{RESEND}",
                             "shown": f"shown:{DISC}:{DIGEST}"}]

@pytest.mark.parametrize("key,binding,kind", [("prose:" + "a" * 64, None, "other"),
                                              (f"disc:{OTHER}", OTHER, "another_discussion"),
                                              (f"disc:{DISC}", DISC, "own_discussion")])
def test_a_handed_over_turn_that_the_director_holds_is_logged_once_by_ids_and_kind(tmp_path, caplog, key, binding, kind):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d = bound_chat(tmp_path, HANDOVER)
    calls(ctx, d, (MESSAGES, named(said(ctx, key, NOW - 60, binding=binding), hold_ms=0)), tick=NOW + 1)
    for now in (NOW + 10, NOW + 20):            # the worker holds the turn; a new engine each time, as after a restart
        run(Engine(ctx, held_turn_sources(ctx, d, now)).tick())
    assert message(ctx, MID)["delivery"]["state"] == "held_unsent"
    held = [e for e in events(caplog) if e["event"] == "handover.held"]
    assert [{k: v for k, v in e.items() if k != "at"} for e in held] == [
        {"event": "handover.held", "chat": CHAT, "message": MID, "discussion": DISC, "kind": kind}]

def test_a_held_turn_that_no_submit_handed_over_is_logged_nothing(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d = bound_chat(tmp_path)                                            # a copy without the marker
    calls(ctx, d, (MESSAGES, named(said(ctx, f"disc:{DISC}", NOW - 60), hold_ms=0)), tick=NOW + 1)
    run(Engine(ctx, held_turn_sources(ctx, d, NOW + 10)).tick())
    assert message(ctx, MID)["delivery"]["state"] == "held_unsent"
    got = payload(ctx, MID)                                                  # the row itself says that no line was logged:
    assert got["shown"] == f"opening:{DISC}" and "handed_over" not in got and "held_logged" not in got
    log_event("test.listening")                                              # and the log was heard: the positive beside it
    heard = [e["event"] for e in events(caplog)]
    assert "test.listening" in heard and "handover.held" not in heard

def test_where_the_chats_order_and_the_directors_differ_the_chats_newest_is_handed_over(tmp_path):   # ruling 17
    # A reply is dated by its send and a row by its making, while the director places each post on Discord's clock: a
    # later row made before a reply's send and posted after it is the director's newest question and not the chat's.
    # The gateway hands over the chat's newest, the reply, and corrects nothing: the director then holds the turn as
    # superseded (C8.4), which fails closed.
    ctx, d = bound_chat(tmp_path, HANDOVER)
    said(ctx, f"later:{DISC}:{DIGEST}", NOW - 120)
    said(ctx, f"reply:{DISCORD_EVENT}", NOW - 60)
    calls(ctx, d, (MESSAGES, msg()), tick=NOW + 4)
    assert submits(ctx)[0]["shown"] == f"answer:{DISCORD_EVENT}"

@pytest.mark.parametrize("state", ["ready", "notice"])
def test_a_discord_turns_answer_is_handed_over_as_the_chat_shows_it_the_accepted_hold(tmp_path, state):  # rulings 12, 17
    # The chat shows a Discord turn's answer from the moment its row holds it, and a turn in `notice` as one in `done`
    # (C8.3); the director counts neither until its post is done, and holds a reply written under it once,
    # NOT_THIS_DISCUSSION (C8.4). The gateway hands over what the chat showed and builds nothing around that hold.
    ctx, d = bound_chat(tmp_path, HANDOVER)
    sources = held_turn_sources(ctx, d, NOW)
    answer = Turn(event=DISCORD_EVENT, discussion=DISC, body="From Discord.", state=state, created=NOW - 50,
                  result="Done. Anything else?", wait=None, wait_at=None, sent_at=NOW - 40, hold=None, request="r2")
    sources.discussion_rows = (sources.discussion_rows[0], [answer])
    run(Engine(ctx, sources).tick())
    calls(ctx, d, (MESSAGES, msg()), tick=NOW + 4)
    assert (payload(ctx, MID)["shown"], payload(ctx, MID)["shown_kind"]) == (f"answer:{DISCORD_EVENT}", "own_discussion")
    assert submits(ctx)[0]["shown"] == f"answer:{DISCORD_EVENT}"
```

`tests/test_ha_dispatch.py`, on its own `reply`, `answers_row` and `fake_runner` (ruling 3; `test_a_reply_by_the_discussion_route_is_submitted_as_app_ha_under_the_pseudo_device` keeps its three keys, the copy there carrying no marker):

```python
def test_a_reply_whose_row_keeps_a_capture_is_submitted_with_it_while_the_copy_carries_the_marker(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    set_capabilities(ctx, Capabilities(r1=True, r2=True, handover=True))
    chat, message = reply(ctx, "discussion", binding=DISC)
    mid = message["message_id"]
    with txn(ctx.db):                                                        # as the intake's acceptance captured it
        ctx.db.execute("UPDATE answers SET payload = json_set(payload, '$.shown', ?, '$.shown_kind', 'own_discussion') "
                       "WHERE answer_id = ?", (f"opening:{DISC}", mid))
    event, calls = f"app:ha:iphone:{mid}", []
    ctx.run = fake_runner({"discussion-submit": {"status": "saved", "reason": None, "state": "received",
                                                 "event_id": event, "discussion_id": DISC}}, calls)
    run(submit_turn(ctx, chat, message))
    assert json.loads(calls[0][1]) == {"discussion_id": DISC, "body": "do the second one", "event_id": event,
                                       "shown": f"opening:{DISC}"}
    assert answers_row(ctx, mid)["payload"]["handed_over"] is True          # `answers_row` gives the payload decoded
```

Ruling 3's own proof stands in the same file, among the tests of a reply from a card, on the helpers that accept one: `chat_card`, `submitting` and `replied` (the Reply taps of `tests/test_ha_intake.py` are refusals alone, and that file is not touched). The file's imports gain `blank_message` (`agent_inbox.model`), `put_message` (`agent_inbox.store`) and `Capabilities` (`agent_inbox.copycaps`):

```python
@pytest.mark.parametrize("key,binding,shown,kind", [
    (f"disc:{DISC}", DISC, f"opening:{DISC}", "own_discussion"),
    ("prose:" + "a" * 64, None, "other", "other"),                           # as a declared question's response is
])
def test_a_reply_from_a_notification_captures_the_gateways_own_newest_agent_message(tmp_path, key, binding, shown, kind):
    # Ruling 3 (C7.3): a notification names no message, so the acceptance captures the chat's own newest agent message.
    ctx, posts, chat, buttons = chat_card(tmp_path, route="discussion", binding=DISC)
    submitted = submitting(ctx)
    at = ctx.clock.now() - 60                                                # in the chat a minute before the tap
    stored = blank_message(chat["id"], None, "agent", ts(at))
    stored.update(text="words", binding=binding)
    with txn(ctx.db):
        put_message(ctx.db, stored, at, key, False)
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await replied(c, buttons["reply"], ctx=ctx)
    answer_id = run(go())
    got = answers_row(ctx, answer_id)["payload"]
    assert (got["route"], got["shown"], got["shown_kind"]) == ("discussion", shown, kind)
    assert "handed_over" not in got                                          # the copy here carries no marker: kept, unsent
    assert submitted == [{"discussion_id": DISC, "body": REPLY, "event_id": f"app:ha:iphone:{answer_id}"}]
```

The direct route's case, a payload with neither key, is pinned already by the whole-payload assertion of `test_a_reply_is_johns_message_in_the_chat_by_the_direct_route`, which stands unchanged and must pass unchanged.

Amended: `tests/test_session_chats.py`, the payload that `test_send_again_of_a_discussions_message_is_a_new_turn_of_that_discussion_and_never_the_direct_routes` compares, which becomes `{"route": "discussion", "resend_of": ORIGINAL, "hold_ms": 3000, "shown": "other", "shown_kind": "other"}` (a body without the key in a chat with no agent message; its submit stays three keys); `tests/test_discussion_chat.py`'s `test_payload`, which gains `submit_payload(D, "x", E, "other") == {..., "shown": "other"}` and `"shown" not in submit_payload(D, "x", E)`; `tests/test_foundation.py`, where `"9a8b7c6d5e4f3a2b1c0d9e8f"` joins the values of `test_safe_value_passes_ids_codes_and_counts` and `"9a8b7c6d5e4f3a2b1c0d9e8"` (23) those of `test_safe_value_refuses_everything_else`.

`tests/test_director_line.py` gains, beside `test_the_words_copied_here_are_the_dialog_commits_own`, which stands unchanged and passes at both commits:

```python
@pytest.mark.hera
def test_the_handovers_names_are_the_dialog_commits_own():
    commit = os.environ.get(DIALOG_COMMIT_ENV)
    if not commit or not (CONDUCTOR / ".git").exists():
        pytest.skip(f"needs hera's conductor and {DIALOG_COMMIT_ENV}")
    source = subprocess.run(["git", "-C", str(CONDUCTOR), "show", f"{commit}:director/direct_threads.py"], check=True,
                            capture_output=True, text=True, timeout=30).stdout
    if "APP_HANDOVER" not in source:
        pytest.skip("the commit carries no handover (C8.9)")
    constants = _constants(source)
    assert constants.get("APP_HANDOVER") is True and "turn_shown" in source
    for name in ("INBOX_AFTER_HOLD_SHOWN", "SUPERSEDED", "NOT_THIS_DISCUSSION"):   # their words are the director's
        assert isinstance(constants.get(name), str) and constants[name].strip(), name
    assert constants.get("INBOX_AFTER_HOLD") == INBOX_AFTER_HOLD                   # word for word as at 10abc17 (C8.3)
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_handover.py tests/test_ha_dispatch.py tests/test_discussion_chat.py tests/test_foundation.py -q`
Expected: FAIL (`cannot import name 'SHOWN'`; `submit_payload() takes 3 positional arguments`; the 24-hex id is not a safe value).

- [ ] **Step 3: Implement**

- `executors/discussion.py`: `SHOWN`, `SHOWN_MESSAGE_ID`, `name_of`, `capture`, `handover_of`, `note_held` and `submit_payload` as Produces says. `capture` reads `messages` alone, by `chat_id`, and the named message's `binding` from its stored data.
- `api/chats.py`: `_message_given` returns `shown` as `_shown_given(body)` gives it, checked with the body's shape, before `_hold_ms`; `_resend` checks it right after `resend_id`, before `_hold_ms`, and passes it on. `_accept` and `_accept_resend` merge `capture(db, chat["id"], <discussion>, *shown)` into the payload inside their transaction, only where the route is `discussion`: the discussion is `chat["chat"]["binding"]` for a message and the original's `binding` for a Send again.
- `api/ha.py`, `_reply`: on the route `discussion`, `capture(db, chat_id, chat["chat"]["binding"], False, None)` merged into the payload inside its transaction.
- `executors/discussion.py`, `_carry`: after `writable_copy` and before the `calling` record, `shown = handover_of(ctx.db, message) if copycaps.of(ctx.db).handover else None`, the copy's record as it reads when the submit is made; `_calling(ctx, chat_id, message, now, *, handed_over: bool = False) -> bool` sets `$.handed_over` true on the write's row in the transaction of the `calling` record, so that a submit whose mark cannot be written is not made, as one whose `calling` record cannot be; the launcher's stdin is `submit_payload(..., shown)`.
- `note_held`: one conditional update of the row of `(writer_of(message), message["message_id"])`, `op` `message` or `resend`, setting `$.held_logged` true where `$.handed_over` is true and `$.held_logged` is not; where it changed a row, `log_event("handover.held", chat=chat_id, message=message["message_id"], discussion=message["binding"], kind=<the row's shown_kind>)`.
- `engine._register_chat`: after each `put_message`, where the kept message is John's and its delivery's state is `held_unsent`, `note_held(self.ctx.db, written["id"], kept)`.
- `logrule._LOGGABLE` gains `re.compile(r"[0-9a-f]{24}")`, the director's discussion id (C8.3), so that `discussion` is logged as it stands.

- [ ] **Step 4: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_handover.py tests/test_ha_dispatch.py tests/test_session_chats.py tests/test_discussion_chat.py tests/test_foundation.py tests/test_director_line.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS, the hera-marked test deselected by the second command and skipped by the first while the variable is unset. `tests/test_ha_intake.py` passes unchanged in the second. Any other existing test that compares the whole payload of a message's or a Send again's row on the route `discussion` gains the two keys, and is named in the result.

- [ ] **Step 5: Commit**

```bash
git add gateway/agent_inbox/api/chats.py gateway/agent_inbox/api/ha.py gateway/agent_inbox/executors/discussion.py gateway/agent_inbox/engine.py gateway/agent_inbox/logrule.py gateway/tests/test_handover.py gateway/tests/test_ha_dispatch.py gateway/tests/test_session_chats.py gateway/tests/test_discussion_chat.py gateway/tests/test_foundation.py gateway/tests/test_director_line.py
git commit -S -m "gateway: what the chat showed is captured at acceptance and handed to R2 while the copy carries the handover" -m "$TRAILERS" -- <the same paths>
```

### Task 3: The reader and the shaper: later messages and messages shown after a hold (G-3, first half)

**Files:**
- Modify: `agent_inbox/readers/discussions.py` (`Discussion`, `read_discussions`, a new `Row`), `agent_inbox/shape/chats.py` (`shape_discussion_chat`, a new `row_messages`, the module docstring's source keys)
- Test: `tests/test_chat_rows.py` (new)

**Interfaces:**
- Consumes: `routerstore.read_ro`; `shape.chats._agent_message`, `RETENTION_S`, `_ANSWERED`.
- Produces:
  - `readers.discussions.Row`, frozen: `kind: str` (`later`, a row of `surface_messages`, or `shown`, one of `shown_messages`), `discussion: str`, `digest: str`, `request: str`, `context: str`, `created: float`, `posted: bool` (the row has a receipt, and every receipt of it, the `posts` rows keyed `<kind>:<discussion>:<digest>:<n>`, is `done` with a message id of digits alone).
  - `Discussion.rows: tuple[Row, ...] = ()`, the dataclass's last field: the discussion's rows of both tables, oldest first by `(created, kind, digest)`. `read_discussions(path)` keeps its signature and its pair; the rows are read in its one transaction; a store without `surface_messages`, `shown_messages` or `posts` reads as holding no row of the missing table.
  - `shape.chats.row_messages(discussion: Discussion, turns: list[Turn], now: float) -> list[Row]`: the rows of `discussion` that make a message, oldest first; `turns` are that discussion's.
  - `shape_discussion_chat(..., handover: bool = False)`, a new keyword: with it, each row of `row_messages` is one agent message under the source key `f"{row.kind}:{row.discussion}:{row.digest}"`, and the chat's newest agent message is taken among openings, replies and these.

- [ ] **Step 1: Write the failing tests**

`tests/test_chat_rows.py`:

```python
import dataclasses
import re
import sqlite3
from contextlib import closing

import pytest

from agent_inbox.clock import ts
from agent_inbox.copycaps import Capabilities
from agent_inbox.engine import Engine
from agent_inbox.executors.discussion import stored_message
from agent_inbox.lifecycle import close
from agent_inbox.readers.discussions import Row, read_discussions
from agent_inbox.shape.chats import shape_discussion_chat
from agent_inbox.store import get_item, put_item
from tests import test_engine_withdraw as W
from tests import test_session_chats as chats
from tests.fakes import FakeSources
from tests.helpers import discussion_store_of, make_ctx, make_discussion_db, run, set_capabilities
from tests.test_director_line import (ANSWERED, DISCUSSION, MASKED_TOKEN, NOW, OPENING, SESSION, TZ, app_event,
                                      line_store, read)

# Test helpers
D16, E16, F16 = "0123456789abcdef", "fedcba9876543210", "00112233445566ff"
LATER = "The index is rebuilt. Anything else?"
SHOWN_TEXT = "The flush is in. Shall I rebuild the index now?"
REPEATED = "Append speed it is.  Should the index\nbe rebuilt now?"     # ANSWERED, its white space otherwise
DISC_KEY, TURN_KEY, REPLY_KEY = f"disc:{DISCUSSION}", f"turn:{app_event(0)}", f"reply:{app_event(0)}"

def rows_store(tmp_path, *, later=(), shown=(), posts=(), path=None):
    """`line_store`'s store, one discussion opened at NOW - 3600 under `conv:req-1` and one turn answered ANSWERED at
    NOW - 598 under `conv:req-2`, with rows `(digest, request, context, created)` in each table and receipts
    `(key, state, message)`."""
    path = line_store(tmp_path, [], path=path)
    with closing(sqlite3.connect(path)) as db, db:
        for table, rows in (("surface_messages", later), ("shown_messages", shown)):
            for digest, request, context, created in rows:
                db.execute(f"INSERT INTO {table} VALUES (?,?,?,?,?)", (DISCUSSION, digest, request, context, created))
        for key, state, message in posts:
            db.execute("INSERT INTO posts VALUES (?,?,?,?,?,?,NULL)", (key, "100", "body", state, message, NOW - 1))
    return path

def done(kind, digest, parts=1):
    """The receipts of a post that Discord holds every part of."""
    return [(f"{kind}:{DISCUSSION}:{digest}:{i}", "done", str(1435990000000000100 + i)) for i in range(parts)]

def shaped(path, *, handover=True, now=NOW):
    discussions, turns = read_discussions(path)
    return shape_discussion_chat(SESSION, discussions, turns, session=None, positron_hosts=(), tz=TZ, now=now,
                                 handover=handover)

def row_keys(path, **kw):
    return [key for key, _ in shaped(path, **kw)[1] if key.startswith(("later:", "shown:"))]

def test_a_store_made_before_ar1_reads_as_holding_no_row(tmp_path):
    path = make_discussion_db(tmp_path / "old.sqlite3", [
        {"id": DISCUSSION, "location": "local/ingest-worker-3", "identity": {"session": SESSION}, "context": OPENING,
         "state": "active", "created": NOW - 60.0}], [], r2=True)
    (discussion,), _ = read_discussions(path)
    assert discussion.rows == ()

@pytest.mark.parametrize("posts,posted", [
    ([], False),                                                             # no receipt was ever made
    (done("later", D16), True), (done("later", D16, parts=2), True),
    (done("later", D16) + [(f"later:{DISCUSSION}:{D16}:1", "posting", None)], False),   # one part still on its way
    ([(f"later:{DISCUSSION}:{D16}:0", "done", None)], False),
    ([(f"later:{DISCUSSION}:{D16}:0", "done", "pending")], False),           # an id that is not digits
    (done("later", E16), False), (done("shown", D16), False),                # another row's receipts, the other kind's
])
def test_a_row_is_posted_only_while_every_receipt_of_it_is_done_with_a_digit_id(tmp_path, posts, posted):  # Focus 4
    path = rows_store(tmp_path, later=[(D16, "conv:req-2", LATER, NOW - 300)], posts=posts)
    (discussion,), _ = read_discussions(path)
    assert discussion.rows == (Row("later", DISCUSSION, D16, "conv:req-2", LATER, NOW - 300, posted),)

def test_a_posted_row_is_one_agent_message_under_its_rows_name_and_the_chat_reads_from_the_newest(tmp_path):
    path = rows_store(tmp_path, later=[(D16, "conv:req-2", LATER, NOW - 300)],
                      shown=[(E16, "conv:req-7", SHOWN_TEXT, NOW - 30)], posts=done("later", D16) + done("shown", E16))
    item, messages = shaped(path)
    by_key = dict(messages)
    assert list(by_key) == [DISC_KEY, TURN_KEY, REPLY_KEY, f"later:{DISCUSSION}:{D16}", f"shown:{DISCUSSION}:{E16}"]
    later = by_key[f"later:{DISCUSSION}:{D16}"]
    assert (later["from"], later["via"], later["text"], later["format"], later["at"], later["binding"],
            later["ask"], later["message_id"], later["delivery"]) == (
        "agent", None, LATER, "markdown", ts(NOW - 300), DISCUSSION, "Anything else?", None, None)
    assert (item["since"], item["ask"], item["chat"]["last_agent_at"], item["chat"]["quick_replies"]) == (
        ts(NOW - 30), "Shall I rebuild the index now?", ts(NOW - 30), ["Yes", "No"])

def test_without_the_marker_no_row_is_shown(tmp_path):                       # Review Focus 3
    path = rows_store(tmp_path, later=[(D16, "conv:req-2", LATER, NOW - 300)], posts=done("later", D16))
    item, messages = shaped(path, handover=False)
    assert [key for key, _ in messages] == [DISC_KEY, TURN_KEY, REPLY_KEY] and item["since"] == ts(NOW - 598)

@pytest.mark.parametrize("digest,created,state", [
    (D16, NOW - 300, None), (D16, NOW - 300, "posting"),                     # Discord holds nothing of it, or not all
    (D16, NOW - 31 * 86400, "done"),                                         # older than 30 days
    ("0123", NOW - 300, "done"),                                             # a digest out of its form names no message
])
def test_a_row_that_discord_does_not_hold_or_that_is_too_old_or_out_of_form_makes_no_message(tmp_path, digest, created,
                                                                                             state):
    posts = [] if state is None else [(f"later:{DISCUSSION}:{digest}:0", state,
                                       "1435990000000000100" if state == "done" else None)]
    assert row_keys(rows_store(tmp_path, later=[(digest, "conv:req-2", LATER, created)], posts=posts)) == []

@pytest.mark.parametrize("native,context,makes", [   # `native`, since `request` is pytest's own fixture
    ("conv:req-2", REPEATED, False),                 # the reply's request and its words, folded: the chat's last again
    ("conv:req-9", REPEATED, True),                  # the same words under another request
    ("conv:req-2", "Rebuilt. Anything else?", True), # other words under the same request
])
def test_an_equal_shown_row_makes_no_message(tmp_path, native, context, makes):                        # ruling 7
    path = rows_store(tmp_path, shown=[(E16, native, context, NOW - 30)], posts=done("shown", E16))
    assert (row_keys(path) == [f"shown:{DISCUSSION}:{E16}"]) is makes

def test_the_message_before_a_shown_row_is_the_newest_of_its_discussion_and_only_shown_rows_collapse(tmp_path):
    a, b, c = "a" * 16, "b" * 16, "c" * 16
    path = rows_store(tmp_path,
                      later=[(D16, "conv:req-2", ANSWERED, NOW - 400),       # a later row that repeats the reply: shown
                             (F16, "conv:req-5", LATER, NOW - 300)],
                      shown=[(b, "conv:req-5", LATER, NOW - 250),            # the later row before it again: none
                             (a, "conv:req-1", OPENING, NOW - 200),          # the opening's words, but F16 is before it
                             (c, "conv:req-1", OPENING, NOW - 100)],         # the shown row before it, which made one: none
                      posts=done("later", D16) + done("later", F16) + done("shown", a) + done("shown", b) + done("shown", c))
    assert row_keys(path) == [f"later:{DISCUSSION}:{D16}", f"later:{DISCUSSION}:{F16}", f"shown:{DISCUSSION}:{a}"]

def test_a_row_takes_the_place_its_making_gives_it_and_a_reply_the_place_of_its_send(tmp_path):
    # A later row made before the reply's send, though Discord took its post after it: the chat's newest is the reply.
    path = rows_store(tmp_path, later=[(D16, "conv:req-1", LATER, NOW - 700)], posts=done("later", D16))
    item, messages = shaped(path)
    assert dict(messages)[f"later:{DISCUSSION}:{D16}"]["at"] == ts(NOW - 700)
    assert (item["since"], item["ask"]) == (ts(NOW - 598), "Should the index be rebuilt now?")

def test_a_rows_words_are_sanitized_and_compared_as_the_director_wrote_them(tmp_path):
    leaked = f"The token is {MASKED_TOKEN}. Use it?"
    path = rows_store(tmp_path, later=[(D16, "conv:req-5", leaked, NOW - 300)],
                      shown=[(E16, "conv:req-5", leaked, NOW - 30)], posts=done("later", D16) + done("shown", E16))
    item, messages = shaped(path)
    assert row_keys(path) == [f"later:{DISCUSSION}:{D16}"] and MASKED_TOKEN not in repr(item) + repr(messages)
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_chat_rows.py -q`
Expected: FAIL (`cannot import name 'Row'`).

- [ ] **Step 3: Implement**

- `readers/discussions.py`: `Row`, and `Discussion.rows`. `read_discussions` learns from `sqlite_master`, inside its transaction, which of the three tables the store has; reads each of the two row tables it has; reads of `posts`, where it is there, `key`, `state` and `message` of the rows whose key begins `later:` or `shown:`, and nothing else of the table; groups the receipts by the key less its last `:<n>`; and gives each discussion its rows.
- `shape/chats.py`, `row_messages`: a row counts where it is `posted` and its digest is 16 lowercase hex, and one whose `created` is before `now - RETENTION_S` is left out of what is returned (the cut is made at the end, and the message before a shown row is judged whatever its age, with `turns` uncut: S3 of the whole-branch review). A `shown` row that counts makes none where its `request` and its `context`, white space folded (`" ".join(text.split())`), are those of the message before it: the newest, at or before the row's `created`, among the discussion's opening (at `discussion.created`, its request `discussion.request`, its words `discussion.context`), each reply the shaper makes of `turns` (at the turn's `sent_at`, else its `created`; `turn.request`; `turn.result`), each `later` row that counts, and each `shown` row before it that made a message. Texts are compared as the director wrote them, before the sanitizer. Only `shown` rows collapse.
- `shape_discussion_chat`: with `handover`, for each discussion of `ordered` and each row of `row_messages`, `_agent_message(chat_id, row.created, sanitize(row.context), row.discussion)` appended to `messages` under its key, after the turns', and to `agent` with its time, so that `since`, `ask`, the chips, `last_agent_at` and the risk are read from the newest of all. The docstring names the two keys and C8.3's block.

- [ ] **Step 4: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_chat_rows.py tests/test_chat_shape.py tests/test_director_line.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS; every existing shape test passes unchanged, `handover` defaulting to false.

- [ ] **Step 5: Commit**

```bash
git add gateway/agent_inbox/readers/discussions.py gateway/agent_inbox/shape/chats.py gateway/tests/test_chat_rows.py
git commit -S -m "gateway: a later message and a message shown after a hold are read with their receipts and shaped as the chat's own" -m "$TRAILERS" -- <the same paths>
```

### Task 4: The engine and rule 5: when a row is shaped, registered, brought back and counted (G-3, second half)

**Files:**
- Modify: `agent_inbox/engine.py` (`_register_chats`, `_register_chat`), `agent_inbox/withdrawal.py` (`_chat_read`, the module docstring's rule 5)
- Test: `tests/test_chat_rows.py`, `tests/test_declared_leave.py` (one test, of code that does not change)

**Interfaces:**
- Consumes: `Discussion.rows`, `Row`, `row_messages`, `shape_discussion_chat(..., handover=)` (Task 3); `copycaps.of(db).handover` (Task 1).
- Produces: no new name. The engine shapes with `handover=copycaps.of(self.ctx.db).handover` and keeps that value in the chat's `read`; a discussion counts toward its session's chat by its creation, its newest turn or, with the marker, the newest row of `row_messages`; a row's message notes the chat for rule 5's return only where its `at` is the shaped chat's `chat.last_agent_at`; rule 5's `known` takes the `request` of every row of the chat's discussions, posted or not, while the copy carries the marker.

- [ ] **Step 1: Write the failing tests**

`tests/test_chat_rows.py`, continued:

```python
CHAT_ID = f"chat:{SESSION}"
HANDOVER = Capabilities(r1=True, r2=True, handover=True)

def rows_ctx(tmp_path, *, handover=True, **rows):
    """`tests.test_session_chats.setup`'s context over `rows_store`'s store, and an engine that has read nothing."""
    ctx, _ = chats.setup(tmp_path)
    store = discussion_store_of(ctx.cfg, tmp_path)
    store.unlink()
    rows_store(tmp_path, path=store, **rows)
    if handover:
        set_capabilities(ctx, HANDOVER)
    return ctx, store, Engine(ctx, None)

def post_done(store, key):
    with closing(sqlite3.connect(store)) as db, db:
        db.execute("UPDATE posts SET state = 'done', message = '1435990000000000200' WHERE key = ?", (key,))

def keys(ctx):
    return [row["source_key"] for row in ctx.db.execute(
        "SELECT source_key FROM messages WHERE chat_id = ? ORDER BY at, seq", (CHAT_ID,))]

def test_a_rows_message_joins_the_chat_at_the_first_tick_that_reads_its_last_receipt_done(tmp_path):   # Review Focus 4
    key = f"later:{DISCUSSION}:{D16}"
    ctx, store, engine = rows_ctx(tmp_path, later=[(D16, "conv:req-2", LATER, NOW - 300)],
                                  posts=[(key + ":0", "done", "1435990000000000100"), (key + ":1", "posting", None)])
    read(ctx, engine, store, NOW)
    before = get_item(ctx.db, CHAT_ID)
    assert key not in keys(ctx) and before["ask"] == "Should the index be rebuilt now?"
    post_done(store, key + ":1")
    read(ctx, engine, store, NOW + 5)
    stored, after = stored_message(ctx.db, key), get_item(ctx.db, CHAT_ID)
    assert keys(ctx)[-1] == key and re.fullmatch(r"m-[1-9][0-9]*", stored["message_id"]) and stored["rev"] == 1
    assert (after["ask"], after["since"]) == ("Anything else?", ts(NOW - 300))
    assert after["display_digest"] != before["display_digest"]              # a notification of the earlier ask is refused
    read(ctx, engine, store, NOW + 10)
    assert stored_message(ctx.db, key)["seq"] == stored["seq"]              # stored once

def test_the_marker_gained_shapes_the_chat_again_and_the_marker_lost_takes_no_stored_message_away(tmp_path):
    key = f"later:{DISCUSSION}:{D16}"
    ctx, store, engine = rows_ctx(tmp_path, handover=False, later=[(D16, "conv:req-2", LATER, NOW - 300)],
                                  posts=done("later", D16))
    read(ctx, engine, store, NOW)
    assert key not in keys(ctx)
    set_capabilities(ctx, HANDOVER)
    read(ctx, engine, store, NOW + 5)                                       # the store did not move: the marker did
    assert key in keys(ctx)
    set_capabilities(ctx, Capabilities(r1=True, r2=True))
    read(ctx, engine, store, NOW + 10)
    assert key in keys(ctx) and get_item(ctx.db, CHAT_ID)["ask"] == "Should the index be rebuilt now?"

def test_a_rows_message_brings_the_chat_back_only_when_it_is_the_chats_newest_agent_message(tmp_path):  # Review Focus 5
    old, new = f"later:{DISCUSSION}:{D16}", f"shown:{DISCUSSION}:{E16}"
    ctx, store, engine = rows_ctx(tmp_path, later=[(D16, "conv:req-1", LATER, NOW - 700)],
                                  shown=[(E16, "conv:req-7", SHOWN_TEXT, NOW - 30)],
                                  posts=[(old + ":0", "posting", None), (new + ":0", "posting", None)])
    read(ctx, engine, store, NOW)
    put_item(ctx.db, close(get_item(ctx.db, CHAT_ID), "done_for_now", "done_for_now", NOW + 1, TZ), NOW + 1, ctx.tag_key)
    post_done(store, old + ":0")
    read(ctx, engine, store, NOW + 5)       # a row from before the chat's last message: its own place, nothing back
    assert old in keys(ctx) and get_item(ctx.db, CHAT_ID)["state"] == "done_for_now"
    post_done(store, new + ":0")
    read(ctx, engine, store, NOW + 10)
    back = get_item(ctx.db, CHAT_ID)
    assert (back["state"], back["stream"] is not None, back["since"]) == ("open", True, ts(NOW - 30))

@pytest.mark.parametrize("handover,state,registered", [(True, "done", True), (True, "posting", False),
                                                       (False, "done", False)])
def test_a_discussion_past_30_days_counts_by_the_newest_of_its_rows_that_make_a_message(tmp_path, handover, state,
                                                                                        registered):
    key = f"later:{DISCUSSION}:{D16}"
    ctx, store, engine = rows_ctx(tmp_path, handover=handover, later=[(D16, "conv:req-1", LATER, NOW - 86400)],
                                  posts=[(key + ":0", state, "1435990000000000100" if state == "done" else None)])
    with closing(sqlite3.connect(store)) as db, db:     # a surface 40 days old, with no turn since
        db.execute("UPDATE discussions SET created = ?", (NOW - 40 * 86400,))
        db.execute("DELETE FROM turns")
    read(ctx, engine, store, NOW)
    assert (get_item(ctx.db, CHAT_ID) is not None) is registered
    assert keys(ctx) == ([DISC_KEY, key] if registered else [])

@pytest.mark.parametrize("handover,posted,observed,state", [
    (True, True, "native:r9", "open"),                  # a later message's request, which no discussion and no turn owns
    (True, False, "native:r9", "open"),                 # counted before Discord holds its post too
    (True, True, "native:r8", "resolved_elsewhere"),    # a request that no row has: the pane's
    (False, True, "native:r9", "resolved_elsewhere"),   # without the marker no row counts, as at 10abc17
])
def test_rule_5_counts_the_request_of_every_row_while_the_copy_carries_the_marker(tmp_path, handover, posted, observed,
                                                                                  state):                # Review Focus 5
    ctx = make_ctx(tmp_path)
    if handover:
        set_capabilities(ctx, HANDOVER)
    row = Row("later", W.DISCUSSION.id, D16, "native:r9", "One more thing.", W.T0 - 100, posted)
    discussion = dataclasses.replace(W.DISCUSSION, rows=(row,))
    turns = [W.turn("1435990000000000000", W.T0 - 3000, "native:r2")]

    def sources(now, seen=None):
        read = {"outcome": "pending", "state": {"observed_request_id": seen}, "pending_questions": []}
        return FakeSources(now=now, router_rows=[], stewards={}, discussions=([discussion], turns),
                           question=None if seen is None else read)
    engine = Engine(ctx, sources(W.T0))
    run(engine.tick())                                  # the chat's first sight: no read yet
    engine.sources = sources(W.slot_after(W.CHAT, W.T0), observed)
    run(engine.tick())
    item = get_item(ctx.db, W.CHAT)
    assert item["state"] == state and (state == "open" or item["reason"]["code"] == "answered_in_pane")
```

(`W` is `tests.test_engine_withdraw`, imported as a module, since its `DISCUSSION` and `CHAT` are other values than this file's; `chats` is `tests.test_session_chats`.)

`tests/test_declared_leave.py` gains one test, beside `test_what_was_declared_on_a_chat_ends_four_ways`, on `tests/test_declared_chat.py`'s `accepted_chat`, which the file imports already with `stood`, `tick_at`, `verdict_of`, `SAID` and `CHAT`. C8.12's sentence on the routes by which the declared response reaches its chat again names, since 5272e99, a later message's and a shown message's row, told by its words. `declared._come_again` reads every source but the direct route's reply by its words already, so no code changes and this test is green as it is written: it pins the sentence, and its second and third cases are its control.

```python
@pytest.mark.parametrize("kind,text,ended", [
    ("later", SAID, None),                                       # the declared response, as a later message's row
    ("shown", "Two are free.  Which host should\ntake the canary?", None),     # as a shown row's, its white space otherwise
    ("later", "On it.", CTX_NOW + 20),                           # other words: the agent's next message
])
def test_a_row_that_repeats_a_declared_response_ends_nothing_declared_on_the_chat(tmp_path, kind, text, ended):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")     # said at CTX_NOW + 4, accepted at + 5
    discussion, key = "9a8b7c6d5e4f3a2b1c0d9e8f", f"{kind}:9a8b7c6d5e4f3a2b1c0d9e8f:0123456789abcdef"
    row = {**blank_message(CHAT, None, "agent", ts(CTX_NOW + 8)), "text": text, "binding": discussion}
    put_message(ctx.db, row, CTX_NOW + 8, key, False)            # as the engine stores a row's message (C8.3)
    stood(sources); tick_at(ctx, engine, sources, CTX_NOW + 20)
    assert newest_message(ctx.db, CHAT, "agent")[0] == key       # the chat's newest agent message is the row's
    assert verdict_of(ctx, made["id"])["ended_at"] == ended
    assert get_item(ctx.db, CHAT)["shape"] == ("declared" if ended is None else "derived")
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_chat_rows.py tests/test_declared_leave.py -q`
Expected: FAIL: no row's message is stored, since the engine shapes without the marker; the 40-day discussion is not registered; rule 5 closes the chat in its first two cases. `tests/test_declared_leave.py` passes whole, the new test with it: if one of its three cases fails, `_come_again` does not read a row's message as C8.12 now words it, which is a finding to report and not a change this task makes.

- [ ] **Step 3: Implement**

- `engine._register_chat`: `handover = copycaps.of(self.ctx.db).handover`, passed to the shaper and added to `read`, so that a marker gained or lost shapes the chat again; a row gained and a receipt that moves already change `read`, the rows standing on each `Discussion`. A kept agent message whose source key begins `later:` or `shown:` is noted in `_new_agent_messages` only where its `at` equals the shaped item's `chat.last_agent_at`; every other agent message is noted as today. (Amended by the fix wave, the parked finding of this task and ruling 22: only where it is then the chat's newest agent message as the store holds it, of any source, and the shaped item reads from that message, `engine._reading_newest`.)
- `engine._register_chats`: with the marker, the test of a discussion's 30 days takes one term more, the `created` of the newest row of `row_messages(discussion, by_discussion.get(discussion.id, []), snap.now)`. Its docstring says so, with C8.3.
- `withdrawal._chat_read`: after the re-read, `known` also takes `row.request` for each row of each discussion of `mine`, while `copycaps.of(self.ctx.db).handover`. `_unjudged` stays as it is.

- [ ] **Step 4: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_chat_rows.py tests/test_declared_leave.py tests/test_engine_withdraw.py tests/test_engine_register.py tests/test_session_chats.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add gateway/agent_inbox/engine.py gateway/agent_inbox/withdrawal.py gateway/tests/test_chat_rows.py gateway/tests/test_declared_leave.py
git commit -S -m "gateway: a row joins its chat once Discord holds it, returns the chat only as its newest message, and counts in rule 5" -m "$TRAILERS" -- <the same paths>
```

### Task 5: Mark unread does not bring back an `ask:` item whose declaration has ended (ruling 11)

**Files:**
- Modify: `agent_inbox/api/writes.py` (`_markable`, `_apply_unread`, the module docstring's sentence on an unread)
- Test: `tests/test_declared_leave.py`

**Interfaces:**
- Consumes: `declared.standing(db, item_id)`, which `api/writes.py` imports already; `tests/test_declared_leave.py`'s `accepted_ask`, `ask_item`, `stood`, `moved`, `tick_at`, `GONE`, `verdict_of`, and the file's own way of posting a call to an item.
- Produces: no new name. An unread of an `ask:` item on which no declaration stands is 409 `item_changed` at the call, and an unread held when the declaration ends leaves the item marked read at the hold's end, logged `unread.declaration_ended` with `target` alone.

- [ ] **Step 1: Write the failing tests**

```python
def ended_and_marked_read(tmp_path):
    """An `ask:` item marked read whose declaration then ended, its session having moved on (C8.12)."""
    ctx, engine, sources, spool, made = accepted_ask(tmp_path, fleet=True)
    stood(sources)
    read, at = mark_read(ask_item(ctx, made), CTX_NOW + 6, ctx.cfg.tz, noise=False)
    put_item(ctx.db, read, CTX_NOW + 6, ctx.tag_key); set_return_at(ctx.db, read["id"], at)
    moved(sources, GONE); tick_at(ctx, engine, sources, CTX_NOW + 30)
    assert ask_item(ctx, made)["state"] == "marked_read" and verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 30
    return ctx, made

def test_mark_unread_of_an_ask_item_whose_declaration_has_ended_is_item_changed(tmp_path):
    ctx, made = ended_and_marked_read(tmp_path)
    status, body = read_call(ctx, "ask:" + made["id"], {"read": False, "reason": None, "hold_ms": 0})
    assert (status, body["error"]["code"]) == (409, "item_changed")
    assert ask_item(ctx, made)["state"] == "marked_read" and ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0

def test_an_unread_held_when_the_declaration_ends_leaves_the_item_marked_read(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, made = ended_and_marked_read(tmp_path)
    run(_apply_unread(ctx, {"target": "ask:" + made["id"]}))                 # the hold falls due after the end
    assert ask_item(ctx, made)["state"] == "marked_read"
    assert [(e["event"], e["target"]) for e in events(caplog) if e["event"].startswith("unread.")] == [
        ("unread.declaration_ended", "ask:" + made["id"])]
```

(`read_call` is `POST /v1/items/{id}/read` posted as the file posts an answer, by `answer_call`'s way, giving `(status, body)`: added beside it if the file has none.) `test_an_ask_item_marked_unread_has_no_reply_and_its_sessions_chat_again` stands unchanged: its declaration stands.

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_declared_leave.py -q`
Expected: FAIL (202 where 409 is expected; the item reads `open` after the applier).

- [ ] **Step 3: Implement, or drop**

`_markable`: for an unread, after the test of `marked_read`, an item whose id begins `ask:` and for which `standing(db, item["id"])` is `None` raises `GatewayError("item_changed")`. `_apply_unread`: the same guard, logged, the item left as it is.

**How the implementer decides that it is contained** (ruling 11): it is, while the change is these two functions of `api/writes.py` and the two tests above, and the whole suite but the fleet's passes with no other test amended. Where making them pass needs a change in any other module, or changes what any other existing test expects, the implementer takes his uncommitted edits of this task back out, by `git restore -- gateway/agent_inbox/api/writes.py gateway/tests/test_declared_leave.py` from the worktree's root and nothing else (Task 4's test in that file is committed by then and stays; an edit he made to any other file is taken out by naming that file the same way, and `git status --short` then shows nothing of this task), commits nothing, and reports `dropped` with what it would have needed; the coordinator then takes C3.3's and C8.12's sentences out again.

- [ ] **Step 4: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_declared_leave.py tests/test_item_writes.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add gateway/agent_inbox/api/writes.py gateway/tests/test_declared_leave.py
git commit -S -m "gateway: Mark unread leaves an ask item marked read once its declaration has ended" -m "$TRAILERS" -- <the same paths>
```

### Task 6: The launcher stands Discord in: sockets refused, settings fixed, `api` replaced; `dev-bind`'s main-channel surface; `dev-later` (F-1, first half)

**Files:**
- Modify: `launcher.py` (`main`, `run_dev_bind`, `DEV_ONLY`, `SUBCOMMANDS`, the module docstring; new `refuse_sockets`, `stand_in_discord`, `stand_in_api`, `run_dev_later`)
- Test: `tests/test_devfleet.py`, `tests/helpers.py` (`fake_home`, `RECORDER`, `recorded`)

**Interfaces:**
- Consumes: the copy's `direct_threads.save`, `publish`, `connect`; `notify_discord.CONFIG`, `settings` (read-only knowledge of 10abc17, Step 1).
- Produces, in `launcher.py`:
  - `DEV_ONLY = ("init-stores", "dev-register", "dev-bind", "dev-later", "dev-scan", "dev-tick")`.
  - `REFUSED_SOCKET = "refused: a development subcommand opens no socket"`.
  - `refuse_sockets() -> None`: from then on in this process, every audit event of the `socket` module but `socket.gethostname` raises `OSError(REFUSED_SOCKET)`, and `urllib.request.urlopen` is a function that raises the same.
  - `STAND_IN_SETTINGS = {"channel_id": "100", "user_id": "200", "guild_id": "300", "bot_token": "development"}`, `STAND_IN_BOT = "400"`, `NO_CONFIG = "no-discord-config.toml"`, `DISCORD_EPOCH_MS = 1420070400000`.
  - `stand_in_api(method: str, path: str, payload=None) -> dict | list`: C8.7's three answers, a `ValueError` for anything else.
  - `stand_in_discord(data: Path, direct_threads, notify_discord) -> None`: `direct_threads.api = stand_in_api`; and where the copy holds `notify_discord` (the module given is not `None`), its `CONFIG` pointed at `data / NO_CONFIG` and its `settings` replaced by a function that returns a copy of `STAND_IN_SETTINGS`. The module is the one that the launcher imported itself from the copy (`main`, Step 4), never one looked for in `sys.modules`: the stand-in does not depend on which of the copy's files imports `notify_discord`, nor on whether it does so at its top or inside a function.
  - `dev-bind`'s stdin takes `surface` (`thread`, the default, or `channel`) and `human`; `dev-later`'s is `{"where", "identity", "context", "request", "human"}` and its stdout `{"discussion_id", "digest"}`.
- Produces, in `tests/helpers.py`:
  - `fake_home(tmp_path: Path) -> tuple[Path, Path]`: `(home, canary)`, the canary `home/.config/agent-deck/config.toml` holding `[conductor.discord]` with `channel_id = "999"`, `user_id = "998"`, `bot_token = "canary"`.
  - `RECORDER: str`, a program for `python -I -B -c`: it opens `sys.argv[1]` for appending, adds an audit hook that writes one JSON line `[event, str(args[0]) if args else None]` for each `open` event and each event that begins `socket.`, sets `sys.argv = sys.argv[2:]`, and runs `sys.argv[0]` as `__main__` (`runpy.run_path`). Its hook is added first, so it sees an event before the launcher's refuses it.
  - `recorded(python, code: Path, data: Path, sub: str, payload: dict | None, home: Path, env: dict | None = None) -> tuple[subprocess.CompletedProcess, list[list]]`: the launcher's `sub` run under `RECORDER` with `HOME` at `home` (over `env`, else `os.environ`), and the events it wrote. It adds nothing but `HOME`: a caller that runs a real copy gives it, as `env`, the development gateway's whole launch environment, `development_env(cfg)` and the development `PATH` as `launch.call_launcher` makes it (`launch._development_path`), so that the copy's `agent-deck` is the fleet's stand-in (Task 8). The stub copies of this task and the next call no `agent-deck` under it and take the test's own environment.

- [ ] **Step 1: The check of ruling 10, before anything is written** (no commit; its result opens the task's report)

By reading, from git objects alone (`git -C /Users/johnw/Products/agent-inbox-director-changes show <id>:director/<file>`), at 10abc17, at the tip of `work/agent-inbox-handover` once it exists, and at the conductor's main (b464bd5, whose 396a1fc touched `show_current` and `_advance`): for each development subcommand, the functions of the copy that it runs, and whether any of them reaches `notify_discord.settings`, `notify_discord.CONFIG`, `urllib.request.urlopen`, a socket, a model endpoint, or a subprocess that could. The planner's reading at 10abc17, which this step confirms or corrects:

| Subcommand | What it runs of the copy | What that reaches |
|---|---|---|
| `init-stores` | `discord_qna.connect`, `direct_threads.connect` | nothing |
| `dev-register`, `dev-scan` | `discord_qna.register` | nothing: it reads no settings; `publish`, `sync_statuses` and `answer` do, and none is called |
| `dev-bind`, `dev-later` | `direct_threads.save`, `publish` | `discord.settings()` (`publish`, `post`); `api` with `POST /channels/<id>/messages`, and from a receipt left `posting`, `GET /users/@me` and `GET /channels/<id>/messages?limit=100`; `destination` returns at once for the parent channel |
| `dev-tick` | `direct_threads.tick`: `_advance`, `outcome`, `hold_app_turn`, `show_pending`, `show_current`, `post` | `discord.settings()`; `api` as above; `agent-deck` and `tmux` as subprocesses, which in development are the fleet's stand-ins; `python3 -I -c` over `thread_transcript.py`, which reads a transcript |

The same reading is made, at each of those commits, of the three subcommands that run everywhere and that the fleet and every test of Task 8 run many times with nothing stood in (C8.7). At the director's tip `submit_main` and `submit` are new code:

| Subcommand | What it runs of the copy | What that reaches |
|---|---|---|
| `identity` | the launcher's `listed_row` (`monitor_sessions.load_json_cmd`, `listify`, `id_of`); `direct_threads.identity_for`: `discord_qna.Live.pane`, and `Live.capture` for a Pi session | `agent-deck list --json` and `tmux` as subprocesses, the fleet's stand-ins in development; no settings, no `api` |
| `discussion-submit` | `direct_threads.submit_main`, `submit`, `connect` | the discussion store alone |
| `transcript` | `direct_threads.transcript`: `discord_qna.Live.validate`, `Live.command` | `agent-deck` and `tmux` as subprocesses; `python3 -I -c` over `thread_transcript.py`; no settings, no `api` |

If any of the three reaches `notify_discord.settings`, `notify_discord.CONFIG`, `direct_threads.api` or a socket at any commit read, stop and report it: they are not stood in, and Task 8's recorder then runs `identity` and `discussion-submit` as a tripwire on the copy itself.

Named by ruling 17, and found out of reach: the model endpoints of `command_judge.py` and `turn_reader.py` are called from `monitor_sessions.py`'s scanner alone, which no development subcommand runs (`dev-scan` calls `discord_qna.register` and nothing of `monitor_sessions` but its `STATE`); `monitor_sessions.py`'s run of `notify_discord.py` as a subprocess is in the scanner's delivery, which none runs either; at 10abc17 `discord_qna.py` does not import `command_judge`. No module of the copy imports `asyncio`, whose event loop needs a socket pair. 396a1fc's `refresh_terminal` adds no call of `api`.

By a unit run of two probes, given here whole (74 lines together), since the planning session's scratch is no part of the worktree. Each is written to a file in the implementer's own scratch, never into the worktree, and run with `-I -B`: by the gateway's `.venv/bin/python`, and the first once more by the conductor venv's interpreter, `~/.local/share/agent-deck/conductor/venv/bin/python3`, under which the launcher runs (the interpreter alone is run, as every hera-marked test runs it; the probes read and run nothing of the conductor's tree). Their output is what the planner's own runs gave, and this step reproduces it or stops.

The hook's probe, `hook_probe.py`. It names loopback alone, so that a hook that failed reaches nothing:

```python
import sys

SEEN = []

def refuse(event, args):
    if event.startswith("socket.") and event != "socket.gethostname":
        SEEN.append(event)
        raise OSError("refused: a development subcommand opens no socket")

sys.addaudithook(refuse)

import socket, ssl, urllib.request, http.client, subprocess, sqlite3, tempfile, json, time, uuid

def tried(what, call):
    try:
        call()
    except OSError as error:
        return (what, type(error).__name__, isinstance(error, OSError))
    except Exception as error:
        return (what, "OTHER", type(error).__name__)
    return (what, "opened")

print(tried("socket", lambda: socket.socket()))
print(tried("socketpair", lambda: socket.socketpair()))
print(tried("create_connection", lambda: socket.create_connection(("127.0.0.1", 9), timeout=1)))
print(tried("getaddrinfo", lambda: socket.getaddrinfo("localhost", 80)))
print(tried("urlopen", lambda: urllib.request.urlopen("http://127.0.0.1:9/", timeout=1)))
print(tried("https", lambda: urllib.request.urlopen("https://127.0.0.1:9/", timeout=1)))
print("hostname ok", bool(socket.gethostname()))
print("subprocess", subprocess.run(["/usr/bin/true"]).returncode)
print("uuid4", len(str(uuid.uuid4())))
with tempfile.TemporaryDirectory() as d:
    db = sqlite3.connect(d + "/x.sqlite3"); db.execute("create table t (a)"); db.close()
print("sqlite ok")
print(sorted(set(SEEN)))
```

Expected, eleven lines: `('socket', 'OSError', True)`, `('socketpair', 'OSError', True)`, `('create_connection', 'OSError', True)`, `('getaddrinfo', 'OSError', True)`, `('urlopen', 'URLError', True)` and `('https', 'URLError', True)`, each an `OSError` or a class of it and none `opened`; then `hostname ok True`, `subprocess 0`, `uuid4 36` and `sqlite ok`; then the events refused, `['socket.__new__', 'socket.getaddrinfo']`. The imports of `ssl`, `urllib.request` and `http.client` succeed under the hook. So the stand-in can be made closed without replacing `socket.socket`.

The transcript's probe, `transcript_probe.py`, which takes one argument, a directory of the implementer's scratch that holds `thread_transcript.py` as `git -C /Users/johnw/Products/agent-inbox-director-changes show <commit>:director/thread_transcript.py` gives it. It calls two private functions of that file, `thread_transcript._records(data, 0, 10000)` and `thread_transcript._question_claude(parsed, THREAD)`, with records in the shape that the fixture transcripts have (`devfleet/talkback.py`), so it is run at each commit that this step reads, the file taken anew each time; where a commit has renamed either function or changed what it returns, the implementer follows the file, keeps the four questions the probe asks, and says so in his result:

```python
import json, sys, uuid
sys.dont_write_bytecode = True
sys.path.insert(0, sys.argv[1])
import thread_transcript as t

THREAD = "11111111-1111-4111-8111-111111111111"
def rec(kind, message, parent, **more):
    return {"type": kind, "uuid": str(uuid.uuid4()), "parentUuid": parent, "sessionId": THREAD, "isSidechain": False,
            "timestamp": "2026-11-14T00:00:00.000Z", "message": message, **more}
def user(text, parent, **more):
    return rec("user", {"role": "user", "content": text}, parent, **more)
def assistant(text, parent):
    return rec("assistant", {"role": "assistant", "id": "msg_" + uuid.uuid4().hex, "type": "message",
                             "content": [{"type": "text", "text": text}], "stop_reason": "end_turn"}, parent)

def read(records):
    data = "".join(json.dumps(r) + "\n" for r in records).encode()
    parsed, cursor = t._records(data, 0, 10000)
    m, mid, pending = t._question_claude(parsed, THREAD)
    return {"request": m["request"], "human": m.get("human"), "finished": m.get("finished"), "content": m.get("content")}

request = user("Which constraint should the ledger keep?", None)
response = assistant("Append speed or file size?", request["uuid"])
base = [request, response]
print("fixture     ", read(base)["request"] == request["uuid"], read(base)["human"] == request["uuid"], read(base)["content"])
later = assistant("One more thing: the index is rebuilt.", response["uuid"])
got = read(base + [later])
print("later       ", got["request"] == request["uuid"], got["human"] == request["uuid"], got["finished"], got["content"])
# after a worker's send: a prompt typed by agent-deck's stand-in, its reply, then a later response
prompt = user("John replied in the agent inbox for this session.\n\nQuestion/context:\nx\n\nJohn:\nAppend speed most.", response["uuid"])
reply = assistant("Append speed it is.", prompt["uuid"])
later2 = assistant("And the flush on stop is in.", reply["uuid"])
got = read(base + [prompt, reply, later2])
print("after a turn", got["request"] == prompt["uuid"], got["human"] == prompt["uuid"], got["finished"], got["content"])
# a task notification before the later response: the observed request is no human's
note = user("<task-notification>done</task-notification>", reply["uuid"], origin={"kind": "task-notification"})
later3 = assistant("The background job ended; nothing else changed.", note["uuid"])
got = read(base + [prompt, reply, note, later3])
print("after a note", got["request"] == note["uuid"], got["human"] == prompt["uuid"], got["finished"], got["content"])
```

Expected, four lines, each beginning with its label and `True True`: `fixture` followed by the response's text, and `later`, `after a turn` and `after a note` each followed by `True` and the response's text. A response appended with no prompt before it reads `completed`, its body that response alone, and both `observed_request_id` and `human_request_id` are the newest prompt's record: the fixture's own request before any turn, a turn's own prompt after one. Only a record that John did not type, as a task notification, parts the two. So in the fleet a later message always stands under a request that the chat knows.

The baseline for Task 8, made here before anything of this task is written, on the worktree as Task 5 left it: `AGENT_INBOX_DIALOG_COMMIT=10abc17e705dd4bc5f71e6e306f693fd80843f75 env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_e2e_dialog.py tests/test_director_line.py tests/test_devfleet.py tests/test_e2e.py tests/test_e2e_2d.py tests/test_e2e_fleet.py -q -rs`. Its summary is kept in the task's result, test by test for every one that did not pass (skipped with its reason, failed with its name and its failure's last line): Tasks 6 and 7 change the launcher under every development subcommand, and Task 8's run at 10abc17 is read against this one. A test that fails here fails before this task and is reported as it is, not repaired.

**If the check fails** (a development subcommand reaches a model endpoint or starts `notify_discord.py`, or the hook cannot close the conductor venv's interpreter): stop and report; nothing below is built as written. The fallback is ruling 10's: `dev-bind` with `surface` `channel` and `dev-later` write the rows themselves (`discussions` `active`, `surfaces` `channel`, `request_owners`, `surface_messages`, and one `posts` receipt `done` for each part under a stand-in id) and never call the copy's `publish`; `dev-tick` runs with `direct_threads.post` replaced by a function that writes the receipt; the socket refusal and the settings stand-in stay; and C8.7's stand-in bullet and C4.6's block need the fallback's text, which is the coordinator's.

- [ ] **Step 2: Write the failing tests**

`tests/test_devfleet.py`. `DEV_ONLY` there, and the parameters of `test_launcher_refuses_dev_commands_on_live_data`, gain `dev-later`. A copy that tries what no development subcommand may, `CHANNEL_STUBS`, extends `DEV_STUBS` to this description (its body is the implementer's):

- `notify_discord.py`: `CONFIG = Path("~/.config/agent-deck/config.toml").expanduser()`, and `settings()` that reads it with `tomllib` and returns its `[conductor.discord]`, as the copy's does.
- `pi_goal_context.py`, one of the copy's six names (`routercopy.COPY_FILES`) and one that no stub uses otherwise, holds the probe: a file of another name could not be part of an approved copy, since `approve_stub_copy` writes the six names alone and `routercopy.verify` counts any other entry of `director/` as drift, and Task 7's fleet tests run this copy approved. `probe(where, config=True)` tries `socket.socket().close()`, `socket.getaddrinfo("localhost", 9)` and `urllib.request.urlopen("http://127.0.0.1:9/", timeout=1)`, and appends one JSON line to `<copy>/probes.jsonl`: `{"where", "socket", "resolve", "urlopen"}`, each of the three `"done"` or `[<the error's class name>, <its text>]`. With `config`, and only then, it imports `notify_discord` inside the function, tries `notify_discord.CONFIG.read_text()`, kept the same way as `"config"`, and keeps as `"settings"` what `notify_discord.settings()` returned. The file imports `notify_discord` nowhere else, so that the copy's one import of it at a module's top is `direct_threads.py`'s. Only loopback is ever named, so that a red run reaches nothing, and nothing of it reads the settings at the copy's import, which the stand-in follows.
- `direct_threads.py`: the line `import notify_discord as discord`, alone and at the module's top, as the copy has it at 10abc17; `from pi_goal_context import probe`; `probe("import", config=False)` at import; `api(method, path, payload=None)` that raises `RuntimeError("the copy's own api")`; `connect()` making `discussions(id, location, identity, context, state, thread, created)`, `surfaces(discussion, kind, human)`, `request_owners(discussion, request)`, `turns(event, discussion, body, state, created, result)`, `turn_requests(event, request)`, `surface_messages(discussion, digest, request, context, created)` and `posts(key, channel, state, message)`, every table with the columns that `readers.discussions.read_discussions` reads, a discussion's `identity` kept as JSON text and its `thread` NULL, since `fleet.own_discussion` (Task 7) reads the fleet's store through that reader and a column it lacks makes the read raise; `save(where, identity, body, source_key, *, request_key=None, human=None, kind="thread")` in the copy's three steps that matter here: a discussion at `where` whose `context` is `body` and whose owner's request is `request_key` is named as it stands; else, with `human` and `request_key`, a discussion at `where` whose `surfaces.human` is `human`, or one of whose turns has the request `human`, takes a `surface_messages` row under `sha256(body)[:16]` unless the words, folded, are its context's, and is named; else a new one, `new`, with its surface and owner, its id `sha256(json.dumps([where, identity, request_key, body], sort_keys=True))[:24]`; `publish(key)` calling `probe("publish")`, reading `discord.settings()`, and for the opening (`surface:<key>:0`) and each later row (`later:<key>:<digest>:0`) with no receipt, `api("POST", f"/channels/{channel_id}/messages", {"content": ...})` and a `posts` row `done` with the id returned and the channel, then the discussion `active`, the function beginning `def publish(key):` on a line of its own; `tick()` calling `probe("tick")` and writing `[api("GET", "/users/@me"), api("GET", f"/channels/{channel_id}/messages?limit=100")]` to `<copy>/tick.json`.
- `discord_qna.py`: `DEV_STUBS`'s, with `from pi_goal_context import probe`, its `register` calling `probe("register")` first.

```python
IDENTITY = {"session": PROSE_ID, "tool": "claude", "runtime": {}}
BIND = {"where": "local/dev-prose", "identity": IDENTITY, "context": panes.PROSE, "request": "t:r"}
CHANNEL = {**BIND, "surface": "channel", "human": "t:r"}
LATER = {"where": "local/dev-prose", "identity": IDENTITY, "context": "One more thing.", "request": "t:r", "human": "t:r"}
ASKED = {"where": "local/dev-prose", "session": {"id": PROSE_ID}, "text": "no menu", "question": "q"}
PAYLOADS = {"init-stores": None, "dev-bind": CHANNEL, "dev-later": LATER, "dev-tick": None, "dev-register": ASKED,
            "dev-scan": {"questions": [{**ASKED, "kind": "question"}], "sessions": {}}}

def probes(code):
    return [json.loads(line) for line in (code.parent / "probes.jsonl").read_text().splitlines()]

def discussion_rows(data, sql):
    with closing(sqlite3.connect(data / "direct-threads.sqlite3")) as db:
        return db.execute(sql).fetchall()

@pytest.mark.parametrize("sub", DEV_ONLY)
def test_under_a_development_subcommand_no_socket_is_opened_and_the_settings_file_is_never_opened(tmp_path, sub):
    home, canary = fake_home(tmp_path)                                       # Review Focus 1; rulings 10 and 14
    code, data = code_and_data(tmp_path, CHANNEL_STUBS)
    if sub == "dev-later":                                                   # it needs a main-channel discussion to stand
        assert recorded(sys.executable, code, data, "dev-bind", CHANNEL, home)[0].returncode == 0
    out, events = recorded(sys.executable, code, data, sub, PAYLOADS[sub], home)
    assert out.returncode == 0, out.stderr
    tried = probes(code)
    assert tried[-1]["where"] != "import" or sub == "init-stores"            # the subcommand's own function tried too
    for got in tried:
        assert got["socket"] == got["resolve"] == got["urlopen"] == ["OSError", REFUSED_SOCKET], got
        if got["where"] != "import":
            assert got["config"][0] == "FileNotFoundError" and got["settings"] == STAND_IN_SETTINGS, got
    names = [event for event, _ in events]
    assert "socket.__new__" in names and "socket.connect" not in names and "socket.bind" not in names
    assert str(canary) not in [path for event, path in events if event == "open"]
    assert not (data / NO_CONFIG).exists()

def test_where_nothing_is_stood_in_the_recorder_sees_the_socket_and_the_settings_file(tmp_path):
    # The control: `capabilities` runs everywhere and is not stood in (C8.7), so the copy's import opens its socket,
    # and a read of the settings, here the canary's under the test's HOME, is an `open` that the recorder writes.
    home, canary = fake_home(tmp_path)
    code, data = code_and_data(tmp_path, {**CHANNEL_STUBS, "direct_threads.py": CHANNEL_STUBS["direct_threads.py"]
                                          + "probe('everywhere')\n"})
    out, events = recorded(sys.executable, code, data, "capabilities", None, home)
    assert out.returncode == 0, out.stderr
    got = probes(code)[-1]
    assert got["socket"] == "done" and got["config"] == "done" and got["settings"]["bot_token"] == "canary"
    assert str(canary) in [path for event, path in events if event == "open"]

def test_a_copy_that_imports_notify_discord_only_inside_a_function_is_stood_in_all_the_same(tmp_path):
    # At 10abc17 direct_threads.py imports notify_discord at its top, and discord_qna.py only inside functions. A copy
    # whose direct_threads did the same would have no notify_discord imported when the launcher stands Discord in: the
    # launcher imports the copy's own itself, so that the first import inside a function finds it stood in (ruling 10).
    home, canary = fake_home(tmp_path)
    top = "import notify_discord as discord\n"
    late = CHANNEL_STUBS["direct_threads.py"].replace(top, "", 1).replace(
        "def publish(key):\n", "def publish(key):\n    " + top, 1)
    assert late.count(top) == 1 and "notify_discord" not in late.split("def publish(key):")[0]
    code, data = code_and_data(tmp_path, {**CHANNEL_STUBS, "direct_threads.py": late})
    out, events = recorded(sys.executable, code, data, "dev-bind", CHANNEL, home)
    assert out.returncode == 0, out.stderr
    assert str(canary) not in [path for event, path in events if event == "open"]
    (published,) = [got for got in probes(code) if got["where"] == "publish"]
    assert published["config"][0] == "FileNotFoundError" and published["settings"] == STAND_IN_SETTINGS
    assert discussion_rows(data, "SELECT channel, state FROM posts") == [("100", "done")]    # posted to the stand-in

def test_the_stood_in_api_answers_three_calls_and_refuses_every_other():
    first = launcher_module.stand_in_api("POST", "/channels/100/messages", {"content": "x"})
    second = launcher_module.stand_in_api("POST", "/channels/100/messages", {"content": "y"})
    assert set(first) == {"id"} and first["id"].isdigit() and int(second["id"]) > int(first["id"])
    assert abs(((int(first["id"]) >> 22) + 1420070400000) / 1000 - time.time()) < 60       # on Discord's clock
    assert launcher_module.stand_in_api("GET", "/users/@me") == {"id": "400"}
    assert launcher_module.stand_in_api("GET", "/channels/100/messages?limit=100") == []
    for method, path in (("POST", "/channels/100/threads"), ("PUT", "/channels/1/thread-members/200"),
                         ("GET", "/channels/100"), ("DELETE", "/channels/100/messages/1")):
        with pytest.raises(ValueError):
            launcher_module.stand_in_api(method, path, {})

def test_dev_bind_with_a_main_channel_surface_publishes_its_opening_to_the_stand_in(tmp_path):
    home, _ = fake_home(tmp_path)
    code, data = code_and_data(tmp_path, CHANNEL_STUBS)
    out, _ = recorded(sys.executable, code, data, "dev-bind", CHANNEL, home)
    key = json.loads(out.stdout)["discussion_id"]
    ((state, created),) = discussion_rows(data, "SELECT state, created FROM discussions")
    assert state == "active" and time.time() - created < 60                 # as `save` made it: not put 60 s back
    assert discussion_rows(data, "SELECT kind, human FROM surfaces") == [("channel", "t:r")]
    ((post, channel, posted, message),) = discussion_rows(data, "SELECT key, channel, state, message FROM posts")
    assert (post, channel, posted) == (f"surface:{key}:0", "100", "done") and message.isdigit()

@pytest.mark.parametrize("bad", [{**BIND, "surface": "forum"}, {**BIND, "surface": "channel"},
                                 {**BIND, "surface": "channel", "human": ""}])
def test_dev_bind_refuses_a_surface_it_does_not_know_and_a_channel_without_its_human_request(tmp_path, bad):
    home, _ = fake_home(tmp_path)
    code, data = code_and_data(tmp_path, CHANNEL_STUBS)
    out, _ = recorded(sys.executable, code, data, "dev-bind", bad, home)
    assert (out.returncode, out.stdout) == (1, "") and not (data / "direct-threads.sqlite3").exists()

def test_dev_later_saves_and_publishes_a_later_message_and_never_opens_a_discussion(tmp_path):
    home, _ = fake_home(tmp_path)
    code, data = code_and_data(tmp_path, CHANNEL_STUBS)
    key = json.loads(recorded(sys.executable, code, data, "dev-bind", CHANNEL, home)[0].stdout)["discussion_id"]
    digest = hashlib.sha256(b"One more thing.").hexdigest()[:16]
    out, _ = recorded(sys.executable, code, data, "dev-later", LATER, home)
    assert json.loads(out.stdout) == {"discussion_id": key, "digest": digest}
    posts = dict(discussion_rows(data, "SELECT key, message FROM posts"))
    assert set(posts) == {f"surface:{key}:0", f"later:{key}:{digest}:0"}
    assert int(posts[f"later:{key}:{digest}:0"]) > int(posts[f"surface:{key}:0"])
    again, _ = recorded(sys.executable, code, data, "dev-later", {**LATER, "context": panes.PROSE}, home)
    assert json.loads(again.stdout) == {"discussion_id": key, "digest": None}          # the opening's own words
    before = discussion_rows(data, "SELECT COUNT(*) FROM discussions")
    for refused in ({**LATER, "human": "t:other"}, {**LATER, "where": "local/dev-menu"}):
        out, _ = recorded(sys.executable, code, data, "dev-later", refused, home)
        assert (out.returncode, out.stdout) == (1, "")
    assert discussion_rows(data, "SELECT COUNT(*) FROM discussions") == before
    assert len(discussion_rows(data, "SELECT 1 FROM surface_messages")) == 1

def test_dev_later_ends_before_any_publish_where_save_names_a_discussion_that_is_no_main_channels(tmp_path):
    home, _ = fake_home(tmp_path)
    code, data = code_and_data(tmp_path, CHANNEL_STUBS)
    words = "A thread's own opening."
    thread = json.loads(recorded(sys.executable, code, data, "dev-bind", {**BIND, "context": words}, home)[0].stdout)
    assert recorded(sys.executable, code, data, "dev-bind", CHANNEL, home)[0].returncode == 0
    posts = discussion_rows(data, "SELECT COUNT(*) FROM posts")
    out, _ = recorded(sys.executable, code, data, "dev-later", {**LATER, "context": words}, home)
    assert (out.returncode, out.stdout) == (1, "") and thread["discussion_id"]
    assert discussion_rows(data, "SELECT COUNT(*) FROM posts") == posts

def test_dev_bind_with_channel_ends_before_any_publish_where_the_sessions_discussion_is_a_threads(tmp_path):
    # A session bound without the flag keeps that discussion: the copy's `save` names it again for the same words and
    # request, and its `publish` of a thread's discussion that is `active` with no thread raises `Thread creation
    # outcome uncertain` (direct_threads.py:368-370 and 540-544 at 10abc17). The launcher says why, in its own words.
    home, _ = fake_home(tmp_path)
    code, data = code_and_data(tmp_path, CHANNEL_STUBS)
    thread = json.loads(recorded(sys.executable, code, data, "dev-bind", BIND, home)[0].stdout)["discussion_id"]
    out, _ = recorded(sys.executable, code, data, "dev-bind", CHANNEL, home)
    assert (out.returncode, out.stdout) == (1, "")
    assert "dev-bind: the session's discussion is a thread's; reset the fleet to bind it a main-channel surface" in out.stderr
    assert discussion_rows(data, "SELECT id, state FROM discussions") == [(thread, "active")]
    assert discussion_rows(data, "SELECT kind FROM surfaces") == [("thread",)]
    assert discussion_rows(data, "SELECT COUNT(*) FROM posts") == [(0,)]
    assert "publish" not in [got["where"] for got in probes(code)]          # the copy's publish was never called
```

(`launcher_module` is `gateway/launcher.py` imported as the file imports its `BOUND_AGO_S`; `REFUSED_SOCKET`, `STAND_IN_SETTINGS` and `NO_CONFIG` come from it.) The existing `dev-bind` tests on `DEV_STUBS` stand unchanged: with no `surface`, and with `thread`, the discussion is `active` with no thread and its `created` 60 s back.

- [ ] **Step 3: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_devfleet.py -q -m 'not hera' -k "stood_in or development_subcommand or dev_bind or dev_later or refuses_dev"`
Expected: FAIL (`argument subcommand: invalid choice: 'dev-later'`; the probes' sockets read `done`; `launcher` has no `stand_in_api`).

- [ ] **Step 4: Implement**

- `main`: for a subcommand of `DEV_ONLY`, after the refusal of live data and before `sys.path` takes `--code`, `refuse_sockets()`. After the three modules are imported, the launcher imports the copy's `notify_discord` itself where `(args.code / "notify_discord.py").exists()`, as it imports `command_judge`, and after `point_data_at` it calls `stand_in_discord(args.data, direct_threads, notify_discord)` with that module, `None` for a copy without the file. It does not read `sys.modules` for it: at 10abc17 `direct_threads.py` imports `notify_discord` at its top (line 18) and `discord_qna.py` only inside functions (lines 1012, 1042, 1062, 1520), and a copy whose `direct_threads` came to do the same would else be left with nothing stood in, its first import inside a function loading the module with its real `CONFIG` and `settings` (ruling 10 fails closed, not open, on such a change of the copy). The import itself reads nothing: at 10abc17 the module's top sets `CONFIG` and defines functions. The subcommands that run everywhere get neither the refusal nor the stand-in, and the launcher imports no `notify_discord` for them. (Amended by the fix wave, the first parked finding of this task: the launcher imports the copy's `notify_discord` first of the copy's modules and calls `stand_in_settings(args.data, notify_discord)` before the three are imported, so that a copy that reads the settings at its import reads the stand-in's; `stand_in_discord(direct_threads)` replaces `api` after `point_data_at` as before.)
- `refuse_sockets`: `sys.addaudithook`, and `urllib.request.urlopen` replaced. Nothing replaces `socket.socket`, which the import of `ssl` needs as a class.
- `stand_in_api`: `POST` of a path matching `/channels/<digits>/messages` answers `{"id": str(((int(time.time() * 1000) - DISCORD_EPOCH_MS) << 22) | n)}`, `n` the count of this process's posts before it; `GET /users/@me` answers `{"id": STAND_IN_BOT}`; `GET` of `/channels/<digits>/messages`, with or without a query, answers `[]`; anything else `ValueError`. It keeps nothing but the count.
- `run_dev_bind`: `surface = event.get("surface", "thread")`. Neither `thread` nor `channel`, and `channel` without a `human` that is a text and not empty, end it before anything of the copy is called, `SystemExit("dev-bind: ...")`. `thread` is today's body. `channel` is `key = save(where, identity, context, None, request_key=request, human=human, kind="channel")`; then, through `direct_threads.connect()`, the `kind` of that discussion's row of `surfaces`, and where it is not `channel` (the session was bound before without the flag, and `save` names that thread's discussion again for the same words and request) it ends before any publish, `SystemExit("dev-bind: the session's discussion is a thread's; reset the fleet to bind it a main-channel surface")`; then `direct_threads.publish(key)`, and `{"discussion_id": key}`, `created` left as `save` made it.
- `run_dev_later`: first, through `direct_threads.connect()`, whether a discussion at `where` with the given identity (compared as `save` compares it, the stored JSON loaded) whose `surfaces.kind` is `channel` stands under `human`, as its surface's `human` or as the request of one of its turns; none ends it, `SystemExit("dev-later: no main-channel discussion stands under that request")`, with nothing written. Then `key = save(where, identity, context, None, request_key=request, human=human)`; a `key` whose surface is not `channel` ends it before any publish; then `publish(key)`; then the digest of the `surface_messages` row whose `discussion` is `key` and whose `context` is the given one, `None` where none stands; `{"discussion_id": key, "digest": digest}`.
- The module docstring gains the stand-in's paragraph, `dev-bind`'s two keys and `dev-later`, in C8.7's words.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_devfleet.py tests/test_launcher.py -q -m 'not hera' && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add gateway/launcher.py gateway/tests/test_devfleet.py gateway/tests/helpers.py
git commit -S -m "gateway: the launcher's development subcommands open no socket and stand Discord in; dev-bind's main-channel surface and dev-later" -m "$TRAILERS" -- <the same paths>
```

### Task 7: The fleet's verbs: `dev-fleet bind --channel`, `dev-fleet later`, `--unposted`, and the scan's page of a discussion's own message (F-1, second half)

**Not begun until the coordinator's two sentences are committed on `work/phase-2e`** ("What this plan needs", above): C8.7's `dev-scan` row and C4.6's block, as they stand at 5272e99, have no `discussion_id` on a question's entry, and this task builds one. The implementer checks first, from the worktree's root, `grep -c "entry may also carry" docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md`, which prints 0 at 5272e99 and 1 once they are in. If the coordinator has refused them, the task is built without `own_discussion`, without the `discussion_id` of `fleet.questions` and of `run_dev_scan`, and without the four tests named there, and its result says so.

**Files:**
- Modify: `agent_inbox/devfleet/fleet.py` (`bind_discussion`, `questions`, new `later` and `own_discussion`, the module docstring), `agent_inbox/cli.py` (`dev-fleet bind`, a new `dev-fleet later`), `launcher.py` (`run_dev_scan`: a question's `discussion_id`; the module docstring's `dev-scan` bullet)
- Test: `tests/test_devfleet.py`, `tests/helpers.py` (`only_the_stand_in_posted`, and `nothing_posted`'s docstring)

**Interfaces:**
- Consumes: the launcher's `dev-bind` with `surface` and `human`, `dev-later`, `transcript` and `identity` (Task 6, C8.7); `talkback.assistant_record`, `write_live`, `append`, `last_uuid`; `readers.discussions.read_discussions` and `Discussion.rows` (Task 3); `launch.data_dir`.
- Produces:
  - `fleet.bind_discussion(cfg: Config, title: str, *, channel: bool = False) -> str`: with `channel`, `dev-bind` is given `"surface": "channel"` and, as `human`, the request that it is given as `request`.
  - `fleet.later(cfg: Config, title: str, text: str, *, unposted: bool = False) -> dict`: the fixture session says `text` as a further completed response with no prompt before it, as `declare` makes the response that asks; then, unless `unposted`, the copy's `question` read of the session (the launcher's `transcript`, request `{"op": "question"}`, with the launcher's `identity`) and `dev-later` with `text` as `context`, the read's `observed_request_id` as `request` and its `human_request_id` as `human`. `dev-later`'s object, or `{"discussion_id": None, "digest": None}` with `unposted`.
  - `fleet.own_discussion(cfg: Config, where: str, response: str) -> str | None`: the id of the newest discussion at `where` in the fleet's own discussion store, read read-only, of which `response` is a message: its opening's `context`, the `result` of a turn of it in `ready`, `done` or `notice`, or the `context` of one of its rows, each compared with white space folded, `" ".join(text.split())`, on both sides (the director compares a later message's words so and a turn's result exactly, direct_threads.py:381 and 363 at 10abc17, and the worker's stored result and the fleet's live response may differ in the white space at their ends, which is no other message); `None` for none, and for a store that is not there or cannot be read.
  - A `question` entry of `fleet.questions` carries `"discussion_id"` where `own_discussion` names one, and no such key otherwise; `dev-scan` writes that id on the question's page, as the scanner's page of a discussion's own message carries one.
  - `helpers.only_the_stand_in_posted(cfg: Config) -> None`: asserts that the router store's `messages` is empty, that every row of the discussion store's `posts` is in channel `100`, `done`, under an id of digits, and that no discussion has a thread.
  - CLI: `dev-fleet bind <title> [--channel]`; `dev-fleet later [--unposted] <title> <text ...>`, `--unposted` before the title or first after it, as `dev-fleet declare` takes `--menu`, the text every word after it joined by one space; each prints as C4.6 says (the id; one line of JSON) and is refused, exit 1, by a production configuration.

- [ ] **Step 1: Write the failing tests**

`tests/test_devfleet.py`, each `@needs_tmux` and `@needs_venv` on `approve_stub_copy(dev(tmp_path), CHANNEL_STUBS)` with the fleet up and `HOME` at `fake_home(tmp_path)[0]` by `monkeypatch.setenv`, the fleet brought down in a `finally`. `CHANNEL_STUBS`' `direct_threads` gains for them `identity_for` as `DEV_STUBS` has it, a `saved.json` that `save` writes as `[where, identity, body, source_key, request_key, human, kind]`, and `transcript(identity, request)` that returns the JSON object of `<copy>/question.json`, which the test writes:

- `test_bind_with_channel_gives_dev_bind_the_surface_and_the_transcripts_request_as_human`: after `fleet.bind_discussion(cfg, "dev-prose", channel=True)`, `saved.json` ends `[..., panes.PROSE, None, request, request, "channel"]`, `request` being `f"{first['sessionId']}:{first['uuid']}"` of the transcript's first record; `only_the_stand_in_posted(cfg)` holds with one `posts` row; and `fleet.bind_discussion(cfg, "dev-prose")` with no flag still saves with `kind` `thread` and posts nothing.
- `test_later_says_the_text_then_reads_the_session_and_runs_dev_later`: with `question.json` `{"outcome": "completed", "body": "One more thing.", "state": {"observed_request_id": request, "human_request_id": request}}` after a `--channel` bind, `fleet.later(cfg, "dev-prose", "One more thing.") == {"discussion_id": <the bound id>, "digest": hashlib.sha256(b"One more thing.").hexdigest()[:16]}`; the transcript gained exactly one record, an assistant's, its one text block `One more thing.`, its `stop_reason` `end_turn`, its `parentUuid` the record before it, and no user record; `talkback.read_live(cfg.state_dir, PROSE_ID)["response"] == "One more thing."`; and `fleet.json`'s `outputs` is as it was.
- `test_later_unposted_says_the_text_and_runs_nothing`: `fleet.later(cfg, "dev-prose", "Only said.", unposted=True) == {"discussion_id": None, "digest": None}`; the transcript and the live response changed as above; the discussion store's `surface_messages` and `posts` are as they were, and `question.json`, deleted before the call, was not needed.
- `test_later_is_refused_where_the_session_has_no_main_channel_discussion_or_its_read_names_no_request` (parametrized: a bind without `--channel`; a `question.json` whose `outcome` is `pending`; one whose `human_request_id` is `null`): each a `FleetError`, the first carrying the launcher's last line (`no main-channel discussion`), and no `surface_messages` row is made. The session has said the text all the same.
- `test_the_dev_fleet_later_and_bind_commands`: `main(["--env", "dev", "--state-dir", ..., "dev-fleet", "bind", "dev-prose", "--channel"])` prints the id and returns 0; `dev-fleet later dev-prose One more thing.` prints one line of JSON, the object above; `dev-fleet later --unposted dev-prose Only said.` and `dev-fleet later dev-prose --unposted Only said.` each print `{"discussion_id": null, "digest": null}`; under a production configuration each returns 1 with its reason on stderr and writes nothing.
- `test_a_question_that_is_a_discussions_own_message_is_paged_with_its_discussion`: before any bind, the pass's page for `local/dev-prose` (`parse_view(...).pass_result.pages`) has `discussion_id` `None`; after `fleet.bind_discussion(cfg, "dev-prose")`, whose opening is the session's response, `fleet._scan(cfg)` writes that page with `discussion_id` the bound id and `question_id` `None`, and `question_locations` still holds `local/dev-prose`.

Without tmux. `write_fleet_discussion(cfg)`, added with these tests, makes `data_dir(cfg)` and in it `direct-threads.sqlite3` with `tests.test_director_line`'s `LINE_STORE` tables, holding the discussion `DISCUSSION_ID` at `local/dev-prose`, `active`, its context `panes.PROSE`; one turn of it in `done` whose result is `Append speed it is.`; and one `surface_messages` row of it whose context is `One more thing.`:

```python
@pytest.mark.parametrize("response,found", [
    (panes.PROSE, True),                                   # the opening's own words
    ("Append speed it is.", True),                         # a `done` turn's result
    ("One more thing.", True),                             # a later row's words
    ("Append speed  it is.\n", True),                      # the same words, their white space otherwise: folded
    ("Append speed it is", False),                         # not the same words
])
def test_own_discussion_names_the_discussion_whose_message_the_response_is(tmp_path, response, found):
    cfg = dev(tmp_path)
    write_fleet_discussion(cfg)       # one discussion DISCUSSION_ID at local/dev-prose, with that turn and that row
    assert fleet.own_discussion(cfg, "local/dev-prose", response) == (DISCUSSION_ID if found else None)
    assert fleet.own_discussion(cfg, "local/dev-menu", response) is None

def test_own_discussion_is_none_while_the_store_is_not_there(tmp_path):
    assert fleet.own_discussion(dev(tmp_path), "local/dev-prose", panes.PROSE) is None

def test_dev_scan_writes_a_questions_discussion_on_its_page_and_refuses_one_out_of_form(tmp_path):
    code, data = code_and_data(tmp_path, DEV_STUBS)
    entry = {"where": "local/dev-prose", "session": {"id": PROSE_ID}, "text": "no menu", "question": "Which one?",
             "kind": "question", "discussion_id": DISCUSSION_ID}
    assert launcher(code, data, "dev-scan", {"questions": [entry], "sessions": {}}).returncode == 0
    page = json.loads((data / "state.json").read_text())["last_full_monitor_pass"]["questions"]
    assert page == [{"where": "local/dev-prose", "question": "Which one?", "discussion_id": DISCUSSION_ID}]
    out = launcher(code, data, "dev-scan", {"questions": [{**entry, "discussion_id": "not-an-id"}], "sessions": {}})
    assert (out.returncode, out.stdout) == (1, "")
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_devfleet.py -q -m 'not hera' -k "later or channel or own_discussion or discussions_own or questions_discussion"`
Expected: FAIL (`bind_discussion() got an unexpected keyword argument 'channel'`; `fleet` has no `later`).

- [ ] **Step 3: Implement**

- `fleet.bind_discussion`, `later`, `own_discussion` as Produces says. `later` refuses, a `FleetError` and nothing written, for a production configuration, a title that is no pane fixture's and a fleet that is not up, before the session says anything; after it has said the text, a read that is not `completed` or that lacks either request, and a `dev-later` that ends exit 1, are a `FleetError` that says the session said it and nothing was posted.
- `fleet.questions`: for the prose fixture, `own_discussion(cfg, where, response)` over its whole response; the key is added only where it names one.
- `launcher.run_dev_scan`: a `question` entry's `discussion_id`, where given, must be 24 lowercase hex, else `SystemExit` before any question is registered; it is written on the page beside `question_id`. The launcher's module docstring gains the same sentence under `dev-scan`, in the words of C8.7's row as the coordinator committed them: its stdin's question entry with the optional key, and the page that carries it.
- `cli.py`: the two commands, by `_dev_fleet`.
- `helpers.nothing_posted`'s docstring says that it holds for a fleet whose discussions are threads' without a thread, and that a main-channel discussion's posts are the stand-in's (`only_the_stand_in_posted`).

- [ ] **Step 4: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_devfleet.py tests/test_talkback.py -q -m 'not hera' && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add gateway/agent_inbox/devfleet/fleet.py gateway/agent_inbox/cli.py gateway/launcher.py gateway/tests/test_devfleet.py gateway/tests/helpers.py
git commit -S -m "gateway: dev-fleet bind --channel and dev-fleet later, and the fleet's pass names a discussion's own message by its discussion" -m "$TRAILERS" -- <the same paths>
```

### Task 8: The handover end to end on the fixture fleet (E-1)

**Files:**
- Create: `tests/test_e2e_handover.py`
- Modify: `tests/test_e2e_dialog.py` (the three 20 s tests: one skip each)

**Interfaces:**
- Consumes: `helpers.dialog_config`, `fake_home`, `recorded`, `only_the_stand_in_posted`, `settled`, `client_for`, `enrol`; `tests/test_e2e_dialog.py`'s `Dialog`, `begin`, `post`, `new_id`, `message_body`, `by`, `ticked`, `one_tick`, `prompts`, `Ahead`, `PROSE_ID`; `tests/test_e2e.py`'s `worked`, `TURN_ENDED`, `WORKED_WITHIN_S`; `fleet.bind_discussion(..., channel=True)`, `fleet.later`, `fleet.tick`, `fleet._scan`; `launch.development_env` and `launch._development_path`, the launch environment that `call_launcher` gives the copy; the director's tip (below).
- Produces: nothing a later task consumes.

**The dialog commit.** The marker's tests need a copy that carries it: the tip of the director worktree's branch `work/agent-inbox-handover`, once the director's plan is built, by its full id (`git -C /Users/johnw/Products/agent-inbox-director-changes rev-parse work/agent-inbox-handover`). At 10abc17 they skip, and the three 20 s tests run; at the tip the three skip. While the branch does not exist, the implementer makes the 10abc17 run alone and says so; the coordinator makes the second.

**What stands in the red step.** This task changes no code under test, so its tests cannot be red first. At 10abc17 the five marker tests skip and the recorder's test passes: its red sight was Task 6's, on a copy that tries each thing. At the director's tip, in Step 3, by whoever makes that run, `test_a_reply_that_ends_with_a_question_joins_the_chat_once` is seen to fail once with the `discussion_id` of `fleet.questions` taken out by hand (the reply then stands in the chat twice), and to pass with it put back by `git restore -- gateway/agent_inbox/devfleet/fleet.py` from the worktree's root, Task 7 being committed by then; nothing of it is committed, and the run's result names both sights.

- [ ] **Step 1: Write the tests**

`tests/test_e2e_dialog.py`: each of `test_a_message_within_20_s_of_the_discussion_s_opening_is_held_by_the_line_and_reads_held_unsent`, `test_a_message_held_as_too_early_and_sent_again_is_a_turn_of_the_same_discussion_typed_with_its_question` and `test_a_second_message_within_20_s_of_the_reply_it_follows_is_held_and_nothing_more_is_typed` keeps `caps` from `dialog_config` and, first inside its `try`, skips under the marker: `pytest.skip("the approved copy carries the handover: a turn handed over with what the chat showed has no 20 s rule (C8.4)")`. Their bodies name no message, so under the marker the gateway's own newest is handed over and the turn is typed at once.

`tests/test_e2e_handover.py`, whose imports are `tests/test_e2e_dialog.py`'s own with `hashlib`, `logging` and `shutil`, from `agent_inbox.launch` its `_development_path` beside `data_dir` and `development_env`, and from that file `Ahead`, `Dialog`, `PROSE_ID`, `begin`, `by`, `fleet_rows`, `message_body`, `new_id`, `one_tick`, `post`, `prompts` and `ticked`:

```python
pytestmark = pytest.mark.hera

FIRST, STALE, AGAIN_TEXT = "Append speed most.", "And the index?", "Rebuild it now."
LATER_TEXT = "One more thing: the compaction pass is in as well."
CHAT = f"chat:{PROSE_ID}"

@dataclass
class Handed:
    cfg: Config
    ctx: Context
    discussion: str
    store: Path
    d: Dialog

@contextmanager
def handed(tmp_path):
    """The fixture fleet up on a copy that carries the handover, dev-prose bound a main-channel discussion, and the
    development gateway's context over it; skipped at a commit that carries none. After a test that passed, everything
    the fleet's stores hold as posted went to the launcher's stand-in."""
    cfg, caps = dialog_config(tmp_path)
    ctx = None
    try:
        if not caps.handover:
            pytest.skip("the approved router copy lacks handover (C8.9)")
        discussion = fleet.bind_discussion(cfg, "dev-prose", channel=True)
        ctx = build_context(cfg)
        yield Handed(cfg, ctx, discussion, data_dir(cfg) / "direct-threads.sqlite3", Dialog(cfg, ctx, {}))
        only_the_stand_in_posted(cfg)
    finally:
        fleet.down(cfg)
        if ctx is not None:
            ctx.db.close()

def shown_body(text, message_id, shown):
    return {**message_body(text, message_id), "shown_message_id": shown}

def newest(h):
    return by(h.ctx, CHAT, "agent")[-1]

def key_of(h, message_id):
    return h.ctx.db.execute("SELECT source_key FROM messages WHERE chat_id = ? AND message_id = ?",
                            (CHAT, message_id)).fetchone()["source_key"]

def handed_over(h, event):
    with closing(sqlite3.connect(h.store)) as db:           # the fleet's own store, under the test's directory
        return db.execute("SELECT shown FROM turn_shown WHERE event = ?", (event,)).fetchone()[0]

def typed(h, text):
    return [prompt for prompt in prompts(h.cfg, "dev-prose") if text in prompt]

async def answered(c, h, device, text, shown):
    """`text` sent under `shown`, saved, typed by the worker's stand-in and replied to: the message's id."""
    message_id = new_id()
    await post(c, h.d, device, f"/v1/chats/{CHAT}/messages", shown_body(text, message_id, shown))
    assert (await settled(h.ctx, device, message_id))["state"] == "saved"
    await worked(h.cfg, h.ctx, f"app:{device}:{message_id}", CHAT)
    return message_id

async def held(c, h, device, text, shown):
    """`text` sent under `shown` and held by the worker before its send: the message's id."""
    message_id = new_id()
    await post(c, h.d, device, f"/v1/chats/{CHAT}/messages", shown_body(text, message_id, shown))
    assert (await settled(h.ctx, device, message_id))["state"] == "saved"
    async with asyncio.timeout(WORKED_WITHIN_S):
        while find_turn(h.store, f"app:{device}:{message_id}").state not in TURN_ENDED:
            await asyncio.to_thread(fleet.tick, h.cfg)
            await asyncio.sleep(0.2)
    await ticked(h.ctx, lambda: by(h.ctx, CHAT, "john")[-1]["delivery"]["state"] != "saved")
    turn = find_turn(h.store, f"app:{device}:{message_id}")
    delivery = by(h.ctx, CHAT, "john")[-1]["delivery"]
    assert (turn.state, turn.hold, turn.sent_at) == ("held", "not-sent", None), turn
    assert (delivery["state"], delivery["line"], delivery["resend"]) == ("held_unsent", "Held: nothing sent", True)
    return message_id

def test_the_dialog_commits_own_copy_opens_no_socket_and_never_the_settings_file(tmp_path):       # Review Focus 1
    # At either commit, since the stand-in follows no marker. Each development subcommand of the real copy is run by
    # this test itself under the recorder, with HOME at a directory that holds a canary, on the fleet's own data, and
    # in the development gateway's whole launch environment (C8.7), as `launch.call_launcher` makes it: the fleet's tmux
    # variables, and the PATH that reaches agent-deck's stand-in first. `identity` and `discussion-submit` run
    # everywhere and are not stood in: for them the two assertions are a tripwire on the copy itself, at this commit.
    cfg, _ = dialog_config(tmp_path)
    try:
        home, canary = fake_home(tmp_path)
        with closing(open_store(cfg.store_path)) as db:
            copy = current(db, cfg)
        row = next(row for row in fleet_rows(cfg) if row["title"] == "dev-prose")
        first = json.loads(Path(row["transcript_path"]).read_text().splitlines()[0])
        request = f"{first['sessionId']}:{first['uuid']}"
        env = {**os.environ, **development_env(cfg), "PATH": _development_path(cfg)}
        assert shutil.which("agent-deck", path=env["PATH"]) == cfg.agent_deck   # the fleet's stand-in, never hera's own

        def run_recorded(sub, payload):
            out, events = recorded(cfg.conductor_python, copy.dir / "director", data_dir(cfg), sub, payload, home,
                                   env=env)
            assert out.returncode == 0, (sub, out.stderr)
            names = {event for event, _ in events}
            assert "open" in names, sub                                      # the recorder was listening
            assert not {name for name in names if name.startswith("socket.") and name != "socket.gethostname"}, sub
            assert str(canary) not in {path for event, path in events if event == "open"}, sub
            return json.loads(out.stdout)

        identity = run_recorded("identity", {"where": "local/dev-prose", "session": {"id": PROSE_ID}})
        bind = {"where": "local/dev-prose", "identity": identity, "context": panes.PROSE, "request": request,
                "surface": "channel", "human": request}
        run_recorded("init-stores", None)
        discussion = run_recorded("dev-bind", bind)["discussion_id"]
        run_recorded("dev-later", {"where": "local/dev-prose", "identity": identity, "context": LATER_TEXT,
                                   "request": request, "human": request})
        event = f"app:7c1e2b9a40d3:{new_id()}"                               # a turn for the worker to take or hold
        saved = run_recorded("discussion-submit", {"discussion_id": discussion, "body": FIRST, "event_id": event})
        assert (saved["status"], saved["state"]) == ("saved", "received")
        store = data_dir(cfg) / "direct-threads.sqlite3"
        for _ in range(40):
            if find_turn(store, event).state in TURN_ENDED:
                break
            run_recorded("dev-tick", None)
        assert find_turn(store, event).state in TURN_ENDED
        run_recorded("dev-scan", {"questions": [], "sessions": {}})
        only_the_stand_in_posted(cfg)
        with closing(sqlite3.connect(store)) as db:
            posted = [key.split(":")[0] for (key,) in db.execute("SELECT key FROM posts")]
        assert {"surface", "later"} <= set(posted)                           # the copy's own `post` ran under the recorder
        if find_turn(store, event).state == "held":
            assert "shown" in posted                                         # and its `show_current`, after the hold
    finally:
        fleet.down(cfg)

def test_a_message_at_once_after_the_opening_is_typed(tmp_path):
    with handed(tmp_path) as h:
        device = begin(h.d)

        async def go():
            async with client_for(build_app(h.ctx)) as c:
                assert [m["text"] for m in by(h.ctx, CHAT, "agent")] == [panes.PROSE]
                return await answered(c, h, device, FIRST, newest(h)["message_id"])

        message_id = run(go())
        turn = find_turn(h.store, f"app:{device}:{message_id}")
        assert turn.state in ("ready", "done") and turn.hold is None and turn.sent_at is not None
        assert handed_over(h, f"app:{device}:{message_id}") == f"opening:{h.discussion}"
        (prompt,) = typed(h, FIRST)                                      # typed once, under the opening it answers
        assert prompt.endswith(f"\n\nJohn:\n{FIRST}") and panes.PROSE in prompt
        assert by(h.ctx, CHAT, "agent")[-1]["text"] == scripted_reply("dev-prose", 0)
        assert h.ctx.db.execute("SELECT COUNT(*) FROM conductor_sends").fetchone()[0] == 0

def test_a_reply_under_a_message_the_session_moved_past_is_held_and_sent_again_is_typed_under_the_newer(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    with handed(tmp_path) as h:
        device = begin(h.d)
        again = new_id()

        async def go():
            async with client_for(build_app(h.ctx)) as c:
                opening = newest(h)["message_id"]
                await answered(c, h, device, FIRST, opening)
                stale = await held(c, h, device, STALE, opening)             # written under the opening: superseded
                assert typed(h, STALE) == []                                 # the pane: nothing typed
                # the message shown after the hold repeats the chat's last message: it makes none
                assert [m["text"] for m in by(h.ctx, CHAT, "agent")] == [panes.PROSE, scripted_reply("dev-prose", 0)]
                await post(c, h.d, device, f"/v1/chats/{CHAT}/messages/{stale}/resend",
                           {"resend_id": again, "hold_ms": 0, "shown_message_id": newest(h)["message_id"]})
                assert (await settled(h.ctx, device, again))["state"] == "saved"
                await worked(h.cfg, h.ctx, f"app:{device}:{again}", CHAT)
                return stale

        stale = run(go())
        logged = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
        assert [(e["message"], e["discussion"], e["kind"]) for e in logged if e["event"] == "handover.held"] == [
            (stale, h.discussion, "own_discussion")]
        assert len(typed(h, STALE)) == 1 and typed(h, STALE)[0].endswith(f"\n\nJohn:\n{STALE}")
        assert scripted_reply("dev-prose", 0) in typed(h, STALE)[0]          # under the newer message
        assert by(h.ctx, CHAT, "agent")[-1]["text"] == scripted_reply("dev-prose", 1)
        assert h.ctx.db.execute("SELECT COUNT(*) FROM conductor_sends").fetchone()[0] == 0

def test_a_reply_that_ends_with_a_question_joins_the_chat_once(tmp_path):
    # The second run's surprise 4: dev-prose's second reply ends with a question, which the next scan pages. The
    # fleet's pass names it by its discussion, as the scanner's does, so it is the turn's reply and no message more.
    with handed(tmp_path) as h:
        device = begin(h.d)

        async def go():
            async with client_for(build_app(h.ctx)) as c:
                await answered(c, h, device, FIRST, newest(h)["message_id"])
                await answered(c, h, device, STALE, newest(h)["message_id"])
            await asyncio.to_thread(fleet._scan, h.cfg)
            await one_tick(h.ctx)
            await one_tick(h.ctx)

        run(go())
        said = scripted_reply("dev-prose", 1)
        assert said.endswith("?") and [m["text"] for m in by(h.ctx, CHAT, "agent")].count(said) == 1

def test_a_later_message_joins_the_chat_and_a_reply_to_it_is_typed(tmp_path):
    with handed(tmp_path) as h:
        device = begin(h.d)
        digest = hashlib.sha256(LATER_TEXT.encode()).hexdigest()[:16]

        async def go():
            async with client_for(build_app(h.ctx)) as c:
                await answered(c, h, device, FIRST, newest(h)["message_id"])
                assert fleet.later(h.cfg, "dev-prose", LATER_TEXT) == {"discussion_id": h.discussion, "digest": digest}
                await ticked(h.ctx, lambda: newest(h)["text"] == LATER_TEXT)
                assert key_of(h, newest(h)["message_id"]) == f"later:{h.discussion}:{digest}"
                return await answered(c, h, device, AGAIN_TEXT, newest(h)["message_id"])

        message_id = run(go())
        assert handed_over(h, f"app:{device}:{message_id}") == f"later:{h.discussion}:{digest}"
        assert len(typed(h, AGAIN_TEXT)) == 1 and LATER_TEXT in typed(h, AGAIN_TEXT)[0]

def test_after_a_hold_the_shown_message_joins_the_chat_and_a_reply_to_it_is_typed(tmp_path):
    with handed(tmp_path) as h:
        device = begin(h.d)
        wall = h.ctx.clock

        async def go():
            async with client_for(build_app(h.ctx)) as c:
                opening = newest(h)["message_id"]
                await answered(c, h, device, FIRST, opening)
                assert fleet.later(h.cfg, "dev-prose", LATER_TEXT, unposted=True) == {"discussion_id": None, "digest": None}
                # rule 5's minute read, against the unposted response (Task 6's check: in the fleet it stands under
                # the newest prompt's request, the turn's own, which the chat knows): the chat is not closed
                h.ctx.clock = Ahead(65.0)
                await one_tick(h.ctx)
                assert h.ctx.engine._chat_read_at[CHAT] > time.time() + 60   # the read was made
                h.ctx.clock = wall
                assert get_item(h.ctx.db, CHAT)["state"] == "open" and newest(h)["text"] == scripted_reply("dev-prose", 0)
                await held(c, h, device, STALE, opening)                     # stale: held, and the current message shown
                await ticked(h.ctx, lambda: newest(h)["text"] == LATER_TEXT)
                shown = newest(h)
                assert key_of(h, shown["message_id"]).startswith(f"shown:{h.discussion}:")
                item = get_item(h.ctx.db, CHAT)
                assert (item["state"], item["since"]) == ("open", shown["at"])
                message_id = await answered(c, h, device, AGAIN_TEXT, shown["message_id"])
                return key_of(h, shown["message_id"]), message_id

        key, message_id = run(go())
        assert handed_over(h, f"app:{device}:{message_id}") == key
        assert typed(h, STALE) == [] and len(typed(h, AGAIN_TEXT)) == 1 and LATER_TEXT in typed(h, AGAIN_TEXT)[0]
```

- [ ] **Step 2: Run them at 10abc17**

Run first, alone: `AGENT_INBOX_DIALOG_COMMIT=10abc17e705dd4bc5f71e6e306f693fd80843f75 env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_e2e_handover.py -q -k dialog_commits_own_copy`
Expected: 1 passed. A failure of it stops the task: no other hera-marked test of this plan drives a main-channel discussion until the recorder's proof holds on the real copy.

Then, with the same files as Step 3 names, since Tasks 6 and 7 changed the launcher under every development subcommand and 10abc17 is the commit that stands for the live candidate: `AGENT_INBOX_DIALOG_COMMIT=10abc17e705dd4bc5f71e6e306f693fd80843f75 env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_e2e_handover.py tests/test_e2e_dialog.py tests/test_director_line.py tests/test_devfleet.py tests/test_e2e.py tests/test_e2e_2d.py tests/test_e2e_fleet.py -q -rs`
Expected: PASS. In `tests/test_e2e_handover.py` one test passes, the recorder's, and the five marker tests skip (`lacks handover`); the three 20 s tests of `tests/test_e2e_dialog.py` pass, or skip by their own `within_the_lines_20_s` on a slow hera; `test_the_handovers_names_are_the_dialog_commits_own` skips. Read against Task 6's baseline, test by test: every hera-marked test that passed at 10abc17 before Task 6 passes still, and one that skipped then skips now for the same reason. One that does not is reported with its failure and stops the task: it is a regression of Tasks 6 and 7 at the commit that carries no marker, and nothing is amended to make it pass.

- [ ] **Step 3: Run them at the director's tip**

Run the recorder's test first and alone at this commit too, as in Step 2, and stop on its failure. Then: `AGENT_INBOX_DIALOG_COMMIT=$(git -C /Users/johnw/Products/agent-inbox-director-changes rev-parse work/agent-inbox-handover) env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_e2e_handover.py tests/test_e2e_dialog.py tests/test_director_line.py tests/test_devfleet.py tests/test_e2e.py tests/test_e2e_2d.py tests/test_e2e_fleet.py -q -rs`
Expected: PASS: all six of `tests/test_e2e_handover.py`; the three 20 s tests skipped under the marker; `test_the_handovers_names_are_the_dialog_commits_own` and `test_the_words_copied_here_are_the_dialog_commits_own` passing. Any other hera-marked test that passes at 10abc17 and fails at the tip is reported with its failure, not amended: it is a finding against one of the two commits. The red sight of `test_a_reply_that_ends_with_a_question_joins_the_chat_once` is made here ("What stands in the red step", above).

- [ ] **Step 4: Commit**

```bash
git add gateway/tests/test_e2e_handover.py gateway/tests/test_e2e_dialog.py
git commit -S -m "gateway: the handover end to end on the fixture fleet, and the 20 s tests kept for a copy without it" -m "$TRAILERS" -- gateway/tests/test_e2e_handover.py gateway/tests/test_e2e_dialog.py
```

### Task 9: The README's development gateway

**Files:**
- Modify: `gateway/README.md` ("Set up and test"; "The development gateway", steps 2, 3 and 5, and its first paragraph)

**Interfaces:**
- Consumes: the commands and behaviour of Tasks 1, 6, 7 and 8, as built.
- Produces: text alone.

- [ ] **Step 1: Write the text**, each in the section's own voice, with no sentence that the code does not bear out:

- "Set up and test": the hera-marked tests are run twice in this phase, with `AGENT_INBOX_DIALOG_COMMIT` at 10abc17 and at the handover's commit, with the one command of Global Constraints; `tests/test_e2e_handover.py` skips at a commit without the marker but for its first test, and three tests of `tests/test_e2e_dialog.py` skip at one that carries it.
- The development gateway's opening: Discord is stood in for every development subcommand of the launcher. No socket is opened and `~/.config/agent-deck/config.toml` is not read; the copy's posts are answered by the launcher itself, and their receipts stand in the fleet's own discussion store.
- Step 2: six capabilities, not five, and the health view's label: `R1 R2 R6 R8 Handover` for a copy that carries the handover (C11.7). A copy with `turn_shown` needs stores made by its own `connect()`: `dev-fleet reset` after approving it.
- Step 5, `dev-prose` bound to a discussion: `dev-fleet bind dev-prose` as before (a thread's discussion without a thread: nothing is posted for it, and nothing is shown after a hold); `dev-fleet bind dev-prose --channel` (a main-channel surface: the opening is posted to the stand-in, a hold is followed by the session's current message, and a later message is posted under it). One or the other for a fleet: a session bound without `--channel` keeps that discussion, and `--channel` is then refused, with the launcher's reason, until `dev-fleet reset` (step 8). Then `dev-fleet later dev-prose <text>` (the session says the text with no prompt before it, and it joins the chat as a later message once its receipt is done, within the gateway's tick); `dev-fleet later --unposted dev-prose <text>` (the session says it and nothing is posted: the chat gains it only as the message shown after the next hold). With a copy that carries the handover: a message sent at once after the opening is typed; one written under a message that the session has moved past reads `Held: nothing sent`, and Send again, tapped with the newer message on screen, is typed. The paragraph's sentences on the 20 s say that they hold for a copy without the handover.
- Step 3: the fleet's pass names a question that is a discussion's own message by its discussion, so that a reply that ends with a question joins the chat once.

- [ ] **Step 2: Check it**

Run, from the worktree's root: `grep -c "dev-fleet later" gateway/README.md && grep -c -- "--channel" gateway/README.md && grep -c "R1 R2 R6 R8 Handover" gateway/README.md && ! grep -n "all five capabilities" gateway/README.md`
Expected: three counts of 1 or more and no line printed after them. Then `gateway/.venv/bin/python -c "import sys; text = open('gateway/README.md', encoding='utf-8').read(); sys.exit(any(ord(c) in (0x09, 0xA0, 0xFEFF) or 0x200B <= ord(c) <= 0x200F or 0x202A <= ord(c) <= 0x202E or 0x2066 <= ord(c) <= 0x2069 for c in text))"` exits 0: no invisible character and no tab. Each command line in the new text is run once with `--help`, to see that it parses as written: `gateway/bin/agent-inbox --env dev --state-dir <a temporary directory> dev-fleet later --help` and the same for `dev-fleet bind`.

- [ ] **Step 3: Commit**

```bash
git add gateway/README.md
git commit -S -m "docs: the gateway's README names the handover's marker and the fleet's bind --channel and later" -m "$TRAILERS" -- gateway/README.md
```

### Task 10: The handover seen once on the development gateway with the Simulator (the coordinator's)

**Files:** none. It is a run, after Tasks 1 to 9, the director's plan and the app's plan are built; its result is a table in the phase's ledger. No implementer runs it.

**Interfaces:**
- Consumes: the director's tip, approved in the development gateway's own store by its full id; the Simulator's build of the app's plan; the README's runbook as Task 9 leaves it.

- [ ] **Step 1: Bring it up**, from the worktree's root, each in a terminal of its own where it runs on: `gateway/bin/agent-inbox --env dev dev-fleet up`; `gateway/bin/agent-inbox --env dev approve-router <the tip's full id>`; `gateway/bin/agent-inbox --env dev dev-fleet reset` (the stores made anew by the copy's own `connect()`, `turn_shown` among them); `gateway/bin/agent-inbox --env dev dev-fleet run`; `gateway/bin/agent-inbox --env dev serve`; the Simulator paired as the README says. The health view reads `R1 R2 R6 R8 Handover`.

- [ ] **Step 2: The table**, each row seen in the Simulator and on dev-prose's pane, with its time. The pane is read by the README's command, `env -u TMUX TMUX_TMPDIR=$HOME/.local/share/agent-inbox-dev/tmux tmux capture-pane -p -t agentdeck_dev-prose_de0e0002`, and by no other tmux call: a `tmux` without the fleet's `TMUX_TMPDIR` reaches hera's live server.

| Row | What is done | What must show |
|---|---|---|
| 1. A reply at once after an opening | `dev-fleet bind dev-prose --channel`; as soon as the chat shows the opening, a message sent with the hold at its shortest | `Saved`, then within the worker's pass the pane's prompt with `Question/context:`, the opening, `John:` and the message; the reply joins the chat. Never `Held: nothing sent` |
| 2. A stale reply held, and sent again | The gateway stopped (Ctrl-C on `serve`); a message sent in the chat, which waits in the outbox; `dev-fleet later dev-prose <A>`; the gateway started | The message reads `Held: nothing sent` with Send again, and the pane holds no prompt with its words; A is in the chat. Send again, tapped with A on screen, reads `Saved` and is typed with A as its context |
| 3. A later message shown | (row 2's `dev-fleet later`) | A joins the chat as the agent's message within the gateway's tick of its receipt, once, and brings the chat back to the stream as its newest message |
| 4. A message after a hold, shown and answered | The gateway stopped; a message sent, in the outbox; `dev-fleet later dev-prose <B>` and then `dev-fleet later --unposted dev-prose <C>`; the gateway started | The message is held; B joins as a later message and C after it as the message shown after the hold, C the chat's newest; a reply written under C is typed with C as its context |

`<C>` ends with no question mark. Under `--unposted` it is no discussion's message until the hold, so the fleet's pass names no discussion for it (`own_discussion`): with a question mark, a scan of the loop that passed before the hold would page it as a prose question, and C would stand in the chat twice, as a `prose:` message and as the shown one. `<A>` and `<B>` are given none either: each becomes a later row, which the pass names by its discussion, but a scan of the loop may fall between the session's saying it and `dev-later`'s row.

`gateway.log` holds one `handover.held` line for each of rows 2 and 4, each with `kind` `own_discussion` and ids alone, and no `shape.failed`. Nothing in the fleet's `posts` is in another channel than `100`.

- [ ] **Step 3: Record it** in the phase's ledger: the table with what showed, the commit ids of the gateway, the app and the director's tip, and whatever surprised. A row that fails is a finding for the fix wave, not a change made at the terminal.

---

## Decisions this plan makes where the documents leave a choice

1. **Where the capture lives.** In the write's row of `answers`, in its `payload` (JSON): `shown`, `shown_kind`, `handed_over`, `held_logged`. No column, no table, and the store's schema version stays 9.
2. **When the marker is read and the mark written.** Inside `_carry`, under the session's lock, after the copy is checked and before the launcher is called; the mark goes in the transaction of the `calling` record, so that a submit whose mark cannot be written is not made, as one whose `calling` record cannot be.
3. **Who logs `handover.held`.** The engine's chat registration, at the write of John's message whose delivery reads `held_unsent`, through `note_held`, which is once by the row's own `held_logged`, across reshapes and restarts.
4. **A discussion id is loggable.** `logrule` takes 24 lowercase hex as a value that is logged as it stands: an id of the director's, of no word of anyone's.
5. **The rows ride on `Discussion`.** `Discussion.rows`, each `Row` with `posted`, so that the pair `(discussions, turns)` keeps its arity everywhere it is taken apart, and the engine's change test sees a row gained and a receipt moved with nothing added but the marker.
6. **The message before a shown row** is the newest of its discussion at or before the row's `created`, a reply placed at its send, as the chat places it; only `shown` rows collapse.
7. **A row brings a chat back** only where its message is then the chat's newest agent message of any source, as the store holds it (`store.newest_message`), and the chat's `since`, `ask`, chips, risk and `chat.last_agent_at` are that message's at every shaping (amended by the fix wave: the parked finding of Task 4 and ruling 22; as first built the comparison was with the shaped chat's `chat.last_agent_at`, and a reshape wrote the newest shaped message's ask over a newer prose page's). When the marker is lost, a row's stored message stays and the chat's `ask` and `since` fall back to its newest opening or reply (as first decided; the fix wave's first form kept the chat reading from the stored message, and its residual round, R2, took that back: the reading from the newest message of any source is made only while the copy carries the marker, a copy without it behaving as before the phase).
8. **How sockets are refused.** An audit hook on every event of the `socket` module but `socket.gethostname`, with `urllib.request.urlopen` replaced: name resolution is refused too, the import of `ssl` is not disturbed, and no test installs it in its own process.
9. **The fleet's pass names a discussion's own message by its discussion** (`own_discussion`, and `dev-scan`'s `discussion_id`), which needs the coordinator's two sentences, whose text is given above; Task 7 waits for them. `own_discussion` compares with white space folded on both sides.
10. **`dev-later`'s first check** is the launcher's own read of the copy's store, by the rule of `save`'s own step for a later message, narrowed to a main-channel surface; `dev-fleet later`'s text is the words after the title joined by one space.
11. **E-1 has a file of its own**, `tests/test_e2e_handover.py`; the three 20 s tests stay where they are and skip under the marker. The handover's names in the director's commit are pinned by name, never by their words.
12. **`--unposted` against rule 5:** by Task 6's check the fleet's unposted response stands under the newest prompt's request, which the chat knows, so the test asserts that the minute read is made and the chat stays open. A request that no discussion and no turn owns is shown by Task 4's unit test alone.
13. **Ruling 11 is contained** while it is `_markable`, `_apply_unread` and their two tests; Task 5 says how the implementer decides.
14. **The README is a task of its own**, as the brief names it; the commands it documents are Tasks 1, 6 and 7's.
15. **The launcher imports the copy's `notify_discord` itself** for a development subcommand, as it imports `command_judge`, and stands that module in: the stand-in does not follow the copy's import order (ruling 10).
16. **A real copy under the recorder gets the whole launch environment**: `development_env(cfg)` and `launch._development_path(cfg)`, the gateway's own function and not a second composition of the `PATH`, with an assertion that `agent-deck` resolves to the fleet's stand-in. `identity` and `discussion-submit` run under the recorder too, as a tripwire on the copy, though they are not stood in.
17. **The stub copy's probe lives in `pi_goal_context.py`**, one of the six names, so that the same stubs serve the launcher's tests and an approved copy; its tables have the columns that the gateway's reader reads.
18. **`dev-bind` with `channel` ends before any publish where `save` names a thread's discussion**, in the launcher's own words, as `dev-later` does; the exit and the empty stdout are C8.7's for a failed bind.
19. **The hera-marked files are the same at both commits**, seven files, and a baseline of the six that exist is run at 10abc17 before Task 6, so that "passed before Task 6" names a run that was made. `tests/test_e2e_ha.py` is named in neither: it holds no hera-marked test.
20. **Ruling 3's test is in `tests/test_ha_dispatch.py`**, on `chat_card`, `submitting` and `replied`; `tests/test_ha_intake.py` is not touched. `answers_row` gives the payload decoded, and both tests read it so.
21. **C8.12's sentence on a row that repeats a declared response is pinned in `tests/test_declared_leave.py`**, where `stood` and `accepted_chat` are both at hand, in Task 4; it is green as written, since no code changes.
22. **The two probes of ruling 17's first check stand in the plan whole.** The hook's probe names loopback alone: the planner's own named `discord.com` for its `https` case, which a hook that failed would have reached; the output is the same, checked by a run of both with the gateway's interpreter.

## What stays open

- **The contract sentences of Decision 9**, whose text is given under "What this plan needs" and for which Task 7 waits; and C4.6's sentence that rule 5's read "may close the chat" before the hold under `--unposted`: in the fleet it does not (Decision 12). C8.7's `dev-bind` row may also gain what Decision 18 builds, that `channel` ends before any publish where `save` names a discussion whose surface is not `channel`, as its `dev-later` row says; the code does not wait for it, the exit and the stdout being the row's already. All are the coordinator's text.
- **The dialog commit's copy under a `HOME` that is not John's** (Task 8's first test, which now runs `identity` and `discussion-submit` under it too): `monitor_sessions.py` and the fleet's stand-ins were read, not run, under one. If the copy's import or agent-deck's stand-in needs something of the real `HOME`, the implementer reports it; the test's proof must not be bought by running it under John's `HOME`.
- **The subcommands that run everywhere are not stood in** (C8.7), in development or in production: whether R1's path reads the Discord settings there is as it was, and is not this plan's.
- **Ruling 15's cost** stands for John: in a chat that a discussion binds, a reply written under a declared question's response, a prose page or a direct-route reply is captured `other` and held, and Send again is held again while that message is the chat's newest. A notification Reply to such a chat is held likewise.
- **What the fleet cannot show:** a later message under a request that John did not type (it needs a record such as a task notification before the response), and a thread's discussion with a thread, since the stand-in answers no thread call.
- **Every test body here was written from reading and never run** (Conventions), but for two that the repair ran from a scratch file against 5272e99: Task 4's `test_a_row_that_repeats_a_declared_response_ends_nothing_declared_on_the_chat` passed in its three cases, and Task 2's reply from a notification passed as far as the code of 5272e99 goes (the Reply accepted over a stored agent message, the payload's `route`, three keys submitted), its `shown` and `shown_kind` being Task 2's to make. The two probes of Task 6's Step 1 were run as they stand here, the transcript's against `thread_transcript.py` at 10abc17.

## Listed for John (from the rulings; nothing here is built otherwise)

- Rulings 2 to 6, 8 and 15 are built the conservative way: a reply whose chat ends with a message that the director does not hold, or holds in another discussion, is held (`other`, `another_discussion`), and `handover.held` counts how often. Reversing ruling 4 to today's behaviour is one condition in `capture`.
- A row appears in a chat only once Discord holds its post, and rows of the last 30 days appear on the marker's first day.
