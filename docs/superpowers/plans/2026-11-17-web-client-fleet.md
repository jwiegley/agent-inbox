# Agent Inbox Web Client, Phase W4 (the Fleet, session and steward detail, topics, the read-only pane and its lock, the inspector) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Phase W4 of the web client: the Fleet dashboard in its four sections with every value's age and grey, a session's and a steward's detail with their open items answered in place, topics, the read-only pane polled by one view of the device at a time, and the inspector on a wide window, all held in memory only, proved in Vitest from the translated Swift cases and in WebKit and Chromium against the development gateway's fixture fleet.

**Architecture:** This plan continues `2026-11-16-web-client-foundation.md` ("the foundation", its tasks cited as F1 to F26) and `2026-11-17-web-client-stream-and-items.md` ("W2", its tasks cited as W2-1 to W2-34), and builds on their interfaces. `web/src/core/side/` ports the Swift package's `Side/` module by module, test first: one `FleetModel` for each pairing holds the snapshot, the rows' lines and the details behind an epoch that every purge moves, and takes no database, so that nothing of the fleet can reach a store; a `PaneModel` reads one pane every 2 s under the Web Lock `pane`, which a `PaneLease` hands from view to view and from tab to tab. `web/src/ui/side/` is thin Preact that draws what core's cells hold; a status word is a map of the served `status`, a reason and a doing line are hera's text as it stands, and pane text is one text node.

**Tech Stack:** As the foundation pins it, with nothing added: TypeScript 5.9.3 (strict), Vite 7.3.7, Preact 10.29.1 with `@preact/signals` 1.3.4, Vitest 4.1.12, `fake-indexeddb` 6.2.6, `@types/node` 22.19.17, `@playwright/test` 1.64.1 with nixpkgs' browsers; Node 22.

**Spec:** `docs/superpowers/specs/2026-11-16-agent-inbox-web-app-design.md` ("the design"; its sections are cited bare, as 7.8, its requirements as P1 to P10, D1 to D17, E1 to E28; for this plan above all 6.1, 7.2's `side/` row, 7.3, 7.8, section 8's rows for Fleet, Session detail, Pane and Inspector, section 11 and 13's W4 row); `docs/superpowers/specs/2026-11-07-agent-inbox-design.md` ("the system design", cited with an S before the number: S6.9, S10 whole, S11, S13.13); `docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` ("the contracts", `Cn`: C1.6, C2.4's `fleet` frame, C3.2, C3.4, C3.7, C3.8, C10.2, C11.9, C11.10); and the native reference `app/AgentInboxCore/Sources/AgentInboxCore/Side` ("Swift", cited by file) with its tests `app/AgentInboxCore/Tests/AgentInboxCoreTests`, and the views `app/AgentInbox/Views` for what each screen draws. The design is the authority; where the Swift reference differs, the design wins and the difference is named in "Where the design and the Swift reference differ".

## Global Constraints

These are the foundation's and W2's, restated, with what this plan adds marked "(W4)".

- **Where.** All work is in the worktree `/Users/johnw/Products/agent-inbox-web`, branch `work/web-app`. Every command starts with `cd /Users/johnw/Products/agent-inbox-web/web` unless it says otherwise. Every path in a Files block is relative to that worktree's `web/`; a commit block names its paths from the worktree's root, so with `web/` before them. If the coordinator names another path, that path stands for this one throughout.
- **TypeScript strict.** `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `verbatimModuleSyntax`. No `any` in `src/`, no `// @ts-ignore`, no `as unknown as` outside the one place F26 names (tests may use it to plant a value the types forbid). The cast `as Shown<` stands in `src/core/item/copies.ts` alone (W2-1's scan).
- **The dependency list is fixed** (P7, D5, E13). Run-time: `preact` and `@preact/signals`, nothing else. Development: `typescript`, `vite`, `@preact/preset-vite`, `vitest`, `@playwright/test`, `fake-indexeddb`, `@types/node`, nothing else, each pinned exactly. A task that seems to need another package, or another version, is a defect of this plan: stop and report it. No task of this plan runs `npm install`, `npm ci`, `npm update` or `npx`, and none uses the network.
- **Node's types are for tests and tools only.** No file under `src` imports a `node:` module or uses `process` or `Buffer`.
- **No HTML from strings, anywhere** (P1): none of `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `dangerouslySetInnerHTML`, `document.write`, `DOMParser`, `createContextualFragment`, `srcdoc`, `eval`, `new Function`, a string given to `setTimeout` or `setInterval`. No dynamic `import()` (E28). No `style` attribute and no `style` prop: classes only. Nothing is written to `localStorage`, `sessionStorage` or a cookie (7.3). The page requests nothing from another origin (P5).
- **`core/` has no DOM** (7.1). No file under `src/core` imports a bare module specifier or names `document` or `window`; it compiles under `tsconfig.core.json`. What core needs of the browser it takes as an argument, a port of `src/core/ports.ts` (W2-15).
- **No network in tests or at run time** but loopback to the test's own gateway. Vitest tests reach nothing: `fetch` is the foundation's `ScriptedFetch`. Playwright reaches only `http://127.0.0.1:<port>` of the gateway its own setup started.
- **Nothing agent-written in a URL, a title, `history.state` or a store beyond 7.3** (P9, D17). `history.state` holds identifiers of C0.5, the client's own word `view`, and a screen's own numbers. A session's id, a steward's name and a topic's name are identifiers; a host's name, a title, a said line, a reason and a search's words are not, and none of them is ever put there.
- **(W4) The fleet is memory only** (C1.6, S13.13). The snapshot, a `fleet` frame, the rows' said and doing lines, a session's and a steward's detail, a DIGEST.md and pane text live in `FleetModel` and `PaneModel` and nowhere else: no store, no outbox, no log, no cache storage. No file under `src/core/side` or `src/ui/side` imports from `src/core/store/` (Task 1's scan), and this plan writes no store at all. Every purge of Positron text (W2-22's `purge()`) empties them, every session's alike, and a read begun before a purge keeps nothing when it returns.
- **(W4) The server's words are shown, never made** (D6; C3.8, C11.9). A session's word is `fleetWord` of its served `status`, in `lines.ts` alone; its reason is the served `reason.text` and its doing line the served `doing`, each as it stands. No file of the fleet's reads `reason.code`, and none holds one of the nine words as a literal: they stand in `lines.ts` alone (Task 1's scan). The client decides only ages and grey, by C3.7's rule.
- **(W4) Pane text is text** (P1, S6.9). It reaches the DOM as one text node of a `pre`, through `paneDrawn` (Task 16), and through no parser: never Markdown, never a link, never an attribute.
- **Test first.** Each task writes its failing test before its code, with the vector or the translated Swift case named. A policy test is written to pass on the clean project and is proved by a planted violation that the step names and removes.
- **Every line John reads** is a member of `src/core/lines.ts`, and every member is the contracts' C11, the design's own text, or a member of `Lines.swift` carried letter for letter; Appendix A lists every member this plan adds. No task invents a line. Lines the gateway composed (`error.reason`, `reason.text`, `doing`, `said`, a receipt's text) are shown as they stand. The copy rule (F3's `copy.test.ts`) holds for every new file.
- **ASCII only, and no invisible characters, in every file this plan writes**, this plan's own file included: bytes 0x20 to 0x7E and LF, no TAB, no CR. A character outside ASCII that a line or a vector needs is written as an escape (`"\u00B7"` for the middle dot, `"\u203A"` for the Stopped group's mark, `"\u2026"` for a cut's ellipsis, `"\uFFFD"` for a drawn control character, `"\u2713"` in receipts the tests script). The one exception is the fixture files copied byte for byte under `test/fixtures/`.
- **Commits** are signed and name their paths, from the worktree's root: the commit block of "Conventions", run whole, as one command, whose last line prints `2`. No push, rebase, reset, stash or amend. Nothing is pushed, landed or activated: that is John's word.
- **Nothing live.** No `launchctl`; nothing under `~/.local/share/agent-inbox`, `~/.local/share/agent-inbox-dev` or `~/.local/state/agent-inbox`; no keychain; no real session; no default tmux server (`TMUX` is unset for every child, and the fixture fleet's server is its own, under the test's state directory); no Simulator; nothing on screen. Playwright is headless only. Tasks 1 to 23 start no gateway, no fleet and no browser.
- **Models and reports.** Every agent that builds or reviews this plan runs on the model the coordinator names. Implementers write no report file: their structured result is the report.
- **Storage** (7.3). The one database `inbox`, version 1, with the foundation's nine stores, unchanged. (W4) This plan adds no store, no key and no record.
- **The signature** (C4). Every request is signed afresh, with the clock's `created` and a new nonce, on every transmission.
- **(W4) Paces** (C3.2, C3.7). The snapshot is read when a fleet view opens, on a `fleet` frame whose revision differs, on a return to the front, on reconnection, and every 30 s while one is shown. The rows on screen are asked for at most every 2 s, 50 at most, again after 30 s, and 10 s after an ask that was not served. A detail is read when shown, every 30 s, and when its row changes. A pane is read, waited 2 s after, and read again, by one view of the device.
- **(W4) Tabs** (7.8). W2 built two coordinations, the locks `outbox` and `front` with the channel `inbox`. This plan builds exactly one more: the exclusive lock `pane`, with the channel's message `{"t":"pane","op":"take"}`. Nothing else is shared between tabs but the database, which this plan does not write.
- **Keys** (section 8). A bare key acts only while no field has focus, never on an automatic repeat (`event.repeat`), and under an open sheet only Escape reaches the screen behind it.
- **Widths** (section 8). Under 700 CSS pixels one column (`one`); 700 to 1,099 the list and the detail (`two`); 1,100 or more the sidebar, the list and the detail (`three`), and there alone the inspector as a fourth pane.

## Review Focus

1. **A status word or a reason composed by the client instead of shown as served** (a newer gateway serves `napping` with `napping until 15:00`, or changes a reason's wording; a tidy-minded change maps `reason.code` to a line of the client's own): the dashboard would then say something hera did not, and John acts on the word. The word is `fleetWord(status)` and nothing else, a status outside the nine shows no word and its reason alone, and the reason is the served text whatever it holds. Tests `theWordIsAMapOfTheServedStatusAndTheReasonIsShownAsItStands` and `aStatusThisBuildDoesNotKnowShowsItsReasonAlone` in Task 7; the scan `noFileButLinesNamesAStatusWordAndNoneReadsAReasonsCode` in Task 1; Playwright's `row2EveryWordWithItsReasonAsServed`, which compares each row with the bytes `GET /v1/fleet` served, in Task 25.
2. **A stale fleet shown as fresh after the stream dropped** (the phone changes networks with the Fleet open; reads fail, and the last snapshot stays on screen): John would read `Working` of a session that stopped ten minutes ago. Every value greys once the device's clock has run 90 s since the snapshot's read, the header says `as of {time}`, and the ages go on by the device's clock while no read answers. Tests `aSnapshotReadNinetySecondsAgoGreysEverything` in Tasks 5 and 7; `theHeaderSaysAsOfOnceTheSnapshotIsOld` in Task 8; `aFleetWhoseReadsFailGreysAtNinetySecondsAndKeepsCounting` in Task 10; Playwright's `row7AQuietFleetAgesAndAStoppedGatewayGreysEverythingAtNinetySeconds` in Task 26.
3. **The pane poll running in a hidden tab or in two tabs** (John opens a pane in a second window to watch a build, or leaves a pane open and switches tabs): one view at 2 s spends the device's whole pane budget, so two meet 429 for good, and a hidden one burns hera's captures for nobody. A view polls only while it holds the lock `pane`, lets it go when the page is hidden, and a second view polls nothing until `Show it here`. Tests `aHiddenPageReadsNoPaneAndLetsTheLockGo`, `aSecondViewPollsNothingAndSaysThePaneIsOpenElsewhere`, `showItHereMovesThePollingAndTheFirstDrawsTheLine` and `aTakeOverNeverReadsWithinASecondOfTheViewItTookFrom` in Task 17; Playwright's `thePaneIsOpenInOneWindowAtATime` in Task 26.
4. **Pane text reaching the DOM as anything but text, or freezing the page** (an agent prints `<img src=x onerror=...>`, a terminal escape sequence that hera's sanitizer did not know, or one line of two megabytes with no line end): text becomes behaviour, or the tab that holds the key stops answering. Tests `controlCharactersAreDrawnAsMarksAndNothingIsInterpreted`, `aLineOfTwoMillionCharactersIsCutAtTheDrawingAndKeptInTheModel` and `theDrawingReadsNoMoreThanItDraws` in Task 16; the scan `thePaneScreenDrawsThroughNoParser` in Task 22; Playwright's `hostilePaneTextIsDrawnAsTextAndThePageStillAnswers` in Task 26.
5. **A Positron session's last response or pane text persisting after a hide, or reaching a store** (John reads a Positron session's detail on the train and locks the phone): work text would outlive the screen. `FleetModel` takes no database; a purge empties it before anything is awaited; a reply that arrives after a purge is dropped by its epoch; the title is `Positron item`. Tests `aPurgeEmptiesTheFleetBeforeItWaitsForAnything`, `noStoreHoldsAnythingOfTheFleetAfterEveryFlowOfThisPlan` and `aLateReplyAfterAPurgeKeepsNothing` in Task 19; `aReadOnItsWayWhenTheTextIsForgottenIsDropped` in Task 16; the scan `noModuleOfTheFleetReachesAStore` in Task 1; Playwright's `aPositronSessionsDetailAndPaneLeaveNothingBehind` in Task 26.

---

## Conventions

The earlier plans' conventions stand; they are restated here because an implementer sees only this plan and their own task.

- **Unit tests**: `cd /Users/johnw/Products/agent-inbox-web/web && npm test -- <path of the test file>`; the whole suite is `npm test`. Vitest runs in Node (`environment: "node"`), with explicit imports (`import { describe, expect, it } from "vitest"`). A test never sleeps for an effect and never uses Vitest's fake timers, which stall `fake-indexeddb`: time is the foundation's `TestClock` (`test/support/clock.ts`), whose `start` is `T0 = 1794090005000` (2026-11-07T22:20:05.000Z), passed in. `T0` is also the `at` of the two fleet samples, so a clock at `T0` reads a snapshot that was served that moment.
- **Type checks and the build**: `npm run build` ends with `stamped <64 hex>`. It type-checks the whole project, then `src/core` alone against the library without the DOM, builds, and stamps.
- **End-to-end tests** (Tasks 24 to 26): `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- <spec file>`; one project by `-- --project=<name>`. The four projects are `webkit-phone`, `chromium-phone` (390 by 844, touch, the layout `one`), `webkit-desktop`, `chromium-desktop` (1,440 by 900, no touch, the layout `three`).
- **Test layout**: `test/core/<module>.test.ts` beside the module's path under `src/core`; `test/policy/` for the scans; `test/support/` for helpers; `test/fixtures/` for copied files; `e2e/` for Playwright.
- **Translating a Swift test.** "Translate `<Suite>.<test>`" means: the same inputs and the same expected values, in Vitest, under the Swift test's name, read from the Swift file the task names (`app/AgentInboxCore/Tests/AgentInboxCoreTests/<Suite>.swift`, with its helpers in `FleetTestSupport.swift`). Wire keys keep their wire names in TypeScript (`last_activity_at`, never `lastActivityAt`). A Swift `Date` or `WireTime` handed to a function of this plan is a number of milliseconds since the epoch, or the wire's own string where the signature says `string`; a Swift `TimeZone` is an IANA name; a Swift `Duration` or `TimeInterval` is milliseconds. A Swift enum with payloads is a union tagged by `type`. Where a Swift expectation has no web counterpart, the test is not translated and the port ledger says why, by name. A test that needs a gateway scripts the foundation's `ScriptedFetch`, where the Swift test used `FakeGateway`. Two families have no counterpart anywhere in this plan and are named once here: every test of **an older gateway** (a snapshot without `sessions`; a 404 `not_found` read as "read the snapshot again"), since the gateway that serves this client's bundle serves C3.7 whole; and every test of **a cancelled task**, since a web read has no task to cancel: a view that goes calls `hide`, and what its read brings is kept or dropped by the epoch and by `isShown`.
- **The port ledger**, `test/PORT-LEDGER.md`: one row for each Swift test file, `| Swift test file | Tests | Web counterpart | State | Note |`. `State` is `done`, `part` (the note names each test still owed and the plan that owes it) or `none`. A task that translates from a file adds or updates that file's row in its own commit.
- **Wire types.** An enumerated value is typed `string` and kept as sent; `KNOWN` (`src/core/wire/enums.ts`) lists the known values. A timestamp is a `string`, checked at decoding. A key the gateway may send as `null` or leave out is `T | null` and always present after decoding.
- **Samples.** `fixture(name)` (`test/support/node.ts`) is the text of `test/fixtures/wire/<name>.json`. This plan's tests name `fleet-full` (C3.7's example at `T0`: six sessions on `hera`, `andoria-08` and `clio`, the director and `nix-steward`, two topics), `fleet-every-word` (twelve sessions, one for each word and one of an unknown status, `napping`; `quiet-steward`, a conductor with no session), `fleet-reads` (what each of those sessions' reads and each steward's detail serve), `pane`, and the items `c17-poll` (`qna:2b3b5c56de32`, the open item of `ares-pipeline`), `c17-steward` (`stq:nix-steward:nix-4`), `fleet-chat`, `fleet-notice-stall`, `c17-positron`, `positron-text`. Task 2 makes `test/support/fleetSamples.ts`, which turns them into the bodies the gateway would serve; its ids are `IDS = { ares: "0a1b2c3d-1794000000", positron: "9b8a7c6d-1794005000", director: "3c4d5e6f-1794001200", steward: "5e6f7a8b-1794003600", andoria: "7f6e5d4c-1794002400", clio: "1a2b3c4d-1794000600" }`. The zone of every test that reads a clock time is `America/Los_Angeles`, where `T0` is 14:20:05.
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

By their own Produces blocks, with the exact names used below. Nothing else of them is relied on.

| From | Names |
|---|---|
| F1 | `Cell<T>` (`src/core/observe.ts`); `test/support/node.ts` (`readText`, `listFiles`, `run`, `nodePath`, `webRoot`) |
| F3, W2-1, W2-28 | `test/policy/scan.ts` (`Finding`, the scans), `sources.test.ts`'s test `the sources are clean`, `test/policy/ui.test.ts` (`scanClicks`, `scanCss`) |
| F4 | `JsonValue`, `parseJson`, `DecodeError`, the readers (`obj`, `objOrNull`, `str`, `strOrNull`, `int`, `intOrNull`, `bool`, `time`, `timeOrNull`, `arr`, `strArr`, `json`); `parseWireTime`, `formatWireTime`; `isSessionId`, `isStewardName`, `isChannel`, `isItemId`; `KNOWN`, `isKnown` |
| F5, W2-3 | `lines.ts` and its members `fleet`, `positronItem`, `offline`, `hm`, `hms`, `pane`, `chatAction`, `hostUnreachable`, `scannerSilent`, `more` |
| F7, F10 | `Item`, `decodeItem`; `fixture` (`test/support/node.ts`); `scalarOneKey`, `GENERATOR_B64URL` (`test/support/keys.ts`) |
| F9, F15, F17 | `Health`, `Counts`, `Refusal`; `FleetFrame`, `decodeFleetFrame`; `SyncChange` (its `fleet`), `SyncState`, `Connection` |
| F14 | `Endpoint<R>`, `QueryItem`, `GatewayClient` (`call`), `GatewayError` (`kind`, `status`, `refusal`); `TestClock`, `settle`, `ScriptedFetch`, `SentRequest` |
| F19, W2-1 | `Route`, `routePath`, `HistoryState` (with `view?: "pane" \| "session"`), `cleanHistoryState`, `pageTitle`; `Layout`, `layoutFor` |
| F20, W2-22 | `InboxApp` (`session`, `syncState`, `connection`, `health`, `counts`); `InboxSession` (`flow`, `stream`, `local`, `purges`, `stored`, `whole`, `tagOf`, `changed`, `connectionChanged`, `setVisible`, `inputNoted`, `tick`, `purge`, `close`), `SessionDeps`; `src/ports.ts` (`copyText`) |
| F21, W2-23 | `signalOf`; `App.tsx`, `Frame.tsx`; the test ids `app`, `freshness`, `sidebar`, `list`, `detail`, `nav-fleet`, `strip`, `cover` |
| W2-2 | `HoldAccepted`, `ChatOpened`, `decodeHoldAccepted`, `decodeChatOpened` (`src/core/wire/writes.ts`); `encodeQuery` (F10) |
| W2-4 | `ageShortSeconds`, `ageWithin`, `ageSpokenSeconds` (`src/core/stream/ages.ts`); `LocalState`; `navigationTitle` |
| W2-5, W2-12, W2-24 | `StreamKey`; `KeyAction`, `KeyPress`, `KeyContext`, `keyAction` (`src/core/app/keyMap.ts`); `pressOf`, `fieldHasFocus` (`src/ui/keys.ts`); the one `keydown` listener in `App.tsx` |
| W2-7 | `freshnessSegments`, `Segment` (`src/core/stream/freshness.ts`) |
| W2-10, W2-11 | `ItemCopies`, `Shown`; `AnswerBar`, `TypeSize`, `shownScreen`, `ShownScreen`, `headerLines` |
| W2-15 | `LockPort`, `ChannelPort`, `CHANNEL_NAME` (`src/core/ports.ts`); `TestLocks`, `TestChannel` (`test/support/locks.ts`) |
| W2-16, W2-18 | `AnswerFlow` (`answer`, `write`, `undo`, `strip`, `marks`), `FlowResult`, `UndoOutcome`, `WriteOp` |
| W2-26, W2-27 | `ItemScreenModel`, `ItemView`; `Panel.tsx`, `AnswerBar.tsx`, the sheets; `Markdown.tsx`; `Later.tsx` and the states `{ v: 1, item_id, session_id, view: "pane" }` and `{ v: 1, session_id, view: "session" }` that W2 pushes; the test ids `panel`, `option`, `bar-next`, `item-pane`, `item-header` |
| W2-29 | `e2e/support/fleet.ts` (`fleet`, `scan`, `declare`, `paneText`), `e2e/support/page.ts` (`setVisibility`, `goOffline`, `goOnline`, `alter`, `watch`, `openItem`, `row`, `dump`), `e2e/fixtures.ts` (`test`, `expect`, `profile`, `page`, `fresh`, `guard`), `e2e/support/gateway.ts` (`pauseGateway`, `resumeGateway`), `readEnv` |

## What this plan needs changed in the earlier plans

Each row is something this plan needs that the earlier plans do not produce. Task 1 makes rows N1 to N7, each as a change to an earlier plan's file with its own test, so that this plan runs whether or not the coordinator folds them in first; where a row is already there when its task runs, under the name given, the task adds only the test. Rows N8 to N12 are made by the task named, for the reason given there. Rows N4, N9, N10 and N12 touch what the chat's plan (W3) may also touch: the coordinator settles the names once both plans exist.

