# Agent Inbox Web Client, Phase W2 (the stream, the item screens, answering with the undo strip, the outbox) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Phase W2 of the web client: the unread stream in two runs, every state of the item screen, answering under the gateway's hold with the undo strip, the outbox with its 600 s rule, Positron text held in memory only, Markdown drawn as DOM nodes, and one voice for presence across tabs, proved in Vitest from the translated Swift cases and in WebKit and Chromium against the development gateway's fixture fleet.

**Architecture:** This plan continues `2026-11-16-web-client-foundation.md` ("the foundation", its tasks cited as F1 to F26) and builds on its interfaces. `web/src/core/` gains the stream, the item, the stores, the Positron cache, presence and Markdown as plain TypeScript without the DOM, each ported test first from `app/AgentInboxCore`; one object for each pairing, `InboxSession`, wires them to the foundation's sync engine. `web/src/ui/` stays thin Preact that draws what core's cells hold. An answer can only be made from a `Shown<Item>`, the version a screen drew, so that the digest sent is the digest of what John read; a risky or protected answer is refused by every path but a deliberate tap or an armed key on the item screen; and one Web Lock, `outbox`, lets one tab send an entry.

**Tech Stack:** As the foundation pins it, with nothing added: TypeScript 5.9.3 (strict), Vite 7.3.7, Preact 10.29.1 with `@preact/signals` 1.3.4, Vitest 4.1.12, `fake-indexeddb` 6.2.6, `@types/node` 22.19.17, `@playwright/test` 1.64.1 with nixpkgs' browsers; Node 22.

**Spec:** `docs/superpowers/specs/2026-11-16-agent-inbox-web-app-design.md` ("the design"; its sections are cited bare, as 7.5, its requirements as P1 to P10, D1 to D17, E1 to E28; for this plan above all 6, 7.2, 7.3, 7.5, 7.6, 7.8, 8 and 13's W2 row); `docs/superpowers/specs/2026-11-07-agent-inbox-design.md` ("the system design", its sections cited with an S before the number, as S5.7: S4, S5, S6, S9.5, S11's key map and S13.13, whose behaviour the web app keeps); `docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` ("the contracts", `Cn`: C1, C2, C3.1 to C3.3, C5, C10.2, C11); and the native reference `app/AgentInboxCore/Sources/AgentInboxCore` ("Swift", cited by file) with its tests `app/AgentInboxCore/Tests/AgentInboxCoreTests`, and the views `app/AgentInbox/Views` for what each screen draws. The design is the authority; where the Swift reference differs, the design wins and the difference is named in "Where the design and the Swift reference differ".

## Global Constraints

These are the foundation's, restated, with what this plan adds marked "(W2)".

- **Where.** All work is in the worktree `/Users/johnw/Products/agent-inbox-web`, branch `work/web-app`. Every command starts with `cd /Users/johnw/Products/agent-inbox-web/web` unless it says otherwise. Every path in a Files block is relative to that worktree's `web/`; a commit block names its paths from the worktree's root, so with `web/` before them. If the coordinator names another path, that path stands for this one throughout.
- **TypeScript strict.** `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `verbatimModuleSyntax`. No `any` in `src/`, no `// @ts-ignore`, no `as unknown as` outside the one place F26 names (tests may use it to plant a value the types forbid). (W2) The cast `as Shown<` stands in `src/core/item/copies.ts` alone (Task 1's scan).
- **The dependency list is fixed** (P7, D5, E13). Run-time: `preact` and `@preact/signals`, nothing else. Development: `typescript`, `vite`, `@preact/preset-vite`, `vitest`, `@playwright/test`, `fake-indexeddb`, `@types/node`, nothing else, each pinned exactly. A task that seems to need another package, or another version, is a defect of this plan: stop and report it. No task of this plan runs `npm install`, `npm ci`, `npm update` or `npx`, and none uses the network.
- **Node's types are for tests and tools only.** No file under `src` imports a `node:` module or uses `process` or `Buffer`.
- **No HTML from strings, anywhere** (P1): none of `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `dangerouslySetInnerHTML`, `document.write`, `DOMParser`, `createContextualFragment`, `srcdoc`, `eval`, `new Function`, a string given to `setTimeout` or `setInterval`. No dynamic `import()` (E28). No `style` attribute and no `style` prop: classes only, and where a number must move an element (a swipe's offset), a CSS custom property set through `element.style.setProperty`, which the policy allows (6.1). Nothing is written to `localStorage`, `sessionStorage` or a cookie (7.3). The page requests nothing from another origin (P5).
- **`core/` has no DOM** (7.1). No file under `src/core` imports a bare module specifier or names `document` or `window`; it compiles under `tsconfig.core.json`. What core needs of the browser (locks, the channel, visibility, input, the clipboard) it takes as an argument, a port of `src/core/ports.ts` (Task 15).
- **No network in tests or at run time** but loopback to the test's own gateway. Vitest tests reach nothing: `fetch` is the foundation's `ScriptedFetch`. Playwright reaches only `http://127.0.0.1:<port>` of the gateway its own setup started.
- **Nothing agent-written in a URL, a title, `history.state` or a store beyond 7.3** (P9, D17). `history.state` holds identifiers of C0.5, the client's own word `view`, and a screen's own numbers. (W2) The stores `marks`, `drafts`, `outbox` and `timing` hold no text of a Positron item, and `outbox` holds no risky or protected answer, no Reply and no held Chat (7.3, 7.5).
- **Test first.** Each task writes its failing test before its code, with the vector or the translated Swift case named. A policy test is written to pass on the clean project and is proved by a planted violation that the step names and removes.
- **Every line John reads** is a member of `src/core/lines.ts`, and every member is the contracts' C11, the design's own text, or a member of `Lines.swift` carried letter for letter; Appendix A lists every member this plan adds. No task invents a line. Lines the gateway composed (`error.reason`, `receipt.text`, `reason.text`, an option's `disabled_reason`, an escape's `reason`, `marks.needs_pane`) are shown as they stand. The copy rule (F3's `copy.test.ts`) holds for every new file.
- **ASCII only, and no invisible characters, in every file this plan writes**, this plan's own file included: bytes 0x20 to 0x7E and LF, no TAB, no CR. A character outside ASCII that a line or a vector needs is written as an escape (`"\u00B7"` for the middle dot, `"\u2191"` for the pill's arrow, `"\u2605"` for the star, `"\u23F2"` for the deadline's clock, `"\u2713"` and `"\u26A0"` in receipts the tests script). The one exception is the fixture files copied byte for byte under `test/fixtures/`.
- **Commits** are signed and name their paths, from the worktree's root: the commit block of "Conventions", run whole, as one command, whose last line prints `2`. No push, rebase, reset, stash or amend. Nothing is pushed, landed or activated: that is John's word.
- **Nothing live.** No `launchctl`; nothing under `~/.local/share/agent-inbox`, `~/.local/share/agent-inbox-dev` or `~/.local/state/agent-inbox`; no keychain; no real session; no default tmux server (`TMUX` is unset for every child, and the fixture fleet's server is its own, under the test's state directory); no Simulator; nothing on screen. Playwright is headless only. Tasks 1 to 28 start no gateway, no fleet and no browser.
- **Models and reports.** Every agent that builds or reviews this plan runs on the model the coordinator names. Implementers write no report file: their structured result is the report.
- **Storage** (7.3). The one database `inbox`, version 1, with the foundation's nine stores, unchanged. (W2) This plan writes `marks`, `drafts`, `outbox` and `timing` beside the foundation's `key`, `cache` and `settings`, and leaves `journal` and `audit` empty for the plan that owns them. No store gains an index and the version stays 1.
- **The signature** (C4). Every request is signed afresh, with the clock's `created` and a new nonce, on every transmission; an outbox entry is signed when it is sent and not before (7.5).
- **(W2) The digest** (7.6). The digest an answer, a Reply, a held Chat or a Drop sends is computed from the `Shown<Item>` the tap was made on, by F8's `digestOfItem`. The served `display_digest` is read in `src/core/digest.ts` alone (F3's scan); no body, outbox entry or draft is built from it.
- **(W2) The hold** (S6.6, C3.1). Every held write carries `hold_ms` of the setting's 0 to 5 s times 1,000, doubled while `double_hold` is on (E17), never above 10,000.
- **(W2) The outbox** (7.5). 600 s, either way of the clock, decide whether an entry goes by itself. The flush runs under the exclusive Web Lock `outbox`.
- **(W2) Tabs** (7.8). Exactly two coordinations are built here: the lock `outbox`, and presence by the lock `front` with the `BroadcastChannel` named `inbox`. Nothing else is shared between tabs but the database.
- **(W2) Keys** (section 8). A bare key acts only while no field has focus, never on an automatic repeat (`event.repeat`), and under an open sheet only Escape reaches the screen behind it.
- **Widths** (section 8). Under 700 CSS pixels one column; 700 to 1,099 the list and the detail; 1,100 or more the sidebar, the list and the detail.

## Review Focus

1. **An answer sent with the digest of a newer version than the one shown** (the menu changes on hera while John's finger comes down; the store already holds the newer snapshot when the tap is handled): the gateway would accept an answer to words John never read. `AnswerFlow.answer` takes a `Shown<Item>`, which only `ItemCopies` makes, and digests that object; a stored item does not compile as its argument. Tests `aStoredItemIsNoArgumentOfAnAnswer` (a type test) and `onlyCopiesMakesAShownItem` (the scan) in Tasks 1 and 10; `theDigestSentIsTheShownVersionsNotTheNewerSnapshots` in Task 16; `theOutboxKeepsTheDigestOfTheVersionShown` in Task 14; and Playwright's change case, refused 409 `item_changed` by the gateway's own recomputation, in Task 31.
2. **A risky or protected answer that slips into the outbox or past its confirmation** (John presses 1 on a protected poll while the phone is in a tunnel; or swipes a permission dialog's row): it would be sent later, unseen, or with one keystroke. Tests `theOutboxRefusesARiskyOrProtectedAnswerBeforeItReadsAnything` in Task 14; `offlineARiskyAnswerIsRefusedAtTheTapAndNothingIsKept` and `aLostRiskyAnswerIsUncertainAndNeverQueued` in Task 16; `aRiskyRowOffersOnlyOpenToEverySwipeAndKey` in Task 9; `aKeyArmsARiskyAnswerAndOnlyReturnSendsIt` and `anArmedAnswerLapsesWhenTheScreenChanges` in Task 12; `anArmedAnswerIsNotSentOnceTheItemChangedOnScreen` in Task 26; and Playwright's `aDigitOnAProtectedPollSendsNothingUntilReturn` in Task 30.
3. **A second tab or a replay sending an answer twice** (two windows come back from a tunnel together; a 202 is lost on its way back and the page sends again): two answers to one question, or the second read as a different one. Tests `twoTabsThatFlushTogetherSendEachEntryOnce` and `aLostAnswerGoesAgainUnderTheSameAnswerIdAndGivenAt` in Task 17; `anItemTakesOneWaitingAnswer` in Task 14; Playwright's `theGatewayTakesOneRequestForAnAnswerQueuedInTwoTabs` in Task 33 and `aLostAcceptanceIsReplayedNotDoubled` in Task 32.
4. **Positron text reaching IndexedDB, a URL, a title or `history.state`** (John opens a Positron poll, types half a Reply, and the phone locks): work text would outlive the screen. Tests `noStoreHoldsPositronTextAfterEveryFlowOfThisPlan` in Task 22; `aPositronDraftStaysInMemoryAndGoesAtThePurge` in Task 18; `aCopyFromAFetchBegunBeforeAPurgeIsDropped` in Task 19; `thePositronScreenIsTitledPositronItemAndItsStateHoldsItsIdAlone` in Task 22; and Playwright's `positron.spec.ts` in Task 34, which dumps the stores, the title, the URL and the state after a reload.
5. **A hostile link or Markdown input producing an element the parser did not intend** (an agent's context holds `[x](javascript:alert(1))`, `<img src=x onerror=...>`, or a link to the inbox's own origin that would sign a request as John): text becomes behaviour. Tests `everyHostileLinkIsRefusedAndDrawnAsItsText` and `noInputYieldsASpanOutsideTheFiveKinds` in Task 21; `everyCodePointOfATextSurvivesInOneOfItsBlocks` in Task 20; `anHrefInTheUiIsARouteOrGoesThroughLinks` (the scan) in Task 1; and Playwright's `aHostileContextDrawsOnlyTheElementsTheParserNames` in Task 34.

---

## Conventions

The foundation's conventions stand; they are restated here because an implementer sees only this plan and their own task.

- **Unit tests**: `cd /Users/johnw/Products/agent-inbox-web/web && npm test -- <path of the test file>`; the whole suite is `npm test`. Vitest runs in Node (`environment: "node"`), with explicit imports (`import { describe, expect, it } from "vitest"`). A test never sleeps for an effect and never uses Vitest's fake timers, which stall `fake-indexeddb`: time is the foundation's `TestClock` (`test/support/clock.ts`), whose `start` is `T0 = 1794090005000` (2026-11-07T22:20:05.000Z), passed in.
- **Type checks and the build**: `npm run build` ends with `stamped <64 hex>`. It type-checks the whole project, then `src/core` alone against the library without the DOM, builds, and stamps.
- **End-to-end tests** (Tasks 29 to 34): `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- <spec file>`; one project by `-- --project=<name>`. The four projects are `webkit-phone`, `chromium-phone` (390 by 844, touch), `webkit-desktop`, `chromium-desktop` (1,440 by 900, no touch).
- **Test layout**: `test/core/<module>.test.ts` beside the module's path under `src/core`; `test/policy/` for the scans; `test/support/` for helpers; `test/fixtures/` for copied files; `e2e/` for Playwright.
- **Translating a Swift test.** "Translate `<Suite>.<test>`" means: the same inputs and the same expected values, in Vitest, under the Swift test's name, read from the Swift file the task names (`app/AgentInboxCore/Tests/AgentInboxCoreTests/<Suite>.swift`). Wire keys keep their wire names in TypeScript (`display_digest`, never `displayDigest`), so a Swift property `needsPane` is the key `needs_pane`. A Swift `Date` or `WireTime` is a number of milliseconds since the epoch; a Swift `TimeZone` is an IANA name; a Swift `Set` is a `ReadonlySet` and a dictionary a `ReadonlyMap`, but where this plan's signature says otherwise. Where a Swift expectation has no web counterpart, the test is not translated and the port ledger says why, by name. A test that needs a gateway scripts the foundation's `ScriptedFetch`, where the Swift test used `FakeGateway`.
- **The port ledger**, `test/PORT-LEDGER.md`: one row for each Swift test file, `| Swift test file | Tests | Web counterpart | State | Note |`. `State` is `done`, `part` (the note names each test still owed and the plan that owes it) or `none`. A task that translates from a file adds or updates that file's row in its own commit.
- **Wire types.** An enumerated value is typed `string` and kept as sent; `KNOWN` (`src/core/wire/enums.ts`) lists the known values. A timestamp is a `string`, checked at decoding. A key the gateway may send as `null` or leave out is `T | null` and always present after decoding.
- **Samples.** `fixture(name)` (`test/support/node.ts`) is the text of `test/fixtures/wire/<name>.json`; `item(name, overrides?)` in a test is `decodeItem(parseJson(fixture(name)))` with the overrides spread over it. The samples this plan's tests name: `c17-poll`, `c17-steward`, `d3-permission`, `permission-r8`, `c17-positron`, `positron-text`, `prose-yesno`, `notice-stall`, `clio-menu`, `clio-notice`, `declared-poll`, `declared-poll-routine`, `steward-ready`, `steward-nix-ready`, `withdrawn-pane`, `answered`, `page-held`, `stream-basic` (a sync page of the fixture stream).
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

## What this plan consumes of the foundation

By the foundation's own Produces blocks, with the exact names used below. Nothing else of it is relied on.

| From | Names |
|---|---|
| F1 | `Cell<T>` (`src/core/observe.ts`); `test/support/node.ts` (`readText`, `listFiles`, `run`, `nodePath`, `webRoot`, `repoRoot`, `sha256Hex`) |
| F3 | `test/policy/scan.ts` (`Finding`, `scanSinks`, `scanCore`, `scanHref`, `scanDigestRead`), `sources.test.ts`'s test `the sources are clean` |
| F4 | `JsonValue`, `parseJson`, `DecodeError`, the readers (`obj`, `objOrNull`, `str`, `strOrNull`, `int`, `intOrNull`, `bool`, `time`, `timeOrNull`, `arr`, `strArr`, `hex64`); `parseWireTime`, `formatWireTime`; `newUuid`, `isUuid`, `isItemId`, `isTag`, `isSessionId`, `shortId`; `KNOWN`, `isKnown` |
| F5 | `lines.ts` and its members `live`, `offline`, `hm`, `hms`, `cancel`, `positronItem`, `storeCouldNotBeRead`, `health`, `settings`, `fleet`, `read`, `inbox` |
| F7 | `Item` and its sub-types (`Asker`, `ItemOption`, `Escape`, `Escapes`, `Command`, `Form`, `ChatInfo`, `Receipt`, `Answer`, `Reason`, `Marks`), `decodeItem`, `hasUnknownValues`, `withheldForm`, `isRouterCard`, `isChatId`; `fixture` |
| F8 | `digestDocument`, `digestOfItem`, `servedDigestDiffers` (`src/core/digest.ts`) |
| F9 | `Hold`, `decodeHold`, `Counts`, `Health`, `Device`, `Refusal`, `Winner`, `SyncResponse` |
| F12, F13 | `openDb`, `requested`, `committed`, `wipeAll`, `STORES`; `Cache` (`read`, `itemByTag`, `applyPage`, `applyEvent`), `CacheSnapshot`; `Settings`, `SettingsStore`, `DEFAULT_SETTINGS` |
| F14 | `Endpoint<R>`, `QueryItem`, `GatewayClient` (`call`, `end`), `GatewayError` (`kind`, `status`, `refusal`), `ClientDeps`; `TestClock`, `settle`, `ScriptedFetch`, `SentRequest`, `StreamScript` |
| F17 | `SyncEngine`, `SyncState`, `Connection`, `SyncChange`, `SyncDeps`; `test/support/pages.ts` (`syncPage`, `itemEvent`, `sseOf`, `refusal`) |
| F19 | `Route`, `parseRoute`, `routePath`, `HistoryState`, `cleanHistoryState`, `pageTitle`; `Layout`, `layoutFor`; `connectionSegment` |
| F20 | `InboxApp` (`phase`, `syncState`, `connection`, `counts`, `health`, `roster`, `device`, `start`, `setVisible`, `online`), `AppEnv` |
| F21 | `signalOf`; `App.tsx`, `Frame.tsx`, `FreshnessLine.tsx`; the test ids `app`, `freshness`, `sidebar`, `list`, `detail`, `nav-*` |
| F22, F23 | `e2e/fixtures.ts` (`test`, `expect`, the fixtures `profile`, `page`, `fresh`, `guard`; `pairIn`), `e2e/support/gateway.ts` (`inbox`, `uniqueName`, `pauseGateway`, `resumeGateway`), `e2e/support/env.ts` (`readEnv`) |

## What this plan needs changed in the foundation

Each row is something this plan needs that the foundation's plan does not produce. Task 1 makes rows N1 to N5 and N8 itself, and Task 29 row N6, each as a change to the foundation's files with its own tests, so that this plan runs whether or not the coordinator folds them into the foundation first; where a row is already there when its task runs, under the name given, the task adds only the test. Row N7 is the gateway stream's: no task of this plan can make it.

| # | Needed | Why | Where |
|---|---|---|---|
| N1 | `SyncChange` gains `snapshots: Item[]`: the item snapshots the change wrote, as served, in the order applied (a page's items, a stream frame's item, a resync's open items) | F17's change names item ids only, and F13's cache deletes an item that left the stream. The row that reads its departed item's `reason.text` (S5.7), the bar that reads `Answered in the pane at 14:21: B` (S6.8) and the strip's outcome from an `item` event (section 8) need the snapshot that left | `src/core/net/sync.ts` |
| N2 | `Cache.item(id: string): Promise<Item \| null>` | F13 reads the cache whole or by tag only | `src/core/store/cache.ts` |
| N3 | `sameServedDigest(a: Item, b: Item): boolean` in `src/core/digest.ts` | CC-12's "Changed" fires when a snapshot's `display_digest` differs from the one on screen, and a withheld snapshot has no document to compute; the comparison is made in the one file that may read the served value, and gives back a boolean, never the value (7.6 item 5) | `src/core/digest.ts` |
| N4 | `HistoryState` gains `view?: "pane" \| "session"`, kept by `cleanHistoryState` only for those two words | the Pane and a session's name push a screen over an item, and D17's state has no word for which screen an identifier is for; the word is the client's own | `src/core/app/routes.ts` |
| N5 | Two scans in `test/policy/scan.ts`: `scanShownCast` and `scanJsxHref` | Review Focus 1 and 5. F3's `scanHref` allows `<a href={path}>` anywhere, so a component could set an agent-written address as a JSX attribute and pass P3's test | `test/policy/scan.ts`, `sources.test.ts` |
| N6 | `readEnv()` gains `fleetDir: string` (the state directory's `fleet`) and `tmuxDir: string` (its `tmux`), written by the global setup | the runbook's rows read a fixture pane on the fleet's own tmux server | `e2e/global-setup.ts`, `e2e/support/env.ts` (Task 29) |
| N7 | G10, of the gateway stream: `GET /v1/items?tag=<16 hex>` (5.6 row 17), which the foundation's table lists as not needed by it | D14's cold resolution of `/item/<tag>` | Tasks 22, 30 |
| N8 | The foundation's `nav-*` anchors, and any other anchor it draws, write their address as `href={routePath(...)}`, the call in the attribute itself | N5's `scanJsxHref` passes only that form; Task 1 rewrites an anchor that binds the path to a name first | `src/ui/App.tsx`, `src/ui/Frame.tsx` |

Not asked, and stated so that nobody adds it: the answer journal. This plan's write endpoints name their journal ids (`Endpoint.journal`), and F14's client records them when it is given a journal; the store `journal`, the audit check that reads it and the alarm are the plan's that builds `security/` (5.5). Until then answers given on staging are not journalled, which that plan must allow for when it sets its floor (`JournalFloorTests.swift`).

## What this plan needs from the gateway stream

Tasks 1 to 28 need nothing of it. Tasks 29 to 34 need the foundation's G1 to G9 and N7's G10 merged into this branch, the fixture fleet as `gateway/README.md` describes it (`dev-menu`, `dev-prose`, `conductor-dev-steward`, `dev-permission`, `dev-positron`, with `dev-fleet menu`, `scan`, `declare` and `set`), and the approved router copy that F22's setup approves carrying R1, R6 and R8 with No, then chat (Health's `R1 R2 R6 R8`). An implementer who finds one missing stops and says so.

## File structure

Created by this plan, under `web/`; a file the foundation made and this plan changes is marked (F).

```
src/
  ports.ts                     the browser's adapters for core's ports (Task 22)
  core/
    ports.ts                   LockPort, ChannelPort, the page's signals (Task 15)
    lines.ts (F)               Appendix A's members (Task 3)
    digest.ts (F)              sameServedDigest (Task 1)
    wire/writes.ts             the 202, the cancelled hold, the item reads' answers (Task 2)
    net/endpoints.ts (F)       the item reads and writes, presence (Task 2)
    net/sync.ts (F)            SyncChange.snapshots (Task 1)
    net/presence.ts            the throttle and the one voice (Task 15)
    store/cache.ts (F)         Cache.item (Task 1)
    store/marks.ts  drafts.ts  timing.ts            (Task 8)
    store/outbox.ts            (Task 14)
    stream/ages.ts  local.ts  row.ts                (Task 4)
    stream/filter.ts  model.ts                      (Task 5)
    stream/drawn.ts                                 (Task 6)
    stream/pass.ts  freshness.ts (F)                (Task 7)
    stream/fullSwipe.ts                             (Task 8)
    stream/rowActions.ts  swipe.ts                  (Task 9)
    stream/screen.ts                                (Task 23)
    stream/choices.ts  selection.ts                 (Task 24)
    stream/swipeSession.ts                          (Task 25)
    item/canAct.ts  escapeAction.ts                 (Task 4)
    item/copies.ts  hold.ts  strip.ts               (Task 10, with positron/merge.ts)
    item/headerLine.ts  defaultLine.ts  answerBar.ts  itemScreen.ts   (Task 11)
    item/pager.ts                                   (Task 12)
    item/replyText.ts  sheetDraft.ts                (Task 13)
    item/answerFlow.ts                              (Tasks 16, 17, 18)
    item/screenModel.ts                             (Task 26)
    item/sheets.ts                                  (Task 27)
    positron/textCache.ts  rowFetch.ts  purge.ts                      (Task 19)
    markdown/blocks.ts                              (Task 20)
    markdown/inline.ts  links.ts                    (Task 21)
    app/keyMap.ts                                   (Task 12)
    app/routes.ts (F)  session.ts  inboxApp.ts (F)  (Tasks 1, 22)
  ui/
    App.tsx (F)  Frame.tsx (F)  FreshnessLine.tsx (F)
    stream/StreamScreen.tsx  Row.tsx  Group.tsx  ReviewRow.tsx  ReviewSheet.tsx  EndLine.tsx  Pill.tsx   (Tasks 23, 24)
    stream/FilterBar.tsx  FilterSheet.tsx  RowMenu.tsx  SwipeRow.tsx                                     (Tasks 24, 25)
    item/ItemScreen.tsx  Panel.tsx  AnswerBar.tsx  Context.tsx  ItemBar.tsx  Later.tsx                   (Task 26)
    item/ReplySheet.tsx  ConditionSheet.tsx  MoreOptionsSheet.tsx  DropConfirm.tsx  Sheet.tsx            (Task 27)
    item/Strip.tsx                                                                                       (Task 28)
    markdown/Markdown.tsx                                                                                (Task 26)
    keys.ts                                                                                              (Tasks 24, 28)
  styles/stream.css  item.css                       (Tasks 23 to 28)
test/
  support/locks.ts             TestLocks, TestChannel (Task 15)
  fixtures/inline.json         E14's vectors (Task 21)
  fixtures/links.json          P3's hostile-link table (Task 21)
  core/...                     one test file for each module above
  types/shown.typetest.ts      what must not compile (Task 10)
  policy/types.test.ts  ui.test.ts                  (Tasks 10, 28)
  ui/keys.test.ts                                   (Task 24)
e2e/
  support/fleet.ts  page.ts  harness.spec.ts        (Task 29)
  stream.spec.ts  item.spec.ts  dialog.spec.ts      (Task 30)
  digest.spec.ts  zz-steward.spec.ts                (Task 31)
  outbox.spec.ts                                    (Task 32)
  tabs.spec.ts                                      (Task 33)
  positron.spec.ts  hostile.spec.ts  states.spec.ts (Task 34)
```

Not made by this plan, and which plan makes it: the chat screen and `core/chat/` (W3; this plan's Chat control opens the item route of the chat, which draws `Later.tsx`); the pane, the session's and the steward's detail, the fleet (W4; the Pane control and a session's name push a state that draws `Later.tsx`); history, Health, Settings beyond the foundation's device block, the palette, the key map's sheet, `/` for search, the service worker and updates (W5); `security/` (the plan after it); notifications (W6).

---

### Task 1: What the foundation's modules gain for this plan

**Files:**
- Modify: `src/core/net/sync.ts`, `src/core/store/cache.ts`, `src/core/digest.ts`, `src/core/app/routes.ts`, `test/policy/scan.ts`
- Modify, only where an anchor does not already read `href={routePath(`: `src/ui/App.tsx`, `src/ui/Frame.tsx`
- Test (each an addition to the foundation's file): `test/core/net/sync.test.ts`, `test/core/store/cache.test.ts`, `test/core/digest.test.ts`, `test/core/app/routes.test.ts`, `test/policy/sources.test.ts`

**Interfaces:**
- Consumes: `SyncChange`, `SyncEngine` (F17); `Cache` (F13); `Item` (F7); `HistoryState`, `cleanHistoryState` (F19); `Finding` (F3); the test support of F14 and F17.
- Produces (rows N1 to N5 and N8 of "What this plan needs changed in the foundation"):
  - `SyncChange.snapshots: Item[]`: every item snapshot the change wrote, as served, in the order applied. `items` stays, and equals `snapshots.map((s) => s.id)`. A change that wrote no item has `[]`.
  - `Cache.item(id: string): Promise<Item | null>`: the cached form under `item:<id>`, or `null`.
  - `sameServedDigest(a: Item, b: Item): boolean` in `src/core/digest.ts`: whether the two snapshots carry the same served digest.
  - `HistoryState.view?: "pane" | "session"`.
  - `scanShownCast(file: string, text: string): Finding[]`: `as Shown<` (any spacing) anywhere but `src/core/item/copies.ts` (rule `shown-cast`). `scanJsxHref(file: string, text: string): Finding[]`: in a `.tsx` file, an attribute `href=` whose value does not begin `{routePath(` (rule `jsx-href`).

- [ ] **Step 1: Write the failing tests**, each added to the file named.

`sync.test.ts`:

```ts
it("aChangeCarriesTheSnapshotsItWrote", async () => {
  // A page of itemEvent(1001, "c17-poll") and itemEvent(1002, "answered"): its change has snapshots.map((s) => s.id) equal to its items,
  // ["qna:2b3b5c56de32", "qna:e1e2e3e4e5e6"], and snapshots[1].reason.text is "Answered 2 \u00B7 9 s", though the cache keeps no item out of the stream.
  // Live, s.push(sseOf(itemEvent(1003, "c17-poll", { stream: null, state: "resolved_elsewhere",
  //   reason: { code: "answered_in_pane", text: "Answered in the pane: 2", at: "2026-11-07T22:21:00.000Z" } }))):
  // the change's snapshots are that one item with its reason; await cache.item("qna:2b3b5c56de32") is null.
  // A resync: the change whose resynced is true carries the readable open items as its snapshots.
  // A counts frame's change has snapshots [].
});
```

`cache.test.ts`: `aCachedItemIsReadByItsId` (after `applyPage` with `c17-poll`: `cache.item("qna:2b3b5c56de32")` is its cached form, `context` `null`; `cache.item("qna:000000000000")` is `null`).

`digest.test.ts`:

```ts
it("sameServedDigest compares what hera served and hands back no value", () => {
  const a = item("c17-poll");
  expect(sameServedDigest(a, { ...a, rev: a.rev + 1, marks: { ...a.marks, still_open: true } })).toBe(true);
  expect(sameServedDigest(a, { ...a, display_digest: "0".repeat(64) })).toBe(false);
  expect(sameServedDigest(item("c17-poll"), item("c17-steward"))).toBe(false);
});
```

`routes.test.ts`:

```ts
it("the state's view is one of the client's two words", () => {
  const pane = { v: 1, item_id: "qna:2b3b5c56de32", session_id: "48d63b54-1793914207", view: "pane" };
  expect(cleanHistoryState(pane)).toEqual(pane);
  expect(cleanHistoryState({ v: 1, view: "session" })).toEqual({ v: 1, view: "session" });
  for (const view of ["Pane", "chat", "ares pipeline", 7, null]) expect(cleanHistoryState({ v: 1, view })).toEqual({ v: 1 });
});
```

`sources.test.ts`:

```ts
it("onlyCopiesMakesAShownItem", () => {
  expect(scanShownCast("src/core/item/answerFlow.ts", "flow.answer(item as Shown<Item>, key)")).toEqual([expect.objectContaining({ rule: "shown-cast" })]);
  expect(scanShownCast("src/ui/item/Panel.tsx", "const s = stored as  Shown <Item>;")).toHaveLength(1);
  expect(scanShownCast("src/core/item/copies.ts", "return frozen as Shown<Item>;")).toEqual([]);
  expect(scanShownCast("src/core/item/answerFlow.ts", "answer(shown: Shown<Item>, key: string): Promise<FlowResult>")).toEqual([]);
});
it("anHrefInTheUiIsARouteOrGoesThroughLinks", () => {
  expect(scanJsxHref("src/ui/markdown/Markdown.tsx", "<a href={span.dest}>")).toEqual([expect.objectContaining({ rule: "jsx-href" })]);
  expect(scanJsxHref("src/ui/a.tsx", '<a href="https://example.com">')).toHaveLength(1);
  expect(scanJsxHref("src/ui/a.tsx", "<a href={target.href}>")).toHaveLength(1);
  expect(scanJsxHref("src/ui/a.tsx", "<a href={path}>")).toHaveLength(1);
  expect(scanJsxHref("src/ui/App.tsx", '<a href={routePath({ name: "settings" })}>')).toEqual([]);
  expect(scanJsxHref("src/ui/markdown/Markdown.tsx", "<a ref={(el) => el && setLinkTarget(el, target)}>")).toEqual([]);
  expect(scanJsxHref("src/core/x.ts", "const href = 1;")).toEqual([]);
});
```

And the two scans join `the sources are clean` (every file under `src`).

- [ ] **Step 2: Run** `npm test -- test/core/net/sync.test.ts test/core/store/cache.test.ts test/core/digest.test.ts test/core/app/routes.test.ts test/policy/sources.test.ts`. Expected: the new tests FAIL. A name of the Produces block that already exists passes its test: leave the code as it is and say so in the result.

- [ ] **Step 3: Implement** the five changes. In `sync.ts` the engine fills `snapshots` where it fills `items`, from the decoded items it hands to the cache, before the cache's form is made. Where `the sources are clean` then fails on `jsx-href` for a foundation anchor, rewrite that anchor to `href={routePath(<its route>)}` and nothing else of it.

- [ ] **Step 4: Run** `npm test`. Expected: PASS, the foundation's suite included.

- [ ] **Step 5: Prove the two scans by planted violations**, one at a time, each run FAILS on `the sources are clean` and is then removed: (a) `src/planted.ts` holding `import type { Item } from "./core/wire/item"; export const f = (i: Item) => i as Shown<Item>; type Shown<T> = T;`; (b) `src/ui/Planted.tsx` holding `export const P = (p: { u: string }) => <a href={p.u} />;`. After the last, `git status --short` shows only this task's files.

- [ ] **Step 6: Commit**: subject `web: what W2 needs of the foundation: the change's snapshots, the cache by id, the served digests compared, the state's view, two scans`; paths `web/src/core/net/sync.ts web/src/core/store/cache.ts web/src/core/digest.ts web/src/core/app/routes.ts web/src/ui web/test/policy web/test/core/net/sync.test.ts web/test/core/store/cache.test.ts web/test/core/digest.test.ts web/test/core/app/routes.test.ts`.

### Task 2: The item reads and the write calls (C3.1 to C3.3, C2.4's presence)

**Files:**
- Create: `src/core/wire/writes.ts`
- Modify: `src/core/net/endpoints.ts`
- Test: `test/core/wire/writes.test.ts`, `test/core/net/endpoints.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** of `Wire/Responses.swift` the 202, the cancelled hold and the item reads' answers; of `Wire/Bodies.swift` and `Net/Endpoints.swift` the calls below.

**Interfaces:**
- Consumes: `Endpoint<R>`, `QueryItem` (F14); the readers, `JsonValue`, `isItemId`, `isTag`, `isUuid` (F4); `Item`, `Receipt`, `decodeItem` (F7); `canonicalBytes` (F6); `encodeQuery` (F10).
- Produces:
  - `writes.ts`:

```ts
export interface HoldAccepted { hold_id: string; due_at: string | null; op: string; target: string; answer_id: string | null;
  message_id: string | null; replayed: boolean; receipt: Receipt | null; chat_id: string | null }
export interface HoldCancelled { hold_id: string; state: string; op: string; target: string }
export interface ItemResponse { item: Item }
export interface ItemsResponse { items: (Item | null)[] }          // an element that cannot be read is null and costs the others nothing
export interface ChatOpened { chat_id: string; created: boolean }
export function decodeHoldAccepted(raw: JsonValue): HoldAccepted;   // receipt and chat_id read null when missing; replayed false when missing
export function decodeHoldCancelled(raw: JsonValue): HoldCancelled;
export function decodeItemResponse(raw: JsonValue): ItemResponse;
export function decodeItemsResponse(raw: JsonValue): ItemsResponse;
export function decodeChatOpened(raw: JsonValue): ChatOpened;
```

  - `endpoints.ts`, each a function that returns an `Endpoint`, signed `sig`. A body is passed whole and never read member by member, so that no file but `digest.ts` reads a `display_digest` (F3's scan):

```ts
export type AnswerPath = "screen" | "swipe" | "keyboard";
export interface AnswerBody { answer_id: string; choice: string; condition: string | null; display_digest: string; given_at: string;
  hold_ms: number; outbox: boolean; path: AnswerPath }
export interface ReplyBody { message_id: string; text: string; display_digest: string; hold_ms: number }
export interface HeldChatBody { message_id: string; display_digest: string; text: string | null; as_command: boolean; hold_ms: number }
export interface PresenceBody { foreground: boolean; touched_at: string | null }
export const IDS_LIMIT = 50;
export function readItem(itemId: string): Endpoint<ItemResponse>;                         // GET /v1/items/{id}
export function readItems(ids: readonly string[]): Endpoint<ItemsResponse>;               // GET /v1/items?ids=a,b ; RangeError for 0 or more than 50
export function readItemByTag(tag: string): Endpoint<ItemResponse>;                       // GET /v1/items?tag=
export function answer(itemId: string, body: AnswerBody, journalId: string): Endpoint<HoldAccepted>;   // journal { id: journalId, kind: "answer" }
export function reply(itemId: string, body: ReplyBody, journalId: string): Endpoint<HoldAccepted>;     // journal kind "message"
export function heldChat(itemId: string, body: HeldChatBody, journalId: string): Endpoint<HoldAccepted>; // POST .../chat ; journal kind "message"
export function openChat(itemId: string): Endpoint<ChatOpened>;                           // POST .../chat with the body {}
export function more(itemId: string, holdMs: number): Endpoint<HoldAccepted>;             // {"hold_ms"}
export function drop(itemId: string, digest: string, holdMs: number): Endpoint<HoldAccepted>;  // {"confirmed":true,"display_digest","hold_ms"}
export function markRead(itemId: string, read: boolean, reason: "read" | "noise" | null, holdMs: number): Endpoint<HoldAccepted>;
export function markReadBatch(ids: readonly string[], holdMs: number): Endpoint<HoldAccepted>;  // POST /v1/items/read ; RangeError beyond 200
export function cancelHold(holdId: string): Endpoint<HoldCancelled>;                      // DELETE /v1/holds/{id}
export function presence(body: PresenceBody): Endpoint<null>;                             // POST /v1/presence ; decode(null) for the 204
```

  The caller hands the journal id beside the body, since the endpoint may not read the body's members. An id put into a path must pass `isItemId` (a hold id `isUuid`, a tag `isTag`), else the function throws a `RangeError`: nothing agent-written reaches a request target unchecked.

- [ ] **Step 1: Write the failing tests.**

`endpoints.test.ts`, with `text = (e: Endpoint<unknown>) => new TextDecoder().decode(canonicalBytes(e.body))` and `D = "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a"`:

```ts
it("theAnswerCallIsVectorS1", () => {
  const body: AnswerBody = { answer_id: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", choice: "1", condition: null, display_digest: D,
    given_at: "2026-11-07T22:20:05.123Z", hold_ms: 3000, outbox: false, path: "screen" };
  const e = answer("qna:2b3b5c56de32", body, body.answer_id);
  expect([e.method, e.path, e.signWith, e.query]).toEqual(["POST", "/v1/items/qna:2b3b5c56de32/answer", "sig", []]);
  expect(e.journal).toEqual({ id: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", kind: "answer" });
  expect(text(e)).toBe('{"answer_id":"0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10","choice":"1","condition":null,"display_digest":"' + D + '","given_at":"2026-11-07T22:20:05.123Z","hold_ms":3000,"outbox":false,"path":"screen"}');
});
it("theItemReadsAreC32s", () => {
  expect([readItem("stq:nix-steward:nix-4").method, readItem("stq:nix-steward:nix-4").path]).toEqual(["GET", "/v1/items/stq:nix-steward:nix-4"]);
  expect(encodeQuery(readItems(["qna:2b3b5c56de32", "stq:nix-steward:nix-4"]).query)).toBe("ids=qna:2b3b5c56de32,stq:nix-steward:nix-4");
  expect(encodeQuery(readItemByTag("4eb450bb3e22b520").query)).toBe("tag=4eb450bb3e22b520");
  expect(() => readItems([])).toThrow(RangeError);
  expect(() => readItems(Array.from({ length: 51 }, (_, i) => "qna:" + String(i).padStart(12, "0")))).toThrow(RangeError);
  for (const bad of ["../x", "qna:2B3B5C56DE32", "Shall I pin nixpkgs?", ""]) expect(() => readItem(bad), bad).toThrow(RangeError);
  expect(() => readItemByTag("4EB450BB3E22B520")).toThrow(RangeError);
});
it("theOtherWritesAreC33sEveryKeyPresent", () => {
  const M = "8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f";
  expect(text(reply("qna:2b3b5c56de32", { message_id: M, text: "Rename the columns only.", display_digest: D, hold_ms: 3000 }, M)))
    .toBe('{"display_digest":"' + D + '","hold_ms":3000,"message_id":"' + M + '","text":"Rename the columns only."}');
  expect(text(heldChat("qna:2b3b5c56de32", { message_id: M, display_digest: D, text: null, as_command: false, hold_ms: 0 }, M)))
    .toBe('{"as_command":false,"display_digest":"' + D + '","hold_ms":0,"message_id":"' + M + '","text":null}');
  expect(reply("qna:2b3b5c56de32", { message_id: M, text: "x", display_digest: D, hold_ms: 0 }, M).journal).toEqual({ id: M, kind: "message" });
  expect(text(openChat("stq:nix-steward:nix-4"))).toBe("{}");
  expect(text(more("stq:nix-steward:nix-4", 3000))).toBe('{"hold_ms":3000}');
  expect(text(drop("stq:nix-steward:nix-4", D, 3000))).toBe('{"confirmed":true,"display_digest":"' + D + '","hold_ms":3000}');
  expect(text(markRead("qna:2b3b5c56de32", true, "noise", 3000))).toBe('{"hold_ms":3000,"read":true,"reason":"noise"}');
  expect(text(markRead("qna:2b3b5c56de32", false, null, 3000))).toBe('{"hold_ms":3000,"read":false,"reason":null}');
  expect(text(markReadBatch(["page:" + "a".repeat(32)], 3000))).toBe('{"hold_ms":3000,"ids":["page:' + "a".repeat(32) + '"]}');
  const undo = cancelHold("6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b");
  expect([undo.method, undo.path, undo.body]).toEqual(["DELETE", "/v1/holds/6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", null]);
  expect(text(presence({ foreground: false, touched_at: null }))).toBe('{"foreground":false,"touched_at":null}');
  expect(presence({ foreground: true, touched_at: "2026-11-07T22:20:05.000Z" }).decode(null)).toBeNull();
});
```

`writes.test.ts`: `the202IsC31s` (C3.1's example object decodes field for field, with `receipt` and `chat_id` `null`; with `"due_at": null, "replayed": true` it reads so; with a `receipt` object of C1.2 and a `chat_id` it keeps both; a `hold_id` that is no string throws `DecodeError` whose message holds no value). Translate, from `WireModelsTests.swift`: `holdAccepted`, `answerBodyIsS1`; from `WireModelsContractTests.swift`: `theHoldResponsesKeepEveryField`, `theItemResponsesKeepTheirItem`, and `everyBodyWritesEveryKeyItsCallNames` for the bodies above; from `DialogWireContractTests.swift`: `replyAndHeldChatBodiesAreC33s`, `theDialogCallsKeepTheirShape`, `aHeldChatsAcceptanceCarriesItsChat`, `replyAndHeldChatIdsAreJournalled`; from `GatewayClientContractTests.swift`: `everyCallOfC31`, its rows for the thirteen calls of this task.

- [ ] **Step 2: Run** `npm test -- test/core/wire/writes.test.ts test/core/net/endpoints.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `writes.ts` and the thirteen functions to the Produces block.

- [ ] **Step 4: Run.** PASS; then `npm test`.

- [ ] **Step 5: Ledger**: `WireModelsTests.swift`, `WireModelsContractTests.swift`: `part`, these taken; `messageBodyEmitsNulls`, `thePaneAndTheFleetKeepEveryField`, `theReviewsKeepCommitsAndDiffsAndIgnoreTheRest`, `theApprovalPairingAndRosterAnswersKeepEveryField` still owed, each with its plan (W3, W4, W5); `bodiesCompareByEveryField` without a counterpart (a body is a plain object). `DialogWireContractTests.swift`: `part`, four taken; `routerCapabilitiesDecodeAndAreAbsentAsNil` is F9's `Health`, checked there or owed by W5; `answeredChatIsAnAnswerInTheHistory` owed by W5. `GatewayClientContractTests.swift`: `everyCallOfC31` now holds this task's calls.

- [ ] **Step 6: Commit**: subject `web: the item reads and the write calls of C3.3, each body with every key and its journal id`; paths `web/src/core/wire/writes.ts web/src/core/net/endpoints.ts web/test/core/wire/writes.test.ts web/test/core/net/endpoints.test.ts web/test/PORT-LEDGER.md`.

### Task 3: The lines this plan composes

**Files:**
- Modify: `src/core/lines.ts`
- Test: `test/core/lines.test.ts` (additions)
- Modify: `test/PORT-LEDGER.md`

**Ports:** the members of `Lines.swift` that Appendix A names, letter for letter.

**Interfaces:**
- Consumes: the foundation's `lines.ts` (F5).
- Produces: every member of Appendix A, under the name and with the parameters the appendix gives. A parameter that Swift types as an optional is `T | null` here.

- [ ] **Step 1: Write the failing test.** One table for the constants of Appendix A, each row a member and its exact text; and, as given:

```ts
it("the stream's lines", () => {
  expect(L.inboxTitle(44, { clio: 11 })).toBe("Inbox 44 \u00B7 11 on clio");
  expect(L.inboxTitle(7, { zeta: 1, clio: 2 })).toBe("Inbox 7 \u00B7 2 on clio \u00B7 1 on zeta");
  expect(L.inboxTitle(null, {})).toBe("Inbox");
  expect([L.blockingHeader(12), L.blockingHeader(null), L.restHeader(32)]).toEqual(["BLOCKING 12", "BLOCKING", "THE REST 32"]);
  expect([L.newBlocking(1), L.newArrivals(3)]).toEqual(["1 new blocking \u2191", "3 new \u2191"]);
  expect(L.filtered("andoria-08", 38, 2)).toBe("Filtered: andoria-08 \u00B7 38 hidden (2 blocking) \u00B7 Clear");
  expect(L.unreachableSince("clio", "13:02", 9)).toBe("clio unreachable since 13:02 \u00B7 9 items");
  expect(L.unreachableSince("clio", null, 1)).toBe("clio unreachable \u00B7 1 item");
  expect(L.notSentReview(2)).toBe("Not sent (2) \u00B7 Review");
  expect(L.notSentAnswer("1", "14:02")).toBe("Answer 1, given 14:02 offline");
  expect(L.streamClear("14:32:05")).toBe("Stream clear \u00B7 synced 14:32:05");
  expect([L.chatsWaitingOnAgents(1), L.chatsWaitingOnAgents(3)]).toEqual(["1 chat waiting on an agent", "3 chats waiting on agents"]);
  expect([L.itemsOnHost(11, "clio"), L.skipped(2), L.markedReadStillWaiting(1), L.position(3, 44)]).toEqual(["11 on clio", "2 skipped", "1 marked read, still waiting", "3 of 44"]);
  expect(L.rowState("waiting on agent", true)).toBe("waiting on agent, unopened");
  expect(L.rowState(null, false)).toBeNull();
});
it("the item's lines", () => {
  expect(L.headerFirstLine("YES/NO", true, "ingest-worker-2", "andoria-08", "6m", "q-4a5b6c")).toBe("YES/NO ! \u00B7 ingest-worker-2 \u00B7 andoria-08 \u00B7 6m \u00B7 q-4a5b6c");
  expect(L.waitingAt("menu", "12 min")).toBe("Waiting at a menu for 12 min");
  expect([L.toolName("claude"), L.toolName("codex"), L.toolName("pi"), L.toolName("aider")]).toEqual(["Claude", "Codex", "Pi", "aider"]);
  expect([L.blocksItems(1), L.blocksItems(2), L.stewardQuestion("nix-4"), L.since("14:40"), L.contextMentions("push")])
    .toEqual(["blocks 1 item", "blocks 2 items", "Q nix-4", "since 14:40", "Context mentions push"]);
  expect([L.defaultBy("17:00Z", "hold"), L.defaultWithoutTime("hold"), L.deadline("17:00"), L.dueIn("48 min")])
    .toEqual(["Default by 17:00Z: hold", "Default: hold", "Deadline 17:00", "in 48 min"]);
  expect(L.formStep(1, 3)).toBe("1 of 3");
  expect(L.confirmDrop("nix-4")).toBe("Confirm: drop nix-4.");
  expect(L.answerAction("1", "File (2) only", true)).toBe("Answer 1: File (2) only, recommended");
  expect(L.fullSwipeTitle("A", "Pin")).toBe("A \u00B7 Pin \u2605");
  expect([L.deadlineMark("17:00Z"), L.rereadMark("14:22")]).toEqual(["\u23F2 17:00Z", "re-read 14:22"]);
  expect([L.kindTag("poll"), L.kindTag("yesno"), L.kindTag("chat"), L.kindTag("notice"), L.kindTag("survey")]).toEqual(["POLL", "YES/NO", "CHAT", "NOTICE", "SURVEY"]);
  expect([L.kindSpoken("yesno"), L.kindSpoken("survey")]).toEqual(["Yes or no", "survey"]);
  expect(L.rowSpoken("Poll", true, null, "ares-pipeline", "hera", "11 minutes ago", ["Write the migration?", "queued"]))
    .toBe("Poll, blocking, ares-pipeline, on hera, 11 minutes ago. Write the migration?. queued");
});
it("the strip's lines", () => {
  expect(L.answered("1", "ares-pipeline")).toBe("Answered 1 \u00B7 ares-pipeline \u00B7 Undo");
  expect([L.sending("1"), L.sending(null), L.sendingOffline("1", "14:02")]).toEqual(["Sending 1", "Sending", "Sending 1, given 14:02 offline"]);
  expect([L.replied("dev-menu"), L.replied(null), L.chatHeld(null), L.noThenChatHeld("dev-permission")])
    .toEqual(["Replied \u00B7 dev-menu \u00B7 Undo", "Replied \u00B7 Undo", "Chat \u00B7 Undo", "No, then chat \u00B7 dev-permission \u00B7 Undo"]);
  expect([L.markedRead("director"), L.noise("director"), L.moreHeld("nix-4"), L.dropHeld("nix-4")])
    .toEqual(["Marked read \u00B7 director \u00B7 Undo", "Noise \u00B7 director \u00B7 Undo", "More \u00B7 nix-4 \u00B7 Undo", "Drop \u00B7 nix-4 \u00B7 Undo"]);
  expect([L.markedReadNotices(1), L.markedReadNotices(4)]).toEqual(["Marked read: 1 notice \u00B7 Undo", "Marked read: 4 notices \u00B7 Undo"]);
});
it("the freshness line's other segments", () => {
  expect([L.standingAlarms(1), L.standingAlarms(2), L.toCheck(1), L.scannerSilent(12)])
    .toEqual(["1 alarm", "2 alarms", "1 to check", "Scanner silent 12 min: the stream may be incomplete"]);
  expect([L.hostUnreachable("clio", "2h"), L.hostUnreachable("clio", null)]).toEqual(["clio unreachable 2h", "clio unreachable"]);
  expect([L.notificationsDown("14:02"), L.notificationsDown(null)]).toEqual(["Notifications down since 14:02", "Notifications down"]);
  expect(L.notificationsLimited("summaries", 312, 500)).toBe("Notifications limited to summaries: 312 of 500 today");
  expect(L.notificationsLimited("health_only", 460, 500)).toBe("Notifications limited to health notices: 460 of 500 today");
  expect(L.notificationsLimited("normal", 3, 500)).toBeNull();
});
```

Translate `ItemTextContractTests.theLinesAreFixedTextWithPlaceholders`, `PassContractTests.theSegmentsAndThePositionAreLinesMembers`, `DialogLinesTests.heldLinesAreC112sAndLoseTheirTitleWhenNoneShows` and `refusalsAndSheetLinesAreC11s`, and `StreamModelContractTests.theScreensLinesForGroupsRowsAndTheReview`.

- [ ] **Step 2: Run** `npm test -- test/core/lines.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement** the members, each with a one-line comment naming its source as Appendix A does. The Swift `more(qId:)`, `drop(qId:)` and the word `more` share a name there; here the held lines are `moreHeld` and `dropHeld`, and the word is `more`.

- [ ] **Step 4: Run.** PASS; `npm test` (F3's ASCII and copy scans pass with the escapes).

- [ ] **Step 5: Ledger**: `DialogLinesTests.swift`: `part`, two taken, `capabilitiesNameThoseTheCopyCarries` owed by W5 (Health). The rows of `ItemTextContractTests.swift`, `PassContractTests.swift` and `StreamModelContractTests.swift` are begun as `part`, naming the one test taken here and Tasks 5, 7, 11 and 20 for the rest.

- [ ] **Step 6: Commit**: subject `web: the lines of the stream, the item, the strip and the freshness line, each from C11 or Lines.swift`; paths `web/src/core/lines.ts web/test/core/lines.test.ts web/test/PORT-LEDGER.md`.

### Task 4: Ages, the row, what the device can act on, and what Reply and Chat do

**Files:**
- Create: `src/core/stream/ages.ts`, `src/core/stream/local.ts`, `src/core/stream/row.ts`, `src/core/item/canAct.ts`, `src/core/item/escapeAction.ts`
- Test: `test/core/stream/row.test.ts`, `test/core/item/canAct.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Stream/Ages.swift`, `Stream/RowPresentation.swift`, `Item/EscapeAction.swift` (the enum and its two functions), `LocalState` of `Stream/StreamModel.swift`, and `Item.deviceCanAct` and `PaneSession` wherever Swift keeps them (find them with `grep -rn "deviceCanAct\|struct PaneSession" app/AgentInboxCore/Sources`).

**Interfaces:**
- Consumes: `Item`, `hasUnknownValues`, `isChatId` (F7); `digestDocument` (F8); `parseWireTime` (F4); `lines` (Task 3).
- Produces:
  - `ages.ts`: `ageShort(sinceMs: number, nowMs: number): string` (`now`, `11m`, `3h`, `2d`); `ageShortSeconds(seconds: number): string`; `ageWithin(seconds: number): string`; `ageLong(sinceMs: number, nowMs: number): string` (`0 min`, `12 min`, `3 h`, `2 d`); `ageSpoken(sinceMs: number, nowMs: number): string`; `ageSpokenSeconds(seconds: number): string`. Whole units rounded down, never negative.
  - `local.ts`: `export type Run = "blocking" | "rest"`; `export interface LocalState { sending: ReadonlySet<string>; queued: ReadonlySet<string>; notSent: { blocking: number; rest: number }; opened: ReadonlySet<string>; sendingLines: ReadonlyMap<string, string>; reviewLines: ReadonlyMap<string, string> }`; `export const NO_MARKS: LocalState` (all empty, both counts 0); `export function runOf(item: Item): Run` (`blocking` for `stream` `blocking`, else `rest`, an unknown run included).
  - `canAct.ts`: `deviceCanAct(item: Item): boolean` (no unknown value, `marks.needs_pane` `null`, not withheld, and `digestDocument(item)` not `null`); `paneSession(item: Item): string | null` (the asker's `session_id` when it has one, as `PaneSession` gives it); `isRefusing(option: ItemOption): boolean` (its label begins with the word `no` or `cancel`, in any case, `/^(no|cancel)\b/i`: `No, then chat` and `Cancel` refuse, `Nope` and `Cancelled` do not; by the core fix wave's ruling R5 the words are the gateway's four, `no`, `cancel`, `deny` and `reject`, as `_REFUSING` of `gateway/agent_inbox/shape/cards.py` reads a yes/no's second option; an option without a label does not).
  - `escapeAction.ts`: `export type EscapeAction = "letterSheet" | "textSheet" | "openChat" | "heldChat" | "noThenChatSheet" | "ownChat" | "none"`; `replyAction(item: Item): EscapeAction`; `chatAction(item: Item): EscapeAction`.
  - `row.ts`: `export type RowMark = { kind: "deadline"; when: string } | { kind: "timeSensitive" } | { kind: "check" } | { kind: "notApplied" } | { kind: "stillOpen" } | { kind: "reread"; time: string } | { kind: "queued" } | { kind: "needsPane" }`; `markText(mark: RowMark): string`; `export interface RowPresentation { kindLabel: string; bang: boolean; title: string; host: string; age: string; line: string | null; marks: RowMark[]; dimmed: string | null; unopened: boolean; accessibilityLabel: string }`; `presentRow(item: Item, local: LocalState, nowMs: number, timeZone: string): RowPresentation`; `navigationTitle(item: Item): string` (`Positron item` for any Positron item, its text fetched or not; else the asker's title, else `gateway`).

- [ ] **Step 1: Write the failing tests.** In `row.test.ts`:

```ts
it("ages", () => {
  const at = (ms: number) => ageShort(T0, T0 + ms);
  expect([0, 59_999, 60_000, 3_599_999, 3_600_000, 86_399_999, 86_400_000, 172_800_000].map(at)).toEqual(["now", "now", "1m", "59m", "1h", "23h", "1d", "2d"]);
  expect(ageShort(T0, T0 - 5_000)).toBe("now");
  expect([ageLong(T0, T0), ageLong(T0, T0 + 720_000), ageLong(T0, T0 + 10_800_000)]).toEqual(["0 min", "12 min", "3 h"]);
  expect([ageSpoken(T0, T0 + 60_000), ageSpoken(T0, T0 + 660_000), ageSpoken(T0, T0 + 3_600_000), ageSpoken(T0, T0)]).toEqual(["1 minute ago", "11 minutes ago", "1 hour ago", "now"]);
  expect([ageWithin(40), ageWithin(60), ageWithin(-3)]).toEqual(["40 s", "1m", "0 s"]);
});
it("presentations", () => {
  const poll = item("c17-poll");                            // since 22:08:10.000Z: 11 min 55 s before T0
  expect(presentRow(poll, NO_MARKS, T0, "UTC")).toEqual({ kindLabel: "POLL", bang: false, title: "ares-pipeline", host: "hera", age: "11m",
    line: "Write the migration for file (2) only, or both?", marks: [], dimmed: null, unopened: true,
    accessibilityLabel: "Poll, blocking, ares-pipeline, on hera, 11 minutes ago. Write the migration for file (2) only, or both?" });
  const risky = presentRow(item("d3-permission"), { ...NO_MARKS, opened: new Set(["qna:9f3c0d1e2a4b"]), queued: new Set(["qna:9f3c0d1e2a4b"]) }, T0, "UTC");
  expect([risky.kindLabel, risky.bang, risky.unopened]).toEqual(["YES/NO", true, false]);
  expect(risky.line).toBe(withoutBlank(item("d3-permission").command!.text));           // the command, not the ask
  expect(risky.marks.at(-1)).toEqual({ kind: "queued" });
  const withheld = presentRow(item("c17-positron"), NO_MARKS, T0, "UTC");
  expect([withheld.title, withheld.line, withheld.bang]).toEqual(["Positron item", null, true]);
  expect(navigationTitle({ ...item("c17-poll"), positron: true })).toBe("Positron item");
});
it("marksComeInTheDesignsOrder", () => {
  const all = item("c17-steward", { deadline: "2026-11-08T01:00:00.000Z", default: { text: "hold", by_text: "17:00Z" },
    time_sensitive: { value: true, how: "steward-record" }, state: "uncertain",
    marks: { needs_pane: "Labels differ: answer in the pane.", still_open: true, reread_at: "2026-11-07T22:22:00.000Z", rereading: false, returned: false } });
  expect(presentRow(all, { ...NO_MARKS, queued: new Set([all.id]) }, T0, "America/Los_Angeles").marks.map(markText))
    .toEqual(["\u23F2 17:00Z", "time-sensitive", "Check", "still open 4h", "re-read 14:22", "queued", "needs the pane"]);
});
```

`withoutBlank` in the test drops each line of the text that is empty or of white space alone. Translate, from `RowTests.swift`: `ages`, `presentations`; from `RowContractTests.swift`, the 21 tests from `agesRoundDownAndTurnOverExactlyAtEachUnit` to `theLabelAppendsEachMarkAfterTheLineInOrder`, and `theValueTypesCanBeBuiltOutsideTheModule` is without a counterpart. In `canAct.test.ts`: translate `DeviceCanActTests.theDeviceCanActWithNoUnknownValueNoPaneAndADigest`, and from `EscapeActionContractTests.swift` `eachViaHasOneAction`, `chatHasNoActionWhenTheEscapeIsNullDisabledOrTheItemUnknown`, `aMenusReplyNeverOpensTheLetterSheet`; and, as given:

```ts
it("each via has one action, and an unknown value has none", () => {
  expect([replyAction(item("c17-poll-r6")), chatAction(item("c17-poll-r6"))]).toEqual(["textSheet", "heldChat"]);
  expect([replyAction(item("steward-ready")), chatAction(item("steward-ready"))]).toEqual(["letterSheet", "openChat"]);
  expect([replyAction(item("declared-poll")), chatAction(item("declared-poll"))]).toEqual(["none", "openChat"]);
  expect(chatAction(item("permission-r8"))).toBe("noThenChatSheet");
  expect(chatAction(item("c17-poll-r6", { kind: "survey" }))).toBe("none");
  expect(deviceCanAct(item("c17-poll"))).toBe(true);
  expect([deviceCanAct(item("c17-positron")), deviceCanAct(item("c17-poll", { fingerprint: null })), deviceCanAct(item("c17-poll", { kind: "survey" }))]).toEqual([false, false, false]);
});
```

- [ ] **Step 2: Run** `npm test -- test/core/stream/row.test.ts test/core/item/canAct.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the five modules as the Swift files have them. `presentRow`'s line is the command of an item whose risk is not `routine` and that has one, else the ask, either without its lines that are empty or of white space alone and with each kept line's own line break; `null` while withheld and for a text of nothing but such lines. The title is `Positron item` only for a Positron item that is withheld.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `RowTests.swift`: `part` (`swipes` is Task 9's). `RowContractTests.swift`: `part`, the 21 taken, the swipe and menu tests Task 9's. `DeviceCanActTests.swift`: `done`. `EscapeActionContractTests.swift`: `part`, three taken; `theBarEnablesTheReplyTheAppCarries` Task 11's, `aRowOffersChatOnlyWhereItTypesNothing` Task 9's, and the two tests of `HeldChatReturn` owed by W3, whose chat screen is what an Undo returns from.

- [ ] **Step 6: Commit**: subject `web: ages, the row as it reads, what the device can act on, and what Reply and Chat do`; paths `web/src/core/stream/ages.ts web/src/core/stream/local.ts web/src/core/stream/row.ts web/src/core/item/canAct.ts web/src/core/item/escapeAction.ts web/test/core/stream/row.test.ts web/test/core/item/canAct.test.ts web/test/PORT-LEDGER.md`.

### Task 5: The stream in two runs, the filter, and the arrivals held behind the pill

**Files:**
- Create: `src/core/stream/filter.ts`, `src/core/stream/model.ts`
- Test: `test/core/stream/model.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Stream/StreamModel.swift`, `Stream/StreamFilter.swift`.

**Interfaces:**
- Consumes: `Cell` (F1); `Item` (F7); `Counts`, `Health` (F9); `LocalState`, `Run`, `runOf` (Task 4); `lines` (Task 3).
- Produces:
  - `filter.ts`: `export interface StreamFilter { kinds: readonly string[]; host: string | null; group: string | null; steward: string | null; topic: string | null; riskyOnly: boolean }`; `filterMatches(filter: StreamFilter, item: Item): boolean`; `filterLabel(filter: StreamFilter): string` (the known kinds as their tags in the order `POLL`, `YES/NO`, `CHAT`, `NOTICE`, then unknown kinds uppercased and sorted, the host, the group, the steward, `+<topic>`, `risky`, joined by `, `).
  - `model.ts`:

```ts
export type StreamRow = { type: "item"; item: Item } | { type: "unreachable"; run: Run; host: string; since: string | null; items: Item[] }
  | { type: "notSent"; run: Run; count: number };
export function rowId(row: StreamRow): string;        // the item's id; "unreachable-<run>-<host>"; "not-sent-<run>"
export interface StreamView { blocking: StreamRow[]; rest: StreamRow[]; pill: string | null; title: string; blockingHeader: string;
  restHeader: string; filter: StreamFilter | null; filterBar: string | null; generation: number }
export const FILTER_IDLE_MS = 600_000;
export const DEPARTURES_KEPT = 100;
export type StreamKey = "next" | "previous" | "open";
export class StreamModel {
  constructor(now: () => number);
  readonly view: Cell<StreamView>;                    // set once for each change, never part by part
  update(items: readonly Item[], counts: Counts | null, health: Health | null, local: LocalState): void;
  departedSince(generation: number): ReadonlySet<string>;
  clearDeparted(): void;
  setFilter(filter: StreamFilter | null): void;       // counts as a touch for the idle clock
  touched(atMs: number): void;
  expireFilter(nowMs: number): void;
  setHolding(holding: boolean, holder?: string): void;
  readonly isHolding: boolean;
  releaseHeld(): void;
  readonly orderedIds: string[];                      // the true order: both runs under the filter, held arrivals among them
  readonly rows: Item[];                              // the items of orderedIds
  readonly displayedIds: string[];                    // orderedIds without the held arrivals
  readonly awaitingReturn: ReadonlySet<string>;
  keyedIds(openGroups: ReadonlySet<string>): string[];
  keyTarget(key: StreamKey, shown: string | null, openGroups: ReadonlySet<string>): string | null;
}
```

  Membership, the run and every number are the gateway's: the rows are the items whose `stream` is not `null`, the title and the two headers come from `counts`, and nothing is counted from rows (C1.1, C2.6).

- [ ] **Step 1: Write the failing tests.** With `mk(n, run, minutesAgo, host)` the sample `c17-poll` given the id `"qna:" + String(n).padStart(12, "0")`, that `stream`, `since` `minutesAgo` before `T0` and that `asker.host`; `counts = { unread: 44, blocking: 12, rest: 32, badge: 9, check: 1, unreachable: { clio: 11 } }`; `down` a health whose `hosts` is `[{ host: "clio", reachable: false, since: "2026-11-07T21:02:00.000Z" }]`; and `ids = (rows) => rows.map(rowId)`:

```ts
it("twoRunsOldestFirstUnreachableLast", () => {
  const a = mk(1, "blocking", 3, "hera"), b = mk(2, "blocking", 9, "hera"), c = mk(3, "blocking", 5, "clio"), d = mk(4, "rest", 60, "hera"), e = mk(5, "rest", 120, "clio");
  model.update([a, b, c, d, e], counts, down, { ...NO_MARKS, notSent: { blocking: 0, rest: 2 } });
  const v = model.view.get();
  expect(ids(v.blocking)).toEqual([b.id, a.id, "unreachable-blocking-clio"]);
  expect(ids(v.rest)).toEqual(["not-sent-rest", d.id, "unreachable-rest-clio"]);
  expect(model.orderedIds).toEqual([b.id, a.id, c.id, d.id, e.id]);
  expect([v.title, v.blockingHeader, v.restHeader]).toEqual(["Inbox 44 \u00B7 11 on clio", "BLOCKING 12", "THE REST 32"]);   // counts', never the rows'
  expect(model.keyedIds(new Set())).toEqual([b.id, a.id, d.id]);                                   // a closed group's rows take no key
  expect(model.keyedIds(new Set(["unreachable-blocking-clio"]))).toEqual([b.id, a.id, c.id, d.id]);
  expect([model.keyTarget("next", null, new Set()), model.keyTarget("next", b.id, new Set()), model.keyTarget("previous", b.id, new Set())]).toEqual([b.id, a.id, null]);
});
it("holdingKeepsWhatJohnSees", () => {
  const a = mk(1, "blocking", 3, "hera"), b = mk(2, "rest", 9, "hera"), n1 = mk(6, "blocking", 1, "hera"), n2 = mk(7, "rest", 1, "hera");
  model.update([a, b], counts, null, NO_MARKS);
  model.setHolding(true, "touch");
  model.update([b, n1, n2], counts, null, NO_MARKS);                    // a left; two arrived
  expect(model.displayedIds).toEqual([b.id]);                           // the departure applied at once, the arrivals wait
  expect(model.orderedIds).toEqual([n1.id, b.id, n2.id]);
  expect(model.view.get().pill).toBe("1 new blocking \u2191");
  expect([...model.departedSince(1)]).toEqual([a.id]);
  model.setHolding(true, "scroll"); model.setHolding(false, "touch");
  expect(model.displayedIds).toEqual([b.id]);                           // any holder holds
  model.setHolding(false, "scroll");
  expect([model.displayedIds, model.view.get().pill]).toEqual([[n1.id, b.id, n2.id], null]);
});
it("filtersNeverHideSilently", async () => {
  model.update([mk(1, "blocking", 3, "hera"), mk(2, "blocking", 4, "andoria-08"), mk(3, "rest", 5, "hera")], counts, null, NO_MARKS);
  model.setFilter({ kinds: [], host: "andoria-08", group: null, steward: null, topic: null, riskyOnly: false });
  const v = model.view.get();
  expect(v.filterBar).toBe("Filtered: andoria-08 \u00B7 2 hidden (1 blocking) \u00B7 Clear");
  expect([v.title, v.blockingHeader]).toEqual(["Inbox 44 \u00B7 11 on clio", "BLOCKING 12"]);      // a filter changes no number
  await clock.advance(FILTER_IDLE_MS - 1); model.expireFilter(clock.now()); expect(model.view.get().filter).not.toBeNull();
  await clock.advance(1); model.expireFilter(clock.now()); expect(model.view.get().filter).toBeNull();
});
```

Translate the four tests of `StreamModelTests.swift` and the 32 of `StreamModelContractTests.swift`, less `theScreensLinesForGroupsRowsAndTheReview` (Task 3) and `theFixtureIsWhatTheFakeGatewaySyncs` (translated as: the sample `stream-basic`'s events, decoded and handed to `update` with its counts and health, give the rows the Swift test expects).

- [ ] **Step 2: Run** `npm test -- test/core/stream/model.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the two modules as `StreamModel.swift` has them, its comments the rule for `seen`, `takenByOwnWrite`, `departed` and the 100 departures kept. The model sets `view` once at the end of `update`, `setFilter`, `expireFilter`, `setHolding` and `releaseHeld`.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `StreamModelTests.swift`, `StreamModelContractTests.swift`: `done`.

- [ ] **Step 6: Commit**: subject `web: the stream's model: two runs by since, the gateway's numbers, the filter, arrivals held behind the pill`; paths `web/src/core/stream/filter.ts web/src/core/stream/model.ts web/test/core/stream/model.test.ts web/test/PORT-LEDGER.md`.

### Task 6: What the screen draws so that nothing moves under a finger

**Files:**
- Create: `src/core/stream/drawn.ts`
- Test: `test/core/stream/drawn.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Stream/DrawnStream.swift`.

**Interfaces:**
- Consumes: `StreamModel`, `StreamRow`, `rowId` (Task 5); `Run` (Task 4); `sameServedDigest` (Task 1); `Item` (F7).
- Produces:

```ts
export const KEPT_FOR_MS = 2_000;
export type DrawnContent = { type: "item"; item: Item } | { type: "unreachable"; run: Run; host: string; since: string | null; items: Item[] }
  | { type: "notSent"; run: Run; count: number } | { type: "departing"; item: Item };
export interface DrawnRow { id: string; content: DrawnContent }    // id: "<item id>#<generation>", the model's row id, or "departing-<item id>"
export class DrawnStream {
  readonly isKeeping: boolean;
  keyOf(id: string): string;
  placeOf(id: string): number | null;                               // counted down both runs
  onScreen(ids: ReadonlySet<string>): Item[];                       // top first
  rows(run: Run, modelRows: readonly StreamRow[]): DrawnRow[];
  update(stream: StreamModel, fingerDown: boolean, stored: (id: string) => Item | null): number[];   // the tickets of the rows it began keeping
  expire(ticket: number, fingerDown: boolean): void;
}
```

  An item's row takes a new generation, and so a new identity, when the item's served digest changed since it was last noted (`sameServedDigest`), or, while a finger is down, when its place did: the row is then drawn anew and a swipe on it ends.

- [ ] **Step 1: Write the failing tests.** Translate the 13 tests of `DrawnStreamContractTests.swift`, each over a real `StreamModel` (Task 5) with `mk` as there. `stored` is a function over a `Map` the test fills.

- [ ] **Step 2: Run** `npm test -- test/core/stream/drawn.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `DrawnStream`** as the Swift has it. It reads the model's departures by the generation it last read, so that two updates before one read hide none.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `DrawnStreamContractTests.swift`: `done`.

- [ ] **Step 6: Commit**: subject `web: the drawn stream: a row kept 2 s where it was, and drawn anew when its item changes`; paths `web/src/core/stream/drawn.ts web/test/core/stream/drawn.test.ts web/test/PORT-LEDGER.md`.

### Task 7: The pass, the line it ends on, and the rest of the freshness line

**Files:**
- Create: `src/core/stream/pass.ts`
- Modify: `src/core/stream/freshness.ts`
- Test: `test/core/stream/pass.test.ts`, `test/core/stream/freshness.test.ts` (additions)
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Stream/Pass.swift`; of `Stream/Freshness.swift` every segment after the first, less the build's.

**Interfaces:**
- Consumes: `Item` (F7); `Counts`, `Health` (F9); `SyncState`, `Connection` (F17); `connectionSegment` (F19); `ageShort` (Task 4); `lines`, `hm`, `hms` (F5, Task 3).
- Produces:
  - `pass.ts`: `export class Pass { readonly skipped: ReadonlySet<string>; readonly markedRead: ReadonlySet<string>; skip(id: string): void; noteMarkedRead(id: string): void; copy(): Pass }`; `advanceNext(order: readonly string[], items: ReadonlyMap<string, Item>, pass: Pass, unreachable: ReadonlySet<string>, excluded: ReadonlySet<string>): string | null`; `advancePrevious(id: string, order: readonly string[]): string | null`; `position(id: string, order: readonly string[], total: number): string | null`; `endLine(p: { order: readonly string[]; items: ReadonlyMap<string, Item>; pass: Pass; unreachable: Readonly<Record<string, number>>; stillWaiting: number; syncedAtMs: number; timeZone: string }): string`.
  - `freshness.ts`: `export type SegmentKind = "connection" | "alarms" | "answersPaused" | "scannerSilent" | "hostUnreachable" | "notificationsDown" | "notificationsLimited" | "toCheck"`; `export interface Segment { kind: SegmentKind; text: string }`; `freshnessSegments(p: { state: SyncState["name"]; connection: Connection; alarms: number; health: Health | null; counts: Counts | null; nowMs: number; timeZone: string }): Segment[]` (the first is F19's `connectionSegment`; then C10.2's order); `freshnessText(segments: readonly Segment[]): string` (joined by a middle dot between spaces). W5 adds `Update ready` and the alarms' count; this plan passes `alarms` 0.

- [ ] **Step 1: Write the failing tests.**

```ts
it("endLines", () => {
  const clear = endLine({ order: [], items: new Map(), pass: new Pass(), unreachable: {}, stillWaiting: 0, syncedAtMs: T0, timeZone: "America/Los_Angeles" });
  expect(clear).toBe("Stream clear \u00B7 synced 14:20:05");
  // order: three chats on hera whose chat.turn is "agent"; two polls on clio; three polls on hera, two of them skipped in the pass.
  // unreachable { clio: 11, zeta: 0 }; stillWaiting 1.
  expect(line).toBe("End of stream \u00B7 3 chats waiting on agents \u00B7 11 on clio \u00B7 2 skipped \u00B7 1 marked read, still waiting");
});
it("nextFollowsTheOrder", () => {
  // order [a, b, c, d]: b skipped, c excluded, d a chat whose turn is the agent's: advanceNext is a; with a skipped too it is null.
  // An id the items lack is not passed over. advancePrevious("b", order) is "a", of "a" null. position("c", order, 44) is "3 of 44".
});
```

`freshness.test.ts`, with `c = { lastHeardMs: T0, lastSyncedMs: T0, refusalLine: null, clockOff: false }` and `health` decoded by F9's `decodeHealth` from the JSON shown:

```ts
it("everySegmentInOrder", () => {
  const health = decodeHealth(parseJson('{"writes":{"enabled":false,"kill_switch":true,"breaker":{"tripped":false,"since":null,"cause":null},"paused":[]},' +
    '"scanner":{"last_pass_at":"2026-11-07T22:08:00.000Z","last_pass_ok":true,"silent_s":720,"hosts_ok":["hera"],"hosts_failed":["clio"]},' +
    '"hosts":[{"host":"clio","reachable":false,"since":"2026-11-07T20:20:05.000Z","open_items":11,"blocking_items":9}],' +
    '"notifier":{"state":"down","since":"2026-11-07T22:02:00.000Z","sent_today":0,"limit":500,"mode":"normal"}}'));
  const counts = { unread: 44, blocking: 12, rest: 32, badge: 9, check: 1, unreachable: { clio: 11 } };
  const segments = freshnessSegments({ state: "live", connection: c, alarms: 1, health, counts, nowMs: T0 + 4_000, timeZone: "America/Los_Angeles" });
  expect(freshnessText(segments)).toBe("Live \u00B7 synced 4 s ago \u00B7 1 alarm \u00B7 Answers paused on hera \u00B7 Scanner silent 12 min: the stream may be incomplete \u00B7 clio unreachable 2h \u00B7 Notifications down since 14:02 \u00B7 1 to check");
  expect(segments.map((s) => s.kind)).toEqual(["connection", "alarms", "answersPaused", "scannerSilent", "hostUnreachable", "notificationsDown", "toCheck"]);
});
it("whatHeraHasNotSentAddsNothing", () => {
  expect(freshnessSegments({ state: "syncing", connection: { ...c, lastSyncedMs: null }, alarms: 0, health: null, counts: null, nowMs: T0, timeZone: "UTC" }))
    .toEqual([{ kind: "connection", text: "Offline" }]);
});
```

Translate the three tests of `PassTests.swift` and the 23 of `PassContractTests.swift`, less `theSegmentsAndThePositionAreLinesMembers` (Task 3), `aPassCrossesConcurrencyDomainsAsAValue` (no counterpart) and `aPassThroughTheFixtureStreamEndsOnTheLineThatAccountsForIt`, which is Task 12's, with the pager. From `FreshnessAndBuildTests.swift`: `everySegmentInOrder` (without the build's segment), `offlineAndRefusal`; from `FreshnessAndBuildContractTests.swift`: `aRefusalReplacesTheFirstSegmentAndOnlyIt` (its second half), `answersPausedFollowsWritesEnabledAlone`, `scannerSilentFromFiveMinutesInWholeMinutes`, `aScannerBeforeItsFirstPassGivesNoSilenceSegment`, `eachUnreachableHostNamesItsAgeInTheGatewaysOrder`, `anUnreachableHostsAgeReadsAsTheRowsDoes`, `notificationsDownOnlyWhileDownAndAtTheTimeInTheZone`, `notificationsLimitedOnlyWhileOkAndInALimitedMode`, `toCheckIsTheGatewaysCount`, `whatHeraHasNotSentAddsNothing`, `everySegmentAfterARefusalInTheOrderOfTheDesign`, `theStandingAlarmsAreTheSecondSegment`, `theLineJoinsWithAMiddleDotBetweenSpaces`, `theFixtureReadsAsTheDesignShowsIt` (over `stream-basic`'s health and counts).

- [ ] **Step 2: Run** `npm test -- test/core/stream/pass.test.ts test/core/stream/freshness.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `pass.ts` and the two functions of `freshness.ts`, as the Swift files have them. `connectionSegment` stays as F19 made it and is the first segment's text.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `PassTests.swift`: `done`. `PassContractTests.swift`: `part`, one test Task 12's. `FreshnessAndBuildTests.swift`, `FreshnessAndBuildContractTests.swift`: `part`: the segments taken; `reconciliation` and `theHealthViews...` owed by W5; the build's and the profile's tests without a counterpart, each by name (no profile and no expiry: 9.3).

- [ ] **Step 6: Commit**: subject `web: the pass, the line it ends on, and the freshness line's segments in C10.2's order`; paths `web/src/core/stream/pass.ts web/src/core/stream/freshness.ts web/test/core/stream/pass.test.ts web/test/core/stream/freshness.test.ts web/test/PORT-LEDGER.md`.

### Task 8: The device's own stores: opened marks, sheet drafts, the time log and the full-swipe rule (7.3)

**Files:**
- Create: `src/core/store/marks.ts`, `src/core/store/drafts.ts`, `src/core/store/timing.ts`, `src/core/stream/fullSwipe.ts`
- Test: `test/core/store/marks.test.ts`, `test/core/store/timing.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** of `Store/InboxStore.swift`: `markOpened`, `openedIds`, `draft`, `setDraft`; `Measure/TimingLog.swift`; `Measure/FullSwipeRule.swift`.

**Interfaces:**
- Consumes: `openDb`, `requested`, `committed` (F12); `Settings` (F13); `Item` (F7); `AnswerPath` (Task 2); `hm`-style zone handling of F5 for the local day.
- Produces:
  - `marks.ts`: `export const MARKS_MAX_AGE_MS = 30 * 86_400_000`; `export class MarksStore { constructor(db: IDBDatabase, now: () => number); opened(): Promise<Set<string>>; markOpened(itemId: string): Promise<void>; prune(nowMs: number): Promise<void> }`. A mark is the record `{ at: <ms> }` under the key `opened:<item id>` of the store `marks`; `markOpened` of an id already marked changes nothing; `prune` deletes the marks older than 30 days.
  - `drafts.ts`: `export class DraftStore { constructor(db: IDBDatabase); get(id: string): Promise<string | null>; set(id: string, text: string | null, of: { positron: boolean }): Promise<void>; remove(id: string): Promise<void> }`, the text under the key `draft:<item or chat id>` of the store `drafts`. `null` and the empty text delete the record. `set` with `positron` true writes nothing, deletes any record under the id, and resolves: a Positron item's draft is never stored (7.3), and a draft whose item turned Positron leaves the store.
  - `timing.ts`: `export type TimingOutcome = "answered" | "read" | "skipped" | "left"`; `export interface TimingRecord` with the twelve fields of `TimingRecord`'s `CodingKeys` in `TimingLog.swift`, each under the key that the Swift export writes for it (read the Swift encoder; the export test below pins them); `export class TimingLog { constructor(db: IDBDatabase, now: () => number); opened(item: Item): void; leftScreen(itemId: string): void; scrolled(itemId: string, percent: number): void; paused(): void; resumed(): void; closed(itemId: string, outcome: TimingOutcome, key: string | null, path: AnswerPath | null, refused?: boolean): Promise<void>; swipeAnswered(item: Item, key: string, full: boolean): Promise<void>; corrected(itemId: string): Promise<boolean>; records(sinceMs: number): Promise<TimingRecord[]>; todayAnswerDurationsMs(nowMs: number, timeZone: string): Promise<number[]>; exportJson(): Promise<string>; prune(nowMs: number): Promise<void> }`. The clocks of the items on screen live in memory; a record is written to the store `timing` when its item closes, under a key that sorts by its opening time and then by the order written. A record names its item by id, kind, source and risk level and holds no text (C1.6). `closed` with `refused` true logs `left` and no answer time, whatever outcome was given.
  - `fullSwipe.ts`: `fullSwipeEnabled(settings: Settings, records: readonly TimingRecord[]): boolean`: `on` true, `off` false, and `automatic` true until, among 50 or more answers by a full swipe, more than 2% were corrected (S5.6), and false while a recorded trip stands (`full_swipe_tripped_at`).

- [ ] **Step 1: Write the failing tests.** `marks.test.ts`: translate `InboxStoreContractTests.marksArePerIdAndIndependent` (the opened marks' half; a chat's last message seen is W3's) and `aPositronSnapshotTakesItsItemsStoredDraft` (as: `set(id, "kept", { positron: false })` then `set(id, "kept", { positron: true })` leaves no record under the id); and, as given:

```ts
it("anOpenedMarkIsAnIdAndATime", async () => {
  await marks.markOpened("qna:2b3b5c56de32"); await marks.markOpened("qna:2b3b5c56de32");
  expect([...(await marks.opened())]).toEqual(["qna:2b3b5c56de32"]);
  expect(await requested(db.transaction("marks").objectStore("marks").get("opened:qna:2b3b5c56de32"))).toEqual({ at: T0 });
  await marks.prune(T0 + MARKS_MAX_AGE_MS); expect((await marks.opened()).size).toBe(1);
  await marks.prune(T0 + MARKS_MAX_AGE_MS + 1); expect((await marks.opened()).size).toBe(0);
});
it("aDraftIsTextUnderItsIdAndNeverAPositronItems", async () => {
  await drafts.set("qna:2b3b5c56de32", "Rename the columns", { positron: false });
  expect(await drafts.get("qna:2b3b5c56de32")).toBe("Rename the columns");
  await drafts.set("qna:7d0e4b1c9a2f", "Retry on gpu-3", { positron: true });
  expect(await drafts.get("qna:7d0e4b1c9a2f")).toBeNull();
  await drafts.set("qna:2b3b5c56de32", "", { positron: false });
  expect(await requested(db.transaction("drafts").objectStore("drafts").count())).toBe(0);
});
```

`timing.test.ts`: translate the two tests of `MeasureTests.swift` and, from `MeasureContractTests.swift`, the 42 tests from `aPauseStopsTheClockOfEveryItemOnScreen` to `manyTasksMayUseTheLogAtOnce`, then `aRecordedTripKeepsAutomaticOff`, `automaticJudgesFromFiftyAnswersAndMoreThanTwoPercent`, `onlyAnswersByAFullSwipeCountForOrAgainstIt`, `onAndOffDoNotReadTheLog` and `theRuleReadsTheLogsOwnRecords`. Where a Swift test hands `closed` a `FlowResult`, a refusal is `refused` true and any other result `refused` false. `InboxStoreContractTests.holdsTimingAndAlarmsGoAfterThirtyDays` is translated for the timing records alone, as `prune`.

- [ ] **Step 2: Run** `npm test -- test/core/store/marks.test.ts test/core/store/timing.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the four modules. Every write is one `readwrite` transaction that resolves on its `complete`.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `MeasureTests.swift`: `done`. `MeasureContractTests.swift`: `part`: `theRulesAnswerGovernsARowsLeadingFullSwipe` is Task 9's; `theSettingsAreTheHoldAndTheFullSwipeAndNothingElse` is noted as changed by the design (the settings gain `double_hold`, E17, which F13 tests). `InboxStoreContractTests.swift`: the three taken here are entered; `marksGoWithTheirItem` and `aResyncKeepsWhatIsTheDevicesOwn` are noted as changed (the web cache keeps no item out of the stream, so a mark goes by its age, and a resync touches the `cache` store alone).

- [ ] **Step 6: Commit**: subject `web: the opened marks, the sheet drafts, the time-per-item log and the full swipe's 2% rule`; paths `web/src/core/store/marks.ts web/src/core/store/drafts.ts web/src/core/store/timing.ts web/src/core/stream/fullSwipe.ts web/test/core/store/marks.test.ts web/test/core/store/timing.test.ts web/test/PORT-LEDGER.md`.

### Task 9: What a row offers without being opened, and the swipe's own rule (S5.6, section 8)

**Files:**
- Create: `src/core/stream/rowActions.ts`, `src/core/stream/swipe.ts`
- Test: `test/core/stream/rowActions.test.ts`, `test/core/stream/swipe.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Stream/RowActions.swift`. The swipe's geometry is new: natively it was SwiftUI's.

**Interfaces:**
- Consumes: `Item` (F7); `LocalState` (Task 4); `deviceCanAct`, `paneSession`, `isRefusing`, `chatAction` (Task 4); `lines` (Task 3).
- Produces:
  - `rowActions.ts`:

```ts
export type RowAction = { type: "answer"; key: string; title: string; label: string; recommended: boolean } | { type: "more" } | { type: "open" }
  | { type: "read" } | { type: "doneForNow" } | { type: "chat" } | { type: "openPane" } | { type: "notAQuestion" } | { type: "copyId" };
export function rowActionName(action: RowAction): string;                  // its accessible name, a member of lines.ts
export interface RowActions { leading: RowAction[]; leadingFullSwipe: boolean; trailing: RowAction[]; trailingFullSwipe: boolean; menu: RowAction[] }
export function rowActions(item: Item, local: LocalState, fullSwipeEnabled: boolean, hostUnreachable: boolean): RowActions;
export type RowKey = { type: "choose"; index: number } | { type: "yes" } | { type: "no" };
export function rowKeyAnswer(item: Item, local: LocalState, hostUnreachable: boolean, key: RowKey): string | null;
```

  `rowKeyAnswer` is the option key that a digit, Y or N answers on the selected row of the stream (section 8): only where `rowActions` would offer the row an answer (the device can act, the risk is `routine`, no answer is on its way or queued, the host is reachable, the question is open with an enabled option), the digit by the number the option carries, and by place among the item's options in the producer's order only where no option's key is a number (a steward's letters, a declared poll's; the core fix wave's ruling R1, which replaced this plan's reading by place: `optionAtDigit` of `item/canAct.ts`, the screen's rule too), Y and N by meaning as `isRefusing` reads a yes/no; `null` for a disabled option and in every other case, where the key opens the item instead.
  - `swipe.ts`:

```ts
export const SWIPE_SLOP_PX = 10;            // movement before a direction is taken
export const SWIPE_BUTTON_PX = 72;          // one revealed button's width; a release past it leaves the buttons showing
export const SWIPE_FULL_FRACTION = 0.6;     // of the row's width: past it a full swipe commits on release
export const SWIPE_EDGE_PX = 24;            // a swipe to the right that starts nearer the screen's left edge is the browser's Back
export type SwipePhase = { name: "idle" } | { name: "vertical" } | { name: "leading"; offset: number; full: boolean } | { name: "trailing"; offset: number; full: boolean };
export function swipePhase(p: { startX: number; startY: number; x: number; y: number; rowWidth: number; leadingFull: boolean;
  trailingFull: boolean; previous: SwipePhase }): SwipePhase;
export type SwipeEnd = { type: "close" } | { type: "reveal"; edge: "leading" | "trailing" } | { type: "commit"; edge: "leading" | "trailing" };
export function swipeEnd(phase: SwipePhase): SwipeEnd;
export function commitLabel(actions: RowActions, phase: SwipePhase): string | null;
```

  The rule. While neither `|dx|` nor `|dy|` has reached 10, the phase stays `idle`. The direction is taken once, at the first sample past the slop: `vertical` when `|dy| >= |dx|`, and when `dx > 0` with `startX < 24`; else `leading` for `dx > 0` and `trailing` for `dx < 0`. `vertical` stays `vertical` to the end of the touch: the browser pans. In `leading` the offset is `max(0, dx)`, in `trailing` `max(0, -dx)`; neither turns into the other. `full` is true only while that edge's full swipe is offered and the offset is at least 0.6 of the row's width (computed in whole numbers, `offset * 10 >= rowWidth * 6`). At the release: `commit` when `full`; `reveal` when the offset is at least 72; else `close`. `commitLabel` is, while `full`, the name the first action of that edge shows (an answer's `title`, `1 \u00B7 File (2) only \u2605`; else `rowActionName`), so that John sees what he commits to before he lifts his finger; `null` otherwise.

- [ ] **Step 1: Write the failing tests.** In `rowActions.test.ts`:

```ts
it("swipes", () => {
  const a = rowActions(item("c17-poll"), NO_MARKS, true, false);
  expect(a.leading).toEqual([
    { type: "answer", key: "1", title: "1 \u00B7 File (2) only \u2605", label: "File (2) only", recommended: true },
    { type: "answer", key: "2", title: "2", label: "Both files \u2014 one migration", recommended: false },
    { type: "answer", key: "3", title: "3", label: "Neither: leave caf\u00E9 as is", recommended: false }]);
  expect([a.leadingFullSwipe, a.trailing, a.trailingFullSwipe]).toEqual([true, [{ type: "read" }], false]);
  expect(a.menu.map((m) => m.type)).toEqual(["answer", "answer", "answer", "read", "openPane", "notAQuestion", "copyId"]);
  const off = rowActions(item("c17-poll"), NO_MARKS, false, false);
  expect([off.leadingFullSwipe, off.leading[0]]).toEqual([false, { type: "answer", key: "1", title: "1", label: "File (2) only", recommended: true }]);
  const notice = rowActions(item("notice-stall"), NO_MARKS, true, false);
  expect([notice.leading, notice.trailing, notice.trailingFullSwipe]).toEqual([[{ type: "open" }], [{ type: "read" }], true]);
});
it("aRiskyRowOffersOnlyOpenToEverySwipeAndKey", () => {
  for (const name of ["d3-permission", "permission-r8", "prose-yesno", "declared-poll", "c17-positron"]) {
    const a = rowActions(item(name), NO_MARKS, true, false);
    expect([a.leading, a.leadingFullSwipe, a.trailingFullSwipe], name).toEqual([[{ type: "open" }], false, false]);
    for (const key of [{ type: "choose", index: 0 }, { type: "yes" }, { type: "no" }] as const) expect(rowKeyAnswer(item(name), NO_MARKS, false, key), name).toBeNull();
  }
  // And a routine item is refused the same way while its answer is on its way, queued, or its host is unreachable:
  const poll = item("c17-poll"), id = poll.id;
  for (const [local, down] of [[{ ...NO_MARKS, sending: new Set([id]) }, false], [{ ...NO_MARKS, queued: new Set([id]) }, false], [NO_MARKS, true]] as const) {
    expect(rowActions(poll, local, true, down).leading).toEqual([{ type: "open" }]);
    expect(rowKeyAnswer(poll, local, down, { type: "choose", index: 0 })).toBeNull();
  }
  expect(rowKeyAnswer(poll, NO_MARKS, false, { type: "choose", index: 1 })).toBe("2");
  expect(rowKeyAnswer(poll, NO_MARKS, false, { type: "choose", index: 3 })).toBeNull();
  expect(rowKeyAnswer(poll, NO_MARKS, false, { type: "yes" })).toBeNull();           // a poll has no yes
});
```

Translate `RowTests.swipes`; from `RowContractTests.swift` the 20 tests from `everyActionHasItsVoiceOverName` to `theMenuIsBothSwipesThenOpenPaneNotAQuestionAndCopyId`; `EscapeActionContractTests.aRowOffersChatOnlyWhereItTypesNothing`; `MeasureContractTests.theRulesAnswerGovernsARowsLeadingFullSwipe`.

In `swipe.test.ts`, with `at = (x, y, previous, extra?) => swipePhase({ startX: 100, startY: 300, x, y, rowWidth: 390, leadingFull: true, trailingFull: false, previous, ...extra })`:

```ts
it("the direction is taken once, past the slop", () => {
  expect(at(109, 300, { name: "idle" })).toEqual({ name: "idle" });
  expect(at(110, 300, { name: "idle" })).toEqual({ name: "leading", offset: 10, full: false });
  expect(at(104, 312, { name: "idle" })).toEqual({ name: "vertical" });
  expect(at(300, 300, { name: "vertical" })).toEqual({ name: "vertical" });                       // a scroll never becomes a swipe
  expect(at(88, 301, { name: "idle" })).toEqual({ name: "trailing", offset: 12, full: false });
  expect(at(60, 300, { name: "leading", offset: 30, full: false })).toEqual({ name: "leading", offset: 0, full: false });
});
it("a swipe to the right from the screen's left edge is the browser's", () => {
  expect(swipePhase({ startX: 23, startY: 300, x: 80, y: 300, rowWidth: 390, leadingFull: true, trailingFull: true, previous: { name: "idle" } })).toEqual({ name: "vertical" });
  expect(swipePhase({ startX: 24, startY: 300, x: 80, y: 300, rowWidth: 390, leadingFull: true, trailingFull: true, previous: { name: "idle" } }).name).toBe("leading");
});
it("the full swipe is past six tenths of the row, only where it is offered, and is undone by dragging back", () => {
  const lead = { name: "leading", offset: 0, full: false } as const;
  expect(at(333, 300, lead)).toEqual({ name: "leading", offset: 233, full: false });               // 0.6 of 390 is 234
  expect(at(334, 300, lead)).toEqual({ name: "leading", offset: 234, full: true });
  expect(at(200, 300, { name: "leading", offset: 234, full: true })).toEqual({ name: "leading", offset: 100, full: false });
  expect(at(334, 300, lead, { leadingFull: false })).toEqual({ name: "leading", offset: 234, full: false });
  expect(at(-200, 300, { name: "trailing", offset: 0, full: false })).toEqual({ name: "trailing", offset: 300, full: false });   // trailingFull is false here
});
it("the release closes, reveals or commits", () => {
  expect(swipeEnd({ name: "leading", offset: 71, full: false })).toEqual({ type: "close" });
  expect(swipeEnd({ name: "leading", offset: 72, full: false })).toEqual({ type: "reveal", edge: "leading" });
  expect(swipeEnd({ name: "trailing", offset: 240, full: true })).toEqual({ type: "commit", edge: "trailing" });
  expect([swipeEnd({ name: "idle" }), swipeEnd({ name: "vertical" })]).toEqual([{ type: "close" }, { type: "close" }]);
});
it("the label shows before the release", () => {
  const a = rowActions(item("c17-poll"), NO_MARKS, true, false);
  expect(commitLabel(a, { name: "leading", offset: 240, full: true })).toBe("1 \u00B7 File (2) only \u2605");
  expect(commitLabel(a, { name: "leading", offset: 100, full: false })).toBeNull();
  expect(commitLabel(rowActions(item("notice-stall"), NO_MARKS, true, false), { name: "trailing", offset: 240, full: true })).toBe("Mark read");
});
```

- [ ] **Step 2: Run** `npm test -- test/core/stream/rowActions.test.ts test/core/stream/swipe.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the two modules. `rowActions` is `RowActions.make` rule for rule: the check for unknown values first, then the risk, so that a level this build does not know is never read as routine.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `RowTests.swift`, `RowContractTests.swift`: `done`. `EscapeActionContractTests.swift` and `MeasureContractTests.swift`: the one test of each entered.

- [ ] **Step 6: Commit**: subject `web: what a row offers by swipe, menu and key, routine items only, and the swipe's thresholds`; paths `web/src/core/stream/rowActions.ts web/src/core/stream/swipe.ts web/test/core/stream/rowActions.test.ts web/test/core/stream/swipe.test.ts web/test/PORT-LEDGER.md`.

### Task 10: The shown version, the hold's value and the strip (7.6, S6.6, S6.8)

**Files:**
- Create: `src/core/item/copies.ts`, `src/core/item/hold.ts`, `src/core/item/strip.ts`, `src/core/positron/merge.ts`
- Test: `test/core/item/copies.test.ts`, `test/core/item/strip.test.ts`, `test/types/shown.typetest.ts`, `test/policy/types.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Item/ItemCopies.swift`, `Item/HoldPolicy.swift`, `Item/Strip.swift`, and `PositronMerge` of `Positron/PositronTextCache.swift`.

**Interfaces:**
- Consumes: `Item`, `withheldForm` (F7); `sameServedDigest` (Task 1); `lines` (Task 3); `run`, `nodePath`, `webRoot`, `readText` (F1).
- Produces:
  - `merge.ts`: `mergeDisplay(stored: Item, cached: Item | null): Item`: the cached copy when its `rev` is at least the snapshot's, else the snapshot.
  - `copies.ts`:

```ts
class ShownBox<T> { private readonly shownBrand!: true; readonly item: T; }       // not exported as a value: nothing outside this file constructs one
export type Shown<T> = ShownBox<T>;
export class ItemCopies {
  shown(id: string, stored: Item | null): Item | null;         // mergeDisplay(stored, copy); the copy alone when the store holds none
  needsWhole(id: string, stored: Item | null): boolean;        // no copy; a copy that came while hera was not heard; one still withheld; one older than stored
  took(copy: Item | null, id: string, live: boolean): void;
  markStale(id: string): void;                                 // the copy is to be loaded again (after 409 item_changed)
  keepOnly(ids: readonly string[]): void;
  versionOf(id: string): Shown<Item> | null;
  show(item: Item): Shown<Item>;                               // the first version shown, and each later one whose served digest is the same;
                                                               // while the digest differs, the version John read is what it gives back
  takeNewVersion(item: Item): Shown<Item>;
  leftFront(): void;                                           // every copy goes; each Positron version kept becomes its withheld form
}
```

  A `Shown<Item>`'s `item` is a deep-frozen structural copy of what was shown (`structuredClone`, then frozen at every level), so that nothing changes it between the drawing and the tap, and its strings are the ones the decoder gave (7.6 item 3). `ShownBox` has a private member, so that no object literal and no spread is one; the one cast `as Shown<` is here (Task 1's scan).
  - `hold.ts`: `holdMs(seconds: number, doubled: boolean): number`: the seconds clamped to 0 to 5, times 1,000, doubled when `doubled`, at most 10,000.
  - `strip.ts`: `export type StripTone = "neutral" | "success" | "warning"`; `export interface Strip { text: string; undoable: boolean; tone: StripTone; target: string; untilMs: number | null; holdId: string | null }`; `stripLine(strip: Strip): string` (the text, without its trailing ` \u00B7 Undo` while the strip offers Undo); `withoutUndo(text: string): string` (drops exactly that trailing segment and trims nothing else: C11.2); `offersUndoOfHold(strip: Strip | null, holdId: string | null): boolean`; `export const OUTCOME_MS = 2_000`.

- [ ] **Step 1: Write the failing tests.** `test/types/shown.typetest.ts`, whole (it is compiled by `tsc --noEmit`, never run):

```ts
import type { Item } from "../../src/core/wire/item";
import type { Shown } from "../../src/core/item/copies";
declare const stored: Item;
declare const shown: Shown<Item>;
declare function takesShown(version: Shown<Item>): void;
takesShown(shown);
// @ts-expect-error a stored item is no shown version (7.6 item 4)
takesShown(stored);
// @ts-expect-error nor is an object that only looks like one
takesShown({ item: stored });
// @ts-expect-error nor is a copy of one
takesShown({ ...shown });
```

`test/policy/types.test.ts`:

```ts
it("aStoredItemIsNoArgumentOfAnAnswer", () => {
  expect(readText("test/types/shown.typetest.ts").split("@ts-expect-error").length - 1).toBe(3);
  const done = run(nodePath, ["node_modules/typescript/bin/tsc", "--noEmit"], { cwd: webRoot });
  expect(done.stdout + done.stderr).toBe("");                     // an expectation that no longer errs fails the compile
  expect(done.status).toBe(0);
}, 180000);
```

`copies.test.ts`:

```ts
it("theScreenKeepsTheVersionJohnReadUntilHeTakesTheNewOne", () => {
  const copies = new ItemCopies(), a = item("c17-poll");
  const first = copies.show(a);
  expect(first.item).toEqual(a);
  expect(Object.isFrozen(first.item) && Object.isFrozen(first.item.options) && Object.isFrozen(first.item.asker)).toBe(true);
  const sameText = { ...a, rev: 2, marks: { ...a.marks, still_open: true } };
  expect(copies.show(sameText).item.rev).toBe(2);                 // the digest is the same: the newer snapshot is the version
  const changed = { ...a, rev: 3, ask: "Write both migrations?", display_digest: "1".repeat(64) };
  expect(copies.show(changed).item.rev).toBe(2);                  // the digest differs: John's version stays
  expect(copies.versionOf(a.id)!.item.ask).toBe(a.ask);
  expect(copies.takeNewVersion(changed).item.ask).toBe("Write both migrations?");
});
it("aShownVersionIsACopyNothingCanChange", () => {
  const copies = new ItemCopies(), a = item("c17-poll"), shown = copies.show(a);
  a.ask = "changed after it was shown";                           // the store's object moves on
  expect(shown.item.ask).toBe("Write the migration for file (2) only, or both?");
  expect(() => { (shown.item as { ask: string | null }).ask = "x"; }).toThrow(TypeError);
});
```

Translate, from `ItemPagerContractTests.swift`: `anItemIsLoadedWholeUntilACopyComesWhileHeraIsHeard`, `aPositronCopyStillWithheldIsLoadedAgainUntilItsTextComes`, `aRevisionRiseLoadsTheItemAgainAndShowsTheNewerSnapshotMeanwhile`, `onlyTheCopiesOfTheItemsDrawnAreKept`, `theVersionsOfTheItemsNoLongerDrawnGoWithTheirCopies`, `leavingTheFrontDropsEveryCopyAndThePositronTextOfEachVersionShown`; from `PositronTests.swift` `aNewerSnapshotWinsOverAnOldCopy`; and `aStaleCopyIsLoadedAgain` (`markStale(id)` makes `needsWhole(id, stored)` true until `took(copy, id, true)`). `strip.test.ts`: translate `AnswerFlowTests.holdPolicy` (the second argument is `double_hold`), `AnswerFlowContractTests.theStripsLineLeavesOffTheUndoItsButtonStandsFor` and `theStripDropsOnlyTheTrailingUndoSegmentOfHerasOwnReceiptText`; and, as given:

```ts
it("holdPolicy", () => {
  expect([holdMs(3, false), holdMs(3, true), holdMs(0, true), holdMs(5, true), holdMs(9, false), holdMs(-1, false)]).toEqual([3000, 6000, 0, 10000, 5000, 0]);
});
it("the strip draws its line without the Undo its button stands for", () => {
  const held: Strip = { text: "Answered 1 \u00B7 ares-pipeline \u00B7 Undo", undoable: true, tone: "neutral", target: "qna:2b3b5c56de32", untilMs: T0 + 3000, holdId: "h1" };
  expect(stripLine(held)).toBe("Answered 1 \u00B7 ares-pipeline");
  expect(stripLine({ ...held, undoable: false })).toBe("Answered 1 \u00B7 ares-pipeline \u00B7 Undo");
  expect(withoutUndo("\u2713 Recorded")).toBe("\u2713 Recorded");
  expect(withoutUndo("Undo \u00B7 Undo")).toBe("Undo");
  expect([offersUndoOfHold(held, "h1"), offersUndoOfHold(held, "h2"), offersUndoOfHold({ ...held, undoable: false }, "h1"), offersUndoOfHold(held, null)]).toEqual([true, false, false, false]);
});
```

- [ ] **Step 2: Run** `npm test -- test/core/item/copies.test.ts test/core/item/strip.test.ts test/policy/types.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the four modules.

- [ ] **Step 4: Run.** PASS; `npm test`; `npm run build` ends `stamped <64 hex>`.

- [ ] **Step 5: Prove the type test by a planted violation**: delete the comment line above `takesShown(stored);` in `shown.typetest.ts`; `npm test -- test/policy/types.test.ts` FAILS, naming TS2345; restore the line; it PASSES. `git diff --stat test/types` shows nothing more than the new file.

- [ ] **Step 6: Ledger**: `ItemPagerContractTests.swift`: begun as `part`, six taken, the pager's tests Task 12's. `PositronTests.swift`: `part`, one taken, two Task 19's.

- [ ] **Step 7: Commit**: subject `web: the shown version as a type only the copies make, the hold's value, and the strip`; paths `web/src/core/item/copies.ts web/src/core/item/hold.ts web/src/core/item/strip.ts web/src/core/positron/merge.ts web/test/core/item/copies.test.ts web/test/core/item/strip.test.ts web/test/types web/test/policy/types.test.ts web/test/PORT-LEDGER.md`.

### Task 11: The item screen in every state: the header, the default line, the answer bar (S6.1 to S6.4, S6.8, S6.11)

**Files:**
- Create: `src/core/item/headerLine.ts`, `src/core/item/defaultLine.ts`, `src/core/item/answerBar.ts`, `src/core/item/itemScreen.ts`
- Test: `test/core/item/itemText.test.ts`, `test/core/item/itemScreen.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Item/HeaderLine.swift`, `Item/DefaultLine.swift`, `Item/AnswerBar.swift`, `Item/ItemScreen.swift` less `CollapsedPanel`, which is a chat's (W3).

**Interfaces:**
- Consumes: `Item`, `ItemOption`, `Escape`, `Command`, `hasUnknownValues` (F7); `LocalState`, `presentRow`, `ageShort`, `ageLong` (Task 4); `deviceCanAct`, `isRefusing`, `replyAction`, `chatAction` (Task 4); `sameServedDigest` (Task 1); `shortId` (F4); `lines`, `hm` (F5, Task 3).
- Produces:
  - `headerLine.ts`: `export interface HeaderLine { first: string; status: string; contextMark: string | null }`; `headerLines(item: Item, nowMs: number, timeZone: string): HeaderLine`.
  - `defaultLine.ts`: `defaultLine(item: Item, nowMs: number, timeZone: string): string | null`.
  - `answerBar.ts`:

```ts
export interface OptionButton { key: string; label: string; detail: string | null; recommended: boolean; enabled: boolean; disabledReason: string | null }
export interface EscapeButton { title: string; enabled: boolean; reason: string | null }
export type PanelStyle = "sideBySide" | "stacked" | "fullWidth";
export type TypeSize = "standard" | "large";                     // "large" from 200% text (section 8), the native AX3 rule's place
export function typeSizeFor(rootFontPx: number): TypeSize;       // 32 or more is "large"
export type AnswerBar =
  | { type: "options"; buttons: OptionButton[]; moreSheet: OptionButton[] | null; reply: EscapeButton | null; chat: EscapeButton | null;
      more: EscapeButton | null; style: PanelStyle; armed: boolean }
  | { type: "stewardNotReady"; reason: string; buttons: OptionButton[]; more: EscapeButton | null; style: PanelStyle }
  | { type: "needsPane"; reason: string } | { type: "notice"; chat: EscapeButton | null } | { type: "settled"; line: string }
  | { type: "resolved"; line: string } | { type: "changed" } | { type: "loading" };
export function answerBar(item: Item, shownVersion: Item | null, size: TypeSize, local: LocalState): AnswerBar;
export function offlineLine(bar: AnswerBar, item: Item, offline: boolean): string | null;
export function optionButtons(bar: AnswerBar, armedKey: string | null): OptionButton[];
export function offersContext(bar: AnswerBar, compactHeight: boolean): boolean;
export function standsUnderTheScroll(bar: AnswerBar): boolean;
```

  `answerBar` applies `AnswerBar.make`'s rules 0 to 8 in their order, as the Swift comment numbers them. Rule 2's test is `shownVersion !== null && !sameServedDigest(shownVersion, item)`.
  - `itemScreen.ts`: `export interface ItemScreen { header: HeaderLine; question: string | null; command: Command | null; defaultLine: string | null; bar: AnswerBar; optionsBlock: OptionButton[]; context: string | null; contextFormat: string | null; step: string | null }`; `itemScreen(p: { item: Item; shownVersion: Item | null; nowMs: number; timeZone: string; size: TypeSize; local: LocalState }): ItemScreen`; `export interface ShownScreen { item: Item; content: ItemScreen; bar: AnswerBar; offlineLine: string | null }`; `shownScreen(p: { item: Item; version: Item | null; nowMs: number; timeZone: string; size: TypeSize; local: LocalState; offline: boolean }): ShownScreen` (while the version's served digest is the item's, the item's own screen; once it differs, the version's text under the bar of the item as it now stands).

- [ ] **Step 1: Write the failing tests.** `itemText.test.ts`:

```ts
it("headers", () => {
  expect(headerLines(item("c17-poll"), T0, "UTC")).toEqual({ first: "POLL \u00B7 ares-pipeline \u00B7 hera \u00B7 11m \u00B7 q-2b3b5c",
    status: "Waiting at a menu for 11 min \u00B7 Claude \u00B7 my-sessions", contextMark: null });
  const risky = headerLines(item("d3-permission"), T0, "UTC");
  expect(risky.first).toBe("YES/NO ! \u00B7 ingest-worker-2 \u00B7 andoria-08 \u00B7 6m \u00B7 q-9f3c0d");
  expect(risky.status).toBe("Waiting at a permission dialog for 6 min \u00B7 Claude \u00B7 my-sessions");
  expect(headerLines(item("c17-poll", { risk: { level: "routine", rule: null, context_word: "push" } }), T0, "UTC").contextMark).toBe("Context mentions push");
});
it("defaultLines", () => {
  expect(defaultLine(item("c17-poll"), T0, "UTC")).toBe("No deadline. The session waits.");
  expect(defaultLine(item("steward-ready"), T0, "UTC")).toBe("Default by 17:00Z: hold \u00B7 in 18 h 39 min");      // the deadline is 2026-11-08T17:00:00.000Z
  expect(defaultLine(item("steward-ready"), parseWireTime("2026-11-08T17:00:00.000Z")!, "UTC")).toBe("Default by 17:00Z: hold \u00B7 due now");
  expect(defaultLine(item("c17-positron"), T0, "UTC")).toBeNull();
});
```

`itemScreen.test.ts`, with `options = (bar) => { if (bar.type !== "options") throw new Error(bar.type); return bar; }`:

```ts
it("pollBar", () => {
  const bar = options(answerBar(item("c17-poll-r6"), null, "standard", NO_MARKS));
  expect(bar.buttons.map((b) => [b.key, b.label, b.recommended, b.enabled])).toEqual([["1", "File (2) only", true, true], ["2", "Both files \u2014 one migration", false, true], ["3", "Neither: leave caf\u00E9 as is", false, true]]);
  expect([bar.style, bar.armed, bar.moreSheet, bar.more]).toEqual(["stacked", false, null, null]);
  expect([bar.reply, bar.chat]).toEqual([{ title: "Reply", enabled: true, reason: null }, { title: "Chat", enabled: true, reason: null }]);
  expect(options(answerBar(item("c17-poll"), null, "standard", NO_MARKS)).reply).toMatchObject({ enabled: false });   // the gateway disabled it; its reason is shown as sent
});
it("riskyYesNoPutsNoFirstAndArms", () => {
  const bar = options(answerBar(item("permission-r8"), null, "standard", NO_MARKS));
  expect(bar.buttons.map((b) => b.key)).toEqual(["3", "1"]);                         // No first, its key unchanged
  expect([bar.style, bar.armed, bar.reply, bar.chat]).toEqual(["sideBySide", true, null, { title: "Chat (No, then chat)", enabled: true, reason: null }]);
});
it("stewards", () => {
  const ready = options(answerBar(item("steward-ready"), null, "standard", NO_MARKS));
  expect([ready.buttons.map((b) => b.key), ready.reply?.title, ready.more]).toEqual([["A", "B"], "Reply (letter, condition)", { title: "More", enabled: true, reason: null }]);
  const not = answerBar(item("c17-steward"), null, "standard", NO_MARKS);
  expect(not.type).toBe("stewardNotReady");
});
it("eachRuleOfTheBarComesBeforeEveryRuleAfterIt", () => {
  const poll = item("c17-poll"), id = poll.id, changed = { ...poll, display_digest: "1".repeat(64) };
  expect(answerBar(item("withdrawn-pane"), null, "standard", NO_MARKS)).toEqual({ type: "resolved", line: "Answered in the pane" });
  expect(answerBar(changed, poll, "standard", NO_MARKS)).toEqual({ type: "changed" });
  expect(answerBar(changed, poll, "standard", { ...NO_MARKS, sending: new Set([id]), sendingLines: new Map([[id, "Sending 1"]]) })).toEqual({ type: "settled", line: "Sending 1" });
  expect(answerBar(item("c17-positron"), null, "standard", NO_MARKS)).toEqual({ type: "loading" });
  expect(answerBar(item("c17-poll", { kind: "survey" }), null, "standard", NO_MARKS)).toEqual({ type: "needsPane", reason: "Answer in the pane." });
  expect(answerBar(poll, null, "standard", { ...NO_MARKS, queued: new Set([id]) })).toEqual({ type: "settled", line: "Queued: sends when hera answers" });
  expect(answerBar(item("notice-stall"), null, "standard", NO_MARKS)).toEqual({ type: "notice", chat: null });
});
it("manyOptions", () => {
  const six = ["1", "2", "3", "4", "5", "6"].map((key) => ({ key, label: "Option " + key, description: null, recommended: key === "5", enabled: true, disabled_reason: null }));
  const bar = options(answerBar(item("c17-poll", { options: six }), null, "standard", NO_MARKS));
  expect(bar.buttons.map((b) => b.key)).toEqual(["1", "2", "3", "5"]);               // three in order, then the recommended one under its own number
  expect(bar.moreSheet!.map((b) => b.key)).toEqual(["1", "2", "3", "4", "5", "6"]);
  expect(optionButtons(bar, "6").map((b) => b.key)).toEqual(["1", "2", "3", "5", "6"]);   // an armed option only the sheet lists shows on the panel
  const none = options(answerBar(item("c17-poll", { options: six.map((o) => ({ ...o, recommended: false })) }), null, "standard", NO_MARKS));
  expect(none.buttons.map((b) => b.key)).toEqual(["1", "2", "3", "4"]);
});
it("theBarSaysWhatAnAnswerDoesWhileHeraCannotBeReached", () => {
  const routine = item("c17-poll"), risky = item("d3-permission");
  expect(offlineLine(answerBar(routine, null, "standard", NO_MARKS), routine, true)).toBe("Offline: sends within 10 min of reconnecting");
  expect(offlineLine(answerBar(risky, null, "standard", NO_MARKS), risky, true)).toBe("Offline: answer it when hera is reachable.");
  expect(offlineLine(answerBar(routine, null, "standard", NO_MARKS), routine, false)).toBeNull();
});
```

Translate, from `ItemTextTests.swift`: `headers`, `defaultLines`; from `ItemTextContractTests.swift`: the 33 tests from `theFirstLineOfEveryFixtureItem` to `theDefaultsWordsAndItsCellAreShownAsTheGatewaySentThem`; the seven of `ItemScreenTests.swift`; from `ItemScreenContractTests.swift` its 32 less `aCollapsedPanelKeepsTheCommandAndAnArmedQuestion`; `EscapeActionContractTests.theBarEnablesTheReplyTheAppCarries`; from `DeclaredPollContractTests.swift`: `theHeaderOfADeclaredPollIsAProseCards`, `itIsDrawnAsAnyPollWithLetters`, `aDeadlinePassedLeavesTheAnswersUntilTheSessionActs`; from `DeclaredShapesContractTests.swift`: `aDecoratedCardShowsWhatItsDeclarationAdds`, `aDecorationThatComesOrGoesChangesNoVersion`, `aHeldPageIsANoticeUntilItsHoldEnds`; from `PermissionDialogContractTests.swift`: `theRefusingOptionComesFirstAndTheCommandIsWhole`, `theDigestCoversTheCommand`, `aPagedDialogStillNeedsThePane`. Where a Swift test passes `displayedDigest`, the web test passes the version whose served digest that is.

- [ ] **Step 2: Run** `npm test -- test/core/item/itemText.test.ts test/core/item/itemScreen.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the four modules as the Swift files have them. A description is cut to its first line on the bar and in the sheet, at the first line break of any kind (`/\r\n|[\n\r\u000B\u000C\u0085\u2028\u2029]/`), and shown whole in the Options block.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `ItemScreenTests.swift`: `done`. `ItemScreenContractTests.swift`: `part`, one test W3's. `ItemTextTests.swift`, `ItemTextContractTests.swift`: `part`, the header's and the default line's taken, the Markdown tests Tasks 20 and 21's. `DeclaredPollContractTests.swift`, `DeclaredShapesContractTests.swift`, `PermissionDialogContractTests.swift`: `part`, those named taken, the rest named with Tasks 12, 16 and 17 or W3 (`itIsPinnedInItsSessionsChatAsAMenuIs`, `aPollAnsweredInJohnsOwnWordsResolvesWhereItIsPinned`, `aBlockingChatIsDrawnInTheBlockingRun` is Task 5's row test and is taken there if the sample allows, else W3's).

- [ ] **Step 6: Commit**: subject `web: the item screen in every state: header, default line, and the answer bar's eight rules`; paths `web/src/core/item/headerLine.ts web/src/core/item/defaultLine.ts web/src/core/item/answerBar.ts web/src/core/item/itemScreen.ts web/test/core/item/itemText.test.ts web/test/core/item/itemScreen.test.ts web/test/PORT-LEDGER.md`.

### Task 12: The pager through a pass, and the keys of the stream and the item

**Files:**
- Create: `src/core/item/pager.ts`, `src/core/app/keyMap.ts`
- Test: `test/core/item/pager.test.ts`, `test/core/app/keyMap.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Item/ItemPager.swift`; of `App/KeyMap.swift` the keys of section 8's Stream, Item, sheet and strip rows, `option(for:on:)` and `armedKey`.

The design's module list names `pager.ts` beside the answer flow. In the Swift reference the pager is what walks a pass from item to item; a multi-question form's step is `ItemScreen.step` and the options past four are `AnswerBar.moreSheet` (Task 11). This task ports the Swift pager under the design's file name.

**Interfaces:**
- Consumes: `Pass`, `advanceNext`, `advancePrevious`, `endLine` (Task 7); `Item` (F7); `ShownScreen`, `OptionButton`, `optionButtons` (Task 11); `isRefusing` (Task 4).
- Produces:
  - `pager.ts`: `export interface Walk { order: string[]; items: ReadonlyMap<string, Item>; excluded: ReadonlySet<string>; unreachable: Readonly<Record<string, number>> }`; `export type PagerMove = { type: "back"; id: string } | { type: "on"; id: string }`; `export type PagerStep = { type: "now"; id: string | null } | { type: "waits" } | { type: "passedOver" }`; `export class ItemPager { constructor(first: string); readonly pass: Pass; readonly current: string | null; readonly forward: boolean; readonly waiting: { to: string | null; byJohn: boolean } | null; walk(order: readonly string[], items: readonly Item[], sending: ReadonlySet<string>, queued: ReadonlySet<string>, unreachable: Readonly<Record<string, number>>): Walk; next(walk: Walk): string | null; ahead(walk: Walk): string | null; slots(walk: Walk): string[]; previous(walk: Walk): string | null; due(walk: Walk): PagerMove | null; hasEnded(walk: Walk): boolean; endLine(walk: Walk, stored: (id: string) => Item | null, lastHeardMs: number | null, timeZone: string): string | null; go(to: string | null, forward: boolean, byJohn: boolean): PagerStep; takeWaiting(): { to: string | null; byJohn: boolean } | null; show(id: string | null): void; leave(id: string): void; settled(id: string): void; skip(): void; noteMarkedRead(id: string): void; returnTo(id: string): void }`; `export class KeptOpen { readonly id: string | null; pagerDisappeared(shown: string | null, covered: boolean): string | null; pagerAppeared(): void; pagerWent(): string | null }`.
  - `keyMap.ts`:

```ts
export type KeyAction = { type: "next" } | { type: "previous" } | { type: "open" } | { type: "choose"; index: number } | { type: "yes" } | { type: "no" }
  | { type: "confirm" } | { type: "reply" } | { type: "chat" } | { type: "pane" } | { type: "markReadOrDone" } | { type: "pageDown" } | { type: "pageUp" }
  | { type: "undo" } | { type: "send" } | { type: "escape" };
export interface KeyPress { key: string; meta: boolean; ctrl: boolean; alt: boolean; shift: boolean; repeat: boolean }   // key as KeyboardEvent.key gives it
export interface KeyContext { screen: "stream" | "item"; fieldFocused: boolean; sheetOpen: boolean; armed: boolean }
export function keyAction(press: KeyPress, context: KeyContext): KeyAction | null;
export function optionFor(action: KeyAction, screen: ShownScreen): OptionButton | null;
export interface Armed { itemId: string; key: string }
export function armedKey(armed: Armed | null, screen: ShownScreen | null): string | null;
```

  **The table** (section 8; S11's key map for these screens). A press with `repeat` true is no action, whatever else holds. Under an open sheet, and while a field has focus: `Escape` is `escape`, `Enter` with `meta` or `ctrl` (and no other modifier) is `send`, and every other press is no action. Otherwise a press with `meta`, `ctrl` or `alt` is no action (it is the browser's), and letters are read without regard to case with `shift` false:

  | Key | On the stream | On an item |
  |---|---|---|
  | `j`, `ArrowDown`; `k`, `ArrowUp` | `next`; `previous` | the same |
  | `Enter` | `open` | `confirm` while `armed`, else none |
  | `o` | `open` | none |
  | `1` to `9` | `choose`, index the digit less one | the same |
  | `y`, `n` | `yes`, `no` | the same |
  | `r`, `c`, `p` | none | `reply`, `chat`, `pane` |
  | `e` | `markReadOrDone` | the same |
  | Space; Space with `shift` | none | `pageDown`; `pageUp` |
  | `z` | `undo` | the same |
  | `Escape` | `escape` | the same |

  `/`, `?`, `G` and the palette's keys are W5's and are no action here.

- [ ] **Step 1: Write the failing tests.** `keyMap.test.ts`:

```ts
const press = (key: string, more: Partial<KeyPress> = {}): KeyPress => ({ key, meta: false, ctrl: false, alt: false, shift: false, repeat: false, ...more });
const stream: KeyContext = { screen: "stream", fieldFocused: false, sheetOpen: false, armed: false }, onItem: KeyContext = { ...stream, screen: "item" };
it("table", () => {
  expect(["j", "ArrowDown", "k", "ArrowUp", "Enter", "o", "3", "y", "n", "e", "z", "Escape"].map((k) => keyAction(press(k), stream)?.type))
    .toEqual(["next", "next", "previous", "previous", "open", "open", "choose", "yes", "no", "markReadOrDone", "undo", "escape"]);
  expect(keyAction(press("3"), stream)).toEqual({ type: "choose", index: 2 });
  expect(["r", "c", "p", " ", "o", "Enter"].map((k) => keyAction(press(k), onItem)?.type)).toEqual(["reply", "chat", "pane", "pageDown", undefined, undefined]);
  expect(keyAction(press(" ", { shift: true }), onItem)).toEqual({ type: "pageUp" });
  expect(keyAction(press("Enter"), { ...onItem, armed: true })).toEqual({ type: "confirm" });
  expect(keyAction(press("J"), stream)).toEqual({ type: "next" });                                  // Caps Lock
  for (const k of ["/", "?", "g", "0", "a", "Tab"]) expect(keyAction(press(k), onItem), k).toBeNull();
});
it("aBareKeyActsOnlyWithNoFieldNoSheetNoModifierAndNoRepeat", () => {
  for (const k of ["1", "y", "j", "e", "z", "Enter", " "]) {
    expect(keyAction(press(k, { repeat: true }), onItem), k).toBeNull();
    expect(keyAction(press(k), { ...onItem, fieldFocused: true }), k).toBeNull();
    expect(keyAction(press(k), { ...onItem, sheetOpen: true }), k).toBeNull();
    for (const mod of ["meta", "ctrl", "alt"] as const) expect(keyAction(press(k, { [mod]: true }), onItem), k + mod).toBeNull();
  }
  expect(keyAction(press("Escape"), { ...onItem, sheetOpen: true })).toEqual({ type: "escape" });
  expect(keyAction(press("Enter", { meta: true }), { ...onItem, sheetOpen: true, fieldFocused: true })).toEqual({ type: "send" });
  expect(keyAction(press("Enter", { ctrl: true }), { ...onItem, fieldFocused: true })).toEqual({ type: "send" });
  expect(keyAction(press("Enter", { meta: true, repeat: true }), { ...onItem, sheetOpen: true })).toBeNull();
  expect(keyAction(press("Escape", { repeat: true }), onItem)).toBeNull();
});
it("aKeyArmsARiskyAnswerAndOnlyReturnSendsIt", () => {
  const screen = shownScreen({ item: item("permission-r8"), version: item("permission-r8"), nowMs: T0, timeZone: "UTC", size: "standard", local: NO_MARKS, offline: false });
  expect(screen.bar.type === "options" && screen.bar.armed).toBe(true);
  expect(optionFor({ type: "yes" }, screen)?.key).toBe("1");
  expect(optionFor({ type: "no" }, screen)?.key).toBe("3");
  expect(optionFor({ type: "choose", index: 2 }, screen)?.key).toBe("3");                           // 3 is the option the pane numbers 3, wherever the bar puts it (the core fix wave's ruling R1)
  expect(optionFor({ type: "choose", index: 1 }, screen)).toBeNull();                               // the pane's row 2 is no option of the item: 2 picks nothing
  expect(armedKey({ itemId: "qna:4e7a1c9b0d2f", key: "1" }, screen)).toBe("1");
  expect(keyAction(press("Enter"), { ...onItem, armed: armedKey({ itemId: "qna:4e7a1c9b0d2f", key: "1" }, screen) !== null })).toEqual({ type: "confirm" });
});
it("anArmedAnswerLapsesWhenTheScreenChanges", () => {
  const r8 = item("permission-r8"), armed = { itemId: r8.id, key: "1" };
  const on = (it: Item, version: Item | null, local = NO_MARKS) => shownScreen({ item: it, version, nowMs: T0, timeZone: "UTC", size: "standard", local, offline: false });
  expect(armedKey(armed, on(item("c17-poll"), null))).toBeNull();                                   // another item
  expect(armedKey(armed, on({ ...r8, display_digest: "1".repeat(64) }, r8))).toBeNull();            // changed on screen
  expect(armedKey(armed, on({ ...r8, stream: null, state: "resolved_elsewhere" }, r8))).toBeNull(); // resolved while read
  expect(armedKey(armed, on(r8, r8, { ...NO_MARKS, sending: new Set([r8.id]) }))).toBeNull();       // an answer on its way
  expect(armedKey(armed, null)).toBeNull();
  expect(armedKey({ itemId: "qna:2b3b5c56de32", key: "1" }, on(item("c17-poll"), null))).toBeNull(); // a routine bar arms nothing
});
```

Translate the six tests of `KeyMapTests.swift` (`table` for this task's rows alone), `PermissionDialogContractTests.yArmsTheYesAndOnlyTheScreenAnswers` and `DeclaredPollContractTests.aProtectedDeclaredPollIsAnsweredOnlyOnItsScreen` (their key halves; the flow's refusal of a swipe is Task 16's). `pager.test.ts`: translate, from `ItemPagerContractTests.swift`, the 18 tests from `theOrderTheseTestsWalkIsTheStreamModelsTrueOrder` to `theLineWaitsForHeraToHaveBeenHeardAndShowsOnlyOnceThePassHasEnded`, and `anItemKeptOpenUnderAScreenIsClosedWhenItsPagerGoes`; and `PassContractTests.aPassThroughTheFixtureStreamEndsOnTheLineThatAccountsForIt`.

- [ ] **Step 2: Run** `npm test -- test/core/item/pager.test.ts test/core/app/keyMap.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the two modules. `optionFor` and `armedKey` are `KeyMap.option(for:on:)` and `KeyMap.armedKey` as the Swift has them.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `ItemPagerContractTests.swift`: `done`. `PassContractTests.swift`: `done`. `KeyMapTests.swift`: `part`: the rows of `table` for the palette, search, the sidebar's entries, the inspector, the key map's sheet and send-and-next are owed by W3 and W5, each named.

- [ ] **Step 6: Commit**: subject `web: the pager through a pass, and the stream's and the item's keys: no field, no repeat, an armed answer confirmed by Return`; paths `web/src/core/item/pager.ts web/src/core/app/keyMap.ts web/test/core/item/pager.test.ts web/test/core/app/keyMap.test.ts web/test/PORT-LEDGER.md`.

### Task 13: A Reply's text, judged at the tap as hera judges it, and the sheet's draft (C3.3)

**Files:**
- Create: `src/core/item/replyText.ts`, `src/core/item/sheetDraft.ts`
- Test: `test/core/item/replyText.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Item/ReplyText.swift`, `Item/SheetDraft.swift`.

**Interfaces:**
- Consumes: `lines` (Task 3).
- Produces:
  - `replyText.ts`: `export const REPLY_LIMIT = 2000`; `export const REPLY_RAW_LIMIT = 16_000`; `export const CONDITION_LIMIT = 300`; `isRemoved(codePoint: number): boolean` (the 23 ranges of `ReplyText.removed`, copied from the Swift file number for number); `sanitized(text: string): string` (CRLF and CR made LF, then the removed set taken out); `replyRefusal(text: string): string | null` (in the gateway's order: more than 16,000 code points as typed, `Too long: at most 2000 characters.`; sanitized, nothing but white space, `Nothing to send.`; sanitized, above 2,000 code points, the too-long line; then, as typed, any character of category Cc, or U+2028 or U+2029, `One line only: no line break or tab.`); `conditionRefusal(text: string): string | null` (the same order with 300, its too-long line `Too long: at most 300 characters.`); `looksLikeCommand(text: string): boolean` (the first character of the sanitized text that is not white space is `!` or `/`). Lengths are counted in code points (`for (const c of text)`), never in UTF-16 units.
  - `sheetDraft.ts`: `export type SheetForm = "reply" | "noThenChat"`; `export interface SheetDraft { form: SheetForm; text: string; messageId: string; digest: string; line: string | null; positron: boolean }` (`digest` is the computed digest of the version the text was written against; `messageId` and a Positron item's draft live in memory only).

- [ ] **Step 1: Write the failing tests.**

```ts
it("the text is judged as hera judges it, with every character kept", () => {
  expect(replyRefusal("Rename the columns only; keep the index as it is.")).toBeNull();
  expect(replyRefusal("x".repeat(2000))).toBeNull();
  expect(replyRefusal("x".repeat(2001))).toBe("Too long: at most 2000 characters.");
  expect(replyRefusal("\u{1F642}".repeat(2000))).toBeNull();                         // 2,000 code points, 4,000 UTF-16 units
  expect(replyRefusal("x".repeat(2000) + "\u200B")).toBeNull();                       // the limit counts what hera keeps
  expect(replyRefusal("x".repeat(16_001))).toBe("Too long: at most 2000 characters.");
  for (const empty of ["", "   ", "\u200B\u00AD", " \u2060 "]) expect(replyRefusal(empty), JSON.stringify(empty)).toBe("Nothing to send.");
  for (const broken of ["a\nb", "a\rb", "a\tb", "a\u000Bb", "a\u001Bb", "a\u007Fb", "a\u0085b", "a\u2028b", "a\u2029b"])
    expect(replyRefusal(broken), JSON.stringify(broken)).toBe("One line only: no line break or tab.");
  expect(conditionRefusal("y".repeat(301))).toBe("Too long: at most 300 characters.");
  expect(conditionRefusal("only on the staging lock")).toBeNull();
});
it("a command is read by its first character that is not white space", () => {
  expect([looksLikeCommand("/compact"), looksLikeCommand("  !ls"), looksLikeCommand("\u200B/model"), looksLikeCommand("run /compact"), looksLikeCommand("")]).toEqual([true, true, true, false, false]);
});
```

Translate, from `ReplyFlowContractTests.swift`, the text's own tests on `replyRefusal`: `aLineBreakIsRefusedAtTheTapAndKept`, `everyControlCharacterIsRefusedAtTheTapAndKept` and `theLimitCountsTheScalarsHeraKeeps`, each for what the function returns (that the sheet keeps the text is Task 18's).

- [ ] **Step 2: Run** `npm test -- test/core/item/replyText.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the two modules. Category Cc is `/\p{Cc}/u`, and white space `/\p{White_Space}/u`.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `ReplyFlowContractTests.swift`: begun as `part`, the three halves taken, the rest Task 18's.

- [ ] **Step 6: Commit**: subject `web: a Reply's text refused at the tap as hera would refuse it, and the sheet's draft`; paths `web/src/core/item/replyText.ts web/src/core/item/sheetDraft.ts web/test/core/item/replyText.test.ts web/test/PORT-LEDGER.md`.

### Task 14: The outbox's store and its 600 s rule (7.5, S9.5)

**Files:**
- Create: `src/core/store/outbox.ts`
- Test: `test/core/store/outbox.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Item/Outbox.swift`, for answers. A chat message's entering and its move to a draft are W3's.

**Interfaces:**
- Consumes: `requested`, `committed` (F12); `Item`, `hasUnknownValues` (F7); `deviceCanAct` (Task 4); `digestOfItem` (F8); `Shown` (Task 10); `AnswerPath` (Task 2); `Run`, `runOf` (Task 4); `parseWireTime` (F4).
- Produces:

```ts
export interface OutboxEntry { id: string; kind: "answer" | "message"; target: string; key: string | null; condition: string | null;
  path: AnswerPath | null; digest: string | null; text: string | null; title: string; run: Run | null; given_at: string; hold_ms: number;
  shown_message_id: string | null }
export type OutboxRefusal = "positron" | "riskyOrProtected" | "cannotAnswer";
export class OutboxRefused extends Error { readonly why: OutboxRefusal; constructor(why: OutboxRefusal) }
export const OUTBOX_WINDOW_MS = 600_000;
export class Outbox {
  constructor(db: IDBDatabase);
  enqueueAnswer(shown: Shown<Item>, answer: { key: string; condition: string | null; path: AnswerPath; answerId: string; givenAt: string; holdMs: number }): Promise<void>;
  due(nowMs: number): Promise<OutboxEntry[]>;                // given within 600 s of now, either way; oldest first, then by id
  review(nowMs: number): Promise<OutboxEntry[]>;             // the answers 600 s old or older, or dated more than 600 s ahead
  expiredMessages(nowMs: number): Promise<OutboxEntry[]>;    // the messages outside the window (W3 reads it)
  notSentCounts(nowMs: number): Promise<{ blocking: number; rest: number }>;   // review() by run; an entry with no run counts under rest
  all(): Promise<OutboxEntry[]>;
  remove(id: string): Promise<void>;
  take(id: string): Promise<boolean>;                        // removes it and says whether it was there
  empty(): Promise<void>;
}
```

  An entry is the record under its `id` in the store `outbox`. Its digest is named `digest`, never `display_digest`, so that no code reads a served digest out of a store (F3's scan): it is `digestOfItem(shown.item)`, computed when the entry is made. `title` is the asker's title, or the item's id when it has none.
  **`enqueueAnswer`'s checks, in this order, the first that fails rejecting with `OutboxRefused` before anything is read or written:** an unknown value, `cannotAnswer`; a Positron item, its fetched copy too, `positron`; a risk level other than `routine`, `riskyOrProtected`; an item the device cannot act on or digest, `cannotAnswer`. Then, in one `readwrite` transaction: an answer already waiting for the item, `cannotAnswer`; an `answerId` already kept rejects and leaves that entry as it was; else the entry is put.

- [ ] **Step 1: Write the failing tests.** With `shown = (it: Item) => new ItemCopies().show(it)` and `given = { key: "1", condition: null, path: "screen" as const, answerId: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", givenAt: "2026-11-07T22:20:05.123Z", holdMs: 3000 }`:

```ts
it("theOutboxRefusesARiskyOrProtectedAnswerBeforeItReadsAnything", async () => {
  const refused = async (it: Item) => { try { await outbox.enqueueAnswer(shown(it), given); return "kept"; } catch (e) { return (e as OutboxRefused).why; } };
  expect(await refused(item("d3-permission"))).toBe("riskyOrProtected");
  expect(await refused(item("declared-poll"))).toBe("riskyOrProtected");            // protected
  expect(await refused(item("c17-poll", { risk: { level: "extreme", rule: null, context_word: null } }))).toBe("cannotAnswer");   // an unknown level is never read as routine
  expect(await refused(item("c17-positron"))).toBe("positron");
  expect(await refused({ ...item("c17-poll"), positron: true })).toBe("positron");   // a fetched Positron copy too
  expect(await refused(item("c17-poll", { fingerprint: null }))).toBe("cannotAnswer");
  expect(await outbox.all()).toEqual([]);
});
it("theOutboxKeepsTheDigestOfTheVersionShown", async () => {
  const poll = item("c17-poll"), version = shown(poll);
  poll.ask = "a newer question the store now holds";                                  // the item moves on after it was shown
  await outbox.enqueueAnswer(version, given);
  const [entry] = await outbox.all();
  expect(entry).toEqual({ id: given.answerId, kind: "answer", target: "qna:2b3b5c56de32", key: "1", condition: null, path: "screen",
    digest: "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a", text: null, title: "ares-pipeline", run: "blocking",
    given_at: "2026-11-07T22:20:05.123Z", hold_ms: 3000, shown_message_id: null });
});
it("anItemTakesOneWaitingAnswer", async () => {
  await outbox.enqueueAnswer(shown(item("c17-poll")), given);
  await expect(outbox.enqueueAnswer(shown(item("c17-poll")), { ...given, answerId: "8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f", key: "2" })).rejects.toMatchObject({ why: "cannotAnswer" });
  expect((await outbox.all()).map((e) => e.key)).toEqual(["1"]);
});
it("theWindowIsSixHundredSecondsToTheMillisecond", async () => {
  await outbox.enqueueAnswer(shown(item("c17-poll")), given);                         // given at T0 + 123
  const at = T0 + 123;
  expect([(await outbox.due(at + 599_999)).length, (await outbox.review(at + 599_999)).length]).toEqual([1, 0]);
  expect([(await outbox.due(at + 600_000)).length, (await outbox.review(at + 600_000)).length]).toEqual([0, 1]);
  expect([(await outbox.due(at - 600_000)).length, (await outbox.review(at - 600_000)).length]).toEqual([1, 0]);   // a clock set back
  expect([(await outbox.due(at - 600_001)).length, (await outbox.review(at - 600_001)).length]).toEqual([0, 1]);   // and too far back to tell
  expect(await outbox.notSentCounts(at + 600_000)).toEqual({ blocking: 1, rest: 0 });
});
```

Translate the four tests of `OutboxTests.swift` and, from `OutboxContractTests.swift`: `theChecksRunInTheirOrder`, `anItemTakesOneWaitingAnswer`, `anIdIsKeptOnce`, `anEntryKeepsWhatItWasGiven`, `anEntryWithoutTitleOrRun`, `textIsKeptByteForByte`, `theWindowIsSixHundredSecondsToTheMillisecond`, `entriesComeOldestFirstThenById`, `notSentCountsAreTheReviewByRun`, `removeTakesOneAndEmptyTakesAll`, `everyFieldSurvivesReopening` (a second connection over the same `IDBFactory`).

- [ ] **Step 2: Run** `npm test -- test/core/store/outbox.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `outbox.ts`.** The four checks run before the first `await`; the digest is computed before the transaction opens, since a transaction does not outlive an `await` on anything but its own requests.

- [ ] **Step 4: Run.** PASS; `npm test` (F3's `digest-read` scan passes: nothing here reads the served digest).

- [ ] **Step 5: Ledger**: `OutboxTests.swift`: `done`. `OutboxContractTests.swift`: `part`: `aPositronChatTakesNoMessage` and `aMessageMovesToItsDraftInOneWrite` owed by W3.

- [ ] **Step 6: Commit**: subject `web: the outbox's store: routine answers of personal items only, the shown version's digest, 600 s either way`; paths `web/src/core/store/outbox.ts web/test/core/store/outbox.test.ts web/test/PORT-LEDGER.md`.

### Task 15: The ports, and one voice for presence across tabs (CC-16, 7.8)

**Files:**
- Create: `src/core/ports.ts`, `src/core/net/presence.ts`, `test/support/locks.ts`
- Test: `test/core/net/presence.test.ts`, `test/support/locks.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Net/Presence.swift`. The voice across tabs is new (7.8).

**Interfaces:**
- Consumes: `PresenceBody` (Task 2); `JsonValue` (F4); `formatWireTime` (F4); `TestClock`, `settle` (F14).
- Produces:
  - `ports.ts`:

```ts
export interface LockPort {                                     // the Web Locks API, as much as 7.8 uses
  request<T>(name: string, options: { mode: "exclusive" | "shared"; ifAvailable?: boolean }, held: (granted: boolean) => Promise<T>): Promise<T>;
}                                                               // with ifAvailable, held(false) is called when the lock is not free; without it, the request waits
export interface ChannelPort { post(message: JsonValue): void; subscribe(listener: (message: JsonValue) => void): () => void }   // BroadcastChannel "inbox": a tab does not hear itself
export const LOCK_OUTBOX = "outbox";
export const LOCK_FRONT = "front";
export const CHANNEL_NAME = "inbox";
```

  - `presence.ts`: `export const PRESENCE_INTERVAL_MS = 10_000`; `export class PresenceThrottle { touched(atMs: number): PresenceBody | null; leftForeground(): PresenceBody; reportedElsewhere(atMs: number): void }` (`reportedElsewhere` notes a touch that another tab reported, so that this tab's 10 s begin again from it); `export interface VoiceDeps { locks: LockPort; channel: ChannelPort; send: (body: PresenceBody) => Promise<void>; now: () => number }`; `export class PresenceVoice { constructor(deps: VoiceDeps); setVisible(visible: boolean): Promise<void>; touched(): void; stop(): void }`.

  **The voice** (7.8's row). While visible, the tab holds `front` in shared mode (a request whose callback waits on a promise the tab keeps). On becoming hidden it lets that go, waits for the release, then asks for `front` exclusively with `ifAvailable`: granted, no tab is visible, and it sends `leftForeground()` once and lets go; refused, it sends nothing. `touched()`, while visible, asks the throttle: a report it gives is sent, and the channel is told `{"t":"touch","at":<ms>}`; a tab that hears that calls `reportedElsewhere(at)`. A message of any other shape is ignored. A failed `send` is dropped: the next touch reports again. `stop()` lets go of the lock, ends the subscription and sends nothing.
  - `test/support/locks.ts`: `export class TestLocks { port(): LockPort; held(name: string): { exclusive: number; shared: number } }` (one lock manager for the tabs of a test, with the Web Locks' rule: shared holders exclude an exclusive one, an exclusive holder excludes all, waiting requests are granted in the order asked; each `port()` is a tab's); `export class TestChannel { port(): ChannelPort }` (each `port()` hears what the others post, after a microtask, and never itself).

- [ ] **Step 1: Write the failing tests.** `locks.test.ts`: `sharedHoldersExcludeAnExclusiveOneAndIfAvailableDoesNotWait`, `waitingRequestsAreGrantedInTheOrderAsked`, `aTabDoesNotHearItself`. `presence.test.ts`: translate `LiveTests.presenceThrottle` and the four presence tests of `LiveContractTests.swift` (find them by `PresenceThrottle` in that file, and enter their names in the ledger); and, as given, with `tab()` making a `PresenceVoice` over one `TestLocks`, one `TestChannel`, the shared `TestClock` and a `sent` list of `[tab, body]`:

```ts
it("theDeviceIsInFrontWhileAnyTabIsVisible", async () => {
  const a = tab("a"), b = tab("b");
  await a.setVisible(true); await b.setVisible(true);
  await a.setVisible(false); await settle();
  expect(sent).toEqual([]);                                        // b is still in front: a says nothing
  await b.setVisible(false); await settle();
  expect(sent).toEqual([["b", { foreground: false, touched_at: null }]]);     // one report, from the last tab to hide
  await a.setVisible(false); await settle();
  expect(sent.length).toBe(1);                                     // hiding again says nothing more
});
it("aTouchIsReportedByItsTabAndTheOthersBeginTheirTenSecondsAgain", async () => {
  const a = tab("a"), b = tab("b");
  await a.setVisible(true); await b.setVisible(true);
  a.touched(); await settle();
  expect(sent).toEqual([["a", { foreground: true, touched_at: "2026-11-07T22:20:05.000Z" }]]);
  await clock.advance(9_999); b.touched(); await settle();
  expect(sent.length).toBe(1);                                     // b heard of a's report: the device reported 9.999 s ago
  await clock.advance(1); b.touched(); await settle();
  expect(sent[1]).toEqual(["b", { foreground: true, touched_at: "2026-11-07T22:20:15.000Z" }]);
});
it("aHiddenTabReportsNoTouchAndAStoppedOneNothing", async () => {
  // a visible, then hidden: a.touched() sends nothing. a.stop() while visible: the lock front is free (held("front") is { exclusive: 0, shared: 0 })
  // and no report of leaving is sent. A send that rejects is dropped and the next touch, 10 s on, reports.
});
```

- [ ] **Step 2: Run** `npm test -- test/core/net/presence.test.ts test/support/locks.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the support, then the two modules.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `LiveTests.swift`: `done`. `LiveContractTests.swift`: `done` but for what F15's row already names as without a counterpart.

- [ ] **Step 6: Commit**: subject `web: the ports for locks and the channel, and presence with one voice across tabs`; paths `web/src/core/ports.ts web/src/core/net/presence.ts web/test/support/locks.ts web/test/support/locks.test.ts web/test/core/net/presence.test.ts web/test/PORT-LEDGER.md`.

### Task 16: The answer, from the tap to its outcome (S6.5 to S6.8, S9.5, C3.1, C3.3, C11.2)

**Files:**
- Create: `src/core/item/answerFlow.ts`
- Test: `test/core/item/answerFlow.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Item/AnswerFlow.swift`: `answer`, `undo`, `itemsChanged`, `holdsChanged`, `tick`, the strip and the marks, the lost and the unreadable 202. Its comments are the rule for every case this task's tests name.

**Interfaces:**
- Consumes: `GatewayClient`, `GatewayError` (F14); `answer`, `cancelHold`, `AnswerBody`, `AnswerPath`, `HoldAccepted` (Task 2); `Hold`, `Refusal` (F9); `Item`, `hasUnknownValues` (F7); `digestDocument`, `digestOf` (F8); `Shown` (Task 10); `Strip`, `OUTCOME_MS`, `withoutUndo` (Task 10); `deviceCanAct` (Task 4); `Outbox`, `OutboxRefused` (Task 14); `DraftStore` (Task 8); `LockPort` (Task 15); `Cell` (F1); `newUuid`, `formatWireTime`, `parseWireTime` (F4); `lines`, `hm` (F5, Task 3); the test support of F14 and F17.
- Produces:

```ts
export type FlowResult = { type: "held"; holdId: string } | { type: "queued" } | { type: "refused"; line: string } | { type: "uncertain"; line: string };
export type UndoOutcome = { type: "undone" } | { type: "waiting" } | { type: "refused"; line: string } | { type: "nothing" };
export interface FlowMarks { sending: ReadonlySet<string>; queued: ReadonlySet<string>; sendingLines: ReadonlyMap<string, string>;
  reviewLines: ReadonlyMap<string, string>; notSent: { blocking: number; rest: number } }
export interface FlowDeps { client: Pick<GatewayClient, "call">; outbox: Outbox; drafts: DraftStore; locks: LockPort; holdMs: () => number;
  offline: () => boolean; now: () => number; timeZone: string; deviceId: string | null; newId?: () => string }
export class AnswerFlow {
  constructor(deps: FlowDeps);
  readonly strip: Cell<Strip | null>;
  readonly marks: Cell<FlowMarks>;
  start(): Promise<void>;                    // reads the outbox: the items queued and those waiting for review, an earlier visit's among them
  answer(shown: Shown<Item>, key: string, condition: string | null, path: AnswerPath, answerId?: string): Promise<FlowResult>;
  undo(): Promise<UndoOutcome>;
  itemsChanged(items: readonly Item[], serverTime: string | null): void;
  holdsChanged(holds: readonly Hold[], serverTime: string | null): void;
  tick(nowMs: number): void;                 // ends a strip whose time has come
  readonly itemsToWatch: ReadonlySet<string>;
  close(): void;                             // the pairing ended: every later write is refused with C11.1's device_revoked line, and no reply is taken
}
```

**The tap, in order** (S6.5, 7.6 item 4). Everything up to the strip is synchronous, so that the line shows in the frame of the tap:
1. A closed flow: refused, `This device was revoked.`, with no strip.
2. An unknown value in `shown.item`: refused, `Answer in the pane.` This comes first, so that an unknown risk level is never read as routine.
3. `path` `swipe` on an item whose risk is not `routine`: refused, `Risky: answer it on the item screen.`
4. An item the device cannot act on, or whose `digestDocument` is `null`: refused, `Answer in the pane.`
5. An item whose answer waits in the outbox: refused with its queued or review line. An item with a write on its way: refused with that write's line.
6. While `offline()`: a routine answer to an item that is not Positron's goes to the outbox (`enqueueAnswer` with the same `Shown`), the strip reads `Queued: sends when hera answers` with Undo for 2 s, and the result is `queued`; any other is refused with `Offline: answer it when hera is reachable.` and nothing is kept.
7. Otherwise the strip reads `Answered {key} \u00B7 {title} \u00B7 Undo`, the item is `sending`, and the call goes: a new `answer_id` (or the one given), `given_at` now, `hold_ms` from `holdMs()`, `outbox` false, and `display_digest` the digest of `digestDocument(shown.item)`. No other object is digested.

**What comes back.** A 202: `held`, the strip's Undo until `due_at`, its text the 202's `receipt.text`. A refusal: the strip shows hera's `error.reason` for 2 s and the item leaves `sending`; after 409 `item_changed` the result is still `refused` with that line (Task 26 has the screen read the item again). No answer at all (`transport`): a routine answer to an item that is not Positron's goes to the outbox under the same `answer_id` and `given_at`, with the Queued strip, so that a 202 lost on its way back is replayed and never doubled; any other is `uncertain`, its item stays `sending` under `Uncertain: check the session`, and a sync settles it, dropping it with `Offline: answer it when hera is reachable.` once a sync served 60 s or more after the request shows the item without the answer. A 2xx that cannot be read: `uncertain`. A write settles once, by whichever comes first: hera's answer to its call or to its Undo, its hold's end (`holdsChanged`), or its answer's final receipt (`itemsChanged`); each final receipt shows for 2 s in its tone (`recorded` and `applied` success; `unconfirmed` and `uncertain` warning; the rest neutral), unless a newer write's Undo strip is showing. An answer to a steward's question settles on `sent` and the flow then shows the receipt the steward's turn leaves.

**Undo** takes back the newest write that can still be undone: `DELETE /v1/holds/{id}`; 409 `hold_applied` shows `Too late to undo: already sent.`; a queued answer is taken out of the outbox; an Undo asked before the 202 waits for it, and one whose 202 never comes waits for a sync.

- [ ] **Step 1: Write the failing tests.** Each test has a `ScriptedFetch` `f`, a `TestClock`, a real `GatewayClient` as F14's tests build it (device `7c1e2b9a40d3`), an `Outbox` and a `DraftStore` on a fresh `IDBFactory`, one `TestLocks` port, `holdMs: () => 3000`, a flag `offline`, `timeZone: "UTC"`, and `version = new ItemCopies().show(item("c17-poll"))`. `ANSWER = "/v1/items/qna:2b3b5c56de32/answer"`, `A = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"` (the flow's `newId`), `H = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"`, `ACCEPTED = { hold_id: H, due_at: "2026-11-07T22:20:08.000Z", op: "answer", target: "qna:2b3b5c56de32", answer_id: A, message_id: null, replayed: false, receipt: { state: "held", code: null, text: "Answered 1 \u00B7 ares-pipeline \u00B7 Undo", at: "2026-11-07T22:20:05.000Z" } }`, `sentBody = (i) => JSON.parse(new TextDecoder().decode(f.requests[i]!.body))`, and `withAnswer(it, receipt)` the item with C1.2's Answer of this device (`answer_id` `A`, `by` `app`, `path` `screen`, `choice` `1`) under that receipt:

```ts
it("tapHoldsThenShowsTheOutcome", async () => {
  f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
  const tap = flow.answer(version, "1", null, "screen");
  expect(flow.strip.get()).toEqual({ text: "Answered 1 \u00B7 ares-pipeline \u00B7 Undo", undoable: true, tone: "neutral", target: "qna:2b3b5c56de32", untilMs: null, holdId: null });
  expect([...flow.marks.get().sending]).toEqual(["qna:2b3b5c56de32"]);              // at once, before any answer
  expect(await tap).toEqual({ type: "held", holdId: H });
  expect(sentBody(0)).toEqual({ answer_id: A, choice: "1", condition: null, display_digest: "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a",
    given_at: "2026-11-07T22:20:05.000Z", hold_ms: 3000, outbox: false, path: "screen" });
  expect(flow.strip.get()).toMatchObject({ undoable: true, untilMs: T0 + 3000, holdId: H });
  const recorded = { state: "recorded", code: null, text: "\u2713 Recorded", at: "2026-11-07T22:20:09.000Z" };
  flow.itemsChanged([withAnswer(item("c17-poll", { stream: null, state: "answered" }), recorded)], null);
  expect(flow.strip.get()).toMatchObject({ text: "\u2713 Recorded", undoable: false, tone: "success", untilMs: T0 + 2000 });
  expect(flow.marks.get().sending.size).toBe(0);
  await clock.advance(2000); flow.tick(clock.now());
  expect(flow.strip.get()).toBeNull();
});
it("theDigestSentIsTheShownVersionsNotTheNewerSnapshots", async () => {
  const newer = item("c17-poll", { rev: 2, ask: "Write both migrations now?", display_digest: "1".repeat(64) });
  flow.itemsChanged([newer], null);                                                   // the flow has seen the newer snapshot
  f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
  await flow.answer(version, "1", null, "screen");
  expect(sentBody(0).display_digest).toBe("3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a");   // D1: what John read
  expect(sentBody(0).display_digest).not.toBe(await digestOfItem(newer));
  expect(sentBody(0).display_digest).not.toBe("1".repeat(64));                          // and never a served value sent back
});
it("eachLocalRefusalInItsOrder", async () => {
  const show = (it: Item) => new ItemCopies().show(it);
  expect(await flow.answer(show(item("d3-permission", { kind: "survey" })), "1", null, "swipe")).toEqual({ type: "refused", line: "Answer in the pane." });
  expect(await flow.answer(show(item("d3-permission")), "1", null, "swipe")).toEqual({ type: "refused", line: "Risky: answer it on the item screen." });
  expect(await flow.answer(show(item("declared-poll")), "A", null, "swipe")).toEqual({ type: "refused", line: "Risky: answer it on the item screen." });
  expect(await flow.answer(show(item("c17-positron")), "1", null, "screen")).toEqual({ type: "refused", line: "Answer in the pane." });
  flow.close();
  expect(await flow.answer(version, "1", null, "screen")).toEqual({ type: "refused", line: "This device was revoked." });
  expect(f.requests).toEqual([]);
});
it("offlineARiskyAnswerIsRefusedAtTheTapAndNothingIsKept", async () => {
  offline = true;
  for (const [name, key] of [["d3-permission", "1"], ["declared-poll", "A"]] as const)
    expect(await flow.answer(new ItemCopies().show(item(name)), key, null, "screen")).toEqual({ type: "refused", line: "Offline: answer it when hera is reachable." });
  const fetched = { ...item("c17-poll"), positron: true };                              // a Positron item's fetched copy, routine
  expect(await flow.answer(new ItemCopies().show(fetched), "1", null, "screen")).toMatchObject({ type: "refused" });
  expect([await outbox.all(), f.requests, flow.marks.get().queued.size]).toEqual([[], [], 0]);
  expect(await flow.answer(version, "1", null, "screen")).toEqual({ type: "queued" });  // the one answer that may wait
  expect(flow.strip.get()).toMatchObject({ text: "Queued: sends when hera answers", undoable: true, untilMs: T0 + 2000 });
  expect((await outbox.all()).map((e) => [e.id, e.given_at])).toEqual([[A, "2026-11-07T22:20:05.000Z"]]);
});
it("aLostRiskyAnswerIsUncertainAndNeverQueued", async () => {
  f.on("POST", "/v1/items/qna:9f3c0d1e2a4b/answer", { fail: true });
  const risky = new ItemCopies().show(item("d3-permission"));
  expect(await flow.answer(risky, "1", null, "screen")).toEqual({ type: "uncertain", line: "Uncertain: check the session" });
  expect(await outbox.all()).toEqual([]);
  expect([...flow.marks.get().sending]).toEqual(["qna:9f3c0d1e2a4b"]);                 // hera may hold it: a sync settles it, nothing sends it again
  expect(flow.strip.get()).toMatchObject({ text: "Uncertain: check the session", tone: "warning", undoable: false });
});
it("undoInsideTheHold", async () => {
  f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
  f.on("DELETE", "/v1/holds/" + H, { status: 200, json: { hold_id: H, state: "cancelled", op: "answer", target: "qna:2b3b5c56de32" } });
  await flow.answer(version, "1", null, "screen");
  expect(await flow.undo()).toEqual({ type: "undone" });
  expect([flow.strip.get(), flow.marks.get().sending.size]).toEqual([null, 0]);
  expect(await flow.undo()).toEqual({ type: "nothing" });
});
```

Translate, from `AnswerFlowTests.swift`: `theStripsTitleIsPositronItemOnlyForAWithheldPositronItem`, `tapHoldsThenShowsTheOutcome`, `undoInsideTheHold`, `undoBeforeThe202`, `riskyNeverFromASwipe`, `alreadyAnsweredNamesTheWinner`, `digestNeedsNoItem`; from `AnswerFlowContractTests.swift`: `theSettingVoiceOverAndTheConnectionReachEveryWrite` (VoiceOver's place is `double_hold`'s, through `holdMs`), `eachLocalRefusalInItsOrder`, `offlineOnlyARoutineAnswerThatIsNotPositronsWaits`, `aLostAnswerThatMayNotWaitIsUncertain`, `aLostUncertainAnswerTakesNoOtherDevicesHold`, `anUndoneLostDigestTakesNoHoldWhileAnotherDigestAwaitsItsReply`, `aLostLiveAnswerKeepsItsWriteUnderTheQueuedStrip`, `aSecondAnswerToAnItemOnItsWayIsRefused`, `theLineShowsAtOnceThenTheReceiptAndItsDueTime`, `eachFinalReceiptShowsForTwoSecondsInItsTone`, `anOutcomeWaitsBehindANewerUndo`, `holdsThatEndSettleTheirWrites`, `aHoldThatEndsBeforeIts202StillSettles`, `undoTakesBackTheNewestWriteWhileItCan`, `tooLateToUndoShowsHerasLine`, `undoTakesAQueuedAnswerOutOfTheOutboxWhileItsStripShows`, `theStripsUndoIsFoundByItsHoldsId`, `aRefusedUndoSettlesTheWriteByHerasAnswer`, `aWriteSettlesOnceWhicheverWordComesFirst`, `anEarlyEndSettlesAWriteWhoseUndoWaitsForIts202`, `aSecondUndoWhileOneIsUnderWayUndoesNothingOlder`, `aSettledWriteTakesItsUndoStripWithIt`, `aQueuedAnswerTheStoreKeepsKeepsItsUndo`, `anAnswerTakenBackOnItsWayThatTheStoreKeepsStillWaits`, `anUndoBeforeA202WhoseRequestIsLostWaitsForASync`, `aLostUndoIsDroppedOnlyByASyncAMinuteAfterItsRequest`, `aTwoHundredTheDeviceCannotReadSettlesUncertain`, `anUndoBeforeA202ThatCannotBeReadWaitsForASync`, `aHoldReportedWhileTheCallIsOutIsUndoneOnceTheUndoWaits`, `aHoldReportedWhileTheCallIsOutUndoesNothingElse`, `theDevicesOwnEarlierHoldIsNeverTakenForALaterAnswer`, `aCancelledEndLetsGoOfTheHoldKeptForAnAnswerWhileItsCallIsOut`, `theFlowCarriesTheBarsLineForEachItemOnItsWay`, `theHoldAndTheStripsLines`, `aReplayedAnswerWhoseHoldIsGoneSettlesByItsReceipt`; from `SettledAnswerContractTests.swift` its six less `theFakeSendsAStewardsAnswerAndAppliesItAtTheNextTick` (the fake's own); from `DeclaredShapesContractTests.swift`: `aCardAnsweredInThePaneDuringTheHoldDropsTheAnswer`, `anUndoAfterAWithdrawalFindsNothingToUndo`; `DeclaredPollContractTests.aLabelNotSentComesBackOpenAndAnUncertainOneOffersNoAnswer`; `PermissionDialogContractTests.yArmsTheYesAndOnlyTheScreenAnswers` (the flow's half).

- [ ] **Step 2: Run** `npm test -- test/core/item/answerFlow.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `answerFlow.ts`** to "The tap, in order", "What comes back" and "Undo", and to the Swift file's comments for the cases the translated tests name. Each write on its way is tracked by itself, so that one write on an item never settles another's. `marks` and `strip` are each set whole, once for a change.

- [ ] **Step 4: Run.** PASS; `npm test` (F3's `digest-read` scan and Task 1's `shown-cast` scan pass).

- [ ] **Step 5: Ledger**: `AnswerFlowTests.swift`, `AnswerFlowContractTests.swift`: `part`, naming what Tasks 17 and 18 take and what W3 owes (every test of a chat message in the outbox, and `aTrackedWriteIsUndoneAndItsCancelRuns`). `SettledAnswerContractTests.swift`: `done`, with the fake's own test noted as without a counterpart.

- [ ] **Step 6: Commit**: subject `web: the answer flow: the shown version's digest, the strip at the tap, the hold and its Undo, the lost 202`; paths `web/src/core/item/answerFlow.ts web/test/core/item/answerFlow.test.ts web/test/PORT-LEDGER.md`.

### Task 17: The outbox's flush under its lock, and the review of old answers (7.5, 7.8)

**Files:**
- Modify: `src/core/item/answerFlow.ts`
- Test: `test/core/item/flowOutbox.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `AnswerFlow.flush` and the review's send and discard, for answers.

**Interfaces:**
- Consumes: Task 16's `AnswerFlow`; `Outbox`, `OutboxEntry`, `OUTBOX_WINDOW_MS` (Task 14); `LockPort`, `LOCK_OUTBOX` (Task 15); `TestLocks` (Task 15); `answer` (Task 2).
- Produces, on `AnswerFlow`: `flush(): Promise<void>`; `review(): Promise<OutboxEntry[]>` (the answers waiting for John, oldest first); `sendReviewed(id: string): Promise<FlowResult>`; `discardReviewed(id: string): Promise<void>`; `refreshQueued(): Promise<void>` (reads the outbox again into `marks`: the items queued, the counts not sent by run, and each waiting answer's review line, `Answer {key}, given {HH:MM} offline`).

**The flush.** It runs under `locks.request(LOCK_OUTBOX, { mode: "exclusive" }, ...)`, waiting for the lock, so that two tabs flush one after the other and never together. Holding the lock, it reads `outbox.due(now)` afresh and, for each entry, oldest first: reads the entry again and passes over one that has gone; builds the answer's body from the entry (its `id`, `key`, `condition`, `digest`, `given_at`, `hold_ms`, `path`, and `outbox` true), signs and sends it then, and never before; on a 202 removes the entry, tracks the write as Task 16 tracks one, and shows `Sending {key}, given {HH:MM} offline` unless a newer write's Undo strip is showing. A refusal that is the item's own (409 `already_answered`, `item_changed`, `labels_differ`; 404 `not_found`; 422 of the item) removes the entry, shows hera's line, and the flush goes on. A refusal for its target's scope (503 `host_unreachable`, `target_paused`, `router_drift`) keeps the entry and passes over the entries of that host, session or path for this flush. Any other failure (no answer, 401, 429, 5xx) keeps every entry and ends the flush; a 429's `retry_after_s` is waited out before the next. Entries outside the window are not sent: they are the review's. `sendReviewed` sends one such entry on John's tap, under the same lock and the same rules; `discardReviewed` removes it, and its item can be answered again. Each of the three ends by `refreshQueued()`.

- [ ] **Step 1: Write the failing tests.** With Task 16's fixtures, and `tab()` a flow of its own over the same database, the same `TestLocks` (a port each) and the same `ScriptedFetch`:

```ts
it("twoTabsThatFlushTogetherSendEachEntryOnce", async () => {
  const a = tab(), b = tab();
  offline = true;
  expect(await a.answer(version, "1", null, "screen")).toEqual({ type: "queued" });
  await b.start();
  expect([...b.marks.get().queued]).toEqual(["qna:2b3b5c56de32"]);                    // the second tab reads the one database
  offline = false;
  f.on("POST", ANSWER, { status: 202, json: { ...ACCEPTED, replayed: false } });
  await Promise.all([a.flush(), b.flush(), a.flush()]);
  const posts = f.requests.filter((r) => r.method === "POST" && r.path === ANSWER);
  expect(posts.length).toBe(1);
  expect(JSON.parse(new TextDecoder().decode(posts[0]!.body))).toMatchObject({ answer_id: A, outbox: true, given_at: "2026-11-07T22:20:05.000Z" });
  expect(await outbox.all()).toEqual([]);
});
it("aLostAnswerGoesAgainUnderTheSameAnswerIdAndGivenAt", async () => {
  f.on("POST", ANSWER, { fail: true });                                                // the 202 is lost on its way back
  expect(await flow.answer(version, "1", null, "screen")).toEqual({ type: "queued" });
  await clock.advance(5_000);
  f.on("POST", ANSWER, { status: 202, json: { ...ACCEPTED, replayed: true } });
  await flow.flush();
  const [first, second] = [sentBody(0), sentBody(1)];
  expect([second.answer_id, second.given_at, second.display_digest, second.choice, second.path]).toEqual([first.answer_id, first.given_at, first.display_digest, "1", "screen"]);
  expect([first.outbox, second.outbox]).toEqual([false, true]);
  expect(f.requests[1]!.headers["signature-input"]).not.toBe(f.requests[0]!.headers["signature-input"]);   // signed afresh, 5 s later
  expect(flow.strip.get()!.text).toBe("Sending 1, given 22:20 offline");
});
it("anOldAnswerGoesOnlyOnJohnsTap", async () => {
  offline = true; await flow.answer(version, "1", null, "screen"); offline = false;
  await clock.advance(OUTBOX_WINDOW_MS);
  f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
  await flow.flush();
  expect(f.requests).toEqual([]);                                                     // 600 s old: it does not go by itself
  expect(flow.marks.get().notSent).toEqual({ blocking: 1, rest: 0 });
  expect(flow.marks.get().reviewLines.get("qna:2b3b5c56de32")).toBe("Answer 1, given 22:20 offline");
  expect((await flow.review()).map((e) => e.id)).toEqual([A]);
  expect(await flow.sendReviewed(A)).toEqual({ type: "held", holdId: H });
  expect([f.requests.length, (await outbox.all()).length, flow.marks.get().notSent]).toEqual([1, 0, { blocking: 0, rest: 0 }]);
});
```

Translate, from `AnswerFlowTests.swift`: `lostAcceptanceReusesAnswerId`, `flushKeepsTheEntryOnAStaleClock`, `flushKeepsTheEntryWhenRateLimited`, `reopenedOutboxSendsOnce`; from `AnswerFlowContractTests.swift`: `aReopenedOutboxMarksItsItemsQueued`, `aRefusalOfTheItemRemovesItsEntryAndTheFlushGoesOn`, `anyOtherFailureKeepsEveryEntryAndEndsTheFlush`, `aSecondAnswerToAnItemWaitingForReviewNamesItsReviewLine`, `aRefusalForItsTargetPassesOverItsScopeAndTheFlushGoesOn`, `aFlushOrALateUndoLineLeavesANewerWritesUndoStripAlone`, `theFlushPassesOverAnEntryTheReviewHasOnItsWay`, `theFlushSaysWhatItSendsAndWaitsOutRetryAfter`, `anAnswerUndoneOnItsWayFromTheOutboxDoesNotWaitAgain`, `aQueuedAnswerJohnUndidNeverGoesFromTheOutbox`, `anAnswerJohnUndidIsNotSentFromTheReview`, `anOutboxAnswerJohnUndidOnItsWayIsNotSentAgain`, `anOutboxAnswerUndoneOnItsWayWhoseRequestIsLostWaitsForASync`, `anOldAnswerGoesOnlyOnJohnsTap`, `anOldAnswerJohnDiscardsNeverGoesAndItsItemCanBeAnsweredAgain`, `anAnswerEntryThatCannotBeSentLeavesTheOutbox`; `DeclaredPollContractTests.aQueuedDeclaredAnswerWaitsWithItsPath`.

- [ ] **Step 2: Run** `npm test -- test/core/item/flowOutbox.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the five methods to "The flush".

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: the rows of Task 16 updated; the message tests of the flush stay owed by W3, each by name (`aDueMessageGoesUnderItsIdAndItsHoldAndItsUndoPutsItBack`, `aDueMessageCarriesTheMessageNamedAtItsTap`, `aMessageRefusedForItselfGoesBackToItsChatAndAnyOtherFailureKeepsIt`, `textNoOpenChatTakesGoesToItsStoredDraft`, `anExpiredMessageOfAChatTheStoreHoldsAsPositronGoesBackInMemoryOnly`, `aMessageLeftInTheOutboxForAChatTheStoreHoldsAsPositronIsNeverSent`, `theFlowTakesWhatTheStoreRemovedAtEachChangeAndBeforeAFlush`).

- [ ] **Step 6: Commit**: subject `web: the outbox's flush under the lock: one tab sends an entry, a replay keeps its answer id, old answers wait for John`; paths `web/src/core/item/answerFlow.ts web/test/core/item/flowOutbox.test.ts web/test/PORT-LEDGER.md`.

### Task 18: Reply, the held Chat, and the other writes of an item (C3.3, S6.9)

**Files:**
- Modify: `src/core/item/answerFlow.ts`
- Test: `test/core/item/flowText.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** of `AnswerFlow.swift`: `reply`, `heldChat`, `sheetItem`, `sheetDraft`, `keepTyping`, `clearSheetLine`, `forgetPositronDrafts`, `write` for the ops below.

**Interfaces:**
- Consumes: Tasks 16 and 17; `reply`, `heldChat`, `openChat`, `more`, `drop`, `markRead`, `markReadBatch`, `readItem` (Task 2); `replyRefusal`, `conditionRefusal`, `looksLikeCommand`, `SheetDraft`, `SheetForm` (Task 13); `replyAction`, `chatAction` (Task 4); `DraftStore` (Task 8).
- Produces, on `AnswerFlow`:

```ts
readonly sheetDrafts: Cell<ReadonlyMap<string, SheetDraft>>;
reply(shown: Shown<Item>, text: string): Promise<FlowResult>;
heldChat(shown: Shown<Item>, text: string | null, asCommand: boolean): Promise<{ result: FlowResult; chatId: string | null; asksCommand: boolean }>;
openChat(item: Item): Promise<{ type: "opened"; chatId: string } | { type: "refused"; line: string }>;     // via conductor or discussion: nothing is typed, nothing is held
write(op: WriteOp, shown: Shown<Item> | null): Promise<FlowResult>;
sheetDraft(item: Item, form: SheetForm): SheetDraft | null;
keepTyping(text: string, item: Item, form: SheetForm): void;      // a personal item's text is mirrored to the DraftStore; a Positron item's never
clearSheetLine(itemId: string): void;
forgetPositronDrafts(): void;                                     // at every purge of Positron text
export type WriteOp = { type: "read" } | { type: "noise" } | { type: "more" } | { type: "drop" } | { type: "readBatch"; ids: string[] };
```

  A Reply and a held Chat are answers to Task 16's machinery, each under its `message_id`, held, undone and settled by its receipt, with these differences (C3.3, "A Reply's and a held Chat's text in the app"): neither ever waits in the outbox, whatever the item's risk; offline, or when the call comes back with no answer, the tap is refused with `Not sent \u00B7 Send` and the text stays in the sheet's draft; it goes again under the same `message_id` only while the digest and the text are unchanged, and under a new one otherwise; an Undo, a dropped hold and a receipt `refused` put the text back as an unsent draft, and `unconfirmed`, `uncertain` and `recorded` do not. A text is judged first by `replyRefusal`. A `no-then-chat` text that `looksLikeCommand` goes with `as_command` false first; hera's 422 `confirm_command` comes back as `asksCommand` true, and John's Yes sends it again under the same id with `as_command` true. A steward's letter with a condition is `answer(shown, letter, condition, "screen")`, the condition judged by `conditionRefusal`: it never goes by `reply`, which refuses an item whose Reply is not enabled via `router-text` with the escape's own reason when the gateway disabled it with one, else `Needs the pane for now`. `write` holds Mark read, Not a question, More, Drop (with the shown version's digest and `confirmed` true) and a batch of notices read, each with its line of Appendix A and its Undo.

- [ ] **Step 1: Write the failing tests.** With `replyable = item("c17-poll-r6")`, `REPLY = "/v1/items/qna:2b3b5c56de32/reply"`, and `fetched` the sample `c17-positron` given `withheld` false, `ask`, `options` and `asker.title` from the sample `positron-text`, and `escapes.reply` `{ enabled: true, via: "router-text", reason: null }`:

```ts
it("aPositronDraftStaysInMemoryAndGoesAtThePurge", async () => {
  offline = true;
  expect(await flow.reply(new ItemCopies().show(fetched), "Retry on gpu-3 instead")).toEqual({ type: "refused", line: "Not sent \u00B7 Send" });
  expect(flow.sheetDraft(fetched, "reply")).toMatchObject({ text: "Retry on gpu-3 instead", positron: true, line: "Not sent \u00B7 Send" });
  flow.keepTyping("Retry on gpu-3 instead, then report", fetched, "reply");
  for (const name of STORES) for (const record of await requested(db.transaction(name).objectStore(name).getAll())) expect(JSON.stringify(record), name).not.toContain("gpu-3");
  flow.forgetPositronDrafts();
  expect(flow.sheetDraft(fetched, "reply")).toBeNull();
  // The same text on the personal item `replyable`: its draft's positron is false, the drafts store holds "Retry on gpu-3 instead" under draft:qna:2b3b5c56de32,
  // and forgetPositronDrafts() leaves it.
});
it("offlineAReplyIsNeverQueued", async () => {
  offline = true;
  expect(await flow.reply(new ItemCopies().show(replyable), "Rename the columns only.")).toEqual({ type: "refused", line: "Not sent \u00B7 Send" });
  expect([await outbox.all(), f.requests]).toEqual([[], []]);
  offline = false; f.on("POST", REPLY, { fail: true });
  expect(await flow.reply(new ItemCopies().show(replyable), "Rename the columns only.")).toEqual({ type: "refused", line: "Not sent \u00B7 Send" });
  expect(await outbox.all()).toEqual([]);                                             // a lost Reply is not queued either
  f.on("POST", REPLY, { status: 202, json: { ...ACCEPTED, op: "reply", answer_id: null, message_id: sentBody(0).message_id, replayed: true,
    receipt: { state: "held", code: "reply", text: "Replied \u00B7 ares-pipeline \u00B7 Undo", at: "2026-11-07T22:20:06.000Z" } } });
  expect((await flow.reply(new ItemCopies().show(replyable), "Rename the columns only.")).type).toBe("held");
  expect(sentBody(1).message_id).toBe(sentBody(0).message_id);                         // the same text, the same digest: the same id
  expect(sentBody(1)).not.toHaveProperty("outbox");
});
it("aStewardsConditionTravelsOnTheAnswerCall", async () => {
  const steward = new ItemCopies().show(item("steward-ready"));
  expect(await flow.reply(steward, "only on the staging lock")).toEqual({ type: "refused", line: "Needs the pane for now" });   // no Reply call carries a letter
  f.on("POST", "/v1/items/stq:ingest-steward:ingest-2/answer", { status: 202, json: { ...ACCEPTED, target: "stq:ingest-steward:ingest-2" } });
  await flow.answer(steward, "A", "only on the staging lock", "screen");
  expect(sentBody(0)).toMatchObject({ choice: "A", condition: "only on the staging lock" });
});
```

Translate the 38 tests of `ReplyFlowContractTests.swift` (the three of Task 13 now whole, with the sheet keeping the text); the 25 of `HeldChatFlowContractTests.swift`; from `AnswerFlowTests.swift`: `writesAreHeldToo`, `refusedWritesLeaveSending`; from `AnswerFlowContractTests.swift`: `eachWriteCallsItsEndpointWithItsLine` (for the five ops of `WriteOp`), `aWriteTheDeviceCannotMakeIsRefused`, `aWriteOnAnItemWithAnAnswerOnItsWayLeavesTheAnswerAlone`, `anUndoBeforeA202OfAnyWriteWhoseRequestIsLostWaitsForASync`, `aReplayedWriteWhoseHoldIsGoneOffersNoUndo`.

- [ ] **Step 2: Run** `npm test -- test/core/item/flowText.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the methods as the Swift file has them.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `ReplyFlowContractTests.swift`, `HeldChatFlowContractTests.swift`: `done`. `AnswerFlowTests.swift`, `AnswerFlowContractTests.swift`: `part`, only W3's message tests, `eachWriteCallsItsEndpointWithItsLine`'s rows for `unread`, `digest`, `undoDecision` and `done` (W3, W4, W5) and `aTrackedWriteIsUndoneAndItsCancelRuns` (W3) owed.

- [ ] **Step 6: Commit**: subject `web: Reply and the held Chat, never queued and never lost, and the item's other held writes`; paths `web/src/core/item/answerFlow.ts web/test/core/item/flowText.test.ts web/test/PORT-LEDGER.md`.

### Task 19: Positron text in memory only: the cache with epochs, the rows' paced fetch, the idle purge (C1.6, section 8)

**Files:**
- Create: `src/core/positron/textCache.ts`, `src/core/positron/rowFetch.ts`, `src/core/positron/purge.ts`
- Test: `test/core/positron/positron.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Positron/PositronTextCache.swift`, `Positron/PositronRowFetch.swift`. The idle purge is the Mac's 10 minutes, here on every device (section 8).

**Interfaces:**
- Consumes: `Item` (F7); `mergeDisplay` (Task 10); `GatewayError` (F14).
- Produces:
  - `textCache.ts`: `export class PositronTextCache { readonly epoch: number; readonly count: number; item(id: string): Item | null; store(items: readonly Item[], epoch: number): void; purge(): void }`. It keeps a copy only of a Positron item that came with its text (`withheld` false), in place of the one held unless that one's `rev` is higher, or the same with a context where the new one has none; nothing a fetch brought is kept once the epoch has moved on.
  - `rowFetch.ts`: `export const ROW_FETCH_LIMIT = 50`; `export const ROW_FETCH_PACE_MS = 2_000`; `export class VisibleFetch { due(visible: readonly Item[], loaded: ReadonlySet<string>, nowMs: number): string[] | null; rateLimited(forMs: number, nowMs: number): void }`; `export interface FetchRequest { ids: string[]; revs: ReadonlyMap<string, number>; visit: number }`; `export class PositronRowFetch { readonly visible: ReadonlySet<string>; appeared(id: string): void; disappeared(id: string): void; due(rows: readonly Item[], copies: ReadonlyMap<string, Item>, nowMs: number): FetchRequest | null; isCurrent(request: FetchRequest): boolean; received(request: FetchRequest, held: ReadonlyMap<string, Item>): Map<string, Item>; failed(request: FetchRequest, error: unknown, nowMs: number): void; forget(): void }` (a 429's `retry_after_s` is waited out).
  - `purge.ts`: `export const IDLE_PURGE_MS = 600_000`; `export class IdlePurge { constructor(nowMs: number); noteInput(nowMs: number): void; due(nowMs: number): boolean }`: `due` is true once, when 600 s have passed since the last key or pointer input, and false again until the next input.

- [ ] **Step 1: Write the failing tests.** With `fetched` as in Task 18 (id `qna:7d0e4b1c9a2f`, its ask `Retry the shard on gpu-7?`):

```ts
it("aCopyFromAFetchBegunBeforeAPurgeIsDropped", () => {
  const cache = new PositronTextCache(), before = cache.epoch;
  cache.purge();
  cache.store([fetched], before);                                  // the reply came back after the page was hidden
  expect([cache.count, cache.item(fetched.id)]).toEqual([0, null]);
  cache.store([fetched, item("c17-poll"), item("c17-positron")], cache.epoch);
  expect([cache.count, cache.item(fetched.id)!.ask]).toEqual([1, "Retry the shard on gpu-7?"]);   // a personal item and a withheld snapshot are passed over
  cache.purge();
  expect(cache.count).toBe(0);
});
it("tenIdleMinutesPurgeOnce", () => {
  const idle = new IdlePurge(T0);
  expect([idle.due(T0 + IDLE_PURGE_MS - 1), idle.due(T0 + IDLE_PURGE_MS), idle.due(T0 + IDLE_PURGE_MS + 5_000)]).toEqual([false, true, false]);
  idle.noteInput(T0 + IDLE_PURGE_MS + 6_000);
  expect([idle.due(T0 + 2 * IDLE_PURGE_MS + 5_999), idle.due(T0 + 2 * IDLE_PURGE_MS + 6_000)]).toEqual([false, true]);
});
```

Translate `PositronTests.keepsOnlyFetchedPositronCopies` and `fetchesVisibleRowsInPacedBatches`, and the 18 tests of `PositronContractTests.swift` (`heraFillsTheCacheAndTheRowsReadTheirText` over a `ScriptedFetch` that answers `GET /v1/items` with the copies).

- [ ] **Step 2: Run** `npm test -- test/core/positron/positron.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the three modules as the Swift files have them.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `PositronTests.swift`, `PositronContractTests.swift`: `done`.

- [ ] **Step 6: Commit**: subject `web: Positron text in memory only: copies by epoch, the rows' fetch at most every 2 s, the purge after ten idle minutes`; paths `web/src/core/positron/textCache.ts web/src/core/positron/rowFetch.ts web/src/core/positron/purge.ts web/test/core/positron/positron.test.ts web/test/PORT-LEDGER.md`.

### Task 20: Markdown's blocks, parsed to a typed tree (P3)

**Files:**
- Create: `src/core/markdown/blocks.ts`
- Test: `test/core/markdown/blocks.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Item/MarkdownBlocks.swift`: `MarkdownBlock`, `parse`, and the block half of `folded`. Its comments are the grammar.

**Interfaces:**
- Consumes: nothing.
- Produces: `export type MarkdownBlock = { type: "paragraph"; text: string } | { type: "heading"; level: number; text: string } | { type: "code"; text: string } | { type: "bullet"; text: string } | { type: "quote"; text: string } | { type: "rule" } | { type: "table"; header: string[]; rows: string[][] }`; `parseBlocks(text: string): MarkdownBlock[]`; `foldedLines(text: string): string[]` (a text's blocks run together, one line each, as `MarkdownBlocks.folded` joins them; W3 folds a chat's long message with it).

- [ ] **Step 1: Write the failing tests.** Translate `ItemTextTests.markdownBlocks`; from `ItemTextContractTests.swift` the 27 tests from `nothingWrittenIsNoBlocks` to `aTextOfFortyThousandLinesReadsWhole` (`aBlockIsEquatableAndSendable` has no counterpart), and `aFoldedMarkdownTextRunsItsBlocksTogetherOneLineEach`; the 11 of `MarkdownTableTests.swift`. And, as given:

```ts
it("markup is text to the block parser", () => {
  for (const hostile of ["<img src=x onerror=alert(1)>", "<script>alert(1)</script>", "<a href=\"javascript:alert(1)\">x</a>", "<!-- --><iframe srcdoc=x>"])
    expect(parseBlocks(hostile), hostile).toEqual([{ type: "paragraph", text: hostile }]);
});
it("everyCodePointOfATextSurvivesInOneOfItsBlocks", () => {
  // The Swift test's corpus, and these: a text of every code point from U+0000 to U+2FFF that is no surrogate, in lines of 64;
  // "\u2028a\u2029b\u0085c"; a lone "\r". For each: every code point that is not a line feed, not a block's mark and not a fence line's
  // is found in the text of some block, in order. And a tree holds no type but the seven of MarkdownBlock.
});
```

- [ ] **Step 2: Run** `npm test -- test/core/markdown/blocks.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `blocks.ts`** rule for rule from the Swift file. Lines end at LF alone; a mark is read by code point from the first character of a line.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `MarkdownTableTests.swift`: `done`. `ItemTextTests.swift`: `done`. `ItemTextContractTests.swift`: `part`, the four link and inline tests Task 21's.

- [ ] **Step 6: Commit**: subject `web: Markdown's blocks as a typed tree, with markup read as text`; paths `web/src/core/markdown/blocks.ts web/test/core/markdown/blocks.test.ts web/test/PORT-LEDGER.md`.

### Task 21: Inline Markdown's small subset, and the one place a link's address is set (P3, E14)

**Files:**
- Create: `src/core/markdown/inline.ts`, `src/core/markdown/links.ts`
- Create: `test/fixtures/inline.json`, `test/fixtures/links.json`
- Test: `test/core/markdown/inline.test.ts`, `test/core/markdown/links.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** nothing for the inline parser, which natively was Apple's (`MarkdownBlocks.swift:73-85`); `MarkdownBlocks.opens` for the link rule, made stricter by P3.

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `inline.ts`: `export type InlineSpan = { type: "text"; text: string } | { type: "code"; text: string } | { type: "strong"; children: InlineSpan[] } | { type: "em"; children: InlineSpan[] } | { type: "link"; dest: string; children: InlineSpan[] }`; `parseInline(text: string): InlineSpan[]`; `inlineText(spans: readonly InlineSpan[]): string` (the text a reader sees: each text and code span's text, a link's children's); `export const INLINE_DEPTH = 8`.
  - `links.ts`: `export interface LinkTarget { href: string; host: string }`; `linkTarget(dest: string, ownOrigin: string): LinkTarget | null`; `setLinkTarget(anchor: { href: string; target: string; rel: string }, target: LinkTarget): void` (sets `href` to `target.href`, `target` to `_blank`, `rel` to `noopener noreferrer`): the one function of `src/` that assigns an `href` (F3's scan, Task 1's scan).

**The inline grammar** (E14: code spans, strong, emphasis, links, autolinks in angle brackets, backslash escapes; nothing else is syntax). The text is read left to right by code point, and at each place the first of these that applies is taken:
1. **Escape.** A backslash before one of `` \ ` * _ [ ] ( ) < > ! `` gives that character as text. Any other backslash is text.
2. **Code.** A run of `n` backticks opens a code span when a later run of exactly `n` backticks stands in the same text; the span's text is what lies between, verbatim, less one space at each end when it has one at both and is not all spaces. With no such run the backticks are text.
3. **Autolink.** `<`, the eight characters `https://`, one or more characters none of which is white space, `<` or `>`, then `>`: a link whose `dest` and whose one text child are the address. Any other `<` is text.
4. **Link.** `[`, a label up to the `]` that matches it (brackets count; an escape and a code span are passed over), then at once `(`, a destination of one or more characters with no white space and no `(`, and `)`: a link with that `dest`, its children the label parsed by this grammar with rule 4 off. A `!` directly before such a link is dropped: an image is a link and is never fetched. Anything else leaves the `[` as text.
5. **Strong and emphasis.** A maximal run of `*`, or of `_`, of length 2 is the strong delimiter and of length 1 the emphasis delimiter; a longer run is text. A run opens when a character that is not white space follows it, and, for `_`, when no letter or digit stands before it. Its closer is the next run of the same character and length that a character that is not white space precedes, that, for `_`, no letter or digit follows, and that leaves the content between them not empty; the search passes over escapes and code spans. With no closer the run is text. The content is parsed by this grammar.
6. Everything else is text. Adjacent text is one span; an empty text is `[]`. There is no HTML, no entity, no line break syntax, no bare address made a link, no reference, no footnote.

Strong, emphasis and labels nest at most `INLINE_DEPTH` deep; deeper, their marks are text. A search for a closer that fails is remembered for its delimiter and its range, so that a text of marks with no closers is read in time linear in its length.

**The link rule** (`linkTarget`), every clause needed: `dest` begins with exactly the eight characters `https://`; it holds no white space (`\p{White_Space}`), no control (`\p{Cc}`), no format character (`\p{Cf}`) and no backslash; `new URL(dest)` does not throw; the result's `protocol` is `https:`, its `hostname` is not empty, its `username` and `password` are empty; and its `origin` is not `ownOrigin`. The target is `{ href: url.href, host: url.host }`. A link the rule refuses is drawn as its text (`inlineText` of its children).

`test/fixtures/inline.json` is an array of `{"name", "input", "spans"}`, a span written `{"text": "..."}`, `{"code": "..."}`, `{"strong": [...]}`, `{"em": [...]}` or `{"link": "<dest>", "children": [...]}`; the file is ASCII, with `\u` escapes. Its rows, input then spans (`T`, `C`, `S`, `E`, `L` for the five; inputs as JavaScript string literals):

| # | Input | Spans |
|---|---|---|
| 1 | `""` | none |
| 2 | `"plain words"` | T`plain words` |
| 3 | `"a *b* c"` | T`a `, E[T`b`], T` c` |
| 4 | `"a **b** c"` | T`a `, S[T`b`], T` c` |
| 5 | `"_b_ and __c__"` | E[T`b`], T` and `, S[T`c`] |
| 6 | `"snake_case_name"` | T`snake_case_name` |
| 7 | `"2 * 3 * 4"` | T`2 * 3 * 4` |
| 8 | `"**bold *and em* inside**"` | S[T`bold `, E[T`and em`], T` inside`] |
| 9 | `"*a **b** c*"` | E[T`a `, S[T`b`], T` c`] |
| 10 | `"*unclosed"` | T`*unclosed` |
| 11 | `"***both***"` | T`***both***` |
| 12 | `"**"` | T`**` |
| 13 | ``"use `ls -la` now"`` | T`use `, C`ls -la`, T` now` |
| 14 | ``"``a ` b``"`` | C``a ` b`` |
| 15 | ``"` a `"`` | C`a` |
| 16 | ``"`unclosed"`` | T`` `unclosed `` |
| 17 | ``"`*not em*`"`` | C`*not em*` |
| 18 | `"\\*not em\\*"` | T`*not em*` |
| 19 | `"a \\ b \\q"` | T`a \ b \q` |
| 20 | `"[docs](https://example.com/a)"` | L`https://example.com/a`[T`docs`] |
| 21 | `"[**bold** link](https://example.com)"` | L`https://example.com`[S[T`bold`], T` link`] |
| 22 | `"[x](javascript:alert)"` | L`javascript:alert`[T`x`] (the parser names it; `linkTarget` refuses it) |
| 23 | `"[x](javascript:alert(1))"` | T`[x](javascript:alert(1))` |
| 24 | `"[a](https://example.com/b c)"` | T`[a](https://example.com/b c)` |
| 25 | `"[empty]()"` | T`[empty]()` |
| 26 | `"\\[not](https://example.com)"` | T`[not](https://example.com)` |
| 27 | `"![diagram](https://example.com/d.png)"` | L`https://example.com/d.png`[T`diagram`] |
| 28 | `"[outer [inner](https://a.example)](https://b.example)"` | L`https://b.example`[T`outer [inner](https://a.example)`] |
| 29 | `"<https://example.com/x?y=1>"` | L`https://example.com/x?y=1`[T`https://example.com/x?y=1`] |
| 30 | `"<http://example.com>"` | T`<http://example.com>` |
| 31 | `"<script>alert(1)</script>"` | T`<script>alert(1)</script>` |
| 32 | `"<img src=x onerror=alert(1)>"` | T`<img src=x onerror=alert(1)>` |
| 33 | `"&lt;b&gt; &amp;"` | T`&lt;b&gt; &amp;` |
| 34 | `"https://example.com bare"` | T`https://example.com bare` |
| 35 | `"line one\nline *two*"` | T`line one\nline `, E[T`two`] |
| 36 | `"caf\u00e9 *\u00e9t\u00e9* \u{1F642}"` | T`caf\u00e9 `, E[T`\u00e9t\u00e9`], T` \u{1F642}` |

In rows 13 to 17 a cell that holds a backtick is wrapped in doubled backticks with a space of padding, which is no part of the value. Row 14's input is two backticks, `a`, a space, one backtick, a space, `b` and two backticks, and its code span's text is the five characters between them. Row 15's input is a backtick, a space, `a`, a space and a backtick, and its code span's text is `a`. Row 16's input and its one text span are both a backtick followed by `unclosed`.

`test/fixtures/links.json` is an array of `{"dest", "target"}`, `target` `null` or `{"href", "host"}`, judged with `ownOrigin` `https://inbox.vulcan.lan`. Accepted: `https://example.com/a?b=c#d` (the same `href`, host `example.com`); `https://EXAMPLE.com` (`https://example.com/`, `example.com`); `https://example.com:8443/x` (host `example.com:8443`); `https://\u043f\u0440\u0438\u043c\u0435\u0440.\u0440\u0444/` (`https://xn--e1afmkfd.xn--p1ai/`, `xn--e1afmkfd.xn--p1ai`); `https://inbox-dev.vulcan.lan/stream` (another origin than the page's own). Refused, `target` `null`, each a row: `http://example.com/`; `javascript:alert(1)`; `JaVaScRiPt:alert(1)`; `HTTPS://example.com/`; `data:text/html,<script>alert(1)</script>`; `blob:https://example.com/0f8e5a52`; `vbscript:x`; `file:///etc/passwd`; `mailto:john@example.com`; `ftp://example.com/`; ` https://example.com` (a leading space); `https://example.com/a b`; `\tjavascript:alert(1)`; `java\nscript:alert(1)`; `\u0000javascript:alert(1)`; `https://exa\u0000mple.com/`; `\u200bhttps://example.com/`; `https://example.com/\u202e`; `https://user:pass@example.com/`; `https://user@example.com/`; `https://example.com\\@evil.example/`; `https:/example.com`; `https:\\\\example.com`; `https://`; `//example.com/x`; `/v1/items`; `#top`; the empty string; and the page's own origin in four forms: `https://inbox.vulcan.lan/stream`, `https://INBOX.vulcan.lan/pair#day6-mTEWr8OgGabwfPAjg`, `https://inbox.vulcan.lan:443/v1/sync`, `https://inbox.vulcan.lan`.

- [ ] **Step 1: Write the two fixtures and the failing tests.**

```ts
it("the inline vectors", () => {
  const rows = JSON.parse(readText("test/fixtures/inline.json")) as { name: string; input: string; spans: unknown[] }[];
  expect(rows.length).toBe(36);
  for (const row of rows) expect(parseInline(row.input).map(written), row.name).toEqual(row.spans);     // written(): a span in the fixture's form
});
it("noInputYieldsASpanOutsideTheFiveKinds", () => {
  // 20,000 texts of 0 to 40 characters drawn, by a generator seeded with 1, from the alphabet  \ ` * _ [ ] ( ) < > ! a b 1 . / : space LF
  // and the words https:// and javascript: . For each: every span, at every depth, has one of the five types and no key but its own;
  // the depth is at most INLINE_DEPTH; every link's dest holds no white space; and inlineText(parseInline(t)) has each letter, digit and
  // space of t that no escape, mark or destination consumed, in order (in particular it is never longer than t).
});
it("a text of marks with no closers is read in linear time", () => {
  for (const unit of ["*a ", "_a ", "[a ", "`a ", "**a ", "<a ", "\\"]) {
    const text = unit.repeat(20_000), started = performance.now();
    expect(inlineText(parseInline(text)).length, unit).toBeLessThanOrEqual(text.length);
    expect(performance.now() - started, unit).toBeLessThan(1_000);
  }
});
```

`links.test.ts`:

```ts
it("everyHostileLinkIsRefusedAndDrawnAsItsText", () => {
  const rows = JSON.parse(readText("test/fixtures/links.json")) as { dest: string; target: LinkTarget | null }[];
  expect([rows.length, rows.filter((r) => r.target === null).length]).toEqual([37, 32]);
  for (const row of rows) expect(linkTarget(row.dest, "https://inbox.vulcan.lan"), JSON.stringify(row.dest)).toEqual(row.target);
  expect(linkTarget("https://inbox-dev.vulcan.lan/stream", "https://inbox-dev.vulcan.lan")).toBeNull();   // the own origin is whatever the page's is
  expect(linkTarget("http://127.0.0.1:7444/stream", "http://127.0.0.1:7444")).toBeNull();
});
it("the one place an address is set", () => {
  const anchor = { href: "", target: "", rel: "" };
  setLinkTarget(anchor, linkTarget("https://example.com/a", "https://inbox.vulcan.lan")!);
  expect(anchor).toEqual({ href: "https://example.com/a", target: "_blank", rel: "noopener noreferrer" });
});
```

Translate, from `ItemTextContractTests.swift`: `anHttpsLinkInAContextStaysALink`, `noOtherLinkInAContextIsALinkAndItsWordsStay`, `theLinkRuleIsHttpsWithAHostAndNothingElse` and `theInlineMarkdownKeepsItsEmphasisAndCode`, each on `parseInline` and `linkTarget`.

- [ ] **Step 2: Run** `npm test -- test/core/markdown`. Expected: the two new files FAIL.

- [ ] **Step 3: Implement** the two modules to "The inline grammar" and "The link rule".

- [ ] **Step 4: Run.** PASS; `npm test` (F3's `href` scan passes: the one assignment is in `links.ts`).

- [ ] **Step 5: Ledger**: `ItemTextContractTests.swift`: `done`, the note saying that the inline parser has no Swift source and that its vectors are `test/fixtures/inline.json`.

- [ ] **Step 6: Commit**: subject `web: inline Markdown's six rules on a vector table, and https links to other origins set in one function`; paths `web/src/core/markdown/inline.ts web/src/core/markdown/links.ts web/test/fixtures/inline.json web/test/fixtures/links.json web/test/core/markdown/inline.test.ts web/test/core/markdown/links.test.ts web/test/PORT-LEDGER.md`.

### Task 22: One session for a pairing: the stream fed by the sync, the item read whole, the tag resolved, the purge (7.3, 7.4, D14, P9)

**Files:**
- Create: `src/core/app/session.ts`, `src/ports.ts`
- Modify: `src/core/app/inboxApp.ts`, `src/main.tsx`
- Test: `test/core/app/session.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** of `App/InboxApp.swift`: `refresh`, `whole`, the links, the swipes' log, the purge, presence and the tick, for the stream and the item.

**Interfaces:**
- Consumes: everything above; `InboxApp`, `AppEnv` (F20); `SyncChange`, `SyncState`, `Connection` (F17, Task 1); `Cache`, `CacheSnapshot`, `SettingsStore`, `Settings` (F13); `GatewayClient` (F14).
- Produces:
  - `session.ts`:

```ts
export interface SessionDeps { db: IDBDatabase; client: Pick<GatewayClient, "call">; cache: Cache; settings: SettingsStore; locks: LockPort;
  channel: ChannelPort; deviceId: string; timeZone: string; now: () => number }
export type OpenResult = { type: "item"; id: string; tag: string } | { type: "noItem" } | { type: "offline" };
export class InboxSession {
  constructor(deps: SessionDeps);
  readonly stream: StreamModel;
  readonly flow: AnswerFlow;
  readonly timing: TimingLog;
  readonly local: Cell<LocalState>;                        // the flow's marks and the opened marks, as the stream last took them
  readonly settings: Cell<Settings>;
  readonly fullSwipe: Cell<boolean>;                       // fullSwipeEnabled(settings, the log's records), read again after each swipe answer and correction
  readonly rowCopies: Cell<ReadonlyMap<string, Item>>;     // the Positron copies of the rows on screen, memory only
  readonly line: Cell<string | null>;                      // the stream's passing line, shown for 2 s
  readonly purges: Cell<number>;                           // counts the purges: a screen that holds Positron text drops it when this moves
  start(snapshot: CacheSnapshot): Promise<void>;
  changed(change: SyncChange): Promise<void>;
  connectionChanged(state: SyncState["name"], connection: Connection): void;
  stored(id: string): Item | null;                         // the newest snapshot seen of the item, in the stream or out of it
  whole(id: string): Promise<{ item: Item | null; live: boolean }>;
  resolveTag(tag: string): Promise<OpenResult>;
  tagOf(id: string): Promise<string | null>;
  markOpened(id: string): Promise<void>;
  rowAppeared(id: string): void;
  rowDisappeared(id: string): void;
  swipeAnswer(shown: Shown<Item>, key: string, full: boolean): Promise<FlowResult>;
  saveSettings(next: Settings): Promise<void>;
  setVisible(visible: boolean): void;
  inputNoted(): void;                                      // a key or a pointer: presence's touch, and the idle purge's clock
  tick(nowMs: number): void;                               // once a second while visible
  purge(): void;
  close(): Promise<void>;
}
```

  - `InboxApp` gains `readonly session: Cell<InboxSession | null>`, and `AppEnv` gains `locks: LockPort` and `channel: ChannelPort`.
  - `src/ports.ts`, the browser's side of core's ports, the one file outside `src/ui` that touches `navigator` for them: `browserLocks(): LockPort` (over `navigator.locks.request`; where the browser has no Web Locks, a port that grants every request at once, which S1's result says is never used); `browserChannel(): ChannelPort` (one `BroadcastChannel(CHANNEL_NAME)`); `copyText(text: string): Promise<boolean>` (`navigator.clipboard.writeText`, `false` when it rejects).

**What the session does.**
- **The stream's items.** The session keeps, in memory, the snapshot of every item of the unread stream (from the cache at `start`, then from each change's `snapshots`), and the newest snapshot of the last 200 items that left it. After `start` and each `changed` it calls `stream.update` with the stream's items and those of `stream.awaitingReturn`, the counts and the health it last heard, and `local`; then `flow.itemsChanged(snapshots of flow.itemsToWatch and of every item in sending, serverTime)` and `flow.holdsChanged(change.holds, serverTime)`. The stream is never updated before a first sync ends on an empty cache (7.4: no empty-stream line before a sync).
- **Offline** is every sync state but `live`: `flow`'s `offline()` reads it. On each change to `live`, and after each change applied while live and visible, the session calls `flow.flush()`.
- **`whole(id)`** is `GET /v1/items/{id}`: a personal item's answer is returned; a Positron item's goes into the text cache under the epoch read before the call and is returned from there, or `null` when a purge came between. `live` says whether the state was `live` when it came. A 404 gives `null`; a 429 is tried again once its `retry_after_s` has passed, while the caller still waits; any other failure gives `null` with `live` false.
- **`resolveTag(tag)`** (D14), in this order: a tag out of form, `noItem`, with no request; an item in memory or in the cache with that tag, `item`; else `GET /v1/items?tag=`: its item, kept in memory as a snapshot (it is the withheld form for a Positron item, E27), `item`; 404, `noItem`; any other failure, `offline`. The caller shows `No item for that link.` or `Offline: that item opens when hera answers.` through `line`, over the stream.
- **The rows' Positron text.** `rowAppeared` and `rowDisappeared` feed `PositronRowFetch`; `tick` asks it what is due while the state is `live` and the page visible, fetches with `GET /v1/items?ids=`, stores what came under its epoch, and sets `rowCopies`.
- **A swipe's answer** is `flow.answer(shown, key, null, "swipe", id)` under an id the session makes; when the result is not a refusal the log's `swipeAnswered(item, key, full)` is written. An Undo of that answer within its hold is a correction of it (`timing.corrected`).
- **The purge** (section 8; C1.6): `purge()` empties the text cache (a new epoch), forgets the row fetch's visit, calls `flow.forgetPositronDrafts()`, replaces the strip's text when it holds a Positron title, sets `rowCopies` to an empty map and moves `purges` on. It runs when the page is hidden (`setVisible(false)`), on `pagehide` and `freeze` (the page calls `purge()`), when `tick` finds `IdlePurge.due`, and at `close()`.
- **Presence**: `setVisible` and `inputNoted` drive a `PresenceVoice` whose `send` is `POST /v1/presence`.
- **`tick`** also calls `flow.tick`, `stream.expireFilter` and ends `line` after its 2 s.
- **`close()`**, at a revocation and before a replacing pairing's commit: `flow.close()`, the purge, the voice stopped. The stores are wiped by the foundation's own path.

`InboxApp` makes a session where F20 makes its engine (an active key at the start, and `onPaired`), hands the engine's `onChange` to `session.changed` after its own cells, mirrors the engine's state to `connectionChanged`, and closes the session where it ends the client.

- [ ] **Step 1: Write the failing tests**, each over a fresh database, a `ScriptedFetch`, a `TestClock`, `TestLocks` and `TestChannel`:

```ts
it("noStoreHoldsPositronTextAfterEveryFlowOfThisPlan", async () => {
  // The sync brings c17-positron (withheld) and c17-poll. Then, with the session live: the row appears and GET /v1/items?ids=qna:7d0e4b1c9a2f
  // answers the fetched copy (title "pos-train", ask "Retry the shard on gpu-7?", options "Retry" and "Skip", a context "SHARD CONTEXT WORDS");
  // session.whole("qna:7d0e4b1c9a2f") answers the same with its context; markOpened; the log's opened and closed for it; an answer "1" by path
  // "screen" while offline (refused); a Reply typed and kept (keepTyping) and refused offline; an answer to c17-poll queued offline.
  // Then every record of every one of the nine stores, as JSON: none holds "pos-train", "Retry", "Skip", "gpu-7" or "SHARD".
  // session.purge(): rowCopies is empty, whole()'s copy is gone (the text cache counts 0), flow.sheetDraft for it is null.
});
it("aTagThePageDoesNotHoldIsReadFromHera", async () => {
  // c17-poll is in the cache: resolveTag("2805c8d5d9dfcc11") is { type: "item", id: "qna:2b3b5c56de32", tag: "2805c8d5d9dfcc11" }, with no request.
  // GET /v1/items answers { item: <c17-steward's snapshot> } for the query "tag=9c2d4e6f8a0b1c3d": { type: "item", id: "stq:nix-steward:nix-4", tag: "9c2d4e6f8a0b1c3d" },
  // and session.stored("stq:nix-steward:nix-4") is that snapshot. 404 unknown_tag: { type: "noItem" }. { fail: true }: { type: "offline" }.
  // resolveTag("Shall I pin?") is { type: "noItem" } with no request.
});
it("thePositronScreenIsTitledPositronItemAndItsStateHoldsItsIdAlone", () => {
  expect(pageTitle(9, true)).toBe("Positron item");
  expect(navigationTitle(fetched)).toBe("Positron item");                              // its text fetched or not
  expect(cleanHistoryState({ v: 1, item_id: "qna:7d0e4b1c9a2f", title: "pos-train", ask: "Retry the shard on gpu-7?" })).toEqual({ v: 1, item_id: "qna:7d0e4b1c9a2f" });
});
it("aRowResolvedElsewhereKeepsItsReasonForTheScreen", async () => {
  // Live with c17-poll in the stream; a frame brings it with stream null and reason.text "Answered in the pane: 2":
  // the stream's departedSince(...) names it, and session.stored("qna:2b3b5c56de32")!.reason!.text is "Answered in the pane: 2".
});
```

Translate, from `InboxAppTests.swift`: `foregroundSyncsAndLinksFindTheirItems` (the link by tag), `backgroundForgetsPositronAndReportsAbsence`, `wholeItemsKeepPositronTextOutOfTheStore`, `undoingAFullSwipeCountsAsACorrection`, `queuedAnswersGoWhenASyncSucceeds`; from `InboxAppContractTests.swift`: `settingsAreKeptAndVoiceOverDoublesTheHold` (as `double_hold`), `aChangeTheLiveLoopReportsSendsTheOutboxsDueAnswers`, `aChangeAppliedWhileNotInFrontFlushesNothing`, `aForegroundSendsTheOutboxsDueAnswersBeforeItEnds`, `anOldOutboxAnswerHeadsItsRunAndWaitsForReview`, `anAnswerRefusedForItsHostWaitsForTheNextForeground`, `anUndoneAnswerWhoseCallWasLostEndsWhenASyncAMinuteOnShowsHeraNeverHadIt`, `anUndoneAnswerWhoseCallWasLostWaitsForTheLastPageOfACatchUp`, `anUndoGivenBeforeTheReplyToAnAcceptedAnswerWasLostDeletesItsHoldByTheItem`, `anUndoGivenBeforeTheReplyToAnAcceptedAnswerWasLostDeletesTheHoldItsEventNamed`, `anUndoneBatchReadBringsItsNoticeBackToTheStream`, `onlyASwipeTheFlowTakesIsLogged`, `anUndoWhileTheSwipeIsOnItsWayCountsOnceTheAnswerIsLogged`, `aFullSwipeTripLastsUntilTheSettingChanges`, `johnsOwnAnswerLeavesTheStreamAsHis`, `aRowResolvedElsewhereStaysDepartedThroughTheChangeThatSettlesJohnsAnswer`, `aRowResolvedElsewhereReachesTheScreenThoughTheFlushUpdatesTheStreamFirst`, `linksWaitForAPairing`, `eachLinkIsARequestOfItsOwn`, `touchesReportPresenceAtMostEveryTenSecondsWhileInFront`, `eachTickEndsTheStripAndTheFilterOnTime`, `aPositronTitleLeavesTheStripWhenTheAppLeavesTheFront`, `aPositronItemReadAcrossAPurgeIsNotKept`, `aRevocationLeavesThePositronCacheEmpty`, `aPositronTitleLeavesTheFlowsLinesWhenTheAppLeavesTheFront`, `aPositronItemReadWholeOutOfFrontIsNotKept`, `localIsTheMarksTheStreamGot`, `anItemOpenedLosesItsUnopenedDotAtOnce`.

- [ ] **Step 2: Run** `npm test -- test/core/app/session.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `session.ts` to "What the session does", the three functions of `src/ports.ts`, and the changes to `inboxApp.ts` and `main.tsx` (which hands `browserLocks()` and `browserChannel()` to the app, calls `session.purge()` on `pagehide` and `freeze`, `session.inputNoted()` on `keydown` and `pointerdown`, and `session.tick(Date.now())` from the one-second interval the freshness line already runs).

- [ ] **Step 4: Run.** PASS; `npm test`; `npm run build`.

- [ ] **Step 5: Ledger**: `InboxAppTests.swift`, `InboxAppContractTests.swift`: `part`, these taken; the chat's, the history's, the fleet's, the alarms' and the build's tests each left to its plan by name.

- [ ] **Step 6: Commit**: subject `web: one session for a pairing: the stream fed by the sync, the item whole, the tag resolved, the Positron purge, presence`; paths `web/src/core/app/session.ts web/src/core/app/inboxApp.ts web/src/ports.ts web/src/main.tsx web/test/core/app/session.test.ts web/test/PORT-LEDGER.md`.

---

Tasks 23 to 28 draw the screens. A component holds no rule: each task first puts what its screen decides into a module without the DOM, with Vitest tests, and then draws it. The components themselves are proved in a browser by Tasks 30 to 34, which find them by the test ids each task lists; until then their check is `npm run build`, the scans (no sink, no literal shown, no `style` prop, ASCII, `jsx-href`) and the bundle test, whose `innerHTML` count stays Preact's own. Every string a component shows is a member of `lines.ts`, a line the gateway composed, or text of an item drawn as a text node. A test id that the copy scan would take for a line carries `// copy-ok: a test id, never shown`.

### Task 23: The stream screen: two runs, the rows and their marks, the groups, the pill, the freshness line whole

**Files:**
- Create: `src/core/stream/screen.ts`, `src/ui/stream/StreamScreen.tsx`, `src/ui/stream/Row.tsx`, `src/ui/stream/Group.tsx`, `src/ui/stream/ReviewRow.tsx`, `src/ui/stream/Pill.tsx`, `src/ui/stream/EndLine.tsx`, `src/styles/stream.css`
- Modify: `src/ui/Frame.tsx`, `src/ui/FreshnessLine.tsx`, `src/ui/App.tsx`, `src/main.tsx` (the style sheet's import)
- Test: `test/core/stream/screen.test.ts`

**Interfaces:**
- Consumes: `StreamView`, `StreamRow`, `StreamModel` (Task 5); `DrawnStream`, `DrawnRow`, `KEPT_FOR_MS` (Task 6); `presentRow`, `RowPresentation`, `markText`, `LocalState`, `Run` (Task 4); `mergeDisplay` (Task 10); `freshnessSegments`, `freshnessText` (Task 7); `InboxSession` (Task 22); `lines`, `hm`, `hms`; `signalOf` (F21).
- Produces:
  - `screen.ts`:

```ts
export type ScreenRow =
  | { type: "item"; key: string; itemId: string; row: RowPresentation; state: string | null; positron: boolean }
  | { type: "departing"; key: string; itemId: string; row: RowPresentation; reason: string }
  | { type: "group"; key: string; host: string; line: string; open: boolean; rows: ScreenRow[] }
  | { type: "review"; key: string; run: Run; line: string };
export interface StreamScreenModel { title: string; runs: { run: Run; header: string; rows: ScreenRow[] }[]; pill: string | null; filterBar: string | null; clear: string | null }
export function streamScreen(p: { view: StreamView; drawn: DrawnStream; local: LocalState; rowCopies: ReadonlyMap<string, Item>; openGroups: ReadonlySet<string>;
  synced: boolean; lastSyncedMs: number | null; nowMs: number; timeZone: string }): StreamScreenModel;
```

  A row presents `mergeDisplay(stored, copy)`, so a Positron row reads `Positron item` until its copy comes. `state` is `rowState(dimmed, unopened)`. A group's `line` is `unreachableSince(host, hm(since), n)`; its `rows` are its items' rows while its key is in `openGroups`, else `[]`. A review row's `line` is `notSentReview(count)`. A departing row's `reason` is its item's `reason.text`, as hera sent it. `clear` is `streamClear(hms(lastSyncedMs))` when a sync has ended (`synced`), both runs are empty and nothing is kept; `null` otherwise, and always `null` before the first sync (7.4).
  - The test ids:

| `data-testid` | Element | Holds |
|---|---|---|
| `stream` | the list | `data-holding` (`true` while arrivals are held) |
| `stream-title` | the list's heading | `Inbox 44 \u00B7 11 on clio` |
| `run-blocking`, `run-rest` | each run's sticky header | `BLOCKING 12`, `THE REST 32`; absent while its run has no row |
| `row` | an item's row, a `li` whose main control is a `button` (`row-open`) | `data-item` (the item's id), `data-kind`, `data-run`, `data-unopened`, `data-dimmed`, `data-selected`, `data-departing` |
| `row-kind`, `row-bang`, `row-title`, `row-host`, `row-age`, `row-line`, `row-mark`, `row-dot`, `row-dim` | the row's parts | the kind's tag; `!`; the title; the host after its middle dot; the age; the line, cut to two lines by CSS; each mark's words; the unopened dot (`aria-hidden`); the dimming's words |
| `group` | an unreachable host's row, a `button` with `aria-expanded` | its line; `data-host`, `data-open` |
| `review-row` | `Not sent ({n}) \u00B7 Review`, a `button` | `data-run` |
| `pill` | the arrivals' pill, a `button` | `1 new blocking \u2191` |
| `stream-clear` | the line of an empty stream | `Stream clear \u00B7 synced 14:32:05` |
| `stream-line` | the passing line (D14's two, a refusal's) | |
| `freshness` (F21's) | now every segment, joined | `data-state` as before |

**What the components do.**
- `StreamScreen.tsx` holds one `DrawnStream` and the set of open groups. After each change of the model's view it calls `drawn.update(model, fingerDown, session.stored)` and sets a 2 s timer for each ticket (`drawn.expire`). It holds the arrivals: `setHolding(true, "touch")` from `pointerdown` to `pointerup` or `pointercancel` on the list, and `setHolding(scrollTop > 0, "scroll")` on its scroll. The pill's click calls `releaseHeld()` and scrolls the list to its top. An `IntersectionObserver` on the rows calls `session.rowAppeared` and `rowDisappeared`. A row's accessible name is its `accessibilityLabel`, and its `aria-describedby` names its state.
- `Row.tsx` draws one `ScreenRow`; the open control calls the screen's `open(itemId)`, which marks the item opened and pushes `/item/<tag>` with the state `{ v: 1, item_id }` (Task 26 draws it).
- `Frame.tsx`: the list pane draws the stream on the routes `stream` and `item`; in the layout `one` the stream is the route `stream`'s pane.
- `FreshnessLine.tsx` draws `freshnessText(freshnessSegments(...))` with `alarms` 0.
- `App.tsx`: the title is `pageTitle(counts.unread, <the item on screen is a Positron item>)`.
- `stream.css`: a row at least 4rem tall; the kind's tag in a monospaced face, uppercase, in a column of fixed width; the age right-aligned with tabular digits; `row-line` clamped to two lines; a dimmed row at reduced contrast that still passes 4.5:1; every control at least 44 CSS pixels; `touch-action: pan-y` on a row; the run headers `position: sticky`; no `url(`, no `@import`.

- [ ] **Step 1: Write the failing test.**

```ts
it("theScreenIsTheModelsRowsInTheirWords", () => {
  const down = decodeHealth(parseJson('{"hosts":[{"host":"clio","reachable":false,"since":"2026-11-07T21:02:00.000Z","open_items":2,"blocking_items":1}]}'));
  const counts = { unread: 11, blocking: 7, rest: 4, badge: 6, check: 0, unreachable: { clio: 2 } };
  const model = new StreamModel(() => T0), drawn = new DrawnStream();
  model.update([item("c17-poll"), item("d3-permission"), item("clio-menu"), item("notice-stall"), item("clio-notice")], counts, down, { ...NO_MARKS, notSent: { blocking: 0, rest: 1 } });
  drawn.update(model, false, () => null);
  const p = { view: model.view.get(), drawn, local: NO_MARKS, rowCopies: new Map(), openGroups: new Set<string>(), synced: true, lastSyncedMs: T0, nowMs: T0, timeZone: "America/Los_Angeles" };
  const screen = streamScreen(p);
  expect([screen.title, screen.runs.map((r) => r.header)]).toEqual(["Inbox 11 \u00B7 2 on clio", ["BLOCKING 7", "THE REST 4"]]);
  expect(screen.runs[0]!.rows.map((r) => r.key)).toEqual(["qna:2b3b5c56de32#0", "qna:9f3c0d1e2a4b#0", "unreachable-blocking-clio"]);
  expect(screen.runs[0]!.rows[2]).toEqual({ type: "group", key: "unreachable-blocking-clio", host: "clio", line: "clio unreachable since 13:02 \u00B7 1 item", open: false, rows: [] });
  expect(screen.runs[1]!.rows[0]).toEqual({ type: "review", key: "not-sent-rest", run: "rest", line: "Not sent (1) \u00B7 Review" });
  expect(streamScreen({ ...p, openGroups: new Set(["unreachable-rest-clio"]) }).runs[1]!.rows.at(-1)).toMatchObject({ open: true, rows: [{ type: "item", itemId: "page:00112233445566778899aabbccddeeff" }] });
  expect(screen.clear).toBeNull();
});
it("anEmptyStreamReadsClearOnlyAfterASync", () => {
  // No items: synced false gives clear null; synced true with lastSyncedMs T0 gives "Stream clear \u00B7 synced 14:20:05" in America/Los_Angeles.
});
it("aPositronRowReadsItsTextOnlyFromItsCopyAtTheSnapshotsRev", () => {
  // c17-positron with no copy: row.title "Positron item", row.line null, positron true. With the fetched copy at the same rev in rowCopies:
  // row.title "pos-train", row.line "Retry the shard on gpu-7?". With the snapshot at rev 2 and the copy at rev 1: "Positron item" again.
});
it("aRowKeptAfterItsItemLeftReadsHerasReason", () => {
  // c17-poll drawn; then, a finger down, an update without it, stored giving it with reason.text "Answered in the pane: 2":
  // the run's first row is { type: "departing", key: "departing-qna:2b3b5c56de32", reason: "Answered in the pane: 2", ... }.
});
```

- [ ] **Step 2: Run** `npm test -- test/core/stream/screen.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `screen.ts`, then the components and the style sheet as "What the components do".

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS; `stamped <64 hex>`.

- [ ] **Step 5: Commit**: subject `web: the stream screen: two runs, rows with their marks, unreachable groups, the pill, the freshness line whole`; paths `web/src/core/stream/screen.ts web/src/ui web/src/styles/stream.css web/src/main.tsx web/test/core/stream/screen.test.ts`.

### Task 24: The filter, the selection and the stream's keys, the row's buttons and menu, the review of unsent answers

**Files:**
- Create: `src/core/stream/choices.ts`, `src/core/stream/selection.ts`, `src/ui/keys.ts`, `src/ui/stream/FilterBar.tsx`, `src/ui/stream/FilterSheet.tsx`, `src/ui/stream/RowMenu.tsx`, `src/ui/stream/ReviewSheet.tsx`
- Modify: `src/ui/stream/StreamScreen.tsx`, `src/ui/stream/Row.tsx`, `src/ui/App.tsx`, `src/styles/stream.css`
- Test: `test/core/stream/selection.test.ts`, `test/ui/keys.test.ts`

**Interfaces:**
- Consumes: `StreamModel`, `StreamFilter`, `StreamKey` (Task 5); `rowActions`, `RowAction`, `rowActionName`, `rowKeyAnswer` (Task 9); `KeyAction`, `KeyPress`, `KeyContext`, `keyAction` (Task 12); `ItemCopies`, `Shown` (Task 10); `InboxSession` (Task 22); `OutboxEntry` (Task 14); `KNOWN` (F4).
- Produces:
  - `choices.ts`: `filterChoices(items: readonly Item[]): { kinds: string[]; hosts: string[]; groups: string[]; stewards: string[]; topics: string[] }`: what the stream's items offer a filter, each list without repeats, hosts, groups, stewards and topics sorted, kinds in the order poll, yesno, chat, notice and then unknown ones sorted.
  - `selection.ts`: `export type StreamKeyEffect = { type: "select"; id: string | null } | { type: "open"; id: string } | { type: "answer"; id: string; key: string } | { type: "read"; id: string } | { type: "undo" } | null`; `export class StreamSelection { readonly selected: Cell<string | null>; follow(model: StreamModel, openGroups: ReadonlySet<string>): void; effect(action: KeyAction, p: { model: StreamModel; openGroups: ReadonlySet<string>; item: (id: string) => Item | null; local: LocalState; unreachable: (id: string) => boolean }): StreamKeyEffect }`. `follow` keeps the selection while its row takes keys and clears it otherwise. `effect`: `next` and `previous` select `model.keyTarget`; `open` opens the selected row, or selects the first when none is; `choose`, `yes` and `no` answer the selected row with `rowKeyAnswer`'s key and, where that is `null`, open it; `markReadOrDone` reads a selected notice or question and does nothing on a chat, whose Done for now is W3's; `undo` undoes; everything else is `null`.
  - `ui/keys.ts`: `pressOf(event: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; repeat: boolean }): KeyPress`; `fieldHasFocus(active: { tagName: string; isContentEditable?: boolean } | null): boolean` (`INPUT`, `TEXTAREA`, `SELECT`, or editable content).
  - Test ids: `filter-open` (the `Filter` button); `filter-bar` (`Filtered: ... \u00B7 Clear`'s words) with `filter-clear`; `filter-sheet` with `filter-kind` (a checkbox for each kind, `data-kind`), `filter-host`, `filter-group`, `filter-steward`, `filter-topic` (each a `select` whose first choice is none), `filter-risky`, `filter-done`; `row-action` (a button of the row's own, `data-action` one of `answer:<key>`, `more`, `open`, `read`, `chat`, shown on hover and on focus where there is no touch); `row-more` (the `More` button, in every row); `row-menu` with `menu-item` (`data-action`, with `pane`, `noise` and `copy` beside the others); `review-sheet` with `review-entry` (`data-answer`), `review-send`, `review-discard`, `review-done`; `stream-select` (the `Select` control) with `select-box` on each notice's row and `select-read`.

**What the components do.**
- The filter (S5.5): the bar shows while a filter is on, and Clear ends it; the sheet is a sheet under 700 CSS pixels and a popover beside its button otherwise; Esc closes it. Any pointer or key on the list calls `model.touched`.
- A row's buttons are the row's `rowActions(item, local, session.fullSwipe, hostUnreachable)`: the leading and trailing actions as `row-action` buttons, each named by `rowActionName`; `row-more` and a `contextmenu` event on the row both open `row-menu` with the row's `menu`. An answer goes by `session.flow.answer(shown, key, null, "screen")`, the `Shown` made by the screen's own `ItemCopies` from the row as drawn (`show(mergeDisplay(stored, copy))`); Read is `flow.write({ type: "read" }, shown)`, Not a question `{ type: "noise" }`; Chat is `flow.openChat(item)` and then the chat's item route; Open pane pushes the state `{ v: 1, item_id, session_id, view: "pane" }`; Copy id is `copyText(item.id)`.
- The keys: `App.tsx` holds the one `keydown` listener. It makes `pressOf(event)`, the context from the route, `fieldHasFocus(document.activeElement)` and whether a sheet is open, and gives `keyAction`'s action to the screen in front. On the stream that is `selection.effect`: an answer goes by `flow.answer(shown, key, null, "keyboard")`. A handled key calls `preventDefault`.
- The review (S9.5): `review-row` opens `review-sheet`, which lists `flow.review()`, each entry reading `Answer {key}, given {HH:MM} offline` under its title, with Send (`sendReviewed`) and Discard (`discardReviewed`).
- Select (C3.3's batch): `stream-select` puts a checkbox on each notice's row; `select-read` calls `flow.write({ type: "readBatch", ids }, null)` for at most 200.

- [ ] **Step 1: Write the failing tests.** `selection.test.ts`, over a model holding `c17-poll` (routine, blocking), `d3-permission` (risky, blocking) and `notice-stall` (rest), in that order:

```ts
it("theKeysOfTheStream", () => {
  const sel = new StreamSelection(), p = { model, openGroups: new Set<string>(), item: (id: string) => byId.get(id) ?? null, local: NO_MARKS, unreachable: () => false };
  expect(sel.effect({ type: "next" }, p)).toEqual({ type: "select", id: "qna:2b3b5c56de32" });
  sel.selected.set("qna:2b3b5c56de32");
  expect(sel.effect({ type: "choose", index: 1 }, p)).toEqual({ type: "answer", id: "qna:2b3b5c56de32", key: "2" });
  expect(sel.effect({ type: "yes" }, p)).toEqual({ type: "open", id: "qna:2b3b5c56de32" });              // a poll has no yes: the key opens it
  sel.selected.set("qna:9f3c0d1e2a4b");
  for (const action of [{ type: "choose", index: 0 }, { type: "yes" }, { type: "no" }] as const)
    expect(sel.effect(action, p), action.type).toEqual({ type: "open", id: "qna:9f3c0d1e2a4b" });        // a risky row is opened, never answered
  expect(sel.effect({ type: "markReadOrDone" }, p)).toEqual({ type: "read", id: "qna:9f3c0d1e2a4b" });
  expect(sel.effect({ type: "open" }, p)).toEqual({ type: "open", id: "qna:9f3c0d1e2a4b" });
  expect(sel.effect({ type: "reply" }, p)).toBeNull();
  sel.selected.set(null);
  expect(sel.effect({ type: "choose", index: 0 }, p)).toBeNull();                                          // nothing selected: a digit does nothing
});
it("theSelectionFollowsItsRow", () => {
  // selected b; an update without b: follow() clears it. Selected an item of a closed group: follow() clears it.
});
```

`keys.test.ts`: `pressOf` copies the six fields under their `KeyPress` names; `fieldHasFocus` is true for `{ tagName: "INPUT" }`, `"TEXTAREA"`, `"SELECT"` and `{ tagName: "DIV", isContentEditable: true }`, false for `{ tagName: "BUTTON" }`, `{ tagName: "BODY" }` and `null`. And `filterChoices` over the five samples of Task 23's test gives kinds `["poll", "yesno", "notice"]`, hosts `["andoria-08", "clio", "hera"]`.

- [ ] **Step 2: Run** `npm test -- test/core/stream/selection.test.ts test/ui/keys.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the three modules, then the components.

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS.

- [ ] **Step 5: Commit**: subject `web: the stream's filter, its selection and keys, the row's buttons and menu, and the review of unsent answers`; paths `web/src/core/stream/choices.ts web/src/core/stream/selection.ts web/src/ui web/src/styles/stream.css web/test/core/stream/selection.test.ts web/test/ui/keys.test.ts`.

### Task 25: Swipe actions on touch, with their four guards (S5.6, section 8)

**Files:**
- Create: `src/core/stream/swipeSession.ts`, `src/ui/stream/SwipeRow.tsx`
- Modify: `src/ui/stream/Row.tsx`, `src/styles/stream.css`
- Test: `test/core/stream/swipeSession.test.ts`

**Interfaces:**
- Consumes: `swipePhase`, `swipeEnd`, `commitLabel`, `SwipePhase`, `SwipeEnd` (Task 9); `RowActions`, `RowAction` (Task 9); `InboxSession.swipeAnswer` (Task 22).
- Produces:
  - `swipeSession.ts`: `export type SwipeOutcome = { type: "none" } | { type: "revealed"; edge: "leading" | "trailing"; actions: RowAction[] } | { type: "committed"; action: RowAction; full: true }`; `export class SwipeSession { constructor(actions: RowActions, rowWidth: number); readonly phase: SwipePhase; readonly label: string | null; down(x: number, y: number): void; move(x: number, y: number): SwipePhase; up(): SwipeOutcome; cancel(): void }`. `up` after a `commit` gives the edge's first action; after a `reveal`, that edge's actions; else `none`. `cancel`, and a second `down`, end the gesture with nothing done.
  - Test ids: `swipe-label` (the label shown past the threshold, `1 \u00B7 File (2) only \u2605`); `swipe-action` (a revealed button, `data-action` as `row-action`'s).

**The four guards**, each where it is held (S5.6): routine items only (`rowActions`, Task 9: a risky, protected, Positron-withheld, needs-the-pane, sending, queued or unreachable row offers `Open` alone and no full swipe); the label before the release (`SwipeSession.label`, drawn as `swipe-label` while the finger is past the threshold); the hold (a swipe's answer is `session.swipeAnswer`, a held write with its Undo strip, by path `swipe`, which hera refuses for a risky item besides); and the measurement (`swipeAnswer` logs it, and `session.fullSwipe`, the 2% rule, turns the full swipe off).

**The component.** `SwipeRow.tsx` wraps a row for pointers of type `touch` alone; a mouse and a pen get Task 24's buttons. It makes a `SwipeSession` at `pointerdown`, feeds it `pointermove`, and at `pointerup` acts on the outcome: a committed answer is `session.swipeAnswer(shown, key, true)`, a committed Read `flow.write({ type: "read" }, shown)`; a revealed edge shows its buttons, whose tap acts as Task 24's `row-action` does, an answer by `session.swipeAnswer(shown, key, false)`. `pointercancel`, which the browser sends when it takes the touch for a vertical pan, and the row's unmounting, as when `DrawnStream` gives it a new identity because its item changed or moved, call `cancel()`. The row's offset is the CSS custom property `--swipe` set by `element.style.setProperty`, never a `style` prop. With `prefers-reduced-motion` the row does not slide: its buttons appear in place.

- [ ] **Step 1: Write the failing test.**

```ts
it("aFullSwipeCommitsTheFirstActionAndShowsItsLabelFirst", () => {
  const s = new SwipeSession(rowActions(item("c17-poll"), NO_MARKS, true, false), 390);
  s.down(100, 300); s.move(200, 302);
  expect([s.phase, s.label]).toEqual([{ name: "leading", offset: 100, full: false }, null]);
  s.move(340, 302);
  expect(s.label).toBe("1 \u00B7 File (2) only \u2605");                              // before the finger lifts
  expect(s.up()).toEqual({ type: "committed", action: { type: "answer", key: "1", title: "1 \u00B7 File (2) only \u2605", label: "File (2) only", recommended: true }, full: true });
});
it("aPartialSwipeRevealsAndCommitsNothing", () => {
  const s = new SwipeSession(rowActions(item("c17-poll"), NO_MARKS, true, false), 390);
  s.down(100, 300); s.move(190, 300);
  expect(s.up()).toMatchObject({ type: "revealed", edge: "leading" });
  s.down(100, 300); s.move(150, 300);
  expect(s.up()).toEqual({ type: "none" });
});
it("aRiskyRowsSwipeCommitsNothingHoweverFar", () => {
  for (const name of ["d3-permission", "declared-poll", "c17-positron"]) {
    const s = new SwipeSession(rowActions(item(name), NO_MARKS, true, false), 390);
    s.down(100, 300); s.move(389, 300);
    expect([s.label, s.up()], name).toEqual([null, { type: "revealed", edge: "leading", actions: [{ type: "open" }] }]);
  }
});
it("aCancelledSwipeDoesNothing", () => {
  const s = new SwipeSession(rowActions(item("notice-stall"), NO_MARKS, true, false), 390);
  s.down(300, 300); s.move(20, 300); s.cancel();
  expect([s.phase, s.up()]).toEqual([{ name: "idle" }, { type: "none" }]);
  s.down(300, 300); s.move(20, 300);
  expect(s.up()).toEqual({ type: "committed", action: { type: "read" }, full: true });     // a notice's trailing full swipe marks it read
});
```

- [ ] **Step 2: Run** `npm test -- test/core/stream/swipeSession.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `swipeSession.ts`, then `SwipeRow.tsx`.

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS.

- [ ] **Step 5: Commit**: subject `web: swipe actions on touch: routine rows only, the label before the release, the hold, the measurement`; paths `web/src/core/stream/swipeSession.ts web/src/ui/stream web/src/styles/stream.css web/test/core/stream/swipeSession.test.ts`.

### Task 26: The item screen in every state, its pass, and the screens that later plans fill

**Files:**
- Create: `src/core/item/screenModel.ts`, `src/ui/item/ItemScreen.tsx`, `src/ui/item/ItemBar.tsx`, `src/ui/item/Context.tsx`, `src/ui/item/Panel.tsx`, `src/ui/item/AnswerBar.tsx`, `src/ui/item/Later.tsx`, `src/ui/markdown/Markdown.tsx`, `src/styles/item.css`
- Modify: `src/core/item/answerFlow.ts` (one dependency), `src/core/app/session.ts` (its wiring), `src/ui/Frame.tsx`, `src/ui/App.tsx`, `src/main.tsx` (the style sheet's import)
- Test: `test/core/item/screenModel.test.ts`, `test/core/item/answerFlow.test.ts` (one addition)

**Interfaces:**
- Consumes: `InboxSession` (Task 22); `ItemPager`, `Walk` (Task 12); `ItemCopies`, `Shown` (Task 10); `shownScreen`, `ShownScreen`, `TypeSize`, `optionButtons` (Task 11); `KeyAction`, `optionFor`, `armedKey`, `Armed` (Task 12); `FlowResult`, `UndoOutcome` (Task 16); `parseBlocks` (Task 20); `parseInline`, `inlineText`, `linkTarget`, `setLinkTarget` (Task 21); `navigationTitle` (Task 4); `routePath`, `cleanHistoryState` (F19, Task 1).
- Produces:
  - `FlowDeps` gains `onItemChanged?: (itemId: string) => void`, called when hera refuses any write to an item with 409 `item_changed`; `InboxSession` gains `onItemChanged(listener: (itemId: string) => void): () => void`.
  - `screenModel.ts`:

```ts
export interface ItemView { id: string | null; title: string; position: string | null; loading: boolean; screen: ShownScreen | null; shown: Shown<Item> | null;
  armedKey: string | null; ahead: string | null; endLine: string | null; positron: boolean }
export class ItemScreenModel {
  constructor(session: InboxSession, first: string, deps: { now: () => number; timeZone: string; size: () => TypeSize; live: () => boolean; lastHeardMs: () => number | null });
  readonly view: Cell<ItemView>;
  refresh(): void;                                   // after each change of the stream, the flow's marks, a purge, and once a minute for the ages
  tapOption(key: string): Promise<FlowResult | null>; // a tap or a click on a labelled button: it answers, a risky or protected item's too (S6.7)
  key(action: KeyAction): Promise<FlowResult | null>; // a digit, Y or N: a routine bar answers by path "keyboard"; an armed bar arms; confirm answers the armed option
  takeNewVersion(): void;
  next(): void;                                      // a bar's Next
  skip(): void;                                      // the down chevron, J
  previous(): void;                                  // the up chevron, K
  markRead(noise: boolean): Promise<FlowResult | null>;
  more(): Promise<FlowResult | null>;
  drop(): Promise<FlowResult | null>;                // after its confirmation
  undo(): Promise<UndoOutcome>;                      // an Undo that took effect, or waits, brings the pager back to the item
  close(): void;
}
```

  **The model's rules.** It keeps one `ItemPager` on a new pass, one `ItemCopies`, and the `Armed` option. `refresh`: the walk from `session.stream.orderedIds` and `rows`, the flow's marks and the counts' unreachable hosts; a move the pager says is due is taken; each slot the pager draws that `copies.needsWhole` is loaded with `session.whole` while `live()`; the item shown is `copies.shown(id, session.stored(id))`, the version `copies.show(it)`, and the screen `shownScreen` of the two. `armedKey` is Task 12's `armedKey(armed, screen)`, so an arming lapses with its screen. Every answer, Reply, held Chat and Drop is given `view.shown`, the version on screen, and nothing else. After a write that hera or the outbox took, the pager leaves the item and shows `next`; a refusal settles the item back. On `onItemChanged(id)` the model calls `copies.markStale(id)` and refreshes, so that the item is read again and the bar reads `Changed \u00B7 Show new version` once the newer version's digest differs. Once the pass has ended, `endLine` is the pager's line. `positron` says whether the item on screen is a Positron item. The time log's `opened`, `scrolled`, `leftScreen` and `closed` are called as the item shows, scrolls, is covered and is answered (`answered`), read (`read`), skipped (`skipped`) or left (`left`).
  - Test ids: `item` (the screen; `data-item`, `data-bar` the bar's type, `data-positron`); `item-back`, `item-position` (`3 of 44`), `item-prev`, `item-next`, `item-pane`, `item-menu` with `menu-read`, `menu-noise`, `menu-copy`, `menu-chat` (`Chat with the session`), `menu-drop`; `item-header`, `item-status`, `item-context-mark`; `item-context` (`data-format`); `item-options` (the scrolling Options block); `panel` with `panel-question`, `panel-command`, `panel-clipped` (`command clipped`), `panel-warning`, `panel-default`, `panel-step`; `option` (a `button`; `data-key`, `data-recommended`, `data-armed`, `disabled`) with `option-reason`; `bar-reason` (the reason above a bar that needs the pane or whose steward is not ready); `bar-line` (a settled or resolved bar's line); `bar-next`; `bar-changed`; `bar-offline`; `bar-confirm` (`Return to confirm`, a `button` named `Confirm`, shown while an option is armed); `bar-loading`; `escape-reply`, `escape-chat`, `escape-more` (each `disabled` with `escape-reason` under it when the bar says so); `more-options`; `context-button`; `end-line` with `end-review`; `later` (`data-view` one of `chat`, `pane`, `session`).

**What the components do.**
- `ItemScreen.tsx` makes an `ItemScreenModel` for the route `/item/<tag>` once `session.resolveTag` has given the item (a `noItem` or `offline` result goes back to the stream with its line), and calls `refresh` on each of the model's signals. An item whose kind is `chat` draws `Later` with `data-view="chat"` under the heading `Chat`: W3 fills it. A state whose `view` is `pane` draws `Later` with `data-view="pane"` under the heading `Pane`, and one whose `view` is `session` `Later` with `data-view="session"` under the session's title: W4 fills both. `Later` shows its heading and the way back, and no other word.
- `ItemBar.tsx`: Back (the browser's own `history.back()`), the position, `Pane` (pushes `{ v: 1, item_id, session_id, view: "pane" }`; absent when the item has no pane session), the two chevrons, and the menu: Mark read, Not a question, Copy id, `Chat with the session` where `chatAction` is `openChat`, and Drop for a steward's question whose `escapes.drop` is enabled.
- `Context.tsx` draws the header's three lines, then the context: `Markdown` for the format `markdown`, else the text in a `pre` in a monospaced face; then the Options block, every option with its whole description. The asker's title in the header is a `button` that pushes `{ v: 1, session_id, view: "session" }` when the asker has a session.
- `Markdown.tsx` draws `parseBlocks(text)`: `p`, `h3` to `h6` (a level's heading two below, at most `h6`), `pre` with `code`, `ul` with `li`, `blockquote`, `hr`, and `table` with `thead`, `tbody`, `tr`, `th`, `td`; and in each block's text `parseInline`: text nodes, `strong`, `em`, `code`, and for a link whose `linkTarget(dest, location.origin)` is not `null` an `a` whose address is set by `setLinkTarget` through its `ref`, with its host after it in a `span`; a link the rule refuses is drawn as `inlineText` of its children. It creates no other element and sets no attribute from the text.
- `Panel.tsx`, pinned at the foot under 700 CSS pixels and at the foot of the detail column otherwise: the question, whole up to six lines and scrolling in its own region beyond; the command verbatim in a `pre`, with `command clipped` and its warning; the default line; the step; and `AnswerBar.tsx`, which draws each bar: `options` (the buttons in the bar's style, the recommended one filled with its star, the armed one marked, a disabled one with its reason; `More options`; Reply, Chat and More; the offline line above them); `stewardNotReady`; `needsPane` (`Answer in the pane`, the reason, the Pane button); `notice` (Next, and Chat); `settled` and `resolved` (the line, and Next for `resolved`); `changed` (the one button `Changed \u00B7 Show new version`); `loading` (`Positron item`). An option's click is `model.tapOption(key)`.
- `App.tsx`: the route `item`, its history (each screen pushed is an entry whose state passes `cleanHistoryState`), and the title.

- [ ] **Step 1: Write the failing tests.** `answerFlow.test.ts` gains `aRefusalForAChangedItemNamesItsItem` (a 409 `item_changed` to an answer calls `onItemChanged("qna:2b3b5c56de32")` once; a 409 `already_answered` does not). `screenModel.test.ts`, over a real `InboxSession` on a `ScriptedFetch` whose sync brought `c17-poll`, `permission-r8` and `notice-stall` with the counts `{ unread: 3, blocking: 2, rest: 1, badge: 2, check: 0, unreachable: {} }`, live, with `GET /v1/items/<id>` answering each sample whole with a `context` (`THE POLL'S CONTEXT` for the poll); `sentBody()` is the last POST's body, and `changeWith(it)` a `SyncChange` whose one snapshot is `it`:

```ts
it("anItemIsLoadedWholeAndItsVersionIsWhatEveryWriteCarries", async () => {
  const m = new ItemScreenModel(session, "qna:2b3b5c56de32", deps); m.refresh(); await settle();
  const v = m.view.get();
  expect([v.id, v.position, v.screen!.content.context, v.screen!.bar.type, v.shown!.item.id]).toEqual(["qna:2b3b5c56de32", "1 of 3", "THE POLL'S CONTEXT", "options", "qna:2b3b5c56de32"]);
  f.on("POST", ANSWER, { status: 202, json: ACCEPTED });
  expect(await m.tapOption("1")).toEqual({ type: "held", holdId: H });
  expect(sentBody().display_digest).toBe("3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a");
  expect(m.view.get().id).toBe("qna:4e7a1c9b0d2f");                                 // the pass moved on while the hold runs
});
it("aKeyArmsARiskyAnswerAndOnlyReturnSendsItFromTheScreen", async () => {
  const m = new ItemScreenModel(session, "qna:4e7a1c9b0d2f", deps); m.refresh(); await settle();
  expect(await m.key({ type: "yes" })).toBeNull();
  expect([m.view.get().armedKey, f.requests.filter((r) => r.method === "POST").length]).toEqual(["1", 0]);
  expect(await m.key({ type: "no" })).toBeNull();
  expect(m.view.get().armedKey).toBe("3");                                          // a second key arms the other; still nothing sent
  f.on("POST", "/v1/items/qna:4e7a1c9b0d2f/answer", { status: 202, json: { ...ACCEPTED, target: "qna:4e7a1c9b0d2f" } });
  expect((await m.key({ type: "confirm" }))!.type).toBe("held");
  expect(sentBody()).toMatchObject({ choice: "3", path: "keyboard" });
});
it("anArmedAnswerIsNotSentOnceTheItemChangedOnScreen", async () => {
  const m = new ItemScreenModel(session, "qna:4e7a1c9b0d2f", deps); m.refresh(); await settle();
  await m.key({ type: "yes" });
  await session.changed(changeWith(item("permission-r8", { rev: 2, display_digest: "1".repeat(64) }))); m.refresh();
  expect([m.view.get().screen!.bar.type, m.view.get().armedKey]).toEqual(["changed", null]);
  expect(await m.key({ type: "confirm" })).toBeNull();
  expect(f.requests.filter((r) => r.method === "POST")).toEqual([]);
});
it("aDigitOnARoutineItemAnswersByTheKeyboardPath", async () => { /* c17-poll: key choose index 1 sends choice "2", path "keyboard", at once */ });
it("after409ItemChangedTheItemIsReadAgainAndTheBarReadsChanged", async () => {
  // POST .../answer answers 409 item_changed, "Item changed: look again."; GET /v1/items/qna:2b3b5c56de32 then answers the item with another ask and digest.
  // tapOption("1") is { type: "refused", line: "Item changed: look again." }; after settle(), the whole read went again, the bar is "changed",
  // the question on screen is still the one John read; takeNewVersion(): the new ask shows and the bar is "options".
});
it("anItemResolvedWhileReadKeepsItsTextUnderItsReason", async () => {
  // A frame brings c17-poll with stream null and reason.text "Answered in the pane: 2": the bar is { type: "resolved", line: "Answered in the pane: 2" };
  // next() shows the next item of the pass.
});
it("anUndoBringsThePassBackToTheItem", async () => { /* tapOption, then undo() undone, the stream has the item again: view.id is the item answered */ });
it("thePassEndsOnTheLineThatAccountsForEverything", async () => { /* skip() through the three: endLine is "End of stream \u00B7 3 skipped" */ });
it("aPurgeTakesThePositronTextOffTheScreen", async () => { /* a Positron item shown with its fetched copy; session.purge(); refresh(): the bar is "loading" and view.shown is null */ });
```

- [ ] **Step 2: Run** `npm test -- test/core/item/screenModel.test.ts test/core/item/answerFlow.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement** the dependency, the model, then the components and `item.css` (the panel's buttons side by side for two and stacked otherwise; full width and behind the Context button when `typeSizeFor` says `large` or the window is under 480 CSS pixels tall; every control at least 44 CSS pixels; sizes in `rem`).

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS; the bundle test's `innerHTML` count is still Preact's own.

- [ ] **Step 5: Commit**: subject `web: the item screen in every state, answered from the version on screen, with the pass and the screens later plans fill`; paths `web/src/core/item/screenModel.ts web/src/core/item/answerFlow.ts web/src/core/app/session.ts web/src/ui web/src/styles/item.css web/src/main.tsx web/test/core/item/screenModel.test.ts web/test/core/item/answerFlow.test.ts`.

### Task 27: The sheets: Reply, No, then chat, the steward's condition, More options, and Drop's confirmation

**Files:**
- Create: `src/core/item/sheets.ts`, `src/ui/item/Sheet.tsx`, `src/ui/item/ReplySheet.tsx`, `src/ui/item/ConditionSheet.tsx`, `src/ui/item/MoreOptionsSheet.tsx`, `src/ui/item/DropConfirm.tsx`
- Modify: `src/ui/item/ItemScreen.tsx`, `src/ui/item/AnswerBar.tsx`, `src/styles/item.css`
- Test: `test/core/item/sheets.test.ts`

**Interfaces:**
- Consumes: `AnswerFlow` (Tasks 16 to 18); `Shown` (Task 10); `SheetForm`, `replyRefusal`, `conditionRefusal` (Task 13); `replyAction`, `chatAction` (Task 4); `OptionButton` (Task 11); `ItemScreenModel` (Task 26).
- Produces:
  - `sheets.ts`:

```ts
export interface TextSheetState { text: string; line: string | null; sending: boolean; asksCommand: boolean; closed: "sent" | "uncertain" | null }
export class TextSheet {                               // a Reply's sheet, or a No, then chat's
  constructor(flow: AnswerFlow, form: SheetForm, version: () => Shown<Item> | null);
  readonly state: Cell<TextSheetState>;
  type(text: string): void;                            // keeps the draft (flow.keepTyping) and clears a line the text no longer earns
  send(): Promise<void>;
  answerCommand(yes: boolean): Promise<void>;          // "Send as a command?": Yes sends it under the same id with as_command true; No leaves the text
}
export interface ConditionState { letter: string | null; text: string; line: string | null; sending: boolean; closed: boolean }
export class ConditionSheet {
  constructor(flow: AnswerFlow, version: () => Shown<Item> | null);
  readonly state: Cell<ConditionState>;
  choose(letter: string): void;
  type(text: string): void;
  send(): Promise<void>;                               // flow.answer(version, letter, the text or null when it is empty, "screen")
}
```

  A sheet opens on the draft the flow keeps for the item (`flow.sheetDraft`), so that a text put back by an Undo, a dropped hold or a refused receipt is there again. `send` reads `version()` at the tap: the version on screen then, never one read when the sheet opened; with none, as after a purge took a Positron item's text, it does nothing. A result `held` closes the sheet as `sent`; `uncertain` closes it as `uncertain` without saying the text was placed; `refused` keeps it open with the line under the field and the text in it.
  - Test ids: `sheet` (a `dialog` opened with `showModal()`; `data-sheet` one of `reply`, `no-then-chat`, `condition`, `more-options`, `drop`), `sheet-question`, `sheet-prompt` (`What should the agent do instead?`), `sheet-text` (a `textarea`), `sheet-hint` (`One line, at most 2,000 characters`), `sheet-line`, `sheet-send`, `sheet-cancel`, `sheet-command` (`Send as a command?`) with `sheet-command-yes` and `sheet-command-no`, `sheet-letter` (a `button` for each enabled letter, `data-key`, `aria-pressed`), `sheet-option` (each option of More options, `data-key`), `drop-line` (`Confirm: drop nix-4.`), `drop-confirm`, `drop-cancel`.

**What the components do.** `Sheet.tsx` is the one `dialog`: it takes the focus when it opens and returns it to the control that opened it, Esc and Cancel close it and keep the text, and while it is open the page's keys reach nothing behind it (Task 12's rule, through `sheetOpen`). It is a sheet rising from the foot under 700 CSS pixels and a centred sheet otherwise. `ReplySheet.tsx` shows the question above the field; Cmd-Return and Ctrl-Return send. The field is a `textarea`, since 2,000 characters do not fit a line, and a line break typed into it is refused by `replyRefusal`'s own line, never stripped. `ConditionSheet.tsx` has the letters above the field (`Condition`). `MoreOptionsSheet.tsx` lists every option, whose tap is `model.tapOption(key)`. `DropConfirm.tsx` shows `confirmDrop(qId)` with Drop and Cancel; Drop is `model.drop()`. The bar's Reply opens the sheet `replyAction` names (`letterSheet` or `textSheet`); its Chat does what `chatAction` names: `noThenChatSheet` opens the text sheet, `heldChat` is `flow.heldChat(shown, null, false)`, and both, once held, and `openChat` at once, open the chat's item route, which draws Task 26's `Later`.

- [ ] **Step 1: Write the failing test.** Over Task 16's fixtures:

```ts
it("theSheetKeepsTheTextThroughEveryRefusal", async () => {
  const sheet = new TextSheet(flow, "reply", () => version);                          // version: c17-poll-r6 as shown
  sheet.type("first line\nsecond line");
  await sheet.send();
  expect(sheet.state.get()).toMatchObject({ text: "first line\nsecond line", line: "One line only: no line break or tab.", closed: null });
  expect(f.requests).toEqual([]);
  sheet.type("Rename the columns only.");
  expect(sheet.state.get().line).toBeNull();
  offline = true; await sheet.send();
  expect(sheet.state.get()).toMatchObject({ text: "Rename the columns only.", line: "Not sent \u00B7 Send", closed: null });
  offline = false; f.on("POST", REPLY, (request) => ({ status: 202, json: replyAccepted(request) }));   // ACCEPTED as a Reply's: op "reply", answer_id null, the request's message_id
  await sheet.send();
  expect(sheet.state.get().closed).toBe("sent");
  expect(new TextSheet(flow, "reply", () => version).state.get().text).toBe("");       // the draft left the sheet at the 202
});
it("aSheetSendsAgainstTheVersionOnScreenAtTheTap", async () => {
  // version() gives v1 when the sheet opens and v2, another digest, at send(): the body's display_digest is v2's computed digest.
  // version() giving null: send() sends nothing and the text stays.
});
it("aCommandLikeTextAsksFirst", async () => {
  // A "noThenChat" sheet on permission-r8; text "/compact"; hera answers 422 confirm_command, "Send as a command?": state.asksCommand is true,
  // line "Send as a command?". answerCommand(true): the second body has the first's message_id and as_command true. answerCommand(false): nothing more is sent.
});
it("aStewardsLetterAndConditionGoOnTheAnswerCall", async () => {
  // ConditionSheet on steward-ready: send() with no letter does nothing; choose("A"), type("y".repeat(301)), send(): line "Too long: at most 300 characters.";
  // type("only on the staging lock"), send(): POST .../answer with choice "A" and that condition; with an empty text the condition is null.
});
```

- [ ] **Step 2: Run** `npm test -- test/core/item/sheets.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `sheets.ts`, then the components.

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS.

- [ ] **Step 5: Commit**: subject `web: the sheets: a Reply's and a No, then chat's text never lost, the steward's letter with its condition, More options, Drop confirmed`; paths `web/src/core/item/sheets.ts web/src/ui/item web/src/styles/item.css web/test/core/item/sheets.test.ts`.

### Task 28: The undo strip, the item's keys, the cover, and what section 8 asks of every control

**Files:**
- Create: `src/ui/item/Strip.tsx`, `test/policy/ui.test.ts`
- Modify: `src/ui/App.tsx`, `src/ui/Frame.tsx`, `src/ui/item/ItemScreen.tsx`, `src/styles/base.css`, `src/styles/stream.css`, `src/styles/item.css`, `test/policy/scan.ts`
- Test: `test/policy/ui.test.ts`

**Interfaces:**
- Consumes: `Strip`, `stripLine` (Task 10); `AnswerFlow.strip`, `undo` (Task 16); `ItemScreenModel` (Task 26); `keyAction`, `KeyAction` (Task 12); `typeSizeFor` (Task 11); `InboxSession.purge`, `setVisible` (Task 22); `listFiles`, `readText` (F1).
- Produces:
  - `scanClicks(file: string, text: string): Finding[]` in `scan.ts`: in a `.tsx` file, an `onClick=` on an element that is not a `button`, an `a`, an `input`, a `summary` or a component (a tag that begins with a capital letter) (rule `click-not-a-control`); `scanCss(file: string, text: string): Finding[]`: in a `.css` file, a `font-size`, `line-height`, `padding`, `margin` or `gap` in `px` other than `0` and `1px` (rule `px-size`), `url(` and `@import` (rule `css-fetch`).
  - Test ids: `strip` (present in every paired screen, empty while there is no strip; `aria-live="polite"`, `role="status"`, `data-tone`, `data-undoable`), `strip-line`, `strip-undo`; `cover`.

**What is built.**
- `Strip.tsx` draws `flow.strip`: `stripLine(strip)` and, while `undoable`, the `Undo` button, whose click is the screen's undo (`model.undo()` on an item, `flow.undo()` on the stream). It stands at the top of the item under 700 CSS pixels and at the top of the detail column otherwise (section 8). The region is in the page from the start, so that a screen reader announces each line that comes into it.
- The item's keys (section 8), through Task 24's one listener: `choose`, `yes`, `no` and `confirm` go to `model.key`; `next` and `previous` to `skip` and `previous`; `reply`, `chat` and `pane` open what the bar's Reply, its Chat and the Pane button open, and do nothing where that control is absent or disabled; `markReadOrDone` is `model.markRead(false)`; `pageDown` and `pageUp` scroll the context by nine tenths of its height; `undo` is the strip's Undo; `escape` closes the open sheet or menu, else goes back. `send` reaches only an open sheet.
- The cover (section 8): on `visibilitychange` to hidden the root takes the class that draws `cover` over everything, in the same task as `session.setVisible(false)`, which purges; on becoming visible the cover goes and the screens fetch again.
- Text size and motion: `App.tsx` reads the root's computed font size at the start and on `resize`, and hands `typeSizeFor` of it to the item screen. Every size in the three style sheets is in `rem`; under `prefers-reduced-motion: reduce` no screen slides and no row fades: each change is a cross-fade of at most 100 ms or none. Focus: after the pass moves on, the focus goes to the new item's question (`tabindex="-1"`); a closed sheet returns it to its opener. Colours pass 4.5:1 for text in both schemes.

- [ ] **Step 1: Write the policy test.** `ui.test.ts`:

```ts
it("aClickIsOnARealControl", () => {
  expect(scanClicks("src/ui/a.tsx", "<div onClick={open}>")).toEqual([expect.objectContaining({ rule: "click-not-a-control" })]);
  expect(scanClicks("src/ui/a.tsx", "<li class=\"row\" onClick={open}>")).toHaveLength(1);
  expect(scanClicks("src/ui/a.tsx", "<button type=\"button\" onClick={open}>")).toEqual([]);
  expect(scanClicks("src/ui/a.tsx", "<Row onClick={open} />")).toEqual([]);
  // every .tsx file under src/ui: no finding
});
it("sizesAreInRemAndNothingIsFetched", () => {
  expect(scanCss("src/styles/a.css", ".row { font-size: 14px; }")).toEqual([expect.objectContaining({ rule: "px-size" })]);
  expect(scanCss("src/styles/a.css", ".row { padding: 0.5rem 1rem; border: 1px solid; margin: 0; }")).toEqual([]);
  expect(scanCss("src/styles/a.css", "@import url(x.css);")).toHaveLength(2);
  // every .css file under src/styles: no finding
});
it("theStyleSheetsCarryWhatSection8Asks", () => {
  const css = ["base", "stream", "item"].map((n) => readText("src/styles/" + n + ".css")).join("\n");
  for (const needed of ["@media (prefers-reduced-motion: reduce)", "touch-action: pan-y", "min-height: 2.75rem", "@media (min-width: 700px)", "@media (min-width: 1100px)"])
    expect(css, needed).toContain(needed);
});
it("theStripIsALiveRegionThatIsAlwaysThere", () => {
  const strip = readText("src/ui/item/Strip.tsx");
  expect(strip).toMatch(/aria-live="polite"/);
  expect(strip).toMatch(/role="status"/);
});
```

- [ ] **Step 2: Run** `npm test -- test/policy/ui.test.ts`. Expected: FAIL (no `scanClicks`, no `Strip.tsx`), and, once the scans exist, on whatever Tasks 23 to 27 left that the two rules forbid.

- [ ] **Step 3: Implement** the two scans, `Strip.tsx`, the keys, the cover and the style changes; mend each finding of the scans in the component or sheet that has it.

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS.

- [ ] **Step 5: Prove the two scans by planted violations**, each run FAILS and is then removed: (a) `src/ui/Planted.tsx` holding `export const P = (p: { f: () => void }) => <div onClick={p.f} />;`; (b) a line `.planted { font-size: 13px; }` at the end of `src/styles/item.css`. After the last, `git status --short` shows only this task's files.

- [ ] **Step 6: Commit**: subject `web: the undo strip as a live region, the item's keys, the cover, and rem sizes, real controls and reduced motion checked`; paths `web/src/ui web/src/styles web/test/policy/ui.test.ts web/test/policy/scan.ts`.

---

Tasks 29 to 34 are Playwright against the development gateway and its fixture fleet. They need the gateway stream's G1 to G10 merged into this branch, the foundation's Tasks 22 and 23 done, and `AGENT_INBOX_DIALOG_COMMIT` naming a router copy with R1, R6 and R8's No, then chat. An implementer who finds one missing stops and says so. No product file changes in these tasks but as a mend: a test that fails for the product's sake names a gap, which is fixed in the file of Tasks 1 to 28 that owns it, with that task's unit test extended first, and named in the result. Every test runs under F22's `guard`, so a policy violation, a request to another origin, a page error, or the development assertion `C5.1: display digest differs` fails it.

**The fleet's limits, which shape these tests** (`gateway/README.md`, "The fixture fleet"): `dev-menu` (a routine poll, `1. Strict (Recommended)`, `2. Permissive`, with Reply and Chat about this) and `dev-permission` (a risky yes/no) can be asked again with `dev-fleet menu`; a declared poll can be asked on `dev-prose` and on `dev-positron`, the fleet's one Positron session, as often as wanted; the steward's question `stq:dev-steward:dev-1` is asked once for each fleet, so only one test of a run may let an answer to it take effect; and the fleet has no multi-question form, no menu of more than four options and no item on an unreachable host, which are drawn from the wire samples by interception (section 11).

### Task 29: What the end-to-end tests need beyond the foundation's harness

**Files:**
- Create: `e2e/support/fleet.ts`, `e2e/support/page.ts`
- Modify: `e2e/global-setup.ts`, `e2e/support/env.ts` (N6), `e2e/fixtures.ts`, `README.md`
- Test: `e2e/harness.spec.ts`

**Interfaces:**
- Consumes: F22's and F23's harness (`inbox`, `readEnv`, `test`, `expect`, `profile`, `page`, `fresh`, `guard`, `pairIn`); the test ids of F21 and Tasks 23 to 28.
- Produces:
  - `readEnv()` gains `fleetDir` and `tmuxDir` (N6).
  - `e2e/fixtures.ts`: both contexts take an init script that makes `document.visibilityState` and `document.hidden` read a value the test sets (`visible` at first); the worker's `profile` gains nothing else.
  - `fleet.ts`: `fleet(args: string[]): { status: number; stdout: string; stderr: string }` (`inbox(["dev-fleet", ...args])`); `scan(): void` (`dev-fleet scan`, throwing its stderr for a status other than 0); `openForm(title: "dev-menu" | "dev-permission", options?: { esc?: boolean }): void` (`dev-fleet menu <title>`, with `--esc` when asked; the refusal that `fleet.rearm_menu` gives for a session whose form is still open is no failure, any other is thrown; then `scan()`); `declare(title: string, args: string[]): string` (`dev-fleet declare`, the id it prints); `paneText(title: string): string` (`tmux capture-pane -p -t <session>` with `TMUX` removed and `TMUX_TMPDIR` the environment's `tmuxDir`, the sessions `agentdeck_dev-menu_de0e0001`, `agentdeck_dev-prose_de0e0002`, `agentdeck_conductor-dev-steward_de0e0003`, `agentdeck_dev-permission_de0e0004`, `agentdeck_dev-positron_de0e0005`); `paneKeys(title: string, keys: string[]): void` (`tmux send-keys` to that pane, for a question answered in the pane); `fleetFile(name: string): boolean` (whether the fleet's directory holds the file, as `ALWAYS-ALLOW-CHOSEN`).
  - `page.ts`: `setVisibility(page: Page, state: "hidden" | "visible"): Promise<void>` (sets the value and dispatches `visibilitychange`); `goOffline(page: Page): Promise<void>` (routes `**/v1/**` of the page's context to `abort("internetdisconnected")`, then makes the page hidden and visible so that its open stream ends, and waits until `freshness` reads `Offline`); `goOnline(page: Page): Promise<void>` (removes that route, dispatches `online` on the window, and waits for `data-state="live"`); `loseAnswerOnce(page: Page, pathEnds: string): Promise<{ body: unknown }>` (for the first request whose path ends so: `route.fetch()`, so that hera takes it, then `route.abort("connectionreset")`, so that the page hears nothing); `alter(page: Page, urlGlob: string, change: (json: unknown) => unknown): Promise<() => Promise<void>>` (answers a call with hera's own answer changed by the function; the request is still signed and still reaches hera; the function it returns ends the route); `watch(context: BrowserContext): { bodies(method: string, pathEnds: string): unknown[]; responses(method: string, pathEnds: string): { status: number; json: unknown }[] }`; `row(page: Page, title: string): Locator` (the last `row` whose `row-title` is exactly the title); `openItem(page: Page, title: string): Promise<void>` (clicks that row's open control and waits for `item`); `setHold(page: Page, seconds: number): Promise<void>` (writes the `settings` record with that hold through the page's own `indexedDB` and reloads); `dump(page: Page): Promise<string>` (as JSON: every record of every store of the database `inbox` with a `CryptoKey` named by its type alone, the names and keys of the cache storage, `document.title`, `location.href` and `history.state`).

- [ ] **Step 1: Write the failing spec.** `e2e/harness.spec.ts`:
  - `theFleetAnswersItsCommands`: `fleet(["status"])` exits 0 and names the five panes; `paneText("dev-menu")` holds `Which policy should be used for this`; `scan()` returns.
  - `aPageGoesOfflineAndComesBack`: on the worker's page: `goOffline`, and `freshness` matches `/^Offline \u00B7 last synced \d\d:\d\d/`; `goOnline`, and it is `live` again.
  - `aHiddenPageStopsItsStream`: `setVisibility(page, "hidden")`: `freshness` has `data-state="hidden"` and `cover` is visible; `visible`: `live` again and no `cover`.
  - `aTestsClockIsItsOwn`: in `fresh`, `await fresh.clock.install()` before the first page; a page paired by `pairIn`; `await page.clock.setSystemTime(Date.now() - 700_000)`; the page's `Date.now()` is within 5 s of that; set back to now, the page signs a sync that hera accepts (`freshness` goes `live` after `goOffline` and `goOnline`).

- [ ] **Step 2: Run** `npm run e2e -- e2e/harness.spec.ts`. Expected: FAIL (no `e2e/support/fleet.ts`).

- [ ] **Step 3: Implement** the two support files and the three changes. If `page.clock.setSystemTime` does not move the page's `Date.now()` in an engine, stop and report it with the engine's name: Task 32's review test rests on it, and no other means is taken without the coordinator's word.

- [ ] **Step 4: Run** `npm run e2e`. Expected: PASS in the four projects, the foundation's specs included.

- [ ] **Step 5: `README.md`**, under "End-to-end tests": the fleet's limits above, the helpers by name, and that a test never types into a pane but through `paneKeys`.

- [ ] **Step 6: Commit**: subject `web: the end-to-end harness for W2: the fleet's commands, offline and visibility, a lost answer, the test's own clock`; paths `web/e2e/support web/e2e/global-setup.ts web/e2e/fixtures.ts web/e2e/harness.spec.ts web/README.md`.

### Task 30: The runbook's rows for the stream and the item, in both engines

**Files:**
- Test: `e2e/stream.spec.ts`, `e2e/item.spec.ts`, `e2e/dialog.spec.ts`
- Modify: `README.md`

**Interfaces:**
- Consumes: Task 29's helpers; the test ids of Tasks 23 to 28; Appendix A's lines.
- Produces: the W2 rows of `app/README.md`'s runbook, each a test named for its row.

- [ ] **Step 1: Write the specs.** Each test that needs an open question begins `openForm(...)` or `declare(...)` and waits for its row; each that undoes begins `setHold(page, 5)`.

`stream.spec.ts`:
  - `theFixtureStreamShowsAfterPairing` ("Task 40's steps", step 1): `/stream` shows `row`s titled `dev-menu` (its `row-kind` `POLL`, its `row-host` holding `hera`) and `dev-steward`, under `run-blocking` matching `/^BLOCKING \d+$/`; `stream-title` matches `/^Inbox \d+/`; `freshness` begins `Live \u00B7 synced`; the title matches `/^Inbox \(\d+\)$/`; the row's dot shows until the item is opened and is gone after Back.
  - `arrivalsWaitBehindThePillWhileAPointerIsDown` (the README's "What fixture mode cannot run", rows 1 and 2): with `dev-menu`'s question answered, a pointer held down on the list (`page.mouse.down()`, or a touch in the phone projects), `openForm("dev-menu")`: `pill` reads `1 new blocking \u2191` and no new row shows; released, the row is there and the pill gone.
  - `aQuestionAnsweredInThePaneLeavesWithItsReason` (rows 3 and 4 there): `paneKeys("dev-menu", ["1", "Enter"])` while a pointer is down on its row: within 90 s the row has `data-departing` and reads `Answered in the pane`, then goes.
  - `theFilterNamesWhatItHides`: `filter-open`, the kind NOTICE chosen, `filter-done`: `filter-bar` matches `/^Filtered: NOTICE \u00B7 \d+ hidden \(\d+ blocking\)/`, `stream-title` is unchanged, and `filter-clear` brings every row back.
  - `aRowsButtonsAndMenuWithoutTouch` (desktop projects): hovering `dev-menu`'s row shows `row-action`s `answer:1`, `answer:2` and `read`; `row-more` opens `row-menu` with `menu-item`s named `Open pane`, `Not a question` and `Copy id`; a right click opens the same menu.
  - `aSwipeAnswersARoutineRowAndOnlyThat` (phone projects, by dispatched touch pointer events): a swipe to the right past six tenths of `dev-menu`'s row shows `swipe-label` reading `1 \u00B7 Strict \u2605` before the release; released, the strip reads `Answered 1 \u00B7 dev-menu` and the request's `path` is `swipe`; the same swipe on `dev-permission`'s row shows no label and sends nothing, its one revealed button `Open`; a swipe that starts 10 CSS pixels from the screen's left edge moves no row.
  - `theKeysOfTheStream` (desktop projects): J selects the first row and K goes back; Return opens the selected row; on a selected `dev-menu` row `2` answers by path `keyboard`; on a selected `dev-permission` row `1` and `Y` open it and send nothing; with the filter sheet's field focused, `J` moves nothing.
  - `aHeldDigitAnswersOnce` (desktop projects): on `dev-menu`'s item, `keyboard.down("2")` three times and then `up`: one `POST` to its answer call.

`item.spec.ts`:
  - `anOptionTapIsHeldThenRecordedAndThePaneMovesOn` (step 2, first half): `openItem(page, "dev-menu")`; `option` 2 clicked: `strip-line` reads `Answered 2 \u00B7 dev-menu` with `strip-undo`; within 20 s it reads `\u2713 Recorded`; `paneText("dev-menu")` holds `Using Permissive for the evaluation.`; the pass has moved to another item.
  - `anUndoInsideTheHoldSendsNothing` (step 2, second half): on `dev-steward`'s item, option A, then `strip-undo`: `item` has `data-item="stq:dev-steward:dev-1"` again, the `DELETE` of its hold answered 200 with `cancelled`, and 8 s later `paneText("conductor-dev-steward")` is what it was before the tap. `Z` undoes the same way (desktop projects).
  - `theItemScreenReadsAsTheDesignDrawsIt`: for `dev-menu`: `item-header` matches `/^POLL \u00B7 dev-menu \u00B7 hera \u00B7 /`, `item-status` begins `Waiting at a menu for`, `panel-question` is the pane's question, `panel-default` is `No deadline. The session waits.`, the first `option` has `data-recommended`, `item-context` has `data-format="pane"`, `item-position` matches `/^\d+ of \d+$/`. For `dev-permission`: the header's kind reads `YES/NO !`, `panel-command` holds the command whole, the first `option` is the refusing one, and `escape-chat` reads `Chat (No, then chat)`.
  - `aNoticeIsReadAndThePassGoesOn`: a gateway notice's item shows `bar-next`; `menu-read` gives the strip `Marked read \u00B7 gateway`; skipping to the end of the pass shows `end-line` beginning `End of stream`.
  - `aLinkToAnItemThePageDoesNotHoldIsReadByItsTag` (D14): the tag of `dev-menu`'s item read from its row's route; that item answered; a new page at `/item/<tag>`: the item's screen with `data-bar="resolved"`. `/item/0000000000000000`: the stream, with `stream-line` reading `No item for that link.` After `goOffline` and a reload, the same address reads `Offline: that item opens when hera answers.`
  - `thePaneTheChatAndTheSessionOpenTheirLaterScreens`: `item-pane` shows `later` with `data-view="pane"` and Back returns to the item; `menu-chat` on `dev-steward`'s item shows `later` with `data-view="chat"`; `history.state` on each holds `v`, identifiers and `view` alone.

`dialog.spec.ts` ("Phase 2A's dialog run", its rows that concern items):
  - `row2ReplyOnTheMenusCard`: `escape-reply`, the text `Strict, with the audit log on`, `sheet-send`: the strip reads `Replied \u00B7 dev-menu` with Undo, then `\u2713 Recorded`; the pane holds `Using Strict, with the audit log on for the evaluation.`
  - `row3ReplyUndoneInsideItsHold`: the same up to the strip, then `strip-undo`: back on the item, `escape-reply` opens the sheet with the text in it, and the pane's menu is untouched.
  - `row4ChatAboutThis`: `escape-chat`: the strip reads `Chat \u00B7 dev-menu` with Undo, `later` with `data-view="chat"` shows, and after the hold the pane holds `What would you like to clarify about the policy?`
  - `row5ThePermissionDialogsYes`: `option` 1 on `dev-permission`: `Answered 1 \u00B7 dev-permission`, then `\u2713 Recorded`; the pane holds `The fixture tests pass.`; `fleetFile("ALWAYS-ALLOW-CHOSEN")` is false; no `option` of the screen reads `don't ask again`.
  - `row6NoThenChat`: `escape-chat`, `sheet-prompt` reading `What should the agent do instead?`, the text `Run only the fast tests.`, `sheet-send`: the strip reads `No, then chat \u00B7 dev-permission`; the pane holds `Understood: Run only the fast tests.`
  - `row12TheSamePathsWithHeraUnreachable`: after `goOffline`: a Reply's and a No, then chat's `sheet-send` leave `sheet-line` reading `Not sent \u00B7 Send` with the text in the field; no `review-row` shows; `dump(page)` holds no record in `outbox`.
  - `row13TheKeys` (desktop projects): `R` opens the Reply sheet and Escape closes it with the text kept; text typed, Cmd-Return (Ctrl-Return in Chromium) sends; on `dev-permission`, `Y` marks option 1 `data-armed` and shows `bar-confirm`, with no request, and Return answers by path `keyboard`; `C` opens what `escape-chat` opens.
  - `aDigitOnAProtectedPollSendsNothingUntilReturn` (desktop projects): `declare("dev-prose", ["--ask", "Push the fixture branch now?", "--option", "A|Push now", "--option", "B|Hold", "--protected", "--blocking"])`; on its item `1` arms A and 3 s later no request has gone; `J` then `K` (away and back) leave nothing armed; `2`, then Return: one `POST` with `choice` `B` and `path` `keyboard`, answered 202; the pane holds `> Hold`.

- [ ] **Step 2: Run** `npm run e2e -- e2e/stream.spec.ts e2e/item.spec.ts e2e/dialog.spec.ts`. Expected: PASS in the four projects, each test in the projects it names. A row that differs from `app/README.md`'s expected result is a finding: stop and report it beside the row.

- [ ] **Step 3: `README.md`**: a table "The W2 runbook rows", one line for each test above with the runbook row it stands for (Task 40's steps 1 and 2; phase 2A's rows 2 to 6, 12 and 13; the six rows of "What fixture mode cannot run" that Task 40's step 1 owed, with `Changed`, More options and `marked read, still waiting` named as Tasks 31 and 34's), and the rows left to later phases: phase 2A's 1 (Health, W5) and 7 to 11 (chat, W3).

- [ ] **Step 4: Commit**: subject `web: the runbook's rows for the stream and the item, in WebKit and Chromium against the fixture fleet`; paths `web/e2e/stream.spec.ts web/e2e/item.spec.ts web/e2e/dialog.spec.ts web/README.md`.

### Task 31: The digest, judged by the gateway (7.6's Playwright cases)

**Files:**
- Test: `e2e/digest.spec.ts`, `e2e/zz-steward.spec.ts`

**Interfaces:**
- Consumes: Task 29's helpers; `digestOfItem`, `decodeItem`, `parseJson` of `src/core`, imported by the spec and run in Node, so that a test can say what a digest must be.

- [ ] **Step 1: Write the specs.** In each, `watch(context)` gives the answer's request and response.

`digest.spec.ts`:
  - `anAnswerIsAcceptedForEachKindTheFleetCanShow`, one step for each: the menu's poll (`dev-menu`, option 1); the permission dialog, the fleet's one yes/no (`dev-permission`, option 1); a declared poll, routine (`declare("dev-prose", ["--ask", "Ship the fixture build now?", "--option", "A|Ship", "--option", "B|Hold|nothing changes", "--recommended", "A", "--blocking"])`, option B); and a declared poll on the Positron session (`declare("dev-positron", ["--ask", "Retry the fixture shard?", "--option", "A|Retry", "--option", "B|Skip"])`, option A, tapped once its row has its text). For each: the response is 202; the request's `display_digest` is 64 hex and equals `digestOfItem` of the item that `GET /v1/items/<id>` served the page (read by `watch`); and `guard.violations` is empty, so the development assertion held for every version shown. A form's step has no fixture and is not run here: Task 11's `theQuestionIndexIsTheCurrentStepsAndZeroWhenUnset` (F8) and Task 34's drawn form are what stands for it, and the README says so.
  - `aTapOnAVersionHeraNoLongerHoldsIsRefusedAndTheBarThenReadsChanged` (7.6's change case). `openForm("dev-menu")`. `alter(page, "**/v1/items/qna:*", ...)` answers the whole read with hera's item whose `asker.title` is `dev-menu (earlier)` and whose `display_digest` is `digestOfItem` of that changed item, computed by the test, so that the page shows a version hera does not hold and its own assertion still passes. `openItem`; the route is ended; `option` 1 is clicked. Then: the answer's response is 409 with `error.code` `item_changed`; its request's `display_digest` equals the test's digest of the version shown, and differs from the digest of hera's own item; `strip-line` reads `Item changed: look again.`; within 10 s `item` has `data-bar="changed"`, `bar-changed` reads `Changed \u00B7 Show new version`, every `option` is disabled or absent, and `item-header` still reads `dev-menu (earlier)`; `bar-changed` clicked, the header reads `dev-menu`; `option` 1 clicked, the response is 202 and the pane moves on.
  - `theDigestIsNeverTheServedValueSentBack`: `alter` answers the whole read with hera's item, unchanged but for `display_digest` set to `"0".repeat(64)`: the page logs `C5.1: display digest differs` (asserted, then removed from `guard.violations`), and an option tapped sends the computed digest, never the zeros, and is accepted 202.

`zz-steward.spec.ts`, which sorts last and runs in `chromium-desktop` alone, since it lets an answer to the fleet's one steward question take effect:
  - `theStewardsQuestionFromMoreToApplied`: on `stq:dev-steward:dev-1`: `escape-more` gives the strip `More \u00B7 dev-1`; `escape-reply` opens the condition sheet (`data-sheet="condition"`), whose Send with no letter does nothing; `menu-drop` shows `drop-line` reading `Confirm: drop dev-1.` and `drop-cancel` sends nothing; then letter A with the condition `only on the fixture lock`, `sheet-send`: the answer's request holds `choice` `A` and that `condition`, the response is 202, the strip reads `Sent \u00B7 the steward applies it at its next turn` and later `\u2713 Applied`.

- [ ] **Step 2: Run** `npm run e2e -- e2e/digest.spec.ts e2e/zz-steward.spec.ts`. Expected: PASS in the four projects (the steward's in one).

- [ ] **Step 3: Commit**: subject `web: the digest judged by the gateway: accepted for each kind the fleet shows, refused 409 for a version it no longer holds`; paths `web/e2e/digest.spec.ts web/e2e/zz-steward.spec.ts`.

### Task 32: Offline and the outbox (7.5)

**Files:**
- Test: `e2e/outbox.spec.ts`

**Interfaces:**
- Consumes: Task 29's helpers.

- [ ] **Step 1: Write the spec.**
  - `aRoutineAnswerGivenOfflineGoesWhenHeraAnswers`: on `dev-menu`'s item, `goOffline`: `bar-offline` reads `Offline: sends within 10 min of reconnecting`; `option` 1: the strip reads `Queued: sends when hera answers`; back on the stream the row has a `row-mark` reading `queued` and offers no answer; `goOnline`: one `POST` whose body has `outbox` true and the tap's `given_at`; the strip matches `/^Sending 1, given \d\d:\d\d offline$/` and then `\u2713 Recorded`; the pane moved on.
  - `aRiskyAnswerOfflineIsRefusedAtTheTap`: on `dev-permission`'s item, offline: `bar-offline` reads `Offline: answer it when hera is reachable.`; `option` 1: the strip reads that line; `dump(page)` holds no record in `outbox`; after `goOnline` no answer is sent and the dialog is still open in the pane. The same on a protected declared poll.
  - `aLostAcceptanceIsReplayedNotDoubled`: `loseAnswerOnce(page, "/answer")`, then `option` 1 on `dev-menu`'s item: the strip reads `Queued: sends when hera answers`; within 30 s a second `POST` goes with the first's `answer_id` and `given_at`, answered 202 with `replayed` true; the pane holds `Using Strict for the evaluation.` once.
  - `aQueuedAnswerSurvivesAReloadAndGoesOnce`: offline, an answer queued, the page reloaded (its files still load: only `/v1/` is cut): the row still reads `queued`; `goOnline`: one `POST`.
  - `anAnswerOlderThanTenMinutesWaitsForJohn` (in `fresh`, with `fresh.clock.install()` before its first page, paired by `pairIn`): `goOffline`; `page.clock.setSystemTime(Date.now() - 700_000)`; `option` 1 on `dev-menu`'s item; `page.clock.setSystemTime(Date.now())`; `goOnline`: no `POST` to the answer call in the next 10 s; `review-row` reads `Not sent (1) \u00B7 Review`; in `review-sheet` the entry matches `/^Answer 1, given \d\d:\d\d offline$/`; `review-send`: one `POST` with `outbox` true, answered 202. A second such answer, discarded by `review-discard`, never goes, and its item takes an answer again.
  - `anUndoOfAQueuedAnswerTakesItOutOfTheOutbox`: offline, `option` 1, `strip-undo` within its 2 s: `dump(page)` holds no record in `outbox`, the row loses `queued`, and nothing goes after `goOnline`.

- [ ] **Step 2: Run** `npm run e2e -- e2e/outbox.spec.ts`. Expected: PASS in the four projects.

- [ ] **Step 3: Commit**: subject `web: offline and the outbox end to end: queued, sent once, a lost 202 replayed, an old answer held for review`; paths `web/e2e/outbox.spec.ts`.

### Task 33: Two pages of one browser: the outbox's lock and presence's one voice (7.8, section 11)

**Files:**
- Test: `e2e/tabs.spec.ts`

**Interfaces:**
- Consumes: Task 29's helpers; `profile.context`, in which each test opens two pages.

- [ ] **Step 1: Write the spec.**
  - `theGatewayTakesOneRequestForAnAnswerQueuedInTwoTabs`: two pages on `/stream`; both made offline (the route is the context's); in the first, `dev-menu`'s item answered with option 1 (queued); within 5 s the second's row for it reads `queued` too; both brought back together (`Promise.all` of the two `goOnline`): `watch(context).bodies("POST", "/answer")` has exactly one entry, with that answer's id; both pages lose the row; the pane holds its answer once.
  - `theDeviceIsInFrontWhileAnyTabIsVisible`: two pages; `watch` on `POST /v1/presence`. A click in the first: one report with `foreground` true. The first made hidden: no report follows in 3 s. The second made hidden: exactly one report with `foreground` false and `touched_at` null, sent by the second. Both made visible, a click in the first and, 2 s later, a click in the second: one report with `foreground` true, not two; 10 s after it a click in the second reports again.
  - `eachTabHasItsOwnStreamAndItsOwnHolding` (7.8's stated limits): both pages are `live` at once; a pointer held down in the first holds its arrivals behind its pill while the second shows the new row at once.

- [ ] **Step 2: Run** `npm run e2e -- e2e/tabs.spec.ts`. Expected: PASS in the four projects. If an engine's Web Locks do not hold between two pages of a persistent context, that is spike S1's finding again: stop and report.

- [ ] **Step 3: Commit**: subject `web: two pages of one browser: one request for a queued answer, one voice for presence`; paths `web/e2e/tabs.spec.ts`.

### Task 34: Positron end to end (P9), hostile text, the states the fleet cannot reach, and the phase's record

**Files:**
- Test: `e2e/positron.spec.ts`, `e2e/hostile.spec.ts`, `e2e/states.spec.ts`
- Modify: `README.md`, `test/PORT-LEDGER.md`

**Interfaces:**
- Consumes: Task 29's helpers; the wire samples under `test/fixtures/wire`; `digestOfItem`, `decodeItem`, `parseJson` (for an altered item's digest).

- [ ] **Step 1: Write the specs.**

`positron.spec.ts` (P9, as far as this plan's screens go; a chat and a session's detail join it in W3 and W4):
  - `noTextOfAPositronItemOutlivesItsScreen`: `declare("dev-positron", ["--ask", "Retry the fixture shard on lane seven?", "--option", "A|Retry it", "--option", "B|Skip it", "--blocking"])`. Its row first reads `Positron item` in `row-title` and has no `row-line`; within 10 s it reads `dev-positron` and the ask. `openItem`: the title is `Positron item`, `item` has `data-positron`, and `history.state` equals `{ v: 1, item_id: <its ask: id> }`. Then a reload, and `dump(page)`: it holds none of `lane seven`, `Retry it`, `Skip it`, `dev-positron`, nor any line of `paneText("dev-positron")`; the URL is `/item/<16 hex>`; every string of `history.state` matches a pattern of C0.5. After the reload the screen reads `Positron item` in `bar-loading` until its text is fetched again.
  - `hidingThePageCoversItAndDropsTheText`: with the item's text on screen, `setVisibility(page, "hidden")`: `cover` is visible; made visible again, `row-title` reads `Positron item` before the next fetch brings `dev-positron` back.
  - `offlineAPositronItemTakesNoAnswerAndNoSwipe`: after `goOffline` and a reload the row reads `Positron item`, its only action is `Open`, and its item's bar is `loading`; nothing is queued.

`hostile.spec.ts`:
  - `aHostileContextDrawsOnlyTheElementsTheParserNames`: `alter` answers `dev-menu`'s whole read with `context_format` `markdown` and a `context` of these lines: `# Plan`; `<img src=x onerror="window.pwned=1">`; `<script>window.pwned=1</script>`; `[click me](javascript:window.pwned=1)`; `[own origin](<the gateway's origin>/v1/breaker/reset)`; `[fine](https://example.com/a)`; `<https://example.org/x>`; `![picture](https://example.com/p.png)`; a table of two columns; and a fenced block holding `</code></pre><script>window.pwned=1</script>`. (The context is no part of the digest, so the item's own digest stands.) Then, under `item-context`: every element's tag is one of `P`, `H3`, `H4`, `H5`, `H6`, `PRE`, `CODE`, `UL`, `LI`, `BLOCKQUOTE`, `HR`, `TABLE`, `THEAD`, `TBODY`, `TR`, `TH`, `TD`, `STRONG`, `EM`, `A`, `SPAN`; there are exactly three `A`, their `href` `https://example.com/a`, `https://example.org/x` and `https://example.com/p.png`, each with `target="_blank"` and `rel="noopener noreferrer"` and its host in the `span` after it; the words `click me` and `own origin` are there as text; no element has an attribute whose name begins `on`; `window.pwned` is undefined; and the `guard`'s lists are empty, so nothing was fetched from another origin, the picture least of all.
  - `hostileTextInAnAskALabelATitleAndACommandIsDrawnAsText`: `alter` answers the whole read with the item's `ask`, first option's `label` and `asker.title` each set to `<img src=x onerror="window.pwned=1">` and `display_digest` recomputed by the test: `panel-question`, the first `option` and `item-header` hold those characters as text, `window.pwned` is undefined, the title of the page is still `Inbox (n)`, and the option tapped is refused 409 `item_changed` by hera, which holds other words.

`states.spec.ts` (section 11's interception, each item taken from a wire sample and joined to the page's first sync by `alter(page, "**/v1/sync*", ...)`, which adds its event under a `seq` of the page's own and its place in `counts`):
  - `aFormShowsItsStep`: `c17-poll` given `form` `{ step: 1, steps: 3, review: false }`: `panel-step` reads `1 of 3`.
  - `pastFourOptionsTheBarShowsFourAndTheSheetAll`: `c17-poll` given six options, the fifth recommended: four `option`s on the bar, keys 1, 2, 3 and 5; `more-options` opens `sheet` with six `sheet-option`s; on a desktop project `6` shows a fifth `option` on the bar only where the item arms.
  - `aStewardThatHasNotReadItsLabelsOffersMoreAndThePane`: `c17-steward`: `data-bar="stewardNotReady"`, both `option`s disabled under `bar-reason`, `escape-more` enabled.
  - `anItemThatNeedsThePaneOffersNoAnswer`: `c17-poll` given `marks.needs_pane` `Labels differ: answer in the pane.`: `data-bar="needsPane"`, `bar-reason` reading that line, no `option`, and the row's mark `needs the pane`.
  - `anUnreachableHostsItemsGatherAndTakeNoAnswer`: `clio-menu` and `clio-notice` with `health.hosts` naming `clio` unreachable since an hour ago and `counts.unreachable` `{ clio: 2 }`: one `group` in each run reading `/^clio unreachable since \d\d:\d\d \u00B7 1 item$/`, closed; opened, its row offers `Open` alone; `stream-title` ends `\u00B7 2 on clio`.
  - `anItemResolvedWhileReadKeepsItsTextUnderItsReason` (the fleet's own, no interception): `dev-menu`'s item open on screen, `paneKeys("dev-menu", ["2", "Enter"])`: within 90 s `data-bar="resolved"`, `bar-line` begins `Answered in the pane`, the question still shows, and `bar-next` goes on.
  - `aQuestionMarkedReadIsCountedAtTheEndOfThePass`: `menu-read` on `dev-permission`'s item, then skipping to the end: `end-line` holds `1 marked read, still waiting`.

- [ ] **Step 2: Run** `npm run e2e`. Expected: PASS, every spec of the foundation and of Tasks 29 to 34, in the four projects.

- [ ] **Step 3: Close the ledger for this phase.** `test/PORT-LEDGER.md`: no row of a file this plan translated reads `part` but for a test named there with the later plan that owes it; add the rows this plan found native-only (`TransientLineTests.swift`: `done`, its two tests held by `InboxSession.line`'s 2 s in Task 22's `eachTickEndsTheStripAndTheFilterOnTime`, or translated there if not). `README.md` gains "W2: what is built" (the stream, the item, the strip, the outbox, Positron, the two tab rules), "What W2 leaves" (Appendix B, by plan), and **John's row on staging** (section 13's W2 row), to be run once `inbox-dev.vulcan.lan` fronts the build session's development gateway: (1) pair the phone's Safari with staging by the printed link and read the page's code back; (2) the fixture stream shows, the freshness line reading Live with its seconds; (3) open `dev-menu`'s question and answer it by a tap: the strip reads Answered with Undo, then Recorded; (4) ask it again (`dev-fleet menu dev-menu`), answer, and tap Undo inside the hold: the question is back and its pane untouched; (5) swipe a routine row to the right to its end and read the label before lifting the finger. Each with a column for its result and date.

- [ ] **Step 4: Commit**: subject `web: Positron text gone after a reload, hostile text drawn as text, the states only the samples reach, and W2's record`; paths `web/e2e/positron.spec.ts web/e2e/hostile.spec.ts web/e2e/states.spec.ts web/README.md web/test/PORT-LEDGER.md`.

---

## Appendix A: the lines this plan's code composes

Every member this plan adds to `src/core/lines.ts`, beside the foundation's. "Lines.swift" means the member of that name in `app/AgentInboxCore/Sources/AgentInboxCore/Lines.swift`, carried letter for letter; where a row names C11 or the system design too, that is where the native line itself came from. `{}` marks a parameter; a parameter Swift types as optional is `T | null`.

| Member | Text | Source |
|---|---|---|
| `inboxTitle(unread, unreachable)` | `Inbox {n}`, then ` \u00B7 {n} on {host}` for each host by name; `Inbox` with no count | S5.3, C2.6; Lines.swift |
| `blockingHeader(n)`, `restHeader(n)` | `BLOCKING {n}`, `THE REST {n}`; the word alone with no count | S5.1; Lines.swift |
| `newBlocking(n)`, `newArrivals(n)` | `{n} new blocking \u2191`; `{n} new \u2191` | C11.7; Lines.swift |
| `filtered(what, hidden, blocking)` | `Filtered: {what} \u00B7 {hidden} hidden ({blocking} blocking) \u00B7 Clear` | S5.5; Lines.swift |
| `unreachableSince(host, since, n)` | `{host} unreachable since {time} \u00B7 {n} items`; `1 item` for one; without `since {time}` when it is not known | S4.8; Lines.swift |
| `rowHost(host)`, `rowState(dimmed, unopened)` | `\u00B7 {host}`; the dimming's words and `unopened`, joined by `, ` | Lines.swift |
| `offlineSends`, `queued`, `notSentSend` | `Offline: sends within 10 min of reconnecting`; `Queued: sends when hera answers`; `Not sent \u00B7 Send` | C11.7 |
| `notSentReview(n)`, `notSentAnswer(key, givenAt)` | `Not sent ({n}) \u00B7 Review`; `Answer {key}, given {time} offline` | C11.7; Lines.swift |
| `streamClear(timeS)`, `endOfStream` | `Stream clear \u00B7 synced {time_s}`; `End of stream` | C11.7 |
| `chatsWaitingOnAgents(n)`, `itemsOnHost(n, host)`, `skipped(n)`, `markedReadStillWaiting(n)` | `{n} chats waiting on agents` (`1 chat waiting on an agent`); `{n} on {host}`; `{n} skipped`; `{n} marked read, still waiting` | S5.7; Lines.swift |
| `position(place, total)`, `formStep(step, steps)` | `{place} of {total}`; `{step} of {steps}` | S6.10, S6.11; Lines.swift |
| `filter`, `more`, `done`, `select`, `review`, `undo`, `send`, `discard`, `notSent` | `Filter`, `More`, `Done`, `Select`, `Review`, `Undo`, `Send`, `Discard`, `Not sent` | Lines.swift |
| `kind`, `host`, `group`, `steward`, `topic`, `riskyOnly` | `Kind`, `Host`, `Group`, `Steward`, `Topic`, `Risky only` | Lines.swift |
| `pane`, `previousItem`, `nextItem`, `dropQuestion`, `next`, `context`, `options`, `condition`, `moreOptions`, `reply`, `confirm`, `yes`, `no`, `chatWithSession`, `returnToConfirm` | `Pane`, `Previous item`, `Next item`, `Drop`, `Next`, `Context`, `Options`, `Condition`, `More options`, `Reply`, `Confirm`, `Yes`, `No`, `Chat with the session`, `Return to confirm` | Lines.swift |
| `gatewayTitle`, `waitingOnAgent` | `gateway`; `waiting on agent` | S5.2; Lines.swift |
| `kindTag(kind)`, `kindSpoken(kind)` | `POLL`, `YES/NO`, `CHAT`, `NOTICE`, else the kind uppercased; `Poll`, `Yes or no`, `Chat`, `Notice`, else the kind as sent | S5.2; Lines.swift |
| `riskSpoken(level)` | `risky`, `protected`; `null` for any other | Lines.swift |
| `rowSpoken(kind, blocking, risk, title, host, age, after)` | `{kind}, ` then `blocking, ` and `{risk}, ` when they apply, `{title}, on {host}, {age}`, then `. {words}` for each of `after` | Lines.swift |
| `deadlineMark(when)`, `rereadMark(time)` | `\u23F2 {when}`; `re-read {time}` | S5.2; Lines.swift |
| `timeSensitiveMark`, `checkMark`, `notAppliedMark`, `stillOpenMark`, `queuedMark`, `needsPaneMark` | `time-sensitive`, `Check`, `Not applied`, `still open 4h`, `queued`, `needs the pane` | S5.2; Lines.swift |
| `riskyFilterWord`, `topicFilterWord(topic)` | `risky`; `+{topic}` | Lines.swift |
| `answerAction(key, label, recommended)`, `fullSwipeTitle(key, label)` | `Answer {key}: {label}`, with `, recommended` when it is; `{key} \u00B7 {label} \u2605` | S5.6; Lines.swift |
| `openAction`, `markReadAction`, `doneForNowAction`, `chatAction`, `openPaneAction`, `notAQuestionAction`, `copyIdAction` | `Open`, `Mark read`, `Done for now`, `Chat`, `Open pane`, `Not a question`, `Copy id` | S5.6; Lines.swift |
| `headerFirstLine(kindTag, bang, title, host, age, shortId)` | the five joined by ` \u00B7 `, the tag followed by ` !` when `bang` | S6.2; Lines.swift |
| `waitingAt(place, age)`, `waitingForYou(age)`, `since(time)` | `Waiting at a {place} for {age}`; `Waiting for you for {age}`; `since {time}` | S6.2; Lines.swift |
| `toolName(tool)`, `stewardQuestion(qId)`, `blocksItems(n)`, `contextMentions(word)` | `Claude`, `Codex`, `Pi`, else the tool as sent; `Q {qId}`; `blocks {n} items` (`blocks 1 item`); `Context mentions {word}` | S4.6, S6.2; Lines.swift |
| `defaultBy(by, text)`, `defaultWithoutTime(text)`, `deadline(time)`, `noDeadline`, `dueIn(rel)`, `dueNow` | `Default by {by}: {text}`; `Default: {text}`; `Deadline {time}`; `No deadline. The session waits.`; `in {rel}`; `due now` | S4.6; Lines.swift |
| `answerInThePane`, `answerInThePaneHeading`, `needsThePaneForNow` | `Answer in the pane.`; `Answer in the pane`; `Needs the pane for now` | C11.1 (`needs_pane`, `not_answerable`); Lines.swift |
| `changedInThePane`, `changedShowNewVersion`, `commandClipped` | `Changed in the pane: re-reading`; `Changed \u00B7 Show new version`; `command clipped` | C11.2, S6.8, S4.3; Lines.swift |
| `replyWithCondition`, `chatAfterNo` | `Reply (letter, condition)`; `Chat (No, then chat)` | S6.1, S6.4; Lines.swift |
| `confirmDrop(qId)` | `Confirm: drop {qId}.` | C11.1 (`confirm_control`); Lines.swift |
| `riskyPath`, `riskyOutbox`, `nothingToSend`, `deviceRevoked`, `oneLine`, `sendAsCommand` | `Risky: answer it on the item screen.`; `Offline: answer it when hera is reachable.`; `Nothing to send.`; `This device was revoked.`; `One line only: no line break or tab.`; `Send as a command?` | C11.1, each its code's line |
| `replyTooLong`, `conditionTooLong` | `Too long: at most 2000 characters.`; `Too long: at most 300 characters.` | C11.1 (`text_too_long`, with C11.0's 2000 and 300) |
| `answered(key, title)`, `sending(key)`, `sendingOffline(key, givenAt)` | `Answered {key} \u00B7 {title} \u00B7 Undo`; `Sending {key}`, `Sending` with no key; `Sending {key}, given {time} offline` | C11.2 |
| `replied(title)`, `chatHeld(title)`, `noThenChatHeld(title)` | `Replied \u00B7 {title} \u00B7 Undo`, `Chat \u00B7 {title} \u00B7 Undo`, `No, then chat \u00B7 {title} \u00B7 Undo`; each without its title and one middle dot when the title is `null` | C11.2, C11.0 |
| `uncertain`, `tooLateToUndo` | `Uncertain: check the session`; `Too late to undo: already sent.` | C11.2; C11.1 (`hold_applied`) |
| `markedRead(title)`, `noise(title)`, `moreHeld(qId)`, `dropHeld(qId)`, `markedReadNotices(n)` | `Marked read \u00B7 {title} \u00B7 Undo`; `Noise \u00B7 {title} \u00B7 Undo`; `More \u00B7 {qId} \u00B7 Undo`; `Drop \u00B7 {qId} \u00B7 Undo`; `Marked read: {n} notices \u00B7 Undo` (`1 notice`) | Lines.swift (`markedRead`, `noise`, `more(qId:)`, `drop(qId:)`, `markedReadNotices`) |
| `noThenChatPrompt`, `oneLineHint` | `What should the agent do instead?`; `One line, at most 2,000 characters` | C11.7 |
| `answersPaused`, `scannerSilent(minutes)`, `hostUnreachable(host, age)`, `toCheck(n)`, `standingAlarms(n)` | `Answers paused on hera`; `Scanner silent {n} min: the stream may be incomplete`; `{host} unreachable {age}`, without the age when it is not known; `{n} to check`; `1 alarm`, `{n} alarms` | C10.2 |
| `notificationsDown(since)`, `notificationsLimited(mode, sent, limit)` | `Notifications down since {time}`, `Notifications down` with no time; `Notifications limited to summaries: {n} of {limit} today`, `Notifications limited to health notices: {n} of {limit} today`, `null` for any other mode | C10.2 |
| `noItemForThatLink`, `offlineThatItemOpens` | `No item for that link.`; `Offline: that item opens when hera answers.` | the design, section 8 (D14) |

Lines shown as hera composed them, through no member: every refusal's `error.reason` (among them `Item changed: look again.` and the winner's lines of `already_answered`), every `receipt.text` (`\u2713 Recorded`, `Sent \u00B7 the steward applies it at its next turn`, `\u2713 Applied`, `\u26A0 Unconfirmed: check the pane` and the rest of C11.2), every `reason.text` (C1.5), an option's `disabled_reason`, an escape's `reason`, and `marks.needs_pane`.

The two lines of D14 are the design's own and are not yet in C11.7; they join the amendment the foundation's Appendix A already asks of the coordinator.

## Appendix B: what this plan leaves to the plans after it

- **W3 (chat):** the chat screen behind `Later`'s `chat`; `core/chat/`; a chat message in the outbox (`enqueueMessage`, `expiredMessages`' use, the move to a draft, the Positron turn of C1.6); `HeldChatReturn` and the Undo that returns from a chat to its item; `CollapsedPanel`; a question pinned in a chat; Done for now (`E` on a chat's row, the trailing swipe's `doneForNow`); `marks`' last message seen; `timing.corrected` when a chat corrects a swipe; Cmd-Shift-Return.
- **W4 (the dashboard):** the pane behind `Later`'s `pane`, its lock and its 2 s; a session's detail behind `Later`'s `session`; the inspector.
- **W5:** history, with Mark unread (`WriteOp`'s `unread`) and `D-n undo`; Health and the freshness line's tap; Settings (the hold, `Double the hold`, the full-swipe switch and why it turned off, the time log's export); `/`, `?`, `G` and the palette; `Update ready`; the service worker; the Badging API.
- **The plan that builds `security/`:** the answer journal that F14's client is ready to write, the audit check, the roster watch, the alarms' segment's count.
- **W7:** every ledger row this plan left `part`.

## Where the design and the Swift reference differ

The design is built; each of these is noted in the ledger where a test changed for it.

- **The shown version is a type.** Swift hands the flow an `Item` and the bar a `displayedDigest`; the design (7.6 item 4) has a `Shown<Item>` that only `copies` makes. The Swift tests that pass an item to `answer` pass `copies.show(item)` here.
- **Where the served digest is read.** Swift compares `displayDigest` wherever it needs to know that an item changed (`ItemCopies.show`, `AnswerBar.make`, `DrawnStream.note`); 7.6 item 5 lets one file read it. The comparisons are `sameServedDigest`, in that file (N3).
- **`pager.ts`.** The design's module list reads as if it were the pager of a multi-question form; in Swift `ItemPager` walks a pass, the form's step is `ItemScreen.step` and the options past four are `AnswerBar.moreSheet`. All three are built, under those names.
- **The title.** The browser's title is `Inbox (9)` (section 8); the list's own heading keeps the native `Inbox 44 \u00B7 11 on clio`, which C2.6 defines.
- **The freshness line** has no build segment (no profile) and gains `Update ready` in W5.
- **The hold's doubling** is the setting `double_hold` (E17), where the native app asked VoiceOver; **the large layout** begins at 200% text, where the native one began at AX3.
- **The purge** runs when the page is hidden, on `pagehide` and `freeze`, and after 10 idle minutes on every device (section 8), where the native rule was the background, the screen lock and, on a Mac alone, the idle time.
- **Marks and snapshots.** The native store kept every item for 30 days, so a mark went with its item and a departed item was read from the store. The web cache keeps the unread stream alone (7.3): an opened mark goes by its own age, and a departed item's snapshot is kept in memory from the change that brought it (N1).
- **The outbox across tabs** is new (7.8): the flush waits for the lock `outbox`, and a tab reads the store again before each entry.
- **Links.** The native rule was `https` with a host; P3 adds: never the page's own origin, no credentials, nothing but the eight lowercase characters `https://` at the start, and no white space, control or format character anywhere.
- **Inline Markdown** is the client's own six rules (E14), where the native app called Apple's parser; a text Apple's parser styled otherwise is drawn here by the vector table.
- **No haptics and no shake** (section 8). The long-press menu is the row's `More` button and the `contextmenu` event.
- **Keys.** `Z` undoes and Cmd-Z is left to text fields; Ctrl-Return sends as Cmd-Return does; a digit, Y and N act on the stream's selected row (section 8), where the native stream took only J, K, Return and O.
- **After 409 `item_changed`** the page reads the item again for an answer too, where C3.3 and Swift say so for a Reply and a held Chat only: with no stored history to fall back on, a version hera no longer holds would otherwise stay on screen.
- **A steward's letter sheet stays open on a refusal.** The native sheet dismisses at its Send and answers as an option's button does, so a refused answer returns John to the item without his letter or his condition. The web sheet makes the answer while the item stays on screen under it (`ItemScreenModel.answerWithCondition`), and a refused Send, the device's own or hera's, leaves the sheet open with the letter, the condition and the line under the field, as Task 27 requires; only once the answer is taken does the pass go on and the time log close the item as answered. A Reply or a No, then chat that hera holds is told to the model (`sheetEnded`), which closes the item as answered and, with no chat to open, goes on, as the native `sent` does; a held Chat about this closes it as answered too.

## Readings this plan made where the design is silent

Each is the coordinator's to reverse; none is hidden in a task.

1. **`sameServedDigest`** (N3) is how "Changed" is seen without a second place that reads the served digest. The other reading, computing both versions' digests, cannot see a withheld snapshot change.
2. **A digit, Y or N on the stream's selected row** answers only what the row's swipe could answer (a routine item the device can act on), by path `keyboard`, under the hold; on any other row it opens the item, where a risky one is armed. Section 8 lists the keys and not their guard.
3. **The swipe's numbers**: 10 CSS pixels of slop, a button 72 wide, the full swipe at six tenths of the row, and no swipe to the right that starts within 24 of the screen's left edge.
4. **On touch, the row's `More` button** carries what the native long-press menu carried, since iOS Safari sends no `contextmenu`.
5. **An opened mark lasts 30 days.**
6. **The session keeps the snapshots of the last 200 items that left the stream**, in memory, for their reasons and receipts.
7. **The inline grammar's limits**: a destination holds no `(`; a run of three or more `*` or `_` is text; nesting stops at 8.
8. **`HTTPS://` in capitals is refused**, with every other spelling of a scheme than the eight lowercase characters.
9. **A screen a later plan fills** shows its heading (`Chat`, `Pane`, or the session's title) and the way back, and no line of its own.
10. **A Reply's field is a `textarea`**, and a line break typed into it is refused by C11.1's line, not removed.
11. **`readItems` and `readItem` refuse an id out of C0.5's forms** before any request, as `routes.ts` refuses a tag.
12. **The flush waits for the lock** (no `ifAvailable`), so that a tab whose turn comes second sends what the first could not, and reads the store again first.

## What could not be planned without a decision

Each has the reading this plan built on; a different ruling changes the task named.

1. **The answer journal does not exist until the `security/` plan** (N-table's note). W2's answers on staging are signed and not journalled. Recommended: accept, and have that plan start its floor at its own first run. Otherwise `store/journal.ts` moves into this plan before Task 16.
2. **The steward's question is asked once for each fleet**, so its accepted answer, its condition and its `Applied` receipt are proved in one project (Task 31's `zz-steward.spec.ts`, `chromium-desktop`), and in the other three only its Undo. Recommended: accept. Otherwise the harness must stop and start the fleet's loop between projects (`dev-fleet reset`), which the foundation's setup does not allow for.
3. **`dev-fleet scan` beside the running loop** (Task 29's `scan()`), so that a test need not wait up to 60 s for the loop's own pass. The gateway's README does not say that a pass by hand is safe while `dev-fleet run` runs. Recommended: use it, and fall back to waiting for the loop if a pass ever fails for it.
4. **The 600 s rule end to end** rests on Playwright's `page.clock.setSystemTime`, set back 700 s before the tap and forward again before the page signs (Task 32). The foundation's harness has no means of its own for a browser's clock; advancing the clock instead would put every signature outside hera's 60 s. If an engine does not honour it, the fallback is to date the stored entry back through `indexedDB`, which proves less.
5. **A form's step and a menu of more than four options have no fixture**: both are drawn from a wire sample by interception (Task 34), and no answer to either is judged by the gateway in Playwright, though 7.6 lists "a form's step". Recommended: accept for W2 and ask the gateway stream for `dev-fleet menu --form` before W7's parity pass.
6. **Presence's two-page test reads the page's reports**, not what the gateway holds, since no call returns a device's presence. Recommended: accept.
7. **P9's end-to-end test covers the Positron item** (its row, its screen, a reload); the chat and the session's detail that P9 names join `positron.spec.ts` in W3 and W4.
8. **The hold in the end-to-end tests** is set by writing the `settings` record through the page's own database (Task 29's `setHold`), since Settings' control is W5's.

## Coverage: the design's sections, and the task that builds each part this plan owns

| The design | Task |
|---|---|
| 6.1 P1, for the new files; P3 (blocks, inline, links, the one `href`); P9 for the item and the stream | 20, 21, 26; 1 (the scans); 22, 34 |
| 7.2 `wire/` for the item calls; `net/endpoints.ts` | 2 |
| 7.2 `net/presence.ts`; 7.8's presence row | 15, 22, 33 |
| 7.2 `store/marks.ts`, `drafts.ts`, `timing.ts`; 7.3's rows for them | 8 |
| 7.2 `store/outbox.ts`; 7.5; 7.8's outbox row | 14, 16, 17, 32, 33 |
| 7.2 `stream/` (two runs, holding and the pill, filters, the pass and next, ages, the freshness line) | 4, 5, 6, 7, 9 |
| 7.2 `item/answerFlow.ts`, `hold.ts`, `strip.ts`, `answerBar.ts`, `copies.ts`, `pager.ts`, `replyText.ts`, `sheetDraft.ts` | 10, 11, 12, 13, 16, 17, 18 |
| 7.2 `markdown/` and E14's table | 20, 21 |
| 7.2 `positron/`; C1.6 on the page | 10 (the merge), 19, 22, 34 |
| 7.2 `lines.ts`, for these screens | 3, Appendix A |
| 7.3 "opens on what it last showed"; 7.4 "what the screen shows" | 22, 23 |
| 7.6 items 1 to 5 and its tests | 1, 10, 14, 16, 26, 31 |
| section 8: Stream, Filter sheet | 23, 24, 25, 30 |
| section 8: Item, in every state it lists | 11, 26, 30, 34 |
| section 8: Reply sheet; No, then chat sheet; steward condition | 13, 18, 27, 30, 31 |
| section 8: Undo strip | 10, 16, 28, 30 |
| section 8: routes and D14's tag | 1, 22, 26, 30 |
| section 8: swipes with their four guards; hover buttons and the menu | 9, 24, 25, 30 |
| section 8: the keys of the stream and the item; no field, no repeat | 12, 24, 28, 30 |
| section 8: the cover and the purge; real buttons; the live region; `rem`; 200% text | 19, 22, 28, 29 |
| section 11: Playwright for W2; the two-page tests of the outbox and presence; interception | 29 to 34 |
| section 13: W2's row; John's row on staging | 30 to 34; 34 (the README) |
| 7.2's port ledger | a row in every task that translates; closed for the phase in 34 |

## Self-review

Run against the design, the system design, the contracts and the brief after the plan was written; what it found was fixed in place.

1. **Spec coverage.** Every row of the brief's scope A to D has a task in the table above. Three things the brief names are bounded and say so: the pager (the Swift pass pager under the design's file name, with the form's step and the options past four in Task 11); P9's end-to-end test (the item now, the chat and the session in W3 and W4); and 7.6's Playwright case for a form's step (no fixture).
2. **Step scan.** Each test step names its tests with their values or names the Swift tests to translate; each code step gives signatures and the rules a signature does not settle (the tap's order, the flush, the session, the inline grammar, the link rule, the swipe's thresholds). No step says "handle" or "as appropriate"; where a helper must find words this plan did not read (the refusal of `dev-fleet menu` for a form still open, the Swift export's keys), the step names the file that has them.
3. **Type consistency.** `Shown<Item>` is a box with `item` throughout (Tasks 10, 14, 16 to 18, 22, 24 to 27). The outbox entry's digest is `digest` everywhere and a body's is `display_digest`. `FlowResult` and `UndoOutcome` are tagged by `type`. `StreamKey` is the model's three words and `KeyAction` the key map's. `LocalState.notSent` is `{ blocking, rest }` in Tasks 4, 5, 16 and 17. `AnswerFlow`'s constructor takes every dependency from Task 16 on, and Task 26 adds the one optional `onItemChanged`.
4. **Review Focus.** Each of the five has its tests by name in the task that owns the code, and each test exists in that task's Step 1.
5. **Proportion.** The plan is longer than the foundation's because it carries three vector tables (inline, links, lines) and the names of some 700 Swift tests; it holds no function body that its signature and tests determine.

