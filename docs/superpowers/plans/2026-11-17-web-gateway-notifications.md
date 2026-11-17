# Web Gateway Notifications (phase W6 on the gateway) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A notification's link opens a page of the web client, the notifier takes any active device as its iPhone, and web push is a second carrier beside Home Assistant: a browser subscribes over four signed calls, the gateway encrypts each card to it and sends it to an allow-listed push service, and one policy decides while each carrier delivers, fails and withdraws by itself. Part D, added on the coordinator's word, gives the development fleet three things that the web client's tests need: a two-question form, a menu of seven options, and a change for the router review to show.

**Architecture:** The composer takes the `origin` that the foundation's `Config.origin` holds, and with none it writes today's links, so the `addresses` mode answers byte for byte as it does. Web push is four small modules under `agent_inbox/notify/`: `webpush` (RFC 8291 and RFC 8292 with `cryptography` alone), `pushcall` (which addresses may be called, and the one outbound call), `push` (the store's three tables and the push sender, which keeps a queue, an outage and a card state for each device), and `carriers` (the dispatcher). The dispatcher is what `ctx.notifier.sender` becomes: every method and attribute of the sender's interface on it is Home Assistant's `Sender`'s own, unchanged, which is how every function and test that is Home Assistant's alone goes on as it is; beside them it has five methods of its own, `card`, `again`, `join`, `all_out` and `unsent`, which are the only places where a decision reaches more than one carrier.

**Tech Stack:** Python 3.14, aiohttp 3.14 (its client for the one outbound call), `cryptography` 50 (ECDH, HKDF, AES-GCM, ECDSA), SQLite (the gateway's store, schema version 11), pytest (`filterwarnings = error`). No new dependency: no pywebpush, no http_ece, no JWT library.

**Spec:** `docs/superpowers/specs/2026-11-16-agent-inbox-web-app-design.md` ("the design": section 10 whole, 10.3 above all; 5.6 rows 13, 14 and 16; section 3's list of contract sections; 6.3's last row; section 11's "Web push without a push service"), with `docs/superpowers/research/2026-11-16-web/web-app-decisions.md` (J16, D8, D13) and `docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` ("the contracts", `Cn`). The design governs; where it and the code disagree, "Corrections to the design" below says so and the plan follows the code.

**Follows:** `docs/superpowers/plans/2026-11-16-web-gateway-foundation.md` ("the foundation"), all seventeen of its tasks landed on `work/web-gateway`. This plan uses the foundation's names as its plan gives them: `Config.origin`, `Config.listen`, `tests.helpers.as_loopback`, `web_bundle`, `forwarded`, `enrol_web`, `WEB_ORIGIN`.

**Branch and worktree:** `work/web-gateway` in `/Users/johnw/Products/agent-inbox-web-gw`. Every command starts with `cd /Users/johnw/Products/agent-inbox-web-gw/gateway`, and every path below is relative to that `gateway/` unless it begins `docs/`, `homeassistant/` or `/`. The venv is `gateway/.venv`; nothing is installed. Line numbers are those of 1f4177b for files the foundation does not touch (`agent_inbox/notify/` whole); where a named function has moved, the implementer follows the code and says so in his result.

## Corrections to the design

Each was found by reading the code the design cites. The plan is built on the right-hand reading.

1. **With no `origin` the links stay the native app's** (10.1: "built from `origin`, passed in"). `Config.origin` is None in `addresses` mode (the foundation's Task 2), and that mode must answer as it does until the archive. So the composer takes `origin: str | None`, None writes `agentinbox://item/<tag>` and `agentinbox://stream` as today, and the fake Home Assistant's pattern for a configuration with no origin is the native one.
2. **`fits` needs no change; `_stands` does** (10.1 cites `compose.py:64-68`). `fits` measures the body it is handed, whatever link is in it. What builds a body of its own to measure is `_stands` (`agent_inbox/notify/compose.py:308-316`), and through it `line_or_not_sent` and `replacement_text`: those three take the origin.
3. **The tests that move with the link are more than the design counts** (10.1's Tests row: 4, 2 and 5 places). `homeassistant/tests/test_ha_package.py::test_nothing_unsafe` asserts that the package holds no `https?://` at all (its line 204), which the literal breaks: six places. In `tests/test_compose.py` twelve assertions hold a composed body to the package's own template, and four sizes are of bodies that hold the link (1,003; 3,203, 4,673 and 6,143). In `tests/test_fakeha.py` every test that posts C7.2's example through the fake stands on a configuration with no origin. Task 2 names each.
4. **`level_of`'s test for `ha-down` cannot move to the dispatcher** (10.3 item 6, and "What changes in `policy.py`"). That `level_of` answers None is why the notice takes no row of `ha_arrivals` (`note_arrivals`, `agent_inbox/notify/policy.py:324`), and two tests pin it (`tests/test_policy.py::test_which_items_notify`, `::test_an_ha_down_notice_is_never_noted_or_sent_and_the_other_notices_are`). Tested at the queue, the notice would take a row with Home Assistant alone: a byte of the store. The test stays in `level_of`, which gains one parameter, the notices that no carrier is on to carry (`Dispatcher.unsent`), `ha-down` alone by default.
5. **"`ctx.notifier.sender` becomes a dispatcher with the sender's interface" is true only one way.** 48 places of the tests assign `ctx.notifier.sender.post`, and others read its `queued()`, `outage()` and `sent_today()`. And six callers queue with it for Home Assistant alone (`refresh_changed`, `clear_summary`, `withdraw`, `send_line`, `line_then_card`, `_queue_owed_cards`: 10.3 item 5). So on the dispatcher every name of the sender's interface is Home Assistant's `Sender`'s own, `post`, `compose` and `on_outage` settable, and the fan-out is methods beside them. Those six callers then need no change at all.
6. **`fall_due` and `repage` are not untouched** (10.3, "What changes in `policy.py`"). Each queues by one call that must now tell a first card from a re-page and from a join: `fall_due` changes in three lines and `repage` in two. `join_summary` takes the sender, as the design says.
7. **`Notifier.on` has a second caller that must stay Home Assistant's** (5.6 row 13 names `notifier.py:91-100` alone): the intake's `ha_device` check, `agent_inbox/api/ha.py:250`. Once the notifier is on while any carrier is on, that check asks `Notifier.ha_on`.
8. **Without Home Assistant's keys there is no notifier to be on** (10.3: "push alone ... is a whole configuration"). `server.build_context` makes a `Notifier` only with a webhook (`agent_inbox/server.py:213-216`); `_start_notifier` and `_loops` read `ctx.notifier is None` as "no configuration for Home Assistant" (`:505`, `:653`), and `policy.turn_on` reads `ctx.cfg.ha.iphone` (`policy.py:223`). Task 22 changes the four.
9. **The push tables are schema version 11** (5.6 row 9 and 10.3 say 10): version 10 is the foundation's `pair_codes.name` (its Correction 3).
10. **`health.notifier` is pinned whole in seven assertions** (5.6 row 11 says only that `notifier.push` is added): `tests/test_policy.py:149`, `tests/test_ha_report.py:215`, `tests/test_server.py:1558`, `tests/test_health.py:1225`, `:1231` and `:1235`, and the constant `health.NOTIFIER_OFF`, which three more compare with. Task 19 names them, by their functions too, since the foundation moves the lines. And health carries no name of the device that `ha_iphone` names, which 10.2 has every browser's Settings show: `notifier.device` is added with `notifier.push`, in the same task (the coordinator's ruling).
11. **10.2 gives `POST /v1/push/test` no response and no order of refusals, and the three new refusals and the test's body no rows of C11.** Decisions 1 and 2 below; the lines are the coordinator's to confirm.

Every other file, function and line that 5.6 rows 13, 14 and 16 and section 10 cite was checked against the worktree and holds, with one drift: `turn_on` ends at `policy.py:254`, not `:245`.

## What this plan needs changed in the foundation

Nothing must change for this plan to be built: it follows the foundation as its plan leaves it. Four things touch what that plan pins, and are better known now; the third is this plan's own change, by the coordinator's ruling:

1. **`tests/test_web_config.py::test_the_web_keys_are_listed_and_push_contact_is_not`** asserts `"push_contact" not in KEYS`. Task 7 lists the key, so it inverts that clause and renames the test. The foundation may drop the clause instead, and this plan's Task 7 then adds its own.
2. **`tests/test_foundation.py::test_config_takes_every_key_it_lists`**, as the foundation's Task 2 amends it, subtracts `WEB_KEYS`. Task 7 subtracts `push_contact` too, which stands only in `loopback` mode.
3. **The foundation's Task 11 prints `<id> was ha_iphone in gateway.toml: notifications are off until that key names an active device`.** Once push is a carrier that is true of Home Assistant's notifications alone. The foundation writes the line as its plan has it, and this plan's Task 4 changes it, with the assertion of the foundation's test that pins it: `<id> was ha_iphone in gateway.toml: Home Assistant's notifications are off until that key names an active device`. Nothing is asked of the foundation.
4. **`tests.helpers.enrol_web(ctx, sig, name)` is called here with the scalars 1, 4, 5, 6 and 7** in one context, each a device of its own. That is what the foundation's Task 10 produces; it is named so that no later change gives the helper a fixed key.

## Global Constraints

- **`addresses` stays the default and answers as it does.** With no `origin` every link is the native one; with no `push_contact` nothing of web push is read, made or sent, and the four calls answer 409 `push_off`. Every existing test passes unchanged unless a task names the test and says why it changes. The named ones are listed in each task under "Existing tests that change", and nowhere else.
- **Home Assistant alone is byte for byte today's.** With no push device the dispatcher writes nothing that today's code does not write: no `notify_decision`, no row of a push table, no other order of posts. `tests/test_notifier_replay.py` (Task 15) holds that, and Tasks 16 to 22 each end with it green and its recorded file untouched.
- **Nothing live.** No `launchctl`; nothing under `~/.local/share/agent-inbox`, `~/.local/share/agent-inbox-dev` or `~/.local/state/agent-inbox`; no keychain; no real session; no tmux server but a test's own, with `TMUX` emptied; no network beyond 127.0.0.1. Every CLI call in a test passes `--state-dir` under its `tmp_path`. No test binds a fixed port: a port is 0 or one found free by the test. Nothing of John's Home Assistant is read or called.
- **No real push service is ever contacted.** Every `PushSender` a test makes is given its `post`; the one test that calls `pushcall.send` itself (Task 12) calls an `aiohttp.test_utils.TestServer` on 127.0.0.1. A test that names a real push host (`web.push.apple.com`, `fcm.googleapis.com`) passes a `post` of its own that records and answers.
- **The endpoint is a bearer address.** It is kept in `push_subscriptions.endpoint` and nowhere else: never in a log line, an audit record, the health snapshot, a response body, an exception's text or a test's assertion message. What may be said of it is its host and its SHA-256 (lowercase hex of the UTF-8 of the whole address).
- **The VAPID private key never appears** in a log, an error's text, a commit or a fixture: every key a test uses is generated in the test (`tests.helpers.a_vapid`), but for RFC 8291's Appendix A values, which are published.
- **No secrets** in files, tests, logs or commits, and no address of any machine of John's in a file under `docs/`. The private addresses in tests are those the suite already uses for examples (`192.168.1.20`, `10.6.0.1`) and their neighbours.
- **ASCII punctuation only and no invisible characters** in every file this plan writes or edits: no U+00A0, no zero-width or bidi characters, no typographic quotes or dashes, no tabs in Python sources. A test that needs a character outside ASCII writes its escape (`"\u00e9"`); a line of the vocabulary is read from `agent_inbox.vocab`, never typed again. Text already in the contracts is left as it is.
- **Python as the gateway has it:** 3.14, aiohttp and `cryptography` alone, lines to 120 columns, a docstring on every function that says its rule, no new dependency.
- **TDD.** Each task writes its failing test first, sees it fail, implements, sees it pass, then commits. Tasks 3, 15, 24 and 25 say what stands in the red step's place.
- **Tests:** `cd /Users/johnw/Products/agent-inbox-web-gw/gateway && .venv/bin/python -m pytest -W error <files> -q`. Every task's pass step ends with the whole suite but the fixture fleet's, `.venv/bin/python -m pytest -W error -q -m 'not hera'`, which must stay green with only this plan's tests added to what the foundation's last task left. The package's own tests are `cd /Users/johnw/Products/agent-inbox-web-gw && gateway/.venv/bin/python -I -m unittest discover -s homeassistant/tests -q`. The hera-marked tests are not run by implementers.
- **No wall-clock bound a loaded hera can break.** A unit test's time is the `FakeClock`'s; a test that waits uses `tests.helpers.until`. No test sleeps to let time pass.
- **The log in a test.** A test that reads the log begins `caplog.set_level(logging.INFO, logger="agent_inbox")` and reads `[json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]`. A negative assertion on the log is made only beside a positive one.
- **The copy rules.** Every line the gateway composes for John is a vocabulary row of `agent_inbox/vocab.py`, held to the contracts' C11 row for row by `tests/test_vocab.py`. This plan adds three refusals, one notice and one notification line (Task 6), each given word for word there, and no other line; none is cheerful and none ends with an exclamation mark. A push payload's title and body are made by `agent_inbox/notify/compose.py` and by nothing else.
- **The contracts are amended in the task that changes the behaviour**, in their own style: the rule first, in the present tense, with the section it follows and a `CC-n` where it is a call. This plan takes CC-85 to CC-94 and section C7.10. Four rules for an implementer who edits the contracts: a heading `### n.m ` must stay unique (`tests.helpers.contract_section` asserts it); C7.2's two `json` blocks, C7.3's and C10.1's are read by position, so none is added before them in those sections and each is amended in place; a row of a table in C11 holds no `|` inside a cell; C11's tables change only in Task 6.
- **Commits** are signed and name their paths, from the worktree's root: `git add <paths> && git commit -S -m "<subject>" -m "$TRAILERS" -- <paths>`, with `TRAILERS` the two lines `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc`, so that every message ends with them. No push, rebase, reset, stash or amend. Nothing is pushed, landed or activated: that is John's word.
- **Models and reports.** Every agent that builds or reviews this plan runs on the model the coordinator names. Implementers write no report file: their structured result is the report.
- **Not in this plan:** anything under `web/` (the page's Settings, `push.ts`, the service worker's handler); the production requests and the packaging brief (W7); the archive; John's acts of the design's section 15. No file of the design is edited.

## Review Focus

What web push and the second carrier can do wrong that no reader of one task would see, most likely first.

1. **A push payload that carries a Positron item's words, or passes its bound.** A card, a replacement and a summary that count a Positron item among theirs. Expected: an empty title and `Positron item`, a reason in its Positron form, a summary that names no host; and no payload over 3,000 bytes, whatever the item holds. Tests `test_a_positron_items_payload_says_only_positron_item_and_no_payload_holds_its_words` and `test_no_payload_passes_3000_bytes_and_one_that_would_takes_the_unfit_line` in Task 17.
2. **The endpoint or the VAPID key in a log, an audit record or health.** A subscribe, a failed post, an expiry, a refused address, a start that cannot read the key. Expected: the host and the SHA-256, and nothing else of either. Tests `test_a_key_that_cannot_be_read_stops_the_start_and_is_never_said` in Task 7, `test_the_endpoint_is_in_no_response_no_audit_record_and_no_log` in Task 13 and `test_no_failure_of_a_post_says_the_endpoint_the_token_or_the_body` in Task 19.
3. **An endpoint that passes the host check and is not a push service's.** A user before the host, a port, a final dot, a host in capitals, an IDN, a suffix that only looks like the allowed one, and a 3xx from an allowed host. Expected: 400 `malformed` or 422 `push_host_refused`, never a call; and a redirect is an answer that is not 201, never followed. Tests `test_an_endpoint_out_of_form_is_malformed_and_never_reaches_the_host_rule` and `test_only_the_listed_hosts_pass` in Task 10, `test_a_redirect_is_never_followed` in Task 12.
4. **Home Assistant's own behaviour changed by a byte once the dispatcher stands in front of it.** The day's count, a summary's count and level, a withdrawal's line and clear, a re-page's place. Expected: the same posts, rows and records as before. Tests `test_home_assistant_alone_behaves_as_it_was_recorded_before_the_dispatcher` in Task 15, kept green by every later task, and `test_with_home_assistant_alone_nothing_of_push_is_written` in Task 16.
5. **A card withdrawn on a carrier that never showed it, or left standing on one that did.** A device that subscribed after the card went, a device that only joined its summary, a device whose card was sent while Home Assistant's was still queued. Expected: a replacement goes to exactly the devices whose own row reads `sent` or `replaced`; Home Assistant's line and clear go only where its own body was accepted. Tests `test_a_replacement_goes_only_to_a_device_that_was_sent_the_card` and `test_home_assistant_withdraws_nothing_it_never_showed` in Task 20.

## Decisions this plan makes where the design leaves a choice

Each is the planner's, for the coordinator to confirm or reverse; reversing one changes the task named and no other.

1. **The copy of Task 6**, which the design does not give: `push_off` 409 `Web push is not set up on hera.`; `push_host_refused` 422 `This browser's push service is not one hera sends to.`; `no_subscription` 422 `Web push is not on for this browser.`; and the test's body, the design's own `Notifications are on for this browser.`, as a row of C11.11.
2. **`POST /v1/push/test` answers 202 `{"queued": true}`**, and refuses in the order 409 `push_off`, 422 `no_subscription`, 429 `rate_limited`, so that a test that cannot be sent spends no minute (Task 23). The notification goes at the notifier's next step.
3. **`push_contact` stands only with `listen = "loopback"`**, as the foundation's three web keys do, since only a web device subscribes. With it, a VAPID key that cannot be read or is out of form stops the start, as the webhook's address does with the five `ha_` keys; without it the key is never read (Task 7).
4. **The VAPID key is kept as 43 characters of base64url**, the 32 bytes of the P-256 scalar; `agent-inbox vapid new` prints that one line (Task 7).
5. **A new key is known by `meta.push_vapid_public`**, the public key the subscriptions were made under; a start under another key removes every subscription (Task 14).
6. **Only 201 is an acceptance**, as the design says; 400, 401 and 403 are not accepted and are tried again by the waits, and after 120 s they are the device's outage (Task 19).
7. **No audit record for a push that was sent or dropped.** The design names two records, `push-subscribe` and `push-unsubscribe`; an expiry is a `push-unsubscribe` whose `why` is `expired` (Tasks 13, 19).
8. **`notifier.state` stays Home Assistant's**, and `sent_today` and `mode` are the day's while any carrier is on; `notifier.push` is beside them, and `notifier.device`, the roster's name of the device that `ha_iphone` names, null wherever Home Assistant's path is not on (Tasks 19, 22).
9. **A re-page goes to a device only where its own card stands**, `sent` or `replaced`: a device that subscribed later, or that joined its summary, gets none. To Home Assistant it goes as today, a row `pushed` read as no row (Tasks 16, 18).
10. **Devices are pumped one after another**, Home Assistant first. A device that does not answer costs a step at most 10 s an attempt, by the waits (Task 19).
11. **A summary on a push device is never cleared**, since a clear would be a silent push: a summary whose items are all gone stands as it was until John clears it (Task 18).
12. **At a turning on the push queues are dropped and the summaries owed forgotten**, as Home Assistant's are; the cards that stand keep their rows, and are withdrawn when their items close (Task 22).
13. **The fake push service verifies the VAPID token** and answers 403 for one that does not verify, so that a mistake in the token shows in development; its port is 7446 (Task 11).
14. **`Retry-After` is read as whole seconds alone**, an HTTP date is not read, and it is capped at 86,400 (Task 12).
15. **An endpoint whose host holds a capital is `malformed`**, not folded: a browser gives a `PushSubscription` its endpoint in lower case (Task 10).
16. **The replay is a recorded file** (Task 15): today's behaviour is run and written down before the dispatcher exists, and compared ever after. Nothing else can compare the new code with code that is gone.
17. **CC-85 to CC-94** (CC-93 and CC-94 are Part D's, given there): CC-85 the links from `origin` and the package's literal; CC-86 the iPhone as any active device; CC-87 web push's configuration, `push_contact` and the VAPID key; CC-88 the message, its payload, encryption, token, headers and hosts; CC-89 C7.10's four calls and the two audit records; CC-90 the carriers, what each keeps and how a decision reaches each; CC-91 the push carrier's answers, its outage, `push-down` and `notifier.push`; CC-92 the development fleet's fake push service.

## Conventions

- **The helpers and test bodies below were written from reading and never run**, but for the values marked "computed", which were made with the gateway's interpreter and the `cryptography` library: RFC 8291's Appendix A message and its four intermediate values, and the sizes of Tasks 1 and 2. Where a body does not meet the code as it stands, the implementer follows the code, keeps the assertion's meaning and its exact values, and names each such place in his result; that is no finding against the task.
- **Existing fixtures are used as they are**: `make_ctx`, `enrol`, `client_for`, `signed`, `run`, `until`, `poll`, `ha_ctx`, `ha_step`, `ha_due`, `ha_burst`, `contract_blocks`, `CTX_NOW` of `tests/helpers.py`; `tests/test_policy.py`'s `refuse`, `accept_into`, `arrivals`, `queue`, `cards`, `summaries`, `leave`, `reword`, `mark_still_open`, `restart`, `new_iphone`, `SUMMARY_TAG`; `tests/test_compose.py`'s `D1`, `KEY`, `TZ`, `counter`, `body`, `shown`. A test module imports another as `from tests.test_x import ...`.
- **`refused(r)`**, where a new test file uses it, is the awaited pair `(r.status, (await r.json())["error"]["code"])`.
- **A web device signs with its one key**: `signed(c, method, path, keyid=d + ".sig", scalar=<the scalar it was enrolled with>, created=int(CTX_NOW), body=...)`.
- **A step of the notifier** is `ha_step(ctx, dt)`, which moves the clock by `dt` and runs one `Notifier.step`; nothing else moves a test's clock.

## File map

- Task 1: `agent_inbox/notify/compose.py`, `notifier.py`, `policy.py` (`summary`); `tests/test_compose.py`.
- Task 2: `homeassistant/packages/agent_inbox.yaml`, `homeassistant/tests/test_ha_package.py`; `agent_inbox/devfleet/hapackage.py`, `fakeha.py`; `tests/test_compose.py`, `tests/test_fakeha.py`.
- Task 3: `homeassistant/secrets.example.yaml`, `homeassistant/README.md`.
- Task 4: `agent_inbox/notify/notifier.py` (`on`), `agent_inbox/cli.py` (one line of `pair`); `tests/test_policy.py`, `tests/test_web_pairing.py`.
- Task 5: `agent_inbox/store.py`; `tests/test_store.py`, `tests/test_reads.py`.
- Task 6: `agent_inbox/vocab.py`, `agent_inbox/ids.py`; `tests/test_vocab.py`, `tests/test_model.py`.
- Task 7: `agent_inbox/config.py`, `agent_inbox/cli.py` (`vapid new`); new `tests/test_push_config.py`; `tests/test_web_config.py`, `tests/test_foundation.py`.
- Tasks 8 and 9: new `agent_inbox/notify/webpush.py`; new `tests/test_webpush.py`; `tests/helpers.py` (`a_vapid`).
- Tasks 10 and 12: new `agent_inbox/notify/pushcall.py`; new `tests/test_pushcall.py`.
- Task 11: new `agent_inbox/devfleet/fakepush.py` (Task 12 adds `poster`); `agent_inbox/cli.py` (`dev-fleet push`); new `tests/test_fakepush.py`; `gateway/README.md` (one part).
- Tasks 13 and 14: new `agent_inbox/notify/push.py` (the subscriptions), new `agent_inbox/api/push.py`; `agent_inbox/api/app.py`, `agent_inbox/context.py`, `agent_inbox/pairing.py` (`revoke_device`); new `tests/test_push_api.py`.
- Task 15: new `tests/test_notifier_replay.py`, new `tests/fixtures/notifier_replay.json`.
- Task 16: new `agent_inbox/notify/carriers.py`; `agent_inbox/notify/notifier.py`, `policy.py`, `agent_inbox/api/ha.py`; new `tests/test_carriers.py`.
- Tasks 17, 19 and 20: `agent_inbox/notify/push.py` (`PushSender`); `agent_inbox/health.py`, `notifier.py`; new `tests/test_push_sender.py`; `tests/helpers.py` (`push_ctx`, `pushes`).
- Tasks 18, 21 and 22: `agent_inbox/notify/carriers.py`, `push.py`, `policy.py`, `notifier.py`; `agent_inbox/server.py`; `tests/test_carriers.py`, `tests/test_server.py`.
- Task 23: `agent_inbox/api/push.py`; `tests/test_push_api.py`.
- Task 24: new `tests/test_push_e2e.py`.
- Task 25: `gateway/README.md`.
- Tasks 26 and 27: `agent_inbox/devfleet/panes.py`, `talkback.py` (`LIVE_KEYS`), `fleet.py`; `agent_inbox/cli.py` (`dev-fleet menu`); `tests/test_devfleet.py`, `tests/test_e2e_dialog.py`; `gateway/README.md`.
- Task 28: new `agent_inbox/devfleet/review.py`; `agent_inbox/routercopy.py` (`repo_of`), `agent_inbox/cli.py` (`dev-fleet review`, `approve-router`); new `tests/test_devfleet_review.py`; `gateway/README.md`.
- The contracts, `docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md`: every task but 3, 15, 16, 24 and 25, each its own sections.

---

## Part A: the Home Assistant link and the iPhone

### Task 1: Links from `origin` in the composer (5.6 row 14; 10.1 row 1)

**Files:**
- Modify: `agent_inbox/notify/compose.py` (`_STREAM_URL`, `_item_url`, `compose_item`, `compose_replacement`, `line_or_not_sent`, `replacement_text`, `compose_summary`, `_replacement`, `_stands`, the module docstring), `agent_inbox/notify/notifier.py` (`_compose`, `_replacement`, `_line_text`), `agent_inbox/notify/policy.py` (`summary`), the contracts (C7.1, C13)
- Test: `tests/test_compose.py`, `tests/test_policy.py`

**Interfaces:**
- Consumes: `Config.origin: str | None` (the foundation's Task 2): where sent links point, None in `addresses` mode.
- Produces, in `agent_inbox/notify/compose.py`, each `origin` a keyword whose default is None:
  - `item_url(tag: str, origin: str | None = None) -> str`: `<origin>/item/<tag>`, and with no origin `agentinbox://item/<tag>`.
  - `stream_url(origin: str | None = None) -> str`: `<origin>/stream`, and with no origin `agentinbox://stream`.
  - `compose_item(item, *, level, key, tz, issue, later=ids.new_token, origin: str | None = None) -> dict`
  - `compose_replacement(item, text, *, key, origin: str | None = None) -> dict`
  - `line_or_not_sent(item, text, origin: str | None = None) -> str`
  - `replacement_text(item, code, tz, *, origin: str | None = None, **args) -> str`: `origin` is the function's own and never a value of the line.
  - `compose_summary(key, *, n, host, level, origin: str | None = None) -> dict`
- Every call of these five in `notifier.py` and `policy.py` passes `origin=ctx.cfg.origin`.

- [ ] **Step 1: Write the failing tests**

`tests/test_compose.py` gains, at its end. They call the composer by its module, `compose.compose_item`, so that Task 2's change to this file's own names does not reach them:

```python
ORIGIN = "https://inbox.vulcan.lan"
E_ACUTE = "\u00e9"                      # two bytes of UTF-8 and one character


def at(origin, item=None, **kw):
    return compose.compose_item(item or D1(), level="active", key=KEY, tz=TZ, issue=counter(),
                                later=lambda: "L" * 22, origin=origin, **kw)


def test_links_are_built_from_the_origin_and_with_none_they_are_the_native_apps():
    made = at(ORIGIN)
    assert made["url"] == made["buttons"][-1]["uri"] == "https://inbox.vulcan.lan/item/2805c8d5d9dfcc11"
    assert compose.compose_replacement(D1(), "Not sent", key=KEY, origin=ORIGIN)["url"] == made["url"]
    summary = compose.compose_summary(KEY, n=2, host=None, level="active", origin=ORIGIN)
    assert summary["url"] == summary["buttons"][0]["uri"] == "https://inbox.vulcan.lan/stream"
    assert at("http://127.0.0.1:7444")["url"] == "http://127.0.0.1:7444/item/2805c8d5d9dfcc11"
    native = at(None)
    assert native == compose.compose_item(D1(), level="active", key=KEY, tz=TZ, issue=counter(), later=lambda: "L" * 22)
    assert native["url"] == native["buttons"][-1]["uri"] == "agentinbox://item/2805c8d5d9dfcc11"
    assert compose.compose_summary(KEY, n=2, host=None, level="active")["url"] == "agentinbox://stream"
    assert (len(encode(native)), len(encode(made))) == (1003, 1027)          # computed: the link stands twice
    assert (compose.item_url("2805c8d5d9dfcc11"), compose.stream_url()) == (
        "agentinbox://item/2805c8d5d9dfcc11", "agentinbox://stream")


def test_the_fit_rule_measures_the_link_that_is_sent():
    edge = D1(ask=E_ACUTE * 1000 + "x" * 44)                # computed: 3,000 bytes with the native link
    assert len(encode(at(None, edge))) == 3000 and len(shown(at(None, edge))) == 4
    longer = at(ORIGIN, edge)                               # 24 bytes more: it does not fit
    assert shown(longer) == [LATER, OPEN] and longer["body"] == "Open it in the app to read it whole."
    assert longer["url"].startswith(ORIGIN) and fits(longer)
    room = D1(ask=E_ACUTE * 988 + "x" * 44)                 # computed: 3,000 bytes with production's link
    assert len(encode(at(ORIGIN, room))) == 3000 and len(shown(at(ORIGIN, room))) == 4


def test_a_replacements_line_is_measured_with_the_link_it_goes_out_under():
    spare = lambda origin: 3000 - len(encode({**compose.compose_replacement(D1(), "x", key=KEY, origin=origin),
                                              "body": ""}))
    assert spare(None) == spare(ORIGIN) + 12                # the link stands once in a replacement
    line = E_ACUTE * (spare(None) // 2) + "x" * (spare(None) % 2)
    assert compose.line_or_not_sent(D1(), line) == line
    assert compose.line_or_not_sent(D1(), line, ORIGIN) == "Not sent"
    assert compose.replacement_text(D1(), "answered_in_pane", TZ, origin=ORIGIN, key="2") == (
        "Not sent: already answered in the pane (2)")
```

`tests/test_policy.py` gains (it imports `as_loopback`):

```python
def test_the_notifier_composes_every_link_from_the_configurations_origin(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    as_loopback(ctx)                                        # development: its origin is its loopback address
    origin = ctx.cfg.origin
    step = partial(ha_step, ctx)
    items = ha_burst(ctx, 6)                                # five cards and one join: a summary
    step(); step(20)
    leave(ctx, items[0]["id"]); step()                      # a replacement, then its clear
    notify = [p for p in posts if p["op"] == "notify"]
    assert len(notify) == 7 and summaries(posts) != []
    for body in notify:
        page = "/stream" if body["tag"] == SUMMARY_TAG else "/item/" + body["tag"]
        assert body["url"] == origin + page
        assert [button["uri"] for button in body["buttons"] if button["kind"] == "open"] in ([], [origin + page])
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_compose.py tests/test_policy.py -q -k "origin or link"`
Expected: FAIL: `compose_item() got an unexpected keyword argument 'origin'`.

- [ ] **Step 3: Implement**

- `compose.py`: the names of Produces. `_STREAM_URL` goes; `_item_url` becomes the public `item_url`. `_replacement(item, text, group, origin)` and `_stands(item, text, origin)` take the origin and hand it on, so that a line is measured in the body it goes out in (Corrections 2). `fits` is not changed. The module docstring's first sentence says where the links point.
- `notifier.py`: `_compose` passes `origin=self.ctx.cfg.origin` to `compose_item`; `_replacement` to `compose_replacement`; `_line_text` to `replacement_text` and `line_or_not_sent`. `policy.summary` passes it to `compose_summary`.

- [ ] **Step 4: Amend the contracts**

- C7.1's link bullet becomes: the link is `<origin>/item/<tag>`, or `<origin>/stream` for a summary, `origin` the gateway's own (C0.7), in `loopback` mode: a page of the web client, which finds the item by its tag (C3.2) and opens the stream for a tag it does not find. In `addresses` mode, which has no origin, it is `agentinbox://item/<tag>` and `agentinbox://stream`, as before. The summary bullet's last sentence follows it.
- C13 gains `- **CC-85.**`: the notification's link from `origin`, the native link with none, and (Task 2 completes the line) the package's literal.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_compose.py tests/test_policy.py tests/test_withdraw_ha.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS, every existing test of the three files unchanged.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/notify/compose.py gateway/agent_inbox/notify/notifier.py gateway/agent_inbox/notify/policy.py gateway/tests/test_compose.py gateway/tests/test_policy.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: a notification's links are built from the origin, and are the native app's with none" -m "$TRAILERS" -- <the same paths>
```

### Task 2: The package's `link_re` as production's literal, and the fake's pattern for any other origin (10.1 rows 2 to 5)

**Files:**
- Modify: `homeassistant/packages/agent_inbox.yaml` (one line), `homeassistant/tests/test_ha_package.py`, `agent_inbox/devfleet/hapackage.py`, `agent_inbox/devfleet/fakeha.py`, `tests/test_compose.py`, `tests/test_fakeha.py`, the contracts (C7.2, C7.5, C4.6, C12's H1, C13)

**Interfaces:**
- Consumes: the composer's `origin` (Task 1); `Config.origin`; `tests.helpers.WEB_ORIGIN`.
- Produces:
  - The package's `link_re`, the one line that changes in the file: `link_re: '^https://inbox\.vulcan\.lan/(?:item/[0-9a-f]{16}|stream)\Z'`.
  - `hapackage.NATIVE_LINK_RE = r"^agentinbox://(?:item/[0-9a-f]{16}|stream)\Z"`.
  - `hapackage.link_re_for(origin: str | None) -> str`: with None `NATIVE_LINK_RE`; else `"^" + re.escape(origin) + r"/(?:item/[0-9a-f]{16}|stream)\Z"`. For production's origin that is the package's literal, character for character, which a test holds.
  - `hapackage.problems(call: object, link_re: str | None = None) -> list[str]` and `hapackage.refusal_payload(call: object, link_re: str | None = None) -> str | None`: with a `link_re`, it takes the place of the package's own in the script's variables; with None the package's own stands.
  - `fakeha.link_re(cfg: Config) -> str`: `hapackage.link_re_for(cfg.origin)`. `fakeha.app` reads every body with it, and makes its `invalid_call` report with it.

- [ ] **Step 1: Write the failing tests**

`homeassistant/tests/test_ha_package.py`: the six places (Corrections 3).

```python
LINK_VECTORS = (("https://inbox.vulcan.lan/item/2805c8d5d9dfcc11", True), ("https://inbox.vulcan.lan/stream", True),
                ("https://inbox.vulcan.lan/item/2805c8d5d9dfcc1", False),
                ("https://inbox.vulcan.lan/item/2805c8d5d9dfcc11?x=1", False), ("https://example.com/", False),
                ("http://inbox.vulcan.lan/item/2805c8d5d9dfcc11", False),          # an http link
                ("https://inbox.vulcan.lan.example.com/stream", False),            # another host
                ("https://inboxxvulcan.lan/stream", False),                        # the dots are dots
                ("agentinbox://stream", False))                                    # the native app's link
```

In `test_patterns_refuse_a_final_newline` the `link_re` value becomes `"https://inbox.vulcan.lan/stream"`. In `test_a_notification_keeps_its_strings` both `f"agentinbox://item/{TAG}"` become `f"https://inbox.vulcan.lan/item/{TAG}"`. `test_nothing_unsafe`'s last assertion becomes:

```python
        # the one address in the package is the link pattern's own origin; every other lives in secrets.yaml
        self.assertEqual(re.findall(r"https?://\S+", text), [r"https://inbox\.vulcan\.lan/(?:item/[0-9a-f]{16}|stream)\Z'"])
```

`tests/test_fakeha.py` gains (it imports `WEB_ORIGIN`):

```python
def test_the_packages_literal_is_the_production_link_and_the_fake_supplies_every_other_origins(tmp_path):
    literal = r"^https://inbox\.vulcan\.lan/(?:item/[0-9a-f]{16}|stream)\Z"
    assert f"link_re: '{literal}'" in hapackage.PACKAGE.read_text(encoding="utf-8")
    assert hapackage.link_re_for(WEB_ORIGIN) == literal
    assert hapackage.link_re_for(None) == hapackage.NATIVE_LINK_RE == r"^agentinbox://(?:item/[0-9a-f]{16}|stream)\Z"
    assert hapackage.link_re_for("http://127.0.0.1:7444") == r"^http://127\.0\.0\.1:7444/(?:item/[0-9a-f]{16}|stream)\Z"

    def taken(url, **kw):
        return hapackage.problems({**EXAMPLE, "url": url, "buttons": [{**EXAMPLE["buttons"][-1], "uri": url}]}, **kw)

    assert taken(WEB_ORIGIN + "/item/2805c8d5d9dfcc11") == [] and taken(WEB_ORIGIN + "/stream") == []
    for url in ("http://inbox.vulcan.lan/stream", "https://inbox.vulcan.lan.example.com/stream",
                "https://inboxxvulcan.lan/stream", "https://inbox-dev.vulcan.lan/stream", "agentinbox://stream",
                "https://inbox.vulcan.lan/stream\n", "https://inbox.vulcan.lan/item/2805c8d5d9dfcc11?x=1",
                "https://john@inbox.vulcan.lan/stream", "https://inbox.vulcan.lan:8443/stream",
                "https://INBOX.vulcan.lan/stream"):
        assert taken(url) == ["url", "button 1"], url
    dev = hapackage.link_re_for("http://127.0.0.1:7444")
    assert taken("http://127.0.0.1:7444/stream", link_re=dev) == []
    assert taken(WEB_ORIGIN + "/stream", link_re=dev) == ["url", "button 1"]
    assert taken("agentinbox://stream", link_re=hapackage.NATIVE_LINK_RE) == []
    assert json.loads(hapackage.refusal_payload({**EXAMPLE, "url": "agentinbox://stream"}))["detail"] == "refused: url"
    assert hapackage.refusal_payload({**EXAMPLE, "url": "agentinbox://stream",
                                      "buttons": EXAMPLE["buttons"][:3]}, hapackage.NATIVE_LINK_RE) is None


def test_the_served_fake_reads_a_link_by_its_own_configurations_origin(tmp_path):
    native = make_ctx(tmp_path / "native", "dev").cfg                       # no origin: the native app's links
    staged = replace(make_ctx(tmp_path / "staged", "dev").cfg, origin="http://127.0.0.1:7444")
    assert fakeha.link_re(native) == hapackage.NATIVE_LINK_RE
    assert fakeha.link_re(staged) == hapackage.link_re_for("http://127.0.0.1:7444")

    def linked(base):
        url = base + "/item/" + TAG
        return {**EXAMPLE, "url": url, "buttons": [*EXAMPLE["buttons"][:3], {**EXAMPLE["buttons"][3], "uri": url}]}

    async def go(cfg, base):
        reports = []
        async with client_for(fakeha.app(cfg, report=reports.append)) as c:
            path = urlsplit(fakeha.prepare(cfg)[1]).path
            assert (await c.post(path, data=encode(linked(base)), headers=JSON)).status == 200
        return fakeha.calls(cfg)[-1]["problems"], [report["detail"] for report in reports]

    assert run(go(native, "agentinbox:/")) == ([], [])
    assert run(go(native, WEB_ORIGIN)) == (["url", "button 4"], ["refused: url, button 4"])
    assert run(go(staged, "http://127.0.0.1:7444")) == ([], [])
    assert run(go(staged, WEB_ORIGIN)) == (["url", "button 4"], ["refused: url, button 4"])
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd /Users/johnw/Products/agent-inbox-web-gw && gateway/.venv/bin/python -I -m unittest discover -s homeassistant/tests -q; cd gateway && .venv/bin/python -m pytest -W error tests/test_fakeha.py -q -k "literal or own_configurations"`
Expected: the package's tests FAIL on the link vectors; the two new tests FAIL: `hapackage` has no `link_re_for`.

- [ ] **Step 3: Change the package, the renderer and the fake**

- `homeassistant/packages/agent_inbox.yaml`: the one line of Produces. Nothing else of the file changes.
- `hapackage.py`: the names of Produces; `_Package.checked(call, link_re=None)` puts a given pattern over the package's own before the `problems` template is rendered. The module docstring says why: the package refuses every address but production's, and the fleet's gateway has another origin, or none.
- `fakeha.py`: `link_re`; `app` passes it to `hapackage.problems` and `hapackage.refusal_payload`. `ready` is as it is. The module docstring's "Its webhook" bullet says that the link is read by the configuration's origin.

- [ ] **Step 4: Amend the contracts**

- C7.2: in the notify example, in place, `"url"` and the Open button's `"uri"` become `https://inbox.vulcan.lan/item/2805c8d5d9dfcc11`; the summary's paragraph reads `url` `<origin>/stream` (C7.1); the table's row for `url` and an `open` button's `uri` reads `^https://inbox\.vulcan\.lan/(?:item/[0-9a-f]{16}\|stream)$`, with the sentence under the table that the package holds production's origin as a literal, so that the script refuses every other address, the native link among them, and that John pastes the package again when the origin changes.
- C7.5's pattern vectors: the five link rows become the nine of `LINK_VECTORS`, each with its reason.
- C4.6, the development fleet's Home Assistant: the fake reads a body's link by its own configuration's origin, `<origin>/item/<tag>` or `<origin>/stream`, and with no origin the native link; every other pattern is the package's own.
- C12's H1: "1,003 bytes" becomes "1,027 bytes".
- C13: CC-85's line gains the package's literal and the fake's pattern.

- [ ] **Step 5: Amend the tests that stand on the example and on the package's own pattern**

Existing tests that change, each because C7.2's example and the package's pattern now hold production's link, and for no other reason:

- `tests/test_compose.py` composes for production's origin from here on. After its imports:

  ```python
  # The composer as this module calls it: for production's origin, whose links the package's own pattern takes (C7.2).
  compose_item = partial(compose.compose_item, origin=ORIGIN)
  compose_replacement = partial(compose.compose_replacement, origin=ORIGIN)
  compose_summary = partial(compose.compose_summary, origin=ORIGIN)
  replacement_text = partial(compose.replacement_text, origin=ORIGIN)
  line_or_not_sent = partial(compose.line_or_not_sent, origin=ORIGIN)
  ```

  with `ORIGIN` moved above them and `from functools import partial` added. Then, and only these: `test_c7_2s_example_is_composed_from_d1`'s `1003` becomes `1027`; the four literals `agentinbox://item/2805c8d5d9dfcc11` (two) and `agentinbox://stream` (two) become production's links; the three sizes of `test_a_line_within_the_characters_and_past_the_bytes_takes_its_positron_form_or_not_sent` become `3215`, `4685` and `6155` (computed: 12 more each); and the comment "a webhook body of 3,716 bytes" reads 3,740. No test body changes otherwise: `test_every_composed_body_passes_the_packages_own_template` now holds every composed body to the package's literal, which is the proof 10.1 asks for.
- `tests/test_fakeha.py`: `dev` returns `replace(make_ctx(tmp_path, "dev").cfg, origin=WEB_ORIGIN)`, its docstring saying that the fake reads a link by the configuration's origin and that these tests post C7.2's example, production's; `other`'s `"url"` in `test_the_phone_is_read_from_the_record` becomes `WEB_ORIGIN + "/stream"`; and the output expected of `dev-fleet tap <tag> open` becomes `"https://inbox.vulcan.lan/item/2805c8d5d9dfcc11\n"`. The tests on `ha_ctx` are not touched: their notifier composes the native link and their fake takes it.

- [ ] **Step 6: Run them to see them pass**

Run: `cd /Users/johnw/Products/agent-inbox-web-gw && gateway/.venv/bin/python -I -m unittest discover -s homeassistant/tests -q && cd gateway && .venv/bin/python -m pytest -W error tests/test_compose.py tests/test_fakeha.py tests/test_e2e_ha.py tests/test_devfleet.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS. `tests/test_e2e_ha.py` passes unchanged.

- [ ] **Step 7: Commit**

```bash
git add homeassistant/packages/agent_inbox.yaml homeassistant/tests/test_ha_package.py gateway/agent_inbox/devfleet/hapackage.py gateway/agent_inbox/devfleet/fakeha.py gateway/tests/test_compose.py gateway/tests/test_fakeha.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "homeassistant: link_re takes production's page links alone, and the fake supplies its own origin's" -m "$TRAILERS" -- <the same paths>
```

### Task 3: The package's secrets and steps for the web mode (10.1 row 6; E19; documents only)

**Files:**
- Modify: `homeassistant/secrets.example.yaml`, `homeassistant/README.md`

**Interfaces:**
- Consumes: Task 2's literal; the foundation's Task 13 (Home Assistant's calls come through the name, and H2 reads the client's address).
- Produces: what John reads at the switch-over (the design's section 15, act 14). No code.

The red step's place is taken by Step 1's check.

- [ ] **Step 1: Write the check and see it fail**

```sh
cd /Users/johnw/Products/agent-inbox-web-gw
grep -c 'https://inbox.vulcan.lan/v1/ha/answer' homeassistant/secrets.example.yaml homeassistant/README.md
grep -c 'link_re' homeassistant/README.md
for f in homeassistant/secrets.example.yaml homeassistant/README.md; do
  git diff -U0 -- "$f" | grep '^+' | LC_ALL=C grep -nP '[^\x00-\x7F]' && echo "non-ASCII in an added line of $f"
  git diff -U0 -- "$f" | grep '^+' | grep -nE '[0-9]{1,3}(\.[0-9]{1,3}){3}' && echo "an address in an added line of $f"
done
gateway/.venv/bin/python -I -m unittest discover -s homeassistant/tests -q
```

Expected now: `0` for each count. Expected after Step 2: 1 and at least 1 for the first, at least 2 for the second, no `non-ASCII`, no `an address`, and the package's tests pass (`test_secrets_match_the_example` holds the example to its five keys).

- [ ] **Step 2: Write the text**

- `secrets.example.yaml`: the five keys stay. The two addresses become `"https://inbox.vulcan.lan/v1/ha/answer"` and `"https://inbox.vulcan.lan/v1/ha/report"`, each comment saying: the gateway's own name, through Vulcan's nginx; and, on a line of its own, that a gateway still in the `addresses` mode takes `https://<hera's LAN address>:7443/v1/ha/answer` as before.
- `README.md`:
  - "What the package does" and the paragraph under it: the package holds one address, the origin in `link_re`, and every other lives in `secrets.yaml`; a body whose link is any other address is refused, the native app's link among them.
  - Step 2's table: the two rows give the web mode's values first and the `addresses` mode's second, with the sentence that the name resolves to Vulcan and the call comes back to hera through the two proxies.
  - Step 4, retitled "Trust the certificate the gateway's name presents": in the web mode Home Assistant's host must trust the root of John's own authority, the one that signed the name's certificate on Vulcan, in the bundle `REQUESTS_CA_BUNDLE` names; the check line with the name and port 443 in the placeholders' place; then, kept under a line "With a gateway in the `addresses` mode", the step as it stands.
  - A new step after step 9, "When the gateway's origin changes": paste the package again, since `link_re` holds the origin; set the companion app to open links in Safari (the design's spike S5); and `ha_host` in `gateway.toml` is then Home Assistant's address as Vulcan's nginx sees it, `ha_iphone` the phone's Safari pairing.
  - "Tests": the count of what they hold is brought up to Task 2's nine link vectors.

- [ ] **Step 3: Run Step 1's check again**

Expected: as Step 1 says for "after Step 2".

- [ ] **Step 4: Commit**

```bash
git add homeassistant/secrets.example.yaml homeassistant/README.md
git commit -S -m "docs: the package's two addresses and its steps for a gateway behind its name" -m "$TRAILERS" -- homeassistant/secrets.example.yaml homeassistant/README.md
```

### Task 4: The iPhone is any active device (5.6 row 13; D3, E20)

**Files:**
- Modify: `agent_inbox/notify/notifier.py` (`Notifier.on` and its docstring), `agent_inbox/cli.py` (one line of `pair`'s offer to revoke an older entry), the contracts (C7.7, C4.6, C7.6's `ha_iphone` row, C6.1 where it gives the line, C13)
- Test: `tests/test_policy.py`, `tests/test_web_pairing.py` (one assertion)

**Interfaces:**
- Consumes: `tests.helpers.as_loopback`, `enrol_web` (the foundation); the foundation's Task 11, whose `agent-inbox pair` says on stderr, when the older entry it revokes was the device `ha_iphone` names, `<id> was ha_iphone in gateway.toml: notifications are off until that key names an active device`.
- Produces: `Notifier.on() -> bool`: the configuration is there and the device `ha_iphone` names is `active`. Its platform is not asked, in either environment. The key keeps its name.
- Produces, at the terminal: that line of `pair` becomes, word for word, `<id> was ha_iphone in gateway.toml: Home Assistant's notifications are off until that key names an active device`, and a line break. Nothing else of `pair` changes: when it is said, where, and the exit are the foundation's.

- [ ] **Step 1: Write the failing test**

`tests/test_policy.py` gains (it imports `enrol_web`):

```python
@pytest.mark.parametrize("platform", ["ios", "ipados", "macos", "simulator", "web"])
def test_the_iphone_is_any_active_device_whatever_its_platform(tmp_path, platform):
    for env in ("dev", "prod"):
        ctx, _ = ha_ctx(tmp_path / env, env=env)
        with txn(ctx.db):
            ctx.db.execute("UPDATE devices SET platform = ?", (platform,))
        assert ctx.notifier.on()
        with txn(ctx.db):
            ctx.db.execute("UPDATE devices SET state = 'pending'")
        assert not ctx.notifier.on()


def test_a_paired_browser_named_as_the_iphone_turns_the_notifier_on_and_its_revocation_off(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    as_loopback(ctx)
    phone = enrol_web(ctx, 4, "Phone Safari")
    ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, iphone=phone))
    assert ctx.notifier.on()
    item = poll(ctx)
    ha_step(ctx); ha_step(ctx, 20)                          # a turning on: what was there is settled
    assert posts == [] and meta_get(ctx.db, "ha_on_device") == phone
    later = poll(ctx, item_id="qna:aaaaaaaaaaaa")
    ha_step(ctx); ha_step(ctx, 20)
    assert [p["tag"] for p in posts] == [later["tag"]]
    revoke_device(ctx.db, phone, "terminal", ctx.clock.now(), ha_iphone=phone)
    assert not ctx.notifier.on()
```

Existing tests that change, because the platform is no longer asked, and for no other reason:
- `test_the_notifier_is_off_while_the_iphone_is_not_an_active_ios_device`: its last four lines, production's Simulator, end `assert prod.notifier.on()` with the comment `# the platform is not asked (C7.7)`; its name becomes `test_the_notifier_is_off_while_the_iphone_is_not_an_active_device`.
- `test_the_notifier_is_off_with_no_configuration_and_for_a_device_the_roster_lacks`: after `platform = 'ipados'` it asserts `ctx.notifier.on()`.

One existing test changes for another reason, the foundation's `tests/test_web_pairing.py::test_revoking_the_older_entry_says_when_it_was_the_notifiers_device` (its Task 11): the stderr it expects becomes exactly `<old id> was ha_iphone in gateway.toml: Home Assistant's notifications are off until that key names an active device` and a line break. Why: the revoked entry is Home Assistant's iPhone, and from this plan on that revocation stops Home Assistant's path alone; a browser's web push goes on (Task 22), so "notifications are off" would no longer be true. Its stdout, its exit and every other assertion of it stay as they are.

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_policy.py tests/test_web_pairing.py -q -k "iphone or paired_browser or notifiers_device"`
Expected: FAIL for `ipados`, `macos`, `web`, and for `simulator` in production; and the pairing test on its stderr, which still reads `notifications are off`.

- [ ] **Step 3: Implement** `Notifier.on` as Produces says. Its docstring names D3: the device a notification's link leads to is the phone's browser pairing, a `web` device, and revoking it stops the path. And in `agent_inbox/cli.py`, the one line of Produces, where the foundation's Task 11 wrote it; the docstring beside it says that the line is of Home Assistant's path, which is the one that device carries.

- [ ] **Step 4: Amend the contracts**

- C7.7's first bullet: the notifier works only while the device `ha_iphone` names is `active`; its platform is not asked (CC-86). In the web mode it is the pairing of the phone's browser, the one a notification's link opens (C7.1). "of another platform" leaves the list of what turns it off.
- C7.6's row for `ha_iphone`: "the device id that John's iPhone has in the roster: the phone's own pairing, in the web mode its browser's".
- C4.6: the sentence that development takes `ios` or `simulator` goes; any active device is taken in both environments.
- C6.1's **The web link**, where the foundation's Task 11 gave the terminal's side: if it quotes the line, it quotes the new one; if it only says that `pair` tells when the entry revoked was `ha_iphone`, it gains "that Home Assistant's notifications are off".
- C13 gains `- **CC-86.**`.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_policy.py tests/test_web_pairing.py tests/test_pairing.py tests/test_ha_intake.py tests/test_ha_report.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/notify/notifier.py gateway/agent_inbox/cli.py gateway/tests/test_policy.py gateway/tests/test_web_pairing.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: the notifier's iPhone is any active device, and pair says whose notifications its revocation stops" -m "$TRAILERS" -- <the same paths>
```

## Part B: web push, from the store to the four calls

### Task 5: Schema version 11: the three push tables (10.3, "The store, to the column")

**Files:**
- Modify: `agent_inbox/store.py` (`SCHEMA_VERSION`, `SCHEMA`, the version comment, `open_store`, new `_ADDED_IN_11` and `_migrate_from_10`, `prune`), the contracts (C7.5)
- Test: `tests/test_store.py`, `tests/test_reads.py` (one line)

**Interfaces:**
- Consumes: version 10 as the foundation's Task 8 leaves it.
- Produces: `SCHEMA_VERSION = "11"` and three tables, last in `SCHEMA`, to the column as the design gives them (times are Unix seconds):

  ```sql
  CREATE TABLE push_subscriptions (device_id TEXT PRIMARY KEY, endpoint TEXT NOT NULL, p256dh BLOB NOT NULL,
    auth BLOB NOT NULL, created_at REAL NOT NULL, last_ok_at REAL, state TEXT NOT NULL,
    outage_open INTEGER NOT NULL, failed_at REAL, ended_at REAL);
  CREATE TABLE push_queue (id INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT NOT NULL, tag TEXT NOT NULL,
    what TEXT NOT NULL, level TEXT, line TEXT, wanted_at REAL NOT NULL, attempts INTEGER NOT NULL,
    next_at REAL NOT NULL, first_failed_at REAL, decision INTEGER NOT NULL, counts INTEGER NOT NULL);
  CREATE TABLE push_cards (device_id TEXT NOT NULL, tag TEXT NOT NULL, item_id TEXT, level TEXT,
    first_at REAL, last_at REAL, count INTEGER NOT NULL, result TEXT NOT NULL, closed_at REAL,
    PRIMARY KEY (device_id, tag));
  ```

  `state` is `ok`, `failing` or `expired`; `what` is `item`, `replacement`, `summary` or `test`; `result` is `sent`, `replaced` or `summarized`. `prune` deletes a `push_cards` row whose `item_id` names an item the store no longer holds, and every `push_queue` and `push_cards` row of a device that has no `push_subscriptions` row.

- [ ] **Step 1: Write the failing tests**

`tests/test_store.py`, beside the other migrations' tests:

```python
PUSH_TABLES = {
    "push_subscriptions": ["device_id", "endpoint", "p256dh", "auth", "created_at", "last_ok_at", "state",
                           "outage_open", "failed_at", "ended_at"],
    "push_queue": ["id", "device_id", "tag", "what", "level", "line", "wanted_at", "attempts", "next_at",
                   "first_failed_at", "decision", "counts"],
    "push_cards": ["device_id", "tag", "item_id", "level", "first_at", "last_at", "count", "result", "closed_at"]}


def push_columns(db):
    return {table: [row["name"] for row in db.execute(f"PRAGMA table_info({table})")] for table in PUSH_TABLES}


def test_a_version_10_store_gains_the_three_push_tables_at_version_11(tmp_path):
    path = tmp_path / "inbox.sqlite3"
    with closing(open_store(path)) as new:
        assert meta_get(new, "schema_version") == "11" and push_columns(new) == PUSH_TABLES
        assert [row["name"] for row in new.execute("PRAGMA table_info(push_cards)") if row["pk"]] == ["device_id", "tag"]
        with txn(new):                                       # a version 10 store: the three gone
            for table in PUSH_TABLES:
                new.execute(f"DROP TABLE {table}")
            meta_set(new, "schema_version", "10")
    with closing(open_store(path)) as db:
        assert meta_get(db, "schema_version") == "11" and push_columns(db) == PUSH_TABLES
        assert all(db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] == 0 for table in PUSH_TABLES)


def test_prune_drops_a_push_card_whose_item_is_gone_and_the_rows_of_a_device_with_no_subscription(tmp_path, store):
    with txn(store):
        store.execute("INSERT INTO push_subscriptions VALUES ('aaaaaaaaaaaa', 'e', x'04', x'00', 1.0, NULL, 'ok', 0, NULL, NULL)")
        for device in ("aaaaaaaaaaaa", "bbbbbbbbbbbb"):      # the second has no subscription
            store.execute("INSERT INTO push_cards VALUES (?, '0123456789abcdef', NULL, 'active', 1.0, 1.0, 1, 'sent', NULL)",
                          (device,))
            store.execute("INSERT INTO push_cards VALUES (?, 'fedcba9876543210', 'qna:000000000001', NULL, 1.0, NULL, 0, "
                          "'summarized', NULL)", (device,))
            store.execute("INSERT INTO push_queue (device_id, tag, what, wanted_at, attempts, next_at, decision, counts) "
                          "VALUES (?, '0123456789abcdef', 'summary', 1.0, 0, 1.0, 1, 0)", (device,))
    prune(store, 2.0)
    assert [tuple(row) for row in store.execute("SELECT device_id, tag FROM push_cards")] == [
        ("aaaaaaaaaaaa", "0123456789abcdef")]                # the summary's row, which names no item, stays
    assert [row["device_id"] for row in store.execute("SELECT device_id FROM push_queue")] == ["aaaaaaaaaaaa"]
```

Existing tests that change, because the version moved and for no other reason: every assertion that the schema version is `"10"` in `tests/test_store.py` and `tests/test_reads.py`, as the foundation's Task 8 left them, becomes `"11"`, each with the comment `# amended for web push: version 11 adds the three push tables`; and the one that sets "the version after" to prove its refusal sets `"12"`.

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_store.py -q -k "push"`
Expected: FAIL: `no such table: push_subscriptions`.

- [ ] **Step 3: Implement** the names of Produces: `_ADDED_IN_11`, the three statements taken from `SCHEMA` by the table each makes, as `_ADDED_IN_9` is; `_migrate_from_10`, run by `open_store` after the foundation's `_migrate_from_9`; the two deletions in `prune`, whose docstring names them. The version comment says what version 11 adds and that no row of the three holds a word of an item.

- [ ] **Step 4: Amend the contracts**: C7.5's "The store's two tables" becomes "The store's tables" and gains the three, each column named with what it holds, and the sentence that `push_queue`'s columns from `tag` to `first_failed_at` are `ha_queue`'s; C7.10 (Task 7 makes the section) is named as where they are used.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_store.py tests/test_reads.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/store.py gateway/tests/test_store.py gateway/tests/test_reads.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: schema version 11, the three push tables" -m "$TRAILERS" -- <the same paths>
```

### Task 6: The vocabulary of web push: three refusals, one notice, one line (10.2; Decisions 1)

**Files:**
- Modify: `agent_inbox/vocab.py` (`REFUSALS`, `NOTICE_ASKS`, `NOTIFICATION`), `agent_inbox/ids.py` (`PIPE_CHECKS`), the contracts (C0.5's list of checks, C11.1, C11.8, C11.11)
- Test: `tests/test_vocab.py`, `tests/test_model.py`

**Interfaces:**
- Produces, word for word:
  - `REFUSALS["push_off"] = (409, "Web push is not set up on hera.")`, after `nonce_expired`.
  - `REFUSALS["push_host_refused"] = (422, "This browser's push service is not one hera sends to.")` and `REFUSALS["no_subscription"] = (422, "Web push is not on for this browser.")`, after `invalid_hold`, in that order.
  - `NOTICE_ASKS["push-down"] = "Web push down since {time}"`, and `"push-down"` last in `ids.PIPE_CHECKS`. Its notice is time-sensitive, as every check but `router-changed` is (`shape.pages.shape_pipe`).
  - `NOTIFICATION["push_test"] = ("Notifications are on for this browser.",)`, last: the body of a web push test, whose title is `NOTIFICATION["summary_title"][0]`.

- [ ] **Step 1: Write the failing test**

`tests/test_vocab.py` gains (it imports `shape_pipe` from `agent_inbox.shape.pages`):

```python
def test_web_pushs_three_refusals_its_notice_and_its_tests_line():
    assert {code: REFUSALS[code] for code in ("push_off", "push_host_refused", "no_subscription")} == {
        "push_off": (409, "Web push is not set up on hera."),
        "push_host_refused": (422, "This browser's push service is not one hera sends to."),
        "no_subscription": (422, "Web push is not on for this browser.")}
    codes = list(REFUSALS)
    assert codes[codes.index("nonce_expired") + 1] == "push_off"
    assert codes[codes.index("invalid_hold") + 1:][:2] == ["push_host_refused", "no_subscription"]
    assert PIPE_CHECKS[-1] == "push-down" and NOTICE_ASKS["push-down"] == "Web push down since {time}"
    assert line(NOTICE_ASKS["push-down"], TZ, time="2026-11-07T22:02:00.000Z") == "Web push down since 14:02"
    notice = shape_pipe("push-down", 1, "Web push down since 14:02", 1794090010.0, "hera", None)
    assert notice["id"] == "pipe:push-down:1" and notice["time_sensitive"]["value"] is True
    assert list(NOTIFICATION)[-1] == "push_test"
    assert NOTIFICATION["push_test"] == ("Notifications are on for this browser.",)
    assert not any(text.endswith("!") for _, text in REFUSALS.values())
```

Existing tests that change, because the tables grew and for no other reason: `test_refusals_are_c11_1_row_for_row` and `test_the_intakes_refusals_are_c11_1s_rows`, whose `79` becomes `82`, the first one's comment gaining `web push: push_off, push_host_refused, no_subscription`; `test_pipe_checks_are_c0_5s_fifteen`, renamed `test_pipe_checks_are_c0_5s_sixteen`, whose last line becomes `assert PIPE_CHECKS[-5:] == ("ha-down", "ha-limit", "ha-refused", "ha-unsent", "push-down") and len(PIPE_CHECKS) == 16`; `test_notification_lines_are_c11_11_row_for_row`, whose `10` becomes `11` and whose list of keys gains `"push_test"`; and `tests/test_model.py`'s tuple of the checks (its line 97), which gains `"push-down"`.

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_vocab.py tests/test_model.py -q`
Expected: FAIL: `KeyError: 'push_off'`, and the five amended tests on their counts.

- [ ] **Step 3: Implement** the names of Produces, each with the comment that names C7.10.

- [ ] **Step 4: Amend the contracts**, each row at the place the code has it, since the tests read the tables by position, and no cell holding a `|`:

- C11.1: `| \`push_off\` | 409 | \`Web push is not set up on hera.\` |` after `nonce_expired`'s row; the two 422 rows after `invalid_hold`'s.
- C11.8: `| \`push-down\` | \`Web push down since {time}\` |` last, and under the table: its episode is open while every device that holds a push subscription is in its outage, and is cleared by the first push that a push service accepts (C7.10).
- C11.11: a last row, `the body of a web push test (C7.10)`, `Notifications are on for this browser.`; its title is the summary's.
- C0.5's line of the notice checks gains `push-down`, last.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_vocab.py tests/test_model.py tests/test_health.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/vocab.py gateway/agent_inbox/ids.py gateway/tests/test_vocab.py gateway/tests/test_model.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: the vocabulary of web push, three refusals, the push-down notice and the test's line" -m "$TRAILERS" -- <the same paths>
```

### Task 7: `push_contact`, the VAPID key, and `agent-inbox vapid new` (10.2, "Configuration: whole or absent")

**Files:**
- Modify: `agent_inbox/config.py` (`KEYS`, `Config`, `load_config`, new `VAPID_KEYCHAIN_ARGV`, `VAPID_FILE`, `vapid_key_of`, `new_vapid_key_text`, `load_vapid_key`), `agent_inbox/cli.py` (new command), the contracts (C0.7's table, C7.6, new C7.10, C13)
- Test: `tests/test_push_config.py` (new), `tests/test_web_config.py`, `tests/test_foundation.py`

**Interfaces:**
- Consumes: `Config.listen`; the keychain's mechanism as the tag key and the webhook's address use it: `run(list(ARGV), capture_output=True, text=True, timeout=KEYCHAIN_TIMEOUT_S)`, `run` a parameter whose default is `subprocess.run` and which a test replaces.
- Produces, in `agent_inbox/config.py`:
  - `KEYS` gains `push_contact`. `Config.push_contact: str | None`, the last field: the VAPID `sub`, None while web push is off.
  - `VAPID_KEYCHAIN_ARGV = ("/usr/bin/security", "find-generic-password", "-s", "agent-inbox-vapid-key", "-w")`; `VAPID_FILE = "vapid-key"`.
  - `new_vapid_key_text() -> str`: a new P-256 private key as 43 characters of base64url, its 32-byte scalar.
  - `vapid_key_of(text: str) -> ec.EllipticCurvePrivateKey`: the key such a text holds; ValueError, whose text is `not a VAPID key`, for anything else.
  - `load_vapid_key(cfg: Config, run=subprocess.run) -> ec.EllipticCurvePrivateKey | None`: None with no `push_contact`, and nothing is then read; else the keychain's in production and the file's in development. A key that cannot be read is a RuntimeError that stops the start, by these sentences and never with the key in it: `the keychain did not give up the VAPID key in time`; `the keychain would not give up the VAPID key`; `the VAPID key is not 43 characters of base64url that hold a P-256 private key`; `the development gateway's vapid-key cannot be read in its state directory: <strerror>`; `the development gateway's vapid-key must be mode 0600`.
- Produces, at the terminal: `agent-inbox vapid new`, `reads_config=False`: one line on stdout, a new key; one line on stderr, word for word `Store it as the keychain item agent-inbox-vapid-key, or for the development gateway as the file vapid-key, mode 0600, in its state directory. A new key ends every web push subscription.`; exit 0. It reads and writes nothing.

- [ ] **Step 1: Write the failing tests**

`tests/test_push_config.py`:

```python
import base64
import re
import subprocess

import pytest
from cryptography.hazmat.primitives.asymmetric import ec

from agent_inbox.cli import main
from agent_inbox.config import (KEYS, VAPID_FILE, VAPID_KEYCHAIN_ARGV, load_config, load_vapid_key, new_vapid_key_text,
                                vapid_key_of)

DEV = 'listen = "loopback"\n'
PROD = ('listen = "loopback"\norigin = "https://inbox.vulcan.lan"\nweb_root = "/srv/inbox-web"\n'
        'forwarders = ["192.168.1.2"]\n')
CONTACT = 'push_contact = "mailto:push@example.invalid"\n'
ORDER = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551     # P-256's: no scalar reaches it


def cfg_of(root, text, env="dev"):
    root.mkdir(parents=True, exist_ok=True)
    (root / "gateway.toml").write_text(text)
    return load_config(env, state_dir=root)


def b64(number):
    return base64.urlsafe_b64encode(number.to_bytes(32, "big")).rstrip(b"=").decode()


def keychain(text, returncode=0):
    def run(argv, **kw):
        run.seen.append((tuple(argv), kw["timeout"]))
        return subprocess.CompletedProcess(argv, returncode, text, "")
    run.seen = []
    return run


def test_push_contact_is_a_mailto_or_an_https_address_and_stands_only_in_the_loopback_mode(tmp_path):
    assert "push_contact" in KEYS and cfg_of(tmp_path, DEV).push_contact is None
    assert cfg_of(tmp_path, DEV + CONTACT).push_contact == "mailto:push@example.invalid"
    assert cfg_of(tmp_path, PROD + 'push_contact = "https://example.invalid/contact"\n', "prod").push_contact == (
        "https://example.invalid/contact")
    for bad in ('"push@example.invalid"', '"http://example.invalid/"', '"mailto:"', '"mailto:a b@example.invalid"',
                '""', '"https://"', '"mailto:x@' + "a" * 250 + '"', '"MAILTO:push@example.invalid"'):
        with pytest.raises(ValueError) as refused:
            cfg_of(tmp_path, DEV + f"push_contact = {bad}\n")
        assert str(refused.value) == (
            "gateway.toml: push_contact must be a mailto: or an https: address of at most 254 characters")
    with pytest.raises(ValueError, match="^gateway.toml: push_contact must be of type str$"):
        cfg_of(tmp_path, DEV + "push_contact = 7\n")
    with pytest.raises(ValueError) as refused:
        cfg_of(tmp_path, 'lan = "192.168.1.20"\nwg = "10.6.0.1"\n' + CONTACT, "prod")
    assert str(refused.value) == 'gateway.toml: push_contact stands only with listen = "loopback"'


def test_the_vapid_key_is_read_once_from_the_keychain_or_the_0600_file_and_only_with_push_contact(tmp_path):
    text = new_vapid_key_text()
    assert re.fullmatch("[A-Za-z0-9_-]{43}", text) and new_vapid_key_text() != text
    scalar = int.from_bytes(base64.urlsafe_b64decode(text + "="), "big")
    assert vapid_key_of(text).private_numbers().private_value == scalar
    assert isinstance(vapid_key_of(text).curve, ec.SECP256R1)
    run = keychain(text + "\n")
    key = load_vapid_key(cfg_of(tmp_path / "prod", PROD + CONTACT, "prod"), run=run)
    assert key.private_numbers().private_value == scalar and run.seen == [(VAPID_KEYCHAIN_ARGV, 30)]
    assert VAPID_KEYCHAIN_ARGV == ("/usr/bin/security", "find-generic-password", "-s", "agent-inbox-vapid-key", "-w")
    assert load_vapid_key(cfg_of(tmp_path / "off", PROD, "prod"), run=None) is None      # no contact: nothing is read
    dev = cfg_of(tmp_path / "dev", DEV + CONTACT)
    (dev.state_dir / VAPID_FILE).write_text(text + "\n")
    (dev.state_dir / VAPID_FILE).chmod(0o600)
    assert load_vapid_key(dev, run=None).private_numbers().private_value == scalar       # development runs no security
    assert load_vapid_key(cfg_of(tmp_path / "dev-off", DEV), run=None) is None


@pytest.mark.parametrize("offered", ["A" * 43, b64(ORDER), "!" * 43, "x" * 42, "x" * 44, "", "x" * 43 + "="])
def test_a_key_that_cannot_be_read_stops_the_start_and_is_never_said(tmp_path, offered):       # Review Focus 2
    form = "the VAPID key is not 43 characters of base64url that hold a P-256 private key"
    prod = cfg_of(tmp_path / "prod", PROD + CONTACT, "prod")
    with pytest.raises(RuntimeError) as stopped:
        load_vapid_key(prod, run=keychain(offered + "\n"))
    assert str(stopped.value) == form
    with pytest.raises(ValueError, match="^not a VAPID key$"):
        vapid_key_of(offered)
    dev = cfg_of(tmp_path / "dev", DEV + CONTACT)
    with pytest.raises(RuntimeError, match="^the development gateway's vapid-key cannot be read in its state "
                                           "directory: No such file or directory$"):
        load_vapid_key(dev, run=None)
    path = dev.state_dir / VAPID_FILE
    path.write_text(offered + "\n")
    path.chmod(0o600)
    with pytest.raises(RuntimeError) as stopped:
        load_vapid_key(dev, run=None)
    assert str(stopped.value) == form


def test_the_keychains_refusals_and_a_file_others_can_read(tmp_path):
    good = new_vapid_key_text()
    prod = cfg_of(tmp_path / "prod", PROD + CONTACT, "prod")
    with pytest.raises(RuntimeError, match="^the keychain would not give up the VAPID key$"):
        load_vapid_key(prod, run=keychain("", returncode=44))
    def hung(argv, **kw):
        raise subprocess.TimeoutExpired(argv, kw["timeout"])
    with pytest.raises(RuntimeError, match="^the keychain did not give up the VAPID key in time$"):
        load_vapid_key(prod, run=hung)
    dev = cfg_of(tmp_path / "dev", DEV + CONTACT)
    path = dev.state_dir / VAPID_FILE
    path.write_text(good + "\n")
    for mode in (0o640, 0o604, 0o660):
        path.chmod(mode)
        with pytest.raises(RuntimeError) as stopped:
            load_vapid_key(dev, run=None)
        assert str(stopped.value) == "the development gateway's vapid-key must be mode 0600" and good not in str(stopped.value)


def test_vapid_new_prints_one_key_for_john_to_store_and_writes_nothing(tmp_path, capsys):
    argv = ["--env", "dev", "--state-dir", str(tmp_path), "vapid", "new"]
    assert main(argv) == 0
    first = capsys.readouterr()
    assert re.fullmatch("[A-Za-z0-9_-]{43}\n", first.out) and vapid_key_of(first.out.strip())
    assert first.err == ("Store it as the keychain item agent-inbox-vapid-key, or for the development gateway as the "
                         "file vapid-key, mode 0600, in its state directory. A new key ends every web push "
                         "subscription.\n")
    assert main(argv) == 0 and capsys.readouterr().out != first.out
    assert list(tmp_path.iterdir()) == []                   # no file, no store, no gateway.toml asked for
```

Existing tests that change, because the key is now listed, and for no other reason: `tests/test_web_config.py::test_the_web_keys_are_listed_and_push_contact_is_not` is renamed `test_the_web_keys_and_push_contact_are_listed`, and its last line becomes `assert {"listen", *WEB_KEYS, "push_contact"} <= KEYS`; `tests/test_foundation.py::test_config_takes_every_key_it_lists` subtracts `{"push_contact"}` beside `set(WEB_KEYS)`.

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_push_config.py -q`
Expected: FAIL at the import of `VAPID_FILE`.

- [ ] **Step 3: Implement**

- `config.py`: the names of Produces. `push_contact` is read after `listen`: in `addresses` mode its presence is `gateway.toml: push_contact stands only with listen = "loopback"`; its form is `mailto:` and one `@` with printable ASCII and no space on each side, or `https://` and at least one printable ASCII character with no space, 254 characters at most; the refusal never says the value. `load_vapid_key` follows `load_webhook`: the production branch runs `VAPID_KEYCHAIN_ARGV` under the same timeout; the development branch reads the file, whose mode must grant nothing to the group or to others; one final line break is stripped from either.
- `cli.py`: `@command("vapid new", "print a new VAPID key for web push, for John to store; nothing is written", reads_config=False)`.

- [ ] **Step 4: Amend the contracts**

- C0.7's configuration table gains the row `push_contact`: optional; a `mailto:` or an `https:` address of at most 254 characters, which the push services see as the VAPID `sub`; only with `listen = "loopback"`; with it web push is configured (C7.10).
- C7.6 gains a last bullet: web push's two secrets of its own, the VAPID key and each subscription's endpoint, are C7.10's.
- A new section after C7.9, headed `### 7.10 Web push (CC-87 to CC-89, CC-91)`: one opening sentence (a second carrier of C7.8's decisions, to each paired browser that subscribes; the design of 2026-11-16, sections 10.2 and 10.3), then **Configuration, whole or absent** (CC-87): web push is on while `gateway.toml` holds `push_contact`; the VAPID key is then read once at the start, in production the generic-password item `agent-inbox-vapid-key` of hera's login keychain through `/usr/bin/security find-generic-password -s agent-inbox-vapid-key -w`, in development the one line of the file `vapid-key`, mode 0600, in the state directory; its form, 43 characters of base64url; a key that cannot be read or is out of form stops the start, and without `push_contact` the key is never read; `agent-inbox vapid new` prints a new one and writes nothing; the key is never written to a log or the audit. Later tasks add their own paragraphs to this section.
- C13 gains `- **CC-87.**`.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_push_config.py tests/test_web_config.py tests/test_foundation.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/config.py gateway/agent_inbox/cli.py gateway/tests/test_push_config.py gateway/tests/test_web_config.py gateway/tests/test_foundation.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: push_contact, the VAPID key read once at the start, and vapid new" -m "$TRAILERS" -- <the same paths>
```

### Task 8: RFC 8291: one `aes128gcm` record, tested against the RFC's own answer (10.2, "Encryption")

**Files:**
- Create: `agent_inbox/notify/webpush.py`
- Modify: the contracts (C7.10, C12)
- Test: `tests/test_webpush.py` (new)

**Interfaces:**
- Produces, in `agent_inbox/notify/webpush.py`:
  - `b64u(data: bytes) -> str` and `unb64u(text: str) -> bytes`: base64url without padding; `unb64u` is strict, a ValueError for a character outside the alphabet, a `=`, or a text that does not encode back to itself.
  - `PLAINTEXT_MOST = 3993`: what one record holds under a push service's 4,096 bytes (86 of header, 1 of delimiter, 16 of tag).
  - `check_keys(p256dh: bytes, auth: bytes) -> None`: ValueError unless `p256dh` is 65 bytes, begins `0x04` and is a point on P-256, and `auth` is 16 bytes.
  - `encrypt(plaintext: bytes, p256dh: bytes, auth: bytes, *, salt: bytes | None = None, key: ec.EllipticCurvePrivateKey | None = None) -> bytes`: the message body of RFC 8291, one record. `salt` and `key` are given by the known-answer test alone; with neither, each message has 16 fresh random bytes and a fresh P-256 key. ValueError for keys `check_keys` refuses and for a plaintext over `PLAINTEXT_MOST`.

- [ ] **Step 1: Write the failing tests**

`tests/test_webpush.py`:

```python
import base64

import pytest
from cryptography.hazmat.primitives.asymmetric import ec

from agent_inbox.notify import webpush
from agent_inbox.notify.webpush import PLAINTEXT_MOST, b64u, check_keys, encrypt, unb64u

# RFC 8291, Appendix A: published values, checked with the cryptography library when this plan was written.
PLAINTEXT = b"When I grow up, I want to be a watermelon"
AS_PRIVATE = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"
AS_PUBLIC = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8"
UA_PRIVATE = "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94"
UA_PUBLIC = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"
SALT = "DGv6ra1nlYgDCS1FRnbzlw"
AUTH = "BTBZMqHH6r4Tts7J_aSIgg"
MESSAGE = ("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3"
           "jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN")


def raw(text):
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def key_of(text):
    return ec.derive_private_key(int.from_bytes(raw(text), "big"), ec.SECP256R1())


def test_rfc_8291s_appendix_a_is_the_known_answer():
    made = encrypt(PLAINTEXT, raw(UA_PUBLIC), raw(AUTH), salt=raw(SALT), key=key_of(AS_PRIVATE))
    assert made == raw(MESSAGE) and b64u(made) == MESSAGE and len(made) == 144
    assert (made[:16], made[16:20], made[20], made[21:86]) == (raw(SALT), (4096).to_bytes(4, "big"), 65, raw(AS_PUBLIC))


def test_each_message_has_a_salt_and_a_key_of_its_own():
    first, second = (encrypt(PLAINTEXT, raw(UA_PUBLIC), raw(AUTH)) for _ in range(2))
    assert len(first) == len(second) == 144
    assert first[:16] != second[:16] and first[21:86] != second[21:86] and first[86:] != second[86:]
    for message in (first, second):
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), message[21:86])      # a point on the curve


def test_one_record_holds_3993_bytes_and_no_more():
    assert PLAINTEXT_MOST == 3993
    assert len(encrypt(b"", raw(UA_PUBLIC), raw(AUTH))) == 103
    assert len(encrypt(b"x" * 3993, raw(UA_PUBLIC), raw(AUTH))) == 4096
    with pytest.raises(ValueError):
        encrypt(b"x" * 3994, raw(UA_PUBLIC), raw(AUTH))


@pytest.mark.parametrize("p256dh, auth", [
    (raw(UA_PUBLIC)[:64], raw(AUTH)), (raw(UA_PUBLIC) + b"\x00", raw(AUTH)), (b"\x04" + b"\x01" * 64, raw(AUTH)),
    (b"\x02" + raw(UA_PUBLIC)[1:33], raw(AUTH)),            # the same point compressed: not what a browser gives
    (b"", raw(AUTH)), (raw(UA_PUBLIC), raw(AUTH)[:15]), (raw(UA_PUBLIC), raw(AUTH) + b"\x00"), (raw(UA_PUBLIC), b"")])
def test_a_key_that_is_no_uncompressed_point_or_an_auth_that_is_not_16_bytes_is_refused(p256dh, auth):
    with pytest.raises(ValueError):
        check_keys(p256dh, auth)
    with pytest.raises(ValueError):
        encrypt(PLAINTEXT, p256dh, auth)
    check_keys(raw(UA_PUBLIC), raw(AUTH))


def test_base64url_is_read_strictly():
    assert unb64u(SALT) == raw(SALT) and b64u(raw(SALT)) == SALT and unb64u("") == b""
    for text in (SALT + "=", SALT[:-1] + "+", SALT[:-1] + "/", SALT + " ", SALT[:-1] + "x", "A"):
        with pytest.raises(ValueError):
            unb64u(text)
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_webpush.py -q`
Expected: FAIL at the import of `agent_inbox.notify.webpush`.

- [ ] **Step 3: Implement `agent_inbox/notify/webpush.py`**, with a module docstring that names the two RFCs and says that it reads no store and logs nothing. The algorithm, which the signature and the test do not spell:

```
shared   = ECDH(sender's private key, the browser's p256dh)
ikm      = HKDF-SHA-256(salt = auth, ikm = shared, info = "WebPush: info" 0x00 p256dh sender_public, 32 bytes)
cek      = HKDF-SHA-256(salt = salt, ikm = ikm, info = "Content-Encoding: aes128gcm" 0x00, 16 bytes)
nonce    = HKDF-SHA-256(salt = salt, ikm = ikm, info = "Content-Encoding: nonce" 0x00, 12 bytes)
record   = AES-128-GCM(cek, nonce, plaintext 0x02, no associated data)
message  = salt (16) | 4096 as 4 bytes, big-endian | 65 as 1 byte | sender_public (65) | record
```

Both public keys are the 65-byte uncompressed points.

- [ ] **Step 4: Amend the contracts**

- C7.10 gains **Encryption** (CC-88): every push is one `aes128gcm` record of RFC 8291, made with a fresh P-256 key and a fresh 16-byte salt for each message from the subscription's `p256dh` and `auth`; the push service reads none of it; the plaintext is at most 3,993 bytes, and the payload's own bound is lower (below).
- C12 gains, after H1, `### W1: web push encryption (C7.10)`: the gateway's encryption gives RFC 8291's Appendix A message for that appendix's plaintext, keys, salt and authentication secret; the values are the RFC's and are not repeated but for the message's length, 144 bytes, and its first 22 characters in base64url, `DGv6ra1nlYgDCS1FRnbzlw`, the salt.
- C13 gains `- **CC-88.**`: the push message. Tasks 9, 10, 12 and 17 each add their clause to the line: the token, the hosts, the call, the payload.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_webpush.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/notify/webpush.py gateway/tests/test_webpush.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: RFC 8291's aes128gcm record, held to the RFC's own answer" -m "$TRAILERS" -- <the same paths>
```

### Task 9: RFC 8292: the VAPID token, one for each audience, reused for an hour (10.2, "VAPID")

**Files:**
- Modify: `agent_inbox/notify/webpush.py` (new `Vapid`), `tests/helpers.py` (`PUSH_CONTACT`, `a_vapid`), the contracts (C7.10)
- Test: `tests/test_webpush.py`

**Interfaces:**
- Consumes: `b64u`, `unb64u` (Task 8); `config.new_vapid_key_text`, `vapid_key_of` (Task 7).
- Produces, in `agent_inbox/notify/webpush.py`:
  - `TOKEN_LIFE_S = 43200`; `TOKEN_REUSE_S = 3600`.
  - `class Vapid`: `Vapid(key: ec.EllipticCurvePrivateKey, contact: str)`; `public_b64: str`, the 65-byte public point as 87 characters of base64url; `authorization(audience: str, now: float) -> str`, the header's value `vapid t=<jwt>, k=<public_b64>`. The token is `b64u(header) "." b64u(claims) "." b64u(signature)`: the header `{"typ":"JWT","alg":"ES256"}` and the claims `{"aud": audience, "exp": int(now) + TOKEN_LIFE_S, "sub": contact}`, each compact JSON in that key order; the signature ECDSA P-256 over SHA-256 of the first two parts joined by `.`, as `r || s`, 32 bytes each. One token is kept for each audience and given again until `TOKEN_REUSE_S` have passed since it was made, or the clock has stepped back behind its making. `repr` shows the public key's first eight characters and nothing of the private key.
- Produces, in `tests/helpers.py`: `PUSH_CONTACT = "mailto:push@example.invalid"`; `a_vapid() -> Vapid`, a key made at the call (`vapid_key_of(new_vapid_key_text())`) with `PUSH_CONTACT`. It is not named `test_...`, so that no module that imports it collects it.

- [ ] **Step 1: Write the failing tests**

`tests/test_webpush.py` gains (it imports `json`, `hashes`, `InvalidSignature`, `encode_dss_signature`, `new_vapid_key_text` and `vapid_key_of` from `agent_inbox.config`, and `PUSH_CONTACT` and `a_vapid` from `tests.helpers`):

```python
T0 = 1794090010.0


def token_of(header):
    scheme, _, rest = header.partition(" ")
    fields = dict(part.split("=", 1) for part in rest.split(", "))
    assert scheme == "vapid" and list(fields) == ["t", "k"]
    return fields["t"], fields["k"]


def verified(token, public):
    """The header and the claims of `token`, once its ES256 signature verifies under the point `public`: a push
    service's check, written here with the cryptography library alone."""
    head, claims, signature = token.split(".")
    pair = unb64u(signature)
    assert len(pair) == 64
    numbers = encode_dss_signature(int.from_bytes(pair[:32], "big"), int.from_bytes(pair[32:], "big"))
    key = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), public)
    key.verify(numbers, f"{head}.{claims}".encode("ascii"), ec.ECDSA(hashes.SHA256()))
    return json.loads(unb64u(head)), json.loads(unb64u(claims))


def test_a_vapid_token_is_es256_over_aud_exp_and_sub():
    vapid = a_vapid()
    public = unb64u(vapid.public_b64)
    assert len(vapid.public_b64) == 87 and len(public) == 65 and public[0] == 4
    token, k = token_of(vapid.authorization("https://fcm.googleapis.com", T0))
    assert k == vapid.public_b64
    head, claims = verified(token, public)
    assert head == {"typ": "JWT", "alg": "ES256"} and list(claims) == ["aud", "exp", "sub"]
    assert claims == {"aud": "https://fcm.googleapis.com", "exp": 1794090010 + 43200, "sub": PUSH_CONTACT}
    with pytest.raises(InvalidSignature):
        verified(token, unb64u(a_vapid().public_b64))       # another key's point does not verify it
    head, body, signature = token.split(".")
    forged = ".".join((head, b64u(json.dumps({**claims, "aud": "https://evil.example"}).encode()), signature))
    with pytest.raises(InvalidSignature):
        verified(forged, public)


def test_one_token_for_each_audience_is_reused_for_an_hour():
    vapid = a_vapid()
    first = vapid.authorization("https://fcm.googleapis.com", T0)
    assert vapid.authorization("https://fcm.googleapis.com", T0 + 3599) == first
    later = vapid.authorization("https://fcm.googleapis.com", T0 + 3600)
    assert later != first
    assert verified(token_of(later)[0], unb64u(vapid.public_b64))[1]["exp"] == 1794090010 + 3600 + 43200
    apple = vapid.authorization("https://web.push.apple.com", T0 + 3600)
    assert verified(token_of(apple)[0], unb64u(vapid.public_b64))[1]["aud"] == "https://web.push.apple.com"
    assert vapid.authorization("https://fcm.googleapis.com", T0 + 3601) == later           # each audience its own
    assert vapid.authorization("https://fcm.googleapis.com", T0) != later                  # a clock that stepped back


def test_a_vapid_shows_nothing_of_its_private_key():
    text = new_vapid_key_text()
    vapid = webpush.Vapid(vapid_key_of(text), PUSH_CONTACT)
    assert repr(vapid) == f"Vapid({vapid.public_b64[:8]}...)" and text not in repr(vapid) and text not in str(vapid)
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_webpush.py -q -k "vapid or token"`
Expected: FAIL at the import of `a_vapid`.

- [ ] **Step 3: Implement** `Vapid` and the two helpers as Produces says. The signature is made with `key.sign(data, ec.ECDSA(hashes.SHA256()))` and read with `decode_dss_signature`; no JWT library.

- [ ] **Step 4: Amend the contracts**: C7.10 gains **The token** (CC-88): RFC 8292's, with the exact header, claims and lifetimes of Produces; `aud` the endpoint's origin; `Authorization: vapid t=<jwt>, k=<public key>`; one token for each audience, reused for an hour; what a push service learns from it is `push_contact` and the public key.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_webpush.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/notify/webpush.py gateway/tests/helpers.py gateway/tests/test_webpush.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: RFC 8292's VAPID token, ES256 with the cryptography library, one an audience for an hour" -m "$TRAILERS" -- <the same paths>
```

### Task 10: Which addresses may be called: the endpoint's form and the host allow-list (10.2, "Hosts"; Review Focus 3)

**Files:**
- Create: `agent_inbox/notify/pushcall.py`
- Modify: the contracts (C7.10)
- Test: `tests/test_pushcall.py` (new)

**Interfaces:**
- Consumes: `vocab.GatewayError`, the codes `malformed` and `push_host_refused` (Task 6).
- Produces, in `agent_inbox/notify/pushcall.py`:
  - `ENDPOINT_MOST = 2048`; `PUSH_HOSTS = ("fcm.googleapis.com", "updates.push.services.mozilla.com")`; `PUSH_SUFFIXES = (".push.apple.com", ".notify.windows.com")`.
  - `@dataclass(frozen=True) class Endpoint`: `url: str`, with `repr=False`; `host: str`; `audience: str`, the address's scheme and authority, RFC 8292's `aud`; `sha256: str`, the SHA-256 of the UTF-8 of `url`, lowercase hex.
  - `parse_endpoint(text: object, env: str) -> Endpoint`: the address in its form, else `GatewayError("malformed")`.
  - `check_host(endpoint: Endpoint, env: str) -> None`: `GatewayError("push_host_refused")` unless the host is listed.
  - `usable(text: object, env: str) -> Endpoint`: both, in that order.
- **The form**, whole (`fullmatch`): `https://`, a host, `/`, and the rest; 2,048 characters at most. The host is 253 characters at most, lowercase labels of 1 to 63 characters of `[a-z0-9-]`, each beginning and ending with a letter or a digit, a dot between each two: so no user, no port, no capital, no final dot, no empty label, no bracket and nothing outside ASCII. The rest is printable ASCII (`0x21` to `0x7e`) without `#`: a path and, where the service has one, a query; no fragment, no space, no control. In development one more form is taken: `http://127.0.0.1:<port>/` and such a rest, the port 1 to 65535 written with no leading zero, which is the fleet's fake.
- **The hosts**: one of `PUSH_HOSTS` exactly, or a host that ends in one of `PUSH_SUFFIXES`, the dot included, so that a label must stand before it; in development the fake's form passes too.

- [ ] **Step 1: Write the failing tests**

`tests/test_pushcall.py`:

```python
import hashlib

import pytest

from agent_inbox.notify.pushcall import Endpoint, check_host, parse_endpoint, usable
from agent_inbox.vocab import GatewayError

FCM = "https://fcm.googleapis.com/fcm/send/abc:DEF_-123"
MALFORMED = [
    None, 7, b"https://fcm.googleapis.com/x", "", "fcm.googleapis.com/x", "//fcm.googleapis.com/x",
    "http://fcm.googleapis.com/x", "HTTPS://fcm.googleapis.com/x", "ftp://fcm.googleapis.com/x",
    "https://fcm.googleapis.com", "https://fcm.googleapis.com?x=1",                      # no path
    "https://user@fcm.googleapis.com/x", "https://user:pw@fcm.googleapis.com/x",         # a user
    "https://fcm.googleapis.com@evil.example/x", "https://evil.example\\@fcm.googleapis.com/x",
    "https://fcm.googleapis.com%2f@evil.example/x", "https://fcm.googleapis.com%40evil.example/x",
    "https://fcm.googleapis.com:443/x", "https://fcm.googleapis.com:8443/x", "https://fcm.googleapis.com:/x",   # a port
    "https://fcm.googleapis.com./x", "https://.fcm.googleapis.com/x", "https://fcm..googleapis.com/x",          # dots
    "https://FCM.googleapis.com/x", "https://fcm.googleapis.COM/x",                      # capitals
    "https://f\u0441m.googleapis.com/x", "https://fcm.googleapis.com\u3002evil.example/x",   # outside ASCII
    "https://-fcm.googleapis.com/x", "https://fcm-.googleapis.com/x", "https://" + "a" * 64 + ".push.apple.com/x",
    "https://[::1]/x", "https://fcm.googleapis.com/x#frag", "https://fcm.googleapis.com/x y",
    "https://fcm.googleapis.com/x\n", "https://fcm.googleapis.com/x\x00", "https://fcm.googleapis.com/\u00e9",
    " https://fcm.googleapis.com/x", "https://fcm.googleapis.com/x ",
    "https://fcm.googleapis.com/" + "x" * 2022,                                          # 2,049 characters
    "http://127.0.0.1:7446/push/abc"]                                                    # the fake, in production
REFUSED = [
    "https://example.com/x", "https://evil.example/fcm.googleapis.com", "https://fcm.googleapis.com.evil.example/x",
    "https://web.push.apple.com.evil.example/x", "https://evilpush.apple.com/x", "https://push.apple.com/x",
    "https://notify.windows.com/x", "https://xfcm.googleapis.com/x", "https://sub.fcm.googleapis.com/x",
    "https://updates.push.services.mozilla.com.example.org/x", "https://mozilla.com/x",
    "https://17.0.0.1/x", "https://127.0.0.1/x", "https://localhost/x", "https://xn--fcm-googleapis-com.example/x",
    "https://inbox.vulcan.lan/v1/ha/answer", "https://hera.lan/x"]
ALLOWED = [
    (FCM, "fcm.googleapis.com"),
    ("https://updates.push.services.mozilla.com/wpush/v2/gAAAAA", "updates.push.services.mozilla.com"),
    ("https://web.push.apple.com/QGuXB5bE9x", "web.push.apple.com"),
    ("https://db5p.notify.windows.com/w/?token=AwYAAAD%2f", "db5p.notify.windows.com"),
    ("https://fcm.googleapis.com/" + "x" * 2021, "fcm.googleapis.com")]                  # 2,048 characters


@pytest.mark.parametrize("text", MALFORMED)
def test_an_endpoint_out_of_form_is_malformed_and_never_reaches_the_host_rule(text):       # Review Focus 3
    for check in (parse_endpoint, usable):
        with pytest.raises(GatewayError) as refusal:
            check(text, "prod")
        assert refusal.value.code == "malformed"


@pytest.mark.parametrize("text", REFUSED)
def test_only_the_listed_hosts_pass(text):                                                 # Review Focus 3
    for env in ("prod", "dev"):
        endpoint = parse_endpoint(text, env)                # its form is an address's
        for refuse in (lambda: check_host(endpoint, env), lambda: usable(text, env)):
            with pytest.raises(GatewayError) as refusal:
                refuse()
            assert refusal.value.code == "push_host_refused"


@pytest.mark.parametrize("text, host", ALLOWED)
def test_a_push_services_address_is_taken_as_it_stands(text, host):
    for env in ("prod", "dev"):
        endpoint = usable(text, env)
        assert endpoint == Endpoint(url=text, host=host, audience="https://" + host,
                                    sha256=hashlib.sha256(text.encode()).hexdigest())
        assert text not in repr(endpoint) and text.rpartition("/")[2] not in repr(endpoint) and host in repr(endpoint)


def test_development_also_takes_the_fleets_fake_on_loopback_over_http():
    endpoint = usable("http://127.0.0.1:7446/push/abc", "dev")
    assert (endpoint.host, endpoint.audience) == ("127.0.0.1", "http://127.0.0.1:7446")
    for text in ("http://127.0.0.2:7446/push/abc", "http://localhost:7446/push/abc", "http://127.0.0.1/push/abc",
                 "http://127.0.0.1:70000/push/abc", "http://127.0.0.1:07446/push/abc", "http://127.0.0.1:7446",
                 "http://user@127.0.0.1:7446/push/abc", "http://192.168.1.20:7446/push/abc"):
        with pytest.raises(GatewayError) as refusal:
            usable(text, "dev")
        assert refusal.value.code == "malformed", text
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_pushcall.py -q`
Expected: FAIL at the import of `agent_inbox.notify.pushcall`.

- [ ] **Step 3: Implement** the names of Produces, by two compiled patterns used with `fullmatch` and no URL library: a library that forgives is what a crafted address is written for. The module docstring says what the rule is for (6.3's last row: a push service sees hera's address, the endpoint, timing and size; nothing else is ever called) and that nothing here logs.

- [ ] **Step 4: Amend the contracts**: C7.10 gains **Hosts** (CC-88): the form and the list, as Interfaces has them, in the contracts' words; that an address out of form is `malformed` and one of another host `push_host_refused`; that the rule is asked again before every send (Tasks 17 and 19); and that the development gateway also takes its fake on loopback.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_pushcall.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/notify/pushcall.py gateway/tests/test_pushcall.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: a push endpoint's form and the four hosts it may name" -m "$TRAILERS" -- <the same paths>
```

### Task 11: The development fleet's fake push service, and `dev-fleet push` (the design's section 11; D)

**Files:**
- Create: `agent_inbox/devfleet/fakepush.py`
- Modify: `agent_inbox/cli.py` (new command), `gateway/README.md` ("The development gateway": one part), the contracts (C4.6, C13)
- Test: `tests/test_fakepush.py` (new)

**Interfaces:**
- Consumes: `webpush.b64u`, `unb64u` (Task 8); `Vapid` and `a_vapid` (Task 9); `fleet._development`, `FleetError`; `config.replace_file`.
- Produces, in `agent_inbox/devfleet/fakepush.py`, every entry refusing a production configuration as `fakeha`'s do:
  - `PORT = 7446`; under the state directory `RECORD = Path("fleet") / "push" / "calls.jsonl"`, `KEYS = Path("fleet") / "push" / "subscriptions.json"` and `ANSWER = Path("fleet") / "push" / "answer.json"`, which holds `{"status", "retry_after"}`, each file mode 0600 and their directory 0700; `ANSWERS = (201, 404, 410, 429)`.
  - `new_subscription(cfg: Config, *, port: int = PORT) -> dict`: a subscription of the fake's own, as a browser's `PushSubscription` gives one: `{"endpoint": "http://127.0.0.1:<port>/push/<token>", "p256dh": <87 characters>, "auth": <22 characters>}`, the token 22 characters of base64url. Its private key and its `auth` are kept in `KEYS` under the token, so that the fake can decrypt.
  - `answer_with(cfg: Config, status: int, retry_after: int | None = None) -> None`: what the fake answers from now on; a status outside `ANSWERS` is a FleetError.
  - `decrypt(message: bytes, key: ec.EllipticCurvePrivateKey, auth: bytes) -> bytes`: the receiving side of RFC 8291, the plaintext without its delimiter; ValueError for a message it cannot open.
  - `take(cfg: Config, token: str, headers: Mapping[str, str], body: bytes, *, audience: str, now: float) -> tuple[int, dict[str, str]]`: one call judged, recorded and answered: the status and the response's headers. In this order: a token `KEYS` does not hold, 404, problem `token`; a `Content-Encoding` other than `aes128gcm`, or a `TTL` that is no whole number, 400, `encoding`; an `Authorization` that is not `vapid t=<jwt>, k=<key>` whose token verifies under `k` with `aud` equal to `audience`, `exp` after `now` and at most 86,400 s on, and `sub` beginning `mailto:` or `https:`, 403, `vapid`; a body the token's keys do not open, 400, `decrypt`; a plaintext that is no JSON object, 400, `payload`; else the status `answer_with` set, 201 before any, with `Retry-After` on a 429 that has one.
  - `calls(cfg: Config) -> list[dict]`: the record, oldest first, each `{"at", "token", "status", "ttl", "topic", "urgency", "vapid", "payload", "problem"}`: `payload` the decrypted object or None, `problem` None or one of the five words, `vapid` `ok` or `refused`. The record holds no `Authorization` value.
  - `app(cfg: Config) -> web.Application`: `POST /push/{token}` alone, each call given to `take` with the audience `http://127.0.0.1:<the port it is served on>` and the wall clock. `serve(cfg: Config) -> None`: on 127.0.0.1's `PORT` until cancelled.
- Produces, at the terminal: `agent-inbox --env dev dev-fleet push`, with `--new` (print a new subscription as one line of JSON, `--port N` beside it), `--answer STATUS` (with `--retry-after S`), `--calls` (print the record, one line of JSON each), or none of them, which serves until Ctrl-C. Two of the three together is `dev-fleet push takes one of --new, --answer and --calls`, exit 1.

- [ ] **Step 1: Write the failing tests**

`tests/test_fakepush.py`:

```python
import json
import re
import shutil
import stat

import aiohttp
import pytest
from aiohttp.test_utils import TestServer

from agent_inbox.cli import main
from agent_inbox.devfleet import fakepush
from agent_inbox.devfleet.fleet import FleetError
from agent_inbox.notify import webpush
from tests.helpers import CTX_NOW, a_vapid, make_ctx, run

HOME = "http://127.0.0.1:7446"
PAYLOAD = {"v": 1, "kind": "test", "tag": "0123456789abcdef", "title": "Agent inbox", "body": "x", "level": "active",
           "path": "/stream", "badge": 0, "at": "2026-11-07T22:20:10.000Z"}


def dev(tmp_path):
    return make_ctx(tmp_path, "dev").cfg


def sealed(sub, vapid, payload=PAYLOAD, now=CTX_NOW, audience=HOME, **over):
    """What the gateway sends to `sub` for `payload`: the encrypted body, and its headers with `over` applied."""
    body = webpush.encrypt(json.dumps(payload).encode(), webpush.unb64u(sub["p256dh"]), webpush.unb64u(sub["auth"]))
    headers = {"TTL": "86400", "Topic": payload["tag"], "Urgency": "high", "Content-Encoding": "aes128gcm",
               "Authorization": vapid.authorization(audience, now), **over}
    return body, {name: value for name, value in headers.items() if value is not None}


def token_of(sub):
    return sub["endpoint"].rpartition("/")[2]


def told(cfg):
    last = fakepush.calls(cfg)[-1]
    return last["status"], last["problem"], last["payload"]


def test_a_subscription_is_the_fakes_own_and_its_private_half_stays_in_the_state_directory(tmp_path):
    cfg = dev(tmp_path)
    sub = fakepush.new_subscription(cfg)
    assert list(sub) == ["endpoint", "p256dh", "auth"] and (len(sub["p256dh"]), len(sub["auth"])) == (87, 22)
    assert re.fullmatch(r"http://127\.0\.0\.1:7446/push/[A-Za-z0-9_-]{22}", sub["endpoint"])
    webpush.check_keys(webpush.unb64u(sub["p256dh"]), webpush.unb64u(sub["auth"]))
    kept = cfg.state_dir / fakepush.KEYS
    assert stat.S_IMODE(kept.stat().st_mode) == 0o600 and stat.S_IMODE(kept.parent.stat().st_mode) == 0o700
    assert fakepush.new_subscription(cfg, port=50123)["endpoint"].startswith("http://127.0.0.1:50123/push/")
    assert len(json.loads(kept.read_text())) == 2
    shutil.rmtree(cfg.state_dir / "fleet")                  # what `dev-fleet reset` removes
    assert fakepush.calls(cfg) == []
    with pytest.raises(FleetError, match="--env dev"):
        fakepush.new_subscription(make_ctx(tmp_path / "prod").cfg)


def test_the_fake_opens_what_it_is_sent_records_it_without_the_token_and_answers_201(tmp_path):
    cfg, vapid = dev(tmp_path), a_vapid()
    sub = fakepush.new_subscription(cfg)
    body, headers = sealed(sub, vapid)
    assert fakepush.take(cfg, token_of(sub), headers, body, audience=HOME, now=CTX_NOW) == (201, {})
    (call,) = fakepush.calls(cfg)
    assert {key: call[key] for key in call if key != "at"} == {
        "token": token_of(sub), "status": 201, "ttl": 86400, "topic": PAYLOAD["tag"], "urgency": "high",
        "vapid": "ok", "payload": PAYLOAD, "problem": None}
    written = (cfg.state_dir / fakepush.RECORD).read_text()
    assert "vapid t=" not in written and headers["Authorization"].split("t=")[1].split(",")[0] not in written


@pytest.mark.parametrize("status, retry, headers", [(201, None, {}), (404, None, {}), (410, None, {}),
                                                    (429, 30, {"Retry-After": "30"}), (429, None, {})])
def test_the_fake_answers_what_it_was_told_to(tmp_path, status, retry, headers):
    cfg, vapid = dev(tmp_path), a_vapid()
    sub = fakepush.new_subscription(cfg)
    fakepush.answer_with(cfg, status, retry)
    for _ in range(2):                                      # until it is told otherwise
        assert fakepush.take(cfg, token_of(sub), *reversed(sealed(sub, vapid)), audience=HOME, now=CTX_NOW) == (
            status, headers)
    assert told(cfg) == (status, None, PAYLOAD)             # it opened the body whatever it then answered
    fakepush.answer_with(cfg, 201)
    assert fakepush.take(cfg, token_of(sub), *reversed(sealed(sub, vapid)), audience=HOME, now=CTX_NOW)[0] == 201
    with pytest.raises(FleetError):
        fakepush.answer_with(cfg, 500)


def test_the_fake_refuses_what_no_push_service_would_take(tmp_path):
    cfg, vapid = dev(tmp_path), a_vapid()
    sub, other = fakepush.new_subscription(cfg), fakepush.new_subscription(cfg)
    def answer(body, headers, token=None, now=CTX_NOW):
        status, _ = fakepush.take(cfg, token or token_of(sub), headers, body, audience=HOME, now=now)
        assert told(cfg) == (status, told(cfg)[1], None)    # nothing of a refused call is kept as a payload
        return status, told(cfg)[1]
    body, headers = sealed(sub, vapid)
    assert answer(body, headers, token="A" * 22) == (404, "token")
    assert answer(*sealed(sub, vapid, **{"Content-Encoding": "aesgcm"})) == (400, "encoding")
    assert answer(*sealed(sub, vapid, TTL=None)) == (400, "encoding")
    assert answer(*sealed(sub, vapid, TTL="soon")) == (400, "encoding")
    assert answer(*sealed(sub, vapid, Authorization=None)) == (403, "vapid")
    assert answer(*sealed(sub, vapid, audience="https://fcm.googleapis.com")) == (403, "vapid")
    assert answer(body, headers, now=CTX_NOW + 43201) == (403, "vapid")                    # the token has run out
    stolen = headers["Authorization"].replace(vapid.public_b64, a_vapid().public_b64)
    assert answer(body, {**headers, "Authorization": stolen}) == (403, "vapid")            # another key's `k`
    assert answer(sealed(other, vapid)[0], headers) == (400, "decrypt")                    # sealed for another browser
    blob = webpush.encrypt(b"[1]", webpush.unb64u(sub["p256dh"]), webpush.unb64u(sub["auth"]))
    assert answer(blob, headers) == (400, "payload")


def test_the_served_fake_takes_a_post_to_its_one_route(tmp_path):
    cfg, vapid = dev(tmp_path), a_vapid()
    async def go():
        async with TestServer(fakepush.app(cfg)) as served, aiohttp.ClientSession() as http:
            home = f"http://127.0.0.1:{served.port}"
            sub = fakepush.new_subscription(cfg, port=served.port)
            body, headers = sealed(sub, vapid, audience=home, now=fakepush.time.time())
            async with http.get(sub["endpoint"]) as reply:
                assert reply.status == 405                  # POST alone
            async with http.post(home + "/elsewhere", data=body, headers=headers) as reply:
                assert reply.status == 404
            async with http.post(sub["endpoint"], data=body, headers=headers) as reply:
                return reply.status
    assert run(go()) == 201 and told(cfg) == (201, None, PAYLOAD) and len(fakepush.calls(cfg)) == 1


def test_the_push_command_makes_a_subscription_sets_the_answer_and_prints_the_record(tmp_path, capsys, monkeypatch):
    (tmp_path / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "127.0.0.2"\n')
    command = ["--env", "dev", "--state-dir", str(tmp_path), "dev-fleet", "push"]
    assert main([*command, "--new"]) == 0
    sub = json.loads(capsys.readouterr().out)
    assert list(sub) == ["endpoint", "p256dh", "auth"] and ":7446/push/" in sub["endpoint"]
    assert main([*command, "--new", "--port", "50123"]) == 0 and ":50123/push/" in capsys.readouterr().out
    assert main([*command, "--answer", "429", "--retry-after", "30"]) == 0 and capsys.readouterr().out == ""
    assert json.loads((tmp_path / fakepush.ANSWER).read_text()) == {"status": 429, "retry_after": 30}
    assert main([*command, "--calls"]) == 0 and capsys.readouterr().out == ""              # nothing was sent yet
    for words, why in ((["--new", "--calls"], "takes one of --new, --answer and --calls"),
                       (["--retry-after", "3"], "--retry-after goes with --answer"),
                       (["--port", "1"], "--port goes with --new")):
        assert main([*command, *words]) == 1
        said = capsys.readouterr()
        assert why in said.err and said.out == ""
    with pytest.raises(SystemExit):
        main([*command, "--answer", "500"])                 # argparse's own: not one of the four
    served = []
    async def serve(cfg):
        served.append(cfg.state_dir)
        raise KeyboardInterrupt
    monkeypatch.setattr(fakepush, "serve", serve)
    assert main(command) == 0 and served == [tmp_path]
    (tmp_path / "prod").mkdir()
    (tmp_path / "prod" / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "127.0.0.2"\n')
    assert main(["--env", "prod", "--state-dir", str(tmp_path / "prod"), "dev-fleet", "push", "--new"]) == 1
    assert "--env dev" in capsys.readouterr().err
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_fakepush.py -q`
Expected: FAIL at the import of `agent_inbox.devfleet.fakepush`.

- [ ] **Step 3: Implement** `fakepush.py` and the command, as Interfaces says. `decrypt` is Task 8's steps run from the other side: the salt, the record size and the sender's key are read from the message's first 86 bytes, the same two derivations made with the receiver's private key, and the delimiter `0x02` with any zero padding after it removed. The token's check is made with the `cryptography` library alone. The module docstring says, as `fakeha`'s does, what it is for, what its three files hold (the private halves of test subscriptions, which exist only in a development state directory and go with `dev-fleet reset`), and that it is reached only from `dev-fleet push` and the tests.

- [ ] **Step 4: Write the README's part and amend the contracts**

- `gateway/README.md`, "The development gateway", after "The fake Home Assistant": **The fake push service**, three paragraphs: `dev-fleet push` serves it on `http://127.0.0.1:7446` until Ctrl-C, takes what a push service takes, opens each body with the subscription's own keys and records it; `dev-fleet push --new` prints a subscription to stub a browser's `PushManager.subscribe` with; `--answer 201|404|410|429` (with `--retry-after`) sets what it answers, and `--calls` prints what it took, each payload in the clear. No real push service is ever called from development.
- C4.6 gains the fake push service after the fake Home Assistant: its address, its three files, its order of checks, its four answers, and that the development gateway takes its endpoints over `http` (C7.10's Hosts). C13 gains `- **CC-92.**`.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_fakepush.py tests/test_fakeha.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/devfleet/fakepush.py gateway/agent_inbox/cli.py gateway/tests/test_fakepush.py gateway/README.md docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: the fixture fleet's fake push service, which opens what it is sent and answers on command" -m "$TRAILERS" -- <the same paths>
```

### Task 12: The one outbound call: its headers, no redirect, 10 s (10.2, "Headers", "Hosts", "Answers")

**Files:**
- Modify: `agent_inbox/notify/pushcall.py` (new `Answer`, `headers_for`, `send`), `agent_inbox/devfleet/fakepush.py` (new `poster`), the contracts (C7.10)
- Test: `tests/test_pushcall.py`

**Interfaces:**
- Consumes: `Endpoint`, `usable` (Task 10); `Vapid.authorization` (Task 9); `fakepush.app`, `take`, `new_subscription` (Task 11).
- Produces, in `agent_inbox/notify/pushcall.py`:
  - `SEND_TIMEOUT_S = 10.0`; `TTL_S = 86400`; `RETRY_AFTER_MOST_S = 86400`.
  - `@dataclass(frozen=True) class Answer`: `status: int | None`, the response's status, None where none came; `cause: str | None = None`, with no status one of `timeout`, `connect`, `tls`; `retry_after_s: float = 0.0`, a 429's `Retry-After` where it is whole seconds, capped at `RETRY_AFTER_MOST_S`, else 0. Properties `accepted` (the status is 201) and `gone` (404 or 410).
  - `headers_for(vapid: Vapid, endpoint: Endpoint, *, topic: str, urgency: str, now: float) -> dict[str, str]`: exactly `TTL: 86400`, `Topic: <topic>`, `Urgency: <urgency>`, `Content-Encoding: aes128gcm`, `Content-Type: application/octet-stream` and `Authorization`, the token for `endpoint.audience`. `urgency` is `high` or `low`; any other is a ValueError.
  - `async send(endpoint: Endpoint, body: bytes, headers: Mapping[str, str]) -> Answer`: one POST of `body` to `endpoint.url`, as written, byte for byte. It follows no redirect, reads no body of the response, uses no proxy of the environment, and its whole time is capped at `SEND_TIMEOUT_S`. It raises nothing but a cancellation, and logs nothing.
- Produces, in `agent_inbox/devfleet/fakepush.py`: `poster(cfg: Config, clock: Clock) -> Callable[[Endpoint, bytes, Mapping[str, str]], Awaitable[Answer]]`: `send`'s stand-in with no socket, which hands the call to `take` at the clock's time and gives its status and `Retry-After` back as an `Answer`.

- [ ] **Step 1: Write the failing tests**

`tests/test_pushcall.py` gains (it imports `asyncio`, `socket`, `web`, `TestServer`, `fakepush`, `webpush`, `pushcall`, and `CTX_NOW`, `a_vapid`, `make_ctx`, `run`):

```python
def answering(status, headers=None, hits=None):
    """An app with two routes: `/push/x`, which answers `status` with `headers`, and `/moved`, where a redirect
    would lead; each request is noted in `hits` as its path and headers."""
    async def take(request):
        hits.append((request.path, dict(request.headers), await request.read()))
        return web.Response(status=status, headers=headers or {})
    app = web.Application()
    app.router.add_route("*", "/push/x", take)
    app.router.add_route("*", "/moved", take)
    return app


def test_the_headers_are_exactly_the_six():
    vapid = a_vapid()
    endpoint = usable(FCM, "prod")
    headers = pushcall.headers_for(vapid, endpoint, topic="0123456789abcdef", urgency="high", now=CTX_NOW)
    assert headers == {"TTL": "86400", "Topic": "0123456789abcdef", "Urgency": "high",
                       "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
                       "Authorization": vapid.authorization("https://fcm.googleapis.com", CTX_NOW)}
    assert pushcall.headers_for(vapid, endpoint, topic="t", urgency="low", now=CTX_NOW)["Urgency"] == "low"
    with pytest.raises(ValueError):
        pushcall.headers_for(vapid, endpoint, topic="t", urgency="normal", now=CTX_NOW)


def test_a_push_goes_to_the_fake_which_opens_it(tmp_path):
    cfg, vapid = make_ctx(tmp_path, "dev").cfg, a_vapid()
    async def go():
        async with TestServer(fakepush.app(cfg)) as served:
            sub = fakepush.new_subscription(cfg, port=served.port)
            endpoint = usable(sub["endpoint"], "dev")
            body = webpush.encrypt(b'{"v":1,"tag":"0123456789abcdef"}', webpush.unb64u(sub["p256dh"]),
                                   webpush.unb64u(sub["auth"]))
            headers = pushcall.headers_for(vapid, endpoint, topic="0123456789abcdef", urgency="low",
                                           now=fakepush.time.time())
            first = await pushcall.send(endpoint, body, headers)
            fakepush.answer_with(cfg, 429, 30)
            return first, await pushcall.send(endpoint, body, headers)
    first, second = run(go())
    assert first == pushcall.Answer(201) and first.accepted and not first.gone
    assert second == pushcall.Answer(429, None, 30.0) and not second.accepted
    assert [call["payload"] for call in fakepush.calls(cfg)] == [{"v": 1, "tag": "0123456789abcdef"}] * 2
    assert fakepush.calls(cfg)[0]["urgency"] == "low"


@pytest.mark.parametrize("status, headers, expected", [
    (201, {}, (201, 0.0, True, False)), (200, {}, (200, 0.0, False, False)), (404, {}, (404, 0.0, False, True)),
    (410, {}, (410, 0.0, False, True)), (400, {}, (400, 0.0, False, False)), (401, {}, (401, 0.0, False, False)),
    (403, {}, (403, 0.0, False, False)), (500, {}, (500, 0.0, False, False)), (503, {"Retry-After": "7"}, (503, 0.0, False, False)),
    (429, {"Retry-After": "120"}, (429, 120.0, False, False)), (429, {"Retry-After": "999999"}, (429, 86400.0, False, False)),
    (429, {"Retry-After": "Fri, 07 Nov 2026 23:00:00 GMT"}, (429, 0.0, False, False)),
    (429, {"Retry-After": "-5"}, (429, 0.0, False, False)), (429, {}, (429, 0.0, False, False))])
def test_every_status_is_an_answer_and_only_201_is_accepted(status, headers, expected):
    hits = []
    async def go():
        async with TestServer(answering(status, headers, hits)) as served:
            return await pushcall.send(usable(f"http://127.0.0.1:{served.port}/push/x", "dev"), b"sealed",
                                       {"TTL": "86400"})
    answer = run(go())
    assert (answer.status, answer.retry_after_s, answer.accepted, answer.gone) == expected and answer.cause is None
    assert [(path, body) for path, _, body in hits] == [("/push/x", b"sealed")] and hits[0][1]["TTL"] == "86400"


@pytest.mark.parametrize("status", [301, 302, 303, 307, 308])
def test_a_redirect_is_never_followed(status):                                             # Review Focus 3
    hits = []
    async def go():
        async with TestServer(answering(status, {"Location": "/moved"}, hits)) as served:
            return await pushcall.send(usable(f"http://127.0.0.1:{served.port}/push/x", "dev"), b"sealed", {})
    answer = run(go())
    assert (answer.status, answer.accepted, answer.gone) == (status, False, False)
    assert [path for path, _, _ in hits] == ["/push/x"]     # one request, and none to where it pointed


def test_no_answer_is_a_cause_and_never_an_error(monkeypatch):
    with socket.socket() as probe:                          # a port nothing listens on
        probe.bind(("127.0.0.1", 0))
        closed = probe.getsockname()[1]
    refused = run(pushcall.send(usable(f"http://127.0.0.1:{closed}/push/x", "dev"), b"x", {}))
    assert refused == pushcall.Answer(None, "connect")
    monkeypatch.setattr(pushcall, "SEND_TIMEOUT_S", 0.2)
    async def never(request):
        await asyncio.Event().wait()
    app = web.Application()
    app.router.add_post("/push/x", never)
    async def go():
        async with TestServer(app) as served:
            return await pushcall.send(usable(f"http://127.0.0.1:{served.port}/push/x", "dev"), b"x", {})
    assert run(go()) == pushcall.Answer(None, "timeout")


def test_the_fakes_poster_is_the_same_call_with_no_socket(tmp_path):
    ctx, vapid = make_ctx(tmp_path, "dev"), a_vapid()
    sub = fakepush.new_subscription(ctx.cfg)
    endpoint = usable(sub["endpoint"], "dev")
    body = webpush.encrypt(b'{"v":1}', webpush.unb64u(sub["p256dh"]), webpush.unb64u(sub["auth"]))
    post = fakepush.poster(ctx.cfg, ctx.clock)
    headers = pushcall.headers_for(vapid, endpoint, topic="0123456789abcdef", urgency="high", now=CTX_NOW)
    assert run(post(endpoint, body, headers)) == pushcall.Answer(201)
    fakepush.answer_with(ctx.cfg, 429, 45)
    assert run(post(endpoint, body, headers)) == pushcall.Answer(429, None, 45.0)
    fakepush.answer_with(ctx.cfg, 410)
    assert run(post(endpoint, body, headers)).gone
    assert [call["payload"] for call in fakepush.calls(ctx.cfg)] == [{"v": 1}] * 3
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_pushcall.py -q -k "headers or goes_to or status or redirect or no_answer or poster"`
Expected: FAIL: `pushcall` has no `headers_for`.

- [ ] **Step 3: Implement** the names of Produces. `send` opens one `aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=SEND_TIMEOUT_S), trust_env=False)` for the call and closes it, posts to `yarl.URL(endpoint.url, encoded=True)` with `allow_redirects=False`, and maps what the client raises: the cap, `timeout`; a certificate or TLS failure, `tls`; anything else of the connection or the exchange, `connect`. A 3xx is its status, as any other.

- [ ] **Step 4: Amend the contracts**: C7.10 gains **The call** (CC-88): the six headers and their values; `Urgency` `high` for `active` and `time-sensitive`, `low` for `passive`; `Topic` the tag, so that the service keeps one undelivered message for an item; one attempt capped at 10 s; no redirect followed; 201 the only acceptance.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_pushcall.py tests/test_fakepush.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/notify/pushcall.py gateway/agent_inbox/devfleet/fakepush.py gateway/tests/test_pushcall.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: the one push call, its six headers, no redirect followed, 10 s at most" -m "$TRAILERS" -- <the same paths>
```

### Task 13: A browser's subscription: the store's rows and three of C7.10's calls (10.2, "The calls")

**Files:**
- Create: `agent_inbox/notify/push.py`, `agent_inbox/api/push.py`
- Modify: `agent_inbox/api/app.py` (`build_app`), `agent_inbox/context.py` (`vapid`), the contracts (C7.10, C3.1's table, C13)
- Test: `tests/test_push_api.py` (new)

**Interfaces:**
- Consumes: the three tables (Task 5); `Endpoint`, `parse_endpoint`, `check_host` (Task 10); `webpush.unb64u`, `check_keys`, `Vapid` (Tasks 8, 9); `push_off` and `push_host_refused` (Task 6); `as_loopback`, `enrol_web` (the foundation); `api.app.json_body`, `json_response`, `request_sig`, `DEVICE`.
- Produces:
  - `Context.vapid: Vapid | None = None`: web push's key and contact; None while web push is not configured. Task 22 sets it at a start; until then only tests do.
  - In `agent_inbox/notify/push.py`:
    - `subscription(db, device_id: str) -> sqlite3.Row | None`.
    - `subscribe(db, device_id: str, endpoint: Endpoint, p256dh: bytes, auth: bytes, now: float, *, request_sig: dict | None = None) -> bool`: the device's subscription made, or replaced. A call that names the endpoint and the keys the row holds, while its `state` is not `expired`, changes nothing, records nothing and returns False. Any other, in one transaction: the device's rows of `push_queue` and `push_cards` are deleted; where a row stood, a `push-unsubscribe` record with `why` `replaced`; the row is written new (`created_at` `now`, `last_ok_at` null, `state` `ok`, `outage_open` 0, the two outage times null); a `push-subscribe` record. True.
    - `unsubscribe(db, device_id: str, why: str, now: float, *, request_sig: dict | None = None) -> bool`: the device's rows of all three tables deleted in one transaction, with one `push-unsubscribe` record; False, and nothing written, where it has no subscription. `why` is one of `WHYS = ("device", "replaced", "revoked", "key", "expired")`, else a ValueError.
    - `state_json(db, device_id: str) -> dict | None`: C7.10's `subscription`: `{"host", "endpoint_sha256", "created_at", "last_ok_at", "state"}`, the times as C0.3's timestamps; None with no row.
    - `holders(db) -> list[str]`: the devices whose subscription is not `expired`, oldest first.
    - The two records are `audit_body("push-subscribe" | "push-unsubscribe", now, request_sig=request_sig, device_id=<id>, host=<host>, endpoint_sha256=<hex>)`, the second with `why`. Each also logs `push.subscribed` or `push.unsubscribed` with the same fields and no other.
  - In `agent_inbox/api/push.py`, `routes(ctx) -> list[web.RouteDef]`, each call signed with the device's `sig` key (the default of `ROUTE_KEYS`), in both modes:
    - `GET /v1/push`: 409 `push_off` while `ctx.vapid` is None; else 200 `{"vapid_public_key": ctx.vapid.public_b64, "subscription": state_json(...)}`.
    - `PUT /v1/push/subscription`, body `{"endpoint", "p256dh", "auth"}`: its refusals in this order: 400 `malformed` (a body that is no object; an `endpoint` out of form; a `p256dh` that is not 87 characters of base64url holding a point `check_keys` takes; an `auth` that is not 22 characters holding 16 bytes); 409 `push_off`; 422 `push_host_refused`. Then `subscribe`, a word on the bus, and 200 with `GET`'s body. A key the body holds beyond the three is not read (CC-3).
    - `DELETE /v1/push/subscription`: `unsubscribe` with `why` `device`; 200 `{"subscription": null}` whether a row stood or not, and whether web push is configured or not.

- [ ] **Step 1: Write the failing tests**

`tests/test_push_api.py`:

```python
import hashlib
import json
import logging
import os

import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

from agent_inbox.api.app import build_app
from agent_inbox.clock import ts
from agent_inbox.notify import push
from agent_inbox.notify.pushcall import usable
from agent_inbox.notify.webpush import b64u
from agent_inbox.store import txn
from tests.helpers import CTX_NOW, a_vapid, as_loopback, client_for, enrol_web, make_ctx, run, signed

NOW = int(CTX_NOW)
SECRET = "QGuXB5bE9x-the-bearer-part"                     # what must never be said
APPLE = "https://web.push.apple.com/" + SECRET
MOZILLA = "https://updates.push.services.mozilla.com/wpush/v2/" + SECRET
SHA = hashlib.sha256(APPLE.encode()).hexdigest()
POINT = ec.generate_private_key(ec.SECP256R1()).public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
AUTH = os.urandom(16)                                      # a browser's keys, made here for these tests alone


def sub(endpoint=APPLE, **over):
    return {"endpoint": endpoint, "p256dh": b64u(POINT), "auth": b64u(AUTH), **over}


def rig(tmp_path, env="prod", on=True):
    ctx = as_loopback(make_ctx(tmp_path, env))
    device = enrol_web(ctx)
    if on:
        ctx.vapid = a_vapid()
    return ctx, device


def call(c, device, method, path, body=None, scalar=1):
    raw = b"" if body is None else json.dumps(body).encode()
    return signed(c, method, path, keyid=device + ".sig", scalar=scalar, created=NOW, body=raw)


async def refused(r):
    return r.status, (await r.json())["error"]["code"]


def records(ctx):
    rows = ctx.db.execute("SELECT body FROM audit WHERE op LIKE 'push-%' ORDER BY seq")
    return [{key: value for key, value in json.loads(row["body"]).items()
             if key in ("op", "device_id", "host", "endpoint_sha256", "why")} for row in rows]


def rows_of(ctx, device):
    return tuple(ctx.db.execute(f"SELECT COUNT(*) FROM {table} WHERE device_id = ?", (device,)).fetchone()[0]
                 for table in ("push_subscriptions", "push_queue", "push_cards"))


def fill(ctx, device):
    """A queued row and a card's row for `device`, as a card on its way and one that stands."""
    with txn(ctx.db):
        ctx.db.execute("INSERT INTO push_queue (device_id, tag, what, wanted_at, attempts, next_at, decision, counts) "
                       "VALUES (?, '0123456789abcdef', 'item', 1.0, 0, 1.0, 1, 0)", (device,))
        ctx.db.execute("INSERT INTO push_cards VALUES (?, 'fedcba9876543210', NULL, 'active', 1.0, 1.0, 1, 'sent', NULL)",
                       (device,))


def test_a_browser_subscribes_reads_its_own_state_and_unsubscribes(tmp_path):
    ctx, d = rig(tmp_path)
    other = enrol_web(ctx, 4, "Mac Chrome")
    state = {"host": "web.push.apple.com", "endpoint_sha256": SHA, "created_at": ts(CTX_NOW), "last_ok_at": None,
             "state": "ok"}
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await call(c, d, "GET", "/v1/push")
            assert (r.status, await r.json()) == (200, {"vapid_public_key": ctx.vapid.public_b64, "subscription": None})
            r = await call(c, d, "PUT", "/v1/push/subscription", sub(extra="not read"))
            assert (r.status, await r.json()) == (200, {"vapid_public_key": ctx.vapid.public_b64, "subscription": state})
            assert (await (await call(c, d, "GET", "/v1/push")).json())["subscription"] == state
            assert (await (await call(c, other, "GET", "/v1/push", scalar=4)).json())["subscription"] is None
            row = push.subscription(ctx.db, d)
            assert (row["endpoint"], bytes(row["p256dh"]), bytes(row["auth"])) == (APPLE, POINT, AUTH)
            assert (row["state"], row["outage_open"], row["failed_at"], row["ended_at"]) == ("ok", 0, None, None)
            assert push.holders(ctx.db) == [d]
            fill(ctx, d)
            r = await call(c, d, "DELETE", "/v1/push/subscription")
            assert (r.status, await r.json()) == (200, {"subscription": None}) and rows_of(ctx, d) == (0, 0, 0)
            assert (await call(c, d, "DELETE", "/v1/push/subscription")).status == 200     # none to drop: the same
    run(go())
    assert records(ctx) == [
        {"op": "push-subscribe", "device_id": d, "host": "web.push.apple.com", "endpoint_sha256": SHA},
        {"op": "push-unsubscribe", "device_id": d, "host": "web.push.apple.com", "endpoint_sha256": SHA, "why": "device"}]


def test_a_put_replaces_the_subscription_and_the_same_one_again_changes_nothing(tmp_path):
    ctx, d = rig(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await call(c, d, "PUT", "/v1/push/subscription", sub())).status == 200
            fill(ctx, d)
            ctx.clock.t += 60
            assert (await call(c, d, "PUT", "/v1/push/subscription", sub())).status == 200  # as the page does at each open
            assert rows_of(ctx, d) == (1, 1, 1) and push.subscription(ctx.db, d)["created_at"] == CTX_NOW
            r = await call(c, d, "PUT", "/v1/push/subscription", sub(MOZILLA))
            assert (await r.json())["subscription"]["host"] == "updates.push.services.mozilla.com"
            assert rows_of(ctx, d) == (1, 0, 0) and push.subscription(ctx.db, d)["created_at"] == CTX_NOW + 60
            with txn(ctx.db):
                ctx.db.execute("UPDATE push_subscriptions SET state = 'expired'")
            assert push.holders(ctx.db) == []
            r = await call(c, d, "PUT", "/v1/push/subscription", sub(MOZILLA))              # the same address, expired
            assert (await r.json())["subscription"]["state"] == "ok"
    run(go())
    assert [(record["op"], record.get("why")) for record in records(ctx)] == [
        ("push-subscribe", None), ("push-unsubscribe", "replaced"), ("push-subscribe", None),
        ("push-unsubscribe", "replaced"), ("push-subscribe", None)]


BAD = [[], {}, {"endpoint": APPLE}, sub(p256dh=None), sub(auth=7), sub("http://web.push.apple.com/x"),
       sub("https://web.push.apple.com:8443/x"), sub("https://user@web.push.apple.com/x"),
       sub("https://web.push.apple.com/x#f"), sub("https://web.push.apple.com/" + "x" * 2022),
       sub(p256dh=b64u(POINT)[:-1]), sub(p256dh=b64u(POINT) + "A"), sub(p256dh=b64u(b"\x04" + b"\x01" * 64)),
       sub(p256dh=b64u(POINT[:-1]) + "="), sub(auth=b64u(AUTH)[:-1]), sub(auth=b64u(AUTH + b"\x00")),
       sub(auth=b64u(AUTH)[:-1] + "+")]


@pytest.mark.parametrize("body", BAD)
def test_a_put_out_of_shape_is_malformed_before_anything_else_is_asked(tmp_path, body):
    for on in (True, False):                                # malformed comes before `push_off`
        ctx, d = rig(tmp_path / str(on), on=on)
        async def go():
            async with client_for(build_app(ctx)) as c:
                assert await refused(await call(c, d, "PUT", "/v1/push/subscription", body)) == (400, "malformed")
        run(go())
        assert rows_of(ctx, d) == (0, 0, 0) and records(ctx) == []


def test_the_refusals_of_the_three_calls_in_their_order(tmp_path):
    off, d = rig(tmp_path / "off", on=False)
    async def go_off():
        async with client_for(build_app(off)) as c:
            assert await refused(await call(c, d, "GET", "/v1/push")) == (409, "push_off")
            for body in (sub(), sub("https://example.com/x")):                             # before the host is asked
                assert await refused(await call(c, d, "PUT", "/v1/push/subscription", body)) == (409, "push_off")
            assert (await call(c, d, "DELETE", "/v1/push/subscription")).status == 200     # a removal is never refused
    run(go_off())
    on, d = rig(tmp_path / "on")
    async def go_on():
        async with client_for(build_app(on)) as c:
            for address in ("https://example.com/x", "https://evilpush.apple.com/x", "https://push.apple.com/x"):
                r = await call(c, d, "PUT", "/v1/push/subscription", sub(address))
                assert await refused(r) == (422, "push_host_refused")
            assert (await c.get("/v1/push")).status == 401                                 # unsigned: as any call
            for method, path in (("GET", "/v1/push"), ("PUT", "/v1/push/subscription")):
                r = await signed(c, method, path, keyid=d + ".roster", scalar=1, created=NOW, body=b"{}")
                assert await refused(r) == (401, "unknown_key")                            # a web device has one key
    run(go_on())
    assert rows_of(on, d) == (0, 0, 0) and records(on) == [] and records(off) == []


def test_the_endpoint_is_in_no_response_no_audit_record_and_no_log(tmp_path, caplog):          # Review Focus 2
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d = rig(tmp_path)
    said = []
    async def go():
        async with client_for(build_app(ctx)) as c:
            for method, path, body in (("PUT", "/v1/push/subscription", sub()), ("GET", "/v1/push", None),
                                       ("PUT", "/v1/push/subscription", sub("https://example.com/" + SECRET)),
                                       ("PUT", "/v1/push/subscription", sub(MOZILLA)),
                                       ("DELETE", "/v1/push/subscription", None)):
                said.append(await (await call(c, d, method, path, body)).text())
    run(go())
    logged = [r.getMessage() for r in caplog.records if r.name == "agent_inbox"]
    audited = [row["body"] for row in ctx.db.execute("SELECT body FROM audit")]
    events = [json.loads(line)["event"] for line in logged]
    assert events.count("push.subscribed") == 2 and events.count("push.unsubscribed") == 2
    assert SHA in "".join(logged) and SHA in "".join(audited) and "web.push.apple.com" in "".join(audited)
    for text in (*said, *logged, *audited, json.dumps(ctx.health()), repr(usable(APPLE, "prod"))):
        assert SECRET not in text and b64u(AUTH) not in text and b64u(POINT) not in text
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_push_api.py -q`
Expected: FAIL at the import of `agent_inbox.notify.push`.

- [ ] **Step 3: Implement** the names of Produces. `notify/push.py` begins with a module docstring that says what the three tables keep for a device and that the endpoint is a bearer address which leaves this module only in a call to its own host. A row's host is read from its stored address with a pattern of this module's own, and its hash made with `hashlib`. `api/push.py` is registered in `build_app` after `ha.routes`; its module docstring gives the three calls and the order of `PUT`'s refusals.

- [ ] **Step 4: Amend the contracts**

- C7.10 gains **The calls** (CC-89): `GET /v1/push`, `PUT /v1/push/subscription` and `DELETE /v1/push/subscription`, each with its example body as the design's 10.2 gives it, `PUT`'s refusals in their order, the sentence that the same subscription put again changes nothing, the three values of `state`, and **The endpoint is a bearer address**: kept in the store, never logged; a log line and an audit record hold its host and its SHA-256. And **The audit**: `push-subscribe` and `push-unsubscribe`, their fields, and the five values of `why`.
- C3.1's table gains three rows: `GET /v1/push`, `PUT /v1/push/subscription`, `DELETE /v1/push/subscription`, key `sig`, success 200.
- C13 gains `- **CC-89.**`.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_push_api.py tests/test_app.py tests/test_headers.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS. `tests/test_headers.py` reads every route and passes unchanged.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/notify/push.py gateway/agent_inbox/api/push.py gateway/agent_inbox/api/app.py gateway/agent_inbox/context.py gateway/tests/test_push_api.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: a browser's push subscription, kept by its device and read back as host and hash alone" -m "$TRAILERS" -- <the same paths>
```

### Task 14: A revocation and a new key each end subscriptions (10.2: "in the transaction that revokes it"; "A new key voids every subscription")

**Files:**
- Modify: `agent_inbox/pairing.py` (`revoke_device`), `agent_inbox/notify/push.py` (new `adopt_key`), the contracts (C3.6, C7.10)
- Test: `tests/test_push_api.py`

**Interfaces:**
- Consumes: `push.unsubscribe`, `subscribe` (Task 13).
- Produces:
  - `revoke_device`: in the revoking transaction, whatever device is revoked and whoever revokes it, `push.unsubscribe(db, device_id, "revoked", now)`. The module is imported inside the function, as the notifier's two are there.
  - `push.KEY_KEY = "push_vapid_public"`; `push.adopt_key(db, public_b64: str, now: float) -> int`: the public key that the subscriptions stand under is kept in `meta`. Where `meta` holds another, every subscription is removed (`unsubscribe`, `why` `key`) in the transaction that writes the new one, and their number returned; where it holds none, or the same, 0. Task 22 calls it at a start.

- [ ] **Step 1: Write the failing tests**

`tests/test_push_api.py` gains (it imports `revoke_device`, `roster`, `meta_get`):

```python
def subscribed(ctx, device, address=APPLE):
    push.subscribe(ctx.db, device, usable(address, "prod"), POINT, AUTH, ctx.clock.now())
    fill(ctx, device)


def test_revoking_a_device_removes_its_subscription_its_queue_and_its_cards_with_it(tmp_path, monkeypatch):
    ctx, d = rig(tmp_path)
    other = enrol_web(ctx, 4, "Mac Chrome")
    subscribed(ctx, d); subscribed(ctx, other, MOZILLA)
    revoke_device(ctx.db, d, "terminal", ctx.clock.now())
    assert rows_of(ctx, d) == (0, 0, 0) and rows_of(ctx, other) == (1, 1, 1)
    last = [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit ORDER BY seq DESC LIMIT 2")]
    assert [(record["op"], record.get("why")) for record in reversed(last)] == [
        ("device-revoke", None), ("push-unsubscribe", "revoked")]
    def failing(*args, **kw):
        raise RuntimeError("the store would not take it")
    monkeypatch.setattr(push, "unsubscribe", failing)
    with pytest.raises(RuntimeError):
        revoke_device(ctx.db, other, "terminal", ctx.clock.now())
    states = {device["device_id"]: device["state"] for device in roster(ctx.db)}
    assert states[other] == "active" and rows_of(ctx, other) == (1, 1, 1)                  # one transaction: neither


def test_a_start_under_another_key_removes_every_subscription(tmp_path):
    ctx, d = rig(tmp_path)
    other = enrol_web(ctx, 4, "Mac Chrome")
    first, second = a_vapid().public_b64, a_vapid().public_b64
    assert push.adopt_key(ctx.db, first, CTX_NOW) == 0 and meta_get(ctx.db, "push_vapid_public") == first
    subscribed(ctx, d); subscribed(ctx, other, MOZILLA)
    assert push.adopt_key(ctx.db, first, CTX_NOW + 1) == 0 and rows_of(ctx, d) == (1, 1, 1)
    assert push.adopt_key(ctx.db, second, CTX_NOW + 2) == 2
    assert rows_of(ctx, d) == rows_of(ctx, other) == (0, 0, 0) and meta_get(ctx.db, "push_vapid_public") == second
    assert [record["why"] for record in records(ctx) if record["op"] == "push-unsubscribe"] == ["key", "key"]
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_push_api.py -q -k "revoking or another_key"`
Expected: FAIL: the revoked device's rows stand, and `push` has no `adopt_key`.

- [ ] **Step 3: Implement** the two as Produces says. `revoke_device`'s docstring gains the sentence.

- [ ] **Step 4: Amend the contracts**: C3.6's revocation gains: a device's push subscription, with its queue and its cards, goes in the transaction that revokes it (C7.10). C7.10's **Configuration** gains: the subscriptions stand under the key they were made with; a start under another key removes them all, each a `push-unsubscribe` with `why` `key`, and each browser, reading another `vapid_public_key` than the one it subscribed under, subscribes again at its next open.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_push_api.py tests/test_pairing.py tests/test_web_pairing.py tests/test_policy.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/pairing.py gateway/agent_inbox/notify/push.py gateway/tests/test_push_api.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: a revocation and a new VAPID key each remove the subscriptions they end" -m "$TRAILERS" -- <the same paths>
```

## Part C: one policy, two carriers

**Today's flow, which Tasks 15 to 22 change as little as they can.** `Notifier.step` (`agent_inbox/notify/notifier.py:102-138`) runs the policy's functions in one order and then pumps one `Sender`. The policy queues in ten places, each through `Sender.enqueue`: a due item's card (`fall_due`) and a re-page (`repage`), which are decisions; the summary at a join (`join_summary`, from `fall_due` and from `join_queued`); the owed summary and the summary's clear; a changed item's card (`refresh_changed`); a withdrawal's line and clear (`withdraw`, through `Notifier.send_line`); an outcome's line (`say_outcomes`); a refused tap's line and card (`line_then_card`); and a turning on's owed cards. What stands under a tag is the `notifications` row, which `Sender._accepted` writes; the day's count is written there too. Only the first three are decisions for every carrier (the design's 10.3, items 1 to 3). Everything else is Home Assistant's own (item 5), and must go on reaching Home Assistant's `Sender` and nothing else.

### Task 15: Today's behaviour, recorded before anything moves (10.3: "byte for byte as today"; Review Focus 4)

**Files:**
- Create: `tests/test_notifier_replay.py`, `tests/fixtures/notifier_replay.json`

**Interfaces:**
- Consumes: the notifier exactly as Tasks 1 to 14 leave it: `ha_ctx`, `ha_step`, `ha_burst`; `tests/test_policy.py`'s `accept_into`, `refuse`, `leave`, `reword`, `mark_still_open`, `restart`, `new_iphone`, `SUMMARY_TAG`.
- Produces: `replay(tmp_path) -> dict`, one scripted run of the notifier with Home Assistant alone, read whole after each of its acts; and its outcome, recorded now, as a file that Tasks 16 to 22 must leave as it is. This task changes no code under test.

The red step's place is taken by Step 2: the test fails while the file is absent.

- [ ] **Step 1: Write the test**

`tests/test_notifier_replay.py`:

```python
"""Home Assistant alone, held to what it did before the dispatcher stood in front of it (the web notifications plan,
Task 15; the design's 10.3). `replay` runs one scripted life of the notifier on `ha_ctx` and reads everything of it
after each act; `fixtures/notifier_replay.json` is that outcome as recorded at the commit before `notify/carriers.py`
existed. No later change may alter the file: a difference is a change to Home Assistant's own behaviour."""
import json
import os
import re
from datetime import UTC, datetime
from pathlib import Path

from agent_inbox.health import Notices
from agent_inbox.store import meta_set, txn
from tests.helpers import ha_burst, ha_ctx, ha_step
from tests.test_policy import SUMMARY_TAG, accept_into, leave, mark_still_open, new_iphone, refuse, restart, reword

GOLDEN = Path(__file__).parent / "fixtures" / "notifier_replay.json"
RECORD = "AGENT_INBOX_RECORD_REPLAY"     # set, the run is written to GOLDEN: used once, in this task
NONCE = re.compile(r'(AINBOX:[0-9a-f]{16}:[^:"]+:)[A-Za-z0-9_-]{22}')
TABLES = ("ha_queue", "notifications", "ha_arrivals", "checks")
PUSH = ("push_subscriptions", "push_queue", "push_cards")
HEALTH = ("state", "since", "sent_today", "limit", "mode")           # the five keys the notifier's health has today


def count(ctx, n):
    """`n` bodies accepted on the clock's own UTC day, which gives the mode (C7.8)."""
    day = datetime.fromtimestamp(ctx.clock.now(), UTC).date().isoformat()
    with txn(ctx.db):
        meta_set(ctx.db, "ha_day", json.dumps({"day": day, "n": n}))


def seen(ctx, posts, names):
    """Everything of the notifier that can be read, with what differs from one run to the next made the same: each
    nonce reads `<nonce>`, and each device id the name `names` gives it."""
    db = ctx.db

    def rows(sql):
        return [dict(row) for row in db.execute(sql)]

    health = ctx.notifier.health(ctx.clock.now())
    whole = {
        "posts": posts,
        "tables": {table: rows(f"SELECT * FROM {table} ORDER BY 1") for table in TABLES},
        "meta": {row["key"]: row["value"] for row in db.execute(
            "SELECT key, value FROM meta WHERE key LIKE 'ha@_%' ESCAPE '@' OR key LIKE 'notify%' OR key LIKE 'push%' "
            "ORDER BY key")},
        "items": {row["id"]: [row["state"], json.loads(row["data"])["notified"]]
                  for row in db.execute("SELECT id, state, data FROM items ORDER BY id")},
        "nonces": rows("SELECT tag, choice, kind, state, COUNT(*) AS n FROM ha_nonces GROUP BY 1, 2, 3, 4 "
                       "ORDER BY 1, 2, 3, 4"),
        "records": [[body["tag"], body["what"], body["level"], len(body["nonces"]), body["result"]]
                    for body in (json.loads(row["body"]) for row in db.execute(
                        "SELECT body FROM audit WHERE op = 'ha-notify' ORDER BY seq"))],
        "health": {key: health[key] for key in HEALTH},
        "push": {table: db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] for table in PUSH}}
    text = NONCE.sub(r"\1<nonce>", json.dumps(whole, sort_keys=True))
    for device, name in names.items():
        text = text.replace(device, name)
    return json.loads(text)


def replay(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    names, marks = {ctx.cfg.ha.iphone: "<iphone>"}, {}

    def mark(act):
        marks[act] = seen(ctx, posts, names)

    def step(dt=0):
        ha_step(ctx, dt)

    burst = ha_burst(ctx, 7); step(); step(20)
    mark("a burst of seven: five places and two joins")
    Notices(ctx).once("reconcile", ctx.clock.now(), n=2); step(); step(20)
    mark("a time-sensitive notice")
    leave(ctx, burst[0]["id"]); step()
    mark("a card withdrawn: its line, then its clear")
    leave(ctx, burst[5]["id"]); leave(ctx, burst[6]["id"]); step(); step(5)
    mark("the summary's items gone: its clear")
    reword(ctx, burst[1]["id"], "Both, or neither?"); step()
    mark("a changed item: a fresh card")
    count(ctx, 300); step(200); ha_burst(ctx, 3, start=0x100); step(); step(20)
    mark("the mode summaries: one place a window")
    count(ctx, 450); ha_burst(ctx, 2, start=0x200); step(); step(20)
    mark("the mode health_only: a summary owed")
    step(3600)
    mark("the hour over: the owed summary")
    count(ctx, 0); step(200)
    ctx.notifier.sender.post = refuse
    ha_burst(ctx, 2, start=0x300); Notices(ctx).once("reconcile", ctx.clock.now(), n=3); step(); step(20)
    for dt in (5, 10, 20, 40, 60):
        step(dt)
    mark("an outage: the queued first cards join, the notice stays queued")
    ctx.notifier.sender.post = accept_into(posts); step(60)
    mark("the return: one summary and the notice")
    step(14400); mark_still_open(ctx, burst[2]["id"]); step()
    mark("the steward's re-page")
    ctx.notifier.sender.post = refuse; ha_burst(ctx, 1, start=0x400); step(); step(20)
    restart(ctx, posts); step()
    mark("a restart with a row queued")
    names[new_iphone(ctx)] = "<another iphone>"; step(); ha_burst(ctx, 1, start=0x500); step(); step(20)
    mark("another iPhone: a turning on")
    return marks


def covered(marks):
    """The run met each thing the dispatcher could change: without these the recording would prove little."""
    last = list(marks.values())[-1]
    notify = [post for post in last["posts"] if post["op"] == "notify"]
    assert any(post["op"] == "clear" for post in last["posts"])
    assert any(post["buttons"] == [] and post["tag"] != SUMMARY_TAG for post in notify)          # a replacement
    assert sum(post["tag"] == SUMMARY_TAG for post in notify) >= 3
    assert {post["level"] for post in notify} == {"active", "passive", "time-sensitive"}
    assert any(row["result"] == "summarized" for row in last["tables"]["notifications"])
    assert any(record[-1] == "dropped" for record in last["records"])
    assert "ha_summary_owed" in marks["the mode health_only: a summary owed"]["meta"]
    assert json.loads(marks["an outage: the queued first cards join, the notice stays queued"]["meta"]["ha_outage"])["open"]
    assert any(item.startswith("pipe:ha-unsent:") for item in last["items"])
    assert last["meta"]["ha_on_device"] == "<another iphone>"
    for mark in marks.values():
        assert mark["push"] == dict.fromkeys(PUSH, 0) and not [key for key in mark["meta"] if not key.startswith("ha_")]


def test_home_assistant_alone_behaves_as_it_was_recorded_before_the_dispatcher(tmp_path):         # Review Focus 4
    marks = replay(tmp_path / "a")
    covered(marks)
    assert marks == replay(tmp_path / "b")                  # nothing of one run is its own
    if os.environ.get(RECORD):
        GOLDEN.write_text(json.dumps(marks, indent=1, sort_keys=True) + "\n", encoding="ascii")
    assert json.loads(GOLDEN.read_text(encoding="ascii")) == marks
```

Where an act of `replay` does not bring about what `covered` asks of it as the code stands, the implementer changes that act, keeps every assertion of `covered`, and says so in his result. `replay` and `covered` are then fixed: no later task edits them.

- [ ] **Step 2: Run it to see it fail, record, and run it again**

Run: `.venv/bin/python -m pytest -W error tests/test_notifier_replay.py -q`
Expected: FAIL: `FileNotFoundError` for `notifier_replay.json`, after `covered` and the two equal runs have passed.

Run: `AGENT_INBOX_RECORD_REPLAY=1 .venv/bin/python -m pytest -W error tests/test_notifier_replay.py -q && .venv/bin/python -m pytest -W error tests/test_notifier_replay.py -q`
Expected: PASS twice. `LC_ALL=C grep -cP '[^\x00-\x7F]' tests/fixtures/notifier_replay.json` prints 0, and `grep -c '<nonce>' tests/fixtures/notifier_replay.json` a number above 0.

- [ ] **Step 3: Run the whole suite**

Run: `.venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add gateway/tests/test_notifier_replay.py gateway/tests/fixtures/notifier_replay.json
git commit -S -m "gateway: Home Assistant's notifier, one scripted life of it recorded before the dispatcher" -m "$TRAILERS" -- <the same paths>
```

From here to Task 22, every task's pass step runs `tests/test_notifier_replay.py`, and its review checks that `git log --oneline -- gateway/tests/fixtures/notifier_replay.json gateway/tests/test_notifier_replay.py` still shows this one commit.

### Task 16: The dispatcher, with Home Assistant alone behind it (10.3, "How a decision reaches the carriers")

**Files:**
- Create: `agent_inbox/notify/carriers.py`
- Modify: `agent_inbox/notify/notifier.py` (`__init__`, `on`, new `ha_on`, `step`, the module docstring), `agent_inbox/notify/policy.py` (`level_of`, `note_arrivals`, `concerned`, `join_summary`, `join_queued`, `fall_due`, `repage`, new `_carded`), `agent_inbox/api/ha.py` (one line)
- Test: `tests/test_carriers.py` (new), `tests/test_policy.py` (one test)

**Interfaces:**
- Consumes: `Sender`, whole and unchanged; `policy.RETURN_S`; Task 15's recording.
- Produces, in `agent_inbox/notify/carriers.py`:
  - `OWN_NOTICES = {"ha": "pipe:ha-down:", "push": "pipe:push-down:"}`: for each carrier, the notice of its own outage.
  - `class Dispatcher`: `Dispatcher(ctx, ha: Sender, push=None, *, ha_on: Callable[[], bool])`, with the attributes `ha` and `push`. `push` is None until Task 18 gives it a meaning.
  - **The sender's interface, each name Home Assistant's own**, so that whoever holds the dispatcher as a sender reads and writes exactly what `Sender` does: the methods `enqueue`, `queued`, `drop`, `at_start`, `sent_today`, `mode`, `outage`, `outage_ended_at`, `note_failed_report`, `down_since`, `check_down`, each with `Sender`'s signature and nothing of its own; the attributes `post`, `compose` and `on_outage`, each read from and assigned to `ha`; and `async pump(now) -> int`, Home Assistant's pump.
  - **The decisions**, the only places where more than one carrier is reached, each in the caller's transaction:
    - `unsent() -> tuple[str, ...]`: the id prefixes of the notices that no carrier is on to carry. With Home Assistant alone, both of `OWN_NOTICES`.
    - `card(item: dict, now: float, *, level: str) -> None`: a due item's own notification. With Home Assistant alone, `ha.enqueue(item["tag"], "item", now, level=level)`.
    - `again(item: dict, now: float, *, level: str) -> None`: a re-page, queued for each carrier whose own card it is to follow: Home Assistant where the tag's `notifications` row exists and its `result` is neither `summarized` nor `pushed`.
    - `join(item: dict, now: float) -> None`: the item joins the summary by the decision: `policy.join_summary(ctx, ha, item, now)`.
    - `all_out(now: float) -> bool`: every carrier that is on is in its outage or within 180 s of its return. With Home Assistant alone, `ha.outage()` or its `outage_ended_at()` under 180 s ago: today's first clause of `concerned`.
- Produces, in `agent_inbox/notify/notifier.py`:
  - `Notifier(ctx, hook: Webhook | None, post=None, *, push=None)`: `ha`, Home Assistant's `Sender`, made as `sender` was; `push`, kept as given; `sender`, the `Dispatcher` over the two. With no `hook` and no `post`, `ha`'s post raises `NotAccepted("connect")`.
  - `ha_on() -> bool`: Task 4's rule under its own name. `on()` returns `ha_on()` until Task 22.
- Produces, in `agent_inbox/notify/policy.py`:
  - `level_of(item: dict, unsent: tuple[str, ...] = (_HA_DOWN,)) -> str | None`: None for an item whose id begins with one of `unsent`.
  - `note_arrivals(db, now, *, after=0, unsent: tuple[str, ...] = (_HA_DOWN,))`.
  - `join_summary(ctx, sender: Sender | None, item, now)`: the summary's row is queued with `sender`, whose `mode` it asks; with None the item's row is written and nothing is queued or owed.
  - `_carded(db, tag: str) -> bool`: whether any carrier has given the item a card of its own: the tag's `notifications` row exists with a `result` other than `summarized`, or a row of `push_cards` under the tag reads `sent` or `replaced`.

- [ ] **Step 1: Write the failing tests**

`tests/test_carriers.py`:

```python
import json

from agent_inbox.api.app import build_app
from agent_inbox.notify import policy
from agent_inbox.notify.carriers import OWN_NOTICES, Dispatcher
from agent_inbox.notify.policy import level_of
from agent_inbox.notify.sender import Sender
from agent_inbox.store import meta_get, meta_set, notification, set_notified, txn
from tests.helpers import CTX_NOW, ha_ctx, ha_due, ha_step, poll
from tests.test_notifier_replay import PUSH
from tests.test_policy import SUMMARY_TAG, mark_still_open, queue, refuse


def push_rows(ctx):
    return {table: ctx.db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] for table in PUSH}


def test_the_dispatchers_sender_interface_is_home_assistants_own(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    sender, ha = ctx.notifier.sender, ctx.notifier.ha
    assert isinstance(sender, Dispatcher) and type(ha) is Sender and sender.ha is ha and sender.push is None
    record = sender.post
    assert ha.post is record
    sender.post = refuse
    assert ha.post is refuse and sender.post is refuse
    made, told = (lambda row, now: None), []
    sender.compose, sender.on_outage = made, told.append
    assert ha.compose is made and ha.on_outage == told.append
    item = poll(ctx)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="passive")
    assert [dict(row) for row in sender.queued()] == [dict(row) for row in ha.queued()] and len(ha.queued("item")) == 1
    assert [row["tag"] for row in sender.drop(tag=item["tag"])] == [item["tag"]] and ha.queued() == []
    assert (sender.outage(), sender.outage_ended_at(), sender.sent_today(CTX_NOW), sender.mode(CTX_NOW)) == (
        False, None, 0, "normal")
    sender.note_failed_report(CTX_NOW)
    assert sender.down_since(CTX_NOW) == ha.down_since(CTX_NOW) == CTX_NOW
    assert sender.at_start(CTX_NOW) == 0


def test_with_home_assistant_alone_nothing_of_push_is_written(tmp_path):                         # Review Focus 4
    ctx, posts = ha_ctx(tmp_path)
    sender = ctx.notifier.sender
    assert sender.unsent() == ("pipe:ha-down:", "pipe:push-down:") == tuple(OWN_NOTICES.values())
    first, second = poll(ctx), poll(ctx, item_id="qna:aaaaaaaaaaaa")
    with txn(ctx.db):
        sender.card(first, CTX_NOW, level="passive")
        sender.join(second, CTX_NOW)
    assert queue(ctx) == [("item", first["tag"], "passive"), ("summary", SUMMARY_TAG, None)]
    assert notification(ctx.db, second["tag"])["result"] == "summarized"
    ha_step(ctx)
    assert [(post["tag"], post["level"]) for post in posts] == [(first["tag"], "passive"), (SUMMARY_TAG, "active")]
    assert meta_get(ctx.db, "notify_decision") is None and push_rows(ctx) == dict.fromkeys(PUSH, 0)


def test_a_repage_follows_home_assistants_own_card_and_a_row_that_reads_pushed_is_none(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    sender = ctx.notifier.sender
    items = [poll(ctx, item_id=f"qna:{n:012x}") for n in range(5)]
    results = ("sent", "replaced", "cleared", "summarized", "pushed")
    with txn(ctx.db):
        for item, result in zip(items, results):
            set_notified(ctx.db, item["tag"], item["id"], CTX_NOW, ctx.tag_key, result=result, first_at=CTX_NOW)
            sender.again(item, CTX_NOW, level="passive")
        sender.again(poll(ctx, item_id="qna:bbbbbbbbbbbb"), CTX_NOW, level="passive")      # no row at all
    assert [tag for _, tag, _ in queue(ctx)] == [item["tag"] for item in items[:3]]
    assert [policy._carded(ctx.db, item["tag"]) for item in items] == [True, True, True, False, True]
    with txn(ctx.db):
        ctx.db.execute("INSERT INTO push_cards VALUES ('aaaaaaaaaaaa', ?, ?, 'active', 1.0, 1.0, 1, 'sent', NULL)",
                       (items[3]["tag"], items[3]["id"]))
    assert policy._carded(ctx.db, items[3]["tag"]) is True  # a device's card is a card of the item's own


def test_every_carrier_out_is_home_assistants_outage_and_its_return(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    sender = ctx.notifier.sender
    def outage(**kept):
        with txn(ctx.db):
            meta_set(ctx.db, "ha_outage", json.dumps({"open": False, "failed_at": None, "ended_at": None, **kept}))
    assert sender.all_out(CTX_NOW) is False
    outage(open=True, failed_at=CTX_NOW - 130)
    assert sender.all_out(CTX_NOW) is True and policy.concerned(ctx, poll(ctx), CTX_NOW)
    outage(ended_at=CTX_NOW - 179.9)
    assert sender.all_out(CTX_NOW) is True
    outage(ended_at=CTX_NOW - 180)
    assert sender.all_out(CTX_NOW) is False and not policy.concerned(ctx, poll(ctx), CTX_NOW)


def test_the_notices_never_sent_are_a_parameter_whose_default_is_todays(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    down = {**poll(ctx), "kind": "notice", "id": "pipe:ha-down:3", "time_sensitive": {"value": True, "how": "health"}}
    assert level_of(down) is None and level_of(down, ()) == "time-sensitive"
    assert level_of({**down, "id": "pipe:push-down:1"}) == "time-sensitive"
    assert level_of({**down, "id": "pipe:push-down:1"}, ("pipe:ha-down:", "pipe:push-down:")) is None


def test_a_join_with_no_sender_writes_the_row_and_queues_nothing(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    item = poll(ctx)
    with txn(ctx.db):
        policy.join_summary(ctx, None, item, CTX_NOW)
    assert notification(ctx.db, item["tag"])["result"] == "summarized" and queue(ctx) == []
    assert meta_get(ctx.db, "ha_summary_owed") is None


def test_the_intakes_device_check_asks_home_assistants_own_state(tmp_path):
    ctx, posts, item, button = intake(tmp_path)             # `tests/test_ha_intake.py`'s: a card that stands, and its button
    assert ctx.notifier.ha_on() and ctx.notifier.on()
    ctx.notifier.on = lambda: True                          # as when another carrier is on
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET state = 'revoked'")
    assert not ctx.notifier.ha_on()
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await code_of(tap(c, button))
    assert run(go()) == (403, "ha_device", False)           # refused as before, whatever `on` says
```

It imports `intake`, `tap` and `code_of` from `tests.test_ha_intake`, and `client_for` and `run` from `tests.helpers`; where that file's helpers take other arguments than these, the implementer follows that file.

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_carriers.py -q`
Expected: FAIL at the import of `agent_inbox.notify.carriers`.

- [ ] **Step 3: Implement `agent_inbox/notify/carriers.py`** as Interfaces says, with a module docstring that gives the design's 10.3 in four sentences: one policy decides; each carrier keeps its own queue, its own card state and its own outage; the dispatcher's sender interface is Home Assistant's, because seven of the policy's ten callers and the whole of the existing suite queue with it for Home Assistant alone; the decisions are where a second carrier is reached. `card`, `again` and `join` are written so that Task 18 adds the push devices to each without touching Home Assistant's lines.

- [ ] **Step 4: Change the policy and the notifier, and nothing else of either**

- `policy.py`, each change one or two lines:
  - `level_of` and `note_arrivals` take `unsent`, as Produces says; the test `item["id"].startswith(_HA_DOWN)` becomes `item["id"].startswith(unsent)`.
  - `concerned`'s first clause, its three lines on Home Assistant's outage, becomes `if ctx.notifier.sender.all_out(now): return True`. Its docstring says "every carrier that is on".
  - `join_summary` takes `sender`; `join_queued` passes its own.
  - `fall_due`: `level_of(item)` becomes `level_of(item, sender.unsent())`; `join_summary(ctx, item, now)` becomes `sender.join(item, now)`; `sender.enqueue(item["tag"], "item", now, level=place)` becomes `sender.card(item, now, level=place)`.
  - `repage`: its test `had is None or had["result"] == "summarized"` becomes `not _carded(db, item["tag"])`, and its `sender.enqueue(...)` becomes `sender.again(item, now, level=level)`.
  - `refresh_changed`, `clear_summary`, `queue_owed_summary`, `withdraw`, `say_outcomes`, `turn_on`, `drop_unposted`, `_queue_owed_cards`, `take_place`, `_place` and `summary` are not edited: each queues through the sender's interface, which is Home Assistant's.
- `notifier.py`: `__init__`, `ha_on` and `on` as Produces says; `ha`'s `on_outage` is `lambda now: policy.join_queued(ctx, self.ha, now)`; `step` passes `unsent=self.sender.unsent()` to `note_arrivals`, and is otherwise as it is. `send_line` and `line_then_card` are not edited.
- `api/ha.py`: the device check `if not ctx.notifier.on()` becomes `if not ctx.notifier.ha_on()`.

Existing test that changes, and why: `tests/test_policy.py::test_which_items_notify` gains one line, `assert level_of({**health, "id": "pipe:ha-down:3"}, ()) == "time-sensitive"`. Nothing else of the existing suite changes: its 48 assignments of `ctx.notifier.sender.post` and its three direct calls of `policy.repage(ctx, ctx.notifier.sender, ...)` meet the dispatcher.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_carriers.py tests/test_notifier_replay.py tests/test_policy.py tests/test_sender.py tests/test_withdraw_ha.py tests/test_ha_intake.py tests/test_ha_dispatch.py tests/test_ha_report.py tests/test_e2e_ha.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS, the recording untouched.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/notify/carriers.py gateway/agent_inbox/notify/notifier.py gateway/agent_inbox/notify/policy.py gateway/agent_inbox/api/ha.py gateway/tests/test_carriers.py gateway/tests/test_policy.py
git commit -S -m "gateway: the notifier queues through a dispatcher whose sender interface is Home Assistant's own" -m "$TRAILERS" -- <the same paths>
```

No contract changes here: every sentence of C7.8 and C7.9 is still true as written.

### Task 17: The push sender: a device's queue, the payload, and an acceptance (10.2, "Payload"; 10.3, E24 and E25)

**Files:**
- Modify: `agent_inbox/notify/push.py` (new `PushSender`, `next_decision`, `PAYLOAD_MAX`), `tests/helpers.py` (`push_ctx`, `pushes`), the contracts (C7.10, C7.5, C1.1, C1.2)
- Test: `tests/test_push_sender.py` (new)

**Interfaces:**
- Consumes: the subscriptions (Task 13); `webpush.encrypt`, `Vapid` (Tasks 8, 9); `pushcall.usable`, `headers_for`, `send`, `Answer` (Tasks 10, 12); `fakepush.new_subscription`, `poster`, `calls` (Tasks 11, 12); the composer with `origin` (Task 1); `Notifier(..., push=)` (Task 16); `sender.DAY_KEY`; `store.set_notified`; `model.tag_of`.
- Produces, in `agent_inbox/notify/push.py`:
  - `PAYLOAD_MAX = 3000`; `DECISION_KEY = "notify_decision"`; `next_decision(db) -> int`: the next number of a decision, kept in `meta`, 1 at first, in the caller's transaction.
  - `class PushSender`: `PushSender(ctx, vapid: Vapid, post=None)`, `post` the one call (`pushcall.send` by default), a plain attribute.
    - `devices() -> list[str]` (`holders`); `on() -> bool`, whether any device holds a subscription.
    - `enqueue(device_id: str, tag: str, what: str, now: float, *, level: str | None = None, line: dict | None = None, decision: int = 0, counts: bool = False) -> None`, in the caller's transaction: `what` is `item`, `replacement`, `summary` or `test`, any other a ValueError. A device's queue keeps one card a tag, as Home Assistant's does: an `item` row takes the place of a queued `item` row of its tag and device, which keeps its place and takes the new level; a `replacement` removes one; at most one `summary` and one `test` row stand for a device. Nothing is queued for a device that holds no subscription, or whose subscription has expired.
    - `queued(device_id: str | None = None, what: str | None = None) -> list[sqlite3.Row]`, oldest first.
    - `payload(row: sqlite3.Row, now: float) -> dict | None`: the payload of a queued row for one attempt, or None for a row no longer wanted, which is then dropped. Its nine keys, in this order: `{"v": 1, "kind": <the row's what>, "tag", "title", "body", "level", "path", "badge", "at"}`. The rules are in Step 3.
    - `async pump(now: float) -> int`: each device's queue in turn, oldest device first; within a device, the oldest row whose `next_at` has come, one at a time. How many were accepted. In this task an answer that is not 201 leaves its row as it was and ends that device's round; Task 19 gives such an answer its attempt, its wait and its end.
  - **An acceptance** is written at once, in one transaction: the row leaves the queue; the device's `push_cards` row under the tag says what stands (an `item`: `sent`, the row's level, `first_at` kept where the row had a body accepted before and else `now`, `last_at` `now`, `count` one more; a `replacement`: `replaced`, `last_at` and `count` likewise; a `test`: no row); for an `item`, where the tag has no `notifications` row, that row is made `pushed` (`level` the row's, `buttons` `[]`, `count` 0, `first_at` and `last_at` `now`), and a row that exists is left exactly as it is; where the queued row's `counts` is 1 the day's count grows by one (`meta.ha_day`) and `counts` is set 0 on every queued row of its `decision`; and the subscription's `last_ok_at` is `now`. Then the bus is told.
- Produces, in `tests/helpers.py`:
  - `push_ctx(tmp_path: Path, *, ha: bool = False, browsers: int = 1) -> tuple[Context, list[dict], list[str]]`: a development context in the loopback mode with the fixture fleet (`as_loopback(make_ctx(tmp_path, "dev", with_fixture_fleet=True))`); `ctx.vapid = a_vapid()`; `browsers` web devices (`enrol_web` with the scalars 1, 4, 5, 6 in turn), each subscribed with a subscription of the fleet's fake (`fakepush.new_subscription`, `push.subscribe`); with `ha`, one more web device, the phone's (`enrol_web(ctx, 7, "The phone")`, a name no browser of the list has), named by a configuration as `ha_ctx` makes it, and without, `cfg.ha` None; `ctx.notifier = Notifier(ctx, <the webhook or None>, post=<a recorder as ha_ctx's>, push=PushSender(ctx, ctx.vapid, post=fakepush.poster(ctx.cfg, ctx.clock)))`; `meta.ha_on_since` a second before `CTX_NOW`, and `meta.ha_on_device` the phone, or `push` without one. Returns the context, the list of Home Assistant's accepted bodies, and the browsers' device ids in the order made.
  - `pushes(ctx: Context) -> list[tuple[str, dict]]`: each call the fake answered 201, oldest first, as the device it went to and its payload in the clear.

- [ ] **Step 1: Write the failing tests**

`tests/test_push_sender.py`:

```python
import json

import pytest

from agent_inbox.api.reads import current_counts
from agent_inbox.clock import ts
from agent_inbox.devfleet import fakepush
from agent_inbox.model import tag_of
from agent_inbox.notify import compose, push
from agent_inbox.notify.compose import encode
from agent_inbox.store import get_item, meta_get, notification, set_notified, txn
from agent_inbox.vocab import NOTIFICATION, REPLACEMENTS
from tests.helpers import CTX_NOW, contract_blocks, poll, push_ctx, pushes, run
from tests.test_policy import leave

D1 = json.loads(contract_blocks("1.7")[0])
NOTHING = "0" * 22


def card_of(ctx, item, level="active"):
    """What the composer makes of `item` for Home Assistant: a push carries its title and its body."""
    return compose.compose_item(item, level=level, key=ctx.tag_key, tz=ctx.cfg.tz, issue=lambda *button: NOTHING,
                                later=lambda: NOTHING, origin=ctx.cfg.origin)


def queue_of(ctx, device=None):
    return [(row["device_id"], row["what"], row["tag"], row["level"]) for row in ctx.notifier.push.queued(device)]


def cards(ctx):
    return {(row["device_id"], row["tag"]): (row["result"], row["count"]) for row in ctx.db.execute("SELECT * FROM push_cards")}


def send(ctx, device, tag, what="item", now=CTX_NOW, **kw):
    with txn(ctx.db):
        ctx.notifier.push.enqueue(device, tag, what, now, **kw)


def test_a_card_goes_encrypted_to_its_device_under_its_tag_and_is_recorded(tmp_path):
    ctx, _, (mac,) = push_ctx(tmp_path)
    sender, item = ctx.notifier.push, poll(ctx)
    assert sender.on() and sender.devices() == [mac] and push.next_decision(ctx.db) == 1
    send(ctx, mac, item["tag"], level="active", decision=1)
    assert run(sender.pump(CTX_NOW)) == 1 and sender.queued() == []
    made = card_of(ctx, item)
    (pushed,) = pushes(ctx)
    assert pushed == (mac, {"v": 1, "kind": "item", "tag": item["tag"], "title": made["title"], "body": made["body"],
                            "level": "active", "path": "/item/" + item["tag"],
                            "badge": current_counts(ctx)["badge"], "at": ts(CTX_NOW)})
    assert list(pushed[1]) == ["v", "kind", "tag", "title", "body", "level", "path", "badge", "at"]
    call = fakepush.calls(ctx.cfg)[0]
    assert (call["ttl"], call["topic"], call["urgency"], call["vapid"]) == (86400, item["tag"], "high", "ok")
    assert dict(ctx.db.execute("SELECT * FROM push_cards").fetchone()) == {
        "device_id": mac, "tag": item["tag"], "item_id": item["id"], "level": "active", "first_at": CTX_NOW,
        "last_at": CTX_NOW, "count": 1, "result": "sent", "closed_at": None}
    assert push.subscription(ctx.db, mac)["last_ok_at"] == CTX_NOW
    assert ctx.db.execute("SELECT COUNT(*) FROM ha_nonces").fetchone()[0] == 0             # a push has no button
    send(ctx, mac, item["tag"], level="passive", now=CTX_NOW + 30)                          # the card again, quietly
    ctx.clock.t += 30
    assert run(sender.pump(ctx.clock.now())) == 1 and fakepush.calls(ctx.cfg)[1]["urgency"] == "low"
    row = ctx.db.execute("SELECT first_at, last_at, count, level FROM push_cards").fetchone()
    assert tuple(row) == (CTX_NOW, CTX_NOW + 30, 2, "passive")


def test_a_devices_queue_keeps_one_card_a_tag_and_each_device_has_its_own(tmp_path):
    ctx, _, (mac, pad) = push_ctx(tmp_path, browsers=2)
    one, two = poll(ctx), poll(ctx, item_id="qna:aaaaaaaaaaaa")
    send(ctx, mac, one["tag"], level="active"); send(ctx, mac, two["tag"], level="passive")
    send(ctx, pad, one["tag"], level="active")
    send(ctx, mac, one["tag"], level="passive")             # the same card again: its row keeps its place
    assert queue_of(ctx, mac) == [(mac, "item", one["tag"], "passive"), (mac, "item", two["tag"], "passive")]
    send(ctx, mac, one["tag"], "replacement", line={"code": "withdrawn", "args": {}})
    assert queue_of(ctx, mac) == [(mac, "item", two["tag"], "passive"), (mac, "replacement", one["tag"], None)]
    assert queue_of(ctx, pad) == [(pad, "item", one["tag"], "active")]
    for what in ("summary", "summary", "test", "test"):
        send(ctx, pad, tag_of("push-test", ctx.tag_key), what)
    assert [what for _, what, _, _ in queue_of(ctx, pad)] == ["item", "summary", "test"]
    send(ctx, "ffffffffffff", one["tag"], level="active")   # no subscription: nothing is queued
    assert len(ctx.notifier.push.queued()) == 5
    with pytest.raises(ValueError):                         # a push device is never sent a clear
        send(ctx, mac, one["tag"], "clear")


def test_a_push_acceptance_sets_notified_only_where_the_tag_has_no_row(tmp_path):
    ctx, _, (mac, pad) = push_ctx(tmp_path, browsers=2)
    fresh, joined = poll(ctx), poll(ctx, item_id="qna:aaaaaaaaaaaa")
    with txn(ctx.db):
        set_notified(ctx.db, joined["tag"], joined["id"], CTX_NOW, ctx.tag_key, result="summarized", first_at=CTX_NOW)
    before = dict(notification(ctx.db, joined["tag"]))
    for item in (fresh, joined):
        send(ctx, mac, item["tag"], level="passive")
    run(ctx.notifier.push.pump(CTX_NOW))
    assert get_item(ctx.db, fresh["id"])["notified"] == {
        "level": "passive", "buttons": [], "first_at": ts(CTX_NOW), "last_at": ts(CTX_NOW), "count": 0,
        "result": "pushed", "cleared_at": None}
    assert dict(notification(ctx.db, joined["tag"])) == before                             # a row that exists is left
    ctx.clock.t += 60
    send(ctx, pad, fresh["tag"], level="active", now=ctx.clock.now())
    run(ctx.notifier.push.pump(ctx.clock.now()))
    assert get_item(ctx.db, fresh["id"])["notified"]["last_at"] == ts(CTX_NOW)             # the first acceptance's
    assert cards(ctx) == {(mac, fresh["tag"]): ("sent", 1), (mac, joined["tag"]): ("sent", 1), (pad, fresh["tag"]): ("sent", 1)}


def test_a_decision_counts_once_at_its_first_acceptance_and_only_where_it_is_to_count(tmp_path):
    ctx, _, (mac, pad) = push_ctx(tmp_path, browsers=2)
    sender, item, other = ctx.notifier.push, poll(ctx), poll(ctx, item_id="qna:aaaaaaaaaaaa")
    counted = lambda: ctx.notifier.sender.sent_today(ctx.clock.now())
    for device in (mac, pad):
        send(ctx, device, item["tag"], level="active", decision=7, counts=True)
        send(ctx, device, other["tag"], level="active", decision=8, counts=False)
    assert run(sender.pump(CTX_NOW)) == 4 and counted() == 1                               # decision 7, once
    assert meta_get(ctx.db, "ha_day") == json.dumps({"day": "2026-11-07", "n": 1})


def test_a_positron_items_payload_says_only_positron_item_and_no_payload_holds_its_words(tmp_path):   # Review Focus 1
    ctx, _, (mac,) = push_ctx(tmp_path)
    words = ("Rotate the staging key", "vault-rotation", "keyhost-9", "Rotate now", "Leave it")
    asker = {**D1["asker"], "title": words[1], "host": words[2]}
    hidden = poll(ctx, positron=True, ask=words[0] + "?", asker=asker,
                  options=[{**D1["options"][0], "label": words[3]}, {**D1["options"][1], "label": words[4]}])
    send(ctx, mac, hidden["tag"], level="active")
    run(ctx.notifier.push.pump(CTX_NOW))
    leave(ctx, hidden["id"])                                # answered in its pane: a withdrawal's line
    send(ctx, mac, hidden["tag"], "replacement", line={"code": "withdrawn", "args": {}})
    run(ctx.notifier.push.pump(CTX_NOW))
    first, second = [payload for _, payload in pushes(ctx)]
    assert (first["kind"], first["title"], first["body"]) == ("item", "", NOTIFICATION["positron"][0])
    assert (second["kind"], second["title"], second["level"]) == ("replacement", "", "passive")
    sent = json.dumps([first, second])
    assert not [word for word in words if word in sent]
    assert first["path"] == "/item/" + hidden["tag"] and hidden["id"] not in sent           # the tag, never the id


def test_no_payload_passes_3000_bytes_and_one_that_would_takes_the_unfit_line(tmp_path, monkeypatch):   # Review Focus 1
    ctx, _, (mac,) = push_ctx(tmp_path)
    sender = ctx.notifier.push
    big = [poll(ctx, item_id=f"qna:{n:012x}", **over) for n, over in enumerate((
        {"ask": "x" * 1390}, {"ask": "\u00e9" * 1380}, {"ask": "\u00e9" * 988 + "x" * 44},
        {"command": {"text": "c" * 4096, "warning": None, "clipped": False}}), 1)]
    for item in big:
        send(ctx, mac, item["tag"], level="active")
    for row, item in zip(sender.queued(mac), big):
        payload = sender.payload(row, CTX_NOW)
        assert len(encode(payload)) <= 3000 and payload["body"] == card_of(ctx, item)["body"]
    assert push.PAYLOAD_MAX == 3000
    monkeypatch.setattr(push, "PAYLOAD_MAX", 300)           # as if a body could ever pass the bound
    row = sender.queued(mac)[0]
    small = sender.payload(row, CTX_NOW)
    assert small["body"] == NOTIFICATION["unfit"][0] and small["title"] == card_of(ctx, big[0])["title"]
    assert len(encode(small)) <= 300
    leave(ctx, big[0]["id"])
    send(ctx, mac, big[0]["tag"], "replacement", line={"code": "withdrawn", "args": {}})
    with txn(ctx.db):
        ctx.db.execute("INSERT INTO push_cards VALUES (?, ?, ?, 'active', 1.0, 1.0, 1, 'sent', NULL)",
                       (mac, big[0]["tag"], big[0]["id"]))
    monkeypatch.setattr(push, "PAYLOAD_MAX", 150)
    line = sender.payload(sender.queued(mac, "replacement")[0], CTX_NOW)
    assert line["body"] == REPLACEMENTS["not_sent"]


def test_a_row_no_longer_wanted_is_dropped_unposted(tmp_path):
    ctx, _, (mac,) = push_ctx(tmp_path)
    sender, gone, back, never = ctx.notifier.push, poll(ctx), poll(ctx, item_id="qna:aaaaaaaaaaaa"), poll(
        ctx, item_id="qna:bbbbbbbbbbbb")
    send(ctx, mac, gone["tag"], level="active")             # its item leaves the stream before the attempt
    leave(ctx, gone["id"])
    with txn(ctx.db):                                       # a card of `back` stood, and it is in the stream again
        ctx.db.execute("INSERT INTO push_cards VALUES (?, ?, ?, 'active', 1.0, 1.0, 1, 'sent', NULL)",
                       (mac, back["tag"], back["id"]))
    send(ctx, mac, back["tag"], "replacement", line={"code": "withdrawn", "args": {}})
    leave(ctx, never["id"])                                 # closed, and nothing was ever accepted under its tag
    send(ctx, mac, never["tag"], "replacement", line={"code": "withdrawn", "args": {}})
    send(ctx, mac, tag_of("push-test", ctx.tag_key), "test", level="active")
    assert run(sender.pump(CTX_NOW)) == 1 and sender.queued() == []
    ((_, test),) = pushes(ctx)
    assert (test["kind"], test["title"], test["body"], test["path"], test["level"]) == (
        "test", NOTIFICATION["summary_title"][0], NOTIFICATION["push_test"][0], "/stream", "active")
    assert (mac, tag_of("push-test", ctx.tag_key)) not in cards(ctx)                       # a test leaves no card
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_push_sender.py -q`
Expected: FAIL at the import of `push_ctx`.

- [ ] **Step 3: Implement `PushSender` and the two helpers**

**The payload's rules.** Its title and body are the composer's, made with an `issue` that gives a placeholder and stores nothing, so that no nonce is ever issued for a push:

- `item`: the item under the tag while it is in the unread stream, else None. The notice of an unreachable host whose name is withheld (`policy.withholds_host`) is composed as a Positron item, as `Notifier._compose` does. Title and body are `compose_item`'s at the row's level, with `origin` the configuration's, so the unfit line and `Positron item` are the composer's own. `path` `/item/<tag>`.
- `replacement`: the item under the tag, in the stream or out of it; None where the store no longer holds it, where no body was ever accepted under the device's row of the tag (its `count` is 0 or it has none), or where the item is not closed with a reason (`policy.closed`). The body is `replacement_text(item, "withdrawn", tz, origin=...)`, the title the item's, the level `passive`, `path` `/item/<tag>`. No other line is ever queued for a push device.
- `test`: the title `NOTIFICATION["summary_title"][0]`, the body `NOTIFICATION["push_test"][0]`, the level `active`, `path` `/stream`. Its tag is `model.tag_of("push-test", key)`, which no item id gives (C0.5).
- `summary`: Task 18's.
- `badge` is C2.6's `badge` at the attempt, as `api.reads.current_counts` computes it (`lifecycle.counts` over `store.open_items`, with the catalog's unreachable hosts); `at` the attempt's time.
- **The bound.** A payload that passes `PAYLOAD_MAX` bytes as it is posted (`compose.encode`) keeps its title and takes `NOTIFICATION["unfit"][0]` as its body, a replacement's `REPLACEMENTS["not_sent"]`. The composer's own bound, a webhook body of 3,000 bytes, is the tighter one, so this never happens while the two agree; it is there so that no row can hold a queue for good.

**One attempt** of a row: the payload; `webpush.encrypt(compose.encode(payload), p256dh, auth)`; `pushcall.usable(<the stored endpoint>, cfg.env)`; `pushcall.headers_for(vapid, endpoint, topic=<tag>, urgency="low" if level == "passive" else "high", now=now)`; `await self.post(endpoint, body, headers)`, with no transaction open.

- [ ] **Step 4: Amend the contracts**

- C7.10 gains **The payload** (CC-88): the nine keys and their order; the four kinds; whose title and body it carries and that a Positron item's says only `Positron item` (C1.6, where "notifications through Home Assistant" becomes "notifications, through Home Assistant and by web push"); the bound of 3,000 bytes; that no payload carries a button, a nonce, an item id or a link beyond `path`.
- C7.5: `result` gains `pushed`, for an item whose first card was accepted by a push device while Home Assistant had accepted none: `level` the card's, `buttons` `[]`, `count` 0, `first_at` and `last_at` that acceptance's; Home Assistant's rules read it as they read no row, and its own later acceptance makes it `sent`.
- C1.1's row for `notified` reads "the item's notification, through Home Assistant or by web push"; C1.2's Notified lists `pushed` among `result`'s values.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_push_sender.py tests/test_notifier_replay.py tests/test_carriers.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/notify/push.py gateway/tests/helpers.py gateway/tests/test_push_sender.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: the push sender, a queue for each device, the composer's own words in the payload, and pushed" -m "$TRAILERS" -- <the same paths>
```

### Task 18: A decision reaches every carrier: cards, re-pages, joins and each device's summary (10.3, items 1 to 3; E25)

**Files:**
- Modify: `agent_inbox/notify/carriers.py` (`card`, `again`, `join`, `pump`), `agent_inbox/notify/push.py` (`PushSender.join`, `carded`, `queue_owed`, the summary's payload and acceptance, `OWED_KEY`), `agent_inbox/notify/notifier.py` (`step`), the contracts (C7.8)
- Test: `tests/test_carriers.py`

**Interfaces:**
- Consumes: the dispatcher (Task 16); the push sender (Task 17); `push_ctx`, `pushes`.
- Produces, in `agent_inbox/notify/carriers.py`, each for Home Assistant as Task 16 has it and, beside it, for each device of `push.devices()`:
  - `card`: `push.enqueue(device, tag, "item", now, level=level, decision=n, counts=<Home Assistant is not on>)`, `n` one `next_decision` for the whole call, taken only where a device is queued for.
  - `again`: the same, for each device whose own row of the tag reads `sent` or `replaced` (`PushSender.carded`), and for no other: a device that only joined its summary, or that subscribed after the card went, gets no re-page.
  - `join`: `policy.join_summary(ctx, ha, item, now)`, as Task 16 has it, then `push.join(device, item, now, decision=n, counts=...)` for each device.
  - `pump`: Home Assistant's, then `push.pump(now)`; the sum of the two.
- Produces, in `agent_inbox/notify/push.py`:
  - `OWED_KEY = "push_summary_owed"`: `meta`, `{"<device>": <the moment of the first join for which no summary was queued>}`, absent while none is owed.
  - `PushSender.carded(device_id: str, tag: str) -> bool`.
  - `PushSender.join(device_id: str, item: dict, now: float, *, decision: int, counts: bool) -> None`, in the caller's transaction: the device's row of the item's tag is `summarized` (`item_id` the item's, no level, `first_at` `now`, `last_at` null, `count` 0, `closed_at` null); and the device's summary is queued, under the summary's tag (`model.summary_tag`), but in the mode `health_only` while the device accepted a summary under 3,600 s ago, when it is owed from the first such join.
  - `PushSender.queue_owed(now: float) -> None`, each step: for each device owed a summary whose 3,600 s have ended, it is owed no longer, and is queued if an item that joined since is still in the unread stream.
  - **The summary's payload**: `compose_summary`'s title and body for the device's own count, the items its own `summarized` rows name that are still in the unread stream; the host named only when they are on one host and none is Positron's; `active`, or `passive` while the device's own summary was accepted under 180 s ago; `path` `/stream`; None when it counts none. Its acceptance writes the device's row under the summary's tag, `item_id` null, `sent`. A device's summary is never cleared.
- Produces, in `Notifier.step`: `self.push.queue_owed(now)` after `policy.queue_owed_summary`, where there is a push sender.

- [ ] **Step 1: Write the failing tests**

`tests/test_carriers.py` gains (it imports `push_ctx`, `pushes`, `ha_burst`, `enrol_web`, `run`, `get_item`, `fakepush`, `push`, `usable`, `unb64u`, and `accept_into`, `day_count`, `summaries` and `cards as ha_cards` from `tests.test_policy`):

```python
def kinds(ctx, device=None):
    """What each device was pushed, in order: `(device, kind, tag, level)`."""
    return [(d, p["kind"], p["tag"], p["level"]) for d, p in pushes(ctx) if device in (None, d)]


def test_a_due_item_reaches_home_assistant_and_every_device_and_counts_as_home_assistants(tmp_path):
    ctx, posts, (mac, pad) = push_ctx(tmp_path, ha=True, browsers=2)
    item = poll(ctx)
    ha_due(ctx)
    assert ha_cards(posts) == [(item["tag"], "active")]
    assert kinds(ctx) == [(mac, "item", item["tag"], "active"), (pad, "item", item["tag"], "active")]
    assert get_item(ctx.db, item["id"])["notified"]["result"] == "sent"                    # Home Assistant's went first
    assert ctx.notifier.sender.sent_today(ctx.clock.now()) == 1                            # its count, and no device's
    assert meta_get(ctx.db, "notify_decision") == "1"
    assert posts[0]["url"] == ctx.cfg.origin + "/item/" + item["tag"]
    assert [p["path"] for _, p in pushes(ctx)] == ["/item/" + item["tag"]] * 2


def test_a_join_by_the_decision_is_each_carriers_own_summary(tmp_path):
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    items = ha_burst(ctx, 7)                                # five places, two joins
    ha_due(ctx)
    assert len(ha_cards(posts)) == 5 and summaries(posts)[-1][0] == "2 blocking items from hera"
    mine = kinds(ctx, mac)
    assert [kind for _, kind, _, _ in mine].count("item") == 5 and mine[-1][1:3] == ("summary", SUMMARY_TAG)
    assert pushes(ctx)[-1][1]["body"] == "2 blocking items from hera" and pushes(ctx)[-1][1]["path"] == "/stream"
    rows = {row["tag"]: (row["item_id"], row["result"]) for row in ctx.db.execute(
        "SELECT * FROM push_cards WHERE device_id = ?", (mac,))}
    assert rows[SUMMARY_TAG] == (None, "sent")
    assert [rows[item["tag"]][1] for item in items] == ["sent"] * 5 + ["summarized"] * 2
    assert [notification(ctx.db, item["tag"])["result"] for item in items[5:]] == ["summarized"] * 2


def test_a_repage_goes_only_to_a_carrier_whose_own_card_stands(tmp_path):
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    carded, joined = poll(ctx), poll(ctx, item_id="qna:aaaaaaaaaaaa")
    ha_due(ctx)                                             # both cards, to both carriers
    with txn(ctx.db):                                       # as if the Mac had only joined the second
        ctx.db.execute("UPDATE push_cards SET result = 'summarized', count = 0 WHERE tag = ?", (joined["tag"],))
    late = enrol_web(ctx, 4, "iPad Safari")                 # subscribes once both cards have gone
    sub = fakepush.new_subscription(ctx.cfg)
    push.subscribe(ctx.db, late, usable(sub["endpoint"], "dev"), unb64u(sub["p256dh"]), unb64u(sub["auth"]),
                   ctx.clock.now())
    sent = len(pushes(ctx))
    ha_step(ctx, 14400); mark_still_open(ctx, carded["id"], joined["id"]); ha_step(ctx)
    assert sorted(ha_cards(posts)[2:]) == sorted([(carded["tag"], "active"), (joined["tag"], "passive")])
    assert kinds(ctx)[sent:] == [(mac, "item", carded["tag"], "active")]                   # and nothing to `late`


def test_in_health_only_a_devices_summary_goes_at_most_once_in_its_own_hour(tmp_path):
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    day_count(ctx, 450)
    ha_burst(ctx, 1); ha_due(ctx)
    assert [kind for _, kind, _, _ in kinds(ctx, mac)] == ["summary"]
    ha_burst(ctx, 2, start=0x100); ha_due(ctx)              # within the hour: owed, not queued
    assert len(kinds(ctx, mac)) == 1 and json.loads(meta_get(ctx.db, "push_summary_owed")) == {mac: ctx.clock.now()}
    day_count(ctx, 450)
    ha_step(ctx, 3600)
    assert kinds(ctx, mac)[-1][1] == "summary" and pushes(ctx)[-1][1]["body"] == "3 blocking items from hera"
    assert meta_get(ctx.db, "push_summary_owed") is None


def test_a_summary_that_counts_a_positron_item_names_no_host_and_a_device_counts_its_own(tmp_path):
    ctx, posts, (mac, pad) = push_ctx(tmp_path, ha=True, browsers=2)
    plain, hidden = poll(ctx), poll(ctx, item_id="qna:aaaaaaaaaaaa", positron=True)
    with txn(ctx.db):
        ctx.notifier.push.join(mac, plain, CTX_NOW, decision=1, counts=False)
        ctx.notifier.push.join(pad, plain, CTX_NOW, decision=2, counts=False)
        ctx.notifier.push.join(pad, hidden, CTX_NOW, decision=2, counts=False)
    run(ctx.notifier.sender.pump(CTX_NOW))
    bodies = {device: payload["body"] for device, payload in pushes(ctx)}
    assert bodies == {mac: "1 blocking item from hera", pad: "2 blocking items"}
    assert posts == []                                      # Home Assistant joined nothing: it has no summary


def test_a_device_that_subscribes_while_the_notifier_is_on_is_sent_nothing_that_fell_due_before(tmp_path):
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    early = poll(ctx)
    ha_due(ctx)
    late = enrol_web(ctx, 4, "iPad Safari")
    sub = fakepush.new_subscription(ctx.cfg)
    push.subscribe(ctx.db, late, usable(sub["endpoint"], "dev"), unb64u(sub["p256dh"]), unb64u(sub["auth"]),
                   ctx.clock.now())
    ha_step(ctx); ha_step(ctx, 60)
    assert [d for d, _ in pushes(ctx)] == [mac] and meta_get(ctx.db, "ha_on_device") == ctx.cfg.ha.iphone
    after = poll(ctx, item_id="qna:aaaaaaaaaaaa")
    ha_due(ctx)
    assert kinds(ctx)[1:] == [(mac, "item", after["tag"], "active"), (late, "item", after["tag"], "active")]
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_carriers.py -q -k "device or carrier or summary"`
Expected: FAIL: no device is pushed anything, since the dispatcher reaches Home Assistant alone.

- [ ] **Step 3: Implement** the names of Produces. In `card`, `again` and `join` Home Assistant's lines stay as Task 16 wrote them; the devices' are added after them, inside the same transaction. No decision number is taken where no device is queued for, so that Home Assistant alone writes no `notify_decision`.

- [ ] **Step 4: Amend the contracts**: C7.8 gains, after "The summary", **The carriers** (CC-90): the policy decides once; a due item's card is queued for each carrier that is on; a join by the decision writes the item's `notified` as before and gives each push device a row `summarized` and a summary of its own, which counts that device's joined items; a re-page is decided once, where any carrier has given the item a card of its own, and goes to each carrier whose own card stands; a device that subscribes while the notifier is on is sent nothing that fell due before. And the re-page's row of the table reads "that has had a notification of its own from any carrier". Every sentence the section held stays as it was. C13 gains `- **CC-90.**`: the carriers; Tasks 20, 21 and 22 each add their clause to the line.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_carriers.py tests/test_push_sender.py tests/test_notifier_replay.py tests/test_policy.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS, the recording untouched.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/notify/carriers.py gateway/agent_inbox/notify/push.py gateway/agent_inbox/notify/notifier.py gateway/tests/test_carriers.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: a decision is queued for every carrier, and each device keeps a summary of its own" -m "$TRAILERS" -- <the same paths>
```

### Task 19: The push service's answers: retries, expiry, a device's outage, `push-down` and health (10.2, "Answers" and "Outage"; 10.3's table)

**Files:**
- Modify: `agent_inbox/notify/push.py` (`pump`, new `at_start`, `out`, `check_down`, `health`), `agent_inbox/notify/notifier.py` (`_upkeep`, `health`), `agent_inbox/health.py` (`NOTIFIER_OFF`, new `PUSH_OFF`), the contracts (C7.9, C7.10, C10.1, C13)
- Test: `tests/test_push_sender.py`, `tests/test_policy.py` (one new test, of `notifier.device`), and the six literals named below

**Interfaces:**
- Consumes: Tasks 17 and 18; `sender.RETRY_S`, `RETRY_THEN_S`, `DOWN_AFTER_S`; `policy.RETURN_S`; `Notices`; `push.unsubscribe`'s `why` `expired`.
- Produces, in `PushSender`:
  - **An answer that is not 201**: 404 or 410, the subscription is gone: its `state` reads `expired`, its rows of the queue and of the cards are deleted and nothing more is queued for it, one `push-unsubscribe` record with `why` `expired`, one log line `push.expired` with the device, the host and the status. Anything else, a timeout or no connection among it, is not accepted: the row keeps its place with one attempt more and the first failure of its run kept, its next attempt after the next of C7.9's waits, 5, 10, 20, 40 and then 60 s, or after a 429's `Retry-After` where that is longer; nothing behind it in that device's queue goes meanwhile, and every other device's queue goes on. One log line `push.post_failed` with the device, the host, what the row was, the status or the cause, and nothing else. An error of the attempt's own, in the making of the payload or in the call, is an attempt not accepted with the cause `error`. A stored endpoint that `pushcall.usable` refuses ends its subscription as a 410 does, logged `push.endpoint_refused` with the device alone.
  - **A device's outage** is kept in its row: it opens when the row whose turn it is has gone unaccepted through 120 s since the first failure of its run (`outage_open` 1, `failed_at` that failure, `state` `failing`); then, in the same transaction, the device's queued first cards of blocking items (an `item` row that is not `time-sensitive`, under whose tag the device has had no body accepted) are dropped and their items, those still in the stream, join the device's summary (`join`). It ends with the device's first acceptance, or when its queue is left empty (`outage_open` 0, `failed_at` null, `ended_at` the moment, `state` `ok`). `at_start(now)`: every row of every queue falls due at `now`; a start opens no outage and raises nothing.
  - `out(device_id: str, now: float) -> bool`: in its outage, or within 180 s of its end.
  - `check_down(now)`: the notice `push-down` is open, its `{time}` the latest `failed_at` among them, while at least one device holds a subscription and every one that does is in its outage; else it is cleared.
  - `health() -> dict`: `{"state": "off" | "ok" | "down", "devices": <the devices that hold a subscription>}`: `down` while `push-down`'s condition holds, `off` with no device.
- Produces, elsewhere: `health.PUSH_OFF = {"state": "off", "devices": 0}`; `NOTIFIER_OFF` gains `"device": None` and `"push"`, a copy of `PUSH_OFF`; `Notifier.health` gives `push` as the push sender reports it, whatever Home Assistant's own state, and `PUSH_OFF` without one; `Notifier._upkeep` runs `push.check_down`. `Notifier.at_start` is Task 22's.
- Produces, in C10.1's `notifier`, the key `device`: the roster's `name` (C6.5) of the device that `ha_iphone` names, a string as the roster holds it, while `ha_on()`; else null. So it is null in three cases and no other: `gateway.toml` holds no configuration of Home Assistant's; the key names no device of the roster; the device it names is not `active` (pending or revoked). It is Home Assistant's own, as `state` is: whether web push is on changes nothing of it, and `ctx.health()` with no notifier gives null through `NOTIFIER_OFF`. The name is the word given at the terminal (`agent-inbox pair --name`) and is no secret; nothing else of the device is added, not its id, its platform or its state.

- [ ] **Step 1: Write the failing tests**

`tests/test_push_sender.py` gains (it imports `logging`, `Notices`, `summary_tag`, `put_item`):

```python
def attempts(ctx, device):
    return [(row["what"], row["attempts"], row["next_at"], row["first_failed_at"]) for row in ctx.notifier.push.queued(device)]


def pump_at(ctx, dt):
    ctx.clock.t = CTX_NOW + dt
    return run(ctx.notifier.push.pump(ctx.clock.now()))


def test_an_answer_that_is_not_201_keeps_its_place_and_is_tried_again_by_the_waits(tmp_path):
    ctx, _, (mac, pad) = push_ctx(tmp_path, browsers=2)
    one, two = poll(ctx), poll(ctx, item_id="qna:aaaaaaaaaaaa")
    for tag in (one["tag"], two["tag"]):                    # time-sensitive, so that the outage at 120 s leaves both queued
        send(ctx, mac, tag, level="time-sensitive")
    fakepush.answer_with(ctx.cfg, 500)
    assert pump_at(ctx, 0) == 0 and attempts(ctx, mac) == [("item", 1, CTX_NOW + 5, CTX_NOW), ("item", 0, CTX_NOW, None)]
    assert pump_at(ctx, 4) == 0 and len(fakepush.calls(ctx.cfg)) == 1                      # not before its wait
    for at, waited in ((5, 10), (15, 20), (35, 40), (75, 60), (135, 60)):
        assert pump_at(ctx, at) == 0 and attempts(ctx, mac)[0][2] == CTX_NOW + at + waited
    assert attempts(ctx, mac)[0][1:] == (6, CTX_NOW + 195, CTX_NOW) and attempts(ctx, mac)[1][1] == 0
    fakepush.answer_with(ctx.cfg, 201)
    send(ctx, pad, one["tag"], level="active", now=ctx.clock.now())
    assert pump_at(ctx, 140) == 1 and [d for d, _ in pushes(ctx)] == [pad]                 # another device goes on
    assert pump_at(ctx, 195) == 2 and ctx.notifier.push.queued() == []                     # both, in their order


def test_a_429s_retry_after_is_kept_where_it_is_longer_than_the_wait(tmp_path):
    ctx, _, (mac,) = push_ctx(tmp_path)
    send(ctx, mac, poll(ctx)["tag"], level="active")
    fakepush.answer_with(ctx.cfg, 429, 90)
    assert pump_at(ctx, 0) == 0 and attempts(ctx, mac)[0][2] == CTX_NOW + 90
    fakepush.answer_with(ctx.cfg, 429, 2)
    assert pump_at(ctx, 90) == 0 and attempts(ctx, mac)[0][2] == CTX_NOW + 90 + 10         # the second wait, not 2 s
    fakepush.answer_with(ctx.cfg, 429)
    assert pump_at(ctx, 100) == 0 and attempts(ctx, mac)[0][2] == CTX_NOW + 100 + 20


def test_a_404_or_a_410_ends_the_subscription_and_drops_its_queue_and_its_cards(tmp_path):
    for n, status in enumerate((404, 410)):
        ctx, _, (mac, pad) = push_ctx(tmp_path / str(n), browsers=2)
        item = poll(ctx)
        with txn(ctx.db):
            ctx.db.execute("INSERT INTO push_cards VALUES (?, 'fedcba9876543210', NULL, 'active', 1.0, 1.0, 1, 'sent', NULL)",
                           (mac,))
        send(ctx, mac, item["tag"], level="active"); send(ctx, mac, item["tag"], "summary")
        fakepush.answer_with(ctx.cfg, status)
        assert pump_at(ctx, 0) == 0
        row = push.subscription(ctx.db, mac)
        assert row["state"] == "expired" and ctx.notifier.push.devices() == [pad]
        assert ctx.notifier.push.queued(mac) == [] and cards(ctx) == {}
        assert push.state_json(ctx.db, mac)["state"] == "expired"
        last = json.loads(ctx.db.execute("SELECT body FROM audit ORDER BY seq DESC LIMIT 1").fetchone()["body"])
        assert (last["op"], last["device_id"], last["why"]) == ("push-unsubscribe", mac, "expired")
        send(ctx, mac, item["tag"], level="active")                                        # nothing more is queued for it
        assert ctx.notifier.push.queued(mac) == []


def test_a_devices_outage_opens_after_120_s_joins_its_queued_first_cards_and_ends_with_an_acceptance(tmp_path):
    ctx, _, (mac, pad) = push_ctx(tmp_path, browsers=2)
    first, second, urgent, standing = (poll(ctx, item_id=f"qna:{n:012x}") for n in range(1, 5))
    with txn(ctx.db):                                       # a card of `standing` is on the Mac already
        ctx.db.execute("INSERT INTO push_cards VALUES (?, ?, ?, 'active', 1.0, 1.0, 1, 'sent', NULL)",
                       (mac, standing["tag"], standing["id"]))
    send(ctx, mac, first["tag"], level="active"); send(ctx, mac, second["tag"], level="passive")
    send(ctx, mac, urgent["tag"], level="time-sensitive"); send(ctx, mac, standing["tag"], level="passive")
    fakepush.answer_with(ctx.cfg, 503)
    for at in (0, 5, 15, 35, 75):
        pump_at(ctx, at)
    assert push.subscription(ctx.db, mac)["outage_open"] == 0 and not ctx.notifier.push.out(mac, ctx.clock.now())
    pump_at(ctx, 135)                                       # 120 s and more since the first failure
    row = push.subscription(ctx.db, mac)
    assert (row["outage_open"], row["failed_at"], row["state"]) == (1, CTX_NOW, "failing")
    assert ctx.notifier.push.out(mac, ctx.clock.now()) and not ctx.notifier.push.out(pad, ctx.clock.now())
    assert [(what, tag) for _, what, tag, _ in queue_of(ctx, mac)] == [
        ("item", urgent["tag"]), ("item", standing["tag"]), ("summary", tag_of_summary(ctx))]
    assert [cards(ctx)[(mac, item["tag"])][0] for item in (first, second)] == ["summarized"] * 2
    fakepush.answer_with(ctx.cfg, 201)
    assert pump_at(ctx, 200) == 3
    row = push.subscription(ctx.db, mac)
    assert (row["outage_open"], row["failed_at"], row["ended_at"], row["state"]) == (0, None, CTX_NOW + 200, "ok")
    assert ctx.notifier.push.out(mac, CTX_NOW + 379) and not ctx.notifier.push.out(mac, CTX_NOW + 380)
    assert pushes(ctx)[-1][1]["body"] == "2 blocking items from hera"


def test_a_start_makes_every_row_due_and_opens_no_outage(tmp_path):
    ctx, _, (mac,) = push_ctx(tmp_path)
    send(ctx, mac, poll(ctx)["tag"], level="active")
    fakepush.answer_with(ctx.cfg, 503)
    pump_at(ctx, 0)
    ctx.clock.t = CTX_NOW + 1
    ctx.notifier.push.at_start(ctx.clock.now())
    assert attempts(ctx, mac)[0][2] == CTX_NOW + 1 and push.subscription(ctx.db, mac)["outage_open"] == 0
    assert Notices(ctx).open_checks() == set()


def test_push_down_is_open_while_every_device_is_in_its_outage_and_clears_with_the_first_201(tmp_path):
    ctx, _, (mac, pad) = push_ctx(tmp_path, browsers=2)
    item = poll(ctx)
    health = lambda: ctx.notifier.health(ctx.clock.now())["push"]
    assert health() == {"state": "ok", "devices": 2}
    def outage(device, failed_at):
        with txn(ctx.db):
            ctx.db.execute("UPDATE push_subscriptions SET outage_open = 1, failed_at = ?, state = 'failing' "
                           "WHERE device_id = ?", (failed_at, device))
            ctx.notifier.push.enqueue(device, item["tag"], "item", failed_at, level="time-sensitive")
    outage(mac, CTX_NOW - 300)
    ctx.notifier.push.check_down(CTX_NOW)
    assert Notices(ctx).open_checks() == set() and health() == {"state": "ok", "devices": 2}     # one of two
    outage(pad, CTX_NOW - 200)
    ctx.notifier.push.check_down(CTX_NOW)
    notice = get_item(ctx.db, "pipe:push-down:1")
    assert notice["ask"] == "Web push down since 14:16" and notice["time_sensitive"]["value"] is True
    assert health() == {"state": "down", "devices": 2}
    run(ctx.notifier.push.pump(CTX_NOW))                    # the fake answers 201: both return
    ctx.notifier.push.check_down(CTX_NOW)
    assert get_item(ctx.db, "pipe:push-down:1")["state"] == "cleared" and health() == {"state": "ok", "devices": 2}
    for device in (mac, pad):
        push.unsubscribe(ctx.db, device, "device", CTX_NOW)
    assert health() == {"state": "off", "devices": 0}


def test_no_failure_of_a_post_says_the_endpoint_the_token_or_the_body(tmp_path, caplog):              # Review Focus 2
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _, (mac, pad, third) = push_ctx(tmp_path, browsers=3)
    item = poll(ctx, ask="Shall the migration run tonight?")
    secrets = [push.subscription(ctx.db, device)["endpoint"].rpartition("/")[2] for device in (mac, pad, third)]
    async def failing(endpoint, body, headers):
        failing.seen.append(headers["Authorization"])
        raise RuntimeError(endpoint.url + " " + headers["Authorization"])                # an error that holds both
    failing.seen = []
    for device in (mac, pad, third):
        send(ctx, device, item["tag"], level="active")
    fakepush.answer_with(ctx.cfg, 503)
    pump_at(ctx, 0)                                         # a status that is not 201
    fakepush.answer_with(ctx.cfg, 410)
    with txn(ctx.db):
        ctx.db.execute("UPDATE push_queue SET next_at = ? WHERE device_id = ?", (CTX_NOW, pad))
        ctx.db.execute("UPDATE push_queue SET next_at = ? WHERE device_id != ?", (CTX_NOW + 999, pad))
        ctx.db.execute("UPDATE push_subscriptions SET endpoint = 'https://evil.example/' || ? WHERE device_id = ?",
                       (secrets[2], third))
    pump_at(ctx, 1)                                         # an expiry
    with txn(ctx.db):
        ctx.db.execute("UPDATE push_queue SET next_at = ?", (CTX_NOW,))
    ctx.notifier.push.post = failing
    pump_at(ctx, 2)                                         # an error of the call's own, and a refused address
    logged = [r.getMessage() for r in caplog.records if r.name == "agent_inbox"]
    events = [json.loads(line) for line in logged]
    assert {event["event"] for event in events} >= {"push.post_failed", "push.expired", "push.endpoint_refused"}
    assert [e for e in events if e["event"] == "push.post_failed" and e.get("status") == 503][0]["host"] == "127.0.0.1"
    assert [e for e in events if e["event"] == "push.post_failed" and e.get("cause") == "error"][0]["error"] == "runtimeerror"
    everything = "".join(logged) + "".join(row["body"] for row in ctx.db.execute("SELECT body FROM audit")) + json.dumps(
        ctx.notifier.health(ctx.clock.now()))
    token = failing.seen[0].split("t=")[1].split(",")[0]
    for hidden in (*secrets, token, "Shall the migration", "evil.example/"):
        assert hidden not in everything
```

`tag_of_summary(ctx)` is `model.summary_tag(ctx.tag_key)`, a helper of the file's own.

`tests/test_policy.py` gains (it imports `as_loopback`; `enrol_web`, `replace`, `NOTIFIER_OFF` and `txn` are there):

```python
def test_health_names_the_device_that_ha_iphone_names_and_is_null_in_three_cases(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    as_loopback(ctx)
    health = lambda: ctx.notifier.health(ctx.clock.now())
    assert health()["device"] == "iPhone"                   # the roster's name of it, as `enrol` paired it
    phone = enrol_web(ctx, 4, "Phone Safari")
    named = replace(ctx.cfg, ha=replace(ctx.cfg.ha, iphone=phone))
    ctx.cfg = named
    assert health()["device"] == "Phone Safari"             # the terminal's name, whatever the platform
    assert set(health()) == {"state", "since", "sent_today", "limit", "mode", "device", "push"}   # nothing else of it
    assert phone not in json.dumps(health())
    for state in ("pending", "revoked"):                    # 1: the device it names is not active
        with txn(ctx.db):
            ctx.db.execute("UPDATE devices SET state = ? WHERE device_id = ?", (state, phone))
        assert health() == NOTIFIER_OFF and health()["device"] is None
    ctx.cfg = replace(named, ha=replace(named.ha, iphone="0123456789ab"))
    assert health()["device"] is None                       # 2: the key names no device, the first iPhone active still
    ctx.cfg = replace(named, ha=None)
    assert health()["device"] is None and NOTIFIER_OFF["device"] is None                   # 3: no configuration
```

Existing tests that change, because C10.1's `notifier` gained the keys `device` and `push`, and for no other reason. Six literals pin it whole, and each gains `"push": {"state": "off", "devices": 0}` and its `device`:
- `"device": "iPhone"`, the name `enrol` gives the first device, in the four that read `ok` or `down`: `tests/test_ha_report.py:215` (`test_revoking_the_iphone_ends_an_open_ha_down`, once the device is active again), `tests/test_server.py:1558` (`test_a_start_without_the_keys_ends_what_the_notifier_left_open`, the keys put back), and `tests/test_health.py:1225` and `:1231` (`test_the_snapshots_notifier_is_the_notifiers_own`).
- `"device": None` in the two that read `off`: `tests/test_policy.py:149` (Task 4's `test_the_notifier_is_off_while_the_iphone_is_not_an_active_device`, the iPhone revoked) and `tests/test_health.py:1235` (the same snapshot test, a context with no notifier).

The seventh is the constant: the comparisons with `NOTIFIER_OFF` (`tests/test_policy.py:551`, `tests/test_ha_report.py:209`, `tests/test_health.py:491`) pass as they are, since it gained both. The line numbers are as they stood when this plan was written; the functions are what to go by.

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_push_sender.py tests/test_policy.py -q -k "answer or 429 or 404 or outage or start or push_down or failure or names_the_device"`
Expected: FAIL: a 500 leaves its row with no attempt counted, and health has no `device`.

- [ ] **Step 3: Implement** the names of Produces. The waits are the sender's own constants, imported, not written again. A push whose acceptance the store did not take is the attempt's `error`: it is posted again after the wait, and its tag replaces the card it made. `PushSender.health` and `check_down` read the store alone, so that a second instance agrees. `Notifier.health` reads `device` from the roster at each call, by the rule `ha_on()` already asks, so that a revocation or a new name shows at the next read; its docstring gives the three null cases.

- [ ] **Step 4: Amend the contracts**

- C7.9 gains **The push carrier** (CC-91): each device's own queue, its retries by the same waits with a 429's `Retry-After` kept where longer, its outage by the same 120 s kept with its subscription, the join of its queued first cards at an outage's opening, that a start opens none, its end by an acceptance or an empty queue; `push-down` and its condition; that a 404 or a 410 ends the subscription, `expired`, with its queue and its cards.
- C7.10 gains **Answers**: the table of what each answer does, 201, 404 and 410, 429, and everything else; what the log says of each, the host and the status and never the endpoint or the body.
- C10.1: the one `json` block, in place, `notifier` gains `"device": null, "push": {"state": "off", "devices": 0}`; the table gains the row `notifier.push`, and `notifier.state`'s row says that it is Home Assistant's.
- C10.1's table gains the row `notifier.device`, after `notifier.mode`, with this sentence: the name, as C6.5's roster gives it, of the device that `ha_iphone` names, while Home Assistant's path is on; `null` while `gateway.toml` holds no configuration for it, while the key names no device, and while the device it names is not an active one (C7.6, C7.7); a browser's Settings shows it, and nothing else of the device is in health.
- C13 gains `- **CC-91.**`, and CC-86's line gains its last clause: health names that device, `notifier.device`.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_push_sender.py tests/test_carriers.py tests/test_health.py tests/test_policy.py tests/test_ha_report.py tests/test_server.py tests/test_copycaps.py tests/test_notifier_replay.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS, the recording untouched: it reads five keys of the notifier's health.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/notify/push.py gateway/agent_inbox/notify/notifier.py gateway/agent_inbox/health.py gateway/tests/test_push_sender.py gateway/tests/test_policy.py gateway/tests/test_ha_report.py gateway/tests/test_server.py gateway/tests/test_health.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: a push device's retries, its expiry and its outage, the push-down notice, and health's notifier.push and notifier.device" -m "$TRAILERS" -- <the same paths>
```

### Task 20: Withdrawal, each carrier where its own card stands (10.2, "Withdrawal"; 10.3 item 4; Review Focus 5)

**Files:**
- Modify: `agent_inbox/notify/push.py` (new `PushSender.withdraw`), `agent_inbox/notify/notifier.py` (`step`), the contracts (C7.9, C7.10)
- Test: `tests/test_push_sender.py`, `tests/test_carriers.py`

**Interfaces:**
- Consumes: `policy.closed`; `push_cards.closed_at`; the replacement's payload (Task 17).
- Produces: `PushSender.withdraw(now: float) -> None`, each step, after `policy.withdraw`. First, each row of `push_cards` that holds a `closed_at` while its item is back in the unread stream has it set null, so that the item's next close is dealt with as its first was. Then each row that names an item which has closed (`policy.closed`) and has no `closed_at` is dealt with once, in one transaction for the item: `closed_at` is `now`; and where the row's `result` is `sent` or `replaced`, a `replacement` whose line is `{"code": "withdrawn", "args": {}}` is queued for that device, under one decision number for the item, counted where Home Assistant is not on (`ctx.notifier.ha_on()`). A row that reads `summarized` is stamped and sent nothing. No clear is ever queued. Home Assistant's `policy.withdraw` is not edited.

- [ ] **Step 1: Write the failing tests**

`tests/test_push_sender.py` gains:

```python
def test_a_replacement_goes_only_to_a_device_that_was_sent_the_card(tmp_path):                    # Review Focus 5
    ctx, _, (shown, joined, late) = push_ctx(tmp_path, browsers=3)
    item = poll(ctx)
    send(ctx, shown, item["tag"], level="active")
    run(ctx.notifier.push.pump(CTX_NOW))
    with txn(ctx.db):
        ctx.notifier.push.join(joined, item, CTX_NOW, decision=2, counts=False)
        ctx.db.execute("DELETE FROM push_queue")            # its summary is not this test's
    leave(ctx, item["id"])
    ctx.clock.t += 30
    ctx.notifier.push.withdraw(ctx.clock.now())
    assert queue_of(ctx) == [(shown, "replacement", item["tag"], None)]
    stamped = {row["device_id"]: row["closed_at"] for row in ctx.db.execute("SELECT * FROM push_cards")}
    assert stamped == {shown: CTX_NOW + 30, joined: CTX_NOW + 30}                          # `late` has no row at all
    assert run(ctx.notifier.push.pump(ctx.clock.now())) == 1
    device, line = pushes(ctx)[-1]
    assert (device, line["kind"], line["level"], line["path"]) == (shown, "replacement", "passive", "/item/" + item["tag"])
    assert line["body"] == compose.replacement_text(get_item(ctx.db, item["id"]), "withdrawn", ctx.cfg.tz,
                                                    origin=ctx.cfg.origin)
    assert cards(ctx)[(shown, item["tag"])] == ("replaced", 2)
    ctx.notifier.push.withdraw(ctx.clock.now())             # a close is dealt with once
    assert ctx.notifier.push.queued() == [] and len(pushes(ctx)) == 2
    assert not [call for call in fakepush.calls(ctx.cfg) if call["payload"]["kind"] == "clear"]


def test_an_item_that_comes_back_and_closes_again_is_withdrawn_again(tmp_path):
    ctx, _, (mac,) = push_ctx(tmp_path)
    item = poll(ctx)
    send(ctx, mac, item["tag"], level="active")
    run(ctx.notifier.push.pump(CTX_NOW))
    leave(ctx, item["id"]); ctx.notifier.push.withdraw(CTX_NOW); run(ctx.notifier.push.pump(CTX_NOW))
    with txn(ctx.db):                                       # back in the unread stream, as after an Undo
        put_item(ctx.db, {**get_item(ctx.db, item["id"]), "state": "open", "stream": "blocking", "reason": None},
                 CTX_NOW, ctx.tag_key)
    ctx.notifier.push.withdraw(CTX_NOW)
    assert ctx.db.execute("SELECT closed_at FROM push_cards").fetchone()["closed_at"] is None
    assert ctx.notifier.push.queued() == []
    leave(ctx, item["id"]); ctx.notifier.push.withdraw(CTX_NOW)
    assert queue_of(ctx) == [(mac, "replacement", item["tag"], None)]
```

`tests/test_carriers.py` gains:

```python
def test_home_assistant_withdraws_nothing_it_never_showed(tmp_path):                              # Review Focus 5
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    ctx.notifier.sender.post = refuse                       # Home Assistant takes nothing
    item = poll(ctx)
    ha_due(ctx)
    assert posts == [] and kinds(ctx) == [(mac, "item", item["tag"], "active")]
    assert notification(ctx.db, item["tag"])["result"] == "pushed"
    leave(ctx, item["id"])
    ctx.notifier.sender.post = accept_into(posts)
    ha_step(ctx, 5)                                         # its queued card's turn: dropped, the item having left
    assert posts == [] and queue(ctx) == []                 # no line, no clear: its own card never stood
    assert kinds(ctx)[-1] == (mac, "replacement", item["tag"], "passive")
    assert ctx.db.execute("SELECT closed_at FROM ha_arrivals WHERE item_id = ?", (item["id"],)).fetchone()[0] is not None


def test_each_carrier_withdraws_its_own_card_once_and_the_device_gets_no_clear(tmp_path):
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    item = poll(ctx)
    ha_due(ctx)
    leave(ctx, item["id"]); ha_step(ctx); ha_step(ctx, 5)
    assert [(post["op"], post.get("body")) for post in posts[1:]] == [
        ("notify", posts[1]["body"]), ("clear", None)] and posts[1]["buttons"] == []
    assert [kind for _, kind, _, _ in kinds(ctx)] == ["item", "replacement"]
    assert pushes(ctx)[-1][1]["body"] == posts[1]["body"]   # the same line, said by each carrier itself
    assert notification(ctx.db, item["tag"])["result"] == "cleared"
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_push_sender.py tests/test_carriers.py -q -k "withdraw or replacement or comes_back"`
Expected: FAIL: `PushSender` has no `withdraw`.

- [ ] **Step 3: Implement** `PushSender.withdraw`, and its call in `Notifier.step`, after `policy.withdraw(self.ctx, now)` and before `policy.say_outcomes`, where there is a push sender.

- [ ] **Step 4: Amend the contracts**: C7.9's **Withdrawal** gains: each carrier deals with a close itself, once, where its own card may stand; Home Assistant's is as written above; a push device's is the line alone, under the item's tag, silent, and never a clear, which would be a silent push, so that the card of an item resolved elsewhere stays as a quiet line until John clears it, and its tap opens the item as it stands; a device that only joined its summary, or that subscribed after the card went, is sent nothing. C7.10 points to it.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_push_sender.py tests/test_carriers.py tests/test_withdraw_ha.py tests/test_notifier_replay.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS, the recording untouched.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/notify/push.py gateway/agent_inbox/notify/notifier.py gateway/tests/test_push_sender.py gateway/tests/test_carriers.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: a close is withdrawn by each carrier where its own card stands, a push device's by its line alone" -m "$TRAILERS" -- <the same paths>
```

### Task 21: A carrier's outage does nothing to the other, and each carries word of the other's (10.3, "A carrier's outage does nothing to the other", item 6)

**Files:**
- Modify: `agent_inbox/notify/carriers.py` (`card`, `all_out`, `unsent`), the contracts (C7.8, C7.9)
- Test: `tests/test_carriers.py`

**Interfaces:**
- Consumes: `PushSender.out`, `join`, `carded` (Tasks 18, 19); Home Assistant's `outage` and `outage_ended_at`; `OWN_NOTICES`; `policy.join_summary`.
- Produces, in `Dispatcher`:
  - `all_out(now)`: every carrier that is on, Home Assistant and each device, is in its outage or within 180 s of its return. With no device it is Task 16's, unchanged.
  - `card(item, now, *, level)`, for each carrier in turn, the rule being one for both kinds: a carrier is not queued for the notice of its own outage (`OWN_NOTICES`: Home Assistant for an item whose id begins `pipe:ha-down:`, no device for one that begins `pipe:push-down:`); a carrier that is out (its outage or its return) takes no first card of a blocking item, which is a card whose `level` is not `time-sensitive` under a tag where that carrier has had no body accepted, and the item joins that carrier's summary and no other's (Home Assistant: `policy.join_summary(ctx, ha, item, now)`; a device: `push.join`); in every other case the card is queued, as before. A time-sensitive card and a card that follows the carrier's own are queued whatever its outage.
  - `unsent()`: `pipe:ha-down:` unless a push device holds a subscription; `pipe:push-down:` unless Home Assistant is on. So with one carrier its own notice is never noted, as today, and with two each notice is noted and goes to the other.
  - `again` is not changed: a re-page stays queued through an outage.

- [ ] **Step 1: Write the failing tests**

`tests/test_carriers.py` gains (it imports `Notices`, `arrivals` from `tests.test_policy`, and `cards` from `tests.test_push_sender`):

```python
def out_for_135_s(ctx):
    """One time-sensitive notice falls due and goes unaccepted, by whichever carrier refuses, through 135 s: that
    carrier's outage is open, and its queue still holds the notice."""
    notice = Notices(ctx).once("reconcile", ctx.clock.now(), n=2)
    ha_due(ctx)
    for dt in (5, 10, 20, 40, 60):
        ha_step(ctx, dt)
    return notice


def test_home_assistant_in_its_outage_takes_no_first_card_while_a_device_delivers(tmp_path):
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    ctx.notifier.sender.post = refuse
    notice = out_for_135_s(ctx)
    assert ctx.notifier.sender.outage() and not ctx.notifier.sender.all_out(ctx.clock.now())
    assert kinds(ctx) == [(mac, "item", notice["tag"], "time-sensitive")]                  # the device took it
    item = poll(ctx)
    ha_due(ctx)                                             # not every carrier is out: the item takes a place
    assert kinds(ctx)[-1] == (mac, "item", item["tag"], "active")
    assert notification(ctx.db, item["tag"])["result"] == "summarized"                     # Home Assistant's own join
    assert [(what, tag) for what, tag, _ in queue(ctx)] == [("item", notice["tag"]), ("summary", SUMMARY_TAG)]
    assert (mac, SUMMARY_TAG) not in cards(ctx)             # no other carrier's summary
    ctx.notifier.sender.post = accept_into(posts)
    ha_step(ctx, 60)                                        # its return
    assert [post["tag"] for post in posts] == [notice["tag"], SUMMARY_TAG] and posts[1]["body"] == "1 blocking item from hera"
    within = poll(ctx, item_id="qna:aaaaaaaaaaaa")
    ha_due(ctx)                                             # 20 s into the 180 s of its return
    assert notification(ctx.db, within["tag"])["result"] == "summarized" and kinds(ctx)[-1][2] == within["tag"]
    ha_step(ctx, 200)
    after = poll(ctx, item_id="qna:bbbbbbbbbbbb")
    ha_due(ctx)
    assert ha_cards(posts)[-1][0] == after["tag"] and kinds(ctx)[-1][2] == after["tag"]


def test_a_device_in_its_outage_takes_no_first_card_while_home_assistant_delivers(tmp_path):
    ctx, posts, (mac, pad) = push_ctx(tmp_path, ha=True, browsers=2)
    fakepush.answer_with(ctx.cfg, 503)
    notice = out_for_135_s(ctx)
    assert all(ctx.notifier.push.out(device, ctx.clock.now()) for device in (mac, pad))
    assert not ctx.notifier.sender.all_out(ctx.clock.now()) and posts[0]["tag"] == notice["tag"]
    item = poll(ctx)
    ha_due(ctx)
    assert ha_cards(posts)[-1] == (item["tag"], "active") and notification(ctx.db, item["tag"])["result"] == "sent"
    assert [cards(ctx)[(device, item["tag"])] for device in (mac, pad)] == [("summarized", 0)] * 2
    assert not [post for post in posts if post["tag"] == SUMMARY_TAG]                      # Home Assistant joined nothing
    assert [row["what"] for row in ctx.notifier.push.queued(mac)] == ["item", "summary"]   # the notice, then its summary


def test_only_with_every_carrier_out_does_an_outage_concern_the_decision(tmp_path):
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    ctx.notifier.sender.post = refuse
    fakepush.answer_with(ctx.cfg, 503)
    out_for_135_s(ctx)
    assert ctx.notifier.sender.all_out(ctx.clock.now())
    item = poll(ctx)
    ha_due(ctx)                                             # the decision's own join: one for every carrier
    assert notification(ctx.db, item["tag"])["result"] == "summarized" and cards(ctx)[(mac, item["tag"])] == ("summarized", 0)
    assert ("summary", SUMMARY_TAG, None) in queue(ctx) and "summary" in [row["what"] for row in ctx.notifier.push.queued(mac)]
    assert meta_get(ctx.db, "ha_windows") is None           # no place was taken for it


def test_each_carriers_own_outage_notice_goes_to_the_other_and_never_to_itself(tmp_path):
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    assert ctx.notifier.sender.unsent() == ()
    ctx.notifier.sender.post = refuse
    out_for_135_s(ctx)                                      # the upkeep opens `ha-down`
    down = get_item(ctx.db, "pipe:ha-down:1")
    ha_step(ctx); ha_step(ctx, 20)
    assert arrivals(ctx)[down["id"]] == ("settled", 0)
    assert kinds(ctx)[-1] == (mac, "item", down["tag"], "time-sensitive")
    assert pushes(ctx)[-1][1]["body"].startswith("Notifications down: Home Assistant unreachable since ")
    assert down["tag"] not in [tag for _, tag, _ in queue(ctx)]                            # never queued for itself
    alone, _ = ha_ctx(tmp_path / "alone")
    assert alone.notifier.sender.unsent() == ("pipe:ha-down:", "pipe:push-down:")          # with one carrier, as today


def test_push_down_reaches_the_phone_through_home_assistant(tmp_path):
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    fakepush.answer_with(ctx.cfg, 503)
    out_for_135_s(ctx)                                      # the upkeep opens `push-down`
    down = get_item(ctx.db, "pipe:push-down:1")
    ha_step(ctx); ha_step(ctx, 20)
    assert posts[-1]["tag"] == down["tag"] and posts[-1]["level"] == "time-sensitive"
    assert posts[-1]["body"].startswith("Web push down since ")
    assert down["tag"] not in [row["tag"] for row in ctx.notifier.push.queued(mac)]
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_carriers.py -q -k "outage or out_does or goes_to_the_other or push_down"`
Expected: FAIL: Home Assistant's card is queued in its outage, and `unsent()` names both notices with both carriers on.

- [ ] **Step 3: Implement** the three as Interfaces says. `card` judges each carrier by its own state alone, so that neither's outage is read for the other.

- [ ] **Step 4: Amend the contracts**

- C7.8, the summary's third bullet: "Home Assistant's, ... concerns every item" becomes: the carriers' outage concerns every item only while every carrier that is on is in its outage or within 180 s of its return; with one carrier that is the rule as it was. And **The carriers** gains: a carrier in its outage or its return, while another delivers, takes no first card of a blocking item, which joins that carrier's summary and no other's; time-sensitive cards, re-pages and replacements stay queued for it.
- C7.8's sentence on the `ha-down` notice becomes: the notice of a carrier's own outage, `ha-down` for Home Assistant and `push-down` for web push, is never queued for that carrier, which cannot carry word of its own failure; where the other carrier is on it carries it, and with one carrier the notice is sent nowhere.
- C7.9's **The push carrier** gains the sentence that neither carrier's outage is read for the other.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_carriers.py tests/test_policy.py tests/test_notifier_replay.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS, `test_an_ha_down_notice_is_never_noted_or_sent_and_the_other_notices_are` and the recording unchanged.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/notify/carriers.py gateway/tests/test_carriers.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: a carrier's outage is its own, and each carrier carries word of the other's" -m "$TRAILERS" -- <the same paths>
```

### Task 22: Push alone is a whole configuration (10.3, "The principle" and "Turning on"; Corrections 8)

**Files:**
- Modify: `agent_inbox/notify/notifier.py` (`on`, new `push_on` and `on_device`, `step`, `at_start`, `health`), `agent_inbox/notify/policy.py` (`turn_on`: two lines), `agent_inbox/notify/push.py` (new `PushSender.turned_on`), `agent_inbox/notify/carriers.py` (Home Assistant's lines), `agent_inbox/server.py` (`build_context`, `_start_notifier`, `_loops`), the contracts (C7.6, C7.7, C7.8, C10.1, C13)
- Test: `tests/test_carriers.py`, `tests/test_server.py`

**Interfaces:**
- Consumes: everything of Tasks 16 to 21; `config.load_vapid_key` (Task 7); `Vapid`; `push.adopt_key` (Task 14).
- Produces:
  - `Notifier.push_on() -> bool`: there is a push sender and a device holds a subscription. `Notifier.on() -> bool`: `ha_on()` or `push_on()`. `Notifier.on_device() -> str | None`: `ha_iphone` while Home Assistant is on, the word `push` while push is alone, None while the notifier is off.
  - `policy.turn_on`: the device it turns on with is `ctx.notifier.on_device()`; and in its transaction, after the queue is dropped, `PushSender.turned_on(now)`, which deletes every row of `push_queue` and forgets `meta.push_summary_owed`. The cards' rows stay. Nothing else of `turn_on` changes, so a change between the iPhone and `push` is a turning on under its one rule.
  - `Notifier.at_start`: while the notifier is on as the last run left it (`on_with(db, on_device())`), the sender's start where Home Assistant is on, and the push sender's (Task 19).
  - `Notifier.step`: while Home Assistant is not on, what it kept of its outage is forgotten (`_forget_outage`) in every step, on or off. `Notifier.health`: the whole of `NOTIFIER_OFF` while the notifier is off; while it is on, `state` and `since` Home Assistant's own, `off` and null where it is not on, `sent_today`, `limit` and `mode` the day's, `device` as Task 19 has it, null wherever Home Assistant is not on, and `push`.
  - `Dispatcher`: `card`, `again`, `join`, `all_out` and `pump` reach Home Assistant only where `ha_on()`; with it off, `join` writes the item's row with no sender (`policy.join_summary(ctx, None, item, now)`), and the devices' rows count (`counts` is true).
  - `server.build_context`: the VAPID key is read beside the tag key and the webhook's address, before the store is opened (`load_vapid_key`); `ctx.vapid` is the `Vapid` of it with `cfg.push_contact`, None without; there is a notifier where there is a webhook or a key, its push sender made where there is a key; with neither, as today. `_start_notifier`: where `cfg.ha` is None what Home Assistant's notifier left is ended (`settle_unconfigured`), whether or not there is a notifier; where there is a key, `push.adopt_key`; then the notifier's start. `_loops`: the notifier's loop where there is a notifier, and the intake's (`ha.run`) only where `cfg.ha` is not None.

- [ ] **Step 1: Write the failing tests**

`tests/test_carriers.py` gains (it imports `NOTIFIER_OFF`, `revoke_device`):

```python
def today(ctx):
    return ctx.notifier.sender.sent_today(ctx.clock.now())


def test_push_alone_is_a_whole_configuration(tmp_path):
    ctx, posts, (mac,) = push_ctx(tmp_path)                 # no key of Home Assistant's at all
    notifier = ctx.notifier
    assert notifier.on() and notifier.push_on() and not notifier.ha_on() and notifier.on_device() == "push"
    assert notifier.sender.unsent() == ("pipe:push-down:",)
    item = poll(ctx)
    ha_due(ctx)
    assert kinds(ctx) == [(mac, "item", item["tag"], "active")] and posts == [] and queue(ctx) == []
    assert get_item(ctx.db, item["id"])["notified"]["result"] == "pushed"
    assert notifier.health(ctx.clock.now()) == {"state": "off", "since": None, "sent_today": 1, "limit": 500, "mode": "normal",
                                                "device": None, "push": {"state": "ok", "devices": 1}}
    leave(ctx, item["id"]); ha_step(ctx)
    assert kinds(ctx)[-1][1] == "replacement" and today(ctx) == 2 and posts == []


def test_with_push_alone_a_decision_counts_once_whatever_the_devices_and_the_modes_follow_the_count(tmp_path):
    ctx, _, (mac, pad) = push_ctx(tmp_path, browsers=2)
    ha_burst(ctx, 3)
    ha_due(ctx)
    assert len(kinds(ctx)) == 6 and today(ctx) == 3         # three decisions, six acceptances
    day_count(ctx, 300)                                     # `summaries`: one place a window
    ha_step(ctx, 200); ha_burst(ctx, 3, start=0x100); ha_due(ctx)
    later = [kind for _, kind, _, _ in kinds(ctx)[6:]]
    assert sorted(later) == ["item", "item", "summary", "summary"] and today(ctx) == 302   # the card's, the summary's
    assert pushes(ctx)[-1][1]["body"] == "2 blocking items from hera"
    day_count(ctx, 450)                                     # `health_only`: no card at all
    ha_step(ctx, 200); ha_burst(ctx, 1, start=0x200); ha_due(ctx)
    assert "item" not in [kind for _, kind, _, _ in kinds(ctx)[10:]]


def test_the_first_subscription_is_a_turning_on_and_the_last_ones_end_turns_the_notifier_off(tmp_path):
    ctx, _, (mac,) = push_ctx(tmp_path)
    with txn(ctx.db):                                       # as before any carrier was ever on
        ctx.db.execute("DELETE FROM meta WHERE key IN ('ha_on_since', 'ha_on_device')")
    poll(ctx)
    ha_due(ctx)
    assert pushes(ctx) == [] and meta_get(ctx.db, "ha_on_device") == "push"                # settled, never notified
    new = poll(ctx, item_id="qna:aaaaaaaaaaaa")
    ha_due(ctx)
    assert kinds(ctx) == [(mac, "item", new["tag"], "active")]
    push.unsubscribe(ctx.db, mac, "device", ctx.clock.now())
    ha_step(ctx)
    assert not ctx.notifier.on() and ctx.notifier.on_device() is None and meta_get(ctx.db, "ha_on_since") is None
    assert ctx.notifier.health(ctx.clock.now()) == NOTIFIER_OFF


def test_a_change_between_the_iphone_and_push_is_a_turning_on(tmp_path):
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    item = poll(ctx)
    ha_due(ctx)                                             # a card on the phone and one on the Mac
    fakepush.answer_with(ctx.cfg, 503)
    waiting = poll(ctx, item_id="qna:aaaaaaaaaaaa")
    ha_due(ctx)                                             # the phone has it; the Mac's is queued, unaccepted
    assert ctx.notifier.push.queued(mac) != [] and ctx.notifier.on_device() == ctx.cfg.ha.iphone
    assert ctx.notifier.health(ctx.clock.now())["device"] == "The phone"
    revoke_device(ctx.db, ctx.cfg.ha.iphone, "terminal", ctx.clock.now(), ha_iphone=ctx.cfg.ha.iphone)
    fakepush.answer_with(ctx.cfg, 201)
    ha_step(ctx)
    assert ctx.notifier.on() and not ctx.notifier.ha_on() and meta_get(ctx.db, "ha_on_device") == "push"
    assert ctx.notifier.health(ctx.clock.now())["device"] is None                         # on, by push alone: no name
    assert ctx.notifier.push.queued() == [] and len(pushes(ctx)) == 1                      # nothing wanted before is sent
    assert {notification(ctx.db, each["tag"])["result"] for each in (item, waiting)} == {"cleared"}
    assert cards(ctx)[(mac, item["tag"])] == ("sent", 1)    # the Mac's card stands, and is withdrawn at its close
    leave(ctx, item["id"]); ha_step(ctx)
    assert kinds(ctx)[-1] == (mac, "replacement", item["tag"], "passive")
    assert meta_get(ctx.db, "ha_outage") is None            # Home Assistant holds nothing down while it is off


def test_with_push_alone_its_own_outages_notice_is_never_noted(tmp_path):
    ctx, _, (mac,) = push_ctx(tmp_path)
    fakepush.answer_with(ctx.cfg, 503)
    out_for_135_s(ctx)
    down = get_item(ctx.db, "pipe:push-down:1")
    ha_step(ctx); ha_step(ctx, 20)
    assert down["stream"] is not None and down["id"] not in arrivals(ctx)
    assert ctx.notifier.health(ctx.clock.now())["push"] == {"state": "down", "devices": 1}
```

`tests/test_server.py` gains (it imports `asyncio`, `new_vapid_key_text`, `push`):

```python
def push_toml(tmp_path, key=True):
    (tmp_path / "gateway.toml").write_text(f'listen = "loopback"\npush_contact = "mailto:push@example.invalid"\n'
                                           f'conductor_dir = "{tmp_path / "conductor"}"\n')
    if key:
        (tmp_path / "vapid-key").write_text(new_vapid_key_text() + "\n")
        (tmp_path / "vapid-key").chmod(0o600)
    return load_config("dev", state_dir=tmp_path)


def test_a_gateway_with_push_and_no_key_of_home_assistants_has_a_notifier_and_no_intake_loop(tmp_path):
    ctx = server.build_context(push_toml(tmp_path))
    try:
        assert ctx.cfg.ha is None and ctx.vapid is not None and ctx.notifier is not None
        assert ctx.notifier.push is not None and ctx.notifier.hook is None and not ctx.notifier.on()
        with txn(ctx.db):                                   # what an earlier run's Home Assistant left
            ctx.db.execute("INSERT INTO ha_queue (tag, what, wanted_at, attempts, next_at) "
                           "VALUES ('0123456789abcdef', 'summary', 1.0, 0, 1.0)")
        server._start_notifier(ctx, T0)
        assert ctx.db.execute("SELECT COUNT(*) FROM ha_queue").fetchone()[0] == 0
        assert meta_get(ctx.db, push.KEY_KEY) == ctx.vapid.public_b64
        loops = server._loops(ctx, asyncio.Event(), None)
        names = set(loops)
        for loop in loops.values():
            loop.close()                                    # none is run here
        assert "notifier" in names and "ha" not in names
    finally:
        ctx.db.close()


def test_a_gateway_with_neither_has_no_notifier_and_one_whose_key_cannot_be_read_does_not_start(tmp_path):
    (tmp_path / "plain").mkdir()
    (tmp_path / "plain" / "gateway.toml").write_text(f'listen = "loopback"\nconductor_dir = "{tmp_path / "conductor"}"\n')
    ctx = server.build_context(load_config("dev", state_dir=tmp_path / "plain"))
    try:
        assert ctx.vapid is None and ctx.notifier is None
    finally:
        ctx.db.close()
    (tmp_path / "keyless").mkdir()
    with pytest.raises(RuntimeError, match="vapid-key cannot be read"):
        server.build_context(push_toml(tmp_path / "keyless", key=False))
    assert not (tmp_path / "keyless" / "inbox.sqlite3").exists()                           # before the store is opened
```

Where `tests/test_server.py` names its start time or reads `meta` otherwise, the implementer uses its names.

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_carriers.py tests/test_server.py -q -k "push_alone or turning_on or neither or no_intake_loop or never_noted"`
Expected: FAIL: with no key of Home Assistant's the notifier is not on, and `build_context` makes none.

- [ ] **Step 3: Implement** the names of Produces. `turn_on` changes in two lines; `on_with` is as it is. `server.py`'s module docstring, its fifth step, says "where there is a notifier" and "where gateway.toml holds no key of Home Assistant's".

- [ ] **Step 4: Amend the contracts**

- C7.8, "At a start, and when the notifier turns on": the notifier is on while any carrier is on (C7.6, C7.7, C7.10); the device it is on with is `ha_iphone` while Home Assistant is a carrier and the word `push` while web push is alone, and a change between them is a turning on, under the one rule; a turning on drops the push devices' queues too and forgets the summaries they were owed, their cards standing. And **The day** gains: while Home Assistant is a carrier the count is of the bodies it accepts and of nothing a push device accepts, since it is kept for the relay's limit; while web push is alone it takes each decision once, at its first acceptance by any device; the thresholds are the same.
- C7.6's first bullet and C7.7's first bullet each gain: this is Home Assistant's own state; with web push configured the notifier may be on without it (C7.10), `/v1/ha/*` answering as this section says either way.
- C7.10 gains **Push alone**: with no key of Home Assistant's, or its iPhone not active, web push is a whole configuration: `notified.result` is `pushed`, the day's count is the decisions', and every rule of C7.8 holds.
- C10.1: `notifier.state`, `since` and `device` are Home Assistant's; `sent_today` and `mode` are the day's while any carrier is on. CC-90's line in C13 gains its last clause: push alone, and the turning on's device.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_carriers.py tests/test_server.py tests/test_policy.py tests/test_ha_report.py tests/test_notifier_replay.py tests/test_web_e2e.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS, the recording untouched for the last time.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/notify/notifier.py gateway/agent_inbox/notify/policy.py gateway/agent_inbox/notify/push.py gateway/agent_inbox/notify/carriers.py gateway/agent_inbox/server.py gateway/tests/test_carriers.py gateway/tests/test_server.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: the notifier is on while any carrier is on, and web push alone is a whole configuration" -m "$TRAILERS" -- <the same paths>
```

### Task 23: `POST /v1/push/test`, once a minute for a device (10.2; Decisions 2)

**Files:**
- Modify: `agent_inbox/api/push.py`, the contracts (C7.10, C3.1's table)
- Test: `tests/test_push_api.py`

**Interfaces:**
- Consumes: `PushSender.enqueue` with `what` `test` (Task 17); `limits.TokenBucket`; `no_subscription`, `push_off` (Task 6).
- Produces: `POST /v1/push/test`, signed, body `{}`. Its refusals in this order: 400 `malformed`, a body that is no object; 409 `push_off`, while the gateway has no push sender; 422 `no_subscription`, while the device holds none or its own has expired; 429 `rate_limited`, with `retry_after_s` and `{n}` the whole seconds to wait, for a second test within a minute of one that was queued (`TEST_PER_MINUTE = 1`, one bucket a device, in memory). Then one `test` row is queued for the device, `active`, under `model.tag_of("push-test", key)`, with no decision and nothing counted; the bus is told; 202 `{"queued": true}`. A refusal spends no minute.

- [ ] **Step 1: Write the failing tests**

`tests/test_push_api.py` gains (it imports `push_ctx`, `pushes`, `ha_step`, `NOTIFICATION`; `call` gains a last keyword, `created=NOW`, which it passes to `signed`):

```python
def test_a_test_is_queued_for_the_asking_device_alone_once_a_minute(tmp_path):
    ctx, _, (mac, pad) = push_ctx(tmp_path, browsers=2)     # the scalars 1 and 4
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await call(c, mac, "POST", "/v1/push/test", {})
            assert (r.status, await r.json()) == (202, {"queued": True})
            r = await call(c, mac, "POST", "/v1/push/test", {})
            assert await refused(r) == (429, "rate_limited") and (await r.json())["error"]["retry_after_s"] == 60
            assert (await call(c, pad, "POST", "/v1/push/test", {}, scalar=4)).status == 202     # its own minute
            ctx.clock.t += 60
            r = await call(c, mac, "POST", "/v1/push/test", {}, created=NOW + 60)
            assert r.status == 202
    run(go())
    ha_step(ctx)
    assert [(device, p["kind"], p["title"], p["body"], p["path"], p["level"]) for device, p in pushes(ctx)] == [
        (device, "test", NOTIFICATION["summary_title"][0], "Notifications are on for this browser.", "/stream", "active")
        for device in (mac, pad)]                           # one each: a second test asked before the first went is the same
    assert ctx.notifier.sender.sent_today(ctx.clock.now()) == 0
    assert ctx.db.execute("SELECT COUNT(*) FROM push_cards").fetchone()[0] == 0


def test_the_tests_refusals_in_their_order_and_none_spends_the_minute(tmp_path):
    off, d = rig(tmp_path / "off", on=False)
    ctx, _, (mac,) = push_ctx(tmp_path / "on")
    bare = enrol_web(ctx, 4, "iPad Safari")                 # paired, and not subscribed
    async def go():
        async with client_for(build_app(off)) as c:
            assert await refused(await call(c, d, "POST", "/v1/push/test", [])) == (400, "malformed")
            assert await refused(await call(c, d, "POST", "/v1/push/test", {})) == (409, "push_off")
        async with client_for(build_app(ctx)) as c:
            for _ in range(2):
                r = await call(c, bare, "POST", "/v1/push/test", {}, scalar=4)
                assert await refused(r) == (422, "no_subscription")
            with txn(ctx.db):
                ctx.db.execute("UPDATE push_subscriptions SET state = 'expired'")
            assert await refused(await call(c, mac, "POST", "/v1/push/test", {})) == (422, "no_subscription")
            with txn(ctx.db):
                ctx.db.execute("UPDATE push_subscriptions SET state = 'ok'")
            assert (await call(c, mac, "POST", "/v1/push/test", {})).status == 202         # the refusals spent nothing
    run(go())
    assert [row["what"] for row in ctx.notifier.push.queued()] == ["test"]
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_push_api.py -q -k "test_a_test or tests_refusals"`
Expected: FAIL: 404 `not_found`, no such call.

- [ ] **Step 3: Implement** the call as Produces says, in `api/push.py`'s `routes`.

- [ ] **Step 4: Amend the contracts**: C7.10's **The calls** gains `POST /v1/push/test`: its body, its refusals in their order, its 202, its title and body by C11.11, that it goes at the notifier's next step, counts nothing toward the day and leaves no card's row. C3.1's table gains its row, key `sig`, success 202. CC-89's line in C13 gains the test.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_push_api.py tests/test_headers.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/api/push.py gateway/tests/test_push_api.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: a test notification by web push, once a minute for a device" -m "$TRAILERS" -- <the same paths>
```

### Task 24: Both carriers end to end on a loopback gateway (the design's section 11, the pytest row)

**Files:**
- Create: `tests/test_push_e2e.py`
- Modify: nothing, unless the test finds a fault in what Tasks 1 to 23 built; a fault is fixed in its own module, with a unit test beside that module's own, and named in the result.

**Interfaces:**
- Consumes: the signed API over `build_app`; the notifier's step; the fleet's fake push service through `fakepush.poster`; the foundation's read by tag (`GET /v1/items?tag=`).
- Produces: one proof that what a browser does and what the phone and the Mac are sent hold together: a link built from the origin, a tag that the page can resolve, a card and its withdrawal on each carrier, an expiry and a new subscription, and a revocation. The client's plan builds its Playwright push tests on these facts.

This task changes no code under test. The red step's place is taken by running the new test against the worktree as Task 23 left it: it must pass at once.

- [ ] **Step 1: Write the test**

`tests/test_push_e2e.py`:

```python
"""Web push and Home Assistant side by side, through the gateway's own app (the design's sections 10 and 11): a paired
browser subscribes over the signed calls with a subscription of the fleet's fake push service, and every notification
is read where it lands, Home Assistant's as its body and the browser's as the payload the fake opened."""
import json
import logging

from agent_inbox.api.app import build_app
from agent_inbox.devfleet import fakepush
from agent_inbox.pairing import revoke_device
from agent_inbox.store import get_item, notification
from tests.helpers import client_for, enrol_web, poll, push_ctx, pushes, run, signed
from tests.test_policy import leave


def test_a_browser_is_pushed_what_the_phone_is_sent_until_it_is_revoked(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, posts, _ = push_ctx(tmp_path, ha=True, browsers=0)
    mac = enrol_web(ctx, 1, "Mac Chrome")
    first, second = fakepush.new_subscription(ctx.cfg), fakepush.new_subscription(ctx.cfg)

    def call(c, method, path, body=None, query=""):
        raw = b"" if body is None else json.dumps(body).encode()
        return signed(c, method, path, keyid=mac + ".sig", scalar=1, created=int(ctx.clock.now()), body=raw, query=query)

    async def step(dt=0):
        ctx.clock.t += dt
        await ctx.notifier.step()

    async def go():
        async with client_for(build_app(ctx)) as c:
            state = (await (await call(c, "PUT", "/v1/push/subscription", first)).json())["subscription"]
            assert (state["host"], state["state"]) == ("127.0.0.1", "ok")
            item = poll(ctx)
            await step(); await step(20)
            link = posts[0]["url"]
            assert link == ctx.cfg.origin + "/item/" + item["tag"] and pushes(ctx)[0][1]["path"] == "/item/" + item["tag"]
            found = await (await call(c, "GET", "/v1/items", query="tag=" + link.rpartition("/")[2])).json()
            assert found["item"]["id"] == item["id"]        # the link's tag is one the page can resolve
            assert notification(ctx.db, item["tag"])["result"] == "sent"
            leave(ctx, item["id"])
            await step(); await step(5)
            assert [post["op"] for post in posts[1:]] == ["notify", "clear"]
            assert pushes(ctx)[1][1]["kind"] == "replacement" and pushes(ctx)[1][1]["body"] == posts[1]["body"]
            assert (await call(c, "POST", "/v1/push/test", {})).status == 202
            await step()
            assert pushes(ctx)[2][1]["kind"] == "test"
            fakepush.answer_with(ctx.cfg, 410)              # the browser's subscription is gone
            other = poll(ctx, item_id="qna:aaaaaaaaaaaa")
            await step(); await step(20)
            assert posts[-1]["tag"] == other["tag"] and len(pushes(ctx)) == 3
            assert (await (await call(c, "GET", "/v1/push")).json())["subscription"]["state"] == "expired"
            fakepush.answer_with(ctx.cfg, 201)
            state = (await (await call(c, "PUT", "/v1/push/subscription", second)).json())["subscription"]
            assert state["state"] == "ok"                   # the page subscribed again at its next open
            third = poll(ctx, item_id="qna:bbbbbbbbbbbb")
            await step(); await step(20)
            assert pushes(ctx)[-1][1]["tag"] == third["tag"] and get_item(ctx.db, third["id"])["notified"]["result"] == "sent"
            revoke_device(ctx.db, mac, "terminal", ctx.clock.now(), ha_iphone=ctx.cfg.ha.iphone)
            r = await call(c, "GET", "/v1/push")
            assert (r.status, (await r.json())["error"]["code"]) == (403, "device_revoked")
            assert ctx.db.execute("SELECT COUNT(*) FROM push_subscriptions").fetchone()[0] == 0
            assert ctx.notifier.on() and not ctx.notifier.push_on()                        # the phone's path goes on
    run(go())
    logged = "".join(r.getMessage() for r in caplog.records if r.name == "agent_inbox")
    assert "push.subscribed" in logged and "push.expired" in logged
    for sub in (first, second):
        assert sub["endpoint"].rpartition("/")[2] not in logged and sub["auth"] not in logged
```

- [ ] **Step 2: Run it**

Run: `.venv/bin/python -m pytest -W error tests/test_push_e2e.py -q`
Expected: PASS. A failure is a fault of an earlier task's code or of this body. The implementer reads which: a body that does not meet the code is corrected under Conventions; a fault of the code is fixed in its module with a unit test beside that module's own, and both are named in the result. The test is not weakened to pass.

- [ ] **Step 3: Run the whole suite, and the package's**

Run: `.venv/bin/python -m pytest -W error -q -m 'not hera' && cd .. && gateway/.venv/bin/python -I -m unittest discover -s homeassistant/tests -q`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add gateway/tests/test_push_e2e.py
git commit -S -m "gateway: web push and Home Assistant side by side, end to end on a loopback gateway" -m "$TRAILERS" -- gateway/tests/test_push_e2e.py
```

### Task 25: The README's notifier in the web mode, and web push

**Files:**
- Modify: `gateway/README.md`

**Interfaces:**
- Consumes: the behaviour of Tasks 1 to 24, as built; where the built behaviour differs from this plan's words, the README says what was built.
- Produces: the runbook text that John and a build session read. No code and no contract text.

The red step's place is taken by Step 1's check.

- [ ] **Step 1: Write the check and see it fail**

```sh
cd /Users/johnw/Products/agent-inbox-web-gw
grep -c '^## Web push$' gateway/README.md
grep -c '^### In the web mode$' gateway/README.md
for word in '`push_contact`' 'agent-inbox-vapid-key' 'vapid new' 'push-down' 'Web push down since' 'push.post_failed' 'push_host_refused' 'dev-fleet push' 'notifier.push' 'notifier.device' 'link_re'; do
  grep -qF -- "$word" gateway/README.md || echo "missing: $word"
done
git diff -U0 -- gateway/README.md | grep '^+' | LC_ALL=C grep -nP '[^\x00-\x7F]' && echo "non-ASCII in an added line"
git diff -U0 -- gateway/README.md | grep '^+' | grep -nE '[0-9]{1,3}(\.[0-9]{1,3}){3}' | grep -v '127\.0\.0\.1' && echo "an address in an added line"
git diff -U0 -- gateway/README.md | grep '^+' | grep -nE 'mailto:[^<]' && echo "a contact address in an added line"
```

Expected now: `0`, `0`, and `missing:` for every word but `dev-fleet push`, which Task 11 wrote. Expected after Step 2: `1`, `1` and nothing else. No contact address is written: the placeholder is `mailto:<an address John keeps for this>`.

- [ ] **Step 2: Write the text**

- **"State and `gateway.toml`"**: the table gains the row `push_contact` (optional; a `mailto:` or an `https:` address that the push services see; only with `listen = "loopback"`); the third example file, production's in the web mode, gains it as a placeholder.
- **"Notifications through Home Assistant"** gains a last part, `### In the web mode`, in this order:
  1. The link: a card's tap opens `<origin>/item/<tag>`, and the summary's `<origin>/stream`, in the phone's browser, never the Home Screen app; the package's `link_re` holds the origin, so John pastes the package again when the origin is set, and sets the companion app to open links in Safari (`homeassistant/README.md`, "When the gateway's origin changes").
  2. `ha_iphone` is the phone's Safari pairing, as `agent-inbox devices` prints it: any active device is taken, whatever its platform, and revoking that pairing stops the path; health's `notifier.device` gives its name, which every browser's Settings shows. When `agent-inbox pair` revokes that entry as the older one of its name, it says so in Task 4's words: Home Assistant's notifications are off until the key names an active device; web push goes on.
  3. `ha_host` is Home Assistant's address as Vulcan's nginx sees it, the one the vhost's `/v1/ha/` location allows; the two addresses in Home Assistant's `secrets.yaml` name the gateway's origin.
  4. The sentences of "What John configures" and "Turning it on" that say "an active one of platform `ios`" are corrected where they stand: an active one.
- **A new section `## Web push`**, after "Notifications through Home Assistant", with these parts in this order:
  1. What it is, in one paragraph: a second carrier of the same decisions, to each paired browser where John turns it on; encrypted to the browser, so that the push service reads none of it; the intended use is the Mac, with Home Assistant for the phone and the Watch, and both on in one phone ring it twice.
  2. **What a push service sees**, as the design's 6.3 has it: hera's address, the endpoint, timing, size, the tag, and `push_contact`.
  3. **Turning it on at hera**: `agent-inbox vapid new`; the keychain item, with the line `security add-generic-password -s agent-inbox-vapid-key -a agent-inbox -T /usr/bin/security -w`, the key pasted at the prompt; `push_contact` in `gateway.toml`; the restart; that a key which cannot be read stops the start (`server.failed`, and `launchd.log` the sentence, never the key); health's `notifier.push`.
  4. **In a browser**: Settings, `Web push on this device`; on the iPhone only in the Home Screen app; Send a test, once a minute.
  5. **What is sent**: cards, the summary, and a quiet line when an item closes; never a clear, so that a card of an item resolved elsewhere stays as that line until John clears it; no buttons; a Positron item says only `Positron item`.
  6. **When it fails**: the waits; a device's own outage after 120 s; `Web push down since {time}` while every subscribed browser is out, which reaches the phone through Home Assistant where that is on, as `Notifications down` reaches the Mac by push; a subscription that the push service ended reads `expired`, and the page subscribes again at its next open; the log's events `push.post_failed`, `push.expired`, `push.endpoint_refused`, `push.subscribed` and `push.unsubscribed`, which name the host and the endpoint's hash and never the endpoint; the refusals `push_off`, `push_host_refused` and `no_subscription`.
  7. **The day's count**: Home Assistant's while it is a carrier; with web push alone, each decision once; the same 300 and 450.
  8. **A new key** ends every subscription, and each browser subscribes again at its next open. **Turning it off**: remove `push_contact` and restart; the subscriptions stay in the store, unused.
- **"The development gateway"**, under Task 11's "The fake push service": the walk for a build session, in six lines: `agent-inbox --env dev vapid new` into the file `vapid-key`, mode 0600, in the development state directory; `push_contact` in its `gateway.toml`; `dev-fleet push` in a terminal of its own; `dev-fleet push --new`, and that subscription put with `PUT /v1/push/subscription` by the page under test or by a stubbed `PushManager.subscribe`; a question from `dev-fleet menu`, and `dev-fleet push --calls` 20 s later; `--answer 410` to see the expiry. And the row of what the running fleet cannot show gains: a real push service, and the card on a real device, which are John's rows on staging.

- [ ] **Step 3: Run Step 1's check again, and the suite**

Run: Step 1's commands, then `cd gateway && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: as Step 1 says for "after Step 2"; PASS.

- [ ] **Step 4: Commit**

```bash
git add gateway/README.md
git commit -S -m "docs: the gateway's README on the notifier in the web mode, and on web push" -m "$TRAILERS" -- gateway/README.md
```

## Part D: three things the development fleet shows the web client

Added on the coordinator's word after the plan was accepted, and numbered on from Task 25 so that nothing before it moves. The web client's end-to-end tests run against the development gateway and its fixture fleet (`agent_inbox/devfleet/`; `gateway/README.md`, "The development gateway"), and three screens of the client have nothing there to read: a multi-question form, a menu of more than four options, and a router review that shows a change. Tasks 26 to 28 give the fleet each, in the fleet's own ways: a `dev-fleet` command, a pane program that draws what Claude draws and writes what Claude writes to its transcript, and the approved router copy reading and keying the pane as it does a real one. No task of Parts A to C depends on these, and these depend on none of them.

**What the code showed, where it is not what the request supposed:**

1. **A form is not one item answered in one call.** Each tab of Claude's multi-question dialog is a router row of its own, which the scanner registers when the pane shows it (`discord_qna.register`), and the gateway makes of those rows one item, `qna:<first tab's id>`, at the step of its newest row (`engine._place`; C1.2's Form; the design's 6.11). So an answer to a step reads `recorded`, the item leaves `open`, and the next step is there only after the scanner's stand-in has passed again: `dev-fleet run`'s next scan, within its minute, or one `dev-fleet scan`. The client's tests run `dev-fleet scan` between the steps. The review is a step too, the last, with Claude's own two options.
2. **No real Claude menu has seven options.** Claude's question tool takes two to four options a question, which is why the steward's text says "at most four" (C8.12). Neither the director's parse of a Claude menu (`discord_qna.parse`) nor the gateway's join (`cards.join_claude`) counts them, so a pane in Claude's layout with seven rows and a call that names seven is read, joined, served and keyed as any menu is. That is what Task 27 draws, and the README says that it stands in for the tools that do ask so many (a Pi questionnaire, a steward's question): a fixture session of another tool, with that tool's own footer and the director's own parse of it, would be the faithful one, and is a larger piece that nothing here needs.
3. **The development review reads the real conductor's repository today.** `routercopy.router_status` runs its git in `cfg.conductor_dir`, which in development is the conductor's own, kept for the copy's git objects (`sources.stewards_dir`'s docstring), with `conductor_python` beside it. So today's development review shows whatever lies between the commit approved into the development store and the conductor's HEAD, the director's real code, and an approval of its head from a browser would make that HEAD the development copy, with whatever of R1 to R8 it lacks. Task 28 gives development a repository of its own for the review, under the state directory, which borrows the conductor's objects read-only (git's alternates) and holds the fleet's own commits; `conductor_python` and the launcher stay as they are.

**Part D's own constraints, beside the plan's:**

- **The fleet's ways.** Every new function refuses a production configuration before it reads or writes anything (`fleet._development`). Every tmux call is the fleet's own (`fleet._tmux`), on the server under the state directory. A pane, its transcript and the stand-in's answers agree: what a pane program draws as answered, it has written to the transcript first, the live response before the record and the idle substate after it (`panes._answer`).
- **The conductor's repository is never written.** Task 28 runs one command in it, `git rev-parse --git-path objects`, which writes nothing; every other git command names the stand-in by `--git-dir`. Its test compares every file of a scratch conductor's repository, `.git` included, before and after.
- **The renderings stand in, but for the review.** The review's screen is the director's own fixture's shape (`director/test_discord_qna.py`'s `CLAUDE_REVIEW`, as `tests/test_cards.py`'s `REVIEW_PANE` already copies it). A tab's line of tabs, its footer and the seven-row menu follow Claude's layout as the director's parse and the gateway's `pane_context` read it, and are replaced once a capture of a real dialog records them (the coordinator's ruling 5, as the README's "The fixture's renderings stand in until the capture" says of the rest).
- **Claude's characters are written by their escapes** in what these tasks add, to `panes.py` and to the tests alike, so that every added line is ASCII. What `panes.py` holds of such characters already (`MARKER`, `RULE`, `MENU`) stays as it is and is used by its name.
- **The tests marked `hera`** run the director's own code: they are skipped unless `AGENT_INBOX_DIALOG_COMMIT` names a commit (`tests.helpers.dialog_config`) or hera's conductor and tmux are there (`conductor_head_config`), they read the conductor's git objects and run its venv's interpreter, as the fleet's `hera` tests do today, and they start a tmux server under their `tmp_path`. The plan's pass step, `-m 'not hera'`, leaves them out. Each task's pass step therefore also collects them (`--collect-only -q`), and an implementer runs them only where the coordinator says the fleet's `hera` tests may run; his result says whether they ran.
- **Contract calls:** CC-93, the fleet's two forms of `dev-menu`'s menu; CC-94, development's repository for the review.

### Task 26: A two-question form on `dev-menu`, walked to its review (`dev-fleet menu dev-menu --form`)

**Files:**
- Modify: `agent_inbox/devfleet/panes.py` (the form's constants, new `form_tabs`, `form_tab`, `form_review`, `asked`, `form`, `PREAMBLES`; `PROGRAMS`; the module docstring), `agent_inbox/devfleet/talkback.py` (`LIVE_KEYS`), `agent_inbox/devfleet/fleet.py` (`FORMS`, new `_FORM_ASK`, `_call`, `rearm_menu`, `questions`, the module docstring), `agent_inbox/cli.py` (`dev-fleet menu`), `gateway/README.md`, the contracts (C4.6, C13)
- Test: `tests/test_devfleet.py`, `tests/test_e2e_dialog.py`

**Interfaces:**
- Consumes: `panes.choose`, `labels`, `input_row`, `mangled`, `_answer`, `_asks`, `_row`, `_last_response`, `composer`, `MARKER`, `RULE`, `TEXT_PLACEHOLDER`, `MENU_QUESTION`, `MENU_CLARIFY`, `REJECTED`, `REJECTED_STOP`; `talkback.write_live`, `read_live`; `fleet.rearm_menu`, `_open_form`, `_program`, `_fixture`, `FleetError`; the gateway's form rule and R1, unchanged (`engine._place`, `cards.join_claude`, `api/writes.py`'s `item_changed`).
- Produces, in `panes.py`:
  - `FORM_PREAMBLE = "Two questions before the evaluation runs."`, drawn above the dialog after Claude's mark for what the agent said, and `FORM`, the two questions, each `(header, question, ((label, description), ...))`:
    - `("Lanes", "Which lanes should the evaluation cover?", (("All lanes (Recommended)", "Every lane of the fixture store."), ("Changed lanes only", "The lanes changed since the last run.")))`
    - `("Records", "Which records should the evaluation keep?", (("Every record (Recommended)", "One record for each lane."), ("Failures only", "The failed lanes' records."), ("No records", "The summary line alone.")))`
    No label holds a word of the risk vocabulary (`shape.risk.VOCAB`) or of the router's custom-choice pattern, and no question's two options read as a yes and a no, so that each tab is a routine poll.
  - `REVIEW_HEADING = "Review your answers"`, `REVIEW_ASK = "Ready to submit your answers?"`, `REVIEW_SUBMIT, REVIEW_CANCEL = 1, 2`, and `FORM_CLARIFY_REPLY = "What would you like to clarify about the evaluation?"`.
  - `form_tabs(done: int) -> str`: the line of tabs: the left arrow and two spaces; each question's header after the answered box for the first `done` of them and the empty box for the rest, each followed by two spaces; the tick, ` Submit`, two spaces and the right arrow.
  - `form_tab(index: int, answers: tuple[str, ...]) -> str`: the screen of question `index`, counted from 0, with `len(answers)` tabs answered, the marker on row 1: the first test's `FORM_TAB_1` is the whole of it for the first question, and every other tab differs only in its tabs, its question and its rows. Its rows are the question's options, each with its description under it, then `Type something.`, the short rule and `Chat about this`, as `MENU` has them.
  - `form_review(answers: tuple[str, ...]) -> str`: the review's screen, the first test's `FORM_REVIEW`, line for line the director's fixture's: the rule, the tabs all answered, the heading, each question after the bar and the dot with its answer under it after the arrow, the ask, the two rows with the marker on Submit, two empty lines and the rule.
  - `asked(form: str | None, step: object) -> str`: the question a menu's pane asks now, which the scanner's stand-in offers the copy: `MENU_QUESTION` with no form; for `form`, the question of tab `step`, 1-based, `REVIEW_ASK` for the step after the last question, and the first question for a step that is neither, as before the pane has written one.
  - `PREAMBLES = {"form": FORM_PREAMBLE}`: for each form of the menu that draws a line of its own above the dialog, that line.
  - `form(state: Path, title: str) -> None`, the program `form`: a composer below the last response where the transcript holds no open call; else the tabs in their order and then the review, each drawn by `choose`. Before it draws a step it writes that step, 1-based, the review's the number of questions and one, to the session's live state (`step`). On a tab, Enter on an option takes its label as that tab's answer, as drawn, `(Recommended)` and all; Enter on `Type something.` with a draft takes the draft, and with none is not taken; Enter on `Chat about this` answers the whole call with `MENU_CLARIFY` and Claude's `FORM_CLARIFY_REPLY`. On the review, Submit answers the call with `User has answered your questions: "<question>"="<answer>", "<question>"="<answer>". You can now continue with the user's answers in mind.` and Claude's reply `Using <answer> and <answer> for the evaluation.`; Cancel rejects it as a plain No does (`REJECTED + REJECTED_STOP`, `rejected=True`, no reply). The form goes forward only: no key goes back a tab. A pane that is started again while its call is open begins at the first tab with no answer kept.
  - `PROGRAMS["form"]`.
- Produces, in `talkback.py`: `LIVE_KEYS` gains `step`, last: the step of a form's pane, null or absent for a session that draws none. Nothing but a form's pane writes it, and nothing reads it but `fleet.questions`, and that only while the session's substate is `interactive-menu`.
- Produces, in `fleet.py`:
  - `FORMS["menu"] = {"form": "form"}` beside the permission dialog's; `_FORM_ASK`, the AskUserQuestion input made of `panes.FORM`: each question `{"question", "header", "multiSelect": False, "options": [{"label", "description"}, ...]}`.
  - `_call(fixture: Fixture, form: str | None = None) -> tuple[str, dict] | None`: with a form of the menu's, that form's call; else as today.
  - `rearm_menu`: the call it appends is `_call(fixture, form)`, and where the form has a line in `panes.PREAMBLES` the assistant's record holds that line as a text block before the call, as the fixture's first record holds its response. Nothing else of it changes: the checks, the live `substate` and `form`, the pane started again.
  - `questions`: a menu's question is `panes.asked(_open_form(cfg, fixture), <the live step>)`.
- Produces, in `cli.py`: `dev-fleet menu <title> [--esc | --form]`: `--form` is the form `form`. Two of the flags together are refused, exit 1, `dev-fleet menu takes one form at most: --esc, --form`, before anything is written.

- [ ] **Step 1: Write the failing tests**

`tests/test_devfleet.py` gains, after its tests of `dev-fleet menu` (it imports `join_claude` and `pane_context` from `agent_inbox.shape.cards`):

```python
# Claude's characters, by their escapes: the box's bar, a tab not yet answered and one answered, Submit's tick, the two
# arrows, the review's dot, the footer's dot, the two arrows of the menu's footer and the mark of what the agent said.
BAR, TODO, DONE, TICK, LEFT, RIGHT, DOT, MID, UP, DOWN, SAID = (
    "\u2502", "\u2610", "\u2612", "\u2714", "\u2190", "\u2192", "\u25cf", "\u00b7", "\u2191", "\u2193", "\u23fa")
SHORT_RULE = "\u2500" * 22                                  # the rule above Chat about this, as MENU has it
FORM_TAB_1 = (f"{SAID} Two questions before the evaluation runs.\n{panes.RULE}\n"
              f"{LEFT}  {TODO} Lanes  {TODO} Records  {TICK} Submit  {RIGHT}\n\n"
              f"{BAR} Which lanes should the evaluation cover?\n\n"
              f"{panes.MARKER} 1. All lanes (Recommended)\n     Every lane of the fixture store.\n"
              "  2. Changed lanes only\n     The lanes changed since the last run.\n"
              f"  3. Type something.\n{SHORT_RULE}\n  4. Chat about this\n"
              f"Enter to select {MID} Tab/Arrow keys to navigate {MID} Esc to cancel\n")
FORM_REVIEW = (f"{SAID} Two questions before the evaluation runs.\n{panes.RULE}\n"
               f"{LEFT}  {DONE} Lanes  {DONE} Records  {TICK} Submit  {RIGHT}\n\nReview your answers\n\n"
               f" {BAR} {DOT} Which lanes should the evaluation cover?\n   {RIGHT} Changed lanes only\n"
               f" {BAR} {DOT} Which records should the evaluation keep?\n   {RIGHT} Every record (Recommended)\n\n"
               "Ready to submit your answers?\n\n"
               f"{panes.MARKER} 1. Submit answers\n  2. Cancel\n\n\n{panes.RULE}\n")
FORM_ANSWERED = ('User has answered your questions: "Which lanes should the evaluation cover?"="Changed lanes only", '
                 '"Which records should the evaluation keep?"="Every record (Recommended)". You can now continue with '
                 "the user's answers in mind.")
FORM_REPLY = "Using Changed lanes only and Every record (Recommended) for the evaluation."
MENU_ARGV = ["dev-fleet", "menu"]


def form_step(cfg):
    return talkback.read_live(cfg.state_dir, MENU_ID).get("step")


def menu_asks(cfg):
    """What the scanner's stand-in would offer the copy as dev-menu's question now."""
    return next(asked["question"] for asked in fleet.questions(cfg) if asked["where"] == "local/dev-menu")


def drawn_in(cfg, screen):
    pane = fleet.capture(cfg, "dev-menu")
    return all(line.rstrip() in pane for line in screen.splitlines())


def test_a_forms_tab_and_its_review_are_drawn_in_claudes_layout():
    assert panes.form_tab(0, ()) == FORM_TAB_1
    second = panes.form_tab(1, ("Changed lanes only",))
    assert f"{LEFT}  {DONE} Lanes  {TODO} Records  {TICK} Submit  {RIGHT}" in second.split("\n")
    assert f"{BAR} Which records should the evaluation keep?" in second.split("\n")
    assert panes.labels(second) == {1: "Every record (Recommended)", 2: "Failures only", 3: "No records",
                                    4: "Type something.", 5: "Chat about this"} and panes.input_row(second) == 4
    review = panes.form_review(("Changed lanes only", "Every record (Recommended)"))
    assert review == FORM_REVIEW
    assert panes.labels(review) == {1: "Submit answers", 2: "Cancel"} and panes.input_row(review) is None
    # the gateway cuts each one's context as it cuts a real form's: what the agent said, without the tabs and the rule
    assert pane_context(FORM_TAB_1) == pane_context(FORM_REVIEW) == f"{SAID} Two questions before the evaluation runs."
    assert [panes.asked("form", step) for step in (None, 1, 2, 3, 9)] == [
        "Which lanes should the evaluation cover?", "Which lanes should the evaluation cover?",
        "Which records should the evaluation keep?", "Ready to submit your answers?",
        "Which lanes should the evaluation cover?"]
    assert panes.asked(None, 2) == panes.MENU_QUESTION and "step" in talkback.LIVE_KEYS


def test_the_forms_call_is_one_call_of_two_questions_which_the_gateways_join_places():
    menu = fleet._fixture("dev-menu")
    name, ask = fleet._call(menu, "form")
    assert name == "AskUserQuestion" and ask == fleet._FORM_ASK == {"questions": [
        {"question": "Which lanes should the evaluation cover?", "header": "Lanes", "multiSelect": False, "options": [
            {"label": "All lanes (Recommended)", "description": "Every lane of the fixture store."},
            {"label": "Changed lanes only", "description": "The lanes changed since the last run."}]},
        {"question": "Which records should the evaluation keep?", "header": "Records", "multiSelect": False,
         "options": [{"label": "Every record (Recommended)", "description": "One record for each lane."},
                     {"label": "Failures only", "description": "The failed lanes' records."},
                     {"label": "No records", "description": "The summary line alone."}]}]}
    assert fleet._call(menu) == ("AskUserQuestion", menu.ask) and fleet.FORMS["menu"]["form"] == "form"
    assert fleet.FORMS["permission"] == {"esc": "permission-esc"}
    pending = {"pending_questions": [{"tool_use_id": "toolu_form", "questions": ask["questions"]}]}
    tab = join_claude({"question": "Which records should the evaluation keep?", "options": {
        str(n): label for n, label in panes.labels(panes.form_tab(1, ("x",))).items()}}, pending)
    assert (tab.ok, tab.question_index, tab.steps, tab.labels, tab.recommended) == (
        True, 1, 3, ("Every record", "Failures only", "No records"), 0)
    review = join_claude({"question": "Ready to submit your answers?", "options": {"1": "Submit answers", "2": "Cancel"}},
                         pending, review=True)
    assert (review.ok, review.question_index, review.steps, review.tool_use_id) == (True, 2, 3, "toolu_form")


def test_dev_fleet_menu_form_opens_a_form_whose_pane_walks_its_tabs_to_the_review_and_submits(fleet_up, capsys):
    cfg = fleet_up
    argv = ["--env", "dev", "--state-dir", str(cfg.state_dir), *MENU_ARGV]
    answer_menu(cfg)
    kept = transcript_records(cfg, "dev-permission")
    capsys.readouterr()
    assert main([*argv, "dev-permission", "--form"]) == 1
    assert "dev-permission has no form form" in capsys.readouterr().err
    assert main([*argv, "dev-menu", "--form", "--esc"]) == 1
    assert "dev-fleet menu takes one form at most" in capsys.readouterr().err
    assert pending_tool_use_ids(cfg, "dev-menu") == [] and transcript_records(cfg, "dev-permission") == kept
    assert main([*argv, "dev-menu", "--form"]) == 0 and capsys.readouterr().out == "dev-menu: a fresh menu is open\n"
    (asked,) = pending_tool_use_ids(cfg, "dev-menu")
    said, call = transcript_records(cfg, "dev-menu")[-1]["message"]["content"]
    assert said == {"type": "text", "text": panes.FORM_PREAMBLE}
    assert (call["id"], call["name"], call["input"]) == (asked, "AskUserQuestion", fleet._FORM_ASK)
    assert drawn_in(cfg, FORM_TAB_1)
    assert (talkback.read_live(cfg.state_dir, MENU_ID)["form"], form_step(cfg)) == ("form", 1)
    assert menu_asks(cfg) == "Which lanes should the evaluation cover?"
    keys(cfg, "dev-menu", "Down", "Enter")                  # the first tab's second option
    until_sync(lambda: form_step(cfg) == 2 and "Which records" in fleet.capture(cfg, "dev-menu"))
    assert f"{DONE} Lanes  {TODO} Records" in fleet.capture(cfg, "dev-menu")
    assert menu_asks(cfg) == "Which records should the evaluation keep?"
    assert pending_tool_use_ids(cfg, "dev-menu") == [asked]  # a tab answers nothing of the call
    keys(cfg, "dev-menu", "Enter")                          # the second tab's first
    until_sync(lambda: form_step(cfg) == 3 and "Review your answers" in fleet.capture(cfg, "dev-menu"))
    assert drawn_in(cfg, FORM_REVIEW) and "Enter to select" not in fleet.capture(cfg, "dev-menu")
    assert menu_asks(cfg) == "Ready to submit your answers?"
    assert shown(cfg, "dev-menu")["substate"] == "interactive-menu"
    keys(cfg, "dev-menu", "Enter")                          # Submit answers
    until_idle(cfg, "dev-menu")
    result, reply = transcript_records(cfg, "dev-menu")[-2:]
    assert result["message"]["content"] == [{"type": "tool_result", "tool_use_id": asked, "content": FORM_ANSWERED}]
    assert reply["message"]["content"] == [{"type": "text", "text": FORM_REPLY}]
    assert pending_tool_use_ids(cfg, "dev-menu") == [] and last_response(cfg, "dev-menu") == FORM_REPLY
    until_sync(lambda: f"{SAID} {FORM_REPLY}" in fleet.capture(cfg, "dev-menu"))


def test_a_forms_tab_takes_a_draft_its_review_can_be_cancelled_and_a_pane_started_again_begins_at_its_first_tab(
        fleet_up):
    cfg = fleet_up
    answer_menu(cfg)
    fleet.rearm_menu(cfg, "dev-menu", form="form")
    (asked,) = pending_tool_use_ids(cfg, "dev-menu")
    keys(cfg, "dev-menu", "Enter")
    until_sync(lambda: form_step(cfg) == 2)
    kill_session(cfg, "dev-menu")
    fleet.up(cfg)                                           # the pane gone and started again, its call still open
    assert form_step(cfg) == 1 and drawn_in(cfg, FORM_TAB_1)
    keys(cfg, "dev-menu", "Enter")
    until_sync(lambda: form_step(cfg) == 2)
    keys(cfg, "dev-menu", "Down", "Down", "Down", "Enter")  # Type something. with no draft is not taken
    keys(cfg, "dev-menu", "-l", "Only the first ten")
    until_sync(lambda: f"{panes.MARKER} 4. Only the first ten" in fleet.capture(cfg, "dev-menu"))
    assert form_step(cfg) == 2
    keys(cfg, "dev-menu", "Enter")
    until_sync(lambda: form_step(cfg) == 3)
    until_sync(lambda: f"{RIGHT} Only the first ten" in fleet.capture(cfg, "dev-menu"))
    keys(cfg, "dev-menu", "Down", "Enter")                  # Cancel
    until_idle(cfg, "dev-menu")
    assert transcript_records(cfg, "dev-menu")[-2]["message"]["content"] == [
        {"type": "tool_result", "tool_use_id": asked, "is_error": True, "content": REJECTED + panes.REJECTED_STOP}]
    assert pending_tool_use_ids(cfg, "dev-menu") == []


def copy_parse(cfg, text, question):
    """What the approved copy's own `discord_qna.parse` makes of `text` under `question`: its question, its options,
    keyed as JSON keys them, its selection and whether it is a confirmation; None where it reads no dialog. Run as
    the launcher runs the copy (`-I -B`, its directory first), so that no bytecode is left."""
    with closing(open_store(cfg.store_path)) as db:
        copy = current(db, cfg)
    script = ("import json, sys; sys.dont_write_bytecode = True; sys.path.insert(0, sys.argv[1]); import discord_qna; "
              "given = json.load(sys.stdin); read = discord_qna.parse(given['text'], given['question']); "
              "print(json.dumps(read and {'question': read['question'], 'options': read['options'], "
              "'selected': read['selected'], 'confirmation': bool(read.get('confirmation'))}))")
    out = subprocess.run([str(cfg.conductor_python), "-I", "-B", "-c", script, str(copy.dir / "director")],
                         input=json.dumps({"text": text, "question": question}), capture_output=True, text=True,
                         timeout=30, check=True)
    return json.loads(out.stdout)


@pytest.mark.hera
def test_the_conductors_own_copy_reads_the_forms_tab_and_its_review_as_drawn(tmp_path):
    cfg = conductor_head_config(tmp_path)                   # no fleet: the copy reads the screens as text
    assert copy_parse(cfg, FORM_TAB_1, "Which lanes should the evaluation cover?") == {
        "question": "Which lanes should the evaluation cover?", "selected": 1, "confirmation": False,
        "options": {"1": "All lanes (Recommended)", "2": "Changed lanes only", "3": "Type something.",
                    "4": "Chat about this"}}
    assert copy_parse(cfg, FORM_REVIEW, "") == {
        "question": "Ready to submit your answers?", "selected": 1, "confirmation": True,
        "options": {"1": "Submit answers", "2": "Cancel"}}
    moved = FORM_REVIEW.replace(f"{panes.MARKER} 1.", "  1.").replace("  2. Cancel", f"{panes.MARKER} 2. Cancel")
    assert copy_parse(cfg, moved, "")["selected"] == 2
    assert copy_parse(cfg, FORM_REVIEW.replace(f"{DONE} Records", f"{TODO} Records"), "") is None   # as the director's
```

`tests/test_e2e_dialog.py`: `dialog` gains the keyword `menu: str | None = None`: with it, dev-menu's menu is answered at its pane first, its first option, and opened again in that form (`fleet.rearm_menu(cfg, "dev-menu", form=menu)`), before the one scan, as `again` does for the menu's own form. Its docstring says so. The module gains:

```python
FORM_ANSWERED = ('User has answered your questions: "Which lanes should the evaluation cover?"="Changed lanes only", '
                 '"Which records should the evaluation keep?"="Every record (Recommended)". You can now continue with '
                 "the user's answers in mind.")


def test_a_two_question_form_is_answered_step_by_step_through_the_approved_copy(tmp_path):
    with dialog(tmp_path, menu="form") as d:
        device = begin(d)
        item_id = f"qna:{d.rows['dev-menu']}"

        def at(step):
            item = get_item(d.ctx.db, item_id)
            return item is not None and item["state"] == "open" and (item["form"] or {}).get("step") == step

        async def go():
            seen = []
            async with client_for(build_app(d.ctx)) as c:
                for step, choice in ((1, "2"), (2, "1"), (3, "1")):
                    await ticked(d.ctx, lambda: at(step))
                    item = get_item(d.ctx.db, item_id)
                    if step == 2:                           # the first step's digest answers nothing of the second
                        late = answer_body(d.ctx, seen[0], choice, new_id())
                        refused = await post(c, d, device, f"/v1/items/{item_id}/answer", late, 409)
                        assert refused["error"]["code"] == "item_changed"
                    seen.append(item)
                    answer_id = new_id()
                    await post(c, d, device, f"/v1/items/{item_id}/answer",
                               answer_body(d.ctx, item, choice, answer_id))
                    receipt = await settled(d.ctx, device, answer_id)
                    assert receipt["state"] == "recorded", receipt
                    if step < 3:                            # the loop's next pass registers the tab the pane shows now
                        await asyncio.to_thread(fleet.scan, d.cfg)
            return seen

        first, second, review = run(go())
        assert [(i["ask"], [o["label"] for o in i["options"]], i["form"], i["kind"]) for i in (first, second, review)] == [
            ("Which lanes should the evaluation cover?", ["All lanes", "Changed lanes only"],
             {"step": 1, "steps": 3, "review": False}, "poll"),
            ("Which records should the evaluation keep?", ["Every record", "Failures only", "No records"],
             {"step": 2, "steps": 3, "review": False}, "poll"),
            ("Ready to submit your answers?", ["Submit answers", "Cancel"],
             {"step": 3, "steps": 3, "review": True}, "yesno")]
        assert [o["recommended"] for o in first["options"]] == [True, False]
        assert [i["native"]["question_index"] for i in (first, second, review)] == [0, 1, 2]
        rows = [i["native"]["router_id"] for i in (first, second, review)]
        assert rows[0] == d.rows["dev-menu"] and len(set(rows)) == 3      # a row for each step, one item for them all
        assert len({i["native"]["tool_use_id"] for i in (first, second, review)}) == 1
        assert len({i["display_digest"] for i in (first, second, review)}) == 3
        assert [read_row(data_dir(d.cfg) / "discord-qna.sqlite3", row).status for row in rows] == ["recorded"] * 3
        until_sync(lambda: talkback.read_live(d.cfg.state_dir, MENU_ID).get("substate") == IDLE)
        assert tool_results(d.cfg, "dev-menu")[-1] == FORM_ANSWERED       # typed tab by tab, and submitted, by R1
        done = get_item(d.ctx.db, item_id)
        assert (done["state"], done["answer"]["receipt"]["state"]) == ("answered", "recorded")
        until_sync(lambda: "Using Changed lanes only and Every record (Recommended) for the evaluation."
                   in fleet.capture(d.cfg, "dev-menu"))
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_devfleet.py -q -k "forms_tab or forms_call or menu_form"`
Expected: FAIL: `panes` has no `form_tab`. The two that need tmux are skipped where it is absent.

- [ ] **Step 3: Implement** the names of Interfaces. `form` is built of `choose`, `_answer` and `composer`, as `menu` is, and writes `step` before it draws each step. `panes.py`'s module docstring gains the program's bullet, and `fleet.py`'s the form among what `rearm_menu` opens and what `questions` asks. The usage line of `panes.py` names its programs from `PROGRAMS`, as it does.

- [ ] **Step 4: Amend the contracts and the README**

- C4.6, "The development fleet and the dashboard", gains the bullet **`agent-inbox --env dev dev-fleet menu <title>`** (CC-93): it opens a fresh menu or dialog on a fixture session that has answered its own, a new call in its transcript and its pane started again, in the session's own form or one of its forms: dev-permission's `--esc`; dev-menu's `--form`, one AskUserQuestion call of two questions drawn as Claude's multi-question dialog, a tab for each and then the review. Each tab, and the review, is a router row that the stand-in's next pass registers, so that the gateway serves one item at the step of its newest row (C1.2's Form); the pane keeps its step in the session's live state, by which the pass names the question; an answer to a step is keyed into the pane by R1 as any menu's is, and the review's Submit writes the call's one result.
- C13 gains `- **CC-93.**`: the fleet's forms of dev-menu's menu, `--form` and `--seven` (Task 27 adds the second to this line).
- `gateway/README.md`, "The development gateway":
  - step 5 gains the line: `dev-menu`, a form, after `dev-fleet menu dev-menu --form` (step 7): its card reads `1 of 3`, `Which lanes should the evaluation cover?`; tap `Changed lanes only`, and after the loop's next scan, within its minute, or one `dev-fleet scan`, the card is back at `2 of 3` with the second question; then the review, `Submit answers` and `Cancel`. The pane shows each tab ticked as it is answered, and after Submit `Using <the first answer> and <the second> for the evaluation.` The words `1 of 3` are the app's; the README gives the app's own line if it differs.
  - step 7 gains, after the sentence on `--esc`: with `--form`, `dev-menu` opens a two-question form in place of its menu; a pane started again while its form is open begins at the first tab.
  - "Five things stand for John to decide or confirm", its first, gains one sentence: the form's line of tabs and its footer stand in likewise; its review is the director's own fixture's shape.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_devfleet.py tests/test_talkback.py tests/test_cards.py -q -m 'not hera' && .venv/bin/python -m pytest -W error tests/test_devfleet.py tests/test_e2e_dialog.py --collect-only -q -k "forms_tab_and_its_review_as_drawn or two_question_form" && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS, and the collection names the two `hera` tests.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/devfleet/panes.py gateway/agent_inbox/devfleet/talkback.py gateway/agent_inbox/devfleet/fleet.py gateway/agent_inbox/cli.py gateway/tests/test_devfleet.py gateway/tests/test_e2e_dialog.py gateway/README.md docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: the fixture fleet's two-question form, walked tab by tab to its review" -m "$TRAILERS" -- <the same paths>
```

### Task 27: A menu of seven options on `dev-menu` (`dev-fleet menu dev-menu --seven`)

**Files:**
- Modify: `agent_inbox/devfleet/panes.py` (the seven's constants, `MENU_SEVEN`, `menu`, `asked`, `PREAMBLES`, `PROGRAMS`), `agent_inbox/devfleet/fleet.py` (`FORMS`, new `_SEVEN_ASK`, `_call`), `agent_inbox/cli.py` (`dev-fleet menu`), `gateway/README.md`, the contracts (C4.6)
- Test: `tests/test_devfleet.py`, `tests/test_e2e_dialog.py`

**Interfaces:**
- Consumes: Task 26's `FORMS["menu"]`, `_call(fixture, form)`, `asked`, `PREAMBLES`, `copy_parse`, `dialog(..., menu=)` and its tests' names.
- Produces, in `panes.py`:
  - `SEVEN_PREAMBLE = "Seven lanes are ready, and one runs first."`, `SEVEN_QUESTION = "Which lane should the evaluation run first?"`, and `SEVEN`, the options in their order, each `(label, description)`: `("Ingest (Recommended)", "Read the fixture store.")`, `("Parse", "Split the records.")`, `("Index", "Build the lane index.")`, `("Rank", "Order the lanes.")`, `("Render", "Draw the report.")`, `("Export", "Write the report out.")`, `("Archive", "Keep the run's files.")`.
  - `MENU_SEVEN`, the screen, the first test's `SEVEN_DRAWN`: `MENU`'s layout with its own first line, one tab `Lane`, the question on one line, seven rows each with its description, `Type something.` as row 8 and `Chat about this` as row 9.
  - `menu(state: Path, title: str, screen: str = MENU, question: str = MENU_QUESTION) -> None`: the menu of `screen`, whose text row is `input_row(screen)` and whose chat row is its last. For `MENU` nothing changes: its rows 3 and 4, its result and its two replies. Its result names `question`, and Claude's reply to a chosen row is `Using <label> for the evaluation.` for any screen.
  - `PROGRAMS["menu-seven"]`, `asked("seven", <any step>) == SEVEN_QUESTION`, `PREAMBLES["seven"] = SEVEN_PREAMBLE`.
- Produces, in `fleet.py`: `FORMS["menu"]["seven"] = "menu-seven"`; `_SEVEN_ASK`, one question of header `Lane` with the seven options; `_call(fixture, "seven")`.
- Produces, in `cli.py`: `dev-fleet menu <title> [--esc | --form | --seven]`; the refusal of two flags names all three.

- [ ] **Step 1: Write the failing tests**

`tests/test_devfleet.py` gains, after Task 26's:

```python
SEVEN_LABELS = ["Ingest (Recommended)", "Parse", "Index", "Rank", "Render", "Export", "Archive"]
SEVEN_DRAWN = (f"{SAID} Seven lanes are ready, and one runs first.\n {TODO} Lane\n"
               f"{BAR} Which lane should the evaluation run first?\n\n"
               f"{panes.MARKER} 1. Ingest (Recommended)\n     Read the fixture store.\n"
               "  2. Parse\n     Split the records.\n  3. Index\n     Build the lane index.\n"
               "  4. Rank\n     Order the lanes.\n  5. Render\n     Draw the report.\n"
               "  6. Export\n     Write the report out.\n  7. Archive\n     Keep the run's files.\n"
               f"  8. Type something.\n{SHORT_RULE}\n  9. Chat about this\n"
               f"Enter to select {MID} {UP}/{DOWN} to navigate {MID} Esc to cancel\n")
SEVEN_ANSWERED = ('User has answered your questions: "Which lane should the evaluation run first?"="Export". You can '
                  "now continue with the user's answers in mind.")


def test_the_seven_option_menu_is_claudes_layout_with_seven_rows_and_one_call_names_them_all():
    assert panes.MENU_SEVEN == SEVEN_DRAWN
    assert panes.labels(SEVEN_DRAWN) == {**dict(enumerate(SEVEN_LABELS, 1)), 8: "Type something.", 9: "Chat about this"}
    assert panes.input_row(SEVEN_DRAWN) == 8 and panes.input_row(MENU) == panes.MENU_DRAFT_ROW == 3
    assert panes.asked("seven", None) == panes.asked("seven", 2) == "Which lane should the evaluation run first?"
    name, ask = fleet._call(fleet._fixture("dev-menu"), "seven")
    (question,) = ask["questions"]
    assert name == "AskUserQuestion" and ask == fleet._SEVEN_ASK and fleet.FORMS["menu"] == {
        "form": "form", "seven": "menu-seven"}
    assert (question["question"], question["header"], question["multiSelect"]) == (
        "Which lane should the evaluation run first?", "Lane", False)
    assert [o["label"] for o in question["options"]] == SEVEN_LABELS
    assert question["options"][5] == {"label": "Export", "description": "Write the report out."}
    # Claude's own tool takes four options at most: the join does not count them, and serves all seven
    joined = join_claude({"question": question["question"],
                          "options": {str(n): label for n, label in panes.labels(SEVEN_DRAWN).items()}},
                         {"pending_questions": [{"tool_use_id": "toolu_seven", "questions": ask["questions"]}]})
    assert (joined.ok, joined.steps, joined.recommended) == (True, None, 0)
    assert joined.labels == ("Ingest", "Parse", "Index", "Rank", "Render", "Export", "Archive")
    assert pane_context(SEVEN_DRAWN) == f"{SAID} Seven lanes are ready, and one runs first."


def test_dev_fleet_menu_seven_opens_the_menu_and_its_sixth_row_answers_it(fleet_up, capsys):
    cfg = fleet_up
    argv = ["--env", "dev", "--state-dir", str(cfg.state_dir), *MENU_ARGV]
    answer_menu(cfg)
    capsys.readouterr()
    assert main([*argv, "dev-menu", "--seven", "--form"]) == 1
    assert "--esc, --form, --seven" in capsys.readouterr().err
    assert main([*argv, "dev-menu", "--seven"]) == 0
    (asked,) = pending_tool_use_ids(cfg, "dev-menu")
    said, call = transcript_records(cfg, "dev-menu")[-1]["message"]["content"]
    assert said == {"type": "text", "text": panes.SEVEN_PREAMBLE} and call["input"] == fleet._SEVEN_ASK
    assert drawn_in(cfg, SEVEN_DRAWN) and menu_asks(cfg) == "Which lane should the evaluation run first?"
    assert talkback.read_live(cfg.state_dir, MENU_ID)["form"] == "seven"
    keys(cfg, "dev-menu", "Down", "Down", "Down", "Down", "Down")
    until_sync(lambda: f"{panes.MARKER} 6. Export" in fleet.capture(cfg, "dev-menu"))
    keys(cfg, "dev-menu", "Enter")
    until_idle(cfg, "dev-menu")
    result, reply = transcript_records(cfg, "dev-menu")[-2:]
    assert result["message"]["content"] == [{"type": "tool_result", "tool_use_id": asked, "content": SEVEN_ANSWERED}]
    assert reply["message"]["content"] == [{"type": "text", "text": "Using Export for the evaluation."}]
    assert main([*argv, "dev-menu"]) == 0 and drawn_in(cfg, MENU)       # and without a flag, its own menu again
    assert talkback.read_live(cfg.state_dir, MENU_ID)["form"] is None


@pytest.mark.hera
def test_the_conductors_own_copy_reads_all_nine_rows_of_the_seven_option_menu(tmp_path):
    cfg = conductor_head_config(tmp_path)
    assert copy_parse(cfg, SEVEN_DRAWN, "Which lane should the evaluation run first?") == {
        "question": "Which lane should the evaluation run first?", "selected": 1, "confirmation": False,
        "options": {**{str(n): label for n, label in enumerate(SEVEN_LABELS, 1)}, "8": "Type something.",
                    "9": "Chat about this"}}
```

`tests/test_e2e_dialog.py` gains:

```python
def test_the_sixth_of_seven_options_is_answered_through_the_approved_copy(tmp_path):
    with dialog(tmp_path, menu="seven") as d:
        device = begin(d)
        item_id = f"qna:{d.rows['dev-menu']}"
        item = get_item(d.ctx.db, item_id)
        assert (item["ask"], item["kind"], item["form"]) == ("Which lane should the evaluation run first?", "poll", None)
        assert [(o["key"], o["label"], o["enabled"]) for o in item["options"]] == [
            ("1", "Ingest", True), ("2", "Parse", True), ("3", "Index", True), ("4", "Rank", True),
            ("5", "Render", True), ("6", "Export", True), ("7", "Archive", True)]
        assert [o["recommended"] for o in item["options"]] == [True] + [False] * 6
        assert item["options"][5]["description"] == "Write the report out." and item["risk"]["level"] == "routine"

        async def go():
            async with client_for(build_app(d.ctx)) as c:
                answer_id = new_id()
                await post(c, d, device, f"/v1/items/{item_id}/answer", answer_body(d.ctx, item, "6", answer_id))
                return await settled(d.ctx, device, answer_id)

        assert run(go())["state"] == "recorded"
        until_sync(lambda: talkback.read_live(d.cfg.state_dir, MENU_ID).get("substate") == IDLE)
        assert tool_results(d.cfg, "dev-menu")[-1] == (
            'User has answered your questions: "Which lane should the evaluation run first?"="Export". You can now '
            "continue with the user's answers in mind.")
        until_sync(lambda: "Using Export for the evaluation." in fleet.capture(d.cfg, "dev-menu"))
        assert read_row(data_dir(d.cfg) / "discord-qna.sqlite3", d.rows["dev-menu"]).status == "recorded"
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_devfleet.py -q -k "seven"`
Expected: FAIL: `panes` has no `MENU_SEVEN`.

- [ ] **Step 3: Implement** the names of Interfaces. `menu` takes its two rows from the screen; `MENU_DRAFT_ROW` and `MENU_CHAT_ROW` stay, as names of `MENU`'s own rows that its tests read.

- [ ] **Step 4: Amend the contracts and the README**

- C4.6's bullet of Task 26 gains: dev-menu's `--seven`, a menu of seven options and Claude's two rows after them, one AskUserQuestion call that names the seven. Claude's own tool takes four at most, and neither the router's parse nor the gateway's join counts them: the form stands in for the tools that ask more, so that an item of more than four options can be served and keyed. CC-93's line in C13 names `--seven`.
- `gateway/README.md`, "The development gateway":
  - step 5 gains the line: `dev-menu`, seven options, after `dev-fleet menu dev-menu --seven` (step 7): its card offers `Ingest`, starred, and six more, which the app shows under More options; tap `Export`, and the pane shows `Using Export for the evaluation.`
  - step 7's sentence on the forms gains `--seven`, with one sentence more: no Claude session draws seven options, its question tool taking four at most; the fixture stands in for a tool that asks more.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_devfleet.py tests/test_cards.py -q -m 'not hera' && .venv/bin/python -m pytest -W error tests/test_devfleet.py tests/test_e2e_dialog.py --collect-only -q -k "nine_rows or sixth_of_seven" && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS, and the collection names the two `hera` tests.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/devfleet/panes.py gateway/agent_inbox/devfleet/fleet.py gateway/agent_inbox/cli.py gateway/tests/test_devfleet.py gateway/tests/test_e2e_dialog.py gateway/README.md docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: the fixture fleet's menu of seven options" -m "$TRAILERS" -- <the same paths>
```

### Task 28: A change for the router review, in a repository of development's own (`dev-fleet review`)

**Files:**
- Create: `agent_inbox/devfleet/review.py`, `tests/test_devfleet_review.py`
- Modify: `agent_inbox/routercopy.py` (new `DEV_REPO`, `repo_of`; `router_status`, `_checked_copy`, `CopyGuard._count`; the module docstring), `agent_inbox/cli.py` (`approve-router`'s repository; new `dev-fleet review`), `gateway/README.md`, the contracts (C3.2, C4.6, C13)

**Interfaces:**
- Consumes: `gitrepo.git_text`, `GIT_TIMEOUT_S`; `routercopy.current`, `verify`, `router_status`, `approve`; `fleet._development`, `_approved`, `FleetError`; `config.replace_file`.
- Produces, in `routercopy.py`:
  - `DEV_REPO = Path("review") / "conductor.git"`, under the state directory: development's stand-in for the conductor's repository, a bare one.
  - `repo_of(cfg: Config) -> Path`: the repository whose commits the review lists and an approval takes its copy from. In production `cfg.conductor_dir`, always, and nothing of the state directory is looked at. In development `cfg.state_dir / DEV_REPO` while that is a directory, else `cfg.conductor_dir`.
  - Every git that `router_status`, `_checked_copy` (its `check_approval` and its `vendor`) and `CopyGuard._count` run is run in `repo_of(cfg)`, and so is `agent-inbox approve-router`'s (`cli.py`, where it passes `cfg.conductor_dir` today). `cfg.conductor_python`, the launcher and `launch.data_dir` do not change: the copy is run by the conductor's own interpreter, as today.
- Produces, in `agent_inbox/devfleet/review.py`:
  - `FILE = "director/notify_discord.py"`, `LINE = "# dev-fleet review {n}: a line the development fleet added, for the review to show."`, `SUBJECT = "dev-fleet: a change for the review to show ({n})"`, `REF = "refs/heads/review"`, `WHO = ("dev-fleet", "dev-fleet@agent-inbox.invalid")`.
  - `change(cfg: Config) -> dict`: one commit more in the stand-in, on what is approved, and what it made: `{"repo", "base", "parent", "head", "file", "line"}`: the stand-in's path as text, the approved commit, the new commit's parent, the new commit, `FILE`, and the line it added. In this order:
    1. A production configuration is refused (`fleet._development`), then a store with no approved copy, or one whose files do not match (`fleet._approved`): each a `FleetError`, and nothing is made.
    2. The stand-in is made where `<state>/review/conductor.git/HEAD` is not there: `<state>/review`, mode 0700, and `git init -q --bare --template= --initial-branch=review <the stand-in>`.
    3. Its `objects/info/alternates` is written, whole, each time: one line, the absolute path of the conductor's object directory, which `git -C <cfg.conductor_dir> rev-parse --git-path objects` names, resolved against `cfg.conductor_dir`. That is the one command run in the conductor's repository, and it writes nothing.
    4. The approved commit must be a commit that the stand-in can read (`cat-file -e <commit>^{commit}`); else a `FleetError` that says the approved commit is not in the conductor's repository.
    5. The parent is the stand-in's `REF` where it names a commit that the approved commit is an ancestor of, or is (`merge-base --is-ancestor`); else the approved commit. So a second change before an approval stands on the first, which makes the first a head that a later commit superseded (`review_stale`), and a change after an approval stands on what was approved.
    6. `n` is one more than the number in the parent's subject where that subject is `SUBJECT`'s form, else 1.
    7. The new file is the parent's `FILE`, with a line break added where it ends with none, then `LINE` and a line break; its mode is the parent's. The tree is the parent's with that one blob changed, and the commit has that tree, that one parent, `SUBJECT` as its whole message, and `WHO` as its author and its committer, at the time now. It is made by plumbing alone, `hash-object -w --stdin`, `read-tree` and `update-index --cacheinfo` on an index file of the stand-in's own (`<the stand-in>/review-index`, named by `GIT_INDEX_FILE`, removed before and after), `write-tree`, `commit-tree` and `update-ref REF`: no `git commit`, so no hook runs, nothing is signed and no working tree is needed.
  - Each of those commands is run with `--git-dir=<the stand-in>` and no working directory of the conductor's, with git's own environment variables left out as `gitrepo.run_git` leaves them out, `GIT_CONFIG_GLOBAL` the null device and `GIT_CONFIG_NOSYSTEM=1`, so that nothing of John's git configuration (his signing, his templates, his hooks path) plays a part, and for at most `GIT_TIMEOUT_S`. One that fails is a `FleetError` with git's last line.
- Produces, in `cli.py`: `dev-fleet review`, no argument: `review.change(cfg)` printed as one line of JSON, exit 0; what it refuses, on stderr, exit 1, as every `dev-fleet` command.
- The stand-in is not under `<state>/fleet/`, so `dev-fleet reset` leaves it: the gateway's store, which a reset leaves too, may hold a copy approved from it. Through the alternates it reads every commit of the conductor's own by its id, so `approve-router <commit>` goes on taking any of them; with no commit, `approve-router` takes the stand-in's head once there is one.

- [ ] **Step 1: Write the failing tests**

`tests/test_devfleet_review.py`:

```python
"""A change for the router review, in development's own repository (`dev-fleet review`; Task 28 of the web
notifications plan): the stand-in under the state directory, what the review reads of it, an approval of its head,
and that nothing of the conductor's own repository is written. The conductor here is a scratch repository under
`tmp_path` (`tests.test_routercopy.conductor`): no test reads hera's."""
import hashlib
import json
import re
import subprocess

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.cli import main
from agent_inbox.clock import FakeClock
from agent_inbox.config import load_config
from agent_inbox.context import Context
from agent_inbox.devfleet import fleet, review
from agent_inbox.limits import AddressLimiter, Switches
from agent_inbox.routercopy import CopyGuard, approve, current, repo_of, router_status
from agent_inbox.vocab import GatewayError
from tests.helpers import client_for, enrol, run, signed
from tests.test_routercopy import PIN, T0, conductor, git

LINE = "# dev-fleet review {n}: a line the development fleet added, for the review to show."
SUBJECT = "dev-fleet: a change for the review to show ({n})"
PHONE = "device:7c1e2b9a40d3"                               # an approval as a device makes one (`listed_only`)


def everything(repo):
    """Every file under `repo`, its `.git` among them, with the SHA-256 of its bytes."""
    return {str(path.relative_to(repo)): hashlib.sha256(path.read_bytes()).hexdigest()
            for path in sorted(repo.rglob("*")) if path.is_file()}


def configs(tmp_path):
    """A scratch conductor, its commits A and then B, and the development and the production configuration that name
    it, over one state directory."""
    repo, a, b = conductor(tmp_path)
    (tmp_path / "gateway.toml").write_text(f'lan = "127.0.0.1"\nwg = "127.0.0.2"\nconductor_dir = "{repo}"\n')
    return repo, b, load_config("dev", state_dir=tmp_path), load_config("prod", state_dir=tmp_path)


def approved(tmp_path, store):
    """`configs`, with B approved into the development store as the terminal approves a commit."""
    repo, b, cfg, _ = configs(tmp_path)
    approve(store, cfg, b, "terminal", T0, listed_only=False)
    return repo, b, cfg


def test_dev_fleet_review_makes_one_commit_in_a_stand_in_and_the_review_shows_it(tmp_path, store):
    repo, b, cfg = approved(tmp_path, store)
    assert repo_of(cfg) == repo and router_status(store, cfg)["commits"] == []
    before = everything(repo)
    made = review.change(cfg)
    stand_in = tmp_path / "review" / "conductor.git"
    assert made == {"repo": str(stand_in), "base": b, "parent": b, "head": made["head"],
                    "file": "director/notify_discord.py", "line": LINE.format(n=1)}
    assert re.fullmatch(r"[0-9a-f]{40}", made["head"]) and made["head"] != b and repo_of(cfg) == stand_in
    assert (stand_in / "objects" / "info" / "alternates").read_text() == f"{(repo / '.git' / 'objects').resolve()}\n"
    status = router_status(store, cfg)
    assert (status["approved"]["commit"], status["head"]) == (b, made["head"])
    assert [(c["commit"], c["subject"]) for c in status["commits"]] == [(made["head"], SUBJECT.format(n=1))]
    changed = [f for f in status["files"] if f["approved_sha256"] != f["head_sha256"]]
    assert [f["path"] for f in changed] == ["director/notify_discord.py"]
    assert changed[0]["diff"].endswith(f" # notify_discord.py at A\n+{LINE.format(n=1)}\n")
    assert not changed[0]["diff_altered"] and not changed[0]["diff_truncated"]
    assert all(f["diff"] == "" for f in status["files"] if f["path"] != "director/notify_discord.py")
    assert git(stand_in, "show", f"{made['head']}:director/notify_discord.py") == (
        f"# notify_discord.py at A\n{LINE.format(n=1)}")
    assert git(stand_in, "log", "-1", "--format=%an <%ae>|%G?|%P", made["head"]) == (
        f"dev-fleet <dev-fleet@agent-inbox.invalid>|N|{b}")
    assert not (stand_in / "review-index").exists()
    guard = CopyGuard(store, cfg, Switches(store, cfg))     # what raises the stream's notice of a changed router
    run(guard._count(current(store, cfg)))
    assert (guard.status()["commits_since"], guard.status()["files_changed"]) == (1, 1)
    # nothing of the conductor's own repository is written, and it does not know the commit
    assert everything(repo) == before and git(repo, "rev-parse", "HEAD") == b
    assert subprocess.run(["git", "-C", str(repo), "cat-file", "-e", made["head"]],
                          capture_output=True).returncode != 0


def test_the_head_is_approved_as_a_device_approves_it_and_the_review_then_reads_as_approved(tmp_path, store):
    repo, b, cfg = approved(tmp_path, store)
    first = review.change(cfg)
    second = review.change(cfg)                             # before any approval: on the first
    assert (second["parent"], second["base"], second["line"]) == (first["head"], b, LINE.format(n=2))
    assert [c["commit"] for c in router_status(store, cfg)["commits"]] == [second["head"], first["head"]]
    with pytest.raises(GatewayError) as stale:              # the first is a head that a later commit superseded
        approve(store, cfg, first["head"], PHONE, T0 + 1, listed_only=True)
    assert stale.value.code == "review_stale"
    assert approve(store, cfg, second["head"], PHONE, T0 + 2, listed_only=True)["commit"] == second["head"]
    status = router_status(store, cfg)
    assert (status["approved"]["commit"], status["approved"]["approved_by"], status["head"]) == (
        second["head"], PHONE, second["head"])
    assert status["commits"] == [] and status["drift"]["files"] is False
    assert all(f["approved_sha256"] == f["head_sha256"] and f["diff"] == "" for f in status["files"])
    assert (current(store, cfg).dir / "director" / "notify_discord.py").read_text() == (
        f"# notify_discord.py at A\n{LINE.format(n=1)}\n{LINE.format(n=2)}\n")
    third = review.change(cfg)                              # after it: on what is approved
    assert (third["parent"], third["base"], third["line"]) == (second["head"], second["head"], LINE.format(n=3))
    assert git(repo, "rev-parse", "HEAD") == b


def test_the_review_and_its_approval_over_http_as_the_page_makes_them(tmp_path, store):
    repo, b, cfg = approved(tmp_path, store)
    ctx = Context(cfg=cfg, db=store, clock=FakeClock(T0), tag_key=bytes(range(32)), pin=PIN,
                  switches=Switches(store, cfg), addresses=AddressLimiter())
    device = enrol(ctx)
    made = review.change(cfg)

    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "GET", "/v1/router", keyid=device + ".sig", scalar=1, created=int(T0))
            shown = await r.json()
            assert r.status == 200 and shown == router_status(store, cfg)
            assert (shown["head"], len(shown["commits"])) == (made["head"], 1)
            r = await signed(c, "POST", "/v1/router/approve", keyid=device + ".sig", scalar=1, created=int(T0),
                             body=json.dumps({"commit": shown["head"]}).encode())
            assert (r.status, (await r.json())["commit"]) == (200, made["head"])
            r = await signed(c, "GET", "/v1/router", keyid=device + ".sig", scalar=1, created=int(T0))
            after = await r.json()
            assert after["approved"]["commit"] == after["head"] == made["head"] and after["commits"] == []
            assert after["approved"]["approved_by"] == f"device:{device}"
    run(go())


def test_the_stand_in_is_developments_alone_and_is_made_only_over_an_approved_copy(tmp_path, store, capsys):
    repo, b, dev, prod = configs(tmp_path)
    with pytest.raises(fleet.FleetError, match="no router copy is approved"):
        review.change(dev)
    with pytest.raises(fleet.FleetError, match="--env dev"):
        review.change(prod)
    assert not (tmp_path / "review").exists()
    approve(store, dev, b, "terminal", T0, listed_only=False)
    capsys.readouterr()
    assert main(["--env", "dev", "--state-dir", str(tmp_path), "dev-fleet", "review"]) == 0
    printed = json.loads(capsys.readouterr().out)
    assert sorted(printed) == ["base", "file", "head", "line", "parent", "repo"] and printed["parent"] == b
    assert repo_of(dev) == tmp_path / "review" / "conductor.git"
    assert repo_of(prod) == repo                            # production reads the conductor's own, whatever stands there
    assert main(["--env", "prod", "--state-dir", str(tmp_path), "dev-fleet", "review"]) == 1
    assert "--env dev" in capsys.readouterr().err
```

The context of the third test is made as `tests/test_routercopy.py::app_ctx` makes its own, over the development configuration and with no guard; where that helper's lines have moved, the implementer follows them.

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_devfleet_review.py -q`
Expected: FAIL at the import: `agent_inbox.devfleet` has no `review`, and `routercopy` no `repo_of`.

- [ ] **Step 3: Implement** the names of Interfaces. `review.py`'s module docstring says the rule of its seven steps, and why each command names the stand-in; `routercopy.py`'s gains one paragraph on `repo_of`. `fleet.py`'s docstring gains one sentence that names `review.change` beside the fleet's other acts.

- [ ] **Step 4: Amend the contracts and the README**

- C3.2, `GET /v1/router`, gains one sentence: the repository is the conductor's; in development it is the stand-in under the state directory once `dev-fleet review` has made one (C4.6; CC-94), which holds the conductor's commits by reference and the fleet's own.
- C4.6, "The development fleet and the dashboard", gains the bullet **`agent-inbox --env dev dev-fleet review`** (CC-94): where it puts the stand-in; that it borrows the conductor's objects and writes nothing there; the commit it adds, its parent's rule, its one file and its line; what it prints; that the review, an approval and `approve-router` then read the stand-in, and the copy is still run by the conductor's own interpreter; that `dev-fleet reset` leaves it.
- C13 gains `- **CC-94.**`.
- `gateway/README.md`, "The development gateway", gains a step after step 8: **9. A change for the router review.** `gateway/bin/agent-inbox --env dev dev-fleet review` adds one commit to development's own stand-in for the conductor's repository, `~/.local/share/agent-inbox-dev/review/conductor.git`, on the commit that is approved: one line more at the end of `director/notify_discord.py`, which changes nothing that runs. It prints the commit as one line of JSON. The review then lists it, with that file's diff, and the stream carries `Router changed: 1 files, 1 commits` once the gateway has counted it, within its stores' round; Approve on the review's head is accepted, the copy is taken again, and the review reads as approved, with no commit and no diff. Run it twice before approving to see a head superseded: an approval of the first is refused, `The review changed: look again.` The stand-in borrows the conductor's objects and never writes there. It outlives `dev-fleet reset`, since the gateway's store may hold a copy approved from it; once it is there, `approve-router` with no commit means its head, and any commit of the conductor's own is still approved by its id. To be rid of it, approve a commit of the conductor's own by its id first, then remove `review/`.
  And the section's first paragraph gains one sentence where it says what the development gateway never touches: the conductor's repository is read for the copy's git objects and never written.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_devfleet_review.py tests/test_routercopy.py tests/test_devfleet.py tests/test_foundation.py -q -m 'not hera' && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS. `tests/test_routercopy.py` passes unchanged: none of its state directories holds a stand-in.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/devfleet/review.py gateway/agent_inbox/routercopy.py gateway/agent_inbox/cli.py gateway/tests/test_devfleet_review.py gateway/README.md docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: dev-fleet review, a change for the router review in development's own repository" -m "$TRAILERS" -- <the same paths>
```

## What stays open

- **Whether iOS delivers a web push under John's private authority, and whether the companion app opens an `https` link in Safari**, are the design's spikes S3 and S5, on John's phone. Nothing here depends on either: if S3 fails, web push is the Mac's alone, and the gateway is as built.
- **The page's side** is the client's plan: Settings, `push.ts`, the service worker's `push` and `notificationclick`, and the Playwright tests that stub `PushManager.subscribe` with `dev-fleet push --new`. This plan gives it C7.10's four calls, the payload's nine keys, `health.notifier.push`, `health.notifier.device` for the Settings line that names Home Assistant's device, and the fake.
- **A real push service is never met by a test.** What Apple's, Google's and Mozilla's services answer to this gateway's token and record is first seen in John's row of W6 on staging; the fake checks the token, the encryption and the headers as RFC 8030, 8291 and 8292 give them.
- **A push that was accepted and whose record the store did not take is posted again** (Task 19): its tag replaces the card it made. Home Assistant's sender holds such a body back instead; the difference is stated in C7.9.
- **An address the allow-list takes resolves by hera's own resolver.** Nothing here pins a push service's addresses or its certificate beyond the default verification: a poisoned resolver with a certificate for the name is outside what this plan defends.
- **Part D's `hera` tests are written and collected, and run only on the coordinator's word** (Part D's constraints). Until they run, that the director's own copy reads the form's tabs and the seven rows as the fixtures draw them rests on the reading of `discord_qna.parse` at b3b7ec6 that this plan was written from.
- **A form's tab line is a stand-in.** The director's fixtures hold a real review and no real tab of a multi-question dialog; Task 26's tabs follow what the gateway's `pane_context` and the review's own header read.
- **Task 28's plumbing was written from git's documentation and never run**: `read-tree`, `update-index --cacheinfo` and `write-tree` on an index file of a bare repository's own. Its first test is what holds it; an implementer who finds one of them refused there builds the two trees with `mktree` instead, and says so.
- **Every test body here was written from reading and never run** (Conventions), but for the values marked computed.

## Self-review (the planner's, made against the design once the plan was whole)

- **Coverage.** 5.6 row 13: Task 4. Row 14: Tasks 1 and 2. Row 16: Tasks 13 to 23. 10.1's table: row 1, Task 1; rows 2 to 5, Task 2; row 6, Task 3; row 7, Task 4. 10.2: the calls, Tasks 13 and 23; the store, Task 5; configuration, Tasks 7, 14 and 22; payload, Task 17; encryption, Task 8; VAPID, Task 9; headers and answers, Tasks 12 and 19; hosts, Task 10; outage, Task 19; levels, Task 12's urgency and the payload's `level`; withdrawal, Task 20; revocation, Task 14. 10.3: the principle and push alone, Task 22; what stays the policy's, Task 16 (nothing of it moves); each carrier's own, Tasks 17 to 20; items 1 to 3, Task 18; item 4, Task 20; item 5, Task 16's unchanged callers; item 6, Task 21; the outage rule, Task 21; the day's count, Tasks 17, 18 and 22; `notified`, Task 17; turning on, Task 22; the store to the column, Task 5. Section 11's fake: Tasks 11 and 12. 6.3's last row: Tasks 10, 12 and 25. The contracts: C7.1 (1), C7.2 (2), C7.5 (2, 5, 17), C7.6 (7, 22), C7.7 (4, 22), C7.8 (18, 21, 22), C7.9 (19, 20, 21), C7.10 (7 to 14, 17, 19, 20, 22, 23), C1.1 and C1.2 (17), C3.1 (13, 23), C3.6 (14), C4.6 (2, 4, 11), C10.1 (19, 22), C11 (6), C12 (2, 8), C13 (each task its own line).
- **Names.** `item_url`, `stream_url`, `link_re_for`, `NATIVE_LINK_RE`, `load_vapid_key`, `vapid_key_of`, `new_vapid_key_text`, `b64u`, `unb64u`, `check_keys`, `encrypt`, `Vapid.authorization`, `Endpoint`, `parse_endpoint`, `check_host`, `usable`, `Answer`, `headers_for`, `send`, `fakepush.take`, `new_subscription`, `answer_with`, `poster`, `push.subscribe`, `unsubscribe`, `state_json`, `holders`, `adopt_key`, `next_decision`, `PushSender` and its `enqueue`, `queued`, `payload`, `pump`, `join`, `carded`, `queue_owed`, `out`, `check_down`, `health`, `withdraw`, `turned_on`, `at_start`, `Dispatcher` and its `card`, `again`, `join`, `all_out`, `unsent`, `Notifier.ha`, `ha_on`, `push_on`, `on_device`, `Context.vapid`, `a_vapid`, `push_ctx` and `pushes` are spelt one way in every task that names them.
- **Review Focus.** Each of the five has its tests in the task that owns the code, named in the header.
- **Added after the plan was accepted.** `health.notifier.device` (the coordinator's ruling): Task 19, with its test of the named case and the three null cases, C10.1's row, the six literals, and Task 22's two lines for push alone.
- **Part D, added after the plan was accepted** (the coordinator's ruling): Task 26, the form; Task 27, the seven options; Task 28, the review's change. Each has its command, its pane or repository, its tests without hera and, for the two panes, with it, its C4.6 bullet and its README lines. Names: `form_tabs`, `form_tab`, `form_review`, `asked`, `PREAMBLES`, `MENU_SEVEN`, `_FORM_ASK`, `_SEVEN_ASK`, `_call(fixture, form)`, `repo_of`, `DEV_REPO`, `review.change`, and the tests' `copy_parse`, `drawn_in`, `menu_asks`, `form_step`, each spelled one way.
- **Step scan.** No step says "handle" or "as appropriate"; where the design left a choice the step states the one taken and Decisions lists it. Two algorithms are given as code because no signature determines them: RFC 8291's derivation (Task 8) and the replay's script (Task 15).
- **Proportion.** The plan is long because 10.3 is: the tests are most of its length, and the bodies of functions are nowhere in it. Each code step gives a signature, its rule and its exact values.

