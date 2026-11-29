# Agent Inbox Web Client, Phase W7 (the parity pass: the port ledger closed and held by a test, the native runbooks' rows in Playwright, the production requests and the packaging brief, the acceptance run) Implementation Plan

> **Superseded on 2026-11-23** by `docs/superpowers/plans/2026-11-23-web-parity.md`, written after W2 to W5 were built. This file is kept as that plan's source for its conventions and for the runbook rows' test bodies; it is not executed.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Phase W7 of the web app: every Swift Core test is accounted for by name in a ledger that a test holds; every row of the native runbooks that still applies is a Playwright test in the four projects, named in one table that a test holds; the two requests for the production name and the packaging brief for the web mode are written; and one scripted run of every suite is recorded green in `web/README.md`, beside John's own rows of the design's section 15, act 8.

**Architecture:** W7 builds no feature. It adds three kinds of thing. Evidence that is checked by machine: `web/test/ledger/` (the Swift tests' names as they stand, and the exceptions to a match by name) under `test/ledger.test.ts`, and `web/test/PARITY.md` (one line for each runbook row) under `test/parity.test.ts`. End-to-end tests for the runbook rows that no plan before it holds: the fleet's form and its menu of seven, the rows of the device lists that a headless browser can show, the notifier's run against the fleet's fake Home Assistant, a gateway restarted, a review approved for real, and what the gateway's log holds after a run. And documents: two request files, the packaging brief, John's rows and the run's record. The end-to-end tests stand on the harness of the earlier plans and add to it one thing those plans did without: a gateway that a test stops, changes and starts again.

**Tech Stack:** As the foundation pins it, with nothing added: TypeScript 5.9.3 (strict), Vitest 4.1.12, `@playwright/test` 1.64.1 with nixpkgs' browsers, Node 22; the gateway's own Python 3.14 and pytest for its suites; POSIX `sh` for the one script. No new dependency.

**Spec:** `docs/superpowers/specs/2026-11-16-agent-inbox-web-app-design.md` ("the design"; its sections are cited bare, as 12.3, its requirements as P1 to P10, D1 to D17, E1 to E28; for this plan above all section 4, 5.5, 5.6 rows 13 to 15, 7.2's port ledger, section 8, 10.1, section 11, 12.3, section 13's W7 row, section 14, section 15 and Appendix A); its addendum `docs/superpowers/specs/2026-11-17-agent-inbox-web-look-and-feel.md` ("the addendum", cited with an A: A10.2, A12.2); `docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` ("the contracts", `Cn`); the native runbooks, `app/README.md` ("Runbook", "The manual list", "What fixture mode cannot run", "The key map", "Further checks on the devices", "The Mac's first supervised launch") and `gateway/README.md` ("Phase 2B's dashboard run", "Phase 2C's notifier run", "Phase 2D's run", "The handover's run"); and the native tests `app/AgentInboxCore/Tests/AgentInboxCoreTests` ("Swift") and `app/AgentInboxUITests`. The design is the authority.

**Follows:** the six client plans in `docs/superpowers/plans/` (`2026-11-16-web-client-foundation.md`, "F", its tasks F1 to F26; `2026-11-17-web-client-look.md`, "L"; `-stream-and-items.md`, "W2"; `-chat.md`, "W3"; `-fleet.md`, "W4"; `-history-health-app.md`, "W5") and the gateway's two (`2026-11-16-web-gateway-foundation.md`, "GF"; `2026-11-17-web-gateway-notifications.md`, "GN", whose Part D is the fleet's form, its menu of seven and `dev-fleet review`). Every task of all eight is built, and the gateway's branch is merged into this one, before Task 1 starts.

## Global Constraints

- **Where.** All work is in the worktree `/Users/johnw/Products/agent-inbox-web`, branch `work/web-app`. Every command starts with `cd /Users/johnw/Products/agent-inbox-web/web` unless it says otherwise. A path in a Files block is relative to that worktree's `web/`, unless it begins `docs/`, `gateway/`, `app/` or `homeassistant/`, which are from the worktree's root. A commit block names its paths from the worktree's root. If the coordinator names another path, that path stands for this one throughout.
- **W7 builds no feature and changes nothing under `app/`.** `app/` is read, and only by Task 1's script and by the implementers of Tasks 2 to 4. A product file under `web/src` or `gateway/agent_inbox` changes in one case alone: a test of this plan fails for the product's sake. The gap is then mended in the file that owns it, with that module's own unit test extended first, and named in the task's result with the earlier plan's task that owned it.
- **The dependency list is fixed** (P7, D5, E13). Run-time: `preact` and `@preact/signals`. Development: `typescript`, `vite`, `@preact/preset-vite`, `vitest`, `@playwright/test`, `fake-indexeddb`, `@types/node`, each pinned exactly. No task runs `npm install`, `npm ci`, `npm update` or `npx`, and none uses the network. `scripts/ledger.mjs` and `scripts/acceptance-summary.mjs` are tools: JavaScript with JSDoc types and Node's own modules, as `scripts/stamp.mjs` is.
- **The earlier plans' rules stand for every file this plan writes**: TypeScript strict with no `any`; no HTML from strings, no dynamic `import()`, no `style` attribute or prop (P1, E28); nothing under `src/core` names the DOM; nothing agent-written in a URL, a title, `history.state` or a store beyond 7.3 (P9); every line John reads is a member of `src/core/lines.ts`, and this plan adds none.
- **Staging is never a test's target** (section 11). Playwright reaches only `http://127.0.0.1:<port>` of the gateway its own setup started, the fleet's fake push service and, in Task 8, the fleet's fake Home Assistant, all on loopback. John's rows are his own acts on `https://inbox-dev.vulcan.lan`: no task runs one, opens that name or pairs with it.
- **Nothing live.** No `launchctl`; nothing under `~/.local/share/agent-inbox`, `~/.local/share/agent-inbox-dev` or `~/.local/state/agent-inbox`; no keychain; no real session; no default tmux server (`TMUX` is unset for every child); no Simulator; no device; nothing of John's Home Assistant; no real push service; nothing on screen. Playwright is headless only. Tasks 1 to 4 and 10 to 14 start no gateway, no fleet and no browser.
- **One end-to-end run at a time on hera.** `dev-fleet ha` binds port 7445 and `dev-fleet push` port 7446, whichever state directory they serve, so a run fails while a build session's own fake holds either. A task that runs `npm run e2e` first checks both ports free (`lsof -nP -iTCP:7445 -sTCP:LISTEN` and the same for 7446 print nothing) and stops with the port's number otherwise.
- **`nix build` and the `hera` tests need the coordinator's word.** `scripts/e2e.sh` may fetch nixpkgs' browsers (F22), and the gateway's tests marked `hera` read the conductor's git objects and start a tmux server of their own. An implementer runs either only where the coordinator has said so for that task, and says in the result whether it ran.
- **No address of any machine of John's and no secret in any file.** The loopback address `127.0.0.1` may be written where a fact needs it; every other address is a named placeholder in angle brackets. No webhook address, no key, no contact address, no device id of a real device.
- **ASCII only, and no invisible characters, in every file this plan writes**: bytes 0x20 to 0x7E and LF, no TAB, no CR. A character outside ASCII that an expected line needs is written as an escape in TypeScript (`"\u00B7"` for the middle dot, `"\u2713"` for the tick). The contracts' file is edited in its own characters (Task 14).
- **Test first.** A task that writes code or a test writes the failing test before the code, and sees it fail. A task that writes a document writes its check first and sees that fail. A policy or ledger test is proved by a planted violation that the step names and removes.
- **Commits** are signed and name their paths, from the worktree's root: the commit block of "Conventions", run whole, as one command, whose last line prints `2`. No push, rebase, reset, stash or amend. Nothing is pushed, landed, sent or activated: the requests are sent by the coordinator and switched by John.
- **Models and reports.** Every agent that builds or reviews this plan runs on the model the coordinator names. Implementers write no report file: their structured result is the report.

## Review Focus

What this pass can get wrong that would let John switch over on a false "green", most likely first. Each line names the test or check that pins it, in the task that owns it.

1. **A Swift test dropped without a word** (a Swift file gained a test after its ledger row was written; a row reads `done` over a note that never names the test; a whole file has no row): the ledger then says parity where there is none. Expected: every `@Test` of every file under `AgentInboxCoreTests`, as the files stand, is matched by a web test of its name in the row's own files or by an entry of the map with a target that exists or a reason. Tests `theSnapshotIsTheSwiftFilesAsTheyStand`, `everySwiftTestIsAccountedFor` and `aTestTakenOutOfTheMapIsFound` in Task 1; the ratchet gone in Task 4.
2. **A runbook row held by a test that no longer exists or never runs** (a fix wave renamed it; it is skipped in every project by its own `test.skip`; WebKit was missing and two projects ran nothing). Expected: every held-by entry of `test/PARITY.md` names a test that the named file holds, and the acceptance summary is not green while a row's every test was skipped in every project. Tests `everyHeldByNamesSomethingThatExists` in Task 11 and `aParityRowWhoseTestsAllSkippedIsNotGreen` in Task 15.
3. **A run recorded green that was not whole** (two projects only; a suite's failure lost in a pipe; the `hera` tests not run; a `zz` spec that ran before the specs it must follow). Expected: `green` is true only with all four projects present, each with tests passed and none failed, every step's exit status 0, and the last specs of `chromium-desktop` started last and in their order. Tests `aRunWithoutFourProjectsIsNotGreen`, `anyFailedStepIsNotGreen` and `theLastSpecsMustHaveRunLastAndInOrder` in Task 15.
4. **A production request that would break the phone's buttons or the page itself** (staging's `deny all` on `/v1/ha/` copied, so that every answer from a notification is 403; an `allow` with no `proxy_pass` in that location; hera's route passing the page's name as `Host`, which the gateway answers 404 on every path; an address written into the file). Expected: the checks of Task 12, which fail on each.
5. **A packaged bundle that the production gateway refuses at its first start** (`web_root` a tree of links, as a profile's `share/` directory is; a bundle built with scripts allowed or with the network; the commit not handed to the unit). Expected: the brief says each in so many words, and its checklist has a row for each. The check of Task 13.

---

## Conventions

- **Unit tests**: `cd /Users/johnw/Products/agent-inbox-web/web && npm test -- <path of the test file>`; the whole suite is `npm test`. Vitest runs in Node with explicit imports (`import { describe, expect, it } from "vitest"`).
- **Type checks and the build**: `npm run build` ends with `stamped <64 hex>`.
- **End-to-end tests**: `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- <spec file>`; one project by `-- --project=<name>`. The four projects are `webkit-phone`, `chromium-phone` (390 by 844, touch, the layout `one`), `webkit-desktop`, `chromium-desktop` (1,440 by 900, no touch, the layout `three`), in that order in `playwright.config.ts`, with `workers: 1`, so that a project's spec files run in the order of their names and `chromium-desktop` runs last. The commit named must be one whose router copy carries the handover (W3's row X9).
- **Spec files that sort last.** `zz-steward.spec.ts` (W2), `zzz-handover-rows.spec.ts`, `zzz-steward-detail.spec.ts`, `zzz-history-undo.spec.ts` (W3 to W5) run in `chromium-desktop` alone, after every other spec. This plan adds `zzzz-harness.spec.ts`, `zzzz-notifier.spec.ts`, `zzzz-restart.spec.ts`, `zzzz-review-approve.spec.ts` and, last of all, `zzzzz-gateway-log.spec.ts`: each begins `test.skip(test.info().project.name !== "chromium-desktop", "restarts the run's one gateway")` in a `beforeEach`, and each is `test.describe.configure({ mode: "serial" })`.
- **The gateway's suites**, from the worktree's root: `cd gateway && .venv/bin/python -m pytest -W error -q -m 'not hera'`; the fixture fleet's, `AGENT_INBOX_DIALOG_COMMIT=<id> .venv/bin/python -m pytest -W error -q -m hera`; the package's, `gateway/.venv/bin/python -I -m unittest discover -s homeassistant/tests -q` from the root.
- **The harness this plan consumes**, by the earlier plans' Produces blocks, with the exact names used below. `e2e/fixtures.ts`: `test`, `expect`, the worker's `profile: { context, deviceId }`, `page`, `fresh`, `guard` (`violations`, `foreign`, `errors`), `pairIn(context, name)`, the automatic `quiet`. `e2e/support/env.ts`: `readEnv(): { origin, port, stateDir, repoRoot, bundle, servePid, fleet, fleetDir, tmuxDir, loopPid, webRoot, push, pushPid }`. `e2e/support/gateway.ts`: `inbox(args, options?)`, `startPair`, `revoke(deviceId)`, `pauseGateway`, `resumeGateway`, `uniqueName(prefix)`. `e2e/support/fleet.ts`: `fleet(args)`, `scan()`, `openForm(title, options?)`, `declare(title, args)`, `paneText(title)`, `paneKeys(title, keys)`, `fleetFile(name)`, `bind`, `later`, `restartFleet`. `e2e/support/page.ts`: `setVisibility(page, state)`, `goOffline`, `goOnline`, `alter(page, urlGlob, change)`, `watch(context)` (`bodies(method, pathEnds)`, `responses(method, pathEnds)`), `row(page, title)`, `openItem(page, title)`, `setHold(page, seconds)`, `dump(page)`. `e2e/support/chat.ts`: `openChat(page, title)`, `openSessionChat(page, title)`, `say(text)`. `e2e/support/fleetPage.ts`: `setFleet(args)`, `restoreFleet()`, `openFleet(page)`, `sessionRow(page, title)`, `openSession(page, title)`, `lastFleet(page)`. `e2e/support/appPage.ts`: `secondProfile(fresh)`, `openHistory`, `openHealth`, `openSettings`, `syncNow(page)`. `e2e/support/look.ts`: `SCREENS` (each `{ name, open(page), quiet }`; by A12.2's rule 11 it holds the five roots, the item, a chat, the pane, a session's detail and the review), `fits(page)`. Where a test of this plan needs a test id that no Produces block gives, the step says which component to read it from, and the id is used as built.
- **The fixture fleet's words** that this plan's tests assert, as GN's Part D and `gateway/README.md` give them: the ordinary menu on `dev-menu` asks `Which policy should be used for this`, its option 1 `Strict` and 2 `Permissive`, and its pane answers `Using <label> for the evaluation.`; the form (`dev-fleet menu dev-menu --form`) asks `Which lanes should the evaluation cover?` (`All lanes (Recommended)`, `Changed lanes only`), then `Which records should the evaluation keep?` (`Every record (Recommended)`, `Failures only`, `No records`), then its review, `Ready to submit your answers?`, and its pane answers `Using <answer> and <answer> for the evaluation.`; the menu of seven (`--seven`) asks `Which lane should the evaluation run first?` with `Ingest (Recommended)`, `Parse`, `Index`, `Rank`, `Render`, `Export`, `Archive`; `dev-permission`'s dialog answers `The fixture tests pass.` to its option 1; `dev-fleet review` prints one line of JSON, `{"repo", "base", "parent", "head", "file", "line"}`, its `file` `director/notify_discord.py`.
- **The gateway's log** is `<stateDir>/gateway.log`, one JSON object a line, `{"at": <timestamp>, "event": <name>, ...}`.
- **A finding is reported, not worked around.** A runbook row whose result in the browser differs from what the runbook expects, a fixture that does not read as `gateway/README.md` says, or an engine that does not do what an earlier spike recorded: the implementer stops and reports it beside the row, and weakens no assertion.
- **The commit block**, every task's last step, with its own subject and paths in place of `<subject>` and `<paths>` (the paths twice):

```bash
cd /Users/johnw/Products/agent-inbox-web &&
TRAILERS='Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc' &&
git add <paths> &&
git commit -S -m "<subject>" -m "$TRAILERS" -- <paths> &&
git log -1 --format=%B | grep -c -e '^Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>$' -e '^Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc$'
```

## Why a Swift test may have no counterpart

A `none` entry of the ledger's map (Tasks 1 to 4) gives one of these reasons, in its own words and with the design's section, or says why none of them fits. A test that fits none of them and has no web test is owed, and is translated in the task that finds it.

| Family | The design |
|---|---|
| The `roster` key and its acts: Approve, Revoke, the breaker's Clear, the rekey, Face ID, Touch ID, the Watch, the guard | 5.1, 5.5, E3, E10: the terminal's |
| An approving device, and what it saw approved | 5.3, 5.5, J19 |
| The pin, the two listeners, failover, `not_home`, the Local Network | 5.5: one name, the browser's TLS |
| The Secure Enclave, the keychain, a software key type, file protection | 5.1, 5.5 |
| Builds, a profile's expiry, the refresh, the builds review | section 8, "Not carried over" |
| The device's own store of the history, of chat messages, of contexts; a refill after a resync | 7.3 |
| An older gateway's snapshot or answer | W4: every gateway this client meets serves C3.7 whole |
| Windows of its own, scenes, the menu bar, Catalyst, the Mac's idle rule as a Mac's | section 8's table of what the browser cannot do; 7.8 |
| Haptics, shake, dictation as a control | section 8 |
| The Swift stand-in for the gateway (`FakeGateway` and its scripts) | 7.2, "Not ported": the development gateway and `ScriptedFetch` take its place |
| Swift's own forms: access levels, a second encoding of a decoded value, a `Date`'s rounding | no rule of the product |

