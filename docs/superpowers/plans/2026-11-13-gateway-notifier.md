# Gateway Notifier (Phase 2C) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The gateway sends each interrupting item to John's iPhone through Home Assistant's webhook, with buttons that answer it in place, takes each tap back through `/v1/ha/answer` under the checks H0 to H6, withdraws a card when its item closes, and says in its health when Home Assistant fails, all of it off until `gateway.toml` carries the notifier's whole configuration, and all of it proved against a fake Home Assistant in the development fleet.

**Architecture:** A new package `agent_inbox/notify/` holds the nonces, a pure composer, the webhook call, a sender with a queue the store keeps, and the policy; one object, `Notifier`, runs them as a loop that reads the store, so that nothing in the engine, the holds or the writes has to tell it of an item: it finds arrivals, changes, closes and outcomes by what the store holds, and a restart loses none of it. `api/ha.py` serves the intake and the report on the LAN listener, authenticated by the secret's hash and never by a device's signature, and carries an accepted tap to the same executors the app's answers reach, under the pseudo device `ha`. The development fleet's `devfleet/fakeha.py` validates each body with the Home Assistant package's own template, records it, and taps as the answer automation would.

**Tech Stack:** Python 3.14, aiohttp (the server), `asyncio` streams with `ssl` and `cryptography` (the webhook call), SQLite (the gateway's store), pytest (`filterwarnings = error`); `jinja2` and PyYAML as development dependencies only; Swift 6 with Swift Testing and XCTest for the app's one segment.

**Spec:** `/Users/johnw/Products/agent-inbox-docs-2b/docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` ("the contracts", `Cn`: section 7 whole, C0.1, C0.5, C1.1, C1.2, C1.5, C1.6, C3.6, C4.6, C10.1, C10.2, C11.1, C11.5, C11.8, C11.11, C12's H1, CC-57 to CC-66) and `/Users/johnw/Products/agent-inbox-docs-2b/docs/superpowers/specs/2026-11-07-agent-inbox-design.md` ("the design", `§n`: §8.1, §9, §12.7, §12.9, §12.11, §13.6 to §13.9, §14.1, §14.2, §16.2, §18), both on `work/docs-2b`. Where that copy and `/Users/johnw/Products/agent-inbox-int`'s differ in a section phase 2A amended (C1.2, C3.1, C3.3, C3.4, C8, C10.1, C11.1 to C11.7), the latter is the newer; the worktree this plan is built in holds the two merged, at `docs/superpowers/specs/`. The coordinator's rulings bind both: `/Users/johnw/Products/agent-inbox-design/notes/scope-2/rulings-2c.md` (1 to 10) and `rulings.md` beside it. This plan builds units G-1 to G-14 and A-1 of `/Users/johnw/Products/agent-inbox-design/notes/scope-2/notifications.md`, and H-1 as a note; C-1 is the contracts.

**Branch and worktree:** `work/gateway-4` in `/Users/johnw/Products/agent-inbox-gateway-4`, which the coordinator makes from the merged tree with the documents merged in. Every path below is relative to that worktree; line numbers are those of `work/integration-2a` at b91a1b2 (nothing under `gateway/` or `homeassistant/` changes from there to the branch's head) and move by what the dashboard's branch added. Gateway commands run from `/Users/johnw/Products/agent-inbox-gateway-4/gateway`. If `gateway/.venv` is absent, make it as `gateway/README.md` ("Set up and test") says.

## Global Constraints

- **Nothing touches hera's live state.** No `launchctl`; nothing under `~/.local/share/agent-inbox`; no write to the live conductor (`~/.local/share/agent-deck/conductor`: `git log`, `git show` and reads only); no tmux server but a test's own or the fixture fleet's, with `TMUX` emptied; no real agent-deck and no real agent-mail, by any test or any step; no device and no keychain. The development gateway (`--env dev`, state under `~/.local/share/agent-inbox-dev`, port 7444) is where things run, and only in Task 15, the coordinator's.
- **Nothing of John's Home Assistant, his devices or the keychain** (ruling 9). No test and no step calls `/usr/bin/security`: the keychain read takes an injected runner, and its production path is a code path that no test runs with the real one. No test opens a socket beyond 127.0.0.1.
- **Commits** are signed and name their paths, from the worktree's root: `git add <paths> && git commit -S -m "<subject>" -m "$TRAILERS" -- <paths>`, with `TRAILERS` the two lines `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc`, so that every message ends with them. No push, rebase, reset, stash or amend.
- **Models and reports.** Every agent that builds or reviews this plan runs on the model the coordinator names. Implementers write no report file: their structured result is the report.
- **Every line John reads is a vocabulary row** of `agent_inbox/vocab.py`, pinned row for row to its contract table by `tests/test_vocab.py`: C11.1's nine new refusals, C11.5's replacements, C11.8's four `ha-` asks and C11.11's notification lines. No line is written inline in another module. C10.2's two segments are the app's (`Lines.swift`, Appendix A below).
- **TDD.** Each task writes its failing test first, sees it fail, implements, sees it pass, then commits. Three have no failing test of their own and say what stands in its place: Task 13b (tests that join what is already built), Task 13c (READMEs) and Task 15 (a run).
- **Tests:** `.venv/bin/python -m pytest -W error <files> -q`. Fixture-fleet tests are marked `hera` and run as `env -u TMUX .venv/bin/python -m pytest -W error -m hera <files> -q`. Every task's pass step ends with the whole suite but the fixture fleet's, `.venv/bin/python -m pytest -W error -q -m 'not hera'`. An existing test whose expectation this plan changes is amended in the task that changes it, and the task names it. Every CLI call in a test passes `--state-dir` under its `tmp_path`.
- **No wall-clock bound a loaded hera can break.** Time in a test is the `FakeClock`'s (`ctx.clock.t += 20`); a post that must be "still unanswered" waits on an `asyncio.Event` the test sets; no test sleeps to let time pass, and a positive wait is `helpers.until(..., timeout=60)`.
- **Development-only code has no path in production.** `devfleet/fakeha.py` and `devfleet/hapackage.py` are reached only from `dev-fleet ha`, `dev-fleet tap` and the tests; both commands are refused, exit 1 with the reason on stderr, by a production configuration (`fleet._development`). No production module imports `jinja2` or `yaml`. The file `ha-webhook-url` and a host in 127/8 are read and allowed only while `cfg.env == "dev"`.
- **No invisible characters** in any file: no U+00A0, no zero-width or bidi characters, no tabs in Python sources. A test names such a character only as an escape (`\t`, `\u2028`).
- **Off unless whole** (C7.6, ruling 4). With none of the seven `ha_` keys the notifier is off: nothing composed, queued or posted, no nonce issued, `notifier.state` `off`, `/v1/ha/*` 404 on both listeners before the body is read. With some of the five and not all, an option without the five, or a value out of form, `gateway.toml` is refused at the start by the key's name. With the five and an iPhone that is not an active iOS device (in development `ios` or `simulator`), the notifier is off but `/v1/ha/*` is served: an answer is 403 `ha_device`, a report is taken.
- **Secrets** (C7.3, C7.5, C7.6, §12.9). The gateway keeps the SHA-256 of Home Assistant's secret (the hex digest of the header's 43 characters as sent) and of each nonce (of its 22 characters), never either value. No log line, audit record or store row holds a nonce, the secret, the header's hash, the webhook's address or its id, or any text of an item. The queue holds no nonce and no item text: a body is composed, and its nonces issued, at each attempt.
- **The numbers** (C7.5, C7.6, C7.8, C7.9, §13.9), exact: nonce 128 bits, expiry 86,400 s, pruned 30 days after expiry; debounce 20 s; presence 60 s; window 180 s with 5 places (first `active`, second to fifth `passive`); return 180 s; modes `summaries` from 300 and `health_only` from 450 accepted bodies in a UTC day, one summary in 3,600 s in the latter; `limit` 500; one post capped at 10 s, no redirect, any 2xx accepted; retries after 5, 10, 20 and 40 s, then every 60 s; `ha-down` after 120 s of unaccepted posts or for 600 s after a failed-notify report; `ha-refused` ended after 24 h without a refusal; three `ha_secret` or `ha_source` refusals of `/v1/ha/answer` in 600 s trip the breaker, cause `ha-refused`; a notification fits with a body of 1 to 1,500 characters and no tab and a compact-JSON webhook body of at most 3,000 bytes; a button title at most 24 characters, a label shown when it has at most 20; a title at most 100.
- **The pseudo device** (C7.7, ruling 2). An answer from a notification is kept in `answers` under (`ha`, `<answer_id>`) with no signature and no hold, audited as `ha-answer` with `device_id` `ha` and the iPhone's id in its body, served on the item with `by` `ha` and `device_id` `null`, and spends the rate buckets of the device `ha_iphone` names. `ha` is never a row of `devices`.
- **Nothing in the director changes** (ruling 1). The notifier works from what the gateway reads today. No `poll` and no `yesno` carries Reply; the `chat` rows of C7.2 and the `reply` and `done` paths are built and tested though no item of phase 2C reaches them (C7.8).

## Review Focus

1. **A tap that arrives late or twice** (the phone was out of reach and Home Assistant delivers the action minutes later, or delivers it again): the answer is typed once; the second delivery is refused in silence, `nonce_used` with `notified` true and no line; one past 24 hours says `Not sent`; one for an item since answered in the pane says who won. Tests `test_a_nonce_works_once_and_only_for_its_tag_and_choice` in Task 2, `test_a_second_delivery_is_refused_in_silence_and_an_expired_one_says_not_sent` in Task 10, `test_a_tap_on_an_item_answered_meanwhile_names_the_winner` in Task 11b.
2. **A question that changed under its card** (a steward rewrites its line, the router reads the menu again): nothing is typed for the old text, the old buttons are dead at once, and one fresh passive card replaces it whose buttons match what it shows. Tests `test_a_changed_item_voids_its_nonces_and_posts_a_fresh_card_passive_and_counted` in Task 8b, `test_h6_and_the_voided_nonce_after_it` in Task 10, and, for a change that lands while the tap's own checks read the steward's files, `test_an_item_that_changes_while_the_evidence_is_read_is_refused` in Task 11b.
3. **Home Assistant away for an hour while items arrive, and the gateway restarted in the middle**: no flood when it returns, one summary; the outage shows as `ha-down`, the restart as `ha-unsent`; the day's count and the pending debounces survive; no nonce was ever in the store. Tests `test_a_restart_with_unsent_rows_raises_ha_unsent_once_and_keeps_the_days_count` in Task 6, `test_a_debounce_that_ran_out_while_the_gateway_was_stopped_falls_due_at_the_start` in Task 7, `test_an_outage_turns_queued_cards_into_one_summary_and_clears_on_the_first_accepted_post` in Task 8b.
4. **Text the script refuses, or that will not fit** (a permission dialog's command with a tab, a label with a tab, a 4 KB command, a body within 1,500 characters that passes 3,000 bytes, a label with a line break, a 120-character session title): the card still goes, with Later and Open and `Open it in the app to read it whole.`, nothing truncated and nothing refused by Home Assistant. Tests `test_an_item_that_does_not_fit_keeps_its_title_and_takes_later_and_open`, `test_the_fit_rule_is_the_one_measure`, `test_a_label_with_a_tab_makes_the_item_unfit` and `test_every_composed_body_passes_the_packages_own_template` in Task 4.
5. **The iPhone lost with cards on its Lock Screen** (John revokes it from the iPad or the terminal): every unused nonce is void in the revoking transaction, the queue is dropped, nothing more is posted, and each tap from the lost phone is refused `ha_device` and audited. Tests `test_revoking_the_iphone_voids_every_nonce_and_stops_the_notifier` in Task 12 and `test_the_iphone_not_active_refuses_ha_device_after_h3` in Task 10.

## What this plan needs from the other plans, and in what order

- **The coordinator's merge of the documents, first.** `docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` in the worktree must hold phase 2A's amendments, the dashboard's sections and phase 2C's (C7.6 to C7.9, C11.11, C11.1's nine `ha_` and nonce rows), because `tests/test_vocab.py` pins the vocabulary to that file. C11.1 then has 79 rows. Task 1's first step checks it.
- **The gateway's dashboard plan** (`docs/superpowers/plans/2026-11-13-gateway-dashboard.md`, branch `work/gateway-3`) **merges first**. By the coordinator's ruling (rulings-2b.md, 24) `work/gateway-4` is branched from `work/gateway-3` once that plan's Task 1 (its vocabulary, `REFUSALS["session_not_listed"]` and C11.1 at 70 rows) is built there; Tasks 1 to 12 of this plan run beside the dashboard's stream with the fallback of "What stays open" ON for `helpers.contract_blocks` (Task 4 adds it exactly as the dashboard's plan gives it); and Tasks 13a, 13b, 13c and 14 wait until the coordinator has merged the finished `work/gateway-3` into `work/gateway-4`, since they stand on the dashboard's development fleet. What follows in this bullet was written before that ruling and describes the same needs. This plan needs two things of it: `REFUSALS["session_not_listed"]` (its Task 1), without which `test_refusals_are_c11_1_row_for_row` fails at this branch's base against the merged contracts; and `helpers.contract_blocks` (its Task 8). If the coordinator makes `work/gateway-4` before `work/gateway-3` has merged, Task 1's first step says so and stops; the fallback, on the coordinator's word, is in "What stays open".
- **Where the two branches meet**, each a small edit beside the other's, for whoever merges second: `agent_inbox/vocab.py` (REFUSALS' rows, the module docstring's last sentence, new tables at the end of the vocabulary); `tests/test_vocab.py` (every pinned count of C11.1, 70 there and 79 here; `RENAMES`); `agent_inbox/ids.py` (it adds `CHANNEL`, this plan extends `PIPE_CHECKS`); `agent_inbox/config.py` (`KEYS`, the `Config` fields, `load_config`'s tail); `agent_inbox/context.py` (it adds `fleet` and `run_text`, this plan `notifier`); `agent_inbox/server.py` (`build_context`, `startup`, `_loops`); `agent_inbox/health.py` (`snapshot`: it adds three `sources`, this plan replaces the `notifier` line and reads `app:ha:` rows in `_judged`); `agent_inbox/api/app.py` (`build_app`'s routes; this plan also changes `_caps` and `_authenticate`); `agent_inbox/limits.py` (it adds budgets, this plan one counter); `agent_inbox/cli.py` (its `dev-fleet set`, this plan's `dev-fleet ha` and `dev-fleet tap`, each before `dev-fleet status`; this plan also changes `revoke`); `tests/helpers.py` (`make_ctx`; this plan adds `ha_ctx` and the helpers "Conventions" names); `gateway/README.md` (the `gateway.toml` table and the development runbook). Neither plan changes `store.py`'s schema but this one: the store goes from version 6 to 7 here.
- **The director's R1 with the notification's form** (C8.2: `message` `app:ha:<iphone|watch>:<uuid>` and the signature `{ha_nonce_sha256, ha_user_id, ha_source}`). R1's own commit, `38a1822cd22d4762d20dd04d98e71a5d5d1d2a85`, carries it, and so does every later commit of the director's line that the dialog's end-to-end tests run on (`AGENT_INBOX_DIALOG_COMMIT`, `gateway/README.md`'s "Set up and test"): the `hera` test of Task 13b and the whole of Task 15 need such a commit in the approved copy. Nothing in the director changes (ruling 1).
- **The app's plans.** Tasks 1 to 13c need nothing of the app. Task 14 changes `app/AgentInboxCore/Sources/AgentInboxCore/Lines.swift` and `Stream/Freshness.swift`, which the app's dashboard plan (`2026-11-13-app-dashboard.md`, branch `work/app-3`) also touches for the Fleet's header line; the app's branch merges first and Task 14's two edits sit beside its own. An app without Task 14 shows nothing for a limited notifier and breaks nothing.
- **Merging:** the gateway's dashboard, then this branch. A gateway with this branch and no `ha_` key in `gateway.toml` behaves as the one before it, but for the store's version.

## Conventions

- **The test clock.** `make_ctx` stands at `CTX_NOW`, 1794090010.0, 2026-11-07T22:20:10Z, a Saturday; hera's zone is `America/Los_Angeles`, so 22:20Z is `14:20`. Midnight UTC is `CTX_NOW + 5990`.
- **The test key** is `bytes(range(32))`, H1's: the `tag` of `qna:2b3b5c56de32` is `4eb450bb3e22b520`, the group of the session `0a1b2c3d-1794000000` is `f10774211135067e`, the summary's tag `52594a91128aeb51` and its group `8db04248183744a8`.
- **The test secret** is H1's, `HA_SECRET = "dGVzdC1zZWNyZXQtbm90LWZvci1hbnktcmVhbC11c2U"`, whose `ha_secret_sha256` is `fc696bf8d3c0708a7d7081b21abb54f93a37bf798e3d67c4e83ac2936653e7f5`.
- **`helpers.ha_ctx(tmp_path, env="dev", **over) -> tuple[Context, list[dict]]`** (Task 7 adds it): `make_ctx(tmp_path, env, with_fixture_fleet=True)`, an enrolled iPhone (`enrol(ctx)`), `ctx.cfg` replaced by one whose `ha` is `HaConfig(host="127.0.0.1", secret_sha256=<the test secret's>, user_id="devuser", watch_id="dev-watch", iphone=<that device>, webhook_pin=None, webhook_http=True)` with `over` applied to it, the store's `ha_on_since` set to `CTX_NOW - 1`, and `ctx.notifier = Notifier(ctx, parse_webhook("http://127.0.0.1:7445/api/webhook/" + "w" * 32), post=record)`, where `record` appends each posted body, decoded, to the returned list and accepts it. A test that wants a failure sets `ctx.notifier.sender.post` to its own coroutine. In development it makes `<tmp_path>/tmux` a plain directory (`ctx.cfg.tmux_tmpdir.mkdir()`), since `launch.call_launcher` runs nothing in development while that directory is absent (it logs `launch.no_tmux_dir` and returns a result with no exit code, so a test's fake launcher would never be called); no tmux server is ever started there, because the context's runner is `fake_runner`'s. A test on `ha_ctx` never calls `copycaps.refresh` and reads no transcript, the two launcher calls that take `run_json` itself and not the context's runner (`copycaps.py:70`, `readers/transcripts.py:59`): one that needs the copy's capabilities sets them with `helpers.set_capabilities`.
- **An item for a test.** `helpers.poll(ctx, item_id="qna:2b3b5c56de32", **fields)` (Task 4 adds it) stores C1.7's first example (`json.loads(contract_blocks("1.7")[0])`) under `item_id` with `fields` over it, `stream` set by `lifecycle.stream_of`, through `put_item`, and returns it as stored. D1's item is blocking, routine, with option 1 recommended.
- **A chat, an answer and a reply for a test** (Task 9 adds the four to `tests/helpers.py`). `helpers.blocking_chat(ctx, session=ARES, route="conductor", binding=None) -> dict` stores `shape.chats.shape_session_chat`'s item for the session (the catalog's row for it, the host `hera`) with `since` the clock's time, `blocking.value` true and `stream` by `lifecycle.stream_of`, through `put_item`, and returns it as stored: its id is `chat:<session>` and it has its `chat` block, which `D1(kind="chat")` has not. `helpers.ha_answer(state, text=None, **over) -> dict` is the item's `answer` of C7.3 (a new UUID as `answer_id`, `by` `ha`, `device_id` None, `via` `iphone`, `path` `notification`, `choice` `1`, its receipt `new_receipt(state, None, text, now)`), with `over` applied. `helpers.ha_answer_row(ctx, item, state, text=None) -> str` stores that answer on the item and as the `answers` row (`ha`, its id), op `answer`, target the item's id, the receipt the same, and returns the id. `helpers.ha_reply_row(ctx, chat, state, line=None) -> str` stores John's message in the chat (`blank_message(chat["id"], <a new UUID>, "john", ts(now))` with `via` `ha`, a text, and `executors.discussion.delivery(state, line)`), and the `answers` row (`ha`, that id), op `message`, target the chat's id, made at the clock's time, and returns the id.
- **The contracts' examples** are read from the contracts, never copied: `helpers.contract_blocks("7.2")[0]` is the notify example and `[1]` the clear; `contract_blocks("7.3")[0]` the intake's body.
- **One step of the notifier** in a test is `run(ctx.notifier.step())`, at the clock's time; nothing else moves it. `helpers.ha_step(ctx, dt=0)` advances the clock by `dt` and runs one step; `helpers.ha_due(ctx)` is `ha_step(ctx)` then `ha_step(ctx, 20)`; `helpers.ha_burst(ctx, n, session=ARES, start=0)` stores `n` polls of that session at once, `qna:` and the 12 hex digits of `start + i`, and returns them (Task 7 adds the three). The test listings call them `step`, `due` and `burst`, bound to their context, with `refuse` a `post(body)` that raises `NotAccepted("connect")` and `accept_into(posts)` one that records and accepts. `D1 = json.loads(contract_blocks("1.7")[0])`, `ARES = "0a1b2c3d-1794000000"` and `NIX = "5e6f7a8b-1794003600"`, two sessions of `tests/fixtures/catalog_list.json`.

## File map

- Create `agent_inbox/notify/__init__.py` (a docstring), `notify/nonces.py` (issue, consume, void), `notify/compose.py` (pure: the title, the body, the buttons, the fit rule, the replacement, the summary, the clear), `notify/webhook.py` (the one call, its three transports), `notify/sender.py` (the queue, the retries, the day's count, `ha-down`, `ha-unsent`), `notify/policy.py` (arrivals, the debounce, presence, windows, the summary, modes, outages, the re-page, the changed item, withdrawal, outcome lines), `notify/notifier.py` (the object and its loop, the health fields, the episodes of `ha-limit` and `ha-refused`).
- Create `agent_inbox/api/ha.py`: `POST /v1/ha/answer` and `POST /v1/ha/report`.
- Create `agent_inbox/devfleet/hapackage.py` (the package's `problems` template, rendered) and `agent_inbox/devfleet/fakeha.py` (the fake's webhook, its record, the phone, the tap).
- Modify `agent_inbox/vocab.py`, `ids.py`, `model.py`, `store.py`, `config.py`, `context.py`, `receipts.py`, `limits.py`, `health.py`, `pairing.py`, `server.py`, `cli.py`, `api/{app,roster,writes,chats}.py`, `executors/{router,steward,discussion,conductor}.py`, `withdrawal.py`, `holds.py`, `pyproject.toml`, `README.md`; `homeassistant/README.md`.
- Tests: new `tests/test_nonces.py`, `tests/test_compose.py`, `tests/test_webhook.py`, `tests/test_sender.py`, `tests/test_policy.py`, `tests/test_withdraw_ha.py`, `tests/test_ha_intake.py`, `tests/test_ha_dispatch.py`, `tests/test_ha_report.py`, `tests/test_fakeha.py`, `tests/test_e2e_ha.py`; extended `tests/helpers.py`, `tests/test_vocab.py`, `tests/test_model.py`, `tests/test_store.py`, `tests/test_reads.py`, `tests/test_foundation.py`, `tests/test_server.py`, `tests/test_app.py`, `tests/test_health.py`, `tests/test_limits.py`, `tests/test_receipts.py`, `tests/test_unsigned_orders.py`, `tests/test_pairing.py`, `tests/test_devfleet.py`.
- App: modify `app/AgentInboxCore/Sources/AgentInboxCore/Lines.swift`, `Stream/Freshness.swift`; create `app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/notifier-limited.json`; tests `FreshnessAndBuildContractTests.swift`, `AgentInboxUITests/SideUITests.swift`.

---

### Task 1: The notifier's vocabulary, pinned to the contracts (G-3)

**Files:**
- Modify: `gateway/agent_inbox/vocab.py:1-6` (docstring), `:15-86` (REFUSALS), `:227-245` (NOTICE_ASKS and its comment), and new tables after `CONTROL_EFFECTS`
- Modify: `gateway/agent_inbox/ids.py:42-47` (PIPE_CHECKS)
- Test: `gateway/tests/test_vocab.py` (`:20`, `RENAMES` at `:67`, `:99`, `:189-193`, `:195-202`, `:386`, `:449-450`, new tests), `gateway/tests/test_model.py:94-99`

**Interfaces:**
- Consumes: the merged contracts; `tests/test_vocab.py`'s `contract_table`, `quoted`, `CONTRACTS`.
- Produces:
  - `REFUSALS` gains nine rows, each where C11.1 has it: `ha_action` (400, `Notification answer refused: its action is not the inbox's.`), `ha_secret` (401, `Notification answer refused: wrong secret.`), `ha_source` (403, `Notification answer refused: not from Home Assistant's host.`), `ha_user` (403, `Notification answer refused: not your Home Assistant user.`), `ha_device` (403, `Notification answers are off: the iPhone is not an active device.`), `unknown_tag` (404, `No item for that notification.`), `nonce_invalid` (409, `That button no longer works.`), `nonce_used` (409, `That button was already used.`), `nonce_expired` (409, `That button has expired.`).
  - `PIPE_CHECKS` ends `..., "roster-unseen", "ha-down", "ha-limit", "ha-refused", "ha-unsent"`, C0.5's fifteen in its order.
  - `NOTICE_ASKS["ha-refused"]` stays `"Notification answer refused: {what}"`; the contracts' placeholder is now `{secret, host or user}`, and `HA_REFUSED_WORDS: tuple[str, ...] = ("secret", "host", "user")`, the three values of `{what}` in the order of the checks.
  - `REPLACEMENTS: dict[str, str]`, C11.5's lines the gateway composes: `"withdrawn": "{reason} · {time}"`, `"unconfirmed": "Unconfirmed: check the pane"`, `"changed": "Not sent: the question changed"`, `"not_sent": "Not sent"`, `"answered_in_pane": "Not sent: already answered in the pane ({key})"`, `"paused": "Not sent: answers paused on hera"`. `AUTOMATION_LINES: tuple[str, str] = ("Not sent: hera did not answer", "Not sent: hera refused the answer")`, which only the package and the fake send.
  - `NOTIFICATION: dict[str, tuple[str, ...]]`, C11.11's ten rows in its order, each row's lines in the row's order, keyed `kind`, `title`, `option`, `default`, `positron`, `unfit`, `answer`, `button`, `summary_title`, `summary`. `KIND_LABELS: dict[str, str] = {"poll": "POLL", "yesno": "YES/NO", "chat": "CHAT", "notice": "NOTICE"}`.
  - `BREAKER_CAUSES: tuple[str, ...] = ("rate-minute", "rate-hour", "roster", "digest", "ha-refused")`.

- [ ] **Step 1: Check that the worktree's contracts and base are the merged ones**

Run: `grep -cE '^\| .session_not_listed. |^\| .placeholder_text. |^\| .ha_device. |^### 7\.9 Sending, outages and withdrawal|^### 11\.11 The notification' ../docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md; grep -c session_not_listed agent_inbox/vocab.py`
Expected: `5` then `1`. Anything else: stop and tell the coordinator which side of the merge is missing (the documents, or `work/gateway-3`).

- [ ] **Step 2: Write the failing tests**

In `tests/test_vocab.py`: `RENAMES` gains `"{secret, host or user}": "{what}"` (the old `{secret or host}` entry goes); every pinned count of C11.1 becomes 79: `test_refusal_table_is_c11_1`'s (`:20`), `test_refusals_are_c11_1_row_for_row`'s (`:99`), `test_phase_2a_refusals`'s two (`:450`) and `test_session_not_listed_is_c11_1s_row`'s two; `test_placeholders_are_the_python_names_the_callers_pass` gains `REPLACEMENTS`' and `NOTIFICATION`'s lines in its templates (`+ list(REPLACEMENTS.values()) + [text for texts in NOTIFICATION.values() for text in texts]`) and `"reason", "kind", "label", "by"` in its expected set. In `tests/test_model.py`, `test_pipe_checks_are_the_eleven_slice_1_checks_of_c05` is renamed `test_pipe_checks_are_the_fifteen_checks_of_c05` and its tuple gains `"ha-down", "ha-limit", "ha-refused", "ha-unsent"`. Back in `tests/test_vocab.py`, `test_notice_asks_are_c11_8_for_every_check`'s second assertion becomes `assert set(NOTICE_ASKS) == {check.replace("host-<host>", "host") for check in PIPE_CHECKS}`. Then add:

```python
def test_the_intakes_refusals_are_c11_1s_rows():
    assert len(REFUSALS) == 79 == len(contract_table("11.1"))
    assert {code: REFUSALS[code] for code in ("ha_action", "ha_secret", "ha_source", "ha_user", "ha_device",
                                              "unknown_tag", "nonce_invalid", "nonce_used", "nonce_expired")} == {
        "ha_action": (400, "Notification answer refused: its action is not the inbox's."),
        "ha_secret": (401, "Notification answer refused: wrong secret."),
        "ha_source": (403, "Notification answer refused: not from Home Assistant's host."),
        "ha_user": (403, "Notification answer refused: not your Home Assistant user."),
        "ha_device": (403, "Notification answers are off: the iPhone is not an active device."),
        "unknown_tag": (404, "No item for that notification."),
        "nonce_invalid": (409, "That button no longer works."),
        "nonce_used": (409, "That button was already used."),
        "nonce_expired": (409, "That button has expired.")}

def test_pipe_checks_are_c0_5s_fifteen():
    text = CONTRACTS.read_text(encoding="utf-8")
    listed = next(line for line in text.split("\n") if line.startswith("- **The gateway's notice checks**"))
    assert tuple(re.findall(r"`([a-z<>-]+)`", listed.split("):", 1)[1].split(". The episode")[0])) == PIPE_CHECKS
    assert PIPE_CHECKS[-4:] == ("ha-down", "ha-limit", "ha-refused", "ha-unsent") and len(PIPE_CHECKS) == 15

def test_ha_refused_names_one_of_three_words():
    assert HA_REFUSED_WORDS == ("secret", "host", "user")
    for word in HA_REFUSED_WORDS:
        assert line(NOTICE_ASKS["ha-refused"], TZ, what=word) == f"Notification answer refused: {word}"
    assert quoted(contract_row("11.8", "`ha-refused`")[1]) == [NOTICE_ASKS["ha-refused"]]

def test_replacements_are_c11_5():
    said = [text for row in contract_table("11.5") for text in quoted(row[1])]
    for code, text in REPLACEMENTS.items():
        assert text in said, code
    assert REPLACEMENTS == {"withdrawn": "{reason} · {time}", "unconfirmed": "Unconfirmed: check the pane",
                            "changed": "Not sent: the question changed", "not_sent": "Not sent",
                            "answered_in_pane": "Not sent: already answered in the pane ({key})",
                            "paused": "Not sent: answers paused on hera"}
    assert list(AUTOMATION_LINES) == quoted(contract_table("11.5")[-1][1])
    assert line(REPLACEMENTS["withdrawn"], TZ, reason="Answered in the pane", time="2026-11-07T22:21:00.000Z") == (
        "Answered in the pane · 14:21")

def test_notification_lines_are_c11_11_row_for_row():
    rows = contract_table("11.11")
    assert len(rows) == 10 == len(NOTIFICATION)
    assert [tuple(quoted(row[1])) for row in rows] == list(NOTIFICATION.values())
    assert list(NOTIFICATION) == ["kind", "title", "option", "default", "positron", "unfit", "answer", "button",
                                  "summary_title", "summary"]
    assert NOTIFICATION["kind"] == tuple(KIND_LABELS.values()) == ("POLL", "YES/NO", "CHAT", "NOTICE")
    assert NOTIFICATION["title"] == ("{kind} · {title} · {host}", "{kind} ! · {title} · {host}", "{kind} · {host}",
                                     "{kind} ! · {host}")
    assert NOTIFICATION["default"] == ("Default by {by}: {default}", "Default: {default}", "Deadline {time}",
                                       "No deadline. The session waits.")
    assert NOTIFICATION["unfit"] == ("Open it in the app to read it whole.",)
    assert NOTIFICATION["button"] == ("Later", "Open", "Reply", "Mark read", "Done for now")
    assert NOTIFICATION["summary"] == ("{n} blocking items from {host}", "1 blocking item from {host}",
                                       "{n} blocking items", "1 blocking item")

def test_the_breakers_causes():
    assert BREAKER_CAUSES == ("rate-minute", "rate-hour", "roster", "digest", "ha-refused")
```

`test_notice_asks_are_filled_from_their_arguments` keeps its `ha-refused` line as it is. Import the new names and `re`.

- [ ] **Step 3: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_vocab.py -q`
Expected: FAIL (`ImportError: cannot import name 'HA_REFUSED_WORDS'`).

- [ ] **Step 4: Add the rows and the tables**

Copy each line verbatim from C11.1, C11.5 and C11.11. The module docstring's sentence on C11.5 becomes: C11.5's replacements and C11.11's notification lines are here too, and `{secret, host or user}` is `{what}`. The comment over `PIPE_CHECKS` in `ids.py` loses its sentence on the four that slice 2 would add, since they are now in the tuple.

- [ ] **Step 5: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_vocab.py tests/test_model.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /Users/johnw/Products/agent-inbox-gateway-4
TRAILERS='Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc'
git add gateway/agent_inbox/vocab.py gateway/agent_inbox/ids.py gateway/tests/test_vocab.py gateway/tests/test_model.py
git commit -S -m "gateway: the notifier's vocabulary, pinned to C11.1, C11.5, C11.8 and C11.11" -m "$TRAILERS" -- gateway/agent_inbox/vocab.py gateway/agent_inbox/ids.py gateway/tests/test_vocab.py gateway/tests/test_model.py
```

Every later commit step gives its subject and its paths; it is made the same way, from the worktree's root.

---

### Task 2: The store's tables, their migration, and the nonces (G-1, G-4)

**Files:**
- Modify: `gateway/agent_inbox/store.py:25` (SCHEMA_VERSION), `:27-46` (the version comment), `:46-90` (SCHEMA), `:228-239` (`open_store`'s steps), a new `_migrate_from_6`, `:670-708` (`prune`), new functions at the end
- Create: `gateway/agent_inbox/notify/__init__.py`, `gateway/agent_inbox/notify/nonces.py`
- Test: `gateway/tests/test_store.py`, `gateway/tests/test_nonces.py` (new), `gateway/tests/test_reads.py:845` (the version it pins)

**Interfaces:**
- Consumes: `store.txn`, `put_item`, `get_item`, `meta_get`, `meta_set`; `ids.new_token`; `vocab.GatewayError`.
- Produces:
  - `SCHEMA_VERSION = "7"`. Four tables, the first two C7.5's, the other two this plan's (decisions 1 and 2):

    ```sql
    CREATE TABLE ha_nonces (hash TEXT PRIMARY KEY, item_id TEXT NOT NULL, tag TEXT NOT NULL, choice TEXT NOT NULL,
      kind TEXT NOT NULL, auth INTEGER NOT NULL, destructive INTEGER NOT NULL, display_digest TEXT NOT NULL,
      issued_at REAL NOT NULL, expires_at REAL NOT NULL, state TEXT NOT NULL);
    CREATE INDEX ha_nonces_tag ON ha_nonces (tag, state);
    CREATE INDEX ha_nonces_item ON ha_nonces (item_id, state);
    CREATE TABLE notifications (tag TEXT PRIMARY KEY, item_id TEXT, level TEXT, buttons TEXT NOT NULL,
      first_at REAL, last_at REAL, count INTEGER NOT NULL, result TEXT NOT NULL, cleared_at REAL,
      display_digest TEXT);
    CREATE TABLE ha_queue (id INTEGER PRIMARY KEY AUTOINCREMENT, tag TEXT NOT NULL, what TEXT NOT NULL,
      level TEXT, line TEXT, wanted_at REAL NOT NULL, attempts INTEGER NOT NULL, next_at REAL NOT NULL,
      first_failed_at REAL);
    CREATE TABLE ha_arrivals (item_id TEXT PRIMARY KEY, seen_at REAL NOT NULL, state TEXT NOT NULL,
      held INTEGER NOT NULL, still_open INTEGER NOT NULL, closed_at REAL);
    ```

    `ha_queue.what` is `item`, `replacement`, `summary` or `clear`; `line` is a replacement's `{"code", "args"}` as JSON, null for the rest. `ha_arrivals.state` is `waiting` (inside its debounce or held for presence) or `settled` (it fell due, or never will); `held` is 1 once presence has held it back; `still_open` is the last `marks.still_open` the notifier saw; `closed_at` is when the notifier dealt with the item's close.
  - `store.notification(db, tag: str) -> sqlite3.Row | None`.
  - `store.set_notified(db, tag: str, item_id: str | None, now: float, tag_key: bytes, **fields: object) -> None`: in the caller's transaction, the `notifications` row of `tag` made or changed by `fields` (any of `level`, `buttons` (a list), `first_at`, `last_at`, `count`, `result`, `cleared_at`, `display_digest`; a new row's defaults are `buttons` `[]`, `count` 0 and the rest null, and `result` is required for one); and, when `item_id` names a stored item, that item written (`put_item`) with `notified` C1.2's seven fields from the row, times as C0.3 timestamps, so that its `rev` moves only when the seven changed.
  - `nonces.TTL_S = 86400.0`, `nonces.KEPT_S = 2592000.0`.
  - `nonces.hash_of(nonce: str) -> str`: SHA-256 hex of the 22 characters.
  - `nonces.issue(db, item: dict, choice: str, kind: str, *, auth: bool, destructive: bool, now: float) -> str`: a new nonce (`ids.new_token`), its row stored `unused` with the item's `id`, `tag` and `display_digest`; the nonce returned and kept nowhere.
  - `nonces.consume(db, nonce: str, tag: str, choice: str, now: float) -> sqlite3.Row`: C7.5's one conditional update; the row as consumed, or `GatewayError` `nonce_invalid`, `nonce_used` or `nonce_expired`, each with `extra={"notified": True}`.
  - `nonces.void_item(db, item_id: str) -> int`, `nonces.void_tag(db, tag: str) -> int`, `nonces.void_all(db) -> int`: every `unused` row of it made `void`; the number changed. Each runs in the caller's transaction.

- [ ] **Step 1: Write the failing tests**

`tests/test_store.py`:

```python
def test_a_version_6_store_gains_the_notifiers_four_tables(tmp_path):
    path = tmp_path / "inbox.sqlite3"
    db = open_store(path)
    with txn(db):
        item = put_item(db, {**blank_item("qna:2b3b5c56de32", "poll", "menu"), "since": ts(1.0)}, 1.0, bytes(range(32)))
        for table in ("ha_nonces", "notifications", "ha_queue", "ha_arrivals"):
            db.execute(f"DROP TABLE {table}")
        meta_set(db, "schema_version", "6")
    db.close()
    db = open_store(path)
    assert meta_get(db, "schema_version") == "7" == SCHEMA_VERSION
    tables = {row["name"] for row in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    assert {"ha_nonces", "notifications", "ha_queue", "ha_arrivals"} <= tables
    indexes = {row["name"] for row in db.execute("SELECT name FROM sqlite_master WHERE type = 'index'")}
    assert {"ha_nonces_tag", "ha_nonces_item"} <= indexes
    kept = get_item(db, "qna:2b3b5c56de32")
    assert (kept["seq"], kept["rev"], kept["tag"], kept["notified"]) == (item["seq"], item["rev"], item["tag"], None)
    assert [row["name"] for row in db.execute("PRAGMA table_info(notifications)")] == [
        "tag", "item_id", "level", "buttons", "first_at", "last_at", "count", "result", "cleared_at", "display_digest"]

def test_set_notified_writes_the_row_and_the_items_seven_fields(store):
    key = bytes(range(32))
    with txn(store):
        item = put_item(store, {**blank_item("qna:2b3b5c56de32", "poll", "menu"), "since": ts(1.0)}, 1.0, key)
        set_notified(store, item["tag"], item["id"], 30.0, key, level="active", buttons=["1", "later", "open"],
                     first_at=30.0, last_at=30.0, count=1, result="sent", display_digest=item["display_digest"])
    served = get_item(store, item["id"])
    assert served["rev"] == item["rev"] + 1
    assert served["notified"] == {"level": "active", "buttons": ["1", "later", "open"], "first_at": ts(30.0),
                                  "last_at": ts(30.0), "count": 1, "result": "sent", "cleared_at": None}
    with txn(store):
        set_notified(store, item["tag"], item["id"], 31.0, key, display_digest="0" * 64)   # none of the seven
    assert get_item(store, item["id"])["rev"] == served["rev"]
    with txn(store):                                                                     # the summary's row: no item
        set_notified(store, "52594a91128aeb51", None, 31.0, key, result="sent", count=1, last_at=31.0)
    assert notification(store, "52594a91128aeb51")["item_id"] is None

def test_prune_drops_a_nonce_thirty_days_after_it_expires(store):
    with txn(store):
        store.execute("INSERT INTO ha_nonces VALUES ('a', 'qna:2b3b5c56de32', 't', '1', 'answer', 0, 0, 'd', 0, 86400, "
                      "'used')")
    prune(store, 86400 + 2592000 - 1)
    assert store.execute("SELECT COUNT(*) FROM ha_nonces").fetchone()[0] == 1
    prune(store, 86400 + 2592000 + 1)
    assert store.execute("SELECT COUNT(*) FROM ha_nonces").fetchone()[0] == 0

def test_prune_drops_the_notifiers_rows_of_an_item_the_store_no_longer_holds(store):
    key = bytes(range(32))
    with txn(store):
        kept = put_item(store, {**blank_item("qna:2b3b5c56de32", "poll", "menu"), "since": ts(1.0)}, 1.0, key)
        set_notified(store, kept["tag"], kept["id"], 30.0, key, result="sent", count=1, last_at=30.0)
        set_notified(store, "52594a91128aeb51", None, 31.0, key, result="sent", count=1, last_at=31.0)   # the summary's
        store.execute("INSERT INTO notifications (tag, item_id, buttons, count, result) VALUES "
                      "('0000000000000000', 'qna:aaaaaaaaaaaa', '[]', 1, 'sent')")       # its item is gone
        for item_id in (kept["id"], "qna:aaaaaaaaaaaa"):
            store.execute("INSERT INTO ha_arrivals VALUES (?, 1.0, 'settled', 0, 0, NULL)", (item_id,))
    prune(store, 60.0)
    assert [r["tag"] for r in store.execute("SELECT tag FROM notifications ORDER BY tag")] == sorted(
        [kept["tag"], "52594a91128aeb51"])                                              # item_id NULL stays
    assert [r["item_id"] for r in store.execute("SELECT item_id FROM ha_arrivals")] == [kept["id"]]
```

`tests/test_nonces.py` (new), with `ITEM` a stored D1 item (`put_item` of `blank_item("qna:2b3b5c56de32", "poll", "menu")` with `since`) and `NOW = 1794090010.0`:

```python
def test_a_nonce_is_22_base64url_characters_and_only_its_hash_is_stored(store):
    nonce = nonces.issue(store, ITEM(store), "1", "answer", auth=False, destructive=False, now=NOW)
    assert ids.NONCE.fullmatch(nonce)
    row = store.execute("SELECT * FROM ha_nonces").fetchone()
    assert row["hash"] == hashlib.sha256(nonce.encode()).hexdigest() == nonces.hash_of(nonce)
    assert (row["choice"], row["kind"], row["auth"], row["destructive"], row["state"]) == ("1", "answer", 0, 0, "unused")
    assert row["expires_at"] - row["issued_at"] == 86400.0 and row["issued_at"] == NOW
    assert nonce not in "\n".join(store.iterdump())                                 # nowhere in the store
    assert nonces.hash_of("IQ1fYFGJ1gIYLRsnaQhxhg") == "c7cd2db9b8d48ea609efbe3f971103d8e7ff8f18287bf2731d341e85045c3245"

def test_a_nonce_works_once_and_only_for_its_tag_and_choice(store):
    item = ITEM(store)
    nonce = nonces.issue(store, item, "1", "answer", auth=False, destructive=False, now=NOW)
    for tag, choice in (("0" * 16, "1"), (item["tag"], "2")):          # another tag, another choice: left as it was
        with pytest.raises(GatewayError) as refused:
            nonces.consume(store, nonce, tag, choice, NOW + 1)
        assert (refused.value.code, refused.value.extra) == ("nonce_invalid", {"notified": True})
    row = nonces.consume(store, nonce, item["tag"], "1", NOW + 1)
    assert (row["state"], row["item_id"], row["display_digest"]) == ("used", item["id"], item["display_digest"])
    with pytest.raises(GatewayError) as again:
        nonces.consume(store, nonce, item["tag"], "1", NOW + 2)
    assert again.value.code == "nonce_used"
    with pytest.raises(GatewayError) as unknown:
        nonces.consume(store, "A" * 22, item["tag"], "1", NOW + 2)
    assert unknown.value.code == "nonce_invalid"

def test_an_unused_nonce_expires_at_24_hours_and_a_void_one_is_invalid(store):
    item = ITEM(store)
    late = nonces.issue(store, item, "1", "answer", auth=False, destructive=False, now=NOW)
    gone = nonces.issue(store, item, "2", "answer", auth=False, destructive=False, now=NOW)
    assert nonces.consume(store, nonces.issue(store, item, "3", "answer", auth=False, destructive=False, now=NOW),
                          item["tag"], "3", NOW + 86399)["state"] == "used"
    with pytest.raises(GatewayError) as expired:
        nonces.consume(store, late, item["tag"], "1", NOW + 86400)
    assert expired.value.code == "nonce_expired"
    assert nonces.void_item(store, item["id"]) == 2                      # the two still unused; the used one stays used
    with pytest.raises(GatewayError) as void:
        nonces.consume(store, gone, item["tag"], "2", NOW + 5)
    assert void.value.code == "nonce_invalid"

def test_voiding_by_tag_and_all(store):
    item = ITEM(store)
    unused = lambda: store.execute("SELECT COUNT(*) FROM ha_nonces WHERE state = 'unused'").fetchone()[0]
    for choice in ("1", "2"):
        nonces.issue(store, item, choice, "answer", auth=False, destructive=False, now=NOW)
    assert unused() == 2
    assert nonces.void_tag(store, item["tag"]) == 2 and nonces.void_tag(store, item["tag"]) == 0
    assert nonces.void_tag(store, "0" * 16) == 0                             # another tag's: none
    nonces.issue(store, item, "read", "read", auth=False, destructive=False, now=NOW)
    assert nonces.void_all(store) == 1 and unused() == 0

def test_no_log_line_holds_a_nonce(store, caplog):
    caplog.set_level(logging.INFO)
    nonce = nonces.issue(store, ITEM(store), "1", "answer", auth=False, destructive=False, now=NOW)
    with pytest.raises(GatewayError):
        nonces.consume(store, nonce, "0" * 16, "1", NOW)
    nonces.consume(store, nonce, ITEM(store)["tag"], "1", NOW)
    assert nonce not in caplog.text
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_store.py tests/test_nonces.py -q`
Expected: FAIL (`ModuleNotFoundError: No module named 'agent_inbox.notify'`; `cannot import name 'set_notified'`).

- [ ] **Step 3: Implement the schema, `_migrate_from_6`, `notification`, `set_notified` and the prune**

`_migrate_from_6(db)` runs the six `CREATE` statements as SCHEMA declares them (taken from SCHEMA by name, as `_ADDED_IN_3` takes the indexes) and records version 7; `open_store` calls it after `_migrate_from_5`. The version comment gains one sentence for version 7. `prune` also deletes `ha_nonces` rows with `expires_at + 2592000 < now`, and `notifications` and `ha_arrivals` rows whose `item_id` names an item the store no longer holds.

- [ ] **Step 4: Implement `notify/nonces.py`**

`consume` runs C7.5's update exactly, `UPDATE ha_nonces SET state = 'used' WHERE hash = ? AND tag = ? AND choice = ? AND state = 'unused' AND expires_at > ?`, in a transaction of its own, and reads the row only to name the refusal when no row changed: no row of that hash, or one of another tag or choice, or one `void`, is `nonce_invalid`; `used` is `nonce_used`; `unused` past its expiry is `nonce_expired`. The module logs nothing.

- [ ] **Step 5: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_store.py tests/test_nonces.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS. Amended here, each with a comment `amended for phase 2C: version 7 adds the notifier's tables`: in `tests/test_store.py` the `"6"` at `:33`, `:106`, `:179`, `:429`, `:499`, `:521`, `:541`, `:779` and the two of the version 5 migration test at `:834` and `:845` become `"7"`, that test (`:821`) being renamed `test_a_version_5_store_opens_at_version_7_and_its_devices_read_as_biometry`, and the refused version that `test_reopening_keeps_the_rows_and_another_schema_version_is_refused` writes at `:107` becomes `"8"`; in `tests/test_reads.py` the `"6"` at `:845` becomes `"7"`. The `"7"` at `tests/test_store.py:194` is `compacted_through`'s and stays.

- [ ] **Step 6: Commit**

Subject: `gateway: store version 7 with the notifier's tables, and the nonces`. Paths: `gateway/agent_inbox/store.py gateway/agent_inbox/notify/__init__.py gateway/agent_inbox/notify/nonces.py gateway/tests/test_store.py gateway/tests/test_nonces.py gateway/tests/test_reads.py`.

---

### Task 3: The configuration: seven keys, whole or absent, and the webhook's address (G-2)

**Files:**
- Modify: `gateway/agent_inbox/config.py:19-29` (constants, KEYS), `:110-125` (Config), `:149-197` (`load_config`), new functions after `load_tag_key`
- Modify: `gateway/README.md:35-68` ("State and `gateway.toml`": seven rows, and one paragraph under the table)
- Test: `gateway/tests/test_foundation.py`

**Interfaces:**
- Consumes: `config._setting`, `_unicast_ipv4`, `_SHA256_HEX`; `ids.DEVICE_ID`.
- Produces:
  - `HA_KEYS = ("ha_host", "ha_secret_sha256", "ha_user_id", "ha_watch_id", "ha_iphone")`, `HA_OPTIONS = ("ha_webhook_pin", "ha_webhook_http")`, all seven in `KEYS`.
  - `@dataclass(frozen=True) class HaConfig`: `host: str`, `secret_sha256: str`, `user_id: str`, `watch_id: str`, `iphone: str`, `webhook_pin: str | None`, `webhook_http: bool`.
  - `Config.ha: HaConfig | None`, last of its fields, `None` with none of the seven keys.
  - `@dataclass(frozen=True) class Webhook`: `scheme: str` (`http` or `https`), `host: str`, `port: int`, `path: str` (`/api/webhook/<id>`). Its `repr` shows the scheme, host and port and never the path.
  - `parse_webhook(text: str) -> Webhook`: C7.6's form or `ValueError("the webhook's address is not of the form http(s)://host[:port]/api/webhook/<id>")`, the same words whatever is wrong, never the text. The port defaults to 80 or 443. Surrounding whitespace and one final line break are stripped before the form is judged; anything else is judged as it stands.
  - `load_webhook(cfg: Config, run=subprocess.run) -> Webhook | None`: `None` when `cfg.ha` is `None`; in production the keychain item `agent-inbox-ha-webhook` through `WEBHOOK_KEYCHAIN_ARGV = ("/usr/bin/security", "find-generic-password", "-s", "agent-inbox-ha-webhook", "-w")` with `KEYCHAIN_TIMEOUT_S`; in development the one line of `cfg.state_dir / "ha-webhook-url"`. A `RuntimeError`, which stops the start, when it cannot be read, is out of form, or its transport is refused by C7.6's last bullet.

- [ ] **Step 1: Write the failing tests**

In `tests/test_foundation.py`, with `BASE = 'lan = "127.0.0.1"\nwg = "10.6.0.1"\n'`, `FIVE` the five keys as TOML (`ha_host = "192.168.1.20"`, `ha_secret_sha256 = "fc69...e7f5"` (H1's), `ha_user_id = "0123456789abcdef0123456789abcdef"`, `ha_watch_id = ""`, `ha_iphone = "7c1e2b9a40d3"`), and `cfg_of(tmp_path, text, env="prod")` writing `gateway.toml` and calling `load_config(env, state_dir=tmp_path)`:

```python
def test_no_ha_key_leaves_the_notifier_off(tmp_path):
    assert cfg_of(tmp_path, BASE).ha is None

def test_the_five_keys_make_the_notifiers_configuration(tmp_path):
    ha = cfg_of(tmp_path, BASE + FIVE).ha
    assert ha == HaConfig(host="192.168.1.20", secret_sha256="fc696bf8d3c0708a7d7081b21abb54f93a37bf798e3d67c4e83ac2936653e7f5",
                          user_id="0123456789abcdef0123456789abcdef", watch_id="", iphone="7c1e2b9a40d3",
                          webhook_pin=None, webhook_http=False)
    pinned = cfg_of(tmp_path, BASE + FIVE + f'ha_webhook_pin = "{"ab" * 32}"\n').ha
    assert (pinned.webhook_pin, pinned.webhook_http) == ("ab" * 32, False)

@pytest.mark.parametrize("missing", HA_KEYS)
def test_some_of_the_five_and_not_all_is_refused_by_the_missing_keys_name(tmp_path, missing):
    text = BASE + "".join(line + "\n" for line in FIVE.splitlines() if not line.startswith(missing + " "))
    with pytest.raises(ValueError, match=rf"gateway\.toml: {missing} is required"):
        cfg_of(tmp_path, text)

@pytest.mark.parametrize("option", ['ha_webhook_http = true\n', f'ha_webhook_pin = "{"ab" * 32}"\n'])
def test_an_option_without_the_five_is_refused(tmp_path, option):
    with pytest.raises(ValueError, match=r"gateway\.toml: ha_host is required"):
        cfg_of(tmp_path, BASE + option)

@pytest.mark.parametrize("key, value", [
    ("ha_host", '"homeassistant.local"'), ("ha_host", '"0.0.0.0"'), ("ha_secret_sha256", '"FC69"'),
    ("ha_secret_sha256", f'"{"G" * 64}"'), ("ha_user_id", '""'), ("ha_user_id", '"a b"'), ("ha_user_id", f'"{"a" * 65}"'),
    ("ha_watch_id", f'"{"w" * 65}"'), ("ha_watch_id", '"a\\tb"'), ("ha_watch_id", "7"), ("ha_iphone", '"7C1E2B9A40D3"'),
    ("ha_iphone", '"ha"'), ("ha_webhook_pin", '"abcd"'), ("ha_webhook_http", '"true"'), ("ha_webhook_http", "1")])
def test_a_value_out_of_form_is_refused_by_its_keys_name(tmp_path, key, value):
    lines = [line for line in FIVE.splitlines() if not line.startswith(key + " ")] + [f"{key} = {value}"]
    with pytest.raises(ValueError, match=rf"gateway\.toml: {key} "):
        cfg_of(tmp_path, BASE + "\n".join(lines) + "\n")

def test_the_webhooks_form():
    hook = parse_webhook("https://192.168.1.20:8123/api/webhook/" + "A-b_9" * 8 + "\n")
    assert (hook.scheme, hook.host, hook.port, hook.path) == ("https", "192.168.1.20", 8123, "/api/webhook/" + "A-b_9" * 8)
    assert parse_webhook("http://10.0.0.5/api/webhook/" + "x" * 16).port == 80
    assert "x" * 16 not in repr(parse_webhook("http://10.0.0.5/api/webhook/" + "x" * 16))
    for bad in ("", "ftp://h/api/webhook/" + "x" * 16, "https://u:p@h/api/webhook/" + "x" * 16,
                "https://h/api/webhook/" + "x" * 15, "https://h/api/webhook/" + "x" * 129,
                "https://h/api/webhook/" + "x" * 16 + "?a=1", "https://h/api/webhook/" + "x" * 16 + "#f",
                "https://h/api/webhook/" + "x" * 16 + "/", "https://h/hook/" + "x" * 16,
                "https://h:0/api/webhook/" + "x" * 16, "https://h/api/webhook/" + "x" * 16 + "\nhttps://evil/"):
        with pytest.raises(ValueError) as refused:
            parse_webhook(bad)
        assert "x" * 15 not in str(refused.value) and "evil" not in str(refused.value)

def test_production_reads_the_webhook_from_the_keychain_and_development_from_its_file(tmp_path):
    calls = []
    def security(argv, **kwargs):
        calls.append((argv, kwargs.get("timeout")))
        return subprocess.CompletedProcess(argv, 0, "https://192.168.1.20:8123/api/webhook/" + "k" * 32 + "\n", "")
    cfg = cfg_of(tmp_path, BASE + FIVE)
    assert load_webhook(cfg, run=security).host == "192.168.1.20"
    assert calls == [(["/usr/bin/security", "find-generic-password", "-s", "agent-inbox-ha-webhook", "-w"], 30)]
    assert load_webhook(cfg_of(tmp_path, BASE), run=None) is None            # no configuration: nothing is read
    dev = cfg_of(tmp_path / "dev", BASE + FIVE.replace("192.168.1.20", "127.0.0.1") + "ha_webhook_http = true\n", "dev")
    (dev.state_dir / "ha-webhook-url").write_text("http://127.0.0.1:7445/api/webhook/" + "d" * 32 + "\n")
    assert load_webhook(dev, run=None).port == 7445                          # development never runs `security`

@pytest.mark.parametrize("address, extra, env", [
    ("http://192.168.1.20:8123", "", "prod"),                                 # http without the key
    ("http://192.168.1.20:8123", f'ha_webhook_http = true\nha_webhook_pin = "{"ab" * 32}"\n', "prod"),   # http with a pin
    ("http://8.8.8.8", "ha_webhook_http = true\n", "prod"),                   # http to a public address
    ("http://ha.local:8123", "ha_webhook_http = true\n", "prod"),             # http to a name
    ("http://127.0.0.1:7445", "ha_webhook_http = true\n", "prod"),            # loopback is development's alone
    ("http://172.32.0.1", "ha_webhook_http = true\n", "prod"),                # outside 172.16/12
    ("https://192.168.1.20:8123", "ha_webhook_http = true\n", "prod")])       # https with the http key
def test_a_transport_that_c7_6_refuses_stops_the_start(tmp_path, address, extra, env):
    cfg = cfg_of(tmp_path, BASE + FIVE + extra, env)
    run = lambda argv, **kw: subprocess.CompletedProcess(argv, 0, address + "/api/webhook/" + "s" * 32, "")
    with pytest.raises(RuntimeError) as stopped:
        load_webhook(cfg, run=run)
    assert "s" * 16 not in str(stopped.value)

@pytest.mark.parametrize("address", ["http://10.1.2.3", "http://172.16.0.9:8123", "http://172.31.255.1", "http://192.168.0.2"])
def test_plain_http_goes_to_a_private_lan_address_when_the_key_says_so(tmp_path, address):
    cfg = cfg_of(tmp_path, BASE + FIVE + "ha_webhook_http = true\n")
    run = lambda argv, **kw: subprocess.CompletedProcess(argv, 0, address + "/api/webhook/" + "s" * 32, "")
    assert load_webhook(cfg, run=run).scheme == "http"

def test_an_address_that_cannot_be_read_stops_the_start(tmp_path):
    cfg = cfg_of(tmp_path, BASE + FIVE)
    with pytest.raises(RuntimeError, match="the keychain would not give up the webhook's address"):
        load_webhook(cfg, run=lambda argv, **kw: subprocess.CompletedProcess(argv, 44, "", "no such item"))
    dev = cfg_of(tmp_path / "dev", BASE + FIVE, "dev")
    with pytest.raises(RuntimeError, match="ha-webhook-url"):
        load_webhook(dev, run=None)
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_foundation.py -q`
Expected: FAIL (`ImportError: cannot import name 'HaConfig'`).

- [ ] **Step 3: Implement `HaConfig`, the keys' checks in `load_config`, `parse_webhook` and `load_webhook`**

The forms: `ha_host` through `_unicast_ipv4`; `ha_secret_sha256` and `ha_webhook_pin` `_SHA256_HEX`; `ha_user_id` `[A-Za-z0-9_-]{1,64}`; `ha_watch_id` a string of at most 64 characters, none with `unicodedata.category` `Cc`; `ha_iphone` `ids.DEVICE_ID`; `ha_webhook_http` a TOML boolean. The first missing key of `HA_KEYS`, in its order, is the one named: `gateway.toml: <key> is required with the other ha_ keys`. A private address is `ipaddress.IPv4Address(host)` in `10.0.0.0/8`, `172.16.0.0/12` or `192.168.0.0/16`, and for `cfg.env == "dev"` also `127.0.0.0/8`; a host that is no IPv4 literal is none. `load_webhook` raises `RuntimeError` with a sentence that names the rule broken and `ha_webhook_http` or `ha_webhook_pin` where one is, never the address.

- [ ] **Step 4: Write the README's rows**

In `gateway/README.md`'s `gateway.toml` table, seven rows as C7.6's table gives them, and under the table one paragraph: the five are set together or not at all; with none the notifier is off; a partial or malformed setting stops the start, naming the key; the webhook's address is not a key (the section "Notifications through Home Assistant", which Task 13c writes, says where it goes).

- [ ] **Step 5: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_foundation.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

Subject: `gateway: the notifier's configuration, whole or absent, and the webhook's address`. Paths: `gateway/agent_inbox/config.py gateway/README.md gateway/tests/test_foundation.py`.

---

### Task 3b: `agent-inbox devices`: the roster at hera's terminal (rulings-2c.md, 12)

`ha_iphone` names a device by its id, and until now only `agent-inbox pair` ever printed one. This command lists them.

**Files:**
- Modify: `gateway/agent_inbox/cli.py` (a command after `revoke`), `gateway/README.md` ("Pairing a device": one sentence naming the command, and that `ha_iphone` takes the id it prints)
- Test: `gateway/tests/test_pairing.py` (beside the tests of `revoke`, `:977`), `gateway/tests/test_foundation.py:502` (the tuple of commands that need a configuration gains `["devices"]`)

**Interfaces:**
- Consumes: `pairing.roster(db) -> list[dict]` (C6.5's Devices, in the order of their first requests to pair).
- Produces: `agent-inbox devices`: read-only, exit 0; one line a device, revoked ones included, tab-free: `<device_id>  <state>  <platform>  <name>`, the four separated by two spaces, the name last because it alone may hold spaces; nothing printed for an empty roster. It opens the store as `revoke` does and writes nothing (no audit record).

- [ ] **Step 1: Write the failing test**

```python
def test_devices_lists_the_roster_and_writes_nothing(tmp_path, capsys):
    # pair two devices as the tests beside this one do (the second left pending), revoke none
    before = audit_count(tmp_path)
    assert main(["--state-dir", str(tmp_path), "devices"]) == 0
    lines = capsys.readouterr().out.splitlines()
    assert lines == [f"{first}  active  ios  iPhone", f"{second}  pending  ios  iPad of John"]
    assert audit_count(tmp_path) == before
    assert main(["--state-dir", str(tmp_path), "revoke", first]) == 0 and capsys.readouterr()
    main(["--state-dir", str(tmp_path), "devices"])
    assert capsys.readouterr().out.splitlines()[0] == f"{first}  revoked  ios  iPhone"
```

`audit_count` is whatever the neighbouring tests use to count the audit's records; if none exists, count the rows of `audit` through `open_store`.

- [ ] **Step 2: Run it and see it fail** (`.venv/bin/python -m pytest -W error tests/test_pairing.py -q -k devices`: argparse exits 2, invalid choice `devices`)
- [ ] **Step 3: Write the command** in `cli.py` with `@command("devices", "list the paired devices with their ids, read-only")`, and the README's sentence.
- [ ] **Step 4: Run** `.venv/bin/python -m pytest -W error tests/test_pairing.py tests/test_foundation.py -q`: all pass.
- [ ] **Step 5: Commit** `gateway/agent_inbox/cli.py gateway/README.md gateway/tests/test_pairing.py gateway/tests/test_foundation.py`: `gateway: agent-inbox devices lists the roster with its ids`

### Task 4: The composer (G-5)

**Files:**
- Modify: `gateway/agent_inbox/model.py:99-101` (after `tag_of`: the group's and the summary's derivations)
- Create: `gateway/agent_inbox/notify/compose.py`, `gateway/agent_inbox/devfleet/hapackage.py`
- Modify: `gateway/pyproject.toml` (a `dev` optional-dependency group, as the record of the development dependencies: `pytest`, `jinja2`, `pyyaml`), `gateway/README.md:5-21` ("Set up and test": the set-up line and one sentence on the two development dependencies, C4.6)
- Modify: `gateway/tests/helpers.py` (`contract_blocks`, if the base lacks it; `poll`)
- Test: `gateway/tests/test_compose.py` (new), `gateway/tests/test_model.py`

**Interfaces:**
- Consumes: `vocab.NOTIFICATION`, `KIND_LABELS`, `REPLACEMENTS`, `line`, `positron_line`; `ids.new_token`; `model.tag_of`; `clock.local_hhmm`, `parse_ts`.
- Produces:
  - `model.group_of(session_id: str | None, key: bytes) -> str` (`health` for `None`), `model.summary_tag(key: bytes) -> str`, `model.summary_group(key: bytes) -> str` (C7.1).
  - `compose.Issue = Callable[[str, str, bool, bool], str]`: `(choice, kind, auth, destructive) -> nonce`.
  - `compose.compose_item(item: dict, *, level: str, key: bytes, tz: str, issue: Issue, later: Callable[[], str] = ids.new_token) -> dict`: C7.2's notify body for the item as stored, its ten keys in the example's order, each button its seven. `issue` is called once for each `answer`, `reply`, `read` and `done` button of the body that is returned, in the buttons' order, and never for a body that fell back to Later and Open. A label's tab reaches the body's options line, so such an item does not fit; only a label's line break, or a title past 24 characters, gives the key alone.
  - `compose.compose_replacement(item: dict, text: str, *, key: bytes) -> dict`: C7.2's replacement: the item's tag, group, url and title (empty for a Positron item), `level` `passive`, `buttons` `[]`, `text` as the body.
  - `compose.replacement_text(item: dict, code: str, tz: str, **args: object) -> str`: C11.5's line for `code` (`vocab.REPLACEMENTS`), and for `withdrawn` the item's `reason.text` with ` · {time}` from `reason.at`, the time left out for the reason codes `default_applied`, `done_for_now`, `cleared`, `not_applied` and a Positron item's `dropped`; a line that holds a tab or a line break or passes 1,500 characters is given in its Positron form (`vocab.positron_line` for the three codes that have one, else `Not sent`). The Positron form's values come from the item alone: `{hhmm}` is the default's UTC time as `lifecycle.close` printed it in the reason's own text, read where the code's template has it, `, ([0-9]{2}:[0-9]{2})Z` at the text's end for `default_applied` and `Default applied ([0-9]{2}:[0-9]{2})Z` at its start for `not_applied`, so that a time inside the default it quotes is never taken for it; `{key}` is `item["answer"]["choice"]`; `{time}` is the reason's `at`. Where one of them is not to be had, the line is `Not sent`.
  - `compose.compose_summary(key: bytes, *, n: int, host: str | None, level: str) -> dict` and `compose.compose_clear(tag: str) -> dict`.
  - `compose.encode(body: dict) -> bytes`: compact JSON, `separators=(",", ":")`, `ensure_ascii=False`, UTF-8.
  - `compose.fits(body: dict) -> bool` and `compose.buttons_served(body: dict) -> list[str]`: C1.2's `notified.buttons`, an answer by its key and every other button by its kind (`["1", "2", "3", "open"]`).
  - `compose.carries_nonce(buttons: list[str]) -> bool`: whether any is other than `later` and `open`.
  - `hapackage.problems(call: object) -> list[str]`: the names the package's `problems` template gives for `call`, `[]` for a body the script takes; `hapackage.Unavailable` (an `Exception`) when `jinja2`, PyYAML or `homeassistant/packages/agent_inbox.yaml` beside `gateway/` is missing.

- [ ] **Step 1: Make `contract_blocks` and `poll` available**

Add `helpers.poll` as "Conventions" gives it. If `tests/helpers.py` has no `contract_blocks` (the dashboard's Task 8 adds it), add it with that plan's signature and meaning: `contract_blocks(section: str) -> list[str]`, the fenced `json` blocks of the contracts' section `### <section> `, in order. Check: `json.loads(contract_blocks("1.7")[0])["tag"] == "2805c8d5d9dfcc11"` and `json.loads(contract_blocks("7.2")[0])["op"] == "notify"`. If either block does not parse, stop and tell the coordinator.

- [ ] **Step 2: Write the failing tests**

`tests/test_model.py`:

```python
def test_h1s_derivations_for_the_test_key():
    key = bytes(range(32))
    assert tag_of("qna:2b3b5c56de32", key) == "4eb450bb3e22b520"
    assert group_of("0a1b2c3d-1794000000", key) == "f10774211135067e" and group_of(None, key) == "health"
    assert (summary_tag(key), summary_group(key)) == ("52594a91128aeb51", "8db04248183744a8")
```

`tests/test_compose.py`, with `KEY = bytes(range(32))`, `TZ = "America/Los_Angeles"`, `D1 = lambda **over: {**json.loads(contract_blocks("1.7")[0]), **over}`, `counter()` an `Issue` that returns `f"{n:022d}"` for the n-th call and records its arguments, `body(item, **kw)` as `compose_item(item, level="active", key=KEY, tz=TZ, issue=counter(), later=lambda: "L" * 22, **kw)`, and `shown(b)` as `[(x["kind"], x["title"], x["auth"], x["destructive"]) for x in b["buttons"]]`:

```python
def test_c7_2s_example_is_composed_from_d1(monkeypatch):
    given = iter(["IQ1fYFGJ1gIYLRsnaQhxhg", "q2Lm0s8VbN4cX7zR1tY5wA", "Zp3kR8vT1yW6nB0dF4hJ2A"])
    monkeypatch.setattr(compose, "group_of", lambda session, key: "5d792aa5e3315692")   # H1: its group is given
    made = compose_item(D1(), level="active", key=KEY, tz=TZ, issue=lambda *button: next(given))
    assert made == json.loads(contract_blocks("7.2")[0]) and list(made) == list(json.loads(contract_blocks("7.2")[0]))
    assert len(made["body"]) == 157 and len(encode(made)) == 1003 and fits(made)
    assert buttons_served(made) == ["1", "2", "3", "open"] and carries_nonce(buttons_served(made))
    assert compose_clear("2805c8d5d9dfcc11") == json.loads(contract_blocks("7.2")[1])

def test_the_title():
    assert body(D1(kind="yesno", risk={"level": "risky", "rule": "permission-dialog", "context_word": None},
                   asker={**D1()["asker"], "title": "ingest-worker-2", "host": "andoria-08"}))["title"] == (
        "YES/NO ! · ingest-worker-2 · andoria-08")
    for title in (None, "t" * 90, "a\tb", "a\nb"):                       # no title, past 100, a tab, a line break
        assert body(D1(asker={**D1()["asker"], "title": title}))["title"] == "POLL · hera"
    assert len(body(D1(asker={**D1()["asker"], "title": "t" * 86}))["title"]) == 100   # exactly 100 is kept

def test_the_default_lines_four_forms():
    last = lambda **over: body(D1(**over))["body"].split("\n")[2]
    assert last() == "No deadline. The session waits."
    assert last(default={"text": "hold", "by_text": "17:00Z"}) == "Default by 17:00Z: hold"
    assert last(default={"text": "hold", "by_text": None}, deadline="2026-11-08T01:00:00.000Z") == "Default by 17:00: hold"
    assert last(default={"text": "hold", "by_text": None}) == "Default: hold"
    assert last(deadline="2026-11-08T01:00:00.000Z") == "Deadline 17:00"

def test_a_command_is_the_fourth_part_whole_with_its_warning():
    made = body(D1(kind="yesno", command={"text": "git push --force origin main", "warning": "This rewrites history",
                                           "clipped": False},
                   risk={"level": "risky", "rule": "permission-dialog", "context_word": None},
                   options=[option("1", "Yes"), option("2", "No")]))
    assert made["body"].split("\n")[-2:] == ["git push --force origin main", "This rewrites history"]

@pytest.mark.parametrize("label, recommended, title", [
    ("File (2) only", True, "1 File (2) only ★"), ("x" * 20, False, "1 " + "x" * 20), ("x" * 21, False, "1"),
    ("x" * 21, True, "1 ★"), ("a\nb", True, "1 ★")])
def test_an_answer_buttons_title(label, recommended, title):
    made = body(D1(options=[option("1", label, recommended=recommended), option("2", "No")]))
    assert next(x["title"] for x in made["buttons"] if x["kind"] == "answer" and x["id"].split(":")[2] == "1") == title

def test_a_label_with_a_tab_makes_the_item_unfit():
    made = body(D1(options=[option("1", "a\tb"), option("2", "No")]))    # the options line carries the tab into the body
    assert shown(made) == [LATER, OPEN] and made["body"] == "Open it in the app to read it whole."

def test_a_title_that_would_pass_24_characters_gives_the_key_alone():
    # "12 " + 20 characters + " ★" is 25: the key alone; "9 " + 20 characters + " ★" is 24: kept (C7.2)
    made = body(D1(options=[option(str(n), "y" * 20, recommended=n == 12) for n in (10, 11, 12)]))
    assert made["buttons"][0]["title"] == "12 ★"
    nine = body(D1(options=[option("9", "y" * 20, recommended=True), option("8", "No")]))
    assert nine["buttons"][0]["title"] == "9 " + "y" * 20 + " ★" and len(nine["buttons"][0]["title"]) == 24

RISKY = {"level": "risky", "rule": "permission-dialog", "context_word": None}
OPEN = ("open", "Open", False, False)
LATER = ("later", "Later", False, False)

def ask(n, recommended=None, **over):
    return D1(options=[option(str(i), f"o{i}", recommended=i == recommended) for i in range(1, n + 1)], **over)

ROWS = [
    (ask(3, 2), [("answer", "2 o2 ★", False, False), ("answer", "1 o1", False, False), ("answer", "3 o3", False, False), OPEN]),
    (ask(2, 1), [("answer", "1 o1 ★", False, False), ("answer", "2 o2", False, False), OPEN]),
    (ask(5, 4), [("answer", "4 o4 ★", False, False), ("answer", "1 o1", False, False), ("answer", "2 o2", False, False), OPEN]),
    (ask(3), [LATER, ("answer", "1 o1", False, False), ("answer", "2 o2", False, False), ("answer", "3 o3", False, False)]),
    (ask(2), [LATER, ("answer", "1 o1", False, False), ("answer", "2 o2", False, False), OPEN]),
    (ask(4), [LATER, OPEN]),
    (ask(2, 1, kind="yesno", risk=RISKY), [LATER, ("answer", "2 o2", True, True), ("answer", "1 o1 ★", True, True), OPEN]),
    (ask(3, risk={**RISKY, "level": "protected"}), [LATER, ("answer", "1 o1", True, True), ("answer", "2 o2", True, True),
                                                    ("answer", "3 o3", True, True)]),
    (ask(4, 1, risk=RISKY), [LATER, OPEN]),
    (ask(2, marks={**D1()["marks"], "needs_pane": "Answer in the pane"}), [LATER, OPEN]),
    (D1(options=[option("1", "o1", enabled=False), option("2", "o2", enabled=False)]), [LATER, OPEN]),
    (D1(kind="chat", options=[]), [LATER, ("reply", "Reply", True, False), ("done", "Done for now", False, False), OPEN]),
    (D1(kind="notice", options=[]), [("read", "Mark read", False, False), OPEN])]

@pytest.mark.parametrize("item, buttons", ROWS)
def test_the_ten_rows_of_buttons(item, buttons):
    assert shown(body(item)) == buttons

def test_disabled_options_are_in_the_body_and_never_buttons_and_the_thresholds_count_the_enabled():
    options = [option("1", "o1"), option("2", "o2", enabled=False), option("3", "o3"), option("4", "o4")]
    made = body(D1(options=options))
    assert "1 o1 · 2 o2 · 3 o3 · 4 o4" in made["body"]
    assert shown(made) == [LATER, ("answer", "1 o1", False, False), ("answer", "3 o3", False, False),
                           ("answer", "4 o4", False, False)]                      # three enabled: the row of up to 3
    assert shown(body(D1(options=[option("1", "o1", recommended=True, enabled=False), option("2", "o2")])))[0] == LATER

def test_every_button_id_carries_the_items_tag_its_choice_and_a_nonce_of_its_own():
    issue = counter()
    made = compose_item(D1(), level="passive", key=KEY, tz=TZ, issue=issue, later=lambda: "L" * 22)
    ids_ = [x["id"] for x in made["buttons"] if x["kind"] == "answer"]
    assert ids_ == [f"AINBOX:2805c8d5d9dfcc11:{n}:{n:022d}" for n in (1, 2, 3)]
    assert issue.calls == [("1", "answer", False, False), ("2", "answer", False, False), ("3", "answer", False, False)]
    assert made["buttons"][-1] == {"kind": "open", "id": None, "title": "Open", "auth": False, "destructive": False,
                                   "placeholder": None, "uri": "agentinbox://item/2805c8d5d9dfcc11"}
    assert made["level"] == "passive" and made["action_data"] == {"tag": "2805c8d5d9dfcc11"}
    later = body(ask(4))["buttons"][0]
    assert later == {"kind": "later", "id": "AINBOX:2805c8d5d9dfcc11:later:" + "L" * 22, "title": "Later", "auth": False,
                     "destructive": False, "placeholder": None, "uri": None}

@pytest.mark.parametrize("over", [
    {"ask": "x" * 1500},                                                          # the body passes 1,500 characters
    {"command": {"text": "printf 'a\tb'", "warning": None, "clipped": False}},     # a tab, which the script refuses
    {"ask": "é" * 1380},                                    # a body of 1,490 characters, a webhook body of 3,716 bytes
    {"command": {"text": "c" * 4096, "warning": None, "clipped": False}}])
def test_an_item_that_does_not_fit_keeps_its_title_and_takes_later_and_open(over):
    issue = counter()
    made = compose_item(D1(**over), level="active", key=KEY, tz=TZ, issue=issue, later=lambda: "L" * 22)
    assert made["title"] == "POLL · ares-pipeline · hera" and made["body"] == "Open it in the app to read it whole."
    assert shown(made) == [LATER, OPEN] and issue.calls == [] and fits(made)

def test_the_fit_rule_is_the_one_measure():
    exact = D1(ask="x" * (1500 - (157 - len(D1()["ask"]))))                        # a body of exactly 1,500
    assert len(body(exact)["body"]) == 1500 and shown(body(exact))[-1] == OPEN and len(shown(body(exact))) == 4
    wide = D1(ask="é" * 1380)                                                      # within the characters, past the bytes
    assert len(wide["ask"]) + 110 == 1490 and shown(body(wide)) == [LATER, OPEN]
    assert len(shown(body(D1(ask="e" * 1380)))) == 4                               # the same characters in 1 byte each fit

def test_a_positron_item_says_only_positron_item():
    issue = counter()
    made = compose_item(D1(positron=True), level="active", key=KEY, tz=TZ, issue=issue, later=lambda: "L" * 22)
    assert (made["title"], made["body"], shown(made), issue.calls) == ("", "Positron item", [LATER, OPEN], [])
    assert "ares-pipeline" not in encode(made).decode() and "migration" not in encode(made).decode()

def test_a_replacement_keeps_the_tag_and_drops_the_buttons():
    closed = D1(state="resolved_elsewhere", stream=None,
                reason={"code": "answered_in_pane", "text": "Answered in the pane: 2", "at": "2026-11-07T22:21:00.000Z"})
    text = replacement_text(closed, "withdrawn", TZ)
    assert text == "Answered in the pane: 2 · 14:21"
    made = compose_replacement(closed, text, key=KEY)
    assert (made["level"], made["buttons"], made["body"], made["title"], made["tag"]) == (
        "passive", [], text, "POLL · ares-pipeline · hera", "2805c8d5d9dfcc11")
    assert list(made) == list(json.loads(contract_blocks("7.2")[0]))
    done = D1(kind="chat", reason={"code": "done_for_now", "text": "Done for now 14:21", "at": "2026-11-07T22:21:00.000Z"})
    assert replacement_text(done, "withdrawn", TZ) == "Done for now 14:21"          # it carries its own time
    quoted = D1(reason={"code": "default_applied", "text": "Default applied: a\tb, 17:00Z", "at": "2026-11-08T01:00:00.000Z"})
    assert replacement_text(quoted, "withdrawn", TZ) == "Default applied 17:00Z"   # the Positron form quotes nothing
    timed = D1(reason={"code": "default_applied", "text": "Default applied: at 09:30Z\tor so, 17:00Z",
                       "at": "2026-11-08T01:00:00.000Z"})
    assert replacement_text(timed, "withdrawn", TZ) == "Default applied 17:00Z"    # the time at the text's end, not the default's
    untimed = D1(reason={"code": "default_applied", "text": "Default applied: a\tb", "at": "2026-11-08T01:00:00.000Z"})
    assert replacement_text(untimed, "withdrawn", TZ) == "Not sent"                # no time to be had: nothing is guessed
    assert compose_replacement(D1(positron=True), "Marked read · 14:21", key=KEY)["title"] == ""
    assert replacement_text(D1(), "answered_in_pane", TZ, key="2") == "Not sent: already answered in the pane (2)"
    assert replacement_text(D1(), "paused", TZ) == "Not sent: answers paused on hera"

def test_the_summary():
    made = compose_summary(KEY, n=12, host="andoria-08", level="active")
    assert made == {"v": 1, "op": "notify", "title": "Agent inbox", "body": "12 blocking items from andoria-08",
                    "level": "active", "tag": "52594a91128aeb51", "group": "8db04248183744a8", "url": "agentinbox://stream",
                    "action_data": {"tag": "52594a91128aeb51"},
                    "buttons": [{"kind": "open", "id": None, "title": "Open", "auth": False, "destructive": False,
                                 "placeholder": None, "uri": "agentinbox://stream"}]}
    assert compose_summary(KEY, n=1, host="hera", level="passive")["body"] == "1 blocking item from hera"
    assert compose_summary(KEY, n=2, host=None, level="passive")["body"] == "2 blocking items"
    assert compose_summary(KEY, n=1, host=None, level="passive")["body"] == "1 blocking item"

def test_every_composed_body_passes_the_packages_own_template():
    bodies = [body(item) for item, _ in ROWS]
    bodies += [body(D1(positron=True)), body(D1(ask="x" * 1500)), compose_summary(KEY, n=3, host=None, level="active"),
               compose_clear("2805c8d5d9dfcc11"), compose_replacement(D1(), "Not sent", key=KEY),
               body(D1(asker={**D1()["asker"], "title": "t" * 120})),
               body(D1(options=[option("1", "a\nb"), option("2", "x" * 40)]))]
    for made in bodies:
        assert hapackage.problems(json.loads(encode(made))) == [], made["title"]
    assert hapackage.problems({**bodies[0], "extra": 1}) == ["keys"]
    assert "title" in hapackage.problems({**bodies[0], "title": "a\tb"})
```

- [ ] **Step 3: Run them and see them fail**

Run: `.venv/bin/python -m pip install -q jinja2 pyyaml`, then `.venv/bin/python -m pytest -W error tests/test_compose.py tests/test_model.py -q`
Expected: FAIL (`ModuleNotFoundError: No module named 'agent_inbox.notify.compose'`).

- [ ] **Step 4: Implement**

`pyproject.toml` gains `[project.optional-dependencies] dev = ["pytest", "jinja2", "pyyaml"]` as the record of the development dependencies; nothing installs the package, which has no build system and a flat layout that setuptools would refuse, and pytest's `pythonpath` goes on finding `agent_inbox`. The README's set-up line becomes `.venv/bin/pip install aiohttp cryptography pytest jinja2 pyyaml`, with one sentence: jinja2 and PyYAML are for `dev-fleet ha` and the tests that render the Home Assistant package, and production imports neither. `compose` imports `group_of`, `summary_tag` and `summary_group` from `model` by name, so that a test may give the group (`monkeypatch.setattr(compose, "group_of", ...)`). `hapackage.problems` loads `homeassistant/packages/agent_inbox.yaml` with a loader that takes `!secret` as a string, reads the script's `variables`, renders its `problems` template with those pattern variables and `call`, with the filters `regex_match` (`re.match(find, str(value)) is not None`), `to_json` and `from_json` as `homeassistant/tests/test_ha_package.py:222-226` gives them, and reads the result with `ast.literal_eval`; both imports are inside the function.

`compose_item` works in two passes so that no nonce is issued for a body that is not sent: it builds the title, the body and the row's buttons without ids, measures `encode` of the body with each nonce standing as 22 characters, and only for the buttons it keeps calls `issue`. The first row of C7.2's table that fits the item decides; "options" are the enabled ones; a recommended option counts only while enabled. A `yesno`'s risky row is Later, its second enabled option, its first, Open. The options line lists every option, enabled or not.

- [ ] **Step 5: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_compose.py tests/test_model.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

Subject: `gateway: the notification's composer, checked against C7.2's vector and the package's own template`. Paths: `gateway/agent_inbox/model.py gateway/agent_inbox/notify/compose.py gateway/agent_inbox/devfleet/hapackage.py gateway/pyproject.toml gateway/README.md gateway/tests/helpers.py gateway/tests/test_compose.py gateway/tests/test_model.py`.

---

### Task 5: The webhook call: pinned, verified, or plain to the LAN (C7.6's transport)

**Files:**
- Create: `gateway/agent_inbox/notify/webhook.py`
- Test: `gateway/tests/test_webhook.py` (new)

**Interfaces:**
- Consumes: `config.Webhook`, `config.HaConfig`; `agent_inbox.tlsid` (a test's own CA and leaf for 127.0.0.1).
- Produces:
  - `webhook.POST_TIMEOUT_S = 10.0`.
  - `class NotAccepted(Exception)` with `cause: str`, one of `timeout`, `connect`, `tls`, `pin`, `status`, `reply`; its text is the cause alone.
  - `webhook.spki_sha256(cert_der: bytes) -> str`: the SHA-256, lowercase hex, of the certificate's DER SubjectPublicKeyInfo.
  - `async webhook.post(hook: Webhook, ha: HaConfig, body: bytes, *, cafile: str | None = None) -> None`: one attempt; returns for any 2xx, else raises `NotAccepted`. `cafile` is for tests of the verified transport; production passes none and takes `ssl.create_default_context()`.

- [ ] **Step 1: Write the failing tests**

`tests/test_webhook.py` runs a local server with `asyncio.start_server` on 127.0.0.1 port 0 that records every byte it reads and answers what the test says; `tls(tmp_path)` makes a CA and a leaf for 127.0.0.1 with `tlsid` and gives the server's `SSLContext`, the CA's path and the leaf's DER. `HA = HaConfig("127.0.0.1", "0" * 64, "u", "", "7c1e2b9a40d3", None, False)`, `hook(port, scheme)` a `Webhook(scheme, "127.0.0.1", port, "/api/webhook/" + "w" * 32)`.

```python
def test_plain_http_posts_compact_json_once_and_takes_any_2xx(tmp_path):
    async def go():
        async with serving(reply=b"HTTP/1.1 204 No Content\r\n\r\n") as server:
            await post(hook(server.port, "http"), replace(HA, webhook_http=True), b'{"v":1}')
            head, _, sent = server.received[0].partition(b"\r\n\r\n")
            assert head.split(b"\r\n")[0] == b"POST /api/webhook/" + b"w" * 32 + b" HTTP/1.1"
            assert b"content-type: application/json" in head.lower() and b"content-length: 7" in head.lower()
            assert sent == b'{"v":1}' and len(server.received) == 1
    run(go())

@pytest.mark.parametrize("reply, cause", [(b"HTTP/1.1 500 Oops\r\n\r\n", "status"), (b"HTTP/1.1 404 Not Found\r\n\r\n", "status"),
                                          (b"HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:1/\r\n\r\n", "status"),
                                          (b"garbage\r\n\r\n", "reply")])
def test_anything_but_a_2xx_is_not_accepted_and_no_redirect_is_followed(reply, cause):
    async def go():
        async with serving(reply=reply) as server:
            with pytest.raises(NotAccepted) as refused:
                await post(hook(server.port, "http"), replace(HA, webhook_http=True), b"{}")
            assert refused.value.cause == cause and len(server.received) == 1
    run(go())

def test_a_pinned_call_checks_the_spki_and_nothing_else(tmp_path):
    async def go():
        ctx, ca, der = tls(tmp_path)
        async with serving(reply=b"HTTP/1.1 200 OK\r\n\r\n", ssl=ctx) as server:
            await post(hook(server.port, "https"), replace(HA, webhook_pin=spki_sha256(der)), b"{}")   # no CA given
            assert len(server.received) == 1
    run(go())

def test_a_pin_that_differs_sends_nothing_of_the_request(tmp_path):
    async def go():
        ctx, ca, der = tls(tmp_path)
        async with serving(reply=b"HTTP/1.1 200 OK\r\n\r\n", ssl=ctx) as server:
            with pytest.raises(NotAccepted) as refused:
                await post(hook(server.port, "https"), replace(HA, webhook_pin="ab" * 32), b'{"secret":"body"}')
            assert refused.value.cause == "pin" and b"".join(server.received) == b""     # the id never left
            assert "w" * 16 not in str(refused.value)
            other = hashlib.sha256(der).hexdigest()                                       # a pin of the whole certificate
            with pytest.raises(NotAccepted):
                await post(hook(server.port, "https"), replace(HA, webhook_pin=other), b"{}")
    run(go())

def test_an_unpinned_https_call_verifies_the_certificate(tmp_path):
    async def go():
        ctx, ca, der = tls(tmp_path)
        async with serving(reply=b"HTTP/1.1 200 OK\r\n\r\n", ssl=ctx) as server:
            await post(hook(server.port, "https"), HA, b"{}", cafile=ca)
            with pytest.raises(NotAccepted) as refused:                                   # Python's own authorities
                await post(hook(server.port, "https"), HA, b"{}")
            assert refused.value.cause == "tls" and len(server.received) == 1
    run(go())

def test_a_server_that_never_answers_ends_at_the_cap_and_a_closed_port_at_once(monkeypatch):
    async def go():
        monkeypatch.setattr(webhook, "POST_TIMEOUT_S", 0.05)
        async with serving(reply=None) as server:                                         # reads, never replies
            with pytest.raises(NotAccepted) as late:
                await post(hook(server.port, "http"), replace(HA, webhook_http=True), b"{}")
            assert late.value.cause == "timeout"
            port = server.port
        monkeypatch.setattr(webhook, "POST_TIMEOUT_S", 10.0)       # the refused connect is not raced against 50 ms
        with pytest.raises(NotAccepted) as closed:
            await post(hook(port, "http"), replace(HA, webhook_http=True), b"{}")
        assert closed.value.cause == "connect"
    run(go())
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_webhook.py -q`
Expected: FAIL (`ModuleNotFoundError: No module named 'agent_inbox.notify.webhook'`).

- [ ] **Step 3: Implement `post`**

One code path for the three transports, with no HTTP client library, so that the pin is checked between the handshake and the request and no redirect can be followed: `asyncio.open_connection(host, port, ssl=...)` under `asyncio.timeout(POST_TIMEOUT_S)` for the whole attempt; with a pin, an `SSLContext` with `check_hostname` off and `CERT_NONE`, then the peer's certificate from `writer.get_extra_info("ssl_object").getpeercert(binary_form=True)`, `spki_sha256` of it compared with `hmac.compare_digest`, and the connection closed with `NotAccepted("pin")` before a byte is written when it differs; without one, `ssl.create_default_context(cafile=cafile)` with the host as `server_hostname`; over `http`, no context. TLS 1.2 is the floor either way. Then one `POST <path> HTTP/1.1` with `Host`, `Content-Type: application/json`, `Content-Length` and `Connection: close`, and the status read from the first line of the reply. `spki_sha256` uses `cryptography.x509.load_der_x509_certificate(...).public_key().public_bytes(DER, SubjectPublicKeyInfo)`. The writer is closed on every path. The module logs nothing.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_webhook.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: the webhook call, pinned by SPKI before the request is written`. Paths: `gateway/agent_inbox/notify/webhook.py gateway/tests/test_webhook.py`.

---

### Task 6: The sender: a queue the store keeps, retries, the day's count, `ha-down` and `ha-unsent` (G-6)

**Files:**
- Create: `gateway/agent_inbox/notify/sender.py`
- Test: `gateway/tests/test_sender.py` (new)

**Interfaces:**
- Consumes: Task 2's `ha_queue`, `notification`, `set_notified`; Task 4's `compose.encode`, `buttons_served`; Task 5's `webhook.NotAccepted`; `health.Notices` (`open`, `clear`, `once`); `audit.append_audit`, `audit_body`; `store.meta_get`, `meta_set`.
- Produces:
  - `RETRY_S = (5.0, 10.0, 20.0, 40.0)`, `RETRY_THEN_S = 60.0`, `DOWN_AFTER_S = 120.0`, `REPORT_DOWN_S = 600.0`, `LIMIT = 500`, `SUMMARIES_FROM = 300`, `HEALTH_ONLY_FROM = 450`.
  - `@dataclass(frozen=True) class Composed`: `body: dict`, `nonce_hashes: tuple[str, ...] = ()`, `item_id: str | None = None`, `display_digest: str | None = None`.
  - `Compose = Callable[[sqlite3.Row, float], Composed | None]`: a queue row and the time to the body to post now; `None` for a row no longer wanted.
  - `class Sender`: `__init__(self, ctx: Context, compose: Compose, post: Callable[[bytes], Awaitable[None]], *, on_outage: Callable[[float], None] = lambda now: None)`; `post` and `on_outage` are plain attributes a caller may replace.
    - `enqueue(self, tag: str, what: str, now: float, *, level: str | None = None, line: dict | None = None) -> None`, in the caller's transaction. An `item` row takes the place of a queued `item` row of its tag; a `replacement` row removes a queued `item` row of its tag; at most one `summary` row and one `clear` row a tag stand, a second leaving the first.
    - `queued(self, what: str | None = None) -> list[sqlite3.Row]`, oldest first.
    - `drop(self, *, tag: str | None = None, what: str | None = None) -> list[sqlite3.Row]`: the rows removed, in the caller's transaction, each audited `ha-notify` with the result `dropped` and `nonces` `[]`. It is the module's `sender.drop_queue(db, now: float, *, tag: str | None = None, what: str | None = None) -> list[sqlite3.Row]` at the context's clock, which Task 12's revocation calls with no `Sender` at hand.
    - `async pump(self, now: float) -> int`: posts what is due, one at a time in the order wanted; the number accepted.
    - `at_start(self, now: float) -> int`: C7.9's `ha-unsent`; the number of rows other than clears found.
    - `sent_today(self, now: float) -> int`, `mode(self, now: float) -> str` (`normal`, `summaries`, `health_only`).
    - `outage(self) -> bool`: Home Assistant's outage as C7.8 reads it: from its opening, by 120 s of unaccepted posts or by a start that found rows unsent, until a post is accepted. `outage_ended_at(self) -> float | None`: when the last one ended.
    - `note_failed_report(self, now: float) -> None`; `down_since(self, now: float) -> float | None`: the failure or the report that opened `ha-down`, `None` while it is not open; `check_down(self, now: float) -> None`: opens the `ha-down` notice with that time, keeps it, and clears it when neither of C7.9's conditions holds.
  - Audit records: `ha-notify` with `tag`, `what`, `level` (null for a clear), `nonces` (the hashes) and `result` (`sent` or `dropped`), `device_id` null. One for each body accepted or dropped, none for an attempt that failed.

- [ ] **Step 1: Write the failing tests**

`tests/test_sender.py`, with `ctx = make_ctx(tmp_path)`, an item `item = poll(ctx)`, `made = []`, `compose = lambda row, now: (made.append(row["what"]), Composed({"v": 1, "op": "clear" if row["what"] == "clear" else "notify", "tag": row["tag"], "level": row["level"] or "passive", "buttons": []}, ("h" * 64,), item["id"], item["display_digest"]))[1]`, `posts = []` and `accept`/`refuse` two `post` coroutines (the first appends the decoded body, the second raises `NotAccepted("connect")`), and `at(dt)` setting `ctx.clock.t = CTX_NOW + dt` and running `sender.pump(ctx.clock.now())`:

```python
def test_a_refused_post_is_composed_again_after_5_10_20_40_then_every_60_s(tmp_path):
    sender = Sender(ctx, compose, refuse)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="active")
    tried = []
    for dt in range(0, 260):
        before = len(made)
        at(dt)
        if len(made) > before:
            tried.append(dt)
    assert tried == [0, 5, 15, 35, 75, 135, 195, 255]                      # 5, 10, 20, 40, then every 60 s
    row = sender.queued()[0]
    assert (row["attempts"], row["first_failed_at"]) == (8, CTX_NOW) and sender.sent_today(ctx.clock.now()) == 0
    assert notification(ctx.db, item["tag"]) is None                       # nothing accepted, nothing recorded

def test_an_accepted_body_writes_the_row_the_items_notified_the_count_and_one_audit_record(tmp_path):
    sender = Sender(ctx, compose, accept)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="active")
    assert at(0) == 1 and sender.queued() == [] and len(posts) == 1
    row = notification(ctx.db, item["tag"])
    assert (row["level"], row["count"], row["result"], row["first_at"], row["last_at"], row["display_digest"]) == (
        "active", 1, "sent", CTX_NOW, CTX_NOW, item["display_digest"])
    assert get_item(ctx.db, item["id"])["notified"]["result"] == "sent"
    assert sender.sent_today(CTX_NOW) == 1
    record = json.loads(ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-notify'").fetchone()["body"])
    assert {name: record[name] for name in ("tag", "what", "level", "nonces", "result")} == {
        "tag": item["tag"], "what": "item", "level": "active", "nonces": ["h" * 64], "result": "sent"}
    with txn(ctx.db):
        sender.enqueue(item["tag"], "replacement", CTX_NOW + 1, line={"code": "not_sent", "args": {}})
        sender.enqueue(item["tag"], "clear", CTX_NOW + 1)
    assert at(1) == 2 and [p["op"] for p in posts] == ["notify", "notify", "clear"]     # in the order wanted
    row = notification(ctx.db, item["tag"])
    assert (row["result"], row["count"], row["cleared_at"], row["level"], row["buttons"]) == ("cleared", 2, CTX_NOW + 1,
                                                                                            "passive", "[]")
    assert sender.sent_today(CTX_NOW + 1) == 2                             # the replacement counts, the clear does not

def test_a_row_no_longer_wanted_is_dropped_unposted_and_audited(tmp_path):
    sender = Sender(ctx, lambda row, now: None, accept)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="active")
    assert at(0) == 0 and posts == [] and sender.queued() == []
    sender.compose = compose
    with txn(ctx.db):                                                      # nothing was ever accepted under the tag
        sender.enqueue(item["tag"], "replacement", CTX_NOW, line={"code": "not_sent", "args": {}})
        sender.enqueue(item["tag"], "clear", CTX_NOW)
    assert at(1) == 0 and posts == [] and sender.queued() == []
    results = [json.loads(r["body"])["result"] for r in ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-notify'")]
    assert results == ["dropped", "dropped", "dropped"]

def test_enqueue_keeps_one_body_a_tag_and_no_nonce_or_text_in_the_queue(tmp_path):
    sender = Sender(ctx, compose, accept)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="active")
        sender.enqueue(item["tag"], "item", CTX_NOW + 1, level="passive")            # a newer body takes its place
        sender.enqueue("52594a91128aeb51", "summary", CTX_NOW + 1)
        sender.enqueue("52594a91128aeb51", "summary", CTX_NOW + 2)
    assert [(r["what"], r["level"]) for r in sender.queued()] == [("item", "passive"), ("summary", None)]
    with txn(ctx.db):
        sender.enqueue(item["tag"], "replacement", CTX_NOW + 3, line={"code": "withdrawn", "args": {}})
    assert [r["what"] for r in sender.queued()] == ["summary", "replacement"]
    dump = "\n".join(ctx.db.iterdump())
    assert "AINBOX:" not in dump and item["ask"] not in dump.split("CREATE TABLE ha_queue")[1].split("CREATE")[0]
    assert [r["name"] for r in ctx.db.execute("PRAGMA table_info(ha_queue)")] == [
        "id", "tag", "what", "level", "line", "wanted_at", "attempts", "next_at", "first_failed_at"]

def test_ha_down_opens_at_120_s_of_unaccepted_posts_and_clears_on_the_first_accepted_post(tmp_path):
    told = []
    sender = Sender(ctx, compose, refuse, on_outage=told.append)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="time-sensitive")
    for dt in (0, 5, 15, 35, 75, 119):
        at(dt); sender.check_down(ctx.clock.now())
    assert not sender.outage() and sender.down_since(ctx.clock.now()) is None and told == []
    at(120); sender.check_down(ctx.clock.now())
    assert sender.outage() and sender.down_since(ctx.clock.now()) == CTX_NOW and told == [CTX_NOW + 120]
    notice = get_item(ctx.db, "pipe:ha-down:1")
    assert notice["ask"] == "Notifications down: Home Assistant unreachable since 14:20" and notice["stream"] is not None
    at(135); sender.check_down(ctx.clock.now())
    assert told == [CTX_NOW + 120]                                          # once an episode
    sender.post = accept
    at(195); sender.check_down(ctx.clock.now())
    assert not sender.outage() and sender.outage_ended_at() == CTX_NOW + 195 and sender.down_since(ctx.clock.now()) is None
    cleared = get_item(ctx.db, "pipe:ha-down:1")
    assert (cleared["state"], cleared["reason"]["text"]) == ("cleared", "Running again 14:23")

def test_a_failed_notify_report_holds_ha_down_for_600_s(tmp_path):
    sender = Sender(ctx, compose, accept)
    sender.note_failed_report(CTX_NOW)
    sender.check_down(CTX_NOW + 1)
    assert sender.down_since(CTX_NOW + 1) == CTX_NOW and not sender.outage()   # a report is no outage of C7.8's
    sender.check_down(CTX_NOW + 599)
    assert get_item(ctx.db, "pipe:ha-down:1")["state"] == "open"
    sender.check_down(CTX_NOW + 600)
    assert sender.down_since(CTX_NOW + 600) is None and get_item(ctx.db, "pipe:ha-down:1")["state"] == "cleared"

def test_a_restart_with_unsent_rows_raises_ha_unsent_once_and_keeps_the_days_count(tmp_path):
    first = Sender(ctx, compose, accept)
    with txn(ctx.db):
        first.enqueue(item["tag"], "item", CTX_NOW, level="active")
    run(first.pump(CTX_NOW))                                                 # one accepted before the stop
    with txn(ctx.db):
        first.enqueue(item["tag"], "item", CTX_NOW + 1, level="passive")
        first.enqueue("0" * 16, "clear", CTX_NOW + 1)
    told = []
    again = Sender(ctx, compose, accept, on_outage=told.append)             # the gateway starts again
    assert again.at_start(CTX_NOW + 50) == 1 and again.outage() and told == [CTX_NOW + 50]
    assert get_item(ctx.db, "pipe:ha-unsent:1")["ask"] == "Gateway restarted with 1 unsent notifications"
    assert again.sent_today(CTX_NOW + 50) == 1
    assert Sender(ctx, compose, accept).at_start(CTX_NOW + 60) == 1 and get_item(ctx.db, "pipe:ha-unsent:2") is not None
    with txn(ctx.db):
        again.drop()
    assert Sender(ctx, compose, accept).at_start(CTX_NOW + 70) == 0 and get_item(ctx.db, "pipe:ha-unsent:3") is None

@pytest.mark.parametrize("n, mode", [(0, "normal"), (299, "normal"), (300, "summaries"), (449, "summaries"),
                                     (450, "health_only"), (500, "health_only")])
def test_the_mode_follows_the_days_count_which_begins_again_at_midnight_utc(tmp_path, n, mode):
    sender = Sender(ctx, compose, accept)
    with txn(ctx.db):
        meta_set(ctx.db, "ha_day", json.dumps({"day": "2026-11-07", "n": n}))
    assert (sender.sent_today(CTX_NOW), sender.mode(CTX_NOW)) == (n, mode)
    assert (sender.sent_today(CTX_NOW + 5990), sender.mode(CTX_NOW + 5990)) == (0, "normal")   # 2026-11-08T00:00:00Z
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_sender.py -q`
Expected: FAIL (`ModuleNotFoundError: No module named 'agent_inbox.notify.sender'`).

- [ ] **Step 3: Implement `Sender`**

`pump` takes the queue's oldest row; while its `next_at` is at most `now`: a `replacement` or a `clear` for a tag whose `notifications` row is missing or has `count` 0 is dropped; else `compose(row, now)`, and `None` drops the row; else `await self.post(encode(body))`. Accepted, in one transaction: the row deleted, the `notifications` row and the item's `notified` written by `set_notified` (an `item`: `level`, `buttons_served`, `first_at` kept or `now`, `last_at`, `count` + 1, `result` `sent`, `cleared_at` null, `display_digest`; a `replacement`: `level` `passive`, `buttons` `[]`, `last_at`, `count` + 1, `result` `replaced`; a `summary`: as an item's, under the summary's tag with no item; a `clear`: `result` `cleared`, `cleared_at`), the day's count grown unless it is a clear, the `ha-notify` record, and an outage ended at `now`; then the bus is told and the next row tried. Refused (`NotAccepted`), the row keeps its place with `attempts` + 1, `first_failed_at` kept or `now`, and `next_at` `now` plus the next of `RETRY_S`, then `RETRY_THEN_S`; the round ends, since posts go in order. The outage opens, once, when the head's `now - first_failed_at` reaches `DOWN_AFTER_S`, which `pump` looks at in every call, an attempt due or not: its time kept in `meta`, `on_outage(now)` called. `at_start` gives every row `next_at` `now`, and with a row other than a clear raises `Notices.once("ha-unsent", now, n=n)`, opens the outage and calls `on_outage(now)`. The day is kept in `meta.ha_day` as `{"day": "<UTC date>", "n": <int>}`. A log line names the tag, `what` and the cause (`NotAccepted.cause`) and nothing else.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_sender.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: the notifier's sender: a persisted queue, retries, the day's count, ha-down and ha-unsent`. Paths: `gateway/agent_inbox/notify/sender.py gateway/tests/test_sender.py`.

---

### Task 7: The notifier's loop and the policy's first part: which items, the debounce, presence, turning on, and health (G-7)

**Files:**
- Create: `gateway/agent_inbox/notify/policy.py`, `gateway/agent_inbox/notify/notifier.py`
- Modify: `gateway/agent_inbox/context.py:56-63` (a field `notifier`), `gateway/agent_inbox/server.py:160-190` (`build_context`), `:204-229` (`startup`), `:546-568` (`_loops`), `gateway/agent_inbox/health.py:75` and `:548` (the `notifier` of the snapshot)
- Modify: `gateway/tests/helpers.py` (`ha_ctx`, `ha_step`, `ha_due`, `ha_burst`)
- Test: `gateway/tests/test_policy.py` (new), `gateway/tests/test_health.py`, `gateway/tests/test_server.py`

**Interfaces:**
- Consumes: Tasks 2 to 6; `readers.catalog.present(session, now)`, `Catalog.session`, `Catalog.hosts`; `Context.presence`; `pairing.roster`; `health.NOTIFIER_OFF`.
- Produces:
  - `Context.notifier: Notifier | None = None`.
  - `policy.DEBOUNCE_S = 20.0`, `policy.PRESENCE_S = 60.0`.
  - `policy.level_of(item: dict) -> str | None`: C7.8's table: `time-sensitive` for `time_sensitive.value` true; else `blocking` for `blocking.value` true on a `poll`, a `yesno` or a `chat`; else `None`. `None` too for an item out of the stream and for `pipe:ha-down:<n>`.
  - `policy.present(ctx: Context, item: dict, now: float) -> bool`: a viewer of the item's session active within 60 s (`readers.catalog.present`), or any device of `ctx.presence` in the foreground whose `touched_at` is under 60 s old.
  - `class Notifier`: `STEP_S = 1.0`; `__init__(self, ctx: Context, hook: Webhook, post: Callable[[bytes], Awaitable[None]] | None = None)`, `post` being, for want of one, `lambda body: webhook.post(hook, ctx.cfg.ha, body)`; `hook: Webhook`; `sender: Sender`; `on(self) -> bool` (C7.7: `cfg.ha` set and the device `cfg.ha.iphone` `active` with platform `ios`, in development `ios` or `simulator`); `async step(self, now: float | None = None) -> None`; `async run(self, stop: asyncio.Event) -> None` (a step every `STEP_S` and at each word on the bus; a step that fails is logged `notifier.step_failed` by its error's class and the next one runs); `at_start(self, now: float) -> None` (the sender's); `health(self, now: float) -> dict` (C10.1's `notifier`).
  - `meta.ha_on_since`: the moment the notifier last turned on, absent while it is off.
  - `helpers.ha_ctx`, `ha_step`, `ha_due` and `ha_burst`, as "Conventions" gives them.
  - In this task an item that falls due is queued as its own notification, `time-sensitive` or `active`; Tasks 8a and 8b put the mode, the outages and the window between the two.

- [ ] **Step 1: Write the failing tests**

`tests/test_policy.py`, each test beginning `ctx, posts = ha_ctx(tmp_path)` with `step`, `due` and `burst` bound to it:

```python
def test_which_items_notify():
    d1 = json.loads(contract_blocks("1.7")[0])
    assert level_of(d1) == "blocking"
    assert level_of({**d1, "blocking": {"value": False, "how": None, "blocks": None}}) is None
    assert level_of({**d1, "kind": "notice"}) is None and level_of({**d1, "kind": "chat"}) == "blocking"
    assert level_of({**d1, "stream": None}) is None
    health = {**d1, "kind": "notice", "blocking": {"value": False, "how": None, "blocks": None},
              "time_sensitive": {"value": True, "how": "health"}}
    assert level_of({**health, "id": "pipe:scanner-silent:1"}) == "time-sensitive"
    assert level_of({**health, "id": "pipe:ha-refused:2"}) == "time-sensitive"
    assert level_of({**health, "id": "pipe:ha-down:3"}) is None             # it cannot carry word of its own failure

def test_an_item_notifies_20_s_after_the_store_first_holds_it(tmp_path):
    item = poll(ctx)
    step(); step(19)
    assert posts == [] and ctx.db.execute("SELECT state FROM ha_arrivals").fetchone()["state"] == "waiting"
    step(1)
    assert len(posts) == 1 and posts[0]["tag"] == item["tag"] and posts[0]["level"] == "active"
    assert get_item(ctx.db, item["id"])["notified"]["result"] == "sent"
    step(60); step(3600)
    assert len(posts) == 1                                                  # an item notifies once

def test_an_item_that_resolves_within_20_s_never_notifies(tmp_path):
    item = poll(ctx)
    step(); step(19)
    with txn(ctx.db):
        put_item(ctx.db, close(item, "resolved_elsewhere", "answered_in_pane", ctx.clock.now(), ctx.cfg.tz), ctx.clock.now(),
                 ctx.tag_key)
    step(1); step(30)
    assert posts == [] and get_item(ctx.db, item["id"])["notified"] is None and ctx.notifier.sender.queued() == []

def test_presence_holds_a_blocking_item_and_never_a_time_sensitive_one(tmp_path):
    item = poll(ctx, asker={**D1["asker"], "session_id": ARES})
    touched = lambda dt: {"foreground": True, "touched_at": ts(ctx.clock.now() + dt)}
    ctx.presence["7c1e2b9a40d3"] = touched(0)
    step(); step(20)
    assert posts == [] and ctx.db.execute("SELECT held FROM ha_arrivals").fetchone()["held"] == 1
    Notices(ctx).once("reconcile", ctx.clock.now(), n=2)                    # a time-sensitive notice, John still present
    ctx.presence["7c1e2b9a40d3"] = touched(0)
    step(); step(20)
    assert [p["level"] for p in posts] == ["time-sensitive"]
    step(41)                                                                # 61 s after the touch: presence has lapsed
    assert [p["tag"] for p in posts][-1] == item["tag"] and len(posts) == 2
    assert present(ctx, item, ctx.clock.now()) is False
    ctx.presence["7c1e2b9a40d3"] = {"foreground": False, "touched_at": ts(ctx.clock.now())}
    assert present(ctx, item, ctx.clock.now()) is False                     # an app left open does not count

def test_a_viewer_at_the_items_session_is_presence(tmp_path, monkeypatch):
    item = poll(ctx, asker={**D1["asker"], "session_id": ARES})
    session = ctx.catalog.session(ARES)
    monkeypatch.setattr(ctx.catalog, "session", lambda sid: replace(session, viewer_activity=(ctx.clock.now() - 59,)))
    assert present(ctx, item, ctx.clock.now()) and not present(ctx, item, ctx.clock.now() + 2)

def test_nothing_already_in_the_stream_notifies_when_the_notifier_turns_on(tmp_path):
    with txn(ctx.db):
        ctx.db.execute("DELETE FROM meta WHERE key = 'ha_on_since'")       # as at a first start with the keys written
    old = poll(ctx)
    Notices(ctx).once("reconcile", ctx.clock.now(), n=2)
    step(); step(30)
    assert posts == [] and meta_get(ctx.db, "ha_on_since") is not None
    assert {r["state"] for r in ctx.db.execute("SELECT state FROM ha_arrivals")} == {"settled"}
    new = poll(ctx, item_id="qna:aaaaaaaaaaaa")
    step(); step(20)
    assert [p["tag"] for p in posts] == [new["tag"]] and get_item(ctx.db, old["id"])["notified"] is None

def test_a_debounce_that_ran_out_while_the_gateway_was_stopped_falls_due_at_the_start(tmp_path):
    item = poll(ctx)
    step(); step(5)
    again = Notifier(ctx, ctx.notifier.hook, post=ctx.notifier.sender.post)   # a restart: the store is all it has
    ctx.notifier = again
    ctx.clock.t += 600
    again.at_start(ctx.clock.now())
    run(again.step())
    assert [p["tag"] for p in posts] == [item["tag"]]
    assert get_item(ctx.db, "pipe:ha-unsent:1") is None                     # a pending debounce is no row of the queue

def test_the_notifier_is_off_while_the_iphone_is_not_an_active_ios_device(tmp_path):
    poll(ctx)
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET state = 'revoked' WHERE device_id = ?", (ctx.cfg.ha.iphone,))
    step(); step(30)
    assert not ctx.notifier.on() and posts == [] and ctx.db.execute("SELECT COUNT(*) FROM ha_arrivals").fetchone()[0] == 0
    assert meta_get(ctx.db, "ha_on_since") is None
    assert ctx.notifier.health(ctx.clock.now()) == {"state": "off", "since": None, "sent_today": 0, "limit": 500,
                                                    "mode": "normal"}
    prod, _ = ha_ctx(tmp_path / "prod", env="prod")
    with txn(prod.db):
        prod.db.execute("UPDATE devices SET platform = 'simulator' WHERE device_id = ?", (prod.cfg.ha.iphone,))
    assert not prod.notifier.on()                                           # production takes `ios` alone

def test_the_composed_body_issues_its_nonces_at_the_attempt_and_voids_the_tags_earlier_ones(tmp_path):
    item = poll(ctx)
    ctx.notifier.sender.post = refuse
    step(); step(20); step(5)                                               # two attempts, two bodies
    rows = ctx.db.execute("SELECT state, COUNT(*) AS n FROM ha_nonces WHERE tag = ? GROUP BY state", (item["tag"],))
    assert {r["state"]: r["n"] for r in rows} == {"void": 3, "unused": 3}

def test_ha_ctx_lets_the_launcher_be_called(tmp_path):
    assert ctx.cfg.tmux_tmpdir.is_dir()                                     # else call_launcher runs nothing in development
    prod, _ = ha_ctx(tmp_path / "prod", env="prod")
    assert prod.cfg.tmux_tmpdir is None                                     # production has none to make

def test_a_waiting_row_from_before_the_notifier_went_off_never_falls_due(tmp_path):
    poll(ctx)
    step()
    assert ctx.db.execute("SELECT state FROM ha_arrivals").fetchone()["state"] == "waiting"
    def iphone(state):
        with txn(ctx.db):
            ctx.db.execute("UPDATE devices SET state = ? WHERE device_id = ?", (state, ctx.cfg.ha.iphone))
    iphone("revoked"); step()                                               # off: the moment it was on is forgotten
    assert meta_get(ctx.db, "ha_on_since") is None
    iphone("active"); step(); step(30)                                      # on again: what waited never falls due
    assert posts == [] and ctx.db.execute("SELECT state FROM ha_arrivals").fetchone()["state"] == "settled"
```

`tests/test_health.py`:

```python
def test_the_snapshots_notifier_is_the_notifiers_own(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    ctx.attach_health(Health(ctx))
    assert ctx.health()["notifier"] == {"state": "ok", "since": None, "sent_today": 0, "limit": 500, "mode": "normal"}
    with txn(ctx.db):
        meta_set(ctx.db, "ha_day", json.dumps({"day": "2026-11-07", "n": 312}))
    assert ctx.health()["notifier"]["mode"] == "summaries" and ctx.health()["notifier"]["sent_today"] == 312
    ctx.notifier.sender.note_failed_report(ctx.clock.now() - 5)
    ctx.notifier.sender.check_down(ctx.clock.now())
    assert ctx.health()["notifier"] == {"state": "down", "since": ts(ctx.clock.now() - 5), "sent_today": 312,
                                        "limit": 500, "mode": "summaries"}
    plain = make_ctx(tmp_path / "plain")
    plain.attach_health(Health(plain))
    assert plain.health()["notifier"] == {"state": "off", "since": None, "sent_today": 0, "limit": 500, "mode": "normal"}
```

`tests/test_server.py`. All three use `load_config("dev", ...)`: a production configuration here would make `build_context` read the login keychain (`load_tag_key`), which ruling 9 forbids. `_loops` returns coroutine objects, so each is closed unawaited, else `filterwarnings = error` fails a later test with "coroutine was never awaited"; and each context's store is closed in a `finally`:

```python
HA_TOML = ('ha_host = "127.0.0.1"\nha_secret_sha256 = "fc696bf8d3c0708a7d7081b21abb54f93a37bf798e3d67c4e83ac2936653e7f5"\n'
           'ha_user_id = "devuser"\nha_watch_id = "dev-watch"\nha_iphone = "7c1e2b9a40d3"\nha_webhook_http = true\n')

def dev_cfg(tmp_path, extra=""):
    tmp_path.mkdir(parents=True, exist_ok=True)
    (tmp_path / "gateway.toml").write_text(
        f'lan = "127.0.0.1"\nwg = "10.6.0.1"\nconductor_dir = {json.dumps(str(tmp_path / "c"))}\n' + extra)
    return load_config("dev", state_dir=tmp_path)

def loop_names(ctx):
    loops = server._loops(ctx, asyncio.Event(), None)
    for loop in loops.values():
        loop.close()                                                        # never awaited: closed, so that none warns
    return set(loops)

def test_a_context_without_ha_keys_has_no_notifier_and_no_loop(tmp_path):
    ctx = server.build_context(dev_cfg(tmp_path))
    try:
        assert ctx.notifier is None and "notifier" not in loop_names(ctx)
    finally:
        ctx.db.close()

def test_a_development_context_with_the_keys_reads_the_webhooks_file_and_runs_the_loop(tmp_path):
    cfg = dev_cfg(tmp_path / "a", HA_TOML)
    (cfg.state_dir / "ha-webhook-url").write_text("http://127.0.0.1:7445/api/webhook/" + "d" * 32 + "\n")
    ctx = server.build_context(cfg)
    try:
        assert isinstance(ctx.notifier, Notifier) and "notifier" in loop_names(ctx)
    finally:
        ctx.db.close()
    bare = dev_cfg(tmp_path / "b", HA_TOML)                                 # the keys and no file: the start stops
    with pytest.raises(RuntimeError, match="ha-webhook-url"):
        server.build_context(bare)
    assert not bare.store_path.exists()                                     # before the store is opened: nothing leaks

def test_a_start_without_the_keys_forgets_that_the_notifier_was_on(tmp_path):
    cfg = dev_cfg(tmp_path)
    with closing(open_store(cfg.store_path, "dev")) as db, txn(db):
        meta_set(db, "ha_on_since", "1794090000.0")                         # the last run ended with the notifier on
    ctx = server.build_context(cfg)
    try:
        assert meta_get(ctx.db, "ha_on_since") is None
    finally:
        ctx.db.close()
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_policy.py tests/test_health.py tests/test_server.py -q`
Expected: FAIL (`ImportError: cannot import name 'ha_ctx'`).

- [ ] **Step 3: Implement the step**

`step` does, in this order and at one time `now`: (1) if not `on()`: delete `meta.ha_on_since` if it is there, run the episodes' upkeep (below), and return, nothing else read or written; (2) if `meta.ha_on_since` is absent, set it to `now` and, in the same transaction, set every `ha_arrivals` row that is `waiting` to `settled`, and give every item now in the unread stream that has no row one that is `settled`, so that nothing that waited while the notifier was off, with a row or without one, falls due when it turns on (C7.8, §12.11); (3) for each item in the stream with a `level_of` and no row of `ha_arrivals`, a row `waiting` with `seen_at` `now`; (4) for each `waiting` row: an item gone, out of the stream or with no `level_of` any more is `settled`; one whose `now - seen_at` is under 20 waits; a blocking one for which `present` holds is marked `held` and waits; any other falls due: `settled`, and `sender.enqueue(tag, "item", now, level=...)` with `time-sensitive` for such an item and `active` otherwise; (5) `await sender.pump(now)`; (6) the episodes' upkeep. The upkeep runs in every step, on or off, and is the last part of a step that is on: here `sender.check_down(now)`, so that a report's `ha-down` opens and its 600 s end while the iPhone is not active too (C7.4); Task 10 adds the `ha-refused` settle to it and Task 12 `ha-limit`'s midnight settle. `health` stays `NOTIFIER_OFF` while not `on()`, whatever the upkeep holds open. The sender's `compose` is the notifier's: for an `item` row, the item read from the store by its tag; `None` if it has left the stream; else, in one transaction, `nonces.void_tag(tag)` and `compose_item(item, level=row["level"], key=ctx.tag_key, tz=ctx.cfg.tz, issue=...)` with `issue` bound to `nonces.issue` for that item, the hashes collected for the audit. A `what` it cannot compose is `None`. `health` is `NOTIFIER_OFF` while not `on()`, else `{"state": "down" if sender.down_since(now) is not None else "ok", "since": <that time as a timestamp, or None>, "sent_today": ..., "limit": 500, "mode": sender.mode(now)}`.

- [ ] **Step 4: Wire it**

`build_context` calls `load_webhook(cfg)` once, beside `load_tag_key(cfg)` and before the store is opened, so that a refusal leaves no connection open, and, when it gives an address, sets `ctx.notifier = Notifier(ctx, hook)` once the context is made. When `cfg.ha` is None it deletes `meta.ha_on_since` in a transaction of its own, so that a run without the keys ends with the notifier off and the next start with them turns it on afresh (C7.8); `startup` calls `ctx.notifier.at_start(now)` last, when there is one; `_loops` adds `"notifier": ctx.notifier.run(stop)` when there is one. `Health.snapshot`'s `notifier` is `dict(NOTIFIER_OFF)` with no notifier, else `ctx.notifier.health(now)`.

- [ ] **Step 5: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_policy.py tests/test_health.py tests/test_server.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

Subject: `gateway: the notifier's loop: which items notify, the debounce, presence, and its health`. Paths: `gateway/agent_inbox/notify/policy.py gateway/agent_inbox/notify/notifier.py gateway/agent_inbox/context.py gateway/agent_inbox/server.py gateway/agent_inbox/health.py gateway/tests/helpers.py gateway/tests/test_policy.py gateway/tests/test_health.py gateway/tests/test_server.py`.

---

### Task 8a: The policy's second part: windows and places, the summary, and the modes (G-8)

**Files:**
- Modify: `gateway/agent_inbox/notify/policy.py`, `gateway/agent_inbox/notify/notifier.py`
- Test: `gateway/tests/test_policy.py`

**Interfaces:**
- Consumes: Task 7's step; `Sender.mode`; `model.group_of`, `summary_tag`; `compose.compose_summary`, `compose_clear`; `store.set_notified`.
- Produces:
  - `policy.WINDOW_S = 180.0`, `PLACES = 5`, `SUMMARY_GAP_S = 180.0`, `HEALTH_ONLY_GAP_S = 3600.0`.
  - `policy.take_place(db, group: str, now: float, *, mode: str) -> str | None`: the level of the next place of the group's window, opening one where none is open: `active` for the first, `passive` for the second to the fifth, `None` when the five are taken or, in the mode `summaries`, the one. The windows are kept in `meta.ha_windows`, and a window that ended is dropped from it when the next is opened, so that the value holds only the windows still open.
  - `policy.join_summary(ctx, item: dict, now: float) -> None`, in the caller's transaction: `set_notified(tag, item_id, ..., result="summarized", first_at=now)` with `level` null, `buttons` `[]`, `count` 0, and a `summary` row queued unless the mode is `health_only` and a summary was accepted under 3,600 s ago, in which case one is owed and queued when the 3,600 s end.
  - The sender's `compose` gains `summary`: `n` the items whose `result` is `summarized` and whose `stream` is not null; `None` for `n` 0; the host named when all of them share `asker.host` and none is Positron's; `active` when no summary was accepted in the last 180 s, else `passive`. It gains `clear` too: `compose_clear(tag)` for any tag.
  - `Notifier.step` gains, between its steps (4) and (5): the due decision (the mode, then the window; Task 8b puts the outage between the two); the summary owed, queued when its 3,600 s end; the summary's clear when none of its items is left in the stream.

- [ ] **Step 1: Write the failing tests**

In `tests/test_policy.py`:

```python
@pytest.mark.parametrize("n, own, joined", [(1, ["active"], 0), (5, ["active"] + ["passive"] * 4, 0),
                                            (6, ["active"] + ["passive"] * 4, 1), (12, ["active"] + ["passive"] * 4, 7)])
def test_a_burst_takes_five_places_and_the_rest_join_one_summary(tmp_path, n, own, joined):
    items = burst(n)
    due()
    cards = [p for p in posts if p["tag"] != "52594a91128aeb51"]
    assert [p["level"] for p in cards] == own
    assert [p["tag"] for p in cards] == [i["tag"] for i in sorted(items, key=lambda i: (i["since"], i["id"]))[:5]]
    summaries = [p for p in posts if p["tag"] == "52594a91128aeb51"]
    assert len(summaries) == (1 if joined else 0)
    if joined:
        word = "1 blocking item" if joined == 1 else f"{joined} blocking items"
        assert (summaries[0]["body"], summaries[0]["level"]) == (f"{word} from hera", "active")
        rows = ctx.db.execute("SELECT level, buttons, count, result, last_at FROM notifications WHERE result = 'summarized'")
        assert [tuple(r) for r in rows] == [(None, "[]", 0, "summarized", None)] * joined

def test_a_window_is_a_groups_own_and_lasts_180_s_from_its_first_place(tmp_path):
    burst(1, ARES); burst(1, NIX, start=100)
    due()                                                                  # both fall due together: a window each
    assert [p["level"] for p in posts] == ["active", "active"]
    step(139); burst(1, ARES, start=200); step(); step(20)                 # falls due 159 s into ARES's window
    assert posts[-1]["level"] == "passive"
    step(2); burst(1, ARES, start=300); step(); step(20)                   # falls due 181 s after it opened
    assert posts[-1]["level"] == "active" and len(posts) == 4              # a new window's first place

def test_a_time_sensitive_item_takes_no_place_and_never_joins(tmp_path):
    burst(5); Notices(ctx).once("reconcile", ctx.clock.now(), n=2)
    due()
    assert sorted(p["level"] for p in posts) == ["active"] + ["passive"] * 4 + ["time-sensitive"]

def test_from_300_a_window_holds_one_card_and_from_450_only_the_hourly_summary(tmp_path):
    with txn(ctx.db):
        meta_set(ctx.db, "ha_day", json.dumps({"day": "2026-11-07", "n": 300}))
    burst(3); due()
    assert [(p["tag"] == "52594a91128aeb51", p["level"]) for p in posts] == [(False, "active"), (True, "active")]
    assert posts[1]["body"] == "2 blocking items from hera"
    with txn(ctx.db):
        meta_set(ctx.db, "ha_day", json.dumps({"day": "2026-11-07", "n": 450}))
    del posts[:]
    burst(2, start=50); due()
    assert posts == []                                                      # a summary went under 3,600 s ago: one is owed
    Notices(ctx).once("reconcile", ctx.clock.now(), n=2); due()
    assert [p["level"] for p in posts] == ["time-sensitive"]                # what the limit is kept for
    step(3600)
    assert posts[-1]["tag"] == "52594a91128aeb51" and posts[-1]["body"] == "4 blocking items from hera"

def test_the_summary_names_a_host_only_when_all_share_it_and_none_is_positrons(tmp_path):
    with txn(ctx.db):
        meta_set(ctx.db, "ha_day", json.dumps({"day": "2026-11-07", "n": 450}))
    poll(ctx, item_id="qna:aaaaaaaaaaa1"); poll(ctx, item_id="qna:aaaaaaaaaaa2")
    due()
    assert posts[-1]["body"] == "2 blocking items from hera"
    poll(ctx, item_id="qna:aaaaaaaaaaa3", asker={**D1["asker"], "host": "clio"}); due(); step(3600)
    assert posts[-1]["body"] == "3 blocking items"                          # two hosts: none is named

def test_a_positron_item_in_the_summary_names_no_host(tmp_path):
    with txn(ctx.db):
        meta_set(ctx.db, "ha_day", json.dumps({"day": "2026-11-07", "n": 450}))
    poll(ctx, positron=True); due()
    assert posts[-1]["body"] == "1 blocking item" and posts[-1]["title"] == "Agent inbox"

def test_the_summary_is_cleared_when_none_of_its_items_is_left(tmp_path):
    items = burst(6); due()
    joined = get_item(ctx.db, ctx.db.execute("SELECT item_id FROM notifications WHERE result = 'summarized'").fetchone()[0])
    with txn(ctx.db):
        put_item(ctx.db, close(joined, "resolved_elsewhere", "answered_in_pane", ctx.clock.now(), ctx.cfg.tz),
                 ctx.clock.now(), ctx.tag_key)
    step()
    assert posts[-1] == {"v": 1, "op": "clear", "tag": "52594a91128aeb51"}
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_policy.py -q`
Expected: FAIL (Task 7 queues every blocking item that falls due as `active`: the burst of five posts `["active"] * 5`, and no summary is ever posted).

- [ ] **Step 3: Implement the due decision, the places and the summary**

When a blocking item falls due, the two are tried in C7.8's order: the mode `health_only` joins the summary; else `take_place` gives its level or, with no place, joins it. Items that fall due in one step are taken in the order of their `since`, ties by id. A time-sensitive item is queued `time-sensitive` whatever the mode, takes no place and never joins. Each step, after what falls due: the summary's row queued when one is owed and its 3,600 s have ended, if an item that joined meanwhile is still in the stream; a `clear` queued for the summary's tag when its `notifications` row stands (`result` `sent`) and no item with `result` `summarized` is left in the stream.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_policy.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: the notifier's windows and places, its summary and its modes`. Paths: `gateway/agent_inbox/notify/policy.py gateway/agent_inbox/notify/notifier.py gateway/tests/test_policy.py`.

---

### Task 8b: The policy's third part: outages, the steward's re-page and the changed item (G-8)

**Files:**
- Modify: `gateway/agent_inbox/notify/policy.py`, `gateway/agent_inbox/notify/notifier.py`
- Test: `gateway/tests/test_policy.py`

**Interfaces:**
- Consumes: Task 8a's `take_place`, `join_summary` and due decision; `Sender.mode`, `outage`, `outage_ended_at`, `on_outage`, `drop`; `compose.carries_nonce`; `nonces.void_item`; `health.Notices.open_checks`; `Catalog.hosts`.
- Produces:
  - `policy.RETURN_S = 180.0`.
  - `policy.concerned(ctx: Context, item: dict, now: float) -> bool`: C7.8's outages: Home Assistant's (`sender.outage()`, or ended under 180 s ago), every item; the item's host's (`ctx.catalog.hosts().get(host)` with `reachable` false, or, for a host that `meta.ha_hosts_down` names, true again for under 180 s by its `since`), the items of that host, and a host the catalog has not tried concerns nothing; the scanner's (`scanner-silent` among `Notices.open_checks()`, or its episode cleared under 180 s ago by the `checks` row's `cleared_at`), every item but an `stq:`.
  - `meta.ha_hosts_down`: the hosts the notifier has seen unreachable, a JSON list that each step that is on brings up to date before its step (3): a host whose `reachable` is false joins it, and one reachable for 180 s or more leaves it. A `HostState` alone does not say whether a reachable host ever was down (its `since` is also when it was first tried, the clock's time in every test's fixture catalog), and without this memory every item of a test's first 180 s would be taken for a return's.
  - The due decision gains the outage, between the mode and the window: an item that `concerned` holds joins the summary and takes no place.
  - The notifier gives its sender the `on_outage` of C7.9: the queued cards of blocking items join the summary.
  - `Notifier.step` gains, after the summary's clear and before its step (5): the re-page; the changed item.

- [ ] **Step 1: Write the failing tests**

In `tests/test_policy.py`:

```python
def test_an_outage_turns_queued_cards_into_one_summary_and_clears_on_the_first_accepted_post(tmp_path):
    ctx.notifier.sender.post = refuse
    burst(3); Notices(ctx).once("reconcile", ctx.clock.now(), n=2)
    due()
    for dt in (5, 10, 20, 40, 45):
        step(dt)                                                            # 120 s of unaccepted posts
    queue = [(r["what"], r["level"]) for r in ctx.notifier.sender.queued()]
    assert sorted(queue, key=str) == [("item", "time-sensitive"), ("summary", None)]   # the cards joined the summary
    assert ctx.db.execute("SELECT COUNT(*) FROM notifications WHERE result = 'summarized'").fetchone()[0] == 3
    assert ctx.notifier.health(ctx.clock.now())["state"] == "down"
    burst(2, start=500); due()                                              # arrivals during the outage join it too
    ctx.notifier.sender.post = accept_into(posts)
    step(60)
    assert sorted(p["body"] for p in posts if p["title"] == "Agent inbox") == ["5 blocking items from hera"]
    assert len([p for p in posts if p["level"] == "time-sensitive"]) == 1 and len(posts) == 2
    burst(1, start=900); step(); step(20)                                   # within 180 s of the return: the summary
    assert posts[-1]["body"] == "6 blocking items from hera" and posts[-1]["level"] == "passive"
    burst(1, start=950); step(200); step(20)                                # after it: a card of its own again
    assert posts[-1]["title"].startswith("POLL")

def test_a_host_and_the_scanner_are_outages_for_the_items_they_concern(tmp_path):
    hosts = ctx.catalog.hosts()
    ctx.catalog.set_hosts({**hosts, "clio": HostState(reachable=False, since=ctx.clock.now() - 900, listed_at=None)})
    clio = poll(ctx, item_id="qna:aaaaaaaaaaa1", asker={**D1["asker"], "host": "clio"})
    hera = poll(ctx, item_id="qna:aaaaaaaaaaa2")
    assert concerned(ctx, clio, ctx.clock.now()) and not concerned(ctx, hera, ctx.clock.now())
    Notices(ctx).open("scanner-silent", ctx.clock.now())
    stq = {**hera, "id": "stq:dev-steward:dev-4"}
    assert concerned(ctx, hera, ctx.clock.now()) and not concerned(ctx, stq, ctx.clock.now())
    Notices(ctx).clear("scanner-silent", ctx.clock.now())
    assert concerned(ctx, hera, ctx.clock.now() + 179) and not concerned(ctx, hera, ctx.clock.now() + 180)
    step()                                                                  # the notifier has seen clio down
    assert json.loads(meta_get(ctx.db, "ha_hosts_down")) == ["clio"]
    back = ctx.clock.now()
    ctx.catalog.set_hosts({**hosts, "clio": HostState(reachable=True, since=back, listed_at=back)})
    assert concerned(ctx, clio, back + 179) and not concerned(ctx, clio, back + 180)   # a return's 180 s
    assert hosts["hera"].since == back and not concerned(ctx, hera, back + 180)        # first tried is no return

def test_a_stewards_repage_sends_the_card_again_under_its_tag_with_new_nonces(tmp_path):
    item = poll(ctx); due()
    old = [b["id"] for b in posts[0]["buttons"] if b["id"]]
    step(14400)
    with txn(ctx.db):
        stored = get_item(ctx.db, item["id"])
        put_item(ctx.db, {**stored, "marks": {**stored["marks"], "still_open": True}}, ctx.clock.now(), ctx.tag_key)
    step()
    assert len(posts) == 2 and posts[1]["tag"] == item["tag"] and posts[1]["level"] == "active"   # a new window's first
    assert not set(old) & {b["id"] for b in posts[1]["buttons"] if b["id"]}
    assert ctx.db.execute("SELECT COUNT(*) FROM ha_nonces WHERE state = 'void'").fetchone()[0] == 3
    step(60)
    assert len(posts) == 2                                                  # once for each turn of the mark
    row = notification(ctx.db, item["tag"])
    assert (row["count"], row["first_at"] < row["last_at"]) == (2, True)

def test_a_repage_is_not_sent_without_a_place_nor_for_a_summarized_item(tmp_path):
    items = burst(6); due(); n = len(posts)
    with txn(ctx.db):
        for stored in map(lambda i: get_item(ctx.db, i["id"]), items):
            put_item(ctx.db, {**stored, "marks": {**stored["marks"], "still_open": True}}, ctx.clock.now(), ctx.tag_key)
    step()
    assert len(posts) == n                                                  # the window's five places are taken

def test_a_changed_item_voids_its_nonces_and_posts_a_fresh_card_passive_and_counted(tmp_path):
    item = poll(ctx); due()
    with txn(ctx.db):
        meta_set(ctx.db, "ha_day", json.dumps({"day": "2026-11-07", "n": 460}))   # in every mode
        changed = put_item(ctx.db, {**get_item(ctx.db, item["id"]), "ask": "Both, or neither?"}, ctx.clock.now(),
                           ctx.tag_key)
    assert changed["display_digest"] != item["display_digest"]
    step()                                                                  # at once: no debounce
    assert len(posts) == 2 and posts[1]["level"] == "passive" and posts[1]["body"].startswith("Both, or neither?")
    assert ctx.notifier.sender.sent_today(ctx.clock.now()) == 461
    states = {r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces WHERE display_digest = ?",
                                                 (item["display_digest"],))}
    assert states == {"void"} and notification(ctx.db, item["tag"])["display_digest"] == changed["display_digest"]
    step(30)
    assert len(posts) == 2                                                  # one fresh card for one change

def test_a_card_with_later_and_open_alone_does_not_change_with_its_item(tmp_path):
    item = poll(ctx, positron=True); due()
    with txn(ctx.db):
        put_item(ctx.db, {**get_item(ctx.db, item["id"]), "ask": "Other words"}, ctx.clock.now(), ctx.tag_key)
    step()
    assert len(posts) == 1
```

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_policy.py -q`
Expected: FAIL (`ImportError: cannot import name 'concerned'`).

- [ ] **Step 3: Implement the outages, the re-page and the changed item**

The due decision's three are now tried in C7.8's order: the mode `health_only` joins the summary; else `concerned` joins it; else `take_place` gives the level or, with no place, joins it. `on_outage` (the sender's hook): every queued `item` row whose level is not `time-sensitive` is dropped (`Sender.drop`) and its item joins the summary. Each step that is on begins, before its arrivals, by bringing `meta.ha_hosts_down` up to date from `ctx.catalog.hosts()`. Each step, after the summary's clear: for each `ha_arrivals` row whose item's `marks.still_open` differs from the row's, the row brought up to date, and when it turned true on an item in the stream whose `notifications` row has a `result` other than `summarized`: not in `health_only`, not while `concerned`, and only with a place from `take_place`, an `item` row queued at that level; then, for each `notifications` row with `result` `sent` whose item is in the stream with another `display_digest` and whose `buttons` `carries_nonce`: `nonces.void_item` and an `item` row queued `passive`, which takes no place.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_policy.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS, Task 8a's seven among them: `clio` in `test_the_summary_names_a_host_only_when_all_share_it_and_none_is_positrons` is a host the fixture catalog has not tried, and concerns nothing.

- [ ] **Step 5: Commit**

Subject: `gateway: the notifier's outages, the steward's re-page and the changed item`. Paths: `gateway/agent_inbox/notify/policy.py gateway/agent_inbox/notify/notifier.py gateway/tests/test_policy.py`.

---

### Task 9: Withdrawal by a replacement and a clear, and an answer's outcome line (G-9)

**Files:**
- Modify: `gateway/agent_inbox/notify/policy.py`, `gateway/agent_inbox/notify/notifier.py`, `gateway/agent_inbox/holds.py:654-670` (`_resolved` made public as `resolved_line`, its one caller following), `gateway/agent_inbox/receipts.py` (`HA_DEVICE`)
- Modify: `gateway/tests/helpers.py` (`blocking_chat`, `ha_answer`, `ha_answer_row`, `ha_reply_row`, as "Conventions" gives them)
- Test: `gateway/tests/test_withdraw_ha.py` (new)

**Interfaces:**
- Consumes: Tasks 2 to 8b; `compose.compose_replacement`, `replacement_text`, `compose_clear`; `shape.chats.shape_session_chat`, `executors.discussion.delivery` (the helpers'); `Holds.resolved_line(winner: dict | None, target: str) -> str`; `receipts.HA_DEVICE` (this task adds the constant, `"ha"`, to `receipts.py`).
- Produces:
  - `policy.CLOSES = frozenset({"answered", "resolved_elsewhere", "answered_on_discord", "defaulted", "policy", "marked_read", "done_for_now", "cleared"})`; `policy.closed(item: dict) -> bool`: C7.9's close: `stream` null and the state one of those, or `refused` with `stream` null. `held`, `sending` and `awaiting_confirmation` are none.
  - `policy.closed_by_own(db, item: dict) -> bool`: the close is its own notification's (C7.9): the item's `answer` is `by` `ha` with a receipt `recorded` or `applied`; or `ha_arrivals.closed_at` was stamped by the intake (Task 10's `read` and `done`); or `answers` holds a row of the device `ha`, op `message`, whose target is the item, whose `lined` is `none` and which was made at or after the `notifications` row's `last_at`: a reply from the card that stands whose message was sent. A chat stays open after John's message (the route moves only `chat.turn`), so nothing stamps it at the reply: the row is what its later close is judged by, however many steps pass between.
  - `Notifier.send_line(self, tag: str, code: str, now: float, **args: object) -> None`, in the caller's transaction: `nonces.void_tag(tag)` and a `replacement` row queued with `line` `{"code": code, "args": args}`. The codes are `REPLACEMENTS`' six and three whose text is read at the attempt: `receipt` (args `answer_id`: the `receipt.text` of the answers row (`ha`, id)), `delivery` (args `answer_id`: the message's `delivery.line`) and `resolved` (args `winner`: `Holds.resolved_line`).
  - The sender's `compose` gains `replacement`.
  - `Notifier.step` gains, before the pump: withdrawals, then outcome lines.
  - An `answers` row of the pseudo device carries `lined` in its payload once its outcome has been dealt with: the code of the line queued for it (`unconfirmed`, `receipt` or `delivery`), or `none` where its outcome sends no line.

- [ ] **Step 1: Write the failing tests**

`tests/test_withdraw_ha.py`, on `ha_ctx` with `step`, `due` and `burst` as before, `notified(ctx)` storing a poll, running it due and returning it, and `ends(item, state, code, **kw)` closing it through `lifecycle.close` at the clock's time:

```python
@pytest.mark.parametrize("state, code, variant, args, line", [
    ("resolved_elsewhere", "answered_in_pane", 1, {"key": "2"}, "Answered in the pane: 2 · 14:21"),
    ("answered_on_discord", "answered_on_discord", 0, {}, "Answered on Discord · 14:21"),
    ("resolved_elsewhere", "session_ended", 0, {}, "Session ended · 14:21"),
    ("marked_read", "marked_read", 0, {}, "Marked read · 14:21"),
    ("policy", "policy", 0, {}, "Approved by your standing policy · 14:21")])
def test_a_close_sends_the_replacement_then_the_clear_and_voids_the_nonces(tmp_path, state, code, variant, args, line):
    item = notified(ctx); ctx.clock.t = CTX_NOW + 50                        # 14:21:00
    ends(item, state, code, variant=variant, **args)
    step()
    assert [(p["op"], p.get("body"), p.get("level"), p.get("buttons")) for p in posts[1:]] == [
        ("notify", line, "passive", []), ("clear", None, None, None)]
    assert posts[1]["tag"] == posts[2]["tag"] == item["tag"] and posts[1]["title"] == posts[0]["title"]
    assert {r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces")} == {"void"}
    row = notification(ctx.db, item["tag"])
    assert (row["result"], row["cleared_at"], row["count"]) == ("cleared", ctx.clock.now(), 2)
    step(30)
    assert len(posts) == 3                                                  # once

@pytest.mark.parametrize("state", ["held", "sending", "awaiting_confirmation", "uncertain", "not_applied"])
def test_a_state_that_is_no_close_keeps_the_card_and_its_buttons(tmp_path, state):
    item = notified(ctx)
    with txn(ctx.db):
        moved = {**get_item(ctx.db, item["id"]), "state": state}
        put_item(ctx.db, {**moved, "stream": stream_of(moved)}, ctx.clock.now(), ctx.tag_key)
    step(); step(30)
    assert len(posts) == 1 and {r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces")} == {"unused"}

def test_refused_with_its_question_gone_is_a_close_and_refused_in_its_run_is_not(tmp_path):
    item = notified(ctx)
    with txn(ctx.db):
        put_item(ctx.db, {**get_item(ctx.db, item["id"]), "state": "refused", "stream": "blocking"}, ctx.clock.now(),
                 ctx.tag_key)
    step()
    assert len(posts) == 1
    with txn(ctx.db):
        put_item(ctx.db, {**get_item(ctx.db, item["id"]), "state": "refused", "stream": None,
                          "reason": {"code": "refused", "text": "Changed or answered in the pane; nothing sent",
                                     "at": ts(ctx.clock.now())}}, ctx.clock.now(), ctx.tag_key)
    step()
    assert [p["op"] for p in posts[1:]] == ["notify", "clear"]

def test_an_item_closed_by_its_own_notification_sends_nothing_more(tmp_path):
    item = notified(ctx)
    with txn(ctx.db):
        answered = close({**get_item(ctx.db, item["id"]), "answer": ha_answer("recorded")}, "answered", "answered",
                         ctx.clock.now(), ctx.cfg.tz, variant=1, key="1", via="iPhone")
        put_item(ctx.db, answered, ctx.clock.now(), ctx.tag_key)
    step(); step(30)
    assert len(posts) == 1 and {r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces")} == {"void"}
    assert notification(ctx.db, item["tag"])["result"] == "sent"

def test_a_summarized_item_that_closes_sends_nothing_of_its_own(tmp_path):
    items = burst(6); due(); n = len(posts)
    joined = ctx.db.execute("SELECT item_id FROM notifications WHERE result = 'summarized'").fetchone()[0]
    ends(get_item(ctx.db, joined), "resolved_elsewhere", "answered_in_pane")
    step()
    assert [p["op"] for p in posts[n:]] == ["clear"] and posts[-1]["tag"] == "52594a91128aeb51"

def test_a_card_that_came_back_and_closes_again_is_withdrawn_again(tmp_path):
    item = notified(ctx)
    ends(item, "marked_read", "marked_read"); step()
    with txn(ctx.db):
        put_item(ctx.db, reopen(get_item(ctx.db, item["id"]), returned=True), ctx.clock.now(), ctx.tag_key)
    step(14400)
    assert len(posts) == 3                                                  # it returned: nothing more is sent for that
    with txn(ctx.db):
        ctx.db.execute("UPDATE notifications SET result = 'replaced' WHERE tag = ?", (item["tag"],))   # a line stood
    ends(get_item(ctx.db, item["id"]), "resolved_elsewhere", "answered_in_pane"); step()
    assert [p["op"] for p in posts[3:]] == ["notify", "clear"]

@pytest.mark.parametrize("receipt, text, said", [
    ("unconfirmed", "⚠ Unconfirmed: check the pane", "Unconfirmed: check the pane"),
    ("uncertain", "Uncertain: check the session", "Uncertain: check the session"),
    ("refused", "Labels differ: answer in the pane", "Labels differ: answer in the pane"),
    ("dropped", "Not sent", "Not sent"),
    ("recorded", "✓ Recorded", None), ("applied", "✓ Applied", None), ("sent", "Sent · the steward applies it at its next turn", None),
    ("sending", "Sending 1", None), ("accepted", None, None), ("awaiting_confirmation", "Sent; the display has not caught up", None)])
def test_an_answers_outcome_sends_its_line_once_with_no_clear(tmp_path, receipt, text, said):
    item = notified(ctx)
    ha_answer_row(ctx, item, receipt, text)                                 # the answers row (`ha`, id) and the item's answer
    step(); step(30)
    lines = [p["body"] for p in posts[1:]]
    assert lines == ([] if said is None else [said]) and all(p["op"] == "notify" for p in posts[1:])
    if said is not None:
        assert notification(ctx.db, item["tag"])["result"] == "replaced"

def test_send_line_reads_a_winners_line_at_the_attempt(tmp_path):
    item = notified(ctx)
    with txn(ctx.db):
        ctx.notifier.send_line(item["tag"], "resolved", ctx.clock.now(),
                               winner={"by": "discord", "device_id": None, "via": None, "choice": "2", "at": ts(ctx.clock.now())})
    assert "Discord" not in "\n".join(ctx.db.iterdump()).split("CREATE TABLE ha_queue")[1].split("CREATE")[0]
    step()
    assert posts[-1]["body"] == "Not sent: already answered on Discord: 2" and posts[-1]["buttons"] == []

def test_a_reply_that_was_sent_keeps_its_chats_close_silent_however_many_steps_pass(tmp_path):
    chat = blocking_chat(ctx); due()
    assert [b["kind"] for b in posts[0]["buttons"]] == ["later", "reply", "done", "open"]
    ha_reply_row(ctx, chat, "sent", "Sent; no reply matched yet")          # a reply from the card, its message sent
    step(); step(60); step(60)
    assert len(posts) == 1 and get_item(ctx.db, chat["id"])["stream"] is not None   # a chat stays open after his message
    ends(get_item(ctx.db, chat["id"]), "done_for_now", "done_for_now"); step(); step(30)
    assert len(posts) == 1                                                  # closed by its own notification: nothing more
    assert {r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces")} == {"void"}

@pytest.mark.parametrize("state, line, said", [
    ("held_unsent", "Held: the session changed; nothing sent", True),
    ("held_uncertain", "Held: input may have landed; check the session", True),
    ("held_no_reply", "Held: no reply yet; check the session", True),
    ("session_stopped", "Session stopped 14:20; your message was not sent", True),
    ("refused", "Not sent", True),
    ("sent", "Sent; no reply matched yet", False), ("replied", None, False), ("sending", "Sending", False)])
def test_a_replys_delivery_sends_its_line_once(tmp_path, state, line, said):
    chat = blocking_chat(ctx); due()
    ha_reply_row(ctx, chat, state, line)
    step(); step(30)
    assert [(p["body"], p["level"], p["buttons"]) for p in posts[1:]] == ([(line, "passive", [])] if said else [])
    if said:                                                                # its line stands: a later close withdraws it
        ends(get_item(ctx.db, chat["id"]), "done_for_now", "done_for_now"); step()
        assert [p["op"] for p in posts[2:]] == ["notify", "clear"]
```

`blocking_chat`, `ha_answer`, `ha_answer_row` and `ha_reply_row` are the helpers "Conventions" gives, which this task adds.

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_withdraw_ha.py -q`
Expected: FAIL (`ImportError: cannot import name 'closed'`).

- [ ] **Step 3: Implement**

Each step, before the pump. (a) Each `ha_arrivals` row with a `closed_at` whose item is back in the stream has it set null. (b) Withdrawal: for each item that is `closed`, has a `notifications` row and a null `closed_at`: its nonces voided, `closed_at` stamped, and, unless `closed_by_own` or the row's `result` is neither `sent` nor `replaced`, a `replacement` row with the code `withdrawn` and a `clear` row queued, in that order. (c) Outcome lines: for each answers row of the device `ha` without `lined`: op `answer`, by its receipt's state: `unconfirmed` the code `unconfirmed`; `uncertain`, `refused`, `not_applied`, `dropped` the code `receipt`; `recorded`, `applied` nothing; any other state waits; op `message`, by the delivery state of its message, the one of the chat that is its target whose `message_id` is its `answer_id`: `held_unsent`, `held_uncertain`, `held_no_reply`, `session_stopped`, `refused` the code `delivery`; `sent`, `replied` nothing; any other waits; a row dealt with is marked `lined`, with the code of the line queued or `none`. Nothing here stamps a chat's `ha_arrivals.closed_at`: a chat is still open after a reply, (a) would clear the stamp a step later, and `closed_by_own` reads the row instead. The `replacement` compose reads the item by the row's tag, makes the text (`replacement_text` for a code of `REPLACEMENTS`; the answers row's `receipt.text`, the message's `delivery.line`, or `ctx.holds.resolved_line(winner, item_id)` for the other three, each put through `replacement_text`'s rule for a tab, a line break and 1,500 characters) and `compose_replacement`. An item the store no longer holds drops the row.

A step's order, whole, once this task is built: (1) off, with the upkeep, and return; or (2) turning on; the hosts seen down (Task 8b); (3) arrivals; (4) what falls due, with the due decision (mode, outage, window); the summary owed, and its clear; the re-page; the changed item; (a) rows back in the stream; (b) withdrawals; (c) outcome lines; (5) the pump; (6) the upkeep.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_withdraw_ha.py tests/test_holds.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: a closed item's card is replaced and cleared, and an answer's outcome says its line`. Paths: `gateway/agent_inbox/notify/policy.py gateway/agent_inbox/notify/notifier.py gateway/agent_inbox/holds.py gateway/agent_inbox/receipts.py gateway/tests/helpers.py gateway/tests/test_withdraw_ha.py`.

---

### Task 10: The intake's checks: H0 to H6, `notified`, the audit, `ha-refused`, and Mark read and Done for now (G-10)

**Files:**
- Create: `gateway/agent_inbox/api/ha.py`
- Modify: `gateway/agent_inbox/api/app.py:89-102` (`build_app`'s routes), `:314-345` (`_caps`), `:348-372` (`_authenticate`)
- Modify: `gateway/agent_inbox/limits.py:201-216` (a counter beside the roster's and the digest's), `gateway/agent_inbox/notify/notifier.py` (the `ha-refused` episode)
- Modify: `gateway/agent_inbox/api/chats.py:596-610` (the close of `_apply_done` as a function), `gateway/agent_inbox/api/writes.py:366-378` (`bind_write`: `hold_id` and `sig` may be None, each then stored as SQL NULL)
- Test: `gateway/tests/test_ha_intake.py` (new), `gateway/tests/test_app.py:50,187,200` (the three 404 tests), `gateway/tests/test_limits.py`

**Interfaces:**
- Consumes: Tasks 2, 7 and 9; `api.app.listener_of`, `json_response`, `BODY`; `writes._markable`, `_mark_read`, `bind_write`, `binding_sha256`; `receipts.new_receipt`; `chats._chat`, `_chat_taken`; `Switches.check_writes`; `helpers.blocking_chat`.
- Produces:
  - `ha.routes(ctx) -> list[web.RouteDef]`: `POST /v1/ha/answer` (this task) and `POST /v1/ha/report` (Task 12 adds it).
  - `ha.SECRET_HEADER = "X-Agent-Inbox-Secret"`; `ha.ACTION = re.compile(r"AINBOX:([0-9a-f]{16}):([1-9][0-9]?|[A-Z]|reply|read|done):([A-Za-z0-9_-]{22})")`, used with `fullmatch`.
  - `ha.KINDS: dict[str, Callable[[Context, dict, sqlite3.Row, dict], Awaitable[str]]]`: by the nonce's kind, the checks and the acceptance of a tap, given the context, the item, the consumed nonce's row and `{"via", "reply_text", "user_id"}`; each returns the `answer_id` or raises a `GatewayError`. This task registers `read` and `done`; Task 11b `answer` and Task 11c `reply`. A kind it lacks is refused 422 `not_answerable`.
  - `ha.refusal_line(err: GatewayError) -> tuple[str, dict] | None`: the line a refusal from H5 on sends (C7.3's table): `None` for `nonce_used`; `("changed", {})` for `item_changed`; `("resolved", {"winner": ...})` for `already_answered` with a winner, `("not_sent", {})` without one; `("paused", {})` for `writes_disabled`, `breaker_tripped` and `router_drift`; `("not_sent", {})` for any other.
  - `Switches.note_ha_refusal(self, now: float) -> None`: the third within 600 s trips the breaker with the cause `ha-refused`. `reset_breaker` clears the new counter with the other four, so that the refusals that tripped it do not trip it again at once.
  - `Notifier.refused(self, word: str, now: float) -> None`: C7.4's `ha-refused` episode: opens `pipe:ha-refused:<n>` with `what` the word, moves the word only forward in `HA_REFUSED_WORDS`, keeps the time of the latest refusal; and the step's upkeep (Task 7 Step 3) settles the episode (`Notices.settle`) once 86,400 s have passed without one.
  - `chats.close_done(ctx: Context, chat: dict, now: float) -> None`, in the caller's transaction: what `_apply_done` did to a chat still held or in its run, which it now calls.
  - `/v1/ha/*` in the middlewares: `_caps` answers 404 `not_found` before the body is read when `ctx.cfg.ha` is `None` or `listener_of(request) != "lan"`, and gives its own 413 and 429 for `/v1/ha/answer` `extra={"notified": False}`; `_authenticate` passes a `/v1/ha/` request through unsigned.
  - Audit: one `ha-answer` record for each call with the right secret: `device_id` `ha`, `answer_id` (null for a refusal), `iphone`, `tag`, `choice`, `nonce_sha256`, `ha_user_id`, `via`, `verdict` (`accepted` or the code), each field null where the call was refused before the check that reads it.

- [ ] **Step 1: Write the failing tests**

`tests/test_ha_intake.py` serves `build_app(ctx)` through `client_for` on 127.0.0.1 (so `request.remote` is `ctx.cfg.ha.host` and the listener is `lan`). `card(ctx)` stores a time-sensitive notice (`Notices(ctx).once("reconcile", now, n=2)`), runs it due, and returns `(item, button)` with `button` the posted `read` button's id. `code_of(reply)` awaits a reply and gives `(status, error.code, notified)`; `raw(c, data)` posts those bytes with the secret header; `tap(c, action, **over)` posts C7.3's body (`contract_blocks("7.3")[0]`'s seven keys: `v` 1, `action`, `reply_text` None, `action_data` `{"tag": <the action's>}`, `user_id` `devuser`, `source_device_id` `dev-iphone`, `source_device_name` `Dev iPhone`, with `over` applied) with the header `HA_SECRET`, or the headers given as `headers=`.

```python
def test_with_no_configuration_or_through_wireguard_it_is_404_before_the_body_is_read(tmp_path):
    plain = make_ctx(tmp_path / "plain")
    async def go(ctx, expect):
        async with client_for(build_app(ctx)) as c:
            reply = await c.post("/v1/ha/answer", data=b"\xff not json", headers={SECRET_HEADER: HA_SECRET})
            assert reply.status == expect
            return await reply.json()
    body = run(go(plain, 404))
    assert body["error"]["code"] == "not_found" and "notified" not in body
    ctx, _ = ha_ctx(tmp_path / "ha")
    ctx.cfg = replace(ctx.cfg, lan="192.0.2.1")                             # the socket's address is then no LAN listener
    assert "notified" not in run(go(ctx, 404))

def test_h1_the_secret(tmp_path):
    async def go():
        async with client_for(build_app(ctx)) as c:
            # a wrong secret is one that differs after the parser has stripped the value's surrounding whitespace
            for headers in ({}, {SECRET_HEADER: "wrong"}, {SECRET_HEADER: HA_SECRET + "x"}, {SECRET_HEADER: HA_SECRET[:-1]}):
                reply = await tap(c, button, headers=headers)
                assert (reply.status, (await reply.json())["notified"], (await reply.json())["error"]["code"]) == (
                    401, False, "ha_secret")
            twice = await c.post("/v1/ha/answer", data=b"{}", headers=[(SECRET_HEADER, HA_SECRET), (SECRET_HEADER, HA_SECRET)])
            assert twice.status == 401
    run(go())
    assert ctx.db.execute("SELECT COUNT(*) FROM audit WHERE op = 'ha-answer'").fetchone()[0] == 0   # logged, not audited
    assert get_item(ctx.db, "pipe:ha-refused:1")["ask"] == "Notification answer refused: secret"
    assert ctx.switches.breaker() == {"tripped": True, "since": ts(ctx.clock.now()), "cause": "ha-refused"}
    assert ctx.db.execute("SELECT state FROM ha_nonces WHERE kind = 'read'").fetchone()["state"] == "unused"

def test_h2_the_source_and_the_body_and_h3_the_user_in_that_order(tmp_path):
    async def go():
        async with client_for(build_app(ctx)) as c:
            ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, host="192.168.1.20"))
            assert await code_of(tap(c, button, user_id="stranger")) == (403, "ha_source", False)
            ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, host="127.0.0.1"))
            for bad in ({"v": 2}, {"action": 7}, {"reply_text": 7}, {"action_data": []}, {"source_device_id": 1}):
                assert await code_of(tap(c, button, user_id="stranger", **bad)) == (400, "malformed", False)
            assert await code_of(raw(c, b"[]")) == (400, "malformed", False)
            assert await code_of(raw(c, json.dumps({"v": 1, "action": button}).encode())) == (400, "malformed", False)
            assert await code_of(tap(c, button, action_data=None, user_id="stranger")) == (403, "ha_user", False)
            assert await code_of(tap(c, button, user_id=None)) == (403, "ha_user", False)
    run(go())
    assert get_item(ctx.db, "pipe:ha-refused:1")["ask"] == "Notification answer refused: user"   # the furthest check
    verdicts = [json.loads(r["body"]) for r in ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-answer' ORDER BY seq")]
    assert [v["verdict"] for v in verdicts][:2] == ["ha_source", "malformed"]
    assert verdicts[0] | {"op": 0, "at": 0, "seq": 0} == {"op": 0, "at": 0, "seq": 0, "device_id": "ha", "answer_id": None,
                                                          "iphone": ctx.cfg.ha.iphone, "tag": None, "choice": None,
                                                          "nonce_sha256": None, "ha_user_id": None, "via": None,
                                                          "verdict": "ha_source"}
    assert [v["ha_user_id"] for v in verdicts[-2:]] == ["stranger", None]

def test_the_iphone_not_active_refuses_ha_device_after_h3(tmp_path):
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET state = 'revoked' WHERE device_id = ?", (ctx.cfg.ha.iphone,))
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, button, user_id="stranger")) == (403, "ha_user", False)   # H3 first
            assert await code_of(tap(c, button)) == (403, "ha_device", False)
    run(go())
    assert json.loads(ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-answer' ORDER BY seq DESC").fetchone()["body"])[
        "verdict"] == "ha_device"                                           # a tap from the lost phone is audited
    assert ctx.db.execute("SELECT state FROM ha_nonces WHERE kind = 'read'").fetchone()["state"] == "unused"

def test_h4_the_action_and_its_tag(tmp_path):
    tag = item["tag"]
    async def go():
        async with client_for(build_app(ctx)) as c:
            for action in ("AINBOX:2805C8D5D9DFCC11:read:" + "A" * 22, f"AINBOX:{tag}:yes:" + "A" * 22, f"AINBOX:{tag}:0:" + "A" * 22,
                           button[:-1], button + ":x", f"AINBOX:{tag}:later:" + "A" * 22, "nonsense"):
                assert await code_of(tap(c, action, action_data=None)) == (400, "ha_action", False)
            assert await code_of(tap(c, button, action_data={"tag": "0" * 16})) == (400, "ha_action", False)
            assert await code_of(tap(c, f"AINBOX:{'0' * 16}:read:" + "A" * 22)) == (404, "unknown_tag", False)
            assert await code_of(tap(c, f"AINBOX:52594a91128aeb51:read:" + "A" * 22)) == (404, "unknown_tag", False)
    run(go())
    assert len(posts) == 1                                                  # a refusal before H5 sends nothing

def test_a_second_delivery_is_refused_in_silence_and_an_expired_one_says_not_sent(tmp_path):
    async def go():
        async with client_for(build_app(ctx)) as c:
            first = await tap(c, button)
            body = await first.json()
            assert first.status == 202 and body["status"] == "accepted" and body["notified"] is False
            assert ids.UUID4.fullmatch(body["answer_id"]) and list(body) == ["status", "answer_id", "notified"]
            assert await code_of(tap(c, button)) == (409, "nonce_used", True)
            await ctx.notifier.step()
            assert len(posts) == 1                                          # no line: the first use said what there was
            assert await code_of(tap(c, f"AINBOX:{item['tag']}:read:" + "B" * 22)) == (409, "nonce_invalid", True)
            await ctx.notifier.step()
            assert posts[-1]["body"] == "Not sent" and posts[-1]["buttons"] == [] and posts[-1]["tag"] == item["tag"]
    run(go())
    other, late = card(ctx)
    ctx.clock.t += 86400
    async def expired():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, late)) == (409, "nonce_expired", True)
            await ctx.notifier.step()
            assert posts[-1]["body"] == "Not sent" and posts[-1]["tag"] == other["tag"]
    run(expired())

def test_h6_and_the_voided_nonce_after_it(tmp_path):
    with txn(ctx.db):                                                       # the item changed; its nonces not yet voided
        put_item(ctx.db, {**get_item(ctx.db, item["id"]), "ask": "Reconciliation: 3 pages reached Discord but not the app"},
                 ctx.clock.now(), ctx.tag_key)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, button)) == (409, "item_changed", True)
            await ctx.notifier.step()
            line, fresh = posts[1], posts[2]                                # its line, then C7.8's fresh card in its place
            assert (line["body"], line["buttons"], line["tag"]) == ("Not sent: the question changed", [], item["tag"])
            assert fresh["level"] == "passive" and fresh["body"].startswith("Reconciliation: 3 pages")
            assert fresh["buttons"][0]["kind"] == "read" and fresh["buttons"][0]["id"] != button
            assert await code_of(tap(c, button)) == (409, "nonce_used", True)
    run(go())
    assert ctx.switches.breaker()["tripped"] is False                       # H6 counts nothing toward the breaker
    assert get_item(ctx.db, item["id"])["state"] == "open"                  # nothing was marked

def test_mark_read_and_done_for_now_from_a_notification(tmp_path):
    async def go():
        async with client_for(build_app(ctx)) as c:
            reply = await tap(c, button, source_device_id="dev-watch")
            assert reply.status == 202
            answer_id = (await reply.json())["answer_id"]
            marked = get_item(ctx.db, item["id"])
            assert (marked["state"], marked["reason"]["text"]) == ("marked_read", "Marked read")
            row = ctx.db.execute("SELECT * FROM answers WHERE device_id = 'ha' AND answer_id = ?", (answer_id,)).fetchone()
            assert (row["op"], row["target"], row["hold_id"], row["signature"]) == ("read", item["id"], None, None)
            assert ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0
            record = json.loads(ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-answer'").fetchone()["body"])
            assert (record["verdict"], record["via"], record["choice"], record["tag"], record["ha_user_id"],
                    record["nonce_sha256"], record["answer_id"], record["device_id"], record["iphone"]) == (
                "accepted", "watch", "read", item["tag"], "devuser", nonces.hash_of(button[-22:]), answer_id, "ha",
                ctx.cfg.ha.iphone)
            await ctx.notifier.step(); ctx.clock.t += 30; await ctx.notifier.step()
            assert len(posts) == 1                                          # closed by its own notification: nothing more
            assert button[-22:] not in "\n".join(ctx.db.iterdump())
    run(go())

def test_writes_paused_is_503_with_its_line(tmp_path):
    ctx.cfg.kill_switch_path.write_text("")
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, button)) == (503, "writes_disabled", True)
            await ctx.notifier.step()
            assert posts[-1]["body"] == "Not sent: answers paused on hera"
    run(go())

def test_the_caps_refusals_carry_notified_false(tmp_path):
    async def go():
        async with client_for(build_app(ctx)) as c:
            big = await c.post("/v1/ha/answer", data=b"x" * (64 * 1024 + 1), headers={SECRET_HEADER: HA_SECRET})
            assert (big.status, (await big.json())["notified"]) == (413, False)
    run(go())
```

`tests/test_ha_intake.py` also holds `test_done_for_now_closes_a_blocking_chat`: `helpers.blocking_chat(ctx)`, run due; its `done` button tapped: 202, the chat `done_for_now` with `Done for now 14:20`, its answers row (`ha`, the `answer_id`) op `done` with `state` `applied` and `lined` `none` in its payload, nothing more posted after two more steps.

`tests/test_app.py`: the three tests at `:50`, `:187` and `:200` keep their 404 for a context with no `ha` (they assert that as they stand). `tests/test_limits.py`: `test_three_refused_ha_answers_in_ten_minutes_trip_the_breaker` (`note_ha_refusal` at 0, 300 and 599 s trips with the cause `ha-refused`; at 0, 300 and 601 it does not; and after the trip and `reset_breaker(now, by="terminal")`, one more refusal does not trip it again).

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_ha_intake.py tests/test_limits.py -q`
Expected: FAIL (`ModuleNotFoundError: No module named 'agent_inbox.api.ha'`).

- [ ] **Step 3: Implement the intake**

The handler runs C7.3's order and stops at the first failure, each failure a `GatewayError` with `extra={"notified": <bool>}`: H1 (exactly one header; `hmac.compare_digest` of the SHA-256 hex of its value's bytes with `cfg.ha.secret_sha256`; a failure is logged `ha.refused` with the code and the listener, calls `notifier.refused("secret", now)` and `switches.note_ha_refusal(now)`, and is not audited); H2 (`request.remote == cfg.ha.host`; `refused("host", now)` and `note_ha_refusal`); the body's shape (the seven keys by C7.3's types; `malformed`); H3 (`refused("user", now)`; no breaker count); the iPhone (`notifier.on()`; `ha_device`); H4 (`ACTION.fullmatch`; a `tag` in `action_data` equal to the action's; the item by its tag, `SELECT id FROM items WHERE tag = ?`); H5 (`nonces.consume`); H6 (the item's `display_digest` against the nonce's row; `item_changed`, with no `note_digest_mismatch`); then `KINDS[row["kind"]]`. The via is `watch` when `cfg.ha.watch_id` is not empty and equals `source_device_id`, else `iphone`. A refusal from H5 on that has a `refusal_line` calls `notifier.send_line` in a transaction of its own; every refusal after H1 writes its `ha-answer` record; `ha_user_id` is recorded only when the offered value matches `[A-Za-z0-9_-]{1,64}`. Accepted: 202 `{"status": "accepted", "answer_id": ..., "notified": false}`, those three keys in that order.

`read`: `check_writes(now)`, `writes._markable(db, item, True, now)`, then in one transaction `writes._mark_read(ctx, item, "ha", now, noise=False)`, the answers row (`ha`, a new UUID, op `read`, `state` `applied`, a payload of `via`, `nonce_sha256` and `ha_user_id`, no hold, no signature), `nonces.void_item`, the item's `ha_arrivals.closed_at` stamped, and the audit record; the bus told. `done`: `check_writes(now)`; the chat by `chats._chat`; one out of the stream is `chats._chat_taken`; then `chats.close_done` and the same row, voiding, stamp and record. Neither spends the rate. Every row of the pseudo device is written by `writes.bind_write` with `hold_id` and `sig` None, which it now stores as NULL (an app's write passes both, as before), takes the `binding_sha256` `writes.binding_sha256("ha", <target>, <the nonce's choice>, <nonce_sha256>)`, and has a receipt, since `answers.receipt` is NOT NULL: the `read` and `done` rows take the receipt `new_receipt("applied", None, None, now)`, and `lined` `none` in their payload from the start, since their outcome sends no line and Task 9's step would else read them again at every step until prune takes them.

- [ ] **Step 4: Implement the `ha-refused` episode**

`Notifier.refused` keeps `{"at": <latest refusal>, "word": <furthest>}` in `meta.ha_refused` and calls `Notices.open("ha-refused", now, what=word)`; the settle is part of the step's upkeep (Task 7 Step 3 (1) and (6)), which runs whether or not the notifier is `on()`, since a refusal comes while the iPhone is revoked too: an upkeep in which `now - at >= 86400` while the episode is open calls `Notices.settle("ha-refused", now, what=word)` and forgets the word.

- [ ] **Step 5: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_ha_intake.py tests/test_app.py tests/test_limits.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

Subject: `gateway: the answer intake's checks H0 to H6, its audit, ha-refused, and Mark read and Done for now from a card`. Paths: `gateway/agent_inbox/api/ha.py gateway/agent_inbox/api/app.py gateway/agent_inbox/api/chats.py gateway/agent_inbox/api/writes.py gateway/agent_inbox/limits.py gateway/agent_inbox/notify/notifier.py gateway/tests/test_ha_intake.py gateway/tests/test_app.py gateway/tests/test_limits.py`.

---

### Task 11a: The pseudo device through the executors and the settles (G-11)

**Files:**
- Modify: `gateway/agent_inbox/receipts.py:29-45` (`writer_of`, `as_write`, `holds_answer`)
- Modify: `gateway/agent_inbox/executors/router.py:673-708` (`_moved`), `:777-794` (`_cut_off_answer`); `gateway/agent_inbox/executors/steward.py:217-257`, `:324-344`, `:345-384`, `:468-478` (the four that read the item's own answer, and `_applied`)
- Modify: `gateway/agent_inbox/withdrawal.py:139-141` (`_close`), `:203-206` and `:292-293` (`call_age`), `:429-430` (the not-applied notice's read), `:925-926` (`_own_hold_pending`), `:941-942` (`_closed_by_reply`): each keys `answers`, or `call_age`, by `receipts.writer_of(answer)` in place of `answer["device_id"]`; and `:844-855` (`_credited`'s winner)
- Modify: `gateway/agent_inbox/executors/discussion.py:118-121` (`ha_event`, `event_of`) and every place there, in `executors/conductor.py` and in `api/chats.py` that the two greps of Step 3 list
- Test: `gateway/tests/test_receipts.py`, `gateway/tests/test_ha_dispatch.py` (new: its first two tests)

**Interfaces:**
- Consumes: `receipts.HA_DEVICE` (Task 9), `record_receipt`, `with_receipt`, `line_receipt`, `reply_of`; `helpers.ha_answer`, `ha_answer_row` (Task 9); the engine's withdrawal and `executors.router.settle_cut_off`; Task 9's outcome lines.
- Produces:
  - `receipts.writer_of(record: dict) -> str | None`: the device under which the store keeps the write that `record`, an item's `answer` or one of John's messages, came from: `ha` when its `by` or its `via` is `ha`, else its `device_id`.
  - `receipts.as_write(answer: dict) -> dict`: an item's own answer as the executors take a write: for `by` `ha`, a copy with `device_id` `ha` and `path` its `via`, so that `reply_of(device_id, path, answer_id)` is `app:ha:<via>:<answer_id>`; any other answer as it is.
  - `receipts.holds_answer(item, device_id, answer_id)` also holds for an HA answer asked for as `ha`: the item's answer matches when `device_id` is its `device_id` or its `writer_of`. `with_receipt`, which goes by it, takes either spelling too.
  - `discussion.ha_event(via: str, answer_id: str) -> str` (`app:ha:<via>:<answer_id>`) and `discussion.event_of(db, message: dict) -> str`: for a message whose `via` is `ha`, `ha_event` with the via that its answers row (`ha`, `message_id`) keeps in its payload; else `app_event(message["device_id"], message["message_id"])`.
  - Every place that keys a row of `answers`, an audit record, an in-flight set or a call's age by an item's own answer or by one of John's messages keys it by `writer_of`. No task after this one reads `answer["device_id"]` or `message["device_id"]` for that.

- [ ] **Step 1: Write the failing tests**

`tests/test_receipts.py`:

```python
def test_an_ha_answer_is_kept_under_the_pseudo_device():
    answer = {"answer_id": "a", "by": "ha", "device_id": None, "via": "watch", "path": "watch"}
    item = {"answer": answer}
    assert writer_of(answer) == "ha" and writer_of({"device_id": "7c1e2b9a40d3", "by": "app"}) == "7c1e2b9a40d3"
    assert writer_of({"via": "ha", "device_id": None}) == "ha" and writer_of({"via": "app", "device_id": "d"}) == "d"
    assert as_write(answer) == {**answer, "device_id": "ha", "path": "watch"}
    assert reply_of(as_write({**answer, "via": "iphone", "path": "notification"})["device_id"], "iphone", "a") == "app:ha:iphone:a"
    assert holds_answer(item, "ha", "a") and holds_answer(item, None, "a") and not holds_answer(item, "7c1e2b9a40d3", "a")
    assert as_write({"by": "app", "device_id": "d", "path": "screen"}) == {"by": "app", "device_id": "d", "path": "screen"}
```

`tests/test_ha_dispatch.py` (new), on `ha_ctx`, with `card(ctx, **fields)` a poll run due with its posted body:

```python
def test_an_ha_answer_that_the_engine_settles_takes_its_receipt_on_its_row_and_says_its_line(tmp_path):
    # an Engine over the context, driven as tests/test_engine_withdraw.py drives
    # test_awaiting_confirmation_becomes_uncertain_after_two_minutes; the card's item `awaiting_confirmation` with
    # ha_answer_row(ctx, item, "awaiting_confirmation", "Sent; the display has not caught up"), and the router row
    # `awaiting_confirmation` with the reply app:ha:iphone:<its answer_id>; two ticks 120 s apart:
    # the item is `uncertain`, its answer's receipt.text "Uncertain: check the session", device_id still None;
    # the answers row (`ha`, <id>) has state `uncertain` (the engine's close keyed it by writer_of);
    # one step of the notifier then posts "Uncertain: check the session" under the item's tag, passive, buttons []

def test_an_ha_answer_cut_off_by_a_stop_is_settled_from_the_row_at_the_start(tmp_path):
    # the item left `sending` with the HA answer and a `calling` router-call record; the router row then reads
    # recorded with reply app:ha:iphone:<id>: executors.router.settle_cut_off(ctx, item, now) leaves it `answered`,
    # its reason "Answered 1 from the iPhone", and the answers row (`ha`, id) `recorded`
```

Each test whose body is given as comments is written out in full by the implementer from those lines: every value in them is an assertion.

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_receipts.py tests/test_ha_dispatch.py -q`
Expected: FAIL (`ImportError: cannot import name 'writer_of'`).

- [ ] **Step 3: Carry the pseudo device through the executors and the settles**

Run `grep -n 'answer\["device_id"\]\|answer\.get("device_id")\|\["answer"\]\["device_id"\]\|own\["device_id"\]\|own\.get("device_id")\|answer = item\["answer"\]' agent_inbox/executors/*.py agent_inbox/withdrawal.py agent_inbox/health.py agent_inbox/api/dialog.py` and `grep -n 'app_event(message\[\|app_event(attempt\.\|app_event(bound\[\|message\["device_id"\]' agent_inbox/executors/*.py agent_inbox/api/chats.py agent_inbox/api/dialog.py`. The rule for each place they list: where the item's own answer, the one an item serves, is turned into the key of an `answers` row, an audit record, an in-flight set or R1's `message`, it goes through `as_write` first (`_cut_off_answer`; the steward executor's `answer_in_call`, `sent_answer` and `settle_cut_off`); `record_receipt`, `call_age` and every `SELECT ... FROM answers WHERE device_id = ?` that is given an item's own answer take `writer_of(answer)` (the six places of `withdrawal.py` in "Files"), and `with_receipt` and `holds_answer` take either spelling; where a message's event is made from the message it is `event_of(db, message)`; and where `message["device_id"]` keys an `answers` row, an audit record or an in-flight set it is `writer_of(message)`. A place where `answer` is the write an executor was handed, whose `device_id` its caller set, changes nothing. The item's own `answer.device_id` and a message's own `device_id` stay null as served. `_moved` and the steward's `_applied` close an item whose answer is `by` `ha` with C1.5's notification variant, `close(..., "answered", "answered", variant=1, key=..., via=VIA_WORDS[...])`, as `withdrawal._credited` does; `_credited`'s winner keeps `device_id` None for `by` `ha`. The steward executor's write for an HA answer carries `signature` None, since `audit_body` takes only a request's signature. A place the greps list in a file that the commit's paths lack is changed by the same rule, and its file is added to the commit and named in its body. No behaviour of an app answer changes: the whole suite still passes.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_receipts.py tests/test_ha_dispatch.py tests/test_answer.py tests/test_steward_answers.py tests/test_reply.py tests/test_discussion_chat.py tests/test_conductor_route.py tests/test_engine_withdraw.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS, the existing suites unchanged.

- [ ] **Step 5: Commit**

Subject: `gateway: the pseudo device ha through the executors, the engine's settles and a message's event`. Paths: `gateway/agent_inbox/receipts.py gateway/agent_inbox/executors/router.py gateway/agent_inbox/executors/steward.py gateway/agent_inbox/executors/discussion.py gateway/agent_inbox/executors/conductor.py gateway/agent_inbox/api/chats.py gateway/agent_inbox/withdrawal.py gateway/tests/test_ha_dispatch.py gateway/tests/test_receipts.py`.

---

### Task 11b: An accepted answer: through R1 or to a steward (G-11)

**Files:**
- Modify: `gateway/agent_inbox/api/ha.py` (`KINDS["answer"]`)
- Test: `gateway/tests/test_ha_dispatch.py`

**Interfaces:**
- Consumes: Task 10's `KINDS`, the consumed nonce's row, `bind_write` with no hold and no signature; Task 11a's `as_write` and `writer_of`; `writes._evidence`, `_check_switches`, `_check_item`, `_already_answered`, `_EXECUTORS`, `_sending_receipt`, `binding_sha256`; `Switches.take_typed`; Task 9's withdrawal and `send_line`.
- Produces:
  - `KINDS["answer"]`.
  - The item's answer for a tap (C7.3): `{"answer_id", "by": "ha", "device_id": None, "via", "path": "watch" | "notification", "choice", "condition": None, "text": None, "given_at": <arrival>, "hold_id": None, "due_at": None, "receipt", "decision": None}`.

- [ ] **Step 1: Write the failing tests**

In `tests/test_ha_dispatch.py`, with the router's launcher faked by `fake_runner` as `tests/test_answer.py` fakes it (`launched` the list of its calls, each with its stdin; on `ha_ctx`'s development context the launcher is called because `<tmp_path>/tmux` is a directory, "Conventions"), `press(body, key)` the id of the posted body's button for `key`, and `tap` as Task 10's:

```python
def test_a_routine_answer_reaches_r1_as_app_ha_with_the_notifications_signature(tmp_path):
    item, body = card(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            reply = await tap(c, press(body, "1"))
            answer_id = (await reply.json())["answer_id"]
            await until(lambda: launched, timeout=60)
            stdin = json.loads(launched[0]["stdin"])
            assert stdin == {"principal": "app", "question_id": "2b3b5c56de32", "text": "1", "expected_label": "File (2) only",
                             "message": f"app:ha:iphone:{answer_id}",
                             "signature": {"ha_nonce_sha256": nonces.hash_of(press(body, "1")[-22:]), "ha_user_id": "devuser",
                                           "ha_source": "iphone"}}
            await until(lambda: get_item(ctx.db, item["id"])["state"] == "answered", timeout=60)
            done = get_item(ctx.db, item["id"])
            assert done["reason"]["text"] == "Answered 1 from the iPhone"
            assert (done["answer"]["by"], done["answer"]["device_id"], done["answer"]["via"], done["answer"]["path"],
                    done["answer"]["hold_id"], done["answer"]["receipt"]["text"]) == ("ha", None, "iphone", "notification",
                                                                                     None, "✓ Recorded")
            row = ctx.db.execute("SELECT * FROM answers WHERE device_id = 'ha'").fetchone()
            assert (row["answer_id"], row["op"], row["state"], row["hold_id"], row["signature"]) == (
                answer_id, "answer", "recorded", None, None)
            assert json.loads(row["payload"])["via"] == "iphone" and ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0
            await ctx.notifier.step()
            assert len(posts) == 1                                          # recorded: nothing more is sent
            # the tapped nonce was used at H5; the other two were voided by the close, not at the acceptance
            assert {r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces")} == {"used", "void"}
    run(go())

def test_the_first_receipt_is_accepted_and_the_item_is_sending_before_r1_is_called(tmp_path):
    item, body = card(ctx)
    # the launcher waits on an asyncio.Event the test holds;
    # after the 202 and before the event is set: state `sending`, receipt.state in ("accepted", "sending"), stream None;
    # the other buttons' nonces are still `unused` (`sending` is no close, C7.9), so a second tap of another button
    # meanwhile passes H5 and is 409 already_answered, notified true, and the line names the phone:
    # "Not sent: already answered from a notification: 1"

def test_a_watch_answer_is_recorded_watch(tmp_path):                        # source_device_id == ha_watch_id
    # message app:ha:watch:<id>, signature.ha_source "watch", answer.path "watch", reason "Answered 1 from the Watch"

def test_an_empty_watch_id_records_every_answer_iphone(tmp_path):           # ha_ctx(tmp_path, watch_id="")
    # source_device_id "" and "dev-watch" both give via "iphone"

def test_a_risky_answer_needs_a_nonce_of_a_destructive_auth_button(tmp_path):
    item, body = card(ctx, kind="yesno", risk=RISKY, options=[option("1", "Yes"), option("2", "No")])
    assert [(b["auth"], b["destructive"]) for b in body["buttons"] if b["kind"] == "answer"] == [(True, True)] * 2
    with txn(ctx.db):                                                       # as if issued for a button without them
        ctx.db.execute("UPDATE ha_nonces SET auth = 0 WHERE choice = '1'")
    # tap "1": 422 risky_needs_unlock, notified true, line "Not sent", nothing launched;
    # tap "2" (auth and destructive): 202, launched once, and the iPhone's risky bucket spent:
    # ctx.switches._risky[ctx.cfg.ha.iphone] holds one token fewer

def test_a_tap_on_an_item_answered_meanwhile_names_the_winner(tmp_path):
    # the item closed `answered_on_discord` after its card, its nonces not yet voided (no step between):
    # 409 already_answered, notified true; after a step the line is "Not sent: already answered on Discord: 2"
    # and the withdrawal's replacement and clear follow it

@pytest.mark.parametrize("fault, code, status", [
    ("needs_pane", "needs_pane", 422), ("disabled", "choice_needs_pane", 422), ("paused_path", "router_drift", 503),
    ("host_down", "host_unreachable", 503), ("target_paused", "target_paused", 503), ("rate", "device_rate", 429)])
def test_each_refusal_of_an_answers_checks_is_notified_true_with_its_line(tmp_path, fault, code, status):
    # each fault set on the context or the item after the card; the tap: (status, code, True); nothing launched;
    # the line is "Not sent: answers paused on hera" for router_drift and "Not sent" for the rest;
    # for `rate`, the iPhone's typed bucket was emptied first (`limits.TYPED_BURST`, 5, calls of
    # `ctx.switches.take_typed(ctx.cfg.ha.iphone, False, now)` at the clock's one moment)

def test_a_stewards_question_takes_its_letter_and_is_applied_from_the_stewards_line(tmp_path):
    # an stq: item of the fixture steward, run due; tap "A": the conductor route's fake send gets "dev-4 A";
    # receipt `sent`, no line posted; then the steward's DECISIONS line: the engine's settle gives `applied`,
    # the item `answered` with "Answered A from the iPhone"; the audit's steward-answer record has device_id "ha"

def test_an_item_that_changes_while_the_evidence_is_read_is_refused(tmp_path):
    # an stq: card of the fixture steward, run due; ctx.sources.stewards wrapped so that, before it returns, it
    # rewrites the item's `ask` in the store (put_item), as a steward's new line would while its files are read;
    # tap "A": (409, "item_changed", True); nothing is typed (the conductor route's fake send has no call);
    # after one step the first body posted after the card is the line "Not sent: the question changed", passive,
    # buttons [], and C7.8's fresh card, with the new ask, follows it; ctx.switches.breaker()["tripped"] is False
```

Each test whose body is given as comments is written out in full by the implementer from those lines: every value in them is an assertion.

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_ha_dispatch.py -q`
Expected: FAIL (each tap of an answer button is 422 `not_answerable`: `KINDS` has no `answer`).

- [ ] **Step 3: Implement `KINDS["answer"]`**

`row, files = await writes._evidence(ctx, item_id)`; then, nothing awaited: the item read again; `item_changed`, with no `note_digest_mismatch`, as at H6, when its `display_digest` is no longer the consumed nonce's `display_digest`, since the item may have changed while the steward's files were read off the loop and the answer would else be typed for words John never saw; `writes._check_switches`; `writes._check_item(ctx, item, {"choice": nonce["choice"], "condition": None, "display_digest": item["display_digest"], "path": "notification", "outbox": False}, row, files, now)`; `risky_needs_unlock` for an item not `routine` whose nonce's row lacks `auth` or `destructive`; `switches.take_typed(cfg.ha.iphone, item["risk"]["level"] == "risky", now)`; then one transaction: the answers row by `bind_write(db, "ha", answer_id, "answer", item_id, binding, None, receipt, payload, None, now)` with `binding` `writes.binding_sha256("ha", item_id, nonce["choice"], nonce["hash"])`, the receipt `new_receipt("accepted", None, None, now)` and a payload of `choice`, `via`, `nonce_sha256`, `ha_user_id`, `given_at` and `path`; the item `sending` with the answer above; the `ha-answer` record. No nonce is voided at the acceptance: `sending` is no close (C7.9), a tap of another button meanwhile is to be 409 `already_answered` and not `nonce_invalid`, and the item's nonces are voided when it closes (Task 9's withdrawal, which voids for an item closed by its own notification too) or when an outcome's line goes out under the tag (`send_line`). Task 10's `read` and `done` keep their `void_item`, since those are closes. Then a task, kept in a set until it ends: under one transaction the item still `sending` with this answer takes `writes._sending_receipt`'s receipt, on the item and on the row; then `writes._EXECUTORS[prefix](ctx, item, write)` with `write` `{"answer_id", "device_id": "ha", "path": via, "choice", "condition": None, "given_at", "outbox": False, "hold_id": None, "signature": {"ha_nonce_sha256", "ha_user_id", "ha_source": via}}`, the signature None for a steward's. An executor's failure is logged `ha.dispatch_failed` by its class; the item is then the engine's to settle, as a cut-off answer is.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_ha_dispatch.py tests/test_ha_intake.py tests/test_answer.py tests/test_steward_answers.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: an accepted answer from a card reaches R1 or its steward under the pseudo device ha`. Paths: `gateway/agent_inbox/api/ha.py gateway/tests/test_ha_dispatch.py`.

---

### Task 11c: An accepted reply: John's message in the chat (G-11)

**Files:**
- Modify: `gateway/agent_inbox/api/ha.py` (`KINDS["reply"]`)
- Test: `gateway/tests/test_ha_dispatch.py`

**Interfaces:**
- Consumes: Task 10's `KINDS`, `bind_write` with no hold and no signature; Task 11a's `discussion.ha_event` and `event_of`, and `writer_of` in the routes; `chats._check_switches`, `_check_chat`, `_ROUTES`; `Switches.take_typed`; `store.put_message`; `model.blank_message`; `turn_key`; `helpers.blocking_chat`; Task 9's `closed_by_own` and outcome lines.
- Produces:
  - `KINDS["reply"]`. The message it stores: `from` `john`, `via` `ha`, `device_id` None, its `message_id` the `answer_id`; its `answers` row (`ha`, `answer_id`), op `message`, target the chat's id, the `via` in its payload.

- [ ] **Step 1: Write the failing tests**

In `tests/test_ha_dispatch.py`:

```python
def test_a_reply_is_johns_message_in_the_chat_by_the_direct_route(tmp_path):
    # helpers.blocking_chat(ctx), run due; its Reply button has auth true;
    # tap with reply_text "do the second one": 202; the stored message is from john, via ha, device_id None,
    # message_id the answer_id, its text as sent; the conductor route's fake send typed exactly that text;
    # the iPhone's typed bucket spent; delivery `sent`: no line after a step, the answers row's `lined` is `none`,
    # and the Done for now nonce of the card is still `unused`: a reply closes nothing;
    # three steps 60 s apart, then the chat closed `done_for_now`, then a step: nothing more was posted

def test_a_reply_by_the_discussion_route_submits_app_ha_as_its_event(tmp_path):
    # the chat's route `discussion` with a binding and R2 in the copy: R2's stdin is
    # {"discussion_id": <binding>, "body": "do the second one", "event_id": f"app:ha:iphone:{answer_id}"}

@pytest.mark.parametrize("text, code", [(None, "empty_text"), ("  ", "empty_text"), ("x" * 4001, "text_too_long"),
                                        ("/clear", "confirm_command"), ("!ls", "confirm_command")])
def test_a_reply_the_app_would_have_to_confirm_is_never_sent_from_a_notification(tmp_path, text, code):
    # 422 with that code, notified true, line "Not sent", nothing typed; to a steward's chat "dev-4 A" is
    # use_answer_bar and "pause" is confirm_control
```

Each test whose body is given as comments is written out in full by the implementer from those lines: every value in them is an assertion.

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_ha_dispatch.py -q`
Expected: FAIL (the tap of a Reply button is 422 `not_answerable`: `KINDS` has no `reply`).

- [ ] **Step 3: Implement `KINDS["reply"]`**

The nonce's item is a chat; `chats._check_switches`; `chats._check_chat(ctx, chat, {"text": reply_text or "", "as_command": False, "confirm": None}, now)`; `take_typed(cfg.ha.iphone, False, now)`; one transaction: John's message (`blank_message(chat_id, answer_id, "john", ts(now))` with `via` `ha`, the text as `_check_chat` returned it, the chat's binding, a `sending` delivery) stored under `turn_key(ha_event(via, answer_id))`; the answers row by `bind_write(db, "ha", answer_id, "message", chat_id, binding, None, receipt, payload, None, now)` with `binding` `writes.binding_sha256("ha", chat_id, "reply", nonce["hash"])`, the receipt `new_receipt("accepted", None, None, now)` and a payload of `route`, `via`, `nonce_sha256` and `ha_user_id`; the `ha-answer` record; then a task, kept in a set until it ends, that awaits `chats._ROUTES[route](ctx, chat, message)`. No nonce is voided at the acceptance, as for an answer (Task 11b): a reply closes nothing, and the chat's other nonces are voided when the chat closes or a line goes out under its tag.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_ha_dispatch.py tests/test_withdraw_ha.py tests/test_reply.py tests/test_discussion_chat.py tests/test_conductor_route.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS, the existing suites unchanged.

- [ ] **Step 5: Commit**

Subject: `gateway: an accepted reply from a card is John's message in the chat, by the chat's route`. Paths: `gateway/agent_inbox/api/ha.py gateway/tests/test_ha_dispatch.py`.

---

### Task 12: Reports, `ha-limit`, `app:ha:` rows, and revoking the iPhone (G-12, G-13)

**Files:**
- Modify: `gateway/agent_inbox/api/ha.py` (`POST /v1/ha/report`), `gateway/agent_inbox/notify/notifier.py` (`limited`, the midnight settle)
- Modify: `gateway/agent_inbox/health.py:668-703` (`_unsigned_answers`) and `:736-820` (`_judged`)
- Modify: `gateway/agent_inbox/pairing.py:228-260` (`revoke_device`), `gateway/agent_inbox/api/roster.py:45-58`, `gateway/agent_inbox/cli.py:297-312`
- Test: `gateway/tests/test_ha_report.py` (new), `gateway/tests/test_unsigned_orders.py`, `gateway/tests/test_pairing.py`

**Interfaces:**
- Consumes: Task 10's H0 to H2; `Sender.note_failed_report`, `sent_today`; `sender.drop_queue`; `Sender.check_down`, `outage`, `down_since`; `nonces.void_all`; `store.set_notified`; the step's upkeep (Task 7); `health._qna_ids`.
- Produces:
  - `POST /v1/ha/report`: 200 `{"ok": true}`; its refusals carry no `notified`.
  - `Notifier.limited(self, now: float) -> None`: C7.4's `ha-limit`: the first of a UTC day opens `pipe:ha-limit:<n>` with `n` the day's `sent_today` then; later ones that day change nothing; and the step's upkeep (Task 7 Step 3 (1) and (6)), on or off, settles it in the first step past midnight UTC.
  - `pairing.revoke_device(..., ha_iphone: str | None = None)`: when the device revoked is `ha_iphone`, in the revoking transaction, every unused nonce voided (`nonces.void_all`) and every row of `ha_queue` dropped by `sender.drop_queue(db, now)`, which writes one `ha-notify` record with the result `dropped` for each, as C7.7 has for a body dropped unposted.
  - An open `ha-down` ends when the notifier is off (rulings-2c.md, 13; C7.7): in a step with the notifier off (no configuration, or the iPhone not an active device), the step's upkeep clears `pipe:ha-down:<n>` once no failed report is inside its 600 s, whatever went unaccepted before; from then `Sender.outage()` is false and `down_since` is `None`, and a later turning on starts clean. `ha-unsent` is left as it is: John reads it.
  - `_judged` reads an `app:ha:<via>:<answer_id>` reply as signed when `answers` holds (`ha`, `<answer_id>`), op `answer`, whose target is that row's item: `qna:<row>`, or the form's item that showed the row as its current step (`_qna_ids`), as an app's answer is judged.

- [ ] **Step 1: Write the failing tests**

`tests/test_ha_report.py`, with `report(c, kind, detail="", tag=None, **over)` posting C7.4's body with the secret header:

```python
def test_a_reports_checks_are_the_intakes_first_ones(tmp_path):
    async def go():
        async with client_for(build_app(ctx)) as c:
            ok = await report(c, "invalid_call", "refused: title, button 2", item["tag"])
            assert (ok.status, await ok.json()) == (200, {"ok": True})
            wrong = await report(c, "notify_failed", headers={SECRET_HEADER: "wrong"})
            assert wrong.status == 401 and "notified" not in await wrong.json()
            for bad in ({"v": 2}, {"kind": "other"}, {"detail": "x" * 301}, {"detail": None}, {"tag": "XYZ"}):
                refused = await report(c, "notify_failed", **bad)
                assert (refused.status, (await refused.json())["error"]["code"]) == (400, "malformed")
    run(go())
    assert get_item(ctx.db, "pipe:ha-refused:1")["ask"] == "Notification answer refused: secret"
    assert ctx.switches.breaker()["tripped"] is False                       # a refused report counts nothing
    assert notification(ctx.db, item["tag"])["result"] == "failed" and get_item(ctx.db, item["id"])["notified"]["result"] == "failed"
    assert [json.loads(r["body"])["kind"] for r in ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-report'")] == ["invalid_call"]

def test_revoking_the_iphone_ends_an_open_ha_down(tmp_path):
    # ha_ctx with `refuse` as the post; one poll due and unaccepted through 120 s: pipe:ha-down:1 is open and
    # health's notifier.state is `down`. Revoke the iPhone (pairing.revoke_device(..., ha_iphone=<its id>)): the queue is
    # empty. One step (the notifier is now off): pipe:ha-down:1 is cleared, sender.outage() is False,
    # sender.down_since(now) is None, and notifier.state is `off` with `since` null. A failed report 10 s before the
    # revocation keeps the notice through its 600 s and no longer.

def test_an_invalid_call_is_logged_by_the_names_of_its_fields_and_no_text(tmp_path, caplog):
    # "refused: title, button 2" logs two ha.invalid_call lines, field "title" and "button_2", each with the tag;
    # "refused: title, <script>", "anything else" and "timeout" (a word that logrule would print as it stands) each
    # log one line with the detail's length and sha256 and no word of it: "timeout" is nowhere in caplog.text

@pytest.mark.parametrize("kind, detail, raised", [
    ("rate_limited", "Rate limit exceeded sending notification to iPhone", "ha-limit"),
    ("rate_limited", "RATE LIMIT hit", "ha-limit"), ("rate_limited", "Timeout sending to device", "ha-down"),
    ("rate_limited", "", "ha-down"), ("notify_failed", "rate limit", "ha-down"), ("invalid_call", "refused: body", None)])
def test_how_each_kind_is_read(tmp_path, kind, detail, raised):
    # after the report and one step: the open checks among ha-limit and ha-down are {raised} or none;
    # for ha-down, notifier.health()["state"] == "down" with `since` the report's arrival, and 600 s on it is "ok"

def test_ha_limit_is_one_episode_a_utc_day_and_changes_nothing_in_what_is_sent(tmp_path):
    # the day's count set to 37; a rate-limit report: pipe:ha-limit:1 asks "Home Assistant's limit: 37 of 500 today";
    # a second report that day with the count at 40 leaves the ask at 37 and raises no second notice;
    # the mode is still "normal" and a poll run due still gets its own card; ha-limit itself is posted to
    # Home Assistant as a time-sensitive notice, and ha-down never is;
    # one step past CTX_NOW + 5990: the notice is still in the stream, its `checks` row closed;
    # a report the next day opens pipe:ha-limit:2

def test_a_report_is_taken_while_the_iphone_is_not_active(tmp_path):
    # the iPhone revoked: a report is 200 and raises ha-down as before
```

`tests/test_unsigned_orders.py`:

```python
def test_an_app_ha_row_is_the_gateways_own_only_when_it_holds_that_answer(tmp_path):
    # a router row for qna:2b3b5c56de32 with reply app:ha:watch:<id>: with the answers row (`ha`, <id>) targeting
    # that item, no notice; with none, or one whose target is another item, pipe:answer-unsigned:1 asks
    # "An answer was recorded in your Watch's name that it did not send";
    # a form's second tab, answered from a notification under the form's item id (the item of its first tab,
    # which showed the row as its current step), raises no notice
```

`tests/test_pairing.py`:

```python
def test_revoking_the_iphone_voids_every_nonce_and_stops_the_notifier(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    ipad = enrol(ctx, 3, 4)
    item = poll(ctx); run(ctx.notifier.step()); ctx.clock.t += 20; run(ctx.notifier.step())
    with txn(ctx.db):
        ctx.notifier.sender.enqueue(item["tag"], "item", ctx.clock.now(), level="passive")
        ctx.notifier.sender.enqueue("52594a91128aeb51", "summary", ctx.clock.now())
        ctx.notifier.sender.enqueue("52594a91128aeb51", "clear", ctx.clock.now())
    revoke_device(ctx.db, ipad, "terminal", ctx.clock.now(), ha_iphone=ctx.cfg.ha.iphone)
    assert {r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces")} == {"unused"}   # no other device's
    assert ctx.db.execute("SELECT COUNT(*) FROM ha_queue").fetchone()[0] == 3
    revoke_device(ctx.db, ctx.cfg.ha.iphone, "terminal", ctx.clock.now(), ha_iphone=ctx.cfg.ha.iphone)
    assert {r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces")} == {"void"}
    assert ctx.db.execute("SELECT COUNT(*) FROM ha_queue").fetchone()[0] == 0
    records = [json.loads(r["body"]) for r in ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-notify' ORDER BY seq")]
    assert [(r["what"], r["result"]) for r in records] == [("item", "sent"), ("item", "dropped"), ("summary", "dropped"),
                                                           ("clear", "dropped")]     # each body dropped is a record
    n = len(posts)
    poll(ctx, item_id="qna:aaaaaaaaaaaa"); run(ctx.notifier.step()); ctx.clock.t += 30; run(ctx.notifier.step())
    assert len(posts) == n and ctx.notifier.health(ctx.clock.now())["state"] == "off"
```

and `test_the_api_and_the_cli_revoke_pass_the_iphone`: `POST /v1/devices/{iphone}/revoke` signed by the iPad's roster key, and `agent-inbox --env dev --state-dir <tmp> revoke <iphone>` over a `gateway.toml` with the five keys, each leave every nonce `void`.

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_ha_report.py tests/test_unsigned_orders.py tests/test_pairing.py -q`
Expected: FAIL (404 for `/v1/ha/report`; `revoke_device() got an unexpected keyword argument 'ha_iphone'`).

- [ ] **Step 3: Implement the report, `limited`, the `app:ha:` reading and the revocation**

The report shares the intake's H1 and H2 (a failure raises `ha-refused` and counts nothing toward the breaker), then the body's shape: `v` 1, `kind` one of the three, `detail` a string of at most 300 characters, `tag` 16 hex or null. `rate_limited` whose detail holds `rate limit`, compared with `casefold`, is `notifier.limited(now)`; any other `rate_limited` and `notify_failed` are `sender.note_failed_report(now)`; `invalid_call` logs as C7.4 says, the names it accepts being `call`, `v`, `tag`, `keys`, `op`, `title`, `body`, `level`, `group`, `url`, `action_data`, `buttons` and `button 1` to `button 4`, and turns the `notifications` row of its tag `failed` (`set_notified(..., result="failed")`). A detail in any other form, and the detail of every other kind, is passed to `log_event` as `detail.encode()`: `logrule` prints a string that has a code's form (`timeout`) as it stands, and bytes always by their length and SHA-256. Each report taken is one `ha-report` record with `kind` and `tag`. `Notifier.limited`'s midnight settle joins the step's upkeep. `revoke_device` imports `notify.nonces` and `notify.sender` inside the function, calls `void_all` and `drop_queue` in its own transaction, and logs nothing of them. The API's revoke passes `ha_iphone=ctx.cfg.ha.iphone` when there is a configuration, and the CLI's the same from its `cfg`.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_ha_report.py tests/test_unsigned_orders.py tests/test_pairing.py tests/test_health.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS. `tests/test_unsigned_orders.py`'s existing test that every `app:ha:` reply raises the notice is amended to the new rule and named in the commit's body.

- [ ] **Step 5: Commit**

Subject: `gateway: Home Assistant's reports, ha-limit, app:ha rows judged by the answers held, and the iPhone's revocation`. Paths: `gateway/agent_inbox/api/ha.py gateway/agent_inbox/notify/notifier.py gateway/agent_inbox/health.py gateway/agent_inbox/pairing.py gateway/agent_inbox/api/roster.py gateway/agent_inbox/cli.py gateway/tests/test_ha_report.py gateway/tests/test_unsigned_orders.py gateway/tests/test_pairing.py`.

---

### Task 13a: The development fleet's fake Home Assistant and its tap (G-14)

**Files:**
- Create: `gateway/agent_inbox/devfleet/fakeha.py`
- Modify: `gateway/agent_inbox/cli.py:849-853` (two commands before `dev-fleet status`). `dev-fleet reset` (`cli.dev_fleet_reset`, `:835-846`) needs no change: it removes `<state>/fleet` whole, the fake's record with it, and the two files are the state directory's own.
- Test: `gateway/tests/test_fakeha.py` (new)

**Interfaces:**
- Consumes: `hapackage.problems`; `fleet._development`, `FleetError`; `config.replace_file`; the gateway's `ca.pem` in `cfg.tls_dir`.
- Produces:
  - `fakeha.PORT = 7445`, `fakeha.USER = "devuser"`, `fakeha.WATCH = "dev-watch"`, `fakeha.IPHONE = "dev-iphone"`.
  - `fakeha.prepare(cfg: Config) -> tuple[str, str]`: makes `ha-secret` and `ha-webhook-url` in the state directory, mode 0600, each only where it is absent, a file that is there being kept and read, and returns the secret and the address; `fakeha.toml_lines(cfg) -> list[str]`: the six lines C4.6 names, `ha_iphone` as `ha_iphone = "<the paired iPhone's device id>"`.
  - `fakeha.app(cfg: Config, report: Callable[[dict], Awaitable[None]]) -> web.Application`: the webhook; `async fakeha.serve(cfg) -> None`.
  - `fakeha.record(cfg, entry: dict) -> None` and `fakeha.calls(cfg) -> list[dict]`: `<state>/fleet/ha/calls.jsonl`.
  - `fakeha.standing(cfg) -> dict[str, dict]`: the phone, by tag, read from the record as C4.6 says.
  - `async fakeha.tap(cfg, tag: str, button: str, *, text: str | None = None, watch: bool = False, unlocked: bool = False, stale: bool = False, action: str | None = None, user: str | None = USER, secret: str | None = None, post=None) -> tuple[int | None, dict | None, str | None]`: the status (None for no response, 0 for a tap that posts nothing), the response and the automation's fallback line; `post` is the tests' way to reach a `TestClient`.
  - `async fakeha.report(cfg, kind: str, detail: str = "", post=None) -> int`.
  - `agent-inbox --env dev dev-fleet ha` and `agent-inbox --env dev dev-fleet tap [<tag> <button>] [--text T] [--watch] [--unlocked] [--stale] [--action A] [--user U | --no-user] [--secret S] [--report KIND [--detail D]]`, with C4.6's output and exits.

- [ ] **Step 1: Write the failing tests**

`tests/test_fakeha.py`: the fake served by `client_for(fakeha.app(cfg, report=reports.append))` over `cfg = make_ctx(tmp_path, "dev").cfg`, a development configuration of the test's own that reads nothing of production and takes no commit from the live conductor's git objects (`helpers.dev_config` with no commit reads production's store for the approved copy and skips the test where there is none, so that a pass would prove nothing of the fake):

```python
def test_a_fleet_reset_forgets_the_phone_and_keeps_the_two_files(tmp_path):
    secret, address = fakeha.prepare(cfg)
    fakeha.record(cfg, {"at": "2026-11-07T22:20:10.000Z", "call": json.loads(contract_blocks("7.2")[0]), "problems": []})
    assert len(fakeha.calls(cfg)) == 1 and list(fakeha.standing(cfg)) == ["2805c8d5d9dfcc11"]
    shutil.rmtree(cfg.state_dir / "fleet")       # what `dev-fleet reset` removes (cli.dev_fleet_reset); no fleet is started here
    assert fakeha.calls(cfg) == [] and fakeha.standing(cfg) == {}
    assert fakeha.prepare(cfg) == (secret, address)                         # the state directory's own two files stay

def test_prepare_makes_the_two_files_once_and_prints_the_six_lines(tmp_path):
    secret, address = fakeha.prepare(cfg)
    assert (secret, address) == fakeha.prepare(cfg) and len(secret) == 43
    assert re.fullmatch(r"http://127\.0\.0\.1:7445/api/webhook/[A-Za-z0-9_-]{32,}", address)
    assert stat.S_IMODE((cfg.state_dir / "ha-secret").stat().st_mode) == 0o600 == stat.S_IMODE(
        (cfg.state_dir / "ha-webhook-url").stat().st_mode)
    assert fakeha.toml_lines(cfg) == ['ha_host = "127.0.0.1"', f'ha_secret_sha256 = "{hashlib.sha256(secret.encode()).hexdigest()}"',
                                      'ha_user_id = "devuser"', 'ha_watch_id = "dev-watch"', "ha_webhook_http = true",
                                      'ha_iphone = "<the paired iPhone\'s device id>"']

def test_the_webhook_takes_what_the_script_takes_records_it_and_reports_the_rest(tmp_path):
    # POST of C7.2's example to its id: 200, one calls.jsonl line {"at", "call": <the body>, "problems": []}, no report;
    # the same with "title": "a\tb": 200, recorded with problems ["title"], one invalid_call report
    # {"v": 1, "kind": "invalid_call", "detail": "refused: title", "tag": "2805c8d5d9dfcc11"}, and nothing stands;
    # a body that is no JSON object: recorded with call None and problems ["call"]; a GET: 405; another id: 200, unrecorded

def test_the_phone_is_read_from_the_record(tmp_path):
    # a notify stands under its tag; a newer notify under the tag replaces it; a clear removes it;
    # a tap of a button other than Open removes it; a replacement (buttons []) stands with none to tap

def test_a_tap_posts_what_the_answer_automation_would(tmp_path):
    # tap(tag, "1") posts to /v1/ha/answer the header X-Agent-Inbox-Secret from ha-secret and exactly the seven keys:
    # {"v": 1, "action": <button 1's id>, "reply_text": None, "action_data": {"tag": tag}, "user_id": "devuser",
    #  "source_device_id": "dev-iphone", "source_device_name": "Dev iPhone"}; --watch gives "dev-watch" and "Dev Watch";
    # later posts nothing and returns (0, None, None); open posts nothing; an auth button without unlocked raises
    # FleetError("needs unlock"); no_user sends user_id None; stale taps a button of a body since replaced

@pytest.mark.parametrize("status, body, fallback", [
    (202, {"status": "accepted", "answer_id": "x", "notified": False}, None),
    (409, {"error": {"code": "nonce_used"}, "notified": True}, None),
    (503, {"error": {"code": "writes_disabled"}, "notified": True}, None),
    (403, {"error": {"code": "ha_user"}, "notified": False}, "Not sent: hera refused the answer"),
    (404, {"error": {"code": "not_found"}}, "Not sent: hera refused the answer"),
    (500, {"error": {"code": "internal"}}, "Not sent: hera did not answer"),
    (None, None, "Not sent: hera did not answer")])
def test_the_tap_applies_the_automations_rule_to_the_response(tmp_path, status, body, fallback):
    # the fallback is returned and, when not None, recorded as the passive, buttonless notification standing under the tag
```

Each test whose body is given as comments is written out in full from those lines: every value in them is an assertion.

- [ ] **Step 2: Run them and see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_fakeha.py -q`
Expected: FAIL (`ModuleNotFoundError: No module named 'agent_inbox.devfleet.fakeha'`).

- [ ] **Step 3: Implement `fakeha.py` and the two commands**

Every entry begins with `fleet._development(cfg)`. `tap` reads the standing notification, or with `stale` the newest recorded body under the tag that carried the button; builds the body; posts with `aiohttp.ClientSession` to `https://<cfg.lan>:<cfg.port>/v1/ha/answer` verifying against `cfg.tls_dir / "ca.pem"`, or through `post`; applies C7.3's rule (`None` or a status of 500 or more without `notified` true: `Not sent: hera did not answer`; 400 to 499 with `notified` false or absent: `Not sent: hera refused the answer`); records the tap. `dev-fleet tap` with no arguments lists what stands: each tag, level, title, body and buttons. `dev-fleet ha` prints the six lines, then serves until Ctrl-C; without `jinja2`, PyYAML or the package file it says so on stderr and exits 1.

- [ ] **Step 4: Run them and see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_fakeha.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

Subject: `gateway: the development fleet's fake Home Assistant and its tap`. Paths: `gateway/agent_inbox/devfleet/fakeha.py gateway/agent_inbox/cli.py gateway/tests/test_fakeha.py`.

---

### Task 13b: Every path of ruling 8 end to end against the fake, and one through the approved copy (G-14)

**Files:**
- Test: `gateway/tests/test_e2e_ha.py` (new), `gateway/tests/test_devfleet.py` (one `hera` test)

**Interfaces:**
- Consumes: Tasks 2 to 13a whole: `helpers.ha_ctx`, `blocking_chat`; `fakeha.prepare`, `app`, `tap`, `report`, `standing`, `calls`; `build_app`; `fake_runner`; `helpers.dialog_config`, `DIALOG_COMMIT_ENV`.
- Produces: no code. A test here that fails names a defect in the task that owns the code it runs.

- [ ] **Step 1: Write the tests**

`tests/test_e2e_ha.py` joins the gateway and the fake with nothing faked between them, on `ctx, _ = ha_ctx(tmp_path)`. The set-up reconciles the two secrets and the two addresses, which each side would else make for itself: the test writes `ha-secret` in the state directory holding `HA_SECRET`, mode 0600, before `fakeha.prepare(ctx.cfg)`, which keeps a file that is there, so that the fake's taps carry the secret whose hash `ha_ctx` configured; and `ctx.notifier.sender.post` posts each body to the fake's `TestClient` (`client_for(fakeha.app(ctx.cfg, report=...))`) at the path of the address that `prepare` returned. `fakeha.tap(..., post=<the gateway's TestClient>)` reaches `build_app(ctx)`; the router's launcher is `fake_runner`'s. One test for each path of ruling 8, each asserting what stands on the phone (`fakeha.standing`) and what the store holds:

```python
def test_a_routine_answer_end_to_end(tmp_path):
    # a blocking poll falls due; the fake validates the body (problems []) and it stands with four buttons;
    # tap "1": 202; R1's stdin carries app:ha:iphone:<answer_id>; the item is answered "Answered 1 from the iPhone";
    # nothing stands under the tag (the tap removed the card) and nothing more was posted

def test_a_risky_answers_two_steps_and_its_auth(tmp_path):
    # a risky yes/no: the card is Later, No, Yes, Open, the answers auth and destructive; tap "1" without unlocked
    # raises "needs unlock" and posts nothing; with unlocked: 202 and R1 called once

def test_later_sends_nothing(tmp_path):
    # tap "later": no call reaches the gateway; the item is open; its nonces unused

def test_a_reply_and_done_for_now_end_to_end(tmp_path):
    # helpers.blocking_chat(ctx), a stored chat whose blocking.value the test sets (C4.6): the card is Later, Reply,
    # Done for now, Open; tap "reply" with text and unlocked: the direct route's fake types the text, and the chat
    # stays open; helpers.blocking_chat(ctx, session=NIX), tap "done": done_for_now, and nothing more is posted

def test_a_withdrawals_replacement_and_clear(tmp_path):
    # the poll answered in the pane after its card: the fake records the passive buttonless replacement
    # "Answered in the pane: 2 · 14:21" then the clear; nothing stands under the tag

def test_a_voided_nonce(tmp_path):
    # after that withdrawal, tap "1" with stale: 409 nonce_invalid, notified true, and "Not sent" stands under the tag

@pytest.mark.parametrize("how, status, code, line", [
    ("secret", 401, "ha_secret", "Not sent: hera refused the answer"),
    ("host", 403, "ha_source", "Not sent: hera refused the answer"),
    ("user", 403, "ha_user", "Not sent: hera refused the answer"),
    ("no_user", 403, "ha_user", "Not sent: hera refused the answer"),
    ("revoked", 403, "ha_device", "Not sent: hera refused the answer"),
    ("action", 400, "ha_action", "Not sent: hera refused the answer"),
    ("unknown_tag", 404, "unknown_tag", "Not sent: hera refused the answer"),
    ("replay", 409, "nonce_used", None),
    ("expired", 409, "nonce_expired", "Not sent"),
    ("changed", 409, "item_changed", "Not sent: the question changed"),
    ("answered", 409, "already_answered", "Not sent: already answered on Discord: 2"),
    ("paused", 503, "writes_disabled", "Not sent: answers paused on hera"),
    ("unlock", 422, "risky_needs_unlock", "Not sent"),
    ("needs_pane", 422, "needs_pane", "Not sent")])
def test_each_refusal_end_to_end(tmp_path, how, status, code, line):
    # each fault arranged as its Task 10 or 11b test arranges it; the tap's status and code; one step of the notifier;
    # `line` is the body of the first notify the fake then records under the tag, the gateway's or the automation's
    # own fallback (None: none is recorded)

def test_a_report_shows_ha_limit_and_ha_down(tmp_path):
    # fakeha.report(cfg, "rate_limited", "Rate limit exceeded sending notification to Dev iPhone") opens ha-limit;
    # fakeha.report(cfg, "notify_failed") makes notifier.state "down"

def test_stopping_the_fake_is_home_assistant_unreachable(tmp_path):
    # with sender.post refusing "connect": 120 s on, ha-down; restored: the summary arrives and ha-down clears
```

Each test whose body is given as comments is written out in full from those lines: every value in them is an assertion.

`tests/test_devfleet.py` gains, marked `hera` and `needs_r1r2`: `test_a_menu_is_answered_from_its_card_through_the_approved_copy`. It runs on `dialog_config(tmp_path)`, as `tests/test_e2e_dialog.py` does, and so skips while `AGENT_INBOX_DIALOG_COMMIT` is unset: `dev_config(tmp_path)` with no commit would read production's store and skip where hera has none. The copy it approves must carry R1 with the notification's form (C8.2), which R1's own commit does. `dialog_config`'s `gateway.toml` has no `ha_` key, so the test gives the built context its notifier as `ha_ctx` gives one: an enrolled iPhone, `cfg.ha` with the test secret's hash, `ha_on_since`, and `Notifier(ctx, hook, post=<the fake's TestClient>)`, with `ha-secret` written as in `tests/test_e2e_ha.py`. Then: the fixture menu registered, the engine ticked until its poll is stored, the notifier stepped past the debounce; `fakeha.tap(tag, "1", post=<the gateway's TestClient>)`; the approved copy's router row reads `recorded` with a reply `app:ha:iphone:<answer_id>`, and the fake's record holds the one card and nothing after it. The fleet is brought down in the test's own `finally` (`fleet.down`).

- [ ] **Step 2: Run them**

Run: `.venv/bin/python -m pytest -W error tests/test_e2e_ha.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera' && AGENT_INBOX_DIALOG_COMMIT=<id> env -u TMUX .venv/bin/python -m pytest -W error -m hera tests/test_devfleet.py -q -rs`, with `<id>` the director's commit that the dialog's end-to-end tests run on, by its full id (R1's own, `38a1822cd22d4762d20dd04d98e71a5d5d1d2a85`, serves).
Expected: PASS, and `-rs` lists no skip of `test_a_menu_is_answered_from_its_card_through_the_approved_copy`. These tests join what Tasks 2 to 13a built, so none is expected to fail first; a skip of the `hera` test is not a pass.

- [ ] **Step 3: Mend what a failure names**

A failure is a defect in the task that owns the code it ran, never a reason to change the expectation: mend it in that task's module, add beside that task's own tests the unit test that would have caught it, see both pass, and name the defect in this commit's body. With no failure this step changes nothing.

- [ ] **Step 4: Commit**

Subject: `gateway: every path of the notifier end to end against the fake Home Assistant, and one through the approved copy`. Paths: `gateway/tests/test_e2e_ha.py gateway/tests/test_devfleet.py`, with whatever Step 3 mended.

---

### Task 13c: The notifier's READMEs (G-14, H-1's note)

**Files:**
- Modify: `gateway/README.md` (a section `## Notifications through Home Assistant` after "When a device is lost"; in "The development gateway", `### The fake Home Assistant`), `homeassistant/README.md:211-237` (step 9, and a note under "Tests")

**Interfaces:**
- Consumes: what Tasks 3, 12 and 13a built, by name: the seven keys, the keychain item, `agent-inbox revoke`, `dev-fleet ha` and `dev-fleet tap`.
- Produces: the two sections and the note. No code, and no command of the sections is run by the build.

- [ ] **Step 1: Write the READMEs**

`gateway/README.md`, `## Notifications through Home Assistant`, for John, in this order: (1) what it is and that it is off until `gateway.toml` holds the five keys; (2) what he does first, each his own act: the package's steps 1 to 8 (`homeassistant/README.md`); the six by-hand tests of design §16.2, listed by name (text input on the Watch; a background button while Home Assistant is unreachable; Double Tap with Later first and what an `authenticationRequired` button does on the Watch; a custom-scheme `uri` from the Lock Screen and on the Watch; Local Push on a home SSID and the relay's fallback after 10 s; time-sensitive breaking through his Focus modes and active waiting behind them), with one line on what each settles in the gateway; (3) the two-week gate of §16.2: the figures come from `agent-inbox report`, the gate is his to keep or to waive, and the build did not wait for it; (4) what he configures, as a table: the five keys with where each value comes from (the `sha256` command of the package's step 9 for `ha_secret_sha256`; his Home Assistant profile for `ha_user_id`; the Watch's `sourceDeviceID` from the by-hand tests, or `""`; for `ha_iphone` the id that `agent-inbox pair` printed for the iPhone, `paired <device id>`, since the command line has no roster listing), the keychain item (`security add-generic-password -s agent-inbox-ha-webhook -a agent-inbox -w` typed by him, with `/usr/bin/security` on its access list, as the tag key's is), and the transport he chooses: `https` with `ha_webhook_pin` (the `openssl` line that prints the SPKI's SHA-256), `https` verified by Python's authorities, or `http` with `ha_webhook_http = true`, with the risk said in so many words: the webhook's id is a bearer secret, and it and every nonce then cross the LAN in the clear; (5) turning it on: restart the gateway; what was already in the stream never notifies; `notifier.state` reads `ok`; (6) what he sees when it fails: the four `ha-` notices and the freshness line's three segments; (7) losing the iPhone: revoking it voids every nonce and stops the notifier until `ha_iphone` names a new one and the gateway restarts; (8) turning it off: remove the keys and restart. No command in the section is run by the build.

In "The development gateway", `### The fake Home Assistant`: the two commands, the two files, the six lines, how a tap is made, what `--unlocked`, `--stale`, `--watch`, `--action`, `--user`, `--no-user`, `--secret` and `--report` are for, that stopping `dev-fleet ha` is Home Assistant unreachable, that a blocking card waits while the app is in front and was touched within 60 s (presence), and what the running fleet cannot show: C4.6's last bullet, and, since only `dev-menu` and `dev-permission` ask, each with fixed words, no changed item, no burst past five, no blocking Positron item and none that does not fit, which the gateway's tests show.

`homeassistant/README.md`: step 9 now names the five keys and the keychain item of C7.6 where it said that slice 2's setup would say where each goes; and under "Tests", H-1's note: the package is unchanged in phase 2C; if the by-hand tests of §16.2 show other event fields than `sourceDeviceID` and `sourceDeviceName`, no `reply_text` on the Watch, or another log name for a failed notify, the package's answer automation and its notify-failures automation are what change, with `homeassistant/tests/test_ha_package.py`'s vectors, and the gateway's `ha_watch_id` and C7.4's reading of a report are the two places that follow.

- [ ] **Step 2: Check them**

Run, from `gateway/`: `for k in ha_host ha_secret_sha256 ha_user_id ha_watch_id ha_iphone ha_webhook_pin ha_webhook_http agent-inbox-ha-webhook 'dev-fleet ha' 'dev-fleet tap' ha-secret ha-webhook-url; do grep -q -- "$k" README.md || echo "missing: $k"; done; (cd .. && python3 -I -m unittest discover -s homeassistant/tests) && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: no `missing:` line; the package's own tests and the suite PASS, the package being unchanged.

- [ ] **Step 3: Commit**

Subject: `gateway: the notifier's READMEs: what John does first, what he configures, and the fake Home Assistant`. Paths: `gateway/README.md homeassistant/README.md`.

---

### Task 14: The app's freshness segment for a limited notifier (A-1)

**Files:**
- Modify: `app/AgentInboxCore/Sources/AgentInboxCore/Lines.swift:654-660` (after `notificationsDown`), `app/AgentInboxCore/Sources/AgentInboxCore/Stream/Freshness.swift:40-41` (`SegmentKind`), `:72-75`
- Create: `app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/notifier-limited.json`
- Test: `app/AgentInboxCore/Tests/AgentInboxCoreTests/FreshnessAndBuildContractTests.swift`, `app/AgentInboxUITests/SideUITests.swift`

**Interfaces:**
- Consumes: `NotifierInfo` (`state`, `sentToday`, `limit`, `mode`); `FreshnessLine.kindedSegments`.
- Produces (Appendix A's row):
  - `Lines.notificationsLimited(mode: String, sent: Int, limit: Int) -> String?`: `Notifications limited to summaries: {n} of {limit} today` for `summaries`, `Notifications limited to health notices: {n} of {limit} today` for `health_only`, `nil` for any other mode.
  - `FreshnessLine.SegmentKind.notificationsLimited`, after `.notificationsDown` and before `.buildExpires` (C10.2's order).

- [ ] **Step 1: Write the failing test**

In `FreshnessAndBuildContractTests`, beside `notificationsDownOnlyWhileDownAndAtTheTimeInTheZone`, with a helper `limited(_ state: String, _ mode: String, sent: Int = 312, limit: Int = 500)` giving the `"notifier": {...}` fragment:

```swift
@Test func notificationsLimitedOnlyWhileOkAndInALimitedMode() throws {
    #expect(others(health: try health(limited("ok", "summaries"))) == ["Notifications limited to summaries: 312 of 500 today"])
    #expect(others(health: try health(limited("ok", "health_only", sent: 451)))
        == ["Notifications limited to health notices: 451 of 500 today"])
    #expect(others(health: try health(limited("ok", "summaries", sent: 300, limit: 480)))
        == ["Notifications limited to summaries: 300 of 480 today"])                    // {limit} is notifier.limit
    for (state, mode) in [("ok", "normal"), ("off", "summaries"), ("down", "health_only"), ("ok", "Summaries"), ("ok", "")] {
        let segments = others(health: try health(limited(state, mode)))
        #expect(!segments.contains { $0.hasPrefix("Notifications limited") }, "\(state) \(mode)")
    }
    #expect(Lines.notificationsLimited(mode: "summaries", sent: 312, limit: 500) == "Notifications limited to summaries: 312 of 500 today")
    #expect(Lines.notificationsLimited(mode: "normal", sent: 0, limit: 500) == nil)
}
```

and in `SideUITests`, a test `testALimitedNotifierShowsInTheFreshnessLine` that launches with `-AIFixture notifier-limited -AIFixtureNow 2026-11-07T22:20:05.000Z`, waits for the row `qna:2b3b5c56de32`, and has the one line:

```swift
XCTAssertEqual(app.buttons["freshness"].label, "Live · synced 0 s ago · clio unreachable 1h · Notifications limited to summaries: 312 of 500 today")
```

- [ ] **Step 2: Run** `swift test --package-path app/AgentInboxCore --filter FreshnessAndBuildContractTests`. Expected: FAIL to compile, `type 'Lines' has no member 'notificationsLimited'`.

- [ ] **Step 3: Implement**

`Lines.notificationsLimited` under `// MARK: The freshness line`, its doc comment naming C10.2 and CC-66. In `kindedSegments`, after the `down` segment: `if let notifier = health?.notifier, notifier.state == "ok", let text = Lines.notificationsLimited(mode: notifier.mode, sent: notifier.sentToday, limit: notifier.limit)`, a segment of the new kind. `notifier-limited.json` is `stream-basic.json` whole with one value changed: `health.notifier` is `{"state": "ok", "since": null, "sent_today": 312, "limit": 500, "mode": "summaries"}`. The doc comment of `FreshnessLine.segments` gains the segment in its place.

- [ ] **Step 4: Run** `swift test --package-path app/AgentInboxCore`, then `cd app && xcodebuild test -scheme AgentInbox -destination 'platform=iOS Simulator,name=iPhone 17,OS=26.4.1' -only-testing:AgentInboxUITests/SideUITests/testALimitedNotifierShowsInTheFreshnessLine`. Expected: PASS, and `** TEST SUCCEEDED **`; no other suite's expectation changes, since no other fixture's notifier is limited.

- [ ] **Step 5: Commit**

Subject: `app: the freshness line says when notifications are limited to summaries or to health notices`. Paths: `app/AgentInboxCore/Sources/AgentInboxCore/Lines.swift app/AgentInboxCore/Sources/AgentInboxCore/Stream/Freshness.swift app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/notifier-limited.json app/AgentInboxCore/Tests/AgentInboxCoreTests/FreshnessAndBuildContractTests.swift app/AgentInboxUITests/SideUITests.swift`.

---

### Task 15: Every path on the development gateway against the fake Home Assistant (the coordinator's)

**Files:**
- Modify: `gateway/README.md` (a section `### Phase 2C's notifier run` at the end of "The development gateway": a table `# | What was done | What the phone and the app showed | Result (date)`)

**Interfaces:**
- Consumes: Tasks 1 to 14 merged in the worktree; an approved copy in the development store whose R1 takes the notification's form (C8.2; "What this plan needs from the other plans"); the development gateway's state under `~/.local/share/agent-inbox-dev`; a paired Simulator device standing for the iPhone.
- Produces: the table, filled, and a list of what failed, for the coordinator's next ruling. No code.

This task is run by the coordinator, never by an implementer, and it is the only one that starts anything: the development gateway, its fixture fleet on its own tmux socket with `TMUX` emptied, `dev-fleet ha` in a terminal of its own, and the app in the Simulator. Nothing of production, of the live conductor, of John's Home Assistant or of the keychain is touched.

- [ ] **Step 1: Turn the notifier on in development.** `agent-inbox --env dev dev-fleet ha` prints the six lines; they go into `~/.local/share/agent-inbox-dev/gateway.toml` with `ha_iphone` the paired Simulator device's id, as its pairing printed it (`paired <device id>`; the gateway's command line has no roster listing, and `sqlite3 -readonly ~/.local/share/agent-inbox-dev/inbox.sqlite3 "SELECT device_id, name, platform, state FROM devices"` reads it where the line is lost); the development gateway is restarted. Expected: health's `notifier` is `{"state": "ok", ..., "mode": "normal"}`; nothing is posted for what was already in the stream.

- [ ] **Step 2: Run the table, one row at a time, each with `dev-fleet tap` and the fleet's own commands, and record what stood on the phone (`dev-fleet tap` with no arguments) and what the app showed. The rows that end something come last, each with what puts it back, so that no row runs under an earlier row's refusal:**

| # | Path | How | Expected |
|---|---|---|---|
| 1 | a routine answer | with the app in the background, or untouched for 60 s (presence holds a blocking card back, here and in every row that waits for a card): `dev-fleet menu dev-menu`, wait 20 s, `dev-fleet tap <tag> 1` | 202; the pane takes the answer; the item's history reads `Answered 1 from the iPhone`; nothing stands |
| 2 | a risky answer's two steps | a permission dialog (`dev-fleet menu dev-permission`); `tap <tag> 1`, then `--unlocked` | `needs unlock`, exit 1, nothing posted; then 202 |
| 3 | Later | `tap <tag> later` | nothing posted; the item still open |
| 4 | from the Watch | row 1 with `--watch` | the history reads `from the Watch` |
| 5 | a withdrawal | answer the menu in its pane after its card | the replacement `Answered in the pane · HH:MM`, then the clear |
| 6 | a voided nonce | `tap <tag> 1 --stale` after row 5 | 409 `nonce_invalid`; `Not sent` stands |
| 7 | a replay | `tap <tag> 1 --stale` after row 1 | 409 `nonce_used`; nothing added |
| 8 | a steward's question | the fixture steward's question, `tap <tag> A` | `<q-id> A` typed; `Sent`, then `✓ Applied` in the app; no line on the phone |
| 9 | writes paused | `agent-inbox --env dev disable`, a tap, then `agent-inbox --env dev enable` | 503; `Not sent: answers paused on hera` |
| 10 | Home Assistant unreachable | stop `dev-fleet ha`; open the two menus (`dev-fleet menu dev-menu`, `dev-fleet menu dev-permission`); wait 3 min (the 20 s debounce, then 120 s of unaccepted posts); start it again | `Notifications down since HH:MM` in the app's freshness line; on the return one summary, `2 blocking items from hera`; the notice cleared `Running again` |
| 11 | a restart with unsent rows | stop the gateway during row 10's outage, before `dev-fleet ha` is started again, and start it | `Gateway restarted with n unsent notifications` |
| 12 | the limited modes | `meta.ha_day` set to 300, then 450, in the development store, then put back | the app's freshness line reads `Notifications limited to summaries: 300 of 500 today`, then `... to health notices: 450 of 500 today` |
| 13 | reports, after the modes, whose segment shows only while the notifier is `ok` | `tap --report rate_limited --detail "Rate limit exceeded sending notification to x"`; `tap --report notify_failed` | `Home Assistant's limit: n of 500 today`; `Notifications down` for 10 minutes |
| 14 | `ha_secret`, `ha_user`, `--no-user`, `ha_action` | `--secret x`; `--user y`; `--no-user`; `--action nonsense`; then the breaker reset from the app | 401, 403, 403, 400; the automation's `Not sent: hera refused the answer`; one `ha-refused` notice whose word moves from `secret` to `user`; after three wrong secrets, the breaker's notice |
| 15 | `ha_source` | `ha_host` set to another address, restart; a tap; then `ha_host` put back, restart | 403 for every tap |
| 16 | `ha_device`, the last row, since it ends the notifier | revoke the Simulator device from a second one, or with `agent-inbox --env dev revoke <id>`; then a tap | 403 `ha_device`; health's notifier `off`; every nonce void |

`reply`, `done`, `nonce_expired`, a changed item, a burst past five, a Positron item and an item that does not fit are not rows. C4.6 says the first three of the running fleet; for the rest, the fleet has two sessions that ask (`dev-fleet menu` takes `dev-menu` and `dev-permission` alone, refuses while a call is open, and asks the same words each time), and no blocking Positron pane. `tests/test_policy.py`, `tests/test_compose.py`, `tests/test_e2e_ha.py` and `tests/test_ha_intake.py` are where they run.

- [ ] **Step 3: Record and commit.** The table goes into `gateway/README.md` with the date and each row's result. Subject: `gateway: phase 2C's notifier run on the development gateway`. Path: `gateway/README.md`. Then `gateway.toml`'s `ha_` lines are left as they are or removed, on the coordinator's own word, and said in the table's last line.

---

## Appendix A: the line this plan adds to the app

It extends the earlier plans' appendix A, which stays as it is. The member is in `Lines.swift`'s `// MARK: The freshness line`.

| Line | Where | Source |
|---|---|---|
| `Notifications limited to summaries: {n} of {limit} today`, `Notifications limited to health notices: {n} of {limit} today` (`Lines.notificationsLimited(mode:sent:limit:)`) | the freshness line, after `Notifications down since {time}` and before the build's segment, while `notifier.state` is `ok` and `notifier.mode` is `summaries` or `health_only` | C10.2, C11.7, CC-66 |

## Decisions this plan makes where the documents leave a choice

1. **The queue's table and the arrivals' table.** C7.9 fixes the queue's rule and C7.8 says that the debounce's moment and the presence hold are kept in the store; neither names a table. They are `ha_queue` and `ha_arrivals` (Task 2), and the rest of the notifier's memory (the moment it turned on, the day's count, the windows, the summary's last post, the outage, the hosts seen down, the two episodes) is JSON under `meta` keys that begin `ha_`.
2. **The notifier reads the store; nothing tells it.** It is a loop of its own, a step a second and at each word on the bus, that finds arrivals, changed digests, the re-page's mark, closes and outcomes by comparing the store with its own tables. The engine, the holds and the writes are not changed to call it, so no path that closes an item can forget to, and a restart needs no replay.
3. **Everything in the stream at the moment the notifier turns on never notifies**, whether or not it would have qualified then: C7.8's two sentences differ on an item that was in the stream, not blocking, and turns blocking later; the first is followed, which is the quieter reading.
4. **The pinned call is written by hand** over `asyncio` streams, one `POST` with `Connection: close`, for all three transports: aiohttp's client checks a whole-certificate fingerprint and gives no place between the handshake and the request, and a hand-written call cannot follow a redirect.
5. **`ha_user_id`'s form doubles as the audit's filter**: an offered `user_id` is recorded only when it matches `[A-Za-z0-9_-]{1,64}`.
6. **An accepted answer's item is `sending` from its acceptance**, with the receipt `accepted` (text null: C11.2 has no line for it), then `Sending {key}` when its task calls the owner. A stop between the two leaves it for the start's own settle of a cut-off answer, which finds no call recorded and says Not sent.
7. **One adapter for the pseudo device**, `receipts.writer_of` and `as_write`: the item's answer and a message keep `device_id` null as C1.2 and C2.2 serve them, the `answers` row, the audit and R1's `message` say `ha`, and the places that turn the one into the other go through the adapter. `holds_answer` takes either spelling.
8. **A reply's event keeps its via in the answers row's payload**, since C2.2's message has no field for `iphone` or `watch`; `discussion.event_of` reads it there.
9. **`read` and `done` write an `answers` row too** (op `read`, `done`), so that every 202's `answer_id` names a row under `ha`, as C7.7 says of the answers table.
10. **From H4 on, the audit's `nonce_sha256` is the hash of the nonce offered**, whether or not the store holds it: the action was read, and the hash of a forged nonce is no secret.
11. **A replacement removes a queued card of its tag and nothing else**; two lines for one tag go in the order wanted.
12. **The summary's level is decided at each attempt**, not when it is queued, since the 180 s are counted from the last accepted one.
13. **The UI test's fixture is a manifest of its own**, `notifier-limited.json`, so that no other UI test's freshness label changes.
14. **`dev-fleet tap`'s exits**: 0 for a 202, for `later`, for `open` and for a listing; 1 otherwise, the refusals it was run to show among them, as C4.6 says.
15. **No nonce is voided when an answer or a reply is accepted.** C7.5 voids an item's nonces at a close, and C7.9 says that `sending` is none and that a tap meanwhile is 409 `already_answered`: so the other buttons' nonces stand until the item closes or a line goes out under its tag, and a second tap names the winner where a voided nonce would say only `Not sent`. Mark read and Done for now are closes and void at once.
16. **A sent reply's silent close is judged by its `answers` row, not by a stamp.** A chat stays open after John's message, so `closed_by_own` reads the row of the device `ha`, op `message`, whose `lined` is `none` and which was made at or after the card's `last_at`. `lined` holds the code of the line queued, or `none`, so that a reply whose line went out is told from one that needed none.
17. **The episodes' upkeep runs in every step, on or off**: `ha-down`'s opening and its 600 s, the `ha-refused` settle and `ha-limit`'s midnight settle, since a report and a refusal come while the iPhone is not active too (C7.4). Everything else of a step waits for the notifier to be on.
18. **`ha_on_since` is forgotten whenever the notifier is off**, by an off step and by a start without the keys, and turning on settles every arrival still `waiting`: so that nothing that waited while it was off, with a row or without one, falls due when it turns on (C7.8).
19. **A host's return is remembered by the notifier**, in `meta.ha_hosts_down`: the catalog's `HostState.since` is also when a host was first tried, so it cannot say alone that a reachable host was ever down.
20. **The Positron form of a withdrawn line takes its time from the reason's own text**, where the code's template puts it, and is `Not sent` where the text has none: `replacement_text` is given the item alone, and the reason's `at` is when the item closed, not when the default applied.
21. **The development dependencies are installed by name**, and `pyproject.toml`'s `dev` group is their record: the package has no build system and is never installed.

## What stays open

- **Ruling 8 and the running fleet** (the contract writer's open item, carried): `reply`, `done` and `nonce_expired` run through the fake only in the gateway's tests. If the coordinator wants them on the running fleet, the smallest way is a `dev-fleet` command that marks a fixture chat blocking in the development store; it is not planned. A changed item, a burst past five, a blocking Positron item and an item that does not fit run in the gateway's tests alone too (Task 15's last paragraph): `dev-fleet menu` opens two sessions' fixed questions and no more. A `dev-fleet menu` that took the words to ask would show the first and the last; it is not planned either.
- **The host's and the scanner's outages** (C7.8's third bullet beyond units G-6 and G-8) are built, in `policy.concerned`. If the coordinator strikes them, Task 8b loses two branches, `meta.ha_hosts_down` and one test.
- **`work/gateway-4` starts before `work/gateway-3` has merged** (the coordinator's word is given: rulings-2b.md, 24). Its base already holds the dashboard's Task 1, so `REFUSALS["session_not_listed"]` is there and Task 1 adds only this plan's nine rows; Task 4 adds `contract_blocks` to `tests/helpers.py` exactly as the dashboard's plan gives it (its Task 8), so that the later merge finds the same lines on both sides.
- **What Home Assistant's event really carries** (`sourceDeviceID`, `reply_text` on the Watch, whether a tap made out of reach is dropped or delivered late, the log line at the relay's limit): John's by-hand tests. The gateway reads `ha_watch_id` and `rate limit` as the contracts say until they report otherwise (H-1's note).
- **The 20 s debounce and the 300 and 450 thresholds** are the design's first values; `agent-inbox report` gives the figures to tune them, which is after the notifier has run.
- **A card on a revoked phone** keeps its buttons until Home Assistant forgets the device; the gateway sends that phone nothing, a clear included. John's step 2 of §13.8 is what removes them.
- **Bark** is not built (ruling 7).
