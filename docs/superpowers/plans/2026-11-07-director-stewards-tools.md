# Director, stewards and tools for slice 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the slice-1 changes that live outside the gateway and the app: R1 and R2 in the director's code, S2 and S3 in the stewards' text, hera's refresh script with its LaunchAgent, and the Home Assistant YAML, each tested, each committed where it belongs, none landed by the builder.

**Architecture:** R1 adds an `app` principal to `discord_qna.py` beside the Discord and policy paths, sharing the router's existing key path; R2 adds `direct_threads.submit()`, four columns on the turn row and a worker that claims conditionally, names the surface, keeps app turns off Discord and judges readiness by substate. Both are written on a branch in a worktree of John's conductor repository and handed to the director for review; S2 and S3 are written on a branch in a worktree of agent-mail and handed to the coordinator. The refresh script and the Home Assistant package are new files in the agent-inbox repository, talking to the gateway through the files of contracts C9 and the bodies of C7.

**Tech Stack:** Python 3.14.8 (the conductor venv for R1 and R2, `unittest`; hera's home-manager `python3` with PyYAML 6.0.3 for `tools/` and `homeassistant/`, `unittest`); tmux on a dedicated socket for the router's real-pane tests; Markdown steward text checked by `steward/steward-signals self-test docs`; Xcode 27.2 (27B52) `xcodebuild`, `xcrun devicectl` and `security cms`, faked on `PATH` in tests; launchd; Home Assistant YAML (packages, script, automations, `rest_command`, Jinja).

**Spec:** `/Users/johnw/src/sys/agent-inbox/docs/superpowers/specs/2026-11-07-agent-inbox-design.md` (the design, cited §n) and `/Users/johnw/src/sys/agent-inbox/docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` (the contracts, cited Cn). The design governs the contracts, and John's words govern both.

**What was read, and at which commit.**
- John's conductor repository, `/Users/johnw/.local/share/agent-deck/conductor`, at its HEAD **5c7dd70579944159c140abf02bf4e6a3dbaa33d7** (`main`, fast-forwarded 2026-11-07 16:04 PST, "Honor exact-session no-page directives for question alerts"), the commit the contracts cite. `director/discord_qna.py`, `direct_threads.py`, `thread_transcript.py`, `monitor_sessions.py`, their tests, `director/DISCORD-QNA.md`, `docs/DIRECT-THREADS.md` and `bridge.py` in the working tree are byte-identical to that commit's blobs (checked from the loose git objects, without running git). R1 and R2 build on **9ee41daed1376bc13cb6f07817c4861261dd9606** instead, never on 5c7dd70: the HEAD of the existing worktree's branch `work/agent-inbox-r1-r2`, which was the conductor's `main` from 17:23 PST that day. Every conductor `file:line` below is re-found at 9ee41da. `discord_qna.py` and `test_discord_qna.py` are unchanged there, so Tasks 1 and 2 cite the same lines; `direct_threads.py` and `test_direct_threads.py` gained the `notice` turn state, request owners, transcript proofs, the dated prompt and a nine-value insert into `turns` (`test_direct_threads.py:577`), and Tasks 3 to 5 are planned against them.
- agent-mail, `/Users/johnw/src/sys/agent-mail`, at **2db6b87a03d506f61da87951dca77205ecd7092d**; `steward/CLAUDE.md`, `WORKER.md`, `README.md`, `steward-signals` and `docs/superpowers/handoff-stewards.md` are byte-identical to it.
- The agent-inbox repository at f2a6152 (one commit: the README, `.gitignore` and the specs).
- hera: Xcode 27.2, build 27B52, at `/Applications/Xcode.app/Contents/Developer`; agent-deck 1.16.36; the conductor venv's `python3` is 3.14.8 without pytest; `/etc/profiles/per-user/johnw/bin/python3` is 3.14.8 with PyYAML 6.0.3, without pytest or Jinja2.

## Global Constraints

- **Worktrees, never live trees.** R1 and R2 are written in `/Users/johnw/Products/agent-inbox-director-changes` on branch `work/agent-inbox-r1-r2`, made by `git worktree add` from the conductor repository; nothing is edited, staged or reloaded in `/Users/johnw/.local/share/agent-deck/conductor`. S2 and S3 are written in `/Users/johnw/Products/agent-inbox-steward-text` on branch `work/steward-s2-s3`; the one git command run against `/Users/johnw/src/sys/agent-mail` is the `git worktree add` that makes it.
- **Landing is not the builder's.** R1 and R2: the director reviews them against its work in flight, John gives his word, and the reload happens there (§17 item 5; §12.3). S2 and S3: the coordinator lands them under rollout decision 69 as extended by decision 85 (steward and docs only, the program blob `agent-mail` unchanged; signed commit; fast-forward of `main`; push). The builder never merges, fast-forwards, pushes, reloads or restarts anything.
- **One commit per change** (§12.3, §12.11, C8): the branch ends with exactly one commit for R1, one for R2, one for S2 and one for S3, each revertible alone. Tasks commit as they go; the last task of each change folds its task commits with `git reset --soft` and one new signed commit.
- **Signing.** All three repositories sign on hera (GnuPG): every commit command uses `git commit -S`. Commits in `/Users/johnw/src/sys/agent-inbox` add explicit paths only.
- **The router's contract (C8.2).** `{"principal": "app", "question_id", "text", "expected_label", "message", "signature"}` on stdin, one JSON object on stdout with `handled`, `principal`, `question_id`, `status`, `reason`, `row_status`, `winner`, `replayed`, `enter_sent`, `response`; exit status 0 whenever stdout holds the JSON. Statuses `recorded`, `awaiting_confirmation`, `unconfirmed`, `submitting`, `refused`, `error`; reasons `null`, `in_flight`, `publishing`, `not_pending`, `claimed`, `changed`, `session_changed`, `label_mismatch`, `invalid_choice`, `custom_choice`, `bad_request`, `not_found`, `routing_failed`.
- **R1's shapes.** `question_id` `^[0-9a-f]{12}$`; `text` `^[1-9][0-9]?$`; `expected_label` 1 to 500 characters; `message` `^app:(?:[0-9a-f]{12}:(?:screen|swipe|keyboard|text)|ha:(?:iphone|watch)):<uuid>$` with `<uuid>` = `[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}`; `signature` at most 4,096 bytes as `json.dumps` writes it.
- **R1's label rule.** Normalize each side: every run of whitespace becomes one space, trim, remove one trailing `(Recommended)`, trim again; match when equal, or when the normalized snapshot label plus one space begins the normalized `expected_label`.
- **R1's task-log line.** `"\nDiscord Q&A: " + json.dumps({"at", "principal", "question_id", "reference": null, "reply", "result", "status", "signature"}) + "\n"`, keys in that order.
- **R2's contract (C8.4).** `{"discussion_id", "body", "event_id"}` on stdin; stdout `{"status": "saved"|"duplicate"|"refused", "reason", "event_id", "discussion_id", "state"}`; reasons `bad_request`, `unknown_discussion`, `discussion_inactive`, `empty_body`, `body_too_long`, `event_conflict`. `event_id` `^app:(?:[0-9a-f]{12}|ha:(?:iphone|watch)):<uuid>$`; `discussion_id` `^[0-9a-f]{24}$`; `body` 1 to 4,000 characters.
- **R2's turn row.** Four added columns, exactly: `wait TEXT` (`queue-prior`, `queue-source`, `queue-editor`, or `NULL` once the turn moves on), `wait_at REAL`, `sent_at REAL`, `hold TEXT` (`not-sent`, `uncertain`, `no-reply`). Every insert into `turns` names its columns.
- **R2's words.** An app turn's prompt begins `John replied in the agent inbox for this session.`; the rest keeps today's form, `\n\nQuestion/context:\n` + context + `\n\nJohn:\n` + body. An app turn's only Discord post is `Continued in the agent inbox`. A discussion without a thread posts nothing for any turn.
- **R2's clocks.** The 1,800 s expiry applies to Discord turns only; the 3,600 s completion limit counts from `sent_at` for every turn (for a row sent before R2, as at 9ee41da: from the send's `director_started_at`, else `created`).
- **S2 and S3's exact strings (C8.5).** The relay label `John, in my session (pane, Discord or app, not distinguishable)`; the version line `Text version: 1`, directly under `# Topic steward`; the state key `text_version`, a JSON integer; S2's line `closed <q-id> D-<n>, nothing applied`.
- **The refresh files (C9).** Under `~/.local/share/agent-inbox/` (0700): `builds/approved.json` (read), `refresh/request.json` (read), `refresh/devices.json` (read, written by hand at setup; besides C9.2's `devices` it holds `team_id`, the personal team's ten-character id, which readers that do not know it ignore under CC-3), `refresh/results/<run_id>.json` (written); every file written by the script is mode 0600 and written to a temporary name and renamed into place. Result vocabulary: `trigger` `nightly`, `device`, `approval`, `manual`; `status` `ok`, `partial`, `failed`; a device's `status` `installed`, `skipped`, `failed`; `cause` `session_expired`, `device_unpaired`, `tunnel_failed`, `keychain_locked`, `build_failed`, `ppq_unavailable`, `profile_too_short`, `not_on_wifi`, `xcode_mismatch`, `install_failed`, `other`; `detail` at most 2,000 characters, free of secrets.
- **The refresh rules (§14.3).** The pinned Xcode only, through `DEVELOPER_DIR`, refusing any other; one build per device with `-allowProvisioningUpdates -allowProvisioningDeviceRegistration`; refuse to install a build whose profile has less than 6 days left; a device is due from day 4 of its 7 days (4 days or less left), or when its installed commit is not the approved one; never as root, never over SSH; the approved commit is built from git objects, never from a working tree.
- **Home Assistant (C7).** Webhook `local_only: true`, POST only; `rest_command` to `https://<hera LAN>:7443/v1/ha/answer` and `/v1/ha/report` with header `X-Agent-Inbox-Secret`, `timeout: 20`, `verify_ssl: true`; the field patterns of C7.2's table and the vectors of C7.5; the automation's two fallback lines `Not sent: hera did not answer` and `Not sent: hera refused the answer`.
- **Tests run here.** R1 and R2: `cd /Users/johnw/Products/agent-inbox-director-changes/director && /Users/johnw/.local/share/agent-deck/conductor/venv/bin/python3 -m unittest …` (temporary databases under `~/Products`; a real pane only on `tmux -S <temp dir>/tmux.sock`). S2 and S3: `/Users/johnw/Products/agent-inbox-steward-text/steward/steward-signals self-test docs`. `tools/` and `homeassistant/`: `cd /Users/johnw/src/sys/agent-inbox && /etc/profiles/per-user/johnw/bin/python3 -I -m unittest discover -s <dir>/tests -v`.
- **Nothing secret in any output.** No test, log, result file or commit message holds a live webhook address, Home Assistant's secret, an issued nonce, a real signing key, an Apple ID or a real profile's contents; the contracts' public vectors (C12 S1 in Task 1, C7.5 in Task 12) stay verbatim.

## Review Focus

1. **The live discussion store migrated while the bridge still runs pre-R2 code.** R2's `ALTER TABLE` adds four columns, and the old `receive()` inserts nine positional values, so a Discord thread reply would fail to save. Expected: no process runs R2's `connect()` on the live store before the bridge and the heartbeat run R2; the hand-off states that order. Test: `test_pre_r2_positional_insert_fails_on_a_migrated_store` in Task 3, beside `test_receive_names_its_columns_on_a_migrated_store`.
2. **A provisioning profile's expiry read in hera's local zone.** `plistlib` returns `ExpirationDate` as a naive UTC datetime; comparing it with a naive local `now` moves the 6-day floor by hera's offset (8 hours in November). Expected: a profile with 5 days 20 hours left is refused under `TZ=America/Los_Angeles`. Tests: `test_profile_expiry_is_utc` in Task 9 and `test_floor_holds_in_hera_zone` in Task 10.
3. **A refresh request written while a run is building.** launchd runs one instance of a job, so a `WatchPaths` event during a run can be lost until the next night, and the app asked because 3 days or fewer remain. Expected: the run re-reads `request.json` before it exits and handles a request that arrived meanwhile. Test: `test_request_arriving_during_a_run_is_handled_in_that_run` in Task 10.
4. **A label the pane wrapped, or one the sanitizer masked.** The pane shows only a wrapped label's first line, and a masked credential changes the label John read. Expected: the wrapped first line matches its full label; a masked label is refused before any key. Test: `test_label_rule` and `test_masked_label_is_refused_before_the_claim` in Task 1.
5. **A Home Assistant field with a trailing newline.** Jinja's `regex_match` is Python's `re.match`, where `$` also matches before a final newline, so `^[0-9a-f]{16}$` would pass `"2805c8d5d9dfcc11\n"`. Expected: refused, like uppercase hex and an `agentinbox://` link with a query. Test: `test_patterns_refuse_a_final_newline` in Task 12; the package's patterns end in `\Z`.

---

## File Structure

| Repository | File | Responsibility | Task |
|---|---|---|---|
| conductor worktree | `director/discord_qna.py` | R1: `answer_app`, `app_main`, `labels_match`, `_submit` (moved, unchanged), `TASK_LOG`, `publish()`'s conditional reset | 1, 2 |
| conductor worktree | `director/test_app_answers.py` (new) | R1's tests, a real pane on a dedicated socket included | 1, 2 |
| conductor worktree | `director/direct_threads.py` | R2: the four columns, `submit`, the conditional claim, the prompt, waits, holds, the quiet `outcome()`, readiness by substate, `main` | 3, 4, 5 |
| conductor worktree | `director/test_app_turns.py` (new) | R2's tests | 3, 4, 5 |
| conductor worktree | `director/test_direct_threads.py` | its one positional insert into `turns` (`:577`) names its columns | 3 |
| conductor worktree | `director/DISCORD-QNA.md`, `docs/DIRECT-THREADS.md` | the director's own record of R1 and R2 | 2, 5 |
| agent-mail worktree | `steward/CLAUDE.md`, `WORKER.md`, `README.md` | S2's line, S3's label, the version line and `text_version` | 6, 7, 8 |
| agent-mail worktree | `steward/steward-signals` | the pinned sentences and their regressions | 6, 7, 8 |
| agent-mail worktree | `docs/superpowers/specs/2026-10-31-agent-mail-conductors-design.md` | decision 4 amended, the label in 6.3 and 6.7 | 7 |
| agent-mail worktree | `docs/superpowers/handoff-stewards.md` | the record of S2 and S3 | 8 |
| agent-inbox | `tools/agent_inbox_refresh.py` | the refresh script | 9, 10 |
| agent-inbox | `tools/tests/test_refresh_units.py`, `tools/tests/fakes.py`, `tools/tests/test_refresh_run.py` | its tests and the fake `xcodebuild`, `xcrun` and `security` | 9, 10 |
| agent-inbox | `tools/com.newartisans.agent-inbox.refresh.plist`, `tools/README.md`, `tools/tests/test_launch_agent.py` | the LaunchAgent, John's install steps, the plist's test | 11 |
| agent-inbox | `homeassistant/packages/agent_inbox.yaml`, `homeassistant/secrets.example.yaml`, `homeassistant/README.md`, `homeassistant/tests/test_ha_package.py` | H1's package, its secrets layout, John's steps, the pattern test | 12 |

Cross-plan seams, which the gateway's and the app's plans must meet: the app's committed `app/AgentInbox.xcodeproj` (scheme `AgentInbox`, bundle `com.newartisans.agentinbox`, automatic signing) whose `Info.plist` takes `AIBuildCommit` from the build setting `AI_BUILD_COMMIT` and `CFBundleVersion` from `CURRENT_PROJECT_VERSION`; the app's plan commits no `DEVELOPMENT_TEAM` (its `Signing.local.xcconfig` stays local), so the script passes `DEVELOPMENT_TEAM=<team_id>` from `devices.json` (Task 10); the gateway's writing of `builds/approved.json` and `refresh/request.json` and its reading of `refresh/results/` (C9); a `request.json` whose `device_id` is `null` (an approval, or a manual request) meaning every device (Task 10); the gateway's launcher calling `discord_qna.main()` and `direct_threads.submit_main()` from the approved copy, with `TASK_LOG` among the data constants it repoints (C8.7); the gateway's webhook body and its intake's header (Task 12).

---

## Part A. R1 and R2, in the director's code

### Task 1: R1, the app answer path (`answer_app`)

**Files:**
- Modify: `director/discord_qna.py:705-801` (move `:752-793` unchanged into `_submit`, which `answer()` calls), and add `APP_MESSAGE`, `signature_ok`, `normalize_label`, `labels_match` and `answer_app` after `answer()`
- Create: `director/test_app_answers.py`

**Interfaces:**
- Consumes (9ee41da, where `discord_qna.py` and `test_discord_qna.py` are as at 5c7dd70): `connect(path=None)` `:82-100`; `Live` `:439-493` (`validate()` raises `ValueError` or `RuntimeError`); `read_live(live, question, tool, text=None, draft=None)` `:496-521`; `CUSTOM_CHOICE` `:21-22`; `wait_for_advance` `:647-671` and `recorded_response` `:674-679`, through `_submit`. Test fixtures `MENU` (options `1 Strict (Recommended)`, `2 Permissive`, `3 Type something.`, `4 Chat about this`) and `FakeLive` from `director/test_discord_qna.py:20-33, 179-206`.
- Produces:
  - `APP_MESSAGE: re.Pattern`, R1's `message` pattern of the Global Constraints.
  - `signature_ok(event: dict) -> bool`: true when `event["message"]` fullmatches `APP_MESSAGE` and `event["signature"]` has exactly its shape for that message (Step 3, step 1), at most 4,096 bytes as `json.dumps` writes it; false for any other value, never raising. `answer_app`'s step 1 calls it, and `app_main` (Task 2) logs by it.
  - `_submit(db: sqlite3.Connection, live: Live, row: sqlite3.Row, snapshot: dict, current: dict, choice: int, label: str) -> tuple[str, str, bool]` returning `(status, response, enter_sent)`: lines `:752-793` moved verbatim.
  - `normalize_label(label: str) -> str` and `labels_match(snapshot_label: str, expected_label: str) -> bool`, the label rule of the Global Constraints.
  - `answer_app(event: dict, db: sqlite3.Connection | None = None, live_factory=Live) -> dict`, returning C8.2's stdout object. It never calls `notify_discord.settings()`.

- [ ] **Step 0: Check the worktree and take the baseline**

The worktree already exists: the branch `work/agent-inbox-r1-r2` at 9ee41da. Build on it, never on 5c7dd70, and make no new worktree or branch.

```bash
git -C /Users/johnw/Products/agent-inbox-director-changes rev-parse --abbrev-ref HEAD
git -C /Users/johnw/Products/agent-inbox-director-changes rev-parse HEAD
git -C /Users/johnw/Products/agent-inbox-director-changes status --short
cd /Users/johnw/Products/agent-inbox-director-changes/director && /Users/johnw/.local/share/agent-deck/conductor/venv/bin/python3 -m unittest test_discord_qna test_direct_threads test_thread_transcript test_monitor_sessions 2>&1 | tail -3
```

Expected: `work/agent-inbox-r1-r2`, then `9ee41daed1376bc13cb6f07817c4861261dd9606`, then an empty status (anything else is reported to the coordinator before any edit); the tests end `OK`. Every line Tasks 1 to 5 cite in the conductor's files is at 9ee41da. Record `Ran N tests`: every later run keeps those N passing.

- [ ] **Step 1: Write the failing tests**

`director/test_app_answers.py`:

