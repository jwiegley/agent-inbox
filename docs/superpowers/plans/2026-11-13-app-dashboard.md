# Agent Inbox App, Phase 2B Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give John the dashboard of design section 10 on the iPhone, the iPad and the Mac: every session by status under its host with the gateway's word and reason, what it last said or does, a session's detail with its last response, its open questions, Pane and Chat, the conductors, a steward's detail, and the topics, all held in memory only and dropped with every Positron text.

**Architecture:** The wire models gain the whole fleet snapshot, the `fleet` frame and the three reads, their structs `Decodable` and none `Encodable`, so that the store cannot take one. One Core model, `FleetModel`, owns everything the dashboard holds in memory (the snapshot, the on-screen read's lines, the details, a digest) behind one purge and one epoch; `InboxApp` makes it with the pairing's client, feeds it the stream's frames, the front, the reconnection and the ticks, and empties it in `forgetPositronText()`, the path the Mac branch built. Presentation is pure Core (`FleetRow`, `FleetHeader`, `FleetSections`), every word a `Lines` member; the views are SwiftUI only and reuse the Markdown view (which gains tables, since a last response holds them), the pane, the chat opening and, through one extracted view, the pinned panels a chat already draws. `FakeGateway` serves C3.7's examples, so Core tests and UI tests prove every screen with nothing live.

**Tech Stack:** Swift 6.4.2 (language mode 6), SwiftUI, Observation, Swift Testing, XCTest UI tests, GRDB 7.11.1, XcodeGen 2.46.0 (pinned in `app/Tools`), Xcode 27.2 on hera; iPhone 17 and iPad Pro 13-inch (M5) Simulators, iOS 26.4.1; Mac Catalyst for the compile checks.

**Spec:** `/Users/johnw/Products/agent-inbox-docs-2b/docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` ("the contracts", `Cn`, at 2527628: C3.7, C3.8, C1.6, C2.4, C3.2, C10.1, C10.2, C11.9, C11.10 above all) and `/Users/johnw/Products/agent-inbox-docs-2b/docs/superpowers/specs/2026-11-07-agent-inbox-design.md` ("the design", `§n`, at 2527628: §10, §11, §13.13). The coordinator's rulings bind both: `/Users/johnw/Products/agent-inbox-design/notes/scope-2/rulings-2b.md` and `rulings.md` beside it. This plan implements units B1 to B11 of `/Users/johnw/Products/agent-inbox-design/notes/scope-2/app-dialog-dashboard.md`; B0 is the contracts as amended.

## Global Constraints

- **Where.** All work is in the worktree `/Users/johnw/Products/agent-inbox-app-3`, branch `work/app-3`, which the coordinator makes from `main` once phase 2A is merged there (the tree of `work/integration-2a` at 35b75da). Every command starts with `cd /Users/johnw/Products/agent-inbox-app-3`. Paths below are relative to it. That tree's own copy of the contracts lacks the dashboard: build to the two documents named under Spec.
- **Nothing touches hera's live state.** No `launchctl`; nothing under `~/.local/share/agent-inbox`; no write to the live conductor (`~/.local/share/agent-deck/conductor`); no tmux server but a test's own or the development fixture fleet's (Task 13 only); no real agent-deck or agent-mail; no device and no keychain. The development gateway (state under `~/.local/share/agent-inbox-dev`) and the Simulator are where things run, and the development gateway only in Task 13.
- **The Mac.** hera is John's working Mac. The Mac's checks are the Catalyst `build`, unsigned (`CODE_SIGNING_ALLOWED=NO`), and `build-for-testing`, signed locally (ad hoc, `CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM=`: no keychain is touched), the pair `app/README.md` gives. No task runs a UI test on the Mac destination, and no task launches the Mac app.
- **Commits** are signed and stage explicit paths: `git add <paths> && git commit -S -m "app: …"`, the message ending with the attribution lines the executing session's harness supplies. No push, rebase, reset or amend.
- **Models and reports.** Every agent that builds or reviews this plan runs on the model the coordinator names. Implementers write no report file: their structured result is the report.
- **TDD.** Every task writes its failing test first, runs it, implements, runs it again; except Task 8, a refactor whose guard is the existing chat and dialog suites, unedited, and Task 13, a run.
- **No invisible characters** in any file this plan writes: no U+200B to U+200F, U+2028, U+2029, U+FEFF, NBSP or Tags. A test that needs one builds it in Swift source, as `"\u{2028}"`.
- **Every line John reads is a vocabulary row.** The gateway composes a session's `reason.text` and `doing` (C3.8, C11.9), `error.reason`, `receipt.text` and `delivery.line`; the app shows them as they stand (C11.0). The device composes only members of `app/AgentInboxCore/Sources/AgentInboxCore/Lines.swift`; each new member is a row of this plan's Appendix A, which extends the slice-1 and phase 2A appendices (they stay as they are). Views call `Lines` members only, with `Text(verbatim:)`.
- **Platforms.** iOS and iPadOS 26.0; the package `.iOS(.v26), .macOS(.v26)`; Swift 6 strict concurrency. New view files import SwiftUI and AgentInboxCore only (no `import UIKit`, no UIKit API), so that the Mac Catalyst build compiles them unchanged; they may use the existing modifiers `takesKeys(in:front:active:screen:)`, `forgetsPositronText(_:_:afterPurge:)` and `notingKeys`.
- **Public API.** Every type and member a Core task's Produces block lists is `public`; value types the app target builds have a `public init` taking every field.
- **Memory only** (C1.6, §13.13, ruling 5). The fleet, its frames, the on-screen read's said lines and doing texts, and the session and steward details are never written to the store, the outbox or a log (the app's operational and timing logs and its crash reports). They are dropped, every session's alike, whenever a Positron item's text is purged: when the app leaves the foreground, at a revocation, and on a Mac when it goes to the background, when the screen locks, and after 10 minutes with no click or key press. A fleet, on-screen or detail read begun before a purge keeps nothing when it returns after it (one epoch).
- **Positron** (C1.6). The snapshot serves every title whole with `positron: true`; a row and a detail's content show it. A Positron session's detail has the navigation title `Positron item`; so has a chat pushed from it until it loads (`ChatOpening.push(_:heldOn:positron:app:path:)`). A screen that holds Positron text of its own (`OpenQuestionsView`'s fetched copies) takes the `forgetsPositronText` modifier; a fleet view holds none of its own, since it draws the model, which `InboxApp.forgetPositronText()` empties at every purge. Either reads only while `InboxApp.showsPositronText(at:)` holds. A field's text is written through `notingKeys` or a model's `typed(_:)`.
- **When the snapshot is read** (C2.4, CC-52). While a fleet view is shown (the Fleet, a session's or a steward's detail, a topic): when such a view opens, on a return to the foreground, on reconnection, on a `fleet` frame whose `fleet_rev` differs from the held snapshot's, a lower one included, and every 30 s counted from its last read. Otherwise nothing of a frame is kept. The frame is `{"fleet_rev", "at"}` only.
- **Ages and grey** (C3.7). Judged against the snapshot's own `at`, never the device's clock alone. A value is grey, and reads `as of {time}`, when `at` is more than three of its source's `period_s` after that source's `as_of`, or that `as_of` is `null`. Sources: a Session, its word, reason, `last_activity_at` and doing line, its host's (`period_s` 10 for hera, 60 for a remote); a Conductor's session, title, host and running, `sources.conductors` (30); a Conductor's `steward`, `sources.stewards` (10); a Topic, `sources.channels` (60); `mail_paused`, `sources.mail_doctor` (300). A said line or a last response is grey when the `at` of the read that served it is more than 180 s after its `as_of`. A row's age is the snapshot's `at` less `last_activity_at`, plus the time the device's clock has run since it read that snapshot; the director's `last scan` and a steward's `last post` are aged the same way, from the snapshot's `at`. A snapshot read more than 90 s ago by the device's clock while a fleet view is shown greys every value, and the header adds `as of {time}` from the snapshot's `at`. `open_items`, `chat_id` and `open_questions` are never grey.
- **The on-screen read** (C3.7, CC-53). `GET /v1/sessions?ids=`: when the set of rows on screen changes, at most once every 2 s, and again 30 s after its last ask while rows stay on screen; at most 50 ids, the first 50 in screen order; after a 429, not before its `retry_after_s`. A row shows `doing: {doing}` while `doing` is not `null`, else `said {time} "{said}"`, `said "{said}"` when `said_at` is `null`, else no line.
- **The details.** `GET /v1/sessions/{session_id}` and `GET /v1/stewards/{name}` when shown, again every 30 s while shown, and when a snapshot read changes the session's row (any field but `as_of` and `last_activity_at`). `GET /v1/stewards/{name}?digest=1` only on John's tap. A last response is cut by hera at 64 KiB and DIGEST.md at 32 KiB; the app shows `truncated` with its line.
- **An older gateway** (C3.7). While the snapshot's `sessions` is `null` (not `[]`): the Fleet is slice 1's conductors list (Stewards and conductors only, `Lines.conductor(role:host:running:)`'s line, no word, a steward's Digest on its row), no header counts, no Topics, no host sections, no on-screen read, no session or steward detail; chats still open by `POST /v1/chats` and the pane by its own call. A 404 `not_found` from one of the three reads means the same: the app reads the snapshot again and shows no refusal line. `session_not_listed` (`Session not listed.`) and `not_a_steward` (`No such steward.`) are shown as they stand.
- **Values this build does not know** (C3.7). The snapshot is decoded row by row; a row that cannot be read is left out. A `status` outside the nine shows no word, only its `reason.text`, sorts after `idle` and before `stopped`, and counts in no section but its host's. An unknown `role` reads `nil`; an unknown `doorbell` shows nothing; an unknown `by` reads `other`; a `last_response.format` other than `markdown` is shown as plain text. `reason.code` is never shown.
- **The sections** (C3.7, §10.1). Needs you: every session whose `status` is `needs_you`, oldest `last_activity_at` first, `{n}` their count; not listed again under its host. Stewards and conductors: the Conductors in their order. Topics. Sessions · {host}: in `hosts`' order, each host's sessions neither in Needs you nor named by a Conductor's `session_id`, in the snapshot's order, those with `status` `stopped` in the collapsed `Stopped {n} ›`.
- **What the dashboard does not do** (rulings 7 and 10 of `rulings.md`, §10.6). No stop, restart, launch, pause or resume; the pane stays read-only; Chat goes by `POST /v1/chats` with the session (`SessionChat.open`), whatever `chat_id` says.
- **Accessibility** (§15, slice 1's rules). Each row is one accessibility element whose label is a `Lines` member; every font is a Dynamic Type text style; no colour carries a meaning alone: a status is its word, a grey value also reads `as of {time}`; the app's own controls are at least 44 by 44 pt. `Theme`'s red, orange and green keep their slice-1 uses, and the status words take none of them.
- **Simulator destinations.** `platform=iOS Simulator,name=iPhone 17,OS=26.4.1` and `platform=iOS Simulator,name=iPad Pro 13-inch (M5),OS=26.4.1`. UI tests run only in the Simulator, each positive wait 60 s.

## Review Focus

1. **A device clock that disagrees with hera's** (the iPhone abroad, a Mac whose clock drifted, a clock set back while the Fleet is open): no row greys for it and no age jumps, since both are judged from the snapshot's `at` and the time the device's clock has run since the read, never from the two clocks' difference; and the reads go on through a clock set back. → tests `aDeviceClockHoursOffNeitherGreysNorAges` in Task 3 (a session's row, the director's `last scan`, a steward's `last post`), and the set-back steps of `aQuietFleetIsReadEveryThirtySecondsAndAtTheFrontAndOnReconnection` in Task 4 and `itAsksWhenTheSetChangesAtMostEveryTwoSecondsAndAgainAfterThirty` in Task 5.
2. **The Fleet left open on a quiet fleet, then the gateway restarts**: the first frame after it carries a lower `fleet_rev`, and the app reads the snapshot again rather than taking it for an old one; and while no read succeeds, every value greys at 90 s with `as of {time}` in the header instead of freezing as fresh. → tests `aLowerRevisionAfterARestartReadsAgain` in Task 4 and `aSnapshotReadNinetySecondsAgoGreysEverything` in Task 3.
3. **A purge with reads on their way** (John locks the Mac or presses Home while the Fleet, a detail and a digest load): what comes back after it puts nothing in memory, and nothing of the fleet was ever in the store or the outbox. → tests `theFleetNeverReachesTheStoreAndALateReplyKeepsNothing` in Task 6 (the snapshot and the on-screen read's lines, a snapshot read on its way) and `theDetailsAndADigestNeverReachTheStoreAndALateDigestKeepsNothing` in Task 7 (a last response, the members, the decisions and a digest held, a digest on its way).
4. **A newer gateway's value or a row out of its form** (a tenth status word, a new role, a session whose `reason` is missing): that row shows its reason alone or is left out, and the rest of the Fleet shows. → tests `aRowThisBuildCannotReadIsLeftOut` and `valuesANewerGatewayAdds` in Task 1, `aStatusThisBuildDoesNotKnowShowsItsReasonAlone` in Task 3, and `FleetUITests.testEveryWordShowsWithItsReason` in Task 11a.
5. **A session that goes while John looks at it, and a gateway that predates the dashboard**: the detail of a session archived meanwhile says `Session not listed.` and keeps what it showed; against an older gateway nothing reads `Item not found.`, the Fleet is the conductors list, and chats still open. → tests `aSessionNoLongerListedSaysSoAndKeepsWhatItShowed` and `anOlderGatewaysNotFoundReadsTheSnapshotAgainAndSaysNothing` in Task 7, `anOlderGatewayShowsTheConductorsAlone` in Task 4, and `FleetUITests.testAnOlderGatewayShowsTheConductorsList` in Task 11a.

---

## Conventions

- **Core tests**: `swift test --package-path app/AgentInboxCore --filter <Suite>`, Swift Testing, `import AgentInboxCore` without `@testable` (public API only), `import AgentInboxFixtures` for the fake. `TestClock` (`Tests/AgentInboxCoreTests/FakeGatewayTests.swift:6`) starts at 2026-11-07T22:20:05Z; `Holding` (`InboxAppContractTests.swift:1650`) holds one request on its way. Times a test reads are in `America/Los_Angeles` (hera's zone in the contracts' examples: 20:14Z is `12:14`).
- **The fixtures' day.** C3.7's examples are dated 2026-11-12; the fixtures move every date in them five days back, the hours kept (each `2026-11-12` to `2026-11-07`, the one `2026-11-11` to `2026-11-06`), so that they agree with `TestClock`, with `-AIFixtureNow 2026-11-07T22:20:05.000Z` and with the stored items they name (C1.7's first example is dated so).
- **UI tests**: `cd app && xcodebuild test -scheme AgentInbox -destination '<destination>' -only-testing:AgentInboxUITests/<Class>/<test>`, launched with `-AIFixture fleet-basic -AIFixtureNow 2026-11-07T22:20:05.000Z` unless a test names another fixture. Fixture mode's clock stands still: a hold never falls due, the 30 s reads never come, and the on-screen read asks once, for the rows that had appeared at its first tick; UI tests see the first of each, and the pacing is Core tests' business. So a UI test asserts a said or doing line only on a row of the first screen. XCTest's Return, Escape, Enter and Tab reach no app in the iOS 26.4.1 Simulator (`DialogUITests.swift:96`, `KeyMapUITests.swift:96`): a UI test types O where §11 says Return or O, taps a button where it says Escape, and types a ⌘ key until its effect shows, at most three times, since the Simulator now and then drops the modifier (`KeyMapUITests.command(_:_:until:)`).
- **Build checks**: `cd app && xcodebuild -scheme AgentInbox -destination 'platform=iOS Simulator,name=iPhone 17,OS=26.4.1' build` ends `** BUILD SUCCEEDED **`. The Catalyst pair, from the worktree's root, as `app/README.md` (`## Destinations`) gives it: the compile check, unsigned, `xcodebuild build -project app/AgentInbox.xcodeproj -scheme AgentInbox -configuration Debug -destination 'platform=macOS,variant=Mac Catalyst' -derivedDataPath app/build/mac CODE_SIGNING_ALLOWED=NO`, ends `** BUILD SUCCEEDED **`; and the UI tests' build, signed locally, `xcodebuild build-for-testing -project app/AgentInbox.xcodeproj -scheme AgentInbox -destination 'platform=macOS,variant=Mac Catalyst' -derivedDataPath app/build/mac CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM=`, ends `** TEST BUILD SUCCEEDED **`. Every task that adds or changes a file of the app target or the UI tests runs the pair before its commit ("the Catalyst pair" below). `app/scripts/check-copy.sh` prints `copy ok`.
- **New files in the app target or the UI tests** need the project regenerated: `(cd app && ./scripts/generate-project.sh)`; commit `app/AgentInbox.xcodeproj` with the file.
- **New suites in new files.** Existing suites are edited only where a line pins behaviour this plan changes; each such edit is named in its task.
- **Ids of the fixtures** (C3.7's): `ares` `0a1b2c3d-1794000000`, `positron` `9b8a7c6d-1794005000`, `director` `3c4d5e6f-1794001200`, `steward` `5e6f7a8b-1794003600`, `andoria` `7f6e5d4c-1794002400`, `clio` `1a2b3c4d-1794000600`. Task 2's `FleetTestSupport.swift` names them `FleetIDs.ares` and so on.

## File structure

```
app/AgentInboxCore/Sources/AgentInboxCore/
  Wire/Fleet.swift             new: FleetResponse and Conductor (moved from Responses.swift), FleetSession, FleetHost,
                               FleetTopic, FleetSources, StewardFields, FleetStatus, FleetRole, FleetFrame, SessionsRead,
                               SessionDetail, StewardDetail and their parts
  Wire/Responses.swift         - FleetResponse, Conductor
  Net/Endpoints.swift          + sessions(ids:), session(id:), steward(name:digest:)
  Net/SSE.swift                + StreamFrame.fleet
  Net/SyncEngine.swift         + SyncChange.fleet; a fleet frame stores nothing
  Stream/Ages.swift            + the three spellings from a number of seconds
  Item/MarkdownBlocks.swift    + MarkdownBlock.table and its rule (Task 8b)
  Lines.swift                  + // MARK: Phase 2B: the dashboard (Appendix A)
  Side/FleetPresentation.swift new: FleetClock, FleetGrey, FleetRow, ConductorRow, TopicRow, FleetHeader, HostLine
  Side/FleetSections.swift     new: the sections, the sorts, the search
  Side/FleetVisible.swift      new: the on-screen read's pace
  Side/FleetModel.swift        new: the snapshot, its reads, the purge, the on-screen read's lines
  Side/FleetDetails.swift      new: FleetModel's details and digest
  Side/ConductorsModel.swift   deleted (Task 11b)
  App/InboxApp.swift           + fleet, made with the client; frames, the front, reconnection, ticks, the purge; refusalLine
app/AgentInboxCore/Sources/AgentInboxFixtures/
  FakeGateway.swift            the manifest's fleet; the three reads; setFleet, emitFleetFrame
  Resources/                   fleet.json renamed fleet-slice1.json; + fleet-full.json, fleet-every-word.json,
                               fleet-reads.json, fleet-basic.json, fleet-words.json, steward-nix-ready.json
app/AgentInbox/Views/
  FleetShowing.swift           new: showsFleet(_:_:), the one modifier by which a screen is a fleet view
  FleetView.swift              new: the Fleet (the iPhone's second root, the iPad's content column)
  FleetRowViews.swift          new: a session's, a conductor's and a topic's row
  TopicView.swift              new
  OpenQuestionsView.swift      new: the pinned panels of a session's or a steward's open questions (from ChatView)
  SessionDetailView.swift      new
  StewardDetailView.swift      new
  FleetWindowView.swift        new: the Fleet in a window of its own
  ChatView.swift               its pinned questions through OpenQuestionsView
  RootView.swift               Destination .fleet, .session, .steward, .topic; no .conductors; show(_:), go(to:)
  SidebarView.swift            the Fleet group's four entries
  StreamView.swift             the iPhone's Fleet button; no Conductors in the menu
  ItemScreenView.swift, NoticeView.swift, ItemPagerView.swift   the header opens the session's or the steward's detail
  MarkdownView.swift           a table drawn as a grid (Task 8b)
  InspectorView.swift          the session's word, reason and last response above its pane
  CommandPaletteView.swift     conductors and sessions from the fleet (Task 11b)
  KeyCommands.swift            ⌘3's command reads Fleet
  HealthView.swift             the three source failure lines beside their sources (Task 11b)
  ConductorsView.swift         deleted (Task 11a: the Fleet's older-gateway list is its list, moved)
app/AgentInbox/AgentInboxApp.swift            + the Fleet's WindowGroup
app/AgentInboxUITests/         + FleetDetailUITests.swift, FleetUITests.swift, FleetIPadUITests.swift; named edits
app/README.md                  the dashboard's fixtures and checks (Task 12); the run table (Task 13)
```

---

### Task 1: The fleet's wire models and its three reads

**Files:**
- Create: `app/AgentInboxCore/Sources/AgentInboxCore/Wire/Fleet.swift`; `app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/fleet-full.json`
- Modify: `Wire/Responses.swift:141-180` (`FleetResponse` and `Conductor` move to `Fleet.swift`), `Net/Endpoints.swift:198-204`
- Modify tests: `Tests/AgentInboxCoreTests/WireModelsPublicAPITests.swift:54,58`: the two round trips `#expect(try again(conductor))` and `#expect(try again(FleetResponse(fleetRev: nil, at: t, conductors: [conductor])))` are removed, since the fleet's types are no longer `Encodable`; the `conductor` constant goes with them.
- Test: `app/AgentInboxCore/Tests/AgentInboxCoreTests/FleetWireContractTests.swift` (new)

**Interfaces:**
- Consumes: `WireEnum`, `WireTime`, `Lossy`, `WireCoding.decoder`, `Endpoint.get(_:_:)`, `QueryItem`.
- Produces. The structs are `Decodable, Hashable, Sendable` and none is `Encodable`; the three `WireEnum`s are `Codable`, as the protocol asks (`WireEnum.swift:8`). Every struct of this block has a `public init` taking every stored field in the order listed (the tests build them without `@testable`); `FleetResponse`'s and `Conductor`'s are the ones given below.
  - `public struct FleetStatus: WireEnum` with `unreachable`, `needsYou` (`"needs_you"`), `error`, `limited`, `paused`, `stale`, `working`, `idle`, `stopped`; `knownValues` those nine; `public static let precedence: [FleetStatus]` in that order (C3.8).
  - `public struct FleetRole: WireEnum` with `director`, `steward`, `conductor`. `public struct DecisionBy: WireEnum` with `john`, `steward` (`"default"`), `worker`, `other`.
  - `public struct FleetReason { public var code: String; public var text: String }`
  - `public struct FleetSource { public var periodS: Int; public var asOf: WireTime?; public var truncated: Bool? }`; `public struct FleetSources { public var conductors, stewards, channels, mailDoctor: FleetSource? }`
  - `public struct FleetHost { public var host: String; public var reachable: Bool; public var since: WireTime; public var asOf: WireTime?; public var periodS: Int; public var listed: Int; public var archived: Int; public var mailPaused: Bool? }`
  - `public struct FleetSession: Identifiable { public var id: String; public var host: String; public var title: String?; public var tool: String?; public var group: String?; public var positron: Bool; public var role: FleetRole?; public var conductor: String?; public var status: FleetStatus; public var reason: FleetReason; public var asOf: WireTime?; public var lastActivityAt: WireTime?; public var openItems: [String]; public var chatId: String? }`, its `role` `nil` for a value outside the three (set at decoding), and `public func sameContent(as other: FleetSession) -> Bool`, equality over every field but `asOf` and `lastActivityAt`.
  - `public struct StewardStatus { public var at: WireTime; public var tick: Int; public var open: Int; public var active: Int; public var waitingJohn: Int; public var lastPostAt: WireTime?; public var doorbell: String }`; `public struct StewardFields { public var status: StewardStatus?; public var stale: Bool; public var pausedSince: WireTime?; public var openQuestions: [String]; public var purpose: String? }`
  - `Conductor` keeps its ten members and gains `public var textOk: Bool?` and `public var steward: StewardFields?`; its `init` gains `textOk: Bool? = nil, steward: StewardFields? = nil` last.
  - `public struct FleetTopic { public var channel: String; public var purpose: String; public var posts7d: Int; public var lastPostAt: WireTime?; public var subscribers: [String]; public var steward: String? }`
  - `public struct FleetResponse { public var fleetRev: Int?; public var at: WireTime; public var sources: FleetSources?; public var hosts: [FleetHost]?; public var sessions: [FleetSession]?; public var conductors: [Conductor]; public var topics: [FleetTopic]? }`, decoded row by row: each of the four arrays is read as `[Lossy<T>]` and keeps the rows that read; a missing array reads `nil` and `conductors` `[]`. `sources` that cannot be read is `nil` (`try?`), so its values grey; it never fails the snapshot. `public init(fleetRev:at:conductors:sources:hosts:sessions:topics:)`, the last four defaulting to `nil`.
  - `public struct FleetFrame { public var fleetRev: Int; public var at: WireTime }`
  - `public struct SessionRead { public var id: String; public var said: String?; public var saidAt: WireTime?; public var doing: String?; public var asOf: WireTime? }`; `public struct SessionsRead { public var sessions: [SessionRead]; public var at: WireTime }`, its rows lossy.
  - `public struct LastResponse { public var text: String; public var format: String; public var at: WireTime?; public var truncated: Bool; public var isMarkdown: Bool }` (`isMarkdown` computed, `format == "markdown"`); `public struct SessionDetail { public var session: FleetSession; public var said: String?; public var saidAt: WireTime?; public var doing: String?; public var lastResponse: LastResponse?; public var asOf: WireTime?; public var at: WireTime }`
  - `public struct StewardMember { public var name, host, harness: String }`; `public struct StewardDecision { public var decision: String; public var at: WireTime; public var qId: String?; public var letter: String?; public var option: String; public var by: DecisionBy; public var who: String }`; `public struct StewardDigest { public var text: String; public var at: WireTime; public var truncated: Bool }`; `public struct StewardDetail { public var conductor: Conductor; public var members: [StewardMember]; public var decisions: [StewardDecision]; public var digest: StewardDigest? }`, `members` and `decisions` lossy.
  - `extension Endpoint where Response == SessionsRead { public static func sessions(ids: [String]) -> Self }` (`GET /v1/sessions`, query `ids` joined by `,`, as `items(ids:)` builds its own); `extension Endpoint where Response == SessionDetail { public static func session(id: String) -> Self }`; `extension Endpoint where Response == StewardDetail { public static func steward(name: String, digest: Bool = false) -> Self }` (`GET /v1/stewards/{name}`, query `digest=1` only when `digest`).

- [ ] **Step 1: Write the fixture and the failing tests.** `fleet-full.json` is the contracts' first example of C3.7 (the block that begins `"fleet_rev": 12`, lines 978 to 1044), copied whole, every `2026-11-12` in it written `2026-11-07` and the one `2026-11-11` (the topic `fleet`'s `last_post_at`) written `2026-11-06`, nothing else changed.

```swift
import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

@Suite struct FleetWireContractTests {
    func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try WireCoding.decoder.decode(type, from: Data(json.utf8))
    }
    func time(_ s: String) -> WireTime { WireTime(string: s)! }
    var full: FleetResponse { get throws { try WireCoding.decoder.decode(FleetResponse.self, from: Fixtures.data("fleet-full")) } }

    @Test func theSnapshotOfC37DecodesWhole() throws {
        let f = try full
        #expect(f.fleetRev == 12 && f.at == time("2026-11-07T22:20:05.000Z"))
        #expect(f.sources?.conductors == FleetSource(periodS: 30, asOf: time("2026-11-07T22:19:50.000Z"), truncated: nil))
        #expect(f.sources?.stewards?.periodS == 10 && f.sources?.mailDoctor?.periodS == 300)
        #expect(f.sources?.channels == FleetSource(periodS: 60, asOf: time("2026-11-07T22:19:31.000Z"), truncated: false))
        #expect(f.hosts?.map(\.host) == ["hera", "andoria-08", "clio"] && f.hosts?.map(\.listed) == [4, 1, 1])
        #expect(f.hosts?.map(\.periodS) == [10, 60, 60] && f.hosts?.map(\.archived) == [2, 0, 0])
        #expect(f.hosts?.map(\.mailPaused) == [false, nil, nil] && f.hosts?.map(\.reachable) == [true, true, false])
        #expect(f.sessions?.map(\.status) == [.needsYou, .working, .idle, .needsYou, .working, .unreachable])
        #expect(f.sessions?.map(\.role) == [nil, nil, .director, .steward, nil, nil])
        #expect(f.sessions?[0].reason == FleetReason(code: "waiting_on_you", text: "1 waiting on you"))
        #expect(f.sessions?[0].openItems == ["qna:2b3b5c56de32"] && f.sessions?[0].chatId == nil)
        #expect(f.sessions?[1].positron == true && f.sessions?[1].title == "positron-eval-harness")
        #expect(f.sessions?[5].reason.text == "clio unreachable since 12:14" && f.sessions?[5].asOf == time("2026-11-07T20:13:02.000Z"))
        #expect(f.conductors.map(\.name) == ["director", "nix-steward"] && f.conductors[0].steward == nil)
        #expect(f.conductors[1].textOk == true && f.conductors[1].steward == StewardFields(
            status: StewardStatus(at: time("2026-11-07T22:11:00.000Z"), tick: 15, open: 6, active: 2, waitingJohn: 1,
                                  lastPostAt: time("2026-11-07T22:00:12.000Z"), doorbell: "ok"),
            stale: false, pausedSince: nil, openQuestions: ["stq:nix-steward:nix-4"],
            purpose: "Keep nix-config's pins and host rollouts agreed across the fleet (John, in this pane, 20261102T180000Z)"))
        #expect(f.topics?.map(\.channel) == ["fleet", "nix-config"] && f.topics?.map(\.posts7d) == [3, 12])
        #expect(f.topics?[1].subscribers == ["ares-1", "nix-1", "nix-steward"] && f.topics?.map(\.steward) == [nil, "nix-steward"])
        #expect(f.topics?[0].lastPostAt == time("2026-11-06T17:02:44.000Z"))     // no date of the fixture is after its `at`
    }

    /// C3.7 "An older gateway": the four keys read nil, which differs from [].
    @Test func anOlderGatewaysFleetReadsNilNotEmpty() throws {
        let old = try decode(FleetResponse.self, #"{"fleet_rev": 4, "at": "2026-11-07T22:20:00.000Z", "conductors": [{"name": "director", "role": "director", "session_id": "0d1e2c3f-1793990000", "title": "director", "host": "hera", "topic": null, "text_version": null, "answers_enabled": false, "running": true, "chat_id": null}]}"#)
        #expect(old.sessions == nil && old.hosts == nil && old.topics == nil && old.sources == nil)
        #expect(old.conductors.count == 1 && old.conductors[0].steward == nil && old.conductors[0].textOk == nil)
        let empty = try decode(FleetResponse.self, #"{"fleet_rev": 1, "at": "2026-11-07T22:20:00.000Z", "sources": null, "hosts": [], "sessions": [], "conductors": [], "topics": []}"#)
        #expect(empty.sessions == [] && empty.hosts == [] && empty.topics == [])
    }

    /// Review Focus 4: a row out of its form is left out, and the rest shows.
    @Test func aRowThisBuildCannotReadIsLeftOut() throws {
        var json = String(decoding: Fixtures.data("fleet-full"), as: UTF8.self)
        json = json.replacingOccurrences(of: #""sessions": ["#, with: #""sessions": [{"id": 7}, "#)
        json = json.replacingOccurrences(of: #""hosts": ["#, with: #""hosts": [{"host": "ghost"}, "#)
        json = json.replacingOccurrences(of: #""conductors": ["#, with: #""conductors": ["director", "#)
        json = json.replacingOccurrences(of: #""topics": ["#, with: #""topics": [{"channel": null}, "#)
        let f = try decode(FleetResponse.self, json)
        #expect(f.sessions?.count == 6 && f.hosts?.count == 3 && f.conductors.count == 2 && f.topics?.count == 2)
        // `sources` out of its form reads nil, which greys its values, and fails nothing.
        let odd = try decode(FleetResponse.self, json.replacingOccurrences(of: #""sources": {"#, with: #""sources": 7, "was": {"#))
        #expect(odd.sources == nil && odd.sessions?.count == 6 && odd.topics?.count == 2)
    }

    /// Review Focus 4: C3.7 "Values this build does not know".
    @Test func valuesANewerGatewayAdds() throws {
        var json = String(decoding: Fixtures.data("fleet-full"), as: UTF8.self)
        json = json.replacingOccurrences(of: #""status": "idle", "reason": {"code": "at_prompt", "text": "at its prompt"}"#,
                                         with: #""status": "napping", "reason": {"code": "napping", "text": "napping until 15:00"}, "mood": "calm""#)
        json = json.replacingOccurrences(of: #""role": "director", "conductor": "director""#, with: #""role": "overseer", "conductor": "director""#)
        json = json.replacingOccurrences(of: #""doorbell": "ok""#, with: #""doorbell": "silenced""#)
        let f = try decode(FleetResponse.self, json), s = try #require(f.sessions?[2])
        #expect(s.status.rawValue == "napping" && !s.status.isKnown && s.reason.text == "napping until 15:00" && s.role == nil)
        #expect(f.conductors[1].steward?.status?.doorbell == "silenced")
        let decision = try decode(StewardDecision.self, #"{"decision": "D-9", "at": "2026-11-07T21:40:00.000Z", "q_id": null, "letter": null, "option": "wait", "by": "committee", "who": "the committee"}"#)
        #expect(!decision.by.isKnown && decision.qId == nil)
        #expect(try !decode(LastResponse.self, #"{"text": "<p>x</p>", "format": "html", "at": null, "truncated": false}"#).isMarkdown)
    }

    @Test func theFrameIsARevisionAndATime() throws {
        #expect(try decode(FleetFrame.self, #"{"fleet_rev":13,"at":"2026-11-07T22:10:10.000Z"}"#)
            == FleetFrame(fleetRev: 13, at: time("2026-11-07T22:10:10.000Z")))
    }

    @Test func theReadsDecodeC37sExamples() throws {
        let read = try decode(SessionsRead.self, #"{"sessions": [{"id": "7f6e5d4c-1794002400", "said": "Pushed a59751f: the ledger check now reads both archive formats.", "said_at": "2026-11-07T21:39:12.000Z", "doing": "workflow: ledger-check · 3/5 · 6m12s", "as_of": "2026-11-07T22:19:40.000Z"}, 7], "at": "2026-11-07T22:20:05.000Z"}"#)
        #expect(read.sessions == [SessionRead(id: "7f6e5d4c-1794002400", said: "Pushed a59751f: the ledger check now reads both archive formats.",
            saidAt: time("2026-11-07T21:39:12.000Z"), doing: "workflow: ledger-check · 3/5 · 6m12s", asOf: time("2026-11-07T22:19:40.000Z"))])
        let detail = try decode(SessionDetail.self, #"{"session": {"id": "0a1b2c3d-1794000000", "host": "hera", "title": "ares-pipeline", "tool": "claude", "group": "my-sessions", "positron": false, "role": null, "conductor": null, "status": "needs_you", "reason": {"code": "waiting_on_you", "text": "1 waiting on you"}, "as_of": "2026-11-07T22:20:11.000Z", "last_activity_at": "2026-11-07T22:08:10.000Z", "open_items": ["qna:2b3b5c56de32"], "chat_id": null}, "said": "I compared the two migration files.", "said_at": "2026-11-07T22:08:09.000Z", "doing": null, "last_response": {"text": "I compared the two migration files.\n\nWrite the migration for file (2) only, or both?", "format": "markdown", "at": null, "truncated": true}, "as_of": "2026-11-07T22:20:12.000Z", "at": "2026-11-07T22:20:12.000Z"}"#)
        #expect(detail.session.status == .needsYou && detail.lastResponse?.isMarkdown == true && detail.lastResponse?.at == nil)
        #expect(detail.lastResponse?.truncated == true && detail.at == time("2026-11-07T22:20:12.000Z") && detail.doing == nil)
        let steward = try decode(StewardDetail.self, #"{"conductor": {"name": "nix-steward", "role": "steward", "session_id": null, "title": null, "host": null, "topic": "nix-config", "text_version": 1, "text_ok": true, "answers_enabled": true, "running": false, "chat_id": null, "steward": null}, "members": [{"name": "nix-1", "host": "hera", "harness": "claude"}, {"name": "x"}], "decisions": [{"decision": "D-7", "at": "2026-11-07T21:40:00.000Z", "q_id": "nix-4", "letter": "A", "option": "pin", "by": "john", "who": "John, in my session (pane, Discord or app, not distinguishable)"}], "digest": null}"#)
        #expect(steward.members == [StewardMember(name: "nix-1", host: "hera", harness: "claude")] && steward.digest == nil)
        #expect(steward.decisions.first?.by == .john && steward.decisions.first?.qId == "nix-4" && steward.decisions.first?.letter == "A")
    }

    @Test func theThreeReadsKeepTheirShape() {
        let rows = Endpoint.sessions(ids: ["0a1b2c3d-1794000000", "7f6e5d4c-1794002400"])
        #expect(rows.method == "GET" && rows.path == "/v1/sessions" && rows.idempotent && rows.journal == nil)
        #expect(rows.query == [QueryItem("ids", "0a1b2c3d-1794000000,7f6e5d4c-1794002400")])
        #expect(Endpoint.session(id: "0a1b2c3d-1794000000").path == "/v1/sessions/0a1b2c3d-1794000000")
        #expect(Endpoint.steward(name: "nix-steward").path == "/v1/stewards/nix-steward" && Endpoint.steward(name: "nix-steward").query.isEmpty)
        #expect(Endpoint.steward(name: "nix-steward", digest: true).query == [QueryItem("digest", "1")])
    }

    /// C1.6: the store's `setMeta` takes `Codable` values, and no type of the fleet is one.
    @Test func noTypeOfTheFleetCanBeStored() {
        let types: [Any.Type] = [FleetResponse.self, FleetSession.self, Conductor.self, FleetTopic.self, FleetFrame.self,
                                 SessionsRead.self, SessionDetail.self, StewardDetail.self]
        for type in types { #expect(!(type is any Encodable.Type), "\(type)") }
    }
}
```

- [ ] **Step 2: Run** `swift test --package-path app/AgentInboxCore --filter FleetWireContractTests`. Expected: FAIL, `cannot find type 'FleetSource' in scope`.

- [ ] **Step 3: Implement** the Produces block. `FleetResponse` and `FleetSession` have their own `init(from:)`; every other type keeps the synthesized one. Make the named edit to `WireModelsPublicAPITests`.

- [ ] **Step 4: Run** the suite, then `swift test --package-path app/AgentInboxCore`. Expected: PASS; `WireModelsContractTests`'s slice-1 fleet test (:479-493) passes unedited.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInboxCore/Sources/AgentInboxCore/Wire/Fleet.swift app/AgentInboxCore/Sources/AgentInboxCore/Wire/Responses.swift \
  app/AgentInboxCore/Sources/AgentInboxCore/Net/Endpoints.swift \
  app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/fleet-full.json \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/FleetWireContractTests.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/WireModelsPublicAPITests.swift
git commit -S -m "app: the fleet's snapshot, its frame and its three reads as wire models"
```

---

### Task 2: FakeGateway and fixtures for the dashboard

**As built after the fix wave** (the whole-branch review of the app's dashboard; written at the integration, the task's text below left as the record of what was planned). Of the two reads: `as_of` is the clock for a session of a `reachable` host, the time of the fake's last such read for one whose host no longer is, the entry's own `as_of` where fleet-reads.json writes one, and `null`, with `said`, `said_at` and `last_response` `null`, for a session never read; the on-screen read's `doing` is `null` where the entry's `idle_work` is true. In fleet-reads.json andoria-08's `doing` is `workflow ledger-check 3/5 · 6m12s`; clio's session has a last response and `as_of` 2026-11-07T20:13:00.000Z; the steward's session has a said line, a last response and `watcher armed` with `idle_work`; there are entries for e0000006 (doing, `as_of` null), e0000007 (said, `watcher armed`, `idle_work`), e0000008 (read, nothing said), e0000002 (a cut last response) and e0000003 (a plain one), and quiet-steward's `digest_asks`; the director's session has none. fleet-words logs fleet-notice-stall and fleet-chat (counts unread 3, rest 2), and w-stale's `open_items` are the notice and `chat:e0000005-1794100000`, which its `chat_id` names. The fake gains `FakeGateway.fleetFollowsClock(_:)`, and `catalogDrops(session:)` and `catalogLists` also move the served fleet (the session's row, its host's `listed`, a Conductor's `session_id`, `chat_id`, `running` and `title`). The pinned tests of this plan at its lines for Tasks 2, 3, 5 and 11a carry the earlier fixture texts, the colon workflow form for andoria-08 and the steward's `doing: watcher armed` row.

**Files:**
- Modify: `app/AgentInboxCore/Sources/AgentInboxFixtures/FakeGateway.swift:55-64` (the header's list of calls), `:323-345` (the manifest's `fleet`), `:463-470` (routes), `:1655-1660` (`conductors` from the served fleet)
- Rename: `Resources/fleet.json` to `Resources/fleet-slice1.json` (`git mv`, its content unchanged)
- Create: `Resources/fleet-every-word.json`, `Resources/fleet-reads.json`, `Resources/fleet-basic.json`, `Resources/fleet-words.json`, `Resources/steward-nix-ready.json`
- Modify tests: `Tests/AgentInboxCoreTests/FakeGatewayContractTests.swift:815`: `Fixtures.data("fleet")` becomes `Fixtures.data("fleet-slice1")`.
- Test: `Tests/AgentInboxCoreTests/FleetTestSupport.swift` (new), `Tests/AgentInboxCoreTests/FleetFakeGatewayTests.swift` (new)

**Interfaces:**
- Consumes: Task 1's types and endpoints.
- Produces:
  - A manifest's optional key `"fleet"`: the name of the snapshot file `GET /v1/fleet` serves; a manifest without it serves `fleet-slice1`, so every existing fixture stands for an older gateway.
  - `FakeGateway.setFleet(_ json: String)`: replaces the snapshot served. `FakeGateway.emitFleetFrame()`: sends `event: fleet` with `{"fleet_rev": <the served snapshot's>, "at": <the clock>}`, its keys sorted as the fake writes every event's data, and no `id:` to every open stream.
  - `GET /v1/sessions?ids=`: while the served fleet has `sessions`, 200 `{"sessions": [{"id", "said", "said_at", "doing", "as_of"}], "at"}`, the ids the fleet lists in the request's order, each once, `said`, `said_at` and `doing` from `fleet-reads.json`'s `sessions` (all `null` for a session it lacks), `as_of` the clock, or the row's own `as_of` for a session whose host is not `reachable`; no `ids`, more than 50, or an id out of C0.5's form, 400 `malformed` `Malformed request.`.
  - `GET /v1/sessions/{id}`: 200 `{"session", "said", "said_at", "doing", "last_response", "as_of", "at"}`, `session` the fleet's row, `said`, `said_at`, `doing` and `last_response` from `fleet-reads.json` (all `null` for a session it lacks), `as_of` as the on-screen read's (the clock, or the row's own `as_of` for a session whose host is not `reachable`), `at` the clock; an id the fleet does not list, 404 `session_not_listed` `Session not listed.`.
  - `GET /v1/stewards/{name}`: 200 `{"conductor", "members", "decisions", "digest": null}` from the fleet's Conductor and `fleet-reads.json`'s `stewards`; with `digest=1`, its `digest`; any other query 400 `malformed`; a name that is no steward of the fleet's, 404 `not_a_steward` `No such steward.`.
  - While the served fleet has no `sessions`, the three reads fall through to 404 `not_found` `Item not found.`, as an older gateway answers them.
  - The fake's catalog lists the served fleet's sessions beside those it lists today, so that `POST /v1/chats` opens the chat of any of them, the chat it makes taking its asker's title, host, tool, group and `positron` from the fleet's row; a steward's Digest finds its steward among the served fleet's conductors.
  - Manifests `fleet-basic` (C3.7's fleet with the two items it names) and `fleet-words` (every word).
  - `FleetTestSupport.swift`: `enum FleetIDs` (Conventions), `let fleetT0 = Date(timeIntervalSince1970: 1_794_090_005)`, `let losAngeles = TimeZone(identifier: "America/Los_Angeles")!`, `func fullFleet() -> FleetResponse` (decodes `fleet-full`), `func fleetClient(_ t: any HTTPTransport, _ clock: TestClock) -> GatewayClient`.

**The fixtures.**
- `fleet-reads.json`: `{"sessions": {…}, "stewards": {…}}`. `sessions`: for `0a1b2c3d-1794000000`, C3.7's detail example (its `said`, `said_at`, `doing` `null` and `last_response`, dates moved); for `7f6e5d4c-1794002400`, `said` `Pushed a59751f: the ledger check now reads both archive formats.`, `said_at` `2026-11-07T21:39:12.000Z`, `doing` `workflow: ledger-check · 3/5 · 6m12s` (C11.9's form), `last_response` `{"text": "Pushed a59751f: the ledger check now reads both archive formats.\n\n- `ledger check` reads v1 and v2 archives\n- 42 tests pass", "format": "markdown", "at": "2026-11-07T21:39:12.000Z", "truncated": false}`; for `9b8a7c6d-1794005000`, `said` `Scoring run 14 against the held-out set.`, `said_at` `2026-11-07T22:19:58.000Z`, `doing` `null`, `last_response` `{"text": "Scoring run 14 against the held-out set.\n\nPrecision is up on the long prompts.", "format": "markdown", "at": "2026-11-07T22:19:58.000Z", "truncated": false}`; for `1a2b3c4d-1794000600`, `said` `Translated chapter 3.`, `said_at` `null`, `doing` `null`, `last_response` `null`; for `5e6f7a8b-1794003600`, the steward's session, which is a row of the Fleet's first screen on every device (Needs you's second), `said` `null`, `said_at` `null`, `doing` `watcher armed` (C11.9's line), `last_response` `null`. `stewards`: `"nix-steward": {"members": [{"name": "nix-1", "host": "hera", "harness": "claude"}, {"name": "ares-1", "host": "andoria-08", "harness": "claude"}], "decisions": [<C3.7's D-7, its date moved>, {"decision": "D-6", "at": "2026-11-07T19:05:00.000Z", "q_id": null, "letter": null, "option": "hold the rollout until Monday", "by": "default", "who": "steward default after 30 min"}], "digest": {"text": "# Digest\n\n- nix-4 is open: pin or float.\n- Two workers idle.", "at": "2026-11-07T22:00:00.000Z", "truncated": false}}`.
- `steward-nix-ready.json`: `c17-steward.json` with both options enabled and their disabled reason `null`, its `reply` and `drop` escapes enabled, as `steward-ready.json` has them, and `display_digest` set to what `DisplayDigest.compute(for:)` gives for it.
- `fleet-basic.json`: `"fleet": "fleet-full"`; events `{"seq": 1001, "item": "c17-poll"}`, `{"seq": 1002, "item": "steward-nix-ready"}`; no messages; counts `{"unread": 2, "blocking": 2, "rest": 0, "badge": 2, "check": 0, "unreachable": {}}`; health as `dialog-basic.json`'s, with `hosts` `[{"host": "clio", "reachable": false, "since": "2026-11-07T20:14:00.000Z", "open_items": 0, "blocking_items": 0}]` and `sources` gaining `"channels": "ok", "mail_doctor": "ok", "session_output": "ok"` (its scanner's `last_pass_at` stays `2026-11-07T22:19:25.000Z`, 40 s before the fixtures' now).
- `fleet-every-word.json`: `fleet_rev` 30, `at` and `sources` as `fleet-full`'s but `channels.truncated` `true`; hosts hera (`listed` 11, `archived` 0, `mail_paused` `true`, the rest as `fleet-full`'s) and clio (as `fleet-full`'s); `topics` `[]`; conductors, one: `{"name": "quiet-steward", "role": "steward", "session_id": null, "title": null, "host": null, "topic": "quiet", "text_version": null, "text_ok": null, "answers_enabled": false, "running": false, "chat_id": null, "steward": {"status": null, "stale": false, "paused_since": null, "open_questions": [], "purpose": null}}`; sessions, in this order, each with every key of C3.7's Session, `tool` `claude`, `group` `my-sessions`, `positron` `false`, `open_items` `[]`, `chat_id` `null`, `as_of` its host's, the nth's id `e000000n-1794100000` in hex and `last_activity_at` n minutes before `2026-11-07T22:19:00.000Z`:

| n | host | `title` | `status` | `reason.code` | `reason.text` | `role`, `conductor` |
|---|---|---|---|---|---|---|
| 1 | hera | `w-needs` | `needs_you` | `menu_open` | `menu open, not yet in the inbox` | |
| 2 | hera | `w-error` | `error` | `auth_failed` | `authentication failed` | |
| 3 | hera | `w-limited` | `limited` | `usage_limit` | `usage limit, resets 16:00` | |
| 4 | hera | `w-paused` | `paused` | `paused` | `paused since 21:00Z` | `steward`, `quiet-steward` |
| 5 | hera | `w-stale` | `stale` | `no_progress` | `no pane progress since 13:40` | |
| 6 | hera | `w-working` | `working` | `background_agent` | `background agent running` | |
| 7 | hera | `w-idle` | `idle` | `at_prompt_watcher` | `at its prompt; a watcher is armed` | |
| 8 | hera | `w-ops` | `idle` | `at_prompt` | `at its prompt` | `conductor`, `ops` |
| 9 | hera | `w-new` | `napping` | `napping` | `napping until 15:00` | |
| 10 | hera | `w-stopped` | `stopped` | `stopped` | `stopped` | |
| 11 | hera | `w-queued` | `stopped` | `queued` | `queued; starts when its group has room` | |
| 12 | clio | `w-far` | `unreachable` | `host_unreachable` | `clio unreachable since 12:14` | |

- `fleet-words.json`: `"fleet": "fleet-every-word"`; events `{"seq": 1001, "item": "c17-poll"}`; counts `{"unread": 1, "blocking": 1, "rest": 0, "badge": 1, "check": 0, "unreachable": {}}`; health as `fleet-basic`'s but `sources` `"channels": "unreadable", "mail_doctor": "unreadable", "session_output": "unreadable"`.

- [ ] **Step 1: Write the failing tests**

```swift
@Suite struct FleetFakeGatewayTests {
    func setup(_ fixture: String = "fleet-basic") -> (FakeGateway, GatewayClient, TestClock) {
        let clock = TestClock(), fake = FakeGateway(fixture: fixture, now: { clock.now })
        return (fake, fleetClient(fake, clock), clock)
    }
    func refusal(_ run: () async throws -> some Sendable) async -> (Int, String, String)? {
        do { _ = try await run(); return nil } catch let GatewayError.refused(status, body) {
            return (status, body.error.code, body.error.reason) } catch { return nil }
    }

    @Test func theManifestNamesItsFleetAndTheOthersServeSliceOnes() async throws {
        let (_, c, _) = setup()
        #expect(try await c.call(.fleet()) == fullFleet())
        let (_, old, _) = setup("stream-basic")
        let fleet = try await old.call(.fleet())
        #expect(fleet.sessions == nil && fleet.conductors.map(\.name) == ["director", "nix-steward"])
        let (_, words, _) = setup("fleet-words")
        #expect(try await words.call(.fleet()).sessions?.count == 12)
    }

    @Test func theManifestsItemsKeepTheirDigests() {
        for item in Fixtures.manifestItems("fleet-basic") { #expect(DisplayDigest.compute(for: item) == item.displayDigest, "\(item.id)") }
    }

    @Test func theOnScreenReadAnswersInTheRequestsOrderEachOnce() async throws {
        let (_, c, clock) = setup()
        let read = try await c.call(.sessions(ids: [FleetIDs.andoria, "ffffffff-1790000000", FleetIDs.ares, FleetIDs.andoria, FleetIDs.clio]))
        #expect(read.sessions.map(\.id) == [FleetIDs.andoria, FleetIDs.ares, FleetIDs.clio] && read.at == WireTime(date: clock.now))
        #expect(read.sessions[0].doing == "workflow: ledger-check · 3/5 · 6m12s" && read.sessions[0].asOf == WireTime(date: clock.now))
        #expect(read.sessions[1].said?.hasPrefix("I compared the two migration files.") == true && read.sessions[1].doing == nil)
        #expect(read.sessions[2].saidAt == nil && read.sessions[2].asOf == WireTime(string: "2026-11-07T20:13:02.000Z"))
        let fifty = (0..<51).map { String(format: "%08x-1794000000", $0) }
        #expect(await refusal { try await c.call(.sessions(ids: fifty)) }?.1 == "malformed")
        #expect(await refusal { try await c.call(.sessions(ids: [])) }?.2 == "Malformed request.")
        #expect(await refusal { try await c.call(.sessions(ids: ["not an id"])) }?.0 == 400)
    }

    @Test func aSessionsDetailIsItsRowAndItsLastResponse() async throws {
        let (_, c, clock) = setup()
        let detail = try await c.call(.session(id: FleetIDs.ares))
        #expect(detail.session == fullFleet().sessions?[0] && detail.at == WireTime(date: clock.now) && detail.asOf == WireTime(date: clock.now))
        #expect(detail.lastResponse?.text.contains("| (2) | rewrites the index | about 4 min |") == true)
        #expect(try await c.call(.session(id: FleetIDs.clio)).lastResponse == nil)
        // A session on a host that is not reachable is as of its last listing, as its on-screen read is.
        #expect(try await c.call(.session(id: FleetIDs.clio)).asOf == WireTime(string: "2026-11-07T20:13:02.000Z"))
        #expect(try await c.call(.session(id: FleetIDs.steward)).doing == "watcher armed")
        let gone = await refusal { try await c.call(.session(id: "ffffffff-1790000000")) }
        #expect(gone?.0 == 404 && gone?.1 == "session_not_listed" && gone?.2 == "Session not listed.")
    }

    @Test func aStewardsDetailServesItsDigestOnlyOnRequest() async throws {
        let (fake, c, _) = setup()
        let detail = try await c.call(.steward(name: "nix-steward"))
        #expect(detail.conductor == fullFleet().conductors[1] && detail.members.map(\.name) == ["nix-1", "ares-1"])
        #expect(detail.decisions.map(\.decision) == ["D-7", "D-6"] && detail.decisions[1].by == .steward && detail.digest == nil)
        #expect(try await c.call(.steward(name: "nix-steward", digest: true)).digest?.text.hasPrefix("# Digest") == true)
        let none = await refusal { try await c.call(.steward(name: "director")) }
        #expect(none?.0 == 404 && none?.1 == "not_a_steward" && none?.2 == "No such steward.")
        #expect(fake.requests.filter { $0.path == "/v1/stewards/nix-steward" }.map(\.query) == ["", "digest=1"])
        let other = Endpoint<StewardDetail>(method: "GET", path: "/v1/stewards/nix-steward", query: [QueryItem("digest", "yes")],
                                            body: nil, signWith: .sig, idempotent: true, journal: nil)
        #expect(await refusal { try await c.call(other) }?.1 == "malformed")
    }

    /// §7.8, C3.4: a chat opens with any session the fleet lists, a Positron session's marked so.
    @Test func aChatOpensWithAnySessionOfTheFleet() async throws {
        let (_, c, _) = setup()
        #expect(try await c.call(.openChat(session: FleetIDs.andoria)).chatId == "chat:\(FleetIDs.andoria)")
        let opened = try await c.call(.openChat(session: FleetIDs.positron))
        let chat = try await c.call(.item(id: opened.chatId)).item
        #expect(opened.created && chat.positron && chat.asker.host == "hera")
    }

    /// C3.7 "An older gateway": the three reads are no routes of its.
    @Test func anOlderGatewayAnswersTheThreeReadsNotFound() async {
        let (_, c, _) = setup("stream-basic")
        #expect(await refusal { try await c.call(.sessions(ids: [FleetIDs.ares])) }?.1 == "not_found")
        #expect(await refusal { try await c.call(.session(id: FleetIDs.ares)) }?.2 == "Item not found.")
        #expect(await refusal { try await c.call(.steward(name: "nix-steward")) }?.1 == "not_found")
    }

    /// C2.4: a fleet frame has no id and carries its revision and the clock alone.
    @Test(.timeLimit(.minutes(1))) func aFleetFrameCarriesItsRevisionAndNoId() async throws {
        let (fake, c, _) = setup()
        let stream = try await c.lines(.stream(after: 1002))
        var lines = stream.makeAsyncIterator()
        func take(_ n: Int) async throws -> [String] {
            var taken: [String] = []
            while taken.count < n, let line = try await lines.next() { taken.append(line) }
            return taken
        }
        // Nothing to replay after the manifest's head: a `counts` frame and a `health` frame, three lines each.
        let replay = try await take(6)
        #expect(replay.filter { $0.hasPrefix("event: ") } == ["event: counts", "event: health"])
        fake.setFleet(String(decoding: Fixtures.data("fleet-full"), as: UTF8.self)
            .replacingOccurrences(of: #""fleet_rev": 12"#, with: #""fleet_rev": 13"#))
        fake.emitFleetFrame()
        // The frame's three lines, with no `id:` among them; its keys sorted, as the fake writes every event's data.
        #expect(try await take(3) == ["event: fleet", #"data: {"at":"2026-11-07T22:20:05.000Z","fleet_rev":13}"#, ""])
        #expect(try await c.call(.fleet()).fleetRev == 13)
    }
}
```

- [ ] **Step 2: Run** `swift test --package-path app/AgentInboxCore --filter FleetFakeGatewayTests`. Expected: FAIL, `Fixtures: fleet-basic.json is not in the AgentInboxFixtures bundle`.

- [ ] **Step 3: Implement.** The gateway keeps the served snapshot as a `JSONValue` read from the manifest's file; `conductors` (:1655) reads it, so that `POST /v1/chats`, Digest and the catalog go on from the fleet served. The three routes come before `v1/sessions/*/pane`'s neighbours in `route(_:)` and are guarded by the snapshot having `sessions`. Make the named edit to `FakeGatewayContractTests`.

- [ ] **Step 4: Run** the suite, then `swift test --package-path app/AgentInboxCore`. Expected: PASS, the one named edit the only change to an existing suite.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInboxCore/Sources/AgentInboxFixtures app/AgentInboxCore/Tests/AgentInboxCoreTests/FleetTestSupport.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/FleetFakeGatewayTests.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/FakeGatewayContractTests.swift
git commit -S -m "app: the fake gateway serves C3.7's fleet, its reads and its frame"
```

---

### Task 3: The dashboard's lines and what a row shows

**As built after the fix wave** (the whole-branch review of the app's dashboard; written at the integration, the task's text below left as the record of what was planned). `FleetRow` gains `lastAsOf: String?`; the conductor's row is `ConductorRow.make(conductor:session:host:sources:scannerLastPassAt:clock:older:timeZone:)`; a host's section is `FleetSections.HostSection { name: String; host: FleetHost?; sessions; stopped }`; and there are `FleetGrey.heldIsGrey(readAt:at:)`, `FleetModel.host(_:)` and `Endpoint.firstLANWait`.

**Files:**
- Create: `app/AgentInboxCore/Sources/AgentInboxCore/Side/FleetPresentation.swift`
- Modify: `Lines.swift` (a new section `// MARK: Phase 2B: the dashboard` at its end), `Stream/Ages.swift:14-58`
- Test: `Tests/AgentInboxCoreTests/FleetLinesTests.swift` (new), `Tests/AgentInboxCoreTests/FleetPresentationTests.swift` (new)

**Interfaces:**
- Consumes: Task 1's types; `Lines.asOf(_:)`, `Lines.hm(_:_:)`, `Lines.hosts` (`"Hosts"`, the health view's heading, `Lines.swift:823`) and `Lines.chatAction` (`"Chat"`, `Lines.swift:1177`), which exist and are not declared again, `Lines.hostUnreachable(_:age:)`, `Lines.scannerSilent(minutes:)`, `Lines.conductor(role:host:running:)`, `FreshnessLine.kindedSegments(…)` (its first segment), `Health`, `ConnectionState`.
- Produces:
  - `Ages.short(seconds: Int) -> String` (`now` below 60, else `{n}m`, `{n}h`, `{n}d`), `Ages.within(seconds: Int) -> String` (`{n} s` below 60, else as `short`), `Ages.spoken(seconds: Int) -> String`; the three existing functions call them, their results unchanged.
  - The `Lines` members of Appendix A, by the names it gives.
  - `public struct FleetClock: Equatable, Sendable { public let at: WireTime; public let readAt: Date; public let now: Date; public init(at:readAt:now:); public var ran: TimeInterval; public func seconds(since moment: WireTime) -> Int; public var old: Bool }`: `ran` is `max(0, now - readAt)`; `seconds(since:)` is `at` less `moment` in whole seconds plus `ran`, never negative; `old` is `ran > 90`.
  - `public enum FleetGrey { public static func isGrey(asOf: WireTime?, periodS: Int, at: WireTime) -> Bool; public static func readIsGrey(asOf: WireTime?, at: WireTime) -> Bool }`: the first `true` for `nil` and when `at` is more than `3 * periodS` s after `asOf`; the second when `at` is more than 180 s after `asOf`, `false` for `nil`.
  - `public struct FleetRow: Equatable, Sendable, Identifiable { public let id: String; public let word: String?; public let title: String; public let host: String; public let reason: String; public let roleMark: String?; public let last: String?; public let lastGrey: Bool; public let age: String?; public let asOf: String?; public let grey: Bool; public let accessibilityLabel: String; public static func make(session: FleetSession, host: FleetHost?, read: SessionRead?, readAt: WireTime?, clock: FleetClock, timeZone: TimeZone) -> FleetRow }`. `title` is the session's title, the session's id when it has none. `grey` is `clock.old`, or `FleetGrey.isGrey` of the session's `asOf` against its host's `periodS` (60 when the host is not listed); `asOf` is `as of {HH:MM}` of the session's `asOf` while grey, `nil` when that is `nil`. `last` is C3.7's rule over `read`; `lastGrey` is `grey` for a doing line, and for a said line `clock.old` or `FleetGrey.readIsGrey(asOf: read.asOf, at: readAt)`.
  - `public struct ConductorRow: Equatable, Sendable, Identifiable { public let id: String; public let name: String; public let topic: String?; public let word: String?; public let reason: String?; public let line: String; public let asOf: String?; public let grey: Bool; public let sessionId: String?; public let isSteward: Bool; public let accessibilityLabel: String; public static func make(conductor: Conductor, session: FleetSession?, sources: FleetSources?, scannerLastPassAt: WireTime?, clock: FleetClock, older: Bool, timeZone: TimeZone) -> ConductorRow }`. With `older`, `line` is `Lines.conductor(role:host:running:)` and there is no word. Else: with `sessionId` `nil`, `not running` and no word; for a steward, `no STATUS` while its `status` is `nil`, else the steward's line, `doorbell missing` joined after ` · ` when `doorbell` is exactly `missing`; for the director, `Lines.directorLine(running:lastScan:)`, `lastScan` `Ages.within(seconds: clock.seconds(since: scannerLastPassAt))`, `nil` without one. A steward's last post is `Ages.within(seconds: clock.seconds(since: lastPostAt))`. Neither is counted from the device's clock against hera's stamp: `FleetClock.seconds(since:)` counts from the snapshot's `at` (Review Focus 1). `grey` follows `sources.stewards` for a steward and `sources.conductors` for the director, or `clock.old`.
  - `public struct TopicRow: Equatable, Sendable, Identifiable { public let id: String; public let name: String; public let line: String; public let asOf: String?; public let grey: Bool; public let steward: String?; public let accessibilityLabel: String; public static func make(topic: FleetTopic, sources: FleetSources?, clock: FleetClock, timeZone: TimeZone) -> TopicRow }`
  - `public enum HostLine { public static func make(_ host: FleetHost, timeZone: TimeZone) -> String? }`: `unreachable since {time}` from `since` while not reachable, `{n} archived` while above 0, joined by ` · `; `nil` when neither.
  - `public enum FleetHeader { public static func segments(connection: ConnectionState, refusal: String?, snapshot: FleetResponse?, health: Health?, clock: FleetClock?, timeZone: TimeZone, now: Date) -> [String] }`: C10.2's order. The first is the freshness line's first segment. Then, only while `snapshot?.sessions` is not `nil`: `as of {time}` from the snapshot's `at` while `clock.old`; the scanner's segment from `health.scanner.silentS` of 300 or more; `{host} {n}` for the snapshot's first host; `remotes {n}` while there is a second host; `{host} unreachable {age}` for each host not reachable, `{age}` `Ages.short(seconds: clock.seconds(since: host.since))`; `mail paused on {host}` for a host whose `mailPaused` is `true`; then the failure line of each of `channels`, `mail_doctor`, `session_output`, in that order, whose `health.sources` value is `unreadable`.

- [ ] **Step 1: Write the failing tests**

```swift
@Suite struct FleetLinesTests {
    @Test func theNineWordsAreC38s() {
        #expect(FleetStatus.precedence.map(Lines.fleetWord) == ["Unreachable", "Needs you", "Error", "Limited", "Paused", "Stale", "Working", "Idle", "Stopped"])
        #expect(Lines.fleetWord("napping") == nil)
    }
    @Test func agesAreC1110s() {
        #expect([0, 59, 60, 3599, 3600, 86_399, 86_400].map(Ages.short(seconds:)) == ["now", "now", "1m", "59m", "1h", "23h", "1d"])
        #expect([0, 40, 59, 60, 7200].map(Ages.within(seconds:)) == ["0 s", "40 s", "59 s", "1m", "2h"])
        #expect(Ages.spoken(seconds: 715) == "11 minutes ago" && Ages.spoken(seconds: 30) == "now")
    }
    @Test func theHeadersAndTheSectionsLines() {
        #expect(Lines.fleetHostCount("hera", 43) == "hera 43" && Lines.fleetRemotes(13) == "remotes 13")
        #expect(Lines.mailPaused(on: "hera") == "mail paused on hera")
        #expect(Lines.fleetSourceFailed("channels") == "Topics unreadable: agent-mail channels failed")
        #expect(Lines.fleetSourceFailed("mail_doctor") == "Mail pause unknown: agent-mail doctor failed")
        #expect(Lines.fleetSourceFailed("session_output") == "Last responses unreadable: agent-deck session output failed")
        #expect(Lines.fleetSourceFailed("catalog") == nil)
        #expect(Lines.needsYou(3) == "Needs you 3" && Lines.stewardsAndConductors == "Stewards and conductors" && Lines.topics == "Topics")
        #expect(Lines.sessionsOn("hera") == "Sessions · hera" && Lines.archived(2) == "2 archived")
        #expect(Lines.hostUnreachableSince("12:14") == "unreachable since 12:14" && Lines.stoppedGroup(21) == "Stopped 21 ›")
        #expect([Lines.needsYouEntry, Lines.hosts, Lines.status, Lines.sortHost, Lines.sortLastActivity] == ["Needs you", "Hosts", "Status", "Host", "Last activity"])
    }
    @Test func theRowsLines() {
        #expect(Lines.doing("workflow: ledger-check · 3/5 · 6m12s") == "doing: workflow: ledger-check · 3/5 · 6m12s")
        #expect(Lines.said("Pushed a59751f", at: "14:02") == #"said 14:02 "Pushed a59751f""# && Lines.said("Pushed a59751f", at: nil) == #"said "Pushed a59751f""#)
        #expect([FleetRole.director, .steward, .conductor].map(Lines.roleMark) == ["director", "steward", "conductor"])
        #expect(Lines.plus("nix-config") == "+nix-config")
        #expect(Lines.stewardLine(tick: 15, open: 6, active: 2, lastPost: "20m") == "tick 15 · open 6 · active 2 · last post 20m ago")
        #expect(Lines.stewardLine(tick: 15, open: 6, active: 2, lastPost: nil) == "tick 15 · open 6 · active 2 · last post none")
        #expect([Lines.doorbellMissing, Lines.noStatus, Lines.notRunning] == ["doorbell missing", "no STATUS", "not running"])
        #expect(Lines.directorLine(running: true, lastScan: "40 s") == "running · last scan 40 s ago")
        #expect(Lines.directorLine(running: true, lastScan: nil) == "running" && Lines.directorLine(running: false, lastScan: "40 s") == "not running")
        #expect(Lines.posts(12) == "12 posts in 7 days" && Lines.posts(1) == "1 post in 7 days")
        #expect(Lines.lastPost("18:48Z") == "last 18:48Z" && Lines.lastPost(nil) == "last post none")
        #expect(Lines.members(3) == "3 members" && Lines.members(1) == "1 member" && Lines.topicsCut == "Topics cut at 8 KB")
        #expect(Lines.hmZ(WireTime(string: "2026-11-07T18:48:03.000Z")!.date) == "18:48Z")
    }
    @Test func theDetailsLines() {
        #expect([Lines.purpose, Lines.subscribersListed, Lines.noSteward] == ["Purpose", "Subscribers listed", "No steward"])
        #expect(Lines.stewardNamed("nix-steward") == "Steward nix-steward")
        #expect(Lines.lastResponse(at: "14:08") == "Last response 14:08" && Lines.lastResponse(at: nil) == "Last response")
        #expect([Lines.noLastResponse, Lines.lastResponseCut, Lines.doingHeading, Lines.openItems, Lines.chatAction]
            == ["No last response", "Last response cut at 64 KB", "Doing", "Open items", "Chat"])
        #expect([Lines.membersHeading, Lines.openQuestions, Lines.decisions, Lines.readDigest, Lines.noDigest, Lines.digestCut]
            == ["Members", "Open questions", "Decisions", "Read DIGEST.md", "No DIGEST.md", "DIGEST.md cut at 32 KB"])
        #expect(Lines.member(name: "nix-1", host: "hera", harness: "claude") == "nix-1 · hera · claude")
        func line(_ by: DecisionBy, q: String? = "nix-4", letter: String? = "A") -> String {
            Lines.decision("D-7", at: "21:40Z", qId: q, letter: letter, by: by, who: "ares-1, by mail")
        }
        #expect(line(.john) == "D-7 21:40Z · nix-4 A · by John" && line(.steward) == "D-7 21:40Z · nix-4 A · by steward default")
        #expect(line(.worker) == "D-7 21:40Z · nix-4 A · by a worker" && line(.other) == "D-7 21:40Z · nix-4 A · by ares-1, by mail")
        #expect(line("committee") == line(.other) && line(.john, q: nil, letter: nil) == "D-7 21:40Z · by John")
        #expect(line(.john, letter: nil) == "D-7 21:40Z · nix-4 · by John" && Lines.sessions == "Sessions")
    }
}

@Suite struct FleetPresentationTests {
    let fleet = fullFleet()
    func clock(ran: TimeInterval = 0, deviceOff: TimeInterval = 0) -> FleetClock {
        let read = fleetT0 + deviceOff
        return FleetClock(at: fleet.at, readAt: read, now: read + ran)
    }
    func row(_ index: Int, read: SessionRead? = nil, readAt: WireTime? = nil, clock c: FleetClock? = nil, edit: (inout FleetSession) -> Void = { _ in }) -> FleetRow {
        var s = fleet.sessions![index]; edit(&s)
        return FleetRow.make(session: s, host: fleet.hosts!.first { $0.host == s.host }, read: read, readAt: readAt,
                             clock: c ?? clock(), timeZone: losAngeles)
    }
    func t(_ s: String) -> WireTime { WireTime(string: s)! }

    @Test func greyIsMoreThanThreePeriodsOrNoRead() {
        let at = t("2026-11-07T22:20:05.000Z")
        #expect(!FleetGrey.isGrey(asOf: t("2026-11-07T22:19:35.000Z"), periodS: 10, at: at))
        #expect(FleetGrey.isGrey(asOf: t("2026-11-07T22:19:34.000Z"), periodS: 10, at: at))
        #expect(!FleetGrey.isGrey(asOf: t("2026-11-07T22:17:05.000Z"), periodS: 60, at: at))
        #expect(FleetGrey.isGrey(asOf: t("2026-11-07T22:17:04.000Z"), periodS: 60, at: at) && FleetGrey.isGrey(asOf: nil, periodS: 10, at: at))
        #expect(!FleetGrey.readIsGrey(asOf: t("2026-11-07T22:17:05.000Z"), at: at) && FleetGrey.readIsGrey(asOf: t("2026-11-07T22:17:04.000Z"), at: at))
        #expect(!FleetGrey.readIsGrey(asOf: nil, at: at))
    }

    @Test func aRowShowsItsWordReasonAgeAndLastLine() {
        let said = SessionRead(id: FleetIDs.ares, said: "I compared the two migration files.", saidAt: t("2026-11-07T22:08:09.000Z"),
                               doing: nil, asOf: t("2026-11-07T22:20:05.000Z"))
        let ares = row(0, read: said, readAt: fleet.at)
        #expect(ares.word == "Needs you" && ares.title == "ares-pipeline" && ares.host == "hera" && ares.reason == "1 waiting on you")
        #expect(ares.age == "11m" && ares.last == #"said 14:08 "I compared the two migration files.""# && !ares.grey && !ares.lastGrey && ares.asOf == nil)
        #expect(ares.accessibilityLabel == #"Needs you, ares-pipeline, on hera, 1 waiting on you, 11 minutes ago. said 14:08 "I compared the two migration files.""#)
        let doing = SessionRead(id: FleetIDs.andoria, said: "Pushed a59751f", saidAt: nil, doing: "workflow: ledger-check · 3/5 · 6m12s", asOf: fleet.at)
        #expect(row(4, read: doing, readAt: fleet.at).last == "doing: workflow: ledger-check · 3/5 · 6m12s" && row(4).age == "1m" && row(4).last == nil)
        #expect(row(1).title == "positron-eval-harness" && row(1).age == "now" && row(2).roleMark == "director" && row(3).roleMark == "steward")
        let far = SessionRead(id: FleetIDs.clio, said: "Translated chapter 3.", saidAt: nil, doing: nil, asOf: t("2026-11-07T20:13:02.000Z"))
        let clio = row(5, read: far, readAt: fleet.at)
        #expect(clio.word == "Unreachable" && clio.reason == "clio unreachable since 12:14" && clio.grey && clio.asOf == "as of 12:13")
        #expect(clio.age == "2h" && clio.last == #"said "Translated chapter 3.""# && clio.lastGrey)
        #expect(clio.accessibilityLabel == #"Unreachable, pi-translate, on clio, clio unreachable since 12:14, 2 hours ago. said "Translated chapter 3.". as of 12:13"#)
        #expect(row(0) { $0.asOf = nil }.grey && row(0) { $0.asOf = nil }.asOf == nil && row(0) { $0.lastActivityAt = nil }.age == nil)
        #expect(row(0) { $0.title = nil }.title == FleetIDs.ares)
    }

    /// Review Focus 4.
    @Test func aStatusThisBuildDoesNotKnowShowsItsReasonAlone() {
        let odd = row(0) { $0.status = "napping"; $0.reason = FleetReason(code: "napping", text: "napping until 15:00") }
        #expect(odd.word == nil && odd.reason == "napping until 15:00")
        #expect(odd.accessibilityLabel == "ares-pipeline, on hera, napping until 15:00, 11 minutes ago")
    }

    /// Review Focus 1: hours of difference between the two clocks change nothing; only the device's own run counts.
    @Test func aDeviceClockHoursOffNeitherGreysNorAges() {
        for off in [-5 * 3600.0, 0, 9 * 3600.0] {
            let c = clock(deviceOff: off), ares = row(0, clock: c)
            #expect(!ares.grey && ares.age == "11m", "\(off)")
            #expect(row(0, clock: clock(ran: 120, deviceOff: off)).age == "13m")
            // The director's last scan and a steward's last post are hera's stamps against the snapshot's `at`, too.
            let scan = WireTime(string: "2026-11-07T22:19:25.000Z")
            #expect(ConductorRow.make(conductor: fleet.conductors[0], session: fleet.sessions![2], sources: fleet.sources, scannerLastPassAt: scan,
                                      clock: c, older: false, timeZone: losAngeles).line == "running · last scan 40 s ago", "\(off)")
            #expect(ConductorRow.make(conductor: fleet.conductors[1], session: fleet.sessions![3], sources: fleet.sources, scannerLastPassAt: scan,
                                      clock: c, older: false, timeZone: losAngeles).line == "tick 15 · open 6 · active 2 · last post 19m ago", "\(off)")
        }
        let back = FleetClock(at: fleet.at, readAt: fleetT0, now: fleetT0 - 600)   // the clock set back while the Fleet is open
        #expect(back.ran == 0 && !back.old && row(0, clock: back).age == "11m")
    }

    /// Review Focus 2.
    @Test func aSnapshotReadNinetySecondsAgoGreysEverything() {
        #expect(!clock(ran: 90).old && clock(ran: 91).old)
        let old = clock(ran: 91)
        #expect(row(0, clock: old).grey && row(0, clock: old).asOf == "as of 14:20")
        let header = FleetHeader.segments(connection: .live(lastHeard: fleetT0 + 91), refusal: nil, snapshot: fleet, health: nil,
                                          clock: old, timeZone: losAngeles, now: fleetT0 + 91)
        #expect(header == ["Live · synced 0 s ago", "as of 14:20", "hera 4", "remotes 2", "clio unreachable 2h"])
    }

    @Test func theHeaderIsC102s() {
        var health = Fixtures.streamBasicHealth
        func header(_ snapshot: FleetResponse?, _ health: Health?) -> [String] {
            FleetHeader.segments(connection: .live(lastHeard: fleetT0), refusal: nil, snapshot: snapshot, health: health,
                                 clock: clock(), timeZone: losAngeles, now: fleetT0)
        }
        #expect(header(fleet, nil) == ["Live · synced 0 s ago", "hera 4", "remotes 2", "clio unreachable 2h"])
        health.scanner?.silentS = 420
        health.sources = ["channels": "unreadable", "mail_doctor": "unreadable", "session_output": "unreadable", "catalog": "unreadable", "stewards": "stale"]
        var paused = fleet; paused.hosts![0].mailPaused = true
        #expect(header(paused, health) == ["Live · synced 0 s ago", "Scanner silent 7 min: the stream may be incomplete", "hera 4", "remotes 2",
            "clio unreachable 2h", "mail paused on hera", "Topics unreadable: agent-mail channels failed",
            "Mail pause unknown: agent-mail doctor failed", "Last responses unreadable: agent-deck session output failed"])
        var alone = fleet; alone.hosts = [fleet.hosts![0]]
        #expect(header(alone, nil) == ["Live · synced 0 s ago", "hera 4"])
        let older = FleetResponse(fleetRev: 1, at: fleet.at, conductors: fleet.conductors)
        #expect(header(older, health) == ["Live · synced 0 s ago"] && header(nil, health) == ["Live · synced 0 s ago"])
        #expect(FleetHeader.segments(connection: .offline(lastSynced: nil), refusal: "This device was revoked.", snapshot: fleet, health: nil,
                                     clock: clock(), timeZone: losAngeles, now: fleetT0).first == "This device was revoked.")
    }

    @Test func aConductorsRowIsItsSessionsWordAndItsOwnLine() {
        func make(_ c: Conductor, _ s: FleetSession?, older: Bool = false, scan: WireTime? = WireTime(string: "2026-11-07T22:19:25.000Z")) -> ConductorRow {
            ConductorRow.make(conductor: c, session: s, sources: fleet.sources, scannerLastPassAt: scan, clock: clock(), older: older, timeZone: losAngeles)
        }
        let steward = make(fleet.conductors[1], fleet.sessions![3])
        #expect(steward.name == "nix-steward" && steward.topic == "+nix-config" && steward.word == "Needs you" && steward.reason == "1 waiting on you")
        #expect(steward.line == "tick 15 · open 6 · active 2 · last post 19m ago" && steward.isSteward && !steward.grey)
        #expect(steward.accessibilityLabel == "nix-steward, +nix-config, Needs you, 1 waiting on you. tick 15 · open 6 · active 2 · last post 19m ago")
        let director = make(fleet.conductors[0], fleet.sessions![2])
        #expect(director.word == "Idle" && director.reason == "at its prompt" && director.line == "running · last scan 40 s ago" && director.topic == nil)
        #expect(make(fleet.conductors[0], fleet.sessions![2], scan: nil).line == "running")
        var c = fleet.conductors[1]
        c.steward?.status?.doorbell = "missing"; #expect(make(c, nil).line == "tick 15 · open 6 · active 2 · last post 19m ago · doorbell missing")
        c.steward?.status?.doorbell = "silenced"; c.steward?.status?.lastPostAt = nil
        #expect(make(c, nil).line == "tick 15 · open 6 · active 2 · last post none")
        c.steward?.status = nil; #expect(make(c, nil).line == "no STATUS")
        c.sessionId = nil
        #expect(make(c, nil).line == "not running" && make(c, nil).word == nil && make(c, nil).accessibilityLabel == "nix-steward, +nix-config. not running")
        #expect(make(fleet.conductors[0], nil, older: true).line == "director · hera · running" && make(fleet.conductors[0], nil, older: true).word == nil)
    }

    @Test func aTopicsRowAndAHostsLine() {
        func make(_ topic: FleetTopic) -> TopicRow { TopicRow.make(topic: topic, sources: fleet.sources, clock: clock(), timeZone: losAngeles) }
        #expect(make(fleet.topics![1]).name == "+nix-config" && make(fleet.topics![1]).line == "12 posts in 7 days · last 18:48Z · 3 members")
        #expect(make(fleet.topics![0]).line == "3 posts in 7 days · last 17:02Z · 0 members" && make(fleet.topics![1]).steward == "nix-steward")
        var quiet = fleet.topics![0]; quiet.posts7d = 1; quiet.lastPostAt = nil; quiet.subscribers = ["nix-1"]
        #expect(make(quiet).line == "1 post in 7 days · last post none · 1 member")
        #expect(make(fleet.topics![1]).accessibilityLabel == "+nix-config. 12 posts in 7 days · last 18:48Z · 3 members")
        #expect(HostLine.make(fleet.hosts![0], timeZone: losAngeles) == "2 archived" && HostLine.make(fleet.hosts![1], timeZone: losAngeles) == nil)
        var clio = fleet.hosts![2]; #expect(HostLine.make(clio, timeZone: losAngeles) == "unreachable since 12:14")
        clio.archived = 1; #expect(HostLine.make(clio, timeZone: losAngeles) == "unreachable since 12:14 · 1 archived")
    }
}
```

- [ ] **Step 2: Run** `swift test --package-path app/AgentInboxCore --filter 'FleetLinesTests|FleetPresentationTests'`. Expected: FAIL, `type 'Lines' has no member 'fleetWord'`.

- [ ] **Step 3: Implement** the Produces block. The spoken labels are `Lines.fleetRowSpoken(word:title:host:reason:role:age:after:)`, `Lines.conductorRowSpoken(name:topic:word:reason:line:)` and `Lines.topicRowSpoken(name:line:)`, in the forms the tests pin: the row's parts joined by `, `, a missing part left out, then each of `after` (the last line, then `as of {time}`) after `. `. `Lines.decision` reads a `by` this build does not list as `other`.

- [ ] **Step 4: Run** the two suites, then `swift test --package-path app/AgentInboxCore`. Expected: PASS; no existing suite changes (`Ages`' three spellings read as before).

- [ ] **Step 5: Commit**

```bash
git add app/AgentInboxCore/Sources/AgentInboxCore/Lines.swift app/AgentInboxCore/Sources/AgentInboxCore/Stream/Ages.swift \
  app/AgentInboxCore/Sources/AgentInboxCore/Side/FleetPresentation.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/FleetLinesTests.swift app/AgentInboxCore/Tests/AgentInboxCoreTests/FleetPresentationTests.swift
git commit -S -m "app: the dashboard's lines, ages and grey, and what each row shows"
```

---

### Task 4: FleetModel: the snapshot in memory, its reads and its sections

**As built after the fix wave** (the whole-branch review of the app's dashboard; written at the integration, the task's text below left as the record of what was planned). `ticks` moves at each `clockMoved()`, which `InboxApp.tick()` calls every second whatever read is on its way; `readDue(now:)` is the reading and alone waits behind `fleetTicking`; `tick(now:)` is the two together. The pinned test is now `theTicksReadAQuietFleetAndASlowReadHoldsUpNoTickAndNotTheFleetsClock`.

**Files:**
- Create: `app/AgentInboxCore/Sources/AgentInboxCore/Side/FleetSections.swift`, `app/AgentInboxCore/Sources/AgentInboxCore/Side/FleetModel.swift`
- Test: `Tests/AgentInboxCoreTests/FleetSectionsTests.swift` (new), `Tests/AgentInboxCoreTests/FleetModelContractTests.swift` (new); `FleetTestSupport.swift` gains `@MainActor func fleetModel(_ t: any HTTPTransport, _ clock: TestClock, mayRead: @escaping @MainActor () -> Bool = { true }) -> FleetModel`, whose offline line is `"Offline"`.

**Interfaces:**
- Consumes: Task 1's types and `Endpoint.fleet()`; Task 3's `FleetClock`; `SessionChat.open(session:client:offlineLine:)`; `Lines.chatUnavailable`.
- Produces:
  - `public struct FleetSections: Equatable, Sendable { public struct HostSection: Equatable, Sendable { public let host: FleetHost; public let sessions: [FleetSession]; public let stopped: [FleetSession] }; public let needsYou: [FleetSession]; public let conductors: [Conductor]; public let topics: [FleetTopic]; public let hosts: [HostSection]; public static func make(_ snapshot: FleetResponse) -> FleetSections; public var others: [FleetSession]; public func matching(_ query: String) -> FleetSections }`. `make` follows the Global Constraints' sections; a session whose `lastActivityAt` is `nil` comes last in Needs you; a host's section is there even with no session; an older gateway's snapshot gives the conductors alone. `others` is every host's `sessions` then `stopped`, in the hosts' order. `matching` keeps what contains the query, whatever its case: a session by its title, its host and its word (`Lines.fleetWord`); a conductor by its name and its topic; a topic by its channel. A host's section with no match is left out. An empty query keeps everything, the hosts with no session among it.
  - `public enum FleetSort: String, CaseIterable, Sendable { case host, status, lastActivity; public func sorted(_ sessions: [FleetSession], hosts: [FleetHost]) -> [FleetSession] }`: `host` keeps the given order; `status` is `FleetStatus.precedence`'s order, a status outside it after `idle` and before `stopped`, ties in the given order; `lastActivity` is newest first, `nil` last.
  - `public enum FleetShown: Hashable, Sendable { case fleet, session(String), steward(String), topic(String) }`
  - `@MainActor @Observable public final class FleetModel`:
    - `public init(client: GatewayClient, now: @escaping @Sendable () -> Date, offlineLine: @escaping @MainActor () -> String, mayRead: @escaping @MainActor () -> Bool)`
    - `public private(set) var snapshot: FleetResponse?`, `public private(set) var readAt: Date?` (the device's clock when `snapshot` was read), `public private(set) var line: String?` (hera's refusal as it stands, or the offline line; `nil` after a read that worked), `public private(set) var epoch: Int` (moves at each `forget()`), `public private(set) var ticks: Int` (moves at each `tick(now:)`, so that a view that reads it follows the clock)
    - `public var isEmpty: Bool` (nothing of the fleet in memory), `public var servesSessions: Bool` (`snapshot?.sessions != nil`), `public var showing: Bool`, `public func isShown(_ what: FleetShown) -> Bool`
    - `public func show(_ what: FleetShown) async` (counts the view, then reads the snapshot), `public func hide(_ what: FleetShown)`
    - `public func refresh() async` (one `GET /v1/fleet`; a call while one is on its way waits for it and reads once more after, never two at once)
    - `public func frame(_ frame: FleetFrame) async`, `public func cameToFront() async`, `public func reconnected() async`, `public func tick(now: Date) async`: each reads only while `showing`; `frame` only when `frame.fleetRev != snapshot?.fleetRev`; `tick` when 30 s have passed since the last read began. A `now` earlier than the last read's start counts as due, so that a device clock set back while the Fleet is open stops no read (C3.7: a quiet fleet neither freezes nor greys).
    - `public func forget()`: drops everything held and what is shown stays counted; a read on its way keeps nothing.
    - `public func session(_ id: String) -> FleetSession?`, `public func conductor(_ name: String) -> Conductor?`, `public func topic(_ channel: String) -> FleetTopic?`, `public func clock(now: Date) -> FleetClock?`
    - `public func openChat(session: String?) async -> String?`: `SessionChat.open`, the reason in `line`; `Lines.chatUnavailable` and no call for `nil`.
  - No read begins while `mayRead()` is `false`. A read that fails leaves the snapshot as it was.

- [ ] **Step 1: Write the failing tests**

```swift
@Suite struct FleetSectionsTests {
    func words() throws -> FleetResponse { try WireCoding.decoder.decode(FleetResponse.self, from: Fixtures.data("fleet-every-word")) }

    @Test func theSectionsAreC37s() throws {
        let s = FleetSections.make(fullFleet())
        #expect(s.needsYou.map(\.id) == [FleetIDs.ares, FleetIDs.steward] && s.conductors.map(\.name) == ["director", "nix-steward"])
        #expect(s.topics.map(\.channel) == ["fleet", "nix-config"] && s.hosts.map(\.host.host) == ["hera", "andoria-08", "clio"])
        #expect(s.hosts.map { $0.sessions.map(\.id) } == [[FleetIDs.positron], [FleetIDs.andoria], [FleetIDs.clio]])
        let w = FleetSections.make(try words())
        #expect(w.needsYou.map(\.title) == ["w-needs"] && w.hosts[0].stopped.map(\.title) == ["w-stopped", "w-queued"])
        // A steward's session that no Conductor's session_id names stays under its host; a status this build does not know too.
        #expect(w.hosts[0].sessions.map(\.title) == ["w-error", "w-limited", "w-paused", "w-stale", "w-working", "w-idle", "w-ops", "w-new"])
        #expect(w.hosts[1].sessions.map(\.title) == ["w-far"] && w.conductors.map(\.name) == ["quiet-steward"])
        var none = fullFleet(); none.sessions![0].lastActivityAt = nil
        #expect(FleetSections.make(none).needsYou.map(\.id) == [FleetIDs.steward, FleetIDs.ares])
        let older = FleetSections.make(FleetResponse(fleetRev: 1, at: fullFleet().at, conductors: fullFleet().conductors))
        #expect(older.needsYou.isEmpty && older.topics.isEmpty && older.hosts.isEmpty && older.conductors.count == 2)
    }

    @Test func theSortsAndTheSearch() throws {
        let w = try words(), all = FleetSections.make(w).others
        #expect(FleetSort.status.sorted(all, hosts: w.hosts!).map(\.title)
            == ["w-far", "w-error", "w-limited", "w-paused", "w-stale", "w-working", "w-idle", "w-ops", "w-new", "w-stopped", "w-queued"])
        #expect(FleetSort.lastActivity.sorted(all, hosts: w.hosts!).first?.title == "w-error" && FleetSort.host.sorted(all, hosts: w.hosts!) == all)
        let found = FleetSections.make(fullFleet()).matching("NIX")
        #expect(found.conductors.map(\.name) == ["nix-steward"] && found.topics.map(\.channel) == ["nix-config"] && found.needsYou.map(\.id) == [FleetIDs.steward])
        #expect(FleetSections.make(fullFleet()).matching("working").hosts.flatMap(\.sessions).map(\.id) == [FleetIDs.positron, FleetIDs.andoria])
        #expect(FleetSections.make(fullFleet()).matching("") == FleetSections.make(fullFleet()))
    }
}

@MainActor @Suite struct FleetModelContractTests {
    func setup(_ fixture: String = "fleet-basic") -> (FakeGateway, FleetModel, TestClock) {
        let clock = TestClock(), fake = FakeGateway(fixture: fixture, now: { clock.now })
        return (fake, fleetModel(fake, clock), clock)
    }
    func reads(_ fake: FakeGateway) -> Int { fake.requests.filter { $0.path == "/v1/fleet" }.count }
    func revision(_ n: Int) -> String {
        String(decoding: Fixtures.data("fleet-full"), as: UTF8.self).replacingOccurrences(of: #""fleet_rev": 12"#, with: #""fleet_rev": \#(n)"#)
    }

    @Test func aViewThatOpensReadsTheSnapshot() async {
        let (fake, m, clock) = setup()
        #expect(m.isEmpty && !m.showing && m.clock(now: clock.now) == nil)
        await m.show(.fleet)
        #expect(reads(fake) == 1 && m.snapshot == fullFleet() && m.readAt == clock.now && m.line == nil && m.servesSessions)
        await m.show(.session(FleetIDs.ares))
        #expect(reads(fake) == 2 && m.isShown(.session(FleetIDs.ares)) && m.session(FleetIDs.ares)?.title == "ares-pipeline")
        m.hide(.fleet); m.hide(.session(FleetIDs.ares)); #expect(!m.showing && !m.isEmpty)
    }

    @Test func itReadsOnAFrameWithAnotherRevisionOnlyWhileShown() async {
        let (fake, m, clock) = setup()
        await m.frame(FleetFrame(fleetRev: 13, at: WireTime(date: clock.now)))
        #expect(reads(fake) == 0 && m.isEmpty)                       // not shown: nothing of the frame is kept
        await m.show(.fleet)
        await m.frame(FleetFrame(fleetRev: 12, at: WireTime(date: clock.now))); #expect(reads(fake) == 1)
        fake.setFleet(revision(13))
        await m.frame(FleetFrame(fleetRev: 13, at: WireTime(date: clock.now))); #expect(reads(fake) == 2 && m.snapshot?.fleetRev == 13)
    }

    /// Review Focus 2: a restart begins the count again, and a lower revision is no older snapshot.
    @Test func aLowerRevisionAfterARestartReadsAgain() async {
        let (fake, m, clock) = setup()
        await m.show(.fleet)
        fake.setFleet(revision(1))
        await m.frame(FleetFrame(fleetRev: 1, at: WireTime(date: clock.now)))
        #expect(reads(fake) == 2 && m.snapshot?.fleetRev == 1)
    }

    @Test func aQuietFleetIsReadEveryThirtySecondsAndAtTheFrontAndOnReconnection() async {
        let (fake, m, clock) = setup()
        await m.show(.fleet)
        clock.advance(29); await m.tick(now: clock.now); #expect(reads(fake) == 1 && m.ticks == 1)
        clock.advance(1); await m.tick(now: clock.now); #expect(reads(fake) == 2 && m.readAt == clock.now)
        clock.advance(29); await m.tick(now: clock.now); #expect(reads(fake) == 2)
        await m.cameToFront(); await m.reconnected(); #expect(reads(fake) == 4)
        // Review Focus 1: the device's clock set back ten minutes while the Fleet is open stops no read.
        clock.advance(-600); await m.tick(now: clock.now); #expect(reads(fake) == 5 && m.readAt == clock.now)
        clock.advance(29); await m.tick(now: clock.now); #expect(reads(fake) == 5)
        m.hide(.fleet)
        clock.advance(60); await m.tick(now: clock.now); await m.cameToFront(); await m.reconnected(); #expect(reads(fake) == 5)
    }

    @Test func aReadBegunBeforeAPurgeKeepsNothing() async throws {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now })
        let held = Holding(fake, holding: "/v1/fleet", accepting: true), m = fleetModel(held, clock)
        let showing = Task { await m.show(.fleet) }
        try await held.arrived()
        let before = m.epoch; m.forget(); #expect(m.epoch == before + 1)
        held.release(); await showing.value
        #expect(m.snapshot == nil && m.isEmpty && m.showing)
    }

    @Test func aReadThatFailsKeepsTheSnapshotAndSaysWhy() async {
        let (fake, m, _) = setup()
        await m.show(.fleet)
        fake.script("GET", "/v1/fleet", status: 503, json: #"{"error": {"code": "unavailable", "reason": "hera is restarting.", "args": {}, "retry_after_s": null}}"#)
        await m.refresh(); #expect(m.line == "hera is restarting." && m.snapshot == fullFleet())
        fake.fail(.lan, with: .notConnected, times: 1); fake.fail(.wg, with: .notConnected, times: 1)
        await m.refresh(); #expect(m.line == "Offline" && m.snapshot == fullFleet())
        await m.refresh(); #expect(m.line == nil)
    }

    /// Review Focus 5: C3.7 "An older gateway".
    @Test func anOlderGatewayShowsTheConductorsAlone() async {
        let (fake, m, _) = setup("stream-basic")
        await m.show(.fleet)
        #expect(!m.servesSessions && m.snapshot?.conductors.map(\.name) == ["director", "nix-steward"] && m.conductor("nix-steward")?.topic == "nix-config")
        // Ported from SideModelsContractTests' conductors, which Task 11b removes with ConductorsModel.
        #expect(await m.openChat(session: "0d1e2c3f-1793990000") == "chat:0d1e2c3f-1793990000" && m.line == nil)
        #expect(await m.openChat(session: nil) == nil && m.line == Lines.chatUnavailable)
        #expect(await m.openChat(session: "ffffffff-1790000000") == nil && m.line == "Chat with this session in the pane for now.")
        #expect(fake.requests.filter { $0.path == "/v1/chats" }.count == 2)
    }

    @Test func itReadsNothingWhileItMayNot() async {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now })
        let m = fleetModel(fake, clock, mayRead: { false })
        await m.show(.fleet); await m.refresh(); await m.cameToFront()
        #expect(fake.requests.isEmpty && m.isEmpty && m.showing)
    }
}
```

`Holding.arrived()` and `release(failing:)` are the helper's own (`InboxAppContractTests.swift:1650`), as `DialogAppContractTests` uses them.

- [ ] **Step 2: Run** `swift test --package-path app/AgentInboxCore --filter 'FleetSectionsTests|FleetModelContractTests'`. Expected: FAIL, `cannot find 'FleetSections' in scope`.

- [ ] **Step 3: Implement** the Produces block. `shown` is a counted set (two windows may show one screen); `refresh()` keeps one task for the read on its way and a flag for one more after it; each read notes `epoch` as it begins and keeps its reply only in that epoch.

- [ ] **Step 4: Run** the two suites, then the whole package. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInboxCore/Sources/AgentInboxCore/Side/FleetSections.swift app/AgentInboxCore/Sources/AgentInboxCore/Side/FleetModel.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/FleetSectionsTests.swift app/AgentInboxCore/Tests/AgentInboxCoreTests/FleetModelContractTests.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/FleetTestSupport.swift
git commit -S -m "app: the fleet model holds the snapshot in memory and reads it when C2.4 says"
```

---

### Task 5: The on-screen read

**Files:**
- Create: `app/AgentInboxCore/Sources/AgentInboxCore/Side/FleetVisible.swift`
- Modify: `Side/FleetModel.swift` (the rows on screen, their lines, `tick`, `forget`, `isEmpty`)
- Test: `Tests/AgentInboxCoreTests/FleetVisibleTests.swift` (new); `FleetModelContractTests.swift` gains four tests, in an extension; `FleetTestSupport.swift` gains `let fleetViewA = UUID(), fleetViewB = UUID()`, two Fleet views' names.

**Interfaces:**
- Consumes: `Endpoint.sessions(ids:)`; Task 4's `FleetModel`.
- Produces:
  - `public struct FleetVisible: Sendable { public init(); public mutating func due(visible: [String], now: Date) -> [String]?; public mutating func rateLimited(for seconds: TimeInterval, at now: Date); public mutating func reset() }`. `due` gives the first 50 of `visible`, in its order, when none has been asked yet, or when their set differs from the set last asked and 2 s have passed since the last ask, or when 30 s have passed since it; `nil` otherwise, for no row, and within the wait a 429 asked for. A device clock set back stops nothing: a `now` earlier than the last ask counts as 2 s and as 30 s passed, and a 429's wait holds only while `now` is at or after the 429's time and less than its seconds after it. Giving ids starts the pace; `nil` does not. `rateLimited` also forgets the set last asked, since that ask was not served, so the rows are asked for again once the wait is over.
  - `FleetModel.rowsShown(_ ids: [String], by view: UUID)`: the sessions whose rows are on screen in the Fleet view `view`, in screen order; `[]` when none is, which drops that view's rows alone. Two Fleet views can show at once (the iPad's content column and the Fleet's own window, Task 12), so the model keeps each view's rows; what `FleetVisible.due` is given is the views' rows in the order the views first told theirs, each id once.
  - `FleetModel.reads: [String: SessionRead]` and `FleetModel.readsAt: [String: WireTime]` (`public private(set)`): each session's line as last read, and the `at` of the read that served it.
  - `FleetModel.tick(now:)` also asks `GET /v1/sessions?ids=` when `FleetVisible.due` gives ids, `.fleet` is shown, `servesSessions` and `mayRead()` hold. A 429 waits its `retry_after_s` and changes nothing; a 404 `not_found` reads the snapshot again and shows no line; any other failure leaves the lines as they were. `forget()` drops the lines and resets the pace, and a reply begun before it keeps nothing.

- [ ] **Step 1: Write the failing tests**

```swift
@Suite struct FleetVisibleTests {
    let a = "0a1b2c3d-1794000000", b = "7f6e5d4c-1794002400", c = "1a2b3c4d-1794000600"

    @Test func itAsksWhenTheSetChangesAtMostEveryTwoSecondsAndAgainAfterThirty() {
        var v = FleetVisible(); let t = fleetT0
        #expect(v.due(visible: [], now: t) == nil)
        #expect(v.due(visible: [a, b], now: t) == [a, b])
        #expect(v.due(visible: [a, b, c], now: t + 1.9) == nil && v.due(visible: [a, b, c], now: t + 2) == [a, b, c])
        #expect(v.due(visible: [c, b, a], now: t + 10) == nil)                 // the same rows in another order
        #expect(v.due(visible: [a, b, c], now: t + 31.9) == nil && v.due(visible: [a, b, c], now: t + 32) == [a, b, c])
        #expect(v.due(visible: [], now: t + 100) == nil && v.due(visible: [a], now: t + 100) == [a])
        // Review Focus 1: a clock set back is no reason to stop asking; the pace goes on from the new time.
        #expect(v.due(visible: [a], now: t - 600) == [a] && v.due(visible: [a], now: t - 571) == nil && v.due(visible: [a], now: t - 570) == [a])
    }

    @Test func itNamesTheFirstFiftyInScreenOrderAndWaitsOutA429() {
        var v = FleetVisible(); let t = fleetT0
        let rows = (0..<60).map { String(format: "%08x-1794000000", $0) }
        #expect(v.due(visible: rows, now: t) == Array(rows.prefix(50)))
        v.rateLimited(for: 7, at: t + 30)
        #expect(v.due(visible: rows, now: t + 36.9) == nil && v.due(visible: rows, now: t + 37)?.count == 50)
        v.rateLimited(for: 7, at: t + 40)
        #expect(v.due(visible: rows, now: t - 600)?.count == 50)             // a clock set back ends a 429's wait too
        v.reset(); #expect(v.due(visible: [a], now: t + 37) == [a])
    }
}

extension FleetModelContractTests {
    func asks(_ fake: FakeGateway) -> [String] { fake.requests.filter { $0.path == "/v1/sessions" }.map(\.query) }

    @Test func theRowsOnScreenAreAskedForAndTheirLinesKept() async {
        let (fake, m, clock) = setup()
        await m.show(.fleet)
        m.rowsShown([FleetIDs.ares, FleetIDs.andoria], by: fleetViewA); await m.tick(now: clock.now)
        #expect(asks(fake) == ["ids=\(FleetIDs.ares),\(FleetIDs.andoria)"])
        #expect(m.reads[FleetIDs.andoria]?.doing == "workflow: ledger-check · 3/5 · 6m12s" && m.readsAt[FleetIDs.ares] == WireTime(date: clock.now))
        clock.advance(1); await m.tick(now: clock.now); #expect(asks(fake).count == 1)
        clock.advance(29); await m.tick(now: clock.now); #expect(asks(fake).count == 2)
        m.rowsShown([], by: fleetViewA); clock.advance(60); await m.tick(now: clock.now); #expect(asks(fake).count == 2)
        m.forget(); #expect(m.reads.isEmpty && m.readsAt.isEmpty && m.isEmpty)
    }

    /// Two Fleet views at once (the iPad's column and the Fleet's own window): each tells its own rows, they are asked for in
    /// one call, and one view's leaving drops its rows alone.
    @Test func twoViewsRowsAreAskedForTogetherAndOneViewsLeavingKeepsTheOthers() async {
        let (fake, m, clock) = setup()
        await m.show(.fleet); await m.show(.fleet)
        m.rowsShown([FleetIDs.ares, FleetIDs.andoria], by: fleetViewA)
        m.rowsShown([FleetIDs.andoria, FleetIDs.clio], by: fleetViewB)
        await m.tick(now: clock.now)
        #expect(asks(fake) == ["ids=\(FleetIDs.ares),\(FleetIDs.andoria),\(FleetIDs.clio)"])
        m.rowsShown([], by: fleetViewA); m.hide(.fleet)                     // the first view goes; the second still shows
        clock.advance(30); await m.tick(now: clock.now)
        #expect(asks(fake).count == 2 && asks(fake)[1] == "ids=\(FleetIDs.andoria),\(FleetIDs.clio)" && m.reads[FleetIDs.clio] != nil)
    }

    @Test func aPacedOrOlderGatewayChangesNothingShown() async {
        let (fake, m, clock) = setup()
        await m.show(.fleet); m.rowsShown([FleetIDs.ares], by: fleetViewA)
        fake.script("GET", "/v1/sessions", status: 429, json: #"{"error": {"code": "rate_limited", "reason": "Too many requests: wait 7 s.", "args": {"n": 7}, "retry_after_s": 7}}"#)
        await m.tick(now: clock.now); #expect(m.reads.isEmpty && m.line == nil)
        clock.advance(6); await m.tick(now: clock.now); #expect(asks(fake).count == 1)
        clock.advance(1); await m.tick(now: clock.now); #expect(asks(fake).count == 2 && m.reads[FleetIDs.ares] != nil)
        let (old, o, oclock) = setup("stream-basic")
        await o.show(.fleet); o.rowsShown(["0d1e2c3f-1793990000"], by: fleetViewA); await o.tick(now: oclock.now)
        #expect(asks(old).isEmpty)                                        // sessions is null: no on-screen read
        // A downgraded gateway. The clock stands 7 s after the snapshot's read and at the rows' last ask: the snapshot's
        // own 30 s read comes first, with the rows not yet due, so that the read the 404 brings is told from it.
        clock.advance(23); await m.tick(now: clock.now); #expect(asks(fake).count == 2)
        fake.script("GET", "/v1/sessions", status: 404, json: #"{"error": {"code": "not_found", "reason": "Item not found.", "args": {}, "retry_after_s": null}}"#)
        let before = reads(fake); clock.advance(7); await m.tick(now: clock.now)   // 30 s after the rows' last ask, 7 s after the snapshot's read
        #expect(asks(fake).count == 3 && reads(fake) == before + 1 && m.line == nil)
    }

    @Test func aLineReadBeforeAPurgeIsNotKept() async throws {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now })
        let held = Holding(fake, holding: "/v1/sessions", accepting: true), m = fleetModel(held, clock)
        await m.show(.fleet); m.rowsShown([FleetIDs.ares], by: fleetViewA)
        let asking = Task { await m.tick(now: clock.now) }
        try await held.arrived(); m.forget(); held.release(); await asking.value
        #expect(m.reads.isEmpty && m.isEmpty)
    }
}
```

- [ ] **Step 2: Run** `swift test --package-path app/AgentInboxCore --filter 'FleetVisibleTests|FleetModelContractTests'`. Expected: FAIL, `cannot find 'FleetVisible' in scope`.

- [ ] **Step 3: Implement** the Produces block; the model's four new tests go in `FleetModelContractTests.swift` as an extension, as above, and `fleetViewA` and `fleetViewB` in `FleetTestSupport.swift`.

- [ ] **Step 4: Run** both suites, then the whole package. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInboxCore/Sources/AgentInboxCore/Side/FleetVisible.swift app/AgentInboxCore/Sources/AgentInboxCore/Side/FleetModel.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/FleetVisibleTests.swift app/AgentInboxCore/Tests/AgentInboxCoreTests/FleetModelContractTests.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/FleetTestSupport.swift
git commit -S -m "app: the rows on screen ask for their said and doing lines, paced as C3.7 says"
```

---

### Task 6: The fleet frame, the app's life and the purge

**Files:**
- Modify: `app/AgentInboxCore/Sources/AgentInboxCore/Net/SSE.swift:86-118`, `Net/SyncEngine.swift:30-70` (`SyncChange`), `:367-388` (`applyFrame`), `App/InboxApp.swift` (`connect(_:)` :750-780, `dropConnection()` :919, `foreground()` :341-369, `apply(_:from:)` :998-1016, `readEngine()` :1021-1033, `tick()` :1207-1219, `forgetPositronText()` :1262-1272)
- Modify tests: `Tests/AgentInboxCoreTests/LiveTests.swift:19`: the brief's line reads a `fleet` frame as `.fleet`, `guard case .fleet(let frame) = try StreamFrames.decode(SSEMessage(id: nil, event: "fleet", data: #"{"fleet_rev":13,"at":"2026-11-07T22:10:10.000Z"}"#)), frame.fleetRev == 13 else { Issue.record("fleet"); return }`. `Tests/AgentInboxCoreTests/LiveContractTests.swift:127`: `"fleet"` leaves the list of names read as `.other`.
- Test: `Tests/AgentInboxCoreTests/FleetAppContractTests.swift` (new)

**Interfaces:**
- Consumes: Tasks 4 and 5's `FleetModel`; `FleetFrame`; `FrontDriver`; `Platform.idlePurgeAfter`.
- Produces:
  - `StreamFrame.fleet(FleetFrame)`: `StreamFrames.decode` reads the name `fleet` as it reads `counts`, throwing `GatewayError.decoding` for data out of form.
  - `SyncChange.fleet: FleetFrame?` (the `init` gains `fleet: FleetFrame? = nil` last): set by a `fleet` frame, which writes nothing to the store and moves no cursor; a `fleet` frame that cannot be read changes nothing.
  - `InboxApp.fleet: FleetModel?` (`public private(set)`): made in `connect(_:)` with the pairing's client, `now`, and two closures that capture the app weakly, as `connect(_:)`'s others do: `{ [weak self] in self?.offlineLine ?? Lines.offline(lastSynced: nil) }` and `{ [weak self] in self?.mayShowPositronText ?? false }`; emptied and let go in `dropConnection()`, so a revocation leaves none.
  - `InboxApp.apply(_:from:)` hands `change.fleet` to `fleet.frame(_:)`; `foreground()` has `fleet.cameToFront()` follow its sync; `readEngine()` has `fleet.reconnected()` follow the connection's coming back live; `tick()` has `fleet.tick(now:)` follow; `forgetPositronText()` calls `fleet.forget()`, which is synchronous, so that the background, the idle purge and, through `FrontDriver`, the Mac's screen lock all empty it.
  - **InboxApp never waits for a fleet read on these paths.** `apply`, `readEngine` and `tick` wait on no network today (`InboxApp.swift:998-1033`, `:1207-1219`), and a slow or unreachable hera (3 s on the LAN, then 15 s) must not hold the loop that applies the stream's events, the one-second tick (the strip's time, the Mac's idle purge) or a caller of `readEngine()`. Each of the four starts a task: `Task { [weak fleet] in await fleet?.frame(frame) }`, and likewise `cameToFront()`, `reconnected()` and `tick(now:)`; `tick()` starts none while the task of the tick before has not ended.
  - `public var refusalLine: String?` on `InboxApp`: `connection.isLive ? nil : lastRefusalLine`, hera's refusal while it is the last request's, which `freshness` reads from now on and the Fleet's header takes as `FleetHeader.segments`' `refusal` (Task 11a).

- [ ] **Step 1: Write the failing tests.** The helpers are copied into the new file, so that no existing suite is edited: `pairing`, `launched(_:paired:prepare:)`, `requests(_:to:)`, `inFrontAndFollowing(_:_:)` and `until(_:)` as `InboxAppContractTests` has them (`:53-104`), with `Recorder` and `NoProtection` as that suite uses them; and one `platform` that takes what both suites' take, since neither's does (`InboxAppContractTests.swift:39-50` has `directory`, `MacFrontTests.swift:22-32` has `platformName` and `idlePurgeAfter` and no default `now`): `func platform(_ transport: any HTTPTransport, platformName: String = "ios", idlePurgeAfter: TimeInterval? = nil, directory: URL? = nil, now: @escaping @Sendable () -> Date = { fleetT0 }) -> Platform`, the rest as `MacFrontTests` builds it, with `storeDirectory: directory`. `func fake(_ now: @escaping @Sendable () -> Date = { fleetT0 }) -> FakeGateway` is `FakeGateway(fixture: "fleet-basic", now: now)`. `fleetT0` is `FleetTestSupport.swift`'s (Task 2), the two suites' own `t0`.

```swift
@MainActor @Suite struct FleetAppContractTests {
    /// Texts that only the fleet, its reads and its details serve: none may reach the store, the outbox or its files.
    static let fleetOnly = ["positron-eval-harness", "ledger-semantics", "pi-translate", "Pushed a59751f", "ledger-check",
                            "Scoring run 14", "Precision is up", "ares-1", "hold the rollout until Monday", "Two workers idle",
                            "Keep nix-config's pins", "background workflow running", "Fleet-wide notices"]
    func bytes(of directory: URL) throws -> Data {
        try FileManager.default.contentsOfDirectory(atPath: directory.path(percentEncoded: false))
            .reduce(into: Data()) { $0 += (try? Data(contentsOf: directory.appending(path: $1))) ?? Data() }
    }

    @Test func aFleetFrameIsReadAsItsRevisionAndStoresNothing() async throws {
        let f = fake(), a = try await launched(platform(f))
        try await inFrontAndFollowing(a, f)
        let fleet = try #require(a.fleet), cursor = try a.store.cursor()
        await fleet.show(.fleet); #expect(fleet.snapshot?.fleetRev == 12)
        f.setFleet(String(decoding: Fixtures.data("fleet-full"), as: UTF8.self).replacingOccurrences(of: #""fleet_rev": 12"#, with: #""fleet_rev": 13"#))
        f.emitFleetFrame()
        try await until { fleet.snapshot?.fleetRev == 13 }
        #expect(try a.store.cursor() == cursor)
        guard case .fleet = try StreamFrames.decode(SSEMessage(id: nil, event: "fleet", data: #"{"fleet_rev":13,"at":"2026-11-07T22:10:10.000Z"}"#))
        else { Issue.record("not a fleet frame"); return }
        #expect(throws: GatewayError.self) { try StreamFrames.decode(SSEMessage(id: nil, event: "fleet", data: "{}")) }
    }

    /// Review Focus 3, and C1.6's own test for the snapshot and the on-screen read's lines: the store and the outbox after a
    /// fleet load and after a purge, and a late reply. Task 7 adds the same for the details and a digest, which exist from it.
    @Test func theFleetNeverReachesTheStoreAndALateReplyKeepsNothing() async throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let clock = TestClock(), f = fake { clock.now }
        let held = Holding(f, holding: "/v1/fleet", after: 1, accepting: true)
        let a = try await launched(platform(held, directory: directory, now: { clock.now }))
        try await inFrontAndFollowing(a, f)
        let fleet = try #require(a.fleet)
        await fleet.show(.fleet)                                              // the first GET /v1/fleet goes through
        fleet.rowsShown([FleetIDs.ares, FleetIDs.positron, FleetIDs.andoria, FleetIDs.clio], by: fleetViewA); await fleet.tick(now: clock.now)
        #expect(fleet.reads[FleetIDs.positron]?.said == "Scoring run 14 against the held-out set.")
        await a.syncRequested()
        let stored = try bytes(of: directory)
        for text in Self.fleetOnly { #expect(stored.range(of: Data(text.utf8)) == nil, "\(text)") }
        #expect(try a.outbox.all().isEmpty)
        let late = Task { await fleet.refresh() }                             // the second read is held on its way
        try await held.arrived()
        await a.background()
        #expect(fleet.isEmpty)
        held.release(); await late.value
        #expect(fleet.isEmpty && a.fleet === fleet)
        let after = try bytes(of: directory)
        for text in Self.fleetOnly { #expect(after.range(of: Data(text.utf8)) == nil, "\(text)") }
    }

    @Test func theMacsLockAndItsIdlePurgeEmptyTheFleet() async throws {
        let clock = TestClock(), f = fake { clock.now }
        let a = try await launched(platform(f, platformName: "macos", idlePurgeAfter: 600, now: { clock.now }))
        let driver = FrontDriver(app: a, desktop: true); _ = driver.launched()
        await driver.phase(.active)?.done.value
        let fleet = try #require(a.fleet)
        await fleet.show(.fleet); #expect(!fleet.isEmpty)
        await a.idle(); #expect(fleet.isEmpty)
        a.keyed(); await fleet.refresh(); #expect(!fleet.isEmpty)
        await driver.screenLocked(true)?.done.value; #expect(fleet.isEmpty)
        await fleet.refresh(); #expect(fleet.isEmpty)                         // out of the front it may not read
    }

    @Test func comingToTheFrontAndReconnectingReadTheSnapshotAgain() async throws {
        let f = fake(), a = try await launched(platform(f))
        try await inFrontAndFollowing(a, f)
        let fleet = try #require(a.fleet); await fleet.show(.fleet)
        func reads() -> Int { f.requests.filter { $0.path == "/v1/fleet" }.count }
        let first = reads()
        await a.background(); await a.foreground()
        try await until { reads() > first && !fleet.isEmpty }             // the front's read, and the reconnection's with it or after
    }

    @Test func aRevocationLeavesNoFleet() async throws {
        let f = fake(), a = try await launched(platform(f))
        await a.foreground(); let fleet = try #require(a.fleet); await fleet.show(.fleet)
        f.script("GET", "/v1/sync", status: 401, json: #"{"error": {"code": "device_revoked", "reason": "This device was revoked.", "args": {}, "retry_after_s": null}}"#)
        await a.syncRequested()
        #expect(a.fleet == nil && fleet.isEmpty && a.route == .pairing)
    }

    /// The Fleet's header begins as the freshness line does: with hera's refusal only while the connection is not live.
    @Test func theRefusalLineIsWhatTheFreshnessLineBeginsWith() async throws {
        let f = fake(), a = try await launched(platform(f))
        let stale = "Request refused: this device's clock is off by more than a minute."
        #expect(a.refusalLine == nil)
        f.script("GET", "/v1/sync", status: 401, json: #"{"error": {"code": "signature_stale", "reason": "\#(stale)", "args": {}, "retry_after_s": null}}"#)
        await a.networkChanged()
        #expect(a.refusalLine == stale && a.freshness.hasPrefix(stale))
        await a.networkChanged()
        #expect(a.refusalLine == nil && a.freshness.hasPrefix("Live · synced 0 s ago"))
    }

    /// A fleet read that hera is slow to answer holds up nothing else: the app starts it and goes on, so the change the
    /// stream reports next is applied meanwhile. The steps after the frame are `InboxAppContractTests`'
    /// `aRefusalGivesWayOnceTheStreamIsHeardAgain`: a refused sync takes the connection offline, and only `apply(_:from:)`,
    /// reading the engine after the stream's next event, brings it back live.
    @Test(.timeLimit(.minutes(2))) func aSlowFleetReadHoldsUpNoChangeFromTheStream() async throws {
        let f = fake(), held = Holding(f, holding: "/v1/fleet", after: 1, accepting: true)
        let a = try await launched(platform(held))
        try await inFrontAndFollowing(a, f)
        let fleet = try #require(a.fleet)
        await fleet.show(.fleet)                                              // the first read goes through
        f.setFleet(String(decoding: Fixtures.data("fleet-full"), as: UTF8.self).replacingOccurrences(of: #""fleet_rev": 12"#, with: #""fleet_rev": 13"#))
        f.emitFleetFrame()
        try await held.arrived()                                              // the next read of the snapshot is held on its way
        let stale = "Request refused: this device's clock is off by more than a minute."
        f.script("GET", "/v1/sync", status: 401, json: #"{"error": {"code": "signature_stale", "reason": "\#(stale)", "args": {}, "retry_after_s": null}}"#)
        await a.networkChanged()
        #expect(a.freshness.hasPrefix(stale) && fleet.snapshot?.fleetRev == 12)
        f.emit(#"{"seq": 1003, "at": "2026-11-07T22:20:06.000Z", "type": "fleet2", "data": {}}"#)
        try await until { a.freshness.hasPrefix("Live · synced 0 s ago") }    // applied while the fleet's read is still held
        #expect(fleet.snapshot?.fleetRev == 12)
        held.release()
        try await until { fleet.snapshot?.fleetRev == 13 }
    }
}
```

- [ ] **Step 2: Run** `swift test --package-path app/AgentInboxCore --filter FleetAppContractTests`. Expected: FAIL, `value of type 'InboxApp' has no member 'fleet'`.

- [ ] **Step 3: Implement** the Produces block and the two named edits. `SyncEngine.applyFrame` gains the case `.fleet(let frame)`, which sets `change.fleet` and touches neither the store nor the cursor.

- [ ] **Step 4: Run** the suite, `LiveTests`, `LiveContractTests`, `MacFrontTests`, then the whole package. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInboxCore/Sources/AgentInboxCore/Net/SSE.swift app/AgentInboxCore/Sources/AgentInboxCore/Net/SyncEngine.swift \
  app/AgentInboxCore/Sources/AgentInboxCore/App/InboxApp.swift app/AgentInboxCore/Tests/AgentInboxCoreTests/FleetAppContractTests.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/LiveTests.swift app/AgentInboxCore/Tests/AgentInboxCoreTests/LiveContractTests.swift
git commit -S -m "app: the fleet frame reaches the model, and every purge of Positron text empties it"
```

---

### Task 7: The session's and the steward's details in the model

**As built after the fix wave** (the whole-branch review of the app's dashboard; written at the integration, the task's text below left as the record of what was planned). `SessionDetail.lastResponseNotRead` and `SessionDetail.showsNoLastResponse`; `FleetDetailPace.isDue(_:at:mayBeEarly:)`, `notRead(_:at:)` and `hidden(_:)`; `FleetModel.hide(_:)` ends a detail's showing. This task's line on `tick()` is Task 4's, above. The pinned test aDigestIsLoadingMeanwhileAndAFailureLeavesNoEntry is aDigestIsLoadingMeanwhileAndAFailureIsAStateOfItsOwn, with `FleetModel.DigestState.failed(String)`.

**Files:**
- Create: `app/AgentInboxCore/Sources/AgentInboxCore/Side/FleetDetails.swift`
- Modify: `Side/FleetModel.swift` (the stored details, `show`, `tick`, `refresh`'s end, `forget`, `isEmpty`)
- Test: `Tests/AgentInboxCoreTests/FleetDetailContractTests.swift` (new); `Tests/AgentInboxCoreTests/FleetAppContractTests.swift` gains one test, in an extension in that file (C1.6's test for the details and a digest)

**Interfaces:**
- Consumes: `Endpoint.session(id:)`, `Endpoint.steward(name:digest:)`; Task 4's model; `FleetGrey.readIsGrey`; Task 6's `InboxApp.fleet` and its test helpers.
- Produces, on `FleetModel`:
  - `public private(set) var sessionDetails: [String: SessionDetail]`, `public private(set) var stewardDetails: [String: StewardDetail]`
  - `public enum DigestState: Equatable, Sendable { case loading, text(StewardDigest), absent }` and `public private(set) var digests: [String: DigestState]` (by steward name; no entry until John asks). The case for a steward with no DIGEST.md is named `absent`, never `none`: `digests[name] = .none` would read as `Optional.none` and remove the entry.
  - `public private(set) var detailLines: [FleetShown: String]`: why a detail's last read failed, hera's line as it stands or the offline line; no entry after a read that worked, for a 429, and for a 404 `not_found`.
  - `public func loadSession(_ id: String) async`, `public func loadSteward(_ name: String) async`, `public func readDigest(_ name: String) async` (`GET /v1/stewards/{name}?digest=1`, `.loading` meanwhile, then `.text`, or `.absent` when the reply's `digest` is `null`; a failure removes the entry and sets the steward's line).
  - `show(.session(id))` and `show(.steward(name))` also load that detail, once the snapshot's read has ended and only while `servesSessions`. `tick(now:)` loads again each shown detail whose last load began 30 s ago or more. After each snapshot read, a shown session whose row does not have `sameContent(as:)` its detail's `session` is loaded again. A 429 holds that detail's loads for its `retry_after_s` and keeps what is shown. A 404 `not_found` reads the snapshot again. `forget()` drops the details, the digests and the lines; a reply begun before it keeps nothing.
  - `public func lastResponseIsGrey(_ id: String, now: Date) -> Bool`: `clock(now:)` is old, or `FleetGrey.readIsGrey(asOf: detail.asOf, at: detail.at)`.

- [ ] **Step 1: Write the failing tests**

```swift
@MainActor @Suite struct FleetDetailContractTests {
    func setup(_ fixture: String = "fleet-basic") -> (FakeGateway, FleetModel, TestClock) {
        let clock = TestClock(), fake = FakeGateway(fixture: fixture, now: { clock.now })
        return (fake, fleetModel(fake, clock), clock)
    }
    func count(_ fake: FakeGateway, _ path: String) -> Int { fake.requests.filter { $0.path == path }.count }
    let aresPath = "/v1/sessions/0a1b2c3d-1794000000", stewardPath = "/v1/stewards/nix-steward"
    func refusal(_ code: String, _ reason: String, retry: Int? = nil) -> String {
        #"{"error": {"code": "\#(code)", "reason": "\#(reason)", "args": {}, "retry_after_s": \#(retry.map(String.init) ?? "null")}}"#
    }

    @Test func aSessionsDetailIsReadWhenShownAndEveryThirtySeconds() async {
        let (fake, m, clock) = setup()
        await m.show(.session(FleetIDs.ares))
        #expect(count(fake, aresPath) == 1 && m.sessionDetails[FleetIDs.ares]?.lastResponse?.isMarkdown == true)
        #expect(m.detailLines.isEmpty && !m.lastResponseIsGrey(FleetIDs.ares, now: clock.now))
        clock.advance(29); await m.tick(now: clock.now); #expect(count(fake, aresPath) == 1)
        clock.advance(1); await m.tick(now: clock.now); #expect(count(fake, aresPath) == 2)
        m.hide(.session(FleetIDs.ares)); clock.advance(60); await m.tick(now: clock.now); #expect(count(fake, aresPath) == 2)
    }

    @Test func aRowThatChangesReadsItsDetailAgainAndItsTimesAloneDoNot() async {
        let (fake, m, clock) = setup()
        await m.show(.session(FleetIDs.ares))
        let json = String(decoding: Fixtures.data("fleet-full"), as: UTF8.self)
        fake.setFleet(json.replacingOccurrences(of: #""last_activity_at": "2026-11-07T22:08:10.000Z""#, with: #""last_activity_at": "2026-11-07T22:19:59.000Z""#))
        await m.refresh(); #expect(count(fake, aresPath) == 1)
        // Both rows that wait on John change, ares-pipeline's among them.
        fake.setFleet(json.replacingOccurrences(of: #""status": "needs_you", "reason": {"code": "waiting_on_you", "text": "1 waiting on you"}"#,
            with: #""status": "working", "reason": {"code": "turn_running", "text": "turn running"}"#))
        await m.frame(FleetFrame(fleetRev: 13, at: WireTime(date: clock.now)))
        #expect(m.session(FleetIDs.ares)?.status == .working && count(fake, aresPath) == 2)
    }

    /// Review Focus 5.
    @Test func aSessionNoLongerListedSaysSoAndKeepsWhatItShowed() async {
        let (fake, m, clock) = setup()
        await m.show(.session(FleetIDs.ares)); let shown = m.sessionDetails[FleetIDs.ares]
        fake.script("GET", aresPath, status: 404, json: refusal("session_not_listed", "Session not listed."))
        clock.advance(30); await m.tick(now: clock.now)
        #expect(m.detailLines[.session(FleetIDs.ares)] == "Session not listed." && m.sessionDetails[FleetIDs.ares] == shown)
        clock.advance(30); await m.tick(now: clock.now); #expect(m.detailLines[.session(FleetIDs.ares)] == nil)
    }

    /// Review Focus 5: a gateway before the dashboard answers the reads 404 `not_found`, which is no line to show.
    @Test func anOlderGatewaysNotFoundReadsTheSnapshotAgainAndSaysNothing() async {
        let (old, m, _) = setup("stream-basic")
        await m.show(.session(FleetIDs.ares)); await m.show(.steward("nix-steward"))
        #expect(count(old, aresPath) == 0 && count(old, stewardPath) == 0)      // sessions is null: no detail is asked for
        let before = count(old, "/v1/fleet")
        await m.loadSession(FleetIDs.ares); await m.loadSteward("nix-steward")
        #expect(m.detailLines.isEmpty && m.sessionDetails.isEmpty && count(old, "/v1/fleet") == before + 2)
    }

    @Test func aPacedDetailWaitsAndKeepsWhatItHad() async {
        let (fake, m, clock) = setup()
        await m.show(.session(FleetIDs.ares)); let shown = m.sessionDetails[FleetIDs.ares]
        fake.script("GET", aresPath, status: 429, json: refusal("rate_limited", "Too many requests: wait 40 s.", retry: 40))
        clock.advance(30); await m.tick(now: clock.now)
        #expect(m.detailLines.isEmpty && m.sessionDetails[FleetIDs.ares] == shown && count(fake, aresPath) == 2)
        clock.advance(39); await m.tick(now: clock.now); #expect(count(fake, aresPath) == 2)
        clock.advance(1); await m.tick(now: clock.now); #expect(count(fake, aresPath) == 3)
    }

    @Test func aStewardsDetailIsReadWhenShownAndItsDigestOnlyOnJohnsWord() async {
        let (fake, m, clock) = setup()
        await m.show(.steward("nix-steward"))
        #expect(m.stewardDetails["nix-steward"]?.decisions.map(\.decision) == ["D-7", "D-6"] && m.digests.isEmpty)
        clock.advance(30); await m.tick(now: clock.now)
        #expect(fake.requests.filter { $0.path == stewardPath }.map(\.query) == ["", ""])
        await m.readDigest("nix-steward")
        #expect(m.digests["nix-steward"] == .text(StewardDigest(text: "# Digest\n\n- nix-4 is open: pin or float.\n- Two workers idle.",
            at: WireTime(string: "2026-11-07T22:00:00.000Z")!, truncated: false)))
        #expect(fake.requests.last?.query == "digest=1")
        fake.script("GET", stewardPath, status: 200, json: #"{"conductor": {"name": "nix-steward", "role": "steward", "session_id": null, "title": null, "host": null, "topic": "nix-config", "text_version": 1, "text_ok": true, "answers_enabled": true, "running": false, "chat_id": null, "steward": null}, "members": [], "decisions": [], "digest": null}"#)
        await m.readDigest("nix-steward"); #expect(m.digests["nix-steward"] == .absent)
        fake.script("GET", stewardPath, status: 404, json: refusal("not_a_steward", "No such steward."))
        await m.readDigest("nix-steward")
        #expect(m.digests["nix-steward"] == nil && m.detailLines[.steward("nix-steward")] == "No such steward.")
    }

    @Test func aDetailBegunBeforeAPurgeKeepsNothingAndALastResponseGreysAfterThreeMinutes() async throws {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now })
        let held = Holding(fake, holding: aresPath, accepting: true), m = fleetModel(held, clock)
        let showing = Task { await m.show(.session(FleetIDs.ares)) }
        try await held.arrived(); m.forget(); held.release(); await showing.value
        #expect(m.sessionDetails.isEmpty && m.isEmpty)
        let (_, n, nclock) = setup()
        await n.show(.session(FleetIDs.clio))                                   // its host is unreachable: as_of is the last listing's
        #expect(n.lastResponseIsGrey(FleetIDs.clio, now: nclock.now) && n.sessionDetails[FleetIDs.clio]?.session.status == .unreachable)
    }
}

extension FleetAppContractTests {
    /// Review Focus 3, and C1.6's own test for what the details hold: a last response, the members, the decisions and a
    /// digest are in memory, none of their texts is in the store or the outbox, and a digest on its way at the purge keeps
    /// nothing. The first two requests to the steward's path go through (its detail, then a digest); the third is held.
    @Test func theDetailsAndADigestNeverReachTheStoreAndALateDigestKeepsNothing() async throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let clock = TestClock(), f = fake { clock.now }
        let held = Holding(f, holding: "/v1/stewards/nix-steward", after: 2, accepting: true)
        let a = try await launched(platform(held, directory: directory, now: { clock.now }))
        try await inFrontAndFollowing(a, f)
        let fleet = try #require(a.fleet)
        await fleet.show(.session(FleetIDs.positron)); await fleet.show(.steward("nix-steward"))
        await fleet.readDigest("nix-steward")
        #expect(fleet.sessionDetails[FleetIDs.positron]?.lastResponse?.text.contains("Precision is up") == true)
        #expect(fleet.stewardDetails["nix-steward"]?.members.map(\.name) == ["nix-1", "ares-1"])
        #expect(fleet.stewardDetails["nix-steward"]?.decisions.last?.option == "hold the rollout until Monday")
        guard case .text(let digest)? = fleet.digests["nix-steward"], digest.text.contains("Two workers idle") else {
            Issue.record("no digest held"); return
        }
        await a.syncRequested()
        let stored = try bytes(of: directory)
        for text in Self.fleetOnly { #expect(stored.range(of: Data(text.utf8)) == nil, "\(text)") }
        #expect(try a.outbox.all().isEmpty)
        let late = Task { await fleet.readDigest("nix-steward") }             // a second digest, held on its way
        try await held.arrived()
        await a.background()
        #expect(fleet.isEmpty)
        held.release(); await late.value
        #expect(fleet.isEmpty && fleet.digests.isEmpty && fleet.sessionDetails.isEmpty && fleet.stewardDetails.isEmpty)
        let after = try bytes(of: directory)
        for text in Self.fleetOnly { #expect(after.range(of: Data(text.utf8)) == nil, "\(text)") }
    }
}
```

- [ ] **Step 2: Run** `swift test --package-path app/AgentInboxCore --filter 'FleetDetailContractTests|FleetAppContractTests'`. Expected: FAIL, `value of type 'FleetModel' has no member 'sessionDetails'`.

- [ ] **Step 3: Implement** the Produces block. `DigestState` is nested in `FleetModel`. `FleetModel.isEmpty` now also asks that no detail, no digest and no detail line is held. The fake needs no change: Task 2 gave its detail the `as_of` this task's last test reads.

- [ ] **Step 4: Run** the two suites, `FleetModelContractTests`, then the whole package. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInboxCore/Sources/AgentInboxCore/Side/FleetDetails.swift app/AgentInboxCore/Sources/AgentInboxCore/Side/FleetModel.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/FleetDetailContractTests.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/FleetAppContractTests.swift
git commit -S -m "app: a session's and a steward's detail, read when shown, and DIGEST.md on request"
```

---

### Task 8: The open questions' panels, shared by the chat and the details

**As built after the fix wave** (the whole-branch review of the app's dashboard; written at the integration, the task's text below left as the record of what was planned). `AnswerBarActions.next` is optional; a settled or resolved bar with none shows its line alone. `OpenQuestionsView.next` is a chat's. A detail draws `DetailPanels.drawn(items(ids:))`, every open item but the session's `chat:` item.

A chat already pins its session's open questions on the item screen's panel, with their answers bound to the version John read, their Reply and Chat routed by `EscapeAction`, their Positron copies fetched and forgotten (`ChatView.swift:261-283`, `:462-520`, `:542-660`, `:736-766`). The details need the same panels (§10.5, §10.6). This task moves that code, unchanged in behaviour, into one view that the chat and the details both draw; it adds no second implementation.

**Files:**
- Create: `app/AgentInbox/Views/OpenQuestionsView.swift`
- Modify: `app/AgentInbox/Views/ChatView.swift` (its pinned panels, their state `copies`, `replying`, `notice`, `noticeOn`, `answers`, and `loadWhole`, `pinnedActions`, `reply(on:)`, `replySheet(_:)`, `chat(on:)`, `answer(_:key:condition:)`, `pinned(_:of:)`, `PinnedReply` move out)
- Test: no new suite. The guard is `ChatUITests`, `DialogUITests`, `AccessibilityUITests` and `KeyMapUITests`, unedited, on both Simulators.

**Interfaces:**
- Consumes: `ShownScreen.make`, `ItemCopies`, `PinnedPanelView`, `AnswerBarActions`, `EscapeAction`, `ReplySheet`, `StewardReplySheet`, `ChatOpening`, `AnswerFlow.answer(_:key:condition:path:)`, `InboxApp.whole(_:)`, `InboxApp.sheetClosesAtPurge(on:)`, `forgetsPositronText`.
- Produces:
  - `struct OpenQuestionsView: View { let app: InboxApp; let items: [Item]; let host: Destination; @Binding var path: [Destination]; var ownChat: String? = nil; var collapsed = false; var next: @MainActor () -> Void = {} }`: one `PinnedPanelView` per item of `items` (the questions as the store holds them, which the screen that hosts the view reads again at each `InboxApp.updates`), each a Positron question with its whole copy once fetched, answered with path `screen`. Its Pane, its sheets and the chats it opens act only while `path.last == host`. With `ownChat` set, the bar keeps Chat only where Chat is held (Chat about this, No, then chat), as a chat's pinned bar does today, and a chat hera names other than `ownChat` opens over the host; with `ownChat` `nil`, a detail's, the bar keeps the item screen's Chat, opened through `ChatOpening.chat(from:app:path:line:)`. The view takes `forgetsPositronText` itself: at a purge its copies go and a sheet on a Positron question closes.
  - `ChatView` draws `OpenQuestionsView(app: app, items: pinned, host: .chat(chatId), path: $path, ownChat: chatId, collapsed: writing, next: { goOn() })` above its own panel, and keeps `pinned` and `refreshPinned()`.

- [ ] **Step 1: Record the guard.** Run, on the iPhone 17 and then the iPad Pro 13-inch (M5): `cd app && xcodebuild test -scheme AgentInbox -destination '<destination>' -only-testing:AgentInboxUITests/ChatUITests -only-testing:AgentInboxUITests/DialogUITests`. Expected: `** TEST SUCCEEDED **`; note each destination's count of tests passed and skipped.

- [ ] **Step 2: Move the code** into `OpenQuestionsView.swift` as the Produces block says. The file imports SwiftUI and AgentInboxCore only. What `ChatView` did in `forgetPositronText()` for the copies and the reply sheet, and in `loadWhole`, the new view does for itself; `ChatView.forgetPositronText()` keeps the model's part.

- [ ] **Step 3: Regenerate the project** (Conventions) and build for the iPhone. Expected: `** BUILD SUCCEEDED **`.

- [ ] **Step 4: Run the guard again**, both destinations, plus `-only-testing:AgentInboxUITests/AccessibilityUITests -only-testing:AgentInboxUITests/KeyMapUITests`. Expected: `** TEST SUCCEEDED **`, the same counts as Step 1 for the two suites, and no test file changed (`git status --short app/AgentInboxUITests` prints nothing). Then the Catalyst pair and `app/scripts/check-copy.sh`.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInbox/Views/OpenQuestionsView.swift app/AgentInbox/Views/ChatView.swift app/AgentInbox.xcodeproj
git commit -S -m "app: a chat's pinned questions become one view the details can draw too"
```

---

### Task 8b: Tables in the Markdown view

**As built after the fix wave** (the whole-branch review of the app's dashboard; written at the integration, the task's text below left as the record of what was planned). A `\|` reads as a `|` inside its cell and divides nothing; a row with more cells than its header keeps them in its last cell as written; a header line with no cell opens no table and its lines read as a paragraph.

A session's last response is Markdown (§10.6, ruling 15), and C3.7's own example of one holds a table. The app's Markdown reader has none (`MarkdownBlocks.swift:22`: "no nested lists, no tables"): a `|---|---|---|` line joins the paragraph above it and shows as written. This task gives the reader and its view tables, for every Markdown text the app shows (an item's context, a chat message, a last response, DIGEST.md); Task 9's first UI test reads the table of C3.7's example as cells.

**Files:**
- Modify: `app/AgentInboxCore/Sources/AgentInboxCore/Item/MarkdownBlocks.swift:6-18` (`MarkdownBlock`), `:20-45` (the rules' comment, which says "no tables" and lists the rules), `:80-98` (`folded(_:)`), `:109-175` (`Parser`); `app/AgentInbox/Views/MarkdownView.swift:34-74` (`view(of:)`)
- Test: `app/AgentInboxCore/Tests/AgentInboxCoreTests/MarkdownTableTests.swift` (new)

**Interfaces:**
- Consumes: `MarkdownBlocks.parse(_:)`, `MarkdownBlocks.inline(_:)`, `MarkdownBlocks.folded(_:)`.
- Produces:
  - `MarkdownBlock.table(header: [String], rows: [[String]])`: each cell its inline Markdown, as a paragraph's text is.
  - The rule, tried after the fences, the blank line, the heading, the rule and the bullet and before the quote and "any other line": a line made only of `|`, `-`, `:` and spaces that holds a `-`, read while the line directly above it began with `|` and was read as text, opens a table whose header is that line above. The header leaves the paragraph, bullet or quote it had joined; what stood above it in that block stays that block, and a block left with no line is no block. Each following line that begins with `|` is a row; any other line ends the table and is read by the rules as before. A line's cells are the texts between its `|`s, each trimmed of spaces and tabs: what stands before the first `|` is dropped, and so is what stands after the last when it is blank. A row is padded with `""` or cut to the header's count. A `|` line with no such line under it stays text, as today. Inside a fence nothing is a table. A `\|` is not read: it divides cells as any `|` does.
  - `MarkdownBlocks.folded(_:)`: a table's header and rows each on a line of their own, a line's cells joined by ` | `, each cell's inline Markdown as `inline(_:)` renders it, else as written.
  - `MarkdownView` draws `.table` as a `Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 8)` in a `ScrollView(.horizontal)`, as a fenced block scrolls: a `GridRow` of the header's cells, each `Self.inline(cell)` in `.body.weight(.semibold)`, a `Divider()` under it, and a `GridRow` for each row, each cell `Self.inline(cell)` in `.body`. Each cell is a text of its own, so VoiceOver reads the cells in order and a UI test finds one by its words.

- [ ] **Step 1: Write the failing tests**

```swift
import Foundation
import Testing
import AgentInboxCore

@Suite struct MarkdownTableTests {
    /// C3.7's example of a last response.
    @Test func aTableIsItsHeaderAndItsRows() {
        #expect(MarkdownBlocks.parse("a\n\n| File | Change | Lock |\n|---|---|---|\n| (1) | renames columns | short |\n| (2) | rewrites the index | about 4 min |\n\nb")
            == [.paragraph("a"),
                .table(header: ["File", "Change", "Lock"], rows: [["(1)", "renames columns", "short"], ["(2)", "rewrites the index", "about 4 min"]]),
                .paragraph("b")])
    }

    @Test func aPipeLineWithNoRuleUnderItStaysText() {
        #expect(MarkdownBlocks.parse("| a | b |\nno table") == [.paragraph("| a | b |\nno table")])
        #expect(MarkdownBlocks.parse("| a | b |") == [.paragraph("| a | b |")])
        #expect(MarkdownBlocks.parse("|---|---|") == [.paragraph("|---|---|")])
        #expect(MarkdownBlocks.parse("```\n| a |\n|---|\n```") == [.code("| a |\n|---|")])
    }

    @Test func aTableLeavesTheBlockAboveItAndARowIsPaddedOrCut() {
        #expect(MarkdownBlocks.parse("text\n| a | b |\n| :-- | --: |\n| 1 |\n| 1 | 2 | 3 |\nafter")
            == [.paragraph("text"), .table(header: ["a", "b"], rows: [["1", ""], ["1", "2"]]), .paragraph("after")])
        #expect(MarkdownBlocks.parse("- item\n| a |\n|---|") == [.bullet("item"), .table(header: ["a"], rows: [])])
        #expect(MarkdownBlocks.parse("| a | b\n|---|---|\n| 1 | 2") == [.table(header: ["a", "b"], rows: [["1", "2"]])])
    }

    @Test func aFoldedTableIsOneLineForEachRow() {
        #expect(String(MarkdownBlocks.folded("| a | **b** |\n|---|---|\n| 1 | 2 |").characters) == "a | b\n1 | 2")
    }
}
```

- [ ] **Step 2: Run** `swift test --package-path app/AgentInboxCore --filter MarkdownTableTests`. Expected: FAIL, `type 'MarkdownBlock' has no member 'table'`.

- [ ] **Step 3: Implement** the Produces block. `Parser` reads a line at a time, so the header is taken back out of the open run when the rule's line arrives; a table then open takes rows until a line that does not begin with `|`. The comment over `MarkdownBlocks` loses "no tables" and gains the rule in its list.

- [ ] **Step 4: Run** the suite, then `swift test --package-path app/AgentInboxCore`. Expected: PASS; `ItemTextContractTests` and `ItemTextTests`, the Markdown suites of slice 1, pass unedited (none of their texts holds a `|` line over a rule's line). Then the iPhone build, the Catalyst pair and `app/scripts/check-copy.sh`. No file joins the app target, so the project is not regenerated.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInboxCore/Sources/AgentInboxCore/Item/MarkdownBlocks.swift app/AgentInbox/Views/MarkdownView.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/MarkdownTableTests.swift
git commit -S -m "app: the Markdown view reads and draws tables, as a last response holds them"
```

---

### Task 9: The session's detail and the item's way into it

**As built after the fix wave** (the whole-branch review of the app's dashboard; written at the integration, the task's text below left as the record of what was planned). The detail draws `FleetRow.make` over the snapshot's row, else the detail's `session` (`FleetModel.shownSession(_:)`, `detailRow(of:now:timeZone:)`); the inspector the same. Its line 'No last response when the detail has none' is 'when `showsNoLastResponse`'. It and Task 10 produce `FleetModel.detailTitle(of:in:)`, `detail(askedBy:)`, `shownLine(of:)`, `shownConductor(_:)`, `openItems(of:)`, `lastResponseAsOf(_:now:)`; `DetailPanels.ids(held:listed:)`, `drawn(_:)`, `next(on:onDetail:)`; and `PaletteHighlight`. The pinned test testAtTheLargestTextTheWordAndReasonStayWhole is testAtTheLargestTextTheDetailOpensAndItsWordIsDrawnLarger.

**Files:**
- Create: `app/AgentInbox/Views/FleetShowing.swift`, `app/AgentInbox/Views/SessionDetailView.swift`, `app/AgentInboxUITests/FleetDetailUITests.swift`
- Modify: `app/AgentInbox/Views/RootView.swift:9-17` (`Destination`), `:229-242` (`show(_:)`), `:434-462` (`DestinationScreen`); `app/AgentInbox/Views/ItemScreenView.swift:138-144` (the header line); `app/AgentInbox/Views/NoticeView.swift:61-63` (a notice's header line, the same); `app/AgentInbox/Views/ItemPagerView.swift:222-229` (what the header opens, given to both screens)
- Modify tests: `app/AgentInboxUITests/KeyMapUITests.swift:145,177,196`: `app.staticTexts["item-header"]` becomes `app.buttons["item-header"]`, the header of an item a session asks now being a button.
- Test: `FleetDetailUITests.swift`

**Interfaces:**
- Consumes: `InboxApp.fleet` and Task 7's details; `FleetRow`, `Lines`' session-detail members; `MarkdownView`, `PaneSession`, `SessionChat` through `FleetModel.openChat(session:)`, `ChatOpening.push(_:heldOn:positron:app:path:)`, `OpenQuestionsView`, `TransientLine`, `takesKeys`.
- Produces:
  - `Destination.session(String)`: shown on the iPhone's stack and in the iPad's detail column (`show(_:)` treats it as it treats `.pane`).
  - `extension View { func showsFleet(_ app: InboxApp, _ what: FleetShown) -> some View }` in `FleetShowing.swift`: the one modifier by which a screen is a fleet view. While `app.showsPositronText(at: scenePhase)` holds it calls `app.fleet?.show(what)`, from a task keyed as `PaneView`'s `Following` is on that Boolean and `app.positronPurges`; it calls `hide(what)` when that turns false and when the screen goes. It never calls `forget()` and takes no `forgetsPositronText`: `InboxApp.forgetPositronText()` empties the model at every purge C1.6 names (the background, the idle purge, the lock through `FrontDriver`), and that modifier also fires when its own scene alone goes to the background (`PositronText.swift:72-74`), which would empty the model another window is showing (Task 12's Fleet window beside the main one).
  - `enum FleetOpening { @MainActor static func detail(of item: Item, app: InboxApp, path: Binding<[Destination]>, line: TransientLine) async }`: reads the snapshot (`fleet.refresh()`) when none is held; while it serves sessions, pushes `.steward(name)` for an item whose `asker.steward` names a Conductor of the fleet's (Task 10; until then `.session`), else `.session(id)` for its `asker.sessionId`, if the screen that asked is still on top; shows `fleet.line` for 2 s when the read failed; does nothing against an older gateway.
  - `struct SessionDetailView: View { let app: InboxApp; let sessionId: String; @Binding var path: [Destination] }`, a `ScrollView` over a `VStack(alignment: .leading, spacing: 16)`, as the item screen's text is (not a `List` and not lazy: a detail is short, and every part stays in the hierarchy for VoiceOver and the UI tests), top to bottom:
    - the navigation title: the session's title, `Lines.positronItem` for a Positron session, and `Lines.positronItem` too until the snapshot or the detail has said which it is;
    - the strip (`StripView`), as the conductors' screen sets it;
    - the title in the content (`session-title`), its host and role mark, the word (`session-word`) and the reason (`session-reason`), the age, and `as of {time}` while grey: `FleetRow.make` over the detail's `session`, else the snapshot's row;
    - the model's line for this detail (`detailLines[.session(id)]`), as it stands;
    - `Doing` over the detail's `doing` (`session-doing`), when it has one;
    - `Open items` over `OpenQuestionsView(app: app, items: app.items(ids: session.openItems), host: .session(sessionId), path: $path)`, read again at each `app.updates`, when there is one;
    - `Last response {time}` (or `Last response`) over the text (`session-last-response`): `MarkdownView` when `isMarkdown`, else `Text(verbatim:)`; `Last response cut at 64 KB` under it when `truncated`; `as of {time}` and the secondary colour while `lastResponseIsGrey`; `No last response` when the detail has none;
    - pinned at the foot, `Pane` (`session-pane`) and `Chat` (`session-chat`), each at least 44 pt tall: Pane pushes `.pane(PaneSession(sessionId:host:))`; Chat calls `fleet.openChat(session:)` and pushes the chat with `positron: session.positron`, or shows the line for 2 s.
    - It takes `showsFleet(app, .session(sessionId))`, and the keys C and P (`takesKeys` with `itemFocused`), which do what Chat and Pane do.
  - The item screen's header line (`item-header`) is a plain button when a session or a steward asks the item (its `asker.sessionId` or `asker.steward` is set), which calls `FleetOpening.detail(of:…)`; for any other item it stays the text it is. Its words are as before. The button is `frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)` with `contentShape(Rectangle())` (§15: 44 by 44 pt, which `AccessibilityUITests.testTheAppsButtonsAreAtLeast44PointsSquare` reads on the item screens of `qna:2b3b5c56de32` and `stq:ingest-steward:ingest-2` and on a notice's), so the status line under it sits lower by the difference; `KeyMapUITests`' paging reads the header's frame, whose top stays 16 pt under the text's top.
  - A notice's header line (`NoticeView.swift:61`) is the same button when a session asks it, so that a stall notice, the item of a Stale session, leads to its session's detail (§10.7). Both screens draw it through one view, `ItemHeaderLine(text: String, open: (@MainActor () -> Void)?)` in `ItemScreenView.swift`, a text when `open` is `nil`; `ItemScreenView` and `NoticeView` gain `var openSession: (@MainActor () -> Void)? = nil`, which `ItemPagerView` sets for the item shown.

- [ ] **Step 1: Write the failing UI tests**

```swift
import XCTest

@MainActor
final class FleetDetailUITests: XCTestCase {
    nonisolated(unsafe) var app: XCUIApplication!
    override func setUp() {
        app = MainActor.assumeIsolated {
            let app = XCUIApplication(); app.launchArguments = ["-AIFixture", "fleet-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launch()
            XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
            return app
        }
    }
    private func openAresDetail() {
        app.row("qna:2b3b5c56de32").tap()
        XCTAssertTrue(app.buttons["item-header"].waitForExistence(timeout: 60))
        app.buttons["item-header"].tap()
        XCTAssertTrue(app.staticTexts["session-word"].waitForExistence(timeout: 60))
    }

    /// §10.7: from an item, the session's name in the header opens its detail in one tap.
    func testAnItemsHeaderOpensItsSessionsDetail() {
        openAresDetail()
        XCTAssertEqual(app.staticTexts["session-word"].label, "Needs you")
        XCTAssertEqual(app.staticTexts["session-reason"].label, "1 waiting on you")
        XCTAssertEqual(app.staticTexts["session-title"].label, "ares-pipeline")
        XCTAssertTrue(app.navigationBars["ares-pipeline"].exists)
        XCTAssertTrue(app.staticTexts["Last response 14:08"].waitForExistence(timeout: 60))
        // The last response is Markdown (Task 8b): its table's cell is a text of its own, not a line of pipes.
        XCTAssertTrue(app.descendants(matching: .any).matching(identifier: "session-last-response").firstMatch.exists)
        XCTAssertTrue(app.staticTexts["rewrites the index"].exists && app.staticTexts["about 4 min"].exists)
        XCTAssertFalse(app.staticTexts.matching(NSPredicate(format: "label CONTAINS '|---|'")).firstMatch.exists)
        XCTAssertTrue(app.staticTexts["Open items"].exists && app.buttons["option-1"].exists)
    }

    /// §10.6: its open items with their answer bars; an answer shows the strip with its Undo.
    func testAnOpenItemIsAnsweredFromTheDetail() {
        openAresDetail()
        app.buttons["option-1"].tap()
        XCTAssertTrue(app.staticTexts["Answered 1 · ares-pipeline"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.buttons["Undo"].exists && app.staticTexts["session-word"].exists)
    }

    /// §10.6, ruling 1: Chat by the direct route, and the pane read-only.
    func testChatAndPaneOpenFromTheDetail() {
        openAresDetail()
        XCTAssertGreaterThanOrEqual(app.buttons["session-chat"].frame.height, 44)
        XCTAssertGreaterThanOrEqual(app.buttons["session-pane"].frame.height, 44)
        app.buttons["session-pane"].tap()
        XCTAssertTrue(app.staticTexts["pane-text"].waitForExistence(timeout: 60))
        // The pane lies over the detail on the iPhone's stack and in the iPad's detail column alike.
        app.navigationBars.buttons["BackButton"].firstMatch.tap()
        XCTAssertTrue(app.buttons["session-chat"].waitForExistence(timeout: 60))
        app.buttons["session-chat"].tap()
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 60))
    }

    /// The text grows with Dynamic Type and the word stays whole (§15).
    func testAtTheLargestTextTheWordAndReasonStayWhole() throws {
        try XCTSkipIf(onTheMac, "Dynamic Type's launch argument is not yet tried on the Mac (README, the Mac's runbook)")
        app.terminate()
        app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
        app.launch()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        openAresDetail()
        XCTAssertEqual(app.staticTexts["session-word"].label, "Needs you")
        XCTAssertEqual(app.staticTexts["session-reason"].label, "1 waiting on you")
        XCTAssertGreaterThan(app.staticTexts["session-word"].frame.height, 30)
    }
}
```

- [ ] **Step 2: Run** `cd app && xcodebuild test -scheme AgentInbox -destination 'platform=iOS Simulator,name=iPhone 17,OS=26.4.1' -only-testing:AgentInboxUITests/FleetDetailUITests`. Expected: FAIL to find `item-header` among the buttons.

- [ ] **Step 3: Implement** the Produces block and the named edit. `SessionDetailView.swift` and `FleetShowing.swift` import SwiftUI and AgentInboxCore only. Regenerate the project.

- [ ] **Step 4: Run** `FleetDetailUITests`, `KeyMapUITests` and `AccessibilityUITests` (the header button's 44 pt, on an item's screen and a notice's) on the iPhone 17 and the iPad Pro 13-inch (M5); `ItemUITests` and `DialogUITests` on the iPhone 17. Expected: `** TEST SUCCEEDED **`. Then the Catalyst pair and `app/scripts/check-copy.sh`.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInbox/Views/FleetShowing.swift app/AgentInbox/Views/SessionDetailView.swift app/AgentInbox/Views/RootView.swift \
  app/AgentInbox/Views/ItemScreenView.swift app/AgentInbox/Views/NoticeView.swift app/AgentInbox/Views/ItemPagerView.swift \
  app/AgentInboxUITests/FleetDetailUITests.swift \
  app/AgentInboxUITests/KeyMapUITests.swift app/AgentInbox.xcodeproj
git commit -S -m "app: a session's detail, opened from its item's header"
```

---

### Task 10: The steward's detail

**As built after the fix wave** (the whole-branch review of the app's dashboard; written at the integration, the task's text below left as the record of what was planned). Its line "the model's line for this detail" is "`shownLine(of: .steward(name))`"; the members it shares with Task 9 are named there.

**Files:**
- Create: `app/AgentInbox/Views/StewardDetailView.swift`
- Modify: `app/AgentInbox/Views/RootView.swift` (`Destination.steward(String)`, `show(_:)`, `DestinationScreen`), `app/AgentInbox/Views/FleetShowing.swift` (`FleetOpening.detail` pushes `.steward`)
- Test: `app/AgentInboxUITests/FleetDetailUITests.swift`

**Interfaces:**
- Consumes: Task 7's steward detail and digest; `ConductorRow`; `Lines`' steward-detail members; `OpenQuestionsView`; `WriteOp.digest(steward:)` through `AnswerFlow.write(_:)`; `MarkdownView`.
- Produces:
  - `Destination.steward(String)`, the steward's name.
  - `struct StewardDetailView: View { let app: InboxApp; let name: String; @Binding var path: [Destination] }`, a `ScrollView` over a `VStack(alignment: .leading, spacing: 16)`, as the session's detail is, top to bottom:
    - the navigation title: the steward's name, and `Lines.positronItem` when the Session its Conductor's `sessionId` names is Positron;
    - the strip;
    - `Status`: `+{topic}`, the word and reason of its Session, its line (`ConductorRow.make`, from the snapshot's Conductor, else the detail's), and `as of {time}` while grey (`steward-status`);
    - the model's line for this detail, as it stands;
    - `Purpose` over the Conductor's `steward.purpose`, when it has one;
    - `Open questions` over `OpenQuestionsView(app: app, items: app.items(ids: steward.openQuestions), host: .steward(name), path: $path)`, when there is one;
    - `Members`, each `{name} · {host} · {harness}`; `Decisions`, each `Lines.decision(…)`, the newest first as served, its option's text under it as it stands;
    - `Digest`: the typed Digest as built, a bordered button `Digest` (`steward-digest`) that places `flow.write(.digest(steward: name))`, held, the strip's to show; and `Read DIGEST.md` (`steward-read-digest`), which calls `fleet.readDigest(name)`: the text through `MarkdownView` (`steward-digest-text`), `DIGEST.md cut at 32 KB` under it when `truncated`, `No DIGEST.md` for `.absent`;
    - pinned at the foot, `Chat` (`steward-chat`): `fleet.openChat(session: conductor.sessionId)`, as a session's.
    - It takes `showsFleet(app, .steward(name))`; it keeps no digest of its own, so the app's purge, which empties the model, leaves none on screen; the key C opens the chat.

- [ ] **Step 1: Write the failing UI tests** (in `FleetDetailUITests`)

```swift
    private func openStewardDetail() {
        app.row("stq:nix-steward:nix-4").tap()
        XCTAssertTrue(app.buttons["item-header"].waitForExistence(timeout: 60))
        app.buttons["item-header"].tap()
        XCTAssertTrue(app.staticTexts["Status"].waitForExistence(timeout: 60))
    }

    /// §10.5: STATUS's fields, the purpose, the members and the newest decisions.
    func testAStewardsDetailShowsItsStatusMembersAndDecisions() {
        openStewardDetail()
        XCTAssertTrue(app.navigationBars["nix-steward"].exists)
        let status = app.descendants(matching: .any).matching(identifier: "steward-status").firstMatch
        XCTAssertTrue(status.label.contains("tick 15 · open 6 · active 2 · last post 19m ago"))
        XCTAssertTrue(status.label.contains("Needs you") && status.label.contains("1 waiting on you") && status.label.contains("+nix-config"))
        // In the screen's order, top to bottom, so that each swipe only goes on down.
        for text in ["Purpose", "Open questions", "Members", "nix-1 · hera · claude", "ares-1 · andoria-08 · claude", "Decisions",
                     "D-7 21:40Z · nix-4 A · by John", "D-6 19:05Z · by steward default"] {
            let found = app.staticTexts[text]
            for _ in 0..<4 where !found.exists { app.swipeTheDetail(up: true) }
            XCTAssertTrue(found.exists, text)
        }
    }

    /// §10.5: its open questions with their answer bars inline.
    func testAStewardsOpenQuestionIsAnsweredInItsDetail() {
        openStewardDetail()
        let option = app.buttons["option-A"]
        for _ in 0..<4 where !option.exists { app.swipeTheDetail(up: true) }
        option.tap()
        XCTAssertTrue(app.staticTexts["Answered A · nix-steward"].waitForExistence(timeout: 60) && app.buttons["Undo"].exists)
    }

    /// Ruling 11: the typed Digest stays as built, and DIGEST.md is read only when John asks.
    func testDigestIsHeldAndDigestMdIsReadOnRequest() {
        openStewardDetail()
        let read = app.buttons["steward-read-digest"]
        for _ in 0..<6 where !read.isHittable { app.swipeTheDetail(up: true) }
        XCTAssertFalse(app.staticTexts["Two workers idle."].exists)
        read.tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Two workers idle.'")).firstMatch.waitForExistence(timeout: 60))
        app.buttons["steward-digest"].tap()
        XCTAssertTrue(app.staticTexts["Digest · nix-steward"].waitForExistence(timeout: 60) && app.buttons["Undo"].exists)
    }
```

- [ ] **Step 2: Run** the three tests on the iPhone 17. Expected: FAIL, `Status` never shows (the header still opens the session's detail).

- [ ] **Step 3: Implement** the Produces block; regenerate the project.

- [ ] **Step 4: Run** `FleetDetailUITests` on both Simulators. Expected: `** TEST SUCCEEDED **`. Then the Catalyst pair and `app/scripts/check-copy.sh`.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInbox/Views/StewardDetailView.swift app/AgentInbox/Views/RootView.swift app/AgentInbox/Views/FleetShowing.swift \
  app/AgentInboxUITests/FleetDetailUITests.swift app/AgentInbox.xcodeproj
git commit -S -m "app: a steward's detail: STATUS, purpose, members, decisions, questions and its digests"
```

---

### Task 11a: The Fleet screen and the topics

**As built after the fix wave** (the whole-branch review of the app's dashboard; written at the integration, the task's text below left as the record of what was planned). The pinned test names that moved: testEveryWordShowsWithItsReason is testEveryWordIsReadWithItsReason; testSearchFiltersTheFleet is testSearchFiltersTheFleetByTitleHostAndWord; testAtTheLargestTextARowKeepsItsWord is testAtTheLargestTextARowIsDrawnTallerAndReadsItsWord.

The first of the two tasks that were one: the Fleet's screen, the topic's, and every way to them on the iPhone and on the iPad. The old conductors' screen goes in this task, not the next, because the Fleet's list against an older gateway is that screen's list moved, and the iPad's existing suites (`IPadUITests`, `KeyMapUITests`, on `stream-basic`, an older gateway) reach it through the sidebar's entry and ⌘3, which now lead to the Fleet. Task 11b then moves the palette and the health view to the fleet and retires `ConductorsModel`, which the palette still uses until then.

**Files:**
- Create: `app/AgentInbox/Views/FleetView.swift`, `app/AgentInbox/Views/FleetRowViews.swift`, `app/AgentInbox/Views/TopicView.swift`, `app/AgentInboxUITests/FleetUITests.swift`
- Delete: `app/AgentInbox/Views/ConductorsView.swift`
- Modify: `app/AgentInbox/Views/RootView.swift` (`Destination`: `.fleet` and `.topic(String)` in, `.conductors` out; `content`, `columnPath`, `show(_:)`, `go(to:)`, `windowCommand`'s `.showFleet`, `DestinationScreen`), `app/AgentInbox/Views/SidebarView.swift`, `app/AgentInbox/Views/StreamView.swift:416-444` (the toolbar), `app/AgentInbox/Views/KeyCommands.swift:692` (`.showFleet`'s title is `Lines.fleet`)
- Modify tests: `app/AgentInboxUITests/SideUITests.swift:72,164` and `AccessibilityUITests.swift:261`: `app.buttons["more-menu"].tap(); app.buttons["Conductors"].tap()` becomes `app.openFleet()`, a helper added to `StreamUITests.swift`'s extension (Produces).
- Test: `FleetUITests.swift`

**Interfaces:**
- Consumes: Tasks 3 to 7 (`FleetSections`, `FleetRow`, `ConductorRow`, `TopicRow`, `HostLine`, `FleetHeader`, `FleetModel` with `rowsShown(_:by:)`, `InboxApp.refusalLine`); `SessionDetailView`, `StewardDetailView`, `showsFleet`, `StripView`, `notingKeys`, `Lines.search`; `WriteOp.digest(steward:)`.
- Produces:
  - `Destination.fleet` and `Destination.topic(String)`; `Destination.conductors` goes.
  - `enum FleetPart: Hashable { case needsYou, conductors, topics, hosts }`; `SidebarSection` is `inbox`, `read`, `fleet(FleetPart)`. The sidebar's Fleet group lists `Needs you`, `Stewards and conductors`, `Topics`, `Hosts`, identified `sidebar-needsYou`, `sidebar-conductors`, `sidebar-topics`, `sidebar-hosts`; each shows the Fleet in the content column, scrolled to that part.
  - `struct FleetView: View { let app: InboxApp; @Binding var path: [Destination]; var part: FleetPart? = nil; var shown: Destination? = nil }`: a `List` under the navigation title `Fleet`, with
    - the strip, then the header line (`fleet-header`, one element whose label is the segments joined by ` · `), the segments `FleetHeader.segments(connection: app.connection, refusal: app.refusalLine, snapshot: fleet.snapshot, health: app.health, clock: fleet.clock(now: app.now()), timeZone: app.timeZone, now: app.now())`; then the model's `line` when it has one;
    - `Needs you {n}`: `FleetRow`s, each with its host beside its title; `Stewards and conductors`: `ConductorRow`s; `Topics`: `TopicRow`s, and `Topics cut at 8 KB` while `sources.channels.truncated`; then, for each host, `Sessions · {host}` with `HostLine` under it, its rows, and `Stopped {n} ›`, a disclosure group closed at first (`fleet-stopped-{host}`), as the stream's unreachable hosts are drawn;
    - each section's heading carries an identifier, since the iPad's sidebar shows entries with two of the same words: `fleet-section-needsYou`, `fleet-section-conductors`, `fleet-section-topics`, `fleet-section-host-{host}`; a heading's label is its `Lines` member as it stands;
    - `.searchable(text: $query.notingKeys, prompt: Text(verbatim: Lines.search))`, which filters by `FleetSections.matching`; pull to refresh, `fleet.refresh()`;
    - `showsFleet(app, .fleet)`; `@State private var viewID = UUID()`, and `fleet.rowsShown(_:by: viewID)` told the session rows on screen, in the list's order, as each appears and goes (`onAppear`, `onDisappear`), and `[]` when the screen goes; it reads `fleet.ticks`, so its header, ages and grey follow each tick.
    - Against an older gateway (`!fleet.servesSessions`): `Stewards and conductors` alone, each row `ConductorsView.row(_:)` moved as it stands: the plain button `conductor-{name}` over its two texts, the name and `Lines.conductor(role:host:running:)`, a tap opening its chat by `fleet.openChat(session:)`, and slice 1's bordered `Digest` beside a steward's, which places `flow.write(.digest(steward:))`. `IPadUITests` and `KeyMapUITests` read `app.staticTexts["director"]` and tap `app.buttons["conductor-director"]` there, unedited.
  - Rows (`FleetRowViews.swift`), each one accessibility element with the presentation's label, a button trait, at least 44 pt tall, in the secondary colour while grey:
    - a session's (`fleet-session-{id}`): the word in `Theme.kind` (none for a status this build does not know), the title, the role mark, the age at the trailing edge; under them the reason, then the last line, then `as of {time}`. A tap pushes `.session(id)`.
    - a conductor's (`conductor-{name}`, the identifier slice 1 gave it): the name and `+{topic}`, the word and reason of its Session, its line. A tap pushes `.steward(name)` for a steward and `.session(sessionId)` for the director; with `sessionId` `nil` the row is not a button.
    - a topic's (`fleet-topic-{channel}`): `+{channel}` over its line. A tap pushes `.topic(channel)`.
  - `struct TopicView: View { let app: InboxApp; let channel: String; @Binding var path: [Destination] }`: the navigation title `+{channel}`; `Purpose` over the topic's purpose; its row's line; `Subscribers listed` over each name; `Steward {name}`, a button that pushes `.steward(name)`, or `No steward`; `showsFleet(app, .topic(channel))`.
  - The stream's toolbar on an iPhone (`UIDevice.current.userInterfaceIdiom != .pad`, as `RootView.go(to:)` tells the two apart; `StreamView.swift` imports UIKit already) gains a `Fleet` button (`fleet`, symbol `square.grid.2x2`) before Search, which pushes `.fleet`; the ⋯ menu loses `Conductors`. On an iPad and a Mac the sidebar is the way, and the stream's toolbar keeps its three buttons.
  - **If the four do not fit** beside the title on the iPhone 17 (`SplitColumns.content` reserves 350 pt for "the stream's title and its three buttons", and a bar too narrow puts buttons in an overflow menu, where `fleet`, `search`, `history` and `more-menu` stop being hittable; Step 4 shows which): Fleet takes History's place in the iPhone's bar and History (`Lines.history`) joins the iPhone's ⋯ menu, first. Then the waits for and taps on `app.buttons["history"]` in `HistoryUITests.swift:28,233-234` and `AccessibilityUITests.swift:150-151` become `app.openHistory()`, a helper beside `openFleet()`: on an iPhone it waits for `buttons["more-menu"]`, taps it and taps `buttons["History"]`; on an iPad it waits for `buttons["history"]` and taps it. The commit's message says which of the two bars was built.
  - ⌘3 (`go(to: .fleet)`): on the iPhone the stack becomes the Fleet alone; on the iPad the content column shows the Fleet (`section = .fleet(.needsYou)`). Its command reads `Fleet`.
  - `show(_:)`: `.fleet` goes to the content column; `.session`, `.steward` and `.topic` to the detail column. `chatGoesOnToThePass` stays `section == .inbox`.
  - `XCUIApplication.openFleet()` in `StreamUITests.swift`'s extension, `@MainActor`: a tap on `buttons["fleet"]` on an iPhone, and on an iPad (`showsColumns`) on `staticTexts.matching(identifier: "sidebar-needsYou").firstMatch`, the Fleet at its top.

- [ ] **Step 1: Write the failing UI tests**

```swift
import XCTest

@MainActor
final class FleetUITests: XCTestCase {
    nonisolated(unsafe) var app: XCUIApplication!
    override func setUp() {
        app = MainActor.assumeIsolated { XCUIApplication() }
    }
    private func launch(_ fixture: String = "fleet-basic", extra: [String] = []) {
        app.launchArguments = ["-AIFixture", fixture, "-AIFixtureNow", "2026-11-07T22:20:05.000Z"] + extra
        app.launch()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        app.openFleet()
    }
    private func element(_ id: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: id).firstMatch }
    /// Scrolls the Fleet up until `e` is in the list: a `List` draws its rows as they come on screen.
    private func reach(_ e: XCUIElement) { for _ in 0..<6 where !e.exists { app.swipeUp() } }
    static let ares = "fleet-session-0a1b2c3d-1794000000", andoria = "fleet-session-7f6e5d4c-1794002400"
    static let positron = "fleet-session-9b8a7c6d-1794005000", clio = "fleet-session-1a2b3c4d-1794000600"
    static let steward = "fleet-session-5e6f7a8b-1794003600"

    /// §10.1, C10.2, C3.7's sections. A heading is found by its identifier: on the iPad the sidebar's entries read
    /// `Stewards and conductors` and `Topics` too.
    func testTheFleetShowsItsHeaderAndItsSectionsInOrder() {
        launch()
        XCTAssertTrue(element("fleet-header").waitForExistence(timeout: 60))
        let header = NSPredicate(format: "label == %@", "Live · synced 0 s ago · hera 4 · remotes 2 · clio unreachable 2h")
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: header, evaluatedWith: element("fleet-header"))], timeout: 60), .completed)
        var above: XCUIElement?
        for (id, heading) in [("fleet-section-needsYou", "Needs you 2"), ("fleet-section-conductors", "Stewards and conductors"),
                              ("fleet-section-topics", "Topics"), ("fleet-section-host-hera", "Sessions · hera")] {
            let found = element(id)
            reach(found); XCTAssertTrue(found.waitForExistence(timeout: 60), heading)
            XCTAssertEqual(found.label, heading)
            // Each section stands under the one before it, read while both are in the list (a swipe moves every frame).
            if let above, above.exists { XCTAssertGreaterThan(found.frame.minY, above.frame.minY, heading) }
            above = found
        }
        reach(app.staticTexts["2 archived"]); XCTAssertTrue(app.staticTexts["2 archived"].exists)   // hera's line, under its heading
        for text in ["Sessions · andoria-08", "Sessions · clio", "unreachable since 12:14"] {
            reach(app.staticTexts[text]); XCTAssertTrue(app.staticTexts[text].exists, text)
        }
    }

    /// §15: a row is one element that reads its word, its reason and its last line; no colour says any of it. The said and
    /// the doing lines are read on rows of the first screen, the two of Needs you: fixture mode's clock stands still, so
    /// the on-screen read asks once, for the rows that had appeared (Conventions).
    func testARowReadsItsWordReasonAndWhatItLastSaid() {
        launch()
        let row = element(Self.ares)
        XCTAssertTrue(row.waitForExistence(timeout: 60))
        let spoken = NSPredicate(format: "label == %@", #"Needs you, ares-pipeline, on hera, 1 waiting on you, 11 minutes ago. said 14:08 "I compared the two migration files. File (1) only renames columns; file (2) also rewrites the archive index.""#)
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: spoken, evaluatedWith: row)], timeout: 60), .completed)
        XCTAssertEqual(element(Self.steward).label, "Needs you, conductor-nix-steward, on hera, 1 waiting on you, steward, 9 minutes ago. doing: watcher armed")
        // Each further row is reached, then read, in the list's order, so that a swipe never passes one not yet read.
        reach(element("conductor-director"))
        XCTAssertEqual(element("conductor-director").label, "director, Idle, at its prompt. running · last scan 40 s ago")
        reach(element("conductor-nix-steward"))
        XCTAssertEqual(element("conductor-nix-steward").label, "nix-steward, +nix-config, Needs you, 1 waiting on you. tick 15 · open 6 · active 2 · last post 19m ago")
        reach(element("fleet-topic-nix-config"))
        XCTAssertEqual(element("fleet-topic-nix-config").label, "+nix-config. 12 posts in 7 days · last 18:48Z · 3 members")
        reach(element(Self.clio))
        XCTAssertTrue(element(Self.clio).label.hasPrefix("Unreachable, pi-translate, on clio, clio unreachable since 12:14, 2 hours ago"))
        XCTAssertTrue(element(Self.clio).label.hasSuffix("as of 12:13"))
    }

    /// §10.7: three taps from the Inbox reach a chat with any session: Fleet, the session, Chat. The session's doing line,
    /// which its row below the first screen is never asked for here, shows on its detail.
    func testThreeTapsReachAChatWithASession() {
        launch()
        reach(element(Self.andoria)); element(Self.andoria).tap()
        XCTAssertTrue(app.buttons["session-chat"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["session-doing"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.staticTexts["session-doing"].label, "workflow: ledger-check · 3/5 · 6m12s")
        app.buttons["session-chat"].tap()
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.navigationBars["ledger-semantics"].exists)
    }

    /// C1.6: a Positron session's row shows its title; its detail and the chat from it are titled Positron item.
    func testAPositronSessionsScreensAreTitledPositronItem() {
        launch()
        reach(element(Self.positron))
        XCTAssertTrue(element(Self.positron).label.contains("positron-eval-harness"))
        element(Self.positron).tap()
        XCTAssertTrue(app.navigationBars["Positron item"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.staticTexts["session-title"].label, "positron-eval-harness")
        XCTAssertFalse(app.navigationBars["positron-eval-harness"].exists)
        app.buttons["session-chat"].tap()
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.navigationBars["Positron item"].exists && !app.navigationBars["positron-eval-harness"].exists)
    }

    /// §10.5: a topic's screen, and its steward one tap on.
    func testATopicShowsItsPurposeSubscribersAndSteward() {
        launch()
        reach(element("fleet-topic-nix-config")); element("fleet-topic-nix-config").tap()
        XCTAssertTrue(app.navigationBars["+nix-config"].waitForExistence(timeout: 60))
        for text in ["Purpose", "nix-config changes, pins and host rollouts", "Subscribers listed", "ares-1", "nix-1"] {
            XCTAssertTrue(app.staticTexts[text].exists, text)
        }
        app.buttons["Steward nix-steward"].tap()
        XCTAssertTrue(app.staticTexts["Status"].waitForExistence(timeout: 60))
    }

    /// Review Focus 4, §10.2: each of the nine words shows as its text with its reason, a status this build does not know
    /// shows its reason alone, and the stopped sessions wait in their collapsed group.
    func testEveryWordShowsWithItsReason() {
        launch("fleet-words")
        XCTAssertTrue(app.staticTexts["Needs you 1"].waitForExistence(timeout: 60))
        XCTAssertTrue(element("fleet-header").label.hasSuffix("mail paused on hera · Topics unreadable: agent-mail channels failed · Mail pause unknown: agent-mail doctor failed · Last responses unreadable: agent-deck session output failed"))
        // In the list's order, top to bottom, so that each `reach` only goes on down: Needs you's row, the conductor, the
        // Topics line, hera's rows, its stopped group, clio's row.
        XCTAssertTrue(element("fleet-session-e0000001-1794100000").label.hasPrefix("Needs you, w-needs, on hera, menu open, not yet in the inbox"))
        reach(element("conductor-quiet-steward"))
        XCTAssertEqual(element("conductor-quiet-steward").label, "quiet-steward, +quiet. not running")
        reach(app.staticTexts["Topics cut at 8 KB"]); XCTAssertTrue(app.staticTexts["Topics cut at 8 KB"].exists)
        let rows: [(Int, String)] = [
            (2, "Error, w-error, on hera, authentication failed"),
            (3, "Limited, w-limited, on hera, usage limit, resets 16:00"), (4, "Paused, w-paused, on hera, paused since 21:00Z, steward"),
            (5, "Stale, w-stale, on hera, no pane progress since 13:40"), (6, "Working, w-working, on hera, background agent running"),
            (7, "Idle, w-idle, on hera, at its prompt; a watcher is armed"), (8, "Idle, w-ops, on hera, at its prompt, conductor"),
            (9, "w-new, on hera, napping until 15:00"),
        ]
        for (n, prefix) in rows {
            let row = element("fleet-session-e000000\(String(n, radix: 16))-1794100000"); reach(row)
            XCTAssertTrue(row.label.hasPrefix(prefix), prefix)
        }
        let stopped = element("fleet-stopped-hera"); reach(stopped)
        XCTAssertEqual(stopped.label, "Stopped 2 ›")
        XCTAssertFalse(element("fleet-session-e000000a-1794100000").exists)
        stopped.tap()
        let queued = element("fleet-session-e000000b-1794100000"); reach(queued)
        XCTAssertTrue(queued.label.hasPrefix("Stopped, w-queued, on hera, queued; starts when its group has room"))
        reach(element("fleet-session-e000000c-1794100000"))
        XCTAssertTrue(element("fleet-session-e000000c-1794100000").label.hasPrefix("Unreachable, w-far, on clio, clio unreachable since 12:14"))
    }

    /// Review Focus 5, C3.7 "An older gateway": slice 1's conductors list, no counts, no topics, and chats still open.
    /// The iPad's sidebar holds the words `Topics` and `Stewards and conductors`, so the sections are asked for by their
    /// identifiers.
    func testAnOlderGatewayShowsTheConductorsList() {
        launch("stream-basic")
        XCTAssertTrue(app.staticTexts["director · hera · running"].waitForExistence(timeout: 60))
        XCTAssertEqual(element("fleet-header").label, "Live · synced 0 s ago")
        XCTAssertTrue(element("fleet-section-conductors").exists && app.buttons["Digest"].exists)
        XCTAssertFalse(element("fleet-section-topics").exists || element("fleet-section-needsYou").exists)
        XCTAssertFalse(app.staticTexts["Item not found."].exists)
        app.buttons["conductor-director"].tap()
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 60))
    }

    /// The search filters the Fleet by title, host and word; its field's text is John's own typing (CC-16).
    func testSearchFiltersTheFleet() {
        launch()
        XCTAssertTrue(element(Self.ares).waitForExistence(timeout: 60))
        app.swipeDown()
        let field = app.searchFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 60)); field.tap(); field.typeText("ledger")
        XCTAssertTrue(element(Self.andoria).waitForExistence(timeout: 60))
        XCTAssertTrue(element(Self.ares).waitForNonExistence(timeout: 60))
    }

    /// At the largest text a row stacks and keeps its word and reason whole (§15).
    func testAtTheLargestTextARowKeepsItsWord() throws {
        try XCTSkipIf(onTheMac, "Dynamic Type's launch argument is not yet tried on the Mac (README, the Mac's runbook)")
        launch(extra: ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"])
        let row = element(Self.ares)
        XCTAssertTrue(row.waitForExistence(timeout: 60))
        XCTAssertTrue(row.label.hasPrefix("Needs you, ares-pipeline, on hera, 1 waiting on you"))
        XCTAssertGreaterThan(row.frame.height, 88)
    }
}
```

- [ ] **Step 2: Run** `cd app && xcodebuild test -scheme AgentInbox -destination 'platform=iOS Simulator,name=iPhone 17,OS=26.4.1' -only-testing:AgentInboxUITests/FleetUITests`. Expected: FAIL to compile, `value of type 'XCUIApplication' has no member 'openFleet'`.

- [ ] **Step 3: Implement** the Produces block, the deletion and the named edits. The three new view files import SwiftUI and AgentInboxCore only. `FleetView` on an iPad binds its list's selection to the row of `shown` (Task 12 gives it more). `CommandPaletteView` and `ConductorsModel` are not touched: the palette lists the conductors as before until Task 11b. Regenerate the project.

- [ ] **Step 4: Run** `FleetUITests`, `FleetDetailUITests`, `SideUITests`, `IPadUITests`, `KeyMapUITests` and `AccessibilityUITests` on the iPhone 17 and the iPad Pro 13-inch (M5); and, for the iPhone's bar with its fourth button, `StreamUITests` and `HistoryUITests` on the iPhone 17. Expected: `** TEST SUCCEEDED **`; `IPadUITests` and `KeyMapUITests` pass unedited (`sidebar-conductors`, `conductor-director` and ⌘3 still lead to the director). If a test cannot tap `fleet`, `search`, `history` or `more-menu` on the iPhone 17, the four do not fit: build the other bar (Produces), make its named edits, and run this step again. Then the Catalyst pair and `app/scripts/check-copy.sh`.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInbox/Views/FleetView.swift app/AgentInbox/Views/FleetRowViews.swift app/AgentInbox/Views/TopicView.swift \
  app/AgentInbox/Views/ConductorsView.swift app/AgentInbox/Views/RootView.swift app/AgentInbox/Views/SidebarView.swift \
  app/AgentInbox/Views/StreamView.swift app/AgentInbox/Views/KeyCommands.swift
git add app/AgentInboxUITests/FleetUITests.swift app/AgentInboxUITests/StreamUITests.swift app/AgentInboxUITests/SideUITests.swift \
  app/AgentInboxUITests/AccessibilityUITests.swift app/AgentInbox.xcodeproj
# with the other bar only: git add app/AgentInboxUITests/HistoryUITests.swift
git status --short    # nothing but the paths above is staged
git commit -S -m "app: the Fleet: sessions by status under their hosts, conductors and topics, in the old conductors screen's place"
```

---

### Task 11b: The palette and the health view read the fleet, and ConductorsModel retired

The second of the two: the palette's conductors and sessions come from `FleetModel`, the health view names a fleet source's failure, and `ConductorsModel`, which nothing uses after that, goes with the tests that pinned it.

**Files:**
- Delete: `app/AgentInboxCore/Sources/AgentInboxCore/Side/ConductorsModel.swift`
- Modify: `app/AgentInbox/Views/CommandPaletteView.swift:23-36,143-225`, `app/AgentInbox/Views/HealthView.swift:168-176`
- Modify tests:
  - `Tests/AgentInboxCoreTests/SideModelsContractTests.swift`: the six tests under `// MARK: The conductors` (:614-717: `theFleetsConductorsAreListedWhole`, `aFailedLoadLeavesTheListAndShowsWhy`, `openingAChatAlwaysAsksHera`, `theFakeGatewayOpensTheDirectorsAndAStewardsChat`, `aChatThatCannotBeOpenedShowsWhy`, `aConductorWithNoSessionHasNoChatToOpen`) are removed, their behaviour pinned since Task 4 by `FleetModelContractTests` (`anOlderGatewayShowsTheConductorsAlone`, `aReadThatFailsKeepsTheSnapshotAndSaysWhy`). `ConductorsModel` leaves three tests: the list of `theModelsBelongToTheMainActorAndTheKindIsSendable` (:195-203); `theModelsAreObservable` (:206-229), which loses its conductors line and its `/v1/fleet` script; and `eachSideModelShowsTheConnectionsOfflineLine` (:233-251), which loses its `conductors` lines. The helpers `conductor(_:role:session:chat:topic:)` and `fleet(_:)` (:102-115), which nothing then calls, go with them.
  - `Tests/AgentInboxCoreTests/SideModelsTests.swift:32-36` (`conductorsAndReviews`): its conductors lines read the fleet through `FleetModel.show(.fleet)` and `snapshot?.conductors`.
  - `Tests/AgentInboxCoreTests/SessionChatContractTests.swift:42-50` (`theConductorsOpenTheirsTheSameWay`): through `FleetModel.openChat(session:)`.
- Test: `app/AgentInboxUITests/KeyMapUITests.swift` (one test added), `app/AgentInboxUITests/FleetUITests.swift` (one test added)

**Interfaces:**
- Consumes: `InboxApp.fleet`, `FleetModel.snapshot`, `openChat(session:)` and `line`; `showsFleet`; `Destination.session`; `Lines.fleetSourceFailed(_:)`, `Lines.sessions`.
- Produces:
  - The palette lists `Conductors` from `app.fleet?.snapshot?.conductors` and, while the fleet serves them, `Sessions` (`Lines.sessions`) from its `sessions`, after the conductors and before the items: each found by its title (its id when it has none), its host under the title, identified `palette-session-{id}`, and opened as `.session(id)` through `open`. The palette takes `showsFleet(app, .fleet)`, so the snapshot is read as it opens; a conductor opens its chat by `fleet.openChat(session:)`, as before, and the line the palette shows is `fleet.line`.
  - The health view shows, under a source of `channels`, `mail_doctor` or `session_output` whose value is `unreadable`, its `Lines.fleetSourceFailed(_:)` line, a text of its own (C10.2).

- [ ] **Step 1: Write the failing UI tests.** In `KeyMapUITests` (the iPad's keys; `palette(finding:)` is its own):

```swift
    /// §11's ⌘K, "any session": the palette finds a session of the fleet by its title and opens its detail beside the stream.
    func testThePaletteFindsASessionOfTheFleet() {
        app.terminate()
        app.launchArguments = ["-AIFixture", "fleet-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
        app.launch()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        palette(finding: "ledger")
        XCTAssertTrue(app.buttons["palette-session-7f6e5d4c-1794002400"].waitForExistence(timeout: 60))
        XCTAssertFalse(app.buttons["palette-session-0a1b2c3d-1794000000"].exists)
        app.buttons["palette-session-7f6e5d4c-1794002400"].tap()
        XCTAssertTrue(app.textFields["palette-field"].waitForNonExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["session-title"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.staticTexts["session-title"].label, "ledger-semantics")
    }
```

In `FleetUITests`:

```swift
    /// C10.2: the health view shows a fleet source's failure line beside its source. The Fleet is not opened, so the
    /// lines found are the health view's, not the Fleet's header's.
    func testTheHealthViewNamesAFleetSourcesFailure() {
        app.launchArguments = ["-AIFixture", "fleet-words", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
        app.launch()
        XCTAssertTrue(app.buttons["freshness"].waitForExistence(timeout: 60))
        app.buttons["freshness"].tap()
        XCTAssertTrue(app.navigationBars["Health"].waitForExistence(timeout: 60))
        for line in ["Topics unreadable: agent-mail channels failed", "Mail pause unknown: agent-mail doctor failed",
                     "Last responses unreadable: agent-deck session output failed"] {
            let found = app.staticTexts[line]
            for _ in 0..<6 where !found.exists { app.swipeTheDetail(up: true) }
            XCTAssertTrue(found.exists, line)
        }
    }
```

- [ ] **Step 2: Run** `KeyMapUITests/testThePaletteFindsASessionOfTheFleet` on the iPad Pro 13-inch (M5) and `FleetUITests/testTheHealthViewNamesAFleetSourcesFailure` on the iPhone 17. Expected: FAIL: `palette-session-7f6e5d4c-1794002400` never shows; `Topics unreadable: agent-mail channels failed` is not found.

- [ ] **Step 3: Implement** the Produces block, the deletion and the named edits.

- [ ] **Step 4: Run** `swift test --package-path app/AgentInboxCore` (PASS, with the named edits; `grep -rn ConductorsModel app` prints nothing), then `KeyMapUITests`, `FleetUITests`, `SideUITests` and `DialogUITests` (the health view's other test) on the iPhone 17 and the iPad Pro 13-inch (M5). Expected: `** TEST SUCCEEDED **`. Then the Catalyst pair and `app/scripts/check-copy.sh`.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInboxCore/Sources/AgentInboxCore/Side/ConductorsModel.swift app/AgentInbox/Views/CommandPaletteView.swift \
  app/AgentInbox/Views/HealthView.swift app/AgentInboxCore/Tests/AgentInboxCoreTests/SideModelsContractTests.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/SideModelsTests.swift app/AgentInboxCore/Tests/AgentInboxCoreTests/SessionChatContractTests.swift \
  app/AgentInboxUITests/KeyMapUITests.swift app/AgentInboxUITests/FleetUITests.swift
git status --short    # nothing but the paths above is staged; no file joined or left the app target, so the project is as it was
git commit -S -m "app: the palette and the health view read the fleet; the conductors' model retired"
```

---

### Task 12: The iPad and the Mac: the sorted Fleet, the selection, the inspector, the Fleet's window, the keys

**As built after the fix wave** (the whole-branch review of the app's dashboard; written at the integration, the task's text below left as the record of what was planned). In the columns one screen holds the keys, by the screen on top of the detail column: an item or a chat there holds them; under a session's detail, a steward's detail, a topic or any other screen, and with the column empty, the stream or the Fleet beside it holds them, J, K, Return and O acting on the list and C and P going to the session or the steward whose detail is on top; beside the history the screen on top holds its own; in a narrow window the screen in front holds them. `SplitColumns.ListScreen`, `DetailTop`, `Shape`, `Back`, `Keys { listHolds; target; shape; static let stack; func escapeGoesBack(depth:) -> Back? }`, `keys(list:top:compact:)` and `chatArrives(asked:shown:)` replace `fleetListHoldsKeys(showsFleet:compact:detailEmpty:itemOrChatOnTop:)`; `FleetKeyRows.chatAndPane(selected:shown:)` replaces `session(_:)`; new are `FleetKeyTarget`, `FleetModel.keyTarget(of:)`, `FleetSort.isOffered(table:servesSessions:)`, `FleetRowsOnScreen`, `InspectorRest`, `InboxApp.idledInFront` and `Lines.hiddenWhileIdle`. In the app target: `FleetView(… beside: DetailBeside?, ownWindow: Bool)` in place of `holdsKeys:` and `close:`; `StreamView(… beside:)`; the environment's `columnKeys` in place of `fleetListHoldsKeys`, and `closeWindow`; `windowOfItsOwn(_:closed:push:)`; `rootOfWindow(_:)`. The pinned test names that moved: FleetTableTests.cAndPActOnTheSelectedSessionsRow is cAndPActOnWhatTheDetailShowsElseOnTheSelectedSessionsRow; theFleetsListHoldsTheKeysBesideADetailThatTakesNone is oneScreenOfTheColumnsHoldsTheKeysByWhatIsOnTopOfTheDetail; testCommand3ShowsTheFleetAndTheKeysMoveAndOpen is testCommand3ShowsTheFleetAndJKOPAndCActOnItsList. New UI tests in FleetIPadUITests: testALaunchUnderAFixtureBeginsWithOneWindowWhateverWasLeftOpen, testBesideTheInboxTheStreamHoldsTheKeysUnderASessionsDetail, testPIsTheSelectedRowsPaneAndCOnAStewardsDetailOpensItsChat, testTheFleetsOwnWindowTakesTheKeysAndEscapeGoesBack.

**Files:**
- Create: `app/AgentInbox/Views/FleetWindowView.swift`, `app/AgentInboxUITests/FleetIPadUITests.swift`
- Modify: `app/AgentInbox/Views/FleetView.swift` (`columns` and `close`, the sort, the selection, the keys, `Open in New Window` or `Done`), `app/AgentInbox/Views/InspectorView.swift:18-48`, `app/AgentInbox/Views/RootView.swift` (`shown` for a fleet screen, `columns: true` for the content column's Fleet, the inspector's session, `SceneCover` no longer `private`), `app/AgentInbox/AgentInboxApp.swift:28-57` (the Fleet's `WindowGroup`), `app/AgentInbox/Platform/WindowSizeLimits.swift` (`static let fleet = CGSize(width: 375, height: 500)`), `app/README.md` (a section `## The dashboard` before `## Runbook`)
- Test: `FleetIPadUITests.swift`

**Interfaces:**
- Consumes: Task 11a's `FleetView`; `FleetSort`; `takesKeys`, `KeyResponder`, `ScreenCommands`, `WindowKeys`, `WindowCommands`, `KeySheetContent` (as `ChatWindowView` uses them); `SceneCover` (`RootView.swift:549`, whose `private` goes, so that the Fleet's window is covered as the chat's is); `Lines.openInNewWindow`, `Lines.done`.
- Produces:
  - **`FleetView` gains `var columns = false` and `var close: (@MainActor () -> Void)? = nil`.** A new view file may not ask UIKit for the idiom, and the content column's size class is no sign of an iPad, so the view is told: `RootView.content` passes `columns: true`, and `FleetWindowView` passes `columns: true` and its `close`; the iPhone's stack passes neither. The sort menu and the keys' list selection show while `columns`.
  - **The sort** (§11's "Fleet table that sorts by status, host or last activity"): a toolbar menu (`fleet-sort`) of `Host`, `Status`, `Last activity`, shown while `columns`. `Host` is the sections by host. `Status` and `Last activity` draw the sessions outside Needs you and the conductors' own as one unheaded run in `FleetSort`'s order, each row with its host, the stopped ones among them. The choice is view state: it is not stored.
  - **The selection**: `FleetView.shown` is the detail column's first screen; the row of `.session(id)`, `.steward(name)` or `.topic(channel)` stays selected while the detail shows it, and the sidebar's entry stays highlighted.
  - **The keys** (§11), through `takesKeys` with `listFocused`: J or ↓ and K or ↑ move a selection over the rows drawn, Return or O opens the selected row, and C and P open the chat and the pane of the selected session's row. The Fleet is active while it is in front and, on the iPad, the detail shows no item or chat. `EnvironmentValues.fleetListHoldsKeys` (`@Entry`, `false`) is set by `RootView` on the detail column while the content column shows the Fleet: a session's or a steward's detail there leaves the keys to the list (its own `takesKeys` is not `active`), so that one screen holds them; on the iPhone's stack and in the Fleet's own window the detail on top holds them, as Task 9 gave it. Search stays the window's (`/`, ⌘F).
  - **The inspector** (§11, ruling 15): for a selected item that a session asks, above its pane and under the header's status line: the session's word and reason (`inspector-word`, one element, `{word} · {reason}`'s parts as two texts), then `Last response {time}` over the last response (`inspector-last-response`), drawn as the session's detail draws it. The inspector takes `showsFleet(app, .session(id))` for that session, after the selection has rested on it for 1 s (`app.sleep`), so that J and K over the stream ask for no detail on their way; against an older gateway, and for an item no session asks, it is as it was.
  - **The Fleet in a window of its own** (§11): `WindowGroup(id: "fleet")` over `FleetWindowView(app:)`, a stack whose root is `FleetView` with the session's, the steward's, the topic's, a chat's and the pane's screens pushed over it; its own keys as a chat's window has them (⌘K, `?`, Escape, Z or ⌘Z); covered as the main window is; no link opens it (`handlesExternalEvents(matching: [])`); on the Mac never narrower than `WindowSizeLimits.fleet`. `Open in New Window` in the Fleet's toolbar (`fleet-new-window`) opens it where `supportsMultipleWindows` holds and `close` is `nil`. In the Fleet's own window, where `close` is set, the toolbar shows `Done` (`fleet-window-done`, `Lines.done`) in that button's place, which calls `close`: `FleetWindowView` passes `{ dismissWindow() }`, so that the window closes by a control of the app's own, as going on closes a chat's window; the window also closes when the app's route turns to pairing, as a chat's does. Escape in it does what it does in a chat's window, and no more: XCTest's Escape reaches no app in the Simulator (Conventions), so no test could hold a window closed by it.
  - `app/README.md`, `## The dashboard`: the three fixtures and what each proves (`fleet-basic`, `fleet-words`, and every older manifest as the older gateway); that fixture mode's clock stands still, so the 30 s reads and the 90 s grey are Core tests' (`FleetModelContractTests`, `FleetPresentationTests`); that the fleet is memory-only and which two tests prove it (Review Focus 3); that the Mac's check is the Catalyst pair and no UI test runs there.

- [ ] **Step 1: Write the failing UI tests**

```swift
import UIKit
import XCTest

/// The Fleet on the iPad's columns (§11). The iPhone skips these; the Mac compiles them and runs none (the plan's rule).
@MainActor
final class FleetIPadUITests: XCTestCase {
    nonisolated(unsafe) var app: XCUIApplication!
    override func setUpWithError() throws {
        app = try MainActor.assumeIsolated {
            try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "iPad only")
            let app = XCUIApplication(); app.launchArguments = ["-AIFixture", "fleet-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launch()
            XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
            return app
        }
    }
    private func element(_ id: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: id).firstMatch }
    private func sidebar(_ part: String) -> XCUIElement { app.staticTexts.matching(identifier: "sidebar-\(part)").firstMatch }
    /// Types `key` with `modifiers` until `shown` shows, at most three times: in the iOS 26.4.1 Simulator XCTest now and
    /// then types a key without its modifier (`KeyMapUITests.command(_:_:until:)`, whose copy this is).
    private func command(_ key: String, _ modifiers: XCUIElement.KeyModifierFlags, until shown: XCUIElement) {
        for _ in 0..<3 {
            app.typeKey(key, modifierFlags: modifiers)
            if shown.waitForExistence(timeout: 3) { return }
        }
        XCTFail("\(key) with \(modifiers) showed nothing")
    }
    static let andoria = "fleet-session-7f6e5d4c-1794002400", positron = "fleet-session-9b8a7c6d-1794005000"

    func testTheSidebarsFleetGroupShowsTheFleetBesideTheDetail() {
        for (part, words) in [("needsYou", "Needs you"), ("conductors", "Stewards and conductors"), ("topics", "Topics"), ("hosts", "Hosts")] {
            XCTAssertEqual(sidebar(part).label, words)
        }
        app.row("qna:2b3b5c56de32").tap()
        XCTAssertTrue(app.staticTexts["item-question"].waitForExistence(timeout: 60))
        sidebar("hosts").tap()
        XCTAssertTrue(element(Self.andoria).waitForExistence(timeout: 60) && app.staticTexts["item-question"].exists)
        element(Self.andoria).tap()
        XCTAssertTrue(app.staticTexts["session-word"].waitForExistence(timeout: 60))
        XCTAssertTrue(element(Self.andoria).isSelected && element("fleet-header").exists)
        sidebar("inbox").tap()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60) && app.staticTexts["session-word"].exists)
    }

    func testTheFleetSortsByStatusHostAndLastActivity() {
        sidebar("hosts").tap()
        XCTAssertTrue(element("fleet-sort").waitForExistence(timeout: 60))
        element("fleet-sort").tap(); app.buttons["Status"].tap()
        XCTAssertTrue(app.staticTexts["Sessions · hera"].waitForNonExistence(timeout: 60))
        // Unreachable, then the two at work in the snapshot's order: pi-translate, positron-eval-harness, ledger-semantics.
        let clio = element("fleet-session-1a2b3c4d-1794000600"), positron = element(Self.positron), andoria = element(Self.andoria)
        XCTAssertTrue(clio.waitForExistence(timeout: 60))
        XCTAssertLessThan(clio.frame.minY, positron.frame.minY); XCTAssertLessThan(positron.frame.minY, andoria.frame.minY)
        element("fleet-sort").tap(); app.buttons["Last activity"].tap()
        // Newest first: 22:19:58, 22:19:01, 20:05:40. The block is not the main actor's, so it says so, as
        // `KeyMapUITests.settled(_:)` does; without it the test does not compile under strict concurrency.
        let newestFirst = NSPredicate { _, _ in
            MainActor.assumeIsolated { positron.frame.minY < andoria.frame.minY && andoria.frame.minY < clio.frame.minY }
        }
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: newestFirst, object: nil)], timeout: 60), .completed)
        element("fleet-sort").tap(); app.buttons["Host"].tap()
        XCTAssertTrue(app.staticTexts["Sessions · hera"].waitForExistence(timeout: 60))
    }

    func testCommand3ShowsTheFleetAndTheKeysMoveAndOpen() {
        command("3", .command, until: element("fleet-header"))
        // O opens, as Return does (`KeyMap`'s `open`, pinned in `KeyMapTests`): XCTest's Return reaches no app in the
        // iOS 26.4.1 Simulator (Conventions).
        app.typeKey("j", modifierFlags: []); app.typeKey("o", modifierFlags: [])
        // The first row drawn is Needs you's first, ares-pipeline.
        XCTAssertTrue(app.staticTexts["session-title"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.staticTexts["session-title"].label, "ares-pipeline")
        // The list keeps the keys beside a detail: the next row is Needs you's second, the steward's own session.
        app.typeKey("j", modifierFlags: []); app.typeKey("o", modifierFlags: [])
        let title = NSPredicate(format: "label == %@", "conductor-nix-steward")
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: title, evaluatedWith: app.staticTexts["session-title"])], timeout: 60), .completed)
        // C acts on the selected session from the list.
        app.typeKey("c", modifierFlags: [])
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 60))
    }

    func testTheInspectorShowsTheSessionsWordAndLastResponse() {
        app.row("qna:2b3b5c56de32").tap()
        XCTAssertTrue(app.staticTexts["item-question"].waitForExistence(timeout: 60))
        let word = element("inspector-word")
        command("i", [.command, .option], until: app.staticTexts["inspector-status"])
        XCTAssertTrue(word.waitForExistence(timeout: 60))                       // after the selection has rested 1 s
        XCTAssertTrue(word.label.contains("Needs you") && word.label.contains("1 waiting on you"))
        XCTAssertTrue(app.staticTexts["Last response 14:08"].waitForExistence(timeout: 60) && app.staticTexts["inspector-status"].exists)
    }

    /// The Fleet opens in a window of its own beside the main one, and that window's Done closes it. The windows are told
    /// by what they hold, never counted or indexed, which XCUITest does not promise (M50, `IPadUITests`' chat window): each
    /// Fleet shown has one header. The window is closed before the test ends, as the chat's test closes its own, so that
    /// no later launch finds it.
    func testTheFleetOpensInAWindowOfItsOwnAndDoneClosesIt() {
        sidebar("needsYou").tap()
        let headers = app.descendants(matching: .any).matching(identifier: "fleet-header")
        let two = NSPredicate(format: "count == 2"), one = NSPredicate(format: "count == 1")
        XCTAssertTrue(element("fleet-new-window").waitForExistence(timeout: 60))
        XCTAssertFalse(app.buttons["fleet-window-done"].exists)                 // the main window's Fleet offers no Done
        element("fleet-new-window").tap()
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: two, evaluatedWith: headers)], timeout: 60), .completed)
        // Only the Fleet's own window offers Done. Escape is not typed: XCTest's reaches no app in this Simulator.
        XCTAssertEqual(app.buttons.matching(identifier: "fleet-window-done").count, 1)
        app.buttons["fleet-window-done"].tap()
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: one, evaluatedWith: headers)], timeout: 60), .completed)
    }
}
```

- [ ] **Step 2: Run** `cd app && xcodebuild test -scheme AgentInbox -destination 'platform=iOS Simulator,name=iPad Pro 13-inch (M5),OS=26.4.1' -only-testing:AgentInboxUITests/FleetIPadUITests`. Expected: FAIL, `fleet-sort` never shows.

- [ ] **Step 3: Implement** the Produces block. `FleetWindowView.swift` imports SwiftUI and AgentInboxCore only; the window's size limit is set where `ChatWindowView` sets its own (`#if targetEnvironment(macCatalyst)`). Write the README's section. Regenerate the project.

- [ ] **Step 4: Run everything.** `swift test --package-path app/AgentInboxCore`; the full UI suite on the iPhone 17, then on the iPad Pro 13-inch (M5): `cd app && xcodebuild test -scheme AgentInbox -destination '<destination>'`. Expected: `** TEST SUCCEEDED **` on both, the tests of phase 2A passing and skipped as on `main`, the suites of this plan passing (`FleetIPadUITests` skipped on the iPhone). Then the Catalyst pair: `** BUILD SUCCEEDED **` and `** TEST BUILD SUCCEEDED **`, which is the Mac's whole check; no test runs there and the app is not launched. `app/scripts/check-copy.sh` prints `copy ok`. `grep -L 'import UIKit' app/AgentInbox/Views/Fleet*.swift app/AgentInbox/Views/TopicView.swift app/AgentInbox/Views/SessionDetailView.swift app/AgentInbox/Views/StewardDetailView.swift app/AgentInbox/Views/OpenQuestionsView.swift` lists all eight files.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInbox/Views/FleetWindowView.swift app/AgentInbox/Views/FleetView.swift app/AgentInbox/Views/InspectorView.swift \
  app/AgentInbox/Views/RootView.swift app/AgentInbox/AgentInboxApp.swift app/AgentInbox/Platform/WindowSizeLimits.swift \
  app/AgentInboxUITests/FleetIPadUITests.swift app/README.md app/AgentInbox.xcodeproj
git commit -S -m "app: the Fleet on the iPad and the Mac: sorted, selected, inspected, in its own window, by the keys"
```

---

### Task 13: The dashboard against the development gateway (the coordinator's)

Kept for the coordinator's session. It runs once the gateway's dashboard plan has landed on its branch (the snapshot, the frame, the three reads, the health sources, and the development fleet of C4.6: `dev-remote`, `devbin/agent-mail`, `dev-fleet set`), in the Simulator only. The Mac app is not launched.

**Files:**
- Modify: `app/README.md` (a new section `### Phase 2B's dashboard run` under `## Runbook`, a table with the columns `# | Path | Expected | Result (date)`, its first three the table's below)

**Interfaces:**
- Consumes: everything above; from the gateway's dashboard plan: `gateway/bin/agent-inbox --env dev dev-fleet up`, `dev-fleet run`, `serve`, `pair --name Simulator`, and `dev-fleet set <title> [status=<s>] [substate=<s>] [detail=<text>] [background=<kind>[:<task>] | background=none] [archived=<bool>]`, `dev-fleet set --remote dev-remote reachable=<bool>`, `dev-fleet set --mail paused=<bool>` (C4.6); the fleet's sessions `dev-menu`, `dev-steward`, `dev-positron`, `dev-ops`, `dev-quiet-steward` and those of `dev-remote`.
- Produces: the run table, each row's result and date.

- [ ] **Step 1: Check the full suites first**, as Task 12's Step 4 does. Expected: every test passes.

- [ ] **Step 2: Bring up the development gateway** from the gateway's worktree at its reviewed head, as its README's "The development gateway" says: `dev-fleet up`, `dev-fleet run` in a terminal of its own, `serve` in another. Nothing under `~/.local/share/agent-inbox`, no live tmux server, no `launchctl`.

- [ ] **Step 3: Pair the iPhone 17 (26.4.1) Simulator** as phase 2A's run did (`pair --name Simulator`, `xcrun simctl openurl booted '<link>'`, Open, John's `y` at hera's terminal). Expected: `Confirm on hera: NNN NNN`, then the stream.

- [ ] **Step 4: Run each row and record what shows.**

| # | Path | Expected |
|---|---|---|
| 1 | Inbox, the Fleet button | `Fleet`; the header `Live · synced {n} s ago · hera {n} · remotes {n}`; Needs you first, then Stewards and conductors, Topics, Sessions by host, `Stopped {n} ›` closed |
| 2 | Each of the fleet's sessions against C4.6's list | each of the nine words with the reason C3.8 gives its row; `queued` under Stopped with `queued; starts when its group has room`; the archived one absent and counted in `{n} archived` |
| 3 | A row left on screen for a minute | its `said {time} "…"` or `doing: …` line; the gateway's log shows `session output` for the rows on screen alone, each at most once a minute |
| 4 | `dev-fleet set dev-idle status=running substate=running` while the Fleet shows (`dev-idle`, since `dev-menu` holds an open poll and Needs you precedes Working) | the row turns Working `turn running` within about 15 s (hera's next listing, the engine's next tick, the frame, then the read), with no pull |
| 5 | `dev-fleet set --remote dev-remote reachable=false` | its sessions Unreachable, greyed, `as of {time}`; the header's `dev-remote unreachable {age}`; `reachable=true` brings them back |
| 6 | `dev-fleet set --mail paused=true` | within 5 minutes the header's `mail paused on hera` |
| 7 | The Fleet left open and untouched for 3 minutes | ages advance; nothing greys while the gateway answers; stop `serve`: at 90 s every value greys and the header reads `as of {time}`; start it again: the first frame's lower revision brings a fresh snapshot |
| 8 | Fleet, a session, Chat | three taps to the composer; a message goes by the direct route and the reply joins |
| 9 | `dev-positron`: its row, its detail, Chat | the row shows its title; the detail's and the chat's navigation titles read `Positron item`; Home, then back: the Fleet reloads, and the app switcher's card showed nothing |
| 10 | A session's detail | word, reason, `Doing` when it does something, `Last response {time}` as Markdown, its open item answered from the detail with the strip's Undo, Pane read-only |
| 11 | `dev-steward`'s detail | STATUS's line, purpose, members, `D-n` lines, its open question answered inline; `Read DIGEST.md` shows the file; `Digest` holds, and its reply lands in the steward's chat |
| 12 | `dev-quiet-steward` | Paused `paused since {HH:MM}Z`: its steward-state.json holds `paused` (C4.6), and Paused precedes Stale (C3.8), though its STATUS is older than two ticks; its detail's Status line reads `tick … last post …`, or `no STATUS`, as its STATUS stands |
| 13 | `dev-ops` | among hera's sessions with the mark `conductor`; its chat opens by the direct route |
| 14 | A topic | `+{channel}`, its posts, last post and members; `Steward {name}` opens the steward |
| 15 | An item's header | opens its session's detail, a steward question's its steward's |
| 16 | The iPad Pro 13-inch (M5) Simulator with the hardware keyboard | the sidebar's four Fleet entries; ⌘3; J, K, Return; the sort; the selection kept; ⌥⌘I's word and last response; the Fleet in its own window |
| 17 | The app's store after the run (`sqlite3` on the Simulator's container, read-only) | no session title that only the fleet served, no said line, no last response |

- [ ] **Step 5: Tear down** with Ctrl-C on `serve` and on `dev-fleet run`, then `dev-fleet down`.

- [ ] **Step 6: Commit**

```bash
git add app/README.md
git commit -S -m "app: record phase 2B's dashboard run against the development gateway"
```

---

## Appendix A: the lines this plan adds

These extend the slice-1 and phase 2A appendices, which stay as they are. Each member is in `Lines.swift`'s `// MARK: Phase 2B: the dashboard`. The status reasons and the doing lines are the gateway's (C3.8, C11.9) and pass through no member.

| Line | Member | Source |
|---|---|---|
| `Unreachable`, `Needs you`, `Error`, `Limited`, `Paused`, `Stale`, `Working`, `Idle`, `Stopped`; nothing for any other status | `fleetWord(_:)` | C3.8's Word column |
| `{host} {n}` | `fleetHostCount(_:_:)` | C11.10, C10.2 |
| `remotes {n}` | `fleetRemotes(_:)` | C11.10, C10.2 |
| `mail paused on {host}` | `mailPaused(on:)` | C11.10, C10.2 |
| `mail paused on {host} as of {time}`, while `sources.mail_doctor` is grey against the snapshot's `at` or the snapshot is old, `{time}` from the doctor's `as_of` | `mailPaused(on:asOf:)` | C3.7's grey for a Host's `mail_paused` (the fix wave's ruling on F15) |
| `Topics unreadable: agent-mail channels failed`, `Mail pause unknown: agent-mail doctor failed`, `Last responses unreadable: agent-deck session output failed` | `fleetSourceFailed(_:)`, by `channels`, `mail_doctor`, `session_output` | C11.10, C10.2 |
| `Needs you {n}` | `needsYou(_:)` | C11.10 |
| `Stewards and conductors` (the section and the sidebar's entry) | `stewardsAndConductors` | C11.10 |
| `Topics` (the section and the sidebar's entry) | `topics` | C11.10 |
| `Sessions · {host}` | `sessionsOn(_:)` | C11.10 |
| `{n} archived` | `archived(_:)` | C11.10 |
| `unreachable since {time}` | `hostUnreachableSince(_:)` | C11.10 |
| `Stopped {n} ›` | `stoppedGroup(_:)` | C11.10 |
| `Needs you` (the sidebar's entry) | `needsYouEntry` | C11.10 |
| `Status` (a sort order, and a steward's detail's heading), `Host`, `Last activity` | `status`, `sortHost`, `sortLastActivity` | C11.10 |
| `now`, `{n}m`, `{n}h`, `{n}d` in a row's age; `{n} s`, `{n}m`, `{n}h`, `{n}d` inside `… ago` | `Ages.short(seconds:)`, `Ages.within(seconds:)` | C11.10 |
| `doing: {doing}` | `doing(_:)` | C11.10, C3.7 |
| `said {time} "{said}"`, `said "{said}"` | `said(_:at:)` | C11.10, C3.7 |
| `director`, `steward`, `conductor` | `roleMark(_:)` | C11.10 |
| `+{topic}`, `+{channel}` | `plus(_:)` | C11.10 |
| `tick {tick} · open {open} · active {active} · last post {age} ago`, ending `last post none` without one | `stewardLine(tick:open:active:lastPost:)` | C11.10 |
| `doorbell missing`, `no STATUS`, `not running` | `doorbellMissing`, `noStatus`, `notRunning` | C11.10 |
| `running · last scan {age} ago`, `running` while health gives no last pass, `not running` | `directorLine(running:lastScan:)` | C11.10 (the middle form is this plan's, the line's first segment alone) |
| `{n} posts in 7 days`, `1 post in 7 days` | `posts(_:)` | C11.10 |
| `last {HH:MM}Z`, `last post none` | `lastPost(_:)` | C11.10 |
| `{n} members`, `1 member` | `members(_:)` | C11.10 |
| `Topics cut at 8 KB` | `topicsCut` | C11.10 |
| `Hidden while this Mac is idle`, in the Fleet's list while the Mac has idled in front | `hiddenWhileIdle` | the device's own (the fix wave's ruling on M20; §13.13, C1.6) |
| `Nothing to show while hera is unreachable`, in the Fleet's list under its header where there is no snapshot to draw and hera cannot be reached (`FleetHeader.listLine`) | `nothingToShowWhileUnreachable` | C11.10 (the ruling on surprise 2 of the second run on the development gateway; C1.6) |
| `Purpose` (a topic's and a steward's), `Subscribers listed`, `Steward {name}`, `No steward` | `purpose`, `subscribersListed`, `stewardNamed(_:)`, `noSteward` | C11.10 |
| `Last response {time}`, `Last response` | `lastResponse(at:)` | C11.10 |
| `No last response`, `Last response cut at 64 KB`, `Doing`, `Open items` | `noLastResponse`, `lastResponseCut`, `doingHeading`, `openItems` | C11.10 |
| `Members`, `Open questions`, `Decisions`, `Read DIGEST.md`, `No DIGEST.md`, `DIGEST.md cut at 32 KB` | `membersHeading`, `openQuestions`, `decisions`, `readDigest`, `noDigest`, `digestCut` | C11.10 |
| `{name} · {host} · {harness}` | `member(name:host:harness:)` | C11.10 |
| `{decision} {HH:MM}Z · {q_id} {letter} · by John`, `… · by steward default`, `… · by a worker`, `… · by {who}`; without a q-id, no ` · {q_id} {letter}`; without a letter, the q-id alone | `decision(_:at:qId:letter:by:who:)` | C11.10 (the last form is this plan's) |
| `{HH:MM}Z`, a steward's and a topic's UTC time | `hmZ(_:)` | C11.0 |
| `{word}, {title}, on {host}, {reason}, {role}, {age} ago`, each missing part left out, then `. {last line}`, `. as of {time}` for a last line that its own read greys (once, when the row's reads the same), and `. as of {time}` for the row | `fleetRowSpoken(word:title:host:reason:role:age:after:)` | §15, as slice 1's `rowSpoken` |
| `{name}, +{topic}, {word}, {reason}. {line}`, each missing part left out, then `. as of {time}` while the row is grey | `conductorRowSpoken(name:topic:word:reason:line:asOf:)`, `asOf` `nil` when left out | §15 |
| `+{channel}. {line}`, then `. as of {time}` while the row is grey | `topicRowSpoken(name:line:asOf:)`, `asOf` `nil` when left out | §15 |
| `Sessions`, the palette's section | `sessions` | §11's ⌘K row, "any session" (this plan's) |

Lines this plan shows that already exist: `Fleet` (`Lines.fleet`: the title, the sidebar's group, ⌘3's command and the stream's button), `as of {time}` (`Lines.asOf(_:)`, given `hm`), `{host} unreachable {age}` (`Lines.hostUnreachable(_:age:)`), `Scanner silent {n} min: the stream may be incomplete`, the freshness line's first segment, `Positron item`, `Pane`, `Digest` (`Lines.stewardDigest`), `{role} · {host} · running` (`Lines.conductor(role:host:running:)`, against an older gateway), `Chat with this session in the pane for now.`, `Search`, `Conductors` (the palette's section), `Open in New Window`, `Inspector`, `Hosts` (`Lines.hosts`, the health view's heading, here the sidebar's entry too: C11.10), `Chat` (`Lines.chatAction`, on a session's and a steward's detail: C11.10), `Done` (`Lines.done`, the Fleet's own window's), `History` (`Lines.history`, in the ⋯ menu only if Task 11a builds its other bar). None of these is declared again: a second `Lines.hosts` would not compile. Every other text on these screens is the gateway's, shown as it stands: a title, a `reason.text`, a `doing`, a said line, a last response, a purpose, a member's cells, a decision's option and `who`, DIGEST.md, and a refusal's line.

## Order with the other plans

- **The contracts** on `work/docs-2b` at 2527628 come first; they are in place. This plan and the gateway's dashboard plan are written against them and against the merged phase 2A code.
- **Phase 2A merged to `main`** is this plan's base: `work/app-3` is made from it. From phase 2A's app plan it takes `SessionChat`, `ChatOpening`, `EscapeAction`, `ReplySheet` and the chat's pinned bars; from the Mac plan, `forgetsPositronText`, `FrontDriver`, `FrontRule`, `KeyActivity`, `notingKeys`, `SplitColumns`, `WindowSizeLimits` and `Platform.idlePurgeAfter`.
- **Tasks 1 to 12 depend on no other plan.** They run against `FakeGateway`, which Task 2 brings to C3.7.
- **What Task 13 needs from the gateway's dashboard plan, in this order:** (1) `GET /v1/fleet` whole, as C3.7 serves it, with `fleet_rev` and the `fleet` frame of C2.4; (2) `GET /v1/sessions?ids=`, `GET /v1/sessions/{session_id}` and `GET /v1/stewards/{name}` with `?digest=1`, their refusals `malformed`, `session_not_listed`, `not_a_steward` and `rate_limited`, on the fourth and fifth budgets of C3.2; (3) the health snapshot's `sources.channels`, `sources.mail_doctor` and `sources.session_output` (C10.1), which the header's failure lines and the health view read; (4) the development fleet of C4.6 that reaches every word: the sessions it lists, `dev-remote`, `devbin/agent-mail`, and `dev-fleet set` in its three forms. `POST /v1/chats` for any session is phase 2A's and has landed.
- **One test vector for both.** `fleet-full.json` is C3.7's first example with its dates moved five days back (its `at` is 2026-11-07T22:20:05Z); the gateway's plan should serialize the same example in a test of its own, so that a key the two read differently fails on one side before Task 13.
- **Merging.** The gateway first, as in phase 2A. An app of this plan against a gateway before the dashboard shows the conductors list and reads nothing new, which Task 11a proves; an app before this plan against the new gateway ignores the snapshot's new keys and reads its `fleet` frames as frames it does not know, as it does today.
- **S4** (the steward's `paused` stamp, ruling 8) is agent-mail's, in phase 2D: until it lands no production steward writes `paused`, so production serves no Paused. The development fleet's `dev-quiet-steward` holds the key (C4.6), so Task 13's row 12 sees Paused; in Tasks 1 to 12 it is proven by the fixture (`fleet-every-word`'s `w-paused`).
