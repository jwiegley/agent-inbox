# Agent Inbox Web Client, Phase W3 (chat with a session, and the handover of what the chat showed) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Phase W3 of the web client: the chat screen for any session (messages as Markdown, folding, the live line, dividers, delivery lines, Send again, the pinned answer bar, chips, the composer, Done for now, the two confirmations), with every message and every Send again naming the newest agent message that the list had drawn at the tap, and a list that never moves under John's finger, proved in Vitest from the 113 translated Swift chat cases and in WebKit and Chromium against the development gateway's fixture fleet.

**Architecture:** This plan continues `2026-11-16-web-client-foundation.md` ("the foundation", its tasks cited as F1 to F26) and `2026-11-17-web-client-stream-and-items.md` ("W2", its tasks cited as W2-1 to W2-34) and builds on their interfaces. `web/src/core/chat/` is plain TypeScript without the DOM: the entries, a model for each open chat, the pinned questions, the scroll's rule, and one small record, `DrawnList`, which the list component writes after every render that reached the DOM. A send takes a `ShownAtTap`, a type that only `DrawnList.takeAtTap` makes, so that what a message names is what was drawn and never what the store holds; the model, the outbox entry and every later transmission carry that one value. Chat messages are read from hera into memory and never stored; a personal chat keeps only its draft, its last message seen and its own waiting messages. The scroll is two kinds of assignment and no other: a move decided and made in one task, refused while John scrolls and never kept for later, and a correction that keeps what is on screen in its place when content above it changes height.

**Tech Stack:** As the foundation pins it, with nothing added: TypeScript 5.9.3 (strict), Vite 7.3.7, Preact 10.29.1 with `@preact/signals` 1.3.4, Vitest 4.1.12, `fake-indexeddb` 6.2.6, `@types/node` 22.19.17, `@playwright/test` 1.64.1 with nixpkgs' browsers; Node 22.

**Spec:** `docs/superpowers/specs/2026-11-16-agent-inbox-web-app-design.md` ("the design"; its sections are cited bare, as 7.7, its requirements as P1 to P10, D1 to D17, E1 to E28; for this plan above all 7.7, which is safety-critical, 7.3, 7.5, 7.8, section 8's Chat row and its table of what the browser cannot do, and 13's W3 row); `docs/superpowers/specs/2026-11-07-agent-inbox-design.md` ("the system design", its sections cited with an S before the number: S7 whole, S6.8, S6.9, S9.5, S11's key map, S13.13); `docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` ("the contracts", `Cn`: C1.2's chat part, C1.6, C2.2, C2.3, C3.1, C3.2's messages read, C3.3's held Chat, C3.4 with CC-20, CC-74 and CC-75, C8 for what the gateway does with a message, C11.1, C11.2, C11.4, C11.6, C11.7); and the native reference `app/AgentInboxCore/Sources/AgentInboxCore/Chat` ("Swift": `ChatModel.swift`, `ChatScroll.swift`) with its tests under `app/AgentInboxCore/Tests/AgentInboxCoreTests`, the views `app/AgentInbox/Views/ChatView.swift`, `ChatMessageView.swift`, `ComposerView.swift` and `OpenQuestionsView.swift` for what the screen draws, and the two runbooks, `gateway/README.md` ("The handover's run") and `app/README.md` ("Phase 2A's dialog run", "The handover's run"). The design is the authority; where the Swift reference differs, the design wins and the difference is named in "Where the design and the Swift reference differ".

## Global Constraints

These are the foundation's and W2's, restated, with what this plan adds marked "(W3)".

- **Where.** All work is in the worktree `/Users/johnw/Products/agent-inbox-web`, branch `work/web-app`. Every command starts with `cd /Users/johnw/Products/agent-inbox-web/web` unless it says otherwise. Every path in a Files block is relative to that worktree's `web/`; a commit block names its paths from the worktree's root, so with `web/` before them. If the coordinator names another path, that path stands for this one throughout.
- **TypeScript strict.** `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `verbatimModuleSyntax`. No `any` in `src/`, no `// @ts-ignore`, no `as unknown as` outside the one place F26 names (tests may use it to plant a value the types forbid). The cast `as Shown<` stands in `src/core/item/copies.ts` alone. (W3) The cast `as ShownAtTap` stands in `src/core/chat/drawn.ts` alone (Task 1's scan).
- **The dependency list is fixed** (P7, D5, E13). Run-time: `preact` and `@preact/signals`, nothing else. Development: `typescript`, `vite`, `@preact/preset-vite`, `vitest`, `@playwright/test`, `fake-indexeddb`, `@types/node`, nothing else, each pinned exactly. A task that seems to need another package, or another version, is a defect of this plan: stop and report it. No task of this plan runs `npm install`, `npm ci`, `npm update` or `npx`, and none uses the network.
- **Node's types are for tests and tools only.** No file under `src` imports a `node:` module or uses `process` or `Buffer`.
- **No HTML from strings, anywhere** (P1): none of `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `dangerouslySetInnerHTML`, `document.write`, `DOMParser`, `createContextualFragment`, `srcdoc`, `eval`, `new Function`, a string given to `setTimeout` or `setInterval`. No dynamic `import()` (E28). No `style` attribute and no `style` prop: classes only, and where a number must reach CSS (the height the on-screen keyboard leaves), a CSS custom property set through `element.style.setProperty`. Nothing is written to `localStorage`, `sessionStorage` or a cookie (7.3). The page requests nothing from another origin (P5).
- **`core/` has no DOM** (7.1). No file under `src/core` imports a bare module specifier or names `document` or `window`; it compiles under `tsconfig.core.json`. What core needs of the browser it takes as an argument.
- **No network in tests or at run time** but loopback to the test's own gateway. Vitest tests reach nothing: `fetch` is the foundation's `ScriptedFetch`. Playwright reaches only `http://127.0.0.1:<port>` of the gateway its own setup started.
- **Nothing agent-written in a URL, a title, `history.state` or a store beyond 7.3** (P9, D17). `history.state` holds identifiers of C0.5, the client's own words `view` and `from`, and a screen's own numbers. (W3) No store holds a chat message that hera served: a chat's messages live in memory. Of a personal chat the stores hold its draft (`drafts`), the seq of its last message seen (`marks`) and its own messages that wait (`outbox`); of a Positron chat they hold the seq of its last message seen and nothing else, and its text leaves memory at every purge (C1.6).
- **Test first.** Each task writes its failing test before its code, with the vector or the translated Swift case named. A policy test is written to pass on the clean project and is proved by a planted violation that the step names and removes.
- **Every line John reads** is a member of `src/core/lines.ts`, and every member is the contracts' C11, the design's own text, or a member of `Lines.swift` carried letter for letter; Appendix A lists every member this plan adds. No task invents a line. Lines the gateway composed (`error.reason`, `receipt.text`, `reason.text`, a message's `delivery.line`, an escape's `reason`, `marks.needs_pane`) are shown as they stand. The copy rule (F3's `copy.test.ts`) holds for every new file.
- **ASCII only, and no invisible characters, in every file this plan writes**, this plan's own file included: bytes 0x20 to 0x7E and LF, no TAB, no CR. A character outside ASCII that a line or a vector needs is written as an escape (`"\u00B7"` for the middle dot, `"\u2713"` in a receipt a test scripts). The one exception is the fixture files copied byte for byte under `test/fixtures/`.
- **Commits** are signed and name their paths, from the worktree's root: the commit block of "Conventions", run whole, as one command, whose last line prints `2`. No push, rebase, reset, stash or amend. Nothing is pushed, landed or activated: that is John's word.
- **Nothing live.** No `launchctl`; nothing under `~/.local/share/agent-inbox`, `~/.local/share/agent-inbox-dev` or `~/.local/state/agent-inbox`; no keychain; no real session; no default tmux server (`TMUX` is unset for every child, and the fixture fleet's server is its own, under the test's state directory); no Simulator; nothing on screen; nothing of John's Discord. Playwright is headless only. Tasks 1 to 17 start no gateway, no fleet and no browser.
- **Models and reports.** Every agent that builds or reviews this plan runs on the model the coordinator names. Implementers write no report file: their structured result is the report.
- **Storage** (7.3). The one database `inbox`, version 1, with the foundation's nine stores, unchanged: no store gains an index and the version stays 1. (W3) This plan writes `marks` (a chat's last message seen), `drafts` (a personal chat's composer) and `outbox` (a personal chat's message) beside what W2 writes there.
- **The signature** (C4). Every request is signed afresh, with the clock's `created` and a new nonce, on every transmission; an outbox entry is signed when it is sent and not before (7.5).
- **The digest** (7.6). The digest an answer on a pinned question sends is computed from the `Shown<Item>` the tap was made on, by F8's `digestOfItem`. The served `display_digest` is read in `src/core/digest.ts` alone.
- **(W3) The handover** (7.7; C3.4, CC-74). Six points, each a requirement: (1) what is named is the `message_id` of the newest agent message the chat's list showed at the tap, by the list's order (`at`, then `seq`), a divider and a line of other input being no agent's message, and `null` when it listed none; (2) it is read from the list as last committed to the DOM, the record `DrawnList`, never from the model or a store; (3) at the tap of Send, of a chip or of Send again, synchronously, before any await; (4) it is kept with the message from that moment, in memory and in the outbox entry, and every transmission carries it, a confirmation's second send too, while a text that came back to the composer and is sent again is a new tap; (5) it is always sent as the key `shown_message_id`, with an id or an explicit `null`, never left out; (6) a chat not listed takes no send.
- **(W3) The scroll.** Under `src/ui/chat`, `scrollTop` is assigned in `listScroll.ts` alone, at once and never animated; no file there calls `scrollTo`, `scrollBy` or `scrollIntoView`, and no style of the chat sets `scroll-behavior`. A move is made in the task that decided it or not at all.
- **The hold** (S6.6, C3.1). Every held write carries `hold_ms` of the setting's 0 to 5 s times 1,000, doubled while `double_hold` is on (E17), never above 10,000: the flow's `holdMs()`.
- **The outbox** (7.5). 600 s, either way of the clock, decide whether an entry goes by itself; an older message returns to its composer. The flush runs under the exclusive Web Lock `outbox`.
- **Tabs** (7.8). Nothing new is coordinated: the lock `outbox` covers a chat's messages as it covers answers. A draft of one chat edited in two tabs is the last writer's, a stated limit.
- **Keys** (section 8). A bare key acts only while no field has focus, never on an automatic repeat (`event.repeat`), and under an open sheet only Escape reaches the screen behind it.
- **Widths** (section 8). Under 700 CSS pixels one column; 700 to 1,099 the list and the detail; 1,100 or more the sidebar, the list and the detail.

## Review Focus

