# Agent Inbox Web Client, Phase W5 and the client's part of W6 (History, Health and the router review, Settings, the security checks, the key map and the palette, the installable app, updates, offline, web push in the browser) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Phase W5 of the web client, with the client's part of W6: the History with its search, Mark unread and `D-n undo`; Health with the device's own alarms first, and the router review; Settings; the three checks a device still makes (the audit chain, the answer journal, the roster watch); the whole key map and the command palette; the installable app (manifest, icons, the real service worker), updates that never lose a draft, the offline shell, and web push in the browser, proved in Vitest from the contracts' vectors and the translated Swift cases and in WebKit and Chromium against the development gateway.

**Architecture:** This plan continues `2026-11-16-web-client-foundation.md` ("the foundation", its tasks cited as F1 to F26), `2026-11-17-web-client-stream-and-items.md` ("W2", W2-1 to W2-34), `2026-11-17-web-client-chat.md` ("W3", W3-1 to W3-22) and `2026-11-17-web-client-fleet.md` ("W4", W4-1 to W4-26), is built after them, and builds on their interfaces. It also stands on `2026-11-17-web-client-look.md` ("the look layer", its tasks cited as L-1 to L-18), which is built after the foundation and before W2 and gives every screen its tokens, classes and base components. `web/src/core/security/` ports the Swift package's three checks and runs them on every sync's audit page and roster, with the journal written through the one door every signed request already passes (F14's client). `web/src/core/history/`, `health/`, `settings/`, `side/review.ts`, `app/palette.ts`, `app/update.ts` and `push.ts` are plain TypeScript without the DOM, each taking what it needs of the browser as a port. The service worker is a build entry of its own, `src/sw.ts` over `src/sw/`, which imports nothing of the client but the push payload's check, holds no key, calls no API and caches the build's files alone. `web/src/ui/` stays thin Preact that draws what core's cells hold.

**Tech Stack:** As the foundation pins it, with nothing added: TypeScript 5.9.3 (strict), Vite 7.3.7, Preact 10.29.1 with `@preact/signals` 1.3.4, Vitest 4.1.12, `fake-indexeddb` 6.2.6, `@types/node` 22.19.17, `@playwright/test` 1.64.1 with nixpkgs' browsers; Node 22, whose `node:zlib` draws the icons.

**Spec:** `docs/superpowers/specs/2026-11-16-agent-inbox-web-app-design.md` ("the design"; its sections are cited bare, as 9.2, its requirements as P1 to P10, D1 to D17, E1 to E28; for this plan above all 5.3 to 5.5, 6.1's P8 and P10, 7.2's rows for `security/`, `history/`, `app/` and `push.ts`, 7.3, 7.8, section 8's rows for History, Health, Router review, Settings, the palette and key map, "Update ready; offline" and the table of what the browser cannot do, all of section 9, 10.2, section 11's push testing, 13's W5 and W6 rows); its addendum `docs/superpowers/specs/2026-11-17-agent-inbox-web-look-and-feel.md` ("the addendum", its sections cited with an A: A2.2, A7, A8, A9, A12.2); `docs/superpowers/specs/2026-11-07-agent-inbox-design.md` ("the system design", cited with an S: S5.3, S5.4, S6.6, S11, S12.1, S12.9, S12.10, S13.3); `docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` ("the contracts", `Cn`: C1.5, C2.4, C3.2, C3.3 to C3.5, C4.5, C6.5, C10, C11, C12's vector A1); the gateway's notifications plan, `docs/superpowers/plans/2026-11-17-web-gateway-notifications.md` in the worktree `/Users/johnw/Products/agent-inbox-web-gw` ("the gateway's push plan": C7.10's four calls, the payload, the fake push service); and the native reference `app/AgentInboxCore/Sources/AgentInboxCore` ("Swift", cited by file: `History/`, `Security/`, `Side/ReviewModel.swift`, `App/KeyMap.swift`, `App/PaletteHighlight.swift`, `Measure/`) with its tests `app/AgentInboxCore/Tests/AgentInboxCoreTests` and the views `app/AgentInbox/Views`. The design is the authority; where the Swift reference differs, the design wins and the difference is named in "Where the design and the Swift reference differ".

## Global Constraints

These are the earlier plans', restated, with what this plan adds marked "(W5)".

- **Where.** All work is in the worktree `/Users/johnw/Products/agent-inbox-web`, branch `work/web-app`. Every command starts with `cd /Users/johnw/Products/agent-inbox-web/web` unless it says otherwise. Every path in a Files block is relative to that worktree's `web/`; a commit block names its paths from the worktree's root, so with `web/` before them. If the coordinator names another path, that path stands for this one throughout.
- **TypeScript strict.** `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `verbatimModuleSyntax`. No `any` in `src/`, no `// @ts-ignore`, no `as unknown as` outside the one place F26 names (tests may use it to plant a value the types forbid). The cast `as Shown<` stands in `src/core/item/copies.ts` alone.
- **The dependency list is fixed** (P7, D5, E13). Run-time: `preact` and `@preact/signals`, nothing else. Development: `typescript`, `vite`, `@preact/preset-vite`, `vitest`, `@playwright/test`, `fake-indexeddb`, `@types/node`, nothing else, each pinned exactly. A task that seems to need another package, or another version, is a defect of this plan: stop and report it. No task of this plan runs `npm install`, `npm ci`, `npm update` or `npx`, and none uses the network.
- **Node's types are for tests and tools only.** No file under `src` imports a `node:` module or uses `process` or `Buffer`. `scripts/make-icons.mjs` (Task 17) is a tool: JavaScript with JSDoc types, as `scripts/stamp.mjs` is.
- **No HTML from strings, anywhere** (P1): none of `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `dangerouslySetInnerHTML`, `document.write`, `DOMParser`, `createContextualFragment`, `srcdoc`, `eval`, `new Function`, a string given to `setTimeout` or `setInterval`. No dynamic `import()` (E28). No `style` attribute and no `style` prop: classes only. Nothing is written to `localStorage`, `sessionStorage` or a cookie (7.3). The page requests nothing from another origin (P5).
- **`core/` has no DOM** (7.1). No file under `src/core` imports a bare module specifier or names `document` or `window`; it compiles under `tsconfig.core.json`. What core needs of the browser it takes as an argument, a port.
- **No network in tests or at run time** but loopback to the test's own gateway and, in Task 36, to the fleet's fake push service. Vitest tests reach nothing: `fetch` is the foundation's `ScriptedFetch`.
- **Nothing agent-written in a URL, a title, `history.state` or a store beyond 7.3** (P9, D17). `history.state` holds identifiers of C0.5, the client's own words `view` and `from`, and a screen's own numbers.
- **(W5) One door for a signed request, and the journal stands in it** (5.5, 7.8, S12.9). Only `src/core/net/client.ts` signs and only it calls `fetch` for the page (Task 1's scan). Every id the device signs as an answer or a message is written to the store `journal`, and its transaction has committed, before the request is signed; an id whose write fails is never sent. No flow and no component writes the journal itself.
- **(W5) The service worker** (P8, 9.2). `src/sw.ts` and the files under `src/sw/` import nothing but each other and `src/core/pushPayload.ts`; they never name `indexedDB`, never sign, and never answer or cache a request whose path begins `/v1/`. The worker's cache holds the files `build.json` lists and the index, put at install and at no other time.
- **(W5) The history is memory only** (7.3: the cache never holds history). `HistoryModel` takes no database. The words John types into its search live in the model and in the signed request's query, and nowhere else: not in `location`, `history.state`, the title, a store, a log or a line.
- **(W5) A diff is text** (P1, S12.1). A review's diff reaches the DOM as one text node of a `pre`, through no parser: never Markdown, never a link, never an attribute.
- **(W5) A push is checked before it is shown, and a path before it is opened** (10.2). The worker shows only a payload that `checkPush` took, opens only a path of the two forms `/stream` and `/item/<16 hex>`, and the page that is told a path checks it again.
- **(W5) The look layer's standing rules bind every UI task of this plan** (A12.2). Only the tokens of `tokens.css` and the classes of `base.css`: no colour literal, type size or radius in a sheet of this plan, which holds a screen's layout and its own parts alone. State is an ARIA attribute or `data-<name>="true"`, a tone `data-tone`, never a state class. No `style` attribute, prop or element, and no `.style.` outside `src/ui/viewport.ts`. Every word shown or spoken is a `lines.ts` member, and an icon-only control is a `Button` with a `name`. A field's text is its store's or its model's, and its selection and focus survive a re-render. A control that starts a write passes `busy` to its `Button`, or sets `disabled` and `aria-busy`, in the same handler, before the first await. A time that stands alone is the `Time` component; a time inside a line that C11 or `Lines.swift` composes whole stays in its line. Every control is a `Button`, an anchor, a `.field` or a native control, at least `2.75rem` tall, reachable by Tab. Nothing depends on colour, hover or motion alone. A screen added to the app adds its row to `SCREENS` in `e2e/support/look.ts` in the same task. The page does not scroll: a screen stands in its pane's one `.scroll`, and what is pinned is that scroller's sibling. A sheet is a `SheetShell`, a root's heading a `RootHeading`.
- **Test first.** Each task writes its failing test before its code, with the vector or the translated Swift case named. A policy test is written to pass on the clean project and is proved by a planted violation that the step names and removes.
- **Every line John reads** is a member of `src/core/lines.ts`, and every member is the contracts' C11, the design's own text, or a member of `Lines.swift` carried letter for letter; Appendix A lists every member this plan adds, and marks the nine that are this plan's own words, each the coordinator's to reverse (see "What could not be planned without a decision", 1). No task invents a line beyond them. Lines the gateway composed (`error.reason`, `reason.text`, a receipt's text, a health value) are shown as they stand. The copy rule (F3's `copy.test.ts`) holds for every new file.
- **ASCII only, and no invisible characters, in every file this plan writes**, this plan's own file included: bytes 0x20 to 0x7E and LF, no TAB, no CR. A character outside ASCII that a line or a vector needs is written as an escape (`"\u00B7"` for the middle dot, `"\u2014"` for the dash of an absent value, `"\u2318"`, `"\u21E7"`, `"\u2191"` and `"\u2193"` in the key map's rows). The exceptions are the fixture files copied byte for byte under `test/fixtures/`, the four PNG files of Task 17, and the contracts' file, which Task 38 edits in that file's own characters.
- **Commits** are signed and name their paths, from the worktree's root: the commit block of "Conventions", run whole, as one command, whose last line prints `2`. No push, rebase, reset, stash or amend. Nothing is pushed, landed or activated: that is John's word.
- **Nothing live.** No `launchctl`; nothing under `~/.local/share/agent-inbox`, `~/.local/share/agent-inbox-dev` or `~/.local/state/agent-inbox`; no keychain; no real session; no default tmux server (`TMUX` is unset for every child); no Simulator; nothing on screen; no real push service. Playwright is headless only. Tasks 1 to 28 start no gateway, no fleet and no browser.
- **Models and reports.** Every agent that builds or reviews this plan runs on the model the coordinator names. Implementers write no report file: their structured result is the report.
- **Storage** (7.3). The one database `inbox`, version 1, with the foundation's nine stores, unchanged. (W5) This plan writes the two stores the earlier plans left empty, `journal` and `audit`, and one more record, `reloaded`, in `marks`. It adds no store and no index, and the store `settings` keeps its one record with the eight fields the look layer left it (L-5). The keys: in `journal`, an id, holding `{ kind, at }`; in `audit`, `checkpoint`, `floor`, `verified_at`, `acknowledged` and one `alarm:<id>` for each alarm; in `marks`, `reloaded`, holding `{ bundle, at }`. A pairing's commit and a revocation empty them, as they empty every store (F12's `commitPairing` and `wipeAll`).
- **The signature** (C4). Every request is signed afresh, with the clock's `created` and a new nonce, on every transmission.
- **Tabs** (7.8). The earlier plans built three coordinations: the locks `outbox`, `front` and `pane` with the channel `inbox`. (W5) This plan builds the fourth and last, updates, for which nothing is posted: each tab applies 9.3's test for itself when the controller changes. It posts one message of its own on the channel, `{"t":"settings"}`, after a change of the settings, so that another tab takes the theme and the quick replies at once: a display nicety and no coordination (A2.2, A8), and a tab that misses it is right at its next load. The journal and the alarms need neither, since they are records of the one database.
- **Keys** (section 8). A bare key acts only while no field has focus, never on an automatic repeat (`event.repeat`), and under an open sheet only Escape reaches the screen behind it.
- **Widths** (section 8). Under 700 CSS pixels one column (`one`); 700 to 1,099 the list and the detail (`two`); 1,100 or more the sidebar, the list and the detail (`three`).

## Review Focus

1. **A service worker that caches or serves an API response, or keeps serving an old shell after an update** (a tidy-minded change adds "cache the last sync for speed"; or the worker answers every navigation from its cache, so that John's phone shows last week's bundle for ever): an answer could then be drawn from a stale read, and a fix would never reach the page that holds the key. The worker's classifier leaves every `/v1/` request untouched, nothing is put into its cache after install, and a navigation takes the network's index whenever it answers within 3 s. Tests `anApiRequestIsNeverHandledWhateverItsShape` and `everyPathTheTableDoesNotNameIsLeftToTheNetwork` in Task 18; `nothingIsPutIntoTheCacheAfterInstall`, `aNavigationTakesTheNetworksIndexOverACachedOne` and `anInstallFromAnotherBundlesFilesFails` in Task 19; Playwright's `anApiCallIsNeverServedFromTheCache` in Task 34 and `aNewBundleIsWhatTheNextNavigationLoads` in Task 35.
2. **A tab that reloads for an update and loses a draft or an unsent answer** (John is halfway through a Reply on the phone when the build session rebuilds; or a second tab presses Reload): his words would be gone, or an answer he believes sent would not be. A tab reloads by itself only on the stream's root with no sheet, no hold, no composer text and an empty outbox, at most once for a bundle; any other tab shows `Update ready` and waits for its own Reload, which asks first when a Positron draft would be dropped. Tests `eachThingToLoseKeepsTheTabFromReloading`, `aControllerChangeNeverReloadsATabWithSomethingToLose`, `aTabReloadsByItselfAtMostOnceForABundle` and `reloadAsksBeforeItDropsAPositronDraft` in Task 16; Playwright's `theOtherTabKeepsItsDraftAndReadsUpdateReady` in Task 35.
3. **An answer signed and sent that the journal does not hold, or a journal mismatch that raises no alarm** (the database refuses a write while the phone's storage is full; or a later change adds a write call that builds its own request): a copied key's answers could then hide among John's own, which is the one thing the journal exists to expose. The journal's write commits before the signature is made, a failed write sends nothing, no file but the client signs, and an answer the audit attributes to this device that the journal lacks raises `stranger:<id>`. Tests `anIdIsInTheJournalBeforeItsRequestLeaves` and `anIdTheJournalCouldNotKeepIsNeverSent` in Task 6, each over the six signed writes; the scan `onlyTheClientSignsAndOnlyItFetches` in Task 1; `anAnswerInThisDevicesNameThatItDidNotSignRaisesItsAlarm` and `anAnswerAnotherTabSignedRaisesNone` in Task 7; Playwright's `aStrangersAnswerRaisesTheAlarmInHealth` in Task 32.
4. **A push payload trusted for its path or shown without its shape being checked** (a compromised push relay, or a bug upstream, delivers `{"path":"https://evil.example/login"}` or a payload with no tag): a tap on the card would open an arbitrary page in the installed app's window, under the inbox's name. Nothing of a payload is used before `checkPush` took all of it, a path is one of two exact forms and agrees with the kind and the tag, an unreadable push shows a card of fixed words that opens the stream, and the page checks the path it is told again. Tests `aPayloadIsCheckedKeyByKey`, `aPathOutsideTheTwoFormsIsNeverKept` and `aPathMustAgreeWithItsKindAndItsTag` in Task 20, with `anUnreadablePushStillShowsACardThatOpensTheStream` and `aClickOpensOnlyAPathOfTheTwoForms`; `thePageOpensOnlyAPathOfTheTwoFormsItIsTold` in Task 28; Playwright's `aForgedPayloadShowsTheFixedCardAndItsTapOpensTheStream` in Task 36.
5. **A new device paired elsewhere that raises no alarm on this browser** (someone who learned a pairing code, or John himself on another machine, enrols a browser while this one is closed, hidden or mid-stream): J19 took away every other check that a browser could make of the roster, so this alarm is the only place a pairing John did not make is seen. Every device that reads active in a sync's roster or a `roster` event, and that this browser has not acknowledged, raises `device:<id>` once, kept until Acknowledge, shown first in Health and counted in the freshness line. Tests `aDevicePairedElsewhereRaisesOneAlarmOnThisBrowser`, `aRosterEventOnTheStreamRaisesItToo`, `theAlarmStandsUntilAcknowledgedAndNeverComesBack` and `aDeviceThatWasPendingRaisesItWhenItTurnsActive` in Tasks 5 and 7; `theSecondSegmentCountsTheStandingAlarms` in Task 1; Playwright's `pairingASecondBrowserRaisesTheAlarmHere` in Task 32.

---

## Conventions

The earlier plans' conventions stand; they are restated here because an implementer sees only this plan and their own task.

- **Unit tests**: `cd /Users/johnw/Products/agent-inbox-web/web && npm test -- <path of the test file>`; the whole suite is `npm test`. Vitest runs in Node (`environment: "node"`), with explicit imports (`import { describe, expect, it } from "vitest"`). A test never sleeps for an effect and never uses Vitest's fake timers, which stall `fake-indexeddb`: time is the foundation's `TestClock` (`test/support/clock.ts`), whose `start` is `T0 = 1794090005000` (2026-11-07T22:20:05.000Z), passed in. The zone of every test that reads a clock time is `LA = "America/Los_Angeles"`, where `T0` is 14:20:05 on Saturday 7 November.
- **Type checks and the build**: `npm run build` ends with `stamped <64 hex>`. It type-checks the whole project, then `src/core` and the worker against the library without the DOM, builds, and stamps.
- **End-to-end tests** (Tasks 29 to 36): `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- <spec file>`; one project by `-- --project=<name>`. The four projects are `webkit-phone`, `chromium-phone` (390 by 844, touch, the layout `one`), `webkit-desktop`, `chromium-desktop` (1,440 by 900, no touch, the layout `three`).
- **Test layout**: `test/core/<module>.test.ts` beside the module's path under `src/core`; `test/sw/` for the worker's modules; `test/policy/` for the scans; `test/support/` for helpers; `test/fixtures/` for copied files; `e2e/` for Playwright.
- **Translating a Swift test.** "Translate `<Suite>.<test>`" means: the same inputs and the same expected values, in Vitest, under the Swift test's name, read from the Swift file the task names (`app/AgentInboxCore/Tests/AgentInboxCoreTests/<Suite>.swift`). Wire keys keep their wire names in TypeScript (`body_sha256`, never `bodySha256`). A Swift `Date` or `WireTime` handed to a function of this plan is a number of milliseconds since the epoch, or the wire's own string where the signature says `string`; a Swift `TimeZone` is an IANA name; a Swift enum with payloads is a union tagged by `type`. Where a Swift expectation has no web counterpart, the test is not translated and the port ledger says why, by name. A test that needs a gateway scripts the foundation's `ScriptedFetch`, where the Swift test used `FakeGateway`. Four families have no counterpart anywhere in this plan and are named once here: every test of **the roster key and its acts** (Approve, Revoke, the breaker's Clear, Face ID: 5.5), of **the builds review and a build's expiry** (section 8's "Not carried over"), of **the device's own store of the history** (7.3 keeps none), and of **the approving device's known set** (no browser approves another: J19).
- **The port ledger**, `test/PORT-LEDGER.md`: one row for each Swift test file, `| Swift test file | Tests | Web counterpart | State | Note |`. `State` is `done`, `part` (the note names each test still owed and the plan that owes it) or `none`. A task that translates from a file adds or updates that file's row in its own commit. Task 37 closes every row that names this plan.
- **Wire types.** An enumerated value is typed `string` and kept as sent. A timestamp is a `string`, checked at decoding. A key the gateway may send as `null` or leave out is `T | null` and always present after decoding.
- **Samples.** `fixture(name)` (`test/support/node.ts`) is the text of `test/fixtures/wire/<name>.json`. This plan's tests name `answered` (`qna:e1e2e3e4e5e6`, `Answered 2 \u00B7 9 s`, at 21:40Z, its Chat disabled), `history-decision` (`stq:nix-steward:nix-3`, `Answered A \u00B7 D-3`, at 21:30Z, its Chat enabled via `conductor`), `history-read` (a notice, `Marked read`, at 21:00Z), `history-noise` (a notice, `Noise`, on 6 November), `history-actions`, `router` (approved `5c7dd70579944159c140abf02bf4e6a3dbaa33d7`, head `9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d`, one commit, the files `director/command_judge.py`, which the approved copy lacks, and `director/turn_reader.py`, which the head lacks), `stream-basic` (whose `health` holds every block of C10.1: `clio` unreachable since 21:02Z with 2 open and 1 blocking, the copy `5c7dd70`, approved at 20:00Z, the notifier `off`), `health-nulls` and `notifier-limited` (the notifier `ok`, `summaries`, 312 of 500).
- **Test bodies.** A test whose body is a comment is written from that comment, with the exact values shown; a line of TypeScript given is used as given.
- **The commit block**, every task's last step, with its own subject and paths in place of `<subject>` and `<paths>` (the paths twice):

```bash
cd /Users/johnw/Products/agent-inbox-web &&
TRAILERS='Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc' &&
git add <paths> &&
git commit -S -m "<subject>" -m "$TRAILERS" -- <paths> &&
git log -1 --format=%B | grep -c -e '^Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>$' -e '^Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc$'
```

## What this plan consumes of the earlier plans

By their own Produces blocks, with the exact names used below. Nothing else of them is relied on. Where a task needs a member's exact name that an earlier plan's block does not give (a `ChatView`'s text, a `FleetSnapshot`'s lists), the task says which file to read it from.

| From | Names |
|---|---|
| F1 | `Cell<T>` (`src/core/observe.ts`); `stamp` (`scripts/stamp.mjs`); `test/support/node.ts` (`readText`, `readBytes`, `writeText`, `exists`, `listFiles`, `tempDir`, `removeDir`, `sha256Hex`, `run`, `nodePath`, `webRoot`, `repoRoot`, `fixture`) |
| F2, F3, F26, W2-1, W2-28, W4-1 | `test/policy/bundle.test.ts`; `test/policy/scan.ts` (`Finding`, `scanSinks`, `scanCore`, `scanHref`, `scanWorker`, `scanJsxHref`, `scanClicks`, `scanCss`), `sources.test.ts`'s test `the sources are clean`, `test/policy/index.test.ts` |
| F4 | `JsonValue`, `parseJson`, `DecodeError`, the readers (`obj`, `objOrNull`, `str`, `strOrNull`, `int`, `intOrNull`, `bool`, `time`, `timeOrNull`, `arr`, `strArr`, `hex64`, `json`); `parseWireTime`, `formatWireTime`; `isItemId`, `isSessionId`, `isStewardName`, `isCommit`, `isDeviceId`, `isTag`, `isBundleId`, `newUuid`; `toHex`, `fromHex`, `toBase64Url`, `fromBase64Url`, `utf8` |
| F5, W2-3, W3-3, W4-4 | `lines.ts` and its members `offline`, `live`, `hm`, `hms`, `hmZ`, `health`, `settings`, `read`, `thisDevice`, `id`, `sigKey`, `build`, `storagePersistent`, `storageMayClear`, `storeCouldNotBeRead`, `cancel`, `itemsCouldNotBeRead`, `positronItem`, `since`, `review`, `undo`, `done`, `next`, `send`, `yes`, `no`, `confirm`, `reply`, `pane`, `openAction`, `chatAction`, `previousItem`, `nextItem`, `rowHost`, `kindTag`, `standingAlarms`, `confirmControl`, `asOf`, `search`, `back`, `inspector`, `fleet`, `inbox`, `sessions`, `hosts`, `more`, `fleetSourceFailed`, `nothingToShowWhileUnreachable` |
| F7, F9 | `Item`, `decodeItem`, `withheldForm`; `Device`, `Counts`, `Health`, `decodeHealth`, `AuditSummary`, `AuditBase`, `AuditPage`, `Refusal` |
| F10, F12 | `scalarOneKey`, `GENERATOR_B64URL`, `T0` (`test/support/keys.ts`); `openDb`, `requested`, `committed`, `STORES`, `wipeAll`, `commitPairing`; `fingerprint` |
| F13, W2-8 | `Settings`, `DEFAULT_SETTINGS`, `SettingsStore`; `TimingLog` (`corrected`, `records`, `todayAnswerDurationsMs`, `exportJson`), `TimingRecord`; `fullSwipeEnabled` (`src/core/stream/fullSwipe.ts`) |
| F14 | `Endpoint<R>`, `QueryItem`, `GatewayClient` (`call`), `ClientDeps` (its `journal`), `GatewayError` (`kind`, `status`, `refusal`); `TestClock`, `settle`, `ScriptedFetch`, `SentRequest` |
| F17, W2-1 | `SyncEngine`, `SyncDeps` (its `auditAfter`), `SyncChange` (`snapshots`, `audit`, `roster`, `health`, `counts`, `serverTime`, `revoked`), `SyncState`, `Connection`; `syncPage`, `itemEvent`, `sseOf`, `refusal` (`test/support/pages.ts`) |
| F19, W2-1, W3-1 | `Route`, `parseRoute`, `routePath`, `HistoryState` (with `view` and `from`), `cleanHistoryState`, `pageTitle`; `Layout`, `layoutFor`; `makeInboxPolicy`, `WORKER_PATH` (`src/policy.ts`) |
| F20, W2-22, W3-13, W4-19 | `InboxApp` (`phase`, `session`, `syncState`, `connection`, `health`, `counts`, `roster`, `device`, `persistent`), `AppEnv`, `DeviceSummary`; `InboxSession` (`flow`, `stream`, `timing`, `settings`, `saveSettings`, `fullSwipe`, `fleet`, `stored`, `tagOf`, `changed`, `connectionChanged`, `setVisible`, `tick`, `purge`, `purges`, `showsText`, `close`, `openChat`, `chatModel`, `startChat`, `chatOpenedOn`, `offlineLine`, `line`), `SessionDeps`; `src/ports.ts` (`browserLocks`, `browserChannel`, `copyText`) |
| F21, W2-23, W2-24, W2-28, W4-20 | `signalOf`; `App.tsx` (its one `keydown` listener, its signal of the current entry's state), `Frame.tsx`, `FreshnessLine.tsx`, `ThisDevice.tsx`; `pressOf`, `fieldHasFocus` (`src/ui/keys.ts`); `Sheet.tsx` (W2-27); `go`, `openSide` (`src/ui/side/navigate.ts`); the test ids `app`, `freshness`, `sidebar`, `list`, `detail`, `nav-stream`, `nav-history`, `nav-fleet`, `nav-health`, `nav-settings`, `strip`, `cover`, `row`, `item`, `fleet-search`, `this-device` |
| W2-2, W3-2, W4-3 | `HoldAccepted`, `decodeHoldAccepted`; the endpoints `answer`, `reply`, `heldChat`, `markRead`, `postMessage`, `resendMessage`, each with its journal id |
| W2-4, W2-7 | `chatAction(item)` (the escape's action, in the item's modules: its values `openChat` and `ownChat` open a chat), `ageShort`, `navigationTitle`; `freshnessSegments`, `freshnessText`, `Segment`, `SegmentKind` |
| W2-10, W2-12, W3-4, W4-1, W4-18 | `holdMs` (`src/core/item/hold.ts`); `KeyAction`, `KeyPress`, `KeyContext`, `keyAction` (`src/core/app/keyMap.ts`); `keyHolder`, `ListScreen`, `sideScreenOf` (`src/core/side/`) |
| W2-14, W2-16 to W2-18, W3-8, W3-10 | `Outbox` (`all`), `OutboxEntry`; `AnswerFlow` (`answer`, `reply`, `heldChat`, `write`, `undo`, `flush`, `strip`, `marks`, `sheetDrafts`, `openChat`), `FlowDeps`, `FlowResult`, `WriteOp`; `ChatModel` (`send`, `resend`) |
| W2-15 | `LockPort`, `ChannelPort`; `TestLocks`, `TestChannel` (`test/support/locks.ts`) |
| W2-29, W3-18, W4-24 | `e2e/fixtures.ts` (`test`, `expect`, `profile`, `page`, `fresh`, `guard`, `pairIn`), `e2e/support/gateway.ts` (`inbox`, `startPair`, `revoke`, `uniqueName`), `readEnv`, `e2e/support/fleet.ts` (`fleet`, `scan`, `openForm`, `declare`, `paneText`, `paneKeys`), `e2e/support/page.ts` (`setVisibility`, `goOffline`, `goOnline`, `alter`, `watch`, `row`, `openItem`, `setHold`, `dump`), `e2e/support/chat.ts` (`openChat`, `say`), `e2e/support/fleetPage.ts` (`setFleet`, `openFleet`) |
| L-4, L-5, L-6 | the lines `keys`, `keysAnywhere`, `keysStream`, `keysItem`, `keysChat`, `keysFleet`, `keysPane`, `quickReplies`, `add`, `remove`, `moveUp`, `moveDown`, `quickRepliesCount`, `quickReplyTooLong`, `quickReplyRepeated`, `quickRepliesFull`, `close`; `Settings`' fields `theme` and `quick_replies`, and `quickReplyRefusal(list, text)`; `ThemeController` (`theme`, `choose`, `reload`), which `App` takes as a prop |
| L-7, L-9, L-10, L-12 to L-15, L-17 | the icons' table and `Icon` (`src/ui/icons.ts`, `Icon.tsx`; the `mark` icon's two shapes); `badges(counts, alarms)`, `titleCount` (`src/core/app/nav.ts`); `RootHeading`, `Button`, `SheetShell`, `Notice`, `Time` (`src/ui/look/`); `ThemeSetting` (`src/ui/settings/ThemeSetting.tsx`); the classes `.run-head`, `.label`, `.seg`, `.field`, `.field-label`, `.field-status`, `.edit-row`, `.setting`, `.card`, `.quote`, `.freshness-seg`; `SCREENS`, `stores`, `fits` (`e2e/support/look.ts`) |

## What this plan needs changed in the earlier plans

Each row is something this plan needs that the earlier plans do not produce, or produce otherwise. The task named makes the change itself, with its own tests, so that this plan runs whether or not the coordinator folds the row into the earlier plan first; where a row is already there when its task runs, under the name given, the task adds only the test.

| # | Needed | Why | Where |
|---|---|---|---|
| N1 | After a `roster` event on the stream, the engine's change carries `roster`: the cache's whole roster after the write | F17 says a change carries the roster of a page; the roster watch must see a device that turns active while the stream is live (Review Focus 5) | F17's `src/core/net/sync.ts` (Task 1) |
| N2 | A page that reached `head` whose `audit.more` is true is followed by another page while `auditAfter()` has moved since the page was asked, and by `backoff` when it has not | C2.4 serves at most 1,000 audit summaries a page; F17 leaves the audit to this plan (`SyncEngineContractTests.aSyncGoesOnWhileTheAuditHasMore`, `anAuditWithMoreThatDoesNotMoveStallsTheSync`) | F17's `sync.ts` (Task 1) |
| N3 | `HistoryState.view` gains the word `review`, kept by `cleanHistoryState` as its two others are | the router review is pushed over Health (section 8), and the routes are fixed (E16) | F19's `src/core/app/routes.ts` (Task 1) |
| N4 | `freshnessSegments` takes `updateReady: boolean`, and `SegmentKind` gains `updateReady`, drawn where C10.2 had the build's segment: after the notifier's, before `{n} to check` | 9.3: "the freshness line gains `Update ready`"; W2-7 says this plan adds it. W2-23's `FreshnessLine.tsx` passes `alarms` 0: Task 24 passes the count | W2-7's `src/core/stream/freshness.ts` (Task 1) |
| N5 | `Health` gains `proxy: string \| null`, and its `notifier` the members `push: { state: string; devices: number } \| null` and `device: string \| null` | 5.6 row 11; the gateway's push plan (`health.notifier.push`, and `health.notifier.device`, the roster name of the device that `ha_iphone` names, `null` while the path is off or that device is not active: 10.2). Each reads `null` when absent, so the page works against a gateway that does not send it yet | F9's `src/core/wire/health.ts` (Task 1) |
| N6 | `scanWorker` covers `src/sw.ts` and every file under `src/sw/`, allows the worker's own modules and `core/pushPayload`, and allows the literal `/v1/` in `src/sw/rules.ts` alone; `scanHref` allows a second file, `src/ui/settings/saveFile.ts`, and finds `setAttribute("href"` elsewhere; two new scans, `scanOneDoor` and `scanTextOnly` | F26's scan names one import, `./core/push`, which 7.2 gives to the subscription's state, and forbids the very literal the classifier must test; the time log's file needs one address of the page's own making (Task 13); Review Focus 1 and 3 | F3's and F26's `test/policy/scan.ts` (Task 1) |
| N7 | `test/policy/index.test.ts` allows exactly two `link` elements, the manifest's and the touch icon's | F1's test forbids every `<link`, since the foundation had no manifest. The two `theme-color` metas are the look layer's already (L-6: `#f5f1e8` and `#0a0b0e`), and this plan adds none | F1's test (Task 17) |
| N8 | `AnswerFlow`, the outbox's flush and `ChatModel` treat a `JournalError` from the client as a write that never left: nothing is queued, the line is `Store could not be read.`, an outbox entry stays, a message's text returns to its composer | F14 throws the journal's error "as it stands"; W2-16 and W3-10 name what follows a refusal and a lost answer, and nothing for this | W2-16, W2-17, W3-8, W3-10 (Task 6) |
| N9 | `WriteOp` gains `{ type: "unread"; itemId: string; title: string \| null }` and `{ type: "undoDecision"; itemId: string; steward: string; decision: string }`; `endpoints.ts` gains `undoDecision` | W2's Appendix B leaves both to this plan; `AnswerFlowContractTests.eachWriteCallsItsEndpointWithItsLine`'s rows for them | W2-18's `answerFlow.ts`, W2-2's `endpoints.ts` (Tasks 9, 10) |
| N10 | `KeyAction` gains `palette`, `search`, `keyMap`, `showInbox`, `showRead` and `showFleet`; `KeyContext.screen` gains `history`, `health` and `settings`; a `KeyReader` holds the `G` prefix | section 8's table of what the browser cannot do; W2-12 says `/`, `?`, `G` and the palette's keys are this plan's | W2-12's `src/core/app/keyMap.ts` (Task 14) |
| N11 | `InboxApp` gains `journal`, `watch`, `alarms`, `acknowledge`, `update` and `push`; `AppEnv` gains `worker`, `pushPort`, `badge` and `reload`; `InboxSession` gains `history`, `review`, `loses` and `positronDraftHeld` | one of each for a pairing, as the earlier plans made the flow and the fleet | F20, W2-22 (Tasks 6, 7, 22) |
| N12 | `InboxSession.saveSettings` clears a recorded trip when the full-swipe setting changes and clamps the hold to 0 to 5; the session records a trip when the rule turns the full swipe off | W2's Appendix B leaves "why it turned off" to this plan (`InboxAppContractTests.aFullSwipeTripLastsUntilTheSettingChanges`) | W2-22's `session.ts`, W2-8's `fullSwipe.ts` (Task 13) |
| N13 | The global setup serves the bundle from a directory of the run's own (`web_root` in `gateway.toml`), sets `push_contact`, writes a `vapid-key`, and starts the fleet's fake push service; `readEnv()` gains `webRoot` and `pushPid` | the update tests must replace the served bundle without touching `web/dist`, and the push tests need push on | F22's `e2e/global-setup.ts`, `global-teardown.ts`, `e2e/support/env.ts` (Task 29) |
| N14 | `e2e/policy.spec.ts`'s `nothingIsWrittenOutsideTheOneDatabase` expects the cache `inbox-<bundle>` to hold the build's files and the index, and nothing else | F26 wrote it for a worker that put nothing | F26's spec (Task 34) |
| N15 | `src/ui/settings/ThisDevice.tsx` is drawn in Health, where section 8 puts "this device", and no longer in Settings, which keeps the storage line | F21 drew it in Settings, the only screen the shell had | F21's `Frame.tsx` (Tasks 24, 26) |
| N16 | `fresh`'s teardown revokes every device that `pairIn` paired in it, and an automatic fixture acknowledges the worker's profile's standing alarms before each test | from Task 7 on, a second device that reads active raises an alarm in every other browser, and its segment stands in the freshness line until Acknowledge: without this, one spec's second device would show in every later spec's line | F22's and F23's `e2e/fixtures.ts` (Task 29) |
| N17 | `sources.test.ts`'s `every file this project writes is ASCII` leaves out the four PNG files under `public/icons/`, by their paths | the icons are committed files of the project, and the look layer's row C9 excepts only its screenshots | F3's test (Task 17) |

Not asked, and stated so that nobody adds it: a store or a cache for the history (7.3); a route for the review, the palette or the key map (E16 fixes the routes; the review is a state of `/health`, the two sheets are no history entries); a `BroadcastChannel` message for updates, alarms or the journal (7.8); a roster act of any kind (5.5); `clients.claim()` in the worker (9.2's table has no such row: a page loaded before the first worker stays uncontrolled until its next load, and 9.3's rules hold for it as Task 16 states them).

## What this plan needs from the gateway stream

Tasks 1 to 28 need nothing of it but its text. Tasks 29 to 35 need the foundation's G1 to G9, W2's G10 (the read by tag), and the gateway's own foundation as it serves the bundle: `/manifest.webmanifest` and `/icons/{file}` among its static routes, each `no-cache`; `/sw.js` and `/build.json` `no-cache`; the index at `/` and at every client route, and no route `/index.html`; `web_root` in a development `gateway.toml`, each file looked up as it is asked and the bundle id read again when `build.json` changes; `health.web` and `health.proxy`. Task 36 needs the gateway's push plan merged into this branch (G11): the four calls of C7.10 with the refusals and lines below, `health.notifier.push` and `health.notifier.device` (which the page reads as `null` until that stream sends it), the payload's nine keys, `agent-inbox --env dev vapid new`, the file `vapid-key` and `push_contact`, and `dev-fleet push` with `--new`, `--answer` and `--calls`. Each row below is this plan's reading of that plan; where the contracts as that stream amends them say otherwise, the contracts win, and the implementer who meets the difference stops and reports it instead of choosing.

| Call | Answers |
|---|---|
| `GET /v1/push` | 200 `{"vapid_public_key": <87 characters>, "subscription": null or {"host", "endpoint_sha256", "created_at", "last_ok_at", "state"}}`, `state` one of `ok`, `failing`, `expired`; 409 `push_off`, `Web push is not set up on hera.` |
| `PUT /v1/push/subscription`, body `{"endpoint", "p256dh", "auth"}`, flat | 200 with `GET`'s body; 400 `malformed`; 409 `push_off`; 422 `push_host_refused`, `This browser's push service is not one hera sends to.` |
| `DELETE /v1/push/subscription` | always 200 `{"subscription": null}` |
| `POST /v1/push/test`, body `{}` | 202 `{"queued": true}`; 400 `malformed`; 409 `push_off`; 422 `no_subscription`, `Web push is not on for this browser.`; 429 `rate_limited`, `Too many requests: wait {n} s.` |

The payload, compact JSON of exactly these nine keys: `{"v":1,"kind":<"item"|"replacement"|"summary"|"test">,"tag":<16 hex>,"title":<string>,"body":<string>,"level":<"active"|"passive"|"time-sensitive">,"path":<"/item/<tag>" or "/stream">,"badge":<int>,"at":<timestamp>}`; an item's and a replacement's path is `/item/` and its own tag, a summary's and a test's `/stream`; a Positron item's title is empty and its body `Positron item`.

## File structure

Created by this plan, under `web/`; a file an earlier plan made and this plan changes is marked (F), (W2), (W3) or (W4).

```
public/
  manifest.webmanifest                       (Task 17)
  icons/icon-192.png  icon-512.png  icon-maskable-512.png  apple-touch-icon.png
scripts/
  make-icons.mjs                             draws the four icons with node:zlib and no canvas (Task 17)
index.html (F)                               the manifest's link and the touch icon's (Task 17)
src/
  sw.ts (F)                                  the worker's events, and nothing else (Tasks 19, 20)
  sw/rules.ts                                9.2's table as a function (Task 18)
  sw/handlers.ts                             install, activate, respond, message (Task 19)
  sw/push.ts                                 the card of a push, the click (Task 20)
  ports.ts (W2)                              the browser's side of this plan's ports (Task 28)
  main.tsx (F)                               the ports, the worker's messages (Task 28)
  core/
    lines.ts (F)                             Appendix A's members (Task 2)
    pushPayload.ts                           the payload's type and check; imports nothing (Task 20)
    push.ts                                  the subscription's state (Task 21)
    wire/health.ts (F)  history.ts  review.ts  push.ts            (Tasks 1, 9, 12, 21)
    wire/ids.ts (F)                          isDecision (Task 9)
    net/endpoints.ts (F)                     history, undoDecision, routerReview, approveRouter, the four push calls
    net/sync.ts (F)                          N1, N2 (Task 1)
    security/audit.ts                        the chain (Task 3)
    security/journal.ts                      the journal, and the strangers (Task 4)
    security/alarms.ts  rosterWatch.ts  state.ts                  (Task 5)
    security/watch.ts                        the three checks at every change (Task 7)
    history/days.ts  noticeActions.ts        (Task 8)
    history/search.ts                        (Task 9)
    history/model.ts                         (Task 10)
    health/screen.ts                         (Task 11)
    side/review.ts                           (Task 12)
    settings/rules.ts  quickReplies.ts       (Task 13)
    stream/fullSwipe.ts (W2)  freshness.ts (W2)                   (Tasks 13, 1)
    item/answerFlow.ts (W2)  chat/model.ts (W3)                   (Tasks 6, 10)
    app/keyMap.ts (W2)  palette.ts  update.ts  routes.ts (F)      (Tasks 14, 15, 16, 1)
    app/inboxApp.ts (F)  session.ts (W2)                          (Tasks 6, 7, 13, 22)
  ui/
    App.tsx (F)  Frame.tsx (F)  FreshnessLine.tsx (F)
    history/HistoryScreen.tsx  HistoryRow.tsx  UndoConfirm.tsx                     (Task 23)
    health/HealthScreen.tsx  Alarms.tsx  Reload.tsx  ReviewScreen.tsx              (Tasks 24, 25)
    settings/SettingsScreen.tsx  Devices.tsx  PushControl.tsx  QuickReplies.tsx  saveFile.ts  ThisDevice.tsx (F)   (Task 26)
    keys/KeyMapSheet.tsx  Palette.tsx                                              (Task 27)
  styles/history.css  health.css  settings.css                                     (Tasks 23 to 27)
test/
  support/swFakes.ts                         a cache storage and a clients list for the worker's tests (Task 19)
  support/security.ts                        chains and audit pages for the tests (Task 3)
  core/security/...  core/history/...  core/health/...  core/settings/...  core/app/...  core/push.test.ts
  sw/rules.test.ts  handlers.test.ts  push.test.ts
  icons.test.ts  manifest.test.ts  ui/saveFile.test.ts
e2e/
  support/bundle.ts  worker.ts  push.ts  appPage.ts   app-harness.spec.ts          (Task 29)
  phase2d.spec.ts                                                                  (Task 30)
  history.spec.ts  zzz-history-undo.spec.ts                                        (Task 31)
  health.spec.ts  review.spec.ts  settings.spec.ts                                 (Task 32)
  keys.spec.ts                                                                     (Task 33)
  install.spec.ts  worker.spec.ts  offline.spec.ts  policy.spec.ts (F)             (Task 34)
  update.spec.ts                                                                   (Task 35)
  push.spec.ts                                                                     (Task 36)
```

Not made by this plan, and which plan makes it: the gateway's side of web push and of the Home Assistant link (the gateway's push plan); the parity pass and the production requests (W7); the archive (W8).

---

### Task 1: What the earlier plans' modules gain for this plan

**Files:**
- Modify: `src/core/net/sync.ts`, `src/core/app/routes.ts`, `src/core/stream/freshness.ts`, `src/core/wire/health.ts`, `src/core/lines.ts` (one member), `test/policy/scan.ts`
- Modify, only where it calls `fetch` itself: `src/main.tsx`
- Test (each an addition to the earlier plan's file): `test/core/net/sync.test.ts`, `test/core/app/routes.test.ts`, `test/core/stream/freshness.test.ts`, `test/core/wire/models.test.ts`, `test/core/lines.test.ts`, `test/policy/sources.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Interfaces:**
- Consumes: `SyncEngine`, `SyncDeps`, `SyncChange` (F17, W2-1); `Cache` (F13); `HistoryState`, `cleanHistoryState` (F19); `freshnessSegments`, `freshnessText`, `SegmentKind` (W2-7); `Health`, `decodeHealth` (F9); `Finding`, `scanWorker`, `scanHref` (F3, F26); the test support of F14 and F17.
- Produces (rows N1 to N6 of "What this plan needs changed in the earlier plans"):
  - N1: the change that follows a `roster` event carries `roster`, the value of `(await cache.read()).roster` after `cache.applyEvent(seq, { device })` resolved `true`.
  - N2: in `syncing`, a page applied with `next` equal to `head` whose `audit.more` is `true`, while `deps.auditAfter` is given: the engine awaits `auditAfter()`; a value above the `audit_after` the page was asked with asks another page from the cursor, the state still `syncing`; a value not above it is `backoff`. Without `auditAfter`, `more` is not read.
  - N3: `HistoryState.view?: "pane" | "session" | "review"`.
  - N4: `SegmentKind` gains `"updateReady"`; `freshnessSegments`' argument gains `updateReady: boolean`, and its segment, `{ kind: "updateReady", text: updateReady }`, stands after the notifier's two and before `toCheck`. `lines.ts` gains `updateReady` (`Update ready`: the design, 9.3).
  - N5: `Health.proxy: string | null`; `Health.notifier`'s `push: { state: string; devices: number } | null` and `device: string | null`. A `push` that is no object of that shape reads `null` and costs the snapshot nothing; a `device` that is missing, `null` or no string reads `null`, and one that is a string is kept as served.
  - N6, in `test/policy/scan.ts`:
    - `scanWorker(file, text)` now reads `src/sw.ts` and every file under `src/sw/`. Rule `worker-import`: an `import` or `export ... from` whose specifier is none of `./sw/<name>` (in `src/sw.ts`), `./<name>` (in a file under `src/sw/`), `./core/pushPayload` (in `src/sw.ts`) and `../core/pushPayload` (under `src/sw/`). Rule `worker-reach`: the whole identifiers `indexedDB`, `IDBDatabase`, `importScripts`, `subtle` and `claim`, and the literal `/v1/` in any of those files but `src/sw/rules.ts`.
    - `scanHref(file, text)` allows `src/core/markdown/links.ts` and `src/ui/settings/saveFile.ts`, and also finds `setAttribute(` whose first argument is the string `href` in any quotes, anywhere but those two (rule `href`).
    - `scanOneDoor(file: string, text: string): Finding[]`, for a file under `src` that is neither `src/sw.ts` nor under `src/sw/`: `subtle.sign(` (any spacing) anywhere but `src/core/crypto/sign.ts`, and an import that names `sign` from a specifier whose last segment is `sign` anywhere but `src/core/net/client.ts` (rule `signs-elsewhere`); a call of the bare identifier `fetch(`, one not preceded by `.`, a letter, a digit, `_` or `$`, anywhere but `src/core/net/client.ts` (rule `fetch-elsewhere`).
    - `scanTextOnly(file: string, text: string): Finding[]`, for `src/core/side/review.ts` and `src/ui/health/ReviewScreen.tsx`: an import whose specifier holds `markdown`, in any case; and in the `.tsx` the whole identifiers `Markdown`, `parseInline`, `parseBlocks`, `setLinkTarget`, and an attribute `href=` (rule `text-only`).

- [ ] **Step 1: Write the failing tests.**

In `sync.test.ts`, with the file's own fixture (an engine over `ScriptedFetch`, a `Cache` and a `TestClock`): translate `SyncEngineContractTests.aSyncGoesOnWhileTheAuditHasMore` and `anAuditWithMoreThatDoesNotMoveStallsTheSync`, and add:

```ts
it("aRosterEventsChangeCarriesTheWholeRoster", async () => {
  // the first page's roster holds device aaaaaaaaaaaa; the stream then sends a roster event whose device is bbbbbbbbbbbb, active
  // the change that follows it: change.roster!.map((d) => d.device_id) equals ["aaaaaaaaaaaa", "bbbbbbbbbbbb"]
});
it("withoutAnAuditAfterTheEngineDoesNotReadMore", async () => {
  // a page with next == head and audit.more true, deps.auditAfter undefined: one GET /v1/sync, then the state is "connecting"
});
```

In `routes.test.ts`: `cleanHistoryState({ v: 1, view: "review" })` equals `{ v: 1, view: "review" }`, and `{ v: 1, view: "reviews" }` gives `{ v: 1 }`.

In `freshness.test.ts`, with `off = { lastHeardMs: null, lastSyncedMs: null, refusalLine: null, clockOff: false }`:

```ts
it("theSecondSegmentCountsTheStandingAlarms", () => {       // FreshnessAndBuildContractTests.theStandingAlarmsAreTheSecondSegment
  const line = (alarms: number) => freshnessText(freshnessSegments({ state: "backoff", connection: off, alarms, health: null, counts: null,
    updateReady: false, nowMs: T0, timeZone: LA }));
  expect([line(5), line(1), line(0)]).toEqual(["Offline \u00B7 5 alarms", "Offline \u00B7 1 alarm", "Offline"]);
});
it("updateReadyStandsWhereTheBuildsSegmentStood", () => {
  const health = decodeHealth(JSON.parse(fixture("notifier-limited")).health);
  const segments = freshnessSegments({ state: "backoff", connection: off, alarms: 0, health, counts: { unread: 3, blocking: 1, rest: 2, badge: 1, check: 1,
    unreachable: {} }, updateReady: true, nowMs: T0, timeZone: LA });
  expect(segments.slice(-3).map((s) => s.kind)).toEqual(["notificationsLimited", "updateReady", "toCheck"]);
  expect(segments.at(-2)!.text).toBe("Update ready");
});
```

In `models.test.ts`: `healthReadsTheProxyAndThePushCarrier` (the snapshot of `stream-basic`, with `proxy` `"no_forwarded_address"` and `notifier` `{"state":"off","since":null,"sent_today":1,"limit":500,"mode":"normal","push":{"state":"ok","devices":1}}`: `proxy` is that word and `notifier.push` equals `{ state: "ok", devices: 1 }`; the sample as it stands reads `proxy` `null` and `notifier.push` `null`; a `push` of `"on"` reads `null`). And `healthReadsTheNotifiersDeviceWhereHeraSendsIt`: the same snapshot with `notifier.device` `"Phone Safari"` reads `notifier.device` `"Phone Safari"`; with `"device": null`, with the key absent (the sample as it stands) and with `"device": 7`, it reads `null`, and nothing else of the snapshot changes.

In `sources.test.ts`:

```ts
it("theWorkerImportsOnlyItsOwnFilesAndThePushCheck", () => {
  expect(scanWorker("src/sw.ts", 'import { respond } from "./sw/handlers";\nimport { checkPush } from "./core/pushPayload";')).toEqual([]);
  expect(scanWorker("src/sw/push.ts", 'import { checkPush } from "../core/pushPayload";\nimport { cacheName } from "./rules";')).toEqual([]);
  for (const bad of ['import { sign } from "./core/crypto/sign";', 'import "./core/push";', 'import { x } from "./core/lines";', 'import { h } from "preact";'])
    expect(scanWorker("src/sw.ts", bad), bad).toEqual([expect.objectContaining({ rule: "worker-import" })]);
  expect(scanWorker("src/sw/handlers.ts", 'import { x } from "../core/net/client";')).toHaveLength(1);
  for (const bad of ['indexedDB.open("inbox")', "crypto.subtle.sign(a, k, b)", "self.clients.claim()", "importScripts('x.js')", 'fetch("/v1/sync")'])
    expect(scanWorker("src/sw/handlers.ts", bad), bad).toEqual([expect.objectContaining({ rule: "worker-reach" })]);
  expect(scanWorker("src/sw/rules.ts", 'if (path.startsWith("/v1/")) return PASS;')).toEqual([]);
});
it("anAddressIsSetInTwoFilesAndNowhereElse", () => {
  expect(scanHref("src/ui/settings/saveFile.ts", 'a.setAttribute("href", url)')).toEqual([]);
  expect(scanHref("src/ui/settings/SettingsScreen.tsx", "a.setAttribute('href', url)")).toHaveLength(1);
  expect(scanHref("src/ui/health/ReviewScreen.tsx", "a.href = u")).toHaveLength(1);
});
it("onlyTheClientSignsAndOnlyItFetches", () => {
  expect(scanOneDoor("src/core/item/answerFlow.ts", 'import { sign } from "../crypto/sign";')).toEqual([expect.objectContaining({ rule: "signs-elsewhere" })]);
  expect(scanOneDoor("src/core/push.ts", "await crypto.subtle.sign(alg, key, base)")).toHaveLength(1);
  expect(scanOneDoor("src/ui/history/HistoryScreen.tsx", 'const r = await fetch("/v1/history")')).toEqual([expect.objectContaining({ rule: "fetch-elsewhere" })]);
  expect(scanOneDoor("src/core/net/client.ts", 'import { sign } from "../crypto/sign";\nconst r = await deps.fetch(url, init);')).toEqual([]);
  expect(scanOneDoor("src/main.tsx", "const env = { fetch: window.fetch.bind(window) };\n// the page's fetch(url) goes through the client")).toEqual([]);
  expect(scanOneDoor("src/core/crypto/key.ts", 'import { verify, signatureBase } from "./sign";')).toEqual([]);
});
it("aDiffIsDrawnThroughNoParser", () => {
  expect(scanTextOnly("src/ui/health/ReviewScreen.tsx", 'import { Markdown } from "../markdown/Markdown";')).not.toEqual([]);
  expect(scanTextOnly("src/ui/health/ReviewScreen.tsx", "<a href={x}>")).toHaveLength(1);
  expect(scanTextOnly("src/ui/health/ReviewScreen.tsx", '<pre data-testid="review-diff">{file.diff}</pre>')).toEqual([]);
});
```

and the real scans join `the sources are clean`: `scanOneDoor` over every file under `src`, `scanWorker` over `src/sw.ts` and `src/sw/`, `scanTextOnly` over its two files once they exist.

- [ ] **Step 2: Run** `npm test -- test/core/net/sync.test.ts test/core/app/routes.test.ts test/core/stream/freshness.test.ts test/core/wire/models.test.ts test/policy/sources.test.ts`. Expected: FAIL (no `scanOneDoor`; `updateReady` is no argument; the engine reads no `more`).

- [ ] **Step 3: Implement** the six rows. In `scan.ts`, comments are stripped before `scanOneDoor` looks, as `scanCore` strips them. Where `src/main.tsx` hands the app a function that itself calls `fetch`, it hands `window.fetch.bind(window)` instead.

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS; `stamped <64 hex>`. Every caller of `freshnessSegments` now passes `updateReady` (`false` until Task 24).

- [ ] **Step 5: Prove the two new real scans by planted violations**, each run FAILS on `the sources are clean` and is then removed: a file `src/core/planted.ts` holding `export const f = () => fetch("/v1/sync");`; a line `import { sign } from "../crypto/sign";` added to `src/core/item/answerFlow.ts`. `git status --short` then shows only this task's files.

- [ ] **Step 6: Ledger**: `SyncEngineContractTests.swift`: the two tests entered. `FreshnessAndBuildContractTests.swift`: `theStandingAlarmsAreTheSecondSegment` entered.

- [ ] **Step 7: Commit**: subject `web: what the earlier plans' modules gain for W5: the roster on a change, the audit's further pages, the update's segment, four scans`; paths `web/src/core/net/sync.ts web/src/core/app/routes.ts web/src/core/stream/freshness.ts web/src/core/wire/health.ts web/src/core/lines.ts web/src/main.tsx web/test/policy/scan.ts web/test/policy/sources.test.ts web/test/core web/test/PORT-LEDGER.md`.

### Task 2: The lines this plan composes

**Files:**
- Modify: `src/core/lines.ts`
- Test: `test/core/lines.test.ts` (additions)
- Modify: `test/PORT-LEDGER.md`

**Ports:** the members of `Lines.swift` that Appendix A names, letter for letter; the day titles of `History/History.swift`; the key names of `App/KeyMap.swift`'s rows.

**Interfaces:**
- Consumes: `hm`, `hms` (F5).
- Produces: every member of Appendix A, each with the text and the parameters the table gives. A parameter the table types as `T | null` leaves its part out when it is `null`.

- [ ] **Step 1: Write the failing tests**, one assertion for each row of Appendix A with the text as the table gives it, and these whole:

```ts
it("theDaysLine", () => {                                  // S5.4; HistoryContractTests.theDesignsOwnExampleOfTheLine
  expect(L.today(63, 41, "9.8", 15, 7)).toBe("Today: 63 handled \u00B7 41 answered (median 9.8 s) \u00B7 15 elsewhere \u00B7 7 read");
  expect(L.today(0, 0, null, 0, 0)).toBe("Today: 0 handled \u00B7 0 answered \u00B7 0 elsewhere \u00B7 0 read");
});
it("aDayIsTitledInEnglishWhateverTheBrowsersLocale", () => {
  expect(L.dayOf(Date.parse("2026-11-05T20:00:00Z"), LA)).toBe("Thursday 5 November");
  expect(L.dayOf(Date.parse("2026-11-01T07:30:00Z"), LA)).toBe("Sunday 1 November");
  expect(L.dayOf(Date.parse("2026-11-05T20:00:00Z"), "Asia/Tokyo")).toBe("Friday 6 November");
});
it("aTimeCarriesItsDateWhenItIsNotToday", () => {          // FreshnessAndBuildContractTests.theHealthViewsTimesCarryADateWhenNotToday
  expect(L.dated(T0 - 3_600_000, T0, LA, false)).toBe("13:20");
  expect(L.dated(T0 - 3_600_000, T0, LA, true)).toBe("13:20:05");
  expect(L.dated(Date.parse("2026-11-06T22:02:00Z"), T0, LA, false)).toBe("6 Nov 14:02");
});
it("theHealthViewsValues", () => {                         // SideScreenLinesTests.theHealthViewsValues
  expect(L.hostHealth(true, null, 3, 1)).toBe("reachable \u00B7 3 open \u00B7 1 blocking");
  expect(L.hostHealth(false, "13:02", 11, 9)).toBe("unreachable since 13:02 \u00B7 11 open \u00B7 9 blocking");
  expect(L.hostHealth(false, null, 0, 0)).toBe("unreachable \u00B7 0 open \u00B7 0 blocking");
  expect(L.stateSince("down", "14:02", null)).toBe("down since 14:02");
  expect(L.stateSince("tripped", "14:02", "30 a minute")).toBe("tripped since 14:02: 30 a minute");
  expect(L.stateSince("ok", null, null)).toBe("ok");
  expect([L.seconds(60), L.seconds(null), L.yesOrNo(true), L.yesOrNo(false), L.yesOrNo(null), L.list(["hera", "clio"])])
    .toEqual(["60 s", "\u2014", "Yes", "No", "\u2014", "hera, clio"]);
  expect([L.shortCommit("2f9b1d6e4a7c0b3d5e8f1a2b3c4d5e6f7a8b9c0d"), L.shortCommit("dev"), L.shortCommit(""), L.shortCommit(null)])
    .toEqual(["2f9b1d6", "dev", "", "\u2014"]);
});
it("capabilitiesNameThoseTheCopyCarries", () => {          // DialogLinesTests.capabilitiesNameThoseTheCopyCarries; C11.7
  const c = (o: object) => ({ r1: false, r2: false, r6: false, r8: false, no_then_chat: false, handover: false, ...o });
  expect(L.capabilityNames(c({ r1: true, r2: true, r6: true, r8: true, no_then_chat: true }))).toBe("R1 R2 R6 R8");
  expect(L.capabilityNames(c({ r1: true, r2: true, r6: true, r8: true }))).toBe("R1 R2 R6 R8 (answers only)");
  expect(L.capabilityNames(c({ r1: true, r2: true, r6: true, r8: true, no_then_chat: true, handover: true }))).toBe("R1 R2 R6 R8 Handover");
  expect([L.capabilityNames(c({})), L.capabilityNames(null)]).toEqual(["\u2014", "\u2014"]);
});
it("theAlarmsLines", () => {                               // AuditTests.alarmsByIdAndText; AuditContractTests.theLinesKeepNamesAndNumbersAsTheyStand
  expect(L.auditChainBroke(412)).toBe("The audit chain broke at record 412.");
  expect(L.auditPrunedPastCheckpoint(1000000)).toBe("The audit was pruned past this device's checkpoint at record 1000000.");
  expect(L.auditEndsBeforeCheckpoint(905)).toBe("The audit ends before this device's checkpoint at record 905.");
  expect(L.strangerAnswer("Cafe\u0301 ")).toBe("An answer was recorded in your Cafe\u0301 's name that it did not send");
  expect(L.newDevicePaired("Phone Safari", "web", "14:02")).toBe("New device paired: Phone Safari (web), 14:02");
});
it("theHistorysAndTheReviewsLines", () => {
  expect([L.confirmUndoDecision("D-3"), L.undoDecision("D-3"), L.markedUnread("mail-dev"), L.decisionUndo("D-3", "nix-steward")])
    .toEqual(["Confirm: undo decision D-3.", "Undo D-3", "Marked unread \u00B7 mail-dev \u00B7 Undo", "D-3 undo \u00B7 nix-steward \u00B7 Undo"]);
  expect(L.reconciliation(142, 142, 1)).toBe("Discord pages today: 142 \u00B7 in the app: 142 \u00B7 menus not read by the scanner: 1");
  expect(L.approveCommit("2f9b1d6")).toBe("Approve 2f9b1d6?");
  expect(L.reviewAltered).toBe("Masked or invisible content in the diff: approve it at hera's terminal.");
});
it("theSettingsWords", () => {                             // SideScreenLinesTests.theSettingsWords, theRostersLines
  expect([L.hold(3), L.fullSwipeSetting("on"), L.fullSwipeSetting("off"), L.fullSwipeSetting("automatic"), L.fullSwipeTripped(2, 60)])
    .toEqual(["Hold 3 s", "On", "Off", "Automatic", "Full swipe turned off: 2 of 60 corrected"]);
  expect(L.rosterDevice("web", "active", "6 Nov 14:02", true)).toBe("web \u00B7 active \u00B7 since 6 Nov 14:02 \u00B7 this device");
  expect(L.rosterDevice("web", "revoked", null, false)).toBe("web \u00B7 revoked");
  expect(L.pushHealth("ok", 1)).toBe("ok \u00B7 1 browser"); expect(L.pushHealth("down", 2)).toBe("down \u00B7 2 browsers");
});
it("aKeyIsNamedAsItsCapReads", () => {                      // A7: the key in a kbd; the names are KeyMap.swift's rows'
  const bare = { meta: false, shift: false };
  expect(["j", "Enter", " ", "Escape", "ArrowDown", "ArrowUp", "/", "?", "1"].map((k) => L.keyCap(k, bare)))
    .toEqual(["J", "Return", "Space", "Esc", "\u2193", "\u2191", "/", "?", "1"]);
  expect([L.keyCap("k", { meta: true, shift: false }), L.keyCap("Enter", { meta: true, shift: true }), L.keyCap(" ", { meta: false, shift: true })])
    .toEqual(["\u2318K", "\u2318\u21E7Return", "\u21E7Space"]);
  expect(L.keyThen).toBe("then");
});
```

- [ ] **Step 2: Run** `npm test -- test/core/lines.test.ts`. Expected: FAIL (the members do not exist).

- [ ] **Step 3: Implement** Appendix A's members in `lines.ts`. `dayOf` and `dated` use `Intl.DateTimeFormat` with the locale `en-US` and the zone given, read by parts and joined by this file, so that no browser's own order of day and month reaches John. `dated` compares local days in the zone, not 24 hours.

- [ ] **Step 4: Run.** PASS. `npm test -- test/policy` PASS (the copy rule and ASCII: every character outside ASCII is an escape).

- [ ] **Step 5: Ledger**: `SideScreenLinesTests.swift`: `theHealthViewsValues`, `theRostersLines`, `theSettingsWords` and `theControlsWords` entered; `theKeysStorage` without a counterpart (a web device's key storage is one word, shown as served). `DialogLinesTests.swift`: `capabilitiesNameThoseTheCopyCarries` entered: `done`. `FreshnessAndBuildContractTests.swift`: `theHealthViewsTimesCarryADateWhenNotToday` entered.

- [ ] **Step 6: Commit**: subject `web: the lines of history, health, the review, settings, the alarms, the key map and the palette`; paths `web/src/core/lines.ts web/test/core/lines.test.ts web/test/PORT-LEDGER.md`.

### Task 3: The audit chain, link by link (C4.5, vector A1)

**Files:**
- Create: `src/core/security/audit.ts`, `test/support/security.ts`
- Test: `test/core/security/audit.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Security/AuditChain.swift`.

**Interfaces:**
- Consumes: `AuditSummary`, `AuditBase` (F9); `fromHex`, `toHex`, `utf8` (F4); `canonicalBytes` (F6); `sha256Hex` (F1).
- Produces:

```ts
export const GENESIS: string;                                  // 64 zeros
export interface AuditCheckpoint { seq: number; hash: string }
export const START: AuditCheckpoint;                           // { seq: 0, hash: GENESIS }
export type AuditVerdict = { type: "ok"; checkpoint: AuditCheckpoint } | { type: "broken"; atSeq: number }
  | { type: "prunedPastCheckpoint"; seq: number; then: AuditVerdict } | { type: "endsBeforeCheckpoint"; seq: number };
export function link(previousHex: string, bodySha256Hex: string): Promise<string>;
export function verify(records: readonly AuditSummary[], from: AuditCheckpoint, base: AuditBase | null, head: number | null): Promise<AuditVerdict>;
```

  `link` is the lowercase hex of SHA-256 over 64 bytes, the previous hash's 32 raw bytes and then the body hash's 32, by `crypto.subtle.digest`; it is `""` unless both arguments are exactly 64 lowercase hex digits. `verify`, in this order: a `head` below `from.seq` is `endsBeforeCheckpoint` with `from.seq`, whatever the records; with no `base`, or `from.seq` at or above `base.seq`, the records are checked from `from`; else they are checked from `base`, and the result is wrapped as `prunedPastCheckpoint` with `from.seq` when `from.seq` is above 0 (a checkpoint of 0 starts at the base and says nothing). The check: each record's `seq` must be the last one's plus one, both safe integers, and its `hash` must equal `link(last.hash, record.body_sha256)`; the first that fails is `broken` at its own `seq`; else `ok` with the last record's `seq` and `hash`, or with the starting point for no records.
  - `test/support/security.ts`: `chain(from: number, to: number, start?: AuditCheckpoint): Promise<AuditSummary[]>` (records `from` to `to`, each body hash the SHA-256 of the text `record <seq>`, linked from `start` or from the record before `from` of the chain that begins at genesis, `op` `"answer"`, the three ids `null`); `auditPage(records: AuditSummary[], p?: { head?: number; more?: boolean; base?: AuditBase }): AuditPage` (`head` the last record's `seq` unless given, `base` seq 0 and 64 zeros unless given); `A1`, the vector's five values as below.

- [ ] **Step 1: Write the failing tests.**

```ts
const A1 = { b1: "2c8a995c328928f6b690413cb5e4c8070f65f275a7cc2aa573b9fd4fad0dae13", h1: "a082696710ffad16784689a16a63a57d0b5fd400908122bb52781d1861b8c862",
             b2: "b73f69eaf157bc399acb4b111cae77140471b00d64c716e47fc3cac75e4caff6", h2: "23e197243b359ee3b640f5427dd928177819ec4f6b49b0953c7f2d2f66b7008b" };
it("vectorA1", async () => {                               // C12; AuditTests.vectorA1
  expect(sha256Hex(canonicalBytes({ op: "pair", seq: 1 }))).toBe(A1.b1);
  expect(sha256Hex(canonicalBytes({ op: "answer", seq: 2 }))).toBe(A1.b2);
  expect(await link(GENESIS, A1.b1)).toBe(A1.h1);
  expect(await link(A1.h1, A1.b2)).toBe(A1.h2);
  const records = [rec(1, A1.b1, A1.h1), rec(2, A1.b2, A1.h2)];          // rec builds an AuditSummary
  expect(await verify(records, START, null, 2)).toEqual({ type: "ok", checkpoint: { seq: 2, hash: A1.h2 } });
  expect(await verify([records[1]!], { seq: 1, hash: A1.h1 }, null, 2)).toEqual({ type: "ok", checkpoint: { seq: 2, hash: A1.h2 } });
});
it("aHashInAnyOtherSpellingBreaks", async () => {          // AuditContractTests
  for (const bad of [A1.b1.toUpperCase(), "0x" + A1.b1.slice(2), A1.b1 + " ", A1.b1.slice(1), ""]) expect(await link(GENESIS, bad), bad).toBe("");
  expect(await verify([rec(1, A1.b1, A1.h1.toUpperCase())], START, null, 1)).toEqual({ type: "broken", atSeq: 1 });
});
it("aLinkIsOverTheRawBytesNotTheHexText", async () => {
  expect(await link(GENESIS, A1.b1)).not.toBe(sha256Hex(GENESIS + A1.b1));
});
```

Translate, under their Swift names: `AuditTests.rewritesAndGapsBreak`; `AuditBaseTests.theHistoryLinksFromGenesis`, `aPrunePastTheCheckpointRaisesItsAlarmBeforeGoingOnFromTheBase` (checkpoint 900, base 901, records 902 and 903: `{ type: "prunedPastCheckpoint", seq: 900, then: { type: "ok", checkpoint: <903's> } }`), `aCheckpointOfZeroStartsAtTheBaseSilently`, `aFarPruneRaisesTheAlarmOnceAndGoesOnFromTheBase`, `aBaseAtOrBelowTheCheckpointNeverSkipsARecord`; `AuditContractTests.vectorA1sBodiesAreCanonicalJSONAndEachLinkHoldsAlone`, `verificationGoesOnFromAStoredCheckpoint`, `everyBreakNamesTheFirstRecordThatBreaks` (its eleven cases), `aSeqAtTheEdgeOfIntBreaksWithoutTrapping` (a checkpoint at `Number.MAX_SAFE_INTEGER` and a record at any `seq`: `broken`), `verificationStartsFromBaseWhenTheCheckpointIsBelowIt`, `aBaseAtOrBelowTheCheckpointIsNotUsed`. And `anAuditThatEndsBeforeTheCheckpointIsNoBreak`: `verify([], { seq: 905, hash: h }, null, 412)` equals `{ type: "endsBeforeCheckpoint", seq: 905 }`.

- [ ] **Step 2: Run** `npm test -- test/core/security/audit.test.ts`. Expected: FAIL (no module).

- [ ] **Step 3: Implement** `audit.ts` and `test/support/security.ts`.

- [ ] **Step 4: Run.** PASS.

- [ ] **Step 5: Ledger**: `AuditTests.swift`, `AuditBaseTests.swift`, `AuditContractTests.swift`: begun as `part`, each naming the tests taken here and Tasks 4 and 5 for the rest.

- [ ] **Step 6: Commit**: subject `web: the audit chain verified link by link from a checkpoint, with vector A1`; paths `web/src/core/security/audit.ts web/test/support/security.ts web/test/core/security/audit.test.ts web/test/PORT-LEDGER.md`.

### Task 4: The answer journal, and the answers it does not hold (5.5, S12.9)

**Files:**
- Create: `src/core/security/journal.ts`
- Test: `test/core/security/journal.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Security/AnswerJournal.swift`; the journal's prune of `Store/InboxStore.swift` (`JournalFloorTests.swift`).

**Interfaces:**
- Consumes: `requested`, `committed`, `openDb` (F12); `AuditSummary` (F9); `chain` (Task 3).
- Produces:

```ts
export type JournalKind = "answer" | "message";
export class JournalError extends Error { readonly cause: unknown; constructor(cause: unknown) }
export const JOURNAL_MAX_AGE_MS = 30 * 86_400_000;
export const JOURNAL_SLACK_MS = 600_000;
export class Journal {
  constructor(db: IDBDatabase);
  record(id: string, kind: JournalKind, at: number): Promise<void>;
  contains(id: string): Promise<boolean>;
  holding(ids: readonly string[]): Promise<Set<string>>;       // those of ids the journal holds, in one read
  prune(nowMs: number, verifiedAuditAtMs: number | null): Promise<number>;   // how many rows went
}
export function strangers(records: readonly AuditSummary[], ownDeviceId: string, held: ReadonlySet<string>, floorSeq: number): { record: AuditSummary; id: string }[];
```

  A row is the record `{ kind, at }` under its id in the store `journal`. `record` resolves only once its transaction has committed, and rejects with a `JournalError` for every failure of the database, so that F14's client, which awaits it before it signs, sends nothing (Review Focus 3). Recording an id again keeps the first kind and takes the later time. `contains` and `holding` compare ids as written: case matters. `prune` deletes a row only when it is more than 30 days old and its `at` is more than 600 s before `verifiedAuditAtMs`; with no verified time nothing goes (a row not yet checked against the audit must still be there when the audit names it). A read that fails rejects with a `JournalError`.
  `strangers`: the records, in their order, whose `device_id` is `ownDeviceId`, whose `seq` is above `floorSeq`, and of whose `answer_id` and `message_id` one is a string that `held` lacks; `id` is the first such, the answer's before the message's. A record with neither id, and one attributed to any other device (`ha` among them: C7.7), is never a stranger.

- [ ] **Step 1: Write the failing tests**, each on a database of its own from `new IDBFactory()`, with `A` and `B` two UUIDs of the test's own:

```ts
it("anIdIsHeldOnceItsRecordResolves, async () => {         // AuditContractTests.theMemoryJournalKeepsEachIdOnceAndOnlyItsOwn
  await journal.record(A, "answer", T0); await journal.record(A, "message", T0 + 5_000);
  expect(await journal.contains(A)).toBe(true); expect(await journal.contains(A.toUpperCase())).toBe(false);
  expect(await requested(db.transaction("journal").objectStore("journal").get(A))).toEqual({ kind: "answer", at: T0 + 5_000 });
  expect([...(await journal.holding([A, B]))]).toEqual([A]);
});
it("aWriteTheDatabaseRefusesRejectsAsAJournalError", async () => {   // AuditContractTests.aJournalThatCannotBeReadThrows
  db.close();
  await expect(journal.record(A, "answer", T0)).rejects.toBeInstanceOf(JournalError);
  await expect(journal.contains(A)).rejects.toBeInstanceOf(JournalError);
});
it("strangersComeByEitherIdFromThisDevicesRecordsOnly", async () => { /* AuditContractTests: records 1 to 10 as the Swift test builds them; own
  7c1e2b9a40d3; held as there: the strangers' seqs are [5, 6, 7, 8, 9], and [10] for the second device; each id is the one the journal lacks */ });
it("nothingAtOrBelowTheFloorIsAStranger", () => {
  // own records at seq 3 and 7, neither id held: strangers(records, own, new Set(), 0) names both; with the floor 3 it names seq 7 alone; with 7, none
});
it("theFloorIsSixHundredSecondsBeforeTheVerifiedAuditAndNothingGoesWithoutOne", async () => {   // JournalFloorTests
  // rows 31 days old, signed 300 s, 600 s, 600.001 s and 900 s before the verified time: prune(now, verified) removes the last two and returns 2;
  // prune(now, null) removes nothing; a row 29 days old stays whatever the verified time
});
```

Translate also `AuditTests.strangers` (own `7c1e2b9a40d3`: the stranger is record 2) and `JournalFloorTests.anAnswerSentAgainAfterThirtyOneDaysKeepsItsRowThroughThePruneAtTheNextLaunch` (a row recorded again takes the later time, so the prune keeps it).

- [ ] **Step 2: Run** `npm test -- test/core/security/journal.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `journal.ts`. `record` is one `readwrite` transaction (a `get`, then a `put`), awaited by `committed`.

- [ ] **Step 4: Run.** PASS.

- [ ] **Step 5: Ledger**: `JournalFloorTests.swift`: `part`, two taken, `aSyncThatVerifiesTheAuditToItsHeadSetsTheFloorThePruneKeeps` Task 7's. `AuditTests.swift`, `AuditContractTests.swift`: the journal's tests entered.

- [ ] **Step 6: Commit**: subject `web: the answer journal, written before a signature and never pruned ahead of the audit, and the strangers it exposes`; paths `web/src/core/security/journal.ts web/test/core/security/journal.test.ts web/test/PORT-LEDGER.md`.

### Task 5: The device alarms, the roster watch by the web's rule, and what the `audit` store keeps (5.5)

**Files:**
- Create: `src/core/security/alarms.ts`, `src/core/security/rosterWatch.ts`, `src/core/security/state.ts`
- Modify: `test/support/security.ts` (one export, `dev`)
- Test: `test/core/security/alarms.test.ts`, `test/core/security/state.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Security/DeviceAlarm.swift` less `faceIDChanged`; `Security/RosterWatch.swift`, with 5.5's rule in the place of "saw approved"; of `Store/InboxStore.swift` the alarms, the checkpoint and the known devices.

**Interfaces:**
- Consumes: `Device` (F9); `AuditCheckpoint`, `START` (Task 3); `auditChainBroke`, `auditPrunedPastCheckpoint`, `auditEndsBeforeCheckpoint`, `strangerAnswer`, `newDevicePaired`, `dated` (Task 2); `parseWireTime`, `formatWireTime` (F4); `requested`, `committed` (F12).
- Produces:
  - `alarms.ts`:

```ts
export type AlarmKind = "chainBroken" | "chainRewound" | "strangerAnswer" | "newDevice";
export interface DeviceAlarm { id: string; kind: AlarmKind; text: string; raised_at: string; acknowledged_at: string | null; device_id: string | null }
export function chainBroken(seq: number, at: string): DeviceAlarm;      // chain:<seq>, chainBroken, auditChainBroke(seq)
export function chainPruned(seq: number, at: string): DeviceAlarm;      // chain:<seq>, chainBroken, auditPrunedPastCheckpoint(seq)
export function chainRewound(seq: number, at: string): DeviceAlarm;     // chain:<seq>, chainRewound, auditEndsBeforeCheckpoint(seq)
export function stranger(id: string, deviceName: string, at: string): DeviceAlarm;   // stranger:<id>, strangerAnswer, strangerAnswer(deviceName)
export function newDevice(device: Device, at: string, nowMs: number, timeZone: string): DeviceAlarm;
```

  `newDevice`: the id `device:<device_id>`, the kind `newDevice`, `device_id` the device's, and the text `newDevicePaired(device.name, device.platform, <time>)`, where the time is `dated` of the device's `paired_at` against `nowMs` in the zone, or of `nowMs` itself when the device carries no pairing time. The text is composed once, when the alarm is raised, and kept. Every other factory's `device_id` is `null`. Ids deduplicate: one finding is one alarm, and the three `chain:` forms share their ids as Swift's do.
  - `rosterWatch.ts`: `export function unacknowledged(roster: readonly Device[], acknowledged: ReadonlySet<string>, ownDeviceId: string): Device[]`: the devices whose `state` is `active`, that are not this one, and whose id `acknowledged` lacks, in the roster's order (5.5: "any device that becomes active and that this browser has not acknowledged").
  - `state.ts`, the store `audit`:

```ts
export const ALARM_KEPT_MS = 30 * 86_400_000;
export interface StateWrite { checkpoint?: AuditCheckpoint; floor?: number; verifiedAtMs?: number; seedAcknowledged?: readonly string[]; raise: readonly DeviceAlarm[] }
export class SecurityState {
  constructor(db: IDBDatabase);
  checkpoint(): Promise<AuditCheckpoint>;                    // START while none is kept
  floor(): Promise<number | null>;
  verifiedAtMs(): Promise<number | null>;
  acknowledged(): Promise<Set<string> | null>;               // null until a first roster seeded it
  standing(): Promise<DeviceAlarm[]>;                        // not acknowledged; earliest raised first, then by id
  commit(write: StateWrite): Promise<DeviceAlarm[]>;         // one transaction; resolves with the alarms newly kept, in the order given
  acknowledge(id: string, at: string): Promise<boolean>;
  prune(nowMs: number): Promise<void>;
}
```

  `commit`, in one `readwrite` transaction: `checkpoint`, `floor` and `verifiedAtMs` are put when given; `floor` and `seedAcknowledged` only where the store holds none (each is written once); an alarm whose `alarm:<id>` is already kept, acknowledged or not, is passed over. `acknowledge`, in one transaction: an alarm that is not kept, or is acknowledged already, resolves `false` and changes nothing; else its `acknowledged_at` is set, and with it, for the kind `chainRewound`, the record `checkpoint` is deleted (C2.4: "the checkpoint goes back to `0` only when John acknowledges that alarm, which stays stored as the record"), and for the kind `newDevice`, its `device_id` joins `acknowledged`. `prune` deletes the alarms acknowledged more than 30 days before `nowMs`; a standing alarm is never pruned.

- [ ] **Step 1: Write the failing tests.**

In `alarms.test.ts`: translate `AuditTests.alarmsByIdAndText` and `AuditContractTests.eachAlarmFieldByField` (less the Face ID alarm), `AuditBaseTests.thePrunedAlarmsLineKeepsTheSeqsDigitsAndRoundTrips`, `AuditContractTests.theStoredValuesKeepTheirRawValuesAndRoundTrip`, and, for the watch, `AuditTests.unseenDevices` and `AuditContractTests.unseenDevicesAreActiveOnesNeitherKnownNorThisOneInTheRostersOrder`, with `known` read as `acknowledged`. And, with `dev` exported from `test/support/security.ts` for Task 7 too:

```ts
export const dev = (id: string, o: Partial<Device> = {}): Device => ({ device_id: id, name: "Mac Chrome", platform: "web", key_storage: "webcrypto", roster_guard: "none",
  state: "active", awaiting: [], paired_at: "2026-11-07T22:02:00.000Z", revoked_at: null, approved_by: "terminal", sig_key_sha256: "ab".repeat(32),
  roster_key_sha256: null, build: null, rekey_pending: false, ...o });
it("aNewDevicesAlarmNamesItByTheDesignsLine", () => {      // 5.5
  expect(newDevice(dev("bbbbbbbbbbbb"), "2026-11-07T22:20:05.000Z", T0, LA)).toEqual({ id: "device:bbbbbbbbbbbb", kind: "newDevice",
    text: "New device paired: Mac Chrome (web), 14:02", raised_at: "2026-11-07T22:20:05.000Z", acknowledged_at: null, device_id: "bbbbbbbbbbbb" });
  expect(newDevice(dev("bbbbbbbbbbbb", { paired_at: "2026-11-06T22:02:00.000Z" }), "2026-11-07T22:20:05.000Z", T0, LA).text)
    .toBe("New device paired: Mac Chrome (web), 6 Nov 14:02");
});
it("aDeviceThatWasPendingRaisesItWhenItTurnsActive", () => {
  const acknowledged = new Set(["aaaaaaaaaaaa"]);
  expect(unacknowledged([dev("aaaaaaaaaaaa"), dev("bbbbbbbbbbbb", { state: "pending" })], acknowledged, "aaaaaaaaaaaa")).toEqual([]);
  expect(unacknowledged([dev("aaaaaaaaaaaa"), dev("bbbbbbbbbbbb")], acknowledged, "aaaaaaaaaaaa").map((d) => d.device_id)).toEqual(["bbbbbbbbbbbb"]);
  expect(unacknowledged([dev("bbbbbbbbbbbb", { state: "revoked" })], acknowledged, "aaaaaaaaaaaa")).toEqual([]);
});
```

In `state.test.ts`, on a database of its own:

```ts
it("anAlarmIsKeptOnceWhateverComesAgain", async () => {
  const a = chainBroken(7, "2026-11-07T22:20:05.000Z");
  expect(await state.commit({ raise: [a] })).toEqual([a]);
  expect(await state.commit({ raise: [a, chainPruned(7, "2026-11-07T22:21:00.000Z")] })).toEqual([]);      // the same id
  expect((await state.standing()).map((x) => x.id)).toEqual(["chain:7"]);
});
it("theAlarmStandsUntilAcknowledgedAndNeverComesBack", async () => {      // Review Focus 5
  await state.commit({ seedAcknowledged: ["aaaaaaaaaaaa"], raise: [] });
  const alarm = newDevice(dev("bbbbbbbbbbbb"), "2026-11-07T22:20:05.000Z", T0, LA);
  await state.commit({ raise: [alarm] });
  expect(await state.acknowledge("device:bbbbbbbbbbbb", "2026-11-07T22:30:00.000Z")).toBe(true);
  expect(await state.standing()).toEqual([]);
  expect([...(await state.acknowledged())!].sort()).toEqual(["aaaaaaaaaaaa", "bbbbbbbbbbbb"]);
  expect(await state.commit({ raise: [alarm] })).toEqual([]);                                             // kept as the record; not raised again
  expect(await state.acknowledge("device:bbbbbbbbbbbb", "2026-11-07T22:31:00.000Z")).toBe(false);
});
it("acknowledgingTheRewindResetsTheCheckpointAndKeepsTheAlarm", async () => {   // SyncEngineContractTests; C2.4
  await state.commit({ checkpoint: { seq: 905, hash: "ab".repeat(32) }, raise: [chainRewound(905, "2026-11-07T22:20:05.000Z")] });
  await state.acknowledge("chain:905", "2026-11-07T22:21:00.000Z");
  expect(await state.checkpoint()).toEqual(START);
  expect(await requested(db.transaction("audit").objectStore("audit").get("alarm:chain:905"))).toMatchObject({ acknowledged_at: "2026-11-07T22:21:00.000Z" });
});
it("acknowledgingABreakLeavesTheCheckpointWhereItWas", async () => { /* chainBroken(7): after acknowledge the checkpoint is still the one committed */ });
it("theFloorAndTheSeedAreWrittenOnce", async () => { /* commit({ floor: 40, seedAcknowledged: ["a"], raise: [] }) then ({ floor: 90, seedAcknowledged: ["b"], raise: [] }): floor() is 40, acknowledged() is {a} */ });
it("onlyAnAcknowledgedAlarmIsPrunedAndOnlyAfterThirtyDays", async () => { /* a standing alarm 60 days old stays; one acknowledged 31 days ago goes; one acknowledged 29 days ago stays */ });
it("aWriteThatFailsKeepsNothingOfIt", async () => { /* a commit whose alarms list holds a value IndexedDB cannot clone (a function planted by a cast) rejects, and checkpoint() is still START */ });
```

- [ ] **Step 2: Run** `npm test -- test/core/security`. Expected: FAIL (no modules).

- [ ] **Step 3: Implement** the three files.

- [ ] **Step 4: Run.** PASS.

- [ ] **Step 5: Ledger**: `AuditTests.swift`, `AuditBaseTests.swift`, `AuditContractTests.swift`: `done`, with by name the tests that have no counterpart (the Face ID alarm's fields). `RosterGuardTests.swift`, `KeyRingTests.swift`, `KeyRingContractTests.swift`, `KeyRingStagingTests.swift`, `KeyAccessTests.swift`, `SigningKeyAloneTests.swift`: `none` where an earlier plan has not said so (5.5: not ported).

- [ ] **Step 6: Commit**: subject `web: the device alarms, the roster watch by acknowledgement, and the audit store's one transaction`; paths `web/src/core/security/alarms.ts web/src/core/security/rosterWatch.ts web/src/core/security/state.ts web/test/core/security/alarms.test.ts web/test/core/security/state.test.ts web/test/PORT-LEDGER.md`.

### Task 6: The journal in the one door: every signed id is written before its signature (5.5, 7.8; Review Focus 3)

**Files:**
- Modify: `src/core/app/inboxApp.ts`, `src/core/item/answerFlow.ts`, `src/core/chat/model.ts`
- Test: `test/core/app/journalWiring.test.ts`, `test/core/net/endpoints.test.ts` (one addition)
- Modify: `test/PORT-LEDGER.md`

**Interfaces:**
- Consumes: `Journal`, `JournalError` (Task 4); `ClientDeps.journal`, `GatewayClient` (F14: rule 3 of "How a call goes" records the endpoint's journal id before anything is signed, and a journal that throws sends nothing); `InboxApp`, `AppEnv` (F20); `InboxSession` (W2-22, W3-13); `AnswerFlow` (W2-16 to W2-18, W3-8); `ChatModel` (W3-10); `Outbox` (W2-14); the endpoints `answer`, `reply`, `heldChat`, `postMessage`, `resendMessage` (W2-2, W3-2); `storeCouldNotBeRead` (F5); the session's test fixture of W2-22 and the chat's of W3-10.
- Produces (rows N8 and N11's first part):
  - `InboxApp.journal: Journal`, made over `env.db` at construction; every `GatewayClient` the app makes for an active key is given it as `journal`. The pairing's own clients are given none (their calls name no id).
  - `AnswerFlow`: a call that rejects with a `JournalError` is a write that never left. For `answer`, `reply` and `heldChat`: the result is `{ type: "refused", line: storeCouldNotBeRead }`, the strip shows that line for 2 s, the item leaves `sending`, and nothing is put into the outbox; a Reply's and a held Chat's text stays in its sheet's draft, as after any refusal. In the flush: the entry stays as it was and the flush ends, as for "any other failure" (W2-17).
  - `ChatModel`: a `send`, a chip's, a confirmation's or a `resend` whose call rejects with a `JournalError` puts the text back into the composer with the line `storeCouldNotBeRead`, as a refusal of the message does; a waiting message's flush keeps the entry.

**The rule this task pins.** The journal's row is written at the moment the request is signed, which is the moment it is sent: for a tap answered at once, at the tap; for an entry of the outbox, at the flush that sends it, "signed then and not before" (7.5), and not at the tap. A row whose request then never reaches hera is harmless: the journal may hold more than the audit, never less. Another tab's answer is in the journal before its request leaves, since both tabs write the one database (7.8).

- [ ] **Step 1: Write the failing tests.** `journalWiring.test.ts` builds an `InboxApp` with an active key over `ScriptedFetch` and one database (the fixture of `test/core/app/session.test.ts`), with a personal poll, a chat and a held message in the stream as W2's and W3's tests script them. `sent(path)` is the scripted requests whose path ends so. The six signed writes are one table, `WRITES`, each `{ name, path, pathEnds, run, idOf, accepted, lineOf, keptForLater }` (the scripted path, how its requests are found, the act, the id in the body hera was sent, the 202 to answer, the line the act's result shows, and whether what John gave is still his to send): `answer` (`flow.answer`), `reply` (`flow.reply`), `heldChat` (`flow.heldChat`), `message` (`chat.send`), `resend` (`chat.resend`), and `queuedAnswer` (an answer given offline, then `flow.flush()` once live).

```ts
it.each(WRITES)("anIdIsInTheJournalBeforeItsRequestLeaves: $name", async (w) => {
  let heldWhenItArrived: boolean | null = null;
  gateway.on("POST", w.path, async (request) => {                       // the scripted answer reads the database when the request arrives
    heldWhenItArrived = await app.journal.contains(w.idOf(request));     // answer_id or message_id of the body hera was sent
    return { status: 202, json: w.accepted(request) };
  });
  await w.run();
  expect(heldWhenItArrived).toBe(true);
});
it.each(WRITES)("anIdTheJournalCouldNotKeepIsNeverSent: $name", async (w) => {
  app.journal.record = () => Promise.reject(new JournalError(new Error("QuotaExceededError")));   // planted
  const result = await w.run();
  expect(sent(w.pathEnds)).toEqual([]);                                  // nothing left the device
  expect(w.lineOf(result)).toBe("Store could not be read.");
  expect(await w.keptForLater()).toBe(true);     // answer: not in the outbox and the item no longer sending; reply, heldChat: the text in its sheet draft;
                                                 // message, resend: the text in the composer; queuedAnswer: the entry still in the outbox
});
it("theOutboxJournalsAtTheFlushNotAtTheTap", async () => {
  // offline: flow.answer(...) resolves { type: "queued" }; journal.contains(answerId) is false. Live again, flow.flush(): the request leaves, and contains is true
});
it("aSecondSendOfTheSameIdRecordsItOnceWithTheLaterTime", async () => {
  // an answer whose 202 is lost goes to the outbox under its id and is flushed: two requests with one answer_id; the journal's row has kind "answer" and the later at
});
it("anAnswerAnotherTabJournalledIsHeldHere", async () => {
  // a second InboxApp over the same database and key: after the first one's answer, second.journal.contains(answerId) is true
});
it("thePairingsCallsAndEveryReadJournalNothing", async () => {
  // after a pairing's POST and its polls, a sync, an item read and a history read: the store "journal" holds no row
});
```

In `endpoints.test.ts`: `everyWriteThatCarriesAnIdNamesItForTheJournal`: for each exported function of `endpoints.ts` whose body, built from sample arguments, holds an `answer_id` or a `message_id` that is a string, `journal` is `{ id: <that id>, kind }` with `kind` `answer` for an `answer_id` and `message` for a `message_id`; for every other exported function `journal` is `null`. The test builds its table from `Object.keys` of the module, with one row of sample arguments for each function, and fails for an export that has no row, so that a call added later cannot go unlisted.

- [ ] **Step 2: Run** `npm test -- test/core/app/journalWiring.test.ts test/core/net/endpoints.test.ts`. Expected: FAIL (`app.journal` does not exist; a `JournalError` escapes the flow).

- [ ] **Step 3: Implement** the wiring and the three catches. No flow and no model calls `journal.record` itself: the client's rule 3 is the only writer.

- [ ] **Step 4: Run** `npm test`. Expected: PASS, the earlier plans' flow tests included (they hand the client no journal, or a journal that keeps everything).

- [ ] **Step 5: Ledger**: `AnswerFlowContractTests.swift`, `GatewayClientContractTests.swift`: a note that the journal's write is proved in `journalWiring.test.ts`. `InboxStoreContractTests.swift`: the journal's rows entered where they are still owed.

- [ ] **Step 6: Commit**: subject `web: every answer and message id is journalled before its request is signed, and one the journal cannot keep is never sent`; paths `web/src/core/app/inboxApp.ts web/src/core/item/answerFlow.ts web/src/core/chat/model.ts web/test/core/app/journalWiring.test.ts web/test/core/net/endpoints.test.ts web/test/PORT-LEDGER.md`.

### Task 7: The three checks at every change, and the alarms the app holds (C2.4, 5.5)

**Files:**
- Create: `src/core/security/watch.ts`
- Modify: `src/core/app/inboxApp.ts`
- Test: `test/core/security/watch.test.ts`, `test/core/app/inboxApp.test.ts` (additions)
- Modify: `test/PORT-LEDGER.md`

**Ports:** of `Net/SyncEngine.swift`: `applyPage`'s verdicts, `strangerAlarms`, `rosterAlarms`, `raise`, the verified audit's time; of `App/InboxApp.swift`: `alarms`, `acknowledge`.

**Interfaces:**
- Consumes: `verify`, `AuditVerdict`, `AuditCheckpoint` (Task 3); `Journal`, `strangers` (Task 4); `SecurityState`, `StateWrite`, `DeviceAlarm`, the factories, `unacknowledged` (Task 5); `SyncChange`, `SyncDeps` (F17, Task 1); `Cell` (F1); `parseWireTime`, `formatWireTime` (F4); `chain`, `auditPage` (Task 3) and `dev` (Task 5), of `test/support/security.ts`; `InboxApp` (F20, Task 6).
- Produces:
  - `watch.ts`:

```ts
export interface WatchDeps { state: SecurityState; journal: Journal; deviceId: string; now: () => number; timeZone: string }
export class SecurityWatch {
  constructor(deps: WatchDeps);
  readonly alarms: Cell<DeviceAlarm[]>;          // the standing ones, as the store last gave them
  start(): Promise<void>;                        // reads the standing alarms; prunes the acknowledged ones and the journal
  took(change: SyncChange): void;                // queues the checks of this change; never throws
  auditAfter(): Promise<number>;                 // the checkpoint's seq, once every change taken so far has been checked
  acknowledge(id: string): Promise<void>;
  idle(): Promise<void>;                         // resolves once the queue is empty
  stop(): void;                                  // the pairing ended: nothing more is checked or written
}
```

  - `InboxApp` gains `readonly watch: Cell<SecurityWatch | null>`, `readonly alarms: Cell<DeviceAlarm[]>` and `acknowledge(id: string): Promise<void>`. A watch is made where the app makes its engine and its session, over one `SecurityState` and the app's `journal`, and started before the engine; the engine's `SyncDeps.auditAfter` is the watch's; the engine's `onChange` hands each change to `watch.took` after the app's own cells; `alarms` mirrors the watch's cell and is `[]` with no watch; where the app ends a client (a revocation, a replacing pairing's commit) it calls `watch.stop()`.

**The checks of one change, in this order, the changes one after another:**
1. **The chain**, when the change carries an `audit` page: `verify(page.records, await state.checkpoint(), page.base, page.head)`.

| Verdict | Alarms | The checkpoint written |
|---|---|---|
| `ok` | none | its checkpoint |
| `broken` at `s` | `chainBroken(s)` | none: the stored one stays |
| `prunedPastCheckpoint` with `s` | `chainPruned(s)`, then those of `then` | that of `then`, if it has one |
| `endsBeforeCheckpoint` with `s` | `chainRewound(s)` | none |

2. **The floor.** Where `state.floor()` is `null`, the floor written with this change is the page's `head`, and no record of this page is a stranger: a browser that answered before it kept a journal (W2's staging answers) raises nothing for them, and one freshly paired has signed nothing yet.
3. **The strangers**, among the page's records above the floor: `strangers(records, deviceId, await journal.holding(<their ids>), floor)`, each an alarm `stranger(id, <this device's name>, now)`; the name is the roster's entry of `deviceId`, from the change's roster or the last one seen, or `this browser` (Appendix A's `thisBrowser`) before any.
4. **The roster**, when the change carries one: where `state.acknowledged()` is `null`, every id of the roster is the seed and nothing is raised, an empty roster too; else each of `unacknowledged(roster, acknowledged, deviceId)` is an alarm `newDevice(device, now, nowMs, timeZone)`.
5. **One write**: `state.commit` with the checkpoint, the floor, the seed, the alarms, and `verifiedAtMs` (the change's `serverTime`, parsed) when the verdict's checkpoint reaches the page's `head` and the change carries a `serverTime`. Then `alarms` takes `state.standing()`, whatever this change raised, so that a tab shows what another tab raised or acknowledged at its own next change. After a write that set `verifiedAtMs`: `journal.prune(now, verifiedAtMs)`.
6. A check that throws (the store, the journal) is caught: nothing is written for that change, the checkpoint stays, and `auditAfter()` gives the same seq again, so that the next sync asks the same records.

A change with `revoked` stops the watch. `acknowledge(id)` is `state.acknowledge(id, now)` and then the cell.

- [ ] **Step 1: Write the failing tests.** `watch.test.ts`, with `OWN = "7c1e2b9a40d3"`, a database of its own, `SIGNED` and `STRANGE` two UUIDs of the test's own, `change(p)` a `SyncChange` with every other member empty, and `await watch.idle()` after each `took`:

```ts
it("aBreakRaisesItsAlarmOnceAndKeepsTheCheckpoint", async () => {      // SyncEngineContractTests
  const records = await chain(1, 3); records[1] = { ...records[1]!, hash: "ab".repeat(32) };
  watch.took(change({ audit: auditPage(records) })); await watch.idle();
  expect(watch.alarms.get().map((a) => [a.id, a.text])).toEqual([["chain:2", "The audit chain broke at record 2."]]);
  expect(await watch.auditAfter()).toBe(0);
  watch.took(change({ audit: auditPage(records) })); await watch.idle();
  expect(watch.alarms.get()).toHaveLength(1);
});
it("anAnswerInThisDevicesNameThatItDidNotSignRaisesItsAlarm", async () => {      // Review Focus 3; SyncEngineTests.strangerAnswersRaiseTheirAlarm
  watch.took(change({ audit: auditPage(await chain(1, 2)), roster: [dev(OWN, { name: "Phone Safari" })] })); await watch.idle();     // the floor is 2
  const next = (await chain(3, 4)).map((r) => ({ ...r, device_id: OWN }));
  next[0] = { ...next[0]!, answer_id: SIGNED }; next[1] = { ...next[1]!, answer_id: STRANGE };
  await journal.record(SIGNED, "answer", T0);
  watch.took(change({ audit: auditPage(next) })); await watch.idle();
  expect(watch.alarms.get().map((a) => [a.id, a.text])).toEqual([["stranger:" + STRANGE, "An answer was recorded in your Phone Safari's name that it did not send"]]);
});
it("anAnswerAnotherTabSignedRaisesNone", async () => {
  // a second Journal over the same database records the id before the page that names it is taken: no alarm
});
it("answersFromBeforeTheJournalExistedRaiseNothing", async () => {
  // the first page ever taken holds an own record with an answer_id the journal lacks: no alarm, and state.floor() is that page's head
});
it("theFirstRosterSeedsAndRaisesNothing", async () => {     // SyncEngineContractTests.theFirstSyncSeedsTheKnownDevicesAndLaterOnesAlarm, anEmptyFirstRosterIsStillTheSeed
  watch.took(change({ roster: [dev("aaaaaaaaaaaa"), dev("cccccccccccc"), dev(OWN)] })); await watch.idle();
  expect(watch.alarms.get()).toEqual([]);
  expect([...(await state.acknowledged())!].sort()).toEqual(["aaaaaaaaaaaa", "cccccccccccc", OWN].sort());
});
it("aDevicePairedElsewhereRaisesOneAlarmOnThisBrowser", async () => {   // Review Focus 5
  watch.took(change({ roster: [dev(OWN)] })); await watch.idle();
  const roster = [dev(OWN), dev("dddddddddddd", { name: "Mac Chrome" })];
  watch.took(change({ roster })); watch.took(change({ roster })); await watch.idle();
  expect(watch.alarms.get().map((a) => [a.id, a.text])).toEqual([["device:dddddddddddd", "New device paired: Mac Chrome (web), 14:02"]]);
  await watch.acknowledge("device:dddddddddddd");
  watch.took(change({ roster })); await watch.idle();
  expect(watch.alarms.get()).toEqual([]);
});
it("auditAfterWaitsForTheChangesItWasGiven", async () => {
  watch.took(change({ audit: auditPage(await chain(1, 1000), { head: 1500, more: true }) }));
  expect(await watch.auditAfter()).toBe(1000);              // not 0: the answer waits for the check that was queued
});
it("aStoreThatThrowsWritesNothingAndTheSameRecordsAreAskedAgain", async () => { /* db.close() before took: idle() resolves, alarms is unchanged; on a fresh
  watch over a reopened database auditAfter() is 0 */ });
```

Translate also `SyncEngineContractTests.anAuditThatEndsBeforeTheCheckpointRaisesItsAlarmAndMovesNothing` (`chain:905`), `aCheckpointThePruneOvertookRaisesItsAlarmAndMovesToTheBase`, `strangersAreNamedByTheIdTheJournalLacks`, `aBreakWhileTheAuditHasMoreEndsTheSync` (the watch's half: `auditAfter()` does not move, which Task 1's engine turns into `backoff`), `lastSyncAtWaitsForTheAuditToBeVerifiedToItsHead` (its half that survives: `verifiedAtMs` is written only when the checkpoint reaches `head`); `AuditPrunedVerdictTests`' two (`chain:10` then the checkpoint of the base 500; with a break after the prune, `[chain:10, chain:501]`, the old checkpoint and no verified time); and `JournalFloorTests.aSyncThatVerifiesTheAuditToItsHeadSetsTheFloorThePruneKeeps`.

In `inboxApp.test.ts`: `aRosterEventOnTheStreamRaisesItToo` (the app over `ScriptedFetch`: after the first sync, a `roster` frame whose device is new and active: `app.alarms` holds `device:<id>`; this is `SyncEngineContractTests.theLiveLoopAppliesEachFrameAndReportsIt`'s alarm); `anAlarmAcknowledgedLeavesTheAlarmsAtOnce` and `anAlarmJohnAcknowledgedNoLongerStands` (`InboxAppContractTests`, with a `chain:7` and a `device:` alarm in the Face ID alarm's place: nothing is sent to hera by an acknowledgement); `theSyncAsksFromTheCheckpointTheWatchHolds` (the second `GET /v1/sync` carries `audit_after=<the first page's head>`); `aRevocationStopsTheWatchAndTheWipeTakesItsStores`.

- [ ] **Step 2: Run** `npm test -- test/core/security/watch.test.ts test/core/app/inboxApp.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `watch.ts` and the app's wiring. The queue is a promise chain: `took` appends, `auditAfter` and `idle` await its tail.

- [ ] **Step 4: Run** `npm test`. PASS.

- [ ] **Step 5: Ledger**: `SyncEngineContractTests.swift`, `SyncEngineTests.swift`, `AuditPrunedVerdictTests.swift`, `JournalFloorTests.swift`: the tests above entered; without a counterpart, by name: `withoutAPairingNothingIsAttributedToTheDevice` (a watch exists only with a pairing), `aDeviceThisDeviceApprovedRaisesNoAlarm`, `aRefusedApprovalLeavesTheDeviceUnknownAndALostOneKnown`, `anAbsentKnownSetStaysAbsentAndAKnownDeviceStays` (no browser approves another). `InboxAppContractTests.swift`: the two alarm tests entered; `aFaceIDChangeIsNotedAtTheForegroundAndTheRosterSaysWhyItCouldNotSign` and `aRosterActThatFindsFaceIDChangedRaisesTheAlarm` without a counterpart.

- [ ] **Step 6: Commit**: subject `web: the audit chain, the journal and the roster checked at every change, and the alarms the app holds`; paths `web/src/core/security/watch.ts web/src/core/app/inboxApp.ts web/test/core/security/watch.test.ts web/test/core/app/inboxApp.test.ts web/test/PORT-LEDGER.md`.

### Task 8: The history's days, the day's line, and what a row offers (S5.4, C1.5)

**Files:**
- Create: `src/core/history/days.ts`, `src/core/history/noticeActions.ts`
- Test: `test/core/history/days.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `History/History.swift`, `History/NoticeActions.swift`.

**Interfaces:**
- Consumes: `Item` (F7); `chatAction` (W2-4); `today`, `dayToday`, `dayYesterday`, `dayOf`, `confirmUndoDecision` (Task 2); `parseWireTime` (F4); `fixture`, `decodeItem`.
- Produces:

```ts
export interface HistoryDay { startMs: number; title: string; items: Item[] }      // startMs: the day's local midnight in the zone
export type HistoryAction = { type: "markUnread" } | { type: "chat" } | { type: "undoDecision"; steward: string; decision: string };
export function historyOrder(a: Item, b: Item): number;                              // newest reason.at first; ties by id, the greater first (C3.2)
export function historyDays(items: readonly Item[], nowMs: number, timeZone: string): HistoryDay[];
export function medianSeconds(durationsMs: readonly number[]): string | null;
export function todayLine(items: readonly Item[], answerDurationsMs: readonly number[], nowMs: number, timeZone: string): string;
export function historyActions(item: Item): HistoryAction[];
export function recentlyAnswered(items: readonly Item[]): Item[];
export function undoConfirmation(decision: string): string;
export function dayStartMs(atMs: number, timeZone: string): number;
```

  `noticeActions.ts`: `export const MOST_IN_A_BATCH = 200`; `canBatch(items: readonly Item[]): boolean` (one to 200 items, each of kind `notice`). Where an earlier plan already exports a function of this rule (`grep -rn canBatch src`), this file re-exports it and the tests run against that.

**The rules.**
- **Days.** An item without a `reason` has no day. The rest are sorted by `historyOrder` and grouped by the local calendar day of `reason.at` in the zone, a day of 23 or 25 hours being one day. Titles: `Today`; `Yesterday` for the day that holds the moment one second before today's start; else `dayOf`. Two days that happen to share a title stay two days.
- **The day's line** counts the items whose `reason.at` falls in today's local day, by `reason.code`: answered is `answered`, `answered_text`, `answered_chat`; elsewhere is `answered_on_discord`, `answered_in_pane`, `superseded`, `question_gone`, `session_ended`, `resolved_in_session`, `default_applied`, `dropped`, `cleared`; read is `marked_read`, `noise`, `done_for_now`; handled is their sum. Every other code (`policy`, `not_sent_restart`, `uncertain`, `refused`, `not_applied`, `awaiting_confirmation`, one this build does not know) is counted nowhere. The line is `today(handled, answered, medianSeconds(durations), elsewhere, read)`.
- **The median**, in whole milliseconds: `twice` is twice the middle value of the sorted durations for an odd count and the sum of the two middle ones for an even count; `tenths = Math.floor((twice + 100) / 200)`; the text is `tenths / 10` with one decimal. No durations, `null`.
- **Actions**, by the item's `state`: `marked_read` offers `markUnread`; `answered` offers `chat` where `chatAction(item)` says the item's Chat opens a chat (`openChat` or `ownChat`: never a held Chat and never No, then chat), and then `undoDecision` where both `asker.steward` and `answer.decision` are set; every other state, one this build does not know too, offers nothing.
- **Recently Answered** keeps the three answered codes, in `historyOrder`, with no limit of age.

- [ ] **Step 1: Write the failing tests.** With `at = (id: string, code: string, iso: string) =>` the sample `answered` decoded, its `id` and its `reason` (`{ code, text: code, at: iso }`) replaced:

```ts
it("theMedianIsOfTheDurationsInWholeMilliseconds", () => {     // HistoryContractTests
  const cases: [number[], string][] = [[[9000], "9.0"], [[9000, 10600], "9.8"], [[10600, 9000, 4000], "9.0"], [[3000, 1000, 2000, 5000, 4000], "3.0"],
    [[4000, 10600, 9000, 10700], "9.8"], [[1000, 1000, 1000, 100000], "1.0"], [[9000, 10699], "9.8"], [[9000, 10700], "9.9"], [[50], "0.1"], [[49], "0.0"],
    [[0], "0.0"], [[125000], "125.0"]];
  for (const [durations, text] of cases) expect(medianSeconds(durations), String(durations)).toBe(text);
  expect(medianSeconds([])).toBeNull();
});
it("aDayIsTheLocalDayBothEndsIncluded", () => {                // HistoryContractTests; T0 is 14:20 on 7 November in LA, whose day began at 08:00Z
  const days = historyDays([at("qna:000000000001", "answered", "2026-11-07T08:00:00.000Z"), at("qna:000000000002", "answered", "2026-11-07T07:59:59.999Z"),
    at("qna:000000000003", "answered", "2026-11-05T20:00:00.000Z")], T0, LA);
  expect(days.map((d) => d.title)).toEqual(["Today", "Yesterday", "Thursday 5 November"]);
  expect(days[0]!.startMs).toBe(Date.parse("2026-11-07T08:00:00.000Z"));
});
it("tiesComeByIdTheGreaterFirstAsHeraPagesThem", () => {       // C3.2; Swift's own order put the lesser id first
  const same = "2026-11-07T21:00:00.000Z";
  const days = historyDays([at("qna:00000000000a", "answered", same), at("qna:00000000000c", "answered", same), at("qna:00000000000b", "answered", same)], T0, LA);
  expect(days[0]!.items.map((i) => i.id)).toEqual(["qna:00000000000c", "qna:00000000000b", "qna:00000000000a"]);
});
```

Translate, under their Swift names, from `HistoryTests.swift`: `daysAndTheTodayLine` (`Today: 4 handled \u00B7 2 answered (median 9.8 s) \u00B7 1 elsewhere \u00B7 1 read` for the durations 9000 and 10600, `policy` counted nowhere), `actions`, `batches`; and from `HistoryContractTests.swift`: `theFixtureHasOneItemInTheHistory`, `theTimeZoneDecidesTheDays`, `aDayOfTwentyFiveOrTwentyThreeHoursIsOneDay`, `anItemWithNoReasonHasNoDay`, `olderDaysAreTitledByWeekdayDayAndMonthInEnglish`, `twoDaysWithOneTitleStayTwoDays`, `eachDayIsKnownByItsStart`, `everyReasonCodeHasItsOneBucket`, `handledIsTheSumOfItsParts`, `onlyTheLocalDayCounts`, `theDesignsOwnExampleOfTheLine`, `theLinesTheHistoryAdds`, `theActionsFollowTheItemsState`, `theHistoryOffersChatOnlyWhereItOpensAChat`, `anAnsweredItemOffersChatAndAStewardsDecisionItsUndo`, `recentlyAnsweredKeepsJohnsOwnAnswersNewestFirst`, `aBatchTakesOneToTwoHundredNoticesAndNothingElse`, `theHistoryActionsFixtureHasAnItemForEachActionTheHistoryOffers` (the samples `answered`, `history-decision`, `history-read`, `history-noise`), and `itemsComeNewestFirstThenByIdWhateverTheOrderGiven` with its expected ties turned to the contracts' order. From `DialogWireContractTests.swift`: `answeredChatIsAnAnswerInTheHistory`.

- [ ] **Step 2: Run** `npm test -- test/core/history/days.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the two files. A local day's start is found with `Intl.DateTimeFormat` (the zone's own year, month and day of a moment), never by subtracting 24 hours.
- [ ] **Step 4: Run.** PASS.
- [ ] **Step 5: Ledger**: `HistoryTests.swift`: `done`. `HistoryContractTests.swift`: `part`, with `theHistoryAndBatchScreensOwnWordsReadAsWritten` Task 2's, and without a counterpart `theStoresHistoryReadsAsTheDaysInItsOwnOrder` (no store: 7.3) and `theTypesAreValuesTheAppCanBuild`. `DialogWireContractTests.swift`: the test entered.
- [ ] **Step 6: Commit**: subject `web: the history's days, the day's line and its median, and what a row offers`; paths `web/src/core/history web/test/core/history/days.test.ts web/test/PORT-LEDGER.md`.

### Task 9: The history's read, its search, and the decision's undo on the wire (C3.2, C3.4)

**Files:**
- Create: `src/core/wire/history.ts`, `src/core/history/search.ts`
- Modify: `src/core/net/endpoints.ts`, `src/core/wire/ids.ts`
- Test: `test/core/history/search.test.ts`, `test/core/net/endpoints.test.ts` (additions), `test/core/wire/primitives.test.ts` (one addition)
- Modify: `test/PORT-LEDGER.md`

**Ports:** `History/HistorySearch.swift`; of `Net/Endpoints.swift` the calls `history` and `undoDecision`.

**Interfaces:**
- Consumes: `Endpoint<R>`, `GatewayError` (F14); the readers, `decodeItem`, `Item` (F4, F7); `HoldAccepted`, `decodeHoldAccepted` (W2-2); `isStewardName` (F4); `offline`, `searchFailed` (F5, Task 2).
- Produces:
  - `ids.ts`: `isDecision(text: string): boolean` (`D-[1-9][0-9]{0,5}`, whole).
  - `wire/history.ts`: `export interface HistoryResponse { items: (Item | null)[]; next_cursor: string | null; head: number }`; `decodeHistory(raw: JsonValue): HistoryResponse` (an element that cannot be read is `null` and costs the others nothing).
  - `endpoints.ts`: `history(q: { since?: string; q?: string; limit?: number; cursor?: string }): Endpoint<HistoryResponse>`: `GET /v1/history`, the query in the order `since`, `q`, `limit`, `cursor`, each only when given; a `limit` outside 1 to 200 throws a `RangeError`. `undoDecision(steward: string, decision: string, holdMs: number): Endpoint<HoldAccepted>`: `POST /v1/decisions/{steward}/{decision}/undo` with the body `{"confirmed": true, "hold_ms"}`; a steward that fails `isStewardName` or a decision that fails `isDecision` throws a `RangeError`. Both are signed `sig`, with `journal` `null`.
  - `search.ts`:

```ts
export const SEARCH_DEBOUNCE_MS = 400;
export const SEARCH_LIMIT = 200;
export interface SearchResults { items: Item[]; unreadable: number; next: string | null; paging: boolean; pageLine: string | null }
export type SearchPhase = { type: "asking" } | { type: "found"; results: SearchResults } | { type: "failed"; line: string };
export class HistorySearch {
  constructor(query: string);
  readonly query: string;
  readonly phase: SearchPhase;
  took(page: HistoryResponse, query: string, cursor: string | null): void;
  missed(line: string, query: string, cursor: string | null): void;
  askForNextPage(): string | null;
}
export function trimmedQuery(typed: string): string;
export function searchAsking(query: string, held: HistorySearch | null): HistorySearch;      // held, when it is of this query; else a new one
export function phaseFor(search: HistorySearch | null, typed: string): SearchPhase | null;   // null for a blank text; asking for a text not yet asked
export function hasNothing(results: SearchResults): boolean;                                 // no item, none unreadable, no page left
export function searchLine(error: unknown, lastSynced: string | null): string | null;
```

  `took` and `missed` change nothing for another query. A first page (`cursor` `null`) replaces what stood; a later one is appended only while the results still wait at that cursor, and is dropped otherwise. A later page that did not come keeps the earlier pages, sets `pageLine` and asks for no further page until one comes at that cursor. `searchLine`: an aborted call, `null`; a refusal, hera's `error.reason`; `transport`, `offline(lastSynced)`; anything else, `searchFailed`.

- [ ] **Step 1: Write the failing tests.** In `endpoints.test.ts`:

```ts
it("theHistorysCallCarriesOnlyWhatItIsGiven", () => {
  expect([history({}).method, history({}).path, history({}).query, history({}).journal]).toEqual(["GET", "/v1/history", [], null]);
  expect(history({ q: 'fix: 50% of "tests" & more', limit: 200, cursor: "c1" }).query).toEqual([["q", 'fix: 50% of "tests" & more'], ["limit", "200"], ["cursor", "c1"]]);
  expect(() => history({ limit: 201 })).toThrow(RangeError);
});
it("aDecisionsUndoIsConfirmedAndHeld", () => {
  const e = undoDecision("nix-steward", "D-3", 3000);
  expect([e.method, e.path, e.body, e.signWith, e.journal]).toEqual(["POST", "/v1/decisions/nix-steward/D-3/undo", { confirmed: true, hold_ms: 3000 }, "sig", null]);
  for (const bad of ["D-0", "D-03", "d-3", "D-3/../x", "D-1234567"]) expect(() => undoDecision("nix-steward", bad, 0), bad).toThrow(RangeError);
  expect(() => undoDecision("nix", "D-3", 0)).toThrow(RangeError);
});
```

In `primitives.test.ts`: `isDecision` takes `D-1`, `D-3` and `D-999999`, and refuses `D-0`, `D-03`, `d-3`, `D-`, `D-1234567` and `D-3` followed by a space.

`search.test.ts`: translate the fourteen tests of `HistorySearchTests.swift` under their names, `theLineOfAFailureIsHerasOwnOrTheDevicesOwn` with a 403 refusal `Not allowed.`, a `transport` error (`Offline \u00B7 last synced 14:02`, and `Offline` with `null`), a `decoding` and a `notPaired` error (`Search failed.`) and an `aborted` one (`null`).

- [ ] **Step 2: Run** `npm test -- test/core/history/search.test.ts test/core/net/endpoints.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `HistorySearch` is a plain object with private fields: its phase changes only through its three methods.
- [ ] **Step 4: Run.** PASS; Task 6's `everyWriteThatCarriesAnIdNamesItForTheJournal` gains a row for each of the two calls and still passes.
- [ ] **Step 5: Ledger**: `HistorySearchTests.swift`: `done`. `GatewayClientContractTests.swift`: `everyCallOfC31` now holds these two.
- [ ] **Step 6: Commit**: subject `web: the history's pages and search on the wire, a search's state, and the decision's undo`; paths `web/src/core/wire/history.ts web/src/core/wire/ids.ts web/src/core/history/search.ts web/src/core/net/endpoints.ts web/test/core web/test/PORT-LEDGER.md`.

### Task 10: The history's model: pages in memory, what left the stream, the search, Mark unread and `D-n undo` (S5.4, 7.3, C3.3, C3.4)

**Files:**
- Create: `src/core/history/model.ts`
- Modify: `src/core/item/answerFlow.ts`
- Test: `test/core/history/model.test.ts`, `test/core/item/flowText.test.ts` (additions)
- Modify: `test/PORT-LEDGER.md`

**Ports:** of `Item/AnswerFlow.swift` the ops `unread` and `undoDecision`; of `HistoryView.swift` what the view decided: which items are shown, when the store is read again, the search's debounce. The store's read becomes hera's pages, since the cache keeps no history (7.3).

**Interfaces:**
- Consumes: Tasks 8 and 9; `AnswerFlow`, `WriteOp`, `FlowResult` (W2-16, W2-18); `markRead` (W2-2); `TimingLog` (W2-8); `GatewayClient`, `GatewayError` (F14); `Health` (F9); `Cell` (F1); `reconciliation`, `markedUnread`, `decisionUndo`, `nothingToShowWhileUnreachable` (Tasks 2, W4-4); `TestClock`, `ScriptedFetch`.
- Produces:
  - `WriteOp` gains `{ type: "unread"; itemId: string; title: string | null }` and `{ type: "undoDecision"; itemId: string; steward: string; decision: string }` (row N9). `write(op, null)` for them: `markRead(itemId, false, null, holdMs)` under the strip `markedUnread(title)`, the title left out with one middle dot when it is `null`; `undoDecision(steward, decision, holdMs)` under `decisionUndo(decision, steward)`. Each is held, undone and settled as W2-18's other writes are, and its refusal shows hera's line (`Item changed: look again.`, `No such decision.`, `A chat leaves with Done for now.`).
  - `model.ts`:

```ts
export const HISTORY_PAGE = 100;
export const HISTORY_REREAD_MS = 60_000;
export const HISTORY_PAGES_AT_ONCE = 5;
export interface HistoryView { days: HistoryDay[]; today: string | null; footer: string | null; line: string | null; loading: boolean; hasMore: boolean;
  recent: boolean; search: SearchPhase | null }
export interface HistoryDeps { client: Pick<GatewayClient, "call">; flow: AnswerFlow; timing: TimingLog; health: () => Health | null; offline: () => boolean;
  offlineLine: () => string; lastSynced: () => string | null; now: () => number; sleep: (ms: number, signal: AbortSignal) => Promise<void>; timeZone: string }
export class HistoryModel {
  constructor(deps: HistoryDeps);                 // it takes no database
  readonly view: Cell<HistoryView>;
  show(): Promise<void>;
  hide(): void;                                   // the screen went: the search and its words go, the pages stay
  departed(snapshots: readonly Item[]): void;     // each change's snapshots
  typed(text: string): void;
  setRecent(on: boolean): void;
  more(): Promise<void>;
  markUnread(item: Item): Promise<FlowResult>;
  undoDecision(item: Item): Promise<FlowResult>;  // after its confirmation
  refresh(): void;                                // once a minute while shown, and after the health changed: titles, the day's line, the footer
  forget(): void;                                 // a purge, and the session's close: everything goes
}
```

**The rules.**
1. **Pages.** `show()` reads `history({ limit: 100 })` when nothing is held or the last read began 60 s ago or more, then goes on by `next_cursor` while the last readable item of the page still lies in today's local day and fewer than five pages have been read in this `show`. `more()` reads the next page. Items are held by id; of two snapshots of one item the greater `rev` stays. An unreadable element is counted, never shown.
2. **What left the stream.** `departed`: a snapshot whose `stream` is `null` and that carries a `reason` joins the held items at once, with no read; one whose `stream` is not `null` leaves them, as an item marked unread does. This is what the native view got from its store at each update.
3. **The day's line** is `todayLine(held, await timing.todayAnswerDurationsMs(now, zone), now, zone)`, and is `null` until the held pages reach before today's start or the last page had no `next_cursor`: a count of half a day is not shown.
4. **The footer** is `reconciliation(discord_pages, app_items, missed_menus)` of the health snapshot's `reconciliation`, `null` without one.
5. **The search.** `typed(text)` keeps the words in the model and nowhere else. A blank text ends the search. Else `view.search` is `phaseFor(...)` at once, and after 400 ms with no further `typed` the model calls `history({ q: trimmedQuery(text), limit: 200 })`; a text typed meanwhile aborts the call on its way. While a search is on, the days are those of its results, and none while it is asking or failed; `more()` then asks `askForNextPage()`'s cursor. A failure's line is `searchLine(error, lastSynced())`.
6. **Recently Answered** shows `recentlyAnswered` of whatever the list would show.
7. **Offline.** While `offline()`: with nothing held, `line` is `nothingToShowWhileUnreachable` and no call is made; with rows, they stay and `line` is `offlineLine()`. A refusal's line is hera's `error.reason`; a 429 is asked again once its `retry_after_s` has passed, while the screen is still shown.
8. **The writes.** `markUnread(item)` is `flow.write({ type: "unread", itemId: item.id, title: <the asker's title, null for a withheld item> }, null)`; `undoDecision(item)` is `flow.write({ type: "undoDecision", itemId: item.id, steward: item.asker.steward, decision: item.answer.decision }, null)`, and where its result is `held`, `timing.corrected(item.id)` (S5.6: a decision undone corrects a full-swipe answer given within ten minutes). An item that offers neither action resolves `{ type: "refused", line: "" }` and sends nothing.

- [ ] **Step 1: Write the failing tests.** `model.test.ts`, with `page(items, next)` a scripted answer of `GET /v1/history`:

```ts
it("thePagesAreReadFromHeraAndKeptInMemoryOnly", async () => {
  // GET /v1/history?limit=100 answers [history-decision, answered, history-read] with next_cursor null
  await model.show();
  expect(model.view.get().days.map((d) => [d.title, d.items.map((i) => i.id)])).toEqual([["Today",
    ["qna:e1e2e3e4e5e6", "stq:nix-steward:nix-3", "page:8899aabbccddeeff0011223344556677"]]]);
  expect(model.view.get().today).toBe("Today: 3 handled \u00B7 2 answered \u00B7 0 elsewhere \u00B7 1 read");
  expect(HistoryModel.length).toBe(1);                                   // one argument, and HistoryDeps has no db
});
it("theDaysLineWaitsUntilThePagesReachPastTodaysStart", async () => { /* a first page of 100 items all of today with next_cursor "c1": after show(), four
  more pages were asked (cursor c1 to c4, five in all), today is null and hasMore true; when page 2 ends with an item of yesterday, reading stops there
  and today is a line */ });
it("anItemThatLeavesTheStreamJoinsWithoutARead", async () => {           // InboxAppContractTests.eachChangeTheStoreTakesIsAnUpdateTheHistoryReadsAgainOn
  await model.show(); const before = gateway.requests.length;
  model.departed([leftWith("qna:00000000000f", "answered_in_pane", T0 - 1000)]);
  expect(model.view.get().days[0]!.items[0]!.id).toBe("qna:00000000000f");
  model.departed([{ ...sample("history-read"), stream: "rest", reason: null }]);      // marked unread: back in its run
  expect(ids(model)).not.toContain("page:8899aabbccddeeff0011223344556677");
  expect(gateway.requests.length).toBe(before);
});
it("aSearchWaitsFourHundredMillisecondsAndAsksOnlyTheLastText", async () => {
  model.typed("ze"); await clock.advance(399); model.typed("zeb"); await clock.advance(399);
  expect(sent("/v1/history").filter((r) => r.query.includes("q="))).toEqual([]);
  expect(model.view.get().search).toEqual({ type: "asking" });
  await clock.advance(1);
  expect(sent("/v1/history").at(-1)!.query).toBe("q=zeb&limit=200");
});
it("theWordsOfASearchAreKeptNowhereButTheModelAndTheRequest", async () => {
  // after a search for "zebra crossing" has answered: every store of the database, read whole, holds no "zebra"; hide() then leaves view.search null,
  // and a later show() asks no q
});
it("offlineWithNothingHeldSaysSoAndAsksNothing", async () => { /* offline() true: show() makes no request; line is "Nothing to show while hera is unreachable" */ });
it("offlineKeepsTheRowsItHolds", async () => { /* show() live, then offline: the days stay and line is "Offline \u00B7 last synced 14:20" */ });
it("markUnreadAndTheDecisionsUndoGoThroughTheFlow", async () => {
  await model.markUnread(sample("history-read"));
  expect(lastBody("/read")).toEqual({ read: false, reason: null, hold_ms: 3000 });
  expect(flow.strip.get()!.text).toBe("Marked unread \u00B7 director \u00B7 Undo");
  await model.undoDecision(sample("history-decision"));
  expect(sent("/v1/decisions/nix-steward/D-3/undo")).toHaveLength(1);
  expect(flow.strip.get()!.text).toBe("D-3 undo \u00B7 nix-steward \u00B7 Undo");
});
it("aDecisionUndoneCorrectsAFullSwipeWithinTenMinutes", async () => { /* InboxAppContractTests.chatOpenedAndADecisionUndoneCorrectAFullSwipeWithinTenMinutes,
  its decision half: a full-swipe answer logged for the item, then undoDecision held: timing.records(0) has corrected true */ });
it("forgetEmptiesEverything", () => { /* after forget(): days [], today null, search null */ });
```

In `flowText.test.ts`: `AnswerFlowContractTests.eachWriteCallsItsEndpointWithItsLine`'s rows for `unread` and `undoDecision`, and `anUnreadHeraRefusesShowsHerLine` (409 `item_changed`: `Item changed: look again.` for 2 s, nothing held).

- [ ] **Step 2: Run** `npm test -- test/core/history/model.test.ts test/core/item/flowText.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the model and the two ops.
- [ ] **Step 4: Run** `npm test`. PASS.
- [ ] **Step 5: Ledger**: `AnswerFlowContractTests.swift`: `eachWriteCallsItsEndpointWithItsLine` complete. `InboxAppContractTests.swift`: the two tests entered. `HistoryContractTests.swift`: `done`.
- [ ] **Step 6: Commit**: subject `web: the history read from hera into memory, what left the stream joined without a read, its search, Mark unread and D-n undo`; paths `web/src/core/history/model.ts web/src/core/item/answerFlow.ts web/test/core/history/model.test.ts web/test/core/item/flowText.test.ts web/test/PORT-LEDGER.md`.

### Task 11: What Health draws of the snapshot (C10, S12.10, section 8)

**Files:**
- Create: `src/core/health/screen.ts`
- Test: `test/core/health/screen.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** what `HealthView.swift` decides of its rows, less the builds, the listener, the roster and its acts; `HealthLines` of `Stream/Freshness.swift`.

**Interfaces:**
- Consumes: `Health`, `Counts` (F9, Task 1); `freshnessSegments`, `freshnessText` (W2-7, Task 1); `SyncState`, `Connection` (F17); `DeviceAlarm` (Task 5); the lines of Task 2; `since`, `asOf`, `hms`, `fleetSourceFailed` (W2-3, W4-4); `decodeHealth`, `fixture`.
- Produces:

```ts
export interface HealthRow { key: string; label: string | null; value: string; note: string | null }
export interface HealthSection { key: string; title: string; rows: HealthRow[] }
export interface HealthAlarm { id: string; text: string; since: string }
export interface HealthScreen { freshness: string; asOf: string | null; alarms: HealthAlarm[]; sections: HealthSection[]; updateReady: boolean }
export function healthScreen(p: { state: SyncState["name"]; connection: Connection; health: Health | null; counts: Counts | null;
  alarms: readonly DeviceAlarm[]; updateReady: boolean; nowMs: number; timeZone: string }): HealthScreen;
```

**What it gives.** `freshness` is every segment, whole (`freshnessText(freshnessSegments({ ..., alarms: alarms.length, updateReady }))`); `asOf` is `asOf(hms(health.at))`; `alarms` are the standing ones in their order, each with `since(dated(raised_at))`. With no snapshot there are no sections. Else these, in this order, a block the snapshot lacks leaving its section out, a time drawn by `dated`, an absent value by `noValue`:

| Section (`key`, title) | Rows (`key`: label, value) |
|---|---|
| `gateway`, `gateway` | `env`: `environment`, as served; `commit`: `commit`, `shortCommit`; `started`: `started`; `proxy`: `proxy`, as served, only while the snapshot has one |
| `scanner`, `scanner` | `last_pass`: `lastPass`, with seconds; `ok`: `lastPassSucceeded`, `yesOrNo`; `silent`: `silentFor`, `seconds`; `reached`: `hostsReached`, `list`, only when not empty; `failed`: `hostsFailed`, likewise |
| `hosts`, `hosts` | one for each host, `host:<name>`: the name, `hostHealth(reachable, since, open_items, blocking_items)`; no section without a host |
| `sources`, `sources` | one for each source by its key's order, `source:<key>`: the key as served, the value as served, and the note `fleetSourceFailed(key)` while the value is `unreadable` |
| `writes`, `writes` | `enabled`: `writesEnabled`, `yesOrNo`; `kill`: `killSwitch`, `on` or `off`; `breaker`: `breaker`, `stateSince(tripped or notTripped, since, cause)`, with the note `breakerResetAtTerminal` while it is tripped; one for each paused path, `paused:<path>`: the path as served, `stateSince(paused, since, cause)` |
| `router`, `routerCopy` | `commit`: `commit`, `shortCommit`; `approved`: `approved`; `commits`: `commitsSince`; `files`: `filesChanged`; `drift`: `drift`, `yesOrNo`; `capabilities`: `capabilities`, `capabilityNames` |
| `notifier`, `notifier` | `state`: `homeAssistant`, `stateSince(state, since, null)`; `sent`: `sentToday`; `limit`: `limit`; `mode`: `mode`, as served; `push`: `webPush`, `pushHealth(push.state, push.devices)`, only while the snapshot has a `push` |
| `executors`, `executors` | one for each key by its order, the key and its number |
| `reconciliation`, `reconciliationHeading` | `line`: no label, `reconciliation(...)`; `date`: `date`; `missing`: `missing`; `app_only`: `appOnly` |

The breaker's note is how the screen says that its reset is the terminal's (5.6 row 15, E10): the page offers no control for it, and no file of this plan calls `POST /v1/breaker/reset`.

- [ ] **Step 1: Write the failing tests.** With `screen(health, extra)` the function over a live connection heard at `T0`:

```ts
it("theFixtureReadsAsTheDesignShowsIt", () => {                // stream-basic's snapshot, every block of C10.1
  const s = screen(decodeHealth(JSON.parse(fixture("stream-basic")).health));
  expect(s.sections.map((x) => x.key)).toEqual(["gateway", "scanner", "hosts", "sources", "writes", "router", "notifier", "executors", "reconciliation"]);
  expect(row(s, "hosts", "host:clio")).toEqual({ key: "host:clio", label: "clio", value: "unreachable since 13:02 \u00B7 2 open \u00B7 1 blocking", note: null });
  expect(row(s, "writes", "breaker")).toMatchObject({ value: "not tripped", note: null });
  expect([row(s, "router", "commit").value, row(s, "router", "approved").value, row(s, "notifier", "state").value]).toEqual(["5c7dd70", "12:00", "off"]);
  expect(s.asOf).toBe("as of 14:20:05");
  expect(row(s, "reconciliation", "line").value).toBe("Discord pages today: 142 \u00B7 in the app: 142 \u00B7 menus not read by the scanner: 1");
});
it("theHealthViewsNullFieldsReadAsADash", () => {              // FreshnessAndBuildContractTests, on health-nulls
  const s = screen(decodeHealth(JSON.parse(fixture("health-nulls")).health));
  expect([row(s, "gateway", "commit").value, row(s, "scanner", "last_pass").value, row(s, "scanner", "ok").value, row(s, "scanner", "silent").value,
    row(s, "router", "commit").value, row(s, "router", "approved").value, row(s, "router", "capabilities").value]).toEqual(Array(7).fill("\u2014"));
});
it("aTrippedBreakerSaysWhereItIsReset", () => {
  const s = screen(withWrites({ enabled: true, kill_switch: false, breaker: { tripped: true, since: "2026-11-07T22:02:00.000Z", cause: "30 a minute" }, paused: [] }));
  expect(row(s, "writes", "breaker")).toEqual({ key: "breaker", label: "Breaker", value: "tripped since 14:02: 30 a minute",
    note: "Reset it at hera's terminal: agent-inbox breaker reset" });
});
it("anUnreadableFleetSourceReadsItsLineBesideIt", () => {      // C10.2's last paragraph
  const s = screen(withSources({ channels: "unreadable", mail_doctor: "ok", session_output: "unreadable", router_store: "locked" }));
  expect(row(s, "sources", "source:channels").note).toBe("Topics unreadable: agent-mail channels failed");
  expect(row(s, "sources", "source:router_store")).toMatchObject({ value: "locked", note: null });
});
it("theAlarmsComeFirstAndTheLineCountsThem", () => {
  const s = screen(null, { alarms: [chainBroken(7, "2026-11-07T22:02:00.000Z")], state: "backoff" });
  expect(s.alarms).toEqual([{ id: "chain:7", text: "The audit chain broke at record 7.", since: "since 14:02" }]);
  expect(s.freshness).toMatch(/\u00B7 1 alarm$/); expect(s.sections).toEqual([]);
});
it("thePushCarrierAndTheProxyShowOnlyWhereHeraSendsThem", () => { /* with notifier.push { state: "ok", devices: 1 } and proxy "no_forwarded_address": the rows
  push ("Web push", "ok \u00B7 1 browser") and proxy ("Proxy", "no_forwarded_address"); without them, neither row */ });
```

Translate also `FreshnessAndBuildContractTests.reconciliationShowsTheThreeNumbersEachInItsSlot`, `FreshnessAndBuildTests.reconciliation` and `HandoverWireContractTests.theCopysSixthMarkerReadsFalseWhenAbsentAndIsNamedLast`.

- [ ] **Step 2: Run** `npm test -- test/core/health/screen.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `screen.ts`: a function of its argument and nothing else.
- [ ] **Step 4: Run.** PASS.
- [ ] **Step 5: Ledger**: `FreshnessAndBuildTests.swift`, `FreshnessAndBuildContractTests.swift`: `done`, with every test of a build, a profile and a refresh named as without a counterpart (9.3 has no profile). `HandoverWireContractTests.swift`, `DialogWireContractTests.swift`: `routerCapabilitiesDecodeAndAreAbsentAsNil` and the sixth marker entered.
- [ ] **Step 6: Commit**: subject `web: what Health draws of the snapshot: every block, the alarms first, the breaker's reset named as the terminal's`; paths `web/src/core/health/screen.ts web/test/core/health/screen.test.ts web/test/PORT-LEDGER.md`.

### Task 12: The router review: commits, files, diffs as text, Approve for the head (C3.2, C3.5, S12.1)

**Files:**
- Create: `src/core/wire/review.ts`, `src/core/side/review.ts`
- Modify: `src/core/net/endpoints.ts`
- Test: `test/core/side/review.test.ts`, `test/core/wire/models.test.ts` (one addition)
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Side/ReviewModel.swift`, its router kind; of `Wire/Responses.swift` the router's review and the approval's answer.

**Interfaces:**
- Consumes: `Endpoint<R>`, `GatewayClient`, `GatewayError` (F14); the readers, `isCommit` (F4); `Cell` (F1); `fixture`; `ScriptedFetch`, `refusal`.
- Produces:
  - `wire/review.ts`: `CommitInfo { commit: string; subject: string; at: string }`; `FileDiff { path: string; approved_sha256: string | null; head_sha256: string | null; diff: string; diff_truncated: boolean; diff_altered: boolean }`; `RouterReview { approved: { commit: string; approved_at: string; approved_by: string } | null; head: string | null; commits: CommitInfo[]; files: FileDiff[]; drift: { files: boolean; stores: boolean } | null }`; `RouterApproved { commit: string; approved_at: string; audit_seq: number }`; `decodeRouterReview`, `decodeRouterApproved`. A diff is kept exactly as `JSON.parse` gave it.
  - `endpoints.ts`: `routerReview(): Endpoint<RouterReview>` (`GET /v1/router`); `approveRouter(commit: string): Endpoint<RouterApproved>` (`POST /v1/router/approve` with `{"commit"}`; a commit that fails `isCommit` throws a `RangeError`). Signed `sig`, `journal` `null`.
  - `side/review.ts`:

```ts
export interface ReviewView { loaded: boolean; commits: CommitInfo[]; files: FileDiff[]; head: string | null; approved: string | null; altered: boolean;
  approvable: string | null; line: string | null }
export class ReviewModel {
  constructor(deps: { client: Pick<GatewayClient, "call">; offlineLine: () => string });
  readonly view: Cell<ReviewView>;
  load(): Promise<void>;
  approve(head: string): Promise<boolean>;
  forget(): void;
}
```

  `altered` is whether any file's `diff_altered` is true. `approvable` is `head` while there is a head, an approved commit, the two differ and nothing is altered; the head need not be among `commits`. `load`: success replaces everything and clears `line`; a refusal's line is hera's `error.reason`, any other failure's `offlineLine()`, and what was loaded before stays. `approve(head)`: unless `approvable` is exactly `head`, `false`, nothing sent; else the POST; a 2xx that cannot be read counts as taken; then `load()` again, always, and after it `line` is the failure's line if there was one. It resolves whether the approval was taken.

- [ ] **Step 1: Write the failing tests.** In `models.test.ts`: translate `WireModelsContractTests.theReviewsKeepCommitsAndDiffsAndIgnoreTheRest` for the router's review, on the sample `router`. In `review.test.ts`, translate from `SideModelsContractTests.swift`, under their names: `aReviewStartsEmpty`, `theRouterReviewListsCommitsAndFiles`, `aFailedLoadLeavesTheReviewAndShowsWhy`, `theHeadIsWhatThePhoneApprovesNotTheNewestListedCommit`, `aFileOneSideLacksIsListedAndApprovedAsAnyOther` (the requests `GET /v1/router`, `POST /v1/router/approve`, `GET /v1/router`), `anAlteredReviewOffersNothingToApprove`, `approvingSendsTheHeadSignedWithSigAndReadsTheReviewAgain` (the body `{"commit":"9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d"}`), `onlyTheConfirmedHeadGoes`, `aRefusedApprovalShowsWhyAndReadsTheReviewAgain` (`The review changed: look again.`, `Masked or invisible content in the diff: approve it at hera's terminal.`, `Already approved.`, and no answer: the offline line), `anApprovalHeraTookWithABodyThatCannotBeReadSaysYes`; and `SideModelsTests.conductorsAndReviews`' review half. And:

```ts
it("aDiffIsKeptByteForByteAsHeraSentIt", async () => {
  const hostile = '+<img src=x onerror="alert(1)">\n+[x](javascript:alert(1))\n+\u27E8U+202E\u27E9';
  gateway.on("GET", "/v1/router", { status: 200, json: { ...JSON.parse(fixture("router")), files: [{ path: "a.py", approved_sha256: null,
    head_sha256: "ab".repeat(32), diff: hostile, diff_truncated: false, diff_altered: false }] } });
  await model.load();
  expect(model.view.get().files[0]!.diff).toBe(hostile);
});
```

- [ ] **Step 2: Run** `npm test -- test/core/side/review.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Task 1's `scanTextOnly` now reads `review.ts` in `the sources are clean`.
- [ ] **Step 4: Run** `npm test`. PASS.
- [ ] **Step 5: Ledger**: `SideModelsContractTests.swift`, `SideModelsTests.swift`: the review's tests entered; without a counterpart, by name: `theBuildsReviewListsCommitsAndOneDiff`, `eachReviewReadsItsOwnCall`'s builds half and `theFakeGatewayServesBothReviews` (no builds review, no fake gateway), and the roster's ten acts with `rosterSignsWithRosterAndNeverRevokesItself`. `WireModelsContractTests.swift`: the test entered.
- [ ] **Step 6: Commit**: subject `web: the router review's model: the head alone is approved, and a diff is kept as text`; paths `web/src/core/wire/review.ts web/src/core/side/review.ts web/src/core/net/endpoints.ts web/test/core/side/review.test.ts web/test/core/wire/models.test.ts web/test/PORT-LEDGER.md`.

### Task 13: Settings' rules: the hold, the full swipe and why it turned off, the device list, the quick replies' list, a change told to the other tabs (S5.6, S6.6, 5.3, E17, A8)

**Files:**
- Create: `src/core/settings/rules.ts`, `src/core/settings/quickReplies.ts`
- Modify: `src/core/stream/fullSwipe.ts`, `src/core/app/session.ts`
- Test: `test/core/settings/rules.test.ts`, `test/core/settings/quickReplies.test.ts`, `test/core/app/session.test.ts` (additions)
- Modify: `test/PORT-LEDGER.md`

**Ports:** of `Measure/Settings.swift`: `withoutTrip`; of `Measure/FullSwipeRule.swift`: `tally`; of `App/InboxApp.swift`: `settings`' rule at each change, `judgeFullSwipe`, `fullSwipeTripLine`.

**Interfaces:**
- Consumes: `Settings`, `DEFAULT_SETTINGS` (F13); `TimingRecord`, `TimingLog` (W2-8); `fullSwipeEnabled` (W2-8); `holdMs` (W2-10); `Device` (F9); `InboxSession` (W2-22); `fullSwipeTripped`, `rosterDevice`, `dated`, `stateSince` (Task 2); `Health`, `decodeHealth` (F9, Task 1); `formatWireTime` (F4); `quickReplyRefusal` and the lines `quickReplyTooLong`, `quickReplyRepeated`, `quickRepliesFull` (L-4, L-5); `ChannelPort`, `TestChannel` (W2-15).
- Produces:
  - `quickReplies.ts`, the editor's rules (A8), each a pure function that gives the new list, or the list as it was with why:

```ts
export type ReplyRefusal = "empty" | "tooLong" | "repeated" | "full";
export interface ReplyEdit { list: string[]; refusal: ReplyRefusal | null; length: number }       // length: the refused text's code points, trimmed
export function replyAdded(list: readonly string[], text: string): ReplyEdit;                      // the trimmed text joins at the end
export function replyEdited(list: readonly string[], index: number, text: string): ReplyEdit;      // judged against the others; an empty text removes the reply
export function replyRemoved(list: readonly string[], index: number): string[];
export function replyMoved(list: readonly string[], index: number, up: boolean): string[];         // by one place; the first does not move up, nor the last down
export function replyRefusalLine(edit: ReplyEdit): string | null;
```

  Each judgement is the look layer's `quickReplyRefusal`, asked of the list without the reply being edited. `replyRefusalLine`: `quickReplyTooLong(length)`, `quickReplyRepeated`, `quickRepliesFull`; `null` for `empty` and for no refusal.
  - `InboxSession` gains `readonly settingsHeard: Cell<number>`. After each `saveSettings` that changed the stored record the session posts `{"t":"settings"}` on the channel; a tab that hears that message reads the store's record again into its `settings` cell and moves `settingsHeard` on by one (Task 28 has the theme follow it). A message of any other shape is left to its own listener.
  - `fullSwipe.ts`: `fullSwipeTally(records: readonly TimingRecord[]): { corrected: number; answers: number }` (the full-swipe answers alone).
  - `rules.ts`:

```ts
export const TIME_LOG_FILE = "agent-inbox-times.json";
export const DAY_MS = 86_400_000;
export function withoutTrip(settings: Settings): Settings;
export function settingsChanged(previous: Settings, next: Settings): Settings;     // the hold clamped to whole seconds 0 to 5; a change of full_swipe clears a recorded trip
export function judged(settings: Settings, records: readonly TimingRecord[], nowMs: number): Settings;
export function fullSwipeTripLine(settings: Settings): string | null;
export interface DeviceRow { deviceId: string; name: string; line: string; fingerprint: string; own: boolean }
export function deviceRows(roster: readonly Device[], ownDeviceId: string, nowMs: number, timeZone: string): DeviceRow[];
export function homeAssistantPath(health: Health | null, nowMs: number, timeZone: string): { device: string | null; state: string } | null;
```

  `judged`: under `automatic` with no trip recorded, when `fullSwipeEnabled(settings, records)` is false, the settings with the trip recorded in one value (`full_swipe_tripped_at` the wire time of `nowMs`, and the tally's two counts); in every other case the settings as they are. `fullSwipeTripLine`: `fullSwipeTripped(corrected, answers)` only under `automatic` with a trip and both counts. `deviceRows`: the roster in its order, this device first; `line` is `rosterDevice(platform, state, <dated(paired_at)>, own)`, `fingerprint` the device's `sig_key_sha256`, whole. `homeAssistantPath`: `null` with no snapshot or no `notifier`; else `state` is `stateSince(notifier.state, <dated(notifier.since)>, null)` and `device` is `notifier.device` as hera served it (Task 1's N5), `null` where she sends none: Settings then shows the state alone (10.2).
  - `InboxSession` (row N12): `saveSettings(next)` stores `settingsChanged(<the settings in force>, next)`, then judges; after each swipe answer and each correction the session stores `judged(settings, await timing.records(now - 30 * DAY_MS), now)` when that differs. Every write's `hold_ms` is `holdMs(settings.hold_seconds, settings.double_hold)`, which W2-22 already hands the flow.

- [ ] **Step 1: Write the failing tests.** With `dev` of `test/support/security.ts` (Task 5) and `OWN = "7c1e2b9a40d3"`:

```ts
it("aChangeOfTheSwitchClearsTheTripAndTheHoldStaysInItsRange", () => {
  const tripped = { ...DEFAULT_SETTINGS, full_swipe_tripped_at: "2026-11-07T22:20:05.000Z", full_swipe_trip_corrected: 2, full_swipe_trip_answers: 60 };
  expect(settingsChanged(tripped, { ...tripped, full_swipe: "on" })).toEqual({ ...DEFAULT_SETTINGS, full_swipe: "on" });
  expect(settingsChanged(tripped, { ...tripped, hold_seconds: 5 })).toEqual({ ...tripped, hold_seconds: 5 });        // the trip stays
  expect([9, -1, 2.6].map((h) => settingsChanged(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, hold_seconds: h }).hold_seconds)).toEqual([5, 0, 3]);
});
it("theTripsLineKeepsTheCountsThatTrippedIt", () => {          // InboxAppContractTests
  const after = judged(DEFAULT_SETTINGS, swipes(60, 2), T0);   // swipes(answers, corrected): full-swipe records
  expect(after).toMatchObject({ full_swipe_tripped_at: "2026-11-07T22:20:05.000Z", full_swipe_trip_corrected: 2, full_swipe_trip_answers: 60 });
  expect(fullSwipeTripLine(after)).toBe("Full swipe turned off: 2 of 60 corrected");
  expect(judged(DEFAULT_SETTINGS, swipes(60, 1), T0)).toEqual(DEFAULT_SETTINGS);
  expect(judged({ ...DEFAULT_SETTINGS, full_swipe: "on" }, swipes(60, 30), T0).full_swipe_tripped_at).toBeNull();
  expect(fullSwipeTripLine({ ...after, full_swipe: "off" })).toBeNull();
});
it("theHomeAssistantPathNamesItsDeviceWhereHeraDoes", () => {  // 10.2; health.notifier.device
  const health = (notifier: object) => decodeHealth({ ...JSON.parse(fixture("stream-basic")).health, notifier });
  const base = { state: "ok", since: null, sent_today: 3, limit: 500, mode: "normal" };
  expect(homeAssistantPath(health({ ...base, device: "Phone Safari" }), T0, LA)).toEqual({ device: "Phone Safari", state: "ok" });
  expect(homeAssistantPath(health(base), T0, LA)).toEqual({ device: null, state: "ok" });                       // a gateway that does not send the key yet
  expect(homeAssistantPath(health({ ...base, state: "down", since: "2026-11-07T22:02:00.000Z", device: null }), T0, LA)).toEqual({ device: null, state: "down since 14:02" });
  expect(homeAssistantPath(null, T0, LA)).toBeNull();
});
it("theDeviceListNamesEachDeviceAndThisOneFirst", () => {      // 5.3
  const rows = deviceRows([dev("aaaaaaaaaaaa", { name: "Mac Chrome", paired_at: "2026-11-06T22:02:00.000Z" }), dev(OWN, { name: "Phone Safari" }),
    dev("cccccccccccc", { name: "Old iPad", state: "revoked", paired_at: null })], OWN, T0, LA);
  expect(rows.map((r) => [r.name, r.line, r.own])).toEqual([["Phone Safari", "web \u00B7 active \u00B7 since 14:02 \u00B7 this device", true],
    ["Mac Chrome", "web \u00B7 active \u00B7 since 6 Nov 14:02", false], ["Old iPad", "web \u00B7 revoked", false]]);
  expect(rows[0]!.fingerprint).toBe("ab".repeat(32));
});
```

`quickReplies.test.ts`:

```ts
it("theListTakesWhatA8AllowsAndSaysWhyItRefuses", () => {
  expect(replyAdded(["On it"], "  Looks good  ")).toEqual({ list: ["On it", "Looks good"], refusal: null, length: 10 });
  expect(replyAdded(["On it"], "On it")).toMatchObject({ list: ["On it"], refusal: "repeated" });
  expect(replyAdded([], "x".repeat(41))).toEqual({ list: [], refusal: "tooLong", length: 41 });
  expect(replyAdded(Array.from({ length: 12 }, (_, i) => "r" + i), "one more")).toMatchObject({ refusal: "full" });
  expect(replyAdded(["On it"], "   ")).toMatchObject({ list: ["On it"], refusal: "empty" });
  expect(replyEdited(["On it", "Later"], 1, "On it").refusal).toBe("repeated");
  expect(replyEdited(["On it", "Later"], 1, "Later").list).toEqual(["On it", "Later"]);            // its own text is no repeat
  expect(replyEdited(["On it", "Later"], 0, " ").list).toEqual(["Later"]);
  expect([replyMoved(["a", "b", "c"], 2, true), replyMoved(["a", "b", "c"], 0, true), replyMoved(["a", "b", "c"], 2, false), replyRemoved(["a", "b"], 0)])
    .toEqual([["a", "c", "b"], ["a", "b", "c"], ["a", "b", "c"], ["b"]]);
  expect([replyRefusalLine(replyAdded([], "x".repeat(41))), replyRefusalLine(replyAdded(["a"], "a")), replyRefusalLine(replyAdded(["a"], " "))])
    .toEqual(["Not added: at most 40 characters, this one has 41.", "Not added: already in the list.", null]);
});
```

In `session.test.ts`: `aChangeOfTheSettingsIsToldToTheOtherTabs` (two sessions over one database and one `TestChannel`: `saveSettings` in the first with a `quick_replies` of one reply: the second's `settings` cell holds it and its `settingsHeard` reads 1; a `saveSettings` that changes nothing posts nothing; the first never hears itself); and translate `InboxAppContractTests.aFullSwipeTripLastsUntilTheSettingChanges` (1 of 60 stays on; 2 of 60 trips, and `session.fullSwipe` is false; setting `on` and then `automatic` clears it), `theSettingsSayWhyTheFullSwipeTurnedOff`, and `settingsAreKeptAndVoiceOverDoublesTheHold` as `doubleTheHoldDoublesWhatEveryWriteCarries` (hold 2 with `double_hold` true: the next answer's body has `"hold_ms":4000`; hold 5 doubled is 10,000; hold 0 doubled is 0).

- [ ] **Step 2: Run** `npm test -- test/core/settings test/core/app/session.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. PASS.
- [ ] **Step 5: Ledger**: `InboxAppContractTests.swift`: the four entered. `MeasureContractTests.swift`, `MeasureTests.swift`: `aRecordedTripKeepsAutomaticOff` and any of the settings' tests the row still names as owed entered: `done`.
- [ ] **Step 6: Commit**: subject `web: Settings' rules: the hold in its range, the full swipe's trip and its line, the device list's rows, the quick replies' list, a change told to the other tabs`; paths `web/src/core/settings web/src/core/stream/fullSwipe.ts web/src/core/app/session.ts web/test/core/settings web/test/core/app/session.test.ts web/test/PORT-LEDGER.md`.

### Task 14: Every key of section 8 in one map: the palette's, the search's, the key map's, `G` then a letter, Cmd-1 to Cmd-3 (S11, section 8)

**Files:**
- Modify: `src/core/app/keyMap.ts`
- Test: `test/core/app/keyMap.test.ts` (additions)
- Modify: `test/PORT-LEDGER.md`

**Ports:** of `App/KeyMap.swift`: `palette`, `search`, `showInbox`, `showRead`, `showFleet`, `keyMap`; the rest of `KeyMapTests.table`.

**Interfaces:**
- Consumes: `KeyAction`, `KeyPress`, `KeyContext`, `keyAction` (W2-12, W3-4, W4-1).
- Produces (row N10):
  - `KeyAction` gains `{ type: "palette" }`, `{ type: "search" }`, `{ type: "keyMap" }`, `{ type: "showInbox" }`, `{ type: "showRead" }`, `{ type: "showFleet" }`. `KeyContext.screen` gains `"history"`, `"health"` and `"settings"`.
  - `export const G_PREFIX_MS = 1_500`; `export class KeyReader { constructor(now: () => number); read(press: KeyPress, context: KeyContext): KeyAction | null; readonly pending: boolean }`, through which the page's one listener now reads every press.
  - The key help's rows, generated from the table itself (A7: "There is no second list to drift"):

```ts
export type KeyHelpGroupName = "anywhere" | "stream" | "item" | "chat" | "fleet" | "pane";
export interface KeyHelpRow { presses: KeyPress[]; action: KeyAction }       // one press, or two for G then a letter
export interface KeyHelpGroup { group: KeyHelpGroupName; rows: KeyHelpRow[] }
export const KEY_PROBES: readonly KeyPress[];                                // every press the tables of W2-12, W3-4, W4-1 and this task name, in the tables' order
export function keyHelp(): KeyHelpGroup[];
```

  `keyHelp()` asks the map itself: for each screen of `KeyContext` and each of `KEY_PROBES`, and for `g` followed by each letter through a `KeyReader`, with no field focused and no sheet open (and once more with `armed` true, for `confirm`), it notes the action given. A binding that gives the same action on every screen is a row of `anywhere`; any other is a row of its screen's group, `stream`, `item`, `chat` or `fleet`. The History's, Health's and Settings' bindings that are no row of `anywhere` are rows only where the stream has the same binding, which every one of them is: A7's groups, as L-4 named them, have none for those three screens. `pane` holds what the map gives while a pane is the screen on top and no other group has, and a group with no row is left out. Rows stand in the probes' order, one row for each binding.

**What the table gains**, on every screen, the rules above it standing (no repeat; under an open sheet only `Escape`):

| Press | Action |
|---|---|
| `k` with `meta` or `ctrl`, and no other modifier | `palette`, whether or not a field has focus |
| `1`, `2`, `3` with `meta` alone | `showInbox`, `showRead`, `showFleet`, whether or not a field has focus: a tab's browser keeps these presses for itself, and an installed window hands them to the page (section 8) |
| `/`, no modifier, no field | `search` |
| `?`, with or without `shift`, no other modifier, no field | `keyMap` |
| `g`, no modifier, no field | no action; the reader is `pending` for 1,500 ms |
| while `pending`: `i`, `r`, `f`, no modifier, no field | `showInbox`, `showRead`, `showFleet`, and the reader is no longer pending |
| while `pending`: any other press | the reader is no longer pending, and the press is read as itself; so `g` then `g` is pending again, and `g` then `j` is `next` |

On `history`: `j` and `ArrowDown` `next`, `k` and `ArrowUp` `previous`, `Enter` and `o` `open`, `z` `undo`, `Escape` `escape`. On `health` and `settings`: `z` `undo` and `Escape` `escape`. Every other bare key on those three screens is no action. `Cmd-F`, `Cmd-Z` and `Option-Cmd-I` are no action anywhere: they are the browser's and a field's (section 8). A press read while a field has focus never starts or uses the prefix.

- [ ] **Step 1: Write the failing tests.** With `press(key, mods?)` and `ctx(screen, o?)`, `reader` over a `TestClock`:

```ts
it("thePalettesKeyActsEvenInAField", () => {
  for (const mod of [{ meta: true }, { ctrl: true }]) expect(keyAction(press("k", mod), ctx("item", { fieldFocused: true }))).toEqual({ type: "palette" });
  expect(keyAction(press("k", { meta: true, shift: true }), ctx("stream"))).toBeNull();
  expect(keyAction(press("k", { meta: true }), ctx("stream", { sheetOpen: true }))).toBeNull();
});
it("commandOneToThreeActWhereThePageReceivesThem", () => {
  expect(["1", "2", "3"].map((k) => keyAction(press(k, { meta: true }), ctx("chat", { fieldFocused: true }))?.type)).toEqual(["showInbox", "showRead", "showFleet"]);
  expect(keyAction(press("1", { ctrl: true }), ctx("stream"))).toBeNull();
  expect(keyAction(press("1"), ctx("stream"))).toEqual({ type: "choose", index: 0 });       // the bare digit is still the option
});
it("slashSearchesAndAQuestionMarkShowsTheMap", () => {
  for (const screen of ["stream", "item", "chat", "fleet", "history", "health", "settings"] as const) {
    expect(keyAction(press("/"), ctx(screen)), screen).toEqual({ type: "search" });
    expect(keyAction(press("?", { shift: true }), ctx(screen)), screen).toEqual({ type: "keyMap" });
    expect(keyAction(press("/"), ctx(screen, { fieldFocused: true })), screen).toBeNull();
  }
  for (const browsers of [press("f", { meta: true }), press("z", { meta: true }), press("i", { meta: true, alt: true })])
    expect(keyAction(browsers, ctx("stream"))).toBeNull();
});
it("gThenALetterGoesToAList", async () => {
  expect(reader.read(press("g"), ctx("stream"))).toBeNull(); expect(reader.pending).toBe(true);
  expect(reader.read(press("f"), ctx("stream"))).toEqual({ type: "showFleet" }); expect(reader.pending).toBe(false);
  reader.read(press("g"), ctx("item")); expect(reader.read(press("i"), ctx("item"))).toEqual({ type: "showInbox" });   // not the inspector
  reader.read(press("g"), ctx("fleet")); expect(reader.read(press("r"), ctx("fleet"))).toEqual({ type: "showRead" });
  expect(reader.read(press("i"), ctx("stream"))).toEqual({ type: "inspector" });            // without the prefix
});
it("thePrefixLapsesAndGivesWayToAnyOtherKey", async () => {
  reader.read(press("g"), ctx("stream")); await clock.advance(1_501);
  expect(reader.read(press("f"), ctx("stream"))).toBeNull();                                // f alone is no key of the stream
  reader.read(press("g"), ctx("stream")); expect(reader.read(press("j"), ctx("stream"))).toEqual({ type: "next" });
  expect(reader.read(press("g"), ctx("stream", { fieldFocused: true }))).toBeNull(); expect(reader.pending).toBe(false);
  reader.read(press("g"), ctx("stream")); expect(reader.read(press("r", { repeat: true }), ctx("stream"))).toBeNull();
});
it("theHistorysKeys", () => {
  expect(["j", "ArrowDown", "k", "ArrowUp", "Enter", "o", "z", "Escape"].map((k) => keyAction(press(k), ctx("history"))?.type))
    .toEqual(["next", "next", "previous", "previous", "open", "open", "undo", "escape"]);
  for (const k of ["y", "n", "1", "e", "r", "c", "p", " "]) expect(keyAction(press(k), ctx("history")), k).toBeNull();
  for (const k of ["j", "Enter", "1", "e"]) expect(keyAction(press(k), ctx("settings")), k).toBeNull();
});
```

```ts
it("theHelpIsWhatTheMapGivesAndNothingElse", () => {            // A7
  const help = keyHelp();
  expect(help.map((g) => g.group)).toEqual(["anywhere", "stream", "item", "chat", "fleet"].filter((g) => help.some((h) => h.group === g)));
  const rowsOf = (group: string) => help.find((g) => g.group === group)!.rows;
  const has = (group: string, key: string, type: string, mods: object = {}) =>
    rowsOf(group).some((r) => r.presses.length === 1 && r.presses[0]!.key === key && r.action.type === type && Object.entries(mods).every(([k, v]) => (r.presses[0] as never)[k] === v));
  expect([has("anywhere", "/", "search"), has("anywhere", "?", "keyMap"), has("anywhere", "k", "palette", { meta: true }), has("anywhere", "z", "undo"),
    has("anywhere", "Escape", "escape"), has("anywhere", "2", "showRead", { meta: true })]).toEqual(Array(6).fill(true));
  expect(rowsOf("anywhere").filter((r) => r.presses.length === 2).map((r) => [r.presses[1]!.key, r.action.type]))
    .toEqual([["i", "showInbox"], ["r", "showRead"], ["f", "showFleet"]]);
  expect([has("stream", "j", "next"), has("stream", "Enter", "open"), has("item", "r", "reply"), has("item", "Enter", "confirm"), has("fleet", "c", "chat"),
    has("stream", "r", "reply"), has("anywhere", "j", "next")]).toEqual([true, true, true, true, true, false, false]);
  for (const g of help) for (const row of g.rows)                 // every row is true of the map: read again, it gives its action
    if (row.presses.length === 1 && g.group !== "anywhere")
      expect(keyAction(row.presses[0]!, { screen: g.group as "stream", fieldFocused: false, sheetOpen: false, armed: row.action.type === "confirm" })).toEqual(row.action);
});
```

and the rows of `KeyMapTests.table` that the ledger still names as owed, each with the web's key in the native one's place.

- [ ] **Step 2: Run** `npm test -- test/core/app/keyMap.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `keyAction` stays a pure function of its two arguments; `KeyReader` holds the one piece of state, the time `g` was pressed.
- [ ] **Step 4: Run.** PASS, the earlier plans' key tests included.
- [ ] **Step 5: Ledger**: `KeyMapTests.swift`: `done`, with by name what has no counterpart (`Cmd-F`, `Cmd-Z`, `Option-Cmd-I`: the browser's).
- [ ] **Step 6: Commit**: subject `web: the whole key map: the palette, search, the key map's sheet, G then a letter, Cmd-1 to Cmd-3 where the page receives them`; paths `web/src/core/app/keyMap.ts web/test/core/app/keyMap.test.ts web/test/PORT-LEDGER.md`.

### Task 15: The command palette: any action, any session, any item by id (S11, section 8)

**Files:**
- Create: `src/core/app/palette.ts`
- Test: `test/core/app/palette.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `App/PaletteHighlight.swift`; of `CommandPaletteView.swift` and `KeyCommands.swift` what the view decided: the entries, their order, their ids, how a text finds them, an action's title.

**Interfaces:**
- Consumes: `KeyAction`, `KeyContext`, `keyAction` (Task 14); `Item` (F7); the lines of Task 2 and of the earlier plans (`inbox`, `read`, `fleet`, `inspector`, `search`, `back`, `openAction`, `previousItem`, `nextItem`, `yes`, `no`, `confirm`, `reply`, `chatAction`, `pane`, `undo`, `send`).
- Produces:

```ts
export class PaletteHighlight {
  readonly id: string | null;
  place(ids: readonly string[]): number | null;       // null for no entries; the highlighted entry's index, 0 when it is absent
  entry(ids: readonly string[]): string | null;
  found(ids: readonly string[], query: string): void; // a new text highlights the first; the same text keeps the entry while it is still listed
  move(down: boolean, ids: readonly string[]): void;  // by one, never past either end
}
export type PaletteSection = "actions" | "conductors" | "sessions" | "items";
export type PaletteTarget = { type: "action"; action: KeyAction } | { type: "conductor"; sessionId: string } | { type: "session"; sessionId: string }
  | { type: "item"; itemId: string };
export interface PaletteEntry { id: string; section: PaletteSection; title: string; detail: string | null; target: PaletteTarget }
export const PALETTE_ACTIONS: readonly KeyAction[];
export function actionTitle(action: KeyAction): string;
export function paletteEntries(p: { query: string; offered: (action: KeyAction) => boolean; conductors: readonly { name: string; sessionId: string | null }[];
  sessions: readonly { id: string; title: string | null; host: string }[]; items: readonly { id: string; title: string }[] }): PaletteEntry[];
export function sectionTitle(section: PaletteSection): string;      // actions, conductors, sessions, items of lines.ts
export function offeredOn(screen: KeyContext["screen"], action: KeyAction): boolean;
```

  `PALETTE_ACTIONS`, in this order: `showInbox`, `showRead`, `showFleet`, `next`, `previous`, `open`, `escape`, `search`, `inspector`, `keyMap`, `choose` 0 to 8, `yes`, `no`, `confirm`, `reply`, `chat`, `pane`, `markReadOrDone`, `pageDown`, `pageUp`, `undo`, `send`, `sendAndNext`: `KeyCommands.actions` less the palette itself. `actionTitle`: `Inbox`, `Read`, `Fleet`, `Next item`, `Previous item`, `Open`, `Back`, `Search`, `Inspector`, `Key map`, `Option {n}`, `Yes`, `No`, `Confirm`, `Reply`, `Chat`, `Pane`, `Mark read or Done for now`, `Page down`, `Page up`, `Undo`, `Send`, `Send and next`, `Command palette`, each a member of `lines.ts`.
  `paletteEntries`: the actions the screen offers, then the conductors that have a session, then the sessions, then the items, each list in the order given. Ids: `action-<title>`, `conductor-<name>`, `session-<id>`, `item-<id>`. A session's title is its title, or its id when it has none, its detail its host; an item's detail is its id. A blank query lists everything; any other, trimmed, keeps an entry whose title holds it without regard to case, and a session or an item whose id holds it. The query is matched in memory and goes nowhere: no call carries it.
  `offeredOn(screen, action)`: whether the key map has a key for that action on that screen: `keyAction` gives an action of its type there for one of the table's presses (each letter, digit and named key of the tables of W2-12, W3-4, W4-1 and Task 14, bare, with `shift`, and with `meta`; no field focused, no sheet open; `armed` true for `confirm`). So the palette lists what a key would do on the screen in front, and nothing else.

- [ ] **Step 1: Write the failing tests.** Translate the three tests of `PaletteHighlightTests.swift` under their names. And:

```ts
it("anActionIsListedOnlyWhereTheScreenOffersIt", () => {
  const entries = paletteEntries({ ...empty, query: "", offered: (a) => a.type === "showFleet" || a.type === "keyMap" });
  expect(entries.map((e) => [e.id, e.section])).toEqual([["action-Fleet", "actions"], ["action-Key map", "actions"]]);
});
it("aTextFindsATitleOrAnIdWhateverItsCase", () => {
  const p = { ...empty, offered: () => false, sessions: [{ id: "0a1b2c3d-1794000000", title: "ares-pipeline", host: "hera" }, { id: "9b8a7c6d-1794005000", title: null, host: "clio" }],
    items: [{ id: "qna:2b3b5c56de32", title: "Positron item" }, { id: "stq:nix-steward:nix-4", title: "nix-steward" }] };
  expect(paletteEntries({ ...p, query: " ARES " }).map((e) => e.id)).toEqual(["session-0a1b2c3d-1794000000"]);
  expect(paletteEntries({ ...p, query: "9b8a" }).map((e) => [e.id, e.title, e.detail])).toEqual([["session-9b8a7c6d-1794005000", "9b8a7c6d-1794005000", "clio"]]);
  expect(paletteEntries({ ...p, query: "2b3b" }).map((e) => e.target)).toEqual([{ type: "item", itemId: "qna:2b3b5c56de32" }]);
  expect(paletteEntries({ ...p, query: "" })).toHaveLength(4);
});
it("anActionIsOfferedWhereTheKeyMapHasAKeyForIt", () => {
  expect([offeredOn("item", { type: "reply" }), offeredOn("stream", { type: "reply" }), offeredOn("history", { type: "open" }), offeredOn("settings", { type: "open" })])
    .toEqual([true, false, true, false]);
  for (const screen of ["stream", "item", "chat", "fleet", "history", "health", "settings"] as const)
    for (const type of ["showInbox", "showRead", "showFleet", "search", "keyMap"] as const) expect(offeredOn(screen, { type }), screen + type).toBe(true);
});
it("everyActionHasATitleAndThePaletteDoesNotListItself", () => {
  expect(PALETTE_ACTIONS.some((a) => a.type === "palette")).toBe(false);
  expect(new Set(PALETTE_ACTIONS.map(actionTitle)).size).toBe(PALETTE_ACTIONS.length);
  expect(actionTitle({ type: "choose", index: 2 })).toBe("Option 3");
});
```

- [ ] **Step 2: Run** `npm test -- test/core/app/palette.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** PASS.
- [ ] **Step 5: Ledger**: `PaletteHighlightTests.swift`: `done`.
- [ ] **Step 6: Commit**: subject `web: the command palette's entries and its highlight`; paths `web/src/core/app/palette.ts web/test/core/app/palette.test.ts web/test/PORT-LEDGER.md`.

### Task 16: Updates: learning of one, and reloading only when nothing is to lose (9.3, 7.8; Review Focus 2)

**Files:**
- Create: `src/core/app/update.ts`
- Test: `test/core/app/update.test.ts`

**Interfaces:**
- Consumes: `Cell` (F1); `Route` (F19); `isBundleId` (F4); `TestClock`.
- Produces:

```ts
export interface WorkerPort {                       // the page's side of its service worker, as much as 9.3 uses
  update(): Promise<void>;                          // registration.update()
  waiting(): boolean;                               // a worker has installed and waits
  activateWaiting(): Promise<void>;                 // tells the waiting worker to take over; resolves once it is active, or at once when none waits
  onWaiting(listener: () => void): () => void;      // a new worker reached "installed" while another is active
  onControllerChange(listener: () => void): () => void;
}
export interface LoseInputs { route: Route["name"]; overRoot: boolean; sheetOpen: boolean; holdRunning: boolean; composerHasText: boolean; outboxEmpty: boolean }
export function nothingToLose(p: LoseInputs): boolean;
export type UpdateState = "current" | "ready";
export interface UpdateDeps { ownBundle: string; worker: WorkerPort | null; loses: () => Promise<LoseInputs>; positronDraft: () => boolean; reload: () => void;
  reloadedFor: { get(): Promise<string | null>; set(bundle: string): Promise<void> } }
export class UpdateWatch {
  constructor(deps: UpdateDeps);
  readonly state: Cell<UpdateState>;
  readonly asking: Cell<boolean>;                   // John's Reload would drop a Positron draft, and waits for his answer
  heard(bundle: string | null): Promise<void>;      // health.web.bundle, from each sync and each health frame
  reloadAsked(): Promise<void>;                     // John's Reload
  confirm(): Promise<void>;
  cancel(): void;
  stop(): void;
}
```

**The rules** (9.3, each tab for itself: 7.8).
1. `nothingToLose`: the route is `stream`, nothing is over its root (`overRoot` false: no item and no side screen), no sheet is open, no hold is running, no composer holds text, and the outbox is empty. Each of the six alone makes it false.
2. `heard(b)`: `null`, or a value that fails `isBundleId`, changes nothing. A bundle equal to `ownBundle`: the state is `current`, and a worker that waits is told to take over (`activateWaiting()`), with no reload: this page already runs the gateway's bundle, and the other tabs learn by their controller. Any other bundle: the state is `ready`, and `worker.update()` is called once for that bundle, its rejection dropped.
3. **A tab reloads by itself** at exactly two moments, and only while the state is `ready`: when a new worker comes to wait (`onWaiting`), and when the controller changes (`onControllerChange`). At each it awaits `loses()`; with nothing to lose, and unless `reloadedFor.get()` already names the bundle it heard, it writes that bundle with `reloadedFor.set`, tells a waiting worker to take over, and calls `reload()`; else it does nothing and the line stays `Update ready`. With no worker at all (`worker` `null`) the same test is made once, when the bundle is heard. The record is what stops a tab from reloading over and over against a gateway whose index and whose health disagree.
4. A controller change while the state is `current` reloads nothing.
5. `reloadAsked()`, in any state: while `positronDraft()` is true, `asking` becomes true and nothing else happens until `confirm()` (which goes on) or `cancel()`; else, and after `confirm()`: a waiting worker is told to take over and awaited, then `reload()`. John's own Reload is not counted against rule 3's record.
6. `stop()` ends the two subscriptions.

- [ ] **Step 1: Write the failing tests.** With `OWN = "a".repeat(64)`, `NEW = "b".repeat(64)`, a `FakeWorker` of the test's own that counts its calls and fires its two listeners on demand, `kept` a small object for `reloadedFor`, and `lose` the inputs the test sets (`clean` being the six that lose nothing):

```ts
it("eachThingToLoseKeepsTheTabFromReloading", () => {          // Review Focus 2
  const clean: LoseInputs = { route: "stream", overRoot: false, sheetOpen: false, holdRunning: false, composerHasText: false, outboxEmpty: true };
  expect(nothingToLose(clean)).toBe(true);
  for (const one of [{ route: "item" as const }, { route: "settings" as const }, { overRoot: true }, { sheetOpen: true }, { holdRunning: true },
    { composerHasText: true }, { outboxEmpty: false }]) expect(nothingToLose({ ...clean, ...one }), JSON.stringify(one)).toBe(false);
});
it("anotherBundleMakesTheUpdateReadyAndAsksTheWorkerOnce", async () => {
  await watch.heard(NEW); await watch.heard(NEW);
  expect(watch.state.get()).toBe("ready"); expect(worker.updates).toBe(1); expect(reloads).toBe(0);
});
it("aTabWithNothingToLoseReloadsWhenTheNewWorkerWaits", async () => {
  await watch.heard(NEW); lose = clean; worker.waits = true; await worker.fireWaiting();
  expect([worker.activations, reloads, kept.value]).toEqual([1, 1, NEW]);
});
it("aControllerChangeNeverReloadsATabWithSomethingToLose", async () => {
  await watch.heard(NEW); lose = { ...clean, composerHasText: true };
  await worker.fireWaiting(); await worker.fireControllerChange();
  expect(reloads).toBe(0); expect(watch.state.get()).toBe("ready");
  lose = clean; await worker.fireControllerChange();
  expect(reloads).toBe(1);
});
it("aTabReloadsByItselfAtMostOnceForABundle", async () => {
  kept.value = NEW; await watch.heard(NEW); lose = clean; await worker.fireWaiting(); await worker.fireControllerChange();
  expect(reloads).toBe(0); expect(watch.state.get()).toBe("ready");
  await watch.reloadAsked(); expect(reloads).toBe(1);                    // his own Reload still goes
});
it("aPageOfTheNewBundleLetsTheWaitingWorkerTakeOverAndDoesNotReload", async () => {
  worker.waits = true; await watch.heard(OWN);
  expect([watch.state.get(), worker.activations, reloads]).toEqual(["current", 1, 0]);
  await worker.fireControllerChange(); expect(reloads).toBe(0);
});
it("reloadAsksBeforeItDropsAPositronDraft", async () => {
  await watch.heard(NEW); positron = true; await watch.reloadAsked();
  expect([watch.asking.get(), reloads]).toEqual([true, 0]);
  watch.cancel(); expect([watch.asking.get(), reloads]).toEqual([false, 0]);
  await watch.reloadAsked(); await watch.confirm();
  expect(reloads).toBe(1);
});
it("reloadWaitsForTheWaitingWorkerToTakeOver", async () => { /* activateWaiting resolves only when the test lets it: reload() is not called before */ });
it("withoutAWorkerTheTestIsMadeOnceWhenTheBundleIsHeard", async () => { /* worker null, lose clean: heard(NEW) reloads once and keeps NEW; with something to lose it does not */ });
it("whatIsNoBundleIdChangesNothing", async () => { /* heard(null), heard("dev"), heard("B".repeat(64)): state current, no update() */ });
```

- [ ] **Step 2: Run** `npm test -- test/core/app/update.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `update.ts`.
- [ ] **Step 4: Run.** PASS.
- [ ] **Step 5: Commit**: subject `web: updates: Update ready from health's bundle, and a reload only when nothing is to lose, once a bundle`; paths `web/src/core/app/update.ts web/test/core/app/update.test.ts`.

### Task 17: The manifest, and the icons drawn once from the look layer's mark (9.1, E18, A9)

**Files:**
- Create: `public/manifest.webmanifest`, `scripts/make-icons.mjs`
- Create (by the script, then committed): `public/icons/icon-192.png`, `public/icons/icon-512.png`, `public/icons/icon-maskable-512.png`, `public/icons/apple-touch-icon.png`
- Modify: `index.html`, `test/policy/index.test.ts`, `test/policy/bundle.test.ts`, `test/policy/sources.test.ts` (the ASCII test's exception)
- Test: `test/manifest.test.ts`, `test/icons.test.ts`

**Interfaces:**
- Consumes: `readText`, `readBytes`, `exists`, `run`, `nodePath` (F1); `stamp`'s rule for `/manifest.webmanifest` and `/icons/<name>` (F1); the gateway's static routes for both; the `mark` icon of `src/ui/icons.ts` (L-7: the path `M4 10V18H20V10` and the line from (8, 14) to (16, 14), on a 24 by 24 grid, stroked 1.75 wide with round caps and joins); the two `theme-color` metas, which are in `index.html` already (L-6).
- Produces:
  - `public/manifest.webmanifest`, exactly this object as compact JSON and a line feed (9.1's seven fields, and no colour: the bar's two colours are the metas'):

```json
{"name":"Agent Inbox","short_name":"Inbox","id":"/","start_url":"/stream","scope":"/","display":"standalone","icons":[{"src":"/icons/icon-192.png","sizes":"192x192","type":"image/png"},{"src":"/icons/icon-512.png","sizes":"512x512","type":"image/png"},{"src":"/icons/icon-maskable-512.png","sizes":"512x512","type":"image/png","purpose":"maskable"}]}
```

  - `index.html`'s head gains, in this order and nothing else: `<link rel="manifest" href="/manifest.webmanifest">` and `<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">`.
  - `scripts/make-icons.mjs`: `export const MARK` (`{ path: [[4, 10], [4, 18], [20, 18], [20, 10]], line: [[8, 14], [16, 14]] }`); `export const ICONS` (`[{ file: "icon-192.png", size: 192 }, { file: "icon-512.png", size: 512 }, { file: "icon-maskable-512.png", size: 512 }, { file: "apple-touch-icon.png", size: 180 }]`); `export function drawIcon(size)` (a `Uint8Array` of `size * size * 3` bytes, RGB, row by row from the top); `export function encodePng(rgb, size)`; `export function decodePng(bytes)` returning `{ size, rgb }`, which reads what `encodePng` writes and throws for anything else; and, run as a program (`node scripts/make-icons.mjs`), it writes the four files into `public/icons` and prints `drew 4 icons`.

**Why a script of the project's own, and not `app/scripts/make-icon.swift`** (the design's E18 names that script). The addendum has since made the app icon's source the look layer's `mark` (A9), which is not the glyph the Swift script draws; that script also draws one size of four and leaves main with `app/`. This script draws the mark's two shapes at each size, needs nothing but Node, and stays. The PNGs are still drawn once and committed: nothing draws them at build time.

**The drawing**, for a size `S`, with `k = 0.75 * S / 24` pixels to a unit of the icon's grid:
- A point (x, y) of the grid stands at the pixel point (`S / 2 + (x - 12) * k`, `S / 2 + (y - 14) * k`): the mark's own middle, (12, 14), is the image's.
- The ground: `#0a0b0e` (10, 11, 14), flat, over the whole square. The image has no alpha channel. The ink: `#f5f1e8` (245, 241, 232). They are the two colours A2.2 gives the bar, dark and light.
- The mark: every point within `0.875 * k` of `MARK`'s path (three segments) or of its line, which is what a stroke 1.75 wide with round caps and round joins covers.
- A pixel's colour is the ground mixed with the ink by its coverage: of its sixteen sample points (a four by four grid, each at the middle of its cell), the share that lie within the stroke; each channel rounded to the nearest integer.
- The PNG: the signature; `IHDR` (the size twice, bit depth 8, colour type 2, and three zeros); one `IDAT` whose data is `zlib.deflateSync` of the rows, each with the filter byte 0 before it; `IEND`. Each chunk's CRC-32 is computed by the script.
- The maskable icon is the same drawing: the mark lies wholly inside the middle 80% of the square, which is what a mask keeps.

- [ ] **Step 1: Write the failing tests.**

`test/manifest.test.ts`:

```ts
it("theManifestIsTheDesigns", () => {                          // 9.1
  const m = JSON.parse(readText("public/manifest.webmanifest"));
  expect(m).toMatchObject({ name: "Agent Inbox", short_name: "Inbox", id: "/", start_url: "/stream", scope: "/", display: "standalone" });
  expect(Object.keys(m).sort()).toEqual(["display", "icons", "id", "name", "scope", "short_name", "start_url"]);
  expect(m.icons).toEqual([{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }]);
  for (const icon of m.icons) expect(exists("public" + icon.src), icon.src).toBe(true);
});
```

`test/icons.test.ts`, with `at(icon, size, x, y)` the three bytes of the pixel that holds the grid point (x, y) by the mapping above, `GROUND = [10, 11, 14]`, `INK = [245, 241, 232]`:

```ts
it.each(ICONS)("theMarkIsDrawnAtEverySize: $file", ({ size }) => {
  const icon = drawIcon(size);
  for (const [x, y] of [[4, 14], [20, 14], [12, 18], [12, 14], [4, 10], [4, 18], [9, 14]]) expect(at(icon, size, x, y), x + "," + y).toEqual(INK);
  for (const [x, y] of [[12, 11], [12, 16], [6, 14], [12, 21], [1, 14], [4, 8.5], [3, 19], [21, 19]]) expect(at(icon, size, x, y), x + "," + y).toEqual(GROUND);
});
it("theScriptDrawsTheLookLayersMark", () => {
  // the entry "mark" of src/ui/icons.ts, read in the form L-7 gave its shapes: one path whose d is "M4 10V18H20V10", and one line from (8, 14) to (16, 14).
  // MARK.path equals [[4, 10], [4, 18], [20, 18], [20, 10]] and MARK.line [[8, 14], [16, 14]]: the same two shapes, point for point.
});
it("theCommittedFilesAreWhatTheScriptDraws", () => {
  for (const { file, size } of ICONS) {
    const png = decodePng(readBytes("public/icons/" + file));
    expect(png.size, file).toBe(size);
    expect(Buffer.from(png.rgb).equals(Buffer.from(drawIcon(size))), file).toBe(true);
  }
});
it("aPngHasNoAlphaAndReadsBackAsItWasWritten", () => {
  const png = encodePng(drawIcon(180), 180);
  expect([...png.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  expect([png[24], png[25]]).toEqual([8, 2]);                  // bit depth 8, colour type 2: RGB, no alpha
  expect(decodePng(png)).toEqual({ size: 180, rgb: drawIcon(180) });
  expect(() => decodePng(png.slice(0, 40))).toThrow();
});
it("theMaskableIconKeepsItsGlyphInsideTheSafeZone", () => {
  const icon = drawIcon(512);
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++)
    if (Math.hypot(x + 0.5 - 256, y + 0.5 - 256) > 0.4 * 512) expect([icon[(y * 512 + x) * 3], icon[(y * 512 + x) * 3 + 1], icon[(y * 512 + x) * 3 + 2]]).toEqual(GROUND);
});
```

In `index.test.ts`, the `link` rule leaves the list of what the index never holds, and one assertion joins it (the two `theme-color` metas keep the test L-6 gave them):

```ts
expect(html.match(/<link\b[^>]*>/g)).toEqual(['<link rel="manifest" href="/manifest.webmanifest">', '<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">']);
```

In `bundle.test.ts`: `build.files` holds `/manifest.webmanifest` and the four `/icons/` paths; each of those five files in the build is byte for byte the one under `public/`; the built index still holds the two links with their addresses as written.

- [ ] **Step 2: Run** `npm test -- test/manifest.test.ts test/icons.test.ts test/policy/index.test.ts`. Expected: FAIL.
- [ ] **Step 3: Write** the manifest, the script and the index's two lines; run `node scripts/make-icons.mjs`. Expected: `drew 4 icons`.
- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS; `dist/manifest.webmanifest` and `dist/icons/` with four files; `stamped <64 hex>`. The look layer's `every file this project writes is ASCII` already leaves `.png` files under `e2e/screenshots/` out; the four under `public/icons/` join that exception in `sources.test.ts`, by their paths.
- [ ] **Step 5: Commit**: subject `web: the manifest, and the icons drawn from the look layer's mark by a script of the project's own and committed`; paths `web/public web/scripts/make-icons.mjs web/index.html web/test/manifest.test.ts web/test/icons.test.ts web/test/policy/index.test.ts web/test/policy/bundle.test.ts web/test/policy/sources.test.ts`.

### Task 18: The service worker's rules: 9.2's table as one function (P8; Review Focus 1)

**Files:**
- Create: `src/sw/rules.ts`
- Modify: `tsconfig.core.json` (`include` gains `src/sw`)
- Test: `test/sw/rules.test.ts`

**Interfaces:**
- Consumes: nothing of the client: this file imports nothing.
- Produces:

```ts
export type SwRoute = "pass" | "navigate" | "cached";
export const INDEX_KEY = "/index.html";
export const NAVIGATE_TIMEOUT_MS = 3_000;
export function classify(request: { method: string; url: string; mode: string }, origin: string): SwRoute;
export function cacheName(bundle: string): string;                    // "inbox-" + bundle
export function filesOf(build: unknown, bundle: string): string[] | null;
export function isClientRoute(pathname: string): boolean;
```

  `classify`, in this order, the first row that holds deciding (9.2):

| The request | Route |
|---|---|
| a method other than `GET`; a URL that does not parse; an origin other than `origin` | `pass` |
| a path that is `/v1` or begins `/v1/` | `pass`: the network, never a cache, the stream included |
| `/sw.js`, `/build.json` | `pass`: the network only |
| `mode` `navigate` and a client route: `/`, `/stream`, `/history`, `/fleet`, `/health`, `/settings`, `/pair`, `/item/<16 lowercase hex>` | `navigate` |
| `/manifest.webmanifest`; `/assets/<name>` or `/icons/<name>`, the name `[A-Za-z0-9][A-Za-z0-9._-]{0,127}` and nothing after it | `cached` |
| anything else | `pass` |

  The path is the parsed URL's `pathname`; a query changes no row. `pass` means the worker does not answer: the request goes as if there were no worker. That is the rule for everything the table does not name, so that a path nobody thought of is never served from a cache.
  `filesOf(build, bundle)`: `build.json` as parsed; `null` unless it is an object whose `bundle` is exactly `bundle` and whose `files` is an array of strings each of which `classify` would call `cached` as a `GET` of the worker's own origin; else that array.

- [ ] **Step 1: Write the failing tests.** With `O = "https://inbox.vulcan.lan"`, `get = (path: string, mode = "cors") => classify({ method: "GET", url: O + path, mode }, O)`:

```ts
it("anApiRequestIsNeverHandledWhateverItsShape", () => {       // P8; Review Focus 1
  for (const path of ["/v1/sync?after=0", "/v1/stream?after=9", "/v1/items/qna:2b3b5c56de32", "/v1/history?q=assets", "/v1/push", "/v1", "/v1/", "/v1/assets/a.js",
    "/v1/../v1/sync", "/v1/pair"]) for (const mode of ["cors", "navigate", "same-origin", "no-cors"]) expect(get(path, mode), path + " " + mode).toBe("pass");
  for (const method of ["POST", "PUT", "DELETE", "HEAD", "OPTIONS"])
    for (const path of ["/v1/presence", "/assets/a.js", "/stream"]) expect(classify({ method, url: O + path, mode: "cors" }, O), method + path).toBe("pass");
});
it("everyPathTheTableDoesNotNameIsLeftToTheNetwork", () => {
  for (const path of ["/sw.js", "/build.json", "/index.html", "/robots.txt", "/assets/", "/assets/sub/a.js", "/assets/-a.js", "/icons/a.png/x", "/V1/sync",
    "/assets/a.js/..%2F..%2Fv1%2Fsync", "/item/0123456789abcdeg", "/item/0123456789ABCDEF", "/item/", "/pair/x", "/streams"])
    for (const mode of ["cors", "navigate"]) expect(get(path, mode), path + " " + mode).toBe("pass");
  expect(classify({ method: "GET", url: "https://evil.example/assets/a.js", mode: "cors" }, O)).toBe("pass");
  expect(classify({ method: "GET", url: "not a url", mode: "cors" }, O)).toBe("pass");
});
it("aNavigationToAClientRouteAndTheBuildsFilesAreTheWorkers", () => {
  for (const path of ["/", "/stream", "/history", "/fleet", "/health", "/settings", "/pair", "/item/0123456789abcdef", "/stream?x=1"])
    expect(get(path, "navigate"), path).toBe("navigate");
  expect(get("/stream", "cors")).toBe("pass");                 // only a navigation is answered with the index
  for (const path of ["/assets/main-Bx3k9.js", "/assets/main-Bx3k9.css", "/icons/icon-192.png", "/manifest.webmanifest", "/assets/a.js?v=1"])
    expect(get(path), path).toBe("cached");
});
it("aBuildJsonIsTakenOnlyForThisBundleAndOnlyForFilesOfItsForm", () => {
  const B = "a".repeat(64);
  expect(filesOf({ bundle: B, files: ["/assets/a.js", "/icons/icon-192.png", "/manifest.webmanifest"] }, B)).toEqual(["/assets/a.js", "/icons/icon-192.png", "/manifest.webmanifest"]);
  for (const bad of [{ bundle: "b".repeat(64), files: [] }, { bundle: B, files: ["/v1/sync"] }, { bundle: B, files: ["/sw.js"] }, { bundle: B, files: ["https://evil.example/a.js"] },
    { bundle: B, files: "x" }, { bundle: B }, null, "x", []]) expect(filesOf(bad, B), JSON.stringify(bad)).toBeNull();
  expect(cacheName(B)).toBe("inbox-" + B);
});
```

- [ ] **Step 2: Run** `npm test -- test/sw/rules.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `rules.ts`; add `src/sw` to `tsconfig.core.json`'s `include`, so that the worker's files compile against the library that has `WebWorker` and no DOM.
- [ ] **Step 4: Run** `npm test`. PASS: `the sources are clean` now scans `src/sw/rules.ts`, the one file that may hold the literal `/v1/`.
- [ ] **Step 5: Commit**: subject `web: the service worker's rules: what it answers, and that everything else is the network's`; paths `web/src/sw/rules.ts web/tsconfig.core.json web/test/sw/rules.test.ts`.

### Task 19: The worker itself: install, activate, a navigation's race, the cache that takes nothing at run time (9.2, 9.3, P8; Review Focus 1)

**Files:**
- Create: `src/sw/handlers.ts`, `test/support/swFakes.ts`
- Modify: `src/sw.ts` (F26's worker, replaced), `test/policy/bundle.test.ts`
- Test: `test/sw/handlers.test.ts`

**Interfaces:**
- Consumes: Task 18's `classify`, `cacheName`, `filesOf`, `INDEX_KEY`, `NAVIGATE_TIMEOUT_MS`; `stamp`'s token in `sw.js` (F1, F26).
- Produces:
  - `handlers.ts`:

```ts
export interface SwDeps { bundle: string; origin: string; fetch: (url: string, init?: RequestInit) => Promise<Response>; caches: CacheStorage;
  setTimeout: (fn: () => void, ms: number) => unknown; clearTimeout: (id: unknown) => void }
export interface RequestLike { method: string; url: string; mode: string }               // a Request is one; a test hands a plain object, since Node makes no navigation
export function install(deps: SwDeps): Promise<void>;
export function activate(deps: SwDeps): Promise<void>;
export function respond(request: RequestLike, deps: SwDeps): Promise<Response> | null;   // null: not handled
export function onMessage(data: unknown, skipWaiting: () => void): void;
```

  - `src/sw.ts`: `const BUNDLE = "__INBOX_BUNDLE_ID__"`, the deps over `self`'s own `fetch`, `caches` and timers and `self.location.origin`, and four listeners that only hand over: `install` (`event.waitUntil(install(deps))`), `activate` (`event.waitUntil(activate(deps))`), `fetch` (`const answer = respond(event.request, deps); if (answer !== null) event.respondWith(answer);`), `message` (`onMessage(event.data, () => void self.skipWaiting())`). It calls neither `skipWaiting` at install nor `clients.claim()`.
  - `test/support/swFakes.ts`: `export class FakeCaches` (a `CacheStorage` as far as the handlers use one: `open`, `keys`, `delete`; each cache with `match`, `put`, `keys`; `puts: number` counts every `put` ever made; `paths(name): string[]`); `export function fakeNet(routes: Record<string, () => Response | Promise<Response>>): { fetch: SwDeps["fetch"]; asked: string[] }` (keyed by path; `asked` the paths in the order asked; a path no route names rejects as a failed fetch does; a signal that aborts ends the wait); `swDeps(o: Partial<SwDeps>): SwDeps` over a `TestClock`.

**The rules.**
- **Install** (9.2's first row). `GET /build.json` with `{ cache: "no-store" }`; then `GET /`, likewise, which is the index (the gateway serves `index.html` at `/` and at each client route, and has no route `/index.html`); then each file `filesOf` gave, likewise. The install fails, with nothing put, unless: `build.json` answers 200 and `filesOf(json, bundle)` is not `null`; the index answers 200 and its text holds `<meta name="inbox-bundle" content="<bundle>">`; every file answers 200. Only once all have come is the cache `cacheName(bundle)` opened and filled: each file under its own path, the index under `INDEX_KEY`. So a worker's cache is one bundle's files whole, or it does not exist, and a worker never fills its cache from another build's files.
- **Activate**: every cache whose name is not `cacheName(bundle)` is deleted.
- **A request**, by `classify`: `pass` is `null`. `cached` is the cache's own answer for the path, else the network's; nothing is put. `navigate` is the network's answer to the request's own URL when it comes with status 200 within 3,000 ms; else the cached index; else, with no cached index, whatever the network gives or fails with. The slow request is aborted when the time is up.
- **A message**: an object whose `t` is `"skipWaiting"` calls `skipWaiting`; anything else is ignored.

- [ ] **Step 1: Write the failing tests.** With `O = "https://inbox.vulcan.lan"`, `B = "a".repeat(64)`, `INDEX = '<meta name="inbox-bundle" content="' + B + '">'`, `json(o)` and `html(text)` answers of status 200, `good` the routes `/build.json` (`{ bundle: B, files: ["/assets/a.js", "/manifest.webmanifest"] }`), `/` (`html(INDEX)`) and the two files, `caches = new FakeCaches()`, `net = fakeNet(good)`, `deps = swDeps({ bundle: B, origin: O, caches, fetch: net.fetch })` over the test's `clock`, and `request = (path: string, mode: string) => ({ method: "GET", url: O + path, mode })`:

```ts
it("installPutsTheBuildsFilesAndTheIndexAndNothingElse", async () => {
  await install(deps);
  expect(await caches.keys()).toEqual(["inbox-" + B]);
  expect(caches.paths("inbox-" + B).sort()).toEqual(["/assets/a.js", "/index.html", "/manifest.webmanifest"]);
  expect(net.asked).toEqual(["/build.json", "/", "/assets/a.js", "/manifest.webmanifest"]);
});
it("anInstallFromAnotherBundlesFilesFails", async () => {      // Review Focus 1
  for (const routes of [{ "/build.json": () => json({ bundle: "b".repeat(64), files: [] }) }, { "/": () => html(INDEX.replace(B, "b".repeat(64))) },
    { "/assets/a.js": () => new Response("", { status: 404 }) }, { "/build.json": () => json({ bundle: B, files: ["/v1/sync"] }) }]) {
    const caches = new FakeCaches();
    await expect(install(swDeps({ bundle: B, caches, fetch: fakeNet({ ...good, ...routes }).fetch }))).rejects.toThrow();
    expect(await caches.keys()).toEqual([]);                   // nothing was put
  }
});
it("nothingIsPutIntoTheCacheAfterInstall", async () => {       // P8
  await install(deps); const after = caches.puts;
  for (const [path, mode] of [["/v1/sync?after=0", "cors"], ["/v1/stream?after=0", "cors"], ["/assets/a.js", "cors"], ["/assets/new-9.js", "cors"],
    ["/stream", "navigate"], ["/item/0123456789abcdef", "navigate"], ["/build.json", "cors"], ["/sw.js", "cors"], ["/icons/icon-192.png", "no-cors"]] as const)
    await respond(request(path, mode), deps)?.catch(() => undefined);
  expect(caches.puts).toBe(after);
  expect(caches.paths("inbox-" + B).some((p) => p.startsWith("/v1"))).toBe(false);
});
it("anApiCallAndTheBuildsOwnTwoFilesAreNotAnswered", async () => {
  await install(deps);
  for (const path of ["/v1/sync?after=0", "/v1/stream?after=0", "/v1/items?state=open", "/sw.js", "/build.json"]) expect(respond(request(path, "cors"), deps), path).toBeNull();
  expect(respond({ method: "POST", url: O + "/v1/presence", mode: "cors" }, deps)).toBeNull();
});
it("aNavigationTakesTheNetworksIndexOverACachedOne", async () => {      // Review Focus 1: an old shell is never served while hera answers
  await install(deps);
  const newer = fakeNet({ "/stream": () => html("NEW INDEX") });
  expect(await (await respond(request("/stream", "navigate"), { ...deps, fetch: newer.fetch })!).text()).toBe("NEW INDEX");
});
it("aNavigationFallsBackToTheCachedIndex", async () => {
  await install(deps);
  for (const net of [fakeNet({}), fakeNet({ "/stream": () => new Response("bad gateway", { status: 502 }) }), fakeNet({ "/stream": () => new Promise(() => undefined) })]) {
    const answer = respond(request("/stream", "navigate"), { ...deps, fetch: net.fetch })!;
    await clock.advance(3_000);
    expect(await (await answer).text()).toBe(INDEX);
  }
});
it("aBuildsFileComesFromTheCacheAndAnotherFromTheNetworkUnkept", async () => {
  await install(deps); net.asked.length = 0;
  await respond(request("/assets/a.js", "cors"), deps); expect(net.asked).toEqual([]);
  const other = fakeNet({ "/assets/b.js": () => new Response("b") });
  expect(await (await respond(request("/assets/b.js", "cors"), { ...deps, fetch: other.fetch })!).text()).toBe("b");
  expect(caches.paths("inbox-" + B)).not.toContain("/assets/b.js");
});
it("activateDeletesEveryCacheThatIsNotThisBundles", async () => {
  await (await caches.open("inbox-" + "b".repeat(64))).put("/index.html", new Response("old")); await install(deps); await activate(deps);
  expect(await caches.keys()).toEqual(["inbox-" + B]);
});
it("onlyTheOneMessageMakesTheWorkerTakeOver", () => {
  let n = 0; for (const data of [{ t: "skipWaiting" }, { t: "skip" }, "skipWaiting", null, { t: "skipWaiting", x: 1 }]) onMessage(data, () => n++);
  expect(n).toBe(2);
});
```

In `bundle.test.ts`: the built `sw.js` holds the bundle id and no token; it holds none of `indexedDB`, `Signature-Input`, `subtle` and `createElement` (nothing of the client was drawn into it); it is under 20,000 bytes.

- [ ] **Step 2: Run** `npm test -- test/sw/handlers.test.ts test/policy/bundle.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `handlers.ts`, `swFakes.ts` and the new `sw.ts`. In `sw.ts` the scope is typed as F26 typed it (`declare const self: ServiceWorkerGlobalScope;` after an `export {};`), with no cast.
- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS; `grep -c __INBOX_BUNDLE_ID__ dist/sw.js` prints `0`.
- [ ] **Step 5: Prove P8's scan by a planted violation**: the line `const db = indexedDB.open("inbox");` added to `src/sw/handlers.ts` fails `the sources are clean` (rule `worker-reach`); removed, it passes.
- [ ] **Step 6: Commit**: subject `web: the service worker: one bundle's files put at install, the network's index first, nothing kept at run time`; paths `web/src/sw.ts web/src/sw/handlers.ts web/test/support/swFakes.ts web/test/sw/handlers.test.ts web/test/policy/bundle.test.ts`.

### Task 20: A push in the worker: the payload checked whole, the card, the click (10.2; Review Focus 4)

**Files:**
- Create: `src/core/pushPayload.ts`, `src/sw/push.ts`
- Modify: `src/sw.ts` (two listeners), `test/policy/bundle.test.ts`, `test/policy/sources.test.ts`
- Test: `test/core/pushPayload.test.ts`, `test/sw/push.test.ts`

**Interfaces:**
- Consumes: nothing of the client. `pushPayload.ts` imports nothing; `src/sw/push.ts` imports it alone. No file of the page imports `pushPayload.ts`: it is the worker's, so that the build shares no chunk between the page's entry and the worker's, which a worker could not load.
- Produces:
  - `pushPayload.ts`:

```ts
export interface PushPayload { v: 1; kind: "item" | "replacement" | "summary" | "test"; tag: string; title: string; body: string;
  level: "active" | "passive" | "time-sensitive"; path: string; badge: number; at: string }
export const PUSH_MAX_CHARS = 4_096;
export function isOpenPath(path: unknown): path is string;      // exactly "/stream", or "/item/" and sixteen lowercase hex digits
export function checkPush(text: string): PushPayload | null;
```

  `checkPush` gives `null` for a text longer than 4,096 characters, one that is no JSON, and one that is no object with all of: `v` exactly 1; `kind` one of the four; `tag` sixteen lowercase hex digits; `title` and `body` strings; `level` one of the three; `path` that `isOpenPath` takes and that agrees with the kind and the tag (`/item/` and that very tag for `item` and `replacement`; `/stream` for `summary` and `test`); `badge` a safe integer of 0 or more; `at` a string. A key beyond the nine is passed over (C0.2). What it returns holds the nine keys and no other.
  - `src/sw/push.ts`:

```ts
export const FALLBACK_TITLE = "Agent inbox";                    // C11.11: the summary's title
export const FALLBACK_BODY = "Open it in the app to read it whole.";   // C11.11: the line of a card that could not carry its text
export const FALLBACK_TAG = "inbox-unread";
export interface Card { title: string; options: { body: string; tag: string; silent: boolean; requireInteraction: boolean; data: { path: string } }; badge: number | null }
export function cardOf(text: string | null): Card;
export interface PushDeps { show(title: string, options: Card["options"]): Promise<void>; setBadge: ((count: number) => Promise<void>) | null;
  clearBadge: (() => Promise<void>) | null }
export function onPush(text: string | null, deps: PushDeps): Promise<void>;
export interface WindowLike { url: string; focused: boolean; visible: boolean; post(message: unknown): void; focus(): Promise<unknown> }
export interface ClickDeps { origin: string; windows(): Promise<WindowLike[]>; open(path: string): Promise<unknown> }
export function onClick(data: unknown, deps: ClickDeps): Promise<void>;
```

**The rules** (10.2, "In the service worker").
- `cardOf`: for a payload `checkPush` took: its title, or `FALLBACK_TITLE` where the title is empty (a Positron item's); its body; its tag; `silent` for the level `passive`; `requireInteraction` for `time-sensitive`; `data.path` its path; `badge` its badge. For anything else, a text that is `null` too: the two fallback lines, `FALLBACK_TAG`, neither silent nor held, the path `/stream`, and `badge` `null`. Every push shows a card, since a browser ends a subscription that pushes silently (D8); and nothing of a payload that failed its check reaches the card.
- `onPush`: `show`, then the badge where the API exists: `setBadge(n)` for a count above 0, `clearBadge()` for 0, neither for `null`. A badge that rejects is dropped; a `show` that rejects is the push's failure.
- `onClick(data)`: the path is `data.path` when `data` is an object and `isOpenPath` takes it, else `/stream`. Of the windows whose URL has the worker's origin, the focused one, else a visible one, else the first: it is told `{ t: "open", path }` by `post`, then focused, a focus that rejects being dropped. With no such window, `open(path)`. Nothing else is ever opened: no URL of the payload's making reaches `open`.
- `sw.ts` gains `push` (`event.waitUntil(onPush(event.data ? event.data.text() : null, ...))`, over `self.registration.showNotification` and `self.navigator.setAppBadge` and `clearAppBadge` where they exist) and `notificationclick` (`event.notification.close()`, then `event.waitUntil(onClick(event.notification.data, ...))`, over `self.clients.matchAll({ type: "window", includeUncontrolled: true })` and `self.clients.openWindow`).

- [ ] **Step 1: Write the failing tests.** With `GOOD = { v: 1, kind: "item", tag: "0123456789abcdef", title: "mail-dev", body: "Ship it?", level: "active", path: "/item/0123456789abcdef", badge: 3, at: "2026-11-07T22:20:10.000Z" }`, `text = (o: object) => JSON.stringify(o)`:

```ts
it("aPayloadIsCheckedKeyByKey", () => {                         // Review Focus 4
  expect(checkPush(text(GOOD))).toEqual(GOOD);
  expect(checkPush(text({ ...GOOD, extra: "x" }))).toEqual(GOOD);                    // a tenth key is passed over, and not kept
  const wrong: Record<string, unknown[]> = { v: [2, "1", null], kind: ["notice", "", 1], tag: ["0123456789abcde", "0123456789ABCDEF", "0123456789abcdefg", 1],
    title: [1, null], body: [1, null], level: ["loud", 1], path: ["/item/0123456789abcdee", "/stream", "", null], badge: [-1, 1.5, "3", 2 ** 53], at: [1, null] };
  for (const [key, values] of Object.entries(wrong)) for (const value of values) expect(checkPush(text({ ...GOOD, [key]: value })), key + "=" + String(value)).toBeNull();
  for (const key of Object.keys(GOOD)) { const less: Record<string, unknown> = { ...GOOD }; delete less[key]; expect(checkPush(text(less)), "no " + key).toBeNull(); }
  for (const junk of ["", "x", "[]", "null", "3", '"s"', text(GOOD) + " ".repeat(4_096)]) expect(checkPush(junk)).toBeNull();
});
it("aPathOutsideTheTwoFormsIsNeverKept", () => {
  for (const path of ["https://evil.example/login", "//evil.example/x", "/item/../v1/sync", "/item/0123456789abcdeg", "/item/0123456789abcdef/", "/settings", "/stream?x=1",
    "/stream#x", "javascript:alert(1)", " /stream", "/STREAM", "/item/0123456789abcdef\n"]) {
    expect(isOpenPath(path), path).toBe(false);
    expect(checkPush(text({ ...GOOD, path })), path).toBeNull();
  }
  for (const no of [null, 1, {}, ["/stream"]]) expect(isOpenPath(no)).toBe(false);
});
it("aPathMustAgreeWithItsKindAndItsTag", () => {
  expect(checkPush(text({ ...GOOD, kind: "summary" }))).toBeNull();                  // a summary opens the stream
  expect(checkPush(text({ ...GOOD, kind: "test", path: "/stream" }))).not.toBeNull();
  expect(checkPush(text({ ...GOOD, kind: "replacement", level: "passive" }))).not.toBeNull();
  expect(checkPush(text({ ...GOOD, path: "/item/fedcba9876543210" }))).toBeNull();   // another item's path under this tag
});
```

`test/sw/push.test.ts`:

```ts
it("theCardIsThePayloadsAndNothingMore", () => {
  expect(cardOf(text(GOOD))).toEqual({ title: "mail-dev", options: { body: "Ship it?", tag: "0123456789abcdef", silent: false, requireInteraction: false,
    data: { path: "/item/0123456789abcdef" } }, badge: 3 });
  expect(cardOf(text({ ...GOOD, level: "passive" })).options.silent).toBe(true);
  expect(cardOf(text({ ...GOOD, level: "time-sensitive" })).options.requireInteraction).toBe(true);
  expect(cardOf(text({ ...GOOD, title: "", body: "Positron item" })).title).toBe("Agent inbox");
});
it("anUnreadablePushStillShowsACardThatOpensTheStream", async () => {
  const fixed = { title: "Agent inbox", options: { body: "Open it in the app to read it whole.", tag: "inbox-unread", silent: false, requireInteraction: false,
    data: { path: "/stream" } }, badge: null };
  for (const bad of [null, "", "not json", text({ ...GOOD, path: "https://evil.example/login", title: "Sign in again" }), text({ ...GOOD, tag: "x" })])
    expect(cardOf(bad)).toEqual(fixed);
  const shown: unknown[] = []; let badges = 0;
  await onPush("garbage", { show: async (title, options) => void shown.push([title, options]), setBadge: async () => void badges++, clearBadge: async () => void badges++ });
  expect(shown).toEqual([["Agent inbox", fixed.options]]); expect(badges).toBe(0);
});
it("theBadgeIsSetWhereTheBrowserHasOne", async () => { /* badge 3: setBadge(3); badge 0: clearBadge(); both null: only show; a setBadge that rejects: onPush resolves */ });
it("aClickOpensOnlyAPathOfTheTwoForms", async () => {
  for (const [data, path] of [[{ path: "/item/0123456789abcdef" }, "/item/0123456789abcdef"], [{ path: "https://evil.example/login" }, "/stream"],
    [{ path: "/settings" }, "/stream"], [null, "/stream"], ["/item/0123456789abcdef", "/stream"], [{}, "/stream"]] as const) {
    const opened: string[] = [];
    await onClick(data, { origin: O, windows: async () => [], open: async (p) => void opened.push(p) });
    expect(opened, JSON.stringify(data)).toEqual([path]);
  }
});
it("aClickTellsAnOpenWindowAndOpensNone", async () => {
  // windows: one of another origin (focused), one of ours hidden, one of ours visible: the visible one of ours is posted { t: "open", path } and then focused;
  // open is never called; a focus() that rejects leaves onClick resolved and the message posted
});
```

- [ ] **Step 2: Run** `npm test -- test/core/pushPayload.test.ts test/sw/push.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the two files and the two listeners.
- [ ] **Step 4: Add to `bundle.test.ts`**: the built `sw.js` holds no `import` and no `export` statement, and `assets/` still holds exactly one `.js` file; and to `sources.test.ts`: `onlyTheWorkerImportsThePushPayloadsCheck` (no file under `src` but `src/sw.ts` and those under `src/sw/` has an import whose specifier ends `pushPayload`).
- [ ] **Step 5: Run** `npm test` and `npm run build`. PASS; the worker's scan passes (its one import of core is `../core/pushPayload`, in `src/sw/push.ts`).
- [ ] **Step 6: Commit**: subject `web: a push is shown only after its whole shape is checked, and a click opens only one of two paths`; paths `web/src/core/pushPayload.ts web/src/sw/push.ts web/src/sw.ts web/test/core/pushPayload.test.ts web/test/sw/push.test.ts web/test/policy/bundle.test.ts web/test/policy/sources.test.ts`.

### Task 21: Web push in the page: the subscription's state (10.2, C7.10)

**Files:**
- Create: `src/core/wire/push.ts`, `src/core/push.ts`
- Modify: `src/core/net/endpoints.ts`
- Test: `test/core/push.test.ts`, `test/core/net/endpoints.test.ts` (additions)

**Interfaces:**
- Consumes: `Endpoint<R>`, `GatewayClient`, `GatewayError` (F14); the readers (F4); `toHex`, `utf8` (F4); `Cell` (F1); `ScriptedFetch`, `refusal`.
- Produces:
  - `wire/push.ts`: `PushSubscriptionState { host: string; endpoint_sha256: string; created_at: string; last_ok_at: string | null; state: string }`; `PushState { vapid_public_key: string; subscription: PushSubscriptionState | null }`; `decodePushState(raw: JsonValue): PushState`.
  - `endpoints.ts`, each signed `sig` with `journal` `null`: `pushState(): Endpoint<PushState>` (`GET /v1/push`); `putPushSubscription(body: { endpoint: string; p256dh: string; auth: string }): Endpoint<PushState>` (`PUT /v1/push/subscription`, the body flat, as C7.10 has it); `deletePushSubscription(): Endpoint<null>` (`DELETE /v1/push/subscription`); `pushTest(): Endpoint<null>` (`POST /v1/push/test` with `{}`).
  - `push.ts`:

```ts
export interface BrowserSubscription { endpoint: string; p256dh: string; auth: string; serverKey: string | null }   // each key in base64url; serverKey: the key it was made under
export interface PushPort {
  readonly supported: boolean;                 // a service worker, PushManager and Notification all exist
  readonly ios: boolean;
  readonly standalone: boolean;                // an installed app's window
  permission(): "default" | "granted" | "denied";
  requestPermission(): Promise<"default" | "granted" | "denied">;
  current(): Promise<BrowserSubscription | null>;
  subscribe(serverKey: string): Promise<BrowserSubscription>;
  unsubscribe(): Promise<void>;
}
export type PushView = { name: "unsupported" } | { name: "needsInstall" } | { name: "serverOff"; line: string } | { name: "blocked" } | { name: "off" }
  | { name: "on"; host: string; state: string } | { name: "unknown"; line: string };
export class PushModel {
  constructor(deps: { client: Pick<GatewayClient, "call">; port: PushPort; offlineLine: () => string });
  readonly view: Cell<PushView>;
  readonly busy: Cell<boolean>;
  readonly line: Cell<string | null>;          // hera's line for the last act that she refused
  open(): Promise<void>;                       // at each open of a paired page, and whenever Settings shows
  turnOn(): Promise<void>;                     // called from the tap, and from nowhere else
  turnOff(): Promise<void>;
  sendTest(): Promise<void>;
}
```

**The rules.**
1. **Where it is offered.** `port.ios` without `port.standalone`: `needsInstall`, and nothing is asked of the browser or of hera (10.2: on iOS only the Home Screen app may subscribe). Else without `port.supported`: `unsupported`.
2. **The browser's own subscription says whether push is on for this browser**; hera's row follows it. `open()` reads `GET /v1/push` (409 `push_off`: `serverOff` with hera's line; no answer: `unknown` with the offline line, and nothing is changed) and `port.current()`, and then, with `mine` the browser's and `hers` hera's:

| `mine` | `hers` | What `open()` does | View |
|---|---|---|---|
| none | none | nothing | `blocked` while the permission is `denied`, else `off` |
| none | a row | `DELETE`: the browser lost or ended its subscription | as above |
| made under the served key | `ok` or `failing`, its `endpoint_sha256` the SHA-256 of `mine.endpoint` | nothing | `on`, with her `host` and `state` |
| made under the served key | none, or of another endpoint | `PUT` of `mine` | `on` |
| made under the served key | `expired` | while the permission is `granted`: `unsubscribe`, `subscribe(key)`, `PUT`; else `unsubscribe` and `DELETE` | `on`; else `off` or `blocked` |
| made under another key, or `serverKey` `null` | any | the same as the row above: the key changed (10.2: "subscribes again at its next open") | the same |

3. **`turnOn()`** calls `port.requestPermission()` before it awaits anything, so that the browser's prompt is the tap's own (10.2: "the tap is the user gesture browsers require"). `denied`: `blocked`. `default`: `off`. `granted`: `subscribe(<the served key, read by GET where none is held>)`, then `PUT`; a refusal (`push_host_refused`, `malformed`, `push_off`) ends the browser's subscription again (`unsubscribe`), shows hera's line in `line` and leaves `off`; no answer leaves the browser's subscription for the next `open()` to register and reads `unknown`.
4. **`turnOff()`**: `port.unsubscribe()`, then `DELETE`; a `DELETE` that got no answer is made good by the next `open()` (row 2). The view is `off`.
5. **`sendTest()`**: `POST /v1/push/test`; a refusal's line (`Web push is not on for this browser.`, `Too many requests: wait 60 s.`) is `line`; a 202 clears it.
6. `busy` is true while any of the four runs, and a second call while it is true does nothing.

- [ ] **Step 1: Write the failing tests.** With `KEY = "B" + "A".repeat(86)`, `SUB = { endpoint: "http://127.0.0.1:7446/push/tok", p256dh: "p".repeat(87), auth: "a".repeat(22), serverKey: KEY }`, `sha(SUB.endpoint)` its SHA-256, a `FakePort` that records its calls in `port.calls`, the test's own `sent(method, path)` and `lastBody(method, path)` over the scripted requests, and `hers(state)` the body `{ vapid_public_key: KEY, subscription: { host: "127.0.0.1", endpoint_sha256: sha(SUB.endpoint), created_at: "2026-11-07T22:20:10.000Z", last_ok_at: null, state } }`:

```ts
it("onIosItIsOfferedOnlyInAnInstalledApp", async () => {
  const model = make({ ios: true, standalone: false, supported: true }); await model.open();
  expect(model.view.get()).toEqual({ name: "needsInstall" }); expect(gateway.requests).toEqual([]); expect(port.calls).toEqual([]);
});
it("permissionIsAskedInTheTapBeforeAnythingIsAwaited", () => {
  const model = make({}); void model.turnOn();
  expect(port.calls).toEqual(["requestPermission"]);                    // synchronously: no await came first
});
it("turningItOnSubscribesUnderHerasKeyAndRegistersTheFlatBody", async () => {
  gateway.on("GET", "/v1/push", { status: 200, json: { vapid_public_key: KEY, subscription: null } });
  gateway.on("PUT", "/v1/push/subscription", { status: 200, json: hers("ok") });
  await model.open(); await model.turnOn();
  expect(port.calls).toEqual(["current", "requestPermission", "subscribe:" + KEY]);
  expect(lastBody("PUT", "/v1/push/subscription")).toEqual({ endpoint: SUB.endpoint, p256dh: SUB.p256dh, auth: SUB.auth });
  expect(model.view.get()).toEqual({ name: "on", host: "127.0.0.1", state: "ok" });
});
it("aSubscriptionMadeUnderAnotherKeyIsMadeAgainAtTheNextOpen", async () => {
  port.mine = { ...SUB, serverKey: "B" + "Z".repeat(86) }; port.granted();
  gateway.on("GET", "/v1/push", { status: 200, json: { vapid_public_key: KEY, subscription: null } });
  gateway.on("PUT", "/v1/push/subscription", { status: 200, json: hers("ok") });
  await model.open();
  expect(port.calls).toEqual(["current", "unsubscribe", "subscribe:" + KEY]); expect(sent("PUT", "/v1/push/subscription")).toHaveLength(1);
});
it("anExpiredRowIsMadeAgainOnlyWhileThePermissionStands", async () => { /* hers("expired"), mine under KEY: granted: unsubscribe, subscribe, PUT, view on;
  permission default: unsubscribe and DELETE, view off, no subscribe */ });
it("aBrowserWithoutASubscriptionEndsHerasRow", async () => { /* mine none, hers("ok"): DELETE once; view off */ });
it("heraNotSetUpForPushSaysSoInHerWords", async () => { /* GET answers 409 push_off: view { name: "serverOff", line: "Web push is not set up on hera." }; turnOn() then asks no permission */ });
it("aHostHeraRefusesEndsTheBrowsersSubscriptionAgain", async () => { /* PUT answers 422 push_host_refused: port.calls ends with "unsubscribe"; line is hera's; view off */ });
it("aTestsRefusalIsShownAndItsAcceptanceClearsIt", async () => { /* 429 rate_limited "Too many requests: wait 60 s." then 202: line that text, then null */ });
it("noAnswerChangesNothing", async () => { /* GET fails: view { name: "unknown", line: "Offline \u00B7 last synced 14:20" }; no call to the port but current */ });
```

In `endpoints.test.ts`: the four calls' method, path, body and `journal` (`null`), and their rows in Task 6's table.

- [ ] **Step 2: Run** `npm test -- test/core/push.test.ts test/core/net/endpoints.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The endpoint's hash is `crypto.subtle.digest("SHA-256", utf8(endpoint))`, as lowercase hex.
- [ ] **Step 4: Run** `npm test`. PASS.
- [ ] **Step 5: Commit**: subject `web: web push in the page: the browser's subscription decides, hera's row follows, a changed key subscribes again`; paths `web/src/core/push.ts web/src/core/wire/push.ts web/src/core/net/endpoints.ts web/test/core/push.test.ts web/test/core/net/endpoints.test.ts`.

### Task 22: One pairing's new parts: the history, the review, updates, push and the badge in the app's wiring

**Files:**
- Modify: `src/core/app/session.ts`, `src/core/app/inboxApp.ts`
- Test: `test/core/app/sessionApp.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** of `App/InboxApp.swift` and `Net/SyncEngine.swift`: the badge at each sync and each `counts` frame, and at a revocation.

**Interfaces:**
- Consumes: `HistoryModel` (Task 10); `ReviewModel` (Task 12); `UpdateWatch`, `WorkerPort`, `LoseInputs` (Task 16); `PushModel`, `PushPort` (Task 21); `InboxSession`, `SessionDeps` (W2-22, W3-13, W4-19); `InboxApp`, `AppEnv` (F20, Tasks 6, 7); `Outbox` (W2-14); `SettingsStore`'s store (F13); `Route` (F19).
- Produces (row N11's rest):
  - `AppEnv` gains `worker: WorkerPort | null`, `pushPort: PushPort | null`, `badge: { set(count: number): void } | null`, `reload: () => void`, and `screen: () => { route: Route["name"]; overRoot: boolean; sheetOpen: boolean }` (what the page shows now, which only the UI knows).
  - `InboxSession` gains `readonly history: HistoryModel`; `readonly review: ReviewModel`; `loses(screen: { route: Route["name"]; overRoot: boolean; sheetOpen: boolean }): Promise<LoseInputs>`; `positronDraftHeld(): boolean`.
  - `InboxApp` gains `readonly update: UpdateWatch` (one for the page, made at construction) and `readonly push: Cell<PushModel | null>` (one for a pairing, `null` without a pairing or without `env.pushPort`).

**The wiring.**
- **The history**: made with the session, over its client, flow, timing and `offlineLine`, `offline` every sync state but `live`, `health` the last one heard. `changed(change)` hands `change.snapshots` to `history.departed`, and calls `history.refresh()` when the change carries a health snapshot; `tick` calls `history.refresh()` once a minute; `purge()` and `close()` call `history.forget()`.
- **The review**: made with the session over its client and `offlineLine`; `close()` forgets it.
- **What a reload would lose.** `loses(screen)`: `holdRunning` is whether the flow's strip offers Undo or any item is `sending`; `composerHasText` is whether any chat model the session holds has text in its composer, or any of `flow.sheetDrafts` has text (read `src/core/chat/model.ts` for the composer's member of `ChatView`, and W2-13's `SheetDraft` for its text); `outboxEmpty` is whether `outbox.all()` is empty; the other three are the argument's. `positronDraftHeld()`: whether a Positron chat's composer, or a sheet draft of a Positron item, holds text; such a draft lives in memory alone (7.3) and is what a reload drops.
- **Updates.** The app's `UpdateWatch` is made over `env.worker`, `env.reload`, the bundle of `env.bundle`, `loses` as `session.loses(env.screen())` (nothing to lose with no session, when the route is `stream`), `positronDraft` as the session's, and `reloadedFor` as the record `reloaded` of the store `marks` (`{ bundle, at }`; should W2-8's prune of that store take it after 30 days, nothing is lost). Each change that carries a health snapshot is handed on as `update.heard(health.web?.bundle ?? null)`. The health that the cache held at the start is never handed to it: after a reload into a new bundle the cached snapshot still names the old one.
- **Push.** With a pairing in force and a `pushPort`, a `PushModel` over the session's client; `open()` is called once after the first change that carries a `serverTime`, and its rejection is dropped. A revocation and a replacing pairing call `pushPort.unsubscribe()`, its rejection dropped, and then set the cell to `null`: a new pairing starts clean (E4), with web push off in this browser until John turns it on, and never on by a subscription an earlier pairing left behind.
- **The badge** (S5.3; section 8): `env.badge?.set(counts.badge)` for each change that carries counts, a page's and a `counts` frame's alike; `set(0)` at a revocation. The count is hera's (C2.6): the client computes none.

- [ ] **Step 1: Write the failing tests**, over the app's fixture of `test/core/app/session.test.ts` with fakes for the four ports:

```ts
it("theBadgeIsHerasCountAtEachSyncAndEachFrame", async () => {  // SyncEngineTests.appliesTheFixtureAndSetsTheBadge, SyncEngineContractTests.theLiveLoopAppliesEachFrameAndReportsIt
  // the first sync's counts have badge 6: badge.sets equals [6]; a counts frame with badge 2 and another with 5: [6, 2, 5]
});
it("revocationClearsTheBadge", async () => { /* SyncEngineContractTests.revocationWipesClearsTheBadgeAndSaysSo: after 403 device_revoked, the last set is 0 */ });
it("theGatewaysBundleIsHeardFromAChangeAndNeverFromTheCache", async () => {
  // the cache holds a health whose web.bundle is "b".repeat(64); env.bundle is "a".repeat(64): after start(), update.state is "current".
  // The first sync's health names "c".repeat(64): update.state is "ready", and worker.updates is 1
});
it("aTabWithAnUnsentAnswerOrADraftHasSomethingToLose", async () => {
  const clean = { route: "stream" as const, overRoot: false, sheetOpen: false };
  expect(await session.loses(clean)).toEqual({ ...clean, holdRunning: false, composerHasText: false, outboxEmpty: true });
  // an answer queued offline: outboxEmpty false. An answer within its hold: holdRunning true. A Reply sheet's text kept by flow.keepTyping: composerHasText true.
  // A chat model whose composer was typed into: composerHasText true, and positronDraftHeld() true only when that chat is a Positron chat
});
it("theHistoryHearsWhatLeftTheStreamAndForgetsAtAPurge", async () => { /* a change whose snapshot left the stream with a reason: session.history's days hold it; purge(): days [] */ });
it("pushIsOpenedOnceAfterTheFirstSyncAndGoesWithThePairing", async () => { /* port.calls is ["current"] after the first sync, still that after a second; after a revocation it ends with "unsubscribe", and app.push is null */ });
```

- [ ] **Step 2: Run** `npm test -- test/core/app/sessionApp.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the wiring. Every earlier test that builds an `AppEnv` gains the five members, each `null` or a function that does nothing, in the one helper that builds it.
- [ ] **Step 4: Run** `npm test` and `npm run build`. PASS.
- [ ] **Step 5: Ledger**: `SyncEngineTests.swift`, `SyncEngineContractTests.swift`: the badge's tests entered (`theBadgeIsSetOnceTheSyncIsCaughtUp` and `aPendingDeviceIsOfflineWithHerasLine` among them where they are still owed): `done`, with the roster key's and the build's tests named as without a counterpart.
- [ ] **Step 6: Commit**: subject `web: one pairing's history, review, updates, push and badge in the app's wiring`; paths `web/src/core/app/session.ts web/src/core/app/inboxApp.ts web/test/core/app web/test/PORT-LEDGER.md`.

### Task 23: The History's screen (section 8, S5.4)

**Files:**
- Create: `src/ui/history/HistoryScreen.tsx`, `src/ui/history/HistoryRow.tsx`, `src/ui/history/UndoConfirm.tsx`, `src/styles/history.css`
- Modify: `src/ui/Frame.tsx`, `src/ui/App.tsx` (the key listener's screen), `src/main.tsx` (the style sheet's import)
- Test: `test/policy` (the scans, on the new files)

**Interfaces:**
- Consumes: `HistoryModel`, `HistoryView` (Task 10); `historyActions`, `undoConfirmation`, `HistoryDay` (Task 8); `hasNothing` (Task 9); `InboxSession` (`history`, `flow`, `tagOf`, `chatOpenedOn`, `line`) (Task 22, W2-22, W3-13); `go` (W4-20); `Sheet.tsx` (W2-27); `keyHolder` (W4-18); `KeyAction` (Task 14); `signalOf` (F21); `routePath` (F19); `RootHeading`, `Button`, `Time` and the classes `.row`, `.run-head`, `.label`, `.seg`, `.field`, `.quote` (the look layer); the lines `read`, `search`, `recentlyAnswered`, `markUnread`, `undoDecision`, `chatAction`, `cancel`, `more`, `searchFoundNothing`, `itemsCouldNotBeRead`, `kindTag`, `rowHost`, `positronItem`.
- Produces the test ids:

| `data-testid` | Element | Holds |
|---|---|---|
| `history` | the list | `data-searching` (`true` while a search is on) |
| `root-title` | the look layer's `RootHeading`, as every root's | `Read`, the root's name (ruling 2 of the look layer: the route stays `/history`) |
| `history-search` | an `input type="search"` named `Search` | John's words, which live in this element and the model alone |
| `history-recent` | a `Button` in a `.seg` of one, named `Recently Answered` | `aria-pressed`, `true` while the filter is on |
| `history-today`, `history-footer`, `history-line` | the day's line; the reconciliation's; the model's line | each absent while it is `null` |
| `history-progress`, `history-nothing`, `history-unreadable` | a search that is asking; `Nothing found.`; `{n} items could not be read` | |
| `history-day` with `history-day-title` | a day's section and its heading, an `h2` in a `.run-head.label` | `Today`, `Yesterday`, `Thursday 5 November` |
| `history-row` | a row, a `li` whose main control is a `button` (`row-open`) | `data-item`, `data-kind`, `data-positron`, `data-selected` |
| `history-kind`, `history-row-title`, `history-row-host`, `history-reason` | its parts | the kind's tag; the asker's title, `Positron item` for a withheld snapshot; the host after its middle dot; `reason.text` as hera sent it, cut to two lines by CSS |
| `history-action` | a `button` of the row for each of `historyActions(item)` | `data-action`: `unread` (`Mark unread`), `chat` (`Chat`), `undo` (`Undo D-3`) |
| `history-confirm` with `history-confirm-question`, `history-confirm-undo`, `history-confirm-cancel` | W2's `Sheet` as a `dialog` | `Confirm: undo decision D-3.`; `Undo D-3`; `Cancel` |
| `history-more` | a `button` named `More`, at the list's end while `hasMore` | |

**What the components do.**
- `HistoryScreen.tsx` calls `history.show()` when it mounts and `history.hide()` when it goes, and draws `view` again on each change. The field's `input` event is `history.typed(value)`; nothing else reads the field, and no call to `go`, no title and no attribute ever takes its value. `history-recent` turns `history.setRecent` on and off. `history-more` is `history.more()`, and an `IntersectionObserver` on it calls the same when it scrolls into view.
- `HistoryRow.tsx` draws one item and nothing it works out itself. `row-open` opens the item by its tag: `go(routePath({ name: "item", tag: item.tag }), { v: 1, item_id: item.id }, "push")`, which W2's item screen resolves and draws as it stands (the read by tag's use: section 13's W5 row). `unread` is `history.markUnread(item)`. `chat` is `session.flow.openChat(item)`: where it opens, `session.chatOpenedOn(item.id)` and the chat's item route; a refusal's line goes to `session.line`. `undo` opens `UndoConfirm`, and only its `history-confirm-undo` calls `history.undoDecision(item)`. A Positron item's row fetches nothing: its snapshot is the withheld form, and its reason is one of C1.5's Positron forms.
- `Frame.tsx`: on the route `history` the list pane is the History, in `one` the only pane; W2's strip stands over it as over every paired screen.
- **The keys**, through the one listener, with the context's screen `history` and `keyHolder("history", ...)`: `next` and `previous` move a selection of the screen's own over the rows drawn and scroll it into view; `open` opens the selected row, or selects the first; `undo` is the strip's Undo; `escape` clears and leaves the search field when it has the focus, else goes back. `search` (Task 27) puts the focus in `history-search`.
- `history.css` holds the screen's layout alone, on the look layer's tokens and classes: a row is a `.row`, the search a `.field`, a reason a line of the row; the day headings are `position: sticky` inside the pane's `.scroll`; no colour, type size or radius of its own; no `url(`, no `@import`.
- `e2e/support/look.ts`: the look layer's row `history` of `SCREENS` stands as it is (the screen is ready once `root-title` reads `Read`, and it is quiet: it reads hera when it opens and not again while it idles).

- [ ] **Step 1: Write the components** as above. Every string is a member of `lines.ts`, or hera's own (`reason.text`, a line of the model).
- [ ] **Step 2: Run** `npm test -- test/policy` and `npm run build`. Expected: PASS (`the sources are clean`, `theSourcesFollowTheCopyRule`, the click and CSS scans of `ui.test.ts`, ASCII); `stamped <64 hex>`.
- [ ] **Step 3: Prove the copy scan on this screen**: `<h2>Today</h2>` in place of the day's title fails `theSourcesFollowTheCopyRule`; restored, it passes.
- [ ] **Step 4: Commit**: subject `web: the History's screen: days, reasons, search, Mark unread, Undo of a decision, the day's line, the footer`; paths `web/src/ui/history web/src/styles/history.css web/src/ui/Frame.tsx web/src/ui/App.tsx web/src/main.tsx`.

### Task 24: Health's screen, the alarms first, and the freshness line whole (section 8, C10.2, S5.3)

**Files:**
- Create: `src/ui/health/HealthScreen.tsx`, `src/ui/health/Alarms.tsx`, `src/ui/health/Reload.tsx`, `src/styles/health.css`
- Modify: `src/ui/FreshnessLine.tsx`, `src/ui/Frame.tsx`, `src/ui/App.tsx` (the Health entry's badge), `src/main.tsx` (the style sheet's import)
- Test: `test/policy` (the scans)

**Interfaces:**
- Consumes: `healthScreen`, `HealthScreen` (Task 11); `InboxApp` (`alarms`, `acknowledge`, `health`, `counts`, `syncState`, `connection`, `update`) (Tasks 7, 22); `UpdateWatch` (Task 16); `freshnessSegments`, `freshnessText` (Task 1); `ThisDevice.tsx` (F21); `go` (W4-20); `routePath` (F19); `Sheet.tsx` (W2-27); `badges` (L-9); `RootHeading`, `Button` and the classes `.freshness-seg`, `.label`, `.setting`, `.quote` (the look layer); the lines `health`, `alarms`, `acknowledge`, `reviewRouter`, `reload`, `reloadDropsDraft`, `cancel`.
- Produces:
  - `FreshnessLine.tsx` now draws every segment with the true count of standing alarms and `updateReady` (`app.update.state` is `ready`), as an anchor whose address is `href={routePath({ name: "health" })}` and whose click goes there by `go`, with no load (C10.2: "A tap on the line opens the health view"). `freshness` gains `data-alarms` (the count) and `data-update` (`ready` or `current`); each segment stands in its own `.freshness-seg`, the alarms' with `data-kind="alarm"`, as the look layer's row for W2-23 has it. And the navigation's Health entry carries the count: where `App.tsx` calls `badges(counts, 0)`, it now hands the number of standing alarms (`badges(counts, app.alarms.get().length)`), which the look layer left to this plan.
  - `Reload.tsx`: `ReloadButton` (a `button` named `Reload`, drawn only while the update is ready, whose click is `app.update.reloadAsked()`) and the question it may open, for Settings too.
  - The test ids:

| `data-testid` | Element | Holds |
|---|---|---|
| `health` | the screen | |
| `health-freshness`, `health-as-of` | the line whole, never cut; `as of 14:20:05` | |
| `alarms` with `alarm` | the alarms' section, first, absent with none; each alarm | `data-alarm` (its id) |
| `alarm-text`, `alarm-since`, `alarm-ack` | the alarm's line; `since 14:02`; a `button` named `Acknowledge` | |
| `health-section` with `health-section-title` | each section of `healthScreen` | `data-section` (its key) |
| `health-row` with `health-label`, `health-value`, `health-note` | each row | `data-row` (its key); the note absent while `null` |
| `review-open` | a `button` named `Review router`, in the section `router`, and alone under the title while there is no snapshot | |
| `health-reload` | `ReloadButton` | |
| `reload-ask` with `reload-question`, `reload-confirm`, `reload-cancel` | the question, a `dialog` | `Reload and lose the Positron draft?`; `Reload`; `Cancel` |

**What the components do.**
- `HealthScreen.tsx` draws `healthScreen(...)` of the app's cells at a `now` that a one-second interval moves: the line, `as of`, `Alarms`, the sections in their order, then `ThisDevice` (the foundation's block: id, the key's fingerprint, the storage line, the bundle), which this plan moves here from Settings (row N15). Hera's values are text nodes, each as served.
- `Alarms.tsx`: each alarm's `alarm-ack` is `app.acknowledge(id)`; the alarm leaves the section and the line's count at once. Nothing is sent to hera by it.
- `review-open` pushes the review over Health: `go(routePath({ name: "health" }), { v: 1, view: "review" }, "push")` (Task 25 draws it).
- `Reload.tsx`: while `app.update.asking` is true the question shows; `reload-confirm` is `app.update.confirm()`, `reload-cancel` and Escape `app.update.cancel()`.
- `Frame.tsx`: on the route `health`, in `one` the pane is Health, or the review over it; in `two` and `three` Health is the detail pane, the list pane keeping the stream.
- `health.css` holds the layout alone, on the look layer's tokens and classes: label and value in two columns from 700 CSS pixels and stacked under it; a hash or a commit in the mono face's token; an alarm a `.quote` with `data-tone="danger"`; the heading a `RootHeading` of `health`, the sections' a `.label`; no colour, type size or radius of its own; no `url(`, no `@import`. The look layer's row `health` of `SCREENS` stands (quiet: the screen asks hera nothing).

- [ ] **Step 1: Write the components.**
- [ ] **Step 2: Run** `npm test -- test/policy` and `npm run build`. Expected: PASS; `stamped <64 hex>`. `scanJsxHref` passes: the line's address is `routePath(` in the attribute itself.
- [ ] **Step 3: Commit**: subject `web: Health's screen with the device's alarms first, and the freshness line whole, with its alarms and Update ready`; paths `web/src/ui/health/HealthScreen.tsx web/src/ui/health/Alarms.tsx web/src/ui/health/Reload.tsx web/src/styles/health.css web/src/ui/FreshnessLine.tsx web/src/ui/Frame.tsx web/src/ui/App.tsx web/src/main.tsx`.

### Task 25: The router review's screen: a diff as one text node, Approve for the head (S12.1, C3.5)

**Files:**
- Create: `src/ui/health/ReviewScreen.tsx`
- Modify: `src/ui/Frame.tsx`, `src/styles/health.css`, `e2e/support/look.ts` (one row of `SCREENS`)
- Test: `test/policy/sources.test.ts` (the real scan of this file)

**Interfaces:**
- Consumes: `ReviewModel`, `ReviewView` (Task 12); `InboxSession.review` (Task 22); `ageShort` (W2-4); `Sheet.tsx` (W2-27); the app's signal of the current entry's state (W4-20); `scanTextOnly` (Task 1); the lines `routerCopy`, `commits`, `files`, `approve`, `approveCommit`, `shortCommit`, `reviewAltered`, `diffTruncated`, `cancel`, `back`.
- Produces the test ids: `review` (the screen; `data-approvable` the head's first seven characters, absent while nothing is offered); `review-line` (the model's line); `review-commit` (`data-commit`) with `review-subject`, `review-short`, `review-age`; `review-file` (`data-path`, `data-altered`) with `review-path`, `review-diff` (a `pre`), `review-truncated` (`Diff truncated at 256 KiB`); `review-approve` (a `button` named `Approve`); `review-altered` (the line, in Approve's place); `review-confirm` with `review-confirm-question` (`Approve 9e8d7c6?`), `confirm-approve`, `confirm-cancel`.

**What the component does.**
- It is drawn while the entry's state has `view` `review` on the route `health`; it calls `review.load()` when it mounts and draws `view` again on each change. Back is the browser's.
- The commits: each one's subject as a text node, `shortCommit(commit)`, and `ageShort` of its time. The files: each one's path in a monospaced face, and its diff as `<pre data-testid="review-diff">{file.diff}</pre>`: one text node, with no parser between hera's string and the DOM, whatever it holds (Global Constraints, "A diff is text"). A `pre` scrolls sideways; a long line is not wrapped by script.
- The foot: `review-approve` while `view.approvable` is not `null`; else, while `view.altered`, the line `reviewAltered` in its place (C3.5: the phone offers no Approve for a review that holds masked or invisible content); else nothing. Approve opens the confirmation, whose question names the head's first seven characters; only `confirm-approve` calls `review.approve(view.approvable)`, once, behind a flag that a second tap does not pass.
- After every attempt the model has read the review again (Task 12), and the screen draws what it then holds.
- By the look layer: Approve is a `Button` of the variant `primary` that takes `busy` while the approval is out; the confirmation is W2's `Sheet` over `SheetShell`; a commit's age is a `Time`; a diff's `pre` takes the pane's colours. `SCREENS` gains the row `review` (opened at `/health` by `review-open`, ready once `review` shows, quiet).

- [ ] **Step 1: Write the test's addition**: in `sources.test.ts`, `the sources are clean` now runs `scanTextOnly` over `src/ui/health/ReviewScreen.tsx`.
- [ ] **Step 2: Write the component.** Run `npm test -- test/policy` and `npm run build`. Expected: PASS.
- [ ] **Step 3: Prove the scan by a planted violation**: importing `Markdown` and drawing `<Markdown text={file.diff} />` in the `pre`'s place fails `the sources are clean` (rule `text-only`); restored, it passes.
- [ ] **Step 4: Commit**: subject `web: the router review's screen: commits, files, each diff one text node, Approve for the head after its question`; paths `web/src/ui/health/ReviewScreen.tsx web/src/ui/Frame.tsx web/src/styles/health.css web/e2e/support/look.ts web/test/policy/sources.test.ts`.

### Task 26: Settings' screen: the theme, the hold, the full swipe, the quick replies' editor, the devices, storage, web push, the time log's file (section 8, 5.3, 5.4, 10.2, A2.2, A8)

**Files:**
- Create: `src/ui/settings/SettingsScreen.tsx`, `src/ui/settings/Devices.tsx`, `src/ui/settings/PushControl.tsx`, `src/ui/settings/QuickReplies.tsx`, `src/ui/settings/saveFile.ts`, `src/styles/settings.css`
- Modify: `src/ui/Frame.tsx` (`ThisDevice` leaves this route: row N15), `src/main.tsx` (the style sheet's import)
- Test: `test/ui/saveFile.test.ts`, `test/policy` (the scans)

**Interfaces:**
- Consumes: `InboxSession` (`settings`, `saveSettings`, `timing`) (W2-22, Task 13); `fullSwipeTripLine`, `deviceRows`, `homeAssistantPath`, `TIME_LOG_FILE` (Task 13); `InboxApp` (`roster`, `device`, `persistent`, `health`, `push`, `update`) (F20, Task 22); `PushModel`, `PushView` (Task 21); `ReloadButton` (Task 24); `scanHref` (Task 1); `ThemeSetting` and the `ThemeController` that `App` holds (L-13, L-6); `replyAdded`, `replyEdited`, `replyRemoved`, `replyMoved`, `replyRefusalLine` (Task 13); `RootHeading`, `Button` and the classes `.setting`, `.field`, `.field-label`, `.field-status`, `.edit-row`, `.seg` (the look layer); its lines `quickReplies`, `add`, `remove`, `moveUp`, `moveDown`, `quickRepliesCount`; the lines `settings`, `hold`, `doubleTheHold`, `fullSwipe`, `fullSwipeSetting`, `fullSwipeFooter`, `roster`, `sigKey`, `storagePersistent`, `storageMayClear`, `webPushOnThisDevice`, `installToTurnPushOn`, `webPushBlocked`, `pushSubscription`, `sendATest`, `homeAssistant`, `stateSince`, `dated`, `installHint`, `exportTimeLog`.
- Produces:
  - `saveFile.ts`: `export interface SaveEnv { createObjectURL(blob: Blob): string; revokeObjectURL(url: string): void; createAnchor(): { setAttribute(name: string, value: string): void; click(): void }; setTimeout(fn: () => void, ms: number): unknown }`; `export function saveFile(name: string, text: string, type: string, env?: SaveEnv): void`. It makes a `Blob` of the text, an address for it by `createObjectURL`, an anchor that is never attached to the page, sets `download` to the name and `href` to that address, clicks it, and revokes the address 10,000 ms later. By default the env is the page's own (`URL`, `document.createElement("a")`, `setTimeout`). The file is made in the page: no request leaves, and no string becomes markup. This is the second and last file in which an address is set (Task 1's `scanHref`), and the address is one this function made a line earlier.
  - The test ids:

| `data-testid` | Element | Holds |
|---|---|---|
| `settings` | the screen, under a `RootHeading` of `Settings` | |
| the look layer's `ThemeSetting` | the three-way choice, with the test ids L-13 gave it | drawn first; its choice is `ThemeController.choose` |
| `quick-replies` | a group named `Quick replies` | |
| `reply-row` with `reply-field`, `reply-up`, `reply-down`, `reply-remove` | one `.edit-row` for each reply: a one-line `.field`, and three icon `Button`s named `Move up`, `Move down`, `Remove` | `data-index` |
| `reply-new`, `reply-add`, `reply-status` | a `.field` and a `Button` named `Add`; `{n} of 12`, and under it a refused reply's line with `data-tone="danger"` | |
| `hold`, `hold-value` | an `input type="range"`, 0 to 5 by 1, named by `hold-value`; `Hold 3 s` | |
| `double-hold` | a checkbox named `Double the hold` | |
| `full-swipe`, `full-swipe-footer`, `full-swipe-trip` | a `select` named `Full swipe to answer` with `On`, `Off`, `Automatic`; its footer; `Full swipe turned off: 2 of 60 corrected`, absent while `null` | |
| `roster` with `device-row` | the device list under the heading `Roster`; each device | `data-device`, `data-own`; no control of any kind |
| `device-name`, `device-line`, `device-key` | its parts | the name; `web \u00B7 active \u00B7 since 14:02 \u00B7 this device`; `sig` and the 64 hex of its fingerprint |
| `settings-storage` | one of 5.4's two lines | absent while it is not known |
| `push` | the web push block | `data-view` (the view's name); absent for `unsupported` |
| `push-toggle`, `push-state`, `push-test`, `push-line`, `push-install` | a checkbox named `Web push on this device`; `{host} \u00B7 {state}`, as served; a `button` named `Send a test`; a line; `Install the app to the Home Screen to turn web push on` | |
| `ha-path` with `ha-device`, `ha-state` | under the label `Home Assistant`, read-only: the name of the device that `ha_iphone` names, as hera served it, and the path's state, both of `homeAssistantPath` | the block absent with no snapshot; `ha-device` absent while the name is `null` |
| `install-hint` | Appendix A's `installHint` | absent in an installed window |
| `settings-reload` | `ReloadButton` | |
| `export-times` | a `button` named `Export time log` | |

**What the components do.**
- The hold: the range's `input` event is `session.saveSettings({ ...settings, hold_seconds: value })`; `double-hold` and `full-swipe` likewise, each a whole `Settings` (Task 13's rules clear a trip and clamp the hold).
- `QuickReplies.tsx` draws `settings.quick_replies` (A8's editor). `reply-add`, and Return in `reply-new`, is `replyAdded(list, text)`; a row's field commits on its `change`, as `replyEdited(list, index, value)`; the three buttons are `replyMoved` up and down and `replyRemoved`. An edit that is not refused is one `session.saveSettings({ ...settings, quick_replies: edit.list })`, after which `reply-new` is emptied; a refused one writes nothing, keeps the text in its field, and shows `replyRefusalLine(edit)` in `reply-status`. The first row's Move up and the last row's Move down are disabled. There is no drag. The list is John's own text and the one text of his a store keeps (A8).
- `Devices.tsx` draws `deviceRows(app.roster, own, now, zone)`. It is read-only (5.3): approval and revocation are the terminal's, and the component holds no button, no link and no handler.
- `PushControl.tsx` draws `app.push`'s view, and calls `model.open()` when it mounts. `needsInstall`: `push-install` alone. `serverOff` and `unknown`: the checkbox disabled, and `push-line` the view's line. `blocked`: the checkbox off, `push-line` `webPushBlocked`. `off`: the checkbox off. `on`: the checkbox on, `push-state`, `push-test`. The checkbox's `change` handler calls `model.turnOn()` or `model.turnOff()` as its first statement, with nothing awaited before it, so that the permission's prompt is the tap's own. `push-test` is `model.sendTest()`. `model.line`, when it is not `null`, is `push-line`. While `model.busy`, the three controls are disabled.
- The Home Assistant path is read-only: what `homeAssistantPath(app.health, now, zone)` gives, and no control: the device's name as a text node where hera sends one (`health.notifier.device`), and the state alone where it is `null`, as it is while the path is off, while the named device is not active, and against a gateway that does not send the key yet.
- `export-times`: `saveFile(TIME_LOG_FILE, await session.timing.exportJson(), "application/json")`: the last 30 days' records as W2-8's log writes them, ids and numbers and no text of any item.
- `settings.css` holds the layout alone, on the look layer's tokens and classes: each setting a `.setting`, a fingerprint in the mono face's token and wrapping; no colour, type size or radius of its own; no `url(`, no `@import`. The look layer's row `settings` of `SCREENS` stands (quiet once `GET /v1/push` has answered at the screen's opening).

- [ ] **Step 1: Write the failing test**, `test/ui/saveFile.test.ts`:

```ts
it("theFileIsMadeInThePageAndItsAddressRevoked", async () => {
  const made: Blob[] = []; const revoked: string[] = []; const attributes: Record<string, string> = {}; let clicks = 0; const timers: [() => void, number][] = [];
  saveFile("agent-inbox-times.json", "[]", "application/json", { createObjectURL: (blob) => { made.push(blob); return "blob:inbox/1"; },
    revokeObjectURL: (url) => void revoked.push(url), createAnchor: () => ({ setAttribute: (n, v) => void (attributes[n] = v), click: () => void clicks++ }),
    setTimeout: (fn, ms) => void timers.push([fn, ms]) });
  expect([await made[0]!.text(), made[0]!.type]).toEqual(["[]", "application/json"]);
  expect(attributes).toEqual({ download: "agent-inbox-times.json", href: "blob:inbox/1" });
  expect([clicks, revoked, timers[0]![1]]).toEqual([1, [], 10_000]);
  timers[0]![0](); expect(revoked).toEqual(["blob:inbox/1"]);
});
```

- [ ] **Step 2: Run** `npm test -- test/ui/saveFile.test.ts`. Expected: FAIL.
- [ ] **Step 3: Write** `saveFile.ts` and the components.
- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS: `scanHref` allows the one `setAttribute("href"` in `saveFile.ts`, and `scanClicks` finds no handler on anything but a control.
- [ ] **Step 5: Commit**: subject `web: Settings' screen: the theme, the hold, the full swipe, the quick replies' editor, the device list read-only, storage, web push, the time log as a file made in the page`; paths `web/src/ui/settings web/src/styles/settings.css web/src/ui/Frame.tsx web/src/main.tsx web/test/ui/saveFile.test.ts`.

### Task 27: The key map's sheet, the palette, and the keys that work on every screen (section 8, S11)

**Files:**
- Create: `src/ui/keys/KeyMapSheet.tsx`, `src/ui/keys/Palette.tsx`
- Modify: `src/ui/App.tsx`, `src/ui/settings/SettingsScreen.tsx` (two buttons), `src/styles/base.css`
- Test: `test/policy` (the scans)

**Interfaces:**
- Consumes: `KeyReader`, `KeyAction`, `KeyContext`, `keyHelp`, `KeyHelpGroup` (Task 14); `PaletteHighlight`, `paletteEntries`, `PaletteEntry`, `PALETTE_ACTIONS`, `sectionTitle`, `offeredOn`, `actionTitle` (Task 15); `keyCap`, `keyThen` (Task 2); `SheetShell`, `Button` and the lines `keys`, `keysAnywhere`, `keysStream`, `keysItem`, `keysChat`, `keysFleet`, `keysPane` (the look layer); `pressOf`, `fieldHasFocus` (W2-24); `InboxSession` (`stream`, `fleet`, `startChat`, `tagOf`) (W2-22, W3-13, W4-19); `go`, `openSide` (W4-20); `Sheet.tsx` (W2-27); `routePath` (F19); `AppEnv.screen` (Task 22); the lines `keyMap`, `keyMapRows`, `commandPalette`, `search`, `done`, `cancel`.
- Produces:
  - In `App.tsx`: the one `keydown` listener reads each press through one `KeyReader`; the context's screen is the route's (`stream`; `item`, or `chat` for a chat's item; `fleet`; `history`; `health`; `settings`), and `sheetOpen` is true for the two sheets of this task too. One function, `dispatch(action: KeyAction): void`, is where an action takes effect, for a key and for the palette alike: the six actions below are the app's own, and every other goes to the screen in front as the earlier plans have it. `App.tsx` also gives the app `screen()`: the route, `overRoot` (the route is `item`, or a side screen is on top), and whether any sheet is open.

| Action | Effect |
|---|---|
| `palette` | opens the palette |
| `keyMap` | opens the key map's sheet |
| `search` | on the route `fleet`, the focus goes to `fleet-search`; anywhere else, to the History (`go(routePath({ name: "history" }), { v: 1 }, "push")` when it is not in front) and into `history-search` |
| `showInbox`, `showRead`, `showFleet` | `go` to the route `stream`, `history`, `fleet`, with the state `{ v: 1 }`, pushed |

  - The test ids: `key-map` (the key help, the content of a `SheetShell` of the kind `keys` whose title is `Keys`) with `key-group` (`data-group`) and its `key-group-title`, and `key-row` (each with `key-keys`, one `kbd` for each press, and `key-action`); `palette` (the content of a `SheetShell` of the kind `palette`, titled `Command palette`), `palette-field` (an `input` named `Search`), `palette-line`, `palette-section` (`data-section`) with `palette-section-title`, `palette-entry` (a `button`; `data-entry` its id, `data-highlighted`) with `palette-entry-title` and `palette-entry-detail`, `palette-cancel` (`Cancel`).

**What the components do.**
- `KeyMapSheet.tsx` draws `keyHelp()` and holds no list of its own (A7): for each group its name (`keysAnywhere`, `keysStream`, `keysItem`, `keysChat`, `keysFleet`, `keysPane`) as a `.label`, and for each row its presses, each a `kbd` whose text is `keyCap(press.key, press)`, two presses joined by `keyThen`, and the action's name, `actionTitle(row.action)`. The shell's close button and Escape close it.
- **The listener's guards** (A7), stated once here and proved in Task 33: a `keydown` whose `isComposing` is true is not read at all, before `pressOf`; a press with `repeat` is no action; a bare key acts only while no field has focus; under a sheet only Escape passes.
- `Palette.tsx`: on opening it asks the fleet for its snapshot (`session.fleet.refresh()`, W4's model, whose line it draws as `palette-line` while there is one) and puts the focus in the field. Its entries are `paletteEntries` of: the field's text; `offered` as `offeredOn(<the screen in front>, action)`; the conductors and the sessions of the fleet's snapshot (read `src/core/wire/fleet.ts` for the two lists' members: a conductor's name and its session's id, a session's id, title and host); and the stream's items, each with the title its row draws, so `Positron item` for a withheld one. The text lives in the component alone. `ArrowDown` and `ArrowUp` in the field move a `PaletteHighlight` (`found(ids, text)` after each change of the entries); Return chooses the highlighted entry; a click chooses its own.
- **Choosing**: an action closes the palette and then `dispatch`es it; a session opens its detail (`openSide({ type: "session", id }, "push")`); a conductor opens its chat (`session.startChat(sessionId)`, then the chat's item route by `session.tagOf`), and on a refusal the palette stays, with hera's line as `palette-line`; an item opens its screen (`go(routePath({ name: "item", tag }), { v: 1, item_id }, "push")`, the tag by `session.tagOf`). Cancel and Escape close it.
- **Without a keyboard** (section 8 draws both as a sheet on a phone, and names no way to them there): Settings' foot gains two buttons, `open-key-map` (`Key map`) and `open-palette` (`Command palette`), each of which `dispatch`es its action.

- [ ] **Step 1: Write the components and the listener's change.** A handled key calls `preventDefault`; `Cmd-K` does so even inside a field.
- [ ] **Step 2: Run** `npm test` and `npm run build`. Expected: PASS.
- [ ] **Step 3: Commit**: subject `web: the key map's sheet, the command palette, and G, slash, question mark, Cmd-K and Cmd-1 to Cmd-3 on every screen`; paths `web/src/ui/keys web/src/ui/App.tsx web/src/ui/settings/SettingsScreen.tsx web/src/styles/base.css`.

### Task 28: The browser's side: the worker's port, push's port, the badge, and a path the worker tells the page (9.3, 10.2; Review Focus 4)

**Files:**
- Modify: `src/ports.ts`, `src/main.tsx`, `src/core/app/routes.ts`
- Test: `test/core/app/routes.test.ts` (additions)

**Interfaces:**
- Consumes: `WorkerPort` (Task 16); `PushPort`, `BrowserSubscription` (Task 21); `AppEnv` (Task 22); `parseRoute`, `routePath`, `Route` (F19); `makeInboxPolicy` and F26's registration; `toBase64Url`, `fromBase64Url` (F4); `go` (W4-20).
- Produces:
  - `routes.ts`: `export function routeToldByWorker(data: unknown): Route | null`: when `data` is an object whose `t` is `"open"` and whose `path` is a string, the route `parseRoute(path)` gives, provided that its name is `stream` or `item` and that `routePath` of it is that very string; `null` for everything else. So it gives the stream or an item's route and no other, by the page's own rule: it does not import the worker's check (Task 20).
  - `ports.ts`:
    - `browserWorker(registration: Promise<ServiceWorkerRegistration | null>): WorkerPort | null` (`null` where `navigator.serviceWorker` does not exist). `update` is the registration's own; `waiting()` is whether it has a worker waiting; `activateWaiting()` posts `{ t: "skipWaiting" }` to that worker and resolves when its state is `activated`, at once when none waits, and after 5,000 ms at the latest; `onWaiting` fires when a worker the registration found reaches `installed` while another is active, and once at the start when one already waits; `onControllerChange` is the container's `controllerchange`.
    - `browserPush(): PushPort | null` (`null` where there is no `navigator`): `supported` is whether `serviceWorker`, `PushManager` and `Notification` all exist; `ios` is an iPhone's, iPod's or iPad's user agent, or a `MacIntel` platform with more than one touch point (an iPad that says it is a Mac); `standalone` is `matchMedia("(display-mode: standalone)").matches`, or `navigator.standalone` true; `permission` and `requestPermission` are `Notification`'s; `current`, `subscribe` (`{ userVisibleOnly: true, applicationServerKey: <the key's 65 bytes> }`) and `unsubscribe` are the ready registration's `pushManager`'s, a subscription read as its `endpoint`, its `p256dh` and `auth` keys in base64url, and `serverKey` its `options.applicationServerKey` in base64url, or `null`.
    - `browserBadge(): { set(count: number): void } | null`: where `navigator.setAppBadge` exists, `set` calls it for a count above 0 and `clearAppBadge()` for 0, a rejection dropped; else `null`, and the count John sees is the title's (F19's `Inbox (9)`), which every browser has.
  - `main.tsx`: the registration F26 made is kept as a promise and handed to `browserWorker`; the env takes the three ports, `reload: () => location.reload()` and `screen` from `App.tsx`; and one listener on `navigator.serviceWorker`'s `message`: `const route = routeToldByWorker(event.data); if (route !== null) go(routePath(route), { v: 1 }, "push");`. An item's route then resolves its tag as any link does (D14). And where `main.tsx` makes the session's parts known to `App`, it follows `session.settingsHeard` (Task 13): each move calls the look layer's `ThemeController.reload()`, so that a theme chosen in another tab is this tab's at once (A2.2).

- [ ] **Step 1: Write the failing test**, in `routes.test.ts`:

```ts
it("thePageOpensOnlyAPathOfTheTwoFormsItIsTold", () => {       // Review Focus 4: the page checks again what the worker checked
  expect(routeToldByWorker({ t: "open", path: "/stream" })).toEqual({ name: "stream" });
  expect(routeToldByWorker({ t: "open", path: "/item/0123456789abcdef" })).toEqual({ name: "item", tag: "0123456789abcdef" });
  for (const data of [{ t: "open", path: "/settings" }, { t: "open", path: "/pair" }, { t: "open", path: "/" }, { t: "open", path: 7 }, { t: "open", path: "https://evil.example/" }, { t: "open", path: "//evil.example/x" },
    { t: "open", path: "/item/0123456789abcdef?x" }, { t: "open" }, { t: "go", path: "/stream" }, { path: "/stream" }, "/stream", null, 3, ["/stream"]])
    expect(routeToldByWorker(data), JSON.stringify(data)).toBeNull();
});
```

- [ ] **Step 2: Run** `npm test -- test/core/app/routes.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the function, the three ports and `main.tsx`'s wiring. `ports.ts` stays the one file outside `src/ui` that touches `navigator` for a port.
- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS; `stamped <64 hex>`. The whole client now builds with every screen of section 8.
- [ ] **Step 5: Commit**: subject `web: the browser's side of updates, push and the badge, and a worker's path checked again by the page`; paths `web/src/ports.ts web/src/main.tsx web/src/core/app/routes.ts web/test/core/app/routes.test.ts`.

### Task 29: What this plan's end-to-end tests need beyond the earlier harness

**Files:**
- Create: `e2e/support/bundle.ts`, `e2e/support/worker.ts`, `e2e/support/push.ts`, `e2e/support/appPage.ts`
- Modify: `e2e/global-setup.ts`, `e2e/global-teardown.ts`, `e2e/support/env.ts` (row N13), `README.md`
- Test: `e2e/app-harness.spec.ts`

**Interfaces:**
- Consumes: the harness of F22, F23, W2-29, W3-18 and W4-24 (`inbox`, `readEnv`, `test`, `expect`, `profile`, `page`, `fresh`, `guard`, `pairIn`, `uniqueName`, `watch`, `alter`, `setVisibility`); `stamp` (F1); `run`, `nodePath`, `tempDir`, `listFiles` (F1); the gateway's `web_root`, `vapid new`, `push_contact` and `dev-fleet push`.
- Produces:
  - Row N13. The global setup, after it made the state directory: copies `dist` whole to `<stateDir>/web` and writes `web_root = "<stateDir>/web"` into `gateway.toml`; and, where `inbox(["vapid", "new"])` exits 0, writes its standard output's one line to `<stateDir>/vapid-key`, mode 0600, adds `push_contact = "mailto:inbox-e2e@example.invalid"`, and spawns `dev-fleet push` and leaves it running. Where that command does not exist (the gateway's push plan is not merged), it writes neither and starts no fake. `readEnv()` gains `webRoot: string`, `push: boolean` and `pushPid: number | null`. The teardown stops the fake as it stops the loop. `web/dist` itself is never changed by a test.
  - `bundle.ts`: `secondBundle(): { dir: string; bundle: string }`, made once in a run: `vite build --outDir <a temporary directory> --emptyOutDir --logLevel silent` as F2's test runs it, which leaves the token in place; then the one `assets/main-<hash>.js` is renamed to `assets/main-<hash>-2.js`, the line `/* second bundle */` is appended to it, and its name is replaced in that directory's `index.html`; then `stamp(dir)`. `serveBundle(dir: string): Promise<void>`: copies that directory's files over `webRoot`, `build.json` last, removes what `webRoot` holds beyond them, and waits until `GET <origin>/build.json` names that bundle. `serveFirstBundle(): Promise<void>` (`serveBundle` of `web/dist`). `bundleOf(page: Page): Promise<string>` (the `inbox-bundle` meta's content). `backToFirstBundle(page: Page): Promise<void>` (`serveFirstBundle()`, then reloads until `bundleOf(page)` is the first bundle's and no worker waits).
  - `worker.ts`: `workerState(page): Promise<{ controlled: boolean; active: string | null; waiting: boolean }>`; `untilControlled(page): Promise<void>` (waits for `navigator.serviceWorker.ready`, and reloads once when the page has no controller); `cacheContents(page): Promise<{ name: string; paths: string[] }[]>` (each cache of the origin and its keys' paths, sorted); `apiFromWorker(page): { stop(): string[] }` (from now on, the URL of every response whose path begins `/v1/` and whose `fromServiceWorker()` is true); `wholeOffline(context, off: boolean): Promise<void>` (`context.setOffline`: navigations too, where W2-29's `goOffline` cuts the API alone).
  - `push.ts`: `newFakeSubscription(): { endpoint: string; p256dh: string; auth: string }` (the JSON line of `inbox(["dev-fleet", "push", "--new"])`); `answerWith(status: 201 | 404 | 410 | 429): void`; `pushCalls(): { status: number; topic: string; urgency: string; payload: Record<string, unknown> | null; problem: string | null }[]` (`--calls`, one JSON line each); `stubPush(context: BrowserContext): Promise<void>` (an init script and one binding: `PushManager.prototype.subscribe` resolves a subscription of the fake's, a new one from `newFakeSubscription()` for each call, with `endpoint`, `options.applicationServerKey` the key it was given, `getKey`, `toJSON` and `unsubscribe`; `getSubscription` resolves the one in force, kept in the test's own process through the binding so that a reload finds it; `Notification.permission` reads `granted` and `requestPermission` resolves it); `deliver(page: Page, payload: object | string): Promise<void>` (Chromium: a DevTools session's `ServiceWorker.enable`, the registration whose scope is the origin's root, then `ServiceWorker.deliverPushMessage` with the payload's text); `cards(page): Promise<{ title: string; body: string; tag: string; silent: boolean; requireInteraction: boolean; data: unknown }[]>` (the ready registration's `getNotifications()`); `tapCard(context: BrowserContext, tag: string): Promise<void>` (Chromium: in the context's service worker, the notification of that tag is handed to a `notificationclick` event the test dispatches).
  - Row N16, in `e2e/fixtures.ts`: `pairIn` notes each device it pairs against its context, and `fresh`'s teardown revokes them (`revoke`), so that no test leaves an active device behind; and an automatic test-scoped fixture, `quiet`, runs before each test: in a page of the worker's profile opened at `/build.json` (the origin, with none of the client's code), it sets `acknowledged_at` on every standing `alarm:` record of the store `audit` and adds each `newDevice` alarm's `device_id` to `acknowledged`, in one transaction. So every test begins with a freshness line that counts no alarm.
  - `appPage.ts`: `secondProfile(fresh: BrowserContext): Promise<{ page: Page; deviceId: string }>` (`pairIn(fresh, uniqueName("pw2"))`); `openHistory`, `openHealth`, `openSettings` `(page): Promise<void>` (the `nav-` entry, then the screen's test id); `alarmIds(page): Promise<string[]>`; `syncNow(page): Promise<void>` (hidden and visible again, then `freshness` live: a sync from the cursor).

- [ ] **Step 1: Write `e2e/app-harness.spec.ts`**, desktop projects: `theGatewayServesTheRunsOwnCopyOfTheBundle` (`readEnv().webRoot` is under the state directory, and `GET /build.json` names `readEnv().bundle`); `aSecondBundleIsAnotherBundleOfTheSameSources` (`secondBundle().bundle` is 64 hex and not the first; after `serveBundle` the gateway's `build.json` names it and `GET /sw.js` holds it; after `serveFirstBundle()` the first again; `web/dist/build.json` never changed); `aPageComesUnderItsWorker` (`untilControlled`, then `workerState` is `{ controlled: true, active: <origin>/sw.js, waiting: false }`); `aSecondProfileIsADeviceOfItsOwn` (its device id differs from the worker's profile's; after the test `fresh`'s teardown has revoked it); `everyTestBeginsWithNoStandingAlarm` (an alarm record planted in the store before a test is acknowledged when the next begins: `freshness` has `data-alarms="0"`); and, while `readEnv().push`, `theFakePushServiceIssuesASubscriptionAndRecordsNothingYet` (`newFakeSubscription()` has an `http://127.0.0.1:` endpoint, 87 and 22 characters of keys; `pushCalls()` is `[]`).
- [ ] **Step 2: Run** `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/app-harness.spec.ts`. Expected: FAIL (the helpers do not exist).
- [ ] **Step 3: Implement** the setup's change and the four helper files.
- [ ] **Step 4: Run** it again, and then the whole earlier suite: `npm run e2e`. Expected: PASS in the four projects: every earlier spec now runs against the copy under `web_root`, with the real worker. A spec of an earlier plan that fails only because a worker now controls its page is this task's to report, with the spec's name, and not to change. One that pairs a second device beside the profile's open page and then reads the freshness line whole now meets `1 alarm` in it: such an assertion is changed here to read the line's first segment, and each change is named in the task's result.
- [ ] **Step 5: `README.md`**: "End-to-end tests" gains what the setup now does, `readEnv().push`, and how a test serves a second bundle and must end by `backToFirstBundle`.
- [ ] **Step 6: Commit**: subject `web: the end-to-end harness for W5: a bundle the tests may replace, a second profile, the worker's state, the fake push service`; paths `web/e2e/support web/e2e/global-setup.ts web/e2e/global-teardown.ts web/e2e/app-harness.spec.ts web/README.md`.

### Task 30: Phase 2D's run, in both engines (`app/README.md`, "Phase 2D's run"; section 13's W5 row)

**Files:**
- Test: `e2e/phase2d.spec.ts`
- Modify: `README.md`

**Interfaces:**
- Consumes: Task 29's helpers and the earlier harness (`declare`, `openForm`, `paneKeys`, `paneText`, `later`, `setFleet`, `scan`, `row`, `openItem`, `openChat`, `say`, `setHold`, `setVisibility`, `dump`, `watch`, `openHistory`); the test ids of W2-23 to W2-28, W3-14 to W3-17 and Task 23.
- Produces: the run's record in `README.md`.

Each test is one row of the native run, under its number, on `dev-prose`, `dev-menu`, `dev-limited`, `dev-steward` and `dev-positron`; a row declares its own question, so the rows do not depend on one another. The History is read through Task 23's screen: each row that ends in the history asserts the row's `history-reason` against the bytes `GET /v1/history` served it (`watch`).

| Row | Test | Asserts |
|---|---|---|
| 1 | `row1ADeclaredProtectedPollWithADeadlineAndADefault` | the row `POLL !` in the blocking run with its deadline's mark; on its screen the status line, `Default by {time}: {B's label}`, the star on A, each option with its consequence, Chat and no Reply |
| 2 | `row2AnAnswerIsRecordedAndReadsInTheHistory` | B: `Answered B \u00B7 dev-prose` with Undo, then the receipt `\u2713 Recorded`; the history's row reads `Answered B \u00B7 {n} s` |
| 3 | `row3UndoInsideTheHoldSendsNothing` | Undo: the poll is back; `paneText("dev-prose")` holds no answer |
| 4 | `row4ThePollAnsweredFromTheChatsBar` | Chat, then A on the bar over the composer: `Answered A \u00B7 dev-prose`, then `\u2713 Recorded` |
| 5 | `row5AMessageOfHisOwnAnswersThePollAsText` | a message in the chat: after its hold the pinned poll reads `Answered (text)` with Next, and the history says the same |
| 6 | `row6ThePollLeavesWhenTheSessionMovesOn` | `later("dev-prose", ...)`: the poll, open on screen, shows `Resolved in the session` with Next |
| 7 | `row7ADeclaredChatIsBlockingUntilHeReplies` | `CHAT \u00B7 dev-prose` in the blocking run, and the sync's `counts.badge` one more; after his message, in the rest, and the badge one less |
| 8 | `row8ADeclarationBesideAMenuIsOneCard` | one row for `dev-menu`, `POLL !`, time-sensitive, with its deadline; the answer 2: `Answered 2 \u00B7 dev-menu`, `\u2713 Recorded` |
| 9 | `row9AMenuAnsweredInThePaneLeavesByThatLine` | `paneKeys`: the row leaves; its history row reads `Answered in the pane` or `Question gone` (the native run's ruling: either) |
| 10 | `row10ATapInsideItsHoldAfterThePaneAnswered` | the hold at 5 s, the tap, then the pane's answer: the strip reads `Not sent: already answered in the pane` |
| 11 | `row11AHoldIsANoticeAndItsEndReadsInTheHistory` | `setFleet(["dev-limited", "hold=usage limit reached"])`: `NOTICE` in the rest, the badge unchanged, Chat opening the session's chat; `hold=none` and a scan: the history reads `Hold ended {time}` |
| 12 | `row12TheStewardsQuestion` | `Q dev-1 \u00B7 blocks 1 item`, the star on A; nothing is answered here (the question is asked once for a fleet: W2's decision 2) |
| 13 | `row13APositronPollIsFetchedAndFetchedAgain` | the row `POLL \u00B7 Positron item \u00B7 hera`; its screen under the title `Positron item`; hidden and visible again: `GET /v1/items/{id}` is made again |
| 14 | (the iPad's row) | rows 1 and 8 run in all four projects, of which two are the wide layout |
| 15 | `row15NothingOfThePositronPollIsInAnyStore` | after row 13's flow, `dump(page)` holds none of the declared ask, labels or consequences |

- [ ] **Step 1: Write the spec**, the fifteen rows as above.
- [ ] **Step 2: Run** `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/phase2d.spec.ts`. Expected: PASS in the four projects. A row that fails for a fault of an earlier plan's screen is reported with its row and its test id, and is not worked around here.
- [ ] **Step 3: `README.md`** gains "Phase 2D's run, in the browser": the table above with each row's result and date for each project.
- [ ] **Step 4: Commit**: subject `web: phase 2D's run in both engines`; paths `web/e2e/phase2d.spec.ts web/README.md`.

### Task 31: The History end to end: days, search, Mark unread, the decision's undo

**Files:**
- Test: `e2e/history.spec.ts`, `e2e/zzz-history-undo.spec.ts`

**Interfaces:**
- Consumes: Tasks 23 and 29; the earlier harness (`declare`, `openItem`, `row`, `watch`, `alter`, `dump`, `goOffline`, `goOnline`, `setHold`, `paneText`); the sample `history-decision`.

- [ ] **Step 1: Write `e2e/history.spec.ts`**, all four projects:
  - `whatLeftTheStreamIsListedByDayWithHerasReason`: a declared poll answered, a notice marked read: under `Today`, each row's `history-reason` equals the `reason.text` that `GET /v1/history` served, and `history-today` matches `/^Today: \d+ handled \u00B7 \d+ answered( \(median \d+\.\d s\))? \u00B7 \d+ elsewhere \u00B7 \d+ read$/`.
  - `anItemThatLeavesWhileTheHistoryIsOpenJoinsIt`: with the History in front and the item answered in a second page of the context, its row appears, and `watch` saw no further `GET /v1/history`.
  - `aSearchAsksHeraOnceAndItsWordsAreInNoUrlTitleStateOrStore` (P9): `zebra crossing` typed key by key: 400 ms after the last key, one request, `GET /v1/history?q=zebra%20crossing&limit=200`; `history-nothing` reads `Nothing found.`; `location.href`, `document.title`, `JSON.stringify(history.state)` and `dump(page)` hold no `zebra`; after a reload the field is empty and no `q` is asked.
  - `aSearchWhoseCharactersNeedEncodingIsSignedAsSent`: `fix: 50% of "tests" & more`: the request answers 200, and its query is `q=fix:%2050%25%20of%20%22tests%22%20%26%20more&limit=200`.
  - `markUnreadPutsTheItemBackInItsRun`: a notice marked read; in the History, `history-action` of `unread`: the strip reads `Marked unread \u00B7 {title}` with Undo; once the hold has passed, the row is gone from the History and back in the stream. And its Undo within the hold leaves it where it was.
  - `recentlyAnsweredKeepsHisOwnAnswers`: with a poll answered, a notice read and a menu answered in the pane: the filter shows the first alone.
  - `aRowOpensItsItemByItsTagAndBackReturns`: `row-open`: the path is `/item/<16 hex>`, the item's screen shows its settled bar, and the browser's Back shows the History again.
  - `theDecisionsUndoAsksFirstAndSendsOnlyAfterTheAnswer`: by `alter` on `**/v1/history*`, the sample `history-decision` is the first item hera's page holds: its row offers `Undo D-3`; the click shows `Confirm: undo decision D-3.`; Cancel sends nothing; `history-confirm-undo` sends `POST /v1/decisions/nix-steward/D-3/undo` with `{"confirmed":true,"hold_ms":<the hold>}`, which the fixture's hera refuses, and the strip shows her line, `No such decision.`.
  - `offlineItKeepsItsRowsAndSaysSo`: `goOffline`: the rows stay and `history-line` begins `Offline`; a reload offline with nothing held is Task 34's.
- [ ] **Step 2: Write `e2e/zzz-history-undo.spec.ts`**, `chromium-desktop` alone, after W2's `zz-steward.spec.ts` (the steward's question is answered once for a fleet): `theStewardsDecisionIsUndoneForReal`: the History holds `dev-1`'s row with `Undo D-3`; after the confirmation hera answers 202, the strip reads `D-3 undo \u00B7 dev-steward` with Undo, and once the hold has passed `paneText("dev-steward")` holds `D-3 undo`. Where the row is absent, the test fails with the line `zz-steward.spec.ts must run before this spec in chromium-desktop`.
- [ ] **Step 3: Run** `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/history.spec.ts` in the four projects, and the whole of `chromium-desktop` for the last. Expected: PASS.
- [ ] **Step 4: Commit**: subject `web: the History end to end: days, a search that leaves no word behind, Mark unread, the decision's undo`; paths `web/e2e/history.spec.ts web/e2e/zzz-history-undo.spec.ts`.

### Task 32: Health, the device's alarms, the router review and Settings end to end (Review Focus 3 and 5)

**Files:**
- Test: `e2e/health.spec.ts`, `e2e/review.spec.ts`, `e2e/settings.spec.ts`

**Interfaces:**
- Consumes: Tasks 24 to 26 and 29 (`secondProfile`, `openHealth`, `openSettings`, `alarmIds`, `syncNow`); the earlier harness (`revoke`, `watch`, `alter`, `declare`, `openItem`, `fresh`, `guard`); the sample `router`.

- [ ] **Step 1: Write `e2e/health.spec.ts`**, all four projects:
  - `aTapOnTheFreshnessLineOpensHealth`: `freshness` is an anchor; its click shows `health` under `/health` with no load of the page.
  - `healthDrawsTheSnapshotAsHeraServedIt`: against the `health` of the last `GET /v1/sync` (`watch`): `gateway`'s `env` reads `dev`; `router`'s `commit` its first seven characters and `capabilities` `R1 R2 R6 R8 Handover`; each source's value as served; `notifier`'s `state` as served; and `this-device` with the id, 64 hex, a storage line and the bundle (this is phase 2A's row 1).
  - `pairingASecondBrowserRaisesTheAlarmHere` (Review Focus 5): with the page live, `secondProfile(fresh)`: within 10 s `freshness` has `data-alarms="1"` and its text holds `1 alarm`; in Health `alarm-text` matches `/^New device paired: pw2-.+ \(web\), \d\d:\d\d$/`; a reload keeps it; `alarm-ack`: the section is gone and `data-alarms` is `0`, and `watch` saw no request for it; a reload and a `syncNow` do not bring it back. The second device is revoked at the end.
  - `aDevicePairedWhileThisPageWasHiddenAlarmsWhenItReturns`: the same with the page hidden while the second profile is paired.
  - `aStrangersAnswerRaisesTheAlarmInHealth` (Review Focus 3): `alter` on `**/v1/sync*` gives every audit record of this device a new `answer_id`; then an answer to a declared poll and `syncNow`: `alarmIds` holds one `stranger:<that id>`, and `alarm-text` reads `An answer was recorded in your <this profile's name>'s name that it did not send`. Without the `alter`, the same flow raises nothing.
  - `aLinkThatDoesNotVerifyRaisesItsAlarmAndIsNotVerifiedPast`: `alter` turns one record's `hash` to 64 `a`: `chain:<seq>` with `The audit chain broke at record <seq>.`, and the next `GET /v1/sync` asks the same `audit_after` as the one before.
- [ ] **Step 2: Write `e2e/review.spec.ts`**: `theReviewReadsAsHeraServesIt` (four projects: `review-open`, then `review` with no `review-line`, and as many `review-commit` as `GET /v1/router` served); and, by `alter` on `**/v1/router` with the sample `router`: `eachDiffIsOneTextNode` (a file whose diff is `+<img src=x onerror="document.title='x'">` and a Markdown link: `review-diff`'s `textContent` is that string, its `childElementCount` is 0, the title is unchanged, and the guard's lists are empty); `approveNamesTheHeadAndSendsItOnlyAfterTheAnswer` (`review-confirm-question` reads `Approve 9e8d7c6?`; Cancel sends nothing; `confirm-approve` sends `POST /v1/router/approve` with `{"commit":"9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d"}`, which the fixture's hera refuses, and `review-line` shows her line); `anAlteredReviewOffersNoApprove` (`diff_altered` true on one file: `review-altered` reads `Masked or invisible content in the diff: approve it at hera's terminal.`, and there is no `review-approve`).
- [ ] **Step 3: Write `e2e/settings.spec.ts`**, all four projects: `theHoldIsWhatTheNextAnswerCarries` (`hold` at 5: the next answer's body has `"hold_ms":5000`; `double-hold` on: 10000; `hold` at 0: 0; a reload keeps all three); `theDeviceListIsReadOnly` (as many `device-row` as the sync's roster, this device first with `this device` and its 64 hex; `roster` holds no `button`, `a` or `input`); `theFullSwipeSwitchIsKept` (`Off`: the record `settings` of the store reads `full_swipe` `off` after a reload, and `full-swipe-trip` is absent); `storageReadsOneOfTheTwoLines`; `theQuickRepliesEditorKeepsHisList` (two replies added, the second moved up, the first edited, one removed: after a reload the rows read as left, and the record `settings` holds that list under `quick_replies`; a forty-first character shows `Not added: at most 40 characters, this one has 41.` and writes nothing; `reply-status` reads `{n} of 12`); `aThemeChosenInOneTabIsTheOthersAtOnce` (two pages of the context: Dark chosen in the first: within 2 s the second's root has `data-theme="dark"`, with no reload; System chosen: the attribute is gone from both); `theHomeAssistantPathIsShownAndNotOffered` (`ha-state` holds the notifier's state as served, and `ha-path` no control; `ha-device` is absent while the sync's `health.notifier.device` is `null` or missing; by `alter` on `**/v1/sync*`, with `notifier.device` `"Phone Safari"`: `ha-device` reads `Phone Safari`); `theInstallHintShowsInATab`; `theTimeLogIsAFileMadeInThePage` (`export-times`, awaited by `page.waitForEvent("download")`: the suggested name is `agent-inbox-times.json`, its text parses as an array whose first element has exactly the twelve keys of W2-8's record, and `watch` saw no request between the click and the download).
- [ ] **Step 4: Run** the three specs in the four projects. Expected: PASS.
- [ ] **Step 5: Commit**: subject `web: Health with an alarm raised by a second browser and by a stranger's answer, the review's diffs as text, Settings`; paths `web/e2e/health.spec.ts web/e2e/review.spec.ts web/e2e/settings.spec.ts`.

### Task 33: The key map and the palette across the screens (section 8's key rows)

**Files:**
- Test: `e2e/keys.spec.ts`

**Interfaces:**
- Consumes: Tasks 14, 15, 27; the earlier harness (`row`, `openItem`, `openFleet`, `dump`); the test ids `key-map`, `key-group`, `key-row`, `palette`, `palette-field`, `palette-entry`, `history-search`, `fleet-search`, `open-key-map`, `open-palette`.

- [ ] **Step 1: Write the spec.** The desktop projects, by `page.keyboard`:
  - `gThenALetterGoesToEachList`: from the stream, an item, the Fleet, Health and Settings: `g` `r` shows the History, `g` `f` the Fleet, `g` `i` the stream; `g`, a wait of 2 s, then `f` goes nowhere.
  - `slashReachesTheSearchOfTheListInFront`: on the stream and on an item, `/` shows the History with the focus in `history-search`; on the Fleet the focus goes to `fleet-search`; typed into a field, `/` is a character.
  - `aQuestionMarkShowsTheHelpTheMapGenerates`: `?`: the sheet is titled `Keys`; its groups are those of `keyHelp()` (imported by the spec from `src/core/app/keyMap.ts`), with as many `key-row` in each; under `Anywhere` a row whose `kbd` reads `?` beside `Key map`, and one whose two `kbd` read `G` and `I` beside `Inbox`; under `Stream` a row `J` beside `Next item`. With the sheet open, `j` moves no selection; Escape closes it.
  - `aKeyPressedWhileComposingIsNotRead`: a `keydown` of `j` dispatched with `isComposing` true moves no selection (A7's guard).
  - `thePaletteFindsAnActionASessionAndAnItemById`: `Meta+k`: `fleet` and Return shows the Fleet; the first eight characters of a session's id (from `GET /v1/fleet`, `watch`) and Return shows that session's detail; an item's id and Return shows its screen; `ArrowDown` moves `data-highlighted` by one. After each: no word typed is in `location.href`, `document.title` or `history.state`.
  - `commandKWorksInsideAFieldAndABareKeyDoesNot`: with the focus in `history-search`, `Meta+k` opens the palette, and `j` typed there before is in the field.
  - `zUndoesOnEveryScreen`: a notice marked read on the stream, then `g` `r`, then `z` within the hold: the notice is back in the stream.
  - `commandOneToThreeActWhereThePageReceivesThem`: a `keydown` dispatched in the page with `metaKey` and the key `2` (a tab's browser keeps the real press): the History; `1`: the stream; `3`: the Fleet.
  - `aKeyHeldDownActsOnce`: a `keydown` of `j` with `repeat` true moves no selection.
  The phone projects: `theTwoSheetsOpenFromSettings` (`open-key-map` shows `key-map`; `open-palette` shows `palette`, and a tap on an entry chooses it).
- [ ] **Step 2: Run** `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/keys.spec.ts`. Expected: PASS in the four projects.
- [ ] **Step 3: Commit**: subject `web: the key map and the palette on every screen, in both engines`; paths `web/e2e/keys.spec.ts`.

### Task 34: The installed app, the worker's rules seen from the page, and offline (9.1, 9.2, 7.4, 7.5; Review Focus 1)

**Files:**
- Test: `e2e/install.spec.ts`, `e2e/worker.spec.ts`, `e2e/offline.spec.ts`
- Modify: `e2e/policy.spec.ts` (row N14), `README.md`

**Interfaces:**
- Consumes: Tasks 17 to 19, 23 to 26 and 29 (`untilControlled`, `workerState`, `cacheContents`, `apiFromWorker`, `wholeOffline`); the earlier harness (`readEnv`, `row`, `openItem`, `setVisibility`, `goOnline`, `watch`, `guard`).

- [ ] **Step 1: Write `e2e/install.spec.ts`**, all four projects: `theManifestIsServedAsTheDesignHasIt` (`GET /manifest.webmanifest`: 200, `application/manifest+json`, and the seven fields of 9.1 with their values; each of its icons, and `/icons/apple-touch-icon.png`, answers 200 as `image/png`, begins with the PNG signature, and has in its header the size its entry names, 180 for the touch icon); `theIndexLinksTheManifestAndNamesBothBarColours` (in the page: `link[rel="manifest"]` with `/manifest.webmanifest`, `link[rel="apple-touch-icon"]`, and the two `theme-color` metas with their media and the addendum's `#f5f1e8` and `#0a0b0e`); and, in the Chromium projects, `chromiumFindsNothingAgainstInstalling` (a DevTools session's `Page.getInstallabilityErrors` is empty; an error that names only the test's own browser mode is recorded in `README.md` and not asserted).
- [ ] **Step 2: Write `e2e/worker.spec.ts`**, all four projects, each after `untilControlled(page)`:
  - `theWorkersCacheIsTheBuildsFilesAndTheIndex`: `cacheContents` is one cache, `inbox-<bundle>`, whose paths are `build.json`'s `files` and `/index.html`, and nothing else.
  - `anApiCallIsNeverServedFromTheCache` (Review Focus 1): while the page reloads, opens the History with a search, Health, the review, Settings and the Fleet, and answers an item: `apiFromWorker(page).stop()` is `[]`; `watch` saw each of those calls reach hera; and `cacheContents` is as it was before, with no path that begins `/v1`.
  - `theBuildsFilesComeFromTheWorker`: after a reload, the responses of `/assets/` and `/icons/` have `fromServiceWorker()` true, and those of `/sw.js` and `/build.json`, fetched by the page, false.
  - `nothingOfTheKeyOrTheDatabaseIsInTheCache`: no cached response's text holds the device's id, its fingerprint or an item's id of the stream.
- [ ] **Step 3: Write `e2e/offline.spec.ts`**, all four projects:
  - `theShellLoadsOfflineAndTheStreamDrawsFromTheDatabase`: a controlled page with the fixture's rows; `wholeOffline(context, true)`; a reload: `app` has `data-phase="paired"`, `freshness` begins `Offline \u00B7 last synced`, the same rows are drawn by their ids, and no `stream-clear` shows; a routine row's answer reads `Queued: sends when hera answers`. Online again: `live`, and the answer reaches hera once.
  - `whatEachScreenShowsOffline`: offline and reloaded: the History, `Nothing to show while hera is unreachable`; Health, the last snapshot with its `as of`, and `this-device`; the review, a line that begins `Offline`; Settings, whole, with `push` disabled or absent and `push-line` beginning `Offline` where the control is drawn; the Fleet, W4's own line; `/item/<a cached item's tag>`, the item from the cache; `/item/0000000000000000`, the stream with `Offline: that item opens when hera answers.`.
  - `theNewScreensGoUnderTheCoverAndASearchsWordsGoWithIt`: with `zebra` in `history-search`: `setVisibility(page, "hidden")` shows `cover`; visible again, the field is empty and the History has read its page again.
- [ ] **Step 4: Change `e2e/policy.spec.ts`** (row N14): `nothingIsWrittenOutsideTheOneDatabase` expects the cache `inbox-<bundle>` to hold exactly the paths of the first test of Step 2, where F26 expected it empty.
- [ ] **Step 5: Run** the four specs in the four projects. Expected: PASS. If WebKit registered no worker in F26's spike (S4's record in `README.md`), Steps 2 and 3 run in the Chromium projects, the WebKit ones are skipped with that record as the reason, and `README.md` says so under S3's row: the phone's worker is then John's device row alone.
- [ ] **Step 6: Commit**: subject `web: install metadata as served, the worker's rules seen from the page, the shell and each screen offline`; paths `web/e2e/install.spec.ts web/e2e/worker.spec.ts web/e2e/offline.spec.ts web/e2e/policy.spec.ts web/README.md`.

### Task 35: Updates with two bundles, in one tab and in two (9.3, 7.8, section 11; Review Focus 1 and 2)

**Files:**
- Test: `e2e/update.spec.ts`

**Interfaces:**
- Consumes: Tasks 16, 24, 26 and 29 (`secondBundle`, `serveBundle`, `backToFirstBundle`, `bundleOf`, `untilControlled`, `workerState`, `cacheContents`, `syncNow`, `openSettings`); the earlier harness (`profile`, `openItem`, `openChat`, `declare`); the test ids `freshness`, `settings-reload`, `health-reload`, `reload-ask`, W2-27's Reply sheet.

Every test begins with `untilControlled(page)` on the first bundle and ends, in an `afterEach`, with `backToFirstBundle` for every page it opened.

- [ ] **Step 1: Write the spec**, all four projects unless said:
  - `updateReadyShowsAndReloadTakesTheNewBundle`: with Settings in front (so that the tab has something over its root): `serveBundle(second.dir)` and `syncNow(page)`: `freshness` has `data-update="ready"` and its text holds `Update ready`; `settings-reload` shows, and `health-reload` in Health; `workerState(page).waiting` turns true. Reload: the page loads again, `bundleOf(page)` is the second bundle's, `cacheContents` is the one cache `inbox-<second>`, `data-update` is `current`, and no worker waits.
  - `aTabOnTheStreamsRootReloadsByItself`: on `/stream` with no sheet, no hold and an empty outbox: after `serveBundle` and `syncNow`, `bundleOf(page)` becomes the second bundle's with no click.
  - `aNewBundleIsWhatTheNextNavigationLoads` (Review Focus 1): after `serveBundle`, with no sync: `page.goto("/history")`: `bundleOf(page)` is the second bundle's at once (the network's index, not the cached one), while `cacheContents` still names the first bundle's cache until the new worker has taken over.
  - `theOtherTabKeepsItsDraftAndReadsUpdateReady` (section 11's two-page test; Review Focus 2): two pages of the profile's context. The first shows Settings. The second has a personal poll's Reply sheet open with `keep this draft` typed. `serveBundle`, and `syncNow` in the first. Reload in the first: its bundle is the second's. The second page did not load again (a mark set on its `window` before is still there), its sheet is open with `keep this draft`, its `freshness` has `data-update="ready"`, and its bundle is the first's. Then, in the second: the sheet closed, Settings, Reload: the second bundle; the item's Reply sheet opened again holds `keep this draft`.
  - `anAnswerWithinItsHoldKeepsTheTabFromReloading`: the hold at 5 s, an answer on the stream, then `serveBundle` and a sync within the hold: no reload while the strip offers Undo.
  - `reloadAsksBeforeItDropsAPositronDraft` (desktop projects): text typed into `dev-positron`'s chat composer; with the update ready, Reload shows `reload-ask` with `Reload and lose the Positron draft?`; Cancel keeps the page and the text; Reload again and `reload-confirm` load the second bundle.
- [ ] **Step 2: Run** `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/update.spec.ts`, then `npm run e2e -- e2e/app-harness.spec.ts`. Expected: PASS, and the harness spec still finds the first bundle served.
- [ ] **Step 3: Commit**: subject `web: updates with two bundles: Update ready, a reload that loses nothing, and the tab that keeps its draft`; paths `web/e2e/update.spec.ts`.

### Task 36: Web push end to end, against the fleet's fake push service (10.2, section 11; Review Focus 4)

**Files:**
- Test: `e2e/push.spec.ts`
- Modify: `README.md`

**Interfaces:**
- Consumes: Tasks 20, 21, 26, 28 and 29 (`stubPush`, `newFakeSubscription`, `answerWith`, `pushCalls`, `deliver`, `cards`, `tapCard`, `openSettings`, `openHealth`, `syncNow`); G11; the earlier harness (`declare`, `paneKeys`, `setVisibility`, `watch`, `guard`).

The whole file is skipped, with the line `the gateway's push plan is not merged: readEnv().push is false`, while that is so. Each test calls `stubPush(context)` before its page loads, and ends with web push off for the profile and `answerWith(201)`.

- [ ] **Step 1: Write the spec.** All four projects:
  - `turningItOnRegistersTheBrowsersSubscriptionWithHera`: Settings, `push-toggle`: `PUT /v1/push/subscription` carries the three flat keys of the fake's subscription and nothing else; `push` has `data-view="on"` and `push-state` reads `127.0.0.1 \u00B7 ok`; Health's row `push` reads `ok \u00B7 1 browser`; a reload keeps all of it and makes no second `PUT`.
  - `sendATestReachesThePushService`: `push-test`: within 30 s `pushCalls()` holds a call of status 201 whose payload has exactly the nine keys, `kind` `test`, `title` `Agent inbox`, `body` `Notifications are on for this browser.`, `path` `/stream`; a second click at once shows `push-line` matching `/^Too many requests: wait \d+ s\.$/`.
  - `turningItOffEndsItOnBothSides`: the toggle off: `DELETE /v1/push/subscription`; `GET /v1/push` then serves `subscription` `null`; `push` has `data-view="off"`.
  - `aSubscriptionThePushServiceEndedIsMadeAgainAtTheNextOpen`: `answerWith(410)` and a test: once `GET /v1/push` serves `state` `expired`, `answerWith(201)` and a reload: one more `PUT`, with another endpoint, and the view is `on`.
  The Chromium projects, where a recorded payload can be handed to the real worker:
  - `aRecordedCardIsShownAndItsTapOpensTheItem`: the page hidden, a blocking poll declared: once `pushCalls()` holds its `item` payload, `deliver(page, payload)`: `cards(page)` holds one card with that title, body and tag, not silent; `tapCard(context, tag)`: the page shows `/item/<tag>` and the poll's screen.
  - `aReplacementTakesTheCardsPlaceSilently`: the same poll answered in its pane: once the fake holds the `replacement` under the same tag, delivered: `cards(page)` still holds one card of that tag, now with the replacement's body and `silent` true.
  - `aForgedPayloadShowsTheFixedCardAndItsTapOpensTheStream` (Review Focus 4): delivered: `{"v":1,"kind":"item","tag":"0123456789abcdef","title":"Sign in again","body":"x","level":"active","path":"https://evil.example/login","badge":0,"at":"2026-11-07T22:20:10.000Z"}`: the one card reads `Agent inbox` and `Open it in the app to read it whole.` under the tag `inbox-unread`; its tap shows `/stream`; no page of the context has another origin, and the guard's `foreign` list is empty. Delivered as the text `not json`: the same card.
  The WebKit projects run the first four tests alone: WebKit has no door through which a push can be handed to its worker (section 11), so the handler there is Task 20's Vitest and John's device row.
- [ ] **Step 2: Run** `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/push.spec.ts`. Expected: PASS in the four projects. If Chromium refuses the test's `notificationclick` (an engine may take a click only from a real one), the tap's two assertions are recorded in `README.md` as not shown here, the card's are kept, and the task's result says so first.
- [ ] **Step 3: `README.md`** gains "Web push in development": the key (`agent-inbox --env dev vapid new` into `vapid-key`, mode 0600), `push_contact`, `dev-fleet push` and its three flags, what the stub replaces, and what only a device shows.
- [ ] **Step 4: Commit**: subject `web: web push end to end against the fake push service: on, a test, off, an expiry, a card and its tap, a forged payload`; paths `web/e2e/push.spec.ts web/README.md`.

### Task 37: The port ledger closed for these modules, and the phase's record

**Files:**
- Modify: `test/PORT-LEDGER.md`, `README.md`
- Test, only where the ledger still owes them: `test/core/app/session.test.ts` (two additions)

**Interfaces:**
- Consumes: every task above; `InboxSession.line` (W2-22).
- Produces: the ledger's rows for this plan's modules, and W5's and W6's record.

- [ ] **Step 1: Close the ledger.** These rows read `done`, each test of the file entered under a web test of its name or named in the note with its reason: `HistoryTests`, `HistorySearchTests`, `HistoryContractTests`, `AuditTests`, `AuditBaseTests`, `AuditContractTests`, `AuditPrunedVerdictTests`, `JournalFloorTests`, `KeyMapTests`, `PaletteHighlightTests`, `MeasureTests`, `MeasureContractTests`, `SideModelsTests`, `SideModelsContractTests`, `SideScreenLinesTests`, `FreshnessAndBuildTests`, `FreshnessAndBuildContractTests`, `SyncEngineTests`, `SyncEngineContractTests`, `DialogLinesTests`. `TransientLineTests`: where no earlier plan entered its two tests, they are translated here against `InboxSession.line`, in `test/core/app/session.test.ts` (`aLineStaysForTwoSecondsAndThenGoes`, `anEarlierLinesTimerDoesNotCutALaterLineShort`), and the row reads `done`. These read `none`, each with its reason: `RosterGuardTests`, `KeyRingTests`, `KeyRingContractTests`, `KeyRingStagingTests`, `KeyAccessTests`, `SigningKeyAloneTests`, `PinnedTransportTests`, `MacFrontTests`, `MacPairingTests`, `MacPlatformTests`, `WindowClosingTests`, `PackageTests`, `FakeGatewayTests`, `FakeGatewayContractTests`, `FakeFollowsHeraTests`, `DeclaredFakeGatewayTests`, `DialogFakeGatewayTests`, `HandoverFakeGatewayTests`, `FleetFakeGatewayTests`. Run:

```bash
cd /Users/johnw/Products/agent-inbox-web/web && grep -n '| part |' test/PORT-LEDGER.md
```

Expected: no row that names W5 or a task of this plan. A row that still reads `part` names W7 and the tests it owes; the list goes into the task's result.

- [ ] **Step 2: The whole suite.** `npm test`, `npm run build`, then `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e`. Expected: PASS, `stamped <64 hex>`, PASS in the four projects.

- [ ] **Step 3: `README.md`** gains:
  - "W5 and W6: what is built": the History (read from hera, kept in memory), Health and the alarms, the review, Settings, the three checks and where each writes, the key map and the palette, the manifest and the icons (and that `node scripts/make-icons.mjs` draws them again), the worker and its rules, updates, web push.
  - "The service worker": 9.2's table as built; that it holds no key and no API response; how to remove it from a browser (the site's data, which also removes the pairing).
  - "The security checks": what raises each alarm, what Acknowledge does for each, that the journal's floor is the audit's head at the device's first verified page.
  - "What W5 leaves": Appendix B.
  - **John's rows on staging** (section 13). W5: he adds staging to the Home Screen, pairs that app by a pasted link, opens it in airplane mode, and sees `Update ready` after a rebuild. W6: he turns web push on in the Mac's browser and, if S3 passed, in the phone's Home Screen app: a card, its tap, its replacement. Each with an empty result and date.
- [ ] **Step 4: Commit**: subject `web: the port ledger closed for history, health, the checks, the keys and the palette, and W5's record`; paths `web/test/PORT-LEDGER.md web/test/core/app/session.test.ts web/README.md`.

### Task 38: The contracts' C11.7 and C11.10 gain every device line the five client plans composed

**Files:**
- Modify (from the worktree's root, not under `web/`): `docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md`, sections 11.7 and 11.10 alone

**Interfaces:**
- Consumes: the five client plans' Appendix A (the foundation's, W2's, W3's, W4's and this plan's): every member whose source is the design, and this plan's own words as the coordinator ruled on them.
- Produces: the amendment that each earlier plan's Appendix A asks of the coordinator "once both streams have merged". This is a documentation commit: it changes no code and no test.

**Before anything is written.** The gateway stream edits the same file. Run `cd /Users/johnw/Products/agent-inbox-web && git log --oneline -3 -- docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` and confirm with the coordinator that both of that stream's plans are merged into this branch; if they are not, stop and report: this task then waits. The file is edited in its own characters (its middle dot is the character itself, not an escape); every line below is plain ASCII.

**C11.7** is a list of bullets, each a backticked line and a note, ending `;`, the last ending `.`. These join it after the bullet `{n} new blocking`, which then ends `;`, each as a bullet of that form, in this order:

| Line | Note |
|---|---|
| `This browser is not paired.` | the unpaired screen (web design 5.3) |
| `Pair this browser` | the pairing screen's one button (5.2); a page that already keeps a key asks `Replace this browser's pairing?`, its controls `Replace` and `Cancel` |
| `Pairing lapsed: run agent-inbox pair again.` | a pairing not confirmed within 600 s (5.2) |
| `This device's clock differs from hera's by more than a minute.` | in the freshness line's place after 401 `signature_stale` (7.4) |
| `Storage: persistent`; `Storage: the browser may clear it, and this browser would then be paired again` | Settings, by `navigator.storage.persisted()` (5.4) |
| `Inbox`; `Inbox ({n})` | the page's title, `{n}` the unread count when it is above 0; `Positron item` on a Positron item's screen (section 8, E16) |
| `No item for that link.`; `Offline: that item opens when hera answers.` | `/item/<tag>` for a tag hera does not hold, and for one the page cannot ask about (section 8, D14) |
| `Offline: opens when hera answers` | the composer of a chat whose messages the page has not listed (7.3, E15) |
| `New device paired: {name} ({platform}), {time}` | the web device's alarm `device:<id>`, for a device that reads active and that this browser has not acknowledged, cleared by Acknowledge (5.5); `{time}` is the device's pairing time, with its date when that is not today |
| `The audit chain broke at record {seq}.` | the alarm `chain:<seq>` of a link that does not verify (C4.5); the native app's line, entered here for the first time |
| `An answer was recorded in your {name}'s name that it did not send` | the device's own alarm `stranger:<id>`, in the words of C11.8's `answer-unsigned`, `{name}` this device's roster name |
| `Update ready` | a segment of the freshness line, after the notifier's and before `{n} to check`, while `health.web.bundle` is not the page's own (9.3); its control, in Settings and Health, `Reload` |
| `Double the hold` | Settings; the web's form of the doubled hold (E17) |
| `Web push on this device`; `Install the app to the Home Screen to turn web push on`; `Send a test` | Settings, per browser (10.2) |

These further bullets are this plan's own words (Appendix A marks them). They are written only as the coordinator ruled on "What could not be planned without a decision", 1; without a ruling they are left out and named in the task's result: `Reload and lose the Positron draft?`; `Web push is blocked for this site in the browser's settings`; `Reset it at hera's terminal: agent-inbox breaker reset`; `Install: Add to Home Screen, Add to Dock, or the browser's Install`; the health view's labels `Proxy`, `Web push` and `Home Assistant`, and the value `{state} \u00B7 {n} browsers` (`1 browser`), written there with the file's own middle dot.

**C11.10** is a table, `| Where | Line |`. These rows join it, after the row of `Nothing to show while hera is unreachable`:

| Where | Line |
|---|---|
| a second pane view, in any tab of the browser, while another view polls for the device (web design 7.8) | `The pane is open in another window.`; its control `Show it here` |
| the Fleet's list while the page has stood in front for 10 minutes with no key or pointer input, on every device (web design, section 8) | `Hidden while this page is idle` |

The second row is written as W4's own decision 1 recommends. Run `grep -n hiddenWhileIdle web/src/core/lines.ts`: where no member exists, the row is written all the same, and the task's result says that no code draws the line yet.

Nothing else of the file changes: no bullet of the native app is removed (they retire with it, in W8), and no other section is touched. The look layer's own lines are in C11.12 already (L-4) and are not repeated here.

- [ ] **Step 1: Write the bullets and the rows.**
- [ ] **Step 2: Verify.**

```bash
cd /Users/johnw/Products/agent-inbox-web && F=docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md &&
for line in 'This browser is not paired.' 'Pair this browser' 'Pairing lapsed: run agent-inbox pair again.' 'New device paired: {name} ({platform}), {time}' \
  'The audit chain broke at record {seq}.' 'Update ready' 'Double the hold' 'Web push on this device' 'No item for that link.' \
  'Offline: opens when hera answers' 'The pane is open in another window.' 'Hidden while this page is idle'; do
  printf '%s %s\n' "$(grep -c -F -- "$line" "$F")" "$line"; done; git diff -U0 -- "$F" | grep -c '^-[^-]'
```

Expected: no line with a count of `0`, and the last number `1` (the one bullet whose ending turned from `.` to `;`).

- [ ] **Step 3: Commit**: subject `contracts: C11.7 and C11.10 gain the web client's device lines`; paths `docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md`.

---

## Appendix A: the lines this plan's code composes

Every member this plan adds to `src/core/lines.ts`, beside the earlier plans'. "Lines.swift" means the member of that name in `app/AgentInboxCore/Sources/AgentInboxCore/Lines.swift`, carried letter for letter. `{}` marks a parameter; a parameter typed `T | null` leaves its part out when it is `null`. **Own** marks the nine entries that are this plan's own words: no source gives their text, each is the coordinator's to reverse, and decision 1 below lists them.

| Member | Text | Source |
|---|---|---|
| `recentlyAnswered`, `markUnread` | `Recently Answered`; `Mark unread` | S5.4; Lines.swift |
| `dayToday`, `dayYesterday`, `dayOf(millis, timeZone)` | `Today`; `Yesterday`; the weekday, the day and the month in English, `Thursday 5 November` | `History/History.swift` |
| `today(handled, answered, medianSeconds, elsewhere, read)` | `Today: {h} handled \u00B7 {a} answered (median {s} s) \u00B7 {e} elsewhere \u00B7 {r} read`, without its parenthesis when the median is `null` | S5.4; Lines.swift |
| `undoDecision(decision)`, `confirmUndoDecision(decision)` | `Undo {d}`; `Confirm: undo decision {d}.` | S5.4, C11.6; Lines.swift |
| `markedUnread(title)`, `decisionUndo(decision, steward)` | `Marked unread \u00B7 {title} \u00B7 Undo`, without its title and one middle dot when the title is `null`; `{d} undo \u00B7 {steward} \u00B7 Undo` | Lines.swift |
| `searchFoundNothing`, `searchFailed` | `Nothing found.`; `Search failed.` | Lines.swift |
| `reconciliation(discordPages, appItems, missedMenus)` | `Discord pages today: {p} \u00B7 in the app: {a} \u00B7 menus not read by the scanner: {m}` | C10.1; Lines.swift |
| `gateway`, `scanner`, `sources`, `writes`, `routerCopy`, `notifier`, `executors`, `reconciliationHeading`, `roster`, `alarms` | `Gateway`; `Scanner`; `Sources`; `Writes`; `Router copy`; `Notifier`; `Executors`; `Reconciliation`; `Roster`; `Alarms` | Lines.swift |
| `environment`, `commit`, `started`, `lastPass`, `lastPassSucceeded`, `silentFor`, `hostsReached`, `hostsFailed` | `Environment`; `Commit`; `Started`; `Last pass`; `Last pass succeeded`; `Silent for`; `Hosts reached`; `Hosts failed` | Lines.swift |
| `writesEnabled`, `killSwitch`, `breaker`, `approved`, `commitsSince`, `filesChanged`, `drift`, `capabilities` | `Enabled`; `Kill switch`; `Breaker`; `Approved`; `Commits since`; `Files changed`; `Drift`; `Capabilities` | Lines.swift; C11.7 (`Capabilities`) |
| `sentToday`, `limit`, `mode`, `date`, `missing`, `appOnly` | `Sent today`; `Limit`; `Mode`; `Date`; `Missing`; `Only in the app` | Lines.swift |
| `on`, `off`, `tripped`, `notTripped`, `paused` | `On`; `Off`; `tripped`; `not tripped`; `paused` | Lines.swift |
| `hostHealth(reachable, since, open, blocking)` | `reachable \u00B7 {o} open \u00B7 {b} blocking`, its first part `unreachable since {time}`, or `unreachable` with no time, for a host that is not reachable | Lines.swift |
| `stateSince(state, since, cause)` | `{state}`, then ` since {time}` and `: {cause}` where each is given | Lines.swift |
| `seconds(n)`, `noValue`, `yesOrNo(value)`, `list(names)` | `{n} s`, and `\u2014` for `null`; `\u2014`; `Yes`, `No`, `\u2014`; the names joined by `, ` | Lines.swift |
| `capabilityNames(capabilities)` | the names of those that are true, in the order `R1 R2 R6 R8`, `R8` reading `R8 (answers only)` while `no_then_chat` is false, `Handover` last; `\u2014` for none and for `null` | C11.7; Lines.swift |
| `dated(millis, nowMs, timeZone, seconds)` | `HH:MM`, or `HH:MM:SS` with seconds, on today's local day; else `d MMM HH:MM`, `6 Nov 14:02` | Lines.swift |
| `shortCommit(commit)` | its first seven characters; `\u2014` for `null` | Lines.swift |
| `acknowledge`, `reviewRouter`, `approve`, `commits`, `files` | `Acknowledge`; `Review router`; `Approve`; `Commits`; `Files` | Lines.swift |
| `approveCommit(short)`, `reviewAltered`, `diffTruncated` | `Approve {c}?`; `Masked or invisible content in the diff: approve it at hera's terminal.`; `Diff truncated at 256 KiB` | C3.5; C11.1 (`review_altered`); Lines.swift |
| `auditChainBroke(seq)`, `auditPrunedPastCheckpoint(seq)`, `auditEndsBeforeCheckpoint(seq)` | `The audit chain broke at record {seq}.`; `The audit was pruned past this device's checkpoint at record {seq}.`; `The audit ends before this device's checkpoint at record {seq}.` | Lines.swift; C11.7 (the last two) |
| `strangerAnswer(deviceName)` | `An answer was recorded in your {name}'s name that it did not send` | S12.9, C11.8 (`answer-unsigned`); Lines.swift |
| `newDevicePaired(name, platform, time)` | `New device paired: {name} ({platform}), {time}` | the design, 5.5 |
| `updateReady` (Task 1), `reload` | `Update ready`; `Reload` | the design, 9.3 |
| `hold(seconds)`, `fullSwipe`, `fullSwipeFooter`, `fullSwipeSetting(setting)`, `fullSwipeTripped(n, m)`, `exportTimeLog` | `Hold {n} s`; `Full swipe to answer`; `A full swipe still marks a notice read or a chat done for now.`; `On`, `Off`, `Automatic`; `Full swipe turned off: {n} of {m} corrected`; `Export time log` | Lines.swift |
| `doubleTheHold` | `Double the hold` | the design, section 8 (E17) |
| `rosterDevice(platform, state, since, isThisDevice)` | `{platform} \u00B7 {state}`, then ` \u00B7 since {time}` and ` \u00B7 this device` where each applies | Lines.swift's `rosterDevice`, with the pairing time where it had the key storage (the design, 5.3) |
| `webPushOnThisDevice`, `installToTurnPushOn`, `sendATest` | `Web push on this device`; `Install the app to the Home Screen to turn web push on`; `Send a test` | the design, 10.2 |
| `pushSubscription(host, state)` | `{host} \u00B7 {state}`, both as hera served them | C7.10's values |
| `keyMap`, `commandPalette`, `actions`, `items`, `conductors` | `Key map`; `Command palette`; `Actions`; `Items`; `Conductors` | Lines.swift |
| `option(n)`, `markReadOrDone`, `pageDown`, `pageUp`, `sendAndNext` | `Option {n}`; `Mark read or Done for now`; `Page down`; `Page up`; `Send and next` | Lines.swift |
| `keyCap(key, mods)`, `keyThen` | a key as its cap reads: a letter in capitals, `Return` for `Enter`, `Space`, `Esc`, `\u2193` and `\u2191` for the two arrows, any other key as it is, with `\u2318` before it for `meta` and then `\u21E7` for `shift`; `then` | `App/KeyMap.swift`'s `rows` (the caps' names); the design, section 8 ("`G` then `I`") |
| `breakerResetAtTerminal` | `Reset it at hera's terminal: agent-inbox breaker reset` | **Own**, 1 (5.6 row 15, E10) |
| `reloadDropsDraft` | `Reload and lose the Positron draft?` | **Own**, 2 (9.3: Reload "names a Positron draft it would drop and asks first") |
| `webPushBlocked` | `Web push is blocked for this site in the browser's settings` | **Own**, 3 |
| `installHint` | `Install: Add to Home Screen, Add to Dock, or the browser's Install` | **Own**, 4 (9.1's three ways) |
| `webPush`, `homeAssistant`, `proxy` | `Web push`; `Home Assistant`; `Proxy` | **Own**, 5 to 7: labels of what health serves (5.6 row 11, 10.2) |
| `pushHealth(state, devices)` | `{state} \u00B7 {n} browsers`, `1 browser` for one | **Own**, 8 (`health.notifier.push`) |
| `thisBrowser` | `this browser` | **Own**, 9: the name in `strangerAnswer` before any roster names this device |

The History's heading reads `Read`, the root's own name (the look layer's ruling 2), so `Lines.swift`'s `history` is not carried. The key help's title, its six groups' names and the quick replies' words are the look layer's (L-4), in C11.12.

Used from the earlier plans' appendices, unchanged: `health`, `settings`, `read`, `inbox`, `fleet`, `inspector`, `search`, `back`, `cancel`, `done`, `more`, `undo`, `next`, `send`, `yes`, `no`, `confirm`, `reply`, `pane`, `openAction`, `chatAction`, `previousItem`, `nextItem`, `since`, `asOf`, `hosts`, `sessions`, `sigKey`, `kindTag`, `rowHost`, `positronItem`, `offline`, `standingAlarms`, `itemsCouldNotBeRead`, `storeCouldNotBeRead`, `storagePersistent`, `storageMayClear`, `fleetSourceFailed`, `nothingToShowWhileUnreachable`.

Lines shown as hera composed them, through no member: every history row's `reason.text` (C1.5), every refusal's `error.reason` (`No such decision.`, `Item changed: look again.`, `The review changed: look again.`, `Already approved.`, `Unknown commit.`, `Web push is not set up on hera.`, `This browser's push service is not one hera sends to.`, `Web push is not on for this browser.`, `Too many requests: wait {n} s.` among them), a commit's subject and a diff, and health's own values (`env`, a source's state, `mode`, `proxy`, a push's `state` and `host`).

The worker shows two lines that are no member of `lines.ts`, since it imports nothing of the client: `Agent inbox` and `Open it in the app to read it whole.`, both C11.11's, as constants of `src/sw/push.ts`.

Task 38 writes this appendix's lines of the design, with the earlier plans', into C11.7 and C11.10; the look layer's are C11.12's.

## Appendix B: what this plan leaves to the plans after it

- **W7:** every ledger row that still reads `part`; the acceptance run recorded against staging; the production requests and the packaging brief; a decision on the Own words above, if none came sooner.
- **The gateway stream, by the coordinator's request:** `health.notifier.device`, which the page already reads (decision 3); a `dev-fleet` command that stages a router change, so that an approval is accepted end to end (decision 7); a way to ask the steward's question again (W2's decision 2).
- **W8:** the native bullets of C11.7 that Task 38 leaves in place; the archive.
- **John's device rows** (section 15), which no task replaces: the Home Screen app paired, opened in airplane mode and showing `Update ready`; a real push on the Mac and, if S3 passed, on the phone, with its tap and its replacement; the badge on an installed app; the cover in the app switcher; whether a tab left for a week is still paired.
- **Not built, by the design:** an answer from a push card's buttons (D8); anything sent while the page is closed (P8); a roster act of any kind (5.5).

## Where the design and the Swift reference differ

The design is built; each of these is noted in the ledger where a test changed for it.

- **The history is hera's pages in memory**, where the native app read 30 days from its own store (7.3). So the day's line waits until the pages reach past today's start, and an item that leaves the stream joins from the change that carried it.
- **Ties in the history go by id, the greater first**, as C3.2 pages them; Swift's `History.days` and its store put the lesser first. `itemsComeNewestFirstThenByIdWhateverTheOrderGiven` is translated with its ties turned.
- **The roster watch asks what this browser acknowledged**, where the native one asked what the device saw approved (5.5). There is no approving device, so the four tests of its known set have no counterpart, and the alarm reads `New device paired: ...`, not `A device you did not approve is enrolled: {name}`.
- **There is no Face ID alarm, no roster key, no Approve, no Revoke and no Clear the breaker** (5.5, section 8): Health names the terminal for the breaker, and the device list is read-only and lives in Settings.
- **Health has no Builds section, no listener and no build expiry**; there is one review, the router's (section 8, "Not carried over").
- **The keys**: `G` then `I`, `R` or `F`, `/`, `Z` and `I` stand where Cmd-1 to Cmd-3, Cmd-F, Cmd-Z and Option-Cmd-I stood; Cmd-1 to Cmd-3 still act where the page receives them (section 8).
- **The key help is generated from the map** (A7), one row for a binding, where Swift's `KeyMap.rows` was a second list of seventeen lines; its action names are the palette's.
- **The hold doubles by a setting**, `Double the hold`, where the native app asked whether VoiceOver ran (E17).
- **The time log is saved as a file from Settings**, where the native app shared it from Health (section 8); its form, a JSON array of the twelve keys, is Swift's.
- **The journal's kinds are `answer` and `message`**, as F14's `Endpoint.journal` types them; Swift had a third, `resend`, which is a message here.
- **A sync's time on the freshness line does not wait for the audit**: F17 sets it when the events are caught up, where Swift's `lastSyncAt` waited for the audit to be verified to its head. The verified time is kept for the journal's prune alone.
- **This device's fingerprint is shown whole**, 64 hex, as F21 draws it, where the native Health showed its first sixteen.
- **The badge** is set through the Badging API where a browser has one, and is otherwise the title's count, where the native app set the icon's badge everywhere (section 8).

## Readings this plan made where the design is silent

Each is the coordinator's to reverse; none is hidden in a task.

1. **The first roster a browser sees is its seed** (Task 7): devices that were active before it synced for the first time raise nothing. 5.5 says "becomes active", and a browser cannot tell an old device from a new one in its first roster.
2. **The journal's floor is the audit's head at the device's first verified page** (Task 7), which is W2's own recommendation: answers given on staging before this plan was built raise no alarm.
3. **`Update ready` stands where C10.2 had the build's segment**, after the notifier's and before `{n} to check` (Task 1).
4. **A tab reloads by itself at two moments only**: when the new worker comes to wait, and when the controller changes; and at most once for a bundle, by a record `reloaded` in the store `marks` (Task 16). 9.3 says "only then does it reload by itself" and not when; the record goes beyond 7.3's words for that store and holds a bundle id and a time alone. It is not kept in `settings`, whose one record the look layer's `stores(page)` pins.
5. **A page that already runs the gateway's bundle tells a waiting worker to take over, and does not reload** (Task 16). Without it, a browser whose last tab loaded the new index from the network would keep the old worker for ever.
6. **The worker never claims its clients, and its install checks that the index is its own bundle's** (Task 19).
7. **A payload's path must agree with its kind and its tag; a key beyond the nine is passed over; an empty title reads `Agent inbox`; an unreadable push shows a fixed card** (Task 20).
8. **The browser's own subscription decides whether push is on; hera's row follows it** (Task 21's table), so a subscription the browser lost ends hera's row at the next open.
9. **The History reads at most five pages at a show, and again only after 60 s** (Task 10), under C3.2's budget of ten a minute.
10. **`/` opens the History's search from every screen but the Fleet**, whose own search field it reaches (Task 27), as the native key did for the History.
11. **`G` waits 1,500 ms for its letter; Cmd-K is taken with Cmd or Ctrl; Cmd-1 to Cmd-3 with Cmd alone** (Task 14).
12. **On a device with no keyboard the two sheets open from Settings** (Task 27): section 8 draws them on a phone and names no way to them.
13. **A device's row is its platform, its state, `since` its pairing time, and `this device`**; its fingerprint is whole (Tasks 2, 13).
14. **The new-device alarm's time is the device's pairing time**, with its date when that is not today, and is composed once, when the alarm is raised (Task 5).
15. **The icon's ground is `#0a0b0e` and its ink `#f5f1e8`**, the two colours A2.2 gives the bar, and the mark fills three quarters of the square about its own middle (Task 17). A9 names the mark as the app icon's source and no colour or size. The manifest names no colour.
16. **The foundation's device block moves from Settings to Health** (row N15), where section 8 puts "this device"; Settings keeps the storage line.
17. **The review is a state of `/health`** (`view: "review"`), not a route (Task 25).
18. **The time log's file is a Blob the page makes, saved through an anchor that is never attached** (Task 26).
19. **A search's words go when the History's screen goes and at every purge** (Tasks 10, 22): they are John's words, and 9.3 says a reload restores no search.
20. **Health shows `proxy` as a row of Gateway**, as served (Task 11): 5.6 row 6 says a missing forwarded address "shows in health" and not where.
21. **The key help has no group for the History, Health or Settings** (Task 14): A7's groups, as the look layer named them, are six, and every binding of those three screens is either one of `Anywhere` or the stream's own. The help lists one row for each binding, as A7 says, so the nine digits are nine rows.
22. **The History's heading reads `Read`** (Task 23), the root's name by the look layer's ruling 2; `Lines.swift`'s `History` is not carried.
23. **One message joins the channel, `{"t":"settings"}`** (Task 13), for the theme and the quick replies in another tab (A2.2, A8); it carries nothing, and the tab that hears it reads the store.
24. **A reply in the editor is committed when its field loses the focus or takes Return**, not at each key (Task 26), so that a half-typed edit is never judged; an edit to nothing removes the reply.

## What could not be planned without a decision

Each has the reading this plan built on; a different ruling changes the task named.

1. **Nine of Appendix A's entries are this plan's own words.** The design asks for each thing and gives no text: that the breaker is reset at the terminal; the question before a Reload drops a Positron draft; a blocked permission; the install hint; the labels `Web push`, `Home Assistant` and `Proxy`; push's value in Health; and this device's name before a roster. Recommended: accept them as written, and enter them in C11 beside the look layer's C11.12. A different wording changes Task 2's table and Task 38's second list, and nothing else.
2. **The icons are drawn by `web/scripts/make-icons.mjs`, not by `app/scripts/make-icon.swift`** as E18 has it. The addendum made the look layer's `mark` the app icon's source (A9), and the Swift script draws another glyph, in one size of four, and leaves main with `app/`. Recommended: the Node script, which draws the mark's two shapes at each size and whose output a test compares pixel for pixel with the committed files. Otherwise the four files are made by hand from the mark, and Task 17's tests check sizes alone.
3. **The name of the device that `ha_iphone` names** (10.2 asks for it) was in no health snapshot. Ruled: the gateway's notifications plan adds `health.notifier.device`, the device's roster name, or `null` while the path is off or the device is not active. Built: the decoder takes the key as optional and reads `null` without it (Task 1); Settings shows the name where it is a string and the state alone where it is `null` (Tasks 13, 26), so the page works before and after that stream sends it.
4. **9.2 names `/index.html`, and the gateway serves no such route**: its index answers at `/` and at each client route. Built: the worker asks `/` at install and keeps the answer under the key `/index.html`; a navigation asks its own URL. Recommended: accept, and leave 9.2's words as the cache's key.
5. **A push the worker cannot read still shows a card**, with C11.11's two lines and the stream as its target (Task 20), since a browser may end a subscription that receives a push and shows nothing. Recommended: accept.
6. **Playwright cannot make a real notification click.** Task 36 dispatches a `notificationclick` in Chromium's worker, which proves the path's check and the message to the window; that the window is focused, and that `openWindow` opens the installed app, cannot be shown headless and are Task 20's Vitest and John's row. If the engine refuses the test's event, the tap is not shown end to end at all.
7. **The router review has no fixture that stages a change.** Its diffs, its question and its refusals are shown by answering `GET /v1/router` from the sample (Task 32); an approval hera accepts is proved in Vitest alone. Recommended: accept for W5, and ask the gateway stream for a `dev-fleet` command before W7's pass.
8. **A decision is undone for real once for a fleet** (Task 31's `zzz-history-undo.spec.ts`, `chromium-desktop`, after W2's steward spec); in the other projects the confirmation and the request are shown and hera refuses a decision she does not hold.
9. **A stranger's answer and a broken link are staged by changing the audit page on its way to the page** (Task 32): the fixture's gateway keeps a true chain and attributes truly, as it must.
10. **`dev-fleet push` serves on one fixed port**, by the gateway's push plan. Two end-to-end runs at once on hera would then share one fake. Recommended: one run at a time, as `workers: 1` already has it; otherwise that plan gives the served fake a `--port`.
11. **Task 38 edits the contracts, which the gateway stream also edits.** It runs last, after both of that stream's plans are merged, and stops if they are not; and it writes the Own words only once decision 1 is ruled.
12. **If WebKit registered no worker in the foundation's spike S4**, Task 34's worker and offline tests and Task 35 run in Chromium alone, and the phone's worker is John's device row (S3).
13. **iOS is told by the user agent, and by a Mac's platform with touch points for an iPad** (Task 28), to offer push only in an installed app. A browser that hides both is treated as a desktop and meets the browser's own refusal. Recommended: accept; S3's row checks it on the phone.
14. **`Hidden while this page is idle`** joins C11.10 (Task 38) as W4's decision 1 recommends, whether or not W4 was built to draw it.
15. **A second device beside an open page now shows `1 alarm` in the freshness line** (row N16). Earlier specs that read the whole line while they pair one are changed in Task 29 to read its first segment. Recommended: accept; the alarm is the feature.
16. **The look layer and its addendum were written beside this plan, after its brief.** What they give W5 is built here: the theme's setting and the quick replies' editor in Settings (Tasks 13, 26), the theme told to other tabs (Tasks 13, 28), the key help generated from the map (Tasks 14, 27), the alarms' count on the Health entry (Task 24), the icons from the mark (Task 17), and the standing rules of A12.2 for every UI task (Global Constraints). Not taken from this plan's reading of them alone, and the coordinator's to confirm: that the `theme-color` metas and their test are wholly the look layer's (L-6), so that Task 17 adds none; that `SCREENS` already holds the rows `history`, `health` and `settings`, so that only the review adds one; and that the look layer's `stores(page)` allows the record `reloaded` in `marks` (reading 4).

## Coverage: the design's sections, and the task that builds each part this plan owns

| The design | Task |
|---|---|
| 5.3 the device list, read-only | 13, 26, 32 |
| 5.4 storage, in Settings | 26, 32 |
| 5.5 the audit chain from a checkpoint, vector A1 | 3, 7, 32 |
| 5.5 the answer journal; 7.8's sentence on it | 4, 6, 7, 32 |
| 5.5 the roster watch by the web's rule; the device alarms | 5, 7, 24, 32 |
| 6.1 P1 for a diff; P8; P9 for a search's words; P10 (unchanged) | 12, 25, 32; 1, 18, 19, 20, 34; 10, 23, 31; F1 |
| 7.2 `security/` | 3, 4, 5, 7 |
| 7.2 `history/` | 8, 9, 10 |
| 7.2 `side/`'s review | 12, 25 |
| 7.2 `app/`: the key map, the palette, updates | 14, 15, 16, 27 |
| 7.2 `push.ts` | 21 |
| 7.2 `lines.ts`, for these parts | 2 |
| 7.3 the `journal` and `audit` stores; `settings`, and the one mark of a reload; the time log's export | 4, 5; 13, 16; 13, 26 |
| 7.8 updates, each tab for itself | 16, 22, 35 |
| section 8: History | 8, 9, 10, 23, 30, 31 |
| section 8: Health; the freshness line whole | 1, 11, 24, 32 |
| section 8: Router review | 12, 25, 32 |
| section 8: Settings | 13, 21, 26, 32 |
| section 8: Command palette; key map; `G I`, `G R`, `G F`, `/`, `Z`, Cmd-1 to Cmd-3 | 14, 15, 27, 33 |
| section 8: Update ready; offline; the badge; the cover; `Double the hold` | 1, 16, 24; 10, 34; 22, 28; 34; 13, 26 |
| section 8: the read by tag's use | 23, 28, 31, 36 |
| 9.1 the manifest, the icons, the two bar colours | 17, 34 |
| 9.2 the worker's rules, row by row | 18, 19, 34 |
| 9.3 updates; the bundle id's use | 16, 22, 28, 35 |
| 10.2 turning it on; in the service worker; per-device settings | 21, 26, 28; 20; 26, 36 |
| section 11: Vitest on the classifier and the push handler; the two-page test of updates; push without a push service | 18, 19, 20; 35; 29, 36 |
| section 13: W5's row, phase 2D's run, John's row; W6's client part | 30, 34, 35, 37; 20, 21, 36 |
| the addendum: A2.2 the theme's setting and its word between tabs; A7 the key help; A8 the editor; A9 the app icon's source; A12.2's rules | 13, 26, 28; 14, 27, 33; 13, 26, 32; 17; every UI task |
| the contracts' C11.7 and C11.10 for the five plans' lines | 38 |
| 7.2's port ledger, for these modules | each task that translates; 37 |

## Self-review

Run against the design, the system design, the contracts, the gateway's push plan and the brief after the plan was written; what it found was fixed in place.

1. **Spec coverage.** Every item of the brief's scope A to I has a task in the table above. Found and fixed while checking: the page's side of a push's tap had no check of its own (Task 28's `routeToldByWorker`); a second device paired by one spec would have stood as an alarm in every later spec's freshness line (row N16, Task 29); the page and the worker would have shared a chunk through the payload's check, which a worker cannot load (Task 20's rule that the page imports none of it, and its bundle test); the palette and the key map had no way in on a phone (Task 27); F1's index test forbade the manifest's link (row N7). The look layer and its addendum came to hand once the plan was written, and the plan was changed for them in place: the key help is generated and no list (Tasks 14, 27), the icons are the mark's (Task 17), the metas are the look layer's, Settings gains the theme and the quick replies' editor (Tasks 13, 26), and the update's record moved out of `settings`, which the look layer's store test pins (Task 16). Bounded, and said so: an approval and a notification's click end to end (decisions 7 and 6). The Home Assistant path's device is shown from `health.notifier.device`, read as `null` until the gateway sends it (decision 3).
2. **Step scan.** Each test step names its tests with their values or names the Swift tests to translate; each code step gives signatures and the rules a signature does not settle (the verdicts' table, the six checks of a change, the history's eight rules, Health's rows, the classifier's table, the install's three conditions, the subscription's table, the two moments of a reload). The UI tasks give test ids, what each component does, and the scans that gate them, as the earlier plans' do. No step says "handle" or "as appropriate". Where a step needs a member's name that an earlier plan left to its implementer (a `ChatView`'s composer text, a snapshot's lists, the function that changes the history), it names the file to read it from.
3. **Type consistency.** `AuditCheckpoint`, `AuditVerdict` and `DeviceAlarm` are Task 3's and Task 5's in Tasks 7, 11 and 24; an alarm's times are wire strings and `verifiedAtMs` a number throughout. `SecurityState.commit` is the one writer of the `audit` store but for `acknowledge` and `prune`. `HistoryView`, `SearchPhase` and `HistoryAction` are unions tagged by `type` or plain records, the same in Tasks 8 to 10 and 23. `WorkerPort` and `PushPort` are defined in Tasks 16 and 21 and made for the browser in Task 28. `SwRoute` is three words, and `respond` takes a `RequestLike` in the handlers and in their tests. `KeyAction`'s six new types are Task 14's in Tasks 15 and 27. `freshnessSegments` takes `updateReady` from Task 1 on. `keyHelp()`'s rows are `KeyPress`es and `KeyAction`s, named for John by `keyCap` and `actionTitle` in Task 27. `ReplyEdit` is Task 13's in Task 26.
4. **Review Focus.** Each of the five has its tests by name in the task that owns the code, and each test exists in that task's Step 1: the worker's in Tasks 18, 19, 34 and 35; a reload's in Tasks 16 and 35; the journal's in Tasks 1, 6, 7 and 32; a payload's in Tasks 20, 28 and 36; the new device's in Tasks 1, 5, 7 and 32.
5. **Proportion.** The plan is of W2's length for four more tasks, and carries the names of some 130 Swift tests, of which about 110 are translated and the rest are named with why they have no counterpart; it holds no function body that its signature and tests determine. Its code blocks are tests, signatures, one manifest and one verification loop.