## Decisions this plan makes

Each is the planner's, for the coordinator to confirm or reverse; reversing one changes the task named and little else.

1. **The ledger is held by a test, from a snapshot** (Tasks 1 to 4). The Swift tests' names are written once into `test/ledger/swift-tests.json`, and `test/ledger.test.ts` holds `PORT-LEDGER.md` to it. Reason: 122 files and 1,761 tests cannot be audited by reading prose, and section 14 has `app/` leave main, so nothing that stays may read it. While `app/` is there the test also compares the snapshot with the files.
2. **"Accounted for" means one of two things**: a web test of the Swift test's exact name in one of the files that the row's `Web counterpart` cell names, or an entry of `test/ledger/map.json`, `as` (a web test under another name, which must exist) or `none` (a reason). The row's note stays as the earlier plans wrote it, for a reader; the test does not parse it.
3. **A row's state is `done` or `none`, by the foundation's definition alone.** A row that reads `part` though nothing of it is owed (the foundation gave the key-ring rows that state) becomes `done` once each of its tests is accounted for.
4. **The UI tests are entered by file, not by test** (Task 4). `app/AgentInboxUITests` holds 18 files and 191 tests of screens; the proof of the screens is the runbooks' rows (W-G5), so each file gets one row naming the specs that stand for it.
5. **A runbook row whose whole subject is the gateway, with nothing on the page, is no Playwright row.** It is entered in the table as held by the gateway's own test file, and the acceptance run runs those suites, the `hera` ones among them (Task 15).
6. **A test may restart the run's one gateway** (Task 5). W4 said the harness could pause a gateway and not replace one; the notifier's run needs `gateway.toml` changed, and phase 2B's row 7 a real restart. Every spec that restarts sorts after all others and runs in `chromium-desktop` alone, the last project, since a restart drops pending holds and the notifier's run leaves notices in the store.
7. **The notifier's run is one serial spec in one project** (Task 8), with `ha_iphone` naming a second browser paired for the purpose and closed, which stands for the phone's Safari (J22), while the worker's page stands for the Mac's. Row 12's day counts are staged by changing a sync on its way to the page, since the fleet has no command for the day's count; rows 8 and 15 are not run (the table says why).
8. **A fixture's refusal is staged without reaching hera** (`refuse`, Task 5), where a state is a refusal that no fixture gives: section 11's interception, with a status other than 200.
9. **The request files are `docs/requests/2026-11-17-production-route-hera.md` and `-production-vhost-vulcan.md`**, beside staging's, with four placeholders: `<P_gw>`, `<P_route>`, `<HA_addr>` and none for any other address. The production `/v1/ha/` location repeats the proxy lines, since nginx inherits no `proxy_pass`.
10. **The brief keeps commit 13bd448's line numbers in the sections it does not revise**, and says so with how to read them; what it revises cites a file and a heading. Re-anchoring some eighty line references is no part of the web mode.
11. **The acceptance run is every suite the web app's switch-over rests on**: the client's unit tests and build, the gateway's suite without and with the fixture fleet, the package's tests, and the whole end-to-end suite. Not in it: `tools/tests` (the refresh job and `inbox-declare`, which the web mode does not touch) and the screenshot matrix (reviewed by eye, L-18).
12. **John's rows have one table** (Task 10): act 8's rows gate W7; the rows of S2, S3, S5, W2 to W6 and the look layer that still have no result are gathered beside them under their own ids; six further rows carried from the native device list are listed as not gating.
13. **The words W5 held back for a ruling are entered in C11.7 as built** (Task 14), since the page draws them and the contracts list what the page draws.
14. **The handover's rows stay in `chromium-desktop` alone**, as W3 built them. Running them in WebKit as well needs a fleet and a store for each project, which no harness has.

## What stays open

Nothing here stops a task.