| # | Needed | Why | Where |
|---|---|---|---|
| N1 | `InboxSession.showsText: Cell<boolean>`: `true` while the page is visible, no idle purge stands and the session is not closed. `setVisible(false)`, the idle purge and `close()` make it `false`; `setVisible(true)`, and `inputNoted()` while the page is visible, make it `true` again | the native `mayShowPositronText`: no read of the fleet, of a detail or of a pane may begin while the page may not show text, and after an idle purge on a visible page nothing may be fetched again until John touches it (section 8). W2's session purges at the idle time but says nowhere that it stands idle | `src/core/app/session.ts` |
| N2 | `KNOWN` gains `fleetStatus` (the nine of C3.8), `fleetRole` (`director`, `steward`, `conductor`) and `decisionBy` (`john`, `default`, `worker`, `other`) | F4 lists the item's enumerations only | `src/core/wire/enums.ts` |
| N3 | `LOCK_PANE = "pane"` beside `LOCK_OUTBOX` and `LOCK_FRONT` | 7.8's third row | `src/core/ports.ts` |
| N4 | `src/core/item/panelHost.ts`: `export interface PanelHost`, the members of `ItemScreenModel` that the pinned panel uses (below, Task 1), and `Panel.tsx`, `AnswerBar.tsx` and the sheets taking a `PanelHost` where they took the model, with one more prop, `onDetail?: boolean` | a session's and a steward's detail draw their open items "as panels using W2's item components"; W2 binds those components to the item screen's own model | `src/core/item/panelHost.ts`, `src/ui/item/` |
| N5 | `KeyAction` gains `{ type: "inspector" }`; `KeyContext.screen` gains `"fleet"`; the key map's table gains the Fleet's column and `i` | section 8's keys for the Fleet (J, K, O, C, P) and the inspector (I); W2's map knows the stream and the item | `src/core/app/keyMap.ts` |
| N6 | `lines.ts` gains `back` (`Back`, Lines.swift) where W2 has not already added it | the way back from a pushed screen on a phone needs its name; W2's Appendix A lists none | `src/core/lines.ts` (Task 4) |
| N7 | Three scans in `test/policy/scan.ts`: `scanSideStore`, `scanServedWords`, `scanPaneParser` | Review Focus 1, 4 and 5 | `test/policy/scan.ts`, `sources.test.ts` |
| N8 | `WriteOp` gains `{ type: "digest"; steward: string }`, a held write of `POST /v1/stewards/{name}/digest` whose strip reads `Digest \u00B7 {steward} \u00B7 Undo` | a steward's Digest (S10.6, C3.4) is a held write like More and Drop; W2's `write` has no op for it | `src/core/item/answerFlow.ts` (Task 14) |
| N9 | `openSessionChat(sessionId)` in `endpoints.ts`: `POST /v1/chats` with `{"session"}` | the Fleet's Chat opens a chat with any session (C3.4); W2's `openChat` is an item's. Where W3 has already added a function that builds this request, `openSessionChat` is exported as that function under this name | `src/core/net/endpoints.ts` (Task 3) |
| N10 | `Later.tsx` is no longer drawn for the views `pane` and `session`: `ItemScreen.tsx` hands those states to this plan's screens; and the header's button in `Context.tsx` pushes `stateFor(detailAskedBy(item, fleet))`, so that a steward's question leads to its steward | W2-26 leaves both screens to this plan; S10.7 has a steward question's header lead to the steward | `src/ui/item/ItemScreen.tsx`, `Context.tsx` (Tasks 21, 22) |
| N11 | `InboxSession` gains `fleet: FleetModel`, `paneLease: PaneLease` and `offlineLine(): string`, and hands its frames, ticks, purges and visibility to the fleet | one fleet for a pairing, emptied by the session's own purge | `src/core/app/session.ts` (Task 19) |
| N12 | One function through which a screen changes the history, `go(path, state, how)`, with a `replace` form beside the push, and a signal of the current entry's state in `App.tsx` | a row of the Fleet's list replaces the detail beside it (Task 18's `opensBy`), and the frame must know which side screen an entry names; W2 pushes only, by a function its plan does not name | `src/ui/side/navigate.ts`, `src/ui/App.tsx` (Task 20) |

Not asked, and stated so that nobody adds it: a store for the fleet's sort, its search or the inspector's switch (each is a tab's own and is gone with the tab); the palette's list of sessions (W5 reads `GET /fleet` through this plan's `FleetModel.refresh`); the device list and the router review, which share Swift's `Side/` directory and are W5's (`RosterModel`'s acts are the terminal's: section 8's "Not carried over").

## What this plan needs from the gateway stream

Tasks 1 to 23 need nothing of it. Tasks 24 to 26 need the foundation's G1 to G9 and W2's G10 merged into this branch, and the fixture fleet as `gateway/README.md` describes its dashboard (its development section, step 6): hera's nineteen sessions and `1 archived`, `dev-remote`'s two, the conductors `director`, `dev-steward` and `dev-quiet-steward`, the topics `dev-fleet`, `dev-quiet` and `fleet`, and `dev-fleet set` with a session's keys, `--remote <name> reachable=` and `--mail paused=`. An implementer who finds one missing stops and says so.

## File structure

Created by this plan, under `web/`; a file an earlier plan made and this plan changes is marked (F) or (W2).

```
src/
  core/
    ports.ts (W2)              LOCK_PANE (Task 1)
    lines.ts (F)               Appendix A's members (Task 4)
    wire/enums.ts (F)          the fleet's three lists (Task 1)
    wire/fleet.ts              the snapshot, the reads, the details, the pane (Task 2)
    net/endpoints.ts (F)       the seven calls (Task 3)
    item/panelHost.ts          what a pinned panel asks of its host (Task 1)
    item/answerFlow.ts (W2)    the Digest write (Task 14)
    app/keyMap.ts (W2)         the Fleet's column and I (Task 1)
    app/session.ts (W2)        showsText; the fleet's wiring (Tasks 1, 19)
    side/shown.ts              FleetShown and its key (Task 5)
    side/clock.ts              the two clocks, grey (Task 5)
    side/sections.ts           sections, sorts, the search, the rows the keys move over (Task 6)
    side/rows.ts               a session's, a conductor's and a topic's row, a host's line (Task 7)
    side/header.ts             the header's segments, the list's one line (Task 8)
    side/visible.ts            when the rows are asked for, which rows are on screen (Task 9)
    side/detailPace.ts         when a detail is read (Task 12)
    side/fleetModel.ts         the model (Tasks 10, 11, 12)
    side/detailScreens.ts      what a detail draws of the model (Task 13)
    side/panels.ts             a detail's open items as panels (Task 14)
    side/attach.ts  sessionChat.ts                    (Task 15)
    side/pane.ts               the pane's reads, and what is drawn of its text (Task 16)
    side/paneLease.ts  paneScreen.ts                  (Task 17)
    side/inspector.ts  keys.ts  screens.ts            (Task 18)
  ui/
    App.tsx (F)  Frame.tsx (F)
    item/ItemScreen.tsx (W2)  Context.tsx (W2)  Panel.tsx (W2)  AnswerBar.tsx (W2)
    side/FleetScreen.tsx  FleetHeader.tsx  SessionRow.tsx  ConductorRow.tsx  TopicRow.tsx  SessionsTable.tsx  FleetNav.tsx   (Task 20)
    side/SessionDetail.tsx  StewardDetail.tsx  TopicScreen.tsx  OpenItems.tsx  DetailParts.tsx                              (Task 21)
    side/PaneScreen.tsx                                                                                                    (Task 22)
    side/Inspector.tsx                                                                                                     (Task 23)
  styles/side.css              (Tasks 20 to 23)
test/
  support/fleetSamples.ts      the samples as the bodies hera serves (Task 2)
  core/side/...                one test file for each module above
  core/wire/fleet.test.ts  core/net/fleetEndpoints.test.ts
  policy/side.test.ts          the three scans on the real sources (Task 1)
e2e/
  support/fleetPage.ts  fleetHarness.spec.ts          (Task 24)
  fleet.spec.ts  fleet-detail.spec.ts                 (Task 25)
  fleet-stale.spec.ts  pane.spec.ts  fleet-wide.spec.ts  positron.spec.ts (W2)  hostile.spec.ts (W2)   (Task 26)
```

Not made by this plan, and which plan makes it: the chat screen that a Chat control leads to (W3; this plan opens the chat's item route, which W2 draws as `Later` until then); the palette, the key map's sheet, `G` then `F`, `/` as a key (W5; this plan's search field is reached by a tap or a click); the device list and the router review (W5); notifications (W6).

---

### Task 1: What the earlier plans' modules gain for this plan

**Files:**
- Modify: `src/core/app/session.ts`, `src/core/wire/enums.ts`, `src/core/ports.ts`, `src/core/app/keyMap.ts`, `test/policy/scan.ts`
- Create: `src/core/item/panelHost.ts`, `test/types/panelHost.typetest.ts`, `test/policy/side.test.ts`
- Modify, only as far as row N4 asks: `src/ui/item/Panel.tsx`, `src/ui/item/AnswerBar.tsx`, `src/ui/item/ReplySheet.tsx`, `src/ui/item/ConditionSheet.tsx`, `src/ui/item/MoreOptionsSheet.tsx`, `src/ui/item/DropConfirm.tsx`, `src/ui/item/ItemScreen.tsx`
- Test (each an addition to the earlier plan's file): `test/core/app/session.test.ts`, `test/core/app/keyMap.test.ts`, `test/core/wire/primitives.test.ts`, `test/policy/sources.test.ts`

**Interfaces:**
- Consumes: `InboxSession` (W2-22); `KNOWN` (F4); `LOCK_OUTBOX`, `LOCK_FRONT` (W2-15); `KeyAction`, `KeyContext`, `KeyPress`, `keyAction` (W2-12); `ItemScreenModel`, `ItemView` (W2-26); `FlowResult`, `UndoOutcome` (W2-16); `Cell` (F1); `Finding` (F3).
- Produces (rows N1 to N5 and N7 of "What this plan needs changed in the earlier plans"):
  - `InboxSession.showsText: Cell<boolean>`, as row N1 states it. It starts `false` and is `true` from the first `setVisible(true)`.
  - `KNOWN.fleetStatus`, `KNOWN.fleetRole`, `KNOWN.decisionBy`, each a `ReadonlySet<string>` of exactly the values row N2 lists.
  - `LOCK_PANE = "pane"` in `src/core/ports.ts`.
  - `src/core/item/panelHost.ts`:

```ts
export interface PanelHost {                       // what a pinned panel asks of whatever shows it
  readonly view: Cell<ItemView>;
  tapOption(key: string): Promise<FlowResult | null>;
  takeNewVersion(): void;
  next(): void;
  markRead(noise: boolean): Promise<FlowResult | null>;
  more(): Promise<FlowResult | null>;
  drop(): Promise<FlowResult | null>;
  undo(): Promise<UndoOutcome>;
}
```

  `ItemScreenModel` is a `PanelHost` as it stands. `Panel.tsx`, `AnswerBar.tsx` and the four sheet components name `PanelHost` wherever they named `ItemScreenModel`, use no member of the model beyond these eight, and `Panel` takes one more prop, `onDetail?: boolean`, which Task 21 uses and which changes nothing while it is absent or `false`. `ItemScreen.tsx` hands them its model as before. **If the chat's plan was built first**, `Panel.tsx` and `AnswerBar.tsx` already draw from props and callbacks and name no model (that plan's row X5): they are then left as they are but for `onDetail`, the sheets are changed only where one still names `ItemScreenModel`, and `PanelHost` is this plan's own type, which Task 21 hands to those props as `ItemScreen` hands its model.
  - `KeyAction` gains `{ type: "inspector" }`, and `KeyContext.screen` gains the value `"fleet"` beside those it has. The table gains: `i` is `inspector` on all three screens; on the Fleet `j` and `ArrowDown` are `next`, `k` and `ArrowUp` `previous`, `Enter` and `o` `open`, `c` `chat`, `p` `pane`, `z` `undo`, `Escape` `escape`, and every other key no action. The rules above the table stand for the new rows: no repeat, no field, no modifier, nothing under a sheet but Escape.
  - Three scans in `test/policy/scan.ts`, pure functions over text:
    - `scanSideStore(file: string, text: string): Finding[]`: for a file under `src/core/side/` or `src/ui/side/`: an `import` or `export ... from` whose specifier holds `/store/`, and the whole identifiers `indexedDB`, `IDBDatabase` and `caches` (rule `side-store`).
    - `scanServedWords(file: string, text: string): Finding[]`: for a file under `src/core/side/` or `src/ui/side/`: a string literal that is exactly one of `Unreachable`, `Needs you`, `Error`, `Limited`, `Paused`, `Stale`, `Working`, `Idle`, `Stopped`, in single, double or backtick quotes (rule `status-word`); and a member access `reason.code` or `reason["code"]`, with any spacing (rule `reason-code`). The words stand in `src/core/lines.ts`, which the scan does not read.
    - `scanPaneParser(file: string, text: string): Finding[]`: for `src/core/side/pane.ts`, `src/core/side/paneScreen.ts` and `src/ui/side/PaneScreen.tsx`: an import whose specifier holds `markdown`, in any case; and in `PaneScreen.tsx` the whole identifiers `Markdown`, `parseInline`, `parseBlocks`, `setLinkTarget`, and an attribute `href=` (rule `pane-parser`).

- [ ] **Step 1: Write the failing tests**, each added to the file named.

`session.test.ts`:

```ts
it("showsTextFollowsVisibilityTheIdlePurgeAndInput", async () => {
  // A session started on an empty snapshot: showsText.get() === false. setVisible(true): true. setVisible(false): false. setVisible(true): true.
  // The clock advanced 600,000 ms with no inputNoted(), then tick(clock.now()): purges.get() has moved on by one and showsText.get() === false.
  // A second tick a second later: purges has not moved again, showsText is still false (the page stands idle).
  // inputNoted(): showsText.get() === true. await close(): false; inputNoted() and setVisible(true) after it leave it false.
});
```

`keyMap.test.ts`:

```ts
it("theFleetsKeysAndTheInspectors", () => {
  const fleet: KeyContext = { screen: "fleet", fieldFocused: false, sheetOpen: false, armed: false };
  const press = (key: string, more: Partial<KeyPress> = {}): KeyPress => ({ key, meta: false, ctrl: false, alt: false, shift: false, repeat: false, ...more });
  expect(["j", "ArrowDown", "k", "ArrowUp", "Enter", "o", "c", "p", "z", "Escape", "i"].map((k) => keyAction(press(k), fleet)?.type))
    .toEqual(["next", "next", "previous", "previous", "open", "open", "chat", "pane", "undo", "escape", "inspector"]);
  for (const k of ["1", "9", "y", "n", "r", "e", " ", "/", "?", "g"]) expect(keyAction(press(k), fleet), k).toBeNull();
  for (const screen of ["stream", "item"] as const) expect(keyAction(press("I"), { ...fleet, screen })).toEqual({ type: "inspector" });
  expect(keyAction(press("i", { repeat: true }), fleet)).toBeNull();
  expect(keyAction(press("i", { meta: true }), fleet)).toBeNull();
  expect(keyAction(press("i"), { ...fleet, fieldFocused: true })).toBeNull();
  expect(keyAction(press("i"), { ...fleet, sheetOpen: true })).toBeNull();
  expect(keyAction(press("Escape"), { ...fleet, sheetOpen: true })).toEqual({ type: "escape" });
});
```

`primitives.test.ts`: `theFleetsListsAreC38sAndC37s` (`[...KNOWN.fleetStatus]` is the nine in C3.8's order `unreachable`, `needs_you`, `error`, `limited`, `paused`, `stale`, `working`, `idle`, `stopped`; `fleetRole` and `decisionBy` are row N2's; `isKnown(KNOWN.fleetStatus, "napping")` is `false`).

`test/types/panelHost.typetest.ts`, which `npm run build` compiles: `export const itsModelIsAHost = (model: ItemScreenModel): PanelHost => model;`.

`sources.test.ts`:

```ts
it("noModuleOfTheFleetReachesAStore", () => {
  expect(scanSideStore("src/core/side/fleetModel.ts", 'import { Cache } from "../store/cache";')).toEqual([expect.objectContaining({ rule: "side-store" })]);
  expect(scanSideStore("src/ui/side/FleetScreen.tsx", "const db = await indexedDB.open('inbox');")).toHaveLength(1);
  expect(scanSideStore("src/core/side/pane.ts", "await caches.open('x')")).toHaveLength(1);
  expect(scanSideStore("src/core/side/fleetModel.ts", 'import type { FleetSnapshot } from "../wire/fleet";\n// nothing here is stored\nconst cachesOfLines = 1;')).toEqual([]);
  expect(scanSideStore("src/core/app/session.ts", 'import { Cache } from "../store/cache";')).toEqual([]);
});
it("noFileButLinesNamesAStatusWordAndNoneReadsAReasonsCode", () => {
  for (const word of ["Unreachable", "Needs you", "Error", "Limited", "Paused", "Stale", "Working", "Idle", "Stopped"]) {
    expect(scanServedWords("src/core/side/rows.ts", "const word = '" + word + "';"), word).toEqual([expect.objectContaining({ rule: "status-word" })]);
    expect(scanServedWords("src/core/lines.ts", 'case "x": return "' + word + '";'), word).toEqual([]);
  }
  expect(scanServedWords("src/ui/side/SessionRow.tsx", "if (session.reason.code === 'menu_open') {}")).toEqual([expect.objectContaining({ rule: "reason-code" })]);
  expect(scanServedWords("src/core/side/rows.ts", 'session.reason ["code"]')).toHaveLength(1);
  expect(scanServedWords("src/core/side/rows.ts", "reason: session.reason.text, // Needs you is the word of needs_you\nthrow new Error(message);")).toEqual([]);
  expect(scanServedWords("src/core/wire/fleet.ts", "a.reason.code === b.reason.code")).toEqual([]);
});
it("thePaneFilesImportNoParser", () => {
  expect(scanPaneParser("src/ui/side/PaneScreen.tsx", 'import { Markdown } from "../markdown/Markdown";')).not.toEqual([]);
  expect(scanPaneParser("src/core/side/pane.ts", 'import { parseBlocks } from "../markdown/blocks";')).toHaveLength(1);
  expect(scanPaneParser("src/ui/side/PaneScreen.tsx", "<a href={routePath(route)}>")).toHaveLength(1);
  expect(scanPaneParser("src/ui/side/PaneScreen.tsx", '<pre data-testid="pane-text">{drawn.text}</pre>')).toEqual([]);
  expect(scanPaneParser("src/ui/side/SessionDetail.tsx", 'import { Markdown } from "../markdown/Markdown";')).toEqual([]);
});
```

`test/policy/side.test.ts`: `theSourcesOfTheFleetAreClean` (every file under `src`: `scanSideStore`, `scanServedWords`, `scanPaneParser`; all findings `[]`).

- [ ] **Step 2: Run** `npm test -- test/core/app/session.test.ts test/core/app/keyMap.test.ts test/core/wire/primitives.test.ts test/policy`. Expected: the new tests FAIL. A name of the Produces block that already exists passes its test: leave the code as it is and say so in the result.

- [ ] **Step 3: Implement** the changes. In `session.ts`, `showsText` is set in the same places that already know of visibility, the idle purge and `close()`; `purge()` itself does not set it, since a purge at `pagehide` follows a hide that already did. In the UI files change the prop's type and nothing else, and where a component used a member of the model that `PanelHost` lacks, stop and report the member instead of widening the interface.

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS, the earlier plans' suites included; the build ends `stamped <64 hex>`.

- [ ] **Step 5: Prove the three scans by planted violations**, one at a time, each run FAILS on `theSourcesOfTheFleetAreClean` and is then removed: (a) `src/core/side/planted.ts` holding `import { openDb } from "../store/db"; export const x = openDb;`; (b) `src/core/side/planted.ts` holding `export const word = (s: string) => (s === "idle" ? "Idle" : null);`; (c) `src/ui/side/PaneScreen.tsx` holding `import { Markdown } from "../markdown/Markdown"; export const P = Markdown;`. After the last, `git status --short` shows only this task's files.

- [ ] **Step 6: Commit**: subject `web: what W4 needs of the earlier plans: showsText, the fleet's lists, the pane's lock, a panel's host, the Fleet's keys, three scans`; paths `web/src/core/app/session.ts web/src/core/wire/enums.ts web/src/core/ports.ts web/src/core/app/keyMap.ts web/src/core/item/panelHost.ts web/src/ui/item web/test/policy web/test/types/panelHost.typetest.ts web/test/core/app/session.test.ts web/test/core/app/keyMap.test.ts web/test/core/wire/primitives.test.ts`.

### Task 2: The fleet on the wire: the snapshot, the three reads, the pane (C3.2, C3.7)

**Files:**
- Create: `src/core/wire/fleet.ts`, `test/support/fleetSamples.ts`
- Test: `test/core/wire/fleet.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Wire/Fleet.swift`, and of `Wire/Responses.swift` the pane's answer.

**Interfaces:**
- Consumes: the readers, `JsonValue`, `parseJson`, `DecodeError`, `isSessionId`, `isStewardName`, `isChannel` (F4); `decodeFleetFrame` (F9); `fixture` (F7).
- Produces:
  - `fleet.ts`, keys the wire's own:

```ts
export interface FleetReason { code: string; text: string }
export interface FleetSource { period_s: number; as_of: string | null; truncated: boolean | null }
export interface FleetSources { conductors: FleetSource | null; stewards: FleetSource | null; channels: FleetSource | null; mail_doctor: FleetSource | null }
export interface FleetHost { host: string; reachable: boolean; since: string; as_of: string | null; period_s: number; listed: number; archived: number;
  mail_paused: boolean | null }
export interface FleetSession { id: string; host: string; title: string | null; tool: string | null; group: string | null; positron: boolean;
  role: string | null; conductor: string | null; status: string; reason: FleetReason; as_of: string | null; last_activity_at: string | null;
  open_items: string[]; chat_id: string | null }
export interface StewardStatus { at: string; tick: number; open: number; active: number; waiting_john: number; last_post_at: string | null; doorbell: string }
export interface StewardFields { status: StewardStatus | null; stale: boolean; paused_since: string | null; open_questions: string[]; purpose: string | null }
export interface Conductor { name: string; role: string; session_id: string | null; title: string | null; host: string | null; topic: string | null;
  text_version: number | null; text_ok: boolean | null; answers_enabled: boolean; running: boolean; chat_id: string | null; steward: StewardFields | null }
export interface FleetTopic { channel: string; purpose: string; posts_7d: number; last_post_at: string | null; subscribers: string[]; steward: string | null }
export interface FleetSnapshot { fleet_rev: number; at: string; sources: FleetSources; hosts: FleetHost[]; sessions: FleetSession[];
  conductors: Conductor[]; topics: FleetTopic[] }
export interface SessionRead { id: string; said: string | null; said_at: string | null; doing: string | null; as_of: string | null }
export interface SessionsRead { sessions: SessionRead[]; at: string }
export interface LastResponse { text: string; format: string; at: string | null; truncated: boolean }
export interface SessionDetail { session: FleetSession; said: string | null; said_at: string | null; doing: string | null;
  last_response: LastResponse | null; as_of: string | null; at: string }
export interface StewardMember { name: string; host: string; harness: string }
export interface StewardDecision { decision: string; at: string; q_id: string | null; letter: string | null; option: string; by: string; who: string }
export interface StewardDigest { text: string; at: string; truncated: boolean }
export interface StewardDetail { conductor: Conductor; members: StewardMember[]; decisions: StewardDecision[]; digest: StewardDigest | null }
export interface PaneResponse { session_id: string; text: string; captured_at: string; lines: number }
export const STATUS_PRECEDENCE: readonly string[];                   // C3.8's nine, in its order
export function decodeFleetSnapshot(raw: JsonValue, path?: string): FleetSnapshot;
export function decodeSessionsRead(raw: JsonValue, path?: string): SessionsRead;
export function decodeSessionDetail(raw: JsonValue, path?: string): SessionDetail;
export function decodeStewardDetail(raw: JsonValue, path?: string): StewardDetail;
export function decodePane(raw: JsonValue, path?: string): PaneResponse;
export function sameContent(a: FleetSession, b: FleetSession): boolean;   // every field but as_of and last_activity_at; open_items in their order
```

  **What decoding keeps and drops** (C3.7 "Values this build does not know"; C0.2):
  - `fleet_rev`, `at` and the four lists `hosts`, `sessions`, `conductors`, `topics` are required: a snapshot that lacks one, or holds `null` for it, throws `DecodeError`. This client reads no older gateway's fleet.
  - Each element of the four lists, and of `members`, `decisions` and a read's `sessions`, is decoded alone: one that cannot be read is left out and the rest stands. `sources` and each of its four are `null` when missing, `null` or unreadable.
  - A Session whose `id` does not pass `isSessionId`, a Conductor of the role `steward` whose `name` does not pass `isStewardName`, and a Topic whose `channel` does not pass `isChannel` cannot be read, so each is left out: every identifier that later reaches a request's path or `history.state` has passed its pattern here.
  - `status`, `role`, `doorbell`, `by` and `format` are kept as sent, known or not. A `digest` that is missing, `null` or out of its form is `null`, and the detail stands. A `steward` that is missing or `null` is `null`; one that is present and cannot be read makes its Conductor unreadable.
  - A `mail_paused`, a `text_ok` and a `truncated` are a boolean or `null`, read by this file's own reader built on F4's `json`.
  - `decodePane`: `session_id` must pass `isSessionId`; `text` is kept exactly as `JSON.parse` gave it.
  - No `DecodeError`'s message holds a value (F4).
  - `test/support/fleetSamples.ts`:

```ts
export const IDS: { ares: string; positron: string; director: string; steward: string; andoria: string; clio: string };   // "Conventions" gives the six
export const AT = "2026-11-07T22:20:05.000Z";
export function fleetBody(name: "fleet-full" | "fleet-every-word", change?: (raw: { [key: string]: JsonValue }) => void): JsonValue;
export function fleetFull(): FleetSnapshot;                                  // decodeFleetSnapshot(fleetBody("fleet-full"))
export function fleetWords(): FleetSnapshot;                                 // the same of "fleet-every-word"
export function readsBody(ids: readonly string[], at?: string): JsonValue;   // GET /v1/sessions?ids=
export function detailBody(id: string, at?: string): JsonValue;              // GET /v1/sessions/{id}
export function stewardBody(name: string, digest?: boolean): JsonValue;      // GET /v1/stewards/{name}
export function paneBody(sessionId: string, text?: string, capturedAt?: string): JsonValue;
```

  `readsBody` lists, in the order given, each id that `fleet-reads` holds: `{id, said, said_at, doing, as_of}`, its `doing` `null` where the sample marks `idle_work` (C11.9: the on-screen read names no shell, monitor or watcher), its `as_of` the sample's own where the sample has that key and `at` otherwise; `at` is `AT` unless given. `detailBody` is `{session, said, said_at, doing, last_response, as_of, at}`: the session's row from `fleet-full`, else from `fleet-every-word`, the sample's `doing` whatever its kind, and `as_of` as `readsBody` gives it. `stewardBody` is the Conductor of that name from the sample that lists it, the sample's `members` and `decisions`, and `digest` the sample's own when `digest` is `true`, else `null`. `paneBody` is the sample `pane` with `session_id` and `captured_at` (`AT` unless given), and the text given in place of the sample's.

- [ ] **Step 1: Write the failing tests.**

```ts
it("theSnapshotOfC37DecodesWhole", () => {
  const s = fleetFull();
  expect([s.fleet_rev, s.at]).toEqual([12, AT]);
  expect(s.hosts.map((h) => [h.host, h.reachable, h.period_s, h.listed, h.archived, h.mail_paused]))
    .toEqual([["hera", true, 10, 4, 2, false], ["andoria-08", true, 60, 1, 0, null], ["clio", false, 60, 1, 0, null]]);
  expect(s.sessions.map((x) => x.id)).toEqual([IDS.ares, IDS.positron, IDS.director, IDS.steward, IDS.andoria, IDS.clio]);
  expect(s.sessions[0]).toEqual({ id: IDS.ares, host: "hera", title: "ares-pipeline", tool: "claude", group: "my-sessions", positron: false,
    role: null, conductor: null, status: "needs_you", reason: { code: "waiting_on_you", text: "1 waiting on you" },
    as_of: "2026-11-07T22:20:01.000Z", last_activity_at: "2026-11-07T22:08:10.000Z", open_items: ["qna:2b3b5c56de32"], chat_id: null });
  expect(s.conductors[1]!.steward!.status).toEqual({ at: "2026-11-07T22:11:00.000Z", tick: 15, open: 6, active: 2, waiting_john: 1,
    last_post_at: "2026-11-07T22:00:12.000Z", doorbell: "ok" });
  expect(s.topics.map((t) => [t.channel, t.posts_7d, t.subscribers.length, t.steward])).toEqual([["fleet", 3, 0, null], ["nix-config", 12, 3, "nix-steward"]]);
  expect(s.sources.channels).toEqual({ period_s: 60, as_of: "2026-11-07T22:19:31.000Z", truncated: false });
  expect(s.sources.mail_doctor!.truncated).toBeNull();
});
it("aRowThisBuildCannotReadIsLeftOut", () => {
  const s = decodeFleetSnapshot(fleetBody("fleet-full", (raw) => {
    const sessions = raw.sessions as { [k: string]: JsonValue }[];
    sessions[1]!.positron = "yes";                       // no boolean: the Positron session's row cannot be read
    sessions[4]!.id = "../../v1/pair";                   // no session id: never an identifier of this client's
    (raw.topics as { [k: string]: JsonValue }[])[0]!.channel = "Dev Fleet";
    (raw.hosts as JsonValue[]).push({ host: "nyx" });    // a Host with nothing else
  }));
  expect(s.sessions.map((x) => x.id)).toEqual([IDS.ares, IDS.director, IDS.steward, IDS.clio]);
  expect(s.topics.map((t) => t.channel)).toEqual(["nix-config"]);
  expect(s.hosts.map((h) => h.host)).toEqual(["hera", "andoria-08", "clio"]);
});
it("anOlderGatewaysFleetDoesNotDecode", () => {
  let thrown: unknown; try { decodeFleetSnapshot(parseJson(fixture("fleet-slice1"))); } catch (e) { thrown = e; }
  expect(thrown).toBeInstanceOf(DecodeError);                // the sample holds fleet_rev, at and conductors alone
  expect((thrown as DecodeError).kind).toBe("keyNotFound");
  expect(["hosts", "sessions", "topics"]).toContain((thrown as DecodeError).path);
});
it("aValueOutsideTheListsIsKeptAsSent", () => {
  const s = fleetWords();
  expect(s.sessions.find((x) => x.title === "w-new")!.status).toBe("napping");
  expect(s.sessions.find((x) => x.title === "w-new")!.reason).toEqual({ code: "napping", text: "napping until 15:00" });
});
it("aSessionsContentIsEveryFieldButItsTwoAges", () => {
  const a = fleetFull().sessions[0]!;
  expect(sameContent(a, { ...a, as_of: AT, last_activity_at: null })).toBe(true);
  for (const change of [{ status: "idle" }, { reason: { code: "at_prompt", text: "at its prompt" } }, { title: "x" }, { open_items: [] },
                        { chat_id: "chat:" + IDS.ares }, { positron: true }, { role: "conductor" }, { host: "clio" }] as Partial<FleetSession>[])
    expect(sameContent(a, { ...a, ...change }), JSON.stringify(change)).toBe(false);
});
it("theThreeReadsAndThePaneDecodeAsServed", () => {
  const reads = decodeSessionsRead(readsBody([IDS.andoria, IDS.ares, IDS.steward]));
  expect(reads.at).toBe(AT);
  expect(reads.sessions.map((r) => [r.id, r.doing])).toEqual([[IDS.andoria, "workflow ledger-check 3/5 \u00B7 6m12s"], [IDS.ares, null], [IDS.steward, null]]);
  const detail = decodeSessionDetail(detailBody(IDS.steward));
  expect([detail.session.id, detail.doing, detail.last_response!.format, detail.last_response!.truncated]).toEqual([IDS.steward, "watcher armed", "markdown", false]);
  const steward = decodeStewardDetail(stewardBody("nix-steward", true));
  expect(steward.members).toEqual([{ name: "nix-1", host: "hera", harness: "claude" }, { name: "ares-1", host: "andoria-08", harness: "claude" }]);
  expect(steward.decisions.map((d) => [d.decision, d.q_id, d.letter, d.by])).toEqual([["D-7", "nix-4", "A", "john"], ["D-6", null, null, "default"]]);
  expect(steward.digest).toEqual({ text: "# Digest\n\n- nix-4 is open: pin or float.\n- Two workers idle.", at: "2026-11-07T22:00:00.000Z", truncated: false });
  expect(decodeStewardDetail(stewardBody("nix-steward")).digest).toBeNull();
  expect(decodePane(paneBody(IDS.ares))).toEqual({ session_id: IDS.ares, text: "$ make test\nok  42 tests", captured_at: AT, lines: 2 });
});
it("aDecodingErrorOfTheFleetNamesNoValue", () => {
  const raw = fleetBody("fleet-full", (r) => { r.at = "SECRET TITLE"; });
  let thrown: unknown; try { decodeFleetSnapshot(raw, "fleet"); } catch (e) { thrown = e; }
  expect((thrown as DecodeError).message).toBe("dataCorrupted at fleet.at");
  expect(String(thrown)).not.toContain("SECRET");
});
```

Translate also, from `FleetWireContractTests.swift`: `theFleetOfEveryWordIsOneTheGatewayServes`, `valuesANewerGatewayAdds`, `theFrameIsARevisionAndATime` (on F9's `decodeFleetFrame`), `theReadsDecodeC37sExamples` (the two JSON examples of C3.7, typed into the test as they stand in the contracts, with their 2026-11-12 dates), `aDigestOutOfItsFormReadsAsNoDigest`, `aConductorWhoseSessionIsArchivedReadsNotRunning`, `aTimeTheGatewayDoesNotKeepIsNullAndItsRowIsWhole`, `theThreeReadsKeepTheirShape`, `theListedValuesKeepTheirWireStrings`; and `WireModelsContractTests.thePaneAndTheFleetKeepEveryField`.

- [ ] **Step 2: Run** `npm test -- test/core/wire/fleet.test.ts`. Expected: FAIL (the module does not exist).

- [ ] **Step 3: Implement** `fleetSamples.ts`, then `fleet.ts` to the Produces block and to `Fleet.swift`'s comments. Which key is required and which may be `null` is the type's: a `T | null` reads a missing key as `null`, anything else is required.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger.** `FleetWireContractTests.swift`: `done`; the note names `anOlderGatewaysFleetReadsNilNotEmpty` as changed by this plan's reading (it throws here: `anOlderGatewaysFleetDoesNotDecode`), `everyTypeIsBuiltFromEveryFieldOutsideTheModule` as without a counterpart (a wire type is a plain object), and `noTypeOfTheFleetCanBeStored` as held by Task 1's `noModuleOfTheFleetReachesAStore` and Task 19's store test. `WireModelsContractTests.swift`: `thePaneAndTheFleetKeepEveryField` taken. `SideModelsTests.swift`: begun as `part`, `conductorsAndReviews`' conductors taken here, its reviews owed by W5.

- [ ] **Step 6: Commit**: subject `web: the fleet on the wire: the snapshot row by row, the three reads and the pane, each identifier checked at the decoder`; paths `web/src/core/wire/fleet.ts web/test/support/fleetSamples.ts web/test/core/wire/fleet.test.ts web/test/PORT-LEDGER.md`.

### Task 3: The fleet's calls (C3.2, C3.4, C3.7)

**Files:**
- Modify: `src/core/net/endpoints.ts`
- Test: `test/core/net/fleetEndpoints.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** of `Net/Endpoints.swift` the calls `fleet`, `sessions`, `session`, `steward`, `pane`, `digest` and `openChat(session:)`.

**Interfaces:**
- Consumes: `Endpoint<R>`, `QueryItem` (F14); `encodeQuery` (F10); `canonicalBytes` (F6); the decoders of Task 2; `HoldAccepted`, `decodeHoldAccepted`, `ChatOpened`, `decodeChatOpened` (W2-2); `isSessionId`, `isStewardName` (F4).
- Produces, each signed `sig`, with `journal` `null`:

```ts
export const SESSIONS_LIMIT = 50;
export function fleet(): Endpoint<FleetSnapshot>;                                     // GET /v1/fleet
export function sessionsRead(ids: readonly string[]): Endpoint<SessionsRead>;         // GET /v1/sessions?ids=a,b ; RangeError for none or more than 50
export function sessionDetail(sessionId: string): Endpoint<SessionDetail>;            // GET /v1/sessions/{id}
export function stewardDetail(name: string, digest: boolean): Endpoint<StewardDetail>; // GET /v1/stewards/{name} ; the query digest=1 only when asked
export function pane(sessionId: string): Endpoint<PaneResponse>;                      // GET /v1/sessions/{id}/pane
export function typeDigest(name: string, holdMs: number): Endpoint<HoldAccepted>;     // POST /v1/stewards/{name}/digest with {"hold_ms"}
export function openSessionChat(sessionId: string): Endpoint<ChatOpened>;             // POST /v1/chats with {"session"}
```

  A session id put into a path, a query or a body must pass `isSessionId`, and a steward's name `isStewardName`, else the function throws a `RangeError`: nothing reaches a request's target unchecked.

- [ ] **Step 1: Write the failing test.** With `text = (e: Endpoint<unknown>) => new TextDecoder().decode(canonicalBytes(e.body))`:

```ts
it("theFleetsCallsAreC37s", () => {
  expect([fleet().method, fleet().path, fleet().query, fleet().body, fleet().signWith, fleet().journal]).toEqual(["GET", "/v1/fleet", [], null, "sig", null]);
  const rows = sessionsRead([IDS.andoria, IDS.ares]);
  expect([rows.method, rows.path, encodeQuery(rows.query)]).toEqual(["GET", "/v1/sessions", "ids=" + IDS.andoria + "," + IDS.ares]);
  expect(sessionDetail(IDS.ares).path).toBe("/v1/sessions/" + IDS.ares);
  expect([stewardDetail("nix-steward", false).path, stewardDetail("nix-steward", false).query]).toEqual(["/v1/stewards/nix-steward", []]);
  expect(encodeQuery(stewardDetail("nix-steward", true).query)).toBe("digest=1");
  expect([pane(IDS.ares).method, pane(IDS.ares).path]).toEqual(["GET", "/v1/sessions/" + IDS.ares + "/pane"]);
  expect([typeDigest("nix-steward", 3000).method, typeDigest("nix-steward", 3000).path, text(typeDigest("nix-steward", 3000))])
    .toEqual(["POST", "/v1/stewards/nix-steward/digest", '{"hold_ms":3000}']);
  expect([openSessionChat(IDS.ares).method, openSessionChat(IDS.ares).path, text(openSessionChat(IDS.ares))])
    .toEqual(["POST", "/v1/chats", '{"session":"' + IDS.ares + '"}']);
});
it("noCallOfTheFleetTakesAnIdentifierOutOfItsForm", () => {
  expect(() => sessionsRead([])).toThrow(RangeError);
  expect(() => sessionsRead(Array.from({ length: 51 }, (_, i) => "a".repeat(8) + "-" + String(1794000000 + i)))).toThrow(RangeError);
  expect(sessionsRead(Array.from({ length: 50 }, (_, i) => "a".repeat(8) + "-" + String(1794000000 + i))).query[0]![1].split(",")).toHaveLength(50);
  for (const bad of ["../x", "ares pipeline", "0A1B2C3D-1794000000", "", IDS.ares + "/pane"]) {
    expect(() => sessionDetail(bad), bad).toThrow(RangeError);
    expect(() => pane(bad), bad).toThrow(RangeError);
    expect(() => openSessionChat(bad), bad).toThrow(RangeError);
    expect(() => sessionsRead([IDS.ares, bad]), bad).toThrow(RangeError);
  }
  for (const bad of ["Nix Steward", "../x", "", "nix-steward?digest=1"]) {
    expect(() => stewardDetail(bad, false), bad).toThrow(RangeError);
    expect(() => typeDigest(bad, 0), bad).toThrow(RangeError);
  }
});
it("eachCallDecodesItsOwnAnswer", () => {
  expect(fleet().decode(fleetBody("fleet-full")).fleet_rev).toBe(12);
  expect(sessionsRead([IDS.ares]).decode(readsBody([IDS.ares])).sessions[0]!.id).toBe(IDS.ares);
  expect(pane(IDS.ares).decode(paneBody(IDS.ares)).lines).toBe(2);
  expect(openSessionChat(IDS.ares).decode({ chat_id: "chat:" + IDS.ares, created: false })).toEqual({ chat_id: "chat:" + IDS.ares, created: false });
});
```

Translate `GatewayClientContractTests.everyCallOfC31`, its rows for these seven calls, and `SessionChatContractTests.anyListedSessionOpensItsChat`'s request (its body and path; the flow around it is Task 15's).

- [ ] **Step 2: Run** `npm test -- test/core/net/fleetEndpoints.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the seven functions. Where `endpoints.ts` already exports a function that builds `POST /v1/chats` with `{"session"}` under another name (the chat's plan names it `startChat`), `openSessionChat` is `export const openSessionChat = <that function>;` and the test stands as written; if that function does not refuse an id out of `isSessionId`, it gains the check here.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger.** `GatewayClientContractTests.swift`: `everyCallOfC31` now holds these seven calls. `FleetFakeGatewayTests.swift`: `none`: all thirteen test Swift's stand-in for the gateway, whose place the development gateway takes (7.2); the note names `theManifestsItemsKeepTheirDigests` as held by F8's `everyWireSampleHasTheDigestItCarries`, whose list has `fleet-chat` and `fleet-notice-stall`, and `anOlderGatewayAnswersTheThreeReadsNotFound` as an older gateway's.

- [ ] **Step 6: Commit**: subject `web: the fleet's seven calls, each identifier checked before it reaches a target`; paths `web/src/core/net/endpoints.ts web/test/core/net/fleetEndpoints.test.ts web/test/PORT-LEDGER.md`.

### Task 4: The lines this plan composes

**Files:**
- Modify: `src/core/lines.ts`
- Test: `test/core/lines.test.ts` (additions)
- Modify: `test/PORT-LEDGER.md`

**Ports:** the members of `Lines.swift` that Appendix A names, letter for letter (its sections "Phase 2B: the dashboard", "The pane", "The conductors" and "The iPad's columns and windows").

**Interfaces:**
- Consumes: the earlier plans' `lines.ts` (F5, W2-3).
- Produces: every member of Appendix A, under the name and with the parameters the appendix gives. A parameter that Swift types as an optional is `T | null` here; a status, a role and a `by` are plain strings.

- [ ] **Step 1: Write the failing test.** One table for the constants of Appendix A, each row a member and its exact text; and, as given:

```ts
it("the fleet's words and marks", () => {
  expect(["unreachable", "needs_you", "error", "limited", "paused", "stale", "working", "idle", "stopped", "napping", "", "Idle"].map(L.fleetWord))
    .toEqual(["Unreachable", "Needs you", "Error", "Limited", "Paused", "Stale", "Working", "Idle", "Stopped", null, null, null]);
  expect(["director", "steward", "conductor", "boss"].map(L.roleMark)).toEqual(["director", "steward", "conductor", null]);
});
it("the fleet's header, sections and rows", () => {
  expect([L.fleetHostCount("hera", 43), L.fleetRemotes(13), L.mailPaused("hera", null), L.mailPaused("hera", "14:05")])
    .toEqual(["hera 43", "remotes 13", "mail paused on hera", "mail paused on hera as of 14:05"]);
  expect(["channels", "mail_doctor", "session_output", "scanner"].map(L.fleetSourceFailed)).toEqual(["Topics unreadable: agent-mail channels failed",
    "Mail pause unknown: agent-mail doctor failed", "Last responses unreadable: agent-deck session output failed", null]);
  expect([L.needsYou(3), L.sessionsOn("hera"), L.archived(2), L.hostUnreachableSince("12:14"), L.stoppedGroup(21), L.asOf("14:02")])
    .toEqual(["Needs you 3", "Sessions \u00B7 hera", "2 archived", "unreachable since 12:14", "Stopped 21 \u203A", "as of 14:02"]);
  expect([L.doing("workflow: ledger-check \u00B7 3/5 \u00B7 6m12s"), L.said("Pushed a59751f", "14:02"), L.said("Pushed a59751f", null)])
    .toEqual(["doing: workflow: ledger-check \u00B7 3/5 \u00B7 6m12s", 'said 14:02 "Pushed a59751f"', 'said "Pushed a59751f"']);
  expect([L.plus("nix-config"), L.stewardLine(15, 6, 2, "20m"), L.stewardLine(15, 0, 0, null), L.directorLine(true, "40 s"), L.directorLine(true, null), L.directorLine(false, "40 s")])
    .toEqual(["+nix-config", "tick 15 \u00B7 open 6 \u00B7 active 2 \u00B7 last post 20m ago", "tick 15 \u00B7 open 0 \u00B7 active 0 \u00B7 last post none",
              "running \u00B7 last scan 40 s ago", "running", "not running"]);
  expect([L.posts(1), L.posts(12), L.lastPost("18:48Z"), L.lastPost(null), L.members(1), L.members(0)])
    .toEqual(["1 post in 7 days", "12 posts in 7 days", "last 18:48Z", "last post none", "1 member", "0 members"]);
});
it("the details' lines", () => {
  expect([L.lastResponse("14:08"), L.lastResponse(null), L.stewardNamed("nix-steward"), L.member("nix-1", "hera", "claude"), L.digestHeld("nix-steward")])
    .toEqual(["Last response 14:08", "Last response", "Steward nix-steward", "nix-1 \u00B7 hera \u00B7 claude", "Digest \u00B7 nix-steward \u00B7 Undo"]);
  const who = "John, in my session (pane, Discord or app, not distinguishable)";
  expect(L.decision("D-7", "21:40Z", "nix-4", "A", "john", who)).toBe("D-7 21:40Z \u00B7 nix-4 A \u00B7 by John");
  expect(L.decision("D-6", "19:05Z", null, null, "default", "steward default after 30 min")).toBe("D-6 19:05Z \u00B7 by steward default");
  expect(L.decision("D-5", "18:00Z", "nix-3", null, "worker", "nix-1")).toBe("D-5 18:00Z \u00B7 nix-3 \u00B7 by a worker");
  expect(L.decision("D-4", "17:00Z", null, "B", "other", "ares-1 (relayed)")).toBe("D-4 17:00Z \u00B7 by ares-1 (relayed)");
  expect(L.decision("D-3", "16:00Z", "nix-2", "C", "committee", "the committee")).toBe("D-3 16:00Z \u00B7 nix-2 C \u00B7 by the committee");
  expect([L.hmZ(1794090005123), L.hmZ(1794096000000)]).toEqual(["22:20Z", "00:00Z"]);
});
it("the rows as a screen reader says them", () => {
  expect(L.fleetRowSpoken("Needs you", "ares-pipeline", "hera", "1 waiting on you", null, "11 minutes ago", ['said 14:08 "x"']))
    .toBe('Needs you, ares-pipeline, on hera, 1 waiting on you, 11 minutes ago. said 14:08 "x"');
  expect(L.fleetRowSpoken(null, "w-new", "hera", "napping until 15:00", "conductor", null, [])).toBe("w-new, on hera, napping until 15:00, conductor");
  expect(L.conductorRowSpoken("nix-steward", "+nix-config", "Needs you", "1 waiting on you", "tick 15", "as of 14:20")).toBe("nix-steward, +nix-config, Needs you, 1 waiting on you. tick 15. as of 14:20");
  expect(L.conductorRowSpoken("quiet-steward", "+quiet", null, null, "not running", null)).toBe("quiet-steward, +quiet. not running");
  expect(L.topicRowSpoken("+fleet", "3 posts in 7 days", null)).toBe("+fleet. 3 posts in 7 days");
});
```

Translate all ten tests of `FleetLinesTests.swift` (`theNineWordsAreC38s`, `agesAreC1110s` on W2-4's `ageShortSeconds` and `ageWithin`, `theHeadersAndTheSectionsLines`, `theRowsLines`, `theDetailsLines`, `anAgeIsNeverNegative`, `theAgesFromTwoMomentsReadAsBefore`, `aValueThisBuildDoesNotKnowHasNoWordAndNoMark`, `aDecisionWithALetterAndNoQuestionNamesNeither`, `theSpokenRows`), and the rows of `SideScreenLinesTests.appendixALinesOfTheSideScreens` that name a member of this task.

- [ ] **Step 2: Run** `npm test -- test/core/lines.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement** the members, each with a one-line comment naming its source as Appendix A does. `mailPaused(host, asOf)` is Swift's two functions of that name as one. `decision`'s question is `{q_id} {letter}`, the q-id alone without a letter, and nothing without a q-id; its last part is by `by`: `john`, `default`, `worker`, and for `other` and any value outside the list, `by {who}`.

- [ ] **Step 4: Run.** PASS; `npm test` (the ASCII and copy scans pass with the escapes; Task 1's `status-word` scan passes, since the nine words stand in `lines.ts` alone).

- [ ] **Step 5: Ledger.** `FleetLinesTests.swift`: `done`. `SideScreenLinesTests.swift`: `part`: `appendixALinesOfTheSideScreens` taken for the pane's and the fleet's members; `aConductorsLine` without a counterpart (the line of an older gateway's list); `theKeysStorage`, `theHealthViewsValues`, `theRostersLines`, `theSettingsWords` owed by W5; `theControlsWords`, `theRowsMenusAndEscapesWordsAreLinesMembers` and `theRowsTitleDimmedLineAndSpokenWordsAreLinesMembers` W2's where W2 took them, else owed by W7.

- [ ] **Step 6: Commit**: subject `web: the dashboard's lines, each from C11.10, the design or Lines.swift`; paths `web/src/core/lines.ts web/test/core/lines.test.ts web/test/PORT-LEDGER.md`.

### Task 5: The two clocks, and grey (C3.7, S10.4)

**Files:**
- Create: `src/core/side/shown.ts`, `src/core/side/clock.ts`
- Test: `test/core/side/clock.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `FleetShown` of `Side/FleetModel.swift`; `FleetClock` and `FleetGrey` of `Side/FleetPresentation.swift`.

**Interfaces:**
- Consumes: `FleetHost`, `FleetSession`, `FleetSource` (Task 2); `parseWireTime` (F4); `asOf` (Task 4), `hm` (F5).
- Produces:
  - `shown.ts`: `export type FleetShown = { type: "fleet" } | { type: "session"; id: string } | { type: "steward"; name: string } | { type: "topic"; channel: string }`; `export function shownKey(what: FleetShown): string` (`fleet`, `session:<id>`, `steward:<name>`, `topic:<channel>`: the key every map and count of this plan uses for a shown screen).
  - `clock.ts`:

```ts
export interface FleetClock { atMs: number; readAtMs: number; nowMs: number }   // the snapshot's `at`, hera's; the device's clock at the read; the device's clock now
export const OLD_AFTER_MS = 90_000;
export function clockRan(clock: FleetClock): number;                    // max(0, nowMs - readAtMs)
export function secondsSince(clock: FleetClock, momentMs: number): number;   // floor(max(0, atMs - momentMs + ran) / 1000)
export function clockOld(clock: FleetClock): boolean;                   // ran > 90,000
export function isGrey(asOf: string | null, periodS: number, at: string): boolean;   // no read, or at more than three periods after it
export function readIsGrey(asOf: string | null, at: string): boolean;   // at more than 180 s after asOf; never without one
export function heldIsGrey(readAt: string, at: string): boolean;        // at more than 90 s after readAt
export const UNLISTED_HOST_PERIOD_S = 60;
export interface Reading { grey: boolean; asOf: string | null; stampMs: number | null }   // asOf: the line `as of {time}`; both null while not grey
export function readingOf(asOf: string | null, periodS: number, clock: FleetClock, timeZone: string): Reading;
export function readingWith(a: Reading, b: Reading): Reading;           // grey when either is; as of the earlier stamp that greys
export function hostIsDown(host: FleetHost | null): boolean;            // the snapshot lists it with reachable false
export function sessionReading(session: FleetSession, host: FleetHost | null, clock: FleetClock, timeZone: string): Reading;
export function sourceReading(source: FleetSource | null, clock: FleetClock, timeZone: string): Reading;
```

  The two clocks are never compared with each other: a stamp of hera's is aged against `at`, hera's too, and the device adds only what its own clock has counted since the read. `readingOf` is grey when `clockOld` or `isGrey`; while grey its `asOf` is `asOf(hm(<the source's as_of>, timeZone))` and `null` for a source never read. `sessionReading` is `readingOf` by the host's `period_s`, 60 for a host the snapshot does not list; and for a session whose host is down it is grey whatever the listing's age, reading `as of` that listing. `sourceReading` of `null` is grey with nothing to read.

- [ ] **Step 1: Write the failing tests.**

```ts
it("greyIsMoreThanThreePeriodsOrNoRead", () => {
  expect(isGrey("2026-11-07T22:19:35.000Z", 10, AT)).toBe(false);          // 30 s: three periods exactly
  expect(isGrey("2026-11-07T22:19:34.999Z", 10, AT)).toBe(true);
  expect(isGrey(null, 10, AT)).toBe(true);
  expect([readIsGrey("2026-11-07T22:17:05.000Z", AT), readIsGrey("2026-11-07T22:17:04.999Z", AT), readIsGrey(null, AT)]).toEqual([false, true, false]);
  expect([heldIsGrey("2026-11-07T22:18:35.000Z", AT), heldIsGrey("2026-11-07T22:18:34.999Z", AT)]).toEqual([false, true]);
});
it("aDeviceClockHoursOffNeitherGreysNorAges", () => {
  const clock = { atMs: T0, readAtMs: T0 + 7 * 3_600_000, nowMs: T0 + 7 * 3_600_000 + 61_500 };   // a device seven hours ahead of hera
  expect(clockRan(clock)).toBe(61_500);
  expect(secondsSince(clock, T0 - 715_000)).toBe(776);
  expect(secondsSince(clock, T0 + 3_600_000)).toBe(0);                      // a moment still ahead is no time ago
  expect(clockOld(clock)).toBe(false);
  expect(clockRan({ ...clock, nowMs: clock.readAtMs - 5_000 })).toBe(0);    // a clock set back has run no time
});
it("aSnapshotReadNinetySecondsAgoGreysEverything", () => {
  const fresh = { atMs: T0, readAtMs: T0, nowMs: T0 + 90_000 }, old = { ...fresh, nowMs: T0 + 90_001 };
  expect([clockOld(fresh), clockOld(old)]).toEqual([false, true]);
  const hera = fleetFull().hosts[0]!, ares = fleetFull().sessions[0]!;
  expect(sessionReading(ares, hera, fresh, "America/Los_Angeles")).toEqual({ grey: false, asOf: null, stampMs: null });
  expect(sessionReading(ares, hera, old, "America/Los_Angeles")).toEqual({ grey: true, asOf: "as of 14:20", stampMs: T0 - 4_000 });
  expect(sourceReading(fleetFull().sources.channels, old, "America/Los_Angeles").grey).toBe(true);
  expect(sourceReading(null, fresh, "America/Los_Angeles")).toEqual({ grey: true, asOf: null, stampMs: null });
});
it("aSessionOfAnUnreachableHostIsGreyAtOnce", () => {
  const s = fleetFull(), now = { atMs: T0, readAtMs: T0, nowMs: T0 };
  expect(sessionReading(s.sessions[5]!, s.hosts[2]!, now, "America/Los_Angeles")).toMatchObject({ grey: true, asOf: "as of 12:13" });
  const justDown = { ...s.hosts[1]!, reachable: false };                    // andoria-08, listed 53 s ago, now marked unreachable
  expect(sessionReading(s.sessions[4]!, justDown, now, "America/Los_Angeles")).toMatchObject({ grey: true, asOf: "as of 14:19" });
  expect(sessionReading(s.sessions[4]!, s.hosts[1]!, now, "America/Los_Angeles").grey).toBe(false);
  expect(sessionReading(s.sessions[4]!, null, now, "America/Los_Angeles").grey).toBe(false);       // no Host row: a remote's 60 s
  expect([hostIsDown(null), hostIsDown(s.hosts[0]!), hostIsDown(s.hosts[2]!)]).toEqual([false, false, true]);
});
it("aRowOfTwoSourcesIsAsOfTheEarlierOneThatGreysIt", () => {
  const a = { grey: true, asOf: "as of 14:19", stampMs: T0 - 60_000 }, b = { grey: true, asOf: "as of 12:13", stampMs: T0 - 7_600_000 };
  expect(readingWith(a, b)).toEqual(b);
  expect(readingWith(a, { grey: false, asOf: null, stampMs: null })).toEqual(a);
  expect(readingWith({ grey: true, asOf: null, stampMs: null }, { grey: false, asOf: null, stampMs: null })).toEqual({ grey: true, asOf: null, stampMs: null });
});
it("aShownScreenHasOneKey", () => {
  expect([{ type: "fleet" }, { type: "session", id: IDS.ares }, { type: "steward", name: "nix-steward" }, { type: "topic", channel: "nix-config" }].map((w) => shownKey(w as FleetShown)))
    .toEqual(["fleet", "session:" + IDS.ares, "steward:nix-steward", "topic:nix-config"]);
});
```

Translate also `FleetPresentationTests.theClockCountsFromTheSnapshotsAt`.

- [ ] **Step 2: Run** `npm test -- test/core/side/clock.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the two modules. Every comparison is between two numbers of milliseconds got by `parseWireTime`, which never gives `null` for a decoded timestamp.

- [ ] **Step 4: Run.** PASS.

- [ ] **Step 5: Ledger.** `FleetPresentationTests.swift`: begun as `part`, naming `greyIsMoreThanThreePeriodsOrNoRead` and `theClockCountsFromTheSnapshotsAt` taken, and the clock's half of `aDeviceClockHoursOffNeitherGreysNorAges` and `aSnapshotReadNinetySecondsAgoGreysEverything`; the rest owed by Tasks 7 and 8.

- [ ] **Step 6: Commit**: subject `web: the fleet's two clocks and C3.7's grey, judged between hera's own stamps`; paths `web/src/core/side/shown.ts web/src/core/side/clock.ts web/test/core/side/clock.test.ts web/test/PORT-LEDGER.md`.

### Task 6: The sections, the sorts, the search, and the rows the keys move over (S10.1, S11)

**Files:**
- Create: `src/core/side/sections.ts`
- Test: `test/core/side/sections.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Side/FleetSections.swift` less `FleetKeyTarget` and `keyTarget(of:)`, which are Task 13's.

**Interfaces:**
- Consumes: `FleetSnapshot`, `FleetSession`, `FleetHost`, `Conductor`, `FleetTopic`, `STATUS_PRECEDENCE` (Task 2); `FleetShown` (Task 5); `fleetWord`, `status`, `sortHost`, `sortLastActivity` (Task 4); `StreamKey` (W2-5); `Layout` (F19); `fleetFull`, `fleetWords`, `IDS` (Task 2).
- Produces:

```ts
export interface HostSection { name: string; host: FleetHost | null; sessions: FleetSession[]; stopped: FleetSession[] }
export interface FleetSections { needsYou: FleetSession[]; conductors: Conductor[]; topics: FleetTopic[]; hosts: HostSection[] }
export function makeSections(snapshot: FleetSnapshot): FleetSections;
export function others(sections: FleetSections): FleetSession[];            // every host's sessions, then its stopped, in the hosts' order
export function matching(sections: FleetSections, query: string): FleetSections;
export type FleetSort = "host" | "status" | "lastActivity";
export const FLEET_SORTS: readonly FleetSort[];                             // host, status, lastActivity
export function sortTitle(sort: FleetSort): string;                         // Host, Status, Last activity
export function sortOffered(layout: Layout): boolean;                       // every layout but "one"
export function sorted(sort: FleetSort, sessions: readonly FleetSession[]): FleetSession[];
export function run(sections: FleetSections, sort: FleetSort): FleetSession[] | null;       // null for "host"
export function sessionsDrawn(sections: FleetSections, sort: FleetSort): FleetSession[];    // needsYou, then run(sort) or others
export type FleetRowTarget = { type: "session"; id: string } | { type: "steward"; name: string } | { type: "topic"; channel: string };
export function targetOf(conductor: Conductor): FleetRowTarget | null;
export function sameTarget(a: FleetRowTarget | null, b: FleetRowTarget | null): boolean;
export function keyRows(sections: FleetSections, sort: FleetSort, openGroups: ReadonlySet<string>): FleetRowTarget[];
export function keyRowTarget(rows: readonly FleetRowTarget[], key: StreamKey, selected: FleetRowTarget | null): FleetRowTarget | null;
export function chatAndPane(rows: readonly FleetRowTarget[], selected: FleetRowTarget | null, shown: FleetShown | null): FleetShown | null;
```

  **The rules** (C3.7 "The app's sections"; `FleetSections.swift`'s comments are the detail):
  - **Needs you**: every Session whose `status` is `needs_you`, the one longest without activity first, those with no `last_activity_at` last, ties in the snapshot's order. **Under a host**: every other Session that no Conductor's `session_id` names, by its `host`, those whose `status` is `stopped` apart. One section for each Host in `hosts`' order, a host with nothing to show included; then one for each host that such a session names and no Host row lists, in the order their first sessions come, with `host` `null`.
  - **`matching`**: the query trimmed of white space, compared without regard to case. A session is kept by its title (its id when it has none), its host and its word (`fleetWord`); a conductor by its name and its topic; a topic by its channel. No reason, said line or purpose is searched. A host's section in which nothing is kept is left out; an empty query keeps everything.
  - **`sorted`**: `host` keeps the given order; `status` is C3.8's precedence, a status outside the nine after `idle` and before `stopped`; `lastActivity` is the newest first, a session with none last. A tie keeps the given order.
  - **`targetOf`**: a steward's Conductor opens the steward, with or without a session; any other opens its session, and nothing without one.
  - **`keyRows`**: Needs you; the conductors whose rows open something; the topics; then the sessions under the hosts, by host with a host's stopped ones only while `openGroups` holds its name, or as `run(sort)`'s one run. A target drawn twice is there once, at its first place.
  - **`keyRowTarget`**: `open` gives the selected row, `next` the one after it, `previous` the one before; the first row while none is selected or the selected one is not drawn; `null` past either end and with no row.
  - **`chatAndPane`** (what C and P act on): the session or the steward that `shown` is, whatever is selected; else the selected row when it is a session's and is drawn; else `null`.

- [ ] **Step 1: Write the failing tests.**

```ts
it("theSectionsAreC37s", () => {
  const s = makeSections(fleetFull());
  expect(s.needsYou.map((x) => x.id)).toEqual([IDS.ares, IDS.steward]);                 // 14:08 before 14:11
  expect(s.conductors.map((c) => c.name)).toEqual(["director", "nix-steward"]);
  expect(s.topics.map((t) => t.channel)).toEqual(["fleet", "nix-config"]);
  expect(s.hosts.map((h) => [h.name, h.sessions.map((x) => x.id), h.stopped.length]))
    .toEqual([["hera", [IDS.positron], 0], ["andoria-08", [IDS.andoria], 0], ["clio", [IDS.clio], 0]]);
});
it("theFleetOfEveryWordStandsUnderItsHostWithItsStoppedOnesApart", () => {
  const s = makeSections(fleetWords());
  expect(s.needsYou.map((x) => x.title)).toEqual(["w-needs"]);
  expect(s.hosts[0]!.sessions.map((x) => x.title)).toEqual(["w-error", "w-limited", "w-paused", "w-stale", "w-working", "w-idle", "w-ops", "w-new"]);
  expect(s.hosts[0]!.stopped.map((x) => x.title)).toEqual(["w-stopped", "w-queued"]);
  expect(sorted("status", others(s)).map((x) => x.title))
    .toEqual(["w-far", "w-error", "w-limited", "w-paused", "w-stale", "w-working", "w-idle", "w-ops", "w-new", "w-stopped", "w-queued"]);
});
it("theSortsAndTheSearch", () => {
  const s = makeSections(fleetFull());
  expect(FLEET_SORTS.map(sortTitle)).toEqual(["Host", "Status", "Last activity"]);
  expect(run(s, "host")).toBeNull();
  expect(run(s, "status")!.map((x) => x.id)).toEqual([IDS.clio, IDS.positron, IDS.andoria]);
  expect(run(s, "lastActivity")!.map((x) => x.id)).toEqual([IDS.positron, IDS.andoria, IDS.clio]);
  expect(sessionsDrawn(s, "host").map((x) => x.id)).toEqual([IDS.ares, IDS.steward, IDS.positron, IDS.andoria, IDS.clio]);
  const nix = matching(s, "  NIX ");
  expect([nix.needsYou.map((x) => x.id), nix.conductors.map((c) => c.name), nix.topics.map((t) => t.channel), nix.hosts]).toEqual([[IDS.steward], ["nix-steward"], ["nix-config"], []]);
  const working = matching(s, "working");                                               // by the word, and by no reason
  expect([working.needsYou, working.conductors, working.hosts.map((h) => h.name)]).toEqual([[], [], ["hera", "andoria-08"]]);
  expect(matching(s, "waiting on you").needsYou).toEqual([]);
  expect(matching(s, "   ")).toEqual(s);
});
it("theKeysMoveOverTheRowsDrawn", () => {
  const rows = keyRows(makeSections(fleetFull()), "host", new Set());
  expect(rows).toEqual([{ type: "session", id: IDS.ares }, { type: "session", id: IDS.steward }, { type: "session", id: IDS.director },
    { type: "steward", name: "nix-steward" }, { type: "topic", channel: "fleet" }, { type: "topic", channel: "nix-config" },
    { type: "session", id: IDS.positron }, { type: "session", id: IDS.andoria }, { type: "session", id: IDS.clio }]);
  expect(keyRowTarget(rows, "next", null)).toEqual(rows[0]);
  expect(keyRowTarget(rows, "next", rows[0]!)).toEqual(rows[1]);
  expect(keyRowTarget(rows, "previous", rows[0]!)).toBeNull();
  expect(keyRowTarget(rows, "next", rows[8]!)).toBeNull();
  expect(keyRowTarget(rows, "open", rows[3]!)).toEqual(rows[3]);
  expect(keyRowTarget(rows, "next", { type: "topic", channel: "gone" })).toEqual(rows[0]);
  expect(keyRowTarget([], "next", null)).toBeNull();
});
it("aStoppedGroupsRowsAreKeyedOnlyWhileItIsOpen", () => {
  const w = makeSections(fleetWords());
  const titles = (open: string[]) => keyRows(w, "host", new Set(open)).filter((r) => r.type === "session").length;
  expect([titles([]), titles(["hera"])]).toEqual([10, 12]);                             // w-stopped and w-queued join once hera's group is open
  expect(keyRows(w, "status", new Set()).filter((r) => r.type === "session")).toHaveLength(12);   // a sorted run draws them among the others
});
it("cAndPActOnWhatTheDetailShowsElseOnTheSelectedSessionsRow", () => {
  const rows = keyRows(makeSections(fleetFull()), "host", new Set());
  expect(chatAndPane(rows, { type: "topic", channel: "fleet" }, { type: "steward", name: "nix-steward" })).toEqual({ type: "steward", name: "nix-steward" });
  expect(chatAndPane(rows, { type: "session", id: IDS.andoria }, { type: "fleet" })).toEqual({ type: "session", id: IDS.andoria });
  expect(chatAndPane(rows, { type: "session", id: IDS.andoria }, { type: "topic", channel: "fleet" })).toEqual({ type: "session", id: IDS.andoria });
  for (const selected of [{ type: "steward", name: "nix-steward" }, { type: "topic", channel: "fleet" }, null, { type: "session", id: "ffffffff-1794000000" }] as (FleetRowTarget | null)[])
    expect(chatAndPane(rows, selected, null), JSON.stringify(selected)).toBeNull();
});
it("theSortIsOfferedOnlyBesideADetail", () => { expect((["one", "two", "three"] as const).map(sortOffered)).toEqual([false, true, true]); });
```

Translate also, from `FleetSectionsTests.swift`: `theSearchReadsAConductorsTopicAndNoSessionsReason`, `aHostWithNoSessionKeepsItsSectionAndASearchLeavesItOut`, `theSessionsOfAHostWhoseRowDoesNotReadHaveASectionOfTheirOwn`, `aSortKeepsItsTiesAndPutsNoActivityLast`; from `FleetTableTests.swift`: `aConductorsRowOpensItsStewardOrItsSession`, `theSortsAreNamedAsTheVocabularyNamesThem`, `aSortDrawsTheSessionsUnderTheHostsAsOneRun`, `aRowDrawnTwiceIsKeyedOnce`, `jAndKStepTheSelectionAndOOpensIt`.

- [ ] **Step 2: Run** `npm test -- test/core/side/sections.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `sections.ts`** to "The rules". Sorting is by an explicit comparison that returns a tie for equal keys and falls back to the given index, never by `sort()`'s own stability alone.

- [ ] **Step 4: Run.** PASS; `npm test` (the `status-word` scan passes: the search compares with `fleetWord`'s value and holds no word).

- [ ] **Step 5: Ledger.** `FleetSectionsTests.swift`: `done`. `FleetTableTests.swift`: begun as `part`: the seven above and `theSortMenuIsOfferedOnlyWhereItSorts` (as `theSortIsOfferedOnlyBesideADetail`: by the layout, there being no older gateway) and `theKeysMoveOverTheRowsDrawn` and `cAndPActOnWhatTheDetailShowsElseOnTheSelectedSessionsRow` taken; the rest owed by Tasks 13 and 18.

- [ ] **Step 6: Commit**: subject `web: the Fleet's sections, its three sorts, its search, and the rows the keys move over`; paths `web/src/core/side/sections.ts web/test/core/side/sections.test.ts web/test/PORT-LEDGER.md`.

### Task 7: What a row shows: a session's, a conductor's, a topic's, and a host's line (S10.1 to S10.5)

**Files:**
- Create: `src/core/side/rows.ts`
- Test: `test/core/side/rows.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `FleetRow`, `ConductorRow`, `TopicRow` and `HostLine` of `Side/FleetPresentation.swift`, less the older gateway's row.

**Interfaces:**
- Consumes: the wire types of Task 2; `FleetClock`, `secondsSince`, `clockOld`, `readIsGrey`, `heldIsGrey`, `hostIsDown`, `sessionReading`, `sourceReading`, `readingWith`, `Reading` (Task 5); `ageShortSeconds`, `ageWithin`, `ageSpokenSeconds` (W2-4); the lines of Task 4; `hm` (F5); `fleetFull`, `fleetWords`, `readsBody`, `IDS`, `AT` (Task 2).
- Produces:

```ts
export interface FleetRow { id: string; status: string; word: string | null; title: string; host: string; reason: string; roleMark: string | null;
  last: string | null; lastGrey: boolean; lastAsOf: string | null; age: string | null; asOf: string | null; grey: boolean; positron: boolean;
  accessibilityLabel: string }
export function sessionRow(p: { session: FleetSession; host: FleetHost | null; read: SessionRead | null; readAt: string | null; clock: FleetClock;
  timeZone: string }): FleetRow;
export interface ConductorRow { id: string; name: string; topic: string | null; word: string | null; reason: string | null; line: string; asOf: string | null;
  grey: boolean; sourceGrey: boolean; sessionId: string | null; isSteward: boolean; accessibilityLabel: string }
export function conductorRow(p: { conductor: Conductor; session: FleetSession | null; host: FleetHost | null; sources: FleetSources;
  scannerLastPassAt: string | null; clock: FleetClock; timeZone: string }): ConductorRow;
export interface TopicRow { id: string; name: string; line: string; asOf: string | null; grey: boolean; steward: string | null; accessibilityLabel: string }
export function topicRow(p: { topic: FleetTopic; sources: FleetSources; clock: FleetClock; timeZone: string }): TopicRow;
export function hostLine(host: FleetHost, timeZone: string): string | null;
```

  **A session's row.** `status` is the served status, kept for the row's `data-status` and read by no rule; `word` is `fleetWord(session.status)`; `title` the session's title, its id when it has none; `reason` is `session.reason.text` as it stands, and nothing of this file reads its code; `roleMark` is `roleMark(session.role)`; `positron` the session's mark; `age` is `ageShortSeconds(secondsSince(clock, last_activity_at))`, `null` without one; `grey` and `asOf` are `sessionReading`'s. `read` is the on-screen read's answer for the session and `readAt` the `at` of the read that served it.
  **Its last line** (C3.7's on-screen read; `FleetRow.lastLine`'s comment is the rule):
  - With `read.doing`: `doing(read.doing)`. It is grey as its row is, or because the read is held (`heldIsGrey(readAt, at)`, when `readAt` is known). Its own `as of` is `readAt`'s time while the read is held and the host is not down; else none.
  - Else with `read.said`: `said(read.said, hm(read.said_at))`, the time left out without a `said_at`. On a host that is down it is grey with no `as of` of its own. Otherwise it is grey when the snapshot is old, when `readIsGrey(read.as_of, readAt)`, or when the read is held; and while grey its own `as of` is `read.as_of`'s time, or `readAt`'s while the read is held and it has no `as_of`.
  - Else no line, not grey.
  - `lastAsOf` is that `as of {time}`, and `null` when the row's own `asOf` reads the same, which then says it once.
  - `accessibilityLabel` is `fleetRowSpoken(word, title, host, reason, roleMark, ageSpokenSeconds(...), [last, lastAsOf, asOf])`, the absent ones left out.
  **A conductor's row.** `topic` is `plus(conductor.topic)`. The session counts only while the Conductor has a `session_id`: `word` and `reason` are its session's, `null` without one. `line`: `notRunning` for a Conductor with no `session_id`; for a steward, `noStatus` without a STATUS, else `stewardLine(tick, open, active, ageWithin(since last_post_at))` followed by ` \u00B7 ` and `doorbellMissing` while `doorbell` is `missing`; for any other, `directorLine(running, ageWithin(since scannerLastPassAt))`. `sourceGrey` is `sourceReading` of `sources.stewards` for a steward and of `sources.conductors` otherwise; `grey` and `asOf` are that reading with the session's own (`readingWith`), where there is a session.
  **A topic's row.** `name` `plus(channel)`; `line` `posts(n)`, `lastPost(hmZ(last_post_at))` and `members(subscribers.length)` joined by ` \u00B7 `; grey by `sources.channels`.
  **A host's line.** `hostUnreachableSince(hm(since))` while it is unreachable and `archived(n)` while it has any, joined by ` \u00B7 `; `null` with neither.

- [ ] **Step 1: Write the failing tests.** With `now = { atMs: T0, readAtMs: T0, nowMs: T0 }`, `LA = "America/Los_Angeles"`, and `read = (id: string, at?: string) => decodeSessionsRead(readsBody([id], at)).sessions[0]!`:

```ts
const SAID = 'said 14:08 "I compared the two migration files. File (1) only renames columns; file (2) also rewrites the archive index."';
it("aRowShowsItsWordReasonAgeAndLastLine", () => {
  const s = fleetFull();
  expect(sessionRow({ session: s.sessions[0]!, host: s.hosts[0]!, read: read(IDS.ares), readAt: AT, clock: now, timeZone: LA })).toEqual({
    id: IDS.ares, status: "needs_you", word: "Needs you", title: "ares-pipeline", host: "hera", reason: "1 waiting on you", roleMark: null, last: SAID, lastGrey: false,
    lastAsOf: null, age: "11m", asOf: null, grey: false, positron: false,
    accessibilityLabel: "Needs you, ares-pipeline, on hera, 1 waiting on you, 11 minutes ago. " + SAID });
  const working = sessionRow({ session: s.sessions[4]!, host: s.hosts[1]!, read: read(IDS.andoria), readAt: AT, clock: now, timeZone: LA });
  expect([working.word, working.reason, working.last, working.lastGrey, working.age]).toEqual(["Working", "background workflow running", "doing: workflow ledger-check 3/5 \u00B7 6m12s", false, "1m"]);
  const none = sessionRow({ session: s.sessions[1]!, host: s.hosts[0]!, read: null, readAt: null, clock: now, timeZone: LA });
  expect([none.title, none.positron, none.last, none.lastGrey, none.age]).toEqual(["positron-eval-harness", true, null, false, "now"]);
});
it("theWordIsAMapOfTheServedStatusAndTheReasonIsShownAsItStands", () => {
  const s = fleetFull(), base = s.sessions[0]!;
  const row = (session: FleetSession) => sessionRow({ session, host: s.hosts[0]!, read: null, readAt: null, clock: now, timeZone: LA });
  for (const text of ["1 waiting on you", "napping until 15:00", "", "<b>menu</b> open & waiting", "  two  spaces  ", "caf\u00E9 \u2014 r\u00E9sum\u00E9"]) {
    const drawn = row({ ...base, reason: { code: "anything", text } });
    expect(drawn.reason, JSON.stringify(text)).toBe(text);                  // hera's text, whatever it holds: never trimmed, mapped or mended
    expect(drawn.word).toBe("Needs you");                                   // the status decides the word; the reason never does
  }
  // A status and a reason that disagree are each shown as served: the client reconciles nothing.
  const odd = row({ ...base, status: "idle" });
  expect([odd.word, odd.reason]).toEqual(["Idle", "1 waiting on you"]);
  // The reason's code changes nothing that is drawn.
  expect(row({ ...base, reason: { code: "menu_open", text: "x" } })).toEqual(row({ ...base, reason: { code: "zzz", text: "x" } }));
});
it("aStatusThisBuildDoesNotKnowShowsItsReasonAlone", () => {
  const w = fleetWords(), napping = w.sessions.find((x) => x.title === "w-new")!;
  const row = sessionRow({ session: napping, host: w.hosts[0]!, read: null, readAt: null, clock: now, timeZone: LA });
  expect([row.word, row.reason]).toEqual([null, "napping until 15:00"]);
  expect(row.accessibilityLabel).toBe("w-new, on hera, napping until 15:00, 10 minutes ago");
});
it("aSessionOfAnUnreachableHostIsGreyAtOnceUnderOneAsOf", () => {
  const s = fleetFull();
  const row = sessionRow({ session: s.sessions[5]!, host: s.hosts[2]!, read: read(IDS.clio), readAt: AT, clock: now, timeZone: LA });
  expect([row.word, row.reason, row.grey, row.asOf, row.last, row.lastGrey, row.lastAsOf, row.age])
    .toEqual(["Unreachable", "clio unreachable since 12:14", true, "as of 12:13", 'said "Translated chapter 3."', true, null, "2h"]);
});
it("aLastLineHeldNinetySecondsBehindTheSnapshotIsGrey", () => {
  const s = fleetFull(), behind = "2026-11-07T22:18:34.999Z";
  const doing = sessionRow({ session: s.sessions[4]!, host: s.hosts[1]!, read: read(IDS.andoria, behind), readAt: behind, clock: now, timeZone: LA });
  expect([doing.grey, doing.lastGrey, doing.lastAsOf]).toEqual([false, true, "as of 14:18"]);
  const said = sessionRow({ session: s.sessions[0]!, host: s.hosts[0]!, read: read(IDS.ares, behind), readAt: behind, clock: now, timeZone: LA });
  expect([said.grey, said.lastGrey, said.lastAsOf]).toEqual([false, true, "as of 14:18"]);
  const just = "2026-11-07T22:18:35.000Z";                                  // 90 s exactly: not yet
  expect(sessionRow({ session: s.sessions[0]!, host: s.hosts[0]!, read: read(IDS.ares, just), readAt: just, clock: now, timeZone: LA }).lastGrey).toBe(false);
});
it("aSnapshotReadNinetySecondsAgoGreysEverything", () => {
  const s = fleetFull(), old = { atMs: T0, readAtMs: T0, nowMs: T0 + 90_001 };
  for (const [i, h] of [[0, 0], [1, 0], [4, 1]] as const) {
    const row = sessionRow({ session: s.sessions[i]!, host: s.hosts[h]!, read: read(s.sessions[i]!.id), readAt: AT, clock: old, timeZone: LA });
    expect([row.grey, row.asOf !== null], row.title).toEqual([true, true]);
    if (row.last !== null) expect(row.lastGrey, row.title).toBe(true);
  }
  expect(sessionRow({ session: s.sessions[0]!, host: s.hosts[0]!, read: null, readAt: null, clock: old, timeZone: LA }).age).toBe("13m");   // 715 s and the 90 s the device counted
  expect(topicRow({ topic: s.topics[1]!, sources: s.sources, clock: old, timeZone: LA })).toMatchObject({ grey: true, asOf: "as of 14:19" });
  expect(conductorRow({ conductor: s.conductors[1]!, session: s.sessions[3]!, host: s.hosts[0]!, sources: s.sources, scannerLastPassAt: null, clock: old, timeZone: LA }).grey).toBe(true);
});
it("aConductorsRowIsItsSessionsWordAndItsOwnLine", () => {
  const s = fleetFull();
  const steward = conductorRow({ conductor: s.conductors[1]!, session: s.sessions[3]!, host: s.hosts[0]!, sources: s.sources, scannerLastPassAt: null, clock: now, timeZone: LA });
  expect([steward.name, steward.topic, steward.word, steward.reason, steward.line, steward.grey, steward.isSteward, steward.sessionId])
    .toEqual(["nix-steward", "+nix-config", "Needs you", "1 waiting on you", "tick 15 \u00B7 open 6 \u00B7 active 2 \u00B7 last post 19m ago", false, true, IDS.steward]);
  const director = conductorRow({ conductor: s.conductors[0]!, session: s.sessions[2]!, host: s.hosts[0]!, sources: s.sources,
    scannerLastPassAt: "2026-11-07T22:19:25.000Z", clock: now, timeZone: LA });
  expect([director.word, director.reason, director.line, director.topic, director.isSteward]).toEqual(["Idle", "at its prompt", "running \u00B7 last scan 40 s ago", null, false]);
  const quiet = conductorRow({ conductor: fleetWords().conductors[0]!, session: null, host: null, sources: fleetWords().sources, scannerLastPassAt: null, clock: now, timeZone: LA });
  expect([quiet.topic, quiet.word, quiet.reason, quiet.line, quiet.sessionId]).toEqual(["+quiet", null, null, "not running", null]);
});
it("aTopicsRowAndAHostsLine", () => {
  const s = fleetFull();
  expect(topicRow({ topic: s.topics[1]!, sources: s.sources, clock: now, timeZone: LA })).toEqual({ id: "nix-config", name: "+nix-config",
    line: "12 posts in 7 days \u00B7 last 18:48Z \u00B7 3 members", asOf: null, grey: false, steward: "nix-steward",
    accessibilityLabel: "+nix-config. 12 posts in 7 days \u00B7 last 18:48Z \u00B7 3 members" });
  expect(s.hosts.map((h) => hostLine(h, LA))).toEqual(["2 archived", null, "unreachable since 12:14"]);
  expect(hostLine({ ...s.hosts[2]!, archived: 1 }, LA)).toBe("unreachable since 12:14 \u00B7 1 archived");
});
```

Translate also, from `FleetPresentationTests.swift`: `aRowIsGreyByItsOwnHostsPeriod`, `aPositronSessionsRowShowsItsLastLine`, `aDeviceClockHoursOffNeitherGreysNorAges` (its rows), `theLastLineGreysWithItsOwnSource`, `aGreyLastLineReadsItsOwnAsOf`, `aSessionWithoutItsHostIsJudgedByARemotesPeriod`, `aRoleMarkIsSpokenBeforeTheAge`, `aConductorsAndATopicsRowGreyWithTheirSource`, `aConductorsRowGreysWithItsSessionsHostsListing`, `aConductorWithoutItsSessionHasItsLineAlone`.

- [ ] **Step 2: Run** `npm test -- test/core/side/rows.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `rows.ts`** to the rules above. The file holds no word, no reason and no doing text of its own: every string it gives is a `lines.ts` member's value or a served string passed through.

- [ ] **Step 4: Run.** PASS; `npm test` (Task 1's `status-word` and `reason-code` scans pass on the new file).

- [ ] **Step 5: Ledger.** `FleetPresentationTests.swift`: the eighteen tests of this task taken; the header's eight owed by Task 8.

- [ ] **Step 6: Commit**: subject `web: what a Fleet row shows: the served word, reason and line, with C3.7's ages and grey`; paths `web/src/core/side/rows.ts web/test/core/side/rows.test.ts web/test/PORT-LEDGER.md`.

### Task 8: The Fleet's header, and the one line under it (C10.2, S10.4)

**Files:**
- Create: `src/core/side/header.ts`
- Test: `test/core/side/header.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `FleetHeader` of `Side/FleetPresentation.swift`; `HealthLines.fleetSourceFailure` of `Stream/Freshness.swift`.

**Interfaces:**
- Consumes: `freshnessSegments`, `Segment` (W2-7); `SyncState`, `Connection` (F17); `Health` (F9); `FleetSnapshot` (Task 2); `FleetClock`, `clockOld`, `secondsSince`, `isGrey` (Task 5); `ageShortSeconds` (W2-4); the lines of Task 4, `hostUnreachable` (W2-3), `hm` (F5).
- Produces:

```ts
export function headerSegments(p: { state: SyncState["name"]; connection: Connection; snapshot: FleetSnapshot | null; health: Health | null;
  clock: FleetClock | null; timeZone: string; nowMs: number }): string[];
export function ownLine(line: string | null, segments: readonly string[]): string | null;     // null where a segment already says it, word for word
export function listLine(p: { line: string | null; segments: readonly string[]; snapshot: FleetSnapshot | null; offline: boolean }): string | null;
```

  **The segments, in C10.2's order.** The first is the freshness line's own first segment: `freshnessSegments({ state, connection, alarms: 0, health, counts: null, nowMs, timeZone })[0]`, so a refusal's line and the clock's line stand there as they do on the stream. With no snapshot that is all. Then: `asOf(hm(snapshot.at))` while `clock` is old; the freshness line's `scannerSilent` segment when it has one; `fleetHostCount` of the first host; `fleetRemotes` of the other hosts' `listed` summed, while there is another; for each host with `reachable` false, `hostUnreachable(host, ageShortSeconds(secondsSince(clock, since)))`, the age left out without a clock; for each host whose `mail_paused` is `true`, `mailPaused(host, null)`, and `mailPaused(host, hm(as_of))` while `sources.mail_doctor` has an `as_of` and is grey against the snapshot's `at` or the clock is old; and `fleetSourceFailed(name)` for each of `channels`, `mail_doctor`, `session_output`, in that order, whose entry in the health snapshot's `sources` reads `unreadable`.
  **`listLine`**: with no snapshot while `offline`, `nothingToShowWhileUnreachable`, whatever `line` is; else `ownLine(line, segments)`.

- [ ] **Step 1: Write the failing tests.** With `connection = { lastHeardMs: T0, lastSyncedMs: T0, refusalLine: null, clockOff: false }`, `now = { atMs: T0, readAtMs: T0, nowMs: T0 }`, `LA = "America/Los_Angeles"`, and `health = decodeHealth(parseJson('{"scanner":{"last_pass_at":null,"last_pass_ok":true,"silent_s":720,"hosts_ok":[],"hosts_failed":[]},"sources":{"channels":"unreadable","mail_doctor":"unreadable","session_output":"ok"}}'))`:

```ts
it("theHeaderIsC102s", () => {
  expect(headerSegments({ state: "live", connection, snapshot: fleetFull(), health: null, clock: now, timeZone: LA, nowMs: T0 }))
    .toEqual(["Live \u00B7 synced 0 s ago", "hera 4", "remotes 2", "clio unreachable 2h"]);
  expect(headerSegments({ state: "live", connection, snapshot: fleetWords(), health, clock: now, timeZone: LA, nowMs: T0 }))
    .toEqual(["Live \u00B7 synced 0 s ago", "Scanner silent 12 min: the stream may be incomplete", "hera 11", "remotes 1", "clio unreachable 2h",
              "mail paused on hera", "Topics unreadable: agent-mail channels failed", "Mail pause unknown: agent-mail doctor failed"]);
  expect(headerSegments({ state: "live", connection, snapshot: null, health, clock: null, timeZone: LA, nowMs: T0 })).toEqual(["Live \u00B7 synced 0 s ago"]);
});
it("theHeaderSaysAsOfOnceTheSnapshotIsOld", () => {
  const old = { atMs: T0, readAtMs: T0, nowMs: T0 + 90_001 };
  expect(headerSegments({ state: "backoff", connection, snapshot: fleetFull(), health: null, clock: old, timeZone: LA, nowMs: T0 + 90_001 }))
    .toEqual(["Offline \u00B7 last synced 14:20", "as of 14:20", "hera 4", "remotes 2", "clio unreachable 2h"]);
  const fresh = { ...old, nowMs: T0 + 90_000 };
  expect(headerSegments({ state: "backoff", connection, snapshot: fleetFull(), health: null, clock: fresh, timeZone: LA, nowMs: T0 + 90_000 })[1]).toBe("hera 4");
  expect(headerSegments({ state: "backoff", connection, snapshot: fleetWords(), health: null, clock: old, timeZone: LA, nowMs: T0 + 90_001 }))
    .toContain("mail paused on hera as of 14:17");
});
it("theRefusalLineIsWhatTheHeaderBeginsWith", () => {
  const refused = { ...connection, refusalLine: "Answers paused on hera." };
  expect(headerSegments({ state: "backoff", connection: refused, snapshot: fleetFull(), health: null, clock: now, timeZone: LA, nowMs: T0 })[0]).toBe("Answers paused on hera.");
});
it("theListShowsTheModelsLineOnlyWhereTheHeaderDoesNotSayIt", () => {
  const segments = ["Offline \u00B7 last synced 14:20", "hera 4"];
  expect(ownLine("Offline \u00B7 last synced 14:20", segments)).toBeNull();
  expect(ownLine("Chat with this session in the pane for now.", segments)).toBe("Chat with this session in the pane for now.");
  expect(ownLine(null, segments)).toBeNull();
});
it("anOfflineFleetWithNoSnapshotSaysThatThereIsNothingToShow", () => {
  const segments = ["Offline \u00B7 last synced 14:20"];
  expect(listLine({ line: "Offline \u00B7 last synced 14:20", segments, snapshot: null, offline: true })).toBe("Nothing to show while hera is unreachable");
  expect(listLine({ line: null, segments, snapshot: null, offline: true })).toBe("Nothing to show while hera is unreachable");
  expect(listLine({ line: "Offline \u00B7 last synced 14:20", segments, snapshot: fleetFull(), offline: true })).toBeNull();
  expect(listLine({ line: null, segments: ["Live \u00B7 synced 0 s ago"], snapshot: null, offline: false })).toBeNull();
});
```

Translate also `FleetPresentationTests.theHeadersMailPauseSaysSinceWhenWhileItsReadIsOld`, `theHeaderInTheFirstMomentsAfterAStart`, `aFleetSourceHasItsFailureLineOnlyWhileItIsUnreadable`, `theHeaderWithoutAClockGivesNoAges`, `theHeadersScannerSegmentIsTheFreshnessLines`; and `FleetAppContractTests.theRefusalLineIsWhatTheFreshnessLineBeginsWith` (as the third test above).

- [ ] **Step 2: Run** `npm test -- test/core/side/header.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `header.ts`.** If `decodeHealth` refuses the test's JSON for a key F9 requires, give that key the value F9's own test gives it and say so in the result; the header reads `scanner.silent_s` through W2's segment and `sources` itself, and nothing else of the health snapshot.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger.** `FleetPresentationTests.swift`: `done`. `FleetAppContractTests.swift`: begun as `part`, `theRefusalLineIsWhatTheFreshnessLineBeginsWith` taken, the rest owed by Task 19.

- [ ] **Step 6: Commit**: subject `web: the Fleet's header in C10.2's order, and the one line under it`; paths `web/src/core/side/header.ts web/test/core/side/header.test.ts web/test/PORT-LEDGER.md`.

### Task 9: When the rows are asked for, and which rows are on screen (C3.7, CC-53)

**Files:**
- Create: `src/core/side/visible.ts`
- Test: `test/core/side/visible.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Side/FleetVisible.swift`, `Side/FleetRowsOnScreen.swift`.

**Interfaces:**
- Consumes: nothing.
- Produces:

```ts
export const ROWS_MOST = 50;
export const ROWS_PACE_MS = 2_000;
export const ROWS_AGAIN_MS = 30_000;
export const ROWS_NOT_SERVED_MS = 10_000;
export class FleetVisible {                     // it holds ids and times, never a session's words
  due(visible: readonly string[], nowMs: number): string[] | null;
  rowsChanged(): void;
  notServed(atMs: number): void;
  rateLimited(forMs: number, nowMs: number): void;
  reset(): void;
}
export class FleetRowsOnScreen {
  order: string[];                              // the sessions the table draws a row for, in the table's order
  shown: boolean;                               // the Fleet's own screen is in front; false at first
  windowShowsText: boolean;                     // the session's showsText; true at first
  appeared(id: string): void;
  disappeared(id: string): void;
  readonly told: string[];
}
```

  **`due`** gives the first 50 of `visible`, in its order, or `null`. `null` with no row, and within a 429's wait (while `nowMs` is at or after the refusal and less than its wait after it). Otherwise it gives them when none has been asked yet; when the set is not the set last asked, or `rowsChanged()` has been called since, and 2,000 ms have passed since the last ask; when 30,000 ms have passed since it; and, when that ask was not served (`notServed`), not at its 30 s but once 10,000 ms have passed since it failed. A `nowMs` before the last ask, or before its failure, counts as every one of these times passed. Giving ids starts the pace from `nowMs` and clears the wait and the failure; `null` starts nothing. `rateLimited` also forgets the set last asked.
  **`told`** is `order` filtered to the sessions with a row on screen, and `[]` while `shown` or `windowShowsText` is false. A session is on screen until the last of its rows has gone: `appeared` and `disappeared` count.

- [ ] **Step 1: Write the failing tests.**

```ts
it("itAsksWhenTheSetChangesAtMostEveryTwoSecondsAndAgainAfterThirty", () => {
  const v = new FleetVisible();
  expect(v.due([], T0)).toBeNull();
  expect(v.due(["a", "b"], T0)).toEqual(["a", "b"]);
  expect(v.due(["a", "b"], T0 + 29_999)).toBeNull();
  expect(v.due(["a", "b", "c"], T0 + 1_999)).toBeNull();
  expect(v.due(["a", "b", "c"], T0 + 2_000)).toEqual(["a", "b", "c"]);
  expect(v.due(["c", "b", "a"], T0 + 4_000)).toBeNull();                       // the same set in another order is no change
  expect(v.due(["a", "b", "c"], T0 + 31_999)).toBeNull();
  expect(v.due(["a", "b", "c"], T0 + 32_000)).toEqual(["a", "b", "c"]);
});
it("itNamesTheFirstFiftyInScreenOrderAndWaitsOutA429", () => {
  const v = new FleetVisible(), ids = Array.from({ length: 60 }, (_, i) => "s" + i);
  expect(v.due(ids, T0)).toEqual(ids.slice(0, 50));
  expect(v.due(ids.slice(0, 50).concat(["other"]), T0 + 2_000)).toBeNull();   // only the first fifty are the set
  v.rateLimited(7_000, T0 + 3_000);
  expect(v.due(ids, T0 + 9_999)).toBeNull();
  expect(v.due(ids, T0 + 10_000)).toEqual(ids.slice(0, 50));                  // and at once, since that ask was not served
});
it("anAskThatWasNotServedIsMadeAgainTenSecondsAfterItFailed", () => {
  const v = new FleetVisible();
  v.due(["a"], T0); v.notServed(T0 + 23_000);                                  // lost to its timeouts 23 s after it began
  expect(v.due(["a"], T0 + 30_000)).toBeNull();                               // not at its 30 s
  expect(v.due(["a"], T0 + 32_999)).toBeNull();
  expect(v.due(["a"], T0 + 33_000)).toEqual(["a"]);
});
it("aChangedRowMakesTheSameRowsDueAtTheTwoSeconds", () => {
  const v = new FleetVisible();
  v.due(["a"], T0); v.rowsChanged();
  expect([v.due(["a"], T0 + 1_999), v.due(["a"], T0 + 2_000)]).toEqual([null, ["a"]]);
});
it("aClockSetBackStopsNothing", () => {
  const v = new FleetVisible();
  v.due(["a"], T0); v.rateLimited(60_000, T0);
  expect(v.due(["a"], T0 - 5_000)).toEqual(["a"]);
});
it("theRowsOnScreenAreToldInTheTablesOrder", () => {
  const rows = new FleetRowsOnScreen();
  rows.order = ["a", "b", "c"]; rows.appeared("c"); rows.appeared("a");
  expect(rows.told).toEqual([]);                                              // the screen itself is not in front yet
  rows.shown = true;
  expect(rows.told).toEqual(["a", "c"]);
  rows.appeared("a"); rows.disappeared("a");                                  // its row moved to another section: the new one came before the old one went
  expect(rows.told).toEqual(["a", "c"]);
  rows.disappeared("a"); rows.disappeared("zzz");
  expect(rows.told).toEqual(["c"]);
  rows.windowShowsText = false;
  expect(rows.told).toEqual([]);
});
```

Translate also `FleetVisibleTests.theRowsOfA429AreAskedForAgainOnceItsWaitIsOver`, `theTenSecondsAfterAnAskThatWasNotServedCountFromItsFailure`, `onlyAnAskStartsThePaceAndOnlyTheFirstFiftyAreTheSet`; and `FleetRowsOnScreenTests.aSessionWhoseRowMovesBetweenSectionsStaysTold`, `theOrderToldIsTheCurrentOneWhicheverCallbackComesLast`, `aFleetInAWindowThatShowsNoPositronTextTellsNoRows`, `aSessionMovedToNeedsYouIsStillAskedFor`.

- [ ] **Step 2: Run** `npm test -- test/core/side/visible.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the two classes.

- [ ] **Step 4: Run.** PASS.

- [ ] **Step 5: Ledger.** `FleetVisibleTests.swift` and `FleetRowsOnScreenTests.swift`: `done`.

- [ ] **Step 6: Commit**: subject `web: the pace of the rows' asks, and which of a Fleet's rows are on screen`; paths `web/src/core/side/visible.ts web/test/core/side/visible.test.ts web/test/PORT-LEDGER.md`.

### Task 10: The fleet's model: the snapshot, its frames, its clock and the purge (C2.4, C3.7, C1.6)

**Files:**
- Create: `src/core/side/fleetModel.ts`, `test/support/fleetFixture.ts`
- Test: `test/core/side/fleetModel.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Side/FleetModel.swift`: what is held, what is shown, when the snapshot is read, `forget()`. The on-screen read is Task 11's, the details Task 12's and the chat Task 15's.

**Interfaces:**
- Consumes: `Cell` (F1); `GatewayClient`, `GatewayError` (F14); `fleet` (Task 3); the wire types and `fleetBody`, `readsBody`, `detailBody`, `stewardBody` (Task 2); `FleetFrame` (F9); `FleetShown`, `shownKey`, `FleetClock` (Task 5); `FleetRow`, `sessionRow` (Task 7); `TestClock`, `settle`, `ScriptedFetch` (F14); `refusal` (F17's `test/support/pages.ts`); `scalarOneKey`, `GENERATOR_B64URL` (F10's `test/support/keys.ts`).
- Produces:

```ts
export interface FleetDeps { client: Pick<GatewayClient, "call">; now: () => number; offlineLine: () => string; mayRead: () => boolean }
export type DigestState = { type: "loading" } | { type: "text"; digest: StewardDigest } | { type: "absent" } | { type: "failed"; line: string };
export interface FleetState {
  snapshot: FleetSnapshot | null;                           // as last read; a read that fails leaves it as it was
  readAtMs: number | null;                                  // the device's clock when it was read
  reads: ReadonlyMap<string, SessionRead>;                  // each row's lines as the on-screen read last served them, by session id (Task 11)
  readsAt: ReadonlyMap<string, string>;                     // the `at` of the read that served each
  line: string | null;                                      // why the snapshot's last read, or the last chat's opening, failed
  sessionDetails: ReadonlyMap<string, SessionDetail>;       // by session id (Task 12)
  stewardDetails: ReadonlyMap<string, StewardDetail>;       // by steward name (Task 12)
  digests: ReadonlyMap<string, DigestState>;                // by steward name (Task 12)
  detailLines: ReadonlyMap<string, string>;                 // why a detail's last read failed, by shownKey (Task 12)
  epoch: number;                                            // counts forget(): a reply is kept only in the epoch its read began in
  ticks: number;                                            // counts clockMoved(): a view that reads it is drawn again as the clock moves
}
export class FleetModel {
  constructor(deps: FleetDeps);
  readonly state: Cell<FleetState>;                         // set whole, once for each change
  readonly isEmpty: boolean;                                // no snapshot, no line of a row, no detail, no digest, no detail's line
  session(id: string): FleetSession | null;
  host(name: string): FleetHost | null;
  conductor(name: string): Conductor | null;
  topic(channel: string): FleetTopic | null;
  clock(nowMs: number): FleetClock | null;                  // null without a snapshot
  fleetRow(session: FleetSession, nowMs: number, timeZone: string): FleetRow | null;   // sessionRow with the model's reads; null without a snapshot
  readonly showing: boolean;
  isShown(what: FleetShown): boolean;
  show(what: FleetShown): Promise<void>;
  hide(what: FleetShown): void;
  refresh(): Promise<void>;
  frame(frame: FleetFrame): Promise<void>;
  cameToFront(): Promise<void>;
  reconnected(): Promise<void>;
  clockMoved(): void;
  readDue(nowMs: number): Promise<void>;
  forget(): void;
}
```

  **The rules** (`FleetModel.swift`'s comments are the detail):
  - **Shown.** `show(what)` counts the view (two views may show the same screen), then reads the snapshot; `hide(what)` takes one count away. What is held stays when the last view goes; it is read again only while a view is shown.
  - **One read at a time.** A read asked for while one is on its way waits for it and for one more after it, since what the first brings may be older than what the caller asked for. No read begins while `mayRead()` is false, and none follows one once it turns false.
  - **A read.** `GET /v1/fleet`; the reply is kept only in the epoch the read began in. Kept: the snapshot, `readAtMs` `now()`, `line` `null`. A refusal sets `line` to hera's `error.reason`; any other failure sets it to `offlineLine()`; each leaves the snapshot and `readAtMs` as they were.
  - **When.** `refresh()` always reads. `frame(f)` reads while a view is shown and `f.fleet_rev` is not the held snapshot's, a lower one too, since a restart begins the count again; nothing of the frame is kept. `cameToFront()` and `reconnected()` read while a view is shown. `readDue(nowMs)` reads, while a view is shown, when no read has begun since the last `forget()`, when 30,000 ms have passed since the last read began, or when the clock was set back behind it.
  - **The clock.** `clockMoved()` adds one to `ticks`, reads nothing and waits for nothing.
  - **`forget()`** adds one to `epoch` and drops, at once and with nothing awaited, the snapshot, its time, the rows' lines and their times, the details, the digests, `line` and the details' lines, and the time of the last read. The views stay counted.

- [ ] **Step 1: Write the fixture and the failing tests.** `test/support/fleetFixture.ts`, which Tasks 11, 12, 13, 15 and 20 use too:

```ts
export interface FleetFixture { f: ScriptedFetch; clock: TestClock; client: GatewayClient; model: FleetModel; may: { value: boolean } }
export async function fleetFixture(): Promise<FleetFixture>;
export function scriptFleet(f: ScriptedFetch, name?: "fleet-full" | "fleet-every-word"): void;
```

`fleetFixture()` gives `f` a `ScriptedFetch`, `clock` a `TestClock` at `T0`, a real `GatewayClient` over them at `http://127.0.0.1:7444` with the identity `{ deviceId: "7c1e2b9a40d3", privateKey: await scalarOneKey(), point: GENERATOR_B64URL }`, `may = { value: true }`, and `model = new FleetModel({ client, now: clock.now, offlineLine: () => "Offline \u00B7 last synced 14:20", mayRead: () => may.value })`. `scriptFleet(f, name)` scripts every read of the fleet from Task 2's bodies: `GET /v1/fleet` answers `fleetBody(name)` (`fleet-full` unless given); `GET /v1/sessions` answers `readsBody` of the ids its query names; `GET /v1/sessions/<id>` answers `detailBody(id)` for each session of the sample; `GET /v1/stewards/<name>` answers `stewardBody(name, <whether the query is digest=1>)` for each steward of the sample. A test that scripts a path again after it overrides it, since the newest rule answers.

Each test of this task begins with `const { f, clock, model, may } = await fleetFixture()`, and `gets = () => f.requests.filter((r) => r.path === "/v1/fleet").length`.

```ts
it("aViewThatOpensReadsTheSnapshot", async () => {
  f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full") });
  expect(model.isEmpty).toBe(true);
  await model.show({ type: "fleet" });
  expect(f.requests.map((r) => r.path)).toEqual(["/v1/fleet"]);
  const state = model.state.get();
  expect([state.snapshot!.fleet_rev, state.readAtMs, state.line, model.isEmpty]).toEqual([12, T0, null, false]);
  expect(model.clock(T0 + 5_000)).toEqual({ atMs: T0, readAtMs: T0, nowMs: T0 + 5_000 });
  expect([model.session(IDS.ares)!.title, model.host("clio")!.reachable, model.conductor("nix-steward")!.topic, model.topic("fleet")!.posts_7d, model.session("ffffffff-1794000000")])
    .toEqual(["ares-pipeline", false, "nix-config", 3, null]);
});
it("itReadsOnAFrameWithAnotherRevisionOnlyWhileShown", async () => {
  f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full") });
  await model.frame({ fleet_rev: 13, at: AT });
  expect(gets()).toBe(0);                                                     // no view is shown: nothing of a frame is kept or acted on
  await model.show({ type: "fleet" });
  await model.frame({ fleet_rev: 12, at: AT });
  expect(gets()).toBe(1);                                                     // the revision it holds
  await model.frame({ fleet_rev: 13, at: AT });
  await model.frame({ fleet_rev: 3, at: AT });                                // lower: the gateway restarted
  expect(gets()).toBe(3);
});
it("aFleetWhoseReadsFailGreysAtNinetySecondsAndKeepsCounting", async () => {
  f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full") });
  await model.show({ type: "fleet" });
  f.on("GET", "/v1/fleet", { fail: true });                                   // the stream dropped, and no read answers
  const ticks = model.state.get().ticks, ares = model.session(IDS.ares)!;
  for (const ms of [30_000, 30_000, 30_000]) { await clock.advance(ms); model.clockMoved(); await model.readDue(clock.now()); }
  const state = model.state.get();
  expect([state.snapshot!.fleet_rev, state.readAtMs, state.line, state.ticks - ticks]).toEqual([12, T0, "Offline \u00B7 last synced 14:20", 3]);
  expect(gets()).toBe(4);                                                     // it went on asking, every 30 s
  expect(model.fleetRow(ares, T0 + 90_000, "America/Los_Angeles")).toMatchObject({ grey: false, asOf: null });
  expect(model.fleetRow(ares, T0 + 90_001, "America/Los_Angeles")).toMatchObject({ grey: true, asOf: "as of 14:20", age: "13m" });
  // hera answers again, with everything as of now:
  const later = "2026-11-07T22:22:05.000Z";
  f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full", (raw) => {
    raw.fleet_rev = 13; raw.at = later;
    for (const row of [...(raw.hosts as { [k: string]: JsonValue }[]), ...(raw.sessions as { [k: string]: JsonValue }[])]) if (row.as_of !== null) row.as_of = later;
  }) });
  await clock.advance(30_000); await model.readDue(clock.now());
  expect([model.state.get().readAtMs, model.state.get().line]).toEqual([T0 + 120_000, null]);
  expect(model.fleetRow(model.session(IDS.ares)!, T0 + 120_000, "America/Los_Angeles")!.grey).toBe(false);
});
it("aReadBegunBeforeAPurgeKeepsNothing", async () => {
  let answer!: (a: { status: number; json: unknown }) => void;
  f.on("GET", "/v1/fleet", () => new Promise((resolve) => { answer = resolve; }));
  const shown = model.show({ type: "fleet" }); await settle();
  model.forget();
  answer({ status: 200, json: fleetBody("fleet-full") }); await shown;
  expect([model.isEmpty, model.state.get().epoch, model.showing]).toEqual([true, 1, true]);      // nothing kept; the view is still counted
});
it("aPurgeDropsEverythingHeldAndTheNextTickReadsAgain", async () => {
  f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full") });
  await model.show({ type: "fleet" });
  model.forget();
  expect(model.isEmpty).toBe(true);                                           // at once: forget() returns nothing to wait for
  await clock.advance(1_000); await model.readDue(clock.now());               // one second on, not thirty
  expect([gets(), model.state.get().snapshot!.fleet_rev]).toEqual([2, 12]);
});
it("aReadThatFailsKeepsTheSnapshotAndItsReadTimeAndSaysWhy", async () => {
  f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full") });
  await model.show({ type: "fleet" });
  f.on("GET", "/v1/fleet", { status: 503, json: refusal("unavailable", "hera is restarting.") });
  await clock.advance(5_000); await model.refresh();
  expect([model.state.get().snapshot!.fleet_rev, model.state.get().readAtMs, model.state.get().line]).toEqual([12, T0, "hera is restarting."]);
  f.on("GET", "/v1/fleet", { status: 200, json: { fleet_rev: 9 } });          // a 2xx that is no snapshot
  await model.refresh();
  expect([model.state.get().snapshot!.fleet_rev, model.state.get().line]).toEqual([12, "Offline \u00B7 last synced 14:20"]);
});
```

Translate also, from `FleetModelContractTests.swift`: `aLowerRevisionAfterARestartReadsAgain`, `aQuietFleetIsReadEveryThirtySecondsAndAtTheFrontAndOnReconnection`, `theClockMovesWithoutAReadAndAReadMovesNoClock`, `itReadsNothingWhileItMayNot`, `aReadAskedForMeanwhileFollowsTheOneOnItsWay`, `noReadFollowsOnceItMayNot`, `aScreenShownTwiceStaysShownUntilBothHaveGone`.

- [ ] **Step 2: Run** `npm test -- test/core/side/fleetModel.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `fleetModel.ts`** to "The rules". The model takes no database and imports nothing of `src/core/store/` (Task 1's scan). Its maps are replaced, never changed in place, so that a `state` once read stays what it was.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger.** `FleetModelContractTests.swift`: begun as `part`: the twelve above taken (`aViewThatOpensReadsTheSnapshot`, `itReadsOnAFrameWithAnotherRevisionOnlyWhileShown`, `aReadBegunBeforeAPurgeKeepsNothing`, `aReadThatFailsKeepsTheSnapshotAndItsReadTimeAndSaysWhy`, `aPurgeDropsEverythingHeldAndTheNextTickReadsAgain` and the seven translated); `anOlderGatewayShowsTheConductorsAlone` without a counterpart (an older gateway); the thirteen of the rows' asks owed by Tasks 11 and 12. `SideModelsContractTests.swift`: begun as `part`: `eachSideModelShowsTheConnectionsOfflineLine` taken for the fleet here and for the pane in Task 16; `theModelsBelongToTheMainActorAndTheKindIsSendable` and `theModelsAreObservable` without a counterpart (Swift's actors and macros).

- [ ] **Step 6: Commit**: subject `web: the fleet's model: the snapshot read while shown, on a frame and every 30 s, and dropped whole at a purge`; paths `web/src/core/side/fleetModel.ts web/test/support/fleetFixture.ts web/test/core/side/fleetModel.test.ts web/test/PORT-LEDGER.md`.

### Task 11: The on-screen read: the rows' said and doing lines (C3.7, CC-53)

**Files:**
- Modify: `src/core/side/fleetModel.ts`
- Test: `test/core/side/fleetRows.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** of `Side/FleetModel.swift`: `rowsShown`, `changesARowOnScreen`, `askForRows`.

**Interfaces:**
- Consumes: Task 10's `FleetModel`; `FleetVisible` (Task 9); `sessionsRead`, `SESSIONS_LIMIT` (Task 3); `sameContent` (Task 2); `readsBody` (Task 2).
- Produces, on `FleetModel`: `rowsShown(ids: readonly string[], view: string): void`. The Fleet view named `view` has the rows of the sessions `ids` on screen, in screen order; `[]` drops that view's rows alone. `readDue(nowMs)` gains its last act: after the snapshot's read, the rows on screen are asked for when that is due.

  **The ask** (`askForRows`'s comment is the detail). The rows on screen are the views' rows in the order the views first told theirs, each id once. An ask is made only while the Fleet itself is shown (`isShown({ type: "fleet" })`), `mayRead()` holds, a snapshot is held and no other ask is on its way, for the ids `FleetVisible.due` gives. A tick that asks for none starts no pace. The reply is kept only in the epoch the ask began in: each session it serves replaces that session's entry in `reads`, with the reply's `at` in `readsAt`; a session it does not serve keeps what it had. A 429 with `retry_after_s` waits it out (`rateLimited`); a 429 with none, a 5xx and a call with no answer are `notServed(now())`; any other failure changes nothing and the rows are asked again at their 30 s. No failure of an ask touches `line`. A snapshot read that lists a session whose row is on screen with another content than the held one (`sameContent`) calls `rowsChanged()` before it is kept. `forget()` resets the pace and keeps the views' rows.

- [ ] **Step 1: Write the failing tests.** Each begins with `const { f, clock, model, may } = await fleetFixture()` (`test/support/fleetFixture.ts`, Task 10), and `asks = () => f.requests.filter((r) => r.path === "/v1/sessions").map((r) => r.query)`:

```ts
it("theRowsOnScreenAreAskedForAndTheirLinesKept", async () => {
  f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full") });
  f.on("GET", "/v1/sessions", (request) => ({ status: 200, json: readsBody(request.query.slice("ids=".length).split(",")) }));
  await model.show({ type: "fleet" });
  model.rowsShown([IDS.ares, IDS.andoria], "list");
  await model.readDue(clock.now());
  expect(asks()).toEqual(["ids=" + IDS.ares + "," + IDS.andoria]);
  expect(model.state.get().reads.get(IDS.andoria)!.doing).toBe("workflow ledger-check 3/5 \u00B7 6m12s");
  expect(model.state.get().readsAt.get(IDS.ares)).toBe(AT);
  expect(model.fleetRow(model.session(IDS.andoria)!, T0, "America/Los_Angeles")!.last).toBe("doing: workflow ledger-check 3/5 \u00B7 6m12s");
  await clock.advance(1_000); await model.readDue(clock.now());
  expect(asks()).toHaveLength(1);                                             // the same rows: nothing until their 30 s
});
it("noRowIsAskedForWhileTheFleetIsNotShownOrTheModelMayNotRead", async () => {
  f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full") });
  await model.show({ type: "session", id: IDS.ares });                        // a detail is shown, the Fleet's list is not
  model.rowsShown([IDS.ares], "list");
  await model.readDue(clock.now());
  expect(asks()).toEqual([]);
  await model.show({ type: "fleet" }); may.value = false;
  await clock.advance(2_000); await model.readDue(clock.now());
  expect(asks()).toEqual([]);
});
it("aSnapshotThatChangesARowOnScreenAsksForTheRowsAgain", async () => {
  // shown, rows [ares] asked at T0. A frame of revision 13 brings a snapshot in which ares reads "idle", "at its prompt":
  // readDue at T0 + 1,999 asks nothing; at T0 + 2,000 it asks for ares again, 28 s before its thirty.
  // A snapshot that changes only ares's as_of and last_activity_at asks nothing before the thirty.
});
it("anAskNotServedIsMadeAgainInTenSecondsAndNoFailureTouchesTheLine", async () => {
  // rows [ares] asked and served. At its 30 s the ask answers 503: reads still holds ares's line, state.line is null;
  // 9,999 ms after that failure nothing is asked; at 10,000 it is asked again.
  // The same for { fail: true } and for a 429 with no retry_after_s. A 429 with retry_after_s 7 is asked again 7,000 ms on, not before.
  // A 400 malformed: nothing until the rows' own 30 s.
});
```

Translate also, from `FleetModelContractTests.swift`: `twoViewsRowsAreAskedForTogetherAndOneViewsLeavingKeepsTheOthers`, `aPacedOrOlderGatewayChangesNothingShown` (its paced half, as `aPacedAskChangesNothingShown`), `aLineReadBeforeAPurgeIsNotKept`, `theTenSecondsAfterAnAskThatGotNoAnswerCountFromWhenItFailed`, `linesHeldWhileTheirAsksFailGreyOnceTheirReadIsNinetySecondsBehindTheSnapshot`, `theViewsRowsKeepTheirViewsOrderAndTheFirstFiftyAreAsked`, `noAskBeginsWhileOneIsOnItsWay`, `aPurgeResetsThePaceAndKeepsTheViewsRows`.

- [ ] **Step 2: Run** `npm test -- test/core/side/fleetRows.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `rowsShown` and the ask.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger.** `FleetModelContractTests.swift`: the twelve of this task taken (`anyOtherFailureLeavesTheLinesAsTheyWereAndAnAskNotServedIsMadeAgainInTenSeconds` as the fourth test above); `aFleetRowTakesItsDoingLineFromTheOnScreenReadAloneAndNeverFromADetail` owed by Task 12.

- [ ] **Step 6: Commit**: subject `web: the on-screen read: fifty rows at most, every 2 s at most, again after 30 s, each line with its read's time`; paths `web/src/core/side/fleetModel.ts web/test/core/side/fleetRows.test.ts web/test/PORT-LEDGER.md`.

### Task 12: A session's and a steward's detail, and DIGEST.md on John's word (C3.7, S10.5, S10.6)

**Files:**
- Create: `src/core/side/detailPace.ts`
- Modify: `src/core/side/fleetModel.ts`
- Test: `test/core/side/detailPace.test.ts`, `test/core/side/fleetDetails.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Side/FleetDetails.swift`, less its older gateway's 404 and its cancelled tasks.

**Interfaces:**
- Consumes: Tasks 10 and 11's `FleetModel`; `sessionDetail`, `stewardDetail` (Task 3); `SessionDetail`, `StewardDetail`, `sameContent` (Task 2); `clockOld`, `readIsGrey`, `heldIsGrey` (Task 5); `shownKey` (Task 5); `detailBody`, `stewardBody` (Task 2).
- Produces:
  - `detailPace.ts`:

```ts
export const DETAIL_AGAIN_MS = 30_000;
export const DETAIL_EARLY_MS = 5_000;
export const DETAIL_EARLY_MOST = 3;
export const DIGEST_AGAIN_MS = 30_000;
export class FleetDetailPace {                               // keyed by shownKey; it holds no session's or steward's words
  isOnItsWay(key: string): boolean;
  isDue(key: string, nowMs: number, mayBeEarly?: boolean): boolean;
  begin(key: string, nowMs: number): boolean;                // whether a read may begin now, which it then does
  end(key: string): boolean;                                 // whether its row changed while the read was on its way
  rowChanged(key: string): void;
  rateLimited(key: string, forMs: number, nowMs: number, ownRead: boolean): void;
  notRead(key: string, nowMs: number): void;
  hidden(key: string): void;
  digestWaits(name: string, forMs: number, nowMs: number): void;
  digestsDue(nowMs: number): string[];                       // each name once, sorted
  reset(): void;
}
export function lastResponseNotRead(detail: SessionDetail): boolean;      // last_response and as_of both null: hera has not read the session
export function showsNoLastResponse(detail: SessionDetail): boolean;      // last_response null, as_of set: hera read it and it has none
export function keeping(reply: SessionDetail, held: SessionDetail | null): SessionDetail;
```

  - On `FleetModel`: `loadSession(id: string): Promise<void>`; `loadSteward(name: string): Promise<void>`; `readDigest(name: string): Promise<void>`; `lastResponseIsGrey(id: string, nowMs: number): boolean`. `show(what)` gains: once the snapshot's read has ended, a session's or a steward's view has its detail read, while the view is still shown; then, as after every read of the snapshot, each shown session whose row is no longer its detail's `session` in more than its ages (`sameContent`) has its detail read again. `hide` of a detail's last view ends its showing (`hidden`). `readDue` gains, between the snapshot and the rows: first each DIGEST.md whose refused ask's wait has ended, then each shown detail that `isDue`.

  **The pace** (`FleetDetailPace`'s comments are the rule, number for number): a detail is due when it has not been read since the last `reset()`, 30 s after its last read began, when the wait of its own refused read has ended, and, while `mayBeEarly`, 5 s after a reply with nothing read, at most three such early reads in one showing. `begin` refuses while a read of the detail is on its way and within a 429's wait. A wait that only the digest's ask was given holds the detail's reads and does not make the detail due when it ends. `mayBeEarly` is true for a session whose row, the snapshot's or else the detail's own, is not `unreachable`.
  **The reads.** Each is kept only in the epoch it began in, and none begins while `mayRead()` is false. A session's reply is kept as `keeping(reply, held)`: a reply with nothing read never takes away a last response already held (the held response, its said line and its `as_of` stay; the row, the doing line and `at` are the reply's). A failure keeps what is held: a 429 sets no line and, with `retry_after_s`, holds the detail for it; any other refusal sets the detail's line to hera's `error.reason` (`Session not listed.` among them, 404 `session_not_listed`); any other failure sets it to `offlineLine()`. A read that worked clears the detail's line. None of them touches `line`.
  **The digest.** `readDigest(name)` does nothing while `mayRead()` is false or the steward's entry is `loading`. Else the entry is `loading`, and `GET /v1/stewards/{name}?digest=1` goes. Of the reply only the digest is kept: `text`, or `absent` when it is `null`. A first 429 keeps the entry `loading` and makes the ask once more when its `retry_after_s` has passed, 30 s when it names none, before any detail's own read at that tick; a second 429 and any other failure are `failed` with hera's reason or the offline line.
  **`lastResponseIsGrey`**: the clock is old; or the detail's `as_of` is more than 180 s before its `at`; or its `at` is more than 90 s before the held snapshot's. `false` for a session with no detail.

- [ ] **Step 1: Write the failing tests.** `detailPace.test.ts`:

```ts
it("aDetailIsDueWhenShownEveryThirtySecondsAndEarlyThreeTimes", () => {
  const pace = new FleetDetailPace(), key = "session:" + IDS.ares;
  expect(pace.isDue(key, T0)).toBe(true);
  expect(pace.begin(key, T0)).toBe(true);
  expect([pace.begin(key, T0 + 1), pace.isOnItsWay(key)]).toEqual([false, true]);    // one read of a detail at a time
  pace.end(key);
  expect([pace.isDue(key, T0 + 29_999), pace.isDue(key, T0 + 30_000)]).toEqual([false, true]);
  pace.notRead(key, T0 + 1_000);
  expect([pace.isDue(key, T0 + 5_999, true), pace.isDue(key, T0 + 6_000, true), pace.isDue(key, T0 + 6_000, false)]).toEqual([false, true, false]);
  for (const at of [6_000, 12_000, 18_000]) { pace.begin(key, T0 + at); pace.end(key); pace.notRead(key, T0 + at + 500); }
  expect(pace.isDue(key, T0 + 24_000, true)).toBe(false);                             // three early reads were this showing's
  pace.hidden(key); pace.notRead(key, T0 + 24_000);
  expect(pace.isDue(key, T0 + 29_000, true)).toBe(true);                              // a new showing has its own
});
it("aRefusedReadsWaitHoldsItAndMakesItDueWhenItEnds", () => {
  const pace = new FleetDetailPace(), key = "steward:nix-steward";
  pace.begin(key, T0); pace.end(key);
  pace.rateLimited(key, 7_000, T0 + 100, true);
  expect([pace.begin(key, T0 + 7_099), pace.isDue(key, T0 + 7_100)]).toEqual([false, true]);
  const other = new FleetDetailPace();
  other.begin(key, T0); other.end(key);
  other.rateLimited(key, 7_000, T0 + 100, false);                                     // the digest's ask was refused, not the detail's own read
  expect([other.begin(key, T0 + 7_099), other.isDue(key, T0 + 7_100)]).toEqual([false, false]);
  expect(other.isDue(key, T0 + 30_000)).toBe(true);
});
it("aDigestsWaitIsGivenOnce", () => {
  const pace = new FleetDetailPace();
  pace.digestWaits("nix-steward", 7_000, T0);
  expect([pace.digestsDue(T0 + 6_999), pace.digestsDue(T0 + 7_000), pace.digestsDue(T0 + 8_000)]).toEqual([[], ["nix-steward"], []]);
});
```

`fleetDetails.test.ts`, each test beginning with `const { f, clock, model, may } = await fleetFixture()` (`test/support/fleetFixture.ts`, Task 10):

```ts
it("aSessionsDetailIsReadWhenShownAndEveryThirtySeconds", async () => {
  f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full") });
  f.on("GET", "/v1/sessions/" + IDS.ares, { status: 200, json: detailBody(IDS.ares) });
  await model.show({ type: "session", id: IDS.ares });
  expect(f.requests.map((r) => r.path)).toEqual(["/v1/fleet", "/v1/sessions/" + IDS.ares]);
  expect(model.state.get().sessionDetails.get(IDS.ares)!.last_response!.text).toContain("| (2) | rewrites the index | about 4 min |");
  await clock.advance(29_000); await model.readDue(clock.now());
  expect(f.requests.filter((r) => r.path.endsWith(IDS.ares))).toHaveLength(1);
  await clock.advance(1_000); await model.readDue(clock.now());
  expect(f.requests.filter((r) => r.path.endsWith(IDS.ares))).toHaveLength(2);
});
it("aReplyWithNothingReadKeepsTheLastResponseAlreadyHeld", async () => {
  // The detail held as above. The next reply is { session, said: null, said_at: null, doing: "agent: Explore", last_response: null, as_of: null, at: T0 + 30 s }:
  // the detail then holds the first reply's last_response, said, said_at and as_of, with the new doing and the new at.
  // showsNoLastResponse of a detail whose first reply was that one is false (hera has not read it), and true once as_of is set with last_response null.
});
it("aDetailThatCannotBeReadSaysWhyOnItsOwnLine", async () => {
  f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full") });
  f.on("GET", "/v1/sessions/" + IDS.ares, { status: 404, json: refusal("session_not_listed", "Session not listed.") });
  await model.show({ type: "session", id: IDS.ares });
  expect([model.state.get().detailLines.get("session:" + IDS.ares), model.state.get().line]).toEqual(["Session not listed.", null]);
  f.on("GET", "/v1/sessions/" + IDS.ares, { fail: true });
  await clock.advance(30_000); await model.readDue(clock.now());
  expect(model.state.get().detailLines.get("session:" + IDS.ares)).toBe("Offline \u00B7 last synced 14:20");
  f.on("GET", "/v1/sessions/" + IDS.ares, { status: 200, json: detailBody(IDS.ares) });
  await clock.advance(30_000); await model.readDue(clock.now());
  expect(model.state.get().detailLines.has("session:" + IDS.ares)).toBe(false);
});
it("aStewardsDetailIsReadWhenShownAndItsDigestOnlyOnJohnsWord", async () => {
  f.on("GET", "/v1/fleet", { status: 200, json: fleetBody("fleet-full") });
  f.on("GET", "/v1/stewards/nix-steward", (request) => ({ status: 200, json: stewardBody("nix-steward", request.query === "digest=1") }));
  await model.show({ type: "steward", name: "nix-steward" });
  expect(f.requests.at(-1)!.query).toBe("");
  expect([model.state.get().stewardDetails.get("nix-steward")!.digest, model.state.get().digests.size]).toEqual([null, 0]);
  const asked = model.readDigest("nix-steward");
  expect(model.state.get().digests.get("nix-steward")).toEqual({ type: "loading" });
  await asked;
  expect(f.requests.at(-1)!.query).toBe("digest=1");
  expect(model.state.get().digests.get("nix-steward")).toEqual({ type: "text", digest: { text: "# Digest\n\n- nix-4 is open: pin or float.\n- Two workers idle.", at: "2026-11-07T22:00:00.000Z", truncated: false } });
  expect(model.state.get().stewardDetails.get("nix-steward")!.digest).toBeNull();     // the detail stays as its own read left it
});
it("aDigestRefusedWithAWaitStaysLoadingAndIsAskedForAgainWhenTheWaitEnds", async () => {
  // The steward shown as above; then ?digest=1 answers 429 with retry_after_s 7: the entry stays { type: "loading" }, and no line shows.
  // readDue 6,999 ms on asks nothing; at 7,000 it asks ?digest=1 again, before the steward's own read, and the entry is the text.
  // And: refused 429 a second time, the entry is { type: "failed", line: hera's reason } and no third ask is made.
  // And: { fail: true } at John's own ask is { type: "failed", line: "Offline \u00B7 last synced 14:20" }; a null digest is { type: "absent" }.
});
it("aFleetRowTakesItsDoingLineFromTheOnScreenReadAloneAndNeverFromADetail", async () => {
  // The steward's session's detail is held, whose doing is "watcher armed"; the on-screen read served it doing null and its said line.
  // model.fleetRow(that session, T0, LA)!.last begins 'said 14:11 "Asked nix-4 on +nix-config', and is not "doing: watcher armed".
});
```

Translate also, from `FleetDetailContractTests.swift`, each on this model: `aRowThatChangesReadsItsDetailAgainAndItsTimesAloneDoNot`, `aSessionNoLongerListedSaysSoAndKeepsWhatItShowed`, `aPacedDetailWaitsAndKeepsWhatItHad`, `aDetailBegunBeforeAPurgeKeepsNothingAndALastResponseGreysAfterThreeMinutes`, `aPacedDetailsWaitHoldsItsOwnLoadsAlone`, `noDetailIsReadWhileTheModelMayNot`, `aPurgeDropsTheDetailsTheDigestsAndTheLinesAndTheNextTickReadsAgain`, `anythingHeldOfADetailIsNotEmpty`, `noLoadBeginsWhileOneIsOnItsWayAndARowChangedMeanwhileIsReadOnceMore`, `aViewGoneBeforeTheSnapshotIsReadLoadsNoDetail`, `aDetailRefusedWithAWaitIsReadWhenTheWaitEnds`, `aLastResponseGreysWithAnOldSnapshotAndThereIsNoneToGreyWithoutADetail`, `aLastResponseIsGreyByItsReadsAgeAgainstItsDetailsOwnAt`, `aLastResponseHeldNinetySecondsBehindTheSnapshotIsGrey`, `noLastResponseIsSaidOnlyOfASessionThatWasRead`, `aDetailNotReadYetIsReadAgainFiveSecondsOnThreeTimes`, `aDetailNotReadOnAnUnreachableHostKeepsItsThirtySeconds`, `aDigestIsLoadingMeanwhileAndAFailureIsAStateOfItsOwn`, `aDigestRefusedTwiceSaysWhyAndIsNotAskedForAThirdTime`, `aRefusedDigestsRetryGoesBeforeTheStewardsOwnReadAndTakesHerasOneToken`, `aDigestsWaitDoesNotMakeTheStewardsOwnReadDueWhenItEnds`, `aPurgeDropsAWaitingDigestAndNoAskIsMadeWhileTheAppMayNotRead`, `aReadAPurgeDropsIsDueAtTheNextTickUnderAClockThatStandsStill`, `aPurgeForgetsADigestsWaitSoThatTheNextAskIsNotDoubled`.

- [ ] **Step 2: Run** `npm test -- test/core/side/detailPace.test.ts test/core/side/fleetDetails.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `detailPace.ts`, then the reads on `FleetModel`.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger.** `FleetDetailContractTests.swift`: `done`: twenty-nine taken; without a counterpart, by name: `anOlderGatewaysNotFoundReadsTheSnapshotAgainAndSaysNothing`, `aNotFoundForAChangedRowReadsTheSnapshotOnceAndLoadsNoMore`, `noTickAsksAnOlderGatewayForADetail` (an older gateway), `aReadItsOwnTaskCancelsSaysNothing`, `aCancelledTaskBeginsNoLoadAndACancelledLoadCountsAsNotBegun` (a cancelled task). `FleetModelContractTests.swift`: `done`.

- [ ] **Step 6: Commit**: subject `web: a session's and a steward's detail, read while shown and paced as C3.7 paces them, and DIGEST.md on John's word`; paths `web/src/core/side/detailPace.ts web/src/core/side/fleetModel.ts web/test/core/side/detailPace.test.ts web/test/core/side/fleetDetails.test.ts web/test/PORT-LEDGER.md`.

### Task 13: What a detail draws of the model (S10.5 to S10.7, C1.6)

**Files:**
- Create: `src/core/side/detailScreens.ts`
- Test: `test/core/side/detailScreens.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Side/FleetDetailScreens.swift` less `DetailPanels` (Task 14); `FleetKeyTarget` and `keyTarget(of:)` of `Side/FleetSections.swift`.

**Interfaces:**
- Consumes: `FleetModel`, `DigestState` (Tasks 10 to 12); `showsNoLastResponse` (Task 12); `FleetRow`, `sessionRow` (Task 7); `heldIsGrey`, `clockOld` (Task 5); `FleetShown` (Task 5); `Item` (F7); the lines of Task 4, `positronItem`, `fleet` (F5), `hm`.
- Produces:

```ts
export interface PaneSession { sessionId: string; host: string }
export function paneSessionOf(item: Item): PaneSession | null;                           // asker.session_id on asker.host; null for an item no session asks
export function shownSession(fleet: FleetModel, id: string): FleetSession | null;        // the snapshot's row, else the copy its detail last served
export function shownConductor(fleet: FleetModel, name: string): Conductor | null;       // the snapshot's, else its detail's
export function detailRow(fleet: FleetModel, id: string, nowMs: number, timeZone: string): FleetRow | null;   // sessionRow of shownSession, with no read
export interface DetailDoing { text: string; grey: boolean; asOf: string | null }
export function detailDoing(fleet: FleetModel, id: string, nowMs: number, timeZone: string): DetailDoing | null;
export interface LastResponseView { heading: string; text: string | null; markdown: boolean; cut: boolean; none: boolean; grey: boolean; asOf: string | null }
export function lastResponseView(fleet: FleetModel, id: string, nowMs: number, timeZone: string): LastResponseView | null;
export function detailTitle(what: FleetShown, fleet: FleetModel | null): string;
export function titleIsPositron(what: FleetShown, fleet: FleetModel | null): boolean;    // detailTitle is positronItem
export function shownLine(fleet: FleetModel, what: FleetShown): string | null;
export function openItemsOf(fleet: FleetModel, what: FleetShown): string[] | null;
export function detailAskedBy(item: Item, fleet: FleetModel | null): FleetShown | null;
export interface FleetKeyTarget { chatSession: string | null; positron: boolean; pane: PaneSession | null }
export function keyTargetOf(fleet: FleetModel, what: FleetShown): FleetKeyTarget | null;
```

  **The rules** (`FleetDetailScreens.swift`'s comments are the detail):
  - **The head.** A session's word, reason, age and grey are drawn from the snapshot's row while the snapshot lists the session, and from the detail's own copy only for one it no longer lists.
  - **Doing.** The doing line the detail's read served, whatever its kind; `null` with no detail and no line. Grey as the head's row is, or because the detail's `at` is more than 90 s before the snapshot's, and then with `asOf(hm(detail.at))` of its own.
  - **The last response.** `null` with no detail held, and for a detail whose `last_response` and `as_of` are both `null` (hera has not read the session: nothing is said). `none` true, with `text` `null` and the heading `noLastResponse`, for a session hera read that has none. Else the heading `lastResponse(hm(last_response.at))`, `text` as served, `markdown` for the format `markdown` alone, `cut` its `truncated`, `grey` `lastResponseIsGrey`, and while grey `asOf(hm(<the detail's as_of, else its at>))`.
  - **The title** (C1.6: a browser hands a page's title to the system). The Fleet's is `fleet`, a topic's `plus(channel)`. A session's is `positronItem` for a Positron session and for one that neither the snapshot nor a detail holds; else its title, its id when it has none. A steward's is `positronItem` with no model and while no snapshot is held, and where the session its Conductor names is a Positron one; else its name.
  - **The line** over a detail's sections: its own read's (`detailLines`), else, while no snapshot is held, the snapshot's read's (`line`).
  - **The open items**: `null` while no snapshot is held (the model cannot say); else a session's `open_items`, a steward's `open_questions`, `[]` for one the snapshot does not list, for the Fleet and for a topic.
  - **Where an item's header leads.** With a snapshot held: the steward's detail when `item.asker.steward` names one of its Conductors, else the session's of `asker.session_id`, else nowhere. With none held (the item screen shows no fleet): the steward's when the item's id begins `stq:` and `asker.steward` is set, else the session's, else nowhere.
  - **What C and P open**: for a session that `shownSession` gives, its chat, its Positron mark, and its pane on the host the fleet lists it on; for a steward that `shownConductor` gives, the chat of its session (`null` without one) and no pane; `null` for the Fleet, a topic, and a detail the fleet has not listed.

- [ ] **Step 1: Write the failing tests.** Each begins with `const { f, model } = await fleetFixture(); scriptFleet(f);` (`test/support/fleetFixture.ts`, Task 10, which scripts the snapshot, the rows' reads, the details and the steward's from the samples), with `LA = "America/Los_Angeles"`:

```ts
it("aDetailsTitleIsPositronItemUntilTheFleetSaysOtherwise", async () => {
  expect(detailTitle({ type: "session", id: IDS.ares }, null)).toBe("Positron item");
  expect(detailTitle({ type: "session", id: IDS.ares }, model)).toBe("Positron item");            // nothing read yet
  expect(detailTitle({ type: "steward", name: "nix-steward" }, model)).toBe("Positron item");
  await model.show({ type: "fleet" });
  expect(detailTitle({ type: "session", id: IDS.ares }, model)).toBe("ares-pipeline");
  expect(detailTitle({ type: "session", id: IDS.positron }, model)).toBe("Positron item");        // its title stands in the content, never in the title
  expect(detailTitle({ type: "steward", name: "nix-steward" }, model)).toBe("nix-steward");
  expect([detailTitle({ type: "fleet" }, model), detailTitle({ type: "topic", channel: "nix-config" }, model)]).toEqual(["Fleet", "+nix-config"]);
  expect([titleIsPositron({ type: "session", id: IDS.positron }, model), titleIsPositron({ type: "session", id: IDS.ares }, model)]).toEqual([true, false]);
  model.forget();
  expect(detailTitle({ type: "session", id: IDS.ares }, model)).toBe("Positron item");            // after every purge, until the fleet is read again
});
it("theLastResponseIsDrawnAsServedWithItsOwnAsOfWhenGrey", async () => {
  await model.show({ type: "session", id: IDS.ares });
  expect(lastResponseView(model, IDS.ares, T0, LA)).toMatchObject({ heading: "Last response 14:08", markdown: true, cut: false, none: false, grey: false, asOf: null });
  expect(lastResponseView(model, IDS.ares, T0 + 90_001, LA)).toMatchObject({ grey: true, asOf: "as of 14:20" });
  expect(lastResponseView(model, IDS.andoria, T0, LA)).toBeNull();                                // no detail held
});
it("theOpenItemsAreUnknownWhileNothingIsHeldAndTheRowsOnceItIs", async () => {
  expect(openItemsOf(model, { type: "session", id: IDS.ares })).toBeNull();
  await model.show({ type: "fleet" });
  expect(openItemsOf(model, { type: "session", id: IDS.ares })).toEqual(["qna:2b3b5c56de32"]);
  expect(openItemsOf(model, { type: "steward", name: "nix-steward" })).toEqual(["stq:nix-steward:nix-4"]);
  expect([openItemsOf(model, { type: "session", id: IDS.positron }), openItemsOf(model, { type: "session", id: "ffffffff-1794000000" }), openItemsOf(model, { type: "fleet" })]).toEqual([[], [], []]);
});
it("anItemsHeaderLeadsToItsStewardsDetailElseItsSessions", async () => {
  const poll = item("c17-poll"), question = item("c17-steward");
  expect(detailAskedBy(poll, null)).toEqual({ type: "session", id: IDS.ares });
  expect(detailAskedBy(question, null)).toEqual({ type: "steward", name: "nix-steward" });         // no snapshot: a steward's own question, by its id
  await model.show({ type: "fleet" });
  expect(detailAskedBy(question, model)).toEqual({ type: "steward", name: "nix-steward" });
  expect(detailAskedBy({ ...poll, asker: { ...poll.asker, steward: "no-such-steward" } }, model)).toEqual({ type: "session", id: IDS.ares });
  expect(detailAskedBy({ ...poll, asker: { ...poll.asker, session_id: null, steward: null } }, model)).toBeNull();
});
it("cOpensTheSessionsChatAndPItsPaneAndAStewardHasNoPane", async () => {
  await model.show({ type: "fleet" });
  expect(keyTargetOf(model, { type: "session", id: IDS.andoria })).toEqual({ chatSession: IDS.andoria, positron: false, pane: { sessionId: IDS.andoria, host: "andoria-08" } });
  expect(keyTargetOf(model, { type: "session", id: IDS.positron })).toMatchObject({ positron: true });
  expect(keyTargetOf(model, { type: "steward", name: "nix-steward" })).toEqual({ chatSession: IDS.steward, positron: false, pane: null });
  expect([keyTargetOf(model, { type: "fleet" }), keyTargetOf(model, { type: "topic", channel: "fleet" }), keyTargetOf(model, { type: "session", id: "ffffffff-1794000000" })]).toEqual([null, null, null]);
  expect(paneSessionOf(item("c17-poll"))).toEqual({ sessionId: IDS.ares, host: "hera" });
});
```

`item(name)` is `decodeItem(parseJson(fixture(name)))`. If `c17-poll`'s asker is not the session `IDS.ares` on `hera`, or `c17-steward`'s `asker.steward` is not `nix-steward`, the samples are the truth: use the values they hold and say so in the result.

Translate also, from `FleetDetailScreenTests.swift`: `aFrameBetweenTwoDetailReadsLeavesAFreshSessionsHeadNotGrey`, `aDetailsReadRefusedWithAWaitLeavesAFreshSessionsHeadNotGrey`, `aSessionTheSnapshotNoLongerListsIsDrawnFromItsDetailAndGreys`, `aGreyLastResponseSaysWhatItIsAsOf`, `aDetailsDoingGreysWithItsOwnAsOfOnceItsReplyIsNinetySecondsBehindTheSnapshot`, `aStewardsConductorIsTheSnapshotsBeforeItsDetails`, `aDetailWithNoLineOfItsOwnShowsTheFleetsWhileNoSnapshotIsHeld`.

- [ ] **Step 2: Run** `npm test -- test/core/side/detailScreens.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `detailScreens.ts`**, pure functions over the model's state.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger.** `FleetDetailScreenTests.swift`: begun as `part`, ten taken (`anItemsHeaderLeadsToItsStewardsDetailElseItsSessions` with this plan's reading for a header read with no snapshot held), four owed by Task 14. `FleetTableTests.swift`: `cOpensTheSessionsChatAndPItsPaneAndAStewardHasNoPane` taken.

- [ ] **Step 6: Commit**: subject `web: what a session's and a steward's detail draw of the fleet's model, and the title that names no Positron session`; paths `web/src/core/side/detailScreens.ts web/test/core/side/detailScreens.test.ts web/test/PORT-LEDGER.md`.

### Task 14: A detail's open items as panels, answered in place, and the Digest write (S10.5, S10.6, C3.4)

**Files:**
- Create: `src/core/side/panels.ts`
- Modify: `src/core/item/answerFlow.ts` (row N8)
- Test: `test/core/side/panels.test.ts`, `test/core/item/flowText.test.ts` (one addition)
- Modify: `test/PORT-LEDGER.md`

**Ports:** `DetailPanels` of `Side/FleetDetailScreens.swift`; of `Views/OpenQuestionsView.swift` what it decides (which copy is shown, when a whole copy is fetched, what its bar keeps); the Digest write of `Item/AnswerFlow.swift`.

**Interfaces:**
- Consumes: `PanelHost` (Task 1); `InboxSession` (`flow`, `stored`, `whole`, `local`, `purges`, `showsText`) (W2-22, Task 1); `ItemCopies`, `Shown` (W2-10); `shownScreen`, `ShownScreen`, `AnswerBar`, `TypeSize` (W2-11); `ItemView` (W2-26); `navigationTitle` (W2-4); `AnswerFlow`, `FlowResult`, `WriteOp` (W2-16, W2-18); `typeDigest` (Task 3); `digestHeld` (Task 4); `Item` (F7); W2-22's session test fixture.
- Produces:
  - `WriteOp` gains `{ type: "digest"; steward: string }`. `flow.write({ type: "digest", steward }, null)` is a held write of `typeDigest(steward, holdMs())`, under every rule `write` has for More: its strip reads `digestHeld(steward)` with Undo until the 202's `due_at`, a refusal shows hera's `error.reason` (404 `not_a_steward` among them), and Undo is `DELETE /v1/holds/{id}`.
  - `panels.ts`:

```ts
export function panelIds(held: readonly string[], listed: readonly string[] | null): string[];    // listed, and while the model cannot say (null), what was held
export function panelsDrawn(items: readonly Item[]): Item[];                                       // every one but an item whose id begins "chat:"
export type PanelNext = "markRead" | "hosts";
export function panelNext(bar: AnswerBar, p: { onDetail: boolean; leftTheStream?: boolean; collapsed?: boolean }): PanelNext | null;
export function pinnedBar(bar: AnswerBar): AnswerBar;                                              // an options bar's style "fullWidth" becomes "stacked"
export interface PanelsDeps { session: InboxSession; now: () => number; timeZone: string; size: () => TypeSize; live: () => boolean }
export class DetailPanels {
  constructor(deps: PanelsDeps);
  readonly hosts: Cell<readonly PanelHost[]>;      // one for each item drawn, in the list's order
  setListed(listed: readonly string[] | null): void;
  refresh(): void;                                 // after each change of the stream, of the flow's marks and of the session's purges
  close(): void;
}
```

  **The rules.**
  - **Which panels.** The ids are `panelIds(<the ids last drawn>, listed)`; the items are those the session holds (`session.stored`), less a chat (`panelsDrawn`): the session's own chat is the Chat at the detail's foot. A host stays the same object while its item stays drawn, so that a sheet open on it stays open across a refresh and across a purge.
  - **What a panel shows.** Each host's `ItemView` is made exactly as W2-26's `ItemScreenModel` makes its own for one item, from one `ItemCopies` that the `DetailPanels` keeps, `shownScreen` and `session.local`, with its bar passed through `pinnedBar`, and with `position`, `ahead`, `endLine` and `armedKey` `null`. A Positron item whose whole copy `copies.needsWhole` is loaded by `session.whole` while `live()` and `session.showsText`; when `session.purges` moves, `copies.leftFront()` is called and the copies are loaded again once text may show.
  - **What its controls do.** `tapOption(key)` is `session.flow.answer(view.shown, key, null, "screen")`: a tap on a labelled button answers, a risky or protected item's too (S6.7), and no key ever answers on a detail. `markRead(noise)`, `more()` and `drop()` are `session.flow.write` of `read` or `noise`, `more` and `drop` with `view.shown`; `takeNewVersion()` is the copies'; `undo()` the flow's. `next()` does `markRead(false)` where `panelNext(bar, { onDetail: true })` is `markRead`, and nothing otherwise. Every answer is given the version on screen and nothing else (7.6 item 4). The receipts of an answer given here show on the strip as the flow shows any receipt's: a steward's `Sent`, then `Applied`.
  - **`panelNext`**: a `notice` bar's Next is `markRead` wherever it is drawn; a `settled` or `resolved` bar's is `hosts`, but `null` on a detail, and `null` while `collapsed` for a question that has left the stream; every other bar has none.

- [ ] **Step 1: Write the failing tests.** `panels.test.ts`, the session built as W2-22's `session.test.ts` builds one (a real `Cache`, `ScriptedFetch`, `TestClock`, `TestLocks`, `TestChannel`), started on a sync page that holds the samples named; `item(name)` is `decodeItem(parseJson(fixture(name)))`:

```ts
it("aDetailKeepsTheIdsItDrewWhileTheModelCannotSay", () => {
  expect(panelIds(["qna:2b3b5c56de32"], null)).toEqual(["qna:2b3b5c56de32"]);
  expect(panelIds(["qna:2b3b5c56de32"], [])).toEqual([]);
  expect(panelIds([], ["stq:nix-steward:nix-4"])).toEqual(["stq:nix-steward:nix-4"]);
});
it("aDetailDrawsEveryOpenItemButAChatAsAPanel", () => {
  expect(panelsDrawn([item("fleet-notice-stall"), item("fleet-chat"), item("c17-poll")]).map((i) => i.kind)).toEqual(["notice", "poll"]);
});
it("nextOnADetailsBarMarksANoticeReadAndASettledBarOffersNone", () => {
  expect(panelNext({ type: "notice", chat: null }, { onDetail: true })).toBe("markRead");
  expect(panelNext({ type: "notice", chat: null }, { onDetail: false })).toBe("markRead");
  for (const bar of [{ type: "settled", line: "x" }, { type: "resolved", line: "x" }] as AnswerBar[]) {
    expect(panelNext(bar, { onDetail: true })).toBeNull();
    expect(panelNext(bar, { onDetail: false })).toBe("hosts");
    expect(panelNext(bar, { onDetail: false, leftTheStream: true, collapsed: true })).toBeNull();
    expect(panelNext(bar, { onDetail: false, leftTheStream: false, collapsed: true })).toBe("hosts");
  }
  expect(panelNext({ type: "changed" }, { onDetail: true })).toBeNull();
});
it("aPanelIsItsItemsScreenAndStaysTheSameHostWhileItIsListed", async () => {
  // The stream holds c17-poll. panels.setListed(["qna:2b3b5c56de32"]): hosts.get() has one host; its view.get() has id "qna:2b3b5c56de32",
  // screen.bar.type "options", position null, armedKey null, and shown.item.ask is the sample's ask.
  // An options bar whose style would be "fullWidth" reads "stacked" here (size () => "large").
  // refresh(): hosts.get()[0] is the very same object. setListed(null): the same object still (the model cannot say).
  // setListed([]): hosts.get() is []. An id the session holds no item for draws no panel.
});
it("aTapOnAPanelAnswersTheVersionShownByThePathScreen", async () => {
  // POST /v1/items/qna:2b3b5c56de32/answer answers 202 with a hold. await host.tapOption("1"): { type: "held" }.
  // The request's body has path "screen", choice "1", and display_digest "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a",
  // the digest of the version the panel showed. The session's strip reads "Answered 1 \u00B7 ares-pipeline \u00B7 Undo"; await host.undo() sends DELETE /v1/holds/<id>.
});
it("anAnswerOnAStewardsDetailIsSentThenApplied", async () => {
  // The stream holds steward-nix-ready (a steward's question whose letters can be answered). Its panel's tapOption of its first enabled letter is held.
  // Then the session is given, as changes of the stream (session.changed), that item answered with the receipt
  //   { state: "sent", text: "Sent \u00B7 the steward applies it at its next turn" }: the strip's line is that text, as hera sent it;
  // then with { state: "applied", text: "\u2713 Applied" }: the strip's line is "\u2713 Applied", its tone "success".
  // The panel's bar is then "settled", and panelNext of it on a detail is null: its line shows, with no button.
});
it("aPurgeDropsAPositronPanelsTextAndItComesBackWhenTextMayShow", async () => {
  // The stream holds c17-positron; GET /v1/items/<its id> answers the item whole with the text of positron-text.
  // setListed([its id]); settle: the host's view.screen.content.question is the fetched ask and view.positron is true.
  // session.purge(): after refresh() the host is the same object and its view.screen.bar.type is "loading"; no store holds the ask.
  // With showsText true again and refresh(): one more GET of the item, and the question is back.
});
```

`flowText.test.ts`: `aDigestIsAHeldWriteWithItsLineAndItsUndo` (`flow.write({ type: "digest", steward: "nix-steward" }, null)`: one `POST /v1/stewards/nix-steward/digest` whose body is `{"hold_ms":3000}`; on the 202 the result is `held` and the strip reads `Digest \u00B7 nix-steward \u00B7 Undo`, undoable; `undo()` sends `DELETE /v1/holds/<id>`; a 404 `not_a_steward` with the reason `No such steward.` is `{ type: "refused", line: "No such steward." }` and shows that line).

Translate also `FleetDetailScreenTests.whileJohnWritesAQuestionThatLeftTheStreamHasNoNextOfItsOwn`.

- [ ] **Step 2: Run** `npm test -- test/core/side/panels.test.ts test/core/item/flowText.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement** the Digest op in `answerFlow.ts`, on the code path More takes, and `panels.ts` to "The rules". `DetailPanels` subscribes to nothing itself: the screen that owns it calls `refresh()` (Task 21).

- [ ] **Step 4: Run.** PASS; `npm test` (Task 1's `side-store` scan passes: `panels.ts` imports the session's type and no store).

- [ ] **Step 5: Ledger.** `FleetDetailScreenTests.swift`: `done`.

- [ ] **Step 6: Commit**: subject `web: a detail's open items as the item screen's own panels, answered by the version shown, and the Digest write`; paths `web/src/core/side/panels.ts web/src/core/item/answerFlow.ts web/test/core/side/panels.test.ts web/test/core/item/flowText.test.ts web/test/PORT-LEDGER.md`.

### Task 15: The attach command, and the chat with any session (S6.9, S7.8, C3.4)

**Files:**
- Create: `src/core/side/attach.ts`, `src/core/side/sessionChat.ts`
- Modify: `src/core/side/fleetModel.ts` (`openChat`)
- Test: `test/core/side/attach.test.ts`, `test/core/side/sessionChat.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Side/AttachCommand.swift`, `Side/SessionChat.swift`, `FleetModel.openChat`.

**Interfaces:**
- Consumes: `openSessionChat` (Task 3); `GatewayClient`, `GatewayError` (F14); `chatUnavailable` (Task 4); `FleetModel` (Task 10).
- Produces:
  - `attach.ts`: `export function attachCommand(host: string, sessionId: string): string`. For the host `hera`, exactly so spelled: `agent-deck session attach {id}`. For any other: `ssh -t {host} agent-deck session attach {id}`, the host after `-- ` when its first code point is `-`. A word made only of `a` to `z`, `A` to `Z`, `0` to `9`, `.`, `_` and `-`, and not empty, stands as it is; any other is put in single quotes with each `'` in it written `'\''`. The host is quoted once, since only John's shell reads it; on another host the id is quoted twice, the quoting for the host's shell inside the quoting for John's; on hera once. The text is walked by code point. The function builds text and runs nothing.
  - `sessionChat.ts`: `export function openChatWith(p: { client: Pick<GatewayClient, "call">; sessionId: string | null; offlineLine: () => string }): Promise<{ chatId: string | null; line: string | null }>`: with no session, `chatUnavailable` and nothing sent; else `openSessionChat`, whose `chat_id` it gives with no line; a refusal gives hera's `error.reason` as it stands; any other failure `offlineLine()`.
  - On `FleetModel`: `openChat(sessionId: string | null): Promise<string | null>`: `openChatWith`, its line kept as the model's `line` (`null` after one that worked), its `chat_id` returned. It always asks hera, whatever a `chat_id` of the snapshot says.

- [ ] **Step 1: Write the failing tests.** The two of the chat begin with `const { f, client, model } = await fleetFixture()` (`test/support/fleetFixture.ts`, Task 10); the third scripts the fleet with `scriptFleet(f)`.

```ts
it("attachCommands", () => {
  expect(attachCommand("hera", IDS.ares)).toBe("agent-deck session attach " + IDS.ares);
  expect(attachCommand("andoria-08", IDS.andoria)).toBe("ssh -t andoria-08 agent-deck session attach " + IDS.andoria);
  expect(attachCommand("Hera", IDS.ares)).toBe("ssh -t Hera agent-deck session attach " + IDS.ares);          // only the host hera attaches locally
  expect(attachCommand("my host", "a b")).toBe("ssh -t 'my host' agent-deck session attach ''\\''a b'\\'''");
  expect(attachCommand("hera", "it's; rm -rf ~")).toBe("agent-deck session attach 'it'\\''s; rm -rf ~'");
  expect(attachCommand("-clio", IDS.ares)).toBe("ssh -t -- -clio agent-deck session attach " + IDS.ares);
  expect(attachCommand("-oProxyCommand=x", IDS.ares)).toBe("ssh -t -- '-oProxyCommand=x' agent-deck session attach " + IDS.ares);
  expect(attachCommand("clio", "")).toBe("ssh -t clio agent-deck session attach ''\\'''\\'''");
  expect(attachCommand("h\u00e9ra", IDS.ares)).toBe("ssh -t 'h\u00e9ra' agent-deck session attach " + IDS.ares);
  expect(attachCommand("a'\u0301b", "x")).toBe("ssh -t 'a'\\''\u0301b' agent-deck session attach x");          // a quote before a combining mark is still a quote
});
it("anyListedSessionOpensItsChat", async () => {
  f.on("POST", "/v1/chats", { status: 200, json: { chat_id: "chat:" + IDS.andoria, created: true } });
  expect(await openChatWith({ client, sessionId: IDS.andoria, offlineLine: () => "Offline" })).toEqual({ chatId: "chat:" + IDS.andoria, line: null });
  expect(new TextDecoder().decode(f.requests[0]!.body)).toBe('{"session":"' + IDS.andoria + '"}');
  f.on("POST", "/v1/chats", { status: 422, json: refusal("chat_unavailable", "Chat with this session in the pane for now.") });
  expect(await openChatWith({ client, sessionId: IDS.andoria, offlineLine: () => "Offline" })).toEqual({ chatId: null, line: "Chat with this session in the pane for now." });
  f.on("POST", "/v1/chats", { fail: true });
  expect(await openChatWith({ client, sessionId: IDS.andoria, offlineLine: () => "Offline \u00B7 last synced 14:20" })).toEqual({ chatId: null, line: "Offline \u00B7 last synced 14:20" });
  const before = f.requests.length;
  expect(await openChatWith({ client, sessionId: null, offlineLine: () => "Offline" })).toEqual({ chatId: null, line: "Chat with this session in the pane for now." });
  expect(f.requests.length).toBe(before);                                                                     // a conductor with no session: nothing is sent
});
it("theModelAsksHeraWhateverTheSnapshotSaysAndKeepsTheLine", async () => {
  // The fleet shown (fleet-full, in which the director's chat_id is set). model.openChat(IDS.director): one POST /v1/chats; its chat_id is returned; state.line null.
  // A refusal: null is returned and state.line is hera's reason; the next that works clears it.
});
```

Translate also, from `SideModelsContractTests.swift`: `aSessionOnHeraAttachesWithoutSsh`, `aSessionOnAnotherHostAttachesThroughSsh`, `onlyTheHostHeraAttachesLocally`, `aValueTheShellReadsAsSyntaxIsQuoted`, `everyOtherCharacterQuotesTheWordItStandsIn`, `aQuoteBeforeACombiningMarkIsQuotedToo`, `aHostThatBeginsWithADashFollowsTwoDashes`, `aSessionOnHeraHandsAgentDeckItsIdWhole`, `aSessionOnAnotherHostHandsAgentDeckItsIdWholeThroughTwoShells`, `aHostReachesSshAsItsDestinationWhateverItHolds`; and `SessionChatContractTests.theConductorsOpenTheirsTheSameWay`.

- [ ] **Step 2: Run** `npm test -- test/core/side/attach.test.ts test/core/side/sessionChat.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the two modules and `openChat`.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger.** `SessionChatContractTests.swift`: `done`. `SideModelsContractTests.swift`: the ten attach tests taken. `SideModelsTests.swift`: `attachCommands` taken.

- [ ] **Step 6: Commit**: subject `web: the attach command, quoted for each shell that reads it, and the chat that any listed session opens`; paths `web/src/core/side/attach.ts web/src/core/side/sessionChat.ts web/src/core/side/fleetModel.ts web/test/core/side/attach.test.ts web/test/core/side/sessionChat.test.ts web/test/PORT-LEDGER.md`.

### Task 16: The pane: its reads, and what is drawn of its text (S6.9, C3.2)

**Files:**
- Create: `src/core/side/pane.ts`
- Test: `test/core/side/pane.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Side/PaneModel.swift`. The drawing's bounds are new: natively the text went to one `Text(verbatim:)`.

**Interfaces:**
- Consumes: `Cell` (F1); `GatewayClient`, `GatewayError` (F14); `pane` (Task 3); `TestClock`, `settle`, `ScriptedFetch` (F14); `refusal` (F17); `paneBody`, `IDS`, `AT` (Task 2).
- Produces:

```ts
export const PANE_EVERY_MS = 2_000;
export interface PaneState { text: string | null; capturedAt: string | null; line: string | null }
export interface PaneDeps { client: Pick<GatewayClient, "call">; sessionId: string; sleep: (ms: number, signal: AbortSignal) => Promise<void>; offlineLine: () => string }
export class PaneModel {
  constructor(deps: PaneDeps);
  readonly state: Cell<PaneState>;
  run(signal: AbortSignal, firstWaitMs?: number): Promise<void>;
  forgetText(): void;
}
export const PANE_DRAW_LINES = 1_000;
export const PANE_DRAW_COLUMNS = 1_000;
export interface PaneDrawn { text: string; cut: boolean }
export function paneDrawn(text: string): PaneDrawn;
export function staysAtFoot(p: { scrollTop: number; clientHeight: number; scrollHeight: number }): boolean;   // within 2 of the foot
```

  **The run.** `run` waits `firstWaitMs` when it is given and above 0, then reads `GET /v1/sessions/{id}/pane`, waits 2,000 ms after the answer, and reads again, one read at a time, until its signal aborts, `forgetText()` is called, or a newer `run` begins; it never rejects and leaves no timer behind. A read that worked sets `text` exactly as sent and `capturedAt`, and clears `line`. A 429 waits `retry_after_s` seconds, 1 when it names none or less, and changes nothing that is shown. Any other refusal sets `line` to hera's `error.reason` and leaves the last text in place; any other failure sets it to `offlineLine()`. `forgetText()` drops the text and its time and ends the run in progress; a read on its way when it is called, or when the signal aborts, is dropped when it arrives. `line` outlives `forgetText()`, until a read works.
  **The drawing.** `paneDrawn` is what a pane's `pre` holds, made in one pass that reads no more than it gives:
  1. Only the last 1,000 lines are drawn; a line ends at LF. The start of that tail is found by searching backwards for line ends (`lastIndexOf`), never by splitting the whole text.
  2. Of each line only the first 1,000 code points are drawn, and a line cut so ends in `\u2026`.
  3. Every control character but LF and TAB (U+0000 to U+001F, U+007F to U+009F) and every lone surrogate is drawn as `\uFFFD`: an escape sequence that reached the page shows as a mark and its letters, and is never interpreted, removed in silence or left invisible.
  4. `cut` is true when rule 1 or rule 2 left something out.
  Nothing else is changed: no trimming, no wrapping, no Markdown, no link. The model keeps the text as sent; only the drawing is bounded.

- [ ] **Step 1: Write the failing tests.** With `pane = new PaneModel({ client, sessionId: IDS.ares, sleep: clock.sleep, offlineLine: () => "Offline \u00B7 last synced 14:20" })` over a `ScriptedFetch`, `PATH = "/v1/sessions/" + IDS.ares + "/pane"` and `reads = () => f.requests.filter((r) => r.path === PATH).length`:

```ts
it("thePaneIsReadAtOnceAndThenEveryTwoSeconds", async () => {
  f.on("GET", PATH, { status: 200, json: paneBody(IDS.ares) });
  const stop = new AbortController(), run = pane.run(stop.signal); await settle();
  expect(reads()).toBe(1);
  expect(pane.state.get()).toEqual({ text: "$ make test\nok  42 tests", capturedAt: AT, line: null });
  await clock.advance(1_999); expect(reads()).toBe(1);
  await clock.advance(1); expect(reads()).toBe(2);
  await clock.advance(2_000); expect(reads()).toBe(3);
  stop.abort(); await run;
  await clock.advance(10_000);
  expect([reads(), clock.pending]).toEqual([3, 0]);
});
it("aRateLimitWaitsForRetryAfterAndChangesNothingShown", async () => {
  f.on("GET", PATH, { status: 200, json: paneBody(IDS.ares) });
  const stop = new AbortController(); void pane.run(stop.signal); await settle();
  f.on("GET", PATH, { status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait 5 s.", args: null, retry_after_s: 5 } } });
  await clock.advance(2_000);
  expect([reads(), pane.state.get().text, pane.state.get().line]).toEqual([2, "$ make test\nok  42 tests", null]);
  await clock.advance(4_999); expect(reads()).toBe(2);
  await clock.advance(1); expect(reads()).toBe(3);
  stop.abort();
});
it("aReadOnItsWayWhenTheTextIsForgottenIsDropped", async () => {
  let answer!: (a: { status: number; json: unknown }) => void;
  f.on("GET", PATH, () => new Promise((resolve) => { answer = resolve; }));
  const run = pane.run(new AbortController().signal); await settle();
  pane.forgetText();
  answer({ status: 200, json: paneBody(IDS.ares, "POSITRON PANE TEXT") }); await run;
  expect(pane.state.get()).toEqual({ text: null, capturedAt: null, line: null });
  await clock.advance(10_000);
  expect(reads()).toBe(1);                                                                // the run ended with the forgetting
});
it("controlCharactersAreDrawnAsMarksAndNothingIsInterpreted", () => {
  const hostile = "\u001b[31mred\u001b[0m <img src=x onerror=alert(1)>\r\n\u0007bell\u0000nul\u009b2J\u007f\ttab [x](javascript:alert(1)) <script>";
  expect(paneDrawn(hostile)).toEqual({ cut: false,
    text: "\uFFFD[31mred\uFFFD[0m <img src=x onerror=alert(1)>\uFFFD\n\uFFFDbell\uFFFDnul\uFFFD2J\uFFFD\ttab [x](javascript:alert(1)) <script>" });
  expect(paneDrawn("a\ud800b").text).toBe("a\uFFFDb");
  expect(paneDrawn("$ make test\nok  42 tests\n")).toEqual({ text: "$ make test\nok  42 tests\n", cut: false });
  expect(paneDrawn("caf\u00e9 \u{1F642} \u2500\u2500 \u23fa done").text).toBe("caf\u00e9 \u{1F642} \u2500\u2500 \u23fa done");
  expect(paneDrawn("")).toEqual({ text: "", cut: false });
});
it("aLineOfTwoMillionCharactersIsCutAtTheDrawingAndKeptInTheModel", async () => {
  const sent = "first\n" + "x".repeat(2_000_000) + "\nlast";
  const drawn = paneDrawn(sent);
  expect(drawn.cut).toBe(true);
  expect(drawn.text.split("\n").map((line) => line.length)).toEqual([5, 1_001, 4]);
  expect(drawn.text.split("\n")[1]!.endsWith("\u2026")).toBe(true);
  f.on("GET", PATH, { status: 200, json: paneBody(IDS.ares, sent) });
  const stop = new AbortController(); void pane.run(stop.signal); await settle();
  expect(pane.state.get().text!.length).toBe(2_000_011);                                 // the model keeps what hera sent
  stop.abort();
});
it("onlyTheLastThousandLinesAreDrawn", () => {
  const drawn = paneDrawn(Array.from({ length: 5_000 }, (_, i) => "line " + i).join("\n"));
  expect([drawn.cut, drawn.text.split("\n").length, drawn.text.startsWith("line 4000\n"), drawn.text.endsWith("line 4999")]).toEqual([true, 1_000, true, true]);
  expect(paneDrawn(Array.from({ length: 1_000 }, (_, i) => "l" + i).join("\n")).cut).toBe(false);
  expect(paneDrawn("\u{1F642}".repeat(1_001)).text).toBe("\u{1F642}".repeat(1_000) + "\u2026");   // code points, never half of one
});
it("theDrawingReadsNoMoreThanItDraws", () => {
  const tail = Array.from({ length: 1_000 }, () => "0123456789").join("\n");
  const drawn = paneDrawn("y".repeat(30_000_000) + "\n" + tail);                           // a head of thirty megabytes with no line end
  expect([drawn.cut, drawn.text === tail]).toEqual([true, true]);
  for (const text of ["z".repeat(5_000_000), ("w".repeat(3_000) + "\n").repeat(3_000), "\u001b".repeat(2_000_000)])
    expect(paneDrawn(text).text.length).toBeLessThanOrEqual(PANE_DRAW_LINES * (PANE_DRAW_COLUMNS + 2));
});
it("theViewStaysAtTheFootOnlyWhileItWasThere", () => {
  expect(staysAtFoot({ scrollTop: 600, clientHeight: 400, scrollHeight: 1_000 })).toBe(true);
  expect(staysAtFoot({ scrollTop: 598, clientHeight: 400, scrollHeight: 1_000 })).toBe(true);
  expect(staysAtFoot({ scrollTop: 500, clientHeight: 400, scrollHeight: 1_000 })).toBe(false);
});
```

Translate also, from `SideModelsContractTests.swift`: `thePaneTextIsKeptAsSent`, `aRefusalKeepsTheLastTextAndShowsItsReasonUntilAReadWorks`, `aReadNoListenerAnswersShowsTheOfflineLine`, `aPaneThatCannotBeReadShowsTheOfflineLine`, `forgettingDropsTheTextAndItsTime`, `forgettingWhileAWaitEndsTheRun`, `aNewRunReadsAgainAfterForgetting`, `aNewerRunTakesOverFromAnOlderOne`, `aCancelledRunChangesNothingAndReadsNoMore` (the signal aborted), `aRunCancelledBeforeItStartsReadsNothing` (a signal already aborted); `SideModelsTests.paneRefreshesEveryTwoSeconds`; and `aFirstWaitComesBeforeTheFirstRead` (`run(signal, 1_000)`: no read at 999 ms, one at 1,000).

- [ ] **Step 2: Run** `npm test -- test/core/side/pane.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `pane.ts`.** In `paneDrawn` the tail's start is found by at most 1,000 backward searches, each line is walked by code point up to its cut and no further, and its end is found by `indexOf`; the result is built once, by `join`.

- [ ] **Step 4: Run.** PASS; `npm test` (Task 1's `pane-parser` scan passes).

- [ ] **Step 5: Ledger.** `SideModelsContractTests.swift`: the thirteen pane tests taken (`thePaneIsReadAtOnceAndThenEveryTwoSeconds`, `aRateLimitWaitsForRetryAfterAndChangesNothingShown`, `aReadOnItsWayWhenTheTextIsForgottenIsDropped` and the ten translated); `theFakeGatewayServesItsPane` without a counterpart (the stand-in). `SideModelsTests.swift`: `paneRefreshesEveryTwoSeconds` taken.

- [ ] **Step 6: Commit**: subject `web: the pane's reads every 2 s, its text kept as sent, and a drawing bounded to what a screen can hold`; paths `web/src/core/side/pane.ts web/test/core/side/pane.test.ts web/test/PORT-LEDGER.md`.

### Task 17: One pane view for the device: the lock `pane`, and Show it here (7.8)

**Files:**
- Create: `src/core/side/paneLease.ts`, `src/core/side/paneScreen.ts`
- Test: `test/core/side/paneLease.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** nothing: natively one app had one pane view. This is 7.8's third row.

**Interfaces:**
- Consumes: `LockPort`, `ChannelPort`, `LOCK_PANE` (W2-15, Task 1); `PaneModel`, `PaneState`, `paneDrawn`, `PaneDrawn` (Task 16); `attachCommand` (Task 15); `Cell` (F1); `asOf`, `paneOpenElsewhere` (Task 4), `hms` (F5); `TestLocks`, `TestChannel` (W2-15); `TestClock`, `settle`, `ScriptedFetch` (F14).
- Produces:
  - `paneLease.ts`:

```ts
export const PANE_HANDOVER_MS = 1_000;
export interface PaneViewer { granted(signal: AbortSignal, firstWaitMs: number): void; refused(): void }
export class PaneLease {                                     // one for each tab
  constructor(deps: { locks: LockPort; channel: ChannelPort });
  enter(viewer: PaneViewer): Promise<void>;                  // the viewer wants to poll
  leave(viewer: PaneViewer): void;                           // it wants no more: closed, hidden or purged
  takeOver(viewer: PaneViewer): Promise<void>;               // Show it here
  stop(): void;                                              // the pairing ended
}
```

  **The lease's rule** (7.8's row, made exact):
  1. **`enter(v)`.** Where this tab holds the lock for another viewer `w`: `w`'s signal is aborted, `w.refused()` is called, and `v` is granted under the same hold, `v.granted(signal, PANE_HANDOVER_MS)`. Else the tab asks for `LOCK_PANE` exclusively with `ifAvailable`. Refused: `v.refused()`. Granted: `v.granted(signal, 0)`, and the lock is held until the tab lets it go (rules 2, 4 and 5). A viewer that left while the answer was on its way is told nothing, and a lock granted for it is let go at once.
  2. **`leave(v)`.** `v` wants no more. Where `v` holds, its signal is aborted and the lock is let go.
  3. **`takeOver(v)`.** Where this tab holds for another viewer, as `enter`. Else the tab posts `{"t":"pane","op":"take"}` on the channel and asks for `LOCK_PANE` exclusively, waiting for it; when it is granted and `v` still wants, `v.granted(signal, PANE_HANDOVER_MS)`. Until then `v` stays refused. A tab keeps at most one waiting request: a second `takeOver` while one waits posts again and changes only who is wanted.
  4. **A tab that hears `{"t":"pane","op":"take"}`** while it holds the lock aborts its holder's signal, calls its `refused()`, and lets the lock go. One that does not hold ignores it, and so does every tab for a message of any other shape.
  5. **`stop()`**: as `leave` for whoever holds or waits, and the channel's subscription ends.
  The hand-over's 1,000 ms keep the device's captures a second apart (C3.2: "never two within a second"), whoever read last.
  - `paneScreen.ts`:

```ts
export type PaneTurn = "away" | "reading" | "elsewhere";
export interface PaneScreenView { turn: PaneTurn; drawn: PaneDrawn | null; asOf: string | null; line: string | null; elsewhere: string | null; canCopy: boolean }
export interface PaneScreenDeps { pane: PaneModel; lease: PaneLease; sessionId: string; host: () => string | null; timeZone: string }
export class PaneScreenModel implements PaneViewer {
  constructor(deps: PaneScreenDeps);
  readonly view: Cell<PaneScreenView>;
  setShown(shows: boolean): void;      // true while the screen is on top and the session's showsText is true
  showHere(): Promise<void>;
  attach(): string | null;             // attachCommand(host(), sessionId); null while the host is not known
  granted(signal: AbortSignal, firstWaitMs: number): void;
  refused(): void;
  close(): void;
}
```

  `setShown(true)` enters the lease; `setShown(false)` and `close()` leave it and call `pane.forgetText()`, and the turn is `away`. `granted` makes the turn `reading` and starts `pane.run(signal, firstWaitMs)`. `refused` makes it `elsewhere`, calls `pane.forgetText()`, and `elsewhere` reads `paneOpenElsewhere`; nothing is read while it stands. `showHere()` is `lease.takeOver(this)`. The view's `drawn` is `paneDrawn` of the model's text, `null` without one; `asOf` is `asOf(hms(capturedAt))`; `line` the model's; `canCopy` whether `attach()` gives a command.

- [ ] **Step 1: Write the failing tests.** With one `TestLocks` and one `TestChannel` for the test, `tab = () => new PaneLease({ locks: locks.port(), channel: channel.port() })`, one `ScriptedFetch` whose pane answers `paneBody(IDS.ares)`, `screenIn = (lease: PaneLease) => new PaneScreenModel({ pane: new PaneModel({ client, sessionId: IDS.ares, sleep: clock.sleep, offlineLine: () => "Offline" }), lease, sessionId: IDS.ares, host: () => "hera", timeZone: "America/Los_Angeles" })`, and `times` the clock's time at each `GET` of the pane:

```ts
it("aSecondViewPollsNothingAndSaysThePaneIsOpenElsewhere", async () => {
  const a = screenIn(tab()), b = screenIn(tab());
  a.setShown(true); await settle(); b.setShown(true); await settle();
  expect([a.view.get().turn, b.view.get().turn, b.view.get().elsewhere, b.view.get().drawn]).toEqual(["reading", "elsewhere", "The pane is open in another window.", null]);
  expect(a.view.get()).toMatchObject({ drawn: { text: "$ make test\nok  42 tests", cut: false }, asOf: "as of 14:20:05", elsewhere: null, canCopy: true });
  await clock.advance(10_000);
  expect(times.map((t) => t - T0)).toEqual([0, 2_000, 4_000, 6_000, 8_000, 10_000]);       // one view's reads, and no other's
  expect(locks.held("pane")).toEqual({ exclusive: 1, shared: 0 });
});
it("showItHereMovesThePollingAndTheFirstDrawsTheLine", async () => {
  const a = screenIn(tab()), b = screenIn(tab());
  a.setShown(true); await settle(); b.setShown(true); await settle();
  await clock.advance(4_500);                                                               // a read at 0, 2,000 and 4,000
  void b.showHere(); await settle();
  expect([a.view.get().turn, a.view.get().elsewhere, a.view.get().drawn, b.view.get().turn]).toEqual(["elsewhere", "The pane is open in another window.", null, "reading"]);
  await clock.advance(5_500);
  expect(times.map((t) => t - T0)).toEqual([0, 2_000, 4_000, 5_500, 7_500, 9_500]);         // b's first read a second after it took over
  expect(locks.held("pane")).toEqual({ exclusive: 1, shared: 0 });
  void a.showHere(); await settle();                                                        // and back again
  expect([a.view.get().turn, b.view.get().turn]).toEqual(["reading", "elsewhere"]);
});
it("aTakeOverNeverReadsWithinASecondOfTheViewItTookFrom", async () => {
  // As above, with showHere called 1 ms after each of a's reads at 2,000 and at 4,000 (two runs of the test):
  // no two entries of `times` are less than 1,000 ms apart, whichever view made them.
});
it("aHiddenPageReadsNoPaneAndLetsTheLockGo", async () => {
  const a = screenIn(tab()), b = screenIn(tab());
  a.setShown(true); await settle();
  a.setShown(false); await settle();                                                        // the page was hidden, or a purge came
  expect([a.view.get().turn, a.view.get().drawn, locks.held("pane")]).toEqual(["away", null, { exclusive: 0, shared: 0 }]);
  const before = times.length;
  await clock.advance(10_000);
  expect([times.length, clock.pending]).toEqual([before, 0]);                               // nothing polls for nobody
  b.setShown(true); await settle();
  expect(b.view.get().turn).toBe("reading");                                                // and another window may have it at once
});
it("twoViewsOfOneTabHandThePaneOverWithoutTheLine", async () => {
  const lease = tab(), inspector = screenIn(lease), detail = screenIn(lease);
  inspector.setShown(true); await settle(); detail.setShown(true); await settle();
  expect([inspector.view.get().turn, detail.view.get().turn, locks.held("pane").exclusive]).toEqual(["elsewhere", "reading", 1]);
});
it("aViewerThatLeftBeforeItsAnswerIsToldNothingAndHoldsNothing", async () => {
  // a holds. b.setShown(true) and, before settle, b.setShown(false): b's turn is "away" and stays so; a still reads.
  // b.showHere() and then b.close() before a lets go: when the lock comes to b's tab it is let go at once; locks.held("pane").exclusive is 0 after a.close().
});
it("aMessageOfAnotherShapeAndATakeHeardByANonHolderChangeNothing", async () => {
  // a holds. channel.port().post({ t: "touch", at: T0 }), post("take"), post({ t: "pane", op: "give" }): a still reads.
  // A third tab that holds nothing hears a real take: nothing changes for it.
});
it("theAttachCommandWaitsForTheHost", () => {
  // host: () => null: attach() is null and view.canCopy false; host: () => "andoria-08": attach() is "ssh -t andoria-08 agent-deck session attach " + IDS.ares.
});
```

- [ ] **Step 2: Run** `npm test -- test/core/side/paneLease.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the two modules. The lock's callback returns a promise that the lease resolves when it lets go; every path that ends a hold resolves it, so that no lock outlives its viewer.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger.** No Swift file: the row `7.8's pane coordination` is noted under the table as new with the design, as W2 noted the outbox's lock.

- [ ] **Step 6: Commit**: subject `web: one pane view for the device: the lock pane, the other-window line, and Show it here`; paths `web/src/core/side/paneLease.ts web/src/core/side/paneScreen.ts web/test/core/side/paneLease.test.ts web/test/PORT-LEDGER.md`.

### Task 18: Which screen is on top, who holds the keys, and the inspector's rest (S11, section 8)

**Files:**
- Create: `src/core/side/screens.ts`, `src/core/side/keys.ts`, `src/core/side/inspector.ts`
- Test: `test/core/side/screens.test.ts`, `test/core/side/keys.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Keys`, `keys(list:top:compact:)` and `chatArrives` of `App/SplitColumns.swift`; `Side/InspectorRest.swift`. The screens' states are new: natively they were SwiftUI's navigation path.

**Interfaces:**
- Consumes: `HistoryState`, `cleanHistoryState`, `Route`, `Layout` (F19, W2-1); `FleetShown` (Task 5); `FleetRowTarget`, `keyRowTarget`, `chatAndPane`, `sameTarget` (Task 6); `KeyAction` (W2-12, Task 1); `Cell` (F1); `TestClock` (F14).
- Produces:
  - `screens.ts`:

```ts
export type SideScreen = { type: "pane"; sessionId: string } | { type: "session"; id: string } | { type: "steward"; name: string } | { type: "topic"; channel: string };
export function sideScreenOf(state: HistoryState): SideScreen | null;
export function stateFor(screen: SideScreen, under?: HistoryState): HistoryState;
export function shownOf(screen: SideScreen | null): FleetShown | null;        // a pane and no screen show nothing of the fleet
export function opensBy(layout: Layout, current: HistoryState): "push" | "replace";
```

  `sideScreenOf`, in this order: `view` `pane` with a `session_id`, the pane; `view` `session` with a `session_id`, the session; a `steward`, the steward; a `topic`, the topic; else `null`. `stateFor`: a pane is `{ v: 1, session_id, view: "pane" }`, with the `item_id` of `under` when `under` has one (the state W2 pushes for an item's pane); a session `{ v: 1, session_id, view: "session" }`; a steward `{ v: 1, steward }`; a topic `{ v: 1, topic }`. Each passes `cleanHistoryState` unchanged. `opensBy` says how a row of the Fleet's list opens: `push` in the layout `one`; beside a detail (`two`, `three`), `replace` while the entry on top is itself a session, a steward or a topic with no `item_id`, so that stepping through rows leaves one entry behind, and `push` otherwise. A screen opened from inside another (a pane, a topic's steward, an item's header) is always pushed.
  - `keys.ts`:

```ts
export type ListScreen = "stream" | "fleet" | "history";
export type DetailTop = { type: "none" } | { type: "item" } | { type: "chat" } | { type: "session"; id: string } | { type: "steward"; name: string }
  | { type: "topic" } | { type: "other" };
export function detailTopOf(route: Route["name"], side: SideScreen | null, itemKind: string | null): DetailTop;
export interface KeyHolder { listHolds: boolean; target: FleetShown | null }
export function keyHolder(list: ListScreen, top: DetailTop, layout: Layout): KeyHolder;
export function chatArrives(asked: string | null, shown: string | null): boolean;   // only beside what was shown when it was asked
export class FleetSelection {
  readonly selected: Cell<FleetRowTarget | null>;
  select(target: FleetRowTarget | null): void;
  follow(rows: readonly FleetRowTarget[], detail: FleetShown | null): void;
}
export type FleetKeyEffect = { type: "select"; target: FleetRowTarget } | { type: "open"; target: FleetRowTarget } | { type: "chat"; of: FleetShown }
  | { type: "pane"; of: FleetShown } | { type: "back" } | { type: "undo" } | { type: "inspector" } | null;
export function fleetKeyEffect(action: KeyAction, p: { holder: KeyHolder; top: DetailTop; rows: readonly FleetRowTarget[]; selected: FleetRowTarget | null;
  pushed: boolean }): FleetKeyEffect;
```

  `detailTopOf`: a side screen on top decides (`pane` is `other`); else on the route `item` a chat's item is `chat` and any other `item`; else `none`. `keyHolder` (S11, "one screen holds the keys"): in the layout `one` the list holds them only with nothing over it, and there is no target; beside a detail, the screen on top holds its own beside the history and when it is an item or a chat, and otherwise the list holds them, with the session or the steward on top as the target of C and P. `FleetSelection.follow` keeps the selection while its row is drawn, or while `detail` still shows what it selected, and clears it otherwise. `fleetKeyEffect`: `next` and `previous` select `keyRowTarget`'s row while the list holds the keys; `open` opens the selected row, or selects the first when none is; `chat` and `pane` act on the holder's target, else on the session or the steward that is on top, else, while the list holds the keys, on `chatAndPane`'s row; `escape` is `back` while `pushed` (the entry on top is a side screen); `undo` and `inspector` are themselves; anything else, and anything with nothing to act on, is `null`.
  - `inspector.ts`:

```ts
export const INSPECTOR_REST_MS = 1_000;
export class InspectorRest {
  readonly rested: Cell<string | null>;
  rest(id: string | null, sleep: (ms: number, signal: AbortSignal) => Promise<void>, signal: AbortSignal): Promise<void>;
  detailed(selected: string | null): string | null;           // selected, once the selection has rested on it
}
export function inspectorOffered(layout: Layout, route: Route["name"]): boolean;                   // "three", on the stream or an item
export function inspectorShowsPane(inspected: string | null, side: SideScreen | null): boolean;    // false while the detail shows that session's pane
```

  `rest(id)`: a selection already rested on stays so and waits for nothing; else nothing is rested on until `sleep` has waited 1,000 ms, and an aborted wait rests on nothing. So a session passed over within a second is never asked for.

- [ ] **Step 1: Write the failing tests.**

```ts
it("aStateNamesItsScreenByIdentifiersAlone", () => {
  expect(sideScreenOf({ v: 1 })).toBeNull();
  expect(sideScreenOf({ v: 1, item_id: "qna:2b3b5c56de32" })).toBeNull();
  expect(sideScreenOf({ v: 1, item_id: "qna:2b3b5c56de32", session_id: IDS.ares, view: "pane" })).toEqual({ type: "pane", sessionId: IDS.ares });
  expect(sideScreenOf({ v: 1, session_id: IDS.ares, view: "session" })).toEqual({ type: "session", id: IDS.ares });
  expect(sideScreenOf({ v: 1, session_id: IDS.ares })).toBeNull();                          // an id with no word for its screen
  expect(sideScreenOf({ v: 1, steward: "nix-steward" })).toEqual({ type: "steward", name: "nix-steward" });
  expect(sideScreenOf({ v: 1, topic: "nix-config" })).toEqual({ type: "topic", channel: "nix-config" });
  const screens: SideScreen[] = [{ type: "pane", sessionId: IDS.ares }, { type: "session", id: IDS.ares }, { type: "steward", name: "nix-steward" }, { type: "topic", channel: "nix-config" }];
  for (const screen of screens) {
    expect(cleanHistoryState(stateFor(screen))).toEqual(stateFor(screen));                  // nothing in it but what D17 allows
    expect(sideScreenOf(stateFor(screen))).toEqual(screen);
    for (const value of Object.values(stateFor(screen))) expect(String(value)).toMatch(/^[0-9a-z:+-]+$/);
  }
  expect(stateFor({ type: "pane", sessionId: IDS.ares }, { v: 1, item_id: "qna:2b3b5c56de32" })).toEqual({ v: 1, item_id: "qna:2b3b5c56de32", session_id: IDS.ares, view: "pane" });
  expect([shownOf(screens[0]!), shownOf(screens[1]!), shownOf(null)]).toEqual([null, { type: "session", id: IDS.ares }, null]);
});
it("aRowOpensByAPushOnAPhoneAndReplacesTheDetailBesideTheList", () => {
  expect(opensBy("one", { v: 1 })).toBe("push");
  expect(opensBy("one", { v: 1, steward: "nix-steward" })).toBe("push");
  expect(opensBy("three", { v: 1 })).toBe("push");
  expect(opensBy("three", { v: 1, steward: "nix-steward" })).toBe("replace");
  expect(opensBy("two", { v: 1, session_id: IDS.ares, view: "session" })).toBe("replace");
  expect(opensBy("three", { v: 1, session_id: IDS.ares, view: "pane" })).toBe("push");
  expect(opensBy("three", { v: 1, item_id: "qna:2b3b5c56de32", session_id: IDS.ares, view: "session" })).toBe("push");
});
it("oneScreenOfTheColumnsHoldsTheKeysByWhatIsOnTopOfTheDetail", () => {
  const session: DetailTop = { type: "session", id: IDS.andoria }, steward: DetailTop = { type: "steward", name: "nix-steward" };
  for (const list of ["stream", "fleet"] as const) {
    expect(keyHolder(list, session, "three")).toEqual({ listHolds: true, target: { type: "session", id: IDS.andoria } });
    expect(keyHolder(list, steward, "two")).toEqual({ listHolds: true, target: { type: "steward", name: "nix-steward" } });
    for (const top of [{ type: "none" }, { type: "topic" }, { type: "other" }] as DetailTop[]) expect(keyHolder(list, top, "three")).toEqual({ listHolds: true, target: null });
    for (const top of [{ type: "item" }, { type: "chat" }] as DetailTop[]) expect(keyHolder(list, top, "three")).toEqual({ listHolds: false, target: null });
    expect(keyHolder(list, { type: "none" }, "one")).toEqual({ listHolds: true, target: null });
    for (const top of [session, steward, { type: "topic" }, { type: "item" }, { type: "other" }] as DetailTop[]) expect(keyHolder(list, top, "one")).toEqual({ listHolds: false, target: null });
  }
  expect(keyHolder("history", session, "three")).toEqual({ listHolds: false, target: null });
  expect([detailTopOf("fleet", null, null), detailTopOf("fleet", { type: "pane", sessionId: IDS.ares }, null), detailTopOf("item", null, "chat"), detailTopOf("item", null, "poll"),
          detailTopOf("item", { type: "session", id: IDS.ares }, "poll")])
    .toEqual([{ type: "none" }, { type: "other" }, { type: "chat" }, { type: "item" }, { type: "session", id: IDS.ares }]);
});
it("theFleetsKeysActOnTheListAndOnWhatTheDetailShows", () => {
  const rows = keyRows(makeSections(fleetFull()), "host", new Set());
  const effect = (type: KeyAction["type"], top: DetailTop, selected: FleetRowTarget | null, pushed = false, layout: Layout = "three") =>
    fleetKeyEffect({ type } as KeyAction, { holder: keyHolder("fleet", top, layout), top, rows, selected, pushed });
  expect(effect("next", { type: "none" }, null)).toEqual({ type: "select", target: rows[0] });
  expect(effect("next", { type: "none" }, rows[0]!)).toEqual({ type: "select", target: rows[1] });
  expect(effect("previous", { type: "none" }, rows[0]!)).toBeNull();
  expect(effect("open", { type: "none" }, null)).toEqual({ type: "select", target: rows[0] });
  expect(effect("open", { type: "none" }, rows[3]!)).toEqual({ type: "open", target: { type: "steward", name: "nix-steward" } });
  expect(effect("pane", { type: "none" }, { type: "session", id: IDS.andoria })).toEqual({ type: "pane", of: { type: "session", id: IDS.andoria } });
  expect(effect("chat", { type: "steward", name: "nix-steward" }, { type: "session", id: IDS.andoria })).toEqual({ type: "chat", of: { type: "steward", name: "nix-steward" } });
  expect(effect("chat", { type: "none" }, { type: "topic", channel: "fleet" })).toBeNull();
  expect(effect("pane", { type: "session", id: IDS.ares }, null, true, "one")).toEqual({ type: "pane", of: { type: "session", id: IDS.ares } });   // on a phone the detail in front holds its own
  expect(effect("next", { type: "session", id: IDS.ares }, null, true, "one")).toBeNull();
  expect([effect("escape", { type: "session", id: IDS.ares }, null, true), effect("escape", { type: "none" }, null, false)]).toEqual([{ type: "back" }, null]);
  expect([effect("undo", { type: "none" }, null), effect("inspector", { type: "none" }, null), effect("choose", { type: "none" }, rows[0]!)]).toEqual([{ type: "undo" }, { type: "inspector" }, null]);
});
it("theSelectionKeepsTheRowTheDetailStillShows", () => {
  const selection = new FleetSelection(), rows = keyRows(makeSections(fleetFull()), "host", new Set());
  selection.select({ type: "session", id: IDS.andoria });
  selection.follow(rows, null);
  expect(selection.selected.get()).toEqual({ type: "session", id: IDS.andoria });
  selection.follow([], { type: "session", id: IDS.andoria });                               // a search hid its row, and its detail is still shown
  expect(selection.selected.get()).toEqual({ type: "session", id: IDS.andoria });
  selection.follow([], { type: "fleet" });
  expect(selection.selected.get()).toBeNull();
});
it("aSelectionPassingOverASessionAsksForNothing", async () => {
  const rest = new InspectorRest(), clock = new TestClock();
  const first = new AbortController(); void rest.rest(IDS.ares, clock.sleep, first.signal);
  await clock.advance(999);
  expect([rest.rested.get(), rest.detailed(IDS.ares)]).toEqual([null, null]);
  first.abort(); const second = new AbortController(); void rest.rest(IDS.andoria, clock.sleep, second.signal);   // the selection moved on
  await clock.advance(1_000);
  expect([rest.rested.get(), rest.detailed(IDS.andoria), rest.detailed(IDS.ares)]).toEqual([IDS.andoria, IDS.andoria, null]);
  await rest.rest(IDS.andoria, clock.sleep, second.signal);                                 // already rested on: nothing to wait for
  expect(clock.pending).toBe(0);
  void rest.rest(null, clock.sleep, second.signal);
  expect(rest.rested.get()).toBeNull();
});
it("theInspectorIsAWideWindowsAndDrawsNoSecondPane", () => {
  expect([inspectorOffered("three", "stream"), inspectorOffered("three", "item"), inspectorOffered("three", "fleet"), inspectorOffered("two", "item"), inspectorOffered("one", "stream")])
    .toEqual([true, true, false, false, false]);
  expect(inspectorShowsPane(IDS.ares, null)).toBe(true);
  expect(inspectorShowsPane(IDS.ares, { type: "pane", sessionId: IDS.ares })).toBe(false);  // hera reads the session once every 2 s, not twice
  expect(inspectorShowsPane(IDS.ares, { type: "pane", sessionId: IDS.andoria })).toBe(true);
  expect(inspectorShowsPane(null, null)).toBe(false);
});
```

Translate also `FleetTableTests.aChatAskedFromTheListArrivesOnlyBesideWhatWasShownWhenItWasAsked` (on `chatArrives`).

- [ ] **Step 2: Run** `npm test -- test/core/side/screens.test.ts test/core/side/keys.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the three modules.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger.** `InspectorRestTests.swift`: `done`. `FleetTableTests.swift`: `done`; the note names `escapeIsBackFromADetailWhileSomethingLiesUnderItInAStack` as changed by the browser's one history (Escape is Back wherever the entry on top was pushed; the native narrow window's exception, runbook row D43, has no web form). `DetailColumnTests.swift`: `done`: `theSelectionKeepsTheRowTheDetailStillShows` taken; the four tests of SwiftUI's navigation stack (`theStackIsBoundToTheFirstPushedDestinationAlone`, `theStacksSetKeepsTheColumnsScreenAndWhatLiesFurtherUp`, `aPushedScreenPresentsTheDestinationAfterItsOwn`, `backFromThePresentedScreenCutsThePathAfterItsPresenter`) without a counterpart: the browser's history is the stack.

- [ ] **Step 6: Commit**: subject `web: the fleet's screens as identifiers in a state, one holder of the keys, and an inspector that asks only where the selection rests`; paths `web/src/core/side/screens.ts web/src/core/side/keys.ts web/src/core/side/inspector.ts web/test/core/side/screens.test.ts web/test/core/side/keys.test.ts web/test/PORT-LEDGER.md`.

### Task 19: One fleet for a pairing: frames, ticks, purges, and no store (C1.6, S13.13)

**Files:**
- Modify: `src/core/app/session.ts`
- Test: `test/core/app/sessionFleet.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** of `App/InboxApp.swift`: the fleet's frames, its ticks, its purges, `offlineLine`.

**Interfaces:**
- Consumes: `InboxSession`, `SessionDeps` (W2-22, Task 1's `showsText`); `FleetModel` (Tasks 10 to 12, 15); `PaneLease` (Task 17); `offline`, `hm` (F5); `STORES`, `requested` (F12); W2-22's session test fixture.
- Produces, on `InboxSession` (row N11): `readonly fleet: FleetModel`; `readonly paneLease: PaneLease`; `offlineLine(): string` (`offline(hm(lastSyncedMs))` of the connection it last heard, `offline(null)` before any sync).

  **The wiring.**
  - The fleet is made with the session, over the session's own client, clock and `offlineLine`, and `mayRead` is `showsText`'s value. The lease is made over the session's `locks` and `channel`.
  - `changed(change)`: after the session's own work, a change that carries a `fleet` frame is handed to `fleet.frame`, and not awaited: a slow read of the snapshot holds up no change of the stream.
  - `connectionChanged`: on a change to `live` from any other state, `fleet.reconnected()`, not awaited.
  - `setVisible(true)`, and `inputNoted()` when it makes `showsText` true again: `fleet.cameToFront()`, not awaited.
  - `tick(nowMs)`: `fleet.clockMoved()`, every time; and `fleet.readDue(nowMs)` only when the one before has ended, so that a read hera is slow to answer holds up no age and no grey.
  - `purge()`: `fleet.forget()` is its first act, before anything that is awaited. The panes forget by themselves, since each screen that shows one follows `showsText` and `purges` (Task 22).
  - `close()`: `fleet.forget()` and `paneLease.stop()`.

- [ ] **Step 1: Write the failing tests**, on W2-22's fixture, the fleet's calls scripted from Task 2's bodies:

```ts
it("aFleetFrameIsReadAsItsRevisionAndStoresNothing", async () => {
  // The session started and visible, the fleet shown (fleet-full, revision 12). A change whose fleet is { fleet_rev: 13, at: AT }: one more GET /v1/fleet.
  // A change whose fleet is { fleet_rev: 13, ... } again (the snapshot now held is 13): none.
  // No store's records changed for either: the cache's cursor and its keys are what they were.
});
it("aSlowFleetReadHoldsUpNoChangeFromTheStream", async () => {
  // GET /v1/fleet hangs. await session.changed(a change with a fleet frame and one item snapshot) resolves; the stream's view holds the item.
});
it("theTicksReadAQuietFleetAndASlowReadHoldsUpNoTickAndNotTheFleetsClock", async () => {
  // Shown and read at T0. Ticks at each second to T0 + 30 s: one more GET at 30 s. That GET hangs: thirty more ticks begin no other read of the snapshot,
  // and fleet.state.get().ticks has moved by sixty in all.
});
it("comingToTheFrontAndReconnectingReadTheSnapshotAgain", async () => {
  // Shown. setVisible(false) then setVisible(true): one GET /v1/fleet after the return, none while hidden.
  // connectionChanged("backoff", c) then connectionChanged("live", c): one more. With no fleet view shown, neither reads anything.
});
it("aPurgeEmptiesTheFleetBeforeItWaitsForAnything", async () => {
  // Shown, with a detail and a digest held. session.purge(), and on the very next line, with no await between: session.fleet.isEmpty === true.
  // The same for setVisible(false), for the idle purge's tick, and for close().
});
it("aLateReplyAfterAPurgeKeepsNothing", async () => {
  // GET /v1/fleet, GET /v1/sessions/<id> and GET /v1/stewards/<name>?digest=1 each held open by the test. show a detail and readDigest; then session.purge();
  // then the three answers arrive, each holding the text "POSITRON TEXT" in a title, a last response and a digest: session.fleet.isEmpty is still true.
});
it("noStoreHoldsAnythingOfTheFleetAfterEveryFlowOfThisPlan", async () => {
  // One session, visible: the fleet shown and read (fleet-full), the rows asked for, the details of IDS.ares and IDS.positron read, nix-steward's detail and
  // digest read, a chat opened with IDS.andoria, a Digest held and undone, a frame taken, a purge, and the fleet read again.
  // Then JSON.stringify of every record of every one of the nine stores (a CryptoKey named by its type) holds none of:
  // "ares-pipeline" unless an item of the cache carries it (the test's stream holds no item, so it does not), "positron-eval-harness", "ledger-semantics",
  // "pi-translate", "Scoring run 14", "I compared the two migration files", "1 waiting on you", "turn running", "watcher armed", "Keep nix-config's pins",
  // "nix-1", "D-7", "# Digest", "+nix-config", "nix-config changes, pins and host rollouts".
});
it("aRevocationAndAReplacingPairingLeaveNoFleet", async () => {
  // session.close(): the fleet is empty, a later tick reads nothing (mayRead is false), and paneLease holds no lock.
});
it("theOfflineLineIsTheConnections", () => {
  // Before any sync: "Offline". After connectionChanged("live", { lastSyncedMs: T0, ... }): "Offline \u00B7 last synced 14:20".
});
```

Translate, from `FleetAppContractTests.swift`, each under its own name where the tests above do not already carry it: `theFleetNeverReachesTheStoreAndALateReplyKeepsNothing`, `theMacsLockAndItsIdlePurgeEmptyTheFleet` (as the idle purge's part of the fifth test), `aRevocationLeavesNoFleet`, `aPairingWithAnotherGatewayLeavesNoFleetAndTheNewOneIsTicked` (a replacing pairing: the new session's fleet is ticked, the old one's is empty and closed), `theEngineReportsAFleetFrameAndStoresNoneOfIt` (in `test/core/net/sync.test.ts`, on F17's engine: a `fleet` frame's change carries the frame, and the cache is what it was), `aConnectionThatComesBackReadsTheSnapshotAgain`, `theDetailsAndADigestNeverReachTheStoreAndALateDigestKeepsNothing`.

- [ ] **Step 2: Run** `npm test -- test/core/app/sessionFleet.test.ts test/core/net/sync.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement** the wiring in `session.ts`, and nothing else there.

- [ ] **Step 4: Run.** PASS; `npm test`; `npm run build` ends `stamped <64 hex>`.

- [ ] **Step 5: Ledger.** `FleetAppContractTests.swift`: `done`. `InboxAppTests.swift` and `InboxAppContractTests.swift`: the fleet's tests named in their notes, if any, closed.

- [ ] **Step 6: Commit**: subject `web: one fleet for a pairing, fed by the stream's frames and the session's ticks, emptied first at every purge, and in no store`; paths `web/src/core/app/session.ts web/test/core/app/sessionFleet.test.ts web/test/core/net/sync.test.ts web/test/PORT-LEDGER.md`.

### Task 20: The Fleet's screen: the header, the four sections, the table that sorts, the search, the keys

**Files:**
- Create: `src/core/side/fleetScreen.ts`, `src/ui/side/FleetScreen.tsx`, `src/ui/side/FleetHeader.tsx`, `src/ui/side/SessionRow.tsx`, `src/ui/side/ConductorRow.tsx`, `src/ui/side/TopicRow.tsx`, `src/ui/side/SessionsTable.tsx`, `src/ui/side/FleetNav.tsx`, `src/ui/side/navigate.ts`, `src/styles/side.css`
- Modify: `src/ui/Frame.tsx`, `src/ui/App.tsx`, `src/main.tsx` (the style sheet's import)
- Test: `test/core/side/fleetScreen.test.ts`

**Interfaces:**
- Consumes: `FleetModel` (Tasks 10 to 12, 15); `makeSections`, `matching`, `run`, `sessionsDrawn`, `keyRows`, `sortOffered`, `FleetSort`, `FleetRowTarget`, `targetOf`, `sortTitle`, `FLEET_SORTS` (Task 6); `FleetRow`, `ConductorRow`, `TopicRow`, `conductorRow`, `topicRow`, `hostLine` (Task 7); `headerSegments`, `listLine` (Task 8); `clockOld` (Task 5); `FleetRowsOnScreen` (Task 9); `FleetSelection`, `keyHolder`, `detailTopOf`, `fleetKeyEffect`, `chatArrives` (Task 18); `sideScreenOf`, `stateFor`, `opensBy`, `SideScreen` (Task 18); `keyTargetOf`, `FleetKeyTarget` (Task 13); `InboxSession` (`fleet`, `showsText`, `flow`, `tagOf`) (Task 19); `keyAction` (Task 1), `pressOf`, `fieldHasFocus` (W2-24); `routePath`, `cleanHistoryState`, `HistoryState`, `Layout` (F19); `SyncState`, `Connection` (F17); `Health` (F9); `signalOf` (F21); the lines of Task 4; `fleetFixture`, `scriptFleet` (Task 10).
- Produces:
  - `fleetScreen.ts`, everything the screen draws, decided once:

```ts
export type FleetSection =
  | { type: "needs"; title: string; rows: FleetRow[] }
  | { type: "conductors"; title: string; rows: { row: ConductorRow; target: FleetRowTarget | null }[] }
  | { type: "topics"; title: string; rows: TopicRow[]; cut: string | null }
  | { type: "host"; title: string; name: string; line: string | null; rows: FleetRow[]; stopped: { title: string; open: boolean; rows: FleetRow[] } | null }
  | { type: "run"; rows: FleetRow[] };
export interface FleetScreenModel { header: string; old: boolean; line: string | null; sections: FleetSection[]; sort: FleetSort; sortOffered: boolean;
  keyRows: FleetRowTarget[]; drawn: string[] }
export function fleetScreen(p: { fleet: FleetModel; state: SyncState["name"]; connection: Connection; health: Health | null; sort: FleetSort; query: string;
  openGroups: ReadonlySet<string>; layout: Layout; nowMs: number; timeZone: string }): FleetScreenModel;
```

  `header` is `headerSegments(...)` joined by a middle dot between spaces; `old` is `clockOld` of the model's clock, `false` without a snapshot; `line` is `listLine` with `offline` every sync state but `live`. With no snapshot there is no section. Else, of `matching(makeSections(snapshot), query)`: `needs` (`needsYou(n)`, `n` its rows) while it has a row; `conductors` (`stewardsAndConductors`) while it has one, each with `targetOf` its Conductor; `topics` while it has a row or the channels' read was cut, `cut` then `topicsCut`; then, where the sort is `host`, one `host` section for each (`sessionsOn(name)`, `hostLine`, `stopped` with `stoppedGroup(n)` and its rows only while `openGroups` holds the host), and otherwise one `run`. Where `sortOffered(layout)` is false the sort is `host` whatever was asked. Every session's row is `fleet.fleetRow`; a conductor's is `conductorRow` with its session and that session's host from the snapshot and `scannerLastPassAt` the health snapshot's `scanner.last_pass_at`. `keyRows` and `drawn` (`sessionsDrawn`'s ids) are of the same matched sections.
  - `navigate.ts` (UI): `go(path: string, state: HistoryState, how: "push" | "replace"): void`, the one function through which a screen changes the history: `history.pushState` or `replaceState` with `cleanHistoryState(state)`, then the route's and the state's signals of `App.tsx` move. Where W2's `App.tsx` already has such a function, `go` is it, given the `replace` form; W2's own callers keep what they do. And `openSide(screen: SideScreen, how: "push" | "replace"): void` (`go(location.pathname, stateFor(screen, <the current state>), how)`), and `openChatOf(session: InboxSession, target: FleetKeyTarget, shownNow: () => string | null): Promise<void>`: `session.fleet.openChat(target.chatSession)`; on a chat id, and only if `chatArrives(<what shownNow() gave when it was called>, shownNow())`, `session.tagOf(chatId)` and `go(routePath({ name: "item", tag }), { v: 1, item_id: chatId }, "push")`. A refusal's line is the model's `line`, which the list draws.
  - `App.tsx` gains a signal of the current entry's state (`cleanHistoryState(history.state)`, moved with the route), so that `sideScreenOf` of it says which screen is on top.
  - The test ids:

| `data-testid` | Element | Holds |
|---|---|---|
| `fleet` | the list | `data-sort`; `data-old` (`true` once the snapshot is old) |
| `fleet-header` | the header line | its segments, joined |
| `fleet-line` | the one line under it | `listLine`'s, absent when `null` |
| `fleet-search` | an `input type="search"` named `Search` | its words live in the component alone |
| `fleet-section` | a section, with its heading `fleet-section-title` (an `h2`, `tabindex="-1"`) | `data-section`: `needs`, `conductors`, `topics`, `host:<name>`, `run` |
| `host-line`, `topics-cut` | a host's line; `Topics cut at 8 KB` | |
| `session-row` | a session's row | `data-session`, `data-status` (the served status), `data-grey`, `data-positron`, `data-selected`; its accessible name is the row's `accessibilityLabel` |
| `session-word`, `session-reason`, `session-title`, `session-mark`, `session-host`, `session-age`, `session-last`, `session-last-as-of`, `session-as-of` | its parts | the word, absent for a status outside the nine; `reason.text` as served; the title; the role's mark; the host; the age; the last line (`data-grey`); its own `as of`; the row's `as of` |
| `conductor-row` | a conductor's row | `data-conductor`, `data-grey`; parts `conductor-name`, `conductor-topic`, `conductor-word`, `conductor-reason`, `conductor-line`, `conductor-as-of`; `conductor-digest` (the button `Digest`, on a steward's row) |
| `topic-row` | a topic's row | `data-topic`; parts `topic-name`, `topic-line`, `topic-as-of` |
| `row-open` | the `button` that opens a row | on every row that opens something |
| `stopped-group` | `Stopped {n} \u203A`, a `button` with `aria-expanded` | `data-host` |
| `sort-host`, `sort-status`, `sort-activity` | the table's three sorting headers, `button`s in `th` | `aria-sort` on the `th` |
| `fleet-nav-needs`, `fleet-nav-conductors`, `fleet-nav-topics`, `fleet-nav-hosts` | the sidebar's four entries under Fleet, in `three` | `Needs you`, `Stewards and conductors`, `Topics`, `Hosts` |

**What the components do.**
- `FleetScreen.tsx` shows the fleet while it is mounted (`fleet.show({ type: "fleet" })`, `hide` when it goes) and draws `fleetScreen(...)` again on each change of the fleet's state, the sync state, the connection, the health snapshot and its own signals: the sort (`host` at first), the search's words, the open Stopped groups, and a `FleetSelection`. None of the four is kept beyond the tab. It holds one `FleetRowsOnScreen`: an `IntersectionObserver` on the session rows calls `appeared` and `disappeared`; `order` is the model's `drawn`; `shown` is whether the list itself is in front (in the layout `one`, no side screen over it); `windowShowsText` is the session's `showsText`; and after each of those changes it tells `fleet.rowsShown(rows.told, <its own id>)`, and `[]` when it goes.
- A row's `row-open` selects the row and opens it: `openSide(<the target as a screen>, opensBy(layout, <the current state>))`. `stopped-group` opens and closes its host's group. `conductor-digest` is `session.flow.write({ type: "digest", steward }, null)`.
- `SessionsTable.tsx` draws the sessions under the hosts as one `table` with the columns `Status`, `Sessions`, `Host`, `Last activity`: under the sort `host`, a `tbody` for each host with a heading row (`fleet-section` of `host:<name>`) and its Stopped group's row; otherwise one `tbody`, the `run`. The header row, with its three sorting buttons, is drawn only where `sortOffered`; the active sort's `th` has `aria-sort` `ascending`, `descending` for `Last activity`, and the others `none`. In the layout `one` the same markup is laid out as stacked rows by CSS. Needs you is a list of the same row component above it.
- `SessionRow.tsx` draws a `FleetRow` and nothing it works out itself: the word, the reason, the title with its mark, the host, the age, the last line, each `as of`. A grey part has a class and its words, never a colour alone.
- `FleetNav.tsx`, in the sidebar under `nav-fleet` in the layout `three` on the route `fleet`: four buttons, each scrolling its section into view and moving the focus to its heading; `Hosts` goes to the first host's section.
- `Frame.tsx`: on the route `fleet`, in `one` the pane is the Fleet's list, or the side screen on top of it; in `two` and `three` the list pane is the Fleet's list and the detail pane the side screen (Tasks 21 and 22 draw them), empty with none.
- **The keys**, through W2-24's one listener in `App.tsx`: on the route `fleet` the press is read with the screen `fleet`, and its action goes through `fleetKeyEffect` with `keyHolder("fleet", detailTopOf(...), layout)`: `select` selects and scrolls that row into view; `open` opens it as its button does; `chat` is `openChatOf` of `keyTargetOf`'s target, and nothing where that has no session to chat with; `pane` is `openSide({ type: "pane", sessionId }, "push")` where the target has a pane; `back` is `history.back()`; `undo` is `session.flow.undo()`. A handled key calls `preventDefault`.
- `side.css`: sizes in `rem`; every button at least 44 CSS pixels tall; a row's word in a column of fixed width; ages right-aligned with tabular digits; `session-last` clamped to two lines; grey text at a contrast that still passes 4.5:1 in both schemes; the section headings `position: sticky`; no `url(`, no `@import`.

- [ ] **Step 1: Write the failing test.** `fleetScreen.test.ts`, each test beginning with `const { f, model } = await fleetFixture(); scriptFleet(f); await model.show({ type: "fleet" });` (`test/support/fleetFixture.ts`, Task 10; the fourth test scripts `fleet-every-word` instead), with `c = { lastHeardMs: T0, lastSyncedMs: T0, refusalLine: null, clockOff: false }`, `LA = "America/Los_Angeles"`, and `screen = (more: object = {}) => fleetScreen({ fleet: model, state: "live", connection: c, health: null, sort: "host", query: "", openGroups: new Set(), layout: "three", nowMs: T0, timeZone: LA, ...more })`:

```ts
it("theFleetIsItsHeaderAndItsFourSections", () => {
  const s = screen();
  expect(s.header).toBe("Live \u00B7 synced 0 s ago \u00B7 hera 4 \u00B7 remotes 2 \u00B7 clio unreachable 2h");
  expect([s.old, s.line, s.sort, s.sortOffered]).toEqual([false, null, "host", true]);
  expect(s.sections.map((x) => [x.type, "title" in x ? x.title : null]))
    .toEqual([["needs", "Needs you 2"], ["conductors", "Stewards and conductors"], ["topics", "Topics"], ["host", "Sessions \u00B7 hera"],
              ["host", "Sessions \u00B7 andoria-08"], ["host", "Sessions \u00B7 clio"]]);
  const hera = s.sections[3] as Extract<FleetSection, { type: "host" }>;
  expect([hera.line, hera.rows.map((r) => r.title), hera.stopped]).toEqual(["2 archived", ["positron-eval-harness"], null]);
  const conductors = s.sections[1] as Extract<FleetSection, { type: "conductors" }>;
  expect(conductors.rows.map((r) => [r.row.name, r.row.word, r.target])).toEqual([["director", "Idle", { type: "session", id: IDS.director }], ["nix-steward", "Needs you", { type: "steward", name: "nix-steward" }]]);
  expect(s.drawn).toEqual([IDS.ares, IDS.steward, IDS.positron, IDS.andoria, IDS.clio]);
  expect(s.keyRows).toHaveLength(9);
});
it("aSortDrawsOneRunAndAPhoneOffersNone", () => {
  const sorted = screen({ sort: "status" });
  expect(sorted.sections.map((x) => x.type)).toEqual(["needs", "conductors", "topics", "run"]);
  expect((sorted.sections[3] as Extract<FleetSection, { type: "run" }>).rows.map((r) => r.id)).toEqual([IDS.clio, IDS.positron, IDS.andoria]);
  const phone = screen({ sort: "status", layout: "one" });
  expect([phone.sort, phone.sortOffered, phone.sections.filter((x) => x.type === "host").length]).toEqual(["host", false, 3]);
});
it("theSearchKeepsWhatMatchesAndTheKeysFollowIt", () => {
  const s = screen({ query: "nix" });
  expect(s.sections.map((x) => x.type)).toEqual(["needs", "conductors", "topics"]);
  expect(s.keyRows).toEqual([{ type: "session", id: IDS.steward }, { type: "steward", name: "nix-steward" }, { type: "topic", channel: "nix-config" }]);
});
it("aStoppedGroupIsClosedUntilItIsOpenedAndACutIsSaid", async () => {
  // The fleet shown is fleet-every-word. screen(): hera's section has stopped { title: "Stopped 2 \u203A", open: false, rows: [] };
  // with openGroups new Set(["hera"]) its rows are w-stopped and w-queued, whose reason reads "queued; starts when its group has room".
  // The topics section is there with no row and cut "Topics cut at 8 KB". The row of w-new has word null and reason "napping until 15:00".
});
it("anOldSnapshotAndAnEmptyOfflineFleetSayWhatTheyAre", async () => {
  // At nowMs T0 + 90,001 with state "backoff": old is true, header is "Offline \u00B7 last synced 14:20 \u00B7 as of 14:20 \u00B7 hera 4 \u00B7 remotes 2 \u00B7 clio unreachable 2h",
  // every row of every section is grey, and line is null (the header says it).
  // After model.forget() with state "backoff": sections is [], header "Offline \u00B7 last synced 14:20", line "Nothing to show while hera is unreachable".
});
```

- [ ] **Step 2: Run** `npm test -- test/core/side/fleetScreen.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `fleetScreen.ts`, then `navigate.ts`, the components, the frame and the keys as "What the components do". No component holds a literal, a `style` prop, a word of its own or a rule that `fleetScreen` decides.

- [ ] **Step 4: Run everything.** `npm test`: PASS, with the earlier plans' scans over the new files (no sink, no literal, ASCII, no click on a `div`, `rem` sizes) and Task 1's three. `npm run build`: ends `stamped <64 hex>`. If the copy scan flags a line that holds no shown text, mark it `copy-ok:` with its reason; if it flags a shown literal, move the words to `lines.ts` only when Appendix A lists them, and otherwise stop and report.

- [ ] **Step 5: Commit**: subject `web: the Fleet's screen: its header, its four sections, the table that sorts, the search and the keys`; paths `web/src/core/side/fleetScreen.ts web/src/ui/side web/src/ui/Frame.tsx web/src/ui/App.tsx web/src/main.tsx web/src/styles/side.css web/test/core/side/fleetScreen.test.ts`.

### Task 21: A session's detail, a steward's, and a topic (S10.5, S10.6)

**Files:**
- Create: `src/ui/side/SessionDetail.tsx`, `src/ui/side/StewardDetail.tsx`, `src/ui/side/TopicScreen.tsx`, `src/ui/side/OpenItems.tsx`, `src/ui/side/DetailParts.tsx`
- Modify: `src/ui/Frame.tsx`, `src/ui/App.tsx`, `src/ui/item/ItemScreen.tsx`, `src/ui/item/Context.tsx`, `src/ui/item/Panel.tsx`, `src/styles/side.css`

**Interfaces:**
- Consumes: `detailRow`, `detailDoing`, `lastResponseView`, `detailTitle`, `titleIsPositron`, `shownLine`, `openItemsOf`, `detailAskedBy`, `keyTargetOf`, `shownConductor`, `paneSessionOf` (Task 13); `conductorRow`, `topicRow` (Task 7); `DetailPanels`, `panelNext` (Task 14); `PanelHost` and `Panel`'s `onDetail` (Task 1); `Markdown.tsx` (W2-26); `openSide`, `openChatOf`, `go` (Task 20); `sideScreenOf`, `stateFor`, `shownOf` (Task 18); `InboxSession` (Task 19); `pageTitle` (F19); the lines of Task 4, `pane`, `chatAction` (W2-3), `back` (Task 4).
- Produces: the three screens, drawn in the detail pane (or as the one pane in `one`) for a state that `sideScreenOf` reads as a session, a steward or a topic, on whichever route it was pushed (`fleet`, and `item` or `stream` for a screen opened from an item's header); and the test ids:

| `data-testid` | Element | Holds |
|---|---|---|
| `session-detail` | a session's detail | `data-session`, `data-positron` |
| `detail-back` | `Back`, a `button`, where a screen lies under this one | |
| `detail-title` | the screen's heading, an `h1` | a session's title or its id; a steward's name; `+{channel}`. In the content, a Positron session's title shows; in `document.title` it never does |
| `detail-word`, `detail-reason`, `detail-host`, `detail-mark`, `detail-age`, `detail-as-of` | the head | as a row's parts |
| `detail-line` | why the detail's read failed | hera's reason or the offline line |
| `detail-doing`, `detail-doing-as-of` | under the heading `Doing` | the served doing line; its own `as of` |
| `detail-open-items` | under `Open items` or `Open questions` | one `detail-panel` (`data-item`) for each, holding W2's `panel` |
| `last-response` | under its heading `last-response-heading` | `data-format` (`markdown` or `plain`), `data-grey`; with `last-response-as-of`, `last-response-cut` (`Last response cut at 64 KB`), or `last-response-none` (`No last response`) |
| `detail-pane`, `detail-chat` | the foot's `Pane` and `Chat` | `disabled` while the fleet has not listed the session; no `detail-pane` on a steward's |
| `steward-detail` | a steward's detail | `data-steward` |
| `steward-status`, `steward-purpose`, `steward-member`, `steward-decision` | under `Status`, `Purpose`, `Members`, `Decisions` | its Conductor's row; TOPIC.md's purpose (`data-grey`); `{name} \u00B7 {host} \u00B7 {harness}`; a decision's line |
| `steward-digest`, `steward-read-digest` | under `Digest`: the two buttons `Digest` and `Read DIGEST.md` | the second `disabled` while its read is on its way |
| `steward-digest-text`, `steward-digest-cut`, `steward-digest-none`, `steward-digest-failed` | what the read gave | DIGEST.md as Markdown; `DIGEST.md cut at 32 KB`; `No DIGEST.md`; hera's reason or the offline line |
| `topic-screen` | a topic | `data-topic`; `topic-purpose`, `topic-line`, `topic-as-of`, `topic-subscriber` under `Subscribers listed`, and `topic-steward` (the button `Steward {name}`) or `topic-no-steward` (`No steward`) |
| `header-asker` | the asker's title in an item's header (W2-26's button) | pushes where `detailAskedBy` leads |

**What the components do.**
- Each screen shows its part of the fleet while mounted (`fleet.show(...)`, `hide` when it goes) and draws again on each change of the fleet's state and of the session's `purges`. It draws what Task 13's functions give and decides nothing.
- `SessionDetail.tsx`: the head from `detailRow` (the title alone, `Positron item`, while there is none); `detail-line` from `shownLine`; Doing from `detailDoing`; `OpenItems`; the last response from `lastResponseView`: W2's `Markdown` for `markdown`, else the text in a `pre`, with its heading, its `as of` above the text while grey, and the cut's line under it. The foot: `Pane` is `openSide({ type: "pane", sessionId }, "push")`; `Chat` is `openChatOf(session, target, ...)`. Chat is a button that leads to the chat's own screen and its composer: this screen has no field of its own.
- `StewardDetail.tsx`: Status from `conductorRow` of `shownConductor`; Purpose; `OpenItems` under `Open questions`; Members and Decisions from the detail's read; Digest: `steward-digest` is `session.flow.write({ type: "digest", steward }, null)`, `steward-read-digest` is `fleet.readDigest(name)`, and under them what `state.digests` holds for the steward. The foot's `steward-chat` is `openChatOf` for its Conductor's session.
- `TopicScreen.tsx`: the topic of `fleet.topic(channel)`: its purpose as written, its row's line, its subscribers, and `Steward {name}`, which is `openSide({ type: "steward", name }, "push")`.
- `OpenItems.tsx` owns one `DetailPanels` for its detail, calls `setListed(openItemsOf(fleet, what))` and `refresh()` on each change of the fleet's state, the stream's view, the flow's marks and the session's purges, and draws each host with W2's `Panel`, `onDetail` set (where `Panel` takes props and callbacks, the host's `view.screen`, its `armedKey` and its eight methods are what is handed to them): the panel stands in the page's flow, not pinned to the foot; its Next shows only where `panelNext(bar, { onDetail: true })` is not `null`; its options, its Reply and its sheets act as on the item screen, through the host. The panel's Pane is `openSide` of the item's pane session.
- `ItemScreen.tsx` and `Frame.tsx` draw these screens where W2 drew `Later` for the view `session`, and for a steward's and a topic's state on any route. `Context.tsx`: `header-asker` is drawn when `detailAskedBy(item, session.fleet)` is not `null`, and pushes `stateFor` of it.
- `App.tsx`: the title is `pageTitle(counts.unread, positron)`, `positron` true when W2's rule says so or when `titleIsPositron` of the screen on top does. A session's detail, a steward's and a pane are titled by this rule from the first frame, before any read.
- Keys on a detail: Task 20's wiring already routes `chat`, `pane` and `back` by `keyHolder`; on the routes `stream` and `item`, while a session's or a steward's detail is on top, the same three reach it, `next`, `previous` and `open` go to the list beside it where the layout has one, and every other action is dropped.
- Focus: a screen that opens moves the focus to its heading (`tabindex="-1"`); Back returns it to the row or the control that opened it.

- [ ] **Step 1: Write the checks this task can make without a browser.** In `test/policy/ui.test.ts` (W2-28's file), `theDetailsDrawOnlyWhatCoreDecided`: no file under `src/ui/side` names `reason.text`, `status ===`, `last_response`, `open_items` or `open_questions`: a component reads a row or a view of Tasks 7 and 13, never a wire field it would have to interpret. (Planted in Step 3.)

- [ ] **Step 2: Implement** the components and the changes to W2's files as "What the components do".

- [ ] **Step 3: Run everything, and prove the check.** `npm test` and `npm run build`: PASS and `stamped <64 hex>`. Then add `const word = session.status === "idle";` to `SessionDetail.tsx`: `theDetailsDrawOnlyWhatCoreDecided` FAILS; remove it: PASSES.

- [ ] **Step 4: Commit**: subject `web: a session's detail, a steward's and a topic, their open items as panels and their text as Markdown`; paths `web/src/ui/side web/src/ui/Frame.tsx web/src/ui/App.tsx web/src/ui/item/ItemScreen.tsx web/src/ui/item/Context.tsx web/src/ui/item/Panel.tsx web/src/styles/side.css web/test/policy/ui.test.ts`.

### Task 22: The pane's screen: one text node, the other-window line, Copy (S6.9, 7.8)

**Files:**
- Create: `src/ui/side/PaneScreen.tsx`
- Modify: `src/ui/Frame.tsx`, `src/ui/item/ItemScreen.tsx`, `src/styles/side.css`, `test/policy/ui.test.ts`

**Interfaces:**
- Consumes: `PaneModel` (Task 16); `PaneScreenModel`, `PaneScreenView` (Task 17); `staysAtFoot` (Task 16); `InboxSession` (`paneLease`, `fleet`, `showsText`, `purges`, `stored`, `offlineLine`) (Task 19); `paneSessionOf`, `shownSession` (Task 13); `copyText` (W2-22's `src/ports.ts`); `sideScreenOf` (Task 18); the lines `pane`, `copy`, `back`, `showItHere` (Task 4).
- Produces: `PaneScreen` (the whole screen, with its bar) and `PaneBody` (the text alone, which Task 23's inspector draws), and the test ids:

| `data-testid` | Element | Holds |
|---|---|---|
| `pane` | the screen | `data-session`, `data-turn` (`away`, `reading`, `elsewhere`) |
| `pane-back`, `pane-copy` | the bar's `Back` and `Copy` | `Copy` is `disabled` until the session's host is known |
| `pane-as-of`, `pane-line` | under the bar | `as of {HH:MM:SS}`; hera's refusal or the offline line |
| `pane-scroll` | the box the text scrolls in | |
| `pane-text` | a `pre` | `data-cut`; exactly one text node, `drawn.text` |
| `pane-elsewhere`, `pane-show-here` | in the text's place while another view polls | `The pane is open in another window.`; the button `Show it here` |

**What is built.**
- `PaneScreen.tsx` makes one `PaneModel` and one `PaneScreenModel` for its session, over the session's client, `paneLease` and `offlineLine`. The host for Copy is the stored item's of the state's `item_id` when `paneSessionOf` of it names this session, else `shownSession(fleet, id)`'s; where neither knows it, the screen asks `fleet.refresh()` once, and Copy waits.
- It calls `setShown(...)` with whether it is the screen on top and the session's `showsText` is true, again at each change of either and of `purges`; and `close()` when it goes. So a hidden page, an idle purge and a pushed screen each stop the reads, let the lock go and drop the text, and the return starts them again.
- The text is drawn as `<pre data-testid="pane-text">{drawn.text}</pre>` and in no other way. The file imports no parser and draws no anchor (Task 1's scan).
- **How it scrolls.** The `pre` keeps its lines unwrapped (`white-space: pre`, `tab-size: 8`, a monospaced face of the system's) inside `pane-scroll`, which fills the screen under the bar and scrolls both ways by itself (`overflow: auto`, `overscroll-behavior: contain`), so that on a phone the page never moves sideways and a long line is reached by panning the box. It opens at its foot, where a terminal's prompt is; when new text comes it stays at the foot only if `staysAtFoot` said it was there before the text changed, and otherwise keeps John's place. The text can be selected (`user-select: text`), and the box takes the focus (`tabindex="0"`) so that the arrow keys and Space scroll it.
- `Copy` is `copyText(model.attach())`. Nothing is typed into the session, and the screen has no field.
- `Show it here` is `model.showHere()`.
- Keys: Escape is Back (`history.back()`); every other action is dropped while a pane is the screen on top in the layout `one`.
- `ItemScreen.tsx` and `Frame.tsx` draw `PaneScreen` where W2 drew `Later` for the view `pane`, and for a pane's state on the route `fleet`.

- [ ] **Step 1: Write the failing check.** In `test/policy/ui.test.ts`, `thePaneScreenDrawsThroughNoParser`: `scanPaneParser` over the real `src/ui/side/PaneScreen.tsx`, `src/core/side/pane.ts` and `src/core/side/paneScreen.ts` finds nothing; `PaneScreen.tsx` holds `<pre` exactly once and the text `{drawn.text}` exactly once; and it holds no `<a`, no `<input` and no `<textarea`.

- [ ] **Step 2: Run** `npm test -- test/policy/ui.test.ts`. Expected: FAIL (the file does not exist).

- [ ] **Step 3: Implement** the screen as "What is built".

- [ ] **Step 4: Run everything.** `npm test` and `npm run build`: PASS and `stamped <64 hex>`; W2-2's bundle test still counts `innerHTML` as Preact's own.

- [ ] **Step 5: Prove the check by a planted violation**: in `PaneScreen.tsx` replace the `pre`'s child by `<Markdown text={drawn.text} />` with its import: `thePaneScreenDrawsThroughNoParser` and Task 1's `theSourcesOfTheFleetAreClean` FAIL; restore: PASS. `git status --short` then shows only this task's files.

- [ ] **Step 6: Commit**: subject `web: the pane's screen: one text node in a box that scrolls by itself, the other-window line, and Copy`; paths `web/src/ui/side/PaneScreen.tsx web/src/ui/Frame.tsx web/src/ui/item/ItemScreen.tsx web/src/styles/side.css web/test/policy/ui.test.ts`.

### Task 23: The inspector, a fourth pane toggled by I (S11, section 8)

**Files:**
- Create: `src/ui/side/Inspector.tsx`
- Modify: `src/ui/Frame.tsx`, `src/ui/App.tsx`, `src/styles/side.css`, `src/styles/base.css`

**Interfaces:**
- Consumes: `InspectorRest`, `inspectorOffered`, `inspectorShowsPane` (Task 18); `detailRow`, `lastResponseView`, `shownLine`, `paneSessionOf` (Task 13); `headerLines` (W2-11); `PaneBody` (Task 22); `Markdown.tsx` (W2-26); W2-26's item on screen and W2-24's `StreamSelection`; `sideScreenOf` (Task 18); the line `inspector` (Task 4).
- Produces: the inspector, and the test ids:

| `data-testid` | Element | Holds |
|---|---|---|
| `inspector` | the fourth pane, an `aside` named `Inspector` | `data-session`, the session it shows, absent while it shows none |
| `inspector-toggle` | the button `Inspector` in the detail pane's bar | `aria-pressed`; drawn only where `inspectorOffered` |
| `inspector-status` | the item's status line | W2-11's `headerLines(item).status` |
| `inspector-word`, `inspector-reason`, `inspector-as-of` | the session's head | as a row's parts |
| `inspector-last` | its last response | as `last-response` |
| `inspector-pane` | its pane | `PaneBody` |

**What is built.**
- The switch is a signal of `App.tsx`, off at first and a tab's own. `inspector-toggle` and the action `inspector` (the key I, Task 1) turn it, wherever `inspectorOffered(layout, route)`; elsewhere the key does nothing and the button is not drawn. `Frame.tsx` draws the fourth pane beside the detail while the switch is on.
- The inspected item is the one the detail pane shows, else the stream's selected row's; its session is `paneSessionOf(item)`, none for an item no session asks. The status line is drawn at once, from the item.
- The rest waits for the selection to rest: on each change of the inspected session the component aborts the wait before and calls `rest(id, sleep, signal)`; only for `rested.detailed(id)` does it show the fleet's part (`fleet.show({ type: "session", id })`, `hide` for the one before), so that J and K over the stream ask hera for nothing they pass.
- Then: the head from `detailRow`, the last response from `lastResponseView`, and `PaneBody` for that session, through the same `PaneScreenModel` and lease as any pane's. While `inspectorShowsPane(id, sideScreenOf(state))` is false, because the detail pane shows that session's pane, the inspector draws no pane and makes no `PaneScreenModel`.
- The inspector has no title of its own beyond the word `Inspector`, and the page's title follows the detail pane, as before.
- `base.css` and `side.css`: the fourth column in `three`, at least 20rem wide, the detail keeping at least 28rem; below that the inspector is not offered.

- [ ] **Step 1: Write the failing check.** In `test/policy/ui.test.ts`, `theInspectorAsksOnlyThroughItsRest`: `src/ui/side/Inspector.tsx` holds `fleet.show(` only inside the branch that `detailed(` guards (the file holds `detailed(` at least once, and no `fleet.show(` before its first `detailed(`), and holds no `loadSession(` and no `sessionDetail(` at all.

- [ ] **Step 2: Run** `npm test -- test/policy/ui.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the inspector, the switch and the frame's fourth pane.

- [ ] **Step 4: Run everything.** `npm test` and `npm run build`: PASS and `stamped <64 hex>`.

- [ ] **Step 5: Commit**: subject `web: the inspector: the selected item's session in a fourth pane, asked for only where the selection rests`; paths `web/src/ui/side/Inspector.tsx web/src/ui/Frame.tsx web/src/ui/App.tsx web/src/styles/side.css web/src/styles/base.css web/test/policy/ui.test.ts`.

---

Tasks 24 to 26 need the gateway stream as "What this plan needs from the gateway stream" states it, and `gateway/.venv`. Each test that changes the fixture fleet puts it back in a `finally`, by Task 24's `restoreFleet`, so that the specs run in any order.

**The seventeen rows of phase 2B's dashboard run** (`app/README.md`), and where each is carried:

| Row | Its path | Test | Task | Not run headless, and why |
|---|---|---|---|---|
| 1 | the Fleet, its header and sections | `row1TheFleetOpensWithItsHeaderAndSections` | 25 | |
| 2 | each word with its reason | `row2EveryWordWithItsReasonAsServed` | 25 | |
| 3 | a row left on screen for a minute | `row3RowsOnScreenAreAskedForAloneAndKeepTheirLines` | 25 | what hera's own log shows of its reads: the gateway's row |
| 4 | `dev-fleet set dev-idle` while the Fleet shows | `row4ASetShowsWithinTwentySecondsWithNoReload` | 25 | |
| 5 | `dev-fleet set --remote dev-remote reachable=false` | `row5AnUnreachableHostGreysItsRowsAtOnce` | 26 | |
| 6 | `dev-fleet set --mail paused=true` | `row6MailPausedShowsInTheHeader` | 26 | against the real fleet in one project: hera reads its doctor every 5 minutes |
| 7 | the Fleet untouched, then `serve` stopped | `row7AQuietFleetAgesAndAStoppedGatewayGreysEverythingAtNinetySeconds` | 26 | the restart's lower revision: the harness pauses its gateway and cannot replace it (Task 10 holds it) |
| 8 | Fleet, a session, Chat | `row8ThreeTapsReachASessionsChat` | 25 | the message and its reply: the chat's plan |
| 9 | `dev-positron`: row, detail, Chat, Home and back | `row9APositronSessionsRowDetailAndTitle` | 25 | the system's own snapshot of the page: John's device row |
| 10 | a session's detail | `row10ASessionsDetail` | 25 | |
| 11 | `dev-steward`'s detail | `row11TheStewardsDetail`, `row11TheDecisionJohnGaveIsListed` | 25 | `Sent` then `Applied` inline against hera: the fleet asks its one question once (Task 14 holds it); the Digest's reply in the chat: the chat's plan |
| 12 | `dev-quiet-steward` | `row12ThePausedSteward` | 25 | |
| 13 | `dev-ops` | `row13AConductorThatIsNeithersIsASessionWithItsMark` | 25 | its message: the chat's plan |
| 14 | a topic | `row14ATopic` | 25 | |
| 15 | an item's header | `row15AnItemsHeaderOpensItsSessionOrItsSteward` | 25 | |
| 16 | the wide layout with a hardware keyboard | `row16TheWideFleetWithAKeyboard` | 26 | Cmd-3, which a tab's browser keeps: `G` then `F` is W5's. The keys themselves run: Playwright types Return, which XCTest could not |
| 17 | the store after the run | `row17NothingOfTheFleetIsInAnyStore` | 25 | |

### Task 24: What the dashboard's end-to-end tests need beyond W2's harness

**Files:**
- Create: `e2e/support/fleetPage.ts`
- Test: `e2e/fleetHarness.spec.ts`
- Modify: `README.md`

**Interfaces:**
- Consumes: W2-29's helpers (`fleet`, `watch`, `setVisibility`, `alter`, `dump`, `openItem`), F22's and F23's fixtures (`test`, `expect`, `profile`, `page`, `fresh`, `guard`), `readEnv`; the test ids of Tasks 20 to 23.
- Produces, from `e2e/support/fleetPage.ts`:

```ts
export function setFleet(args: string[]): unknown;                           // fleet(["set", ...args]); throws its stderr for a status other than 0; gives the JSON line it printed
export function restoreFleet(): void;                                        // the three sets below, each ignored if the fleet already reads so
export async function openFleet(page: Page): Promise<void>;                  // clicks nav-fleet and waits until fleet-header holds "hera "
export function sessionRow(page: Page, title: string): Locator;              // the first session-row whose session-title is exactly the title
export function conductorRow(page: Page, name: string): Locator;             // the conductor-row whose data-conductor is the name
export function topicRow(page: Page, channel: string): Locator;              // the topic-row whose data-topic is the channel
export async function openSession(page: Page, title: string): Promise<string>;   // clicks that row's row-open, waits for session-detail, gives its data-session
export async function lastFleet(page: Page): Promise<{ sessions: { id: string; title: string | null; host: string; status: string; reason: { text: string }; last_activity_at: string | null }[] }>;
export function paneRequests(page: Page): { times: number[]; statuses: number[] };   // every GET of a pane this page made from now on, by page.on("request") and "response"
```

  `restoreFleet` runs `set dev-idle status=waiting substate=idle-at-empty-prompt detail= background=none`, `set --remote dev-remote reachable=true` and `set --mail paused=false`. `lastFleet` gives the JSON of the newest `GET /v1/fleet` answer the page received (a `page.on("response")` listener that `openFleet` installs), so that a test compares what is drawn with the bytes hera served.

- [ ] **Step 1: Write the failing test.** `e2e/fleetHarness.spec.ts`: `theFleetOpensAndTheHelpersReadIt` (`openFleet`; `sessionRow(page, "dev-idle")` is visible, or becomes so after `stopped-group` of `hera` is opened if it is not; `(await lastFleet(page)).sessions.length` is at least 20; `conductorRow(page, "director")` and `topicRow(page, "dev-fleet")` are visible; the `guard`'s lists are empty); `aSetIsSeenAndPutBack` (`setFleet(["dev-idle", "status=running", "substate=running"])` gives an object; `restoreFleet()` then runs without throwing, twice).

- [ ] **Step 2: Run** `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/fleetHarness.spec.ts`. Expected: FAIL (no `fleetPage.ts`).

- [ ] **Step 3: Implement** the helpers.

- [ ] **Step 4: Run** the same. Expected: PASS in the four projects.

- [ ] **Step 5: `README.md`**, "End-to-end tests": the dashboard's specs, that each puts the fixture fleet back, and that `row6`'s real run and the steward's decision row run in `chromium-desktop` alone (Tasks 25 and 26 say why).

- [ ] **Step 6: Commit**: subject `web: what the dashboard's end-to-end tests need: the fleet's rows found, set and put back`; paths `web/e2e/support/fleetPage.ts web/e2e/fleetHarness.spec.ts web/README.md`.

### Task 25: The dashboard's run, in both engines (phase 2B's rows 1 to 4, 8 to 15 and 17)

**Files:**
- Test: `e2e/fleet.spec.ts`, `e2e/fleet-detail.spec.ts`, `e2e/zzz-steward-detail.spec.ts`

**Interfaces:**
- Consumes: Task 24's helpers; W2-29's (`openForm`, `paneText`, `openItem`, `watch`, `setVisibility`, `dump`); Appendix A's lines.
- Produces: the rows of `app/README.md`'s "Phase 2B's dashboard run", each a test named for its row. Rows 5, 6, 7 and 16 are Task 26's.

- [ ] **Step 1: Write the specs.** Every test begins with `openFleet(page)` unless it says otherwise.

`e2e/fleet.spec.ts`:
  - `row1TheFleetOpensWithItsHeaderAndSections`: `fleet-header` matches `/^Live \u00B7 synced \d+ s ago \u00B7 hera \d+ \u00B7 remotes \d+/`; the `fleet-section`s' `data-section` values begin `needs`, `conductors`, `topics`, `host:hera`, and hold `host:dev-remote`; their titles read `/^Needs you \d+$/`, `Stewards and conductors`, `Topics`, `Sessions \u00B7 hera`; hera's `host-line` holds `1 archived`; hera's `stopped-group` reads `/^Stopped \d+ \u203A$/` with `aria-expanded="false"`; the three `topic-row`s are `dev-fleet`, `dev-quiet` and `fleet`. On a phone project the page does not scroll sideways (`document.documentElement.scrollWidth <= innerWidth`), and `sort-status` is absent.
  - `row2EveryWordWithItsReasonAsServed`: after `stopped-group` is opened, for every `session-row` on the page: its `session-reason` text is exactly the `reason.text` that `lastFleet(page)` holds for its `data-session`, its `data-status` is that session's `status`, and its `session-word` is the word of the test's own table of the nine for that status. The rows for `dev-auth` (`Error`, `authentication failed`), `dev-exited` (`process exited with code 137`), `dev-workflow` (`Working`, `background workflow running`), `dev-doorbell` (`Idle`, `at its prompt; a background shell runs`) and `dev-queued` (`Stopped`, `queued; starts when its group has room`) read so; no row is titled `dev-archived`; and `conductorRow(page, "dev-quiet-steward")` reads `Paused` in `conductor-word` and `/^paused since \d\d:\d\dZ$/` in `conductor-reason`.
  - `row3RowsOnScreenAreAskedForAloneAndKeepTheirLines`: with the list left untouched for 65 s: every `GET /v1/sessions?ids=` the page made names at most 50 ids, each of them the `data-session` of a `session-row` that was in the viewport when the test began; no two of those requests began less than 1,900 ms apart; at least two began between 25 s and 35 s apart; none answered 429; and a row in the viewport holds a `session-last` that matches `/^(said( \d\d:\d\d)? "|doing: )/`. (What hera's log shows of its own reads is the gateway's row; this one is the client's half.)
  - `row4ASetShowsWithinTwentySecondsWithNoReload`: a mark is set on `window`; `setFleet(["dev-idle", "status=running", "substate=running"])`; within 20 s `sessionRow(page, "dev-idle")` reads `Working` and `turn running`; the mark is still there; `restoreFleet()`.
  - `row9APositronSessionsRowDetailAndTitle`: `sessionRow(page, "dev-positron")` shows its title, with `data-positron="true"`; `openSession`: `detail-title` reads `dev-positron`, the page's title is `Positron item`, and `history.state` equals `{ v: 1, session_id: <its id>, view: "session" }`; `detail-chat`: the URL is `/item/<16 hex>` and the title still `Positron item`. Back to the Fleet; `setVisibility(page, "hidden")`: `cover` is visible; visible again: `fleet-header` reads Live again and the rows come back, first without a `session-last` and then with one. (What the system's own snapshot of the page showed is John's device row.)
  - `row13AConductorThatIsNeithersIsASessionWithItsMark`: `sessionRow(page, "conductor-dev-ops")` stands under `host:hera` with `session-mark` `conductor`; its detail's `detail-chat` posts `POST /v1/chats` with that session's id and opens `/item/<16 hex>`.
  - `row14ATopic`: `topicRow(page, "dev-fleet")` opened: `detail-title` reads `+dev-fleet`, `topic-purpose` `The fixture fleet's pins`, `topic-line` matches `/^\d+ posts? in 7 days \u00B7 last (\d\d:\d\dZ|post none) \u00B7 \d+ members?$/`, and `topic-steward` reads `Steward dev-steward` and opens `steward-detail` with `data-steward="dev-steward"`; `history.state` is then `{ v: 1, steward: "dev-steward" }`. The topic `fleet` reads `No steward`.
  - `theDashboardMeetsSectionEightsRulesForControlsAndGrey`: every `button` under `fleet` is at least 44 CSS pixels tall; every `session-row` is reached by Tab through its `row-open`, whose accessible name is the row's own; `strip` is in the page with `aria-live="polite"`; and, with `dev-remote` made unreachable so that grey rows exist, the contrast of a grey `session-reason` against its background, computed from the two colours, is at least 4.5 in the light scheme and in the dark (`page.emulateMedia({ colorScheme })`). With `reducedMotion: "reduce"` opening a detail runs no transition longer than 100 ms. `restoreFleet()` after.
  - `row17NothingOfTheFleetIsInAnyStore`, the last test of the file: after the tests above, a reload, then `dump(page)`: it holds none of `dev-running`, `dev-workflow`, `dev-doorbell`, `dev-limited`, `dev-auth`, `dev-exited`, `dev-queued`, `dev-hooklag`, `conductor-dev-ops`, `dev-remote-workflow`, `dev-remote-shell`, `turn running`, `background workflow running`, `at its prompt`, `ledger-check`, `The fixture fleet's pins`, `dev-worker`, nor the first 40 characters of any `said` that a `GET /v1/sessions` answered during the file; and `history.state` holds only identifiers and `view`.

`e2e/fleet-detail.spec.ts`:
  - `row8ThreeTapsReachASessionsChat`: from the stream: `nav-fleet`, `sessionRow(page, "dev-prose")`'s `row-open`, `detail-chat`: three taps; `watch` holds one `POST /v1/chats` whose body is `{ session: <dev-prose's id> }`; the URL is `/item/<16 hex>` and `history.state` equals `{ v: 1, item_id: "chat:" + <that id> }`. (The message and its reply are the chat's plan's.)
  - `row10ASessionsDetail`: `openForm("dev-menu")`, then `openSession(page, "dev-menu")`: `detail-word` and `detail-reason` read what `lastFleet` served for it; under `Open items` one `detail-panel` holds its menu's options; `last-response-heading` matches `/^Last response \d\d:\d\d$/` and `last-response` has `data-format="markdown"`. Option 2 tapped in the panel: `strip` reads `Answered 2 \u00B7 dev-menu` with `strip-undo`; Undo: the options are back and `paneText("dev-menu")` holds no answer. `detail-pane`: `pane` with `data-turn="reading"`, a `pane-text` that holds the last line of `paneText("dev-menu")` that is not blank, `pane-as-of` matching `/^as of \d\d:\d\d:\d\d$/`, and no field anywhere in it. Back, and `openSession(page, "dev-workflow")`: `detail-doing` reads `workflow: ledger-check \u00B7 3/5 \u00B7 6m12s`; `dev-doorbell`'s reads `background shell`, though its row showed what it said.
  - `row11TheStewardsDetail`: `conductorRow(page, "dev-steward")` opened: `steward-status` holds `+dev-fleet` and a line matching `/tick 15 \u00B7 open \d+ \u00B7 active \d+ \u00B7 last post /`; `steward-purpose` is not empty; a `steward-member` reads `dev-worker \u00B7 hera \u00B7 claude`; each `steward-decision` matches `/^D-\d+ \d\d:\d\dZ \u00B7 /`. `steward-read-digest`: `steward-digest-text` is not empty. `steward-digest`: `strip` reads `Digest \u00B7 dev-steward` with Undo; Undo within the hold: `paneText("conductor-dev-steward")` holds no `> digest`. While its question `dev-1` is open: its `detail-panel` shows the letters; one tapped: `strip` begins `Answered` with Undo; Undo: the letters are back.
  - `row12ThePausedSteward`: `conductorRow(page, "dev-quiet-steward")` reads `Paused` and its line matches `/^(tick 15 \u00B7 open 0 \u00B7 active 0 \u00B7 last post .+|no STATUS)/`; its detail's `steward-read-digest` gives `steward-digest-none` reading `No DIGEST.md`.
  - `row15AnItemsHeaderOpensItsSessionOrItsSteward`: from the stream, `openItem(page, "dev-permission")`, `header-asker`: `session-detail` whose `detail-title` is `dev-permission`, with `history.state` `{ v: 1, session_id: <its id>, view: "session" }`; Back returns to the item. While `dev-1` is open: its item's `header-asker` opens `steward-detail` with `data-steward="dev-steward"`.

`e2e/zzz-steward-detail.spec.ts`, `chromium-desktop` alone (it sorts after W2-31's `zz-steward.spec.ts`, which answers the fleet's one steward question there): `row11TheDecisionJohnGaveIsListed`: the steward's detail holds a `steward-decision` matching `/^D-\d+ \d\d:\d\dZ \u00B7 dev-1 [A-D] \u00B7 by John$/`, and no `detail-panel` for `dev-1`.

- [ ] **Step 2: Run** `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- e2e/fleet.spec.ts e2e/fleet-detail.spec.ts e2e/zzz-steward-detail.spec.ts`. Expected: PASS in the four projects (the last file in one). A test that fails for the product's sake names a gap: it is fixed in the file of Tasks 1 to 23 that owns it, with that task's own unit test extended first, and named in the result. A row that fails because the fixture fleet does not read as `gateway/README.md` says is the gateway stream's: stop and report it with what the page showed and what `lastFleet` held.

- [ ] **Step 3: Commit**: subject `web: the dashboard's run: the Fleet, each word as served, the details, a topic and the header's link, in WebKit and Chromium`; paths `web/e2e/fleet.spec.ts web/e2e/fleet-detail.spec.ts web/e2e/zzz-steward-detail.spec.ts` (and any product file Step 2 named, with its test).

### Task 26: Staleness, the pane in two tabs, the wide layout, Positron and hostile text, and the phase's record

**Files:**
- Test: `e2e/fleet-stale.spec.ts`, `e2e/pane.spec.ts`, `e2e/fleet-wide.spec.ts`; additions to `e2e/positron.spec.ts` and `e2e/hostile.spec.ts` (W2-34's)
- Modify: `README.md`, `test/PORT-LEDGER.md`

**Interfaces:**
- Consumes: Task 24's helpers; W2-29's; F22's `pauseGateway`, `resumeGateway`; `profile.context`, in which the two-tab tests open two pages.

- [ ] **Step 1: Write the specs.**

`e2e/fleet-stale.spec.ts`:
  - `row5AnUnreachableHostGreysItsRowsAtOnce`: `setFleet(["--remote", "dev-remote", "reachable=false"])`. Within 90 s both of its rows have `data-status="unreachable"`; at that same sight each has `data-grey="true"`, the word `Unreachable`, a reason matching `/^dev-remote unreachable since \d\d:\d\d$/`, `session-as-of` matching `/^as of \d\d:\d\d$/`, and, where it has a `session-last`, that line with `data-grey="true"` and no `session-last-as-of` beside it; `fleet-header` holds `/dev-remote unreachable (now|\d+m)/`. `reachable=true`: within 90 s neither row is grey.
  - `row6MailPausedShowsInTheHeader`: in every project, `alter(page, "**/v1/fleet", ...)` sets `hosts[0].mail_paused` to `true`: within 35 s `fleet-header` holds `mail paused on hera`. In `chromium-desktop` alone, with `test.setTimeout(420_000)` and no interception: `setFleet(["--mail", "paused=true"])`, and within 330 s the header holds it (hera's doctor is read every 5 minutes); `paused=false` after.
  - `row7AQuietFleetAgesAndAStoppedGatewayGreysEverythingAtNinetySeconds`: the Fleet left untouched for 70 s: no `session-row` of a reachable host is grey, `fleet` has `data-old="false"`, and at least one `session-age` reads a later minute than it did. `pauseGateway()`. 50 s on, `fleet-header` begins `Offline \u00B7 last synced` and rows are still drawn. Within 125 s of the pause: `fleet` has `data-old="true"`, the header matches `/^Offline \u00B7 last synced \d\d:\d\d \u00B7 as of \d\d:\d\d \u00B7 /`, every `session-row`, `conductor-row` and `topic-row` has `data-grey="true"`, and there is no `fleet-line` (the header says it once). `resumeGateway()`, in a `finally`: within 60 s the header begins `Live`, `data-old` is `false`, and `dev-idle`'s row is not grey. (The lower revision after a restart is Task 10's `aLowerRevisionAfterARestartReadsAgain`: the harness stops a gateway and cannot start another on its port.)

`e2e/pane.spec.ts`:
  - `thePaneIsOpenInOneWindowAtATime` (7.8, section 11): two pages `a` and `b` of `profile.context`, each with `paneRequests`. In `a`: the Fleet, `dev-menu`'s detail, `detail-pane`: `data-turn="reading"` and text. In `b`: the same: `data-turn="elsewhere"`, `pane-elsewhere` reads `The pane is open in another window.`, `pane-show-here` reads `Show it here`, and there is no `pane-text`. Over the next 12 s: `b` made no request for a pane; `a` made between 4 and 7; no answer to either was 429. `b`'s `pane-show-here`: within 5 s `b` is `reading` with text and `a` is `elsewhere` with the line and no text; over the next 12 s `a` made none and `b` between 4 and 7. `b` goes Back: `a` still draws the line; `a`'s `pane-show-here`: `reading` again. Over the whole test no pane request of either page answered 429, but for at most one within a second of a hand-over, which the page waited out with nothing shown.
  - `aHiddenTabPollsNoPane`: one page with a pane `reading`; `setVisibility(page, "hidden")`: `cover` shows, and over 6 s the page makes no request for a pane; visible again: `reading` within 5 s, the text back.
  - `copyGivesTheAttachCommand`: `navigator.clipboard.writeText` replaced in the page by a function that records its argument. `dev-menu`'s pane, `pane-copy`: the record is exactly `agent-deck session attach <its id>`. `dev-remote-shell`'s pane (opened by P on its selected row in a desktop project, by `detail-pane` on a phone): the record is `ssh -t dev-remote agent-deck session attach <its id>`, whatever the pane itself reads.
  - `thePaneScrollsInItsOwnBoxAndOpensAtItsFoot`: `pane-text`'s computed `white-space` is `pre` and its `user-select` is not `none`; `pane-scroll`'s `scrollTop + clientHeight` is within 2 of its `scrollHeight`; the document does not scroll sideways (`document.documentElement.scrollWidth <= innerWidth`), in the phone projects too; and `pane` holds no `input`, `textarea` or element with `contenteditable`.

`e2e/fleet-wide.spec.ts`, the desktop projects (the phone projects run only its last test):
  - `row16TheWideFleetWithAKeyboard`: `data-layout` is `three`; the sidebar holds the four `fleet-nav-*` entries, reading `Needs you`, `Stewards and conductors`, `Topics`, `Hosts`, and `fleet-nav-topics` brings the Topics section's heading into view. `j`, `j`, `k`: the first row, the second, then the first again has `data-selected="true"`, and a held `j` (`keyboard.down` with its repeats) moves one row. `Enter` opens the selected row's detail beside the list, and the selection is kept; `o` does the same; opening a second row leaves one history entry for the detail (Back returns to the bare Fleet). `sort-status`: its `th` has `aria-sort="ascending"`, `fleet` has `data-sort="status"`, and the `data-status` values of the run's rows follow the test's own table of C3.8's precedence, a status outside the nine after `idle` and before `stopped`; `sort-activity`: the rows' sessions follow `lastFleet`'s `last_activity_at`, newest first, those with none last; `sort-host`: the host sections are back. With a session's detail open: `p` opens its pane and `Escape` returns; `c` posts `POST /v1/chats`. (The native row's Cmd-3 is `G` then `F`, W5's; `nav-fleet` stands for it here. Its "Fleet in a window of its own" is a second tab, which `pane.spec.ts` opens.)
  - `theInspectorFollowsTheSelectedItem`: on `/stream`: `i`: `inspector` shows and `inspector-toggle` has `aria-pressed="true"`. `dev-menu`'s item opened: `inspector-status` reads at once; within 4 s `inspector-word` and `inspector-reason` read what `GET /v1/fleet` served for its session, `inspector-last` holds its last response, and `inspector-pane` holds pane text. `j` pressed three times within 600 ms: of the sessions passed, `GET /v1/sessions/<id>` was asked only for the one the selection rested on. `p`: the detail shows the pane, `inspector-pane` is gone, and over 8 s the page's pane requests are between 3 and 5 (one view's, never two). `i`: the inspector is gone. With the viewport at 900 by 900: no `inspector-toggle`, and `i` does nothing.
  - `aPhoneHasNoInspectorAndNoSort` (the phone projects): `inspector-toggle`, `inspector` and `sort-status` are absent on `/stream`, on an item and on `/fleet`.

`e2e/positron.spec.ts`, added (P9, as W2-34 left it to this plan):
  - `aPositronSessionsDetailAndPaneLeaveNothingBehind`: the Fleet, `dev-positron`'s detail: the title is `Positron item`; `last-response` shows text, whose first 40 characters the test keeps as `said`; `detail-pane`: `pane-text` shows a line of `paneText("dev-positron")`, kept as `line`. `history.state` is `{ v: 1, session_id: <id>, view: "pane" }`, and every string in it matches a pattern of C0.5 or is `pane`. A reload on the pane: the title is `Positron item` before any text shows. Then `dump(page)`: it holds none of `dev-positron`, `said`, `line`; the URL is `/fleet`. `setVisibility(page, "hidden")`: `cover` shows; visible again: `pane` passes through `data-turn="away"` to `reading`, the text fetched anew. Back to the detail and hidden again, then visible: `last-response` is absent until the detail is read again.

`e2e/hostile.spec.ts`, added:
  - `hostilePaneTextIsDrawnAsTextAndThePageStillAnswers`: `alter(page, "**/v1/sessions/*/pane", ...)` answers with `text` set to `<img src=x onerror="window.pwned=1">`, a line feed, an escape character and `[31mred`, a line feed, `[x](javascript:window.pwned=1)`, a line feed, and `A` two million times. Then: `pane-text` has no child element, and its text holds `<img src=x onerror=`, the mark `\uFFFD` before `[31mred`, and `[x](javascript:`; it has `data-cut="true"` and at most 1,002,000 characters; `window.pwned` is undefined; a click on `pane-copy` is handled within 2 s; and the `guard`'s lists are empty.
  - `aHostileTitleReasonAndLastResponseAreDrawnAsText`: `alter` on `**/v1/fleet` sets the first session's `title` and `reason.text` to `<img src=x onerror="window.pwned=1">`: its `session-title` and `session-reason` hold exactly those characters, `fleet` holds no `IMG`, and the page's title is `Inbox` with or without its count. `alter` on that session's detail sets `last_response.text` to W2-34's hostile context (its heading, image, script, `javascript:` link, own-origin link, good link, autolink, table and fenced block): under `last-response` every element's tag is one of W2-34's list, there are exactly three `A`, no attribute's name begins `on`, and `window.pwned` is undefined.

- [ ] **Step 2: Run** `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e`. Expected: PASS, every spec of the foundation, of W2 and of Tasks 24 to 26, in the four projects. If an engine's Web Locks do not hold between two pages of a persistent context, that is spike S1's finding again: stop and report.

- [ ] **Step 3: Close the ledger for this phase.** `test/PORT-LEDGER.md`: a row for every Swift test file of the dashboard, as the tasks left them: `FleetAppContractTests`, `FleetDetailContractTests`, `FleetDetailScreenTests`, `FleetLinesTests`, `FleetModelContractTests`, `FleetPresentationTests`, `FleetRowsOnScreenTests`, `FleetSectionsTests`, `FleetTableTests`, `FleetVisibleTests`, `FleetWireContractTests`, `InspectorRestTests`, `SessionChatContractTests`, `DetailColumnTests`: `done`; `FleetFakeGatewayTests`: `none`; `FleetTestSupport.swift`: `none` (it holds no test: its helpers are `test/support/fleetSamples.ts`); `SideModelsContractTests`, `SideModelsTests`, `SideScreenLinesTests`: `part`, each note naming what W5 owes (the two reviews' thirteen tests, `conductorsAndReviews`' reviews, the health's, the roster's and the settings' lines) and what has no counterpart (the roster's ten acts and `rosterSignsWithRosterAndNeverRevokesItself`: Approve and Revoke are the terminal's, section 8). No row of a file this plan translated reads `part` but for a test named there with the plan that owes it.

- [ ] **Step 4: `README.md`** gains "W4: what is built" (the Fleet, the three details, the pane and its lock, the inspector; that all of it is memory only), "What W4 leaves" (Appendix B, by plan), the table "The dashboard's run" (the seventeen rows of `app/README.md`, each with its test's name, or why it is not run headless: the app switcher's card of row 9, the restart of row 7, the messages of rows 8, 11 and 13, hera's own log of row 3, Cmd-3 of row 16), and **John's row on staging** (section 13's W4 row), to be run once `inbox-dev.vulcan.lan` fronts the build session's development gateway: (1) on the phone, open the Fleet: the header reads Live, the sections stand, and a row's line shows; (2) open `dev-menu`'s detail and its pane: the text is at its foot, pans sideways inside its box, and Copy puts the attach command on the clipboard; (3) lock the phone and unlock it: the cover showed, and the Fleet reads again; (4) in the Mac's browser at full width: the three columns, the table sorted by Status, and I for the inspector; (5) the same pane in a second window: `The pane is open in another window.`, and `Show it here` moves it. Each with a column for its result and date.

- [ ] **Step 5: Commit**: subject `web: a stale fleet greyed, one pane across two tabs, the wide table and the inspector, Positron and hostile text, and W4's record`; paths `web/e2e/fleet-stale.spec.ts web/e2e/pane.spec.ts web/e2e/fleet-wide.spec.ts web/e2e/positron.spec.ts web/e2e/hostile.spec.ts web/README.md web/test/PORT-LEDGER.md`.

---

## Appendix A: the lines this plan's code composes

Every member this plan adds to `src/core/lines.ts`, beside the earlier plans'. "Lines.swift" means the member of that name in `app/AgentInboxCore/Sources/AgentInboxCore/Lines.swift`, carried letter for letter; each of those is also a row of C11.10 unless the row says otherwise. `{}` marks a parameter; a parameter Swift types as optional is `T | null`.

| Member | Text | Source |
|---|---|---|
| `fleetWord(status)` | `Unreachable`, `Needs you`, `Error`, `Limited`, `Paused`, `Stale`, `Working`, `Idle`, `Stopped` for C3.8's nine; `null` for any other | C3.8's Word column; Lines.swift |
| `roleMark(role)` | `director`, `steward`, `conductor`; `null` for any other | C11.10; Lines.swift |
| `fleetHostCount(host, n)`, `fleetRemotes(n)` | `{host} {n}`; `remotes {n}` | C10.2; Lines.swift |
| `mailPaused(host, asOf)` | `mail paused on {host}`; `mail paused on {host} as of {time}` | C10.2; Lines.swift (its two functions of that name) |
| `fleetSourceFailed(source)` | `Topics unreadable: agent-mail channels failed` (`channels`); `Mail pause unknown: agent-mail doctor failed` (`mail_doctor`); `Last responses unreadable: agent-deck session output failed` (`session_output`); `null` for any other | C10.2; Lines.swift |
| `needsYou(n)`, `needsYouEntry`, `stewardsAndConductors`, `topics`, `hosts`, `sessionsOn(host)` | `Needs you {n}`; `Needs you`; `Stewards and conductors`; `Topics`; `Hosts`; `Sessions \u00B7 {host}` | C11.10; Lines.swift |
| `archived(n)`, `hostUnreachableSince(time)`, `stoppedGroup(n)` | `{n} archived`; `unreachable since {time}`; `Stopped {n} \u203A` | C11.10; Lines.swift |
| `status`, `sortHost`, `sortLastActivity`, `sessions` | `Status`; `Host`; `Last activity`; `Sessions` | C11.10; Lines.swift (`sessions` is its palette's word, here the table's second column) |
| `asOf(time)` | `as of {time}` | C11.10; Lines.swift |
| `doing(doing)`, `said(said, time)` | `doing: {doing}`; `said {time} "{said}"`, `said "{said}"` with no time | C11.10; Lines.swift |
| `plus(name)` | `+{name}` | C11.10; Lines.swift |
| `stewardLine(tick, open, active, lastPost)`, `doorbellMissing`, `noStatus`, `notRunning` | `tick {tick} \u00B7 open {open} \u00B7 active {active} \u00B7 last post {age} ago`, ending `last post none` with no age; `doorbell missing`; `no STATUS`; `not running` | C11.10; Lines.swift |
| `directorLine(running, lastScan)` | `running \u00B7 last scan {age} ago`; `running` with no age; `not running` | C11.10; Lines.swift |
| `posts(n)`, `lastPost(time)`, `members(n)`, `topicsCut` | `{n} posts in 7 days` (`1 post in 7 days`); `last {HH:MM}Z`, `last post none`; `{n} members` (`1 member`); `Topics cut at 8 KB` | C11.10; Lines.swift |
| `purpose`, `subscribersListed`, `stewardNamed(name)`, `noSteward` | `Purpose`; `Subscribers listed`; `Steward {name}`; `No steward` | C11.10; Lines.swift |
| `lastResponse(time)`, `noLastResponse`, `lastResponseCut`, `doingHeading`, `openItems` | `Last response {time}`, `Last response` with no time; `No last response`; `Last response cut at 64 KB`; `Doing`; `Open items` | C11.10; Lines.swift |
| `membersHeading`, `openQuestions`, `decisions`, `stewardDigest`, `readDigest`, `noDigest`, `digestCut` | `Members`; `Open questions`; `Decisions`; `Digest`; `Read DIGEST.md`; `No DIGEST.md`; `DIGEST.md cut at 32 KB` | C11.10; Lines.swift |
| `member(name, host, harness)` | `{name} \u00B7 {host} \u00B7 {harness}` | C11.10; Lines.swift |
| `decision(decision, time, qId, letter, by, who)` | `{decision} {HH:MM}Z \u00B7 {q_id} {letter} \u00B7 by John`; `by steward default`; `by a worker`; `by {who}`; without its question part when there is no q-id | C11.10; Lines.swift |
| `hmZ(millis)` | `{HH:MM}Z`, UTC whatever the device's zone | C11.0; Lines.swift |
| `fleetRowSpoken(word, title, host, reason, role, age, after)`, `conductorRowSpoken(name, topic, word, reason, line, asOf)`, `topicRowSpoken(name, line, asOf)` | the parts joined by `, ` (`on {host}` for the host), then `. ` and each of what follows; a part that is `null` left out | Lines.swift (the rows as a screen reader says them) |
| `nothingToShowWhileUnreachable` | `Nothing to show while hera is unreachable` | C11.10; Lines.swift |
| `chatUnavailable` | `Chat with this session in the pane for now.` | C11.1 (`chat_unavailable`); Lines.swift |
| `digestHeld(steward)` | `Digest \u00B7 {steward} \u00B7 Undo` | C11.2; Lines.swift (`digest(steward:)`) |
| `copy`, `inspector`, `search`, `back` | `Copy`; `Inspector`; `Search`; `Back` | Lines.swift |
| `paneOpenElsewhere`, `showItHere` | `The pane is open in another window.`; `Show it here` | the design, 7.8 |

Used from the earlier plans' appendices, unchanged: `fleet`, `positronItem`, `pane`, `chatAction`, `hostUnreachable`, `scannerSilent`, `offline`, `live`.

Lines shown as hera composed them, through no member: a session's `reason.text` (C3.8), its `doing` (C11.9) and `said`, a last response and a DIGEST.md, a topic's and a steward's purpose, a member's cells, a decision's `who`, every refusal's `error.reason` (`Session not listed.`, `No such steward.` and `{host} unreachable: answer when it is back.` among them), and pane text.

The two lines of 7.8 are the design's own and are not yet in C11.10; they join the amendment that the earlier plans' appendices already ask of the coordinator. Two members of Lines.swift's dashboard section are not carried: `conductor(role, host, running)`, the line of an older gateway's list, and `hiddenWhileIdle`, which names a Mac (see "What could not be planned without a decision", 1).

## Appendix B: what this plan leaves to the plans after it

- **W3 (chat):** the screen a Chat control leads to; a message sent to a session from the Fleet (rows 8 and 13 of the run); a Digest's reply in the steward's chat (row 11); a question pinned above a chat's composer, for which Task 14's `panelNext` already carries `collapsed` and `leftTheStream`.
- **W5:** the palette's list of sessions and `G` then `F`; `/` as the key that reaches `fleet-search`; the device list and the router review that share Swift's `Side/`; Health's three failure lines beside their sources (Task 4 holds the member).
- **W7:** every ledger row this plan left `part`; the dashboard's run recorded against staging.

## Where the design and the Swift reference differ

The design is built; each of these is noted in the ledger where a test changed for it.

- **No older gateway.** Swift reads a snapshot without `sessions` as slice 1's conductors list, and a 404 `not_found` of a read as "read the snapshot again" (C3.7 "An older gateway"). The gateway that serves this client serves C3.7 whole, so such a snapshot does not decode here and a 404 is shown as hera's line. Eight Swift tests have no counterpart for it.
- **No cancelled task.** Swift ends a view's read by cancelling its task; here a view that goes calls `hide`, and its reply is kept or dropped by the epoch and by `isShown`.
- **When text may be read.** Natively the scene's phase, the screen's lock and, on a Mac alone, ten idle minutes; here the session's `showsText`: the page visible and no idle purge standing, on every device (section 8).
- **One pane view for the device** (7.8) is new: natively one app had one pane on screen. The lock `pane`, the other-window line and `Show it here` have no Swift counterpart, and a view that takes the pane over waits a second before it reads.
- **What is drawn of a pane.** Swift hands the text whole to one `Text(verbatim:)`. The page keeps it whole in the model and draws its last 1,000 lines, 1,000 code points of each, with control characters as `\uFFFD`.
- **The table.** Natively a list with a sort menu on the iPad and the Mac; here a `table` whose three headers sort, wherever a detail stands beside the list.
- **Escape.** Natively Back only where a screen lies under another in a stack, and never in a narrow window's collapsed columns (runbook row D43). The browser's history is one stack in every layout, so Escape is Back wherever the entry on top was pushed.
- **The inspector's key** is `I`, where the native one was Option-Cmd-I, which a browser keeps (section 8).
- **A window of its own for the Fleet** is a tab; `Done` and `Open in New Window` are not carried. Two tabs each hold a fleet of their own; `rowsShown` keeps its `view` for the two views one tab can hold (the list and the inspector).
- **An item's header with no snapshot held.** Swift leads nowhere until a fleet that serves sessions is held; the page leads to the steward of a question whose id begins `stq:`, else to the session, since every gateway it meets serves details.
- **The session detail's composer.** Section 8 lists "composer" for a session's detail and S10.6 "a composer"; Swift, and C11.10's lines for the screen, have the two buttons Pane and Chat, the chat's own screen holding the composer. The buttons are built (see "What could not be planned without a decision", 3).

## Readings this plan made where the design is silent

Each is the coordinator's to reverse; none is hidden in a task.

1. **Identifiers are checked at the decoder** (Task 2): a session whose id, a steward whose name, or a topic whose channel is out of C0.5's form is left out of the snapshot, as a row this build cannot read, so that nothing unchecked reaches a path or `history.state`.
2. **The search reads titles, hosts, words, names, topics and channels**, as Swift's does, and its words live in the component: never in a URL, a state or a store.
3. **The sort, the search, the open Stopped groups, the selection and the inspector's switch are a tab's own** and are gone with it.
4. **A row of the Fleet's list replaces the detail beside it and pushes on a phone** (Task 18's `opensBy`), so that J, K and Return through twenty rows leave one entry to go back through.
5. **The pane's drawing is cut in silence** at 1,000 lines and 1,000 code points a line, with the cut's ellipsis and `data-cut` for a test; no line says it, since C11 has none.
6. **A view that enters a free lock reads at once**; if another tab's view let go within that second, hera's 429 with `retry_after_s` 1 is waited out with nothing shown.
7. **A second view never takes the pane by itself**, not even when the first has gone: it draws the line until `Show it here`.
8. **The inspector is offered at 1,100 CSS pixels or more, beside the stream and an item**, and not beside the Fleet, whose detail pane already shows the session.
9. **The Needs you, Stewards and conductors and Topics sections are drawn only while they hold a row** (Topics also while its read was cut).
10. **`Digest` on a steward's row and on its detail are the same held write**, shown on the strip.
11. **The last response's `as of`** stands above its text while it is grey, as the native detail drew it.

## What could not be planned without a decision

Each has the reading this plan built on; a different ruling changes the task named.

1. **The Fleet after an idle purge has no line.** C11.10's `Hidden while this Mac is idle` names a Mac, and section 8 makes the idle purge every device's. This plan draws the header and nothing under it until a key or a pointer brings the fleet back. Recommended: a line of the design's own, `Hidden while this page is idle`, added to C11.10's amendment and to Task 4, drawn by Task 8's `listLine` while `showsText` is false on a visible page.
2. **The steward's question is asked once for each fleet** (W2's decision 2). So `Sent` then `Applied` on a steward's detail is proved in Vitest (Task 14), the panel's answer and Undo in all four projects, and the decision John gave is read on the detail in `chromium-desktop` after W2's own acceptance (Task 25). Recommended: accept. Otherwise the gateway stream gives the fleet a command that asks the steward's question again.
3. **A session's detail has Chat, and no field of its own.** Recommended: accept: the composer, its draft, its handover and its Positron rule are the chat's plan's, and the system design counts "three taps reach a chat". Otherwise W3 exports its composer and Task 21 mounts it.
4. **Three places are shared with the chat's plan, which was written beside this one**: the pinned panel's props (this plan's `PanelHost`, row N4; that plan's row X5 has `Panel.tsx` draw from a `ShownScreen` and callbacks), the call `POST /v1/chats` with a session (`openSessionChat` here, `startChat` there), and the function that changes the history (`go`, row N12). Each task that touches one says what to do when the other plan was built first, so either order runs. Recommended: the coordinator names one form of each before the second of the two plans is built, and the second plan's Task 1 (here) or Task 17 (there) then only adopts it.
5. **Row 6 against the real fleet takes up to 330 s**, so it runs in one project, and by interception in all four.
6. **A restarted gateway's lower revision** (row 7) is proved in Vitest alone: F22's harness can pause its gateway, not replace it.
7. **What hera's log shows of its own reads** (row 3) is not asserted: the test holds the client's half, the requests it made.
8. **The two-tab pane test tolerates one 429 at a hand-over** (reading 6). A stricter rule needs the tabs to share the time of the device's last capture, which 7.8's "no general cross-tab framework" does not allow for.

## Coverage: the design's sections, and the task that builds each part this plan owns

| The design | Task |
|---|---|
| 6.1 P1, for the new files; pane text as text | 16, 22, 26 |
| 6.1 P9 for a session's detail and the pane; C1.6's memory-only fleet | 13, 18, 19, 26 |
| 7.2 `wire/` for the fleet; `net/endpoints.ts` | 2, 3 |
| 7.2 `side/`: the fleet's model | 10, 11, 12, 19 |
| 7.2 `side/`: sections | 6 |
| 7.2 `side/`: presentation | 5, 7, 8 |
| 7.2 `side/`: rows on screen | 9, 11, 20 |
| 7.2 `side/`: details | 12, 13, 14, 21 |
| 7.2 `side/`: pane | 15, 16, 17, 22 |
| 7.2 `side/`: review; `RosterModel` | W5; not ported (Appendix B) |
| 7.2 `lines.ts`, for these screens | 4, Appendix A |
| 7.3 "the fleet" is in no store | 1 (the scan), 19 |
| 7.8 the pane's row, and its two-page test | 1, 17, 22, 26 |
| section 8: Fleet (the header, the four sections, staleness; the table that sorts; J, K, O, C, P) | 6, 7, 8, 18, 20, 25, 26 |
| section 8: Session detail; steward detail; topic | 12, 13, 14, 21, 25 |
| section 8: Pane (read-only, every 2 s, Copy; P, Esc) | 15, 16, 17, 22, 26 |
| section 8: Inspector (a fourth pane, I) | 1, 18, 23, 26 |
| section 8: the cover and the purge, for these screens | 1 (`showsText`), 19, 22, 26 |
| section 11: Playwright for W4; the two-page test of the pane; interception | 24, 25, 26 |
| section 13: W4's row; John's row on staging | 25, 26; 26 (the README) |
| 7.2's port ledger | a row in every task that translates; closed for the phase in 26 |

## Self-review

Run against the design, the system design, the contracts and the brief after the plan was written; what it found was fixed in place.

1. **Spec coverage.** Every row of the brief's scope A to D has a task in the table above. Four things the brief names are bounded and say so: the composer on a session's detail (a Chat button: decision 3); `Sent` then `Applied` inline, end to end (decision 2); "review" in 7.2's `side/` row (the router review is W5's by section 13); and the run's rows that no headless browser shows (Task 26's README table).
2. **Step scan.** Each test step names its tests with their values or names the Swift tests to translate; each code step gives signatures and the rules a signature does not settle (what decoding drops, the sections, a row's last line, the header's order, the two paces, the lease, the drawing's four rules, who holds the keys). No step says "handle" or "as appropriate". Where a step depends on a name an earlier plan left to its implementer (the function that changes the history, the pinned panel's props, a sample's asker), it says what to do with whatever is found.
3. **Type consistency.** `FleetShown`, `FleetRowTarget`, `SideScreen` and `DetailTop` are unions tagged by `type` throughout, and `shownKey` is the one key of a shown screen (Tasks 5, 10, 12, 13). A clock is `{ atMs, readAtMs, nowMs }` and a wire time a `string` in every signature. `FleetModel.state` is one `Cell<FleetState>` from Task 10 on, and Tasks 11, 12 and 15 add methods, never fields. `FleetRow` carries `status` for `data-status` and `word` for what is read. `PaneViewer.granted` takes its first wait from the lease in Tasks 17 and 22. `PanelHost` is Task 1's in Tasks 14 and 21.
4. **Review Focus.** Each of the five has its tests by name in the task that owns the code, and each test exists in that task's Step 1.
5. **Proportion.** The plan is shorter than W2's and carries the names of some 220 Swift tests, of which about 190 are translated and the rest are named with why they have no counterpart; it holds no function body that its signature and tests determine.