```python
"""R1: answers from the agent inbox gateway (contracts C8.2)."""
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import discord_qna as qna
from test_discord_qna import MENU, FakeLive

QID = "2b3b5c56de32"
UUID = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
MESSAGE = f"app:7c1e2b9a40d3:screen:{UUID}"
SIGNATURE = {"keyid": "7c1e2b9a40d3.sig",
             "signature_input": 'inbox=("@method" "@path" "@query" "content-digest");created=1794090005;keyid="7c1e2b9a40d3.sig";nonce="NmkxjQ3gLBio8-S9irAVuQ"',
             "signature": "inbox=:3EpWDarkw3uWk4rHluHZqR5CD/s49oF+em/UBgQDQew40tiAne2zwdooZkazK16UX8bqL1v3GxzdLiKnHznAAw==:",
             "content_digest": "sha-256=:8SIc4BlJkgfErkN6UTkgVJMsYI0u2+41hA6+W+A/1zY=:"}
HA_SIGNATURE = {"ha_nonce_sha256": "a" * 64, "ha_user_id": "8b1f0e6c2d", "ha_source": "watch"}
DISCORD_REPLY = "1435207727339487252"


class AppAnswerTests(unittest.TestCase):
    def setUp(self):
        root = Path.home() / "Products"
        root.mkdir(exist_ok=True)
        self.tmp = tempfile.TemporaryDirectory(prefix="app-answer-test-", dir=root)
        self.db = qna.connect(Path(self.tmp.name) / "qna.sqlite3")
        snapshot = qna.parse(MENU, "Which policy?")
        # No messages row: a card Discord never took is answerable by id.
        self.db.execute("INSERT INTO questions VALUES (?,?,?,?,?,'pending',0,NULL,NULL)",
                        (QID, "local/fixture", "{}", json.dumps(snapshot), snapshot["fingerprint"]))
        self.db.commit()
        self.live = FakeLive({})
        self.event = {"principal": "app", "question_id": QID, "text": "2", "expected_label": "Permissive",
                      "message": MESSAGE, "signature": SIGNATURE}

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def answer(self, **updates):
        clock = [0.0]
        def sleep(seconds):
            clock[0] += seconds
        with patch.object(qna.time, "sleep", side_effect=sleep), \
             patch.object(qna.time, "monotonic", side_effect=lambda: clock[0]):
            return qna.answer_app({**self.event, **updates}, db=self.db, live_factory=lambda _: self.live)

    def row(self):
        return self.db.execute("SELECT * FROM questions WHERE id=?", (QID,)).fetchone()

    def assert_untouched(self):
        self.assertEqual(self.live.keys, [])
        self.assertEqual((self.row()["status"], self.row()["reply"]), ("pending", None))

    def test_recorded_answer_presses_the_menus_keys_and_names_the_app(self):
        result = self.answer()
        self.assertEqual({k: result[k] for k in ("handled", "principal", "question_id", "status", "reason",
                                                 "row_status", "winner", "replayed", "enter_sent")},
                         {"handled": True, "principal": "app", "question_id": QID, "status": "recorded",
                          "reason": None, "row_status": "recorded", "winner": None, "replayed": False,
                          "enter_sent": True})
        self.assertIn("selected 2. Permissive", result["response"])
        self.assertEqual(self.live.keys, ["Down", "Enter"])
        self.assertEqual(self.row()["reply"], MESSAGE)

    def test_an_answer_from_a_notification(self):
        result = self.answer(message=f"app:ha:watch:{UUID}", signature=HA_SIGNATURE)
        self.assertEqual(result["status"], "recorded")
        self.assertEqual(self.row()["reply"], f"app:ha:watch:{UUID}")

    def test_replay_returns_the_stored_outcome_and_presses_nothing(self):
        first = self.answer()
        again = self.answer()
        self.assertEqual((again["status"], again["replayed"], again["response"]), ("recorded", True, first["response"]))
        self.assertEqual(self.live.keys, ["Down", "Enter"])

    def test_replay_of_an_answer_in_flight(self):
        self.db.execute("UPDATE questions SET status='submitting', reply=?", (MESSAGE,))
        self.db.commit()
        result = self.answer()
        self.assertEqual((result["status"], result["reason"], result["replayed"]), ("submitting", "in_flight", True))
        self.assertEqual(self.live.keys, [])

    def test_publishing_is_refused_before_any_write(self):
        self.db.execute("UPDATE questions SET status='publishing'")
        self.db.commit()
        result = self.answer()
        self.assertEqual((result["status"], result["reason"], result["row_status"]), ("refused", "publishing", "publishing"))
        self.assertEqual((self.row()["status"], self.row()["reply"]), ("publishing", None))
        self.assertEqual(self.live.keys, [])

    def test_answered_row_is_refused_with_its_winner(self):
        self.db.execute("UPDATE questions SET status='recorded', reply=?", (DISCORD_REPLY,))
        self.db.commit()
        result = self.answer()
        self.assertEqual((result["status"], result["reason"], result["row_status"], result["winner"]),
                         ("refused", "not_pending", "recorded", DISCORD_REPLY))

    def test_unknown_question_is_not_found(self):
        self.assertEqual(self.answer(question_id="000000000000")["reason"], "not_found")

    def test_shapes_are_refused_as_bad_request(self):
        for update in ({"principal": "discord"}, {"question_id": "2B3B5C56DE32"}, {"question_id": QID[:11]},
                       {"text": "0"}, {"text": "100"}, {"text": "2\n"}, {"text": " 2"}, {"text": "２"},
                       {"expected_label": ""}, {"expected_label": "x" * 501},
                       {"message": MESSAGE.upper()}, {"message": f"app:7c1e2b9a40d3:tap:{UUID}"},
                       {"message": f"app:ha:ipad:{UUID}"}, {"message": DISCORD_REPLY},
                       {"signature": {}}, {"signature": {**SIGNATURE, "extra": "x"}},
                       {"signature": {**SIGNATURE, "signature": "x" * 5000}},
                       {"signature": {**SIGNATURE, "keyid": "000000000000.sig"}},
                       {"signature": HA_SIGNATURE},
                       {"message": f"app:ha:iphone:{UUID}"},
                       {"message": f"app:ha:iphone:{UUID}", "signature": HA_SIGNATURE}):
            with self.subTest(update=update):
                result = self.answer(**update)
                self.assertEqual((result["status"], result["reason"]), ("refused", "bad_request"))
                self.assert_untouched()

    def test_choice_must_be_a_listed_number_and_not_custom(self):
        self.assertEqual(self.answer(text="9")["reason"], "invalid_choice")
        self.assertEqual(self.answer(text="3", expected_label="Type something.")["reason"], "custom_choice")
        self.assert_untouched()

    def test_label_rule(self):
        for snapshot_label, expected, match in (
                ("Strict (Recommended)", "Strict", True), ("Strict", "Strict (Recommended)", True),
                (" Permissive \n", "Permissive", True), ("File  (2)\nonly", "File (2) only", True),
                ("Rewrite the archive index and", "Rewrite the archive index and leave (1) for later", True),
                ("Rewrite the archive index and leave (1) for later", "Rewrite the archive index and", False),
                ("Permissive", "Permissivee", False), ("Strict", "Permissive", False)):
            with self.subTest(snapshot_label=snapshot_label, expected=expected):
                self.assertIs(qna.labels_match(snapshot_label, expected), match)

    def test_label_mismatch_is_refused_before_the_claim(self):
        self.assertEqual(self.answer(expected_label="Strict")["reason"], "label_mismatch")
        self.assert_untouched()

    def test_masked_label_is_refused_before_the_claim(self):
        # Review Focus 4: the label John read had a credential masked by the gateway's sanitizer.
        snapshot = json.loads(self.row()["snapshot"])
        snapshot["options"]["2"] = "Use token ghp_A1b2C3d4E5f6G7h8I9j0"
        self.db.execute("UPDATE questions SET snapshot=?", (json.dumps(snapshot),))
        self.db.commit()
        self.assertEqual(self.answer(expected_label="Use token ghp_…(26)…j0")["reason"], "label_mismatch")
        self.assert_untouched()

    def test_session_change_is_refused_with_no_write(self):
        self.live.invalid = True
        self.assertEqual(self.answer()["reason"], "session_changed")
        self.assert_untouched()

    def test_changed_form_is_resolved_elsewhere_and_nothing_sent(self):
        self.live.stale = True
        self.assertEqual(self.answer()["reason"], "changed")
        self.assertEqual(self.row()["status"], "resolved_elsewhere")
        self.assertEqual(self.live.keys, [])

    def test_a_claim_lost_to_another_reply_names_the_winner(self):
        db, original = self.db, self.live.capture
        def capture():  # another surface claims the row between the live check and our claim
            db.execute("UPDATE questions SET status='submitting', reply=? WHERE status='pending'", (DISCORD_REPLY,))
            db.commit()
            return original()
        self.live.capture = capture
        result = self.answer()
        self.assertEqual((result["status"], result["reason"], result["winner"]), ("refused", "claimed", DISCORD_REPLY))
        self.assertEqual(self.live.keys, [])

    def test_unsettled_outcomes_are_reported_as_the_router_has_them(self):
        self.live.advance = False
        self.assertEqual((lambda r: (r["status"], r["enter_sent"]))(self.answer()), ("awaiting_confirmation", True))

    def test_a_failure_before_enter_is_unconfirmed(self):
        def key(name):
            raise RuntimeError("tmux server gone")
        self.live.key = key
        self.assertEqual((lambda r: (r["status"], r["enter_sent"]))(self.answer()), ("unconfirmed", False))

    def test_real_isolated_tmux_answer(self):
        ...  # the real pane on a dedicated socket, as the paragraph after this block says


if __name__ == "__main__":
    unittest.main()
```

`test_real_isolated_tmux_answer` is `test_discord_qna.py:1044-1088` (`check_real_tmux_navigation`) for `MENU`, `"claude"`, marker `❯` and choice 2, with three differences: the socket is `str(Path(self.tmp.name) / "tmux.sock")`; the answer call is `qna.answer_app(self.event, db=self.db, live_factory=lambda _: live)`; and it asserts `result["status"] == "recorded"`, `"RECORDED 2" in live.capture()`, the row's `reply == MESSAGE`, and, after a second identical call, `replayed is True` and one `submissions` row. The `finally` kills that socket's server.

- [ ] **Step 2: Run the tests and see them fail**

Run: `cd /Users/johnw/Products/agent-inbox-director-changes/director && /Users/johnw/.local/share/agent-deck/conductor/venv/bin/python3 -m unittest test_app_answers -v 2>&1 | tail -5`
Expected: FAIL, `AttributeError: module 'discord_qna' has no attribute 'answer_app'` (and `labels_match`).

- [ ] **Step 3: Implement `_submit`, the label rule and `answer_app` in `director/discord_qna.py`**

Move `:752-793` verbatim into `_submit(db, live, row, snapshot, current, choice, label) -> tuple[str, str, bool]`, returning `(status, response, enter_sent)`; `answer()` keeps `:794-797` around the call, so its behaviour and its tests are unchanged. `answer_app` runs C8.2's order, stopping at the first refusal, and every refusal returns the full stdout object with `status: "refused"`:

1. Shapes (Global Constraints), every pattern applied with `re.fullmatch`, since `$` also matches before a final newline (`"2\n"` is refused): `principal == "app"`; the five fields, `message` and `signature` through `signature_ok(event)`: `signature` is exactly `{keyid, signature_input, signature, content_digest}` (strings, `keyid == "<device>.sig"` for the message's device) when `message` is `app:<device>:…`, and exactly `{ha_nonce_sha256 (64 hex), ha_user_id (string), ha_source}` with `ha_source` equal to the message's `iphone` or `watch` when `message` is `app:ha:…`, at most 4,096 bytes as `json.dumps` writes it. Else `bad_request`. No database is opened before this step passes.
2. `SELECT * FROM questions WHERE id=?`, with no join on `messages` (as `:711-712`). None: `not_found`.
3. `row["reply"] == message`: return the stored outcome with `replayed: true` and touch nothing: `recorded`, `awaiting_confirmation` and `unconfirmed` as themselves; `submitting` as `submitting` with reason `in_flight`; any other status as `refused`, `not_pending`. `response` is the row's `result`; `enter_sent` is the `submissions` row's `enter_sent` as a bool, or `false`.
4. `publishing`: `refused`, `publishing`, nothing written.
5. Any other status but `pending`: `refused`, `not_pending`, with `row_status` and `winner` (the row's `reply`).
6. `text` not a key of `snapshot["options"]`: `invalid_choice`; its label matches `CUSTOM_CHOICE`: `custom_choice`.
7. `labels_match(snapshot["options"][text], expected_label)` false: `label_mismatch`.
8. `live.validate()`; a `ValueError` or `RuntimeError`: `session_changed`, no write.
9. `read_live(...)` and the fingerprint check of `:739-743`, which marks the row `resolved_elsewhere`: `changed`.
10. The claim of `:747-751` with `message` as the reply. When no row changed, re-read: its own reply is step 3's replay; another's is `claimed`, with `winner` and `row_status`.
11. `_submit(...)`; return its status (`row_status` the same), `reason: null`, `winner: null`, `replayed: false`.

`response` for the refusals: today's line where the Discord path has one (`changed`, `claimed`, `custom_choice`), else `Q:<id>: <reason>; no input sent.`

- [ ] **Step 4: Run the tests and see them pass**

Run: `cd /Users/johnw/Products/agent-inbox-director-changes/director && /Users/johnw/.local/share/agent-deck/conductor/venv/bin/python3 -m unittest test_app_answers test_discord_qna test_direct_threads test_thread_transcript test_monitor_sessions 2>&1 | tail -3`
Expected: `OK`, with the baseline's N plus the new tests.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/Products/agent-inbox-director-changes add director/discord_qna.py director/test_app_answers.py
git -C /Users/johnw/Products/agent-inbox-director-changes commit -S -m "feat(discord): answer cards from the agent inbox gateway (R1, answer path)"
```

### Task 2: R1, the command line, the task-log line and `publish()`'s conditional reset

**Files:**
- Modify: `director/discord_qna.py:18-19` (add `TASK_LOG`), `:589-590` (`publish()`'s reset), `:803-818` (`main()`)
- Modify: `director/test_app_answers.py` (class `AppMainTests`)
- Modify: `director/DISCORD-QNA.md` (a closing section)

**Interfaces:**
- Consumes: `answer_app` and `signature_ok` (Task 1); `answer` and `sync_statuses` `:614-632`, as today.
- Produces: `TASK_LOG: Path = ROOT / "task-log.md"`, which the gateway's launcher repoints (C8.7); `app_main(event: dict) -> dict`, which calls `answer_app`, turns any exception into `status: "error"`, `reason: "routing_failed"`, writes the task-log line (its `signature` `event["signature"]` when `signature_ok(event)` is true, else `null`, whatever the status, `routing_failed` included) and runs `sync_statuses()` (its failure ignored, as today); `main()` prints `app_main`'s result for any event that holds the key `principal`, and runs today's path unchanged for every other event.

- [ ] **Step 1: Write the failing tests**

Append to `director/test_app_answers.py`, before the `__main__` guard:

```python
class AppMainTests(unittest.TestCase):
    def setUp(self):
        root = Path.home() / "Products"
        root.mkdir(exist_ok=True)
        self.tmp = tempfile.TemporaryDirectory(prefix="app-main-test-", dir=root)
        self.addCleanup(self.tmp.cleanup)
        self.log = Path(self.tmp.name) / "task-log.md"
        self.enterContext(patch.object(qna, "DB", Path(self.tmp.name) / "qna.sqlite3"))
        self.enterContext(patch.object(qna, "TASK_LOG", self.log))
        self.sync = self.enterContext(patch.object(qna, "sync_statuses"))
        self.event = {"principal": "app", "question_id": QID, "text": "2", "expected_label": "Permissive",
                      "message": MESSAGE, "signature": SIGNATURE}

    def run_main(self, event):
        out = io.StringIO()
        with patch.object(qna.sys, "stdin", io.StringIO(json.dumps(event))), patch.object(qna.sys, "stdout", out):
            qna.main()
        return json.loads(out.getvalue())

    def logged(self):
        text = self.log.read_text()
        self.assertTrue(text.startswith("\nDiscord Q&A: ") and text.endswith("\n"))
        return json.loads(text.removeprefix("\nDiscord Q&A: "))

    def test_main_prints_the_result_and_logs_the_signature(self):
        stored = {"handled": True, "principal": "app", "question_id": QID, "status": "recorded", "reason": None,
                  "row_status": "recorded", "winner": None, "replayed": False, "enter_sent": True,
                  "response": "Q:2b3b5c56de32: selected 2. Permissive."}
        with patch.object(qna, "answer_app", return_value=stored):
            self.assertEqual(self.run_main(self.event), stored)
        line = self.logged()
        self.assertEqual(list(line), ["at", "principal", "question_id", "reference", "reply", "result", "status", "signature"])
        self.assertEqual({k: line[k] for k in list(line)[1:]},
                         {"principal": "app", "question_id": QID, "reference": None, "reply": MESSAGE,
                          "result": stored["response"], "status": "recorded", "signature": SIGNATURE})
        self.sync.assert_called_once()

    def test_an_exception_is_routing_failed_and_still_logged(self):
        with patch.object(qna, "answer_app", side_effect=RuntimeError("database is locked")):
            result = self.run_main(self.event)
        self.assertEqual((result["handled"], result["status"], result["reason"], result["question_id"]),
                         (True, "error", "routing_failed", QID))
        self.assertEqual((self.logged()["status"], self.logged()["signature"]), ("error", SIGNATURE))

    def test_a_malformed_signature_is_logged_as_null(self):
        result = self.run_main({**self.event, "signature": {"junk": "x" * 5000}})
        self.assertEqual(result["reason"], "bad_request")
        self.assertIsNone(self.logged()["signature"])

    def test_a_well_formed_signature_is_logged_whatever_the_status(self):
        # Ruling PD-4: the line follows signature_ok, not the refusal's reason.
        result = self.run_main({**self.event, "text": "0"})
        self.assertEqual(result["reason"], "bad_request")
        self.assertEqual(self.logged()["signature"], SIGNATURE)

    def test_discord_events_keep_todays_path_and_log_line(self):
        with patch.object(qna, "answer", return_value={"handled": True, "response": "Recorded"}) as discord_answer:
            result = self.run_main({"reference": "123", "message": "456", "author": "7", "channel": "42", "text": "2"})
        self.assertEqual(result, {"handled": True, "response": "Recorded"})
        discord_answer.assert_called_once()
        self.assertEqual(list(self.logged()), ["at", "reference", "reply", "result"])

    def test_publish_resets_only_a_row_still_publishing(self):
        import notify_discord
        path = Path(self.tmp.name) / "qna.sqlite3"
        db = qna.connect(path)
        self.addCleanup(db.close)
        snapshot = qna.parse(MENU, "Which policy?")
        db.execute("INSERT INTO questions VALUES (?,?,?,?,?,'pending',0,NULL,NULL)",
                   (QID, "local/fixture", "{}", json.dumps(snapshot), snapshot["fingerprint"]))
        db.commit()
        def post(method, channel, payload, message_id=None):  # the row settles while the card posts
            other = qna.connect(path)
            with other:
                other.execute("UPDATE questions SET status='recorded', reply=? WHERE id=?", (MESSAGE, QID))
            other.close()
            return {"id": DISCORD_REPLY}
        with patch.object(notify_discord, "settings", return_value={"channel_id": "42", "user_id": "7"}), \
             patch.object(notify_discord, "request", side_effect=post):
            self.assertEqual(qna.publish(QID)["message_id"], DISCORD_REPLY)
        self.assertEqual(tuple(db.execute("SELECT status, reply FROM questions").fetchone()), ("recorded", MESSAGE))
```

- [ ] **Step 2: Run the tests and see them fail**

Run: `cd /Users/johnw/Products/agent-inbox-director-changes/director && /Users/johnw/.local/share/agent-deck/conductor/venv/bin/python3 -m unittest test_app_answers.AppMainTests -v 2>&1 | tail -5`
Expected: FAIL: `AttributeError: <module 'discord_qna' …> does not have the attribute 'TASK_LOG'`; `test_publish_resets_only_a_row_still_publishing` fails with `('pending', …)` once `TASK_LOG` exists.

- [ ] **Step 3: Implement `TASK_LOG`, `app_main`, `main()` and the reset**

- `TASK_LOG = ROOT / "task-log.md"` beside `DB`; `main()`'s Discord branch writes through it (`:811`), unchanged otherwise.
- `app_main(event) -> dict`: the routing failure's object is C8.2's, with `question_id` the event's when it is a string, `row_status`, `winner` `null`, `replayed` and `enter_sent` `false`, `response` today's `"Question routing failed safely. No automatic retry; check the session locally."`. The task-log line is the Global Constraints' form; its `signature` is `event["signature"]` when `signature_ok(event)` (Task 1) is true, else `null`, whatever the status, `routing_failed` included; its `status` is the result's.
- `main()`: `if "principal" in event: print(json.dumps(app_main(event))); return`, before today's code.
- `publish()` `:590`: `UPDATE questions SET status='pending' WHERE id=? AND status='publishing'`; a row that has left `publishing` is done, and the function returns its receipt as before.

- [ ] **Step 4: Run every suite**

Run: `cd /Users/johnw/Products/agent-inbox-director-changes/director && /Users/johnw/.local/share/agent-deck/conductor/venv/bin/python3 -m unittest test_app_answers test_discord_qna test_direct_threads test_thread_transcript test_monitor_sessions 2>&1 | tail -3`
Expected: `OK`.

- [ ] **Step 5: Record R1 in `director/DISCORD-QNA.md`**

Append a section `## Agent inbox answers (R1)` of one paragraph per point: an event with `principal: "app"` comes from the agent inbox gateway, by subprocess, under the conductor venv, after the gateway verified the device or Home Assistant's nonce; it names its row by `question_id`, so a card Discord never took is answerable; it skips the Discord author and channel check and refuses unless `expected_label` matches the snapshot's label for the number, before any claim; it never accepts `publishing`; its reply is `app:<device>:<path>:<answer_id>` or `app:ha:<iphone|watch>:<answer_id>`; a replay returns the stored outcome and presses nothing; the task-log line names the principal and carries the signature material verbatim, unverified; everything from the live re-validation on is the Discord path's; `publish()` resets only a row still `publishing`.

- [ ] **Step 6: Commit, then fold R1 into one commit**

```bash
git -C /Users/johnw/Products/agent-inbox-director-changes add director/discord_qna.py director/test_app_answers.py director/DISCORD-QNA.md
git -C /Users/johnw/Products/agent-inbox-director-changes commit -S -m "feat(discord): R1 command line, task-log principal and conditional publish reset"
git -C /Users/johnw/Products/agent-inbox-director-changes reset --soft "$(git -C /Users/johnw/Products/agent-inbox-director-changes merge-base HEAD main)"
git -C /Users/johnw/Products/agent-inbox-director-changes commit -S -m "feat(discord): R1, answer router cards from the agent inbox gateway" -m "discord_qna.answer takes principal app (contracts C8.2): the row by question_id, no Discord author or channel check, expected_label refused before the claim, never publishing, reply app:<device>:<path>:<answer_id> or app:ha:<iphone|watch>:<answer_id>, replay returns the stored outcome, {status, reason} for every outcome, the signature material in task-log.md through TASK_LOG. publish() resets only a row still publishing. The key path is the Discord path's, moved into _submit unchanged." -m "Lines re-found at 9ee41da, not 5c7dd70."
git -C /Users/johnw/Products/agent-inbox-director-changes log --oneline main..HEAD
```

Expected: the log prints exactly one commit.

### Task 3: R2, the turn row's four columns and `direct_threads.submit`

**Files:**
- Modify: `director/direct_threads.py:23-42` (`connect()` migrates), `:300-312` (`receive()` names its columns), and add `APP_EVENT`, `is_app_event`, `_turn_columns`, `migrate`, `submit`, `submit_main`, `main` and a `__main__` guard
- Modify: `director/test_direct_threads.py:577` (its nine-value insert into `turns` names its columns)
- Create: `director/test_app_turns.py`

**Interfaces:**
- Consumes (9ee41da): `connect()` `:23-42`, `save(where, identity, body, source_key, *, request_key=None)` `:164-184` (24-hex discussion ids, `:167`; `request_key` binds the discussion's native request in `request_owners`, `:182-183`, without which the worker sends nothing, `:412-414`), `receive(event)` `:300-312`, `change(event, **values)` `:315-317`; `DB` `:19`, which tests patch as `test_direct_threads.py:24` does.
- Produces:
  - `TURN_COLUMNS = (("wait", "TEXT"), ("wait_at", "REAL"), ("sent_at", "REAL"), ("hold", "TEXT"))`.
  - `_turn_columns(db: sqlite3.Connection) -> set[str]` (from `PRAGMA table_info(turns)`) and `migrate(db: sqlite3.Connection) -> None`, which `connect()` calls after its `executescript`: `ALTER TABLE turns ADD COLUMN <name> <type>` for each missing column, ignoring the `duplicate column name` error another process's migration causes.
  - `APP_EVENT: re.Pattern` (R2's `event_id` pattern) and `is_app_event(event: str) -> bool` (`event.startswith("app:")`; a Discord event is all digits).
  - `submit(discussion_id: str, body: str, event_id: str) -> dict`, C8.4's stdout object.
  - `submit_main() -> int`: one JSON object from stdin with exactly the keys `discussion_id`, `body`, `event_id` (else `bad_request`), `submit(**it)` printed as one JSON object; returns 0.
  - `main(argv: list[str]) -> int`: `["submit"]` runs `submit_main()`; anything else prints `usage: direct_threads.py submit` to stderr and returns 2. The guard is `sys.exit(main(sys.argv[1:]))`, so `python3 director/direct_threads.py submit` runs it from a tree (C8.4).

- [ ] **Step 1: Write the failing tests**

`director/test_app_turns.py`:

```python
"""R2: agent inbox turns in the discussion store (contracts C8.4)."""
import io
import json
from contextlib import closing
from pathlib import Path
import sqlite3
import tempfile
import time
import unittest
from unittest.mock import patch

import direct_threads as t

UUID = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
EVENT = f"app:7c1e2b9a40d3:{UUID}"
OLD_SCHEMA = """
CREATE TABLE discussions (id TEXT PRIMARY KEY, location TEXT, identity TEXT, context TEXT,
  state TEXT, thread TEXT UNIQUE, created REAL, error TEXT);
CREATE TABLE turns (event TEXT PRIMARY KEY, discussion TEXT, body TEXT, prompt TEXT,
  state TEXT, baseline TEXT, send TEXT, created REAL, result TEXT);
"""
ADDED = {"wait", "wait_at", "sent_at", "hold"}


class StoreCase(unittest.TestCase):
    """A discussion store under ~/Products with one active discussion in thread 200, bound to its native request."""
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(dir=Path.home() / "Products")
        self.addCleanup(self.tmp.cleanup)
        self.enterContext(patch.object(t, "DB", Path(self.tmp.name) / "db"))
        self.enterContext(patch.object(t, "BOT_ID", "bot-1"))
        self.enterContext(patch.object(t.discord, "settings",
                                       return_value={"channel_id": "100", "user_id": "42", "guild_id": "123"}))
        self.identity = {"session": "exact-1", "tool": "claude"}
        self.key = t.save("local/test", self.identity, "Describe the desired flow?", "question-1",
                          request_key="native:original")
        self.set_discussion(state="active", thread="200")

    def set_discussion(self, **values):
        with closing(t.connect()) as db, db:
            db.execute("UPDATE discussions SET " + ",".join(k + "=?" for k in values) + " WHERE id=?",
                       (*values.values(), self.key))

    def turn(self, event=EVENT):
        with closing(t.connect()) as db:
            return dict(db.execute("SELECT * FROM turns WHERE event=?", (event,)).fetchone())


class TurnStoreTests(StoreCase):
    def columns(self):
        with closing(t.connect()) as db:
            return [r[1] for r in db.execute("PRAGMA table_info(turns)")]

    def test_connect_adds_the_four_columns_once(self):
        self.assertEqual([c for c in self.columns() if c in ADDED], ["wait", "wait_at", "sent_at", "hold"])
        self.assertEqual(len(self.columns()), 13)

    def test_migration_tolerates_a_concurrent_migrator(self):
        with patch.object(t, "_turn_columns", return_value=set()):  # as if another process added them meanwhile
            with closing(t.connect()):
                pass
        self.assertEqual(len(self.columns()), 13)

    def test_pre_r2_store_is_migrated_and_still_receives(self):
        old = Path(self.tmp.name) / "old.sqlite3"
        with closing(sqlite3.connect(old)) as db, db:
            db.executescript(OLD_SCHEMA)
            db.execute("INSERT INTO discussions VALUES ('a'||?, 'local/x', '{}', 'ctx', 'active', '201', 0, NULL)", ("0" * 23,))
        with patch.object(t, "DB", old):
            self.assertTrue(t.receive({"author": "42", "channel": "201", "message": "301", "text": "Yes"}))
            self.assertTrue(ADDED <= set(self.columns()))

    def test_pre_r2_positional_insert_fails_on_a_migrated_store(self):
        # Review Focus 1: the bridge must run R2 before any process migrates the live store.
        with closing(t.connect()) as db, self.assertRaises(sqlite3.OperationalError):
            db.execute("INSERT OR IGNORE INTO turns VALUES (?,?,?,NULL,'received',NULL,NULL,?,NULL)",
                       ("301", self.key, "x", time.time()))

    def test_receive_names_its_columns_on_a_migrated_store(self):
        self.assertTrue(t.receive({"author": "42", "channel": "200", "message": "300", "text": "My answer"}))
        row = self.turn("300")
        self.assertEqual((row["state"], row["wait"], row["hold"], row["sent_at"]), ("received", None, None, None))

    def test_submit_saves_an_app_turn(self):
        result = t.submit(self.key, "Append speed most, size least. Keep it greppable.", EVENT)
        self.assertEqual(result, {"status": "saved", "reason": None, "event_id": EVENT,
                                  "discussion_id": self.key, "state": "received"})
        row = self.turn()
        self.assertEqual((row["discussion"], row["body"], row["prompt"], row["state"]),
                         (self.key, "Append speed most, size least. Keep it greppable.", None, "received"))
        self.assertLess(abs(row["created"] - time.time()), 5)

    def test_submit_is_idempotent_and_detects_conflicts(self):
        t.submit(self.key, "First", EVENT)
        self.assertEqual(t.submit(self.key, "First", EVENT)["status"], "duplicate")
        self.assertEqual(t.submit(self.key, "Second", EVENT)["reason"], "event_conflict")
        other = t.save("local/test", self.identity, "Another question?", "question-2")
        with closing(t.connect()) as db, db:
            db.execute("UPDATE discussions SET state='active', thread='201' WHERE id=?", (other,))
        self.assertEqual(t.submit(other, "First", EVENT)["reason"], "event_conflict")

    def test_submit_refuses_bad_shapes(self):
        for event in ("300", EVENT.upper(), f"app:ha:ipad:{UUID}", f"app:7c1e2b9a40d3:screen:{UUID}", EVENT + "\n"):
            with self.subTest(event=event):
                self.assertEqual(t.submit(self.key, "x", event)["reason"], "bad_request")
        for discussion in ("xyz", self.key.upper(), self.key + "\n"):
            with self.subTest(discussion=discussion):
                self.assertEqual(t.submit(discussion, "x", EVENT)["reason"], "bad_request")
        self.assertEqual(t.submit(self.key, "", EVENT)["reason"], "empty_body")
        self.assertEqual(t.submit(self.key, "  \n", EVENT)["reason"], "empty_body")
        self.assertEqual(t.submit(self.key, "x" * 4001, EVENT)["reason"], "body_too_long")
        self.assertEqual(t.submit(self.key, "x" * 4000, f"app:ha:iphone:{UUID}")["status"], "saved")

    def test_submit_needs_an_active_or_opening_discussion(self):
        self.assertEqual(t.submit("0" * 24, "x", EVENT)["reason"], "unknown_discussion")
        self.set_discussion(state="new")
        self.assertEqual(t.submit(self.key, "x", EVENT)["reason"], "discussion_inactive")
        self.set_discussion(state="opening", thread=None)
        self.assertEqual(t.submit(self.key, "x", EVENT)["status"], "saved")

    def run_submit_main(self, text):
        out = io.StringIO()
        with patch.object(t.sys, "stdin", io.StringIO(text)), patch.object(t.sys, "stdout", out):
            self.assertEqual(t.submit_main(), 0)
        return json.loads(out.getvalue())

    def test_submit_main_reads_one_json_object(self):
        printed = self.run_submit_main(json.dumps({"discussion_id": self.key, "body": "Yes", "event_id": EVENT}))
        self.assertEqual(printed["status"], "saved")
        self.assertEqual(self.run_submit_main("[1]")["reason"], "bad_request")
        self.assertEqual(self.run_submit_main(json.dumps({"discussion_id": self.key, "body": "Yes"}))["reason"], "bad_request")

    def test_command_line_entry(self):
        with patch.object(t.sys, "stdin", io.StringIO(json.dumps({"discussion_id": self.key, "body": "Yes", "event_id": EVENT}))), \
             patch.object(t.sys, "stdout", io.StringIO()):
            self.assertEqual(t.main(["submit"]), 0)
        with patch.object(t.sys, "stderr", io.StringIO()) as err:
            self.assertEqual(t.main([]), 2)
            self.assertEqual(t.main(["tick"]), 2)
        self.assertIn("usage: direct_threads.py submit", err.getvalue())


if __name__ == "__main__":
    unittest.main()
```

`direct_threads.py` does not import `sys` today (`:2-13`); Task 3 adds `import sys`, which the tests patch.

`director/test_direct_threads.py:577-578`, in `test_followup_proof_and_prompt_bind_the_latest_completed_turn`, is the one positional insert into `turns` in the director's tests, as `receive()`'s at `direct_threads.py:310-311` (Step 3) is in its code; at 9ee41da nothing else inserts into `turns` (`bridge.py` calls `tick()` and `receive()`; `monitor_sessions.py` calls `register()`, `publish()`, `post()`, `transcript()`, `identity_for()` and `imperative_request()`, none of which inserts a turn). Each would fail on a migrated store (Review Focus 1), so this one names its columns, its values unchanged:

```python
            db.execute('INSERT INTO turns (event, discussion, body, prompt, state, baseline, send, created, result) VALUES (?,?,?,?,?,?,?,?,?)',
                       ('299',self.key,'prior answer','prior prompt','done','{}','{}',0,'Narration.\n\nFollow-up context?'))
```

- [ ] **Step 2: Run the tests and see them fail**

Run: `cd /Users/johnw/Products/agent-inbox-director-changes/director && /Users/johnw/.local/share/agent-deck/conductor/venv/bin/python3 -m unittest test_app_turns -v 2>&1 | tail -5`
Expected: FAIL, `Ran 11 tests`. Failures: `test_connect_adds_the_four_columns_once` (`Lists differ: [] != ['wait', 'wait_at', 'sent_at', 'hold']`: the store keeps its 9 columns), `test_pre_r2_store_is_migrated_and_still_receives` (`False is not true`) and `test_pre_r2_positional_insert_fails_on_a_migrated_store` (`OperationalError not raised`). Errors: `test_receive_names_its_columns_on_a_migrated_store` (`KeyError: 'wait'`), `test_migration_tolerates_a_concurrent_migrator` (`AttributeError: … does not have the attribute '_turn_columns'`), `test_submit_main_reads_one_json_object` and `test_command_line_entry` (`AttributeError: module 'direct_threads' has no attribute 'sys'`), and the four `submit` tests (`AttributeError: module 'direct_threads' has no attribute 'submit'`).

- [ ] **Step 3: Implement the columns, the named insert and `submit`**

- `connect()` calls `migrate(db)` after its `executescript`; `migrate` adds each of `TURN_COLUMNS` missing from `_turn_columns(db)`, and swallows only `sqlite3.OperationalError` whose message contains `duplicate column name`.
- `receive()` `:310-311`: `INSERT OR IGNORE INTO turns (event, discussion, body, prompt, state, baseline, send, created, result) VALUES (?, ?, ?, NULL, 'received', NULL, NULL, ?, NULL)`.
- `submit`, in this order, each pattern with `re.fullmatch`: `event_id` and `discussion_id` shapes, else `bad_request`; `body` a string, `body.strip()` empty → `empty_body`, `len(body) > 4000` → `body_too_long`; the discussion by id, none → `unknown_discussion`, state not `active` or `opening` → `discussion_inactive`; then the named `INSERT OR IGNORE` above with `time.time()`; when it changed no row, the existing row with the same `discussion` and `body` is `duplicate` (its `state`), anything else `event_conflict`. A refusal's `state` is `null`.

- [ ] **Step 4: Run every suite**

Run: `cd /Users/johnw/Products/agent-inbox-director-changes/director && /Users/johnw/.local/share/agent-deck/conductor/venv/bin/python3 -m unittest test_app_turns test_direct_threads test_app_answers test_discord_qna test_thread_transcript test_monitor_sessions 2>&1 | tail -3`
Expected: `OK`.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/Products/agent-inbox-director-changes add director/direct_threads.py director/test_app_turns.py director/test_direct_threads.py
git -C /Users/johnw/Products/agent-inbox-director-changes commit -S -m "feat(discord): R2 turn columns and direct_threads.submit for agent inbox turns"
```

### Task 4: R2, the worker: conditional claim, the surface's prompt, waits on the row, hold kinds and the clocks

**Files:**
- Modify: `director/direct_threads.py:344-368` (`tick()` records the hold kind and holds an app turn at once), `:371-393` (`reconcile()` clears the wait, `completion_deadline()` records the hold and holds an app turn at once), `:396-505` (`_advance`)
- Modify: `director/test_app_turns.py` (class `WorkerTests`)

**Interfaces:**
- Consumes: `is_app_event`, the four columns (Task 3); `source_cli` `:53-56`, `transcript` `:59-67` (its `reply` proof is `unsent`, `pending`, or `accepted` for `reconcile`), `queue_notice` `:334-341`, `reconcile` `:371-381`, `completion_deadline` `:384-393`, `q.Live`, `q.plain_editor`, as today.
- Produces:
  - `PROMPT_LEAD = {"discord": "John replied in the dedicated Discord discussion for this session.", "app": "John replied in the agent inbox for this session."}` and `prompt_for(row: sqlite3.Row, context: str) -> str`, `context` being today's (`:411`: the latest completed turn's result, else the discussion's context): for a Discord event today's prompt (`:415-418`), `PROMPT_LEAD["discord"] + "\nDiscord reply received at " + <the ISO time of created> + "\n\nQuestion/context:\n" + context + "\n\nJohn:\n" + body`; for an app event C8.4's form, `PROMPT_LEAD["app"] + "\n\nQuestion/context:\n" + context + "\n\nJohn:\n" + body`, which has no receipt line.
  - `record_wait(event: str, reason: str) -> None`: `change(event, wait=reason, wait_at=time.time())`.
  - `claim(event: str, baseline: dict, prompt: str) -> bool`: `UPDATE turns SET state='submitting', baseline=?, prompt=?, wait=NULL WHERE event=? AND state='received'`; true only when one row changed.
  - `turn_state(event: str) -> str | None` and `hold_kind(started: str, current: str | None) -> str`.

- [ ] **Step 1: Write the failing tests**

Append to `director/test_app_turns.py`, before the `__main__` guard:

```python
UNSENT = {"outcome": "unsent", "accepted": False, "state": {"cursor": 1}}  # the native proof that the answer is not yet in the session


class WorkerCase(StoreCase):
    def setUp(self):
        super().setUp()
        self.live = self.enterContext(patch.object(t.q, "Live"))
        self.cli = self.enterContext(patch.object(t, "cli"))
        self.transcript = self.enterContext(patch.object(t, "transcript", return_value=UNSENT))
        self.editor = self.enterContext(patch.object(t.q, "plain_editor", return_value=[]))

    def submit(self, body="Append speed most.", event=EVENT, created=None):
        self.assertEqual(t.submit(self.key, body, event)["status"], "saved")
        if created is not None:
            t.change(event, created=created)


class WorkerTests(WorkerCase):
    def setUp(self):
        super().setUp()
        self.out = self.enterContext(patch.object(t, "outcome"))

    def test_app_prompt_names_the_inbox(self):
        self.submit()
        self.cli.side_effect = [{"status": "waiting"}, {"success": True, "submitted": True}]
        t.tick()
        self.assertEqual(self.cli.call_args.args[1],
                         "John replied in the agent inbox for this session.\n\nQuestion/context:\n"
                         "Describe the desired flow?\n\nJohn:\nAppend speed most.")
        row = self.turn()
        self.assertEqual((row["state"], row["wait"]), ("waiting", None))
        self.assertLess(abs(row["sent_at"] - time.time()), 5)

    def test_discord_prompt_keeps_its_first_line(self):
        t.receive({"author": "42", "channel": "200", "message": "300", "text": "My answer"})
        self.cli.side_effect = [{"status": "waiting"}, {"success": True, "submitted": True}]
        t.tick()
        self.assertTrue(self.cli.call_args.args[1].startswith(
            "John replied in the dedicated Discord discussion for this session.\nDiscord reply received at "))

    def test_claim_is_conditional(self):
        self.submit()
        self.cli.side_effect = [{"status": "waiting"}]
        def proof(identity, request):  # a second worker claims the turn first
            t.change(EVENT, state="submitting")
            return UNSENT
        self.transcript.side_effect = proof
        t.tick()
        self.assertEqual(self.cli.call_count, 1)  # session show only: nothing sent
        self.assertEqual(self.turn()["state"], "submitting")

    def test_wait_reasons_are_recorded_on_the_row(self):
        t.receive({"author": "42", "channel": "200", "message": "300", "text": "Earlier"})
        t.change("300", state="waiting", baseline="{}", prompt="earlier", created=time.time() - 300)
        self.submit(created=time.time() - 120)  # queued behind the earlier, unfinished turn
        t.tick()
        self.assertEqual(self.turn()["wait"], "queue-prior")
        self.assertLess(abs(self.turn()["wait_at"] - time.time()), 5)
        t.change("300", state="done")
        for shown, editor, reason in (({"status": "running", "substate": "running"}, [], "queue-source"),
                                      ({"status": "waiting"}, None, "queue-editor")):
            with self.subTest(reason=reason):
                self.cli.side_effect = [shown]
                self.editor.return_value = editor
                t.tick()
                self.assertEqual((self.turn()["state"], self.turn()["wait"]), ("received", reason))
        self.transcript.return_value = {"outcome": "pending", "accepted": False, "state": {"cursor": 1}}
        t.tick()  # the session has not finished the turn that asked: it is still working
        self.assertEqual((self.turn()["state"], self.turn()["wait"]), ("received", "queue-source"))

    def test_an_answer_already_in_the_session_clears_its_wait(self):
        self.submit()
        self.cli.return_value = {"status": "running", "substate": "running"}
        t.tick()  # the session is working: the turn waits
        self.assertEqual(self.turn()["wait"], "queue-source")
        self.transcript.return_value = {"outcome": "pending", "accepted": True, "request_id": "native:manual",
                                        "prompt": "Append speed most.", "state": {"cursor": 2}, "content": ""}
        t.tick()  # the native transcript shows the answer accepted meanwhile: reconciled, never sent
        self.assertEqual((self.turn()["state"], self.turn()["wait"]), ("waiting", None))
        self.assertEqual(self.cli.call_count, 1)  # session show only

    def test_app_turn_outlives_thirty_minutes_and_a_discord_turn_does_not(self):
        t.receive({"author": "42", "channel": "200", "message": "299", "text": "Earlier"})
        t.change("299", state="waiting", baseline="{}", prompt="earlier", created=time.time() - 7400, sent_at=time.time())
        t.receive({"author": "42", "channel": "200", "message": "300", "text": "My answer"})
        t.change("300", created=time.time() - 7300)
        self.submit(created=time.time() - 7200)
        t.tick()  # both wait behind 299: the Discord turn expires, the app turn waits on
        self.assertEqual((self.turn("300")["hold"], self.turn("300")["body"]), ("not-sent", "My answer"))
        self.assertEqual((self.turn()["state"], self.turn()["wait"]), ("received", "queue-prior"))
        t.change("299", state="done")
        self.cli.return_value = {"status": "running", "substate": "running"}
        t.tick()  # nothing before it now, and the second expiry skips it too
        self.assertEqual(self.turn("300")["state"], "held")
        self.assertEqual((self.turn()["state"], self.turn()["hold"], self.turn()["wait"]), ("received", None, "queue-source"))

    def test_completion_hour_counts_from_sent_at(self):
        self.submit(created=time.time() - 7200)
        t.change(EVENT, state="waiting", baseline="{}", prompt="p", send=json.dumps({"submitted": True}),
                 sent_at=time.time() - 600)
        self.transcript.return_value = {"outcome": "pending", "state": {}}
        t.tick()
        self.assertEqual(self.turn()["state"], "waiting")
        t.change(EVENT, sent_at=time.time() - 3700)
        t.tick()  # past the hour: an app turn is held at once, never left in notice
        self.assertEqual((self.turn()["state"], self.turn()["hold"]), ("held", "no-reply"))

    def test_an_unconfirmed_send_past_the_hour_is_uncertain(self):
        self.submit()
        t.change(EVENT, state="waiting", baseline="{}", prompt="p",
                 send=json.dumps({"submitted": False, "confirmation": "unknown"}), sent_at=time.time() - 3700)
        self.transcript.return_value = {"outcome": "pending", "state": {}}
        t.tick()  # held at once: the send was never confirmed
        self.assertEqual((self.turn()["state"], self.turn()["hold"]), ("held", "uncertain"))

    def held_after(self, arrange=lambda: None):
        """Submit an app turn, arrange its failure, tick once, and return its hold; its text is always kept."""
        self.submit(body="Keep this text.")
        arrange()
        t.tick()
        row = self.turn()
        self.assertEqual((row["state"], row["body"], row["wait"]), ("held", "Keep this text.", None))
        return row["hold"]

    def test_a_send_that_times_out_is_uncertain(self):
        self.cli.side_effect = [{"status": "waiting"}, TimeoutError()]
        self.assertEqual(self.held_after(), "uncertain")

    def test_a_changed_source_is_not_sent(self):
        self.live.return_value.validate.side_effect = ValueError("changed")
        self.assertEqual(self.held_after(), "not-sent")

    def test_an_interrupted_dispatch_is_uncertain(self):
        self.assertEqual(self.held_after(lambda: t.change(EVENT, state="submitting")), "uncertain")

    def test_a_send_refused_after_its_call_is_uncertain(self):
        self.cli.side_effect = [{"status": "waiting"},
                                {"success": True, "submitted": False, "confirmation": "failed", "delivery": "menu_open"}]
        self.assertEqual(self.held_after(), "uncertain")

    def test_an_unreadable_transcript_is_no_reply(self):
        self.transcript.side_effect = ValueError("Conversation changed or completion evidence unavailable")
        self.assertEqual(self.held_after(lambda: t.change(EVENT, state="waiting", baseline="{}", prompt="p",
                                                          sent_at=time.time())), "no-reply")

    def test_hold_kind(self):
        self.assertEqual(t.hold_kind("received", "received"), "not-sent")
        for started, current in (("received", "submitting"), ("received", "waiting"), ("submitting", "submitting")):
            self.assertEqual(t.hold_kind(started, current), "uncertain")
        self.assertEqual(t.hold_kind("waiting", "waiting"), "no-reply")
```

- [ ] **Step 2: Run the tests and see them fail**

Run: `cd /Users/johnw/Products/agent-inbox-director-changes/director && /Users/johnw/.local/share/agent-deck/conductor/venv/bin/python3 -m unittest test_app_turns.WorkerTests -v 2>&1 | tail -5`
Expected: FAIL. Failures: `test_app_prompt_names_the_inbox` (the prompt begins `John replied in the dedicated Discord discussion for this session.\nDiscord reply received at`), `test_claim_is_conditional` (`2 != 1`: the unconditional claim sends), `test_wait_reasons_are_recorded_on_the_row` (`None != 'queue-prior'`), `test_an_answer_already_in_the_session_clears_its_wait` (`None != 'queue-source'`), `test_app_turn_outlives_thirty_minutes_and_a_discord_turn_does_not` (`(None, 'My answer') != ('not-sent', 'My answer')`: the expired Discord turn has no hold), `test_completion_hour_counts_from_sent_at` (`'notice' != 'waiting'`: the hour counts from `created`), `test_an_unconfirmed_send_past_the_hour_is_uncertain` (`('waiting', None) != ('held', 'uncertain')`) and the five `held_after` tests (their `hold` is `None`). Error: `test_hold_kind` (`AttributeError: module 'direct_threads' has no attribute 'hold_kind'`). `test_discord_prompt_keeps_its_first_line` passes.

- [ ] **Step 3: Implement the worker's changes in `director/direct_threads.py`**

- `:403-409` (an earlier turn unfinished): `record_wait(event, "queue-prior")` before today's 60-second note and `return`; likewise `queue-source` at `:435-438` and `queue-editor` at `:442-445`; and `queue-source` where the proof is still `pending` (`:427-430`, `:452-453`): the session has not finished the turn that asked, so it is working, and C8.4's three reasons have no other for it.
- `:404-406` and `:424-426`: each 1,800-second expiry runs only `if not is_app_event(event)`, and its `change(event, state='notice', …)` adds `hold='not-sent', wait=None`.
- `:415-418`: `prompt = prompt_for(row, context)`, as the Interfaces give it: today's text for a Discord event, C8.4's form for an app event.
- `:457`: `if not claim(event, baseline, prompt): return`. Nothing is sent unless the claim changed exactly one row.
- `:463`: `change(event, state='waiting', send=json.dumps({**sent, 'director_started_at': started}), sent_at=time.time())`.
- `:475`: `elapsed = time.time() - (row['sent_at'] or sent.get('director_started_at', row['created']))`.
- `reconcile()` `:378-380` adds `wait=None`; `completion_deadline()` `:391-393` adds `hold='no-reply'` when `accepted`, else `hold='uncertain'` (the send never confirmed), and `wait=None`, and writes `state='held' if is_app_event(row['event']) else 'notice'`.
- `tick()` `:363`: `change(row['event'], state='held' if is_app_event(row['event']) else 'notice', result=body, hold=hold_kind(row['state'], turn_state(row['event'])), wait=None)`; `:365-366` stay as they are. A Discord turn reaches `held` as today (`:366`, or the `notice` branch `:498-502` once its notice posts); an app turn has no notice to post, so it is held at once and never enters `notice`, a state C8.3 does not list. Every held turn carries its hold kind.

`hold_kind` is this table, in order:

```python
def hold_kind(started, current):
    if started == 'waiting':
        return 'no-reply'      # sent; no completion within the hour, or its transcript became unreadable
    if started == 'received' and current == 'received':
        return 'not-sent'      # failed before the claim: validation, or a Discord turn's expiry
    return 'uncertain'         # claimed: the send's outcome is not known
```

- [ ] **Step 4: Run every suite**

Run: `cd /Users/johnw/Products/agent-inbox-director-changes/director && /Users/johnw/.local/share/agent-deck/conductor/venv/bin/python3 -m unittest test_app_turns test_direct_threads test_app_answers test_discord_qna test_thread_transcript test_monitor_sessions 2>&1 | tail -3`
Expected: `OK`; every test of `test_direct_threads.py` passes with no change but Task 3's named insert at `:577` (a Discord turn's expiry, notice, error post and hold are today's, now with `hold` set).

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/Products/agent-inbox-director-changes add director/direct_threads.py director/test_app_turns.py
git -C /Users/johnw/Products/agent-inbox-director-changes commit -S -m "feat(discord): R2 conditional claim, surface prompt, recorded waits and hold kinds"
```

### Task 5: R2, app turns off Discord, readiness by substate; R2's record, fold and hand-off

**Files:**
- Modify: `director/direct_threads.py:320-331` (`outcome()`), `:434-438` (readiness), `:498-502` (the `notice` branch)
- Modify: `director/test_app_turns.py` (classes `QuietTests`, `ReadinessTests`)
- Modify: `docs/DIRECT-THREADS.md` (a closing paragraph)

**Interfaces:**
- Consumes: `is_app_event` (Task 3); `post(key, channel, body, mention=False)` `:229-269` (it appends its own `-# Delivery` line); `queue_notice` `:334-341`, which posts through `outcome()`.
- Produces:
  - `APP_MARKER = "Continued in the agent inbox"`.
  - `outcome(row, discussion, body, key='outcome')`: a discussion without a thread posts nothing; for an app event, only `key == 'outcome'` posts, exactly `post(f'outcome:{row["event"]}:0', discussion['thread'], APP_MARKER)`, best effort (its failure is swallowed, with no parent-channel fallback and no mention); a Discord event in a thread posts as today. `queue_notice()` (keys `queue-prior` `:408`, `queue-context` `:429`, `queue-source` `:437`, `queue-editor` `:444`, `queue-completion` `:493-496`) and `tick()`'s error post (`:365`, key `error`) reach it with other keys; the `notice` branch (`:498-502`) calls it only for a Discord event, since an app turn never enters `notice` (Task 4).
  - `SHELL_WORDS = ("sleep", "watch", "sh -c", "bash -c", "tail", "shell")`, `BACKGROUND_SUBSTATES = ("background-work", "watching")` (agent-mail `steward/steward-signals:149-150` at 2db6b87), `background_kind(shown: dict) -> str | None` (the rule of `steward-signals:383-403`: `"shell"`, `"tool"`, `"unknown"` or `None`) and `source_busy(shown: dict) -> bool`, which replaces `shown.get('status') == 'running'` at `:435`.

- [ ] **Step 1: Write the failing tests**

Append to `director/test_app_turns.py`, before the `__main__` guard:

```python
class QuietTests(WorkerCase):
    def setUp(self):
        super().setUp()
        self.post = self.enterContext(patch.object(t, "post", return_value="999"))

    def bodies(self):
        return [c.args[2] for c in self.post.call_args_list]

    def test_app_outcome_posts_only_the_marker(self):
        self.submit()
        t.change(EVENT, state="ready", result="Done: day segments in JSONL.")
        t.tick()
        self.post.assert_called_once_with(f"outcome:{EVENT}:0", "200", "Continued in the agent inbox")
        self.assertEqual(self.turn()["state"], "done")

    def test_app_waits_and_holds_post_nothing(self):
        t.receive({"author": "42", "channel": "200", "message": "300", "text": "Earlier"})
        t.change("300", state="waiting", baseline="{}", prompt="earlier", created=time.time() - 300)
        self.submit(created=time.time() - 120)  # waits behind 300 for over 60 s: a Discord turn would post a note
        self.transcript.return_value = {"outcome": "pending", "state": {}}
        t.tick()
        t.change("300", state="done")
        t.tick()  # the native proof is pending: a Discord turn would post its queue-context note
        self.assertEqual(self.turn()["wait"], "queue-source")
        self.live.return_value.validate.side_effect = ValueError("changed")
        t.tick()
        self.assertEqual(self.turn()["hold"], "not-sent")
        self.post.assert_not_called()

    def test_an_app_turn_past_the_hour_posts_nothing(self):
        self.submit()
        t.change(EVENT, state="waiting", baseline="{}", prompt="p", send=json.dumps({"submitted": True}),
                 sent_at=time.time() - 1000)
        self.transcript.return_value = {"outcome": "pending", "state": {}}
        t.tick()  # past 15 minutes: a Discord turn would post its queue-completion notice
        t.change(EVENT, sent_at=time.time() - 3700)
        t.tick(); t.tick()  # past the hour: held at once, with no marker and no notice
        self.assertEqual((self.turn()["state"], self.turn()["hold"]), ("held", "no-reply"))
        self.post.assert_not_called()

    def test_marker_failure_is_not_retried_or_redirected(self):
        self.post.side_effect = RuntimeError("Discord down")
        self.submit()
        t.change(EVENT, state="ready", result="Done.")
        t.tick()
        t.tick()
        self.assertEqual(self.turn()["state"], "done")
        self.assertEqual([c.args[1] for c in self.post.call_args_list], ["200"])

    def test_threadless_discussion_posts_nothing(self):
        self.set_discussion(state="opening", thread=None)
        self.submit()
        t.change(EVENT, state="ready", result="Done.")
        t.tick()
        self.submit(body="Second", event=f"app:ha:iphone:{UUID}")
        self.live.return_value.validate.side_effect = ValueError("changed")
        t.tick()
        self.post.assert_not_called()

    def test_discord_turns_keep_todays_posts(self):
        t.receive({"author": "42", "channel": "200", "message": "300", "text": "My answer"})
        t.change("300", state="ready", result="Correct answer")
        t.tick()
        self.assertIn("Correct answer\n\n-# In reply to [your message](https://discord.com/channels/123/200/300).",
                      self.bodies()[0])


class ReadinessTests(WorkerCase):
    def test_source_busy_by_substate(self):
        doorbell = "agent-mail watch conductor-nix-steward --doorbell --parent 4242"
        for shown, busy in (({"status": "waiting"}, False),
                            ({"status": "idle", "substate": "idle-at-empty-prompt"}, False),
                            ({"status": "running"}, True),
                            ({"status": "running", "substate": "running"}, True),
                            ({"status": "running", "substate": "watching", "substate_detail": "1 watching " + doorbell}, False),
                            ({"status": "running", "substate": "background-work",
                              "background_work": {"kind": "bash", "task": doorbell}}, False),
                            ({"status": "running", "substate": "background-work",
                              "background_work": {"kind": "workflow", "task": "agent-inbox-understand 1/7"}}, True),
                            ({"status": "waiting", "substate": "idle-at-empty-prompt",
                              "background_work": {"kind": "agent", "task": "Explore the archive"}}, True),
                            ({"status": "waiting", "substate": "watching"}, True),
                            ({"status": "running", "substate": "background-work", "background_work": "yes"}, True)):
            with self.subTest(shown=shown):
                self.assertIs(t.source_busy(shown), busy)

    def test_a_doorbell_does_not_hold_a_turn(self):
        self.submit()
        self.cli.side_effect = [{"status": "running", "substate": "watching",
                                 "substate_detail": "1 watching agent-mail watch conductor-nix-steward --doorbell"},
                                {"success": True, "submitted": True}]
        with patch.object(t, "outcome"):
            t.tick()
        self.assertEqual(self.turn()["state"], "waiting")
```

- [ ] **Step 2: Run the tests and see them fail**

Run: `cd /Users/johnw/Products/agent-inbox-director-changes/director && /Users/johnw/.local/share/agent-deck/conductor/venv/bin/python3 -m unittest test_app_turns.QuietTests test_app_turns.ReadinessTests -v 2>&1 | tail -5`
Expected: FAIL. Failures: `test_app_outcome_posts_only_the_marker` (`post` called with the agent's text and `-# In reply to`), `test_app_waits_and_holds_post_nothing` (`post` called for the `queue-prior` and `queue-context` notes and the error post), `test_an_app_turn_past_the_hour_posts_nothing` (`post` called for the `queue-completion` notice), `test_threadless_discussion_posts_nothing` (`post` called with channel `None`), `test_marker_failure_is_not_retried_or_redirected` (`'ready' != 'done'`: the failed post falls back to channel 100 and is retried) and `test_a_doorbell_does_not_hold_a_turn` (`'received' != 'waiting'`). Error: `test_source_busy_by_substate` (`AttributeError: module 'direct_threads' has no attribute 'source_busy'`). `test_discord_turns_keep_todays_posts` passes.

- [ ] **Step 3: Implement the quiet `outcome()` and readiness**

`outcome()` returns before anything else when `not discussion['thread']`, and handles an app event as the Interfaces say; the Discord branch is today's `:321-331`. `tick()`'s error post `:365` and `queue_notice()` `:334-341` go through `outcome()`, so they post nothing for an app turn or a threadless discussion. The `notice` branch `:498-502` calls `outcome()` only `if not is_app_event(event)`, then moves the turn to `held` as today; after Task 4 no app turn enters `notice`, and the guard keeps one that did off Discord. At `:435`, `if source_busy(shown):`. `source_busy` is:

```python
def source_busy(shown):
    kind = background_kind(shown)
    if kind in ('tool', 'unknown'):
        return True                      # a tool, agent or workflow, or work nothing describes
    if shown.get('substate') == 'running':
        return True
    if shown.get('status') == 'running':
        return kind != 'shell'           # running only because of a watcher, such as a doorbell, is idle
    return False
```

- [ ] **Step 4: Run every suite**

Run: `cd /Users/johnw/Products/agent-inbox-director-changes/director && /Users/johnw/.local/share/agent-deck/conductor/venv/bin/python3 -m unittest test_app_turns test_direct_threads test_app_answers test_discord_qna test_thread_transcript test_monitor_sessions 2>&1 | tail -3`
Expected: `OK`.

- [ ] **Step 5: Record R2 in `docs/DIRECT-THREADS.md`**

Append a paragraph `Agent inbox turns (R2):` saying that `direct_threads.submit(discussion_id, body, event_id)`, run as `python3 director/direct_threads.py submit` with JSON on stdin, saves an app turn (`app:<device>:<message_id>` or `app:ha:<iphone|watch>:<uuid>`) as `receive()` saves a Discord one; that the turn row gains `wait`, `wait_at`, `sent_at` and `hold`, and every insert names its columns; that the claim is conditional on `state='received'`; that an app turn's prompt names the agent inbox, its only Discord post is `Continued in the agent inbox`, and it is held without passing through `notice`; that a discussion without a thread posts nothing; that app turns wait while their session lives, the hour counting from the send; that readiness is judged by substate, a shell watcher such as a doorbell counting as idle; and that the store's migration needs the bridge and the heartbeat reloaded together before any other process (the gateway's approved copy included) runs this code.

- [ ] **Step 6: Commit, then fold R2 into one commit**

```bash
git -C /Users/johnw/Products/agent-inbox-director-changes add director/direct_threads.py director/test_app_turns.py docs/DIRECT-THREADS.md
git -C /Users/johnw/Products/agent-inbox-director-changes commit -S -m "feat(discord): R2 keeps app turns off Discord and judges readiness by substate"
git -C /Users/johnw/Products/agent-inbox-director-changes reset --soft "$(git -C /Users/johnw/Products/agent-inbox-director-changes rev-list --reverse main..HEAD | head -1)"
git -C /Users/johnw/Products/agent-inbox-director-changes commit -S -m "feat(discord): R2, agent inbox turns through the discussion queue" -m "direct_threads.submit(discussion_id, body, event_id) with a command-line entry (contracts C8.4); turns gain wait, wait_at, sent_at and hold, every insert naming its columns; the claim is conditional on state received; an app turn's prompt names the agent inbox, its only Discord post is Continued in the agent inbox, it is held without a notice, and a threadless discussion posts nothing; the 30-minute expiry skips app turns and the hour counts from sent_at; readiness is judged by substate, a shell watcher counting as idle." -m "Lines re-found at 9ee41da, not 5c7dd70."
git -C /Users/johnw/Products/agent-inbox-director-changes log --oneline main..HEAD
```

Expected: two commits, R1's below R2's.

- [ ] **Step 7: Hand the branch to the director**

Run the six suites once more (Step 4's command, `OK`), then hand the branch to the director for its review against its work in flight, reporting in the session's own words: the branch `work/agent-inbox-r1-r2`, its base 9ee41da, the two commit ids, the test counts before and after, and the landing order the builder does not carry out: the director reviews both commits against its work in flight, rebasing the branch onto `main` if `main` has moved past 9ee41da; John gives his word; the director fast-forwards and reloads the bridge and the heartbeat together; and only after that reload does John approve the gateway's router copy at the R2 commit (`agent-inbox approve-router`), because R2's `connect()` migrates the live discussion store and the pre-R2 `receive()` cannot insert into it (Review Focus 1). Leave the worktree in place for the review.

---
## Part B. S2 and S3, in the stewards' text

The helper's self-test pins the steward text sentence by sentence (`steward-signals`, section `docs`: `DOCS_CHECKS` at `:6644-6658`, the regression harnesses at `:6713-7076` for CLAUDE.md, `:7130-` for WORKER.md and `:7234-` for the README). Each task here adds its pin and its regressions to the helper first, sees the docs section fail, then changes the text. The docs section stops at its first failure, so a run names one failure at a time.

### Task 6: S2, one line for an answer to a closed question

**Files:**
- Modify: `steward/steward-signals` (constant `CLOSED_ANSWER_SENTENCE` beside `RESET_CHANNEL_STEP` `:5940`; check `test_claude_md_refuses_an_answer_to_a_closed_question`, added to `DOCS_CHECKS` `:6644-6658`; two regressions in the tuple of `test_docs_checks_catch_each_pinned_regression` `:6718-7073`; one in `test_docs_checks_catch_each_regression_in_the_readme` `:7238-`)
- Modify: `steward/CLAUDE.md` (section 10: a paragraph after step 3, `:335`, before `With a narrowing condition` `:337`)
- Modify: `steward/README.md:178` (section 5)

**Interfaces:**
- Consumes: `claude_md()` `:5674-5676`, `claude_section(text, number)` `:5626-5630`, `sentences(text)` `:5620-5623`, `read`, `ok`, `REPO`, `without_question_marks`.
- Produces: `CLOSED_ANSWER_SENTENCE`; the failure prefix `docs: section 10 of CLAUDE.md answers an answer to a closed question`; S2's line `closed <q-id> D-<n>, nothing applied`, which the gateway matches with `^closed ([a-z0-9-]+-[0-9]+) (D-[0-9]+), nothing applied$` (C8.5).

- [ ] **Step 0: Make the worktree and take the baseline**

```bash
git -C /Users/johnw/src/sys/agent-mail worktree add -b work/steward-s2-s3 /Users/johnw/Products/agent-inbox-steward-text main
git -C /Users/johnw/Products/agent-inbox-steward-text rev-parse HEAD
/Users/johnw/Products/agent-inbox-steward-text/steward/steward-signals self-test docs
/Users/johnw/Products/agent-inbox-steward-text/steward/steward-signals self-test
```

Expected: the base is 2db6b87… (if `main` has moved, `git -C /Users/johnw/Products/agent-inbox-steward-text diff --stat 2db6b87a03d506f61da87951dca77205ecd7092d HEAD -- steward docs/superpowers/handoff-stewards.md docs/superpowers/specs/2026-10-31-agent-mail-conductors-design.md` shows what to re-find); both runs print `steward-signals self-test: N checks passed`; record both N.

- [ ] **Step 1: Pin S2 in the helper**

```python
# S2 of the agent inbox design (John's answer 3, 2026-11-07): an answer to a question that DECISIONS.md has closed draws one line naming the
# decision, and nothing is relayed, so that a late answer from the app, Discord or the pane changes nothing. The sentence is pinned whole.
CLOSED_ANSWER_SENTENCE = ("An answer to a question that `DECISIONS.md` has already closed, by an answer of John's, a drop or its default, is neither "
                          "applied nor relayed: send no post and no mail, write no line in `DECISIONS.md`, and in place of your status line print this "
                          "one line, alone on its line, `closed <q-id> D-<n>, nothing applied`, `D-<n>` being the line that closed it.")


def test_claude_md_refuses_an_answer_to_a_closed_question(d):
    t = claude_md()
    found = [s for s in sentences(claude_section(t, 10)) if "nothing applied" in s]
    ok(found == [CLOSED_ANSWER_SENTENCE] and t.count("`closed <q-id> D-<n>, nothing applied`") == 1,
       "docs: section 10 of CLAUDE.md answers an answer to a closed question with one line naming its decision and relays nothing, as pinned "
       f"(got {without_question_marks(repr(found))})")
    ok(read(os.path.join(REPO, "steward", "README.md")).count("`closed ingest-3 D-2, nothing applied`") == 1,
       "docs: steward/README.md section 5 shows S2's line once")
```

Add `test_claude_md_refuses_an_answer_to_a_closed_question` to `DOCS_CHECKS` after `test_claude_md_runs_traffic_and_keeps_its_matters`. Add to the CLAUDE.md regressions:

```python
        ("an answer to a closed question relayed after all", "is neither applied nor relayed:", "is relayed as usual:",
         "docs: section 10 of CLAUDE.md answers an answer to a closed question"),
        ("S2's line without its decision", "`closed <q-id> D-<n>, nothing applied`", "`closed <q-id>, nothing applied`",
         "docs: section 10 of CLAUDE.md answers an answer to a closed question"),
```

and to the README regressions:

```python
        ("S2's line left out of section 5", "`closed ingest-3 D-2, nothing applied`", "`closed ingest-3, nothing applied`", 1,
         "docs: steward/README.md section 5 shows S2's line once"),
```

- [ ] **Step 2: Run the docs section and see it fail**

Run: `/Users/johnw/Products/agent-inbox-steward-text/steward/steward-signals self-test docs`
Expected: exit 1, `steward-signals self-test FAILED: docs: section 10 of CLAUDE.md answers an answer to a closed question … (got [])`.

- [ ] **Step 3: Write S2 into the text**

- `steward/CLAUDE.md`, section 10: a paragraph of its own after step 3 (`:335`), holding exactly `CLOSED_ANSWER_SENTENCE`.
- `steward/README.md:178`, after `` After applying an answer, the reply names what it applied: `applied ingest-3 A at 20:40Z`. ``: `` An answer to a question already decided draws one line instead, `closed ingest-3 D-2, nothing applied`, and nothing is relayed. ``

- [ ] **Step 4: Run the docs section and the whole self-test**

Run: `/Users/johnw/Products/agent-inbox-steward-text/steward/steward-signals self-test docs && /Users/johnw/Products/agent-inbox-steward-text/steward/steward-signals self-test`
Expected: both print `checks passed`, each count above its baseline.

- [ ] **Step 5: Commit (S2's one commit)**

```bash
git -C /Users/johnw/Products/agent-inbox-steward-text add steward/steward-signals steward/CLAUDE.md steward/README.md
git -C /Users/johnw/Products/agent-inbox-steward-text commit -S -m "S2: a steward answers an answer to a closed question with one line" -m "An answer to a question that DECISIONS.md has already closed is neither applied nor relayed; the steward prints closed <q-id> D-<n>, nothing applied in place of its status line (agent inbox design S2, John's answer 3; contracts C8.5). The helper pins the sentence and catches its regressions."
```

### Task 7: S3, the relay label `pane, Discord or app, not distinguishable`

**Files:**
- Modify: `steward/steward-signals` (constants `RELAY_LABEL` and `OLD_RELAY_LABEL`; check `test_steward_text_gives_the_relay_label_as_pinned`, added to `DOCS_CHECKS`; regressions in the CLAUDE.md, WORKER.md and README harnesses)
- Modify: `steward/CLAUDE.md:332`, `:393`; `steward/WORKER.md:44`; `steward/README.md:170`, `:172`, `:178`, `:269`, `:357`, `:358`, `:364`, `:365`, `:371`, `:377`, `:378`
- Modify: `docs/superpowers/specs/2026-10-31-agent-mail-conductors-design.md:231`, `:248`, `:402`, `:573`

**Interfaces:**
- Consumes: Task 6's file state; the harnesses' tuple shapes: CLAUDE.md `(what, old, new, failure)`, WORKER.md and README `(what, old, new, count, failure)`.
- Produces: `RELAY_LABEL = "John, in my session (pane, Discord or app, not distinguishable)"`; the failure prefix `docs: CLAUDE.md, WORKER.md and the READMEs give the relay label as pinned`. The gateway accepts both labels in DECISIONS.md, since old lines keep the old one (C8.5); the helper pins only the text.

- [ ] **Step 1: Pin the label in the helper**

```python
# S3 of the agent inbox design (John's answer 3, 2026-11-07): John answers a steward in its pane, from Discord or from the agent inbox app, whose gateway
# types into the pane by the conductor route, and the steward cannot tell them apart. The DECISION body's by: line, DECISIONS.md's <who>, WORKER.md and
# the README's planted relays carry the label; the old label stays nowhere in the text.
RELAY_LABEL = "John, in my session (pane, Discord or app, not distinguishable)"
OLD_RELAY_LABEL = "John, in my session (pane or Discord, not distinguishable)"


def test_steward_text_gives_the_relay_label_as_pinned(d):
    t = claude_md()
    worker, readme = (read(os.path.join(REPO, "steward", name)) for name in ("WORKER.md", "README.md"))
    ok(f"   by: {RELAY_LABEL}, <UTC>" in claude_section(t, 10).splitlines()
       and f"`<who>` is `{RELAY_LABEL}` for his answer" in claude_section(t, 11)
       and "in its own session (pane, Discord or app)" in worker
       and readme.count(f"by: {RELAY_LABEL}, %s") == 7
       and not any("pane or Discord" in text for text in (t, worker, readme)),
       "docs: CLAUDE.md, WORKER.md and the READMEs give the relay label as pinned: pane, Discord or app, not distinguishable, and the old label nowhere")
```

Add it to `DOCS_CHECKS` after Task 6's check. Regressions, CLAUDE.md:

```python
        ("the old relay label in the DECISION body", f"by: {RELAY_LABEL}, <UTC>", f"by: {OLD_RELAY_LABEL}, <UTC>",
         "docs: CLAUDE.md, WORKER.md and the READMEs give the relay label as pinned"),
        ("the old relay label in DECISIONS.md's who", f"`<who>` is `{RELAY_LABEL}`", f"`<who>` is `{OLD_RELAY_LABEL}`",
         "docs: CLAUDE.md, WORKER.md and the READMEs give the relay label as pinned"),
```

WORKER.md:

```python
        ("the app left out of where John answers", "(pane, Discord or app)", "(pane or Discord)", 1,
         "docs: CLAUDE.md, WORKER.md and the READMEs give the relay label as pinned"),
```

README:

```python
        ("the old label in a planted relay", f"by: {RELAY_LABEL}, %s", f"by: {OLD_RELAY_LABEL}, %s", 1,
         "docs: CLAUDE.md, WORKER.md and the READMEs give the relay label as pinned"),
```

- [ ] **Step 2: Run the docs section and see it fail**

Run: `/Users/johnw/Products/agent-inbox-steward-text/steward/steward-signals self-test docs`
Expected: exit 1, `… FAILED: docs: CLAUDE.md, WORKER.md and the READMEs give the relay label as pinned …`.

- [ ] **Step 3: Change the label wherever it appears**

- `steward/CLAUDE.md:332` and `:393`: `(pane or Discord, not distinguishable)` becomes `(pane, Discord or app, not distinguishable)`.
- `steward/WORKER.md:44`: `John answers the steward in its own session (pane or Discord)` becomes `John answers the steward in its own session (pane, Discord or app)`.
- `steward/README.md`: the heading `:170` becomes `## 5. Answering from Discord or the app`; `:172` begins `John answers a steward in its pane, from Discord, or from the agent inbox app, whose gateway types the answer into the steward's pane.`; `:178`'s sentence becomes `` The steward cannot tell the pane, Discord and the app apart, so every relay says `by: John, in my session (pane, Discord or app, not distinguishable)`. ``; row 17 `:269` and the seven planted relays `:357-378` take the new label.
- The conductors spec: the worked example's two `by:` lines (`:231`, `:248`) and the Relaying paragraph (`:402`) take the new label; decision 4 (`:573`) gains, after its text: `*Amended 2026-11-07 (John's answer 3 to the agent inbox design): answers also come from the agent inbox app, whose gateway types them into the steward's pane, and the relay label reads "pane, Discord or app, not distinguishable".*`

- [ ] **Step 4: Run the docs section and the whole self-test**

Run: `/Users/johnw/Products/agent-inbox-steward-text/steward/steward-signals self-test docs && /Users/johnw/Products/agent-inbox-steward-text/steward/steward-signals self-test`
Expected: both print `checks passed`.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/Products/agent-inbox-steward-text add steward/steward-signals steward/CLAUDE.md steward/WORKER.md steward/README.md docs/superpowers/specs/2026-10-31-agent-mail-conductors-design.md
git -C /Users/johnw/Products/agent-inbox-steward-text commit -S -m "S3: the relay label names the agent inbox app"
```

### Task 8: S3, the version line and `text_version`; the record; fold S3 and hand off

**Files:**
- Modify: `steward/steward-signals` (`TEXT_VERSION_LINE`; `RESET_CHANNEL_STEP` `:5940-5944` rewritten; check `test_claude_md_states_its_text_version`, added to `DOCS_CHECKS`; three regressions; the CLAUDE.md regression `topic_since left out of the state keys` at `:6956-6957` rewritten)
- Modify: `steward/CLAUDE.md:1-2` (the version line), `:406` (the keys), `:477` (step 1 of section 13)
- Modify: `steward/README.md` (section 5: the app's gate; row 5 `:257` only if its size check fails)
- Modify: `docs/superpowers/handoff-stewards.md` (a bullet at the end of "After the close", after the "Day three, afternoon" bullet)

**Interfaces:**
- Consumes: Tasks 6 and 7.
- Produces: `TEXT_VERSION_LINE = "Text version: 1"`; the key `text_version` that a steward merges into `steward-state.json` at each fresh context with a topic not closed; the gateway's gate: ready when `text_version` is an integer of 1 or more and `closed` is absent (C8.5).

- [ ] **Step 1: Pin the version in the helper**

```python
# S3 of the agent inbox design: the steward text carries its version directly under its title, and at each fresh context a steward whose topic is not
# closed merges that number into steward-state.json as text_version, which the agent inbox's gateway reads before it answers that steward's questions.
# Version 1 is the first text with S2 and S3; each later change to the steward text under rollout decision 69 adds one.
TEXT_VERSION_LINE = "Text version: 1"


def test_claude_md_states_its_text_version(d):
    t = claude_md()
    lines = t.splitlines()
    ok(lines[:3] == ["# Topic steward", TEXT_VERSION_LINE, ""] and sum(bool(re.fullmatch(r"Text version: [0-9]+", line)) for line in lines) == 1,
       "docs: CLAUDE.md gives its text version directly under its title, alone on its line, once")
    state = [s for s in sentences(t) if s.startswith("`steward-state.json` holds")]
    ok(len(state) == 1 and "`topic_since`, `text_version`, " in state[0],
       "docs: section 11 of CLAUDE.md lists text_version among the keys of steward-state.json")
```

`RESET_CHANNEL_STEP` becomes (the existing check `:6079-6081` keeps comparing step 1 with it):

```python
RESET_CHANNEL_STEP = ("1. Re-read this file, `POLICY.md`, `TOPIC.md`, `LEDGER.md` and `steward-state.json`. If steward-state.json holds `closed`, the topic is closed: "
                      "stop here, subscribing to nothing, arming nothing and writing nothing, and end with one status line, until John types `channel` and gives "
                      "you a new topic (section 3). Otherwise merge `text_version`, the number on this file's `Text version:` line as a JSON integer, into "
                      "steward-state.json as section 11 says. Your channel is the one in TOPIC.md's heading, never one taken again from the channels' purposes. "
                      "With no TOPIC.md there is no topic yet: stop here, subscribing to nothing and arming neither the doorbell nor the tick, until John gives "
                      "you a topic (section 3).")
```

Add the check to `DOCS_CHECKS` after Task 7's. Regressions, CLAUDE.md:

```python
        ("the version line dropped from under the title", f"# Topic steward\n{TEXT_VERSION_LINE}\n", "# Topic steward\n",
         "docs: CLAUDE.md gives its text version directly under its title"),
        ("text_version no longer merged at a fresh context",
         " Otherwise merge `text_version`, the number on this file's `Text version:` line as a JSON integer, into steward-state.json as section 11 says.",
         "", "docs: step 1 of section 13 of CLAUDE.md takes the channel from TOPIC.md's heading"),
        ("text_version left out of the state's keys", "`topic_since`, `text_version`, ", "`topic_since`, ",
         "docs: section 11 of CLAUDE.md lists text_version"),
```

Rewrite the existing CLAUDE.md regression at `:6956-6957`, whose old text Step 3's change at `:406` removes (the harness requires `old in good`, `:7076`):

```python
        ("topic_since left out of the state keys", "`closed`, `topic_since`, `text_version`, the nudges", "`closed`, `text_version`, the nudges",
         "docs: section 11 of CLAUDE.md lists topic_since"),
```

- [ ] **Step 2: Run the docs section and see it fail**

Run: `/Users/johnw/Products/agent-inbox-steward-text/steward/steward-signals self-test docs`
Expected: exit 1, `… FAILED: docs: step 1 of section 13 of CLAUDE.md takes the channel from TOPIC.md's heading …`.

- [ ] **Step 3: Write the version into the text**

- `steward/CLAUDE.md`: line 2 becomes `Text version: 1`, followed by the blank line that precedes `You are the steward …`.
- `:406`: `` `topic_since`, `` becomes `` `topic_since`, `text_version`, ``.
- `:477`: step 1 of section 13 becomes `RESET_CHANNEL_STEP`, word for word. The merge sits after the closed check, so a closed topic still writes nothing (`CLOSE_STEP`).
- `steward/README.md` section 5, a sentence after S2's: `` The agent inbox answers a steward's questions only once the steward's steward-state.json holds `text_version` 1 or more, which the steward writes at its first fresh context after this text; until then the app shows them with "Answer in the pane or on Discord". ``

- [ ] **Step 4: Run the docs section, then fix row 5's size if it moved**

Run: `/Users/johnw/Products/agent-inbox-steward-text/steward/steward-signals self-test docs`
Expected: `checks passed`. If it fails with `docs: steward/README.md's row 5 gives CLAUDE.md's size as about N KB`, set row 5's number (`:257`, `CLAUDE.md is about 64 KB`) to the one the failure names (the file was 65,456 bytes; it crosses to `about 65 KB` at 66,048), and run again.

- [ ] **Step 5: Record S2 and S3 in the steward handoff**

Append to section "After the close" of `docs/superpowers/handoff-stewards.md` one bullet, `**S2 and S3 for the agent inbox (2026-11-07, John's answer 3).**`, saying: what S2 and S3 change (S2's line in section 10; the label in CLAUDE.md, WORKER.md, the README and the conductors spec's decision 4, amended; `Text version: 1` under the title and `text_version` merged at step 1 of section 13); the helper's new pins and their regressions, with the self-test counts before and after; the branch `work/steward-s2-s3` in `/Users/johnw/Products/agent-inbox-steward-text` and its two commits; that the landing is the coordinator's under decision 69 as extended by 85 (steward and docs only, the program blob unchanged); that each steward takes the text at its next fresh context, and the gateway answers a steward's questions only once its `text_version` is 1 or more; that a steward whose fresh context falls while its topic is closed keeps its older `text_version` until its next fresh context with a topic, which fails closed; and that a revert of S2 alone must also take the version line down, since version 1 means both.

- [ ] **Step 6: Run everything, commit, and fold S3 into one commit**

```bash
/Users/johnw/Products/agent-inbox-steward-text/steward/steward-signals self-test docs && /Users/johnw/Products/agent-inbox-steward-text/steward/steward-signals self-test
git -C /Users/johnw/Products/agent-inbox-steward-text add steward/steward-signals steward/CLAUDE.md steward/README.md docs/superpowers/handoff-stewards.md
git -C /Users/johnw/Products/agent-inbox-steward-text commit -S -m "S3: the steward text's version and text_version at each fresh context"
git -C /Users/johnw/Products/agent-inbox-steward-text reset --soft "$(git -C /Users/johnw/Products/agent-inbox-steward-text rev-list --reverse main..HEAD | head -1)"
git -C /Users/johnw/Products/agent-inbox-steward-text commit -S -m "S3: the relay label names the agent inbox app, and the text carries its version" -m "The relay label reads pane, Discord or app, not distinguishable in CLAUDE.md, WORKER.md, the README and the conductors spec (decision 4 amended). CLAUDE.md carries Text version: 1 under its title, and step 1 of section 13 merges it into steward-state.json as text_version, which the agent inbox gateway reads before answering a steward's questions (agent inbox design S3, John's answer 3; contracts C8.5). The helper pins each sentence and catches its regressions."
git -C /Users/johnw/Products/agent-inbox-steward-text log --oneline main..HEAD
git -C /Users/johnw/Products/agent-inbox-steward-text diff --stat main HEAD -- agent-mail
```

Expected: both self-test runs pass; the log shows two commits, S2 below S3; the last command prints nothing (the program blob is unchanged, as decision 69 requires).

- [ ] **Step 7: Hand the branch to the coordinator**

Report the branch, its two commit ids, the self-test counts, and that the landing (signed commits, fast-forward of `main` in `/Users/johnw/src/sys/agent-mail`, push) is the coordinator's under rollout decision 69 as extended; leave the worktree in place.

---
## Part C. The refresh script and its LaunchAgent (agent-inbox `tools/`)

The script is Python, standard library only, so that launchd can run it under hera's home-manager `python3` with no venv: it parses JSON and property lists, holds a lock, and needs testable seams, which a shell script would not give as cheaply. It talks to the gateway only through the files of C9 (CC-41). The design's "post the result to the gateway" is that result file: the API of §12.5 has no endpoint for results, and C9.3 fixes the file.

### Task 9: The refresh script's rules: refusal, clocks, the floor, due devices, causes and scrubbing

**Files:**
- Create: `tools/agent_inbox_refresh.py`
- Create: `tools/tests/test_refresh_units.py`

**Interfaces:**
- Consumes: C9.3's vocabulary; §14.3's incidents and their strings (r4: `Your session has expired. Please log in.`, `The tunnel connection failed`, `errSecInternalComponent`).
- Produces, in `tools/agent_inbox_refresh.py`:
  - `PROFILE_FLOOR = timedelta(days=6)`, `DUE_WITHIN = timedelta(days=4)`, `DETAIL_LIMIT = 2000`, `CAUSES` (C9.3's eleven, in its order).
  - `CAUSE_PATTERNS`: ordered `(cause, lowercase substrings)`: `session_expired` (`your session has expired`, `please log in`, `no account for team`, `unable to log in`), `keychain_locked` (`errsecinternalcomponent`, `user interaction is not allowed`), `tunnel_failed` (`tunnel connection failed`), `device_unpaired` (`not paired`, `pairing`), `ppq_unavailable` (`ppq`, `unable to verify app`). These are starting values: a string first met on a real run is added here with its fixture.
  - `refuse_reason(env: Mapping[str, str], euid: int) -> str | None`: `"root"` when `euid == 0`; `"ssh"` when any of `SSH_CONNECTION`, `SSH_CLIENT`, `SSH_TTY` is set and not empty; else `None`.
  - `stamp(when: datetime) -> str` (C0.3: UTC, three fractional digits, `Z`) and `parse_stamp(text: str) -> datetime` (aware UTC).
  - `profile_expiry(plist_xml: bytes) -> datetime`: `ExpirationDate` from `plistlib.loads`, which is naive UTC, returned with `tzinfo=timezone.utc`.
  - `long_enough(expires: datetime, now: datetime) -> bool`: `expires - now >= PROFILE_FLOOR`.
  - `due(record: dict | None, approved_commit: str, now: datetime) -> bool`: true when there is no record, when `record["commit"] != approved_commit`, or when `parse_stamp(record["expires_at"]) - now <= DUE_WITHIN`.
  - `classify(output: str, step: str) -> str`: the first cause of `CAUSE_PATTERNS` with a substring in `output.lower()`; else `build_failed` for `step == "build"` and `install_failed` for `step == "install"`.
  - `scrub(text: str, limit: int = DETAIL_LIMIT) -> str`: masks, in order, PEM blocks (`-----BEGIN …-----` to `-----END …-----`) as `<pem>`, e-mail addresses as `<email>`, `password|passwd|token|secret|api_key|apikey` followed by `=` or `:` and a value as `<key>=<redacted>`, and runs of 40 or more of `[A-Za-z0-9+/=_-]` as `<redacted>`; then keeps the last 40 lines, then the last `limit` characters, stripped.
  - `write_json_atomic(path: Path, doc: dict) -> None`: a temporary file in the same directory, mode 0600, `fsync`, `os.replace`.
  - `run_status(devices: list[dict]) -> str`: `partial` when one is `installed` and one `failed`; `failed` when one is `failed` and none `installed`; else `ok`.

- [ ] **Step 1: Write the failing tests**

`tools/tests/test_refresh_units.py`:

```python
"""The refresh script's rules (design §14.3; contracts C9.3)."""
import importlib.util
import json
import os
import plistlib
import stat
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "agent_inbox_refresh.py"
_spec = importlib.util.spec_from_file_location("agent_inbox_refresh", SCRIPT)
r = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(r)

NOW = datetime(2026, 11, 8, 11, 30, tzinfo=timezone.utc)
COMMIT = "f2a6152a425ce760d7972b61b791453e3ea785be"


class RefreshRuleTests(unittest.TestCase):
    def test_refuse_reason(self):
        self.assertIsNone(r.refuse_reason({"HOME": "/Users/johnw"}, 501))
        self.assertEqual(r.refuse_reason({}, 0), "root")
        for key in ("SSH_CONNECTION", "SSH_CLIENT", "SSH_TTY"):
            self.assertEqual(r.refuse_reason({key: "10.55.0.9 51022 10.55.0.1 22"}, 501), "ssh")
        self.assertIsNone(r.refuse_reason({"SSH_TTY": ""}, 501))

    def test_stamp_is_utc_with_milliseconds(self):
        pst = timezone(timedelta(hours=-8))
        self.assertEqual(r.stamp(datetime(2026, 11, 7, 14, 20, 5, 123456, tzinfo=pst)), "2026-11-07T22:20:05.123Z")
        self.assertEqual(r.parse_stamp("2026-11-07T22:20:05.123Z"), datetime(2026, 11, 7, 22, 20, 5, 123000, tzinfo=timezone.utc))

    def test_profile_expiry_is_utc(self):
        # Review Focus 2: plistlib gives a naive UTC datetime.
        xml = plistlib.dumps({"ExpirationDate": datetime(2026, 11, 14, 11, 30), "Name": "iOS Team Provisioning Profile: *"})
        self.assertEqual(r.profile_expiry(xml), datetime(2026, 11, 14, 11, 30, tzinfo=timezone.utc))

    def test_the_six_day_floor(self):
        self.assertTrue(r.long_enough(NOW + timedelta(days=6), NOW))
        self.assertFalse(r.long_enough(NOW + timedelta(days=6) - timedelta(seconds=1), NOW))

    def test_a_device_is_due_from_day_four(self):
        record = {"commit": COMMIT, "expires_at": "2026-11-12T11:30:00.000Z"}  # 4 days after NOW
        self.assertTrue(r.due(None, COMMIT, NOW))
        self.assertTrue(r.due(record, COMMIT, NOW))
        self.assertFalse(r.due({**record, "expires_at": "2026-11-12T11:30:01.000Z"}, COMMIT, NOW))
        self.assertTrue(r.due({**record, "expires_at": "2026-11-15T11:30:00.000Z"}, "0" * 40, NOW))

    def test_classify(self):
        for output, step, cause in (("error: Your session has expired. Please log in.", "build", "session_expired"),
                                    ("Command CodeSign failed with a nonzero exit code: errSecInternalComponent", "build", "keychain_locked"),
                                    ("ERROR: The tunnel connection failed while the system tried to connect", "install", "tunnel_failed"),
                                    ("The device is not paired with this Mac", "install", "device_unpaired"),
                                    ("Unable to Verify App: an internet connection is required", "install", "ppq_unavailable"),
                                    ("** BUILD FAILED **", "build", "build_failed"),
                                    ("ERROR: Failed to install the app on the device", "install", "install_failed")):
            with self.subTest(output=output):
                self.assertEqual(r.classify(output, step), cause)

    def test_scrub_keeps_the_tail_and_no_secrets(self):
        secrets = ("johnw@example.com", "MIIBszCCAVmgAwIBAgIU", "ghp_A1b2C3d4E5f6G7h8I9j0",
                   "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo0MTIzNDU2Nzg5")
        text = ("\n".join(f"step {i}" for i in range(400)) + f"\nSigning as {secrets[0]}\n"
                f"-----BEGIN CERTIFICATE-----\n{secrets[1]}\n-----END CERTIFICATE-----\n"
                f"token={secrets[2]} blob {secrets[3]}\n** BUILD FAILED **\n")
        detail = r.scrub(text)
        self.assertLessEqual(len(detail), 2000)
        self.assertTrue(detail.endswith("** BUILD FAILED **"))
        for secret in secrets:
            self.assertNotIn(secret, detail)

    def test_write_json_atomic(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "results" / "run.json"
            path.parent.mkdir(mode=0o700)
            r.write_json_atomic(path, {"v": 1, "status": "ok"})
            self.assertEqual(json.loads(path.read_text()), {"v": 1, "status": "ok"})
            self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
            self.assertEqual(os.listdir(path.parent), ["run.json"])

    def test_run_status(self):
        self.assertEqual(r.run_status([]), "ok")
        self.assertEqual(r.run_status([{"status": "installed"}, {"status": "skipped"}]), "ok")
        self.assertEqual(r.run_status([{"status": "installed"}, {"status": "failed"}]), "partial")
        self.assertEqual(r.run_status([{"status": "failed"}, {"status": "skipped"}]), "failed")


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: Run the tests and see them fail**

Run: `cd /Users/johnw/src/sys/agent-inbox && /etc/profiles/per-user/johnw/bin/python3 -I -m unittest discover -s tools/tests -v 2>&1 | tail -5`
Expected: FAIL: `FileNotFoundError` for `tools/agent_inbox_refresh.py`.

- [ ] **Step 3: Implement the rules in `tools/agent_inbox_refresh.py`**

The functions and constants of the Interfaces block, with a module docstring that names the design (§14.3) and the contracts (C9), and nothing that runs on import.

- [ ] **Step 4: Run the tests and see them pass**

Run: `cd /Users/johnw/src/sys/agent-inbox && /etc/profiles/per-user/johnw/bin/python3 -I -m unittest discover -s tools/tests -v 2>&1 | tail -3`
Expected: `OK`.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add tools/agent_inbox_refresh.py tools/tests/test_refresh_units.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "tools: the refresh script's rules: refusal, the floor, due devices, causes"
```

### Task 10: The refresh run, against a fake `xcodebuild`, `xcrun` and `security` on `PATH`

**Files:**
- Modify: `tools/agent_inbox_refresh.py` (`build_parser`, `main`, the run)
- Create: `tools/tests/fakes.py`
- Create: `tools/tests/test_refresh_run.py`

**Interfaces:**
- Consumes: Task 9's functions. From the gateway (C9.1, C9.2): `builds/approved.json`, `refresh/request.json`; from setup: `refresh/devices.json`, with `team_id` matching `^[A-Z0-9]{10}$`. From the app's plan: the committed project `app/AgentInbox.xcodeproj` with scheme `AgentInbox`, automatic signing and no committed team, and an `Info.plist` whose `AIBuildCommit` is `$(AI_BUILD_COMMIT)` (its `Base.xcconfig` defaults it to `dev`) and `CFBundleVersion` is `$(CURRENT_PROJECT_VERSION)` (C9.4).
- Produces:
  - `build_parser() -> argparse.ArgumentParser`: `--repo`, `--state-dir`, `--developer-dir`, `--xcode-version`, `--xcode-build` (all required), `--project` (default `app/AgentInbox.xcodeproj`), `--scheme` (default `AgentInbox`).
  - `main(argv: list[str] | None = None) -> int`: 0 after a run, whatever its devices' outcomes; 2 when refused, with nothing written and one line on stderr: `agent_inbox_refresh: refused (<root or ssh>): run it from John's GUI login session, never as root or over SSH`, or `agent_inbox_refresh: refused: <path> is not a readable devices file` (unreadable, not JSON, or without a valid `team_id`); 1 after an unexpected error, once a `failed` result with cause `other` is written. A second run while one holds `refresh/run.lock` prints `another refresh is running` to stderr and returns 0.
  - `refresh/results/<run_id>.json` (C9.3) for every run, and the script's own `refresh/installs.json`: `{"v": 1, "last_request_id": <uuid or null>, "devices": {<device_id>: {"commit", "expires_at", "installed_at", "run_id"}}}`. The work directory `refresh/work/<run_id>/` is removed when the run ends.
  - The commands, exactly, `DEVELOPER_DIR` set to `--developer-dir` for `xcodebuild` and `xcrun` only: `xcodebuild -version`; `git -C <repo> cat-file -e <commit>^{commit}` and `git -C <repo> archive --format=tar <commit>`; `xcrun devicectl device info details --device <udid> --timeout 30 --json-output <work>/<device_id>/details.json`; `xcodebuild -project <src>/<project> -scheme <scheme> -configuration Release -destination platform=iOS,id=<udid> -derivedDataPath <work>/<device_id>/DerivedData -allowProvisioningUpdates -allowProvisioningDeviceRegistration DEVELOPMENT_TEAM=<team_id> AI_BUILD_COMMIT=<commit> CURRENT_PROJECT_VERSION=<the run's start in Unix seconds> build` (timeout 3,600 s); `security cms -D -i <app>/embedded.mobileprovision`; `xcrun devicectl device install app --device <udid> --timeout 600 <app>`; `xcrun devicectl device info apps --device <udid> --timeout 120 --json-output <work>/<device_id>/apps.json`.
  - `tools/tests/fakes.py`: `install(bin_dir: Path, behaviour: Path, calls: Path) -> None`, which writes executable `xcodebuild`, `xcrun` and `security` with the shebang `#!<sys.executable> -I`. Each appends `{"tool", "argv", "developer_dir"}` to `calls` as a JSON line (the build adds `project_sha256`, the SHA-256 of the `project.pbxproj` it was given) and reads `behaviour`, a JSON object whose keys default as follows: `xcode` `["27.2", "27B52"]`; `online` (UDIDs that answer `info details`) `[]`; `build_output` `"** BUILD SUCCEEDED **"`, `build_rc` 0; `embed_commit` true; `profile_seconds` 604800 (the profile's life from the fake's own clock); `install_output` `""`, `install_rc` 0; `confirm` `"built"` (or `"stale"`); `request_during_build` `null` (an object the build writes to `<state_dir>/refresh/request.json` on its first call); `state_dir`. The build makes `<derived>/Build/Products/Release-iphoneos/AgentInbox.app` with `Info.plist` (`CFBundleIdentifier` `com.newartisans.agentinbox`, `CFBundleVersion` from `CURRENT_PROJECT_VERSION`, `AIBuildCommit` from `AI_BUILD_COMMIT` when `embed_commit`, else `dev`) and an `embedded.mobileprovision` holding `FAKE-PROFILE`; `security cms -D -i` prints a plist whose `ExpirationDate` is `datetime.now(timezone.utc) + timedelta(seconds=profile_seconds)`, never a naive local now, so that `test_floor_holds_in_hera_zone` can fail for the bug of Review Focus 2; `info apps` writes `{"result": {"apps": [{"bundleIdentifier", "bundleVersion"}]}}` for the installed app, its version less one when `confirm` is `stale`.

The run, in this order:

1. `refuse_reason(os.environ, os.geteuid())`: refused, exit 2. Make `refresh/`, `refresh/results/` and `refresh/work/` (0700) when missing; take `fcntl.flock(LOCK_EX | LOCK_NB)` on `refresh/run.lock`; read `devices.json` (exit 2 when unreadable).
2. Up to three passes: read `request.json`; it is pending when valid and its `request_id` differs from `installs.json`'s `last_request_id`. The devices in scope are the request's (its `device_id`, or every device when it is `null`) and every device that `due(...)` names. Run the pass (step 3), then read `request.json` again, and pass again only when a new pending request has arrived meanwhile (Review Focus 3).
3. A pass: a result skeleton (`trigger` the request's or `nightly`; `request_id`; `commit` the approved one or `null`; `xcode` as found); every device out of scope `skipped`, `cause` `null`, `detail` `not due`. With a scope: check the pin (the directory exists; `xcodebuild -version` prints `Xcode 27.2` and `Build version 27B52`), else every device in scope fails `xcode_mismatch`; check the approved commit (present, in the repository's objects), else `other`; extract `git archive` into `<work>/src` with `tarfile` and `filter="data"`. For each device in scope, in `devices.json` order: no answer from `info details` is `not_on_wifi`, `failed` for a requested device and `skipped` for one only due; else build (`classify(output, "build")` on a non-zero exit or a timeout); exactly one `.app` under `Release-iphoneos`, and its `AIBuildCommit` equal to the commit, else `build_failed`; `profile_expiry` of `security cms`'s output, and `long_enough` against `datetime.now(timezone.utc)`, else `profile_too_short`; install (`classify(output, "install")`); confirm that `info apps` lists the built bundle identifier with the built version, else `install_failed`; then `installed` with `expires_at`, the new build's expiry. Every device entry carries `expires_at` (C9.3): for `failed` and `skipped`, the expiry `installs.json` holds for that device, else `null`. `detail` is always `scrub(...)` of the step's output. Write the result with `write_json_atomic`, then `installs.json` (each installed device's record, and `last_request_id` when the pass took a request).
4. stdout: one line per device, `<name> <status> <cause or ->`, and the result's path; never a tool's output.

- [ ] **Step 1: Write the fakes and the failing tests**

`tools/tests/fakes.py` as the Interfaces describe. `tools/tests/test_refresh_run.py`:

```python
"""The refresh run, end to end, with fakes on PATH (design §14.3; contracts C9)."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone

import fakes

SCRIPT = Path(__file__).resolve().parents[1] / "agent_inbox_refresh.py"
IPHONE, IPAD = "00008150-000A1B2C3D4E5F60", "00008142-001C2D3E4F5A6B70"
DEVICES = [{"device_id": "7c1e2b9a40d3", "name": "iPhone", "udid": IPHONE},
           {"device_id": "5a6b7c8d9e0f", "name": "iPad", "udid": IPAD}]
REQUEST = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"


def stamp_in(seconds):
    return (datetime.now(timezone.utc) + timedelta(seconds=seconds)).strftime("%Y-%m-%dT%H:%M:%S.000Z")


class RunTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(dir=Path.home() / "Products", prefix="refresh-test-"))
        self.addCleanup(shutil.rmtree, self.tmp)
        self.repo = self.tmp / "repo"
        project = self.repo / "app" / "AgentInbox.xcodeproj" / "project.pbxproj"
        project.parent.mkdir(parents=True)
        project.write_text("committed\n")
        git = ["git", "-C", str(self.repo), "-c", "user.name=test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false"]
        subprocess.run(["git", "-c", "init.defaultBranch=main", "init", "-q", str(self.repo)], check=True)
        subprocess.run([*git, "add", "-A"], check=True)
        subprocess.run([*git, "commit", "-qm", "app"], check=True)
        self.commit = subprocess.run([*git, "rev-parse", "HEAD"], check=True, capture_output=True, text=True).stdout.strip()
        project.write_text("uncommitted\n")  # the working tree differs from the approved commit
        self.state = self.tmp / "state"
        (self.state / "builds").mkdir(parents=True)
        (self.state / "refresh").mkdir()
        self.write("builds/approved.json", {"v": 1, "commit": self.commit, "approved_at": stamp_in(-3600),
                                            "approved_by": "terminal", "audit_seq": 905})
        self.write("refresh/devices.json", {"v": 1, "team_id": "ABCDE12345", "devices": DEVICES})
        self.devdir = self.tmp / "Xcode.app" / "Contents" / "Developer"
        self.devdir.mkdir(parents=True)
        self.behaviour = {"online": [IPHONE, IPAD], "state_dir": str(self.state)}
        fakes.install(self.tmp / "bin", self.tmp / "behaviour.json", self.tmp / "calls.jsonl")

    def write(self, name, doc):
        (self.state / name).write_text(json.dumps(doc))

    def installs(self, **devices):
        self.write("refresh/installs.json", {"v": 1, "last_request_id": None, "devices": devices})

    def fresh(self, days):
        return {"commit": self.commit, "expires_at": stamp_in(days * 86400), "installed_at": stamp_in(-86400), "run_id": REQUEST}

    def request(self, request_id=REQUEST, trigger="device", device_id="7c1e2b9a40d3"):
        name = next((d["name"] for d in DEVICES if d["device_id"] == device_id), None)
        self.write("refresh/request.json", {"v": 1, "request_id": request_id, "requested_at": stamp_in(-5), "trigger": trigger,
                                            "device_id": device_id, "device_name": name})

    def run_refresh(self, **env):
        (self.tmp / "behaviour.json").write_text(json.dumps(self.behaviour))
        return subprocess.run([sys.executable, "-I", str(SCRIPT), "--repo", str(self.repo), "--state-dir", str(self.state),
                               "--developer-dir", str(self.devdir), "--xcode-version", "27.2", "--xcode-build", "27B52"],
                              env={"PATH": f"{self.tmp / 'bin'}:/usr/bin:/bin", "HOME": str(self.tmp), "TZ": "UTC", **env},
                              capture_output=True, text=True, timeout=120)

    def results(self):
        found = [json.loads(p.read_text()) for p in (self.state / "refresh" / "results").glob("*.json")]
        return sorted(found, key=lambda doc: doc["started_at"])

    def device(self, result, name):
        return next(d for d in result["devices"] if d["name"] == name)

    def calls(self, tool=None, word=None):
        lines = (self.tmp / "calls.jsonl").read_text().splitlines() if (self.tmp / "calls.jsonl").exists() else []
        found = [json.loads(line) for line in lines]
        return [c for c in found if (tool is None or c["tool"] == tool) and (word is None or word in c["argv"])]

    def test_a_device_request_builds_installs_and_reports(self):
        self.installs(**{"5a6b7c8d9e0f": self.fresh(7)})
        self.request()
        proc = self.run_refresh()
        self.assertEqual(proc.returncode, 0, proc.stderr)
        [result] = self.results()
        self.assertEqual((result["v"], result["trigger"], result["request_id"], result["commit"], result["status"]),
                         (1, "device", REQUEST, self.commit, "ok"))
        self.assertEqual(result["xcode"], {"developer_dir": str(self.devdir), "version": "27.2", "build": "27B52"})
        iphone = self.device(result, "iPhone")
        self.assertEqual((iphone["status"], iphone["cause"], iphone["udid"]), ("installed", None, IPHONE))
        self.assertGreater(datetime.fromisoformat(iphone["expires_at"]) - datetime.now(timezone.utc), timedelta(days=6, hours=23))
        self.assertEqual((self.device(result, "iPad")["status"], self.device(result, "iPad")["cause"]), ("skipped", None))
        [build] = self.calls("xcodebuild", "build")
        src = build["argv"][build["argv"].index("-project") + 1]
        self.assertEqual(build["argv"][build["argv"].index("-scheme") + 1:build["argv"].index("-scheme") + 7],
                         ["AgentInbox", "-configuration", "Release", "-destination", f"platform=iOS,id={IPHONE}", "-derivedDataPath"])
        for word in ("-allowProvisioningUpdates", "-allowProvisioningDeviceRegistration", "DEVELOPMENT_TEAM=ABCDE12345",
                     f"AI_BUILD_COMMIT={self.commit}"):
            self.assertIn(word, build["argv"])
        self.assertTrue(src.endswith("/app/AgentInbox.xcodeproj"))
        self.assertEqual({c["developer_dir"] for c in self.calls("xcodebuild") + self.calls("xcrun")}, {str(self.devdir)})
        result_file = next((self.state / "refresh" / "results").glob("*.json"))
        self.assertEqual(stat.S_IMODE(result_file.stat().st_mode), 0o600)
        installs = json.loads((self.state / "refresh" / "installs.json").read_text())
        self.assertEqual((installs["last_request_id"], installs["devices"]["7c1e2b9a40d3"]["commit"]), (REQUEST, self.commit))
        self.assertEqual(list((self.state / "refresh" / "work").iterdir()), [])

    def test_the_build_comes_from_git_objects(self):
        self.request()
        self.run_refresh()
        self.assertEqual({c["project_sha256"] for c in self.calls("xcodebuild", "build")},
                         {hashlib.sha256(b"committed\n").hexdigest()})

    def test_nightly_takes_only_due_devices(self):
        self.installs(**{"7c1e2b9a40d3": self.fresh(5), "5a6b7c8d9e0f": self.fresh(4)})
        self.run_refresh()
        [result] = self.results()
        self.assertEqual((result["trigger"], result["request_id"]), ("nightly", None))
        self.assertEqual([self.device(result, n)["status"] for n in ("iPhone", "iPad")], ["skipped", "installed"])

    def test_a_new_approved_commit_makes_every_device_due(self):
        self.installs(**{k: {**self.fresh(7), "commit": "0" * 40} for k in ("7c1e2b9a40d3", "5a6b7c8d9e0f")})
        self.run_refresh()
        self.assertEqual({d["status"] for d in self.results()[0]["devices"]}, {"installed"})

    def test_a_device_off_the_wifi(self):
        self.behaviour["online"] = [IPHONE]
        self.run_refresh()
        self.assertEqual((lambda d: (d["status"], d["cause"]))(self.device(self.results()[0], "iPad")), ("skipped", "not_on_wifi"))
        self.request(request_id="7d2e1b4f-3c5e-4f60-9a1b-2c3d4e5f6a7b", device_id="5a6b7c8d9e0f")
        self.run_refresh()
        self.assertEqual((lambda d: (d["status"], d["cause"]))(self.device(self.results()[1], "iPad")), ("failed", "not_on_wifi"))

    def test_the_six_day_floor(self):
        self.behaviour["profile_seconds"] = 6 * 86400 - 7 * 3600
        self.request()
        self.run_refresh()
        self.assertEqual((lambda d: (d["status"], d["cause"]))(self.device(self.results()[0], "iPhone")), ("failed", "profile_too_short"))
        self.assertEqual(self.calls("xcrun", "install"), [])

    def test_floor_holds_in_hera_zone(self):
        # Review Focus 2: 5 days 20 hours left is refused, whatever hera's zone; a naive local now sees over 6 days under PST or PDT.
        self.behaviour["profile_seconds"] = 6 * 86400 - 4 * 3600
        self.request()
        self.run_refresh(TZ="America/Los_Angeles")
        self.assertEqual(self.device(self.results()[0], "iPhone")["cause"], "profile_too_short")

    def test_every_device_entry_carries_an_expiry(self):
        # Ruling F11 (C9.3): the new build's when installed; for failed and skipped, the one installs.json holds, else null.
        held = self.fresh(5)
        self.installs(**{"7c1e2b9a40d3": held})
        self.behaviour.update(online=[IPHONE], profile_seconds=6 * 86400 - 7 * 3600)
        self.request()
        self.run_refresh()
        [result] = self.results()
        self.assertEqual([tuple(self.device(result, n)[k] for k in ("status", "cause", "expires_at")) for n in ("iPhone", "iPad")],
                         [("failed", "profile_too_short", held["expires_at"]), ("skipped", "not_on_wifi", None)])

    def test_another_xcode_is_refused(self):
        self.behaviour["xcode"] = ["27.3", "27C10"]
        self.run_refresh()
        self.assertEqual({(d["status"], d["cause"]) for d in self.results()[0]["devices"]}, {("failed", "xcode_mismatch")})
        self.assertEqual(self.calls("xcodebuild", "build"), [])

    def test_failures_name_their_cause_and_keep_secrets_out(self):
        for output, cause in (("error: Your session has expired. Please log in.\nSigning as johnw@example.com", "session_expired"),
                              ("Command CodeSign failed: errSecInternalComponent", "keychain_locked")):
            with self.subTest(cause=cause):
                shutil.rmtree(self.state / "refresh" / "results", ignore_errors=True)
                self.behaviour.update(build_output=output, build_rc=65)
                proc = self.run_refresh()
                iphone = self.device(self.results()[0], "iPhone")
                self.assertEqual((iphone["status"], iphone["cause"]), ("failed", cause))
                for text in (iphone["detail"], proc.stdout, proc.stderr):
                    self.assertNotIn("johnw@example.com", text)
                    self.assertNotIn("FAKE-PROFILE", text)

    def test_install_failures(self):
        for behaviour, cause in (({"install_output": "The tunnel connection failed", "install_rc": 1}, "tunnel_failed"),
                                 ({"install_output": "", "install_rc": 0, "confirm": "stale"}, "install_failed")):
            with self.subTest(cause=cause):
                shutil.rmtree(self.state / "refresh" / "results", ignore_errors=True)
                self.behaviour.update(behaviour)
                self.run_refresh()
                self.assertEqual(self.device(self.results()[0], "iPhone")["cause"], cause)

    def test_a_build_without_the_commit_is_not_installed(self):
        self.behaviour["embed_commit"] = False
        self.run_refresh()
        self.assertEqual(self.device(self.results()[0], "iPhone")["cause"], "build_failed")
        self.assertEqual(self.calls("xcrun", "install"), [])

    def test_an_unknown_commit_is_refused(self):
        self.write("builds/approved.json", {"v": 1, "commit": "0" * 40, "approved_at": stamp_in(0), "approved_by": "terminal", "audit_seq": 1})
        self.run_refresh()
        self.assertEqual({d["cause"] for d in self.results()[0]["devices"]}, {"other"})
        self.assertEqual(self.calls("xcodebuild", "build"), [])

    def test_a_request_is_handled_once(self):
        self.request()
        self.run_refresh()
        self.run_refresh()
        self.assertEqual([r["trigger"] for r in self.results()], ["device", "nightly"])

    def test_request_arriving_during_a_run_is_handled_in_that_run(self):
        # Review Focus 3
        later = "7d2e1b4f-3c5e-4f60-9a1b-2c3d4e5f6a7b"
        self.behaviour["request_during_build"] = {"v": 1, "request_id": later, "requested_at": stamp_in(0), "trigger": "manual",
                                                  "device_id": None, "device_name": None}
        self.assertEqual(self.run_refresh().returncode, 0)
        self.assertEqual([(r["trigger"], r["request_id"]) for r in self.results()], [("nightly", None), ("manual", later)])
        self.assertEqual(json.loads((self.state / "refresh" / "installs.json").read_text())["last_request_id"], later)

    def test_never_over_ssh(self):
        proc = self.run_refresh(SSH_CONNECTION="10.55.0.9 51022 10.55.0.1 22")
        self.assertEqual(proc.returncode, 2)
        self.assertIn("SSH", proc.stderr)
        self.assertFalse((self.state / "refresh" / "results").exists() and any((self.state / "refresh" / "results").iterdir()))
        self.assertEqual(self.calls(), [])

    def test_a_devices_file_without_a_team_is_refused(self):
        self.write("refresh/devices.json", {"v": 1, "devices": DEVICES})
        proc = self.run_refresh()
        self.assertEqual(proc.returncode, 2)
        self.assertIn("is not a readable devices file", proc.stderr)
        self.assertEqual((self.results(), self.calls()), ([], []))

    def test_a_run_in_progress_holds_the_lock(self):
        with open(self.state / "refresh" / "run.lock", "a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            proc = self.run_refresh()
        self.assertEqual((proc.returncode, proc.stderr.strip()), (0, "another refresh is running"))
        self.assertEqual(self.results(), [])


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: Run the tests and see them fail**

Run: `cd /Users/johnw/src/sys/agent-inbox && /etc/profiles/per-user/johnw/bin/python3 -I -m unittest discover -s tools/tests -v 2>&1 | tail -5`
Expected: FAIL: every `RunTests` test, the script exiting without a result (`ValueError: not enough values to unpack` on `[result] = self.results()`).

- [ ] **Step 3: Implement `build_parser`, `main` and the run**

As the Interfaces block orders it. A `subprocess.TimeoutExpired` is the step's failure with `detail` `timed out after <n> s`. Every subprocess gets an argv list, never a shell string.

- [ ] **Step 4: Run the tests and see them pass**

Run: `cd /Users/johnw/src/sys/agent-inbox && /etc/profiles/per-user/johnw/bin/python3 -I -m unittest discover -s tools/tests -v 2>&1 | tail -3`
Expected: `OK`.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add tools/agent_inbox_refresh.py tools/tests/fakes.py tools/tests/test_refresh_run.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "tools: the refresh run: build, check, install and report from the approved commit"
```

### Task 11: The LaunchAgent and John's install steps

**Files:**
- Create: `tools/com.newartisans.agent-inbox.refresh.plist`
- Create: `tools/README.md`
- Create: `tools/tests/test_launch_agent.py`

**Interfaces:**
- Consumes: `build_parser()` (Task 10).
- Produces: the job `com.newartisans.agent-inbox.refresh` in John's GUI domain (`gui/501`), nightly at 03:30 local and on any change to `~/.local/share/agent-inbox/refresh/request.json`; its log `~/.local/share/agent-inbox/refresh/launchd.log` holds only the script's own lines.

- [ ] **Step 1: Write the failing test**

`tools/tests/test_launch_agent.py`:

```python
"""The refresh LaunchAgent (design §14.3, §18)."""
import importlib.util
import plistlib
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parents[1]
PLIST = TOOLS / "com.newartisans.agent-inbox.refresh.plist"
STATE = "/Users/johnw/.local/share/agent-inbox"


class LaunchAgentTests(unittest.TestCase):
    def setUp(self):
        with PLIST.open("rb") as f:
            self.job = plistlib.load(f)

    def test_the_job(self):
        self.assertEqual(self.job["Label"], "com.newartisans.agent-inbox.refresh")
        self.assertEqual(self.job["ProgramArguments"],
                         ["/etc/profiles/per-user/johnw/bin/python3", "-I", "/Users/johnw/src/sys/agent-inbox/tools/agent_inbox_refresh.py",
                          "--repo", "/Users/johnw/src/sys/agent-inbox", "--state-dir", STATE,
                          "--developer-dir", "/Applications/Xcode.app/Contents/Developer",
                          "--xcode-version", "27.2", "--xcode-build", "27B52"])
        self.assertEqual(self.job["StartCalendarInterval"], {"Hour": 3, "Minute": 30})
        self.assertEqual(self.job["WatchPaths"], [f"{STATE}/refresh/request.json"])
        self.assertEqual(self.job["LimitLoadToSessionType"], "Aqua")   # John's GUI login session, never an SSH one
        self.assertIs(self.job["RunAtLoad"], False)
        self.assertEqual(self.job["EnvironmentVariables"], {"PATH": "/usr/bin:/bin:/usr/sbin:/sbin"})
        self.assertEqual((self.job["StandardOutPath"], self.job["StandardErrorPath"]), (f"{STATE}/refresh/launchd.log",) * 2)
        self.assertFalse({"UserName", "GroupName", "RootDirectory", "KeepAlive"} & set(self.job))

    def test_its_arguments_parse(self):
        spec = importlib.util.spec_from_file_location("agent_inbox_refresh", TOOLS / "agent_inbox_refresh.py")
        refresh = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(refresh)
        args = refresh.build_parser().parse_args(self.job["ProgramArguments"][3:])
        self.assertEqual((args.xcode_version, args.xcode_build, args.scheme), ("27.2", "27B52", "AgentInbox"))


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: Run the test and see it fail**

Run: `cd /Users/johnw/src/sys/agent-inbox && /etc/profiles/per-user/johnw/bin/python3 -I -m unittest discover -s tools/tests -v 2>&1 | tail -5`
Expected: FAIL: `FileNotFoundError` for the plist.

- [ ] **Step 3: Write the plist and `tools/README.md`**

The plist holds exactly the keys the test names. `tools/README.md` gives John's one-time acts at home (§16.0), as commands: make `~/.local/share/agent-inbox/refresh/` (0700); write `refresh/devices.json` (C9.2's form, each UDID read from Xcode's Devices window or `xcrun devicectl list devices`, plus `team_id`, the Personal Team's id that Xcode > Settings > Apple Accounts shows); copy the plist to `~/Library/LaunchAgents/` and `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.newartisans.agent-inbox.refresh.plist`; run it once from his GUI session with `launchctl kickstart gui/$(id -u)/com.newartisans.agent-inbox.refresh` and answer the keychain prompt "Always Allow"; the first approved commit (`agent-inbox approve-build`) before the job is relied on. Then: what the script does, step by step, with the result file and its causes; that it refuses to run as root or over SSH; that it builds only the approved commit, from git objects; and how an Xcode update is taken on John's word (update the two pin values in the plist, `launchctl bootout` and `bootstrap` again, then a manual run).

- [ ] **Step 4: Run every `tools` test**

Run: `cd /Users/johnw/src/sys/agent-inbox && /etc/profiles/per-user/johnw/bin/python3 -I -m unittest discover -s tools/tests -v 2>&1 | tail -3`
Expected: `OK`.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add tools/com.newartisans.agent-inbox.refresh.plist tools/README.md tools/tests/test_launch_agent.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "tools: the refresh LaunchAgent and John's install steps"
```

---
## Part D. The Home Assistant YAML (agent-inbox `homeassistant/`)

H1 is John's own act in slice 2 (§12.3, §16.0); the YAML is written now, against C7, and handed to him as files to paste (§18). Nothing here can run Home Assistant, so the package is given whole below, and the test holds what can be held without it: every pattern, read from the package itself, against C7's vectors and rules, and the package's structure.

Three decisions the design leaves to the builder are made here:
- **Patterns end in `\Z`, not `$`.** Jinja's `regex_match` is Python's `re.match`, where `$` also matches before a final newline (Review Focus 5); `\Z` gives the `$` of C7.2 the meaning `re.fullmatch` gives it in the gateway.
- **A third automation reports notify failures.** The legacy `notify.mobile_app_<iphone>` action, the one that takes `data`, logs a relay failure (rate limit at WARNING, others at ERROR) instead of raising it, so the script cannot see one. An automation on `system_log_event` for the logger `homeassistant.components.mobile_app.notify` reports them through `/v1/ha/report` (C7.4); it needs `system_log: fire_event: true`.
- **Trust in the gateway's certificate.** `rest_command` keeps `verify_ssl: true`, a boolean; Home Assistant's verifying client context reads `REQUESTS_CA_BUNDLE` when it is set, else certifi's bundle. John's host therefore names, in `REQUESTS_CA_BUNDLE`, a bundle that holds the public CAs and hera's `~/.local/share/agent-inbox/tls/ca.pem` (CC-2).

### Task 12: The notifier package, its secrets layout, John's steps and the pattern test

**Files:**
- Create: `homeassistant/packages/agent_inbox.yaml`
- Create: `homeassistant/secrets.example.yaml`
- Create: `homeassistant/README.md`
- Create: `homeassistant/tests/test_ha_package.py`

**Interfaces:**
- Consumes: C7.2 (the webhook's notify and clear bodies, the script's field rules and its mapping onto the notify call), C7.3 (the intake's body, header, timeout and fallback lines), C7.4 (the report's body), C7.5 (the pattern vectors).
- Produces: `script.agent_inbox_notify` (field `call`, the webhook body); `rest_command.agent_inbox_answer` and `rest_command.agent_inbox_report`; automations `agent_inbox_webhook`, `agent_inbox_answer` and `agent_inbox_notify_failures`; the secrets `agent_inbox_webhook_id`, `agent_inbox_answer_url`, `agent_inbox_report_url`, `agent_inbox_secret` and `agent_inbox_notify_action` (the last is not secret: it keeps John's iPhone's notify action out of the pasted file). For the gateway's plan: the webhook body is posted as JSON to `/api/webhook/<agent_inbox_webhook_id>` on Home Assistant's LAN address, and its answers arrive with `X-Agent-Inbox-Secret`.

- [ ] **Step 1: Write the failing test**

`homeassistant/tests/test_ha_package.py`:

```python
"""H1's package against the contracts' patterns and rules (C7.2, C7.3, C7.5)."""
import re
import unittest
from pathlib import Path

import yaml

HA = Path(__file__).resolve().parents[1]
PACKAGE_FILE = HA / "packages" / "agent_inbox.yaml"


class Secret(str):
    """A !secret reference, kept as the secret's name."""


def load(path):
    class Loader(yaml.SafeLoader):
        pass
    Loader.add_constructor("!secret", lambda loader, node: Secret(loader.construct_scalar(node)))
    with path.open() as f:
        return yaml.load(f, Loader=Loader)


PACKAGE = load(PACKAGE_FILE)
SCRIPT = PACKAGE["script"]["agent_inbox_notify"]
PATTERNS = SCRIPT["variables"]
AUTOMATIONS = {a["id"]: a for a in PACKAGE["automation"]}
ANSWER_RE = AUTOMATIONS["agent_inbox_answer"]["variables"]["answer_action_re"]


def matches(pattern, value):
    """Home Assistant's regex_match filter: re.match."""
    return re.match(pattern, value) is not None


ACTION_VECTORS = (  # C7.5: (identifier, valid for the script, valid for the answer automation)
    ("AINBOX:2805c8d5d9dfcc11:1:IQ1fYFGJ1gIYLRsnaQhxhg", True, True),
    ("AINBOX:2805c8d5d9dfcc11:A:IQ1fYFGJ1gIYLRsnaQhxhg", True, True),
    ("AINBOX:2805c8d5d9dfcc11:reply:IQ1fYFGJ1gIYLRsnaQhxhg", True, True),
    ("AINBOX:2805c8d5d9dfcc11:later:IQ1fYFGJ1gIYLRsnaQhxhg", True, False),
    ("AINBOX:2805C8D5D9DFCC11:1:IQ1fYFGJ1gIYLRsnaQhxhg", False, False),
    ("AINBOX:2805c8d5d9dfcc11:yes:IQ1fYFGJ1gIYLRsnaQhxhg", False, False),
    ("AINBOX:2805c8d5d9dfcc11:0:IQ1fYFGJ1gIYLRsnaQhxhg", False, False),
    ("AINBOX:2805c8d5d9dfcc11:1:IQ1fYFGJ1gIYLRsnaQhxh", False, False),
    ("AINBOX:2805c8d5d9dfcc11:1:IQ1fYFGJ1gIYLRsnaQhxhg:x", False, False))
LINK_VECTORS = (("agentinbox://item/2805c8d5d9dfcc11", True), ("agentinbox://stream", True),
                ("agentinbox://item/2805c8d5d9dfcc1", False), ("agentinbox://item/2805c8d5d9dfcc11?x=1", False),
                ("https://example.com/", False))


class PatternTests(unittest.TestCase):
    def test_action_identifiers(self):
        for value, script_ok, answer_ok in ACTION_VECTORS:
            with self.subTest(value=value):
                self.assertIs(matches(PATTERNS["button_id_re"], value), script_ok)
                self.assertIs(matches(ANSWER_RE, value), answer_ok)

    def test_links(self):
        for value, ok in LINK_VECTORS:
            with self.subTest(value=value):
                self.assertIs(matches(PATTERNS["link_re"], value), ok)

    def test_patterns_refuse_a_final_newline(self):
        # Review Focus 5
        for name, value in (("tag_re", "2805c8d5d9dfcc11"), ("group_re", "health"), ("link_re", "agentinbox://stream"),
                            ("level_re", "active"), ("kind_re", "open"), ("button_id_re", ACTION_VECTORS[0][0])):
            with self.subTest(name=name):
                self.assertTrue(matches(PATTERNS[name], value))
                self.assertFalse(matches(PATTERNS[name], value + "\n"))
        self.assertFalse(matches(ANSWER_RE, ACTION_VECTORS[0][0] + "\n"))

    def test_the_field_rules_of_c7_2(self):
        for name, value, ok in (("tag_re", "2805c8d5d9dfcc11", True), ("tag_re", "2805C8D5D9DFCC11", False),
                                ("group_re", "5d792aa5e3315692", True), ("group_re", "health", True), ("group_re", "Health", False),
                                ("level_re", "passive", True), ("level_re", "time-sensitive", True), ("level_re", "critical", False),
                                ("title_re", "", True), ("title_re", "x" * 100, True), ("title_re", "x" * 101, False),
                                ("title_re", "YES/NO ! · ingest-worker-2 · andoria-08", True),
                                ("title_re", "a\tb", False), ("title_re", "a\nb", False),
                                ("body_re", "", False), ("body_re", "x" * 1500, True), ("body_re", "x" * 1501, False),
                                ("body_re", "Write it?\n★1 File (2) only · 2 Both files\nNo deadline. The session waits.", True),
                                ("body_re", "a\tb", False), ("body_re", "a\rb", False), ("body_re", "a\x7fb", False),
                                ("kind_re", "later", True), ("kind_re", "url", False),
                                ("button_title_re", "", False), ("button_title_re", "1 File (2) only ★", True),
                                ("button_title_re", "x" * 24, True), ("button_title_re", "x" * 25, False),
                                ("placeholder_re", "", True), ("placeholder_re", "x" * 40, True), ("placeholder_re", "x" * 41, False)):
            with self.subTest(name=name, value=value[:24]):
                self.assertIs(matches(PATTERNS[name], value), ok)


class StructureTests(unittest.TestCase):
    def test_the_webhook_is_local_and_post_only(self):
        automation = AUTOMATIONS["agent_inbox_webhook"]
        self.assertEqual(automation["triggers"], [{"trigger": "webhook", "webhook_id": "agent_inbox_webhook_id",
                                                   "allowed_methods": ["POST"], "local_only": True}])
        self.assertIsInstance(automation["triggers"][0]["webhook_id"], Secret)
        self.assertEqual(automation["actions"], [{"action": "script.agent_inbox_notify", "data": {"call": "{{ trigger.json }}"}}])

    def test_the_answer_automation(self):
        automation = AUTOMATIONS["agent_inbox_answer"]
        self.assertEqual(automation["triggers"], [{"trigger": "event", "event_type": "mobile_app_notification_action"}])
        self.assertIn("regex_match(answer_action_re)", automation["conditions"][0]["value_template"])
        call = automation["actions"][0]
        self.assertEqual((call["action"], call["response_variable"], call["continue_on_error"]),
                         ("rest_command.agent_inbox_answer", "result", True))
        self.assertEqual(set(call["data"]), {"action", "reply_text", "action_data", "user_id", "source_device_id", "source_device_name"})
        self.assertIn("trigger.event.context.user_id", call["data"]["user_id"])
        text = PACKAGE_FILE.read_text()
        for line in ("Not sent: hera did not answer", "Not sent: hera refused the answer"):
            self.assertEqual(text.count(line), 1)

    def test_notify_failures_are_reported(self):
        automation = AUTOMATIONS["agent_inbox_notify_failures"]
        self.assertEqual(automation["triggers"], [{"trigger": "event", "event_type": "system_log_event",
                                                   "event_data": {"name": "homeassistant.components.mobile_app.notify"}}])
        self.assertEqual(automation["actions"][0]["action"], "rest_command.agent_inbox_report")
        self.assertIn("rate_limited", automation["actions"][0]["data"]["kind"])

    def test_rest_commands(self):
        for name, url in (("agent_inbox_answer", "agent_inbox_answer_url"), ("agent_inbox_report", "agent_inbox_report_url")):
            command = PACKAGE["rest_command"][name]
            self.assertEqual((command["url"], command["method"], command["timeout"], command["verify_ssl"], command["content_type"]),
                             (url, "post", 20, True, "application/json"))
            self.assertEqual(command["headers"], {"X-Agent-Inbox-Secret": "agent_inbox_secret"})
            self.assertIsInstance(command["headers"]["X-Agent-Inbox-Secret"], Secret)
        for key in ('"v": 1', '"action": action', '"reply_text": reply_text', '"action_data": action_data', '"user_id": user_id',
                    '"source_device_id": source_device_id', '"source_device_name": source_device_name'):
            self.assertIn(key, PACKAGE["rest_command"]["agent_inbox_answer"]["payload"])

    def test_nonce_carriers_keep_no_traces_and_queue(self):
        for config in (SCRIPT, AUTOMATIONS["agent_inbox_webhook"], AUTOMATIONS["agent_inbox_answer"]):
            self.assertEqual((config["trace"], config["mode"]), ({"stored_traces": 0}, "queued"))

    def test_secrets_match_the_example(self):
        used = set(re.findall(r"!secret (\w+)", PACKAGE_FILE.read_text()))
        self.assertEqual(used, set(load(HA / "secrets.example.yaml")))
        self.assertEqual(used, {"agent_inbox_webhook_id", "agent_inbox_answer_url", "agent_inbox_report_url",
                                "agent_inbox_secret", "agent_inbox_notify_action"})

    def test_nothing_unsafe(self):
        text = PACKAGE_FILE.read_text()
        self.assertNotIn("verify_ssl: false", text)
        self.assertIsNone(re.search(r"https?://", text))  # addresses live in secrets.yaml


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: Run the test and see it fail**

Run: `cd /Users/johnw/src/sys/agent-inbox && /etc/profiles/per-user/johnw/bin/python3 -I -m unittest discover -s homeassistant/tests -v 2>&1 | tail -5`
Expected: FAIL: `FileNotFoundError` for `homeassistant/packages/agent_inbox.yaml`.

- [ ] **Step 3: Write the package**

`homeassistant/packages/agent_inbox.yaml`, whole (the Jinja is the one part no test here executes):

```yaml
# The agent inbox's notifier and answer intake (H1). Design §14.1, §14.2, §18; contracts C7.
# Paste as packages/agent_inbox.yaml. The secrets it names are listed in secrets.example.yaml; README.md has the rest.

rest_command:
  agent_inbox_answer:
    url: !secret agent_inbox_answer_url
    method: post
    headers:
      X-Agent-Inbox-Secret: !secret agent_inbox_secret
    content_type: application/json
    payload: >-
      {{ {"v": 1, "action": action, "reply_text": reply_text, "action_data": action_data,
          "user_id": user_id, "source_device_id": source_device_id,
          "source_device_name": source_device_name} | to_json }}
    timeout: 20
    verify_ssl: true
  agent_inbox_report:
    url: !secret agent_inbox_report_url
    method: post
    headers:
      X-Agent-Inbox-Secret: !secret agent_inbox_secret
    content_type: application/json
    payload: >-
      {{ {"v": 1, "kind": kind, "detail": (detail | string)[:300], "tag": tag} | to_json }}
    timeout: 20
    verify_ssl: true

script:
  agent_inbox_notify:
    alias: Agent inbox notify
    mode: queued
    max: 50
    trace:
      stored_traces: 0
    fields:
      call:
        description: The gateway's webhook body, C7.2's notify or clear.
        required: true
    variables:
      tag_re: '^[0-9a-f]{16}\Z'
      group_re: '^(?:[0-9a-f]{16}|health)\Z'
      link_re: '^agentinbox://(?:item/[0-9a-f]{16}|stream)\Z'
      level_re: '^(?:passive|active|time-sensitive)\Z'
      title_re: '^[^\x00-\x1f\x7f]{0,100}\Z'
      body_re: '^[^\x00-\x09\x0b-\x1f\x7f]{1,1500}\Z'
      kind_re: '^(?:answer|reply|read|done|later|open)\Z'
      button_id_re: '^AINBOX:[0-9a-f]{16}:(?:[1-9][0-9]?|[A-Z]|reply|read|done|later):[A-Za-z0-9_-]{22}\Z'
      button_title_re: '^[^\x00-\x1f\x7f]{1,24}\Z'
      placeholder_re: '^[^\x00-\x1f\x7f]{0,40}\Z'
      problems: >-
        {%- set ns = namespace(bad=[]) -%}
        {%- if call is not mapping -%}{%- set ns.bad = ['call'] -%}
        {%- else -%}
          {%- set keys = call | list | sort -%}
          {%- if call.v != 1 -%}{%- set ns.bad = ns.bad + ['v'] -%}{%- endif -%}
          {%- if call.tag is not string or not call.tag | regex_match(tag_re) -%}{%- set ns.bad = ns.bad + ['tag'] -%}{%- endif -%}
          {%- if call.op == 'clear' -%}
            {%- if keys != ['op', 'tag', 'v'] -%}{%- set ns.bad = ns.bad + ['keys'] -%}{%- endif -%}
          {%- elif call.op == 'notify' -%}
            {%- if keys != ['action_data', 'body', 'buttons', 'group', 'level', 'op', 'tag', 'title', 'url', 'v'] -%}{%- set ns.bad = ns.bad + ['keys'] -%}{%- endif -%}
            {%- if call.title is not string or not call.title | regex_match(title_re) -%}{%- set ns.bad = ns.bad + ['title'] -%}{%- endif -%}
            {%- if call.body is not string or not call.body | regex_match(body_re) -%}{%- set ns.bad = ns.bad + ['body'] -%}{%- endif -%}
            {%- if call.level is not string or not call.level | regex_match(level_re) -%}{%- set ns.bad = ns.bad + ['level'] -%}{%- endif -%}
            {%- if call.group is not string or not call.group | regex_match(group_re) -%}{%- set ns.bad = ns.bad + ['group'] -%}{%- endif -%}
            {%- if call.url is not string or not call.url | regex_match(link_re) -%}{%- set ns.bad = ns.bad + ['url'] -%}{%- endif -%}
            {%- if call.action_data is not mapping or (call.action_data | list) != ['tag'] or call.action_data.tag != call.tag -%}{%- set ns.bad = ns.bad + ['action_data'] -%}{%- endif -%}
            {%- if call.buttons is string or call.buttons is mapping or call.buttons is not sequence or call.buttons | length > 4 -%}
              {%- set ns.bad = ns.bad + ['buttons'] -%}
            {%- else -%}
              {%- for b in call.buttons -%}
                {%- if b is not mapping or (b | list | sort) != ['auth', 'destructive', 'id', 'kind', 'placeholder', 'title', 'uri']
                      or b.kind is not string or not b.kind | regex_match(kind_re)
                      or b.title is not string or not b.title | regex_match(button_title_re)
                      or b.auth is not boolean or b.destructive is not boolean
                      or not (b.placeholder is none or (b.placeholder is string and b.placeholder | regex_match(placeholder_re)))
                      or (b.kind == 'open' and not (b.id is none and b.uri is string and b.uri | regex_match(link_re)))
                      or (b.kind != 'open' and not (b.uri is none and b.id is string and b.id | regex_match(button_id_re)
                                                    and b.id.split(':')[1] == call.tag)) -%}
                  {%- set ns.bad = ns.bad + ['button ' ~ loop.index] -%}
                {%- endif -%}
              {%- endfor -%}
            {%- endif -%}
          {%- else -%}{%- set ns.bad = ns.bad + ['op'] -%}
          {%- endif -%}
        {%- endif -%}
        {{ ns.bad }}
    sequence:
      - if:
          - condition: template
            value_template: "{{ problems | length > 0 }}"
        then:
          - action: rest_command.agent_inbox_report
            continue_on_error: true
            data:
              kind: invalid_call
              detail: "{{ 'refused: ' ~ (problems | join(', ')) }}"
              tag: "{{ call.tag if call is mapping and call.tag is string and call.tag | regex_match(tag_re) else none }}"
          - stop: Refused a call outside the inbox's patterns
      - if:
          - condition: template
            value_template: "{{ call.op == 'clear' }}"
        then:
          - action: !secret agent_inbox_notify_action
            data:
              message: clear_notification
              data:
                tag: "{{ call.tag }}"
          - stop: Cleared
      - variables:
          actions: >-
            {%- set ns = namespace(list=[]) -%}
            {%- for b in call.buttons -%}
              {%- if b.kind == 'open' -%}
                {%- set ns.list = ns.list + [{'action': 'URI', 'title': 'Open', 'uri': b.uri}] -%}
              {%- elif b.kind == 'reply' -%}
                {%- set ns.list = ns.list + [{'action': b.id, 'title': b.title, 'authenticationRequired': b.auth,
                    'destructive': b.destructive, 'behavior': 'textInput', 'textInputButtonTitle': 'Send',
                    'textInputPlaceholder': b.placeholder}] -%}
              {%- else -%}
                {%- set ns.list = ns.list + [{'action': b.id, 'title': b.title, 'authenticationRequired': b.auth,
                    'destructive': b.destructive}] -%}
              {%- endif -%}
            {%- endfor -%}
            {{ ns.list }}
          push:
            interruption-level: "{{ call.level }}"
            sound: "{{ 'none' if call.level == 'passive' else 'default' }}"
      - if:
          - condition: template
            value_template: "{{ call.title | length > 0 }}"
        then:
          - action: !secret agent_inbox_notify_action
            data:
              title: "{{ call.title }}"
              message: "{{ call.body }}"
              data: &agent_inbox_notify_data
                push: "{{ push }}"
                tag: "{{ call.tag }}"
                group: "{{ call.group }}"
                url: "{{ call.url }}"
                action_data: "{{ call.action_data }}"
                actions: "{{ actions }}"
        else:
          - action: !secret agent_inbox_notify_action
            data:
              message: "{{ call.body }}"
              data: *agent_inbox_notify_data

automation:
  - id: agent_inbox_webhook
    alias: Agent inbox notifications
    mode: queued
    max: 50
    trace:
      stored_traces: 0
    triggers:
      - trigger: webhook
        webhook_id: !secret agent_inbox_webhook_id
        allowed_methods:
          - POST
        local_only: true
    actions:
      - action: script.agent_inbox_notify
        data:
          call: "{{ trigger.json }}"

  - id: agent_inbox_answer
    alias: Agent inbox answers
    mode: queued
    max: 50
    trace:
      stored_traces: 0
    variables:
      answer_action_re: '^AINBOX:[0-9a-f]{16}:(?:[1-9][0-9]?|[A-Z]|reply|read|done):[A-Za-z0-9_-]{22}\Z'
    triggers:
      - trigger: event
        event_type: mobile_app_notification_action
    conditions:
      - condition: template
        value_template: "{{ trigger.event.data.action is string and trigger.event.data.action | regex_match(answer_action_re) }}"
    actions:
      - action: rest_command.agent_inbox_answer
        data:
          action: "{{ trigger.event.data.action }}"
          reply_text: "{{ trigger.event.data.reply_text | default(none) }}"
          action_data: "{{ trigger.event.data.action_data | default(none) }}"
          user_id: "{{ trigger.event.context.user_id }}"
          source_device_id: "{{ trigger.event.data.sourceDeviceID | default(none) }}"
          source_device_name: "{{ trigger.event.data.sourceDeviceName | default(none) }}"
        response_variable: result
        continue_on_error: true
      - variables:
          status: "{{ result.status if result is defined and result is mapping and result.status is number else none }}"
          notified: "{{ status is not none and result.content is mapping and result.content.notified is true }}"
          fallback: >-
            {%- if status is none or status >= 500 -%}Not sent: hera did not answer
            {%- elif status >= 400 and not notified -%}Not sent: hera refused the answer
            {%- endif -%}
      - if:
          - condition: template
            value_template: "{{ fallback | length > 0 }}"
        then:
          - action: !secret agent_inbox_notify_action
            data:
              message: "{{ fallback }}"
              data:
                tag: "{{ trigger.event.data.action.split(':')[1] }}"
                push:
                  interruption-level: passive
                  sound: none

  - id: agent_inbox_notify_failures
    alias: Agent inbox notify failures
    mode: queued
    max: 20
    triggers:
      - trigger: event
        event_type: system_log_event
        event_data:
          name: homeassistant.components.mobile_app.notify
    actions:
      - action: rest_command.agent_inbox_report
        continue_on_error: true
        data:
          kind: "{{ 'rate_limited' if trigger.event.data.level == 'WARNING' else 'notify_failed' }}"
          detail: "{{ (trigger.event.data.message | join(' '))[:300] }}"
          tag: null
```

`homeassistant/secrets.example.yaml`: the five keys with placeholders and one comment line each (`agent_inbox_webhook_id: "replace-with-secrets.token_urlsafe(24)"`; `agent_inbox_answer_url: "https://<hera's LAN address>:7443/v1/ha/answer"`; `agent_inbox_report_url: "https://<hera's LAN address>:7443/v1/ha/report"`; `agent_inbox_secret: "replace-with-secrets.token_urlsafe(32)"`; `agent_inbox_notify_action: "notify.mobile_app_<iphone>"`).

`homeassistant/README.md`, John's steps for H1 (slice 2, before the notifier ships, after §16.2's tests): enable packages (`homeassistant: packages: !include_dir_named packages`) and copy the package; add the five secrets, made with `python3 -c 'import secrets; print(secrets.token_urlsafe(32))'` (43 characters, 32 bytes) and `token_urlsafe(24)`, the two URLs on hera's LAN address and port 7443, and his iPhone's notify action from Developer tools; `system_log: fire_event: true`; trust in hera's certificate (a bundle of the public CAs and hera's `ca.pem`, named by `REQUESTS_CA_BUNDLE` in Home Assistant's environment; on a NixOS host, `security.pki.certificateFiles` and `systemd.services.home-assistant.environment.REQUESTS_CA_BUNDLE = "/etc/ssl/certs/ca-certificates.crt"`), checked with Home Assistant's own interpreter by `python3 -c 'import os, socket, ssl; c = ssl.create_default_context(cafile=os.environ["REQUESTS_CA_BUNDLE"]); s = c.wrap_socket(socket.create_connection(("<hera LAN>", 7443)), server_hostname="<hera LAN>"); print(s.version())'`, which prints `TLSv1.3`; the recorder (exclude the event types `call_service`, `mobile_app_notification_action` and `system_log_event` in his `recorder:`; the package already stores no traces for the script and the two nonce-carrying automations); who can read Home Assistant's `secrets.yaml`, `.storage/` and database on its host (its service user only, and no account that johnw on hera reaches over ssh: §13.12); Check configuration, then a restart; and what hera then needs, set up as the gateway's plan says: the webhook's address (`https://<Home Assistant's LAN host>:8123/api/webhook/<agent_inbox_webhook_id>`, or `http://` on the LAN when Home Assistant serves no TLS) in hera's login keychain, the secret's SHA-256, John's Home Assistant user id and the Watch's device id (CC-35).

- [ ] **Step 4: Run the test and see it pass**

Run: `cd /Users/johnw/src/sys/agent-inbox && /etc/profiles/per-user/johnw/bin/python3 -I -m unittest discover -s homeassistant/tests -v 2>&1 | tail -3`
Expected: `OK`.

- [ ] **Step 5: Commit**

```bash
git -C /Users/johnw/src/sys/agent-inbox add homeassistant/packages/agent_inbox.yaml homeassistant/secrets.example.yaml homeassistant/README.md homeassistant/tests/test_ha_package.py
git -C /Users/johnw/src/sys/agent-inbox commit -S -m "homeassistant: the notifier package, its secrets layout and pattern tests (H1)"
```

---

## Spec coverage

| Requirement | Task |
|---|---|
| R1 (§12.3, §12.4 A, §4.9; C8.2): principal `app`, lookup by `question_id`, no Discord check, `expected_label` before the claim, the reply forms, replay, `{status, reason}`, never `publishing` | 1 |
| R1: signature material to `task-log.md`, `TASK_LOG` (C8.7), `publish()`'s conditional reset | 2 |
| R2 (§7.4 to §7.7, §12.3; C8.4): `submit()` with its command line, the four columns, named inserts | 3 |
| R2: the conditional claim, the prompt naming the surface, the wait reason on the row, app turns past 30 minutes, the hour from `sent_at`, a held turn keeping its text | 4 |
| R2: `Continued in the agent inbox`, threadless silence, readiness by substate; the landing order | 5 |
| S2 (§4.9, §12.3; C8.5) | 6 |
| S3: the relay label wherever it appears, with decision 4's answer clause | 7 |
| S3: the version line, `text_version`, the helper's pins, the steward handoff record | 8 |
| The refresh script (§14.3, §18; C9): the pinned Xcode, one build per device, the 6-day floor, `devicectl` install and confirmation, the result file, never root or SSH, no secrets | 9, 10 |
| The LaunchAgent: nightly calendar interval and a watch on `request.json` | 11 |
| The Home Assistant YAML (§14.1, §14.2, §18; C7): local-only webhook, the fixed script's checks and report, the answer automation with `rest_command`, the secrets layout, the recorder, trust, the pattern test | 12 |