1. **`shown_message_id` read from the model instead of what was drawn** (the session writes a later message while John's finger comes down on Send: the model already lists it, the screen does not): the reply would be typed under a question John never read, the first anti-goal. The model's send takes a `ShownAtTap`, which only `DrawnList.takeAtTap` makes from the entries the list component committed. Tests `whatWasCommittedIsWhatIsNamedNotWhatTheModelHoldsNow` and `aTapIsNoArgumentAnyoneElseCanMake` (a type test) in Task 6; `onlyTheDrawnRecordNamesAMessageAndOnlyTheTapHelperTakesIt` (the scans) in Task 1; `aMessageThatArrivedSinceTheLastCommitIsNotNamed` in Task 10; `theListCommitsWhatItRenderedAndTheTapIsTakenFirst` in Task 14; and Playwright's `whatWasSentIsWhatTheDomListedAtTheClick` in Task 20.
2. **The key omitted instead of sent as `null`** (John sends in a chat that lists no agent message yet; or an outbox record was kept without the key): hera reads a missing key as an old build's and names its own newest message at acceptance, which may be one that came after the tap. Tests `theKeyIsSentAsNullNeverLeftOut` and `aBodyWithoutTheKeyDoesNotCompile` in Task 2; `anEntryKeptWithoutTheKeyReadsAsNamingNoneAndIsSentWithNull` in Tasks 7 and 8; and Playwright's `anEmptyChatsFirstMessageNamesNullExplicitly` in Task 19.
3. **A retransmission or an outbox send carrying a later list's value** (a message waits in the outbox through a tunnel while the session says more; hera asks `Send as a command?` and the chat takes a message before John confirms): each would bind the words to a message that came after them. Tests `aConfirmationsSecondTapKeepsTheFirstTapsValue`, `theOutboxKeepsTheTapsValueWhateverTheChatTakesSince` and `aSendLostOnItsWayLeavesTheTapsValueInTheOutbox` in Task 10; `aDueMessageCarriesTheMessageNamedAtItsTap` in Task 8; and Playwright's `aMessageQueuedOfflineCarriesTheValueOfItsTap` and `aConfirmedCommandKeepsItsIdAndItsFirstTapsValue` in Tasks 20 and 19.
4. **A programmatic scroll moving the list after John scrolled, so that a tap lands on another control** (the native Mac build put a scroll target back after a scroll by wheel, and a click then missed Send again): any scroll event the screen cannot prove its own is John's, a move is refused while he scrolls and never kept, and nothing is animated. Tests `aWheelScrollAwayFromTheEndIsJohnsThoughNothingSaysHisFingerIsDown`, `aMoveRefusedWhileJohnScrollsIsNeverMadeLater` and `aScrollEventThatIsNotTheMovesOwnOffsetIsJohns` in Task 12; `nothingInTheChatScrollsButTheOneAdapter` and `theChatsScrollIsOneAdapterThatKeepsNothingForLater` (the scan and its run over the sources) in Tasks 1 and 16; and Playwright's `afterAWheelScrollAClickOnSendAgainHitsSendAgain` and `afterATouchScrollATapOnSendAgainHitsSendAgain` in Task 21.
5. **A Positron chat's text or draft reaching IndexedDB, or its text surviving a hide** (John writes half a message in a Positron session's chat and the phone locks; or a personal chat's session moves to the Positron group while a message of it waits in the outbox): work text would outlive the screen. Tests `aChatThatTurnsPositronTakesItsDraftAndItsWaitingMessagesOutOfTheStores` in Task 1; `aPositronChatTakesNoMessage` in Task 7; `aPositronChatsDraftIsNeverStored` and `forgettingDropsThePositronTextAndLoadingFetchesItAgain` in Task 9; `noStoreHoldsAPositronChatsTextOrDraftAfterEveryFlowOfThisPlan` in Task 13; and Playwright's `noTextOfAPositronChatOutlivesItsScreen` in Task 22.

---

## Conventions

The earlier plans' conventions stand; they are restated here because an implementer sees only this plan and their own task.

- **Unit tests**: `cd /Users/johnw/Products/agent-inbox-web/web && npm test -- <path of the test file>`; the whole suite is `npm test`. Vitest runs in Node (`environment: "node"`), with explicit imports (`import { describe, expect, it } from "vitest"`). A test never sleeps for an effect and never uses Vitest's fake timers, which stall `fake-indexeddb`: time is the foundation's `TestClock` (`test/support/clock.ts`), whose `start` is `T0 = 1794090005000` (2026-11-07T22:20:05.000Z), passed in.
- **Type checks and the build**: `npm run build` ends with `stamped <64 hex>`. It type-checks the whole project, then `src/core` alone against the library without the DOM, builds, and stamps.
- **End-to-end tests** (Tasks 18 to 22): `AGENT_INBOX_DIALOG_COMMIT=<id> npm run e2e -- <spec file>`; one project by `-- --project=<name>`. The four projects are `webkit-phone`, `chromium-phone` (390 by 844, touch), `webkit-desktop`, `chromium-desktop` (1,440 by 900, no touch).
- **Test layout**: `test/core/<module>.test.ts` beside the module's path under `src/core`; `test/policy/` for the scans; `test/types/` for what must not compile; `test/support/` for helpers; `test/fixtures/` for copied files; `e2e/` for Playwright.
- **Translating a Swift test.** "Translate `<Suite>.<test>`" means: the same inputs and the same expected values, in Vitest, under the Swift test's name, read from the Swift file the task names (`app/AgentInboxCore/Tests/AgentInboxCoreTests/<Suite>.swift`). Wire keys keep their wire names in TypeScript (`message_id`, never `messageId`). A Swift `Date` or `WireTime` is a number of milliseconds since the epoch; a Swift `TimeZone` is an IANA name. A Swift enum with associated values is a union tagged by `type`. A test that needs a gateway scripts the foundation's `ScriptedFetch`, where the Swift test used `FakeGateway` or `ScriptedTransport`, answering at each step what the Swift test's gateway answered; what a Swift test asserts of the fake's own store has no counterpart, and the ledger says so by name. Where a Swift test reads `entries` to learn what a send names, the web test commits those entries to a `DrawnList` and takes the tap from it. Where a Swift expectation has no web counterpart, the test is not translated and the port ledger says why, by name.
- **The port ledger**, `test/PORT-LEDGER.md`: one row for each Swift test file, `| Swift test file | Tests | Web counterpart | State | Note |`. `State` is `done`, `part` (the note names each test still owed and the plan that owes it) or `none`. A task that translates from a file adds or updates that file's row in its own commit.
- **Wire types.** An enumerated value is typed `string` and kept as sent; `KNOWN` (`src/core/wire/enums.ts`) lists the known values. A timestamp is a `string`, checked at decoding. A key the gateway may send as `null` or leave out is `T | null` and always present after decoding.
- **Samples.** `fixture(name)` (`test/support/node.ts`) is the text of `test/fixtures/wire/<name>.json`; `item(name, overrides?)` in a test is `decodeItem(parseJson(fixture(name)))` with the overrides spread over it. The samples this plan's tests name: `chat-handover` (the chat `chat:e6f7a8b9-1794060000` of `archive-migrate`, route `discussion`, chips `Yes` and `No`, tag `4d1b7e0c93a5f268`), `chat-discussion` (`chat:48d63b54-1793914207`, `ingest-worker-3`), `prose-chat` (`chat:0a1b2c3d-1794000000`, `ares-pipeline`, route `conductor`), `declared-chat`, `fleet-chat`, `chat-dialogs`, `c17-poll`, `c17-poll-r6`, `permission-r8`, `c17-steward`, `steward-ready`, `c17-positron`, `positron-text`, `prose-yesno-chat`, and `chat-messages`, whose `messages` are fourteen messages of three chats. `messagesOf(chatId)` in a test is that sample's messages of that chat, decoded by F9's `decodeChatMessage`, in the sample's order. The handover chat's four, in the order a chat lists them: `m-2001` (agent, 21:50:00Z), `m-2002` (agent, 22:05:00Z), John's `8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b` (22:05:02Z, `held_unsent`, `resend` true, its line `Held: nothing sent`) and `m-2004` (agent, 22:05:12Z); `handover` in a test is those four so ordered. `recordsOf(store)` and `keysOf(store)` in a test are every record, and every key, of that store of the test's own database, read in one transaction.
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
| F1 | `Cell<T>` (`src/core/observe.ts`); `test/support/node.ts` (`readText`, `listFiles`, `run`, `nodePath`, `webRoot`, `fixture`) |
| F3, W2-1, W2-28 | `test/policy/scan.ts` (`Finding`, and the scans already there), `sources.test.ts`'s test `the sources are clean`, `ui.test.ts` |
| F4 | `JsonValue`, `parseJson`, `DecodeError`, the readers (`obj`, `arr`, `bool`, `str`); `parseWireTime`, `formatWireTime`; `newUuid`, `isUuid`, `isItemId`, `isAgentMessageId`, `isSessionId`, `isTag`; `KNOWN`, `isKnown` |
| F5, W2-3 | `lines.ts` and its members `hm`, `cancel`, `send`, `undo`, `next`, `pane`, `positronItem`, `offline`, `queued`, `notSentSend`, `nothingToSend`, `deviceRevoked`, `answerInThePane`, `sendAsCommand`, `uncertain`, `chatAction`, `doneForNowAction`, `markReadAction`, `notAQuestionAction` |
| F7 | `Item`, `ChatInfo`, `Command`, `decodeItem`, `hasUnknownValues`, `withheldForm`, `isChatId` |
| F9 | `ChatMessage`, `Delivery`, `decodeChatMessage`, `Hold`, `Refusal` |
| F12, F13 | `openDb`, `requested`, `committed`, `STORES`; `Cache` (`applyPage`, `applyEvent`, `replaceAll`, `item`) |
| F14 | `Endpoint<R>`, `QueryItem`, `GatewayClient` (`call`), `GatewayError` (`kind`, `status`, `refusal`); `TestClock`, `settle`, `ScriptedFetch`, `SentRequest` |
| F17, W2-1 | `SyncChange` (`snapshots`, `messages`, `holds`, `resynced`, `serverTime`), `SyncState`, `Connection`; `test/support/pages.ts` (`syncPage`, `itemEvent`, `sseOf`, `refusal`) |
| F19, W2-1 | `Route`, `routePath`, `HistoryState`, `cleanHistoryState`, `pageTitle`; `Layout`, `layoutFor` |
| F21 | `signalOf`; the test ids `app`, `freshness`, `list`, `detail` |
| W2-2 | `HoldAccepted`, `ChatOpened`, `decodeHoldAccepted`, `decodeChatOpened`; `readItem`, `heldChat`, `openChat` |
| W2-4 | `deviceCanAct`, `paneSession`; `EscapeAction`, `chatAction`, `replyAction`; `LocalState`, `Run`; `navigationTitle` |
| W2-8 | `MarksStore`, `DraftStore` (`get`, `set`, `remove`), `TimingLog` (`corrected`) |
| W2-9, W2-24 | `RowAction` (its `doneForNow`), `rowActionName`; `StreamSelection`, `StreamKeyEffect` |
| W2-10 | `ItemCopies`, `Shown`; `Strip`, `offersUndoOfHold`, `OUTCOME_MS` |
| W2-11 | `AnswerBar`, `ItemScreen`, `ShownScreen`, `shownScreen`, `TypeSize`, `OptionButton` |
| W2-12 | `KeyAction`, `KeyPress`, `KeyContext`, `keyAction`; `ItemPager`, `Walk` |
| W2-14 | `Outbox` (`all`, `due`, `expiredMessages`, `remove`, `take`), `OutboxEntry`, `OutboxRefused`, `OUTBOX_WINDOW_MS` |
| W2-15 | `LockPort`, `LOCK_OUTBOX`; `TestLocks`, `TestChannel` |
| W2-16 to W2-18 | `AnswerFlow` (`strip`, `marks`, `answer`, `undo`, `write`, `flush`, `itemsChanged`, `holdsChanged`, `tick`, `close`, `reply`, `heldChat`, `openChat`), `FlowResult`, `UndoOutcome`, `WriteOp`, `FlowDeps` |
| W2-20, W2-21 | `foldedLines`; `Markdown.tsx` (W2-26) draws a text through `parseBlocks`, `parseInline` and `links.ts` |
| W2-22 | `InboxSession` (`stream`, `flow`, `timing`, `local`, `purges`, `line`, `stored`, `whole`, `resolveTag`, `tagOf`, `markOpened`, `changed`, `tick`, `purge`, `setVisible`, `inputNoted`, `close`, and W2-26's `onItemChanged`), `SessionDeps`; `src/ports.ts` |
| W2-26 to W2-28 | `ItemScreen.tsx` (which draws `Later` for a chat), `ItemBar.tsx` (`menu-chat`), `Panel.tsx`, `AnswerBar.tsx`, `ReplySheet.tsx`, `Sheet.tsx`, `Strip.tsx`, `ui/keys.ts` (`pressOf`, `fieldHasFocus`), the one `keydown` listener in `App.tsx` |
| W2-29 | `e2e/support/fleet.ts` (`fleet`, `scan`, `openForm`, `declare`, `paneText`, `paneKeys`), `e2e/support/page.ts` (`setVisibility`, `goOffline`, `goOnline`, `alter`, `watch`, `row`, `openItem`, `setHold`, `dump`) |

## What this plan needs changed in the earlier plans

Each row is something this plan needs that the earlier plans do not produce, or produce otherwise. The task named makes the change itself, with its own tests, so that this plan runs whether or not the coordinator folds the row into the earlier plan first; where a row is already there when its task runs, under the name given, the task adds only the test.

| # | Needed | Why | Where |
|---|---|---|---|
| X1 | `Cache`'s writes of a snapshot whose `positron` is true also delete that id's stored draft and its waiting messages, in the same transaction, and hand the removed entries out through `takeTurnedPositron()` | C1.6: "The app's write of the chat's first Positron snapshot removes the chat's queued messages from the outbox, in the same transaction". F13's writes touch the store `cache` alone, and W2 deletes a Positron item's draft only when something sets it | F13's `src/core/store/cache.ts` (Task 1) |
| X2 | `HistoryState` gains `from?: "item"`, kept by `cleanHistoryState` only for that word | Next and Done for now in a chat opened over an item's screen go back to it; opened any other way they go on to the pass's next item (S5.7). The word is the client's own | F19's `src/core/app/routes.ts` (Task 1) |
| X3 | `KeyAction` gains `{ type: "sendAndNext" }`, and `KeyContext.screen` the value `"chat"`, with the chat's row of the key table | section 8's Chat row; W2-12 says the send-and-next row is this plan's | W2-12's `src/core/app/keyMap.ts` (Task 4) |
| X4 | `menu-chat` (`Chat with the session`) is offered on every item that is no chat and whose asker has a session, and calls `POST /v1/chats` with that session | W2-26 offers it only where the item's own Chat escape opens a chat, and W2-24 routes it through `POST /v1/items/{id}/chat`. The native menu opens any listed session's chat by `POST /v1/chats` (C3.4, S7.8; `ItemPagerView.swift:308`), which is phase 2A's row 11 | W2-26's `src/ui/item/ItemBar.tsx` (Task 17) |
| X5 | `Panel.tsx` and `AnswerBar.tsx` draw from props (a `ShownScreen`, an armed key, the callbacks of each control, and what a collapsed panel keeps), not from an `ItemScreenModel` | the chat pins the same panel over its composer (S7.2), for a question that no pager walks | W2-26's components (Task 17) |
| X6 | `StreamKeyEffect` gains `{ type: "done"; id: string }`, which `E` gives on a selected chat's row, and the row's `doneForNow` action and that effect call `flow.write({ type: "done", chatId }, null)` | W2-24 leaves a chat's Done for now to this plan | W2-24's `selection.ts`, `StreamScreen.tsx`, `Row.tsx` (Task 17) |
| X7 | `ItemScreen.tsx` draws the chat screen for an item of kind `chat`; `Later`'s view `chat` is retired | W2-26 | (Task 14) |
| X8 | `readEnv()` gains `loopPid: number`, the `dev-fleet run` process, written by the global setup; the teardown reads the environment file again before it stops the loop | the handover's row 7 needs the fleet's loop held still for a moment, and the handover's rows need the fleet started again, with a loop of a new pid | F22's `e2e/global-setup.ts`, `e2e/global-teardown.ts`, `e2e/support/env.ts` (Task 18) |
| X9 | The approved router copy that F22's setup approves carries the handover: `AGENT_INBOX_DIALOG_COMMIT` names a commit whose Health reads `R1 R2 R6 R8 Handover` | CC-74 and CC-75 apply only while the copy carries the marker (C8.9) | the coordinator names the commit; Task 18 checks it and stops when it is absent |

Additions that W2's Appendix B leaves to this plan, each made by the task named: `Outbox.enqueueMessage` and `moveMessageToDraft` and the seen marks of `MarksStore` (Task 7); the flow's `track`, the op `done`, the text put back and a message's flush (Task 8); `collapsedPanel` and `heldChatReturns` (Task 4); `InboxSession`'s chats (Task 13).

Not asked, and stated so that nobody adds it: a store for chat messages (7.3 forbids it); the answer journal (the plan that builds `security/`: this plan's write endpoints name their journal ids, as W2's do); a `BroadcastChannel` message for chats (7.8 names four coordinations and no more).

## What this plan needs from the gateway stream

Tasks 1 to 17 need nothing of it. Tasks 18 to 22 need the foundation's G1 to G9 and W2's G10 merged into this branch, W2-29's harness done, the fixture fleet as `gateway/README.md` describes it with `dev-fleet bind`, `later`, `menu`, `scan` and `declare`, and row X9's commit. An implementer who finds one missing stops and says so.

## File structure

Created by this plan, under `web/`; a file an earlier plan made and this plan changes is marked (F) or (W2).

```
src/
  core/
    lines.ts (F)               Appendix A's members (Task 3)
    wire/chat.ts               a page of messages (Task 2)
    net/endpoints.ts (F)       the five chat calls (Task 2)
    store/cache.ts (F)         what a Positron snapshot takes out of the stores (Task 1)
    store/marks.ts (W2)        a chat's last message seen (Task 7)
    store/outbox.ts (W2)       a message's entry, and its move to a draft (Task 7)
    app/routes.ts (F)          HistoryState.from (Task 1)
    app/keyMap.ts (W2)         the chat's keys (Task 4)
    app/session.ts (W2)        the chats of a pairing (Task 13)
    item/itemScreen.ts (W2)    collapsedPanel (Task 4)
    item/escapeAction.ts (W2)  heldChatReturns (Task 4)
    item/answerFlow.ts (W2)    track, done, text put back, a message's flush (Task 8)
    chat/entries.ts            entries in their order, folding, a message's parts (Task 5)
    chat/drawn.ts              DrawnList and ShownAtTap (Task 6)
    chat/model.ts              a chat as its screen shows it (Tasks 9, 10)
    chat/pinned.ts  questions.ts   the questions pinned over the composer (Task 11)
    chat/scroll.ts             ChatScroll, ChatList, the place kept (Task 12)
    chat/sessionChat.ts        POST /v1/chats (Task 13)
    chat/goOn.ts               where Next and Done for now go (Task 15)
  ui/
    viewport.ts                the height the on-screen keyboard leaves (Task 16)
    chat/ChatScreen.tsx  ChatBar.tsx  MessageList.tsx  Message.tsx  tap.ts      (Task 14)
    chat/Composer.tsx  Chips.tsx  ChatBottom.tsx  ConfirmDialog.tsx             (Task 15)
    chat/listScroll.ts                                                          (Task 16)
    chat/PinnedQuestions.tsx                                                    (Task 17)
    item/ItemScreen.tsx (W2)  ItemBar.tsx (W2)  Panel.tsx (W2)  AnswerBar.tsx (W2)   (Tasks 14, 17)
    stream/StreamScreen.tsx (W2)  Row.tsx (W2)                                  (Task 17)
  styles/chat.css                                                               (Tasks 14 to 17)
test/
  core/chat/...                one test file for each module above
  types/tap.typetest.ts        what must not compile (Tasks 2, 6)
e2e/
  support/chat.ts              (Task 18)
  chat-harness.spec.ts         (Task 18)
  chat.spec.ts                 (Task 19)
  handover.spec.ts  zzz-handover-rows.spec.ts   (Task 20)
  chat-scroll.spec.ts          (Task 21)
  chat-positron.spec.ts        (Task 22)
```

Not made by this plan, and which plan makes it: the pane behind the chat's Pane control and a session's detail (W4: the control pushes W2's `view: "pane"`, which draws `Later`); starting a chat from the Fleet's rows and the conductors' list (W4, by Task 13's `openSessionChat`); history's `Done for now 16:05` rows, Health's `Capabilities` line, the key map's sheet and the palette (W5); `security/` (the plan after it); a chat's notification and its reply from a card (W6).

---

### Task 1: What the earlier plans' modules gain for chat: a Positron snapshot's sweep, the state's `from`, and the scans of the tap and the scroll

**Files:**
- Modify: `src/core/store/cache.ts`, `src/core/app/routes.ts`, `test/policy/scan.ts`
- Test (each an addition to the earlier plan's file): `test/core/store/cache.test.ts`, `test/core/app/routes.test.ts`, `test/policy/sources.test.ts`

**Interfaces:**
- Consumes: `Cache` (F13); `OutboxEntry` (W2-14, as a type); `requested`, `committed` (F12); `HistoryState`, `cleanHistoryState` (F19, W2-1); `Finding` (F3); `item`, `fixture` (Conventions).
- Produces (rows X1 and X2, and the scans Review Focus 1 and 4 rest on):
  - `Cache.applyPage`, `applyEvent` and `replaceAll`: where the write is handed a snapshot whose `positron` is true, whether it then keeps it or, for one out of the stream, deletes its key, the same transaction, opened over `cache`, `outbox` and `drafts`, also deletes the record `draft:<that id>` of `drafts` and every record of `outbox` whose `kind` is `message` and whose `target` is that id. A write that is handed no Positron snapshot is as it was. `Cache.takeTurnedPositron(): OutboxEntry[]`: the entries those writes removed since it was last called, oldest first (by `given_at`, then `id`), each handed out once and kept in memory only; a write that failed removed nothing and reports nothing.
  - `HistoryState.from?: "item"`.
  - `scanTap(file: string, text: string): Finding[]`: `takeAtTap(` anywhere but `src/core/chat/drawn.ts` and `src/ui/chat/tap.ts` (rule `tap-take`); `newestAgentMessageId(` anywhere but `src/core/chat/drawn.ts` (rule `shown-name`); `as ShownAtTap` (any spacing) anywhere but `src/core/chat/drawn.ts` (rule `tap-cast`); and in `src/ui/chat/tap.ts` the word `await`, `async` or `.then(` (rule `tap-await`).
  - `scanChatScroll(file: string, text: string): Finding[]`: in a file under `src/ui/chat/` other than `listScroll.ts`, an assignment to `scrollTop` or `scrollLeft` (`=`, `+=`, `-=`, never `==` or `===`) or a call of `scrollTo(`, `scrollBy(` or `scrollIntoView(` (rule `scroll-write`); in any file under `src/ui/chat/` and in `src/styles/chat.css`, the word `smooth`, or the property `scroll-behavior` with no letter or hyphen before it, so that `overscroll-behavior` is none (rule `scroll-animated`, one finding for a line); in `src/ui/chat/listScroll.ts`, `scrollTo(`, `scrollBy(`, `scrollIntoView(`, `requestAnimationFrame(`, `setTimeout(` or `setInterval(` (rule `scroll-later`: a move is made in the task that decided it).

- [ ] **Step 1: Write the failing tests**, each added to the file named.

`cache.test.ts`, with `CHAT = "chat:e6f7a8b9-1794060000"`, `turned = item("chat-handover", { positron: true, withheld: true, rev: 2 })`, `M1 = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"`, `M2 = "7d3e9c1a-5b2f-4e8d-9a6c-1f2e3d4c5b6a"`, and `entry(id, target, givenAt, kind)` an `OutboxEntry` whose `text` is `"WAITING WORDS " + id` for a message:

```ts
it("aChatThatTurnsPositronTakesItsDraftAndItsWaitingMessagesOutOfTheStores", async () => {
  // drafts: "draft:" + CHAT = "half a thought", "draft:qna:2b3b5c56de32" = "kept".
  // outbox: entry(M2, CHAT, "2026-11-07T22:20:06.000Z", "message"), entry(M1, CHAT, "2026-11-07T22:20:05.000Z", "message"),
  //         a message for chat:48d63b54-1793914207, and an answer for qna:2b3b5c56de32.
  expect(await cache.applyEvent(1044, { item: turned })).toBe(true);
  expect(await keysOf("drafts")).toEqual(["draft:qna:2b3b5c56de32"]);
  expect((await recordsOf("outbox")).map((e) => e.target).sort()).toEqual(["chat:48d63b54-1793914207", "qna:2b3b5c56de32"]);
  const removed = cache.takeTurnedPositron();
  expect(removed.map((e) => [e.id, e.text])).toEqual([[M1, "WAITING WORDS " + M1], [M2, "WAITING WORDS " + M2]]);   // oldest first
  expect(cache.takeTurnedPositron()).toEqual([]);                                 // handed out once
  for (const name of STORES) expect(JSON.stringify(await recordsOf(name)), name).not.toContain("WAITING WORDS " + M1);
});
it("everyWriteOfAPositronSnapshotSweepsAndAPersonalOneSweepsNothing", async () => {
  // The same stores, each time afresh: through applyPage(page([turned], 1044), 0) and through replaceAll([turned], 1044, T0): swept as above.
  // applyEvent(1044, { item: item("chat-handover") }) (personal): both drafts and all four entries stay; takeTurnedPositron() is [].
  // A Positron item that is no chat, c17-positron, with a draft under its id: the draft goes (W2-8's rule, here at the write).
});
it("aWriteThatFailsSweepsNothing", async () => {
  // applyPage of [turned, the unstorable item of F13's aPageIsOneTransaction] rejects: the draft and the four entries stay; takeTurnedPositron() is [].
});
```

`routes.test.ts`:

```ts
it("the state's from is the client's one word", () => {
  const over = { v: 1, item_id: "chat:e6f7a8b9-1794060000", from: "item" };
  expect(cleanHistoryState(over)).toEqual(over);
  for (const from of ["Item", "stream", "archive-migrate", 7, null]) expect(cleanHistoryState({ v: 1, from })).toEqual({ v: 1 });
});
```

`sources.test.ts`:

```ts
it("onlyTheDrawnRecordNamesAMessageAndOnlyTheTapHelperTakesIt", () => {
  expect(scanTap("src/core/chat/model.ts", "const shown = newestAgentMessageId(this.entries);")).toEqual([expect.objectContaining({ rule: "shown-name" })]);
  expect(scanTap("src/ui/chat/Composer.tsx", "onClick={() => model.send(drawn.takeAtTap())}")).toEqual([expect.objectContaining({ rule: "tap-take" })]);
  expect(scanTap("src/core/chat/model.ts", "send({ shown_message_id: id } as ShownAtTap)")).toEqual([expect.objectContaining({ rule: "tap-cast" })]);
  expect(scanTap("src/ui/chat/tap.ts", "return async () => { await ready; act(drawn.takeAtTap()); };")).toEqual(expect.arrayContaining([expect.objectContaining({ rule: "tap-await" })]));
  expect(scanTap("src/ui/chat/tap.ts", "return () => { const tap = drawn.takeAtTap(); act(tap); };")).toEqual([]);
  expect(scanTap("src/core/chat/drawn.ts", "return box(newestAgentMessageId(this.committed)) as ShownAtTap;")).toEqual([]);
  expect(scanTap("src/core/chat/model.ts", "async send(tap: ShownAtTap | null): Promise<void>")).toEqual([]);
});
it("nothingInTheChatScrollsButTheOneAdapter", () => {
  for (const line of ["el.scrollTop = el.scrollHeight;", "list.scrollTop += 40", "node.scrollIntoView()", "el.scrollTo({ top: 0 })", "window.scrollBy(0, 10)"])
    expect(scanChatScroll("src/ui/chat/MessageList.tsx", line), line).toEqual([expect.objectContaining({ rule: "scroll-write" })]);
  expect(scanChatScroll("src/ui/chat/MessageList.tsx", "if (el.scrollTop === 0) more();")).toEqual([]);
  expect(scanChatScroll("src/ui/chat/listScroll.ts", "el.scrollTop = target;")).toEqual([]);
  for (const line of ["requestAnimationFrame(() => apply(move));", "setTimeout(() => apply(move), 50);", "el.scrollTo(0, target);"])
    expect(scanChatScroll("src/ui/chat/listScroll.ts", line), line).toEqual([expect.objectContaining({ rule: "scroll-later" })]);
  expect(scanChatScroll("src/styles/chat.css", ".chat-list { scroll-behavior: smooth; }")).toEqual([expect.objectContaining({ rule: "scroll-animated" })]);
  expect(scanChatScroll("src/ui/chat/listScroll.ts", 'el.scrollIntoView({ behavior: "smooth" });').map((f) => f.rule).sort()).toEqual(["scroll-animated", "scroll-later"]);
  expect(scanChatScroll("src/styles/chat.css", ".chat-list { overscroll-behavior: contain; overflow-anchor: none; }")).toEqual([]);
  expect(scanChatScroll("src/ui/stream/StreamScreen.tsx", "el.scrollTop = 0;")).toEqual([]);          // the rule is the chat's
});
```

And the two scans join `the sources are clean` (every file under `src`).

- [ ] **Step 2: Run** `npm test -- test/core/store/cache.test.ts test/core/app/routes.test.ts test/policy/sources.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement** the three changes. In `cache.ts` the transaction's store list grows only when the write is handed a Positron snapshot; the outbox is read whole inside it (`getAll`), since W2's store has no index; the removed entries join the in-memory list only when the transaction completes.

- [ ] **Step 4: Run** `npm test`. Expected: PASS, the earlier suites included.

- [ ] **Step 5: Prove the two scans by planted violations**, one at a time, each run FAILS on `the sources are clean` and is then removed: (a) `src/core/planted.ts` holding `declare function newestAgentMessageId(e: unknown): string | null; export const f = (e: unknown) => newestAgentMessageId(e);`; (b) `src/ui/chat/Planted.tsx` holding `export const P = (p: { el: HTMLElement }) => { p.el.scrollTop = 0; return null; };`. After the last, `git status --short` shows only this task's files.

- [ ] **Step 6: Commit**: subject `web: what chat needs of the earlier modules: a Positron snapshot sweeps its draft and waiting messages, the state's from, the scans of the tap and the scroll`; paths `web/src/core/store/cache.ts web/src/core/app/routes.ts web/test/policy/scan.ts web/test/policy/sources.test.ts web/test/core/store/cache.test.ts web/test/core/app/routes.test.ts`.

### Task 2: A page of messages, and the five chat calls (C3.2, C3.4)

**Files:**
- Create: `src/core/wire/chat.ts`, `test/types/messageBody.typetest.ts`
- Modify: `src/core/net/endpoints.ts`
- Test: `test/core/wire/chat.test.ts`, `test/core/net/endpoints.test.ts` (additions), `test/policy/types.test.ts` (one addition)
- Modify: `test/PORT-LEDGER.md`

**Ports:** of `Wire/Responses.swift` the messages page; of `Wire/Bodies.swift` `MessageBody` and `ResendBody`; of `Net/Endpoints.swift` `messages`, `postMessage`, `resend`, `done`, `openChat(session:)`.

**Interfaces:**
- Consumes: `Endpoint<R>` (F14); the readers, `JsonValue`, `isItemId`, `isUuid`, `isSessionId`, `isAgentMessageId` (F4); `isChatId` (F7); `ChatMessage`, `decodeChatMessage` (F9); `HoldAccepted`, `ChatOpened`, `decodeHoldAccepted`, `decodeChatOpened` (W2-2); `canonicalBytes` (F6); `encodeQuery` (F10).
- Produces:
  - `chat.ts`: `export interface MessagesPage { messages: (ChatMessage | null)[]; more: boolean }` (a message that cannot be read is `null` and costs the others nothing); `export function decodeMessagesPage(raw: JsonValue): MessagesPage`.
  - `endpoints.ts`, each signed `sig`, a body passed whole:

```ts
export interface MessageBody { message_id: string; text: string; as_command: boolean; confirm: string | null; hold_ms: number; shown_message_id: string | null }
export interface ResendBody { resend_id: string; hold_ms: number; shown_message_id: string | null }
export const MESSAGES_LIMIT = 200;
export function startChat(sessionId: string): Endpoint<ChatOpened>;                         // POST /v1/chats ; {"session"}
export function chatMessages(chatId: string, before: number | null, limit?: number): Endpoint<MessagesPage>;   // GET /v1/chats/{id}/messages ; limit 200 unless given
export function postMessage(chatId: string, body: MessageBody, journalId: string): Endpoint<HoldAccepted>;     // journal { id: journalId, kind: "message" }
export function resendMessage(chatId: string, messageId: string, body: ResendBody, journalId: string): Endpoint<HoldAccepted>;   // POST .../messages/{message_id}/resend ; journal kind "message"
export function chatDone(chatId: string, holdMs: number): Endpoint<HoldAccepted>;           // POST /v1/chats/{id}/done ; {"hold_ms"}
```

  A `chatId` must pass `isItemId` and `isChatId`, a `sessionId` `isSessionId`, a `messageId` of a Send again `isUuid`, and a body's `shown_message_id` must be `null` or pass `isAgentMessageId`; else the function throws a `RangeError` and nothing is built. The two body types have no optional member: an object without `shown_message_id` is neither (7.7 point 5).

- [ ] **Step 1: Write the failing tests.**

`endpoints.test.ts`, with `text` as W2-2's test has it, `CHAT = "chat:e6f7a8b9-1794060000"`, `M = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"`, `R = "8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f"`:

```ts
it("theKeyIsSentAsNullNeverLeftOut", () => {
  const none: MessageBody = { message_id: M, text: "Append speed most.", as_command: false, confirm: null, hold_ms: 3000, shown_message_id: null };
  expect(text(postMessage(CHAT, none, M))).toBe('{"as_command":false,"confirm":null,"hold_ms":3000,"message_id":"' + M + '","shown_message_id":null,"text":"Append speed most."}');
  expect(text(postMessage(CHAT, { ...none, shown_message_id: "m-2004" }, M))).toContain('"shown_message_id":"m-2004"');
  expect(text(resendMessage(CHAT, M, { resend_id: R, hold_ms: 3000, shown_message_id: null }, R))).toBe('{"hold_ms":3000,"resend_id":"' + R + '","shown_message_id":null}');
  for (const e of [postMessage(CHAT, none, M), resendMessage(CHAT, M, { resend_id: R, hold_ms: 0, shown_message_id: null }, R)])
    expect(Object.keys(e.body as object)).toContain("shown_message_id");
});
it("theChatCallsAreC34s", () => {
  const post = postMessage(CHAT, { message_id: M, text: "x", as_command: true, confirm: "pause", hold_ms: 0, shown_message_id: "m-2004" }, M);
  expect([post.method, post.path, post.signWith, post.journal]).toEqual(["POST", "/v1/chats/" + CHAT + "/messages", "sig", { id: M, kind: "message" }]);
  const again = resendMessage(CHAT, M, { resend_id: R, hold_ms: 3000, shown_message_id: "m-2004" }, R);
  expect([again.path, again.journal]).toEqual(["/v1/chats/" + CHAT + "/messages/" + M + "/resend", { id: R, kind: "message" }]);
  expect([chatDone(CHAT, 3000).path, text(chatDone(CHAT, 3000))]).toEqual(["/v1/chats/" + CHAT + "/done", '{"hold_ms":3000}']);
  expect([startChat("7e8f9a0b-1794020000").path, text(startChat("7e8f9a0b-1794020000"))]).toEqual(["/v1/chats", '{"session":"7e8f9a0b-1794020000"}']);
  expect(encodeQuery(chatMessages(CHAT, null).query)).toBe("limit=200");
  expect(encodeQuery(chatMessages(CHAT, 995, 50).query)).toBe("before=995&limit=50");
  expect(chatMessages(CHAT, null).body).toBeNull();
});
it("nothingOutOfFormReachesAChatCall", () => {
  const body = { message_id: M, text: "x", as_command: false, confirm: null, hold_ms: 0, shown_message_id: null };
  for (const bad of ["qna:2b3b5c56de32", "chat:../x", "archive-migrate", ""]) expect(() => postMessage(bad, body, M), bad).toThrow(RangeError);
  for (const bad of ["m-0", "M-2004", "m-2004 ", "2004", M, "Shall I migrate it tonight?"])
    expect(() => postMessage(CHAT, { ...body, shown_message_id: bad }, M), bad).toThrow(RangeError);
  expect(() => resendMessage(CHAT, "m-2004", { resend_id: R, hold_ms: 0, shown_message_id: null }, R)).toThrow(RangeError);   // only John's own message is sent again
  expect(() => startChat("ares pipeline")).toThrow(RangeError);
});
```

`chat.test.ts`: `aPageOfMessagesKeepsEveryFieldAndLosesOnlyWhatItCannotRead` (the sample `chat-messages` decodes to fourteen messages, `more` false, the first `m-1000` with its `ask`, John's `8e9f0a1b-...` with `delivery.resend` true and `delivery.line` `Held: nothing sent`; with one element replaced by `7`, that place is `null` and thirteen read; a `more` that is no boolean throws `DecodeError` whose message holds no text of a message).

`test/types/messageBody.typetest.ts`, whole:

```ts
import type { MessageBody, ResendBody } from "../../src/core/net/endpoints";
const whole: MessageBody = { message_id: "m", text: "t", as_command: false, confirm: null, hold_ms: 0, shown_message_id: null };
// @ts-expect-error the key is never left out of a message (7.7 point 5)
const without: MessageBody = { message_id: "m", text: "t", as_command: false, confirm: null, hold_ms: 0 };
// @ts-expect-error nor out of a Send again
const again: ResendBody = { resend_id: "r", hold_ms: 0 };
// @ts-expect-error and undefined is no null
const undef: MessageBody = { ...whole, shown_message_id: undefined };
void [whole, without, again, undef];
```

`types.test.ts` gains `aBodyWithoutTheKeyDoesNotCompile`: that file holds three `@ts-expect-error`, and W2-10's compile of the whole project still prints nothing and exits 0.

Translate, from `HandoverWireContractTests.swift`: `bothBodiesNameTheMessageShownOrNull`, `anAgentMessagesIdIsMAndASeq` (on F4's `isAgentMessageId`); from `WireModelsTests.swift`: `messageBodyEmitsNulls`; from `GatewayClientContractTests.swift`: `everyCallOfC31`, its rows for these five calls.

- [ ] **Step 2: Run** `npm test -- test/core/wire/chat.test.ts test/core/net/endpoints.test.ts test/policy/types.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `chat.ts` and the five functions.

- [ ] **Step 4: Run.** PASS; then `npm test`.

- [ ] **Step 5: Prove the type test by a planted violation**: delete the comment line above `const without` in `messageBody.typetest.ts`; `npm test -- test/policy/types.test.ts` FAILS, naming TS2741; restore the line; it PASSES.

- [ ] **Step 6: Ledger**: `HandoverWireContractTests.swift`: `part`, two taken, the two outbox tests Task 7's, `theCopysSixthMarkerReadsFalseWhenAbsentAndIsNamedLast` F9's `Health` (W5 draws it). `WireModelsTests.swift`: `messageBodyEmitsNulls` entered. `GatewayClientContractTests.swift`: `everyCallOfC31` now holds these five.

- [ ] **Step 7: Commit**: subject `web: a page of messages and the five chat calls, a message's and a Send again's body never without shown_message_id`; paths `web/src/core/wire/chat.ts web/src/core/net/endpoints.ts web/test/core/wire/chat.test.ts web/test/core/net/endpoints.test.ts web/test/types/messageBody.typetest.ts web/test/policy/types.test.ts web/test/PORT-LEDGER.md`.

### Task 3: The lines this plan composes

**Files:**
- Modify: `src/core/lines.ts`
- Test: `test/core/lines.test.ts` (additions)
- Modify: `test/PORT-LEDGER.md`

**Interfaces:**
- Consumes: the earlier plans' `lines.ts`.
- Produces: every member of Appendix A, under the name and with the parameters the appendix gives.

- [ ] **Step 1: Write the failing test.**

```ts
it("the chat's lines", () => {
  expect(L.sessionRestarted("14:40")).toBe("Session restarted 14:40: new conversation");
  expect(L.freshContext("14:40")).toBe("Fresh context 14:40");
  expect([L.youInThePane("git status"), L.youInThePane(null)]).toEqual(["You, in the pane: git status", "You, in the pane"]);
  expect(L.anotherSessionSentAMessage).toBe("Another session sent a message");
  expect(L.confirmControl("pause ingest-steward: it stops nudging and offering")).toBe("Confirm: pause ingest-steward: it stops nudging and offering.");
  expect([L.messageTo("archive-migrate"), L.doneForNow("archive-migrate")]).toEqual(["Message to archive-migrate \u00B7 Undo", "Done for now \u00B7 archive-migrate \u00B7 Undo"]);
  expect([L.afterOtherInput, L.message, L.showMore, L.sendAgain, L.openInNewWindow]).toEqual(["after other input", "Message", "Show more", "Send again", "Open in New Window"]);
  expect(L.textTooLong).toBe("Too long: at most 4000 characters.");
  expect(L.offlineOpens).toBe("Offline: opens when hera answers");
});
```

Translate `ChatModelContractTests.theChatScreensOwnWordsReadAsWritten` and `theChatsLinesReadAsWritten`.

- [ ] **Step 2: Run** `npm test -- test/core/lines.test.ts`. Expected: the new test FAILS.

- [ ] **Step 3: Implement** the members, each with a one-line comment naming its source as Appendix A does.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `ChatModelContractTests.swift`: begun as `part`, two taken, the rest named with Tasks 5, 6, 9, 10 and 11.

- [ ] **Step 6: Commit**: subject `web: the chat's lines, each from C11, the design or Lines.swift`; paths `web/src/core/lines.ts web/test/core/lines.test.ts web/test/PORT-LEDGER.md`.

### Task 4: What W2 left to chat in the item's modules and the key map: the collapsed panel, the return after an Undo, the chat's keys

**Files:**
- Modify: `src/core/item/itemScreen.ts`, `src/core/item/escapeAction.ts`, `src/core/app/keyMap.ts`
- Test: `test/core/item/itemScreen.test.ts`, `test/core/item/canAct.test.ts`, `test/core/app/keyMap.test.ts` (additions to each)
- Modify: `test/PORT-LEDGER.md`

**Ports:** `CollapsedPanel` of `Item/ItemScreen.swift`; `HeldChatReturn` of `Item/EscapeAction.swift`; of `App/KeyMap.swift` the chat's keys and `sendAndNext`.

**Interfaces:**
- Consumes: `ItemScreen`, `AnswerBar` (W2-11); `Command` (F7); `UndoOutcome` (W2-16); `KeyAction`, `KeyPress`, `KeyContext`, `keyAction` (W2-12).
- Produces:
  - `itemScreen.ts`: `export interface CollapsedPanel { command: Command | null; wholeQuestion: boolean }`; `collapsedPanel(screen: ItemScreen, bar: AnswerBar): CollapsedPanel`: what a pinned panel keeps while John writes: the command, whole, whenever the screen has one, and the question whole for a bar of type `options` that arms; any other panel keeps its question's first line.
  - `escapeAction.ts`: `export interface HeldChatReturn { itemId: string; chatId: string }`; `heldChatReturns(opened: HeldChatReturn | null, p: { target: string; chatId: string; itemScreenBeneath: boolean; outcome: UndoOutcome }): boolean`: true only when the outcome is `undone` or `waiting`, `opened` is not `null`, an item screen lies beneath, `target` is not the chat's own id, and `opened` names that target and that chat.
  - `keyMap.ts` (row X3): `KeyAction` gains `{ type: "sendAndNext" }`; `KeyContext.screen` is `"stream" | "item" | "chat"`. **The chat's row of the table.** A press with `repeat` true is no action. `Enter` with `meta` or `ctrl`, without `alt`: `send` without `shift`, `sendAndNext` with it, whether or not a field has focus, while no sheet is open. While a field has focus every other press but `Escape` (`escape`) is no action. With no field focused and no modifier: `j` and `ArrowDown` `next`; `c` `chat`; `p` `pane`; `e` `markReadOrDone`; `z` `undo`; `Escape` `escape`; every other key, the digits, `y`, `n`, `k`, `r`, `o`, `Enter` and Space among them, no action. On the screens `stream` and `item` the table is W2-12's, unchanged, and `Enter` with `meta` or `ctrl` and `shift` is no action there.

- [ ] **Step 1: Write the failing tests.** `keyMap.test.ts`, with `press` as W2-12's test has it:

```ts
const chat: KeyContext = { screen: "chat", fieldFocused: false, sheetOpen: false, armed: false }, writing: KeyContext = { ...chat, fieldFocused: true };
it("theKeysOfAChat", () => {
  expect(["j", "ArrowDown", "c", "p", "e", "z", "Escape"].map((k) => keyAction(press(k), chat)?.type)).toEqual(["next", "next", "chat", "pane", "markReadOrDone", "undo", "escape"]);
  for (const k of ["1", "9", "y", "n", "k", "ArrowUp", "r", "o", "Enter", " ", "/"]) expect(keyAction(press(k), chat), k).toBeNull();   // no key answers a pinned question
  for (const context of [chat, writing]) {
    expect(keyAction(press("Enter", { meta: true }), context)).toEqual({ type: "send" });
    expect(keyAction(press("Enter", { ctrl: true }), context)).toEqual({ type: "send" });
    expect(keyAction(press("Enter", { meta: true, shift: true }), context)).toEqual({ type: "sendAndNext" });
    expect(keyAction(press("Enter", { ctrl: true, shift: true }), context)).toEqual({ type: "sendAndNext" });
    expect(keyAction(press("Enter", { meta: true, repeat: true }), context)).toBeNull();
    expect(keyAction(press("Enter", { meta: true, alt: true }), context)).toBeNull();
  }
  for (const k of ["j", "c", "p", "e", "z", "Enter"]) expect(keyAction(press(k), writing), k).toBeNull();            // typed into the composer
  expect(keyAction(press("Escape"), writing)).toEqual({ type: "escape" });
  expect(keyAction(press("Enter", { meta: true, shift: true }), { ...chat, sheetOpen: true })).toBeNull();
  expect(keyAction(press("Enter", { meta: true, shift: true }), { screen: "item", fieldFocused: true, sheetOpen: true, armed: false })).toBeNull();
});
```

`itemScreen.test.ts`: translate `ItemScreenContractTests.aCollapsedPanelKeepsTheCommandAndAnArmedQuestion`. `canAct.test.ts`: translate `EscapeActionContractTests.onlyTheUndoOfTheHeldChatThatOpenedTheChatReturnsToTheItem` and `theChatGoesBackOnlyAfterAnUndoThatTookEffectOrWaits`. Translate `KeyMapTests.table`, its rows for `send` and `sendAndNext`.

- [ ] **Step 2: Run** `npm test -- test/core/item/itemScreen.test.ts test/core/item/canAct.test.ts test/core/app/keyMap.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement** the three additions.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `ItemScreenContractTests.swift`: `done`. `EscapeActionContractTests.swift`: `done`. `KeyMapTests.swift`: `part`, the palette's, the search's, the sidebar's and the inspector's rows of `table` still owed by W4 and W5.

- [ ] **Step 6: Commit**: subject `web: the collapsed panel, the return after a held Chat's Undo, and the chat's keys with send and next`; paths `web/src/core/item/itemScreen.ts web/src/core/item/escapeAction.ts web/src/core/app/keyMap.ts web/test/core/item/itemScreen.test.ts web/test/core/item/canAct.test.ts web/test/core/app/keyMap.test.ts web/test/PORT-LEDGER.md`.

### Task 5: A chat's entries: their order, dividers, lines of other input, folding, and a message's parts (S7.2, S7.5, S7.7; C2.2)

**Files:**
- Create: `src/core/chat/entries.ts`, `test/support/chat.ts`
- Test: `test/core/chat/entries.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `ChatEntry`, `ChatModel.entries(from:timeZone:)`, `ordered`, `lineCount` and `firstUnread` of `Chat/ChatModel.swift`; `firstLines` and `split` of `app/AgentInbox/Views/ChatMessageView.swift`, which decide and so belong in core.

**Interfaces:**
- Consumes: `ChatMessage` (F9); `parseWireTime` (F4); `foldedLines` (W2-20); `lines`, `hm` (F5, Task 3).
- Produces:

```ts
export type ChatEntry = { type: "message"; message: ChatMessage; folded: boolean } | { type: "divider"; id: string; text: string } | { type: "muted"; id: string; text: string };
export function entryId(entry: ChatEntry): string;                    // the message_id of the message the entry shows
export const UNFOLDED_LINES = 12;
export const FOLDED_LINES = 3;
export function ordered(messages: readonly ChatMessage[]): ChatMessage[];     // oldest first: by at, then seq, then message_id
export function chatEntries(messages: readonly ChatMessage[], timeZone: string): ChatEntry[];
export function firstUnread(messages: readonly ChatMessage[], seenSeq: number | null): string | null;
export function foldedPreview(text: string, format: string): string[];       // at most three lines
export function splitAsk(text: string, ask: string | null): { before: string; ask: string } | null;
```

  **`chatEntries`' rules**, in `ordered`'s order: a message of John's whose `delivery.state` is `cancelled` is not listed; a message with a `divider` is a `divider` entry, its text `freshContext(hm(at))` for `fresh-context` and `sessionRestarted(hm(at))` for `restarted`, `binding-lost` and any value this build does not know; a message `from` `other` is a `muted` entry, `youInThePane(text)` when its `via` is `pane` (`youInThePane(null)` when it is withheld), else `anotherSessionSentAMessage`; every other message is a `message` entry, `folded` only for a message `from` `agent` that is not the newest agent message listed and whose text has more than 12 lines, counted at LF. `firstUnread` is the first message, in that order, `from` `agent` with no `divider` whose `seq` is above `seenSeq` (every such message when `seenSeq` is `null`). `foldedPreview`: for the format `markdown`, the first three of `foldedLines(text)`; for any other, the text's first three lines, cut at LF, their characters as sent. `splitAsk`: when `ask` is not empty and the text ends with it code unit for code unit, on a line of its own (the text is the ask alone, or the character before the ask is LF), the text before that LF and the ask; else `null`, and the text shows whole.
  - `test/support/chat.ts`: `rawMessagesOf(chatId: string): unknown[]` (the sample `chat-messages`' messages of that chat as the JSON holds them, in the sample's order, for a scripted answer); `messagesOf(chatId: string): ChatMessage[]` (the same, decoded); `handover: ChatMessage[]` (Conventions).

- [ ] **Step 1: Write the failing tests.**

```ts
it("entriesRunByTheTimeEachWasMadeThenBySeq", () => {
  expect(chatEntries(messagesOf("chat:48d63b54-1793914207"), "UTC").map(entryId)).toEqual(["m-995", "7d3e9c1a-5b2f-4e8d-9a6c-1f2e3d4c5b6a", "m-999",
    "m-996", "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "m-1000"]);                 // m-999 (21:31) before m-996 (22:02): the time decides, then the seq
  const [a, b] = [{ ...handover[0]!, at: "2026-11-07T22:00:00.000Z", seq: 9 }, { ...handover[1]!, at: "2026-11-07T22:00:00.000Z", seq: 4 }];
  expect(ordered([a, b]).map((m) => m.message_id)).toEqual(["m-2002", "m-2001"]);
});
it("eachDividerShowsItsLineAtItsTime", () => {
  const prose = chatEntries(messagesOf("chat:0a1b2c3d-1794000000"), "America/Los_Angeles");
  expect(prose[2]).toEqual({ type: "divider", id: "m-1009", text: "Session restarted 14:10: new conversation" });
  const fresh = { ...messagesOf("chat:0a1b2c3d-1794000000")[2]!, divider: "fresh-context" };
  expect(chatEntries([fresh], "UTC")).toEqual([{ type: "divider", id: "m-1009", text: "Fresh context 22:10" }]);
  expect(chatEntries([{ ...fresh, divider: "something-new" }], "UTC")[0]).toMatchObject({ text: "Session restarted 22:10: new conversation" });
});
it("onlyAnOlderAgentMessageOfMoreThanTwelveLinesFolds", () => {
  const lines = (n: number) => Array.from({ length: n }, (_, i) => "line " + (i + 1)).join("\n");
  const [older, newest, johns] = [{ ...handover[0]!, text: lines(13) }, { ...handover[3]!, text: lines(40) }, { ...handover[2]!, text: lines(40) }];
  const folded = (ms: ChatMessage[]) => chatEntries(ms, "UTC").map((e) => e.type === "message" && e.folded);
  expect(folded([older, johns, newest])).toEqual([true, false, false]);
  expect(folded([{ ...older, text: lines(12) }, newest])).toEqual([false, false]);
  expect(folded([older])).toEqual([false]);                                      // the newest agent message is always open
  expect(foldedPreview(lines(13), "plain")).toEqual(["line 1", "line 2", "line 3"]);
});
it("theQuestionAMessageEndsWithIsSetApartOnlyWhereItIsOnALineOfItsOwn", () => {
  expect(splitAsk("The 2025 archive is 41 GB in 312 files.\n\nShall I migrate it tonight?", "Shall I migrate it tonight?"))
    .toEqual({ before: "The 2025 archive is 41 GB in 312 files.\n", ask: "Shall I migrate it tonight?" });
  expect(splitAsk("Shall I migrate it tonight?", "Shall I migrate it tonight?")).toEqual({ before: "", ask: "Shall I migrate it tonight?" });
  expect(splitAsk("Done. Shall I migrate it tonight?", "Shall I migrate it tonight?")).toBeNull();     // not on a line of its own: nothing is moved
  expect([splitAsk("Day segments it is.", null), splitAsk("x", "")]).toEqual([null, null]);
});
```

Translate, from `ChatModelTests.swift`: `folding`, and the entries' half of `entriesUnreadAndBottom`; from `ChatModelContractTests.swift`: `eachDividerShowsItsLineAtItsTime`, `inputFromOutsideTheChatIsMutedAndKeptVerbatim`, `entriesRunByTheTimeEachWasMadeThenBySeq`, `onlyAnOlderAgentMessageOfMoreThanTwelveLinesFolds`, `anUndoneMessageIsNotListed`, and the pure half of `theChatOpensAtTheFirstAgentMessageNotSeen` (on `firstUnread`).

- [ ] **Step 2: Run** `npm test -- test/core/chat/entries.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `entries.ts`** to the rules above.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `ChatModelTests.swift`: `part`, one and a half taken, the rest Tasks 9 to 11's. `ChatModelContractTests.swift`: the six entered.

- [ ] **Step 6: Commit**: subject `web: a chat's entries by time then seq, its dividers and muted lines, folding past twelve lines, the question set apart`; paths `web/src/core/chat/entries.ts web/test/support/chat.ts web/test/core/chat/entries.test.ts web/test/PORT-LEDGER.md`.

### Task 6: What the list drew, and the tap that names it (7.7 points 1 to 3 and 6)

**Files:**
- Create: `src/core/chat/drawn.ts`, `test/types/tap.typetest.ts`
- Modify: `test/support/chat.ts`
- Test: `test/core/chat/drawn.test.ts`, `test/policy/types.test.ts` (one addition)
- Modify: `test/PORT-LEDGER.md`

**Ports:** `ChatModel.shownMessageId(in:)` of `Chat/ChatModel.swift`. The record and the tap's type are new: 7.7 points 2 and 3.

**Interfaces:**
- Consumes: `ChatEntry` (Task 5); `isAgentMessageId` (F4).
- Produces:

```ts
class TapBox { private readonly tapBrand!: true; readonly shown_message_id: string | null; }   // not exported as a value: nothing outside this file constructs one
export type ShownAtTap = TapBox;
export function newestAgentMessageId(entries: readonly ChatEntry[]): string | null;
export class DrawnList {
  commit(entries: readonly ChatEntry[], listed: boolean): void;   // the list component calls it after each render of it that reached the DOM
  takeAtTap(): ShownAtTap | null;                                 // at a tap, synchronously
  readonly listed: boolean;
  readonly count: number;                                         // the entries last committed
}
```

  `newestAgentMessageId` is the `message_id` of the last entry that is a message `from` `agent`, or `null` when there is none; a divider, a line of other input, John's own message and one from a sender this build does not know are no agent's message; an id that does not pass `isAgentMessageId` is not named, `null`, since hera would refuse the whole message as `malformed`. `commit` keeps a copy of the array it was given, so that nothing that changes the model's list afterwards changes the record. `takeAtTap` is `null` while the last commit was not `listed`, and before any commit (7.7 point 6); else a frozen `ShownAtTap` whose value is `newestAgentMessageId` of the entries last committed. Nothing else makes a `ShownAtTap`: the class has a private member, so no object literal and no spread is one, and the one cast `as ShownAtTap` is here (Task 1's scan).
  - `test/support/chat.ts` gains `tapOf(messages: readonly ChatMessage[]): ShownAtTap` (a `DrawnList` that committed `chatEntries(messages, "UTC")` as listed, and its tap), for the tests of the tasks after this one.

- [ ] **Step 1: Write the failing tests.**

```ts
it("whatWasCommittedIsWhatIsNamedNotWhatTheModelHoldsNow", () => {
  const drawn = new DrawnList(), before = chatEntries(handover.slice(0, 3), "UTC");        // m-2001, m-2002 and John's held message
  drawn.commit(before, true);
  const after = chatEntries(handover, "UTC");                      // m-2004 has joined the model; no render has committed it
  expect(newestAgentMessageId(after)).toBe("m-2004");
  expect(drawn.takeAtTap()!.shown_message_id).toBe("m-2002");      // what John had on screen
  drawn.commit(after, true);
  expect(drawn.takeAtTap()!.shown_message_id).toBe("m-2004");
});
it("theRecordIsACopyThatALaterChangeOfTheListCannotReach", () => {
  const drawn = new DrawnList(), list = chatEntries(handover.slice(0, 2), "UTC");
  drawn.commit(list, true);
  list.push(...chatEntries([handover[3]!], "UTC"));               // the array the component was handed is changed in place
  expect([drawn.takeAtTap()!.shown_message_id, drawn.count]).toEqual(["m-2002", 2]);
  expect(Object.isFrozen(drawn.takeAtTap())).toBe(true);
});
it("whatTheChatShowedIsItsNewestAgentMessageAsListed", () => {
  const name = (ms: ChatMessage[]) => newestAgentMessageId(chatEntries(ms, "UTC"));
  expect(name(handover)).toBe("m-2004");
  expect(name(handover.slice(0, 3))).toBe("m-2002");               // John's own message after it is no agent's
  expect(name([handover[2]!])).toBeNull();
  expect(name([])).toBeNull();
  expect(name([handover[0]!, { ...handover[3]!, from: "other", via: "pane" }])).toBe("m-2001");     // a line of other input
  expect(name([handover[0]!, { ...handover[3]!, divider: "restarted", text: null }])).toBe("m-2001");   // a divider
  expect(name([handover[0]!, { ...handover[3]!, from: "narrator" }])).toBe("m-2001");                // a sender this build does not know
  expect(name([handover[0]!, { ...handover[3]!, message_id: "x-2004" }])).toBeNull();                // out of the field's form: not named
});
it("aChatNotListedGivesNoTap", () => {
  const drawn = new DrawnList();
  expect(drawn.takeAtTap()).toBeNull();                            // before any commit
  drawn.commit([], false);
  expect(drawn.takeAtTap()).toBeNull();
  drawn.commit([], true);
  expect(drawn.takeAtTap()).toEqual({ shown_message_id: null });  // listed, and it lists no agent message: an explicit null
  drawn.commit(chatEntries(handover, "UTC"), false);               // a Positron chat whose text was forgotten while its rows still stood
  expect(drawn.takeAtTap()).toBeNull();
});
```

`test/types/tap.typetest.ts`, whole:

```ts
import type { ShownAtTap } from "../../src/core/chat/drawn";
declare const tap: ShownAtTap;
declare function takesTap(tap: ShownAtTap | null): void;
takesTap(tap);
takesTap(null);
// @ts-expect-error an id read from anywhere is no tap (7.7 point 2)
takesTap("m-2004");
// @ts-expect-error nor is an object that only looks like one
takesTap({ shown_message_id: "m-2004" });
// @ts-expect-error nor is a copy of one
takesTap({ ...tap });
```

`types.test.ts` gains `aTapIsNoArgumentAnyoneElseCanMake`: that file holds three `@ts-expect-error`, and the compile of the whole project prints nothing and exits 0. Translate `ChatModelContractTests.whatTheChatShowedIsItsNewestAgentMessageAsListed`.

- [ ] **Step 2: Run** `npm test -- test/core/chat/drawn.test.ts test/policy/types.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `drawn.ts`.**

- [ ] **Step 4: Run.** PASS; `npm test` (Task 1's `tap-cast` and `shown-name` scans pass: both are in this file).

- [ ] **Step 5: Prove the type test by a planted violation**: delete the comment line above `takesTap({ shown_message_id: "m-2004" });`; `npm test -- test/policy/types.test.ts` FAILS; restore the line; it PASSES.

- [ ] **Step 6: Ledger**: `ChatModelContractTests.swift`: one more entered, with the note that the web names a message from the record of what was drawn (7.7 point 2), where Swift read the model's `entries`.

- [ ] **Step 7: Commit**: subject `web: the record of what the chat's list drew, and a tap only that record can make`; paths `web/src/core/chat/drawn.ts web/test/support/chat.ts web/test/core/chat/drawn.test.ts web/test/types/tap.typetest.ts web/test/policy/types.test.ts web/test/PORT-LEDGER.md`.

### Task 7: What a personal chat keeps in the stores: its last message seen, and its own waiting message with the value of its tap (7.3, 7.5, 7.7 point 4)

**Files:**
- Modify: `src/core/store/marks.ts`, `src/core/store/outbox.ts`
- Test: `test/core/store/marks.test.ts`, `test/core/store/outbox.test.ts` (additions to each)
- Modify: `test/PORT-LEDGER.md`

**Ports:** of `Store/InboxStore.swift`: `lastReadSeq`, `setLastReadSeq`; of `Item/Outbox.swift`: `enqueueMessage`, `moveMessageToDraft`.

**Interfaces:**
- Consumes: `MarksStore`, `MARKS_MAX_AGE_MS` (W2-8); `Outbox`, `OutboxEntry`, `OutboxRefused` (W2-14); `requested`, `committed` (F12); `Item` (F7); `ShownAtTap` (Task 6); `tapOf`, `handover` (Tasks 5, 6).
- Produces:
  - `MarksStore` gains `lastSeen(chatId: string): Promise<number | null>` and `setLastSeen(chatId: string, seq: number): Promise<void>`: the record `{ seq, at: <ms> }` under the key `seen:<chat id>` of the store `marks`. `setLastSeen` writes only a `seq` above the one kept; `prune` deletes a seen mark older than 30 days, as it deletes an opened one. The mark is an id and a number: a Positron chat has one as any other.
  - `Outbox` gains:

```ts
enqueueMessage(chat: Item, message: { messageId: string; text: string; givenAt: string; holdMs: number; tap: ShownAtTap }): Promise<void>;
moveMessageToDraft(id: string): Promise<"moved" | "gone" | "positron">;
```

  **`enqueueMessage`.** A chat whose `positron` is true, its fetched copy too, rejects with `OutboxRefused` `positron` before anything is read or written. Then one `readwrite` transaction over `outbox` and `cache`: where the cache's record `item:<chat id>` holds the chat as Positron, whatever `chat` says, it rejects `positron` and writes nothing, so that this write and the cache's sweep of a chat that turns (Task 1) are ordered by the one database; a `messageId` already kept rejects and leaves that entry as it was; else the entry is put: `{ id: messageId, kind: "message", target: chat.id, key: null, condition: null, path: null, digest: null, text, title, run, given_at, hold_ms, shown_message_id: tap.shown_message_id }`, `title` the asker's title or the chat's id, `run` the chat's run or `null` for a chat out of the stream. A chat takes any number of messages. The value named is the tap's and no other: the function has no parameter for an id.
  **Reading.** Every entry the outbox hands out (`all`, `due`, `review`, `expiredMessages`) has the key `shown_message_id`: a record kept without it reads `null` (7.7 point 5).
  **`moveMessageToDraft`.** One `readwrite` transaction over `outbox`, `drafts` and `cache`: no such message, `gone`; its chat held as Positron by the cache, `positron`, nothing changed; else the entry is deleted and the record `draft:<target>` becomes the entry's text, then what the draft kept on a line of its own (`text + "\n" + kept`, the text alone when it kept none): `moved`. The text is never in neither store.

- [ ] **Step 1: Write the failing tests.** `outbox.test.ts`, with `chat = item("chat-handover")`, `M = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"`, `given = { messageId: M, text: "And the cache size?", givenAt: "2026-11-07T22:20:05.000Z", holdMs: 3000, tap: tapOf(handover.slice(0, 2)) }`:

```ts
it("aMessagesEntryKeepsWhatItsChatShowedAtTheTap", async () => {
  await outbox.enqueueMessage(chat, given);
  expect(await outbox.all()).toEqual([{ id: M, kind: "message", target: "chat:e6f7a8b9-1794060000", key: null, condition: null, path: null, digest: null,
    text: "And the cache size?", title: "archive-migrate", run: "rest", given_at: "2026-11-07T22:20:05.000Z", hold_ms: 3000, shown_message_id: "m-2002" }]);
  await outbox.enqueueMessage(chat, { ...given, messageId: "7d3e9c1a-5b2f-4e8d-9a6c-1f2e3d4c5b6a", tap: tapOf([]) });
  expect((await outbox.all()).map((e) => e.shown_message_id)).toEqual(["m-2002", null]);        // a chat that listed no agent message: null, the key present
});
it("anEntryKeptWithoutTheKeyReadsAsNamingNoneAndIsSentWithNull", async () => {
  await outbox.enqueueMessage(chat, given);
  const { shown_message_id: _dropped, ...older } = (await outbox.all())[0]!;
  await requested(db.transaction("outbox", "readwrite").objectStore("outbox").put(older, M));    // the record as a build that named none would have kept it
  const [read] = await outbox.all();
  expect("shown_message_id" in read!).toBe(true);
  expect(read!.shown_message_id).toBeNull();
});
it("aPositronChatTakesNoMessage", async () => {
  const refused = async (c: Item) => { try { await outbox.enqueueMessage(c, given); return "kept"; } catch (e) { return (e as OutboxRefused).why; } };
  expect(await refused({ ...chat, positron: true })).toBe("positron");
  await cache.applyEvent(1044, { item: item("chat-handover", { positron: true, withheld: true, rev: 2 }) });   // the store holds it as Positron now
  expect(await refused(chat)).toBe("positron");                                    // whatever the model's own snapshot still says
  expect(await outbox.all()).toEqual([]);
});
it("aMessageMovesToItsDraftInOneWrite", async () => {
  await drafts.set(chat.id, "typed since", { positron: false });
  await outbox.enqueueMessage(chat, given);
  expect(await outbox.moveMessageToDraft(M)).toBe("moved");
  expect([await outbox.all(), await drafts.get(chat.id)]).toEqual([[], "And the cache size?\ntyped since"]);
  expect(await outbox.moveMessageToDraft(M)).toBe("gone");
});
```

`marks.test.ts`: `markSeenNeverLowersTheMark` (`setLastSeen(CHAT, 2004)` then `setLastSeen(CHAT, 2001)`: `lastSeen(CHAT)` is 2004; `lastSeen` of another chat is `null`; the record is `{ seq: 2004, at: T0 }`; `prune(T0 + MARKS_MAX_AGE_MS + 1)` leaves none). Translate `OutboxContractTests.aPositronChatTakesNoMessage` and `aMessageMovesToItsDraftInOneWrite`; `HandoverWireContractTests.theOutboxKeepsTheMessageNamedAcrossAReopening` (a second connection over the same `IDBFactory`) and `anEntryKeptByABuildThatNamedNoneReadsAsNamingNone`; `InboxStoreContractTests.marksArePerIdAndIndependent` (the half of a chat's last message seen).

- [ ] **Step 2: Run** `npm test -- test/core/store/outbox.test.ts test/core/store/marks.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement** the additions.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `OutboxContractTests.swift`: `done`. `HandoverWireContractTests.swift`: the two outbox tests entered. `InboxStoreContractTests.swift`: the half taken is entered.

- [ ] **Step 6: Commit**: subject `web: a chat's last message seen, and a waiting message's outbox entry with the value of its tap`; paths `web/src/core/store/marks.ts web/src/core/store/outbox.ts web/test/core/store/marks.test.ts web/test/core/store/outbox.test.ts web/test/PORT-LEDGER.md`.

### Task 8: The flow's part in a chat: a tracked hold, Done for now, text put back, and a waiting message's send (7.5, C2.3, C3.4, C1.6)

**Files:**
- Modify: `src/core/item/answerFlow.ts`
- Test: `test/core/item/flowMessages.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** of `Item/AnswerFlow.swift`: `track(_:text:onCancel:)`, the op `done`, `sendMessage`, `putTextBack`, `moveBack`, `takeMessagesTurnedPositron`, `giveBack`, `takeTextsBack(for:)`.

**Interfaces:**
- Consumes: W2-16 to W2-18's `AnswerFlow`, `FlowDeps`, `FlowResult`, `WriteOp`; `HoldAccepted` (W2-2); `postMessage`, `chatDone`, `MessageBody` (Task 2); `Outbox.enqueueMessage`, `moveMessageToDraft`, `expiredMessages` (Task 7, W2-14); `OutboxEntry` (W2-14); `DraftStore` (W2-8); `LOCK_OUTBOX` (W2-15); `lines` (Task 3); the test support of F14, F17 and W2-15; `tapOf`, `handover`.
- Produces, on `AnswerFlow`:

```ts
readonly closed: boolean;
holdMs(): number;                                                  // the dependency's value, for a chat's own writes
track(accepted: HoldAccepted, text: string, onCancel: () => void): void;
chatOpened(chatId: string, takeBack: (text: string, line: string | null) => void): () => void;   // an open chat's composer; the function returned ends it
putTextBack(text: string, chatId: string, line: string | null, storable: boolean): Promise<void>;
takeTextsBack(chatId: string): string[];                           // what the flow kept for a chat no model of which was open, oldest first, each handed out once
moveExpiredMessages(nowMs: number): Promise<void>;
messagesTurnedPositron(entries: readonly OutboxEntry[]): void;
```

  `WriteOp` gains `{ type: "done"; chatId: string; title: string }`, and `FlowDeps` the optional `heldAsPositron?: (chatId: string) => Promise<boolean>` (whether the cache holds the chat as Positron; `false` when not given).

**The rules.**
- **`track`**: hera holds a write the flow did not send itself, a chat's message or its Send again. It is tracked as W2-16 tracks one: the strip reads `text` with Undo until `due_at`, unless a newer write's Undo strip is showing; the flow's `undo()` reaches it; `holdsChanged` settles it. `onCancel` runs once, when the hold ends `cancelled` on John's Undo. A hold that is dropped after it applied shows the drop's reason for 2 s and calls nothing: the message stays in its chat as its delivery says (C2.3).
- **`write({ type: "done", chatId, title }, null)`**: `POST /v1/chats/{id}/done`, held, its strip `doneForNow(title)` with Undo.
- **`putTextBack`**: an open chat's composer takes the text, with the line; else, when `storable` and the chat is not held as Positron, its stored draft takes it, before what the draft keeps, on a line of its own; else nothing keeps it, as for a Positron chat, whose text goes with its model (C1.6).
- **A waiting message in the flush** (W2-17's flush, under the same lock, in the same order of entries). An entry with no text is removed and the flush goes on. One whose chat is held as Positron leaves the outbox unsent: its text goes back to the composer in memory, an open chat's at once and otherwise kept for `takeTextsBack`, with `Not sent \u00B7 Send`, and the flush goes on (C3.4). Otherwise it is sent: `postMessage(target, { message_id: entry.id, text, as_command: false, confirm: null, hold_ms: entry.hold_ms, shown_message_id: entry.shown_message_id }, entry.id)`, the value its entry kept and no other. A 202 removes the entry and tracks the hold under `messageTo(entry.title)`, its Undo putting the text back (`putTextBack(text, target, null, true)`). A refusal of the message itself (the statuses W2-17 takes as the item's own) moves it back to its chat with `Not sent \u00B7 Send`: into an open chat's composer and out of the outbox, else by `moveMessageToDraft`; hera's line shows, and the flush goes on. A refusal for its target's scope, and any other failure, are W2-17's for an answer: the entry stays. No answer leaves it, with `Queued: sends when hera answers`. A 2xx that cannot be read removes it and reads `Uncertain: check the session`.
- **`moveExpiredMessages`**, under the lock `outbox`: each message of `outbox.expiredMessages(nowMs)` moves back to its chat with `Not sent \u00B7 Send`, as a refused one does (7.5: "an older message returns to its composer").
- **`messagesTurnedPositron`**: the entries the cache's write removed (Task 1). Each chat's texts go back to its composer in memory, oldest first, with `Not sent \u00B7 Send`, which also shows on the strip for 2 s unless a newer write's Undo strip is showing. Nothing is sent again by itself and nothing reaches a stored draft. An entry whose POST is out is set aside: hera's 202 keeps it sent, and a refusal or no answer gives its text back once. A closed flow takes them and keeps none.

- [ ] **Step 1: Write the failing tests.** Each test has W2-16's fixtures (a `ScriptedFetch` `f`, a `TestClock`, a real client, an `Outbox` and a `DraftStore` on a fresh `IDBFactory`, a `TestLocks` port, `holdMs: () => 3000`, the flag `offline`, `timeZone: "UTC"`), and `CHAT = "chat:e6f7a8b9-1794060000"`, `POST = "/v1/chats/" + CHAT + "/messages"`, `M = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"`, `H = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"`, `ACCEPTED = { hold_id: H, due_at: "2026-11-07T22:24:08.000Z", op: "message", target: CHAT, answer_id: null, message_id: M, replayed: false }`, `sentBody(i)` the parsed body of the i-th request whose method is `POST` (from the end for a negative `i`), and `queue(tap)` `outbox.enqueueMessage(item("chat-handover"), { messageId: M, text: "And the cache size?", givenAt: "2026-11-07T22:20:05.000Z", holdMs: 3000, tap })`:

```ts
it("aDueMessageCarriesTheMessageNamedAtItsTap", async () => {
  await queue(tapOf(handover.slice(0, 2)));                        // m-2002 was on screen at the tap
  await clock.advance(240_000);                                    // four minutes in a tunnel, in which the session said m-2004
  f.on("POST", POST, { status: 202, json: ACCEPTED });
  await flow.flush();
  expect(sentBody(0)).toEqual({ message_id: M, text: "And the cache size?", as_command: false, confirm: null, hold_ms: 3000, shown_message_id: "m-2002" });
  expect(await outbox.all()).toEqual([]);
  expect(flow.strip.get()).toMatchObject({ text: "Message to archive-migrate \u00B7 Undo", undoable: true, holdId: H });
});
it("anEntryKeptWithoutTheKeyReadsAsNamingNoneAndIsSentWithNull", async () => {
  // The entry of the test above, put into the store by hand without its shown_message_id key. flush():
  expect(new TextDecoder().decode(f.requests.at(-1)!.body)).toBe('{"as_command":false,"confirm":null,"hold_ms":3000,"message_id":"' + M + '","shown_message_id":null,"text":"And the cache size?"}');
});
it("aMessageOlderThanTenMinutesReturnsToItsComposer", async () => {
  await queue(tapOf(handover));
  await clock.advance(600_000);
  f.on("POST", POST, { status: 202, json: ACCEPTED });
  await flow.flush();
  expect(f.requests).toEqual([]);                                  // 600 s old: it does not go by itself
  await flow.moveExpiredMessages(clock.now());
  expect([await outbox.all(), await drafts.get(CHAT)]).toEqual([[], "And the cache size?"]);       // no chat open: its stored draft
  const back: [string, string | null][] = [];
  flow.chatOpened(CHAT, (text, line) => back.push([text, line]));
  await queue(tapOf(handover)); await clock.advance(600_000); await flow.moveExpiredMessages(clock.now());
  expect(back).toEqual([["And the cache size?", "Not sent \u00B7 Send"]]);                          // the open chat's composer, and no second draft
  expect(await drafts.get(CHAT)).toBe("And the cache size?");
});
it("aMessageLeftInTheOutboxForAChatTheStoreHoldsAsPositronIsNeverSent", async () => {
  // queue(...), then the flow's heldAsPositron answers true for CHAT. flush(): no request; the outbox is empty; the drafts store has no record of the chat;
  // flow.takeTextsBack(CHAT) is ["And the cache size?"], and a second call [].
});
```

Translate, from `AnswerFlowContractTests.swift`: `aDueMessageGoesUnderItsIdAndItsHoldAndItsUndoPutsItBack`, `aDueMessageCarriesTheMessageNamedAtItsTap`, `aMessageRefusedForItselfGoesBackToItsChatAndAnyOtherFailureKeepsIt`, `textNoOpenChatTakesGoesToItsStoredDraft`, `anExpiredMessageOfAChatTheStoreHoldsAsPositronGoesBackInMemoryOnly`, `aMessageLeftInTheOutboxForAChatTheStoreHoldsAsPositronIsNeverSent`, `theFlowTakesWhatTheStoreRemovedAtEachChangeAndBeforeAFlush` (as: `messagesTurnedPositron` with the entries Task 1's `takeTurnedPositron` gives), `aTrackedWriteIsUndoneAndItsCancelRuns`, and `eachWriteCallsItsEndpointWithItsLine`'s row for `done`.

- [ ] **Step 2: Run** `npm test -- test/core/item/flowMessages.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the additions to "The rules".

- [ ] **Step 4: Run.** PASS; `npm test` (W2's flow tests pass unchanged: a flow given no `heldAsPositron` holds no chat as Positron).

- [ ] **Step 5: Ledger**: `AnswerFlowTests.swift`, `AnswerFlowContractTests.swift`: the eight entered; what stays owed is `eachWriteCallsItsEndpointWithItsLine`'s rows for `unread`, `digest` and `undoDecision` (W4, W5).

- [ ] **Step 6: Commit**: subject `web: the flow's part in a chat: a tracked hold, Done for now, text put back, and a waiting message sent with the value its entry kept`; paths `web/src/core/item/answerFlow.ts web/test/core/item/flowMessages.test.ts web/test/PORT-LEDGER.md`.

### Task 9: A chat as its screen shows it: read from hera into memory, where reading resumes, the composer's draft, a Positron chat's text (S7.2, S7.5; 7.3, C1.6, C3.2)

**Files:**
- Create: `src/core/chat/model.ts`
- Test: `test/core/chat/modelRead.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** of `Chat/ChatModel.swift`: `bottom`, `quickReplies`, `liveLine`, `title`, `navigationTitle`, `paneLine`, `load`, `markSeen`, `messagesChanged`, `heardHera`, `forgetPositronText`, `typed`, `takeBack`, `takeStoredSnapshot`, `fetchText`, `fetchOnce`, and the lines' rule (`setSendLine`, `setConnectionLine`). The store's messages and the refill after a resync have no counterpart: 7.3 keeps no message.

**Interfaces:**
- Consumes: `Cell` (F1); `Item`, `hasUnknownValues`, `withheldForm`, `isChatId` (F7); `ChatMessage` (F9); `GatewayClient`, `GatewayError` (F14); `chatMessages`, `MESSAGES_LIMIT`, `MessagesPage` (Task 2); `ChatEntry`, `chatEntries`, `ordered`, `firstUnread`, `entryId` (Task 5); `MarksStore.lastSeen`, `setLastSeen` (Task 7); `DraftStore` (W2-8); `AnswerFlow.takeTextsBack` (Task 8); `Outbox` (W2-14); `navigationTitle` (W2-4); `lines` (Task 3); the test support of F14; `rawMessagesOf`, `messagesOf`, `handover` (Task 5).
- Produces:

```ts
export interface ChatDeps {
  client: Pick<GatewayClient, "call">; flow: AnswerFlow; outbox: Outbox; drafts: DraftStore; marks: MarksStore;
  stored: (id: string) => Item | null;                              // the session's newest snapshot of the chat
  whole: (id: string) => Promise<{ item: Item | null; live: boolean }>;   // GET /v1/items/{id}, as the session reads it
  offline: () => boolean;                                           // every sync state but live
  offlineLine: () => string;                                        // C11.7's line of the last sync
  mayShowPositronText: () => boolean;
  now: () => number; timeZone: string; newId?: () => string; inputNoted?: () => void;
}
export type ChatBottom = { type: "doneForNow" } | { type: "send" } | { type: "next" } | { type: "needsPane"; reason: string };
export type ChatPrompt = { type: "command" } | { type: "control"; name: string; effect: string };
export interface ChatView { id: string; title: string; navigationTitle: string; positron: boolean; listed: boolean; more: boolean;
  entries: ChatEntry[]; firstUnreadId: string | null; draft: string; bottom: ChatBottom; quickReplies: string[]; liveLine: string | null;
  prompt: ChatPrompt | null; line: string | null; leaveTitle: string }
export class ChatModel {
  constructor(chat: Item, deps: ChatDeps);
  readonly view: Cell<ChatView>;                                    // set whole, once for each change
  readonly chat: Item;                                              // the chat as the model holds it now
  load(): Promise<void>;
  loadEarlier(): Promise<void>;
  changed(change: { snapshot: Item | null; messages: readonly ChatMessage[]; resynced: boolean }): void;
  heardHera(): void;
  markSeen(): Promise<void>;
  typed(text: string): void;
  takeBack(text: string, line: string | null): void;
  forgetPositronText(): void;
  close(): void;
}
```

  Task 10 adds the sends to this class. Until then `prompt` is always `null`.

**How a chat is read.**
1. **The snapshot.** At `load`, at each `changed`, and before text is put back, the model takes `deps.stored(id)` when its `rev` is above the one it holds, so that whose turn it is, the live line, the chips, the marks, the route and the asker follow hera's item events (S7.2). A Positron chat that holds its text keeps its whole copy against a withheld snapshot and reads the item again (rule 3); one held withheld takes the snapshot. A chat whose snapshot says it is Positron's no longer is a personal chat from then on: its composer's text is stored. A personal chat whose snapshot says it is Positron's now drops its messages and is not listed until its text is fetched; its composer's text stays, in memory, and no store keeps it (the cache's own write took its draft, Task 1).
2. **A personal chat's `load`**: the composer takes the stored draft when it is empty; then the texts the flow kept for it (`flow.takeTextsBack(id)`), each before what the composer holds, with `Not sent \u00B7 Send`; the seen mark is read; then the messages are fetched (rule 4).
3. **A Positron chat's `load`**, only while `mayShowPositronText()`: the flow's texts as in rule 2; then the chat itself by `deps.whole(id)` when the copy held is withheld or older than the stored snapshot, taken when it is this chat, not withheld and no older; then the messages. No store is read for its draft. While it may not show Positron text it fetches nothing.
4. **A fetch** is `chatMessages(id, null)`, one at a time: one asked for while another is on its way runs once that one ends. A page that came: its readable messages are the chat's, with what rule 5 merged meanwhile; `more` is the page's; `listed` is true; the connection's line goes. A fetch hera refuses shows its `error.reason`; one that brings no answer shows `offlineOpens` while the chat is not listed and `deps.offlineLine()` once it is; either leaves `listed` and the messages as they were, and `heardHera()` fetches again. What comes back after `forgetPositronText()` or `close()` is dropped, by an epoch read before the call.
5. **`changed`**: `heardHera()`, then the snapshot. Of the change's messages of this chat, a personal chat merges each by `message_id`, the higher `rev` kept, and a withheld one is never merged: it is a cause to fetch. A Positron chat that holds text fetches. `resynced` fetches, since events were missed (7.3).
6. **`loadEarlier`**, while listed and `more`, one at a time: `chatMessages(id, <the seq of the first message in ordered's order>)`; its messages are merged; `more` is the page's, and `false` for a page that brought no message the chat lacked, so that no page is asked for again for ever.
7. **`firstUnreadId`** is `firstUnread(messages, seen)` as of the last `load`. **`markSeen`** keeps the highest `seq` the chat lists.
8. **`forgetPositronText`**, for a Positron chat alone: its messages, John's own still in their hold among them, and the chat's text set go (`withheldForm`); `listed` is `false`. The composer's text stays, in memory.
9. **`typed(text)`** is John's own edit: the draft becomes the text and `deps.inputNoted` is called; a write of the text the composer holds changes nothing. A personal chat's draft is kept as it changes (`drafts.set(id, text, { positron: false })`, the empty text deleting it); for a Positron chat `drafts.set` is called with `positron` true and so writes nothing. **`takeBack(text, line)`**: rule 1 first; the composer is the text, then what it held on a line of its own; `line` is the line about the last send, `null` clearing it.
10. **The view.** `title`: `Positron item` while a Positron chat's text is not in memory, else the asker's title, else the chat's id. `navigationTitle`: W2-4's, `Positron item` for a Positron chat whatever memory holds. The pane line, checked in this order: an unknown value, `Answer in the pane.`; no chat part, the route `pane`, or `marks.needs_pane`: that mark's line, else `Answer in the pane.`. `bottom`: `needsPane` with the pane line; else, with the composer empty, `next` for a chat out of the stream (`stream` `null`) or straight after a send, `doneForNow` otherwise; `send` once it holds text. `quickReplies`: the chat's, while the composer is empty and the chat takes text. `liveLine`: the chat's, while the turn is the agent's. `leaveTitle`: `Done for now` for a `chat:` id, `Mark read` for any other. `line`: the line about the last send, else the connection's.

- [ ] **Step 1: Write the failing tests.** Each test has a `ScriptedFetch` `f`, a `TestClock`, a real client, a `MarksStore`, a `DraftStore`, an `Outbox` and W2's `AnswerFlow` on a fresh `IDBFactory`, the flags `offline` and `mayShow`, a map `snapshots` behind `stored`, `whole` answering from a map `wholes`, `timeZone: "UTC"`, `CHAT = "chat:e6f7a8b9-1794060000"`, `MESSAGES = "/v1/chats/" + CHAT + "/messages"`, and `page(messages, more = false)` the answer `{ status: 200, json: { messages, more } }`:

```ts
it("aChatIsReadFromHeraIntoMemoryAndOpensAtItsFirstUnreadMessage", async () => {
  await marks.setLastSeen(CHAT, 2001);
  f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
  const model = new ChatModel(item("chat-handover"), deps);
  expect(model.view.get()).toMatchObject({ listed: false, entries: [], title: "archive-migrate", navigationTitle: "archive-migrate", bottom: { type: "doneForNow" }, leaveTitle: "Done for now" });
  await model.load();
  const v = model.view.get();
  expect([v.listed, v.more, v.entries.map(entryId), v.firstUnreadId]).toEqual([true, false, ["m-2001", "m-2002", "8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b", "m-2004"], "m-2002"]);
  expect([v.quickReplies, v.liveLine, v.line]).toEqual([["Yes", "No"], null, null]);
  expect(f.requests.map((r) => r.path + "?" + r.query)).toEqual([MESSAGES + "?limit=200"]);
  for (const name of STORES) expect(JSON.stringify(await recordsOf(name)), name).not.toContain("41 GB");    // no message reaches a store (7.3)
  await model.markSeen();
  expect(await marks.lastSeen(CHAT)).toBe(2004);
});
it("aChatNotListedSaysSoAndIsReadAgainOnceHeraIsHeard", async () => {
  f.on("GET", MESSAGES, { fail: true });
  await model.load();
  expect(model.view.get()).toMatchObject({ listed: false, entries: [], line: "Offline: opens when hera answers" });
  f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
  model.heardHera(); await settle();
  expect(model.view.get()).toMatchObject({ listed: true, line: null });
  f.on("GET", MESSAGES, { status: 503, json: refusal("host_unreachable", "hera unreachable: not sent.") });
  model.changed({ snapshot: null, messages: [], resynced: true }); await settle();
  expect(model.view.get()).toMatchObject({ listed: true, line: "hera unreachable: not sent." });            // what it listed stays; the line says why it is not newer
});
it("aMessageOfTheStreamJoinsAPersonalChatByItsIdAndItsHigherRev", async () => {
  // Loaded with the first three of the handover chat. changed({ snapshot: null, messages: [handover[3], <a message of another chat>], resynced: false }):
  // entries end with m-2004 and no request was made. changed with John's message at rev 2, its delivery line "Sent 22:05:20": the entry shows that line;
  // then the same message at rev 1 again: the line stays (the higher rev is kept). A withheld message of this chat: one more GET of the messages.
});
it("earlierMessagesAreReadPageByPageFromTheOldestPlaced", async () => {
  // GET answers page([m-2002, John's, m-2004], true): view.more is true. loadEarlier(): the request's query is "before=2002&limit=200"
  // (the seq of the first message listed); it answers page([m-2001], false): entries begin with m-2001, more false.
  // A page that brings only what the chat has, with more true: view.more is false, and loadEarlier() then asks nothing.
});
it("aPositronChatsDraftIsNeverStored", async () => {
  const positron = item("chat-handover", { positron: true, withheld: true });
  wholes.set(CHAT, { ...item("chat-handover"), positron: true });
  f.on("GET", MESSAGES, page(rawMessagesOf(CHAT)));
  const model = new ChatModel(positron, deps);
  expect(model.view.get()).toMatchObject({ title: "Positron item", navigationTitle: "Positron item", positron: true });
  await model.load();
  expect(model.view.get()).toMatchObject({ title: "archive-migrate", navigationTitle: "Positron item", listed: true });
  model.typed("half a thought about lane seven");
  await settle();
  for (const name of STORES) expect(JSON.stringify(await recordsOf(name)), name).not.toMatch(/lane seven|41 GB|archive-migrate/);
  model.close();
  expect(new ChatModel(positron, deps).view.get().draft).toBe("");                                // it lived in the model alone
});
it("forgettingDropsThePositronTextAndLoadingFetchesItAgain", async () => {
  // The Positron model above, loaded, with "half a thought" typed. forgetPositronText():
  // view is { title: "Positron item", listed: false, entries: [], quickReplies: [], liveLine: null, draft: "half a thought" }.
  // mayShow = false; load(): no request, still not listed. mayShow = true; load(): the item and the messages are read again; listed.
  // A fetch begun before forgetPositronText() that answers after it changes nothing.
});
```

Translate, from `ChatModelTests.swift`: the rest of `entriesUnreadAndBottom`, and the pane half of `paneChatsAndPinnedBars`; from `ChatModelContractTests.swift`: `theChatOpensAtTheFirstAgentMessageNotSeen`, `markSeenNeverLowersTheMark`, `theBottomFollowsTheComposer`, `aChatThatTakesNoTextNeedsThePane`, `chipsWhileTheComposerIsEmptyAndTheLiveLineWhileTheAgentWorks`, `forgettingLeavesAPersonalChatAsItIs`, `theTitleIsTheAskersWhileItsTextIsHeld`, `aPersonalChatFollowsItsNewerStoredSnapshot`, `aPositronChatsTextIsFetchedIntoMemoryOnly`, `forgettingDropsThePositronTextAndLoadingFetchesItAgain`, `aFetchThatComesBackAfterForgettingIsDropped`, `aWithheldPositronChatIsFetchedWholeWhenShown`, `aFetchThatFailsSaysWhy`, `aFetchThatSucceedsClearsTheLineOfOneThatFailed`, `aPositronChatFetchesWhatTheStoreShowsIsNew` (a message event of the chat fetches), `aPositronChatFetchesItsNewerSnapshot`, `aPositronChatWhoseFetchWasLostFetchesAgainOnceHeraIsHeard`, `aPersonalChatsDraftOutlivesItsModel`, `aChatOpenedAfterAResyncIsRefilledPageByPage` (as `aResyncReadsTheChatAgain`, with `earlierMessagesAreReadPageByPageFromTheOldestPlaced` above), `aChatIsRefilledOnlyAfterAResyncAndARefillThatFailedRunsAgain` (its second half: a read that failed runs again once hera is heard); from `ProseChatContractTests.swift`: `aScannerOnlySessionsChatNeedsThePane`, `aProseNoticeWithNoSessionNeedsThePane`.

- [ ] **Step 2: Run** `npm test -- test/core/chat/modelRead.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `model.ts`** to "How a chat is read". The view is set once at the end of each change; every `await` is followed by a check of the epoch.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `ChatModelTests.swift`, `ChatModelContractTests.swift`: these entered. Without a counterpart, by name: `aChatPastItsContentDaysIsRefilledWithheld`, `aChatListsItsStoredMessagesWhileItsRefillIsOnItsWay` and `aRefillStartsOnlyInFrontAndStopsWhenTheAppLeaves` (the web stores no message, so there is nothing to refill and nothing listed before hera answers: 7.3). `ProseChatContractTests.swift`: `part`, two taken, three Task 10's.

- [ ] **Step 6: Commit**: subject `web: a chat read from hera into memory: where reading resumes, the stream's messages merged, a personal draft kept and a Positron chat's text held only while shown`; paths `web/src/core/chat/model.ts web/test/core/chat/modelRead.test.ts web/test/PORT-LEDGER.md`.

### Task 10: Sending in a chat: Send, a chip, a confirmation, Send again, Done for now, each naming what the tap named (S7.4; C3.4, CC-20, CC-74; 7.5, 7.7 points 3 to 6)

**Files:**
- Modify: `src/core/chat/model.ts`, `test/types/tap.typetest.ts`
- Test: `test/core/chat/modelSend.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** of `Chat/ChatModel.swift`: `send`, `sendQuickReply`, `confirmPrompt`, `cancelPrompt`, `resend`, `leave`, `post`, `submit`, `accepted`, `refused`, `keep`, `enqueue`, `undone`, `rebuild`'s echoes, `composer(putting:before:)`, `composer(afterSending:from:)`.

**Interfaces:**
- Consumes: Task 9's `ChatModel`, `ChatDeps`, `ChatView`, `ChatBottom`, `ChatPrompt`, with its reading built; `ShownAtTap`, `DrawnList` (Task 6); `postMessage`, `resendMessage`, `MessageBody`, `ResendBody` (Task 2); `HoldAccepted` (W2-2); `AnswerFlow.track`, `closed`, `holdMs`, `putTextBack`, `write` with the op `done`, `chatOpened`, `flush` (Task 8, W2); `Outbox.enqueueMessage`, `all` (Task 7); `GatewayError` (F14); `newUuid`, `formatWireTime` (F4); `lines`; `refusal` (F17); `tapOf`, `handover`, `rawMessagesOf`.
- Produces, on `ChatModel`:

```ts
export const LONGEST_TEXT = 4000;                                  // code points, as hera counts them (CC-24)
send(tap: ShownAtTap | null): Promise<void>;                       // the composer's text
sendQuickReply(text: string, tap: ShownAtTap | null): Promise<void>;   // a chip's word, as John's own message
confirmPrompt(): Promise<void>;                                    // the message the prompt asks about, again, under its id and with its first tap's value
cancelPrompt(): void;
resend(messageId: string, tap: ShownAtTap | null): Promise<void>;  // Send again under John's held message
leave(): Promise<void>;                                            // Done for now, or Mark read for an id that is no chat:
readonly pendingHolds: number;                                     // John's messages still in their hold
```

  No method of the model reads its own entries for what a message names, and none takes an id: the three sends take the tap, and `confirmPrompt` takes nothing (Review Focus 1 and 3; Task 1's `shown-name` scan). The constructor registers `takeBack` with `flow.chatOpened`, and `close()` ends it.

**The send, in order.** `send(tap)` is `post(the composer's text, fromComposer, tap)`, and `sendQuickReply(text, tap)` `post(text, not fromComposer, tap)`:
1. While a message is on its way to hera, nothing: one tap sends one message.
2. An open prompt and its message are dropped.
3. A chat that takes no text: the line `Answer in the pane.`
4. `tap` is `null`, the chat not listed: the line `Offline: opens when hera answers`; nothing is sent and nothing kept; the composer keeps its text (7.7 point 6).
5. Nothing but white space: `Nothing to send.` More than 4,000 code points: `Too long: at most 4000 characters.`
6. The message is `{ id, text, tap, fromComposer }`: `id` the id of the message kept in the composer after a send that may have reached hera, when its text is this text, else a new lowercase UUID. The tap is this call's, also for a message that keeps its id (CC-74: a text sent again from the composer is a new tap).
7. A closed flow: `This device was revoked.`, nothing kept. While `deps.offline()`: kept (rule 10). Else `postMessage(chat, { message_id, text, as_command, confirm, hold_ms: flow.holdMs(), shown_message_id: tap.shown_message_id }, id)`.
8. A 202: John's message joins the entries as hera will list it, `from` `john`, `via` `app`, at the tap's time, `delivery.state` `in_hold` with the 202's `hold_id` and `due_at`, until a message of that id comes from hera; the composer loses the sent text and the line break after it, keeping what was typed meanwhile; the bottom offers Next; and `flow.track(hold, messageTo(title), onCancel)`, whose `onCancel` takes the message out of the entries and puts its text back before what the composer holds, or, once the model is closed, calls `flow.putTextBack(text, id, null, <not Positron>)`.
9. A refusal: `confirm_command` asks `{ type: "command" }`; `confirm_control` with `args.control` and `args.effect` asks `{ type: "control", name, effect }`; the message waits for the answer under its id, with its tap. Any other refusal shows its `error.reason`. The composer keeps its text. A pairing that ended meanwhile (`notPaired`): `This device was revoked.`
10. No answer, or one that cannot be read: kept. A personal chat's message that John confirmed nothing for goes to the outbox (`enqueueMessage` with the message's tap, never a later one): the composer loses it, the bottom offers Next, and the line reads `Queued: sends when hera answers` until hera's list shows the message or the outbox no longer holds it. A Positron chat's, a confirmed one's, and one the outbox refuses stay in the composer with `Not sent \u00B7 Send`, and the same text goes again under the same id.

**`confirmPrompt`** sends the waiting message again under its id, with `as_command` true or `confirm` the control's name, and the tap it was first sent with. **`resend(messageId, tap)`**: a `null` tap shows `Offline: opens when hera answers`; while offline, the connection's line reads `deps.offlineLine()`; else `resendMessage(chat, messageId, { resend_id: <a new UUID>, hold_ms, shown_message_id: tap.shown_message_id }, resend_id)`: a 202 is tracked under `messageTo(title)` with an `onCancel` that does nothing, since the text never left the chat; a refusal shows its `error.reason`; no answer, the offline line, and nothing is sent again by itself. **`leave`**: a chat out of the stream is left with no write; else `flow.write({ type: "done", chatId, title }, null)` for a `chat:` id, and W2's Mark read for any other.

- [ ] **Step 1: Write the failing tests.** With Task 9's fixtures, a model loaded with the messages each test names, `drawn` a `DrawnList` the test commits `model.view.get().entries` to when it says "drawn", `POST = "/v1/chats/" + CHAT + "/messages"`, `M` the model's `newId`, `H`, `ACCEPTED` and `sentBody` as in Task 8, and `incoming(message)` `model.changed({ snapshot: null, messages: [message], resynced: false })`:

```ts
it("aSendCarriesTheMessageBodyAndShowsItsHold", async () => {
  // loaded with the four, drawn
  model.typed("Skip them and migrate.");
  f.on("POST", POST, { status: 202, json: ACCEPTED });
  await model.send(drawn.takeAtTap());
  expect(sentBody(-1)).toEqual({ message_id: M, text: "Skip them and migrate.", as_command: false, confirm: null, hold_ms: 3000, shown_message_id: "m-2004" });
  const v = model.view.get();
  expect([v.draft, v.bottom, v.line, model.pendingHolds]).toEqual(["", { type: "next" }, null, 1]);
  expect(v.entries.at(-1)).toMatchObject({ type: "message", folded: false, message: { message_id: M, from: "john", via: "app", text: "Skip them and migrate.", at: "2026-11-07T22:20:05.000Z", delivery: { state: "in_hold", hold_id: H } } });
  expect(flow.strip.get()).toMatchObject({ text: "Message to archive-migrate \u00B7 Undo", undoable: true, holdId: H });
});
it("aMessageThatArrivedSinceTheLastCommitIsNotNamed", async () => {
  // loaded with the first three, drawn
  incoming(handover[3]!);                                           // m-2004 arrives in the frame of the tap
  expect(entryId(model.view.get().entries.at(-1)!)).toBe("m-2004"); // the model lists it; no render has committed it
  model.typed("Skip them and migrate.");
  f.on("POST", POST, { status: 202, json: ACCEPTED });
  await model.send(drawn.takeAtTap());
  expect(sentBody(-1).shown_message_id).toBe("m-2002");            // what John had read
});
it("aConfirmationsSecondTapKeepsTheFirstTapsValue", async () => {
  // loaded with the first two, drawn
  model.typed("/compact");
  f.on("POST", POST, { status: 422, json: refusal("confirm_command", "Send as a command?") });
  await model.send(drawn.takeAtTap());
  expect(model.view.get()).toMatchObject({ prompt: { type: "command" }, draft: "/compact" });
  incoming(handover[3]!); drawn.commit(model.view.get().entries, true);          // m-2004 joins and is drawn before John confirms
  f.on("POST", POST, { status: 202, json: ACCEPTED });
  await model.confirmPrompt();
  const [first, second] = [sentBody(-2), sentBody(-1)];
  expect([first.as_command, first.shown_message_id]).toEqual([false, "m-2002"]);
  expect([second.message_id, second.as_command, second.shown_message_id]).toEqual([first.message_id, true, "m-2002"]);   // the same send
});
it("theOutboxKeepsTheTapsValueWhateverTheChatTakesSince", async () => {
  // loaded with the first two, drawn
  offline = true; model.typed("And the cache size?");
  await model.send(drawn.takeAtTap());
  expect(model.view.get()).toMatchObject({ draft: "", line: "Queued: sends when hera answers", bottom: { type: "next" } });
  expect((await outbox.all()).map((e) => [e.kind, e.target, e.text, e.shown_message_id])).toEqual([["message", CHAT, "And the cache size?", "m-2002"]]);
  incoming(handover[3]!); drawn.commit(model.view.get().entries, true);
  offline = false; f.on("POST", POST, { status: 202, json: ACCEPTED });
  await flow.flush();
  expect(sentBody(-1).shown_message_id).toBe("m-2002");            // however late, and whatever the chat has taken since
});
it("aSendLostOnItsWayLeavesTheTapsValueInTheOutbox", async () => {
  // loaded with the first two, drawn. POST answers { fail: true }; typed and sent; then m-2004 joins and is drawn:
  // the outbox's one entry has the request's message_id and shown_message_id "m-2002"; the line reads the queued line.
});
it("theSameTextSentAgainFromTheComposerIsANewTapUnderTheIdItKept", async () => {
  // A Positron model, loaded with the first two, drawn. POST fails: the text stays, "Not sent \u00B7 Send".
  // m-2004 joins and is drawn. POST answers 202: send(drawn.takeAtTap()) goes under the first request's message_id with shown_message_id "m-2004".
});
it("aChatNotListedTakesNoSend", async () => {
  // A model whose read failed, with "Append speed most." typed. send(drawn.takeAtTap()), the tap null: no request; the outbox is empty;
  // view.draft is still the text; view.line is "Offline: opens when hera answers". The same line, and no request, for sendQuickReply("Yes", null)
  // and for resend("8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b", null).
});
it("sendAgainNamesWhatTheChatListsAtItsOwnTap", async () => {
  // loaded with the four, drawn. POST <chat>/messages/8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b/resend answers 202 with op "resend":
  await model.resend("8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b", drawn.takeAtTap());
  expect(sentBody(-1)).toEqual({ resend_id: M, hold_ms: 3000, shown_message_id: "m-2004" });     // never what the original was written under
  expect(flow.strip.get()!.text).toBe("Message to archive-migrate \u00B7 Undo");
  // Its Undo puts nothing in the composer. A refusal 409 resend_unavailable, "Nothing to send again.", shows that line. Offline: deps.offlineLine()'s line, and no request.
});
it("aControlAsksWithHerasEffect", async () => {
  // hera answers 422 { error: { code: "confirm_control", reason: "Confirm: pause ingest-steward: it stops nudging and offering.",
  //   args: { control: "pause", effect: "pause ingest-steward: it stops nudging and offering" }, retry_after_s: null } } to "pause":
  // view.prompt is { type: "control", name: "pause", effect: "pause ingest-steward: it stops nudging and offering" }.
  // confirmPrompt(): the second body has the first's message_id, confirm "pause", as_command false. cancelPrompt(): prompt null, nothing more sent, the text kept.
});
```

`test/types/tap.typetest.ts` gains, under an import of `ChatModel` as a type and `declare const model: ChatModel;`: `void model.send(tap); void model.send(null);` and, each under `// @ts-expect-error`, `void model.send("m-2004");`, `void model.sendQuickReply("Yes", { shown_message_id: "m-2004" });` and `void model.resend("8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b", "m-2004");`; `types.test.ts`'s count for the file becomes six.

Translate, from `ChatModelTests.swift`: `controlsNeedAConfirmation`, `sendAgainShowsTheRefusal`; from `ChatModelContractTests.swift`: `aSendCarriesTheMessageBodyAndShowsItsHold`, `eachMessageHasItsOwnId`, `theDeviceRefusesWhatHeraWouldAndSendsNothing`, `whitespaceAloneIsNothingToSend`, `theStripNamesAChatWithoutATitleByItsId`, `aChipSendsItsWordAsJohnsOwnMessage`, `aCommandGoesAgainUnderItsIdOnceConfirmed`, `confirmationsAddUpUnderOneId`, `cancellingAConfirmationSendsNothing`, `aNewSendClosesAConfirmationStillOpen`, `anyOtherRefusalShowsHerasLineAndKeepsTheText`, `undoPutsTheTextBackInTheComposer`, `undoAfterTheChatClosedPutsTheTextInItsStoredDraft`, `aClosedPositronChatsUndoneTextIsNeverStored`, `takeBackPutsTheTextBeforeWhatWasTypedAndShowsItsLine`, `anUndoAfterTheChatClosedReachesTheChatOpenedAgain`, `aMessageRefusedAtTheFlushComesBackToItsOpenChat`, `herasCopyReplacesJohnsOwn`, `oneTapSendsOneMessage`, `textTypedWhileAMessageIsOnItsWayStays`, `offlineAPersonalMessageWaitsInTheOutbox`, `aLostSendWaitsInTheOutboxUnderItsId`, `theQueuedLineLastsWhileTheMessageWaitsInTheOutbox`, `aSyncLeavesTheLineOfARefusedSend`, `aLostConfirmedMessageStaysInTheComposerAndGoesAgainUnderItsId`, `offlineAPositronMessageStaysInTheComposer`, `aPositronMessageLostOnItsWayGoesAgainUnderItsId`, `aFetchLeavesTheLineOfAMessageStillInTheComposer`, `sendAgainGoesWithANewResendId`, `sendAgainsOfflineLineGoesOnceHeraAnswers`, `leavingIsDoneForNowForAChatAndMarkReadForAPage`, `aSendAndAChipNameTheNewestAgentMessageListedAtTheirTap`, `aConfirmationsSecondTapKeepsTheFirstTapsValue`, `theSameTextSentAgainFromTheComposerIsANewTapUnderTheIdItKept`, `theOutboxKeepsTheTapsValueWhateverTheChatTakesSince`, `aSendLostOnItsWayLeavesTheTapsValueInTheOutbox`, `sendAgainNamesWhatTheChatListsAtItsOwnTap`; the four of `HandoverChatContractTests.swift` (`theChatListsTheRowMessagesAndAReplyUnderTheNewestIsTaken`, `aMessageSentLateFromTheOutboxIsNotPutToAMessageThatCameAfterItsTap`, `aReplyUnderAPageTheDirectorDoesNotHoldIsSentByTheDirectRoute`, `aReplyThatNamesNoMessageReadsHeldWithSendAgain`) and the four of `SendAgainContractTests.swift` (`sendAgainIsHeldUnderANewIdAndUndoReturnsNothing`, `aSessionNoLongerListedSaysSo`, `aSessionNoOtherItemNamesIsNoLongerListed`, `nothingToSendAgainShowsHerasLine`), each for what the model sends and shows, hera's part scripted; from `ProseChatContractTests.swift`: `aProseChatTakesTextOnTheDirectRoute`, `aDirectRoutesLinesShowAsHeraWroteThem`, `anEmptyChatOutOfTheStreamLeavesWithoutAWrite`; from `InboxAppContractTests.swift`: `aChatWhosePairingHasEndedRefusesAMessageItWouldKeepOffline`, `aChatMessageOnItsWayWhenTheDeviceIsRevokedIsNotKept`.

- [ ] **Step 2: Run** `npm test -- test/core/chat/modelSend.test.ts test/policy/types.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the seven members to "The send, in order".

- [ ] **Step 4: Run.** PASS; `npm test` (Task 1's scans pass: the model names no message itself).

- [ ] **Step 5: Ledger**: `ChatModelTests.swift`: `part`, only the pinned half of `paneChatsAndPinnedBars` Task 11's. `ChatModelContractTests.swift`: `part`, the four pinned tests Task 11's. `HandoverChatContractTests.swift`, `SendAgainContractTests.swift`: `done`, each note saying that what the Swift tests assert of the fake's director (which turn it took, what it held) is the gateway's own `tests/test_e2e_handover.py` and Task 20's rows. `ProseChatContractTests.swift`: `done`. `HandoverFakeGatewayTests.swift`, `DialogFakeGatewayTests.swift`, `DeclaredFakeGatewayTests.swift`, `FakeFollowsHeraTests.swift`, `FakeGatewayContractTests.swift`: `none`, the Swift stand-in's own tests (7.2: the development gateway stands where it stood).

- [ ] **Step 6: Commit**: subject `web: sending in a chat: every send, confirmation, outbox entry and Send again carries the value its tap took from what was drawn`; paths `web/src/core/chat/model.ts web/test/core/chat/modelSend.test.ts web/test/types/tap.typetest.ts web/test/policy/types.test.ts web/test/PORT-LEDGER.md`.

### Task 11: The questions pinned over the composer, answered from the version on screen (S7.1, S7.2, S6.8, S7.8; 7.6)

**Files:**
- Create: `src/core/chat/pinned.ts`, `src/core/chat/questions.ts`
- Test: `test/core/chat/pinned.test.ts`, `test/core/chat/questions.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `ChatModel.pinnedItems(for:in:)` and `pinned(open:drawn:stored:)` of `Chat/ChatModel.swift`; of `app/AgentInbox/Views/OpenQuestionsView.swift` what it decides: the copies, the versions and the answers of the questions it draws.

**Interfaces:**
- Consumes: `Item` (F7); `InboxSession` (`stream`, `flow`, `local`, `stored`, `whole`, `onItemChanged`) (W2-22, W2-26); `ItemCopies`, `Shown` (W2-10); `shownScreen`, `ShownScreen`, `TypeSize` (W2-11); `collapsedPanel`, `CollapsedPanel` (Task 4); `FlowResult` (W2-16); `Cell` (F1).
- Produces:
  - `pinned.ts`: `pinnedItems(chat: Item, items: readonly Item[]): Item[]`: for a chat whose asker names a steward, that steward's `stq:` questions; for any other, the polls and yes/no items of its session; either way only those in the unread stream (`stream` not `null`), in the order of `items`; none for a chat whose asker has neither. `pinned(open: readonly Item[], drawn: readonly Item[], stored: readonly Item[]): Item[]`: what stays pinned while the chat's screen is open, by `ChatModel.pinned`'s three rules as its comment numbers them: a question drawn that is still pinned keeps its place; of those that have left the stream since they were drawn, the newest by `seq`, the later of two alike, stays as `stored` holds it and every one resolved before goes; when none has just left and `open` pins a question not drawn, one resolved before goes; with nothing after it, a resolved one stays; then the questions `open` pins that were not drawn, in its order.
  - `questions.ts`:

```ts
export interface PinnedQuestion { id: string; positron: boolean; screen: ShownScreen; shown: Shown<Item> | null; collapsed: CollapsedPanel | null }
export class OpenQuestions {
  constructor(session: Pick<InboxSession, "stream" | "flow" | "local" | "stored" | "whole" | "onItemChanged">,
    deps: { now: () => number; timeZone: string; size: () => TypeSize; live: () => boolean });
  readonly view: Cell<PinnedQuestion[]>;
  refresh(chat: Item, writing: boolean): void;       // after each change of the stream and of the flow's marks, and when John begins or ends writing
  tapOption(id: string, key: string): Promise<FlowResult | null>;
  takeNewVersion(id: string): void;
  version(id: string): Shown<Item> | null;           // the version on screen, for a Reply's or a No, then chat's sheet
  forgetPositronText(): void;
  close(): void;
}
```

  **The rules.** `refresh`: `open` is `pinnedItems(chat, session.stream.rows)`; the questions are `pinned(open, <what refresh listed last>, <session.stored of each of those that open leaves out>)`. Each is shown from the class's own `ItemCopies`: its item `copies.shown(id, stored)`, its version `copies.show(item)`, read whole by `session.whole(id)` while `live()` where `copies.needsWhole` says so, as a Positron question is before its text comes. Its `screen` is `shownScreen` of the two with the session's `local`; `shown` is the version, `null` while there is none; `collapsed` is `collapsedPanel(screen.content, screen.bar)` while `writing`, else `null`. `tapOption` is `session.flow.answer(shown, key, null, "screen")` with that question's version and nothing else, a risky or protected question's too, since a tap on its labelled button is the deliberate act (S6.7); a question with no version answers `null`. A 409 `item_changed` for one of them marks its copy stale, so that the item is read again and its bar reads `Changed \u00B7 Show new version` until `takeNewVersion`. `forgetPositronText` is the copies' `leftFront()`. The digest an answer sends is F8's `digestOfItem` of that version, whose `binding` is the question's own chat part's, `null` for a poll and a yes/no item (C5.1). The chat's own item is no shown version: no answer is made on it and no call of this plan sends its digest, which binds `chat.binding` and which the foundation's development assertion checks for every snapshot of it.

- [ ] **Step 1: Write the failing tests.** `pinned.test.ts`: translate, from `ChatModelTests.swift`, the pinned half of `paneChatsAndPinnedBars`; from `ChatModelContractTests.swift`: `pinnedBarsAreTheOpenQuestionsOfTheSessionOrTheSteward`, `aPinnedQuestionThatResolvesKeepsItsPlaceWithNext`, `atMostOneResolvedQuestionKeepsItsPlaceTheNewest`, `aPositronChatsWithheldFormPinsWhatItsWholeCopyPins`; from `DeclaredPollContractTests.swift`: `itIsPinnedInItsSessionsChatAsAMenuIs`. And, as given:

```ts
it("aSessionsChatPinsItsOpenPollsAndAStewardsChatItsQuestions", () => {
  const all = [item("c17-poll"), item("d3-permission"), item("c17-steward"), item("notice-stall"), item("c17-poll", { id: "qna:000000000001", stream: null })];
  expect(pinnedItems(item("prose-chat"), all).map((i) => i.id)).toEqual(["qna:2b3b5c56de32"]);      // ares-pipeline's poll; its closed one is not pinned
  const stewards = item("prose-chat", { asker: { ...item("c17-steward").asker } });
  expect(pinnedItems(stewards, all).map((i) => i.id)).toEqual(["stq:nix-steward:nix-4"]);
  expect(pinnedItems(item("prose-chat", { asker: { ...item("prose-chat").asker, session_id: null } }), all)).toEqual([]);
});
```

`questions.test.ts`, over a real `InboxSession` on a `ScriptedFetch` whose sync brought `prose-chat` and `c17-poll`, live, with `GET /v1/items/qna:2b3b5c56de32` answering the poll whole and `ANSWERED` W2-16's `ACCEPTED`:

```ts
it("aPinnedQuestionIsAnsweredFromTheVersionOnScreen", async () => {
  const chat = item("prose-chat");
  questions.refresh(chat, false); await settle(); questions.refresh(chat, false);
  expect(questions.view.get().map((q) => [q.id, q.screen.bar.type, q.collapsed])).toEqual([["qna:2b3b5c56de32", "options", null]]);
  f.on("POST", "/v1/items/qna:2b3b5c56de32/answer", { status: 202, json: ANSWERED });
  expect((await questions.tapOption("qna:2b3b5c56de32", "1"))!.type).toBe("held");
  expect(sentBody(-1)).toMatchObject({ choice: "1", path: "screen", display_digest: "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a" });
});
it("whileJohnWritesAPanelCollapsesAndAnArmedQuestionStaysWhole", () => {
  // refresh(chat, true) with c17-poll pinned: collapsed is { command: null, wholeQuestion: false }.
  // With permission-r8 given the chat's session and pinned: collapsed is { command: <its command>, wholeQuestion: true }.
});
it("aPinnedQuestionThatChangedKeepsTheVersionJohnReadUntilHeTakesTheNewOne", async () => {
  // A frame brings c17-poll with another ask and digest: after refresh the bar is { type: "changed" }, screen.content.question is still the first ask,
  // and tapOption answers null with no request. takeNewVersion(id): the new ask, bar "options".
});
it("aPinnedQuestionThatResolvesKeepsItsPlaceUntilAnotherDoes", async () => {
  // A frame brings c17-poll with stream null and reason.text "Answered in the pane: 2": one question still, its bar { type: "resolved", line: "Answered in the pane: 2" }.
});
```

Translate `DeclaredPollContractTests.aPollAnsweredInJohnsOwnWordsResolvesWhereItIsPinned` on `OpenQuestions`.

- [ ] **Step 2: Run** `npm test -- test/core/chat/pinned.test.ts test/core/chat/questions.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** the two modules.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `ChatModelTests.swift`, `ChatModelContractTests.swift`: `done`. `DeclaredPollContractTests.swift`: `done`. `DeclaredShapesContractTests.swift`: `aBlockingChatIsDrawnInTheBlockingRun` closed here if W2-5 left it (a test of `StreamModel.update` over the sample `declared-chat`: its row is in the blocking run).

- [ ] **Step 6: Commit**: subject `web: the questions pinned over a chat's composer, at most one resolved kept, each answered from the version on screen`; paths `web/src/core/chat/pinned.ts web/src/core/chat/questions.ts web/test/core/chat/pinned.test.ts web/test/core/chat/questions.test.ts web/test/PORT-LEDGER.md`.

### Task 12: Where the list stands: the native rule, the browser's rule around it, and the place kept (S7.2; section 8)

**Files:**
- Create: `src/core/chat/scroll.ts`
- Test: `test/core/chat/scroll.test.ts`
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Chat/ChatScroll.swift`, rule for rule. `ChatList` and the place kept are new: the browser has no scroll phases, and the native Mac build's defect (a scroll target put back after a scroll by wheel, so that a click missed Send again) is what `ChatList` is built against.

**Interfaces:**
- Consumes: nothing.
- Produces:

```ts
export interface Measure { listed: number; contentHeight: number; visibleHeight: number; offset: number }   // CSS pixels; offset is scrollTop
export const SLACK_PX = 8;
export function endOffset(m: Measure): number;                     // max(0, contentHeight - visibleHeight)
export function standsAtEnd(m: Measure): boolean;                  // listed > 0 and offset >= endOffset - 8
export type Move = { type: "message"; id: string } | { type: "end" };
export class ChatScroll {                                          // ChatScroll.swift
  readonly standsAtEnd: boolean;
  opened(firstUnread: string | null): Move;
  johnActed(): Move;
  measured(old: Measure, next: Measure, johnScrolls: boolean): Move | null;
}
export const USER_SCROLL_QUIET_MS = 200;
export const EARLIER_AT_PX = 200;                                  // a scroll of John's that leaves the offset under it asks for earlier messages
export type ScrollInput = "wheel" | "touchstart" | "touchmove" | "touchend" | "key" | "pointer";
export class ChatList {                                            // the browser's rule around ChatScroll
  constructor(now: () => number);
  readonly standsAtEnd: boolean;
  readonly johnScrolls: boolean;
  open(firstUnread: string | null, measure: Measure): Move | null;
  act(): Move;
  input(kind: ScrollInput): void;
  scrolled(measure: Measure): "own" | "johns";
  laidOut(measure: Measure): Move | null;
  applied(offsetAfter: number, measure: Measure): void;
}
export interface RowBox { id: string; top: number; bottom: number }      // in the list's content coordinates
export interface Anchor { id: string; delta: number }                    // the row's top less the offset
export function anchorOf(rows: readonly RowBox[], offset: number): Anchor | null;    // the first row whose bottom is below the offset
export function keepPlace(anchor: Anchor | null, rows: readonly RowBox[], offset: number): number | null;
```

**`ChatList`'s rules.** It holds one `ChatScroll`, the last measure it was given, the time of John's last scroll, whether a touch is down, and one number, `own`: the offset the screen's last move left, or none.
1. **`input(kind)`** is a wheel, a touch, a scrolling key or a pointer on the scrollbar, noted before the scroll it causes. `touchstart` sets the touch down and `touchend` lifts it; every kind sets John's last scroll to now and clears `own`.
2. **`johnScrolls`** is true while a touch is down, and until 200 ms have passed since John's last scroll.
3. **`scrolled(measure)`** is a `scroll` event. It is the screen's own only when `own` is set, the measure's offset equals it, and `johnScrolls` is false: `own` is cleared, `ChatScroll.measured(last, measure, false)` is told, and the answer is `own`. Every other scroll event is John's, whatever caused it, a clamp after content shrank among them: John's last scroll is now, `own` is cleared, `ChatScroll.measured(last, measure, true)` is told, which only reads where the list stands, and the answer is `johns`. Taking a scroll of the screen's for John's can only leave the list unfollowed; taking John's for the screen's is the native defect, and this rule cannot do it.
4. **`laidOut(measure)`** is a change of what the list draws or of how much of it shows: a commit, a resize of the list or of its content. It answers `ChatScroll.measured(last, measure, johnScrolls)`, which is `null` whenever John scrolls. A move it answers is made at once by the screen or not at all: nothing is kept, and the next change is judged afresh from where the list then stands.
5. **`open(firstUnread, measure)`** is `ChatScroll.opened(firstUnread)`, answered as the move while the measure lists an entry and `null` while it lists none: a chat opened at its end goes there once its entries are drawn, by rule 4; the screen calls `open` when the list is first drawn listed.
6. **`act()`** is `ChatScroll.johnActed()`: John focused the composer, sent, took a chip or tapped Send again. The screen makes this move whatever `johnScrolls` says, since it is his own act and comes after the tap was delivered.
7. **`applied(offsetAfter, measure)`**: the screen made a move; `own` is the offset it left, and the measure is the last.

**The place kept.** `anchorOf` and `keepPlace` are for a list that does not stand at its end when a commit changes the height of what lies above what John reads (earlier messages put above, a delivery line that comes under a message above): `keepPlace` is the offset that puts the anchor's row where it was, `row.top - anchor.delta`, and `null` when it is there already, when the row is gone, and when there is no anchor.

- [ ] **Step 1: Write the failing tests.** Translate the 21 tests of `ChatScrollTests.swift` on `ChatScroll`, a Swift `Measure` field for field: `aListStandsAtItsEndWithinEightPointsOfIt`, `aListThatShowsWholeStandsAtItsEnd`, `entriesDrawnBeforeTheOpeningAreNotTakenToTheirEnd`, `aChatJohnHasSeenWholeOpensAtItsEnd`, `aChatOpenedAtItsEndGoesThereOnceItsEntriesAreDrawn`, `aChatWithAnUnreadMessageOpensAtItAndIsLeftThere`, `aChatOpenedAtAnUnreadMessageNearItsEndStandsAtItsEnd`, `aChatThatShowedWholeFollowsAMessageThatNoLongerFits`, `aChatOpenedAgainAtAMessageThatJoinedMeanwhileIsLeftAtIt`, `JohnsActBringsTheListToItsEndFromWhereverItStood`, `theKeyboardComingUpLeavesTheListAtItsEnd`, `aMoveStillUnderWayKeepsTheListStandingAtItsEnd`, `aMessageThatJoinsIsFollowed`, `aDeliveryLineThatGrowsIsFollowed`, `aPinnedBottomThatGrowsLeavesTheNewestMessageInSight`, `aPinnedBottomThatShrinksLeavesNoGapUnderTheNewestMessage`, `aListStillAtItsEndIsNotMoved`, `aListJohnScrolledBackIsNotMoved`, `aListJohnScrolledBackToItsEndIsFollowedAgain`, `aListUnderJohnsFingerIsNotMoved`, `aListThatComesToItsEndStandsThere`. And, as given, with `at = (offset: number, contentHeight = 2000, visibleHeight = 600, listed = 12): Measure => ({ listed, contentHeight, visibleHeight, offset })` and `atEnd()` a `ChatList` over the test's clock after `open(null, at(0))`, `applied(1400, at(1400))` and `scrolled(at(1400))`:

```ts
it("theScreensOwnMoveIsNotTakenForJohns", () => {
  const list = new ChatList(clock.now);
  expect(list.open(null, at(0))).toEqual({ type: "end" });
  list.applied(1400, at(1400));
  expect(list.scrolled(at(1400))).toBe("own");
  expect([list.standsAtEnd, list.johnScrolls]).toEqual([true, false]);
  expect(list.laidOut(at(1400, 2100))).toEqual({ type: "end" });   // a message joins: followed
});
it("aWheelScrollAwayFromTheEndIsJohnsThoughNothingSaysHisFingerIsDown", async () => {
  const list = atEnd();
  await clock.advance(1_000);
  list.input("wheel");
  expect(list.scrolled(at(900))).toBe("johns");                    // up to a held message and its Send again
  expect(list.standsAtEnd).toBe(false);
  await clock.advance(5_000);                                      // he reads; nothing scrolls
  expect(list.johnScrolls).toBe(false);
  expect(list.laidOut(at(900, 2040))).toBeNull();                  // a delivery line grows below: the native build moved the list here
  expect(list.laidOut(at(900, 2400))).toBeNull();                  // a message joins: still where he reads
  expect(list.standsAtEnd).toBe(false);
});
it("aMoveRefusedWhileJohnScrollsIsNeverMadeLater", async () => {
  const list = atEnd();
  list.input("touchstart");
  expect(list.laidOut(at(1400, 2100))).toBeNull();                 // a message joins under his finger
  list.input("touchend");
  await clock.advance(1_000);
  expect(list.johnScrolls).toBe(false);
  expect(list.laidOut(at(1400, 2100))).toBeNull();                 // the same measure again: nothing was kept to make now
  expect(list.laidOut(at(1400, 2200))).toBeNull();                 // nor does the next message bring the list back
  list.input("wheel");
  expect(list.scrolled(at(1600, 2200))).toBe("johns");             // he goes to the end himself
  await clock.advance(1_000);
  expect(list.laidOut(at(1600, 2300))).toEqual({ type: "end" });   // and is followed again
});
it("aScrollEventThatIsNotTheMovesOwnOffsetIsJohns", () => {
  const list = atEnd();
  expect(list.laidOut(at(1400, 2100))).toEqual({ type: "end" });
  list.applied(1500, at(1500, 2100));
  expect(list.scrolled(at(1480, 2100))).toBe("johns");             // not the offset the move left
  expect([list.johnScrolls, list.standsAtEnd]).toEqual([true, false]);
  expect(list.laidOut(at(1480, 2200))).toBeNull();
});
it("anInputBeforeAMovesEchoMakesTheEchoJohns", () => {
  const list = atEnd();
  expect(list.laidOut(at(1400, 2100))).toEqual({ type: "end" });
  list.applied(1500, at(1500, 2100));
  list.input("key");                                               // Page Up lands before the move's own scroll event
  expect(list.scrolled(at(1500, 2100))).toBe("johns");
});
it("johnsActGoesToTheEndFromWhereverHeReadsEvenWhileTheListCoasts", () => {
  const list = atEnd();
  list.input("wheel"); list.scrolled(at(300));
  expect(list.johnScrolls).toBe(true);
  expect(list.act()).toEqual({ type: "end" });                     // Send again, tapped: his own act
  expect(list.standsAtEnd).toBe(true);
});
it("aChatOpensAtItsFirstUnreadMessageOnceItsEntriesAreDrawn", () => {
  const list = new ChatList(clock.now);
  expect(list.open(null, at(0, 0, 600, 0))).toBeNull();           // nothing drawn yet
  expect(list.laidOut(at(0))).toEqual({ type: "end" });            // drawn: a chat John has seen whole goes to its end
  const unread = new ChatList(clock.now);
  expect(unread.open("m-2002", at(0))).toEqual({ type: "message", id: "m-2002" });
  unread.applied(700, at(700)); unread.scrolled(at(700));
  expect(unread.laidOut(at(700, 2100))).toBeNull();                // left at the unread message, whatever joins
});
it("thePlaceIsKeptWhenWhatLiesAboveChangesHeight", () => {
  const rows = [{ id: "a", top: 0, bottom: 300 }, { id: "b", top: 300, bottom: 700 }, { id: "c", top: 700, bottom: 1200 }];
  expect([anchorOf(rows, 350), anchorOf(rows, 0), anchorOf([], 0)]).toEqual([{ id: "b", delta: -50 }, { id: "a", delta: 0 }, null]);
  const moved = [{ id: "z", top: 0, bottom: 500 }, ...rows.map((r) => ({ ...r, top: r.top + 500, bottom: r.bottom + 500 }))];
  expect(keepPlace({ id: "b", delta: -50 }, moved, 350)).toBe(850);          // an earlier page came above: 500 further down
  expect(keepPlace({ id: "b", delta: -50 }, rows, 350)).toBeNull();          // nothing above changed: no assignment at all
  expect([keepPlace({ id: "gone", delta: 0 }, rows, 350), keepPlace(null, rows, 350)]).toEqual([null, null]);
});
```

- [ ] **Step 2: Run** `npm test -- test/core/chat/scroll.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `scroll.ts`**: `ChatScroll` as the Swift file has it, `ChatList` to its seven rules, the two functions.

- [ ] **Step 4: Run.** PASS; `npm test`.

- [ ] **Step 5: Ledger**: `ChatScrollTests.swift`: `done`, the note saying that the web classifies every scroll event the screen cannot prove its own as John's (`ChatList`), where the native screen read the scroll view's phases.

- [ ] **Step 6: Commit**: subject `web: where a chat's list stands: the native rule, every unproven scroll taken as John's, no move kept for later, the place kept`; paths `web/src/core/chat/scroll.ts web/test/core/chat/scroll.test.ts web/test/PORT-LEDGER.md`.

### Task 13: The chats of a pairing: one model for a chat, the stream's messages handed on, the purge, `POST /v1/chats` (S7.8; 7.3, 7.5, C1.6, C3.4, P9)

**Files:**
- Create: `src/core/chat/sessionChat.ts`
- Modify: `src/core/app/session.ts`
- Test: `test/core/chat/sessionChat.test.ts`, `test/core/app/session.test.ts` (additions)
- Modify: `test/PORT-LEDGER.md`

**Ports:** `Side/SessionChat.swift`; of `App/InboxApp.swift`: `chatModel(for:)`, `chatClosed(_:)`, `heldChatPushed`, `chatOpened(itemId:)`, `moveExpiredMessages`, `mayPushChat`, and what it hands its chat models at each change and each purge.

**Interfaces:**
- Consumes: W2-22's `InboxSession` and `SessionDeps`; `ChatModel`, `ChatDeps` (Tasks 9, 10); `Cache.takeTurnedPositron` (Task 1); `AnswerFlow.messagesTurnedPositron`, `moveExpiredMessages`, `flush` (Task 8, W2-17); `startChat` (Task 2); `HeldChatReturn` (Task 4); `TimingLog.corrected` (W2-8); `SyncChange` (F17, W2-1); `GatewayError` (F14); `lines` (`offline`, `hm`, `positronItem`, `chatAction`).
- Produces:
  - `sessionChat.ts`: `openSessionChat(client: Pick<GatewayClient, "call">, sessionId: string, offlineLine: () => string): Promise<{ chatId: string | null; line: string | null }>` (`POST /v1/chats`: the chat's id with no line; hera's `error.reason` as it stands for a refusal; the offline line when no answer came that could be read); `titleBeforeLoading(positron: boolean): string` (`Positron item`, else `Chat`: a chat's title before anything of it is loaded is never its id).
  - `InboxSession` gains:

```ts
readonly shows: Cell<boolean>;                        // whether Positron text may be shown: the page visible, and no idle purge since John's last input
readonly heldChatPushed: Cell<HeldChatReturn | null>; // the held Chat that pushed a chat over its item's screen, in memory
openChat(chat: Item): ChatModel;                      // the one model of that chat in this tab; each call counts a screen
closeChat(chatId: string): void;
chatModel(chatId: string): ChatModel | null;
startChat(sessionId: string): Promise<{ chatId: string | null; line: string | null }>;
chatOpenedOn(itemId: string): Promise<void>;          // Chat on an item: a correction of a full-swipe answer to it within ten minutes (S5.6)
offlineLine(): string;                                // C11.7's Offline \u00B7 last synced {time}, or Offline before any sync
```

**What the session does for chats.**
- **One model for a chat.** `openChat` makes the model the first time, with `ChatDeps` from the session's own parts (`stored`, `whole`, the flow, the outbox, the stores, `offline` as every sync state but `live`, `mayShowPositronText` as `shows`, `inputNoted`), and counts the screen; `closeChat` counts it off. A model no screen holds goes (`close()`) once `pendingHolds` is 0: at once, or at the first change after its last hold settled, so that its own Undo still reaches its composer meanwhile.
- **Each change**, after W2-22's own steps: `flow.messagesTurnedPositron(cache.takeTurnedPositron())`; then every open model hears hera (`heardHera()`), and each model the change names, by a snapshot of its chat or a message of it, and every model when the change is `resynced`, is handed `changed({ snapshot, messages, resynced })` with its own chat's part alone.
- **Before each `flow.flush()`**: `flow.moveExpiredMessages(now)`.
- **The flow's `heldAsPositron`** is whether `stored(chatId)` is a Positron item.
- **The purge**: every open model's `forgetPositronText()`, and `shows` is false. `shows` turns true when the page is visible again, and at John's next input after an idle purge; each open model of a Positron chat then loads again.
- **`close()`** closes every model.
- **`startChat`** is `openSessionChat` with the session's client and `offlineLine`.

- [ ] **Step 1: Write the failing tests.** `sessionChat.test.ts`: translate `SessionChatContractTests.anyListedSessionOpensItsChat` (the three answers scripted: 200 `{"chat_id":"chat:7e8f9a0b-1794020000","created":true}`; 422 `chat_unavailable` with the reason `Chat with this session in the pane for now.`; `{ fail: true }` giving the offline line; the two bodies sent are `{"session":"7e8f9a0b-1794020000"}` and `{"session":"ffffffff-1790000000"}`), and `DialogAppContractTests.aChatsTitleBeforeItLoadsIsNeverItsId` on `titleBeforeLoading`. `session.test.ts`, each over W2-22's fixtures:

```ts
it("noStoreHoldsAPositronChatsTextOrDraftAfterEveryFlowOfThisPlan", async () => {
  // The sync brings the chat chat-handover as a Positron chat (positron true, withheld) and the personal chat chat-discussion.
  // GET /v1/items/<the Positron chat> answers it whole (title "archive-migrate"); GET its messages answers the four with their text.
  // Then, live: openChat and load; typed("half a thought about lane seven"); a send offline (it stays in the composer);
  // a send live, accepted (its echo listed); a withheld message event of the chat (the messages are read again); Send again under John's held message;
  // markSeen. In the personal chat: a draft typed and a message queued offline ("PERSONAL WAITING WORDS"); then a frame brings that chat as Positron.
  // Then every record of every one of the nine stores, as JSON, holds none of: "archive-migrate", "41 GB", "checksum", "lane seven", "Migrate tonight",
  // "PERSONAL WAITING WORDS", nor the personal chat's draft. The marks store holds seen:<the Positron chat> with a seq and a time alone.
  // The personal chat's model, still open, has "PERSONAL WAITING WORDS" back in its composer with the line "Not sent \u00B7 Send".
  // session.purge(): the Positron model's view has entries [] and listed false, its title is "Positron item", its draft still "half a thought about lane seven";
  // session.shows is false; setVisible(true): shows is true and the model's messages are read again.
});
it("eachChatHasOneModelKeptWhileAScreenOrAHoldNeedsIt", async () => {
  // openChat twice gives the same model; closeChat once keeps it; closed again with a message in its hold: chatModel(id) is still that model;
  // the hold's end in a change: chatModel(id) is null. An Undo given between puts the text into that model's composer.
});
it("aChangeHandsEachOpenChatItsOwnMessagesAndEveryChatHearsHera", async () => {
  // Two chats open, both showing an offline line. A change with one message of the first: the first lists it; both lines are gone;
  // the second was handed no message. A change with resynced true: both read their messages again.
});
it("chatOnAnItemCorrectsItsFullSwipeWithinTenMinutes", async () => { /* a swipe answer logged for c17-poll; chatOpenedOn(its id): the log's corrected is true; 601 s after the answer it is not */ });
```

Translate, from `InboxAppContractTests.swift`: `expiredMessagesGoBackToTheirChats`, `aQueuedMessageOfAChatThatTurnsPositronGoesBackToItsComposerAndIsNeverSent`, `chatOpenedAndADecisionUndoneCorrectAFullSwipeWithinTenMinutes` (its chat half; the decision's is W5's), `aChatHeraDoesNotGiveComesWithTheLineToShow`, `itemsComeInTheirOrderAndEachChatHasOneModel`, `aClosedChatsModelGoesOnceNoHoldOfItsIsPending`, `aChatOnTwoScreensKeepsItsModelUntilBothHaveClosed`, `aChangeReReadsOnlyTheChatsItNames`, `aChangeClearsTheOfflineLineOfAChatItDoesNotName`, `anOpenChatIsRefilledAfterAResync` (as: read again), `everyOpenChatGetsItsMessagesAfterEachChange`; from `DialogAppContractTests.swift`: `aChatMayBePushedOnlyInFront` (as `shows`).

- [ ] **Step 2: Run** `npm test -- test/core/chat/sessionChat.test.ts test/core/app/session.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement** `sessionChat.ts` and the session's additions.

- [ ] **Step 4: Run.** PASS; `npm test`; `npm run build`.

- [ ] **Step 5: Ledger**: `SessionChatContractTests.swift`: `part`, one taken, `theConductorsOpenTheirsTheSameWay` owed by W4 (the Fleet's model calls `startChat`). `InboxAppContractTests.swift`: these entered; without a counterpart, by name: `aChatsRefillStartsOnlyInFrontAndStopsWithTheBackground`, `aChatClosedWhileItsRefillRunsStopsTheRefill`, `aResyncTheFakeAsksForIsFollowedByTheChatsRefill` (no stored messages: 7.3). `DialogAppContractTests.swift`: `part`, two taken here; the rest are W2-18's and W2-22's flows, each entered there or named for the parity pass.

- [ ] **Step 6: Commit**: subject `web: the chats of a pairing: one model for a chat, the stream's messages handed on, Positron text dropped at the purge, any session's chat opened`; paths `web/src/core/chat/sessionChat.ts web/src/core/app/session.ts web/test/core/chat/sessionChat.test.ts web/test/core/app/session.test.ts web/test/PORT-LEDGER.md`.

---

Tasks 14 to 17 draw the screen. A component holds no rule: what the screen decides is in the modules of Tasks 4 to 13, with their tests. The components are proved in a browser by Tasks 19 to 22, which find them by the test ids each task lists; until then their check is `npm run build`, the scans (no sink, no literal shown, no `style` prop, ASCII, `jsx-href`, a click on a real control, sizes in `rem`, and Task 1's two) and the bundle test, whose `innerHTML` count stays Preact's own. Every string a component shows is a member of `lines.ts`, a line the gateway composed, or text of a message drawn as a text node or through W2's `Markdown`. A test id that the copy scan would take for a line carries `// copy-ok: a test id, never shown`.

### Task 14: The chat screen: its bar, the list that records what it drew, a message in each of its forms

**Files:**
- Create: `src/ui/chat/ChatScreen.tsx`, `src/ui/chat/ChatBar.tsx`, `src/ui/chat/MessageList.tsx`, `src/ui/chat/Message.tsx`, `src/ui/chat/tap.ts`, `src/styles/chat.css`
- Modify: `src/ui/item/ItemScreen.tsx`, `src/ui/item/Later.tsx`, `src/ui/App.tsx`, `src/main.tsx` (the style sheet's import)
- Test: `test/ui/tap.test.ts`, `test/policy/ui.test.ts` (one addition)

**Interfaces:**
- Consumes: `InboxSession` (`openChat`, `closeChat`, `stored`, `whole`, `resolveTag`, `shows`, `purges`, `flow`) (W2-22, Task 13); `ChatModel`, `ChatView` (Tasks 9, 10); `ChatEntry`, `entryId`, `foldedPreview`, `splitAsk` (Task 5); `DrawnList`, `ShownAtTap` (Task 6); `titleBeforeLoading` (Task 13); `offersUndoOfHold` (W2-10); `Markdown.tsx` (W2-26); `Strip.tsx` (W2-28); `signalOf` (F21); `routePath`, `cleanHistoryState`, `pageTitle` (F19); `lines`, `hm`.
- Produces:
  - `tap.ts`: `export function atTap(drawn: DrawnList, act: (tap: ShownAtTap | null) => void): () => void`: the listener of a control that sends. Its first statement takes the record (`drawn.takeAtTap()`), its second calls `act` with it, and it has no third: it awaits nothing (7.7 point 3; Task 1's `tap-await` scan). Every send of the screen goes through it: Send's click, a chip's, Send again's, and the two keys that send.
  - Row X7: `ItemScreen.tsx` draws `ChatScreen` for an item whose kind is `chat`; `Later`'s view `chat` is gone, and its other two stay.
  - The test ids:

| `data-testid` | Element | Holds |
|---|---|---|
| `chat` | the screen | `data-item` (the chat's id), `data-listed`, `data-positron`, `data-bottom` (the bottom's type) |
| `chat-bar` with `chat-back`, `chat-title`, `chat-pane`, `chat-new-window` | the bar: Back; the title; `Pane`, absent for a chat with no pane session; an anchor `Open in New Window` whose `href` is `routePath` of the chat's own route, with `target="_blank"` and `rel="noopener"` | `chat-title` reads the model's `navigationTitle`, and `titleBeforeLoading` until there is a model |
| `chat-list` | the scrolling list, a `div` with `role="log"` and `tabindex="0"` | `data-at-end` |
| `message` | a message's block | `data-message-id`, `data-from` (`agent`, `john`, else `unknown`), `data-folded` |
| `message-name`, `message-time`, `message-mark`, `message-text`, `message-ask` | an agent message's parts | the session's title; `HH:MM`; `after other input`; the text; the question it ends with, in bold |
| `show-more` | under a folded message, a `button` | `Show more` |
| `delivery-line`, `message-undo`, `send-again` | under a message of John's | hera's `delivery.line` as it stands; `Undo`, while the strip's Undo is that message's hold; `Send again`, while `delivery.resend` is true |
| `divider`, `muted` | a divider's and a muted line's text, centred | |
| `live-line` | the agent's live line, after the last entry | |
| `chat-end` | the list's lower margin, an empty `div`, `aria-hidden` | |
| `chat-unloaded` | the one line of a chat that could not be opened | hera's reason, or the offline line |

**What the components do.**
- `ChatScreen.tsx` is drawn for the route `/item/<tag>` once `session.resolveTag` gave an item of kind `chat` (a `noItem` or `offline` result goes back to the stream with its line, as for any item). It takes the item as `session.stored(id)` gives it, or by `session.whole(id)` when there is none, and shows `chat-unloaded` when hera gives none; calls `session.openChat(item)` when it mounts and `session.closeChat(id)` when it unmounts; calls `model.load()` when it mounts and again whenever `session.shows` turns true; holds one `DrawnList`; and after the first commit that lists the chat calls `model.markSeen()` and `session.markOpened(id)`. It draws W2's `Strip` at its top, the bar, the list, and the bottom (Task 15). `App.tsx`'s title is `pageTitle(counts.unread, <the chat is a Positron chat>)`.
- `MessageList.tsx` draws `view.entries`, then `live-line`, then `chat-end`. In a layout effect that runs after every render of it, written as the one line `useLayoutEffect(() => { drawn.commit(entries, listed); });` with no dependency list, it commits the two values that render drew from, `entries` and `listed`, captured in its closure: so the record is what the DOM holds, and a change of the model that no render has committed is not in it (7.7 point 2). It keeps the set of messages John opened whole.
- `Message.tsx` draws one entry. An agent's message, or one from a sender this build does not know (which has no name over it), runs full width under the name and the time, with `after other input` when `after_other_input` is true; its text by its `format`: W2's `Markdown` for `markdown`, a `pre` in a monospaced face for `pane`, a paragraph that keeps its line breaks for `plain` or a format this build does not know; where `splitAsk` gives a question, the text before it so drawn and the question in bold, never read as Markdown. A folded message that John has not opened draws `foldedPreview`'s lines, one text line each, and `show-more`. John's message sits right-aligned on a faint tint, its text never read as Markdown, with `delivery-line`, then `message-undo` while `offersUndoOfHold(strip, delivery.hold_id)` holds for a message in its hold, whose click is the flow's `undo()`, and `send-again`, whose click is `atTap(drawn, (tap) => { toEnd(); void model.resend(id, tap); })` (`toEnd` is Task 16's; until then a function that does nothing). A divider and a muted line are centred in small type. A message whose text is `null` (withheld) draws its name and time alone.
- `ChatBar.tsx`: Back is `history.back()`; `chat-pane` pushes W2's state `{ v: 1, item_id, session_id, view: "pane" }`.
- `chat.css`: the screen a column whose list takes the room the bar and the bottom leave (`flex: 1; min-height: 0; overflow-y: auto; overflow-anchor: none; overscroll-behavior: contain`), entries 1.25rem apart, John's tint passing 4.5:1 in both schemes, every control at least 2.75rem, sizes in `rem`, no `scroll-behavior`, no `url(`, no `@import`.

- [ ] **Step 1: Write the failing tests.** `test/ui/tap.test.ts`:

```ts
it("theListCommitsWhatItRenderedAndTheTapIsTakenFirst", () => {
  const drawn = new DrawnList(), order: string[] = [];
  drawn.commit(chatEntries(handover.slice(0, 2), "UTC"), true);
  const listener = atTap(drawn, (tap) => { order.push("act:" + tap!.shown_message_id); drawn.commit(chatEntries(handover, "UTC"), true); });
  expect(listener()).toBeUndefined();                              // no promise: nothing is awaited
  expect(order).toEqual(["act:m-2002"]);                           // taken before anything the act does
  const unlisted = new DrawnList(); let got: unknown = "unset";
  atTap(unlisted, (tap) => { got = tap; })();
  expect(got).toBeNull();
});
```

`ui.test.ts` gains `theListRecordsWhatItDrewAfterEveryRender`: `readText("src/ui/chat/MessageList.tsx")` holds the line `useLayoutEffect(() => { drawn.commit(entries, listed); });` exactly, an effect with no dependency list, and `readText("src/ui/chat/tap.ts")` holds `takeAtTap(` once.

- [ ] **Step 2: Run** `npm test -- test/ui/tap.test.ts test/policy/ui.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `tap.ts`, then the components and the style sheet as "What the components do".

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS; `stamped <64 hex>`; Task 1's scans find nothing (`takeAtTap(` is in `tap.ts` alone, and no file of `src/ui/chat` scrolls).

- [ ] **Step 5: Commit**: subject `web: the chat screen: its bar, a message in each form, and a list that records what it drew for the tap to name`; paths `web/src/ui/chat web/src/ui/item/ItemScreen.tsx web/src/ui/item/Later.tsx web/src/ui/App.tsx web/src/styles/chat.css web/src/main.tsx web/test/ui/tap.test.ts web/test/policy/ui.test.ts`.

### Task 15: The pinned bottom: the composer, the chips, Done for now and Next, the two confirmations, and the chat's keys

**Files:**
- Create: `src/core/chat/goOn.ts`, `src/ui/chat/Composer.tsx`, `src/ui/chat/Chips.tsx`, `src/ui/chat/ChatBottom.tsx`, `src/ui/chat/ConfirmDialog.tsx`
- Modify: `src/ui/chat/ChatScreen.tsx`, `src/ui/App.tsx` (the key listener's screen), `src/styles/chat.css`
- Test: `test/core/chat/goOn.test.ts`

**Interfaces:**
- Consumes: `ChatModel`, `ChatView`, `ChatBottom`, `ChatPrompt` (Tasks 9, 10); `DrawnList` (Task 6); `atTap` (Task 14); `ItemPager` (W2-12); `ItemCopies` (W2-10); `InboxSession` (`stream`, `flow`, `tagOf`, `line`) (W2-22); `keyAction`, `KeyAction`, `KeyContext` (W2-12, Task 4); `pressOf`, `fieldHasFocus` (W2-24); `Sheet.tsx` (W2-27); `AnswerBar.tsx`'s drawing of a bar that needs the pane (W2-26); `routePath`, `cleanHistoryState`, `HistoryState` (F19, Task 1); `lines`.
- Produces:
  - `goOn.ts`: `nextAfterChat(chatId: string, p: { order: readonly string[]; items: readonly Item[]; sending: ReadonlySet<string>; queued: ReadonlySet<string>; unreachable: Readonly<Record<string, number>> }): string | null`: the item a pass would come to with the chat passed over (S5.7): an `ItemPager` begun at the chat, the chat skipped, its `next` over `walk(order, items, sending, queued, unreachable)`; `null` when none is left.
  - The test ids:

| `data-testid` | Element | Holds |
|---|---|---|
| `chat-bottom` | the pinned bottom, under the list | |
| `chips` with `chip` | the quick replies, each a `button` | `data-word`; the word |
| `composer` | a `textarea`, named `Message` | the draft |
| `send` | a `button` named `Send`, `disabled` unless the bottom's type is `send` | |
| `chat-line` | the model's line, under the composer | |
| `done-for-now` | a `button` | the view's `leaveTitle`; `data-leave` (`done` or `read`) |
| `chat-next` | a `button` | `Next` |
| `chat-noise` | `Not a question`, under a bar that needs the pane | |
| `confirm` with `confirm-question`, `confirm-send`, `confirm-cancel` | the confirmation, W2's `Sheet` as a `dialog` | `data-prompt` (`command` or `control`); `Send as a command?` or `Confirm: {effect}.`; `Send`; `Cancel` |

**What the components do.**
- `Composer.tsx`: the field's `input` event calls `model.typed(value)`; Return starts a new line, since a chat's message may hold several; its rows follow its lines, from one to six, by the `rows` attribute. Its focus is John's act (`toEnd()`, Task 16's; a function that does nothing until then) and tells the screen he writes; its blur that he no longer does. `send`'s click is `atTap(drawn, (tap) => { toEnd(); void model.send(tap); })`. Dictation is the keyboard's own microphone (section 8): nothing is built for it.
- `Chips.tsx`: one `chip` for each of `view.quickReplies`, its click `atTap(drawn, (tap) => { toEnd(); void model.sendQuickReply(word, tap); })`.
- `ChatBottom.tsx`, by `view.bottom`: `send`, nothing under the composer; `doneForNow`, the `done-for-now` button, whose click is `void model.leave()` and then `goOn()`; `next`, `chat-next`, whose click is `goOn()`; `needsPane`, in place of the chips and the composer: the line, W2's needs-the-pane bar for the reason, with its Pane button, `chat-noise` (`flow.write({ type: "noise" }, <the chat as an ItemCopies of the screen shows it>)`, then `goOn()`), and `done-for-now`.
- **`goOn()`** (S5.7): where `history.state` has `from` `item`, `history.back()`; else `nextAfterChat` over the stream's true order and the flow's marks: an item, and the chat's history entry is replaced by that item's (`history.replaceState(cleanHistoryState({ v: 1, item_id }), "", routePath({ name: "item", tag }))`, the tag by `session.tagOf`), which W2's item screen then draws; none, and it is replaced by `/stream`.
- `ConfirmDialog.tsx` shows while `view.prompt` is not `null`: `sendAsCommand` for a command, `confirmControl(effect)` for a control. `confirm-send` is `void model.confirmPrompt()`: it takes no tap, the first tap's value being the message's (7.7 point 4). `confirm-cancel` and Escape are `model.cancelPrompt()`.
- **The keys** (section 8's Chat row), through W2-24's one `keydown` listener, whose context for this route is `screen: "chat"`: `send`, while the bottom is `send`, runs what `send`'s click runs, through `atTap`; `sendAndNext` the same, and once that send has settled with the bottom offering Next, `goOn()`; `next` is `goOn()`; `chat` puts the focus in the composer where the chat takes text; `pane` does what `chat-pane` does; `markReadOrDone` does what `done-for-now` does, where the screen shows it; `undo` is the strip's Undo; `escape` takes the focus out of the composer when it has it, else goes back. While the confirmation is open, only Escape reaches the screen.

- [ ] **Step 1: Write the failing test.** `goOn.test.ts`:

```ts
it("fromAChatThePassGoesToTheFirstItemItWouldComeTo", () => {
  const chat = item("prose-chat"), poll = item("c17-poll"), risky = item("d3-permission");
  const p = { order: [chat.id, poll.id, risky.id], items: [chat, poll, risky], sending: new Set<string>(), queued: new Set<string>(), unreachable: {} };
  expect(nextAfterChat(chat.id, p)).toBe("qna:2b3b5c56de32");
  expect(nextAfterChat(chat.id, { ...p, sending: new Set([poll.id]) })).toBe("qna:9f3c0d1e2a4b");       // one with an answer on its way is passed over
  expect(nextAfterChat(chat.id, { ...p, order: [chat.id], items: [chat] })).toBeNull();
  expect(nextAfterChat(chat.id, { ...p, order: [poll.id, chat.id], items: [poll, chat] })).toBe("qna:2b3b5c56de32");   // a pass begins again at the top
});
```

- [ ] **Step 2: Run** `npm test -- test/core/chat/goOn.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** `goOn.ts`, then the four components, the screen's wiring and the keys. If the last expectation of the test differs from what W2-12's pager gives for an item before its first, the pager's own rule stands: correct the expectation to it and say so in the task's result.

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS; Task 1's `tap-take` scan finds `takeAtTap(` in `tap.ts` alone.

- [ ] **Step 5: Commit**: subject `web: a chat's pinned bottom: the composer, chips, Done for now and Next, the two confirmations, and its keys with send and next`; paths `web/src/core/chat/goOn.ts web/src/ui/chat web/src/ui/App.tsx web/src/styles/chat.css web/test/core/chat/goOn.test.ts`.

### Task 16: The list's scroll in a browser, the keyboard's room, and the three widths

**Files:**
- Create: `src/ui/chat/listScroll.ts`, `src/ui/viewport.ts`
- Modify: `src/ui/chat/MessageList.tsx`, `src/ui/chat/ChatScreen.tsx`, `src/ui/App.tsx`, `src/styles/chat.css`
- Test: `test/policy/ui.test.ts` (additions)

**Interfaces:**
- Consumes: `ChatList`, `Measure`, `Move`, `RowBox`, `Anchor`, `anchorOf`, `keepPlace`, `EARLIER_AT_PX` (Task 12); `ChatModel.loadEarlier`, `ChatView.firstUnreadId` (Task 9); `scanChatScroll` (Task 1); `readText`, `listFiles` (F1).
- Produces:
  - `listScroll.ts`, the one file under `src/ui/chat` that assigns `scrollTop`:

```ts
export interface ListScroll { opened(firstUnread: string | null): void; acted(): void; committed(): void; dispose(): void }
export function attachListScroll(el: HTMLElement, list: ChatList, p: { rows: () => RowBox[]; onNearTop: () => void; onStanding: (atEnd: boolean) => void }): ListScroll;
```

  - `viewport.ts`: `watchViewport(root: HTMLElement): () => void`: sets the custom property `--vvh` on the root to `visualViewport.height` in pixels, at once and at each `resize` of `window.visualViewport`, by `style.setProperty`; where the browser has no `visualViewport` it does nothing. The function returned ends it.
  - `toEnd()`, which Tasks 14 and 15 call at John's acts, is `scroll.acted()`.

**The adapter's rules** (Global Constraints, "The scroll"; Review Focus 4).
- **What it hears**, every listener passive: `scroll` on the list; `wheel`; `touchstart`, `touchmove`, `touchend` and `touchcancel` (as `touchend`); `pointerdown` whose target is the list element itself, which is its scrollbar; `keydown` on the list for PageUp, PageDown, Home, End, ArrowUp, ArrowDown and Space. Each but `scroll` is `list.input(kind)`. A `scroll` is `list.scrolled(measure())`; where that answers `johns` and the offset is under `EARLIER_AT_PX`, `onNearTop()`; the anchor is taken again.
- **The measure** is `{ listed: rows().length, contentHeight: el.scrollHeight, visibleHeight: el.clientHeight, offset: el.scrollTop }`; a row's box is its `offsetTop` and that plus its `offsetHeight`, in the list's content.
- **A move** is one assignment and nothing after it: `end` is `el.scrollTop = el.scrollHeight - el.clientHeight`; `message` is `el.scrollTop = <that row's top>`, and nothing when the row is not drawn. Then `list.applied(el.scrollTop, measure())` and `onStanding(list.standsAtEnd)`.
- **`opened(firstUnread)`** makes `list.open(firstUnread, measure())`'s move. **`acted()`** makes `list.act()`'s, always.
- **`committed()`**, which `MessageList` calls in a layout effect after each render, and which a `ResizeObserver` on the list and on its content calls at each observation: first the place kept: while `list.standsAtEnd` is false, `keepPlace(anchor, rows(), el.scrollTop)`, assigned when it is a number, with `list.applied`; then `list.laidOut(measure())`'s move, made when there is one; then the anchor is taken again (`anchorOf(rows(), el.scrollTop)`).
- Nothing is deferred: the file holds no timer, no animation frame and no `scrollTo`, and a move that `ChatList` refused is not asked for again (Task 1's `scroll-later` rule). The place kept is the one assignment made whatever John does: it changes the offset by exactly what the content above his reading gained or lost in that commit, so that every pixel he sees stays where it was.

**The screen.** `MessageList.tsx` gives each entry's element its id and builds `rows`; it calls `scroll.opened(view.firstUnreadId)` in the first commit that draws a listed chat's entries, and again when a chat listed anew (after a purge) is first drawn; `onNearTop` is `void model.loadEarlier()`; `onStanding` writes `data-at-end`. `App.tsx` calls `watchViewport` on the root once.

**The layouts** (`chat.css`; section 8's widths). In `one` the chat is the whole screen, `height: var(--vvh, 100dvh)`, so that the bottom stays above an on-screen keyboard where the browser reports it; the bottom has `padding-bottom: env(safe-area-inset-bottom)`. In `two` and `three` the chat fills the detail pane, its messages at most 46rem wide. In all three the pinned panels and the composer stack in the bottom; from 200% text (W2-11's `large`) the chips wrap and the panel's buttons are full width. Under `prefers-reduced-motion: reduce` nothing of the chat is animated; it has no scroll animation in any case.

- [ ] **Step 1: Write the failing tests.** `ui.test.ts` gains:

```ts
it("theChatsScrollIsOneAdapterThatKeepsNothingForLater", () => {
  const files = listFiles("src/ui/chat").map((f) => "src/ui/chat/" + f).concat("src/styles/chat.css");
  expect(files.flatMap((f) => scanChatScroll(f, readText(f)))).toEqual([]);
  const adapter = readText("src/ui/chat/listScroll.ts");
  expect(adapter).toMatch(/\.scrollTop = /);
  expect(adapter).toContain("new ResizeObserver(");
  for (const kind of ["scroll", "wheel", "touchstart", "touchmove", "touchend", "touchcancel", "pointerdown", "keydown"]) expect(adapter, kind).toContain('"' + kind + '"');
  const css = readText("src/styles/chat.css");
  for (const needed of ["overflow-anchor: none", "var(--vvh, 100dvh)", "env(safe-area-inset-bottom)", "@media (min-width: 700px)", "@media (min-width: 1100px)"]) expect(css, needed).toContain(needed);
});
it("theListRecordsWhatItDrewThenTellsItsScroll", () => {
  const list = readText("src/ui/chat/MessageList.tsx");
  expect(list.indexOf("drawn.commit(entries, listed)")).toBeGreaterThan(-1);
  expect(list.indexOf("committed()")).toBeGreaterThan(list.indexOf("drawn.commit(entries, listed)"));     // the record first, then the scroll
});
```

- [ ] **Step 2: Run** `npm test -- test/policy/ui.test.ts`. Expected: FAIL (no `listScroll.ts`).

- [ ] **Step 3: Implement** the adapter, `viewport.ts`, the screen's calls and the style sheet.

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS.

- [ ] **Step 5: Prove the scan by planted violations**, one at a time, each run FAILS on `theChatsScrollIsOneAdapterThatKeepsNothingForLater` and is then removed: (a) in `MessageList.tsx`, a line `el.scrollIntoView();` in an effect; (b) in `listScroll.ts`, the move wrapped as `requestAnimationFrame(() => { el.scrollTop = target; });`; (c) in `chat.css`, `scroll-behavior: smooth;` on the list. After the last, `git status --short` shows only this task's files.

- [ ] **Step 6: Commit**: subject `web: the chat list's scroll: one adapter, every unproven scroll John's, no move deferred, the place kept, and the room an on-screen keyboard leaves`; paths `web/src/ui/chat web/src/ui/viewport.ts web/src/ui/App.tsx web/src/styles/chat.css web/test/policy/ui.test.ts`.

### Task 17: The pinned answer bar in a chat, and the ways into and out of a chat from the other screens

**Files:**
- Create: `src/ui/chat/PinnedQuestions.tsx`
- Modify: `src/ui/item/Panel.tsx`, `src/ui/item/AnswerBar.tsx`, `src/ui/item/ItemScreen.tsx`, `src/ui/item/ItemBar.tsx`, `src/ui/chat/ChatScreen.tsx`, `src/core/stream/selection.ts`, `src/ui/stream/StreamScreen.tsx`, `src/ui/stream/Row.tsx`, `src/styles/chat.css`
- Test: `test/core/stream/selection.test.ts` (one addition)

**Interfaces:**
- Consumes: `OpenQuestions`, `PinnedQuestion` (Task 11); `CollapsedPanel` (Task 4); `heldChatReturns`, `HeldChatReturn` (Task 4); `InboxSession` (`startChat`, `chatOpenedOn`, `heldChatPushed`, `tagOf`, `line`, `purges`, `shows`, `flow`, `stream`, `local`) (W2-22, Task 13); `AnswerFlow` (`heldChat`, `openChat`, `write`, `undo`) (W2, Task 8); `chatAction`, `replyAction`, `paneSession` (W2-4); `ReplySheet.tsx`, `Sheet.tsx` and W2-27's `TextSheet`; `StreamSelection`, `StreamKeyEffect` (W2-24); `routePath`, `cleanHistoryState` (F19, Task 1).
- Produces:
  - Row X5: `Panel.tsx` and `AnswerBar.tsx` take what they draw as props: a `ShownScreen`, the armed key, `collapsed: CollapsedPanel | null`, and one callback for each control (an option's tap, Show new version, Next, Reply, Chat, More, Pane, More options). `ItemScreen.tsx` hands them its `ItemScreenModel`'s values and methods, so that W2's screen behaves as before; a collapsed panel draws its question's first line, or the question whole where `collapsed.wholeQuestion`, the command whole where `collapsed.command` is not `null`, and the bar, and for a resolved bar no Next.
  - Row X4: `menu-chat` is in the item's menu for every item whose kind is not `chat` and whose asker has a session.
  - Row X6: `StreamKeyEffect` gains `{ type: "done"; id: string }`.
  - The test id `pinned`: a pinned question's panel in `chat-bottom`, over the chips (`data-item`, `data-bar`, `data-collapsed`), holding W2-26's ids of a panel (`panel-question`, `panel-command`, `option`, `bar-changed`, `bar-line`, `bar-next`, `escape-reply`, `escape-chat`).

**What is built.**
- `PinnedQuestions.tsx` holds one `OpenQuestions` for the screen and calls `refresh(model.chat, writing)` after each change of the stream's view, of the flow's marks and of `writing`, and when `session.shows` turns true; when `session.purges` moves it calls `forgetPositronText()`. It draws each question with `Panel`: an option's tap is `questions.tapOption(id, key)`; Show new version, `takeNewVersion(id)`; a resolved question's Next, the chat's `goOn()`; Reply opens W2's Reply sheet over the chat, its version `() => questions.version(id)`; Chat is offered only where it is held: `heldChat` is `flow.heldChat(version, null, false)`, after which the chat stays as it is, and `noThenChatSheet` opens W2's text sheet over it; Pane pushes W2's pane state. No key answers a pinned question (Task 4's table).
- **Into a chat.** `menu-chat` calls `session.startChat(sessionId)`: a chat id, and its route is pushed (`/item/<tag>`, the tag by `session.tagOf`, the state `{ v: 1, item_id: <the chat's id>, from: "item" }`); a line, and it shows through `session.line` for 2 s. W2-27's Chat on an item pushes the chat's route with `from: "item"` too, and where it was a held Chat sets `session.heldChatPushed` to `{ itemId, chatId }`. Each of the three calls `session.chatOpenedOn(itemId)`. A chat's row in the stream opens as any item's does, with no `from`.
- **Out of a chat after an Undo.** The strip's Undo, `Z` and `message-undo` in a chat call the flow's `undo()` and then, where `heldChatReturns(session.heldChatPushed.get(), { target: <the strip's target>, chatId, itemScreenBeneath: <history.state has from "item">, outcome })` is true, `history.back()` and clear `heldChatPushed`.
- **Done for now from the stream** (row X6): the row's `doneForNow` action, in its buttons, its menu and its trailing swipe, and the key effect `done`, call `session.flow.write({ type: "done", chatId, title }, null)`. `StreamSelection.effect` gives `{ type: "done", id }` for `markReadOrDone` on a selected row whose item is a `chat:`.

- [ ] **Step 1: Write the failing test.** `selection.test.ts` gains `eOnASelectedChatIsDoneForNow`: a model holding `prose-chat` and `notice-stall`; with the chat selected, `sel.effect({ type: "markReadOrDone" }, p)` is `{ type: "done", id: "chat:0a1b2c3d-1794000000" }`; with the notice selected it is still `{ type: "read", id: <the notice's id> }`.

- [ ] **Step 2: Run** `npm test -- test/core/stream/selection.test.ts`. Expected: the new test FAILS.

- [ ] **Step 3: Implement** the effect, the props of `Panel` and `AnswerBar` with `ItemScreen.tsx` adapted to them, `PinnedQuestions.tsx`, and the wiring above.

- [ ] **Step 4: Run** `npm test` and `npm run build`. Expected: PASS, W2's unit tests of the item screen's model unchanged.

- [ ] **Step 5: Commit**: subject `web: the pinned answer bar in a chat, Chat with the session for any listed session, the return after a held Chat's Undo, Done for now from the stream`; paths `web/src/ui/chat web/src/ui/item web/src/ui/stream web/src/core/stream/selection.ts web/src/styles/chat.css web/test/core/stream/selection.test.ts`.

---

Tasks 18 to 22 are Playwright against the development gateway and its fixture fleet. They need the gateway stream's G1 to G10 merged into this branch, W2-29's harness, and `AGENT_INBOX_DIALOG_COMMIT` naming a router copy that carries R1, R2, R6, R8 and the handover (row X9). An implementer who finds one missing stops and says so. No product file changes in these tasks but as a mend: a test that fails for the product's sake names a gap, which is fixed in the file of Tasks 1 to 17 that owns it, with that task's unit test extended first, and named in the result. Every test runs under F22's `guard`, so a policy violation, a request to another origin, a page error, or the development assertion `C5.1: display digest differs` fails it.

**The fleet's limits, which shape these tests.** One fleet serves the four projects, one after another, and what a test types into a session stays there: each test is written to hold whatever the tests before it left, by asserting the request the page sent and the lines hera gave for it, never a chat's whole content. The runbook's handover rows need more: a `dev-prose` that nothing has written to since the fleet came up, and their own order. They run once, in `chromium-desktop`, in a spec that sorts last and starts the fleet again first (Task 20). The fleet cannot set a Claude session working, so phase 2A's row 8 is drawn from a wire sample by interception. `dev-positron` is the fleet's one Positron session.

### Task 18: What the chat's end-to-end tests need beyond W2's harness

**Files:**
- Create: `e2e/support/chat.ts`
- Modify: `e2e/support/fleet.ts`, `e2e/support/env.ts`, `e2e/global-setup.ts`, `e2e/global-teardown.ts` (row X8), `README.md`
- Test: `e2e/chat-harness.spec.ts`

**Interfaces:**
- Consumes: F22's, F23's and W2-29's harness (`inbox`, `readEnv`, `test`, `expect`, `profile`, `page`, `fresh`, `guard`, `fleet`, `scan`, `openForm`, `declare`, `paneText`, `alter`, `watch`, `row`, `openItem`, `setHold`, `goOffline`, `goOnline`, `dump`); the test ids of Tasks 14 to 17.
- Produces:
  - Row X8: `readEnv()` gains `loopPid`; the global setup writes it, and the teardown reads the environment file again before it stops the loop, so that a loop started by `restartFleet` is the one it stops.
  - `fleet.ts` gains: `bind(title: string, options?: { channel?: boolean }): void` (`dev-fleet bind <title>`, with `--channel` when asked; its stderr thrown for a status other than 0); `later(title: string, text: string, options?: { unposted?: boolean }): void` (`dev-fleet later <title> <text>`, `--unposted` first after the subcommand when asked; thrown likewise); `laterSoon(title: string, text: string): Promise<void>` (`dev-fleet later --unposted` and then `dev-fleet scan`, as child processes that are not waited for by the caller's next line, the promise resolving when both have ended); `pauseLoop(): void` and `resumeLoop(): void` (SIGSTOP and SIGCONT to `loopPid`); `restartFleet(): void` (SIGTERM to the loop and a wait for its end; `dev-fleet reset`; `dev-fleet run` spawned again as the setup spawns it; the new pid written into the environment file).
  - `chat.ts`:
    - `capabilities(page: Page): Promise<Record<string, boolean>>`: `health.router_copy.capabilities` of the first `GET /v1/sync` the page makes after a reload.
    - `chatRow(page: Page, title: string): Locator` (the `row` whose `data-kind` is `chat` and whose `row-title` is the title); `openChat(page: Page, title: string): Promise<void>` (that row's open control, then `chat` with `data-listed="true"`); `openSessionChat(page: Page, itemTitle: string): Promise<void>` (`openItem`, `item-menu`, `menu-chat`, then `chat` listed).
    - `say(page: Page, text: string): Promise<void>` (fills `composer`, clicks `send`); `own(page: Page): Locator` (the last `message` whose `data-from` is `john`); `agentIds(page: Page): Promise<string[]>` (the `data-message-id` of each `message` whose `data-from` is `agent`, in the DOM's order).
    - `recordTaps(context: BrowserContext): Promise<void>` (an init script: on the capture phase of `click` at the document, for a target inside `send`, a `chip` or a `send-again`, it pushes onto `window.__taps` the `data-message-id` of the last `message` whose `data-from` is `agent` in the DOM at that moment, or `null`); `taps(page: Page): Promise<(string | null)[]>`.
    - `longChat(page: Page, p: { before: number; after: number }): Promise<() => Promise<void>>`: by W2-29's `alter` on `**/v1/chats/*/messages*`, hera's own page with `before` agent messages of the test's put before its messages and `after` put after them, each of six lines of the test's words, their ids `m-1` to `m-<before>` and `m-900000001` on, their times before and after hera's; the request is still signed and still reaches hera.
    - `wheel(page: Page, deltaY: number): Promise<void>` (the mouse moved over the middle of `chat-list`, then `page.mouse.wheel(0, deltaY)`: the desktop projects); `touchScroll(page: Page, deltaY: number): Promise<void>` (the phone projects: in Chromium a DevTools session's `Input.dispatchTouchEvent`, a touch down on the list, ten moves and a lift, which the engine scrolls by; in WebKit, which has no such door, `touchstart`, `touchmove` and `touchend` events dispatched on the list with the list's `scrollTop` changed between them as the engine would change it).
    - `listTop(page: Page): Promise<number>` (`chat-list`'s `scrollTop`); `box(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }>`.

- [ ] **Step 1: Write the failing spec.** `e2e/chat-harness.spec.ts`:
  - `theApprovedCopyCarriesTheHandover`: `capabilities(page)` has `handover`, `r1`, `r2`, `r6` and `r8` true. Where `handover` is false the test fails with the one line `AGENT_INBOX_DIALOG_COMMIT names a router copy without the handover: see row X9 of the chat plan`.
  - `aProseQuestionIsAChatsRow`: `chatRow(page, "dev-prose")` shows; `openChat` lists it; its last agent `message` has a `message-ask`.
  - `theTapsRecorderSeesTheDomAtTheClick`: after `recordTaps(profile.context)` and a reload, in `dev-prose`'s chat: `say(...)`; `taps(page)` has one entry, equal to the last of `agentIds(page)` as read before the click.
  - `theLoopHoldsStillAndGoesOn`: `pauseLoop()`; `resumeLoop()`; `scan()` returns.
  - `aLongChatScrolls`: with `longChat(page, { before: 30, after: 0 })`, `dev-prose`'s chat has more than 30 `message`s and `chat-list`'s `scrollHeight` is above its `clientHeight`.

- [ ] **Step 2: Run** `npm run e2e -- e2e/chat-harness.spec.ts`. Expected: FAIL (no `e2e/support/chat.ts`).

- [ ] **Step 3: Implement** the support and the changes. `dev-fleet bind` and `later` are read for their arguments in `gateway/agent_inbox/devfleet/fleet.py` (`bind_discussion`, `later`) and `gateway/README.md`, "The development gateway", steps 5 and 8.

- [ ] **Step 4: Run** `npm run e2e`. Expected: PASS in the four projects, the earlier plans' specs included.

- [ ] **Step 5: `README.md`**, under "End-to-end tests": the fleet's limits above, the helpers by name, that `AGENT_INBOX_DIALOG_COMMIT` must name a copy with the handover, and that WebKit's touch scroll is dispatched events, the phone itself being John's row.

- [ ] **Step 6: Commit**: subject `web: the end-to-end harness for chat: bind and later, the loop held, the fleet started again, the DOM read at each sending click`; paths `web/e2e/support web/e2e/global-setup.ts web/e2e/global-teardown.ts web/e2e/chat-harness.spec.ts web/README.md`.

### Task 19: Phase 2A's chat rows, the confirmations and the drafts, in both engines

**Files:**
- Test: `e2e/chat.spec.ts`
- Modify: `README.md`

**Interfaces:**
- Consumes: Task 18's helpers and W2-29's; the test ids of Tasks 14 to 17 and of W2-26 to W2-28; Appendix A's lines.

- [ ] **Step 1: Write the spec.** Each test begins `recordTaps(profile.context)` where it sends, and `setHold(page, 0)` unless it undoes. `posted()` is `watch(context).bodies("POST", "/messages")` and `resent()` the same for `/resend`.
  - `row7AProseQuestionsChat` (phase 2A row 7): `openChat(page, "dev-prose")`: an agent `message` shows its question in `message-ask`, in bold (its computed `font-weight` is 600 or more); `say("Append speed matters more here.")`: `strip-line` reads `Message to dev-prose`; `own(page)`'s `delivery-line` comes to read one of hera's lines for a message on its way (`Sending`, `Saved`, `Sent; no reply matched yet`, or `Sent` and a time) and within 60 s an agent `message` joins after it; the POST's `shown_message_id` equals the last of `taps(page)`.
  - `row8AQueuedMessageReadsHerasLine` (row 8, by interception): `alter` gives the chat's page of messages John's last message with `delivery` `{ state: "sent", line: "Queued; the session is working", resend: false, ... }`: its `delivery-line` reads that line and it has no `send-again`.
  - `row9AMessageIntoASessionAtItsMenuIsNotSent` (row 9): `openForm("dev-menu")`; `openSessionChat(page, "dev-menu")`; the chat shows `pinned` with `data-item` the menu's item and its options; `say("Which policy did the last run use?")`: `own(page)`'s `delivery-line` reads `Not sent: a menu or a draft is open in the session`, with `send-again`; `paneText("dev-menu")` holds none of the message's words.
  - `row10AnsweredInThePinnedBarThenSentAgain` (row 10): in that chat, the pinned question's `option` 1 clicked: `strip-line` reads `Answered 1 \u00B7 dev-menu`, the answer's request has `path` `screen` and is answered 202, and the `pinned` panel comes to `data-bar="resolved"` or leaves; then `send-again` clicked: `strip-line` reads `Message to dev-menu` with `strip-undo`; a new message of John's joins and comes to read `Sent; no reply matched yet`; an agent `message` joins after it; the first message has no `send-again`; the one `/resend` body has a `resend_id`, `hold_ms` 0 and a `shown_message_id` equal to the last of `taps(page)`.
  - `row11ChatWithTheSessionOpensAChatWithNextAndLeavingWritesNothing` (row 11): `fleet(["set", "dev-limited", "hold=the composer holds a draft"])`, `scan()`; the notice's item, `item-menu`, `menu-chat`: `chat` shows with `data-bottom="next"`; Back; `watch` holds no `POST` to `/done`. Then, in that chat again: `say("Are you there?")` and `done-for-now` once the bottom offers it, so that the next project finds the chat out of the stream; in a `finally`, `fleet(["set", "dev-limited", "hold=none"])`.
  - `anEmptyChatsFirstMessageNamesNullExplicitly`: in `dev-limited`'s chat of the row above, which lists no agent message, whoever sent in it before: the raw body of the `POST` that `say("Are you there?")` makes holds the text `"shown_message_id":null`, and `taps(page)` ends with `null`.
  - `aChipSendsItsWord`: `later("dev-menu", "Shall I run the evaluation again?", { unposted: true })` and `scan()`, with `dev-menu`'s menu answered: in its chat `chips` shows `Yes` and `No`; `chip` `Yes` clicked: the POST's `text` is `Yes`, its `shown_message_id` the last of `taps(page)`; the chips are gone once the composer holds text or the turn is the agent's.
  - `aConfirmedCommandKeepsItsIdAndItsFirstTapsValue`: `setHold(page, 5)`; in `dev-menu`'s chat `say("/status")`: `confirm` shows with `data-prompt="command"` and `confirm-question` reading `Send as a command?`, and the request was answered 422; `confirm-cancel`: the dialog closes, the composer still holds `/status`, no request follows. `send` again, then `laterSoon("dev-menu", "One more thing?")` and, once an agent `message` with those words is in the DOM, `confirm-send`: the second request of this attempt is answered 202 with the first's `message_id`, `as_command` true, and the first's `shown_message_id`, which is not the newest agent message's id in the DOM by then; `strip-undo` inside the hold: the hold is cancelled, and `paneText("dev-menu")` holds no `/status`.
  - `aStewardsControlAsksWithItsEffect`: `stq:dev-steward:dev-1`'s item, `menu-chat`; `say("pause")`: `confirm` with `data-prompt="control"`, `confirm-question` matching `/^Confirm: pause dev-steward/`; `confirm-cancel`: no request follows, and the composer holds `pause`. It is never confirmed here: the steward stays as W2's `zz-steward.spec.ts` needs it.
  - `aPersonalChatsDraftSurvivesAReload`: in `dev-menu`'s chat `half a thought, kept` typed into `composer`; a reload: `composer` holds it, and `dump(page)` holds it under `drafts` and nowhere else; the composer emptied, `dump(page)` holds no record of the chat in `drafts`.
  - `theKeysOfAChat` (desktop projects): with text in the composer, Cmd-Return (Ctrl-Return in Chromium) sends one message; `C` puts the focus in `composer`, and Escape takes it out; `J`, typed into the composer, is a letter of the draft; with the composer empty and unfocused in a chat that is in the stream, `E` gives the strip `Done for now \u00B7 <title>` with Undo and leaves the chat, and `Z` brings its row back; with text in the composer, Cmd-Shift-Return sends and the screen goes on to an item or the stream once hera holds the message; a digit and `Y` answer no pinned question.
  - `anUndoOfAHeldChatReturnsToItsItem`: `openForm("dev-menu")`, `setHold(page, 5)`; on the menu's item `escape-chat` (Chat about this): the chat shows over it; `strip-undo`: the item's screen is back, with its question open and the pane untouched.

- [ ] **Step 2: Run** `npm run e2e -- e2e/chat.spec.ts`. Expected: PASS in the four projects, each test in the projects it names. A row that differs from `app/README.md`'s expected result is a finding: stop and report it beside the row.

- [ ] **Step 3: `README.md`**: a table "The W3 runbook rows", one line for each test above with the runbook row it stands for (phase 2A's 7 to 11), row 8 marked as drawn from a sample.

- [ ] **Step 4: Commit**: subject `web: phase 2A's chat rows, the two confirmations and a personal draft across a reload, in WebKit and Chromium`; paths `web/e2e/chat.spec.ts web/README.md`.

### Task 20: The handover, judged by the gateway (7.7's Playwright rows)

**Files:**
- Test: `e2e/handover.spec.ts`, `e2e/zzz-handover-rows.spec.ts`
- Modify: `README.md`

**Interfaces:**
- Consumes: Task 18's helpers and W2-29's; the test ids of Tasks 14 to 17.
- Produces: the handover's rows of both runbooks (`gateway/README.md`, "The handover's run", rows 1 to 4, 6 and 7; `app/README.md`, "The handover's run", rows 1 to 6), each a test named for its row; and, in every project, the proof that what a request names is what the DOM listed at its click.

- [ ] **Step 1: Write the two specs.**

`handover.spec.ts`, in the four projects, each test with `recordTaps(profile.context)` and `setHold(page, 0)`, in `dev-prose`'s chat, whatever it holds by then:
  - `whatWasSentIsWhatTheDomListedAtTheClick` (Review Focus 1): three times over, with a text of its own each time: `const racing = laterSoon("dev-prose", <a question of the test's, unique to the project and the round>)`; the composer filled; `send` clicked without waiting for `racing`; then `racing` awaited and the request awaited. Then, for each round, the request's `shown_message_id` equals the `taps(page)` entry of its click: the newest agent message in the DOM at the click, whether or not the racing message had been drawn by then, and never one that was only in the page's memory.
  - `aMessageQueuedOfflineCarriesTheValueOfItsTap` (7.7's fourth row; `app/README.md` row 2's first half): `A` is the last of `agentIds(page)`. `goOffline(page)`; `say("And the cache size?")`: `chat-line` reads `Queued: sends when hera answers` and no bubble of it shows. With the page still cut off: `later("dev-prose", <a question of the test's>, { unposted: true })` and `scan()`, so that hera's chat takes a newer message. `goOnline(page)`: exactly one `POST` to `/messages` for that text, its `shown_message_id` `A`; and the DOM's newest agent message is by then another than `A`.
  - `aQueuedMessageKeepsItsValueAcrossAReload`: the same up to the queued line; a reload while cut off: the chat reads `data-listed="false"` and `chat-line` `Offline: opens when hera answers`; `dump(page)` holds one `outbox` record of kind `message` whose `shown_message_id` is `A`; `goOnline(page)`: one `POST`, with `A`.
  - `aChatNotListedTakesNoSend` (7.7 point 6): cut off and reloaded as above, a text typed and `send` clicked: no request, no `outbox` record of it, `composer` still holds it, and `taps(page)` has no entry the model used; `goOnline(page)`: the chat lists, and `send` then sends it.
  - `twoTabsSendAQueuedMessageOnce` (7.8): two pages of `profile.context` on the chat, both cut off; a message queued in the first; both brought back together: `watch(context)` holds one `POST` with that `message_id`.

`zzz-handover-rows.spec.ts`, which sorts last of all and runs in `chromium-desktop` alone, its tests in order (`test.describe.configure({ mode: "serial" })`), since they need a `dev-prose` that nothing has written to and each builds on the one before. `beforeAll`: `restartFleet()`, `scan()`, `bind("dev-prose", { channel: true })`. `pane()` is `paneText("dev-prose")`; `sentLine` is `/^Sent \d\d:\d\d:\d\d$/`.
  - `row1AReplyUnderTheOpeningIsTypedUnderIt`: `openChat(page, "dev-prose")`; `O` is the last of `agentIds(page)`, the opening. At once `say("Append speed most.")`: its `delivery-line` comes to match `sentLine` within 30 s and never reads `Held: nothing sent`; the request's `shown_message_id` is `O`; `pane()` holds `John replied in the agent inbox for this session.`, `Question/context:` and `John: Append speed most.`; an agent `message` joins.
  - `row2AStaleReplyIsHeldAndSendAgainGoesUnderTheNewerMessage` (rows 2 and 3): `R` is the last of `agentIds(page)`. `goOffline(page)`; `say("And the cache size?")`; `later("dev-prose", "The segment merge is done too.")`; `goOnline(page)`. The request's `shown_message_id` is `R`. Within 30 s John's message reads `Held: nothing sent` with `send-again`, and `pane()` holds no `And the cache size?`. The chat holds exactly one `message` whose text is `The segment merge is done too.`, its newest agent message, `A`. `send-again` clicked with `A` on screen: the `/resend` body's `shown_message_id` is `A`'s id; the new message of John's comes to match `sentLine`; `pane()` holds `Question/context: The segment merge is done too.` and, after it, `John: And the cache size?`.
  - `row3ALaterMessageBringsTheChatBackToTheStream`: `done-for-now`; `later("dev-prose", "The index is rebuilt.")`: within 15 s `chatRow(page, "dev-prose")` shows again, and its chat holds that message once, its newest.
  - `row4AMessageShownAfterAHoldIsAnswered`: `goOffline(page)`; `say("Keep two segments?")`; `later("dev-prose", "The manifest is written.")`; `later("dev-prose", "Two or three segments per day would both fit.", { unposted: true })`; `goOnline(page)`. John's message reads `Held: nothing sent`; `The manifest is written.` joins, and after it `Two or three segments per day would both fit.`, the chat's newest, `C`. `say("Keep three, not two.")`: its request's `shown_message_id` is `C`'s id; it comes to match `sentLine`; `pane()` holds `Question/context: Two or three segments per day would both fit.`
  - `row6AReplyUnderAMessageTheDirectorDoesNotHoldGoesByTheDirectRoute`: the count of `John replied in the agent inbox` in `pane()` is noted. `later("dev-prose", "Shall I compact the old segments?", { unposted: true })` and `scan()`: that question is the chat's newest agent message, `P`. `say("Yes, compact them.")`: the request's `shown_message_id` is `P`'s id; its `delivery-line` reads `Sent; no reply matched yet`; `pane()` holds `> Yes, compact them.`, and the count noted is unchanged; an agent `message` joins; the chat's row never reads `Answered in the pane`.
  - `row7ADirectReplyWaitsForTheDiscussionsOwnWriter`: `restartFleet()`, `scan()`, `bind("dev-prose", { channel: true })` again, the page reloaded and the chat opened. `pauseLoop()`; `say("Speed first.")` under the opening, which comes to read `Saved` and stays so; `later("dev-prose", "Shall I leave the old segments?", { unposted: true })` and `scan()`; `say("Not yet, leave them.")` under that question: for 15 s it reads `Held: nothing sent` with `send-again`, and `pane()` holds no `Not yet, leave them.`. `resumeLoop()`, in a `finally`. Once the first message no longer reads `Saved`, `send-again`: the new message reads `Sent; no reply matched yet`, and `pane()` holds `> Not yet, leave them.`

- [ ] **Step 2: Run** `npm run e2e -- e2e/handover.spec.ts e2e/zzz-handover-rows.spec.ts`. Expected: PASS, the first in the four projects and the second in `chromium-desktop`. A row that differs from the runbooks' expected result is a finding: stop and report it beside the row. If `dev-fleet reset` beside a running gateway leaves `bind` refused, or the chat without the new opening, that is a limit of the fleet, not a test to mend: stop and report it, with "What could not be planned without a decision", item 3.

- [ ] **Step 3: `README.md`**: the table "The W3 runbook rows" gains the handover's rows, each with its test, the projects it runs in, and what is left out and why: the gateway's row 5 (its log's `handover.held` lines), which is the gateway's own `tests/test_e2e_handover.py`.

- [ ] **Step 4: Commit**: subject `web: the handover end to end: what a request names is what the DOM listed at its click, and the runbooks' rows on the fixture fleet`; paths `web/e2e/handover.spec.ts web/e2e/zzz-handover-rows.spec.ts web/README.md`.

### Task 21: The scroll in both engines, the three widths, and a chat in a second tab

**Files:**
- Test: `e2e/chat-scroll.spec.ts`

**Interfaces:**
- Consumes: Task 18's helpers (`longChat`, `wheel`, `touchScroll`, `listTop`, `box`, `openSessionChat`, `say`, `laterSoon`, `agentIds`) and W2-29's (`openForm`, `setHold`, `alter`, `watch`, `scan`); the test ids of Tasks 14 to 17.

**The stage** for the tests that scroll, made by a helper of the spec, `heldInALongChat(page)`: `openForm("dev-menu")`; `setHold(page, 0)`; `openSessionChat(page, "dev-menu")`; `say(<a text of the test's>)`, which hera holds unsent for the open menu, so that John's message reads `Not sent: a menu or a draft is open in the session` with `send-again`; then `longChat(page, { before: 30, after: 8 })` and a reload, so that the held message stands eight messages above the list's end in a chat that scrolls. `joins()` has a message join at the list's end while the test watches: `later("dev-menu", <a question of the test's>, { unposted: true })` and `scan()`, awaited until an agent `message` with those words is in the DOM.

- [ ] **Step 1: Write the spec.**
  - `afterAWheelScrollAClickOnSendAgainHitsSendAgain` (desktop projects; Review Focus 4): the stage; `chat-list` has `data-at-end="true"`. `wheel(page, -<enough>)` in steps until `send-again` lies in the middle third of the list; `data-at-end` is `false`. 1,200 ms later `top` is `listTop(page)` and `b` is `box(send-again)`. `joins()`. Then: `listTop(page)` is `top`, and `box(send-again)` equals `b` to the pixel: nothing put the list back. `page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)`, at the place noted before the message joined: `watch(context)` holds one `POST` to `/resend`; and after it the list has `data-at-end="true"`, John's own act having taken it there.
  - `afterATouchScrollATapOnSendAgainHitsSendAgain` (phone projects): the same with `touchScroll(page, <enough>)` and `page.touchscreen.tap(...)` at the place noted.
  - `aScrollByKeyIsJohnsToo` (desktop projects): the stage; the list focused; `PageUp` pressed twice; 1,200 ms later `joins()`: `listTop(page)` is unchanged.
  - `aMessageThatJoinsUnderJohnsFingerDoesNotMoveTheList` (phone projects): the stage, at the end; a touch held down on the list (the first half of `touchScroll`'s gesture, with no lift); `joins()`: `listTop(page)` is unchanged while the touch is down, and 1,200 ms after the lift.
  - `aChatSeenWholeOpensAtItsEndAndKeepsItsEndInSight`: the stage: `data-at-end="true"` and `chat-end` lies within the list's box. `joins()`: the new message's bottom is at or above the list's bottom edge, `data-at-end` still `true`. `page.setViewportSize` to the same width and 480 high, the on-screen keyboard's stand-in: `data-at-end` `true`, `composer` and `send` within the viewport, the last message's bottom at or above `chat-bottom`'s top. The first height again: `listTop(page)` equals the list's `scrollHeight` less its `clientHeight`, no gap under the last message.
  - `aChatOpensAtItsFirstUnreadMessage`: the stage, then the record `seen:<the chat's id>` of the store `marks` written through the page's own `indexedDB` with the `seq` of the tenth of the thirty messages put before, and a reload: the `message` with the eleventh's id has its top within 2 pixels of the list's top, and `data-at-end` is `false`; `joins()`: `listTop(page)` is unchanged.
  - `focusingTheComposerAndSendingBringTheEndIntoSight`: the stage, scrolled away from the end (`wheel` or `touchScroll`, by the project); a click on `composer`: `data-at-end="true"`.
  - `thePlaceIsKeptWhenEarlierMessagesComeAbove`: by `alter`, hera's first page is given `more` true, and a request with `before=` is answered with twenty earlier messages of the test's and `more` false. In the chat, scrolled by the project's gesture until `listTop(page)` is under 200: a request with `before=` goes; `m` is the first message that was drawn before it, and `box(m)` after the twenty are drawn equals its box before, within 1 pixel; the twenty are above it.
  - `aShowMoreAboveAndADeliveryLineBelowLeaveTheReadingInPlace`: a folded message (one of the test's of twenty lines, by `longChat`'s `alter`) opened by `show-more` while the list stands away from its end: the `show-more`d message's top stays where it was.
  - `theChatIsLaidOutAtTheThreeWidths`: in a phone project `app` has `data-layout="one"`, `chat` fills the viewport and `stream` is not in view; in a desktop project at 800 by 900 it is `two`, with `list` and `detail` both in view and `chat` inside `detail`; at 1,440 by 900 `three`, with `sidebar`. In each: `chat-bottom`'s bottom edge is within the viewport, `chat-list`'s bottom edge is at `chat-bottom`'s top, and the document is no wider than the window.
  - `aChatOpensInASecondTabByItsTag` (7.8; D14): `chat-new-window`'s `href` ends `/item/<16 hex>` and has `target="_blank"`. A second page of `profile.context` opened at that address shows `chat` with the same `data-item`, listed. A message sent in the first shows in the second within 15 s. Then `done-for-now` in the first, the second closed, and a third page opened at the address: the chat, which the unread stream no longer holds, shows again, read by its tag, with `data-bottom="next"`.

- [ ] **Step 2: Run** `npm run e2e -- e2e/chat-scroll.spec.ts`. Expected: PASS in the four projects, each test in the projects it names. If `page.mouse.wheel` scrolls nothing in an engine's desktop project, or the DevTools touch does not scroll in `chromium-phone`, stop and report it with the engine's name: no other means is taken without the coordinator's word.

- [ ] **Step 3: Commit**: subject `web: the chat's scroll in WebKit and Chromium: a click after a wheel or a touch scroll hits Send again, the end kept, the place kept, three widths, a second tab`; paths `web/e2e/chat-scroll.spec.ts`.

### Task 22: A Positron chat end to end (P9), and the phase's record

**Files:**
- Test: `e2e/chat-positron.spec.ts`
- Modify: `README.md`, `test/PORT-LEDGER.md`

**Interfaces:**
- Consumes: Task 18's helpers and W2-29's (`declare`, `paneText`, `setVisibility`, `goOffline`, `goOnline`, `dump`); the test ids of Tasks 14 to 17.

- [ ] **Step 1: Write the spec.** Each test opens `dev-positron`'s chat so: `declare("dev-positron", ["--ask", "Retry the fixture shard on lane seven?", "--option", "A|Retry it", "--option", "B|Skip it"])`; its item opened once its row has its text; `item-menu`, `menu-chat`.
  - `noTextOfAPositronChatOutlivesItsScreen` (P9, extended to a chat): the page's title is `Positron item` and `chat-title` reads `Positron item`, while `message-name` over an agent message, once one is there, reads `dev-positron`; `chat` has `data-positron`. `say("Lane seven status, please.")`: John's message shows with its delivery line, and within 60 s an agent `message` joins. `half a thought about lane seven` is typed into `composer` and left there. `history.state` holds `v`, an `item_id` that is the chat's and `from` alone. Then a reload, and `dump(page)`: it holds none of `lane seven`, `Lane seven status`, `half a thought`, `Retry it`, `Skip it`, `dev-positron`, nor any line of `paneText("dev-positron")` of ten characters or more; the URL is `/item/<16 hex>`; every string of `history.state` is `item` or matches a pattern of C0.5; the stores `drafts` and `outbox` hold no record of the chat; `marks` holds its `seen:` record, a number and a time. After the reload `composer` is empty, and the chat reads `Positron item` until its text is fetched again.
  - `hidingThePageDropsAPositronChatsText`: with the chat's messages on screen, `setVisibility(page, "hidden")`: `cover` is visible and the DOM holds no `message`; made visible again: the chat is listed anew, and the list stands where it opened.
  - `offlineAPositronMessageStaysInItsComposer`: `goOffline(page)`; `say("Is lane seven clear?")`: `chat-line` reads `Not sent \u00B7 Send`, `composer` still holds the text, `dump(page)` holds no `outbox` record and none of the text; `goOnline(page)`: nothing is sent by itself; `send` clicked sends it once.
  - `aPinnedPositronQuestionIsAnsweredOnlyOnceItsTextIsRead`: the declared poll is pinned in the chat (`pinned` with its `data-item`); before its text is fetched its `data-bar` is `loading`; fetched, option A's tap is answered 202 with a `display_digest` of 64 hex, and `guard.violations` is empty.

- [ ] **Step 2: Run** `npm run e2e`. Expected: PASS, every spec of the three plans, in the four projects (the two that name one project in that one).

- [ ] **Step 3: Close the ledger for this phase, and write the record.** `test/PORT-LEDGER.md`: every Swift chat test file has its row (`ChatModelTests.swift`, `ChatModelContractTests.swift`, `ChatScrollTests.swift`, `HandoverChatContractTests.swift`, `SendAgainContractTests.swift`, `ProseChatContractTests.swift`: `done`; `SessionChatContractTests.swift` and `HandoverWireContractTests.swift`: `part`, each with the one test named and the plan that owes it), and no row this plan touched reads `part` but for a test named there with W4, W5 or the parity pass. `README.md` gains "W3: what is built" (the chat screen, the handover and where its value is read, the scroll's two assignments, a Positron chat in memory only), "What W3 leaves" (Appendix B, by plan), and **John's row on staging** (section 13's W3 row), to be run once `inbox-dev.vulcan.lan` fronts the build session's development gateway whose copy carries the handover: (1) open `dev-prose`'s chat on the phone: it opens at its first unread message, or at its end; (2) tap the composer: the keyboard comes up, the composer stays above it, and the list keeps its end in sight; (3) send a message typed on the keyboard: `Message to dev-prose` with Undo, then hera's lines under it; (4) send one by the keyboard's microphone; (5) scroll back by touch, have the build session run `dev-fleet later dev-prose <text>`, and see the list stay where it is read; (6) on a held message, scroll by touch and tap Send again: the tap sends it again. Each with a column for its result and date.

- [ ] **Step 4: Commit**: subject `web: a Positron chat's text gone after a reload and a hide, its draft never stored, and W3's record`; paths `web/e2e/chat-positron.spec.ts web/README.md web/test/PORT-LEDGER.md`.

---

## Appendix A: the lines this plan's code composes

Every member this plan adds to `src/core/lines.ts`, beside the earlier plans'. "Lines.swift" means the member of that name in `app/AgentInboxCore/Sources/AgentInboxCore/Lines.swift`, carried letter for letter. `{}` marks a parameter; a parameter Swift types as optional is `T | null`.

| Member | Text | Source |
|---|---|---|
| `sessionRestarted(time)` | `Session restarted {time}: new conversation` | S7.7, C2.2; Lines.swift |
| `freshContext(time)` | `Fresh context {time}` | S7.7, C2.2; Lines.swift |
| `youInThePane(text)` | `You, in the pane: {text}`; `You, in the pane` for `null` | S7.5, C2.2; Lines.swift |
| `anotherSessionSentAMessage` | `Another session sent a message` | S7.5, C2.2; Lines.swift |
| `afterOtherInput` | `after other input` | C11.4 |
| `confirmControl(effect)` | `Confirm: {effect}.` | C11.1 (`confirm_control`), C11.6 |
| `messageTo(title)` | `Message to {title} \u00B7 Undo` | Lines.swift (`messageTo`); phase 2A's row 10 |
| `doneForNow(title)` | `Done for now \u00B7 {title} \u00B7 Undo` | Lines.swift (`doneForNow`) |
| `message`, `showMore`, `sendAgain` | `Message`, `Show more`, `Send again` | Lines.swift |
| `textTooLong` | `Too long: at most 4000 characters.` | C11.1 (`text_too_long`, with CC-24's 4000) |
| `offlineOpens` | `Offline: opens when hera answers` | the design, 7.3 (E15) |
| `openInNewWindow` | `Open in New Window` | Lines.swift |

Used from the earlier plans' members, unchanged: `sendAsCommand`, `nothingToSend`, `deviceRevoked`, `answerInThePane`, `queued`, `notSentSend`, `uncertain`, `send`, `undo`, `next`, `cancel`, `pane`, `chatAction` (the title `Chat` of a chat not yet loaded), `doneForNowAction`, `markReadAction`, `notAQuestionAction`, `positronItem`, `offline`, `hm`.

Lines shown as hera composed them, through no member: every message's `delivery.line` (C11.4: `Saved`, `Sending`, `Sent {time_s}`, `Sent; no reply matched yet`, `Queued; the session is working`, `Held: nothing sent`, `Not sent: a menu or a draft is open in the session` and the rest), every refusal's `error.reason` (`Nothing to send again.`, `Chat with this session in the pane for now.`), a dropped hold's `reason.text`, `marks.needs_pane`, and the agent's `chat.live_line`.

`offlineOpens` is the design's own and is not yet in C11.7; it joins the amendment the foundation's Appendix A already asks of the coordinator.

## Appendix B: what this plan leaves to the plans after it

- **W4 (the dashboard):** the pane behind `chat-pane` and behind a pinned question's Pane; starting a chat from the Fleet's rows and the conductors' list, by Task 13's `startChat` (`SessionChatContractTests.theConductorsOpenTheirsTheSameWay`); the pinned questions on a session's and a steward's detail, by Task 11's `OpenQuestions`; a session's detail in P9's end-to-end test.
- **W5:** history's rows of a chat (`Done for now 16:05`, `Answered 3, then chat`); Health's `Capabilities` line with `Handover` (`HandoverWireContractTests.theCopysSixthMarkerReadsFalseWhenAbsentAndIsNamedLast`); the key map's sheet, which names Cmd-Shift-Return `Send and next`; 9.3's test of a tab with something to lose, which a chat's composer that holds text is.
- **W6:** a chat's notification and its reply from a card, which names no message (C7.3).
- **The plan that builds `security/`:** the journal that records a message's and a Send again's id, which this plan's endpoints name.
- **W7:** every ledger row this plan left `part`; the handover's rows in WebKit, should the coordinator rule that one engine is not enough (item 3 below).

## Where the design and the Swift reference differ

The design is built; each of these is noted in the ledger where a test changed for it.

- **What a message names is read from what was drawn** (7.7 point 2). Swift's `ChatModel` read its own `entries` at the tap. Here the list component records what it committed to the DOM (`DrawnList`), and the model's sends take a `ShownAtTap` that only that record makes. The Swift tests that read `entries` commit them to a record and take the tap from it.
- **No chat message is stored** (7.3). Swift listed a personal chat from its store, which the syncs filled, and refilled it page by page after a resync. Here every chat is read from hera into memory when its screen shows, its messages of the stream merged while it is open, and read again after a resync. The refill's tests have no counterpart, each named in the ledger.
- **A chat not listed takes no send** (7.3, E15; 7.7 point 6). Swift's personal chat, listed from the store, took a message offline whenever it was open. Here a chat that hera has not answered for since the page loaded has `Offline: opens when hera answers` under its composer and sends nothing; one listed before the connection went takes a message into the outbox, as natively.
- **Where a personal chat's waiting messages go when it turns Positron.** Swift's store swept the outbox in its own write of the snapshot; here the cache's write does (Task 1), since the web has one database for both.
- **Earlier messages are asked for by the oldest placed message's `seq`** (C3.2: "`before` is the seq of one of the chat's messages as the device read it, and the page holds the newest of those placed before that message"). Swift's refill passed the lowest `seq`, which differs where a message changed and so took a new seq. The contract's reading is built.
- **Who scrolls.** Swift asked the scroll view's phase, and a scroll by wheel on the Mac was no phase of John's, so a move kept as "under way" was made after it. Here every scroll event the screen cannot prove its own is John's (`ChatList`), a move is one assignment made at once, and nothing is animated or kept.
- **The purge** runs when the page is hidden, on `pagehide` and `freeze`, and after 10 idle minutes on every device (section 8); a Positron chat's messages then go and are fetched again when the page shows.
- **A chat in a window of its own** is a second tab at the chat's own address (7.8; D14), offered as the anchor `Open in New Window`; each tab has its own model of the chat, where the native app shared one between two windows.
- **Keys.** Ctrl-Return sends as Cmd-Return does, and Ctrl-Shift-Return as Cmd-Shift-Return; `Z` undoes; there is no menu bar.
- **Dictation** is the keyboard's own microphone (section 8); the native composer had a control for it.
- **The composer's field** is a `textarea` whose Return starts a new line, as natively.
- **`Chat with the session`** was already the native menu's for any item with a session; W2 planned it narrower, and row X4 restores it.

## Readings this plan made where the design is silent

Each is the coordinator's to reverse; none is hidden in a task.

1. **`ShownAtTap` as a type**, made by `DrawnList.takeAtTap` alone, with scans for the three ways around it (`shown-name`, `tap-take`, `tap-cast`). The design says where the value is read and when; the type is how this plan makes a wrong reading fail to compile.
2. **The record is written in a layout effect that runs after every render of the list**, so it is what the DOM holds, a message drawn but below the fold included: 7.7 says "showed" and defines it as "the list as last committed to the DOM".
3. **A listed chat that lists no agent message names `null`**; a chat not listed gives no tap at all, and so no send.
4. **A personal chat's stream messages are merged into the open chat** by `message_id` and `rev`, in memory; a withheld one, and any message of a Positron chat, causes a read instead.
5. **Earlier messages are read a page of 200 at a time when John's own scroll brings the list within 200 pixels of its top.** The design names no control and no line for it, and parity asks that an old message can be reached.
6. **`USER_SCROLL_QUIET_MS` is 200**: how long after John's last scroll event a move is still refused.
7. **The place kept** is the plan's own, with `overflow-anchor: none`, so that both engines do the same; the browser's own scroll anchoring is not relied on.
8. **`--vvh`**, the visual viewport's height as a custom property, sizes the chat in the one-column layout, so that the composer stays above an on-screen keyboard where the browser reports it. Headless engines cannot show it; it is John's row.
9. **Going on from a chat**: back, where the chat was pushed over an item's screen (`from: "item"`); else the chat's history entry is replaced by the next item of a pass, or by the stream.
10. **The held Chat that pushed a chat is kept in memory**, so that after a reload its Undo no longer returns to the item; the state may hold one item id, and that is the chat's.
11. **A seen mark is kept for a Positron chat too**: it is an id and a seq (7.3's `marks` row names no exception).
12. **`row7` and `row10` assert hera's lines as the runbooks give them**; a line of C11.4 that the gateway words otherwise by then is the gateway's to say, and the test's to follow.

## What could not be planned without a decision

Each has the reading this plan built on; a different ruling changes the task named.

1. **A Positron chat's draft through a hide.** The brief's fifth review line can be read as asking that the draft not survive a hide. Swift keeps it in the model through `forgetPositronText` ("The draft stays"), 9.3 speaks of a Positron draft that a reload would drop, and a hide that dropped it would lose John's half-written message each time he looked at another tab. Built: the draft is John's words, never stored, kept in memory through a hide, gone at a reload and when the chat's screen closes; the chat's messages go at every hide. If the ruling is that the draft goes too, Task 9's rule 8 and its test change, and 9.3's "names a Positron draft it would drop" loses most of its cases.
2. **The approved router copy must carry the handover** (row X9). The foundation's and W2's tests need only R1, R6 and R8. Which commit of the conductor repository `AGENT_INBOX_DIALOG_COMMIT` names is the coordinator's; Task 18 stops when its Health lacks `Handover`.
3. **The runbooks' handover rows run in one project** (`chromium-desktop`), after `dev-fleet reset`, since they need a `dev-prose` nothing has written to and their own order, and one fleet serves the four projects. What both engines prove is the part a browser can get wrong: that the request names what the DOM listed at the click, and that a queued message keeps its tap's value (`handover.spec.ts`, four projects). Recommended: accept. Otherwise the harness needs a fleet and a gateway store of its own for each project, which F22's setup does not have. A related risk: `dev-fleet reset` beside a gateway that keeps its store is how the README starts a fleet again, but the gateway then still holds the old chat; the rows assert by ids and requests so as not to mind, and Task 20 stops if `bind` is refused.
4. **The frame of the tap cannot be staged in a browser**: no test can make a message reach the model and stop the render before a click. It is proved where it can be: in Vitest on the record and the model (Tasks 6 and 10), by the type and the scans (Tasks 1, 6, 10), and in Playwright as an invariant under a race (`whatWasSentIsWhatTheDomListedAtTheClick`). Recommended: accept.
5. **Touch scrolling in WebKit is dispatched events with the offset moved by the test**, since Playwright's WebKit has no native touch gesture; Chromium's is native through DevTools. The phone itself is John's row (6). Recommended: accept.
6. **The on-screen keyboard** is stood in for by a shorter viewport in Playwright; iOS Safari's own behaviour (whether `visualViewport` reports the keyboard as assumed, and whether the page pans) is John's W3 row. If it fails there, the fix is in `viewport.ts` and `chat.css` alone.
7. **Phase 2A's row 8** (`Queued; the session is working`) has no fixture: the fleet's stand-in for agent-deck does not queue. It is drawn from a sample by interception. Recommended: accept, and ask the gateway stream for a working fixture session before W7's pass.
8. **Row 7 holds the fleet's loop still by SIGSTOP** (row X8). The native run stopped it with Ctrl-C. If a stopped loop holds a lock that the gateway's read waits on, the row is dropped to the README as not run, with its reason.
9. **`dev-limited`'s notice as the way to an empty chat** (row 11): the test assumes that the withheld-key notice names its session, so that `menu-chat` shows on it. If it does not, the row waits for W4's Fleet, which opens any session's chat.
10. **A chat's messages in a second tab** reach it by its own stream; nothing is added to the channel. A draft edited in two tabs is the last writer's (7.8's stated limit), and each tab's model sends its own messages: the outbox's lock is what keeps one message from two sends.

## Coverage: the design's sections, and the task that builds each part this plan owns

| The design | Task |
|---|---|
| 7.2 `chat/`: entries, folding, first unread, composer and draft, confirmations, the scroll rule, `shown_message_id` | 5, 6, 9, 10, 12 |
| 7.2 `lines.ts`, for the chat | 3, Appendix A |
| 7.3: chat messages are not cached; a chat not listed takes no send; `marks`' last message seen; `drafts`; `outbox`'s message with its `shown_message_id` | 7, 9, 10, 13, 20 |
| 7.5: a personal chat's message in the outbox, 600 s, an older message back to its composer; a held Chat never waits | 7, 8, 10, 20 |
| 7.6, for a pinned question: the shown version and its digest | 11, 17, 19, 22 |
| 7.7 point 1 (what is named) | 5, 6 |
| 7.7 point 2 (read from the list as committed to the DOM) | 1, 6, 14, 20 |
| 7.7 point 3 (at the tap, synchronously) | 1, 14, 15 |
| 7.7 point 4 (kept; every transmission; a confirmation; a text sent again) | 7, 8, 10, 19, 20 |
| 7.7 point 5 (always the key) | 2, 7, 8, 19 |
| 7.7 point 6 (a chat not listed) | 6, 10, 20 |
| 7.7's tests: the 113 Swift chat tests; the handover's rows | 5 to 13; 20 |
| 7.8: a second tab as a daily mode; nothing new coordinated | 20, 21 |
| section 8: the Chat row (messages, folding, the live line, dividers, delivery lines, Send again, the pinned answer bar, chips, composer, Done for now, the two confirmations) | 14, 15, 17, 19 |
| section 8: the Chat row's calls (`GET /chats/{id}/messages`; `POST /chats`, `/messages`, `/resend`, `/done`) | 2, 9, 10, 13 |
| section 8: the Chat row's keys (Cmd-Return, Cmd-Shift-Return, E, Esc) | 4, 15, 19 |
| section 8: phone pushed, wide in the detail column | 16, 21 |
| section 8: routes, D14's tag for a chat between turns | 14, 21 |
| section 8: what the browser cannot do: dictation, windows of their own, the cover and the purge | 13, 14, 15, 22 |
| P9, extended to a Positron chat | 13, 22 |
| section 11: Playwright for W3 | 18 to 22 |
| section 13: W3's row; John's row on staging | 19 to 22; 22 (the README) |
| 7.2's port ledger | a row in every task that translates; closed for the phase in 22 |

## Self-review

Run against the design, the system design, the contracts, the two earlier plans and the brief after the plan was written; what it found was fixed in place.

1. **Spec coverage.** Each of 7.7's six points has a task and a named test in the table above, and each row of the brief's scope A to D has a task. Four things are bounded and say so: the handover's runbook rows run in one engine (decision 3); the frame of the tap is proved in Vitest and as an invariant in Playwright (decision 4); phase 2A's row 8 is drawn from a sample (decision 7); a Positron chat's draft stays in memory through a hide (decision 1).
2. **Step scan.** Each test step names its tests with their values or names the Swift tests to translate; each code step gives signatures and the rules a signature does not settle (the sweep, the entries' rules, the record, the flush of a message, how a chat is read, the send in order, `ChatList`'s seven rules, the adapter's rules). Where a helper must find words this plan did not read (`dev-fleet bind`'s and `later`'s arguments), the step names the file that has them. The one expectation that rests on W2's pager for an order the plan could not check (`nextAfterChat`'s last line) says what stands if it differs.
3. **Type consistency.** `ShownAtTap` has one member, `shown_message_id`, throughout (Tasks 6, 7, 8, 10, 14, 15). A body's key is `shown_message_id` and the outbox entry's is the same, as W2-14 named it. `ChatEntry` is tagged by `type` in Tasks 5, 6, 9, 10 and 14. `ChatModel`'s reading half (Task 9) and its sends (Task 10) are one class, and Task 10 restates what it consumes. `ChatList`'s method names are the same in Tasks 12 and 16 (`open`, `act`, `input`, `scrolled`, `laidOut`, `applied`). `WriteOp`'s `done` carries `chatId` and `title` in Tasks 8, 10 and 17. `HistoryState.from` is `"item"` in Tasks 1, 15 and 17.
4. **Review Focus.** Each of the five has its tests by name in the task that owns the code, and each test is in that task's Step 1.
5. **Proportion.** The plan is shorter than W2's and holds no function body that its signature and tests determine; its length is the rules of the model's sends, the scroll's rule, and the names of the Swift tests.
