# Agent Inbox App, Phase 2A Dialog Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let John talk to every session from the iPhone and iPad app: a free-text Reply on a Claude menu, Chat from a card as a held and undoable write ("Chat about this", "No, then chat"), a prose question as its session's chat that takes his text, permission dialogs answered as risky items, Send again, and a chat begun with any session, all bound to what he read and none of it ever queued offline.

**Architecture:** The wire models gain the reply call, the held Chat call and `HoldOp.chat`. `AnswerFlow` carries a Reply and a held Chat as answers with receipts (keyed by the write's `message_id`, which hera stores as `answer.answer_id`), plus a per-item sheet draft that holds John's text whenever it was not taken. One Core enum, `EscapeAction`, decides what Reply and Chat do on an item, so that no view can route a menu's Reply to the steward's letter sheet. The views add one `ReplySheet` (a Reply's and a No, then chat's), branch `ChatOpening` on the action, and keep everything else they have. `FakeGateway` and a new fixture manifest, `dialog-basic`, follow the amended contracts, so the Core tests and the UI tests prove the paths without anything live; a last task runs them against the development gateway.

**Tech Stack:** Swift 6.4.2 (language mode 6), SwiftUI, Observation, Swift Testing, XCTest UI tests, GRDB 7.11.1, XcodeGen 2.46.0 (pinned in `app/Tools`), Xcode 27.2 on hera; iPhone 17 and iPad Pro 13-inch (M5) Simulators, iOS 26.4.1.

**Spec:** `/Users/johnw/Products/agent-inbox-docs/docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` ("the contracts", `Cn`, at 4c88eb8) and `/Users/johnw/Products/agent-inbox-docs/docs/superpowers/specs/2026-11-07-agent-inbox-design.md` ("the design", `§n`, at 4c88eb8). The coordinator's rulings (`/Users/johnw/Products/agent-inbox-design/notes/scope-2/rulings.md`) bind both. This plan implements units A1 to A10 of `/Users/johnw/Products/agent-inbox-design/notes/scope-2/app-dialog-dashboard.md`; the dashboard (B0 to B11) is a later plan.

## Global Constraints

- **Where.** All work is in the worktree `/Users/johnw/Products/agent-inbox-app`, branch `work/app-2`, based on `dc08f20`. Every command starts with `cd /Users/johnw/Products/agent-inbox-app`. Paths below are relative to it.
- **Nothing touches hera's live state.** No `launchctl`; nothing under `~/.local/share/agent-inbox`; no write to the live conductor (`~/.local/share/agent-deck/conductor`); no tmux server but a test's own or the development fixture fleet's (Task 13 only); no real agent-deck or agent-mail; no device and no keychain. The development gateway (state under `~/.local/share/agent-inbox-dev`) and the Simulator are where things run, and only in Task 13.
- **Commits** are signed and stage explicit paths: `git add <paths> && git commit -S -m "app: …"`, the message ending with the attribution lines the executing session's harness supplies. No push, rebase, reset or amend.
- **TDD.** Every task writes its failing test first, runs it, implements, runs it again; except Tasks 10 and 11, which pin behaviour slice 1 built: their tests are expected to pass when first run, and a failure names the gap to fix.
- **No invisible characters** in any file this plan writes: no U+200B to U+200F, U+2028, U+2029, U+FEFF, NBSP or Tags. A test that needs a line separator or a tab builds it with `"\u{2028}"` or `"\t"` in Swift source.
- **Every line John reads is a vocabulary row.** Lines the gateway composes (`error.reason`, `receipt.text`, `reason.text`, `delivery.line`) are shown as they stand (C11.0). The device composes only members of `app/AgentInboxCore/Sources/AgentInboxCore/Lines.swift`; each new member is a row of this plan's Appendix A, which extends the slice-1 plan's appendix A (that appendix stays as it is, the writer's decision). Views call `Lines` members only, with `Text(verbatim:)`.
- **Platforms.** iOS and iPadOS 26.0; the package `.iOS(.v26), .macOS(.v26)`; Swift 6 strict concurrency. New views use SwiftUI only (no UIKit API), so that the Mac Catalyst build of `work/mac` compiles them unchanged.
- **Public API.** Every type and member a Core task's Produces block lists is `public`; value types the app target builds have a `public init` taking every field.
- **Holds** (C3.1, §6.6). Every write carries `hold_ms`, an integer 0 to 10,000 (the setting's 0 to 5 s, doubled under VoiceOver). A Reply and a held Chat are held writes (op `reply`, op `chat`); a Chat via `conductor` or `discussion` and `POST /v1/chats` are not held and answer 200.
- **Ids** (C0.5). `message_id` and `resend_id` are lowercase UUID v4. A Reply's and a held Chat's `message_id` share the device's message id space and are journalled as `JournalKind.message` (C3.1).
- **Idempotency tuples** (C3.1, CC-18). Reply: item id, `text`, `display_digest`. Held Chat: item id, `text`, `display_digest`. Message: chat id, `text`. Resend: chat id, original `message_id`. Only a 202 binds an id; a refusal before acceptance binds nothing.
- **Reply body** (C3.3): `{"message_id", "text", "display_digest", "hold_ms"}`, no `given_at`, no `outbox`, no `choice`. **Held Chat body** (C3.3): `{"message_id", "display_digest", "text", "as_command", "hold_ms"}`; `text` `null` and `as_command` `false` for `router-chat`; for `no-then-chat` `text` is John's text and `as_command` is `true` only for text whose first non-blank character is `!` or `/` (hera's `looks_like_command`) after John confirms `Send as a command?`. **Unheld Chat**: `{}` → 200 `{"chat_id", "created"}`. **`POST /v1/chats`**: `{"session"}` → 200 `{"chat_id", "created"}`. **Resend**: `{"resend_id", "hold_ms"}` → 202 with `op` `resend`, `message_id` the `resend_id`.
- **The 202** of a Reply and a held Chat is C3.1's with `answer_id` `null`, `message_id`, `receipt`, and for a held Chat `chat_id`. The item then carries `answer.answer_id` = the `message_id`, `answer.path` `text` (Reply) or `chat` (held Chat).
- **Text limits** (CC-24, CC-50). A Reply's and a No, then chat's text: one line of 1 to 2,000 characters, no LF, CR, tab, U+2028, U+2029 or other control character (422 `one_line`), the empty text and the limit judged with hera's removed set (C0.4) taken out, as hera's `sanitize.one_line` judges them (the ruling on Task 2's parked one_line); a chat message 1 to 4,000. The app counts characters as Unicode scalars, as `ChatModel` does.
- **Never queued** (C3.3 "A Reply's and a held Chat's text in the app", §9.5). Neither a Reply nor a held Chat ever waits in the outbox, whatever the item's risk. Offline, or when the call comes back with no answer, the app refuses at the tap with `Not sent · Send`, keeps the text in its sheet (in memory only for a Positron item), and sends again only on John's tap, under the same `message_id` while the item, its `display_digest` and its text are unchanged. On Undo, a dropped hold, or a receipt `refused` (`draft_mismatch`, `changed`, `item_changed` and the rest) the text goes back into the item's sheet as an unsent draft; after `unconfirmed` or `uncertain` it does not. A refused text is never sent again by the app on its own.
- **Positron** (C1.6). The text set and a Positron item's sheet draft live in memory only, never in the store or the outbox, and are dropped when the app leaves the foreground.
- **Escapes** (C1.2). Reply via `router-text` and `steward-condition` are carried; Chat via `router-chat`, `no-then-chat`, `discussion` and `conductor` are carried; Reply via `discussion` is carried by no item and stays `Needs the pane for now`. A disabled escape shows the gateway's `reason`; an enabled one whose via this build does not carry shows `Needs the pane for now`.
- **A new chat** (C3.3, C3.4). A chat that `POST /v1/chats` or an unheld or held Chat makes holds no message and is out of the stream (`state` `done_for_now`, `stream` `null`, `reason` `null`, `chat.turn` `john`) until John sends or the agent writes. Leaving an empty chat writes nothing. The one exception is Chat on a steward question: it makes the steward's chat `open` in its `rest` run, as hera does (its `_open_chat` stores `new_chat` as it is; M24).
- **Simulator destinations.** `platform=iOS Simulator,name=iPhone 17,OS=26.4.1` and `platform=iOS Simulator,name=iPad Pro 13-inch (M5),OS=26.4.1`. UI tests run only in the Simulator.

## Review Focus

1. **A line break or a tab in a Reply's text**, which dictation and a paste both produce: the app refuses it at the tap with `One line only: no line break or tab.`, keeps every character of the text in the sheet, and sends nothing; never strips the break by itself, which is why the sheet's field is a vertical `TextField` (Task 7). → tests `aLineBreakIsRefusedAtTheTapAndKept` in Task 5 and `DialogUITests.testALineBreakTypedInTheSheetIsRefusedAndKept` in Task 7.
2. **A lost 202 on a Reply** (John walks out of Wi-Fi as he taps Send): the sheet reads `Not sent · Send` with the text; a second Send goes under the same `message_id`, so hera's replay answers 202 `replayed` and no second reply exists; a sync that shows hera took the first clears the draft, in the app as in the flow; an Undo tapped while the call was out is honoured once a sync shows the hold. → tests `aLostReplyGoesAgainUnderItsMessageId`, `aReplyHeraTookWhileTheCallWasLostClearsItsDraft` and `anUndoDuringALostReplyCancelsTheHoldASyncShows` in Task 5's `ReplyFlowContractTests`, and `aReplyHeraTookWhileTheCallWasLostClearsItsDraftInTheApp` in Task 5's `DialogAppContractTests`.
3. **The audit's stranger alarm.** A Reply's or a held Chat's `message_id` that the journal lacks would raise `An answer was recorded in your iPhone's name that it did not send` at the next sync, for every Reply John makes. → test `replyAndHeldChatIdsAreJournalled` in Task 1.
4. **An empty chat John opens and leaves** (Chat on a prose yes/no, or Chat with the session, then back): it offers Next, not Done for now, and leaving it sends nothing, since hera would refuse Done for now on a chat out of the stream with 409. → test `anEmptyChatOutOfTheStreamLeavesWithoutAWrite` in Task 9.
5. **A Positron item's Reply or No, then chat text**: kept in memory with its sheet, never written to the store, and gone when the app leaves the foreground. → tests `aPositronDraftStaysInMemoryAndGoesAtBackground` (the flow, Task 5's `ReplyFlowContractTests`) and `aPositronReplyDraftGoesWhenTheAppLeavesTheFront` (the app calls it at `background()`, Task 5's `DialogAppContractTests`).

---

## Conventions

- **Core tests**: `swift test --package-path app/AgentInboxCore --filter <Suite>`, Swift Testing, `import AgentInboxCore` without `@testable` for contract suites (public API only), `import AgentInboxFixtures` for the fake. `TestClock` (`Tests/AgentInboxCoreTests/FakeGatewayTests.swift:6`) starts at 2026-11-07T22:20:05Z and moves with `advance(_:)`; `FakeGateway.advance(to:)` applies holds that fall due.
- **UI tests**: `cd app && xcodebuild test -scheme AgentInbox -destination '<destination>' -only-testing:AgentInboxUITests/<Class>/<test>`, launched with `-AIFixture dialog-basic -AIFixtureNow 2026-11-07T22:20:05.000Z`. Fixture mode's clock stands still, so a hold never falls due there: UI tests see the strip and Undo, never a receipt. Receipts are Core tests' business.
- **Build check**: `cd app && xcodebuild -scheme AgentInbox -destination 'platform=iOS Simulator,name=iPhone 17,OS=26.4.1' build` ends `** BUILD SUCCEEDED **`.
- **New files in the app target or the UI tests** need the project regenerated: `(cd app && ./scripts/generate-project.sh)`, then `git diff --exit-code` shows only the new files' entries in `app/AgentInbox.xcodeproj`; commit the project with the file.
- **New suites**: Core tests of this plan go in new files named per task, so that they never collide with `work/mac`'s edits of existing suites. Existing suites are edited only where a slice-1 assertion pins behaviour the amended contracts change; each such edit is named in its task.

## File structure

```
app/AgentInboxCore/Sources/AgentInboxCore/
  Wire/Bodies.swift          + ReplyBody, HeldChatBody
  Wire/ItemEnums.swift       + HoldOp.chat
  Wire/Responses.swift       + HoldAccepted.chatId
  Wire/Health.swift          + RouterCapabilities, RouterCopy.capabilities
  Net/Endpoints.swift        + Endpoint.reply, Endpoint.heldChat
  History/History.swift      answered_chat counts as answered
  Lines.swift                + the dialog's members (Appendix A)
  Item/ReplyText.swift       new: the device's check of a Reply's text
  Item/SheetDraft.swift      new: a Reply's or a No, then chat's unsent text
  Item/AnswerFlow.swift      + reply, heldChat, sheet drafts
  Item/EscapeAction.swift    new: what Reply and Chat do on an item
  Item/AnswerBar.swift       carried vias from EscapeAction
  Stream/RowActions.swift    trailing Chat only for an unheld via
  Chat/ChatModel.swift       bottom and leave() for a chat out of the stream; resend's doc
  Side/SessionChat.swift     new: POST /v1/chats for any session
  Side/ConductorsModel.swift openChat through SessionChat
  App/InboxApp.swift         the flow sees its sheet drafts' items at each change; Positron drafts go with the Positron text
app/AgentInboxCore/Sources/AgentInboxFixtures/
  FakeGateway.swift          reply, held Chat, chats with any session, Send again, outcome knob
  Fixtures.swift             + manifestItems(_:)
  Resources/                 + dialog-basic.json, c17-poll-r6.json, permission-r8.json, prose-chat.json,
                               prose-yesno-chat.json, c17-positron-r6.json; chat-messages.json gains four messages
app/AgentInbox/Views/
  ReplySheet.swift           new: the Reply sheet and the No, then chat sheet
  ItemPagerView.swift        Reply and Chat routed by EscapeAction; ⋯ Chat with the session
  ChatView.swift             pinned bars routed by EscapeAction; held Chat's Undo returns to the item
  RootView.swift             ChatOpening branches on EscapeAction
  HealthView.swift           the router copy's Capabilities row
app/AgentInboxUITests/DialogUITests.swift   new
app/README.md                               Task 13's run table
```

---

### Task 1: The dialog's wire calls

**Files:**
- Modify: `app/AgentInboxCore/Sources/AgentInboxCore/Wire/Bodies.swift`, `Wire/ItemEnums.swift:232-251`, `Wire/Responses.swift:50-81`, `Wire/Health.swift:142-158`, `Net/Endpoints.swift:86-155`, `History/History.swift:39-40,94`
- Modify tests:
  - `Tests/AgentInboxCoreTests/WirePrimitivesContractTests.swift:71-72` (`wireEnumsListExactlyTheContractsValues`, which pins `HoldOp`'s members and `knownValues` to slice 1's twelve): the `HoldOp` row becomes `check([HoldOp.answer, .reply, .chat, .more, .drop, .read, .unread, .readBatch, .message, .resend, .done, .digest, .undoDecision], ["answer", "reply", "chat", "more", "drop", "read", "unread", "read-batch", "message", "resend", "done", "digest", "undo-decision"])`, C2.3's order.
  - `Tests/AgentInboxCoreTests/HistoryContractTests.swift:171` (`everyReasonCodeHasItsOneBucket`): the row `("answered_chat", answered)` joins `("answered_text", answered)`.
- Test: `app/AgentInboxCore/Tests/AgentInboxCoreTests/DialogWireContractTests.swift` (new)

**Interfaces:**
- Consumes: `JSONBody`, `Endpoint.post(_:_:idempotent:journal:)`, `JournalKind.message`, `CanonicalJSON.encode`.
- Produces:
  - `HoldOp.chat` (`"chat"`), declared after `reply` and listed in `knownValues`'s static list in C2.3's order: `answer, reply, chat, more, drop, read, unread, readBatch, message, resend, done, digest, undoDecision`.
  - `public struct ReplyBody: JSONBody, Equatable { public var messageId: String; public var text: String; public var displayDigest: String; public var holdMs: Int; public init(messageId:text:displayDigest:holdMs:) }`
  - `public struct HeldChatBody: JSONBody, Equatable { public var messageId: String; public var displayDigest: String; public var text: String?; public var asCommand: Bool; public var holdMs: Int; public init(messageId:displayDigest:text:asCommand:holdMs:) }`
  - `HoldAccepted.chatId: String?` (decoded from `chat_id`, missing reads `nil`); the memberwise `init` gains `chatId: String? = nil` last.
  - `extension Endpoint where Response == HoldAccepted { public static func reply(itemId: String, body: ReplyBody) -> Self; public static func heldChat(itemId: String, body: HeldChatBody) -> Self }`, both `idempotent: true`, journalled `(body.messageId, .message)`.
  - `public struct RouterCapabilities: Codable, Hashable, Sendable { public var r1, r2, r6, r8: Bool; public init(r1:r2:r6:r8:) }`; `RouterCopy.capabilities: RouterCapabilities?` (init gains `capabilities: RouterCapabilities? = nil` last).
  - `History`: `answered_chat` counts as answered, in the day line and Recently Answered.

- [ ] **Step 1: Write the failing tests**

```swift
import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

@Suite struct DialogWireContractTests {
    static let digest = "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a"
    static let replyId = "8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f"
    static let chatId = "5a9c2e7b-3d1f-4a6e-8b0c-9d2e4f6a8b1c"

    @Test func replyAndHeldChatBodiesAreC33s() {
        let reply = ReplyBody(messageId: Self.replyId, text: "Rename the columns only; keep the index as it is.",
                              displayDigest: Self.digest, holdMs: 3000)
        #expect(String(decoding: CanonicalJSON.encode(reply.json), as: UTF8.self)
            == #"{"display_digest":"\#(Self.digest)","hold_ms":3000,"message_id":"\#(Self.replyId)","text":"Rename the columns only; keep the index as it is."}"#)
        let chat = HeldChatBody(messageId: Self.chatId, displayDigest: Self.digest, text: nil, asCommand: false, holdMs: 3000)
        #expect(String(decoding: CanonicalJSON.encode(chat.json), as: UTF8.self)
            == #"{"as_command":false,"display_digest":"\#(Self.digest)","hold_ms":3000,"message_id":"\#(Self.chatId)","text":null}"#)
    }

    @Test func theDialogCallsKeepTheirShape() {
        let reply = Endpoint.reply(itemId: "qna:2b3b5c56de32", body: ReplyBody(
            messageId: Self.replyId, text: "x", displayDigest: Self.digest, holdMs: 0))
        #expect(reply.method == "POST" && reply.path == "/v1/items/qna:2b3b5c56de32/reply" && reply.idempotent)
        #expect(reply.journal?.id == Self.replyId && reply.journal?.kind == .message)
        let chat = Endpoint.heldChat(itemId: "qna:4e7a1c9b0d2f", body: HeldChatBody(
            messageId: Self.chatId, displayDigest: Self.digest, text: "Run only the fast tests.", asCommand: false, holdMs: 0))
        #expect(chat.path == "/v1/items/qna:4e7a1c9b0d2f/chat" && chat.journal?.kind == .message)
    }

    @Test func aHeldChatsAcceptanceCarriesItsChat() throws {
        let json = #"{"hold_id":"6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b","due_at":"2026-11-07T22:20:08.123Z","op":"chat","target":"qna:4e7a1c9b0d2f","answer_id":null,"message_id":"\#(Self.chatId)","replayed":false,"receipt":{"state":"held","code":"no_then_chat","text":"No, then chat · ingest-worker-2 · Undo","at":null},"chat_id":"chat:c3d4e5f6-1794010000"}"#
        let held = try WireCoding.decoder.decode(HoldAccepted.self, from: Data(json.utf8))
        #expect(held.op == .chat && held.op.isKnown && held.chatId == "chat:c3d4e5f6-1794010000")
        #expect(held.receipt?.code == "no_then_chat" && held.messageId == Self.chatId && held.answerId == nil)
        let reply = try WireCoding.decoder.decode(HoldAccepted.self, from: Data(json.replacingOccurrences(of: #","chat_id":"chat:c3d4e5f6-1794010000""#, with: "").utf8))
        #expect(reply.chatId == nil)
    }

    @Test func routerCapabilitiesDecodeAndAreAbsentAsNil() throws {
        let copy = try WireCoding.decoder.decode(RouterCopy.self, from: Data(#"{"commit":null,"approved_at":null,"commits_since":0,"files_changed":0,"drift":false,"capabilities":{"r1":true,"r2":true,"r6":false,"r8":true}}"#.utf8))
        #expect(copy.capabilities == RouterCapabilities(r1: true, r2: true, r6: false, r8: true))
        let old = try WireCoding.decoder.decode(RouterCopy.self, from: Data(#"{"commit":null,"approved_at":null,"commits_since":0,"files_changed":0,"drift":false}"#.utf8))
        #expect(old.capabilities == nil)
    }

    /// Review Focus 3: a Reply's and a held Chat's ids reach the journal before they are sent, so the audit's next sync finds them.
    @Test func replyAndHeldChatIdsAreJournalled() async throws {
        let store = try InboxStore.inMemory(), t = ScriptedTransport()
        t.on("POST", "/v1/items/qna:2b3b5c56de32/reply", status: 202, json: #"{"hold_id":"6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b","due_at":"2026-11-07T22:20:08.123Z","op":"reply","target":"qna:2b3b5c56de32","answer_id":null,"message_id":"\#(Self.replyId)","replayed":false,"receipt":null}"#)
        t.on("POST", "/v1/items/qna:4e7a1c9b0d2f/chat", status: 422, json: #"{"error":{"code":"chat_unavailable","reason":"Chat with this session in the pane for now.","args":{},"retry_after_s":null}}"#)
        let client = GatewayClient(transport: t, identity: TestIdentity(), journal: store, now: { Date() })
        _ = try await client.call(.reply(itemId: "qna:2b3b5c56de32", body: ReplyBody(
            messageId: Self.replyId, text: "x", displayDigest: Self.digest, holdMs: 0)))
        _ = try? await client.call(.heldChat(itemId: "qna:4e7a1c9b0d2f", body: HeldChatBody(
            messageId: Self.chatId, displayDigest: Self.digest, text: nil, asCommand: false, holdMs: 0)))
        #expect(try store.contains(Self.replyId) && store.contains(Self.chatId))
    }

    /// C1.5: `answered_chat` is John's own answer, as `answered_text` is.
    @Test func answeredChatIsAnAnswerInTheHistory() {
        let now = Date(timeIntervalSince1970: 1_794_090_005), zone = TimeZone(identifier: "America/Los_Angeles")!
        let items = ["answered_text": "Answered (text)", "answered_chat": "Continued in the chat"].map { code, text in
            var item = Fixtures.streamBasicItems().first { $0.id == "qna:2b3b5c56de32" }!
            item.id = code == "answered_text" ? "qna:aaaaaaaaaaaa" : "qna:bbbbbbbbbbbb"
            item.stream = nil; item.state = .answered
            item.reason = Reason(code: code, text: text, at: WireTime(date: now))
            return item
        }
        #expect(History.recentlyAnswered(items).count == 2)
        #expect(History.todayLine(items, answerDurationsMs: [], now: now, timeZone: zone).contains("2 answered"))
    }
}
```

- [ ] **Step 2: Run** `swift test --package-path app/AgentInboxCore --filter DialogWireContractTests`. Expected: FAIL, `cannot find 'ReplyBody' in scope`.

- [ ] **Step 3: Implement** the Produces block. `ReplyBody.json` and `HeldChatBody.json` name every key, `text` `null` through `orNull`. `HoldAccepted` keeps its synthesized `Codable`; the new optional member decodes a missing `chat_id` as `nil`. Add `"answered_chat"` to `History.answeredCodes` and to the doc comments that list the answered codes. Make the two named edits to `WirePrimitivesContractTests` and `HistoryContractTests`.

- [ ] **Step 4: Run** the suite, then the whole package: `swift test --package-path app/AgentInboxCore`. Expected: PASS; the two named edits are the only changes to existing suites.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInboxCore/Sources/AgentInboxCore/Wire/Bodies.swift app/AgentInboxCore/Sources/AgentInboxCore/Wire/ItemEnums.swift \
  app/AgentInboxCore/Sources/AgentInboxCore/Wire/Responses.swift app/AgentInboxCore/Sources/AgentInboxCore/Wire/Health.swift \
  app/AgentInboxCore/Sources/AgentInboxCore/Net/Endpoints.swift app/AgentInboxCore/Sources/AgentInboxCore/History/History.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/DialogWireContractTests.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/WirePrimitivesContractTests.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/HistoryContractTests.swift
git commit -S -m "app: the reply and held chat calls, HoldOp chat, and the copy's capabilities"
```

---

### Task 2: FakeGateway and fixtures for Reply and held Chat

**Files:**
- Modify: `app/AgentInboxCore/Sources/AgentInboxFixtures/FakeGateway.swift` (`HoldRecord.Effect` :164-172, `route` :382-439, `accepted`/`receiptNow` :801-819, `replyItem` :839-851, `apply` :1094-1139, `cancelHold` :1064-1092, `chatFromItem` :1194-1210, the type's doc comment :5-56), `Sources/AgentInboxFixtures/Fixtures.swift`
- Create: `Sources/AgentInboxFixtures/Resources/dialog-basic.json`, `c17-poll-r6.json`, `permission-r8.json`
- Modify tests: `Tests/AgentInboxCoreTests/FakeGatewayContractTests.swift:544-608` (`whatHeraRefusesOnTheShapeOrTheKindIsRefusedSo`: the reply row now expects C3.3's checks, below)
- Test: `Tests/AgentInboxCoreTests/DialogFakeGatewayTests.swift` (new)

**Interfaces:**
- Consumes: Task 1's bodies and endpoints.
- Produces:
  - `public enum TextOutcome: Sendable { case recorded, recordedNotTyped, draftMismatch, unconfirmed }` and `FakeGateway.nextTextOutcome(_ outcome: TextOutcome)`: the outcome of the next Reply or held Chat whose hold falls due (default `recorded`).
  - `Fixtures.manifestItems(_ name: String) -> [Item]` (what `streamBasicItems()` does, for any manifest; `streamBasicItems()` calls it).
  - The manifest `dialog-basic.json`: events `c17-poll-r6` (seq 1001), `permission-r8` (1002), `steward-ready` (1003); Task 3 adds the rest. Its `health` is `stream-basic.json`'s with `router_copy.capabilities` `{"r1": true, "r2": true, "r6": true, "r8": true}`; its `counts` follow the items' `stream`.
  - `c17-poll-r6.json`: C1.7's first example exactly (id `qna:2b3b5c56de32`, reply via `router-text`, chat via `router-chat`, digest D1 `3ad37678…156a`).
  - `permission-r8.json`: C1.7's Bash permission example (id `qna:4e7a1c9b0d2f`), every field present, asker `{"session_id": "c3d4e5f6-1794010000", "title": "ingest-worker-2", "tool": "claude", "host": "andoria-08", "group": "my-sessions"}`, options keys `1` `Yes` and `3` `No, and tell Claude what to do differently (esc)`, chat via `no-then-chat`, reply `null`, risk `risky`/`permission-dialog`, command `{"text": "pytest -q gateway/tests", "warning": null, "clipped": false}`, `native.router_id` `4e7a1c9b0d2f` with a 64-hex fingerprint, `display_digest` as `DisplayDigest.compute` gives it.

What the fake does (each line one rule, in hera's order):
- **`POST /v1/items/{id}/reply`**: body shape (`message_id` a UUID, `text` a string, `display_digest` 64 hex) else 400 `malformed`; `hold_ms`; idempotency by `message_id` over `[id, text, display_digest]` (replay 202 `replayed: true` with the current receipt; another tuple 422 `idempotency_mismatch`); 404 `not_found`; taken 409 `already_answered`; `escapes.reply` not enabled 422 `not_answerable` (`Needs the pane for now.`), via `steward-condition` 422 `use_answer_bar` (`Use the answer bar.`); a `display_digest` other than the item's 409 `item_changed`; text empty after trimming 422 `empty_text`, over 2,000 scalars 422 `text_too_long` (`Too long: at most 2000 characters.`, `args.n` 2000), any of LF, U+2028, U+2029, tab 422 `one_line` (`One line only: no line break or tab.`). Accepted: hold op `reply`, the item `held`, `stream` null, `answer` `{by: app, device_id, path: text, answer_id: <message_id>, text, given_at: now, hold_id, due_at, receipt: {state: held, code: reply, text: "Replied · {title} · Undo"}}`, `{title}` the asker's, and `Replied · Undo` for a Positron item or one whose asker has no title, as the fake's answer receipt drops it (FakeGateway.swift:975-980); 202 with that receipt.
- **`POST /v1/items/{id}/chat`** with a body that has `message_id` (held), in hera's order (C3.3; the checks of `dialog.accept_held_chat` in the gateway plan's Task 10): shape (as the reply's, plus `as_command` a bool and `text` a string or null) else 400 `malformed`; `hold_ms`; idempotency over `[id, text ?? null, display_digest]`; 404 `not_found`; taken (the item `held`, `sending` or `awaiting_confirmation`, or decided) 409 `already_answered`; `escapes.chat` null or disabled 422 `chat_unavailable`; via `conductor` or `discussion` 409 `item_changed`; via `router-chat` with a non-null `text` or `as_command` true 400 `malformed`; via `no-then-chat` with `text` null 400 `malformed`; a `display_digest` other than the item's 409 `item_changed`; for `no-then-chat`, the reply's text checks, then text starting `!` or `/` with `as_command` false 422 `confirm_command` (`Send as a command?`). Accepted: hold op `chat`, the session's chat made if the log holds none (out of the stream, as Task 3 makes chats), the item `held` with `answer {by: app, path: chat, answer_id: <message_id>, choice: <row>, text}`, `choice` the No's key for `no-then-chat` and `String(options.count + 2)` for `router-chat` (`"5"` on the C1.7 poll), receipt code `chat` (`Chat · {title} · Undo`) or `no_then_chat` (`No, then chat · {title} · Undo`), without the title as the reply's; 202 with `chat_id`.
- **`POST /v1/items/{id}/chat` with `{}`** on an item whose via is `router-chat` or `no-then-chat`: 409 `item_changed`. (Task 3 rewrites the unheld branch.)
- **When a Reply's or held Chat's hold falls due**, by `nextTextOutcome`: `recorded`: the item `sending` (receipt `sending`, text `Sending`), then `answered`, reason `answered_text` `Answered (text)` for a Reply, `answered_chat` `Continued in the chat` for `router-chat` and `Answered {key}, then chat` for `no-then-chat`, receipt `recorded` `✓ Recorded`; a held Chat then adds to its chat an agent message (`m-<seq>`, `format` `plain`, its text the item's `ask`, and for a permission dialog `ask` + `"\n\n"` + `command.text`, a blank line between them, as the gateway plan's `dialog.chat_recorded` writes it, Task 10) and puts the chat in the `rest` run with `turn` `agent`; a `no-then-chat` adds John's message under the call's `message_id` with delivery `sent` and line `Sent; no reply matched yet`. `recordedNotTyped`: as `recorded`, but John's message goes `sending` (`Sending`) and then `sent`. `draftMismatch`: receipt `refused`, code `draft_mismatch`, text `Not sent: the typed text did not match; nothing entered`; the item back `open` in its run, reason `null`. `unconfirmed`: receipt `unconfirmed`, text `⚠ Unconfirmed: check the pane`, the item `uncertain` in its run.
- **Undo** of a Reply's or held Chat's hold: the item back as it was; a chat the call made stays as it was made, with no message.
- The fake composes the gateway's lines as literals copied from C11, never from `Lines`, so that a drift between the two fails a test.

- [ ] **Step 1: Write the failing tests** in `DialogFakeGatewayTests.swift` (helpers as `FakeGatewayTests.setup()`, with `FakeGateway(fixture: "dialog-basic", now:)`):

```swift
@Test func dialogFixturesCarryTheirOwnDigests() throws {
    for item in Fixtures.manifestItems("dialog-basic") {
        // A withheld Positron item (Task 5's c17-positron-r6) is digested with its text, as the app digests it.
        let shown = item.withheld ? item.withText(from: "positron-text") : item
        #expect(DisplayDigest.compute(for: shown) == item.displayDigest, "\(item.id)")
    }
    #expect(Fixtures.manifestItems("dialog-basic").first { $0.id == "qna:2b3b5c56de32" }?.displayDigest
        == "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a")
}

@Test func aReplyIsHeldThenRecorded() async throws {
    // POST reply (text "Rename the columns only; keep the index as it is.", hold 3000) → 202, op .reply, answerId nil,
    // messageId == the body's, receipt (.held, "reply", "Replied · ares-pipeline · Undo").
    // Synced item: state .held, stream nil, answer.answerId == messageId, answer.path == "text".
    // advance 3 s → item .answered, reason ("answered_text", "Answered (text)"), answer.receipt (.recorded, "✓ Recorded").
}

@Test func aReplyIsRefusedInHerasOrder() async throws {
    // text "" → 422 empty_text; 2001 × "a" → 422 text_too_long "Too long: at most 2000 characters."; "a\nb", "a\u{2028}b",
    // "a\u{2029}b", "a\tb" → 422 one_line "One line only: no line break or tab."; on stq:ingest-steward:ingest-2 → 422
    // use_answer_bar; on qna:4e7a1c9b0d2f (reply null) → 422 not_answerable; same message_id, other text → 422
    // idempotency_mismatch after an accepted one; same body again → 202 replayed true.
}

@Test func aDraftMismatchPutsTheItemBackOpen() async throws {
    // nextTextOutcome(.draftMismatch); reply; advance → answer.receipt (.refused, code "draft_mismatch",
    // "Not sent: the typed text did not match; nothing entered"); item .open, stream "blocking", reason nil.
}

@Test func anUnconfirmedReplyLeavesTheItemUncertain() async throws {
    // nextTextOutcome(.unconfirmed); reply; advance → receipt (.unconfirmed, "⚠ Unconfirmed: check the pane"); item .uncertain.
}

@Test func aNoThenChatIsHeldThenJoinsItsChat() async throws {
    // heldChat on qna:4e7a1c9b0d2f, text "Run only the fast tests: pytest -q -m 'not slow'.", asCommand false
    // → 202 op .chat, chatId "chat:c3d4e5f6-1794010000", receipt code "no_then_chat",
    //   text "No, then chat · ingest-worker-2 · Undo"; item answer.path "chat", choice "3".
    // advance → item reason ("answered_chat", "Answered 3, then chat"); the chat's messages: an agent message
    // "Do you want to proceed?\n\npytest -q gateway/tests" (format plain), then John's under the message_id, delivery
    // .sent, line "Sent; no reply matched yet".
}

@Test func aChatAboutThisIsHeldAndTypesNoText() async throws {
    // On a fresh fake, before any accepted call: heldChat on qna:2b3b5c56de32 with text "x" → 400 malformed; with
    // asCommand true → 400 malformed; with {} → 409 item_changed.
    // Then heldChat with text nil → 202, receipt code "chat", "Chat · ares-pipeline · Undo", choice "5";
    // a second heldChat under a new message_id → 409 already_answered (taken comes before the body's via checks).
}

@Test func aHeldChatTextThatLooksLikeACommandNeedsConfirming() async throws {
    // no-then-chat text "/compact" asCommand false → 422 confirm_command "Send as a command?"; same message_id with
    // asCommand true → 202 (a refusal bound nothing).
}

@Test func undoingAHeldChatLeavesItsChatEmpty() async throws {
    // heldChat on qna:2b3b5c56de32 → 202 with chatId; DELETE hold → 200; the item back .open in "blocking";
    // GET messages of chatId → no message from this write.
}
```

Write each body from its comment, with the exact values shown.

- [ ] **Step 2: Run** `swift test --package-path app/AgentInboxCore --filter DialogFakeGatewayTests`. Expected: FAIL to compile, `type 'Fixtures' has no member 'manifestItems'` (and `FakeGateway` has no member `nextTextOutcome`).

- [ ] **Step 3: Write the fixtures and the fake.** Fill `permission-r8.json`'s `display_digest` with the value `dialogFixturesCarryTheirOwnDigests` reports. Extend `HoldRecord.Effect` with `.reply` and `.heldChat(chatId: String, noThenChat: Bool, key: String, text: String?)`, and `accepted(_:replayed:)` returns a receipt for ops `answer`, `reply` and `chat`, and `chat_id` for `chat`. Update the doc comment's list of what each request does, and `whatHeraRefusesOnTheShapeOrTheKindIsRefusedSo`'s reply row (it expected `not_answerable` on the poll; the C1.7 poll of `stream-basic` keeps its disabled Reply, so the row stands, with its comment changed from "no item takes a reply" to "the item's Reply is disabled").

- [ ] **Step 4: Run** the new suite and `FakeGatewayContractTests`, `FakeGatewayTests`. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInboxCore/Sources/AgentInboxFixtures/FakeGateway.swift app/AgentInboxCore/Sources/AgentInboxFixtures/Fixtures.swift \
  app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/dialog-basic.json \
  app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/c17-poll-r6.json \
  app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/permission-r8.json \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/DialogFakeGatewayTests.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/FakeGatewayContractTests.swift
git commit -S -m "app: the fake gateway takes a Reply and a held Chat as C3.3 says"
```

---

### Task 3: FakeGateway and fixtures for chats with any session and Send again

**Files:**
- Modify: `Sources/AgentInboxFixtures/FakeGateway.swift` (`resend` :853-861, `postMessage` :1157-1192, `chatFromItem` :1194-1210, `openChat` :1212-1226, `logConductorChat` :1288-, `apply`, `cancelHold`, the doc comment), `Resources/dialog-basic.json`, `Resources/chat-messages.json`
- Create: `Resources/prose-chat.json`, `Resources/prose-yesno-chat.json`
- Modify tests: `FakeGatewayContractTests.swift` `aStewardQuestionOpensItsStewardsChatAndLogsItOnce` (:726) and `aConductorChatIsOpenedBySessionAndCreatedOnce` (:765): the chat logged is out of the stream (`state` `done_for_now`, `stream` nil, `reason` nil, `chat.turn` `john`) where they expected `open` in `rest`, and `48d63b54-1793914207`, a session the log's items name, now opens its stored chat (`created: false`) instead of 422; their doc comments cite C3.4 in place of F21. `aDiscussionItemOpensItsSessionsChatAndAPollHasNone` stands: those items' Chat is disabled or `null`
- Test: `Tests/AgentInboxCoreTests/DialogFakeGatewayTests.swift`

**Interfaces:**
- Consumes: Task 2's fake and manifest.
- Produces:
  - The fake's catalog: every `asker.session_id` of the log's items, every fleet conductor's `session_id`, and the optional manifest key `"sessions": [{"session_id", "title", "host", "tool"}]`.
  - `prose-chat.json`: C1.7's prose chat example (id `chat:0a1b2c3d-1794000000`, source `conductor`, route `conductor`, `turn` `john`, `ask` `Which constraints matter to you for the archive format: size, append speed, or ease of reading by hand?`), asker title `ares-pipeline`, host `hera`, every field present, `stream` `rest`.
  - `prose-yesno-chat.json`: `prose-yesno.json` moved to session `7e8f9a0b-1794020000` (title `ingest-worker-5`, host `hera`), `escapes.reply` `null`, `escapes.chat` `{enabled: true, via: conductor}`, its digest recomputed.
  - `chat-messages.json` gains four messages for `chat:0a1b2c3d-1794000000`, each with every field of C2.2's Message (`chat_id`, `message_id`, `seq`, `rev` 1, `from`, `via`, `device_id`, `at`, `text`, `format`, `ask`, `binding` null, `divider`, `after_other_input` false, `delivery`, `withheld` false), a gateway message's id `m-` and the seq of its event (C2.2):
    - `m-1007` (seq 1007; agent, `via` null, `device_id` null, 2026-11-07T22:02:10.000Z, `format` `pane`, text `⏺ Before I pick a format: which constraints matter to you for the archive format: size, append speed, or ease of reading by hand?`, `ask` the prose chat's ask, `divider` null, `delivery` null);
    - `6c7d8e9f-0a1b-4c2d-9e3f-4a5b6c7d8e9f` (seq 1008; John, `via` `app`, `device_id` `7c1e2b9a40d3`, 22:05:00, `Append speed most.`, `format` `plain`, `delivery` `{state: sent, wait: null, line: "Queued; the session is working", hold_id: null, due_at: null, saved_at: 22:05:05, sent_at: 22:05:05, replied_at: null, resend: false}`);
    - `m-1009` (seq 1009; other, `via` null, `device_id` null, 22:10:00, `text` null (a divider has no text, C2.2), `format` `plain`, `ask` null, `divider` `restarted`, `delivery` null);
    - `5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e` (seq 1010; John, `via` `app`, `device_id` `7c1e2b9a40d3`, 22:11:00, `Keep it greppable.`, `format` `plain`, `delivery` `{state: held_unsent, wait: null, line: "Not sent: the session is working", hold_id: null, due_at: null, saved_at: 22:11:05, sent_at: null, replied_at: null, resend: true}`).

    The times are 2026-11-07, `.000Z`. `dialog-basic.json` adds the events `prose-chat` (1004), `prose-yesno-chat` (1005), `chat-dialogs` (1006) and those four messages (1007 to 1010), each message logged at its own `seq`. John's two messages carry `ask` null and `divider` null.

What the fake does:
- **`POST /v1/chats`**: session of C0.5's form else 400; a session out of the catalog 422 `chat_unavailable`; the stored chat returned as it stands (`created` false); else made: a conductor's as now, any other with source `conductor`, route `conductor`, `binding` null, the asker from the session's item or the manifest's `sessions`; every made chat `done_for_now`, `stream` null, `reason` null, `turn` `john`, `ask` null; `created` true.
- **`POST /v1/items/{id}/chat` with `{}`**: 404; `escapes.chat` null or disabled 422 `chat_unavailable`; via `router-chat` or `no-then-chat` 409 `item_changed`; a `chat:` item returns its own id; a steward question its steward's chat; any other the session's chat, made as `POST /v1/chats` makes it.
- **`POST /v1/chats/{id}/messages`**: as now, plus 409 `already_answered` while a held Chat on an item of the chat's session is `held` or `sending`; a chat out of the stream comes back into `rest` with John's message.
- **Resend**: shape, `hold_ms`, idempotency by `resend_id` over `[chat id, message id]`, 404, the chat `held` or `sending` (a Done for now hold on it) 409 `already_answered` (C3.4), the original's `delivery.resend` not true 409 `resend_unavailable` (`Nothing to send again.`), the chat's session out of the catalog 422 `resend_needs_pane` (`Not sent: the session is no longer listed.`). Accepted: hold op `resend`, target the chat, `message_id` the `resend_id`; a new John message under `resend_id` with the original's text, `in_hold`; the original's `resend` false. Due: the new message `sending` (`Sending`), then `sent` (`Sent; no reply matched yet`). Undo: the new message `cancelled`, the original's `resend` true again.

- [ ] **Step 1: Write the failing tests** (in `DialogFakeGatewayTests`):

```swift
@Test func anyListedSessionOpensAChatOutOfTheStream() async throws {
    // POST /v1/chats {"session": "7e8f9a0b-1794020000"} → 200 created true, chatId "chat:7e8f9a0b-1794020000";
    // synced chat: kind .chat, source .conductor, chat.route .conductor, binding nil, state .doneForNow, stream nil,
    // reason nil, chat.turn .john; again → created false and no new event; "ffffffff-1790000000" → 422 chat_unavailable.
}
@Test func aProseYesNosChatOpensItsSessionsChatUnheld() async throws {
    // POST /v1/items/qna:4a5b6c7d8e9f/chat {} → 200 {chat:7e8f9a0b-1794020000, created true}; no hold event logged.
}
@Test func aMessageWaitsOutAHeldChatOnItsSession() async throws {
    // heldChat on qna:4e7a1c9b0d2f (held); POST message to chat:c3d4e5f6-1794010000 → 409 already_answered.
}
@Test func sendAgainIsHeldAndSendsTheOriginalText() async throws {
    // resend of 5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e on chat:0a1b2c3d-1794000000 with a new resend_id → 202 op .resend,
    // messageId == resend_id; messages: the new one "Keep it greppable." .inHold, the original resend false;
    // advance → new one .sent "Sent; no reply matched yet"; a second resend of the original → 409 resend_unavailable.
}
@Test func undoingSendAgainOffersItAgain() async throws {
    // resend then DELETE its hold → the new message .cancelled, the original resend true.
}
@Test func sendAgainWaitsOutADoneForNowOnItsChat() async throws {
    // POST /v1/chats/chat:0a1b2c3d-1794000000/done (held); resend of 5b6c7d8e-… → 409 already_answered.
}
```

- [ ] **Step 2: Run** `swift test --package-path app/AgentInboxCore --filter DialogFakeGatewayTests`. Expected: the new tests FAIL: `anyListedSessionOpensAChatOutOfTheStream` gets 422 `chat_unavailable` for `7e8f9a0b-1794020000`; `aMessageWaitsOutAHeldChatOnItsSession` gets 202 where it expects 409; the others get 404 `not_found` until the fixtures exist.

- [ ] **Step 3: Implement** the rules above, the fixtures, and the two edited slice-1 tests.

- [ ] **Step 4: Run** `DialogFakeGatewayTests`, `FakeGatewayContractTests`, `FakeGatewayTests`, `SideModelsContractTests`, `InboxAppContractTests`. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInboxCore/Sources/AgentInboxFixtures/FakeGateway.swift \
  app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/dialog-basic.json \
  app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/chat-messages.json \
  app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/prose-chat.json \
  app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/prose-yesno-chat.json \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/DialogFakeGatewayTests.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/FakeGatewayContractTests.swift
git commit -S -m "app: the fake gateway opens a chat with any listed session and takes Send again"
```

---

### Task 4: The dialog's lines, and the copy's capabilities in Health

**Files:**
- Modify: `app/AgentInboxCore/Sources/AgentInboxCore/Lines.swift` (a new `// MARK: Phase 2A: dialog` section at the end of `Lines`), `app/AgentInbox/Views/HealthView.swift:219-240` (`routerCopy`)
- Test: `Tests/AgentInboxCoreTests/DialogLinesTests.swift` (new); `app/AgentInboxUITests/DialogUITests.swift` (new)

**Interfaces:**
- Consumes: `RouterCapabilities` (Task 1); `Lines.noValue`.
- Produces (each a row of Appendix A):
  - `public static func replied(_ title: String?) -> String`, `chatHeld(_ title: String?) -> String`, `noThenChatHeld(_ title: String?) -> String`
  - `public static let oneLine`, `replyTooLong`, `noThenChatPrompt`, `oneLineHint`, `capabilities`, `chatWithSession`
  - `public static func capabilityNames(_ c: RouterCapabilities?) -> String`

- [ ] **Step 1: Write the failing tests**

```swift
@Suite struct DialogLinesTests {
    @Test func heldLinesAreC112sAndLoseTheirTitleWhenNoneShows() {
        #expect(Lines.replied("ares-pipeline") == "Replied · ares-pipeline · Undo" && Lines.replied(nil) == "Replied · Undo")
        #expect(Lines.chatHeld("ares-pipeline") == "Chat · ares-pipeline · Undo" && Lines.chatHeld(nil) == "Chat · Undo")
        #expect(Lines.noThenChatHeld("ingest-worker-2") == "No, then chat · ingest-worker-2 · Undo"
            && Lines.noThenChatHeld(nil) == "No, then chat · Undo")
    }
    @Test func refusalsAndSheetLinesAreC11s() {
        #expect(Lines.oneLine == "One line only: no line break or tab.")
        #expect(Lines.replyTooLong == "Too long: at most 2000 characters.")
        #expect(Lines.noThenChatPrompt == "What should the agent do instead?")
        #expect(Lines.oneLineHint == "One line, at most 2,000 characters")
        #expect(Lines.chatWithSession == "Chat with the session")
    }
    @Test func capabilitiesNameThoseTheCopyCarries() {
        #expect(Lines.capabilities == "Capabilities")
        #expect(Lines.capabilityNames(RouterCapabilities(r1: true, r2: true, r6: true, r8: true)) == "R1 R2 R6 R8")
        #expect(Lines.capabilityNames(RouterCapabilities(r1: true, r2: true, r6: false, r8: false)) == "R1 R2")
        #expect(Lines.capabilityNames(RouterCapabilities(r1: false, r2: false, r6: false, r8: false)) == Lines.noValue)
        #expect(Lines.capabilityNames(nil) == Lines.noValue)
    }
}
```

and in `DialogUITests.swift` (the class's `setUp` launches `-AIFixture dialog-basic -AIFixtureNow 2026-11-07T22:20:05.000Z` and waits for `row-qna:2b3b5c56de32`, as `ItemUITests.setUp` does):

```swift
func testHealthShowsTheCopysCapabilities() {
    // Open Health from the stream's ⋯ menu as SideUITests does; expect staticTexts "Capabilities" and "R1 R2 R6 R8".
}
```

- [ ] **Step 2: Run** `swift test --package-path app/AgentInboxCore --filter DialogLinesTests`. Expected: FAIL, `type 'Lines' has no member 'replied'`.

- [ ] **Step 3: Implement** the members; `Strip.withoutUndo` already drops exactly ` · Undo`. In `HealthView.routerCopy`, add a row named `Lines.capabilities` whose value is `Lines.capabilityNames(copy.capabilities)`. Regenerate the project for the new UI test file.

- [ ] **Step 4: Run** `DialogLinesTests`, then `-only-testing:AgentInboxUITests/DialogUITests/testHealthShowsTheCopysCapabilities` on the iPhone 17. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInboxCore/Sources/AgentInboxCore/Lines.swift app/AgentInbox/Views/HealthView.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/DialogLinesTests.swift app/AgentInboxUITests/DialogUITests.swift \
  app/AgentInbox.xcodeproj
git commit -S -m "app: the dialog's lines and the router copy's capabilities"
```

---

### Task 5: AnswerFlow's Reply and the sheet draft

**Files:**
- Create: `app/AgentInboxCore/Sources/AgentInboxCore/Item/ReplyText.swift`, `Item/SheetDraft.swift`, `app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/c17-positron-r6.json`
- Modify: `Item/AnswerFlow.swift` (new `// MARK: Reply and held Chat`; `TrackedWrite` :1385-1467 gains `sheet: SheetDraft?`; `cancelled` :508, `ended` :685 (dropped), `settle` :712, `itemsChanged` :538, `withholdPositronTitles` :1255, `close` :1277, the type's doc comment)
- Modify: `App/InboxApp.swift:954` (`refresh`'s `marked`: the stored items of the flow's sheet drafts join those it marks sending) and `:1135-1146` (`forgetPositronText()`: it calls `flow.forgetPositronDrafts()` beside `flow.withholdPositronTitles()`)
- Modify: `Sources/AgentInboxFixtures/Resources/dialog-basic.json` (the event `c17-positron-r6` at seq 1011; `counts.blocking` one more)
- Test: `Tests/AgentInboxCoreTests/ReplyFlowContractTests.swift` (new), `Tests/AgentInboxCoreTests/DialogAppContractTests.swift` (new: the app's side of the drafts)

**Interfaces:**
- Consumes: Task 1 (`Endpoint.reply`, `ReplyBody`, `HoldOp.reply`), Task 2 (fake reply, `nextTextOutcome`, `dialog-basic`), Task 4 (`Lines.replied`, `oneLine`, `replyTooLong`).
- Produces:
  - `public enum ReplyText { public static let limit = 2000; public static func refusal(_ text: String) -> String? }`: `Lines.nothingToSend` when empty after trimming whitespace and newlines; `Lines.replyTooLong` above 2,000 Unicode scalars; `Lines.oneLine` when any scalar is a line break (`Character(scalar).isNewline`: LF, VT, FF, CR, NEL, U+2028, U+2029) or a tab; else `nil`. Checked in that order, the gateway's.
  - `public struct SheetDraft: Equatable, Sendable { public enum Form: Equatable, Sendable { case reply, noThenChat }; public let form: Form; public var text: String; public var messageId: String; public var displayDigest: String; public var line: String?; public let positron: Bool; public init(form:text:messageId:displayDigest:line:positron:) }`: `positron` is the item's `positron` when the draft was made, so that `forgetPositronDrafts()` knows which drafts to drop.
  - On `AnswerFlow`: `public private(set) var sheetDrafts: [String: SheetDraft]` (by item id); `public func sheetDraft(for item: Item, form: SheetDraft.Form) -> SheetDraft?`; `public func keepTyping(_ text: String, for item: Item, form: SheetDraft.Form)` (an empty `text` drops the draft and the store's copy); `public func reply(_ item: Item, text: String) async -> FlowResult`; `public func forgetPositronDrafts()`; `static func shownTitle(of item: Item) -> String?` (the asker's title, `nil` for a withheld Positron item or one with no title: C11.0's untitled lines).
  - `c17-positron-r6.json`: `c17-positron.json` (id `qna:7d0e4b1c9a2f`, withheld, its text in `positron-text.json`, title `pos-train`) with `escapes.reply` `{"enabled": true, "via": "router-text", "reason": null}` and `escapes.chat` `{"enabled": true, "via": "router-chat", "reason": null}`; its `display_digest` stands, since the digest covers no escape (`DisplayDigest.document(for:)`, DisplayDigest.swift:27-61). The fake serves its text as it serves `c17-positron`'s (FakeGateway.swift:570-577).

Rules `reply` follows, in order (each refusal returns `.refused(line:)` and keeps the text in `sheetDrafts[item.id]` with that line):
1. `closed`: `Lines.deviceRevoked`. 2. `item.hasUnknownValues`: `Lines.answerInThePane`. 3. Unless `item.escapes.reply` is enabled with via `router-text`: the escape's reason when it is disabled with one, else `Lines.needsThePaneForNow` (the same test Task 7's `EscapeAction.textSheet` makes). 4. `!item.deviceCanAct` or no digest: `Lines.answerInThePane`. 5. `ReplyText.refusal(text)`. 6. An answer to the item queued in the outbox (`queued.contains(item.id)`): `queuedLine(item.id)`, as `answer()` refuses it (AnswerFlow.swift:197), so that no Reply goes while a routine answer waits offline. 7. A write on its way to the item: that write's line. 8. Offline: `Lines.notSentSend`, nothing sent, the outbox untouched.
- The `message_id`: the draft's when its `displayDigest` equals the item's digest now and no accepted write has spent it; else a new `Ids.newUUID()`.
- Sent: a `TrackedWrite(marks: [item.id], answerId: messageId, target: item.id, key: nil, op: .reply)` carrying the draft; the strip reads `Lines.replied(shownTitle)` until the 202's `receipt.text` replaces it, and for a Positron item with its text the write's `withheldLine` is `Lines.replied(nil)`, as an answer's is `Answered {key} · Positron item · Undo`; the bar's sending line is `Lines.sending(key: nil)` (`Sending`).
- 202: tracked as an answer is, its receipt matched by `item.answer.answerId == messageId`; the sheet draft leaves memory and store.
- 4xx/5xx refusal: `error.reason` kept as the draft's line; the same `message_id` stays (a refusal binds nothing).
- No status (lost), John not having tapped Undo: `.refused(line: Lines.notSentSend)`, draft kept with its `message_id`, the write ended (not queued, not tracked for a sync).
- No status (lost) after John tapped Undo on the strip while the call was out (`write.undoRequested`): as the answer's (AnswerFlow.swift:220; rulings F8 and F23), `awaitSync(write, line: offlineLine, tone: .neutral)`, the draft kept with its `message_id`. A later hold of op `reply` on the item is taken and cancelled through `itemsChanged`'s `learn` and `holdsChanged`, and its cancel puts the draft back as any Undo does (below); a sync that shows hera holds nothing of it leaves the draft under its `message_id`.
- A later `itemsChanged` whose item's `answer.answerId` equals a draft's `messageId` drops that draft: hera took it. `InboxApp.refresh` feeds `itemsChanged` the stored items of the flow's sheet drafts as well as those it marks sending: `let marked = try flow.map { flow in try Set(flow.sending).union(flow.sheetDrafts.keys).sorted().compactMap { try store.item(id: $0) } } ?? []` (InboxApp.swift:954), so that in the app, where a lost Reply's item has left `sending`, a sync brings the flow that item.
- 2xx unreadable: as an answer's (`.uncertain`, settled by a sync), the draft dropped.
- Put back as an unsent draft, under a new `message_id` (the old one is bound): on Undo (line `nil`), on a dropped hold (the hold's `reason.text`), on a receipt `refused` (`receipt.text`). Not on `unconfirmed`, `uncertain`, `recorded`.
- After a relaunch, when the write that held the text is gone with the old process: `sheetDraft(for:form:)` on a non-Positron item that has no draft in memory and that no tracked write marks, whose `answer` is this device's (`answer.by == .app`, `answer.deviceId == deviceId`), with `answer.path` `text` for `.reply` or `chat` for `.noThenChat`, a non-nil `answer.text`, and `answer.receipt.state` `refused` or `dropped` (C3.3: a drop or a refusal puts the text back), returns `answer.text` as the draft, under a new `message_id`, its line `answer.receipt.text`, and keeps it as any draft; it does so once per `answer_id` in a launch (the flow keeps the answer ids whose text it has put back), so that a text John cleared does not come back.
- Storage: a non-Positron item's draft text is mirrored to `InboxStore.setDraft(_:chatId:)` under the item id (cleared with `nil`), so that the text outlives the app; the `message_id` lives in memory only, and a draft read back from the store after a relaunch takes a new one. A Positron item's draft is in memory only. `forgetPositronDrafts()` drops every draft whose `positron` is true, and the `sheet` that a tracked write of a Positron item carries, so that an Undo or a refused receipt after the purge puts no Positron text back. `InboxApp.forgetPositronText()` (InboxApp.swift:1137) calls it beside `withholdPositronTitles()`; every Positron purge goes through that function, so the Mac's idle and screen-lock purges (`work/mac`) drop the drafts too.

- [ ] **Step 1: Write the failing tests** (`ReplyFlowContractTests`, `@MainActor`, helpers as `AnswerFlowContractTests` (its `make(_:)` takes any `HTTPTransport`) with `FakeGateway(fixture: "dialog-basic", now:)` and `item(_:)` reading `Fixtures.manifestItems("dialog-basic")`; `poll` = `qna:2b3b5c56de32`; `Holding` is the test module's own, InboxAppContractTests.swift:1650):

```swift
@Test func aReplyIsHeldUndoableAndRecorded() async throws {
    let fake = fake(), (f, outbox, _) = try make(fake)
    let result = await f.reply(item(poll), text: "Rename the columns only; keep the index as it is.")
    #expect(heldId(result) != nil)
    #expect(f.strip?.text == "Replied · ares-pipeline · Undo" && f.strip?.undoable == true)
    #expect(f.sending == [poll] && f.sendingLines[poll] == "Sending")
    let sent = body(fake.requests.last { $0.path == "/v1/items/\(poll)/reply" }!)
    #expect(sent["text"] as? String == "Rename the columns only; keep the index as it is." && sent["hold_ms"] as? Int == 3000)
    #expect(sent["display_digest"] as? String == "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a")
    #expect(sent.keys.sorted() == ["display_digest", "hold_ms", "message_id", "text"])
    #expect(try outbox.all().isEmpty && f.sheetDrafts[poll] == nil)
    clock.advance(3); fake.advance(to: clock.now)
    f.itemsChanged(try syncedItems(fake))        // the poll answered, reason "Answered (text)", receipt ✓ Recorded
    #expect(f.sending.isEmpty && f.strip?.text == "✓ Recorded")
}

@Test func undoingAReplyPutsTheTextBackUnderANewId() async throws {
    // reply → held; let first = the body's message_id; await f.undo(); feed the cancelled hold (holdsChanged)
    // → f.sheetDrafts[poll]?.text == the text, .line == nil, .messageId != first, .form == .reply.
}

/// Review Focus 1.
@Test func aLineBreakIsRefusedAtTheTapAndKept() async throws {
    for text in ["Rename the columns\nonly", "a\u{2028}b", "a\u{2029}b", "a\tb", "a\rb"] {
        let fake = fake(), (f, _, _) = try make(fake)
        #expect(await f.reply(item(poll), text: text) == .refused(line: "One line only: no line break or tab."))
        #expect(f.sheetDrafts[poll]?.text == text && fake.requests.allSatisfy { !$0.path.hasSuffix("/reply") })
    }
    let (f, _, _) = try make(fake())
    #expect(await f.reply(item(poll), text: String(repeating: "é", count: 2001)) == .refused(line: "Too long: at most 2000 characters."))
    #expect(await f.reply(item(poll), text: "  ") == .refused(line: "Nothing to send."))
    #expect(ReplyText.refusal(String(repeating: "a", count: 2000)) == nil)
}

/// Review Focus 2: hera takes the first call and its 202 is lost on both listeners; the second Send goes under the same
/// message_id and is hera's replay.
@Test func aLostReplyGoesAgainUnderItsMessageId() async throws {
    let fake = fake(), held = Holding(fake, holding: "/v1/items/\(poll)/reply", accepting: true)
    let (f, outbox, _) = try make(held)
    let first = Task { await f.reply(item(poll), text: "Both, one migration.") }
    try await held.arrived()
    fake.fail(.wg, with: .lost, times: 1)
    held.release(failing: .lost)
    #expect(await first.value == .refused(line: "Not sent · Send"))
    let kept = try #require(f.sheetDrafts[poll])
    #expect(try kept.line == "Not sent · Send" && outbox.all().isEmpty && f.sending.isEmpty)
    #expect(heldId(await f.reply(item(poll), text: "Both, one migration.")) != nil)
    let ids = fake.requests.filter { $0.path.hasSuffix("/reply") }.map { body($0)["message_id"] as? String }
    #expect(ids.count == 2 && Set(ids) == [kept.messageId])
    // hera's replay (202 replayed: true): its log holds one hold of op reply on the poll.
    #expect(try await syncedHolds(fake).filter { $0.op == .reply && $0.target == poll }.map(\.state) == [.held])
}

@Test func aReplyHeraTookWhileTheCallWasLostClearsItsDraft() async throws {
    // A ScriptedTransport answers the reply with no status, then a sync item `poll` whose answer.answerId is the draft's
    // messageId (state .held): f.itemsChanged([that]) → f.sheetDrafts[poll] == nil.
}

/// Review Focus 2: an Undo tapped while the call was out, whose 202 is then lost, is honoured once a sync shows the hold.
@Test func anUndoDuringALostReplyCancelsTheHoldASyncShows() async throws {
    // Holding(fake, holding: "/v1/items/\(poll)/reply", accepting: true); make(held); Task { await f.reply(item(poll),
    // text: "Both, one migration.") }; held.arrived(); await f.undo(); fake.fail(.wg, with: .lost, times: 1);
    // held.release(failing: .lost) → the result is .uncertain (the offline line); f.sending == [poll]; sheetDrafts[poll]
    // under the call's message_id; no DELETE yet.
    // f.itemsChanged(try syncedItems(fake)) (the poll held, answer.answerId the call's message_id, answer.holdId set) →
    // until fake.requests holds DELETE "/v1/holds/<that hold id>"; f.holdsChanged(try syncedHolds(fake)) (now cancelled) →
    // f.sending empty; sheetDrafts[poll]?.text == "Both, one migration.", .line == nil, .messageId != the call's.
}

@Test func offlineAReplyIsNeverQueued() async throws {
    // knobs.connection = .offline(lastSynced: clock.now); reply → .refused(line: "Not sent · Send"); no request; outbox empty.
}

@Test func aReplyWaitsOutAnAnswerQueuedForItsItem() async throws {
    // offline: f.answer(item(poll), key: "1", condition: nil, path: .screen) is queued; live again:
    // f.reply(item(poll), text: "Both.") → .refused(line: the queued answer's line, as a second answer gets it);
    // sheetDrafts[poll]?.text == "Both."; no request to "/v1/items/\(poll)/reply".
}

@Test func aRefusedReceiptPutsTheTextBackAndAnUnconfirmedOneDoesNot() async throws {
    // fake.nextTextOutcome(.draftMismatch); reply; advance; itemsChanged → strip "Not sent: the typed text did not match;
    // nothing entered"; sheetDrafts[poll]?.line == that line, new messageId.
    // A second flow with .unconfirmed → strip "⚠ Unconfirmed: check the pane"; sheetDrafts[poll] == nil.
}

@Test func aRefusedReplyFoundAfterARelaunchReopensItsText() async throws {
    // A new flow (deviceId "7c1e2b9a40d3") that tracks nothing; the poll open in "blocking" with answer {by: .app,
    // deviceId "7c1e2b9a40d3", path "text", answerId X, text "Both, one migration.", receipt (.refused, "draft_mismatch",
    // "Not sent: the typed text did not match; nothing entered")}:
    // f.sheetDraft(for: it, form: .reply) → text "Both, one migration.", messageId != X, line the receipt's text;
    // try store.draft(chatId: poll) == "Both, one migration."; a second call returns the same draft.
    // f.keepTyping("", for: it, form: .reply) → sheetDrafts[poll] == nil, and sheetDraft(for: it, form: .reply) == nil
    // (once per answer id). With the answer's deviceId "aaaaaaaaaaaa", or form .noThenChat, or receipt .unconfirmed → nil.
}

@Test func aHeraRefusalKeepsTheIdAndShowsItsLine() async throws {
    // fake.script("POST", "/v1/items/\(poll)/reply", status: 503, json: host_unreachable "hera unreachable: answer when it
    // is back.") → .refused(line: that); sheetDrafts[poll]!.line == that; the next reply's message_id is the same.
}

@Test func aStewardsReplyIsNotThisCall() async throws {
    // reply on stq:ingest-steward:ingest-2 → .refused(line: "Needs the pane for now"); no request.
}

/// Review Focus 5, the flow's part.
@Test func aPositronDraftStaysInMemoryAndGoesAtBackground() async throws {
    // A Positron copy of the poll with its text (positron true, withheld false); offline reply "Both." →
    // sheetDrafts[poll]?.positron == true; try store.draft(chatId: poll) == nil; f.forgetPositronDrafts() →
    // sheetDrafts[poll] == nil. A non-Positron poll's offline draft: try store.draft(chatId: poll) == "Both.", and
    // forgetPositronDrafts() leaves it.
}
```

`syncedItems(_:)` syncs the fake from 0 and returns each item's latest snapshot, and `syncedHolds(_:)` each hold's latest state, as `InboxAppContractTests.heraHolds(_:)` reads them (InboxAppContractTests.swift:736-743); `until(_:)` is `AnswerFlowContractTests`'s. Write them in the suite.

And `DialogAppContractTests` (`@MainActor`; `platform(_:)`, `launched(_:)`, `until(_:)` and the pairing copied from `InboxAppContractTests`, so that no existing suite is edited; `fake()` is `FakeGateway(fixture: "dialog-basic", now: { t0 })`; `poll` = `qna:2b3b5c56de32`, `positronId` = `qna:7d0e4b1c9a2f`; `positronPoll` = `Fixtures.manifestItems("dialog-basic").first { $0.id == positronId }!.withText(from: "positron-text")`):

```swift
/// Review Focus 2, in the app: the lost Reply's item has left `sending`, and the sync still brings it to the flow.
@Test func aReplyHeraTookWhileTheCallWasLostClearsItsDraftInTheApp() async throws {
    let f = fake(), held = Holding(f, holding: "/v1/items/\(poll)/reply", accepting: true)
    let a = try await launched(platform(held))
    await a.networkChanged()
    let flow = try #require(a.flow), stored = try #require(try a.store.item(id: poll))
    let replying = Task { await flow.reply(stored, text: "Both, one migration.") }
    try await held.arrived()
    f.fail(.wg, with: .lost, times: 1)
    held.release(failing: .lost)
    #expect(await replying.value == .refused(line: "Not sent · Send"))
    let kept = try #require(flow.sheetDrafts[poll])
    await a.networkChanged()
    #expect(try a.store.item(id: poll)?.answer?.answerId == kept.messageId)
    #expect(flow.sheetDrafts[poll] == nil)
}

/// Review Focus 5, the app's part: leaving the front drops a Positron item's draft.
@Test func aPositronReplyDraftGoesWhenTheAppLeavesTheFront() async throws {
    let f = fake()
    f.script("POST", "/v1/items/\(positronId)/reply", status: 503,
             json: #"{"error": {"code": "host_unreachable", "reason": "hera unreachable: answer when it is back.", "args": {}, "retry_after_s": null}}"#)
    let a = try await launched(platform(f))
    await a.foreground()
    let flow = try #require(a.flow)
    #expect(await flow.reply(positronPoll, text: "Both.") == .refused(line: "hera unreachable: answer when it is back."))
    #expect(try flow.sheetDrafts[positronId]?.positron == true && a.store.draft(chatId: positronId) == nil)
    await a.background()
    #expect(try a.flow?.sheetDrafts.isEmpty == true && a.store.draft(chatId: positronId) == nil)
}

/// C1.6: a Positron Reply's title leaves the strip and the line a second Reply is refused with when the app leaves the
/// front, as an answer's does (`InboxAppContractTests.aPositronTitleLeavesTheFlowsLinesWhenTheAppLeavesTheFront`). The
/// call is held, since the 202's receipt names no Positron title.
@Test func aPositronReplysTitleLeavesItsLinesAtBackground() async throws {
    let held = Holding(fake(), holding: "/v1/items/\(positronId)/reply")
    let a = try await launched(platform(held))
    await a.foreground()
    let flow = try #require(a.flow)
    let replying = Task { await flow.reply(positronPoll, text: "Retry it.") }
    try await held.arrived()
    #expect(flow.strip?.text == "Replied · pos-train · Undo")
    #expect(await flow.reply(positronPoll, text: "x") == .refused(line: "Replied · pos-train · Undo"))
    await a.background()
    #expect(flow.strip == nil)
    #expect(await flow.reply(positronPoll, text: "x") == .refused(line: "Replied · Undo"))
    held.release()
    _ = await replying.value
}
```

- [ ] **Step 2: Run** `swift test --package-path app/AgentInboxCore --filter 'ReplyFlowContractTests|DialogAppContractTests'`. Expected: FAIL to compile, `value of type 'AnswerFlow' has no member 'reply'`.

- [ ] **Step 3: Implement** `ReplyText`, `SheetDraft` and the flow's members by the rules above, the two `InboxApp` edits, and `c17-positron-r6.json` with its event in `dialog-basic.json`. A Reply's `TrackedWrite` is an answer to the flow's machinery (its `answerId` is the `message_id`), so `itemsChanged`, `settle`, `learn`, `awaitSync` and `holdsChanged` serve it unchanged; the new code is where a write carries a draft (`settle` reads the receipt's state before it forgets the write; `cancelled` and a dropped `ended` put the draft back). `TrackedWrite.places(_:deviceId:)` matches a hold of op `reply` on the item, as for `answer`.

- [ ] **Step 4: Run** `ReplyFlowContractTests`, `DialogAppContractTests`, `DialogFakeGatewayTests` (the new fixture's digest), `AnswerFlowContractTests`, `AnswerFlowTests`, `InboxAppContractTests`. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInboxCore/Sources/AgentInboxCore/Item/ReplyText.swift app/AgentInboxCore/Sources/AgentInboxCore/Item/SheetDraft.swift \
  app/AgentInboxCore/Sources/AgentInboxCore/Item/AnswerFlow.swift app/AgentInboxCore/Sources/AgentInboxCore/App/InboxApp.swift \
  app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/c17-positron-r6.json \
  app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/dialog-basic.json \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/ReplyFlowContractTests.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/DialogAppContractTests.swift
git commit -S -m "app: a Reply is a held answer whose text is never queued and never lost"
```

---

### Task 6: AnswerFlow's held Chat

**Files:**
- Modify: `Item/AnswerFlow.swift`
- Test: `Tests/AgentInboxCoreTests/HeldChatFlowContractTests.swift` (new)

**Interfaces:**
- Consumes: Task 1 (`Endpoint.heldChat`, `HeldChatBody`, `HoldAccepted.chatId`), Task 2 (fake held Chat), Task 5 (`SheetDraft`, drafts, put-back).
- Produces:
  - `public struct HeldChat: Equatable, Sendable { public let result: FlowResult; public let chatId: String?; public let asksCommand: Bool; public init(result:chatId:asksCommand:) }`
  - `public func heldChat(on item: Item, text: String?, asCommand: Bool) async -> HeldChat`

Rules: the via is `router-chat` (text must be `nil`) or `no-then-chat` (text required); any other via refuses as Task 5's rule 3 does, with `Lines.needsThePaneForNow`. `no-then-chat` text runs `ReplyText.refusal` and keeps a `SheetDraft(form: .noThenChat, …)` exactly as a Reply's (offline, lost, refusals, put-back, Positron). `router-chat` keeps no draft. The strip reads `Lines.chatHeld(shownTitle)` or `Lines.noThenChatHeld(shownTitle)` until the 202's receipt text. A 422 `confirm_command` returns `HeldChat(result: .refused(line: "Send as a command?"), chatId: nil, asksCommand: true)` with the draft and its `message_id` kept; calling again with `asCommand: true` sends the same `message_id`. A 409 `item_changed` (the via changed) shows `Item changed: look again.` and keeps the draft. The write's op is `.chat`, so `TrackedWrite.places(_:deviceId:)` takes a hold of op `chat` on the item as its own, as it does `answer` and `reply`; its receipt settles it as a Reply's does.

- [ ] **Step 1: Write the failing tests**

```swift
@Test func chatAboutThisIsHeldAndNamesItsChat() async throws {
    // heldChat(on: poll, text: nil, asCommand: false) → result .held, chatId "chat:0a1b2c3d-1794000000", asksCommand false;
    // strip "Chat · ares-pipeline · Undo"; body: text NSNull, as_command false; sheetDrafts[poll] == nil.
}
@Test func noThenChatIsHeldWithItsText() async throws {
    // on qna:4e7a1c9b0d2f, text "Run only the fast tests: pytest -q -m 'not slow'." → chatId "chat:c3d4e5f6-1794010000",
    // strip "No, then chat · ingest-worker-2 · Undo"; Undo → sheetDrafts["qna:4e7a1c9b0d2f"]?.form == .noThenChat with the text.
}
@Test func aCommandLikeTextAsksFirstThenGoesUnderTheSameId() async throws {
    // text "/compact" → asksCommand true, result .refused(line: "Send as a command?"); again with asCommand true → .held;
    // both requests carry the same message_id; the second as_command true.
}
@Test func aHeldChatIsNeverQueuedOffline() async throws {
    // offline: no-then-chat → .refused(line: "Not sent · Send"), draft kept, outbox empty, no request;
    // router-chat → .refused(line: "Not sent · Send"), no draft.
}
@Test func aHeldChatOnAChangedViaKeepsTheText() async throws {
    // fake.script POST .../chat 409 item_changed "Item changed: look again." → result .refused(line: "Item changed: look again."),
    // the no-then-chat draft kept with that line.
}
@Test func aRiskyItemsHeldChatGoesFromTheScreen() async throws {
    // permission-r8 is risky; heldChat succeeds (a held Chat has no swipe path) and the body has no "path" key.
}
```

- [ ] **Step 2: Run** `swift test --package-path app/AgentInboxCore --filter HeldChatFlowContractTests`. Expected: FAIL, `no member 'heldChat'`.

- [ ] **Step 3: Implement** `heldChat` beside `reply`, sharing its checks and draft handling.

- [ ] **Step 4: Run** `HeldChatFlowContractTests`, `ReplyFlowContractTests`, `AnswerFlowContractTests`. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInboxCore/Sources/AgentInboxCore/Item/AnswerFlow.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/HeldChatFlowContractTests.swift
git commit -S -m "app: Chat about this and No, then chat are held, undoable writes"
```

---

### Task 7: Reply on menus and prose cards: EscapeAction, the bar and the Reply sheet

This task ships the bar's change and the sheet together, so that no build ever opens the steward's letter sheet on a menu (scope risk 1).

**Files:**
- Create: `app/AgentInboxCore/Sources/AgentInboxCore/Item/EscapeAction.swift`, `app/AgentInbox/Views/ReplySheet.swift`
- Modify: `Item/AnswerBar.swift:84-119` (doc), `:240-262` (`replyButton` through `EscapeAction.reply(for:)`; `chatButton` unchanged until Task 8); `app/AgentInbox/Views/ItemPagerView.swift:55,159-163,311,539-541,633-` (`ReplyRequest` gains the action); `app/AgentInbox/Views/ChatView.swift:71,139-142,513,648-` (`PinnedReply` likewise)
- Modify tests: `ItemScreenContractTests.replyIsEnabledOnlyForAStewardsCondition` (:594), renamed `replyIsEnabledForAStewardsConditionOrTheRouterText`, its `router-text` row now `EscapeButton(title: "Reply", enabled: true, reason: nil)`; the `discussion` and `nil` rows stand
- Test: `Tests/AgentInboxCoreTests/EscapeActionContractTests.swift` (new); `app/AgentInboxUITests/DialogUITests.swift`

**Interfaces:**
- Consumes: Task 5 (`AnswerFlow.reply`, `sheetDraft(for:form:)`, `keepTyping`), Task 4 (`Lines.oneLineHint`, `noThenChatPrompt`).
- Produces:
  - `public enum EscapeAction: Equatable, Sendable { case letterSheet, textSheet, openChat, heldChat, noThenChatSheet, ownChat, none }`
  - `extension EscapeAction { public static func reply(for item: Item) -> EscapeAction; public static func chat(for item: Item) -> EscapeAction }`: a null or disabled escape, or an unknown value on the item, is `.none`; Reply via `steward-condition` `.letterSheet`, via `router-text` `.textSheet`, any other `.none`; Chat on a `kind == .chat` item `.ownChat`, via `conductor` or `discussion` `.openChat`, via `router-chat` `.heldChat`, via `no-then-chat` `.noThenChatSheet`, any other `.none`.
  - `AnswerBar`'s Reply: enabled exactly when `EscapeAction.reply(for:)` is not `.none`; otherwise disabled with the gateway's `reason`, or `Lines.needsThePaneForNow` when the gateway enabled it. Its Chat keeps slice 1's rule until Task 8, so that no build offers a held Chat before `ChatOpening` can place one.
  - `struct ReplySheet: View { let item: Item; let form: SheetDraft.Form; let flow: AnswerFlow; let sent: @MainActor (_ chatId: String?) -> Void }`: the question (`item.ask`) above, and for a permission dialog its `command.text` whole in SF Mono; one field, `TextField(text:axis: .vertical)` with `.lineLimit(1...4)`, as `ComposerView`'s (ComposerView.swift:15-18): a vertical field is backed by a text view, which keeps a pasted or dictated line break as it came, where a one-line field would turn it into a space by itself, so that the break reaches `ReplyText.refusal` and is refused at Send with every character kept (Review Focus 1); focused at appear so that the keyboard and its dictation key rise with the sheet; placeholder `Lines.reply` for `.reply` and `Lines.noThenChatPrompt` for `.noThenChat`; under it `Lines.oneLineHint` and the draft's `line`. The keys: Return in the field inserts a line break, which `one_line` refuses at Send (no `.onSubmit`); only ⌘Return and the Send button send (Send is `.confirmationAction` with `.keyboardShortcut(.return, modifiers: .command)`, disabled while empty); Esc cancels (Cancel is `.cancelAction`). Send awaits the flow: `.held` dismisses and calls `sent(nil)` for `.reply` (Task 8 gives `.noThenChat` its chat id); anything else keeps the sheet open on the draft's line. Text typed goes to `flow.keepTyping`. The field takes the draft's text at appear (`flow.sheetDraft(for:form:)`). Identifiers `reply-sheet`, `reply-field`, `reply-send`, `reply-line`; as the composer, the field is an `app.textFields` element to the UI tests.
  - The pager's `sent` advances on `nil` and pushes `.chat(id)` otherwise (Task 8); the chat's (a pinned bar) does nothing on `nil`.
  - The pager's and the chat's Reply: `.letterSheet` opens `StewardReplySheet`, `.textSheet` opens `ReplySheet(form: .reply)`, `.none` does nothing; the key map's R reads the same.

- [ ] **Step 1: Write the failing tests**

```swift
@Suite struct EscapeActionContractTests {
    func item(_ id: String, _ change: (inout Item) -> Void = { _ in }) -> Item {
        var item = Fixtures.manifestItems("dialog-basic").first { $0.id == id }!; change(&item); return item
    }
    @Test func eachViaHasOneAction() {
        let poll = item("qna:2b3b5c56de32")
        #expect(EscapeAction.reply(for: poll) == .textSheet && EscapeAction.chat(for: poll) == .heldChat)
        let dialog = item("qna:4e7a1c9b0d2f")
        #expect(EscapeAction.reply(for: dialog) == .none && EscapeAction.chat(for: dialog) == .noThenChatSheet)
        let steward = item("stq:ingest-steward:ingest-2")
        #expect(EscapeAction.reply(for: steward) == .letterSheet && EscapeAction.chat(for: steward) == .openChat)
        #expect(EscapeAction.chat(for: item("chat:0a1b2c3d-1794000000")) == .ownChat)
    }
    /// Review Focus (scope risk 1): a menu's Reply never opens the letter sheet, and a Reply via `discussion`, which no
    /// item carries, or a disabled one, does nothing.
    @Test func aMenusReplyNeverOpensTheLetterSheet() {
        #expect(EscapeAction.reply(for: item("qna:2b3b5c56de32")) != .letterSheet)
        let discussion = item("qna:2b3b5c56de32") { $0.escapes.reply = Escape(enabled: true, via: .discussion, reason: nil) }
        #expect(EscapeAction.reply(for: discussion) == .none)
        let off = item("qna:2b3b5c56de32") { $0.escapes.reply = Escape(enabled: false, via: .routerText, reason: "Needs the pane for now") }
        #expect(EscapeAction.reply(for: off) == .none)
    }
    @Test func theBarEnablesTheReplyTheAppCarries() {
        // ItemScreen bar of the poll (as ItemScreenContractTests builds one): reply EscapeButton("Reply", enabled: true,
        // reason: nil). With reply via .discussion enabled: EscapeButton("Reply", enabled: false, reason: "Needs the pane for
        // now"). Disabled with the gateway's reason "x": EscapeButton("Reply", enabled: false, reason: "x"). The permission
        // dialog: reply nil.
    }
}
```

and in `DialogUITests`:

```swift
func testAMenusReplyOpensTheTextSheetAndHolds() {
    app.row("qna:2b3b5c56de32").tap()
    XCTAssertTrue(app.staticTexts["Write the migration for file (2) only, or both?"].waitForExistence(timeout: 5))
    app.buttons["Reply"].tap()
    let field = app.textFields["reply-field"]
    XCTAssertTrue(field.waitForExistence(timeout: 5) && app.staticTexts["One line, at most 2,000 characters"].exists)
    XCTAssertFalse(app.segmentedControls.firstMatch.exists)   // never the letter picker
    field.typeText("Rename the columns only; keep the index as it is.")
    app.buttons["reply-send"].tap()
    XCTAssertTrue(app.staticTexts["Replied · ares-pipeline"].waitForExistence(timeout: 5) && app.buttons["Undo"].exists)
    app.buttons["Undo"].tap()
    XCTAssertTrue(app.staticTexts["Write the migration for file (2) only, or both?"].waitForExistence(timeout: 5))
    app.buttons["Reply"].tap()
    XCTAssertEqual(app.textFields["reply-field"].value as? String, "Rename the columns only; keep the index as it is.")
}
/// Review Focus 1 on the screen: the field keeps a typed line break, Send refuses it, and nothing goes.
func testALineBreakTypedInTheSheetIsRefusedAndKept() {
    app.row("qna:2b3b5c56de32").tap()
    app.buttons["Reply"].tap()
    let field = app.textFields["reply-field"]
    XCTAssertTrue(field.waitForExistence(timeout: 5))
    field.typeText("a")
    field.typeText(XCUIKeyboardKey.return.rawValue)   // Return in the field is a line break, not a send
    field.typeText("b")
    app.buttons["reply-send"].tap()
    XCTAssertTrue(app.staticTexts["One line only: no line break or tab."].waitForExistence(timeout: 5))
    XCTAssertEqual(field.value as? String, "a\nb")
    XCTAssertFalse(app.buttons["Undo"].exists)          // no strip: nothing was sent
}
func testAStewardsReplyStillOpensTheLetterSheet() {
    // row stq:ingest-steward:ingest-2 → Reply → a segmented control with "A" exists, no reply-field.
}
func testAPinnedMenusReplyInTheChatOpensTheTextSheet() {
    // row chat:0a1b2c3d-1794000000 (the prose chat pins the poll of its session) → the pinned bar's Reply → reply-field.
}
func testRAndCommandReturnReplyFromTheKeyboard() {   // run on the iPad Pro 13-inch (M5)
    // open the poll; app.typeKey("r", modifierFlags: []) → reply-field; type "Both."; typeKey(.return, modifierFlags: .command)
    // → "Replied · ares-pipeline". Again on a fresh launch: R, "Both.", typeKey(.escape, modifierFlags: []) → no reply-field,
    // no strip.
}
```

- [ ] **Step 2: Run** `swift test --package-path app/AgentInboxCore --filter EscapeActionContractTests`. Expected: FAIL, `cannot find 'EscapeAction'`.

- [ ] **Step 3: Implement** `EscapeAction`, the bar's change (its `carriedBy` sets go; the doc comment's rule 8 names `EscapeAction`), `ReplySheet`, and the routing in the pager and the chat. Regenerate the project.

- [ ] **Step 4: Run** the Core suite and `ItemScreenContractTests`, `ItemScreenTests`, `RowContractTests`; then `DialogUITests` on the iPhone 17 and the iPad Pro 13-inch (M5); then `ItemUITests` and `ChatUITests` on the iPhone 17 (no regression). Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInboxCore/Sources/AgentInboxCore/Item/EscapeAction.swift app/AgentInboxCore/Sources/AgentInboxCore/Item/AnswerBar.swift \
  app/AgentInbox/Views/ReplySheet.swift app/AgentInbox/Views/ItemPagerView.swift app/AgentInbox/Views/ChatView.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/EscapeActionContractTests.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/ItemScreenContractTests.swift app/AgentInboxUITests/DialogUITests.swift \
  app/AgentInbox.xcodeproj
git commit -S -m "app: a menu's Reply opens a one-line text sheet and goes as a held Reply"
```

---

### Task 8: Chat from a card: held Chat, No, then chat, and where Chat is offered

**Files:**
- Modify: `app/AgentInbox/Views/RootView.swift:571-610` (`ChatOpening`), `ItemPagerView.swift` (`openChat(from:)` :406-408, the key map's `.chat`, the No, then chat sheet and its `sent`), `ChatView.swift` (`pinned(_:)` :630-636; `pinnedActions(_:)` :509-518 gains `chat:`; the strip's `undone`), `ReplySheet.swift` (`.noThenChat` through `heldChat`), `app/AgentInboxCore/Sources/AgentInboxCore/Stream/RowActions.swift:98-99`
- Modify: `app/AgentInboxCore/Sources/AgentInboxCore/Item/AnswerBar.swift` (`chatButton` through `EscapeAction.chat(for:)`, as Task 7 did Reply)
- Modify tests: `ItemScreenContractTests.chatIsEnabledOnlyByTheConductorOrADiscussion` (:630), renamed `chatIsEnabledWhereTheAppCarriesIt`, its enabled `router-chat` row now `EscapeButton(title: "Chat", enabled: true, reason: nil)` and its enabled `no-then-chat` row `EscapeButton(title: "Chat (No, then chat)", enabled: true, reason: nil)`; `aNoticeOffersNextAndChatWhereTheSessionCanTakeOne` (:436), its `router-chat` row enabled likewise; `RowContractTests.theTrailingSwipeIsReadOrDoneForNowThenChatWhereItIsEnabled` (:488-497), whose `router-chat` row (:490-491) pinned `[.read, .chat]` on a poll and now expects `[.read]`, with a `conductor` row `[.read, .chat]` added beside it (`poll { $0.escapes.chat = Escape(enabled: true, via: .conductor, reason: nil) }`)
- Test: `Tests/AgentInboxCoreTests/EscapeActionContractTests.swift` (one new test, `aRowOffersChatOnlyWhereItTypesNothing`), `app/AgentInboxUITests/DialogUITests.swift`

**Interfaces:**
- Consumes: Task 6 (`AnswerFlow.heldChat`, `HeldChat`), Task 7 (`EscapeAction`, `ReplySheet`).
- Produces:
  - `ChatOpening.chat(from:app:path:line:)` keeps its signature and branches on `EscapeAction.chat(for: item)`: `.ownChat` pushes `.chat(item.id)`; `.openChat` calls `.chatFromItem` (unheld, `{}`) as today; `.heldChat` calls `app.flow.heldChat(on: item, text: nil, asCommand: false)` and on `.held` pushes `.chat(chatId)`, unless `path.last == .chat(chatId)` already (the chat's own pinned bar), when it pushes nothing; `.noThenChatSheet` and `.none` open nothing and show nothing. Only `ItemPagerView` and `ChatView` open the No, then chat sheet; `HistoryView` (:284) and `StreamView` (:487), which call `ChatOpening` too, never reach it with such an item, since their rows offer Chat only for `.openChat` and `.ownChat` (below). A refusal shows on `line` for 2 s, as now.
  - `ReplySheet` for `.noThenChat` sends through `heldChat(on:text:asCommand:)` instead of `reply`, asks `Lines.sendAsCommand` on `asksCommand` and sends again with `asCommand: true` on Yes, and on `.held` dismisses and calls `sent(heldChat.chatId)`. The pager's `sent` advances on `nil` and pushes `.chat(id)` otherwise; the chat's pushes nothing when `id` is the chat shown.
  - `RowActions.make`: the trailing `.chat` is offered only when `EscapeAction.chat(for: item)` is `.openChat` or `.ownChat`: a held Chat types into a menu or a dialog, so it goes from the item screen where the form is shown whole (§6.7).
  - The chat's pinned bars keep Chat when its action is `.heldChat` or `.noThenChatSheet`, and drop it for `.openChat` and `.ownChat` (which would open the same chat). A pinned question is an item of the chat's own session, so a held Chat's `chat_id` from there is the chat shown: `pinnedActions(_:)` gains `chat:`, which for `.heldChat` places the held Chat through `ChatOpening.chat(from:…)` (nothing pushed, the chat screen stays as it is, its one composer with it) and for `.noThenChatSheet` opens `ReplySheet(form: .noThenChat)` over the chat, whose `sent` pushes nothing. Its Undo leaves the screen as it is, since no item lies beneath the chat.
  - A held Chat's Undo on the chat screen it opened takes the screen back to the item: `ChatView`'s strip `undone(target)`, for a `target` that is an item other than the chat, removes the chat from `path` when the item is the screen beneath it.

- [ ] **Step 1: Write the failing tests**

```swift
// EscapeActionContractTests (a new file of this plan; RowActions.make is public):
@Test func aRowOffersChatOnlyWhereItTypesNothing() {
    // RowActions.make(item: poll, …).trailing == [.read]; for permission-r8 == [.read];
    // for prose-yesno-chat (via conductor) == [.read, .chat]; for the prose chat == [.doneForNow, .chat].
}
```

```swift
// DialogUITests
func testChatAboutThisHoldsThenOpensTheChat() {
    // poll → "Chat" → strip "Chat · ares-pipeline" with Undo; the chat's composer exists; navigation title "ares-pipeline".
}
func testUndoOfAHeldChatReturnsToTheItem() {
    // as above, then Undo → the poll's question shows again.
}
func testNoThenChatTakesTextThenHolds() {
    // row qna:4e7a1c9b0d2f → "Chat (No, then chat)" → staticTexts["pytest -q gateway/tests"] and reply-field with
    // placeholder "What should the agent do instead?"; type "Run only the fast tests."; reply-send →
    // "No, then chat · ingest-worker-2" with Undo, then the chat chat:c3d4e5f6-1794010000's composer.
}
/// A pinned question's Chat in its own session's chat holds and stays in that chat: no second chat screen is stacked.
func testChatAboutThisFromTheChatsOwnPinnedBarStaysInTheChat() {
    // row chat:0a1b2c3d-1794000000 → the pinned poll's "Chat" → strip "Chat · ares-pipeline" with Undo;
    // app.textFields.matching(identifier: "composer").count == 1; navigation title "ares-pipeline".
}
func testAProseYesNosChatOpensItsSessionsEmptyChat() {
    // row qna:4a5b6c7d8e9f → "Chat" → no strip (not held); the composer; no "done-for-now"; "Next" (Task 9's bottom).
}
```

Run `testNoThenChatTakesTextThenHolds` on the iPad Pro 13-inch (M5) as well.

- [ ] **Step 2: Run** `swift test --package-path app/AgentInboxCore --filter 'EscapeActionContractTests|RowContractTests'` after the `RowContractTests` edit. Expected: FAIL on `aRowOffersChatOnlyWhereItTypesNothing` and on `theTrailingSwipeIsReadOrDoneForNowThenChatWhereItIsEnabled`'s `router-chat` row (the poll's trailing holds `.chat`).

- [ ] **Step 3: Implement** the branches above. `testAProseYesNosChatOpensItsSessionsEmptyChat`'s last assertion passes once Task 9 lands; until then mark it `XCTExpectFailure("Task 9")` and remove the mark in Task 9.

- [ ] **Step 4: Run** `EscapeActionContractTests`, `RowContractTests`, `RowTests`, `ItemScreenContractTests`, `ItemScreenTests`, then `DialogUITests`, `ChatUITests`, `StreamUITests` on the iPhone 17 and `DialogUITests/testNoThenChatTakesTextThenHolds` on the iPad. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInbox/Views/RootView.swift app/AgentInbox/Views/ItemPagerView.swift app/AgentInbox/Views/ChatView.swift \
  app/AgentInbox/Views/ReplySheet.swift app/AgentInboxCore/Sources/AgentInboxCore/Stream/RowActions.swift \
  app/AgentInboxCore/Sources/AgentInboxCore/Item/AnswerBar.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/EscapeActionContractTests.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/RowContractTests.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/ItemScreenContractTests.swift app/AgentInboxUITests/DialogUITests.swift
git commit -S -m "app: Chat on a card holds where it types, and opens the session's chat"
```

---

### Task 9: A prose question is its session's chat

**Files:**
- Modify: `app/AgentInboxCore/Sources/AgentInboxCore/Chat/ChatModel.swift:159-165` (`bottom`), `:192-202` (`paneLine` doc), `:420-423` (`leave`)
- Modify tests: `app/AgentInboxUITests/IPadUITests.swift:139-151`, `testAConductorsChatGoesBackToTheConductors`, renamed `testAConductorsChatGoesBackToTheConductorsAtNext`: the director's chat that the conductors screen makes is out of the stream after Task 3 (C3.4), so its bottom offers Next, not Done for now; the test taps `app.buttons["Next"]` in place of `done-for-now`, and the rest stands (`chatGoesOnToThePass` is false beside the conductors, so `goOn()` still goes back); its doc comment cites C3.4.
- Test: `Tests/AgentInboxCoreTests/ProseChatContractTests.swift` (new); `DialogUITests.swift` (drop Task 8's expected-failure mark)

**Interfaces:**
- Consumes: Task 3's fixtures (`prose-chat`, the new messages).
- Produces:
  - `ChatModel.bottom`: unchanged but for one rule before the others: a chat whose `stream` is `nil` (out of the stream: just made, done for now, held) with an empty composer offers `.next`, never `.doneForNow`.
  - `ChatModel.leave()`: writes nothing for a chat whose `stream` is `nil`; otherwise as now.

- [ ] **Step 1: Write the failing tests** (`@MainActor`, a `ChatModel` over `FakeGateway(fixture: "dialog-basic")` as `ChatModelContractTests` builds one):

```swift
@Test func aProseChatTakesTextOnTheDirectRoute() async throws {
    // ChatModel of chat:0a1b2c3d-1794000000 after load(): bottom == .doneForNow (not .needsPane);
    // entries' first agent message has ask "Which constraints matter to you for the archive format: size, append speed,
    // or ease of reading by hand?"; draft "Append speed most, size least. Keep it greppable."; send() → POST to
    // "/v1/chats/chat:0a1b2c3d-1794000000/messages"; strip "Message to ares-pipeline · Undo".
}
@Test func aDirectRoutesLinesShowAsHeraWroteThem() async throws {
    // the John message 6c7d8e9f-… shows delivery.line "Queued; the session is working"; 5b6c7d8e-… "Not sent: the session is
    // working" with delivery.resend true; the divider entry reads Lines.sessionRestarted("14:10").
}
@Test func aScannerOnlySessionsChatNeedsThePane() {
    // the prose chat with chat.route .pane and marks.needsPane "Answer in the pane" → bottom == .needsPane("Answer in the pane").
}
@Test func aProseNoticeWithNoSessionNeedsThePane() {
    // an item kind .notice, source .page, asker.sessionId nil, marks.needsPane "Answer in the pane" → its AnswerBar
    // (ItemScreen) is .needsPane(reason: "Answer in the pane"); a superseded page: item (stream nil, reason
    // ("superseded", "Superseded")) → .resolved(line: "Superseded").
}
/// Review Focus 4.
@Test func anEmptyChatOutOfTheStreamLeavesWithoutAWrite() async throws {
    // POST /v1/chats for 7e8f9a0b-1794020000 through the fake; ChatModel of the made chat after load():
    // bottom == .next; await leave(); no request to "/v1/chats/chat:7e8f9a0b-1794020000/done"; flow.strip == nil.
    // Typing "x" → bottom == .send.
}
```

- [ ] **Step 2: Run** `swift test --package-path app/AgentInboxCore --filter ProseChatContractTests`. Expected: FAIL on `anEmptyChatOutOfTheStreamLeavesWithoutAWrite` (`bottom` is `.doneForNow`).

- [ ] **Step 3: Implement** the two rules; update `paneLine`'s doc comment (a `page:` item is a notice now, C1.3; a `chat:` with route `pane` is a session only the scanner names).

- [ ] **Step 4: Run** `ProseChatContractTests`, `ChatModelContractTests`, `ChatModelTests`, then `DialogUITests` and `ChatUITests` on the iPhone 17, and `-only-testing:AgentInboxUITests/IPadUITests` on the iPad Pro 13-inch (M5). Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInboxCore/Sources/AgentInboxCore/Chat/ChatModel.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/ProseChatContractTests.swift app/AgentInboxUITests/DialogUITests.swift \
  app/AgentInboxUITests/IPadUITests.swift
git commit -S -m "app: a prose question is its session's chat, and an empty chat leaves without a write"
```

---

### Task 10: Permission dialogs answered as risky items

No new logic is expected; this task pins C1.2, C3.3 and §6.7 on R8's card.

**Files:**
- Test: `Tests/AgentInboxCoreTests/PermissionDialogContractTests.swift` (new); `app/AgentInboxUITests/DialogUITests.swift`
- Modify only if a test fails: `Item/AnswerBar.swift`, `App/KeyMap.swift`, `Stream/RowActions.swift`, `Digest/DisplayDigest.swift`

**Interfaces:**
- Consumes: `permission-r8` (Task 2), `AnswerFlow.answer`, `AnswerBar`, `RowActions`, `KeyMap.option(for:on:)`, `DisplayDigest.compute`, Task 7's `EscapeAction`.
- Produces: nothing new.

- [ ] **Step 1: Write the tests**

```swift
@MainActor @Suite struct PermissionDialogContractTests {
    @Test func theRefusingOptionComesFirstAndTheCommandIsWhole() {
        // bar of permission-r8: .options with buttons keys ["3", "1"], armed true; reply nil; chat
        // EscapeButton("Chat (No, then chat)", enabled: true, reason: nil). No option's label matches
        // ^Yes, and don't ask again.
    }
    @Test func theDigestCoversTheCommand() {
        // DisplayDigest.compute(for: item) == item.displayDigest; with command.text "pytest -q" it differs.
    }
    @Test func yArmsTheYesAndOnlyTheScreenAnswers() async throws {
        // KeyMap.option(for: .yes, on: screen)?.key == "1"; .no → "3".
        // flow.answer(item, key: "1", condition: nil, path: .swipe) == .refused(line: "Risky: answer it on the item screen.");
        // offline .screen → .refused(line: "Offline: answer it when hera is reachable."), outbox empty.
        // RowActions leading == [.open], leadingFullSwipe false.
    }
    @Test func aPagedDialogStillNeedsThePane() {
        // permission-r8 changed to a scanner's page (§4.3 row 8): id "page:fedcba98765432100123456789abcdef", source .permission, native.routerId nil, marks.needsPane "Needs the pane
        // until the router can answer this dialog", escapes.chat Escape(enabled: false, via: nil, reason: "Needs the pane for
        // now") → bar .needsPane(reason: "Needs the pane until the router can answer this dialog"); EscapeAction.chat == .none.
    }
}
```

```swift
// DialogUITests
func testAPermissionDialogArmsWithYAndConfirmsWithReturn() {   // iPad Pro 13-inch (M5), hardware keys
    // open qna:4e7a1c9b0d2f; staticTexts["pytest -q gateway/tests"]; typeKey("y") → armed-line "Return to confirm";
    // typeKey(.return) → strip "Answered 1 · ingest-worker-2" with Undo.
}
func testARiskyRowOffersOnlyOpen() {   // iPhone 17
    // swipe right on row-qna:4e7a1c9b0d2f → buttons "Open" only; swipe left → "Mark read" and no "Chat".
}
```

- [ ] **Step 2: Run** `swift test --package-path app/AgentInboxCore --filter PermissionDialogContractTests` and the two UI tests. Expected: PASS; a failure names a gap, fixed in the listed file with the test unchanged.

- [ ] **Step 3: Commit**

```bash
git add app/AgentInboxCore/Tests/AgentInboxCoreTests/PermissionDialogContractTests.swift app/AgentInboxUITests/DialogUITests.swift
git commit -S -m "app: pin the permission dialog's risky answer paths"
```

---

### Task 11: Send again

**Files:**
- Modify: `Chat/ChatModel.swift:398-418` (`resend`'s doc comment: slice 1's refusal line is gone; hera now holds it)
- Test: `Tests/AgentInboxCoreTests/SendAgainContractTests.swift` (new); `DialogUITests.swift`

**Interfaces:**
- Consumes: Task 3's resend and fixtures; `ChatModel.resend(_:)`, `AnswerFlow.track`.
- Produces: nothing new.

- [ ] **Step 1: Write the failing tests**

```swift
@Test func sendAgainIsHeldUnderANewIdAndUndoReturnsNothing() async throws {
    // ChatModel of chat:0a1b2c3d-1794000000; resend("5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e") → one POST to
    // ".../messages/5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e/resend" whose resend_id is a lowercase v4 UUID other than the
    // original; strip "Message to ares-pipeline · Undo"; after a sync: a John message under resend_id, "Keep it greppable.",
    // .inHold, and the original's resend false. flow.undo(); the cancelled hold fed → draft == "" (nothing back).
}
@Test func aSessionNoLongerListedSaysSo() async throws {
    // fake.script POST …/resend 422 resend_needs_pane "Not sent: the session is no longer listed." → model.line == that.
}
@Test func nothingToSendAgainShowsHerasLine() async throws {
    // resend of 6c7d8e9f-… (resend false) → model.line == "Nothing to send again."
}
```

```swift
// DialogUITests
func testSendAgainUnderTheRestartedDivider() {
    // row chat:0a1b2c3d-1794000000 → staticTexts["Session restarted 14:10: new conversation"],
    // staticTexts["Not sent: the session is working"], buttons["Send again"]; tap → "Message to ares-pipeline" with Undo.
}
```

- [ ] **Step 2: Run** `swift test --package-path app/AgentInboxCore --filter SendAgainContractTests`. Expected: the accepted-path test FAILS only if the model or the fake does not follow C3.4; otherwise PASS at once (the button and `resend` exist since slice 1). Either way, keep the tests.

- [ ] **Step 3: Fix** what fails; edit `resend`'s doc comment to C3.4's accepted path.

- [ ] **Step 4: Run** `SendAgainContractTests`, `ChatModelContractTests`, then `DialogUITests/testSendAgainUnderTheRestartedDivider` on the iPhone 17. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInboxCore/Sources/AgentInboxCore/Chat/ChatModel.swift \
  app/AgentInboxCore/Tests/AgentInboxCoreTests/SendAgainContractTests.swift app/AgentInboxUITests/DialogUITests.swift
git commit -S -m "app: Send again goes as a held write under a new id"
```

---

### Task 12: A chat begun with any session

The contracts serve no list of sessions until the dashboard (CC-22), so the entry point is the item screen's ⋯ menu, and the conductors screen keeps its list through the same opener. The item header's session name is left for the dashboard's session detail (B9).

**Files:**
- Create: `app/AgentInboxCore/Sources/AgentInboxCore/Side/SessionChat.swift`
- Modify: `Side/ConductorsModel.swift:43-58` (`openChat` through `SessionChat`), `app/AgentInbox/Views/ItemPagerView.swift:271-305` (`menu(_:)`)
- Test: `Tests/AgentInboxCoreTests/SessionChatContractTests.swift` (new); `DialogUITests.swift`

**Interfaces:**
- Consumes: Task 3's `POST /v1/chats`; `Lines.chatWithSession` (Task 4).
- Produces:
  - `public enum SessionChat { @MainActor public static func open(session: String, client: GatewayClient, offlineLine: @MainActor () -> String) async -> (chatId: String?, line: String?) }`: hera's `chat_id`, or `nil` with hera's `error.reason` as it stands, or the offline line when no answer could be read.
  - `ConductorsModel.openChat(_:)`: unchanged behaviour, through `SessionChat.open`.
  - The ⋯ menu's `Chat with the session` (`Lines.chatWithSession`), shown when `item.asker.sessionId != nil` and `item.kind != .chat`; it pushes `.chat(chatId)`, or shows the line for 2 s as Chat does.

- [ ] **Step 1: Write the failing tests**

```swift
@MainActor @Suite struct SessionChatContractTests {
    @Test func anyListedSessionOpensItsChat() async throws {
        // FakeGateway(dialog-basic), offlineLine { "Offline · last synced 14:20" }:
        // SessionChat.open(session: "7e8f9a0b-1794020000", …) == ("chat:7e8f9a0b-1794020000", nil);
        // "ffffffff-1790000000" → (nil, "Chat with this session in the pane for now.");
        // the fake failing .lan and .wg with .lost → (nil, "Offline · last synced 14:20").
    }
    @Test func theConductorsOpenTheirsTheSameWay() async throws {
        // ConductorsModel.openChat(director) == "chat:0d1e2c3f-1793990000"; one POST /v1/chats.
    }
}
```

```swift
// DialogUITests
func testChatWithTheSessionFromTheItemMenu() {
    // row qna:4a5b6c7d8e9f → item-menu → "Chat with the session" → the composer; navigation title "ingest-worker-5";
    // "Next" and no "done-for-now" (an empty chat out of the stream).
}
```

- [ ] **Step 2: Run** `swift test --package-path app/AgentInboxCore --filter SessionChatContractTests`. Expected: FAIL, `cannot find 'SessionChat'`.

- [ ] **Step 3: Implement**; `ConductorsModel`'s existing tests (`SideModelsContractTests` :660-715) stay green unchanged.

- [ ] **Step 4: Run** `SessionChatContractTests`, `SideModelsContractTests`, then `DialogUITests/testChatWithTheSessionFromTheItemMenu` on the iPhone 17 and the iPad Pro 13-inch (M5). Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/AgentInboxCore/Sources/AgentInboxCore/Side/SessionChat.swift app/AgentInboxCore/Sources/AgentInboxCore/Side/ConductorsModel.swift \
  app/AgentInbox/Views/ItemPagerView.swift app/AgentInboxCore/Tests/AgentInboxCoreTests/SessionChatContractTests.swift \
  app/AgentInboxUITests/DialogUITests.swift app/AgentInbox.xcodeproj
git commit -S -m "app: open a chat with any session from its item"
```

---

### Task 13: Every dialog path against the development gateway

Runs once the gateway's phase 2A plan has landed (its dialog, its development fleet that talks back, its `capabilities`) and, for the R6 and R8 rows, once a director commit whose `discord_qna.APP_OPS` holds `text`, `chat` and `no-then-chat` is approved into the development gateway by its id. Without that commit the R6 and R8 rows expect `Needs the pane for now` and are recorded so.

**Files:**
- Modify: `app/README.md` (a new section `### Phase 2A's dialog run` under `## Runbook`, a table with the columns of Task 40's table)

**Interfaces:**
- Consumes: everything above; the gateway's `gateway/bin/agent-inbox --env dev …` commands (its README's "The development gateway", as the gateway plan's Task 13 rewrites it), the fixture fleet's sessions `dev-menu`, `dev-steward`, `dev-permission` and `dev-prose`, `dev-fleet run` (the loop that runs `dev-scan` every 60 s and `dev-tick` every 5 s), `dev-fleet menu <title>` (re-arms a menu or a dialog) and `dev-fleet reset`, as `docs/superpowers/plans/2026-11-12-gateway-dialog.md` names them.
- Produces: the run table, each row's result and date.

- [ ] **Step 1: Check the full suites first.** `swift test --package-path app/AgentInboxCore` and `cd app && xcodebuild test -scheme AgentInbox -destination 'platform=iOS Simulator,name=iPhone 17,OS=26.4.1'`, then the iPad Pro 13-inch (M5) destination. Expected: every test passes.

- [ ] **Step 2: Bring up the development gateway.** `work/app-2` carries slice 1's `gateway/` (no dialog routes, no `dev-fleet run`, no `dev-fleet menu`) and takes no merge or rebase for this run: the gateway commands run from the gateway worktree `/Users/johnw/Products/agent-inbox-gateway` (branch `work/gateway-2`, at its reviewed head), and the app is built and run from `/Users/johnw/Products/agent-inbox-app` as in Step 1. As the gateway's README says: `cd /Users/johnw/Products/agent-inbox-gateway && gateway/bin/agent-inbox --env dev approve-router <the R6/R8 commit, by its full id>`, then `gateway/bin/agent-inbox --env dev dev-fleet up`, `gateway/bin/agent-inbox --env dev dev-fleet run` in a terminal of its own, then `gateway/bin/agent-inbox --env dev serve` in another, each from that worktree. When no director commit with R6 and R8 exists yet, approve `38a1822` (R1 and R2, the director's branch base) by its full id: row 1 then reads `R1 R2`, and rows 2 to 6 expect `Needs the pane for now`, recorded so. Nothing under `~/.local/share/agent-inbox`, no live tmux server, no `launchctl`. Between rows, `dev-fleet menu dev-menu` and `dev-fleet menu dev-permission` re-arm the menu and the dialog.

- [ ] **Step 3: Pair the iPhone 17 (26.4.1) Simulator** with `gateway/bin/agent-inbox --env dev pair --name Simulator` (from the gateway worktree) and `xcrun simctl openurl booted '<link>'`; the Simulator's `Open in "Agent Inbox"?` alert then needs a tap on Open, as it did in slice 1's Task 40 run (app/README.md, the runbook's row 1); John answers `y` at hera's terminal. Expected: `Confirm on hera: NNN NNN`, then the fleet's stream.

- [ ] **Step 4: Run each row and record what shows.**

| # | Path | Expected |
|---|---|---|
| 1 | Health | `Capabilities` reads `R1 R2 R6 R8` (or what the approved copy carries) |
| 2 | Reply on `dev-menu`'s card | `Replied · dev-menu` with Undo, then `✓ Recorded`; the text in the pane's field; the item in the history as `Answered (text)` |
| 3 | Reply, Undo inside the hold | back on the item; Reply reopens with the text; nothing reaches the pane |
| 4 | Chat about this on a re-armed `dev-menu` card | `Chat · dev-menu` with Undo; the chat opens; after the hold the menu closes, the chat shows the question, then the session's next turn |
| 5 | `dev-permission`: Y then Return | `Answered 1 · dev-permission`, then `✓ Recorded`; the dialog's row 2 never chosen |
| 6 | `dev-permission`: No, then chat with `Run only the fast tests.` | `No, then chat · dev-permission` with Undo; the chat shows the question and the command, John's text, then the reply; `Answered 3, then chat` in the history |
| 7 | `dev-prose`'s question | a chat whose last agent message is the question in bold; a message sent shows `Sent; no reply matched yet`, then the reply joins |
| 8 | A message to a Claude session at work, where the fleet's stand-in can make one work (else recorded as not run, with why) | `Queued; the session is working`, then the reply |
| 9 | Chat with the session on `dev-menu` while its menu is open, then a message | `Not sent: a menu or a draft is open in the session`, with Send again |
| 10 | Answer that menu, then Send again on row 9's message | `Message to dev-menu` with Undo; after the hold `Sent; no reply matched yet`, then the reply; the old message no longer offers Send again |
| 11 | Chat with the session from an item's ⋯ menu | an empty chat with Next; back sends nothing (the gateway's log shows no `done`) |
| 12 | The same paths with the Simulator's network off | `Not sent · Send` in the sheet, the text kept; nothing in the outbox (`Not sent (n) · Review` never shows for them) |
| 13 | Repeat rows 2, 5 and 6 on the iPad Pro 13-inch (M5) Simulator with the hardware keyboard (R, C, Y, Return, ⌘Return, Esc) | as on the iPhone |

- [ ] **Step 5: Tear down** with Ctrl-C on `serve` and on `dev-fleet run`, then `gateway/bin/agent-inbox --env dev dev-fleet down` from the gateway worktree.

- [ ] **Step 6: Commit**

```bash
git add app/README.md
git commit -S -m "app: record phase 2A's dialog run against the development gateway"
```

---

## Appendix A: the lines this plan adds

These extend the slice-1 plan's appendix A, which stays as it is. Each member is in `Lines.swift`'s `// MARK: Phase 2A: dialog`.

| Line | Where | Source |
|---|---|---|
| `Replied · {title} · Undo`, `Replied · Undo` with no title shown (`Lines.replied(_:)`) | the strip at a Reply's tap, until the 202's receipt text | C11.2 `held`/`reply`, C11.0 |
| `Chat · {title} · Undo`, `Chat · Undo` (`Lines.chatHeld(_:)`) | the strip at Chat about this | C11.2 `held`/`chat`, C11.0 |
| `No, then chat · {title} · Undo`, `No, then chat · Undo` (`Lines.noThenChatHeld(_:)`) | the strip at a No, then chat | C11.2 `held`/`no_then_chat`, C11.0 |
| `One line only: no line break or tab.` (`Lines.oneLine`) | C11.1's `one_line` line, which the device shows itself in the Reply and No, then chat sheet | C11.1, CC-50 |
| `Too long: at most 2000 characters.` (`Lines.replyTooLong`) | C11.1's `text_too_long` with `{n}` 2000, shown by the device in the sheet | C11.1, C11.0 |
| `What should the agent do instead?` (`Lines.noThenChatPrompt`) | the No, then chat sheet's field | C11.7 |
| `One line, at most 2,000 characters` (`Lines.oneLineHint`) | under the field of both sheets | C11.7 |
| `Capabilities` (`Lines.capabilities`), its value the names of those true, `R1 R2 R6 R8`, or `—` when none (`Lines.capabilityNames(_:)`) | the health view's router copy | C11.7, C10.1 |
| `R8 (answers only)` (`Lines.r8AnswersOnly`), R8's name in `Lines.capabilityNames(_:)` when the copy carries `r8` without `no_then_chat` | the health view's router copy | C10.1, C11.7 (the ruling on S7) |
| `Chat with the session` (`Lines.chatWithSession`) | the item screen's ⋯ menu | §7.8 (this plan's entry point until the dashboard) |

Lines this plan shows that already exist: `Sending` (`Lines.sending(key: nil)`, C11.0), `Not sent · Send` (`Lines.notSentSend`), `Nothing to send.`, `Needs the pane for now`, `Reply`, `Chat (No, then chat)`, `Send as a command?`, `Send again`, `Session restarted {time}: new conversation`. Every other new text on screen is the gateway's, shown as it stands.

## Order with the other plans

- **The contracts** at 4c88eb8 come first; they are in place.
- **Tasks 1 to 12 depend on no other plan.** They run against `FakeGateway`, which this plan brings to the amended contracts.
- **The gateway's phase 2A plan** (`docs/superpowers/plans/2026-11-12-gateway-dialog.md`, `work/gateway-2`) must have landed before Task 13: the reply and held Chat calls, `POST /v1/chats` for any session, Send again by the direct route, `router_copy.capabilities` in health, and the development fleet that talks back (`dev-menu` with "Type something." and "Chat about this", `dev-permission`, `dev-prose`, `dev-steward`, `dev-fleet run`, `dev-fleet menu`). The two branches merge to main together, the gateway first, as that plan asks: a production app build of this branch against a slice-1 gateway shows every new escape disabled, which is safe; a slice-1 app against the new gateway also shows them disabled (its bar carries none of the new vias).
- **The director's R6 and R8 plan** (`work/agent-inbox-r5-r8`) must offer a commit with `APP_OPS` holding `text`, `chat` and `no-then-chat` for Task 13's rows 2 to 6; without it those rows expect `Needs the pane for now`, which proves the fail-closed path.
- **The Mac plan** (`work/mac`) has no interface dependency on this one. Both edit `Lines.swift`, `InboxApp.swift`, `HealthView.swift`, `RootView.swift`, `ItemPagerView.swift` and `ChatView.swift`; this plan adds its members in a section of their own and new suites in new files, so a merge is textual. In `InboxApp.swift` this plan changes `refresh`'s `marked` and `forgetPositronText()`; the Mac plan adds the desktop's Positron purges (screen lock and the 10-minute idle). Every Positron purge, the Mac's idle and lock ones included, goes through `forgetPositronText()`, which calls `flow.forgetPositronDrafts()`; a purge path of the Mac's that bypassed it would keep Positron sheet drafts, and whoever merges second checks it. Merging `work/app-2` first lets the Mac build carry the dialog's views, which use SwiftUI only.