- **John's:** how nix-config fetches the private repository (the brief writes both forms as his choice); `push_contact`; the staging vhost, its certificate and its DNS record, which are still to be made and switched, so that act 8's rows wait on them; his word before the coordinator sends either production request; every row of Task 10's tables.
- **The coordinator's:** the word for `nix build` and for the `hera` tests in Tasks 5 to 9 and 15; whether one engine is enough for the handover's rows (decision 14); a ruling on W5's own words (Task 14 enters them as built, marked, and a different wording changes that one commit and `lines.ts`).
- **The owning sessions':** the ports `<P_gw>` and `<P_route>` (nix-config's), the address `<HA_addr>` (Vulcan's repository's), and how `web_root` follows the bundle's store path (the brief's new open question).
- **Not built, and said so in the table:** a fixture session that queues a message while it works (phase 2A's row 8 stays a sample's row); a way to ask the steward's question twice in one fleet (its accepted answer stays one project's); the idle purge end to end (a browser's clock moved ten minutes puts every signature outside hera's 60 s, W2's decision 4).

## File structure

```
web/
  scripts/ledger.mjs                     the Swift tests' names, the ledger's rows, the check (Task 1)
  scripts/acceptance.sh                  every suite, once (Task 15)
  scripts/acceptance-summary.mjs         one summary of a run, and whether it is green (Task 15)
  test/ledger/swift-tests.json           the names as the files stand (Task 1)
  test/ledger/map.json                   the exceptions (Tasks 1 to 4)
  test/ledger/owed.json                  the ratchet; removed by Task 4
  test/ledger.test.ts                    (Task 1)
  test/PORT-LEDGER.md (F)                every row done or none; the UI tests' table (Tasks 2 to 4)
  test/PARITY.md  test/parity.test.ts    (Task 11)
  test/acceptance.test.ts                (Task 15)
  e2e/support/restart.ts  notifier.ts  log.ts  parity.ts          (Task 5)
  e2e/support/fleet.ts (W2)  env.ts (F)  e2e/global-teardown.ts (F)   (Task 5)
  e2e/parity-harness.spec.ts  zzzz-harness.spec.ts                (Task 5)
  e2e/form.spec.ts                                                (Task 6)
  e2e/parity.spec.ts                                              (Task 7)
  e2e/zzzz-notifier.spec.ts                                       (Task 8)
  e2e/zzzz-restart.spec.ts  zzzz-review-approve.spec.ts  zzzzz-gateway-log.spec.ts   (Task 9)
  README.md (F)                                                   (Tasks 5, 10, 15)
docs/requests/2026-11-17-production-route-hera.md  2026-11-17-production-vhost-vulcan.md   (Task 12)
docs/packaging-nix.md                                             (Task 13)
docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md        (Task 14)
gateway/README.md                                                 one sentence (Task 12)
```

---

### Task 1: The ledger's check: the Swift tests' names as they stand, the map of exceptions, and a ratchet

**Files:**
- Create: `scripts/ledger.mjs`, `test/ledger/swift-tests.json`, `test/ledger/map.json`, `test/ledger/owed.json`
- Test: `test/ledger.test.ts`

**Interfaces:**
- Consumes: `test/PORT-LEDGER.md` as the earlier plans left it; `app/AgentInboxCore/Tests/AgentInboxCoreTests/*.swift` and `app/AgentInboxUITests/*.swift`, read and never written; `readText`, `exists`, `listFiles`, `webRoot`, `repoRoot` (`test/support/node.ts`).
- Produces, from `scripts/ledger.mjs` (also run as `node scripts/ledger.mjs snapshot` and `node scripts/ledger.mjs report [<Swift file> ...]`):
  - `swiftTests(text: string): string[]`: the name after each `@Test`, in the file's order: from each `@Test` to the next `func`, the identifier that follows it, whatever stands between (an argument list, a line break).
  - `uiTests(text: string): number`: how many `func test` the text holds.
  - `webTitles(text: string): string[]`: the first argument of each call of `it`, `test`, `it.each(...)`, `test.each(...)`, `it.skip`, `test.skip` and `test.fixme` where it is one string literal in double, single or back quotes with no `${`.
  - `parseLedger(text: string): { core: LedgerRow[]; ui: UiRow[] }`, with `LedgerRow = { file: string; tests: number; counterparts: string[]; state: string; note: string }` (the first table's rows: the backticked name of the first cell, the number of the second, every backticked path of the third, the fourth cell, and everything after the fourth `|` as the note) and `UiRow = { file: string; tests: number; specs: string[]; note: string }` (the table under the heading `## The UI tests`, absent until Task 4, then `ui` is its rows).
  - `Snapshot = { commit: string; core: Record<string, string[]>; ui: Record<string, number> }`; `takeSnapshot(repoRoot: string): Snapshot`, its `commit` the output of `git log -1 --format=%H -- app/AgentInboxCore/Tests app/AgentInboxUITests`, its keys sorted, a file with no test having `[]`.
  - `LedgerMap = Record<string, Record<string, { as: string[] } | { none: string }>>`: by Swift file, then by test name or `*` for every test of the file not named itself; an `as` target is `<path under web/>#<the web test's title>`.
  - `Finding = { rule: string; file: string; test: string | null; says: string }`; `check(input: { snapshot: Snapshot; rows: LedgerRow[]; map: LedgerMap; titlesOf(path: string): string[] | null }): Finding[]`, with these rules and no other: `no-row` (a file of `snapshot.core` with no row); `stale-row` (a row whose file the snapshot lacks); `count` (a row's number is not the snapshot's count); `state` (a state other than `done` and `none`); `counterpart-missing` (`titlesOf` gives `null` for a path the row names); `unaccounted` (a test with no title of its name in the row's files and no entry, its own or `*`); `map-target` (an `as` target whose file is missing or holds no such title); `map-reason` (a `none` under 20 characters); `map-stale` (an entry for a file or a test that the snapshot lacks); `state-none` (a row `none` some test of which is matched by name or has an `as`, or a row `done` whose every test is `none`).
  - `test/ledger/owed.json`: `Record<string, number>`, the number of findings each Swift file has when this task ends. The test holds each file to exactly its number, and to 0 where it has none, so that a later task that mends a file must lower or remove its entry.
  - `test/ledger/map.json`: `{}` after this task.

- [ ] **Step 1: Write the failing tests.** `test/ledger.test.ts`:

```ts
it("swiftTestsReadsEveryFormOfTheAttribute", () => {
  const text = '@Test func plain() {}\n  @Test("a name") func named() throws {}\n@Test(arguments: [(1, 2)])\n  func given(a: Int, b: Int) {}\nfunc helper() {}\n';
  expect(swiftTests(text)).toEqual(["plain", "named", "given"]);
});
it("webTitlesReadsALiteralFirstArgumentAndNothingElse", () => {
  const text = 'it("vectorD1", () => {});\ntest(`row2 of ${n}`, () => {});\ntest.skip(\'skipped one\', () => {});\nit.each([1, 2])("each %i", () => {});\nconst it2 = "it(\\"not a call\\")";';
  expect(webTitles(text)).toEqual(["vectorD1", "skipped one", "each %i"]);
});
it("checkFindsEachRule", () => {
  // one planted input for each of the ten rules, each giving exactly one finding of its rule: a file with no row; a row with no file;
  // a row whose number is 3 for a file of 2; a state "part"; a counterpart path titlesOf does not know; a test named neither in the
  // row's titles nor in the map; an "as" whose title the file lacks; a "none" of "native"; a map entry for a test the snapshot lacks;
  // a row "none" one of whose tests is matched by name.
});
it("aTestIsAccountedForByItsNameInTheRowsFilesOrByTheMap", () => {
  // snapshot { "A.swift": ["one", "two", "three"] }, a row done naming test/a.test.ts whose titles are ["one"],
  // map { "A.swift": { two: { as: ["test/b.test.ts#the second"] }, "*": { none: "the roster key's acts are the terminal's (5.5)" } } },
  // titlesOf("test/b.test.ts") ["the second"]: no finding. With the "*" entry removed: one "unaccounted", for "three".
});
it("theSnapshotIsTheSwiftFilesAsTheyStand", () => {
  // while <repoRoot>/app/AgentInboxCore/Tests exists: takeSnapshot(repoRoot()) equals the committed file but for "commit";
  // where it does not exist (after the archive, section 14) the test passes with nothing compared.
});
it("everySwiftTestIsAccountedFor", () => {
  // check() over the committed snapshot, PORT-LEDGER.md, map.json and the real files: grouped by Swift file, the number of findings of
  // each file equals owed.json's number for it, and is 0 for a file owed.json does not name. The failure message lists the findings.
});
it("aTestTakenOutOfTheMapIsFound", () => {
  // the committed inputs with one accounted test's name appended to its file's list in a copy of the snapshot as "<name>Again":
  // exactly one more finding, "unaccounted", for that name (Review Focus 1).
});
```

- [ ] **Step 2: Run** `npm test -- test/ledger.test.ts`. Expected: FAIL (`scripts/ledger.mjs` does not exist).
- [ ] **Step 3: Implement `scripts/ledger.mjs`**, then `node scripts/ledger.mjs snapshot` (it writes `test/ledger/swift-tests.json`), then write `map.json` as `{}` and `owed.json` from `node scripts/ledger.mjs report`, which prints each finding as one line, `<rule> <file> <test or -> <says>`, and last the JSON of the counts by file. The snapshot must hold 122 files of `core` with 1,761 tests in all and 18 of `ui` with 191; another number is reported first in the task's result, with the files that differ, and the snapshot is committed as the files stand.
- [ ] **Step 4: Run** `npm test -- test/ledger.test.ts`, then `npm test`. Expected: PASS (the policy tests' ASCII rule holds for the three JSON files).
- [ ] **Step 5: Commit**: subject `web: the port ledger held by a test: the Swift tests' names as they stand, the exceptions' map, and what is still owed counted`; paths `web/scripts/ledger.mjs web/test/ledger web/test/ledger.test.ts`.

### Task 2: The ledger closed for the foundation's files

**Files:**
- Modify: `test/PORT-LEDGER.md`, `test/ledger/map.json`, `test/ledger/owed.json`
- Test: whatever web test file a translation owed belongs in, as the row names it

**Interfaces:**
- Consumes: Task 1 (`node scripts/ledger.mjs report <files>`, the map's form, the ratchet); the section "Why a Swift test may have no counterpart"; the foundation's convention for translating a Swift test (the same inputs and expected values, in Vitest, under the Swift test's name; wire keys keep their wire names).
- Produces: no finding for these 44 files, each row `done` or `none`: `WirePrimitivesTests`, `WirePrimitivesContractTests`, `CanonicalJSONTests`, `CanonicalJSONContractTests`, `DisplayDigestTests`, `DisplayDigestContractTests`, `RequestSigningTests`, `RequestSigningContractTests`, `ItemTests`, `ItemContractTests`, `WireModelsTests`, `WireModelsContractTests`, `WireModelsDamageTests`, `WireModelsPublicAPITests`, `PairingTests`, `PairingContractTests`, `PairingFlowTests`, `PairingFlowContractTests`, `KeyRingTests`, `KeyRingContractTests`, `KeyRingStagingTests`, `KeyAccessTests`, `SigningKeyAloneTests`, `RosterGuardTests`, `InboxStoreTests`, `InboxStoreContractTests`, `MeasureTests`, `MeasureContractTests`, `GatewayClientTests`, `GatewayClientContractTests`, `PinnedTransportTests`, `LiveTests`, `LiveContractTests`, `SyncEngineTests`, `SyncEngineContractTests`, `SyncEngineRevocationTests`, `FreshnessAndBuildTests`, `FreshnessAndBuildContractTests`, `InboxAppTests`, `InboxAppContractTests`, `DetailColumnTests`, `HeraAsFixedContractTests`, `PackageTests`, `TransientLineTests` (each with `.swift`).

**The method, for each finding of `report`:**
- `no-row`: read the Swift file and write its row, in the ledger's form.
- `count`, `state`, `counterpart-missing`: correct the row to the files as they stand. A state `part` becomes `done` once the file has no other finding (decision 3).
- `unaccounted`: read the Swift test and the row's note. Where a web test holds the same inputs and expected values under another title, as the note usually says ("`pairsThenWaitsForHera` is `theKeyStaysPendingUntilHeraTakesTheDevice`"), enter `as` with that file and title; where the web test is in a file the row does not name, add the file to the row. Where the note gives a reason of the families above, enter `none` with that reason in one sentence. Where neither holds, the test is owed: translate it now, test first, in the row's counterpart file under its Swift name, against the module as built. A translation that fails for the product's sake is a gap (Global Constraints).
- A whole file of one family takes one `*` entry.

- [ ] **Step 1: Run** `node scripts/ledger.mjs report <the 44 files>` and keep its count.
- [ ] **Step 2: Work the findings** by the method, file by file, running `npm test -- test/ledger.test.ts` after each file with that file's entry of `owed.json` removed.
- [ ] **Step 3: Run** `node scripts/ledger.mjs report <the 44 files>`. Expected: no finding line and `{}` for these files. Then `npm test` and `npm run build`. Expected: PASS; `stamped <64 hex>`.
- [ ] **Step 4: Commit**: subject `web: the port ledger closed for the wire, the digest, signing, pairing, the client, the sync, the store and the app's wiring`; paths `web/test/PORT-LEDGER.md web/test/ledger/map.json web/test/ledger/owed.json` and each test file a translation touched. The task's result gives three numbers: tests matched by name, entered `as`, entered `none`; and names each test translated.

### Task 3: The ledger closed for the stream's and the item's files

**Files:** as Task 2's.

**Interfaces:**
- Consumes: as Task 2's.
- Produces: no finding for these 30 files, each row `done` or `none`: `AnswerFlowContractTests`, `AnswerFlowTests`, `DeclaredPollContractTests`, `DeclaredShapesContractTests`, `DeviceCanActTests`, `DialogAppContractTests`, `DialogLinesTests`, `DialogWireContractTests`, `DrawnStreamContractTests`, `EscapeActionContractTests`, `HeldChatFlowContractTests`, `ItemPagerContractTests`, `ItemScreenContractTests`, `ItemScreenTests`, `ItemTextContractTests`, `ItemTextTests`, `MarkdownTableTests`, `OutboxContractTests`, `OutboxTests`, `PassContractTests`, `PassTests`, `PermissionDialogContractTests`, `PositronContractTests`, `PositronTests`, `ReplyFlowContractTests`, `RowContractTests`, `RowTests`, `SettledAnswerContractTests`, `StreamModelContractTests`, `StreamModelTests`.

- [ ] **Step 1 to Step 3:** Task 2's steps and Task 2's method, on these files. Two notes for this group: a Swift test that passes an `Item` to `answer` passes `copies.show(item)` here and is the same test (7.6 item 4); a test of Apple's inline Markdown has its counterpart in the vector table `test/fixtures/inline.json` (E14), entered `as` the web test that reads the table.
- [ ] **Step 4: Commit**: subject `web: the port ledger closed for the stream, the item, the answer flow, the outbox, the pass, Markdown and Positron`; paths as Task 2's. The result gives the three numbers and names each test translated.

### Task 4: The ledger closed for chat, the fleet, the history and the checks; the native-only files; the UI tests' table; the ratchet removed

**Files:**
- Modify: `test/PORT-LEDGER.md`, `test/ledger/map.json`, `test/ledger.test.ts`, `scripts/ledger.mjs`
- Delete: `test/ledger/owed.json`

**Interfaces:**
- Consumes: as Task 2's; `Snapshot.ui`.
- Produces:
  - No finding for the 48 files that remain: `ChatModelContractTests`, `ChatModelTests`, `ChatScrollTests`, `HandoverChatContractTests`, `HandoverWireContractTests`, `ProseChatContractTests`, `SendAgainContractTests`, `SessionChatContractTests`, `FleetAppContractTests`, `FleetDetailContractTests`, `FleetDetailScreenTests`, `FleetLinesTests`, `FleetModelContractTests`, `FleetPresentationTests`, `FleetRowsOnScreenTests`, `FleetSectionsTests`, `FleetTableTests`, `FleetVisibleTests`, `FleetWireContractTests`, `InspectorRestTests`, `SideModelsContractTests`, `SideModelsTests`, `SideScreenLinesTests`, `HistoryContractTests`, `HistorySearchTests`, `HistoryTests`, `AuditBaseTests`, `AuditContractTests`, `AuditPrunedVerdictTests`, `AuditTests`, `JournalFloorTests`, `KeyMapTests`, `PaletteHighlightTests`, `MacFrontTests`, `MacPairingTests`, `MacPlatformTests`, `WindowClosingTests`, `DeclaredFakeGatewayTests`, `DialogFakeGatewayTests`, `FakeFollowsHeraTests`, `FakeGatewayContractTests`, `FakeGatewayTests`, `FleetFakeGatewayTests`, `HandoverFakeGatewayTests`, and the four that hold no test, `AttachTerminal`, `DeclaredTestSupport`, `FleetTestSupport`, `HandoverTestSupport` (each a row `none` with 0 and what its helpers became).
  - The ledger's second table, under the heading `## The UI tests`, one row for each file of `Snapshot.ui`: `| Swift UI test file | Tests | Specs | Note |`. The rows begin from this reading, which the implementer confirms against each file and each spec as built: `AccessibilityUITests` (`e2e/look.spec.ts`, `e2e/parity.spec.ts`); `ChatUITests` (`e2e/chat.spec.ts`, `e2e/chat-scroll.spec.ts`); `DeclaredUITests` (`e2e/phase2d.spec.ts`); `DialogUITests` (`e2e/dialog.spec.ts`); `FleetDetailUITests` (`e2e/fleet-detail.spec.ts`); `FleetIPadUITests` and `IPadUITests` (`e2e/fleet-wide.spec.ts`, `e2e/look.spec.ts`); `FleetUITests` (`e2e/fleet.spec.ts`, `e2e/fleet-stale.spec.ts`); `HistoryUITests` (`e2e/history.spec.ts`); `ItemPassUITests` and `ItemUITests` (`e2e/item.spec.ts`, `e2e/states.spec.ts`); `KeyMapUITests` (`e2e/keys.spec.ts`); `LaunchUITests` and `PairingUITests` (`e2e/smoke.spec.ts`, `e2e/pair.spec.ts`); `LinkUITests` (`e2e/item.spec.ts`, `e2e/pair.spec.ts`); `MacUITests` (none: Catalyst's windows and menus); `SideUITests` (`e2e/health.spec.ts`, `e2e/review.spec.ts`, `e2e/settings.spec.ts`); `StreamUITests` (`e2e/stream.spec.ts`). A row's note says, by family, what of the file has no counterpart; it does not list tests (decision 4).
  - `check` gains the rules `ui-no-row` (a file of `snapshot.ui` with no row of the second table), `ui-count` and `ui-spec-missing` (a spec path that does not exist), and takes the second table's rows as `uiRows`.
  - The ratchet is gone: `everySwiftTestIsAccountedFor` expects no finding at all, and `owed.json` is deleted.
  - The ledger's first paragraph gains two sentences: that `test/ledger.test.ts` holds the table to `test/ledger/swift-tests.json` and `map.json`, and that after the native archive (section 14) the Swift files are read at the tag `native-final`.

- [ ] **Step 1: Write the failing tests**: in `test/ledger.test.ts`, `checkFindsEachRule` gains the three `ui` rules, one planted input each; `everySwiftTestIsAccountedFor` expects `[]` and reads no `owed.json`; a new `nothingIsOwedAnyMore` asserts that `test/ledger/owed.json` does not exist and that `PORT-LEDGER.md` holds no cell reading `part`.
- [ ] **Step 2: Run** `npm test -- test/ledger.test.ts`. Expected: FAIL (findings remain for these files; no second table).
- [ ] **Step 3: Work the findings** by Task 2's method. The seven `FakeGateway` files, the three `Mac` files and `WindowClosingTests` take a `*` entry each, with any test that does carry over (a pasted link of `MacPairingTests`, the front rule of `MacFrontTests`) entered `as` under its own name first. Then write the second table and the three rules.
- [ ] **Step 4: Run** `node scripts/ledger.mjs report`, then `npm test` and `npm run build`. Expected: no finding line; PASS; `stamped <64 hex>`. Then prove the test once: remove one `none` entry from `map.json`, see `everySwiftTestIsAccountedFor` fail naming that test, and put it back.
- [ ] **Step 5: Commit**: subject `web: the port ledger closed: chat, the fleet, the history, the checks and the native-only files, the UI tests by file, and nothing owed`; paths `web/test/PORT-LEDGER.md web/test/ledger web/test/ledger.test.ts web/scripts/ledger.mjs` and each test file a translation touched. The result gives, for the whole ledger: files `done`, files `none`, tests matched by name, `as`, `none`, and each test translated in Tasks 2 to 4.

### Task 5: What this plan's end-to-end tests need: a gateway restarted, the fake Home Assistant, a refusal staged, the log read, the fleet's new forms

**Files:**
- Create: `e2e/support/restart.ts`, `e2e/support/notifier.ts`, `e2e/support/log.ts`, `e2e/support/parity.ts`
- Modify: `e2e/support/fleet.ts`, `e2e/support/env.ts`, `e2e/global-teardown.ts`, `playwright.config.ts` (only if its projects are not in the order of "Conventions"), `README.md`
- Test: `e2e/parity-harness.spec.ts` (four projects), `e2e/zzzz-harness.spec.ts`

**Interfaces:**
- Consumes: the harness of "Conventions"; how F22's global setup spawns `serve` (its function in `e2e/support/gateway.ts`, used again here, never copied); `gateway/README.md`, "The fake Home Assistant".
- Produces:
  - `env.ts`: `readEnv()` gains `haPid: number | null`. `global-teardown.ts` reads the environment file again before it stops anything, as W3's row X8 made it do for the loop, and stops the `serve` and the fake Home Assistant that the file names then.
  - `restart.ts`:
    - `stopGateway(): Promise<void>`: SIGTERM to `readEnv().servePid`, awaited until the process is gone, at most 60 s (a clean stop takes up to 47 s), then SIGKILL.
    - `startGateway(): Promise<void>`: spawns `serve` as the global setup does, waits at most 60 s until `GET <origin>/build.json` answers 200, and writes the new pid into the environment file as `servePid`.
    - `restartGateway(change?: (toml: string) => string): Promise<void>`: `stopGateway`; where `change` is given, `<stateDir>/gateway.toml` is rewritten with `change(<its text>)`; `startGateway`. Where the start fails, the file's earlier text is written back, the gateway started again, and the error thrown holds the last 20 lines of `gateway.log`.
    - `tomlNow(): string` (the file's text).
  - `notifier.ts`:
    - `startFakeHa(): Promise<{ lines: string[]; stop(): Promise<void> }>`: spawns `dev-fleet ha` with `TMUX` removed, resolves once its output has printed the line that begins `ha_iphone`, with `lines` the five lines that begin `ha_host`, `ha_secret_sha256`, `ha_user_id`, `ha_watch_id` and `ha_webhook_http`, as printed; writes `haPid`; rejects with what the process printed if it ends first. `stop()` sends SIGINT, awaits the end and clears `haPid`.
    - `withHa(lines: string[], iphone: string): (toml: string) => string`: the text with any earlier `ha_` line removed, then the five lines and `ha_iphone = "<iphone>"`. `withoutHa(toml: string): string`.
    - `standing(): { tag: string; level: string; title: string; body: string; buttons: string[] }[]` (`dev-fleet tap` with no argument, one JSON line each, the keys as that command prints them: the implementer reads one line and maps it); `untilCard(titleHolds: string, seconds?: number): Promise<...>` (polls `standing()` each second, 90 s by default, for a notification whose title holds the text; rejects with the titles that stand); `tap(tag: string, button: string, flags?: string[]): { status: number; stdout: string; stderr: string }` (`dev-fleet tap <tag> <button> <flags>`); `report(kind: string, detail?: string)` (`dev-fleet tap --report <kind> [--detail <detail>]`); `haCalls(): Record<string, unknown>[]` (the lines of `<stateDir>/fleet/ha/calls.jsonl`, `[]` where the file is absent).
    - `phoneProfile(): Promise<{ deviceId: string; name: string; close(): Promise<void> }>`: a persistent context of Chromium on a temporary directory, launched as F22's `fresh` launches its own, paired by `pairIn(context, uniqueName("phone"))`, its page then closed so that the device reports no presence; `close()` closes the context and removes the directory.
  - `log.ts`: `logLines(): Record<string, unknown>[]` (every line of `<stateDir>/gateway.log` and of its rotated files that parses as JSON, oldest first); `logEvents(event: string, sinceMs?: number): Record<string, unknown>[]`; `logText(): string`.
  - `parity.ts`:
    - `refuse(page: Page, method: string, pathEnds: string, status: number, code: string, reason: string, more?: { retry_after_s?: number }): Promise<() => Promise<void>>`: from now on, a request of the page's context of that method whose path ends so is answered with that status and `{"error": {"code", "reason", "args": {}, "retry_after_s": null or the number}}` as `application/json`, and does not reach hera; the function it returns ends the route.
    - `unnamedControls(page: Page): Promise<string[]>`: for every visible `button`, `a[href]`, `input`, `select`, `textarea`, `summary` and element with `role="button"`, `"link"`, `"checkbox"`, `"switch"` or `"tab"`: its name is the first that is not empty of `aria-labelledby`'s elements' text, `aria-label`, its `label` element's text, its own text content, `title`; it returns the first 120 characters of the outer HTML of each control with none.
    - `tabStops(page: Page, limit?: number): Promise<{ reached: string[]; missed: string[] }>`: from the document's start it presses Tab until the focus returns to the first stop or `limit` (400) presses; `missed` names (by test id, else by the 120 characters) each visible, enabled control of the list above that never held the focus and has no `tabindex="-1"`.
  - `fleet.ts` gains: `menuOf(kind: "form" | "seven"): void` (`dev-fleet menu dev-menu --form` or `--seven`, its stderr thrown for a status other than 0, then `scan()`); `settleMenu(): void` (up to five times: `fleet(["menu", "dev-menu"])`, and where its status is 0, `scan()` and return; else `paneKeys("dev-menu", ["Enter"])`, which takes the marked row of whatever dialog stands, and a wait of one second; it throws if the fifth try is refused); `reviewChange(): { repo: string; base: string; parent: string; head: string; file: string; line: string }` (`dev-fleet review`, its one JSON line).

- [ ] **Step 1: Write the failing specs.**

`e2e/parity-harness.spec.ts`, four projects:
  - `aRefusalIsStagedAndThenLifted`: `refuse(page, "GET", "/v1/fleet", 503, "host_unreachable", "hera unreachable: answer when it is back.")`; `nav-fleet` clicked (`openFleet` would wait for a header that does not come): the response the page received for `/v1/fleet` has status 503 and that `error.reason` (`page.on("response")`). The returned function called, and the page reloaded: the next `GET /v1/fleet` answers 200.
  - `theFormAndTheSevenOpenAndSettleBack`: with `dev-menu`'s menu answered (`openForm("dev-menu")`, then `paneKeys("dev-menu", ["1", "Enter"])` and `scan()`): `menuOf("form")`: `paneText("dev-menu")` holds `Which lanes should the evaluation cover?`; `settleMenu()`: `paneText("dev-menu")` holds `Which policy should be used for this`. The same with `menuOf("seven")` and `Which lane should the evaluation run first?`.
  - `aControlWithoutANameIsFound`: in `fresh`, on the unpaired screen: `unnamedControls(page)` is `[]`, and `tabStops(page).missed` is `[]` in a desktop project. (The helpers are proved against a planted control in Task 7's Step 3.)

`e2e/zzzz-harness.spec.ts`:
  - `chromiumDesktopIsTheLastProject`: `test.info().config.projects.map((p) => p.name)` equals `["webkit-phone", "chromium-phone", "webkit-desktop", "chromium-desktop"]`.
  - `aRestartKeepsThePairingAndLeavesOneGateway`: `restartGateway()`; the worker's page reloaded: `freshness` has `data-state="live"`, and in Health `device-id` reads `profile.deviceId`; of the processes whose command line holds the state directory and ` serve` (`ps -A -o pid=,command=`) there is one, and its pid is `readEnv().servePid`.
  - `aFileThatHeraRefusesIsPutBack`: `before = tomlNow()`; `restartGateway((t) => t + "\nnot_a_key = 1\n")` rejects; `tomlNow()` equals `before`; `GET <origin>/build.json` answers 200.
  - `theFakeHomeAssistantPrintsItsLinesAndStops`: `startFakeHa()`: five `lines`, each beginning with its key; `readEnv().haPid` is a number; `stop()`: `haPid` is `null`, and nothing listens on port 7445.

- [ ] **Step 2: Run** `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/parity-harness.spec.ts e2e/zzzz-harness.spec.ts`. Expected: FAIL (the support files do not exist).
- [ ] **Step 3: Implement** the four support files and the changes. Where `playwright.config.ts` lists its projects in another order, put them in the order of "Conventions" and say so in the result.
- [ ] **Step 4: Run** the same, then the whole suite, `npm run e2e`. Expected: PASS in the four projects (the `zzzz` file in one); no `/tmp/aiw-*` directory and no process of the run is left (`pgrep -f 'aiw-'` prints nothing).
- [ ] **Step 5: `README.md`**, "End-to-end tests": the specs that restart the gateway and why they sort last and run in one project; `refuse`; `menuOf` and `settleMenu`; that port 7445 must be free; that a test which changes `gateway.toml` puts it back in an `afterAll`.
- [ ] **Step 6: Commit**: subject `web: the end-to-end harness for the parity pass: a gateway restarted, the fake Home Assistant, a refusal staged, the log read, the fleet's form and seven`; paths `web/e2e/support web/e2e/global-teardown.ts web/e2e/parity-harness.spec.ts web/e2e/zzzz-harness.spec.ts web/README.md` (and `web/playwright.config.ts` if it changed).

### Task 6: A form's steps and a menu of seven, each answer judged by the gateway (7.6; W2's decision 5)

**Files:**
- Test: `e2e/form.spec.ts`

**Interfaces:**
- Consumes: Task 5 (`menuOf`, `settleMenu`); `openItem`, `row`, `watch`, `scan`, `paneText`, `setHold`, `guard`; `digestOfItem`, `decodeItem`, `parseJson` of `src/core`, imported by the spec and run in Node, as W2-31 does; the test ids of W2-26 and W2-27 (`item`, `panel-question`, `panel-step`, `option`, `more-options`, `sheet`, `sheet-option`, `strip-line`).
- Produces: the runbook rows `FM.6` (More options past four) and 7.6's "a form's step", against the fleet's own panes.

Each test begins with `dev-menu`'s open menu answered in its pane and `setHold(page, 0)`, and ends, in a `finally`, with `settleMenu()`, so that the next spec's `openForm("dev-menu")` finds the ordinary menu.

- [ ] **Step 1: Write the spec**, four projects:
  - `aFormIsAnsweredStepByStepAndItsReviewSubmits`: `menuOf("form")`; `openItem(page, "dev-menu")`. For each of three steps, the item read from the newest `GET /v1/items/<id>` answer (`watch`): `panel-question` is the served `ask` (`Which lanes should the evaluation cover?`, then `Which records should the evaluation keep?`, then `Ready to submit your answers?`); `panel-step` reads `<step> of <steps>` of the served `form` (on the review, what W2-11's `ItemScreen.step` gives a form whose `review` is true, read from its unit test); the `option`s' labels are the served labels in their order. Option 1 tapped: the answer's response is 202, its request's `display_digest` equals `digestOfItem` of the served item, and its `choice` is the served option's key; `scan()`; the row `dev-menu` is in the stream again at the next step, and is opened again. After the third: `paneText("dev-menu")` holds `Using All lanes (Recommended) and Every record (Recommended) for the evaluation.`; the three digests sent differ from one another, since a step answers its own question and no other's; and `guard.violations` is empty, so the development assertion held on every step shown.
  - `aMenuOfSevenShowsFourOnItsBarAndAnswersFromItsSheet`: `menuOf("seven")`; `openItem`: four `option`s on the bar, the first with `data-recommended`; `more-options` opens `sheet` with seven `sheet-option`s, reading `Ingest (Recommended)`, `Parse`, `Index`, `Rank`, `Render`, `Export`, `Archive` in order; the sixth tapped: the request's `choice` is the sixth served option's key, the response is 202, `strip-line` reads `Answered 6 \u00B7 dev-menu`, and `paneText("dev-menu")` comes to hold `Using Export for the evaluation.`. In a desktop project, on a second such menu, the key `7` answers `Archive`: one `POST` with the seventh served key and `path` `keyboard`.
- [ ] **Step 2: Run** `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/form.spec.ts`. Expected: PASS in the four projects once the tests are right: the product is built. A step the page draws otherwise than the gateway serves it is a finding, reported with the served item and the DOM's text.
- [ ] **Step 3: Commit**: subject `web: a form walked step by step and a menu of seven, each answer's digest judged by the gateway`; paths `web/e2e/form.spec.ts`.

### Task 7: The rows that no earlier spec holds (`parity.spec.ts`)

**Files:**
- Test: `e2e/parity.spec.ts`

**Interfaces:**
- Consumes: Task 5 (`refuse`, `unnamedControls`, `tabStops`, `logEvents`); the harness of "Conventions"; `SCREENS`; the wire sample `router` (W5); the test ids of the earlier plans as built. For a test id this list does not give, the test reads it from the component named.
- Produces: the tests below, each named in Task 11's table beside the runbook rows it holds.

- [ ] **Step 1: Write the spec.** Four projects unless a test says otherwise.
  - `everyControlHasANameOnEveryScreen` (ML.1, ML.2, ML.5, D.11, D.12): for each of `SCREENS`, with `dev-menu`'s menu open: `unnamedControls(page)` is `[]`. And on the stream: a row's open control's name holds the row's title, and `strip` has `aria-live="polite"`.
  - `tabReachesEveryControlOnEveryScreen` (desktop projects; KM.5, D.13): for each of `SCREENS`: `tabStops(page).missed` is `[]`.
  - `aLinkIsUnderlined` (D.36): by `alter` on `dev-menu`'s whole read, `context_format` `markdown` and a `context` of `[fine](https://example.com/a)`: the one `a` under `item-context` has a computed `text-decoration-line` that holds `underline`.
  - `losingTheFocusAloneCoversNothing` (D.10, L.3): `window.dispatchEvent(new Event("blur"))` in the page: 2 s later `cover` is not displayed, `freshness` is `live`, and `watch` saw no `POST /v1/presence` with `foreground` false.
  - `aPageOpenedHiddenAsksForNoTextAndIsNotInFront` (L.5): in `fresh`, paired by `pairIn` and its page closed; a Positron poll declared (`declare("dev-positron", ["--ask", "Retry the fixture shard on lane nine?", "--option", "A|Retry it", "--option", "B|Skip it"])`); a new page of the context whose init script makes `document.visibilityState` read `hidden` before any script of the page runs, opened at `/stream`: over 5 s the page makes no `GET /v1/stream`, no `GET /v1/items` and no `POST /v1/presence` with `foreground` true, and the DOM holds none of `lane nine`. Made visible: `live`, and the row's text is fetched.
  - `aResizeAcrossTheLayoutsKeepsTheScreen` (desktop projects; D.22, L.10): `dev-menu`'s item open with its Reply sheet holding `kept across a resize`; the viewport set to 800 by 900, to 390 by 844 and back to 1,440 by 900: at each, `item` has the same `data-item`, the sheet is open with that text, and `app`'s `data-layout` is `two`, `one`, `three`.
  - `escapeGoesBackAtEveryWidth` (desktop projects; D.43): at 1,440, at 800 and at 500 wide: the Fleet, `openSession(page, "dev-menu")`, then Escape: the Fleet's list is in front and the session's detail gone; the same from an item's `header-asker`.
  - `aShortWindowPutsTheLongPanelBehindItsContextButton` (D.37, ML.10): `dev-permission`'s item at 844 by 390: the control that W2-26 draws for the context while the window is under 480 CSS pixels tall (its test id read from `src/ui/item/`) is visible, every `option` is at full width of the panel, and the command is whole in `panel-command`. At 844 by 600 the control is absent.
  - `thePinnedPanelCollapsesWhileHeWritesAndKeepsACommandWhole` (D.19): `openForm("dev-permission")`; its session's chat (`openSessionChat(page, "dev-permission")`): `pinned` shows the dialog's options. `x` typed into `composer`: the panel is collapsed (by the attribute W3-17 gave it, read from `src/ui/chat/`), and `panel-command` still holds the command whole. The composer emptied: the options are back.
  - `selectMarksSeveralNoticesReadInOneCall` (section 8's `POST /items/read`; D.26's picks): two notices put into the stream by `setFleet(["dev-limited", "hold=first fixture hold"])`, `setFleet(["dev-idle", "hold=second fixture hold"])` and `scan()`; `stream-select`, the two rows' checkboxes, `select-read`: one `POST /v1/items/read` whose body names both ids, the strip offers Undo, and both rows leave. In a `finally`: `hold=none` for both, and `scan()`. Where the fleet takes a hold on one of the two sessions alone, the second notice is a gateway notice that stands in the stream, and the result says so.
  - `aChatHeraCannotOpenShowsHerLine` (FM.7, D.33): `refuse(page, "POST", "/chat", 422, "chat_unavailable", "Chat with this session in the pane for now.")`; on `dev-menu`'s item `escape-chat`: `strip-line` reads that line (`sheet-line`, where the item's Chat opens a sheet first), no chat opens, and the item is still on screen.
  - `thePanesRefusalsShowHerLines` (D.33): `dev-menu`'s pane open and reading; `refuse(page, "GET", "/pane", 503, "host_unreachable", "hera unreachable: answer when it is back.")`: the pane's line (the element W4-22 draws for a refusal, read from `src/ui/side/`) reads that line and the last text stays; then `refuse(..., 429, "rate_limited", "Too many requests: wait 2 s.", { retry_after_s: 2 })`: the last text stays, the page asks for no pane again within the 2 s the refusal names, what the pane says of it is what W4-16's unit test of a 429 expects (read from `test/core/side/`), and after the route ends the pane reads again within 5 s.
  - `aDiffPastItsCapSaysSo` (D.32): by `alter` on `**/v1/router` with the sample `router`, one file's `diff_truncated` true: its `review-truncated` reads `Diff truncated at 256 KiB`, and its `review-diff` is one text node.
  - `theFreshnessLineSaysWhatTheNotifierSays` (G2C.10, G2C.12, the page's half): by `alter` on `**/v1/sync*`, `health.notifier` given, in turn: `state` `down` with a `since` (the keys as C10.1 has them, read from the sample `notifier-limited` and `src/core/wire/health.ts`): `freshness` holds text matching `/Notifications down since \d\d:\d\d/`; `state` `ok`, `mode` `summaries`, 300 of 500: `Notifications limited to summaries: 300 of 500 today`; `mode` `health_only`, 450 of 500: `Notifications limited to health notices: 450 of 500 today`. `health-freshness` in Health shows each whole.
  - `herasLogReadsOnlyTheRowsOnScreenAndNoneTwiceInAMinute` (desktop projects, `test.setTimeout(240_000)`; 2B.3's log, G2B.2): `openFleet`; the `data-session` of every `session-row` in the viewport noted, and the time; the page left untouched for 130 s. Of the log's lines for a session's said line read since that time (the event `fleet.said_read`, its session key read from one line): every session named was on screen, and no session has two such lines less than 59 s apart.
- [ ] **Step 2: Run** `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/parity.spec.ts`. Expected: PASS in the four projects, each test in the projects it names. A failure is a finding to report, unless it is the test's own fault.
- [ ] **Step 3: Prove the two sweeps.** In a scratch change that is not committed, give one icon button of the stream no `name`: `everyControlHasANameOnEveryScreen` fails naming it; give one control `tabindex="-1"`: `tabReachesEveryControlOnEveryScreen` fails naming it. Restore both; `git status --short web/src` prints nothing.
- [ ] **Step 4: Commit**: subject `web: the runbook rows no spec held: names and Tab on every screen, focus and hidden loads, a resize, Escape, a short window, Select, and the refusals no fixture gives`; paths `web/e2e/parity.spec.ts`.

### Task 8: The notifier's run against the fake Home Assistant, as the page shows it (`gateway/README.md`, "Phase 2C's notifier run"; 10.1; section 13's W6 row)

**Files:**
- Test: `e2e/zzzz-notifier.spec.ts`
- Modify: `README.md`

**Interfaces:**
- Consumes: Task 5 (`startFakeHa`, `withHa`, `withoutHa`, `phoneProfile`, `standing`, `untilCard`, `tap`, `report`, `haCalls`, `restartGateway`, `tomlNow`); `openForm`, `declare`, `paneText`, `paneKeys`, `fleetFile`, `scan`, `setVisibility`, `openItem`, `row`, `watch`, `openHistory`, `openHealth`, `openSettings`, `syncNow`, `openChat`, `revoke`, `inbox`; the test ids `freshness`, `history-reason`, `ha-state`, `ha-device`, `health-row` (`data-row`) with `health-value` and `health-note`, `item` (`data-bar`), `panel-question`, `strip-line`, `row`.
- Produces: the rows of the notifier's run, each a test named for its row, and the proof that a card's link is a page of this origin that opens its item.

`chromium-desktop` alone, serial. `beforeAll`: `original = tomlNow()`; `ha = await startFakeHa()`; `phone = await phoneProfile()`; `restartGateway(withHa(ha.lines, phone.deviceId))`; the worker's page reloaded. `afterAll`, whatever happened: `inbox(["enable"])`; `inbox(["breaker", "reset"])` (its refusal for a breaker not tripped is no failure); `ha.stop()`; `restartGateway(() => original)`; `phone.close()`. Before each question the page is made hidden, since a blocking card waits while a device is in front; a card is waited for by `untilCard`, which allows the scan and the 20 s. Only a question that arrives after the notifier turned on has a card, so "a card for `dev-menu`" below means the spec's own `freshCard(title)`: where the session's form stands open it is answered in its pane first (`paneKeys(title, ["1", "Enter"])`, then `scan()`), then `openForm(title)`, then `untilCard(title)`.

- [ ] **Step 1: Write the spec**, its tests in this order:
  - `step1TheNotifierIsOnForThePhoneAndPostsNothingForWhatStood`: `openSettings`: `ha-state` holds `ok` and `ha-device` reads `phone.name`; in Health the row `state` of the section `notifier` begins `ok`; `haCalls()` holds no call yet.
  - `row1ACardsLinkIsAPageOfThisOriginAndItsAnswerReadsFromTheIPhone`: `card = await freshCard("dev-menu")`; `tap(card.tag, "open").stdout.trim()` equals `readEnv().origin + "/item/" + card.tag` (10.1); `tap(card.tag, "1")`: status 0 and its output holds `202`; `paneText("dev-menu")` comes to hold `Using Strict for the evaluation.`; the page made visible, `openHistory`: the newest row's `history-reason` reads `Answered 1 from the iPhone`.
  - `theCardsLinkOpensItsItemAndLaterItsSettledBar` (D14): a new question and its card; `page.goto(<the link's path>)`: `item` shows and `panel-question` holds `Which policy should be used for this`; `tap(card.tag, "2")`; a new page of the context at the same address: `item` has `data-bar="resolved"`.
  - `row2ARiskyAnswerWaitsForTheUnlock`: `card = await freshCard("dev-permission")`; `tap(card.tag, "1")`: status 1, stderr holds `needs unlock`, and `paneText("dev-permission")` still shows the dialog; `tap(card.tag, "1", ["--unlocked"])`: `202`; the pane holds `The fixture tests pass.`; `fleetFile("ALWAYS-ALLOW-CHOSEN")` is false.
  - `rows3And4LaterPostsNothingAndTheWatchAnswers`: a card for `dev-menu`; `tap(card.tag, "later")`: status 0; the page, made visible, still shows `row(page, "dev-menu")`, and the pane's menu is untouched; `tap(card.tag, "1", ["--watch", "--stale"])`: `202`; the history's newest reason reads `Answered 1 from the Watch`.
  - `row5APaneAnswerWithdrawsTheCardAndTheRow`: a card for `dev-menu`; `paneKeys("dev-menu", ["1", "Enter"])`: within 90 s `haCalls()` holds, for that tag, a call whose body holds `Answered in the pane` and after it a clear, and the page's row for `dev-menu` leaves.
  - `rows6And7AVoidedAndAUsedNonceAreRefused`: `tap(<row 5's tag>, "1", ["--stale"])`: its output holds `409` and `nonce_invalid`; `tap(<row 1's tag>, "1", ["--stale"])`: `409` and `nonce_used`; `watch` saw no item change on the page for either.
  - `row9WhileAnswersArePausedBothSaySo`: a card for `dev-menu`; `inbox(["disable"])`; `tap(card.tag, "1")`: `503` and `writes_disabled`; the page, visible and synced: `freshness` holds `Answers paused on hera`; `inbox(["enable"])`, in a `finally`: after `syncNow` the segment is gone, and `tap(card.tag, "1", ["--stale"])` is `202`.
  - `row14WrongCallsAreRefusedThreeWrongSecretsTripTheBreakerAndTheTerminalClearsIt` (5.6 row 15, E10; D.27's Clear): a card for `dev-menu`. `tap(card.tag, "1", ["--user", "y"])`: `403`, `ha_user`; `["--no-user"]`: `403`; `["--action", "nonsense"]`: `400`, `ha_action`; `["--secret", "x"]` three times: the first `401`, `ha_secret`. Then, the page visible and `syncNow`: in Health the row `breaker` of the section `writes` has a `health-value` that begins `tripped since` and the `health-note` `Reset it at hera's terminal: agent-inbox breaker reset`; `health` holds no control whose name holds `reset` in any case; `openItem(page, "dev-menu")`, option 1: the answer's response is a refusal, `strip-line` reads its `error.reason` as served, and the pane's menu is untouched. `inbox(["breaker", "reset"])`: status 0, and its stdout matches `/^breaker reset: tripped since .+ for .+/`. After `syncNow`: the row reads `not tripped` and has no note; option 1 again: 202. A second `inbox(["breaker", "reset"])`: status 1, stderr `The breaker is not tripped.`
  - `g2dRow6ADeclaredChatsCardTakesAReply`: `declare("dev-prose", ["--ask", "Which host takes the canary?", "--blocking"])`; `card = await untilCard("dev-prose")`: its `buttons` hold `reply` and `done`; `tap(card.tag, "reply", ["--text", "The fixture host takes it."])`: `202`; the page visible, `openChat(page, "dev-prose")`: a message of John's with that text shows, with one of hera's delivery lines under it. (Whether it is typed at once is the handover's rule, since the handover's rows left `dev-prose` bound to a discussion: the pane is not asserted here.)
  - `rows10And11AnOutageSaysSoAndARestartCountsWhatWasUnsent` (`test.setTimeout(600_000)`): `await ha.stop()`; a fresh question on `dev-menu` and one on `dev-permission` (`freshCard`'s first three steps, with no card to wait for), the page hidden; within 240 s, the page made visible and synced, `freshness` holds text matching `/Notifications down since \d\d:\d\d/`. `restartGateway()`: after the page's next sync the stream holds a notice whose text matches `/^Gateway restarted with \d+ unsent notifications?$/`. `ha = await startFakeHa()`: within 120 s `haCalls()` holds a summary whose body matches `/\d+ blocking items? from hera/`, and after `syncNow` the line holds no `Notifications down`.
  - `row13AReportShowsAsANoticeAndInTheLine`: `report("rate_limited", "Rate limit exceeded sending notification to x")`: its output holds `200`; within 15 s of a sync the stream holds a notice whose text matches `/^Home Assistant's limit: \d+ of 500 today/`. `report("notify_failed")`: `200`; `freshness` comes to hold `Notifications down`.
  - `row16RevokingThePhoneEndsThePath`: `revoke(phone.deviceId)`; `tap(<the newest tag>, "1", ["--stale"])`: `403` and `ha_device`; after `syncNow`, `openSettings`: `ha-state` holds `off`, and `ha-device` is absent.
- [ ] **Step 2: Run** `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/zzzz-notifier.spec.ts --project=chromium-desktop`, then `npm run e2e -- e2e/zzzz-harness.spec.ts --project=chromium-desktop`. Expected: PASS, and the harness spec still finds a gateway whose `gateway.toml` holds no `ha_` line. A row whose result differs from the README's expected result is a finding: stop and report it beside the row. If `dev-fleet tap`'s output does not print the status as the tests read it, the helper `tap` is changed to give `{ status, http, code }` from what it does print, and the tests read those; the task's result says so.
- [ ] **Step 3: `README.md`** gains "The notifier's run, in the browser": one line for each row of the gateway README's table with its test, and the three not run with why: row 8 (the steward's question is asked once for a fleet; its `Sent` and `Applied` are `zz-steward.spec.ts`'s, its tap the gateway's `tests/test_e2e_ha.py`), row 12's store (staged on the page in `parity.spec.ts`; the policy's side is `tests/test_policy.py`), row 15 (`ha_source` shows nothing on the page; `tests/test_ha_intake.py`).
- [ ] **Step 4: Commit**: subject `web: the notifier's run against the fake Home Assistant as the page shows it: the link, the phone's and the Watch's answers, a withdrawal, an outage, the breaker reset at the terminal`; paths `web/e2e/zzzz-notifier.spec.ts web/README.md`.

### Task 9: A restart, a review approved for real, and what the log holds after a run

**Files:**
- Test: `e2e/zzzz-restart.spec.ts`, `e2e/zzzz-review-approve.spec.ts`, `e2e/zzzzz-gateway-log.spec.ts`

**Interfaces:**
- Consumes: Task 5 (`stopGateway`, `startGateway`, `restartGateway`, `reviewChange`, `logLines`, `logEvents`, `logText`); `openFleet`, `setFleet`, `restoreFleet`, `sessionRow`, `openHealth`, `openSettings`, `openForm`, `openItem`, `watch`, `syncNow`; the test ids of W4-20 (`fleet`, `fleet-header`, `session-word`), W5-24 and W5-25 (`review-open`, `review`, `review-commit`, `review-subject`, `review-file`, `review-diff`, `review-approve`, `review-confirm-question`, `confirm-approve`, `health-row`).
- Produces: 2B.7's restart and G2B.6; W5's decision 7 closed (an approval that hera accepts, end to end); G2B.8, G2B.9 and GHO.5.

Each file is `chromium-desktop` alone and serial.

- [ ] **Step 1: Write `e2e/zzzz-restart.spec.ts`**:
  - `aRestartedGatewayBringsAFreshSnapshot` (2B.7, G2B.6): `openFleet`; `stopGateway()`: within 50 s `fleet-header` begins `Offline`; while it is stopped, `setFleet(["dev-idle", "status=running", "substate=running"])`; `startGateway()`: within 60 s `fleet-header` begins `Live`, `fleet` has `data-old="false"`, and `sessionRow(page, "dev-idle")`'s `session-word` reads `Working`: the page read the snapshot again, though the new gateway's revision is the lower. `restoreFleet()` in a `finally`.
  - `aPairingOutlivesTheGatewaysRestartAndTheBrowsersRelaunch` (T40.3.1 in the web's form): after `restartGateway()` the worker's page, reloaded, is `live`, in Health `device-id` reads `profile.deviceId`, and `app` never had `data-phase="unpaired"`.
- [ ] **Step 2: Write `e2e/zzzz-review-approve.spec.ts`**:
  - `aChangeIsReviewedAndApprovedAndAnswersGoOn` (W5's decision 7; D.31): `c = reviewChange()`; `openHealth`, `review-open`: `review` has `data-approvable` `c.head.slice(0, 7)`; one `review-commit` has `data-commit` `c.head`, and its `review-subject` reads `dev-fleet: a change for the review to show (1)` (or the number the fleet gave, read from the served review); the `review-file` with `data-path` `director/notify_discord.py` has a `review-diff` whose text holds `"+" + c.line` and whose `childElementCount` is 0. `review-approve`: `review-confirm-question` reads `Approve ` + the seven characters + `?`; `confirm-approve`: one `POST /v1/router/approve` with `{"commit": c.head}`, answered 200; the review read again offers no `review-approve`; in Health the row `commit` of the section `router` reads those seven characters. Then `openForm("dev-menu")`, option 1 on its item: 202, and `strip-line` comes to read `\u2713 Recorded`: the copy approved from the page runs.
- [ ] **Step 3: Write `e2e/zzzzz-gateway-log.spec.ts`**, which reads and drives nothing:
  - `theLogHoldsNoWordOfAPositronSessionOrOfASearch` (G2B.8; section 4's access log rule): `logText()` holds none of `dev-positron`, `fixture evaluation`, `lane seven`, `lane nine`, `zebra`, `keep this draft`, `kept across a resize`.
  - `noLoopFailedAndNothingFailedToShape` (G2B.9): there is no line whose event is `server.loop_failed`, `shape.failed` or `fleet.refresh_failed`. A line found is reported with its fields; the test is not weakened.
  - `theHandoversHeldLinesHoldIdsAlone` (GHO.5): the lines whose event is `handover.held` are two or more (the rows of `zzz-handover-rows.spec.ts` ran before this file), and every value of each is `at`, the event's name, or a string of at most 80 characters with no space in it.
  - `noStartFailedButThePlantedOne`: the lines whose event is `server.failed` number exactly one, the refused `gateway.toml` that `zzzz-harness.spec.ts` planted, and every `server.started` line is followed by a `server.listening` line.
- [ ] **Step 4: Run** `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- --project=chromium-desktop` (the whole project, since the last file reads what the others left). Expected: PASS.
- [ ] **Step 5: Commit**: subject `web: a gateway restarted under an open Fleet, a review approved from the page for real, and the run's log read for what it must not hold`; paths `web/e2e/zzzz-restart.spec.ts web/e2e/zzzz-review-approve.spec.ts web/e2e/zzzzz-gateway-log.spec.ts`.

### Task 10: John's rows on staging, in one table (section 15, acts 2 to 8; documents only)

**Files:**
- Modify: `README.md`

**Interfaces:**
- Consumes: section 15 and 13 of the design; the rows the earlier plans wrote into `README.md` (F25's "S2 on staging", L-18's "The look on John's devices", and "John's row on staging" of W2-34, W3-22, W4-26 and W5-37); A.5.
- Produces: one section of `README.md`, `## John's rows on staging`, which Task 11's table names rows of by their ids. Its parts, in this order:
  1. Three sentences: every row is John's own act on `https://inbox-dev.vulcan.lan` with the build session's development gateway up; pairing there takes no factor (the build session runs `gateway/bin/agent-inbox --env dev pair --name <name>` and John reads the page's code back); no test and no session runs a row.
  2. **Before any row** (`| Id | Act | Result | Date |`), `JA.2` to `JA.6`, the design's acts 2 to 6 in its words: the staging certificate and `DOMAINS`; the DNS record; his word and the two switches; each device trusts the root; spikes S3 and S5.
  3. **Act 8, which gates the parity pass** (`| Id | Row | What to do | Expected | Result | Date |`):
     - `J8.1` the iPhone on Wi-Fi: open the staging name in Safari; the page loads, the freshness line reads Live with its seconds; open `dev-menu`'s question and tap an option; `dev-menu`'s pane on the fleet's tmux server shows the answer.
     - `J8.2` the same four with Wi-Fi off and the tunnel up.
     - `J8.3` the Home Screen app: Add to Home Screen, pair it by a pasted link, then airplane mode and open it: the shell loads, the rows are the last sync's, and the line begins Offline with the time of the last sync.
     - `J8.4` storage there: Settings reads `Storage: persistent`.
     - `J8.5` the cover: with a Positron item on screen (the build session runs `dev-fleet declare dev-positron --ask ... --option ... --option ...`), open the app switcher: the card shows the cover and no word of the item.
     - `J8.6` web push on the Mac: turn it on in Settings, Send a test, then, with the page hidden, have the build session declare a blocking question: a card; its tap opens the item; the question answered in its pane: the card is replaced by its quiet line.
     - `J8.7` the same in the phone's Home Screen app, if S3 passed; else the row reads "not applicable: S3".
     - `J8.8` noted when it is known: whether a tab left unused for a week is still paired.
  4. **Rows of the earlier phases** (`| Id | Phase | Row | Result | Date |`): every row those sections hold, moved here in its own words under the ids `JS2.1` to `JS2.4`, `JL.1` to `JL.6`, `JW2.1` to `JW2.5`, `JW3.1` to `JW3.6`, `JW4.1` to `JW4.5`, `JW5.1` to `JW5.4` and `JW6.1` to `JW6.3` (W5's row split at "then" where it has fewer parts than ids; the count is the rows as found, and the ids are numbered as found), with any result already written kept. Each earlier section keeps its heading and one sentence that points here, so that a result has one place.
  5. **Further rows, not gating** (`| Id | Row | Result | Date |`), carried from the native device list, which no headless browser shows: `JF.1` VoiceOver on the phone over the stream, the panel and the strip (a row's actions are reached, and each new strip line is spoken once); `JF.2` Voice Control: each control answers to the name it shows; `JF.3` Safari on the iPad with a hardware keyboard: Tab reaches every control, and Return, Escape and the bare keys act as the key map says; `JF.4` the phone's text size at its largest: the panel stacks under its Context button; `JF.5` the badge on an installed app; `JF.6` the page idle for ten minutes with a Positron item on screen: its text is gone before any touch.

The red step's place is taken by Step 1's check.

- [ ] **Step 1: Write the check and see it fail.**

```sh
cd /Users/johnw/Products/agent-inbox-web/web
grep -c '^## John.s rows on staging$' README.md
for id in JA.2 JA.6 J8.1 J8.2 J8.3 J8.4 J8.5 J8.6 J8.7 J8.8 JS2.1 JL.1 JW2.1 JW3.1 JW4.1 JW5.1 JW6.1 JF.1 JF.6; do
  grep -q "^| \`$id\` " README.md || echo "missing: $id"; done
grep -nE '[0-9]{1,3}(\.[0-9]{1,3}){3}' README.md | grep -v '127\.0\.0\.1' && echo "an address"
LC_ALL=C grep -n -P '[^\x00-\x7F]' README.md && echo "non-ASCII"
```

Expected now: `0` and nineteen `missing:` lines. Expected after Step 2: `1` and nothing else.

- [ ] **Step 2: Write the section**, each id in backticks in its row's first cell. No result is invented: a result cell is empty unless the earlier section held one.
- [ ] **Step 3: Run** Step 1's check, then `npm test`. Expected: as Step 1 says; PASS.
- [ ] **Step 4: Commit**: subject `web: John's rows on staging in one table: act 8's, the earlier phases' still open, and six carried from the native device list`; paths `web/README.md`.

### Task 11: The parity table as a file, held by a test

**Files:**
- Create: `test/PARITY.md`
- Test: `test/parity.test.ts`

**Interfaces:**
- Consumes: `webTitles` (Task 1); the specs of F, L, W2 to W5 and of Tasks 5 to 9 as built; the ids of Task 10; `readText`, `exists`, `webRoot`, `repoRoot`.
- Produces: `test/PARITY.md`: three sentences on what it is, then one table, `| Row | Applies | Held by | Note |`, one line for each id below, in this order. `Row` is the id in backticks. `Applies` is `yes`, `part` or `no`. `Held by` is `-` or entries joined by `; `, each one of: `e2e/<file>#<test title>` or `test/<file>#<test title>` (a path under `web/`); `gateway/tests/<file>` (from the root); `john:<id>`. `Note` says why for `no` and what is left for `part`.

**The ids** (199): `T40.1`, `T40.2`, `T40.3.1` to `T40.3.4`; `2A.1` to `2A.13`; `2B.1` to `2B.17`; `2D.1` to `2D.15`; `HO.1` to `HO.6`; `FM.1` to `FM.10`; `ML.1` to `ML.11`; `KM.1` to `KM.5`; `D.1` to `D.44` and `D.27a`; `L.1` to `L.28`; `G2B.1` to `G2B.9`; `G2C.0` (its "Step 1") to `G2C.16`; `G2D.0` to `G2D.9`; `GHO.1` to `GHO.7`. `T40`, `2A`, `2B`, `2D`, `HO` are the tables of `app/README.md`'s "Runbook"; `FM` its "What fixture mode cannot run", in the table's order; `ML` its "The manual list", in order; `KM` its "The key map": 1 the keys its UI test types, 2 Return, Cmd-Return, Cmd-Shift-Return and Escape, 3 a modifier lost, 4 a key after a field was tapped, 5 Full Keyboard Access; `D` and `L` its two device tables; `G2B`, `G2C`, `G2D`, `GHO` the four runs of `gateway/README.md`.

**The table.** The file is written from this table, one line an id, and then corrected to the tests as built: where a test named here has another title in its spec, the row names the title as built; where no test of the spec holds the row's expectation, the row is added to `e2e/parity.spec.ts` as a test of its own and the task's result names it. A cell `(n)` after a spec means the test of that spec whose name begins `row<n>`.

| Rows | Applies | Held by | Note |
|---|---|---|---|
| T40.1 | yes | `e2e/pair.spec.ts#aBrowserPairsAndItsFirstSyncGoesLive`; `e2e/stream.spec.ts#theFixtureStreamShowsAfterPairing` | |
| T40.2 | yes | `e2e/item.spec.ts#anOptionTapIsHeldThenRecordedAndThePaneMovesOn`; `e2e/item.spec.ts#anUndoInsideTheHoldSendsNothing` | |
| T40.3.1 | part | `e2e/spikes/s1-key.spec.ts#aNonExtractableKeySurvivesAReloadAndARelaunchAndHeraVerifiesIt`; `e2e/zzzz-restart.spec.ts#aPairingOutlivesTheGatewaysRestartAndTheBrowsersRelaunch`; `john:J8.8` | there is no reinstall; the key's life is the browser's storage (5.4) |
| T40.3.2, T40.3.3 | no | - | no Secure Enclave and no profile (5.5; section 8, "Not carried over") |
| T40.3.4 | no | `john:J8.2` | one name, no listener to choose (5.5); the tunnel is John's row |
| 2A.1 | yes | `e2e/health.spec.ts#healthDrawsTheSnapshotAsHeraServedIt` | |
| 2A.2 to 2A.6 | yes | `e2e/dialog.spec.ts` (2) to (6) | |
| 2A.7, 2A.9, 2A.10, 2A.11 | yes | `e2e/chat.spec.ts` (7), (9), (10), (11) | |
| 2A.8 | part | `e2e/chat.spec.ts` (8) | drawn from a sample: no fixture session queues a message (stays open) |
| 2A.12, 2A.13 | yes | `e2e/dialog.spec.ts` (12), (13) | 13 in the desktop projects: Playwright types the keys the Simulator could not |
| 2B.1, 2B.2, 2B.4, 2B.13, 2B.14, 2B.17 | yes | `e2e/fleet.spec.ts` (1), (2), (4), (13), (14), (17) | |
| 2B.3 | yes | `e2e/fleet.spec.ts` (3); `e2e/parity.spec.ts#herasLogReadsOnlyTheRowsOnScreenAndNoneTwiceInAMinute` | |
| 2B.5, 2B.6 | yes | `e2e/fleet-stale.spec.ts` (5), (6) | |
| 2B.7 | yes | `e2e/fleet-stale.spec.ts` (7); `e2e/zzzz-restart.spec.ts#aRestartedGatewayBringsAFreshSnapshot` | |
| 2B.8, 2B.10, 2B.12, 2B.15 | yes | `e2e/fleet-detail.spec.ts` (8), (10), (12), (15) | |
| 2B.9 | part | `e2e/fleet.spec.ts` (9); `john:J8.5` | the app switcher's card is John's row |
| 2B.11 | yes | `e2e/fleet-detail.spec.ts` (11); `e2e/zzz-steward-detail.spec.ts#row11TheDecisionJohnGaveIsListed` | |
| 2B.16 | yes | `e2e/fleet-wide.spec.ts` (16) | `G` then `F` stands for Cmd-3 (`e2e/keys.spec.ts#gThenALetterGoesToEachList`) |
| 2D.1 to 2D.13, 2D.15 | yes | `e2e/phase2d.spec.ts` (1) to (13), (15) | |
| 2D.14 | yes | `e2e/phase2d.spec.ts` (1); `e2e/phase2d.spec.ts` (8) | the wide layout is two of the four projects |
| HO.1 to HO.4 | yes | `e2e/zzz-handover-rows.spec.ts` (1) to (4) | one project (decision 14); `e2e/handover.spec.ts#whatWasSentIsWhatTheDomListedAtTheClick` in four |
| HO.5, HO.6 | yes | `e2e/zzz-handover-rows.spec.ts` (6), (7) | the spec numbers by the gateway's table |
| FM.1, FM.2 | yes | `e2e/stream.spec.ts#arrivalsWaitBehindThePillWhileAPointerIsDown` | |
| FM.3, FM.4 | yes | `e2e/stream.spec.ts#aQuestionAnsweredInThePaneLeavesWithItsReason` | |
| FM.5 | yes | `e2e/digest.spec.ts#aTapOnAVersionHeraNoLongerHoldsIsRefusedAndTheBarThenReadsChanged` | |
| FM.6 | yes | `e2e/states.spec.ts#pastFourOptionsTheBarShowsFourAndTheSheetAll`; `e2e/form.spec.ts#aMenuOfSevenShowsFourOnItsBarAndAnswersFromItsSheet` | |
| FM.7 | yes | `e2e/parity.spec.ts#aChatHeraCannotOpenShowsHerLine` | |
| FM.8 | yes | `e2e/states.spec.ts#aQuestionMarkedReadIsCountedAtTheEndOfThePass` | |
| FM.9 | no | - | no haptics in a browser (section 8) |
| FM.10 | no | `john:JF.1`; `john:JF.2` | VoiceOver and Voice Control run on a device alone |
| ML.1, ML.2, ML.5 | part | `e2e/parity.spec.ts#everyControlHasANameOnEveryScreen`; `john:JF.1`; `john:JF.2` | the names are held; the speaking is John's row |
| ML.3 | yes | `e2e/fleet.spec.ts#theDashboardMeetsSectionEightsRulesForControlsAndGrey` | the strip is a polite live region |
| ML.4 | yes | `e2e/settings.spec.ts#theHoldIsWhatTheNextAnswerCarries` | `Double the hold` stands for VoiceOver's doubling (E17) |
| ML.6 | yes | `e2e/look.spec.ts#theShellMeetsTheFloors` | each theme measured (A10.1) |
| ML.7 | no | - | the page has no glass and no second palette: each theme meets the floors as it stands (A10.1) |
| ML.8 | yes | `e2e/fleet.spec.ts#theDashboardMeetsSectionEightsRulesForControlsAndGrey` | its reduced-motion clause |
| ML.9 | no | `e2e/look.spec.ts#noWidthScrollsThePage` | a count of rows on one device; the addendum sets the row's scale (A4.3), and the fit is held at five widths |
| ML.10 | part | `e2e/parity.spec.ts#aShortWindowPutsTheLongPanelBehindItsContextButton`; `john:JF.4` | the layout is held by the short window; the phone's own text size is John's row |
| ML.11 | yes | `e2e/look.spec.ts#noWidthScrollsThePage` | `fits` holds 44 by 44 |
| KM.1 | yes | `e2e/stream.spec.ts#theKeysOfTheStream`; `e2e/keys.spec.ts#aQuestionMarkShowsTheHelpTheMapGenerates`; `e2e/keys.spec.ts#thePaletteFindsAnActionASessionAndAnItemById` | |
| KM.2 | yes | `e2e/dialog.spec.ts` (13); `e2e/chat.spec.ts#theKeysOfAChat` | |
| KM.3, KM.4 | no | - | artefacts of XCTest and of UIKit's focus; Playwright sends a key with its modifiers to the focused element |
| KM.5 | yes | `e2e/parity.spec.ts#tabReachesEveryControlOnEveryScreen` | |
| D.1, D.2 | no | - | no Developer Mode, no Local Network or camera prompt; the push permission is `e2e/push.spec.ts`'s stub and `john:J8.6` |
| D.3 | yes | `e2e/health.spec.ts#pairingASecondBrowserRaisesTheAlarmHere` | no browser approves another (J19): the alarm is what remains (5.5) |
| D.4, D.5 | yes | `e2e/pair.spec.ts#aSecondLinkAsksBeforeItReplaces` | every new pairing wipes (E4) |
| D.6 | part | `e2e/outbox.spec.ts#aQueuedAnswerSurvivesAReloadAndGoesOnce` | file protection is the device's (5.5) |
| D.7 | no | `john:J8.2` | |
| D.8 | part | `e2e/look.spec.ts#theCoverIsOpaqueAndOverEverything` | the page raises no system prompt |
| D.9 | yes | `e2e/positron.spec.ts#noTextOfAPositronItemOutlivesItsScreen`; `e2e/chat-positron.spec.ts#noTextOfAPositronChatOutlivesItsScreen` | the title is `Positron item` in every tab |
| D.10 | yes | `e2e/parity.spec.ts#losingTheFocusAloneCoversNothing` | |
| D.11, D.12 | part | `e2e/parity.spec.ts#everyControlHasANameOnEveryScreen`; `john:JF.1`; `john:JF.2` | |
| D.13 | part | `e2e/parity.spec.ts#tabReachesEveryControlOnEveryScreen`; `john:JF.3` | |
| D.14 | yes | `e2e/dialog.spec.ts` (13); `e2e/chat.spec.ts#theKeysOfAChat`; `e2e/keys.spec.ts#zUndoesOnEveryScreen` | Z stands for Cmd-Z (section 8) |
| D.15 | yes | `e2e/stream.spec.ts#aHeldDigitAnswersOnce`; `e2e/keys.spec.ts#aKeyHeldDownActsOnce` | |
| D.16 | part | `e2e/stream.spec.ts#theKeysOfTheStream`; `e2e/stream.spec.ts#aSwipeAnswersARoutineRowAndOnlyThat` | the paths `keyboard` and `swipe` are held; there is no menu bar |
| D.17, D.18 | no | - | no window of its own (7.8); UIKit's focus |
| D.19 | yes | `e2e/parity.spec.ts#thePinnedPanelCollapsesWhileHeWritesAndKeepsACommandWhole` | |
| D.20, D.21 | no | - | no shake (section 8) |
| D.22 | yes | `e2e/parity.spec.ts#aResizeAcrossTheLayoutsKeepsTheScreen` | |
| D.23 | yes | `e2e/tabs.spec.ts#eachTabHasItsOwnStreamAndItsOwnHolding` | a tab stands for a window (7.8) |
| D.24 | no | - | no transparency setting; a scheme's change is CSS alone |
| D.25 | yes | `e2e/fleet-wide.spec.ts#theInspectorFollowsTheSelectedItem` | |
| D.26 | part | `e2e/stream.spec.ts#aRowsButtonsAndMenuWithoutTouch`; `e2e/parity.spec.ts#selectMarksSeveralNoticesReadInOneCall` | Select is checkboxes; no shift-click picks |
| D.27 | part | `e2e/zzzz-notifier.spec.ts#row14WrongCallsAreRefusedThreeWrongSecretsTripTheBreakerAndTheTerminalClearsIt` | Approve and Revoke are the terminal's (5.5); the breaker's reset is shown there |
| D.27a | yes | `e2e/health.spec.ts#pairingASecondBrowserRaisesTheAlarmHere` | its Acknowledge |
| D.28, D.29, D.30 | no | - | no Face ID (5.5) |
| D.31 | part | `e2e/review.spec.ts#approveNamesTheHeadAndSendsItOnlyAfterTheAnswer`; `e2e/zzzz-review-approve.spec.ts#aChangeIsReviewedAndApprovedAndAnswersGoOn` | no build to approve |
| D.32 | yes | `e2e/parity.spec.ts#aDiffPastItsCapSaysSo`; `e2e/review.spec.ts#eachDiffIsOneTextNode` | |
| D.33 | yes | `e2e/parity.spec.ts#aChatHeraCannotOpenShowsHerLine`; `e2e/parity.spec.ts#thePanesRefusalsShowHerLines`; `e2e/settings.spec.ts#theTimeLogIsAFileMadeInThePage` | the full swipe's trip line is W5-13's unit tests |
| D.34 | yes | `e2e/stream.spec.ts#arrivalsWaitBehindThePillWhileAPointerIsDown`; `e2e/digest.spec.ts#aTapOnAVersionHeraNoLongerHoldsIsRefusedAndTheBarThenReadsChanged`; `e2e/form.spec.ts#aMenuOfSevenShowsFourOnItsBarAndAnswersFromItsSheet` | the row is `FM.1` to `FM.8` again, each of which has its own line |
| D.35 | no | - | no haptics |
| D.36 | yes | `e2e/parity.spec.ts#aLinkIsUnderlined` | |
| D.37 | yes | `e2e/parity.spec.ts#aShortWindowPutsTheLongPanelBehindItsContextButton` | |
| D.38 | no | - | the addendum's measured palette took the accent's place (A2.1, A10.1) |
| D.39 to D.42 | no | - | no window of its own: a tab, with nothing to close or restore (section 8) |
| D.43 | yes | `e2e/parity.spec.ts#escapeGoesBackAtEveryWidth` | the browser's history is one stack at every width (W4) |
| D.44 | yes | `e2e/fleet-wide.spec.ts` (16) | |
| L.1, L.2, L.8, L.9, L.17 to L.20, L.22 to L.28 | no | - | Catalyst, the keychain, signing, guards, the menu bar, windows of its own: none in a browser (5.5; section 8) |
| L.3 | yes | `e2e/harness.spec.ts#aHiddenPageStopsItsStream`; `e2e/tabs.spec.ts#theDeviceIsInFrontWhileAnyTabIsVisible`; `e2e/parity.spec.ts#losingTheFocusAloneCoversNothing` | visibility is the one phase a page has |
| L.4 | yes | `e2e/positron.spec.ts#hidingThePageCoversItAndDropsTheText` | |
| L.5 | yes | `e2e/parity.spec.ts#aPageOpenedHiddenAsksForNoTextAndIsNotInFront` | |
| L.6 | part | `e2e/tabs.spec.ts#theDeviceIsInFrontWhileAnyTabIsVisible` | a key as a touch is W2-15's unit tests |
| L.7 | yes | `e2e/stream.spec.ts#aHeldDigitAnswersOnce`; `e2e/keys.spec.ts#slashReachesTheSearchOfTheListInFront`; `e2e/keys.spec.ts#zUndoesOnEveryScreen` | |
| L.10 | yes | `e2e/look.spec.ts#noWidthScrollsThePage`; `e2e/parity.spec.ts#aResizeAcrossTheLayoutsKeepsTheScreen` | |
| L.11 | yes | `e2e/item.spec.ts#aLinkToAnItemThePageDoesNotHoldIsReadByItsTag` | |
| L.12 | yes | `e2e/positron.spec.ts#noTextOfAPositronItemOutlivesItsScreen` | |
| L.13 | yes | `e2e/look.spec.ts#theCoverIsOpaqueAndOverEverything` | |
| L.14 | yes | `e2e/pair.spec.ts#pastedTextIsALinkACodeOrNeither` | |
| L.15 | yes | `e2e/settings.spec.ts#theDeviceListIsReadOnly` | a browser's name is the terminal's `--name` |
| L.16 | no | `john:JF.5` | no prompt at pairing; the badge is John's row |
| L.21 | no | `john:JF.6` | no end-to-end test: a browser's clock moved ten minutes puts every signature outside hera's 60 s; the rule is W2-19's unit tests |
| G2B.1 | yes | `e2e/fleet.spec.ts` (2) | |
| G2B.2 | yes | `e2e/parity.spec.ts#herasLogReadsOnlyTheRowsOnScreenAndNoneTwiceInAMinute` | |
| G2B.3, G2B.4, G2B.5 | yes | `e2e/fleet.spec.ts` (4); `e2e/fleet-stale.spec.ts` (5); `e2e/fleet-stale.spec.ts` (6) | one each |
| G2B.6 | yes | `e2e/zzzz-restart.spec.ts#aRestartedGatewayBringsAFreshSnapshot` | |
| G2B.7 | yes | `e2e/fleet-detail.spec.ts` (12); `e2e/fleet-detail.spec.ts` (11) | |
| G2B.8 | yes | `e2e/zzzzz-gateway-log.spec.ts#theLogHoldsNoWordOfAPositronSessionOrOfASearch` | |
| G2B.9 | yes | `e2e/zzzzz-gateway-log.spec.ts#noLoopFailedAndNothingFailedToShape`; `e2e/health.spec.ts#healthDrawsTheSnapshotAsHeraServedIt` | |
| G2C.0 | yes | `e2e/zzzz-notifier.spec.ts#step1TheNotifierIsOnForThePhoneAndPostsNothingForWhatStood` | |
| G2C.1 | yes | `e2e/zzzz-notifier.spec.ts#row1ACardsLinkIsAPageOfThisOriginAndItsAnswerReadsFromTheIPhone`; `e2e/zzzz-notifier.spec.ts#theCardsLinkOpensItsItemAndLaterItsSettledBar` | |
| G2C.2 | yes | `e2e/zzzz-notifier.spec.ts#row2ARiskyAnswerWaitsForTheUnlock` | |
| G2C.3, G2C.4 | yes | `e2e/zzzz-notifier.spec.ts#rows3And4LaterPostsNothingAndTheWatchAnswers` | |
| G2C.5 | yes | `e2e/zzzz-notifier.spec.ts#row5APaneAnswerWithdrawsTheCardAndTheRow` | |
| G2C.6, G2C.7 | yes | `e2e/zzzz-notifier.spec.ts#rows6And7AVoidedAndAUsedNonceAreRefused` | |
| G2C.8 | part | `e2e/zz-steward.spec.ts#theStewardsQuestionFromMoreToApplied`; `gateway/tests/test_e2e_ha.py` | asked once for a fleet: the page's half and the card's half are held apart |
| G2C.9 | yes | `e2e/zzzz-notifier.spec.ts#row9WhileAnswersArePausedBothSaySo` | |
| G2C.10, G2C.11 | yes | `e2e/zzzz-notifier.spec.ts#rows10And11AnOutageSaysSoAndARestartCountsWhatWasUnsent`; `e2e/parity.spec.ts#theFreshnessLineSaysWhatTheNotifierSays` | |
| G2C.12 | part | `e2e/parity.spec.ts#theFreshnessLineSaysWhatTheNotifierSays`; `gateway/tests/test_policy.py` | the day's count is staged on the page (decision 7) |
| G2C.13 | yes | `e2e/zzzz-notifier.spec.ts#row13AReportShowsAsANoticeAndInTheLine` | |
| G2C.14 | yes | `e2e/zzzz-notifier.spec.ts#row14WrongCallsAreRefusedThreeWrongSecretsTripTheBreakerAndTheTerminalClearsIt` | the reset is the terminal's (E10) |
| G2C.15 | no | `gateway/tests/test_ha_intake.py` | the gateway's alone: nothing shows on the page |
| G2C.16 | yes | `e2e/zzzz-notifier.spec.ts#row16RevokingThePhoneEndsThePath` | |
| G2D.0 | yes | `e2e/stream.spec.ts#theFixtureStreamShowsAfterPairing` | |
| G2D.1, G2D.2, G2D.3 | yes | `e2e/phase2d.spec.ts` (9); `e2e/phase2d.spec.ts` (11); `e2e/phase2d.spec.ts` (12) | one each; the steward's accepted answer is `e2e/zz-steward.spec.ts#theStewardsQuestionFromMoreToApplied` |
| G2D.4, G2D.9 | no | `gateway/tests/test_e2e_2d.py` | the gateway's alone: `report` at the terminal, and a declaration that never shows |
| G2D.5 | yes | `e2e/phase2d.spec.ts` (2); `e2e/phase2d.spec.ts` (4) | |
| G2D.6 | yes | `e2e/phase2d.spec.ts` (7); `e2e/zzzz-notifier.spec.ts#g2dRow6ADeclaredChatsCardTakesAReply` | |
| G2D.7, G2D.8 | yes | `e2e/phase2d.spec.ts` (8); `e2e/phase2d.spec.ts` (6) | one each |
| GHO.1 to GHO.4 | yes | `e2e/zzz-handover-rows.spec.ts` (1), (2), (3), (4) | row 2's test holds rows 2 and 3 |
| GHO.5 | yes | `e2e/zzzzz-gateway-log.spec.ts#theHandoversHeldLinesHoldIdsAlone` | |
| GHO.6, GHO.7 | yes | `e2e/zzz-handover-rows.spec.ts` (6), (7) | |

- [ ] **Step 1: Write the failing tests.** `test/parity.test.ts`:

```ts
it("everyRunbookRowHasItsLineOnceAndInOrder", () => {
  // the ids of PARITY.md's first cells equal IDS, the list of 199 built in the test from the ranges above, in that order
});
it("everyHeldByNamesSomethingThatExists", () => {
  // an entry "e2e/x.spec.ts#title" or "test/x.test.ts#title": the file exists under web/ and webTitles(its text) holds the title;
  // "gateway/tests/x.py": the file exists from the root; "john:<id>": README.md holds a table row whose first cell is `<id>`;
  // any other form fails (Review Focus 2)
});
it("aRowThatAppliesIsHeldAndARowThatDoesNotSaysWhy", () => {
  // yes: at least one entry that is not john:; part: at least one entry and a note; no: a note of 20 characters or more
});
it("noRowIsHeldOnlyByASkippedTest", () => {
  // for each e2e entry, the spec's text does not call test.skip( or test.fixme( with that title as its first argument
});
```

- [ ] **Step 2: Run** `npm test -- test/parity.test.ts`. Expected: FAIL (no `test/PARITY.md`).
- [ ] **Step 3: Write `test/PARITY.md`** from the table, one line an id, and correct it to the tests as built until the tests pass.
- [ ] **Step 4: Run** `npm test`. Expected: PASS. Then prove the second test once: change one title in the file by a letter, see it fail naming the row, and put it back.
- [ ] **Step 5: Commit**: subject `web: the parity table: every row of the native runbooks with the test that holds it or why it has none, held by a test`; paths `web/test/PARITY.md web/test/parity.test.ts` (and `web/e2e/parity.spec.ts` if a row was added to it). The result gives the counts of `yes`, `part` and `no`, and every row whose test was named otherwise than this plan names it.

### Task 12: The two requests for the production name (12.3; documents only)

**Files:**
- Create: `docs/requests/2026-11-17-production-route-hera.md`, `docs/requests/2026-11-17-production-vhost-vulcan.md`
- Modify: `gateway/README.md` (one sentence)

**Interfaces:**
- Consumes: the two staging requests beside them, `docs/requests/2026-11-16-staging-route-hera.md` and `-staging-vhost-vulcan.md`, whose form and section numbers these follow; the design's section 4, 10.1, 12.3, 15 and Appendix A; `gateway/README.md`, "The web mode" ("What the two proxies must preserve", "The listener's own name", "A page in a browser on hera").
- Produces: two documents that the coordinator sends as they stand, each whole for a reader who knows nix and nginx and nothing of this project and cannot open this repository. The placeholders: `<P_gw>`, the packaged gateway's loopback port; `<P_route>`, the port of hera's route, the same text in both files; `<HA_addr>`, the address from which Home Assistant's calls reach Vulcan's nginx, in the Vulcan file alone. No other address appears, and `127.0.0.1` only in the `Host` value below.

The red step's place is taken by Step 1's check.

- [ ] **Step 1: Write the check and see it fail.**

```sh
cd /Users/johnw/Products/agent-inbox-web
H=docs/requests/2026-11-17-production-route-hera.md; V=docs/requests/2026-11-17-production-vhost-vulcan.md
for f in "$H" "$V"; do
  test -s "$f" || { echo "missing: $f"; continue; }
  grep -nE '[0-9]{1,3}(\.[0-9]{1,3}){3}' "$f" | grep -v '127\.0\.0\.1:<P_gw>' && echo "an address in $f"
  LC_ALL=C grep -n -P '[^\x00-\x7F]' "$f" && echo "non-ASCII in $f"
  grep -c '<P_route>' "$f"; grep -c 'inbox-dev' "$f"
done
grep -c '<P_gw>' "$H"; grep -c 'Host' "$H"; grep -c '127\.0\.0\.1:<P_gw>' "$H"
grep -c 'allow <HA_addr>;' "$V"
awk '/locations\."\/v1\/ha\/"/,/^  };/' "$V" | grep -c -e 'proxyPass' -e 'allow <HA_addr>;' -e 'deny all;'
awk '/locations\."\/v1\/ha\/"/,/^  };/' "$V" | grep -A1 'allow <HA_addr>;' | grep -c 'deny all;'
grep -c 'production-route-hera\|production-vhost-vulcan' gateway/README.md
```

Expected now: `missing:` twice and `0` for the last line. Expected after Steps 2 to 4: no `missing`, no `an address`, no `non-ASCII`; `<P_route>` at least 3 times in each file; `<P_gw>` at least 3 times and `Host` and its value at least once in hera's; `allow <HA_addr>;` exactly `1`; the three lines of the `/v1/ha/` location counted `3`; the `deny all;` directly after the `allow` counted `1`; the README's count `2`. `inbox-dev` may appear only where a file says what is not asked or what stands already.

- [ ] **Step 2: Write `docs/requests/2026-11-17-production-route-hera.md`**, to the session that owns nix-config. Its sections, numbered as staging's, each holding exactly these facts:
  1. **What is asked.** One more route of `johnw.omlxProxy` on hera, for the production name of the agent inbox, with the two settings the staging route was given. Nothing is switched but by John.
  2. **Background.** The gateway is John's service on hera, packaged by this same session from the brief `docs/packaging-nix.md` (a request of its own); in production it listens with plain HTTP on hera's loopback at `<P_gw>`; John's browsers, and Home Assistant's two calls, reach it as `https://inbox.vulcan.lan`, a vhost on Vulcan that proxies to `https://hera.lan:<P_route>`; every API request is signed over its raw path and raw query; the page's stream is one long response.
  3. **The route**, beside staging's: `{ path = "/inbox"; port = <P_gw>; origin = <P_route>; }`. Both ports are this session's to choose and to report back: `<P_gw>` free on hera's loopback, none of 7444, 7445 and 7446, which development uses, and the same number as `port` in the packaged gateway's `gateway.toml` (7443 is the gateway's default and may stand); `<P_route>` free on hera's listen addresses and distinct from every route's `port` and `origin`. No `rewritePaths`.
  4. **The route's two settings**, as the staging route has them since its own request, by whatever names the module gave them: its server admits Vulcan's address alone, and writes no access log; each with its one-sentence reason from staging's file.
  5. **What the route must preserve**, as `- [ ]` rows: the request target byte for byte; the three signature headers and the body; no buffering, and no read or send timeout under 3600 s; `X-Forwarded-For $proxy_add_x_forwarded_for` kept; **`Host` set to `127.0.0.1:<P_gw>`**, as the module sets it for every origin server, because the gateway answers 404 to every request under any other `Host`, the page's own name included; no `add_header`; plain HTTP to loopback `<P_gw>`, which answers 502 while the gateway is not running.
  6. **What is not asked**: anything of the staging route, which stands; a certificate (the fact about hera's certificate, repeated: issued by hand, in no renewal list, ending on 2027-08-21); anything on Vulcan; the gateway's package and unit.
  7. **What John must switch**: he reviews and switches hera himself; `<P_route>` goes to the coordinator for the Vulcan vhost; Vulcan's address as hera sees it goes into the production `gateway.toml`'s `forwarders`, by his hand. No address is written in the file.
  8. **How it is checked after the switch**, four rows: from Vulcan, `curl -s https://hera.lan:<P_route>/v1/sync` prints a refusal whose `code` is `signature_missing` while the gateway runs, and nginx's 502 otherwise; from any other peer of hera's list the route's server refuses the connection; the route's server wrote no access log line for either; on hera, `curl -s -H 'Host: inbox.vulcan.lan' http://127.0.0.1:<P_gw>/pair` prints the refusal `not_found`, which shows why the route must send the loopback `Host`.
- [ ] **Step 3: Write `docs/requests/2026-11-17-production-vhost-vulcan.md`**, to the session that owns Vulcan's NixOS repository. Its sections:
  1. **What is asked.** A vhost `inbox.vulcan.lan`, beside staging's and after its pattern, with its place in the renewal list, a blackbox target and the ports line. The certificate and the DNS record are John's acts.
  2. **Background**, as the other file's, from Vulcan's side, with the sentence that Home Assistant, which runs on Vulcan, calls two paths of this name.
  3. **The vhost**, as nix: staging's block with the name `inbox`, the upstream `https://hera.lan:<P_route>`, and this location in the place of staging's `deny all`:

     ```nix
       locations."/v1/ha/" = {
         proxyPass = "https://hera.lan:<P_route>";
         recommendedProxySettings = false;
         extraConfig = ''
           allow <HA_addr>;
           deny all;
           # the same proxy lines as the location "/": nginx inherits no proxy_pass, and a location
           # that sets one proxy_set_header inherits none of the server's
         '';
       };
     ```

     with every proxy line of the location `/` written out in it, the whole vhost flush left as staging's is, so that this location ends with a line of two spaces and `};`, and the text `allow <HA_addr>;` nowhere else in the file. The whys after the block: `<HA_addr>` is what nginx's `$remote_addr` reads when Home Assistant's `rest_command` calls this name, which this session determines, since Home Assistant is served from Vulcan itself, and reports back, because hera's `gateway.toml` must name the same address as `ha_host`; every other address is refused there, since three calls with a wrong secret pause every answer of John's until he resets a breaker at hera's terminal; `X-Forwarded-For $remote_addr` on this location too, since the gateway compares that address with `ha_host`.
  4. **With it**: the name in `DOMAINS` of `certs/renew-nginx-certs.sh`; the module's import if it is a module of its own; a blackbox HTTPS target on `https://inbox.vulcan.lan/pair` that expects 200, which reads down until John's switch-over starts the packaged gateway, so that when the target goes in is this session's and John's to settle; a line in `docs/ports.txt`.
  5. **What the vhost must preserve**, as `- [ ]` rows: staging's seven, and `/v1/ha/` open to Home Assistant's address alone.
  6. **John's acts, and their order**: the certificate, `sudo /etc/nixos/certs/renew-certificate.sh "inbox.vulcan.lan" -o /var/lib/nginx-certs -d 365 --owner nginx:nginx`, never an assistant's to run and done before the switch; the DNS record, unless a wildcard answers; his word, and the switch; that Home Assistant's host trusts the root for `rest_command`. The devices trust the root already, for staging.
  7. **How it is checked after the switch**: `curl -sI https://inbox.vulcan.lan/pair` shows the gateway's `Content-Security-Policy` and `Strict-Transport-Security: max-age=31536000` and no header of nginx's making beside the usual; `curl -s https://inbox.vulcan.lan/v1/sync` prints `signature_missing`; from a machine that is not Home Assistant's, `curl -s -o /dev/null -w '%{http_code}' -X POST https://inbox.vulcan.lan/v1/ha/answer` prints 403. That Home Assistant's own calls pass is seen at John's switch-over, by a real card's tap, and is not probed: a call without the secret counts toward the breaker.
  8. **What is not asked**: anything of the staging vhost, which stands; anything on hera.
- [ ] **Step 4: `gateway/README.md`**, "What the two proxies must preserve": the clause "production's to follow as files of their own" becomes a clause that names the two files by their paths.
- [ ] **Step 5: Run** Step 1's check. Expected: as Step 1 says. Then read each file once as its reader: every term it uses is explained in it or is nix's or nginx's own.
- [ ] **Step 6: Commit**: subject `docs: the two requests for the production name, hera's route and Vulcan's vhost`; paths `docs/requests/2026-11-17-production-route-hera.md docs/requests/2026-11-17-production-vhost-vulcan.md gateway/README.md`.

### Task 13: The packaging brief brought up to date for the web mode (12.3; documents only)

**Files:**
- Modify: `docs/packaging-nix.md`

**Interfaces:**
- Consumes: the brief as it stands; 12.3's table; the design's 9.3, 10.2, 12.1, 12.2, section 14, section 15 acts 9 to 17, and A.6; the code and READMEs as built, which are the authority for every fact written: `gateway/agent_inbox/config.py` (`KEYS`, the web keys, `push_contact`, the VAPID key's service name and form), `gateway/agent_inbox/store.py` (`SCHEMA_VERSION`), `gateway/agent_inbox/health.py` (`COMMIT_ENV`), `gateway/README.md` ("State and `gateway.toml`", "The web mode", "Web push"), `web/package.json`, `web/.npmrc`. Where the built behaviour differs from this task's words, the brief says what was built and the result names the difference.
- Produces: the brief that the nix session packages from. What changes, section by section:
  - **The head.** Revised for the web mode on the day of the task, at the worktree's commit. One paragraph on line numbers: sections 1.2, 1.3, 1.5, 5, 6's stop order, 8 and "Where the README and the code disagreed" keep the line numbers of commit 13bd448, read with `git show 13bd448:<path>`; every revised part cites a file and a heading (decision 10). The sentence that the Swift app is not packaged gains: and it leaves main with the archive, at the tag `native-final` (section 14).
  - **"Things to know"** gains three: the gateway is packaged in the web mode, `listen = "loopback"`, one plain listener on hera's loopback behind hera's nginx and Vulcan's, and in no other mode; the page it serves is a second derivation, the bundle; the repository is private (section 7).
  - **1.2** gains: `cryptography` also encrypts and signs web push, and aiohttp's client makes the one outbound call, HTTPS to the push services' hosts (`fcm.googleapis.com`, `updates.push.services.mozilla.com`, and hosts ending `.push.apple.com` or `.notify.windows.com`), verified by the interpreter's default certificate authorities.
  - **1.4** `gateway.commit`: the unit sets `AGENT_INBOX_COMMIT` to the input's commit, 40 lowercase hex, which the gateway reads once a process before it asks git; a value out of that form is ignored and logged as `health.commit_ignored`.
  - **1.5** gains a fourth suite, the client's: from `web/`, `npm test` (Vitest, Node 22, the lockfile's packages, no network, no browser), which a check may run; and that `npm run e2e` is never a check's: it needs browsers, tmux and the conductor.
  - **2.1** `EnvironmentVariables` gains `AGENT_INBOX_COMMIT`; the sentence that the repository's own plist, which a test pins key for key, stays as it is and the nix unit is a second rendering with that one variable more.
  - **2.2** is rewritten as "The listener": `listen = "loopback"`; one plain HTTP listener on `127.0.0.1` at `port`; `lan` and `wg` neither required nor read; no TLS identity; the gateway serves a request only under the `Host` `127.0.0.1:<port>`; a port that cannot be bound fails the start at once. The two TLS listeners and the retry of an address not yet held are no longer described.
  - **2.4** the checks become: `server.listening` once, with `loopback`; `lsof -nP -iTCP:<port> -sTCP:LISTEN` lists `127.0.0.1` alone; after John's switch, health's `web.bundle` equals the bundle derivation's `build.json`, and `proxy` reads `ok`.
  - **3** the files: no `tls/` directory in `loopback` mode; `gateway.toml`'s keys as `config.KEYS` counts them, with a table of the five the web mode adds (`listen`, `origin`, `web_root`, `forwarders`, `push_contact`), each with its production value's form and whose it is: `origin` is `https://inbox.vulcan.lan`; `web_root` is the bundle's directory; `forwarders` is Vulcan's address as hera sees it, John's to write; `push_contact` is John's private address, never in the store or the repository, and push is off without it. The rows `builds/` and `refresh/` are marked as the native app's, leaving with the archive. **Secrets** gains the third keychain item, `agent-inbox-vapid-key`: its form as built, made by `agent-inbox vapid new`, which prints it for John to store with `security add-generic-password ... -T /usr/bin/security`; read once at each start, and only while `push_contact` is set; a key that cannot be read then stops the start; a new key voids every subscription.
  - **`web_root` must be the bundle's own directory, or one link to it** (Review Focus 5): the gateway reads a file only where it lies under the bundle's root, so a directory whose entries are each a link into the store, as a profile's merged `share/` is, is refused at the start with `index.html is not a file of the bundle`. The bundle derivation's output path itself is the value.
  - **4** John's acts gain the switch-over's, the design's acts 9 to 17 in their order, each in a line; "approving a second device" goes (the terminal confirms every browser, with the factor twice); the first start stays his.
  - **6** the schema version as `store.py` has it, with the two steps the web mode added; the rest stands.
  - **7** is rewritten. The source is private on GitHub (John, J18). **John's choice**, marked as his and not made here, with both forms written out and what each costs: `github:jwiegley/agent-inbox` with a token in nix's `access-tokens` on each host that fetches it (a secret on hera, and on any host that builds `inbox-declare`); or `git+ssh://git@github.com/jwiegley/agent-inbox.git`, which needs his SSH key at every fetch and so cannot be fetched by a build user or unattended. Either way `flake = false` and a pinned commit. The derivations are two. The gateway's, as before. The bundle's, after A.6: `buildNpmPackage` over `web/` (`sourceRoot`), `npmDepsHash` from `web/package-lock.json`, `npmFlags = [ "--ignore-scripts" ]`, Node 22, the build phase `npm run build` (the type checks, `vite build`, the stamp), the install phase copying `dist/` whole to `$out`, with no network and no test of `e2e/`. The gateway's unit is given the bundle's path as `web_root` by whatever means the new open question settles.
  - **8** the table's ports gain development's 7446, the fake push service; what the unit must not do gains: set `port` to 7446.
  - **9** the refresh LaunchAgent is marked as leaving with the archive (W8): it is not packaged.
  - **10** the checklist gains: the bundle builds with the network off; its output holds `index.html`, `build.json`, `sw.js`, `manifest.webmanifest`, `assets/` and `icons/` as files of its own directory; `build.json`'s `bundle` is 64 lowercase hex; the rendered plist holds `AGENT_INBOX_COMMIT` of 40 hex; nothing in the result holds `push_contact`'s value, an address or a key.
  - **Open questions.** 3 stays. 6 and 13 are marked as closing with the archive. 7 is closed (the variable). 8 reads: the commit pinned first is the one John names after the parity pass. New: John's choice of the fetch's form (section 7); how `web_root` in John's hand-made `gateway.toml` follows a store path that changes with every bundle, given the rule above (a stable link whose target is the bundle's directory itself, made outside the state directory, or the file rendered, which reopens question 1); which certificate authorities the packaged interpreter loads under launchd, which the outbound push call now needs (with question 10); the port `<P_gw>`, which the production route's request asks this same session to choose.

The red step's place is taken by Step 1's check.

- [ ] **Step 1: Write the check and see it fail.**

```sh
cd /Users/johnw/Products/agent-inbox-web
for word in 'listen = "loopback"' 'buildNpmPackage' 'npmDepsHash' '--ignore-scripts' 'web_root' 'forwarders' 'push_contact' \
  'agent-inbox-vapid-key' 'vapid new' 'AGENT_INBOX_COMMIT' 'access-tokens' 'git+ssh://' "John's choice" \
  'index.html is not a file of the bundle' 'native-final' '13bd448' 'inbox.vulcan.lan' '7446'; do
  grep -qF -- "$word" docs/packaging-nix.md || echo "missing: $word"; done
git diff -U0 -- docs/packaging-nix.md | grep '^+' | LC_ALL=C grep -n -P '[^\x00-\x7F]' && echo "non-ASCII in an added line"
git diff -U0 -- docs/packaging-nix.md | grep '^+' | grep -nE '[0-9]{1,3}(\.[0-9]{1,3}){3}' | grep -v '127\.0\.0\.1' && echo "an address in an added line"
git diff -U0 -- docs/packaging-nix.md | grep '^+' | grep -nE 'mailto:[^<]' && echo "a contact address in an added line"
grep -c 'Two TLS listeners' docs/packaging-nix.md
```

Expected now: a `missing:` line for most of the words, and `1` last. Expected after Step 2: nothing but `0`.

- [ ] **Step 2: Revise the brief**, section by section as above, each fact read from the file named before it is written.
- [ ] **Step 3: Run** Step 1's check, then read the brief once as the nix session: no revised section cites a line number, and no sentence describes the two TLS listeners as what is packaged.
- [ ] **Step 4: Commit**: subject `docs: the packaging brief for the web mode: the bundle's derivation, the loopback listener, the new keys and the third secret, the commit's variable, a private source`; paths `docs/packaging-nix.md`.

### Task 14: The contracts gain the words W5 held back for a ruling (documents only)

**Files:**
- Modify: `docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md`, section 11.7 alone

**Interfaces:**
- Consumes: W5's Appendix A (the entries it marks as its own words) and its Task 38; `src/core/lines.ts` as built.
- Produces: C11.7 holding every line the page draws. W5-38 wrote these only "as the coordinator ruled"; where a ruling came and W5-38 wrote them, this task finds them there and changes nothing.

- [ ] **Step 1: Run the check.**

```sh
cd /Users/johnw/Products/agent-inbox-web && F=docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md &&
for line in 'Reload and lose the Positron draft?' "Web push is blocked for this site in the browser's settings" \
  "Reset it at hera's terminal: agent-inbox breaker reset" "Install: Add to Home Screen, Add to Dock, or the browser's Install"; do
  printf '%s %s\n' "$(grep -c -F -- "$line" "$F")" "$(grep -c -F -- "$line" web/src/core/lines.ts)"; done
```

Each line prints two counts: the contracts', then `lines.ts`'s. A line with `1` or more first is there already. A line with `0` twice is not built under these words: read `lines.ts` for the member W5's Appendix A names and take its text as built.

- [ ] **Step 2: Write the bullets that are missing**, in C11.7 after the bullets W5-38 added, each in that list's form (a backticked line and a note ending `;`), in the words `lines.ts` holds, its note saying where the page draws it and ending "(the web client's own words; the coordinator's to reverse)". The health view's labels `Proxy`, `Web push` and `Home Assistant` and the value `{state} \u00B7 {n} browsers` join as one bullet where they are missing, written with the file's own middle dot. Nothing else of the file changes. Where every line was there already, the task ends here with no commit, and says so.
- [ ] **Step 3: Run** Step 1's check (no first count of `0` for a line that `lines.ts` holds), then the gateway's `-m 'not hera'` suite, which reads the contracts. Expected: PASS.
- [ ] **Step 4: Commit**: subject `contracts: C11.7 gains the web client's own words that waited for a ruling, as built`; paths `docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md`.

### Task 15: The acceptance run: one script, one summary, and the phase's record

**Files:**
- Create: `scripts/acceptance.sh`, `scripts/acceptance-summary.mjs`
- Test: `test/acceptance.test.ts`
- Modify: `README.md`

**Interfaces:**
- Consumes: every task above; `scripts/e2e.sh` (F22); `test/PARITY.md` and `webTitles`; Playwright's JSON reporter (`--reporter=list,json`, its file named by `PLAYWRIGHT_JSON_OUTPUT_NAME`).
- Produces:
  - `scripts/acceptance.sh`, whole:

```sh
#!/bin/sh
# The parity pass's acceptance run (the design's section 13, W7): every suite, once, each step's log and status kept.
# It reaches nothing but loopback, and nix's cache for the browsers. Run it with the coordinator's word.
set -u
cd "$(dirname "$0")/.."
: "${AGENT_INBOX_DIALOG_COMMIT:?name the commit of the approved router copy}"
[ "${INBOX_E2E_NO_WEBKIT:-}" = 1 ] && { echo "acceptance: INBOX_E2E_NO_WEBKIT is set; an acceptance run has four projects" >&2; exit 2; }
for port in 7445 7446; do
  if lsof -nP -iTCP:$port -sTCP:LISTEN >/dev/null 2>&1; then echo "acceptance: port $port is in use on hera" >&2; exit 2; fi
done
out=test-results/acceptance; rm -rf "$out"; mkdir -p "$out"
root=$(cd .. && pwd); py="$root/gateway/.venv/bin/python"
git -C "$root" rev-parse HEAD > "$out/commit"; git -C "$root" status --short > "$out/dirty"
step() { name=$1; shift; "$@" > "$out/$name.log" 2>&1; echo "$name $?" >> "$out/steps"; }
step vitest npm test
step build npm run build
step pytest sh -c "cd '$root/gateway' && '$py' -m pytest -W error -q -m 'not hera'"
step pytest-hera sh -c "cd '$root/gateway' && '$py' -m pytest -W error -q -m hera"
step ha sh -c "cd '$root' && '$py' -I -m unittest discover -s homeassistant/tests -q"
PLAYWRIGHT_JSON_OUTPUT_NAME="$out/e2e.json" step e2e npm run e2e -- --reporter=list,json
pgrep -f 'aiw-' > "$out/left" 2>/dev/null
node scripts/acceptance-summary.mjs "$out"
```

  - `scripts/acceptance-summary.mjs`, also run as above, when it writes `<out>/summary.json`, prints the summary's table and exits 0 only when `green`:
    - `summarize(input: { steps: Record<string, number>; report: PlaywrightJson | null; parity: { row: string; e2e: { file: string; title: string }[] }[]; dirty: string; left: string }): Summary`.
    - `Summary = { steps: Record<string, number>; projects: Record<string, { passed: number; failed: number; skipped: number }>; failed: { project: string; file: string; title: string }[]; paritySkipped: string[]; order: string | null; dirty: boolean; left: boolean; green: boolean }`.
    - A test of the report counts by its last result's status in a project: `passed`; `failed` or `timedOut` or `interrupted` as failed; `skipped`.
    - `paritySkipped`: each row whose `e2e` entries are, every one, skipped or absent in every project of the report.
    - `order`: in `chromium-desktop`, by each file's earliest start time, the files whose names begin `zz` started after every other file, and in the order of their names; `null` when so, else the first file out of place.
    - `green`: the six steps `vitest`, `build`, `pytest`, `pytest-hera`, `ha` and `e2e` are all there with status 0; the report's projects are exactly the four, each with `passed` above 0 and `failed` 0; `paritySkipped` is empty; `order` is `null`; `dirty` and `left` are false (the tree was clean and no process of the run was left).
  - `README.md`: "The parity pass" and "Acceptance run".

- [ ] **Step 1: Write the failing tests.** `test/acceptance.test.ts`, each over a small report built in the test in Playwright's JSON form (`{ config: { projects: [{ name }] }, suites: [{ file, specs: [{ title, tests: [{ projectName, results: [{ status, startTime }] }] }], suites: [...] }] }`), with nested suites in one of them:
  - `aWholeGreenRunIsGreen`: four projects, each with two passed tests, and a third test, a parity row's, passed in the two desktop projects and skipped in the two phone ones; the six steps 0: `green` is true, `projects["webkit-phone"]` is `{ passed: 2, failed: 0, skipped: 1 }` and `projects["chromium-desktop"]` is `{ passed: 3, failed: 0, skipped: 0 }`.
  - `aRunWithoutFourProjectsIsNotGreen` (Review Focus 3): the same with the two WebKit projects absent; and with one present whose every test was skipped.
  - `anyFailedStepIsNotGreen`: each of the six steps in turn with status 1, and with the step missing from `steps`; a `report` of `null`.
  - `aFailedOrTimedOutTestIsNamed`: one test `timedOut` in `chromium-phone`: `failed` holds it with its project, file and title, and `green` is false.
  - `aParityRowWhoseTestsAllSkippedIsNotGreen` (Review Focus 2): a row with two entries, both skipped in all four projects: `paritySkipped` is `[<its id>]`; with one of them passed in one project: `[]`.
  - `theLastSpecsMustHaveRunLastAndInOrder` (Review Focus 3): `zzzz-notifier.spec.ts` starting before `stream.spec.ts` in `chromium-desktop`: `order` is `e2e/zzzz-notifier.spec.ts`; `zzzzz-gateway-log.spec.ts` before `zzzz-restart.spec.ts`: `order` names it.
  - `aDirtyTreeOrAProcessLeftIsNotGreen`: `dirty` `" M web/src/x.ts\n"`; `left` `"4242\n"`.
- [ ] **Step 2: Run** `npm test -- test/acceptance.test.ts`. Expected: FAIL (no `scripts/acceptance-summary.mjs`).
- [ ] **Step 3: Implement** the summary and write the script as given. `npm test`. Expected: PASS.
- [ ] **Step 4: Commit the tool**: subject `web: the acceptance run's script and its summary, green only when every suite ran whole`; paths `web/scripts/acceptance.sh web/scripts/acceptance-summary.mjs web/test/acceptance.test.ts`.
- [ ] **Step 5: Run it**, with the coordinator's word, on a clean tree: `cd /Users/johnw/Products/agent-inbox-web/web && AGENT_INBOX_DIALOG_COMMIT=<id> sh scripts/acceptance.sh`. Expected: the summary's table, `green: true`, exit 0. A run that is not green is not recorded: its `summary.json`, the failed tests and the last 30 lines of each failed step's log go into the task's result, and the task stops there for the coordinator. No test is changed, skipped or retried to make a run green.
- [ ] **Step 6: `README.md`** gains, from the green run's `summary.json` and logs:
  - "The parity pass": what W7 added (the ledger's test and its three numbers from Task 4, `test/PARITY.md` and its counts from Task 11, the specs of Tasks 5 to 9, the two requests and the brief by their paths); "What W7 leaves", which is this plan's "What stays open" and, for W8, the archive, where `test/ledger/swift-tests.json` is what remains of the Swift tests' names.
  - "Acceptance run": the date; the commit (`test-results/acceptance/commit`); the router copy's commit; Playwright's version and each engine's, as the report gives them; a table `| Suite | Passed | Failed | Skipped |` with one row for each of Vitest, the gateway's suite, the fixture fleet's, the package's, and each of the four projects; under it every test skipped in all four projects, with the reason its `test.skip` gives; the run's length; and the command.
- [ ] **Step 7: Commit the record**: subject `web: the parity pass's acceptance run recorded: every suite green in four projects`; paths `web/README.md`.

---

## What this plan needs of the earlier plans, and what it changes in them

- **Nothing must change in an earlier plan for this one to be built.** Three things it changes itself, each in the task named: F22's teardown stops the gateway that the environment file names when the teardown runs (Task 5, as W3's row X8 did for the loop); `playwright.config.ts`'s projects are put in the order the `zz` specs assume, if they are in another (Task 5); the earlier plans' sections of John's rows in `README.md` each become one sentence that points at the one table (Task 10).
- **It stands on GN's Part D.** Tasks 5, 6 and 9 need `dev-fleet menu dev-menu --form`, `--seven` and `dev-fleet review`; Task 8 needs GN's Task 4 (the iPhone is any active device) and its links from `origin`. If the gateway branch merged into this one lacks any, the task that needs it stops and reports.
- **W5's Task 38 and this plan's Task 14** edit the same section of the contracts; Task 14 runs after it and adds only what it finds missing.

## Self-review

Run against the design, the addendum, the eight plans this one follows, both READMEs' runbooks and the brief after the plan was written; what it found was fixed in place.

1. **Spec coverage.** Section 13's W7 row has four deliverables and three done-conditions. "The port ledger complete": Tasks 1 to 4, done when `test/ledger.test.ts` finds nothing and no cell reads `part`. "Every row of the native runbooks that still applies, in Playwright": the table of Task 11 over 199 rows, with Tasks 6 to 9 for the rows that had no test, done when `test/parity.test.ts` passes. "The two requests for the production name and the packaging brief (12.3)": Tasks 12 and 13, each row of 12.3's two tables placed (the vhost's and the route's asks in Task 12; the brief's sections 1 and 7, 2.2, 3, 4, 7, 9 and its open questions in Task 13). "An acceptance run recorded in `web/README.md`": Task 15. "The run is green in four projects": Task 15's `green`. "Section 15's staging rows have results": John's, in Task 10's table; no task can make it so, and "What stays open" says what they wait on. What the earlier plans left to W7: every `part` row (Tasks 2 to 4); a form's step and more than four options judged by the gateway (Task 6, W2's decision 5); an approval that hera accepts (Task 9, W5's decision 7); the words held for a ruling (Task 14); "the dashboard's run recorded against staging" and "the acceptance run recorded against staging" (W4's and W5's Appendix B), which this plan reads as John's rows on staging and a run on loopback, since section 11 forbids the other reading; the handover's rows in WebKit (left as built, decision 14); section 13's W6 proof by "the notifier's run against the fake", which no plan before this one ran in a browser (Task 8). Found and fixed while checking: the production route's request needed the `Host` row, which staging's request lacks and the gateway as built requires; the production `/v1/ha/` location needed its own proxy lines; the notifier's run could not name the worker's own device as the iPhone and then revoke it, so a second browser stands for the phone; a spec that restarts the gateway had to be kept out of every project but the last.
2. **Step scan.** Each test step names its tests with their values, or, for the four document tasks, the check's command and its expected output; each code step gives signatures and the rules a signature does not settle (the ten rules of `check`, the method of Tasks 2 to 4, `green`'s five conditions, `order`). A handful of steps send the implementer to a file as built for a name that no Produces block gives (the Context control, the collapsed panel's attribute, the pane's refusal line and its 429 rule, a form's review step, the keys of `dev-fleet tap`'s listing, the log's key for a session); each names the file or the directory. No step says "handle" or "as appropriate". The script of Task 15 and the location block of Task 12 are given whole because their exact text is the decision.
3. **Type consistency.** `Snapshot`, `LedgerRow`, `UiRow`, `LedgerMap` and `Finding` are Task 1's in Tasks 2 to 4; `webTitles` is Task 1's in Tasks 11 and 15. `restartGateway`, `stopGateway`, `startGateway`, `tomlNow`, `startFakeHa`, `withHa`, `phoneProfile`, `standing`, `untilCard`, `tap`, `report`, `haCalls`, `logLines`, `logEvents`, `logText`, `refuse`, `unnamedControls`, `tabStops`, `menuOf`, `settleMenu` and `reviewChange` are Task 5's, spelt one way in Tasks 6 to 9. The parity ids of Task 11 are the ids Task 15 reports as `paritySkipped`, and the `john:` ids are Task 10's. `Summary` is one type in the script, its test and the README's table.
4. **Review Focus.** Each of the five has its test or check by name in the task that owns it: the ledger's in Tasks 1 and 4; a missing or skipped test's in Tasks 11 and 15; a run that was not whole in Task 15; the requests' in Task 12's check; the bundle's in Task 13's.
5. **Proportion.** The design gives W7 one table row and section 12.3; this plan is long by its parity table, which the phase's own definition asks for row by row, and by the notifier's run. It holds no function body: its code blocks are tests, two check scripts, one shell script whose text is the decision, and one nginx location.
