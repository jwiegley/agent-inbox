# Agent Inbox App, Phase 2E (the handover of what the chat showed) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every message and every Send again that the app sends from a chat names the newest agent message that the chat listed at the tap (`shown_message_id`), kept by the outbox from the time of the tap, so that hera types John's reply only under the message he had read.

**Architecture:** One nullable field on the two bodies, computed in Core by `ChatModel` from the entries it lists, at the tap that sends, and carried unchanged by every later send of the same tap: the confirmation's second tap, the outbox's flush up to 600 s later, and a flush after the app was restarted. The outbox keeps it in the entry's own JSON, so the store's schema does not change and a row written by the build before reads as naming none. `FakeGateway` takes the field as hera does, captures the director's name for the message at acceptance, and, on a manifest whose copy carries the marker `handover`, has the director take or hold the turn at the engine's next tick; a new manifest `handover-basic` holds a discussion chat with a later message, a message shown after a hold and a held turn. No view changes: a later or shown message is an ordinary agent message, which `ChatMessageView` draws as it stands.

**Tech Stack:** Swift 6.4.2 (language mode 6), SwiftUI, Observation, Swift Testing, XCTest UI tests, GRDB 7.11.1, XcodeGen 2.46.0 (pinned in `app/Tools`), Xcode 27.2 on hera; the iPhone 17 Simulator, iOS 26.4.1; Mac Catalyst for the compile checks.

**Spec:** `/Users/johnw/Products/agent-inbox-2e/docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` ("the contracts", `Cn`, on `work/phase-2e`, read at 5272e99: C3.4's two bodies above all, with C2.2, C8.3's "Later messages and messages shown after a hold", C8.4's handover and binding, C8.9, C10.1, C11.4's `held_unsent` row, C11.7's Capabilities bullet, CC-20 and CC-74) and `/Users/johnw/Products/agent-inbox-2e/docs/superpowers/specs/2026-11-07-agent-inbox-design.md` ("the design", `§n`: §7.4 steps 1 to 3, §7.5, §7.7). The coordinator's rulings bind both: `/Users/johnw/Products/agent-inbox-design/notes/scope-2/rulings-2e.md` (2, 4, 5, 15, 16 and 17 for the app; ruling 17's test of two orders is not this plan's, as "Order with the other plans" says), with John's decisions J1 and J2 at the end of `rulings-2d.md` beside it. This plan is the unit A-1 of `/Users/johnw/Products/agent-inbox-design/notes/scope-2/phase-2e.md`, with the app's share of G-1 (the health label). It relies on the gateway and the director through the contracts alone.

## Global Constraints

- **Where.** All work is in the worktree `/Users/johnw/Products/agent-inbox-2e`, branch `work/phase-2e`. Every command starts with `cd /Users/johnw/Products/agent-inbox-2e`. Every path in a Files block is relative to that worktree's `app/`; a commit block names its paths from the worktree's root, so with `app/` before them. If the coordinator names another path, that path stands for this one throughout.
- **Nothing touches hera's live state.** No `launchctl`; nothing under `~/.local/share/agent-inbox` or `~/.local/state/agent-inbox`; no write to the live conductor (`~/.local/share/agent-deck/conductor`); no tmux server but a test's own or the fixture fleet's, with `TMUX` emptied; no real agent-deck session sent to; no real agent-mail; no device and no keychain. John's Discord and its settings file `~/.config/agent-deck/config.toml` are never read by anything this phase runs. This plan needs less than that allows: it starts no gateway, no fleet and no tmux server at all. Tasks 1 to 3 run Core tests only; Task 4 runs the iPhone 17 Simulator in fixture mode.
- **The Mac.** hera is John's working Mac. The Mac's checks are the Catalyst `build`, unsigned (`CODE_SIGNING_ALLOWED=NO`), and `build-for-testing`, signed locally (ad hoc, `CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM=`: no keychain is touched). No task runs a test on a Mac destination, and no task launches the Mac app.
- **Commits** are signed and name their paths, from the worktree's root: `git add <paths> && git commit -S -m "<subject>" -m "$TRAILERS" -- <paths>`, with `TRAILERS` the two lines `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc`, so that every message ends with them. Each commit block is run whole, as one command; its last line counts the two trailer lines of the commit just made and prints `2`; if it stops before that line or the count is not 2, stop and report. No push, rebase, reset, stash or amend.
- **Nothing is pushed, landed or activated:** that is John's word.
- **Models and reports.** Every agent that builds or reviews this plan runs on the model the coordinator names. Implementers write no report file: their structured result is the report.
- **TDD.** Each of Tasks 1 to 3 writes the failing test first, runs it, implements, runs it again. Task 4's UI test is written first and is expected to pass when first run, since Core decides everything it shows; a failure names a gap, fixed in a file the task lists with the test unchanged.
- **No wall-clock bound a loaded hera can break.** A Core test moves time by `TestClock` and `FakeGateway.advance(to:)` and never sleeps for an effect. A UI test's positive wait is 60 s, or 120 s where the fake's engine must tick first, and it asserts nothing by a short wait.
- **No invisible characters** in any file this plan writes: no U+200B to U+200F, U+2028, U+2029, U+FEFF, NBSP or Tags.
- **Every line John reads is a vocabulary row** (C11.0). The device composes only members of `AgentInboxCore/Sources/AgentInboxCore/Lines.swift`; this plan adds one, `handover`, the name `Handover` in the health view's Capabilities (C11.7), and no other. `Held: nothing sent`, `Saved` and `Sent {time_s}` are a message's `delivery.line` as hera composed it (C11.4) and pass through no member. Views call `Lines` members only, with `Text(verbatim:)`.
- **Platforms.** iOS and iPadOS 26.0; the package `.iOS(.v26), .macOS(.v26)`; Swift 6 strict concurrency. This plan adds no view file and changes none.
- **Public API.** Every type and member a task's Produces block lists is `public`; contract suites import `AgentInboxCore` without `@testable`.
- **The field** (C3.4, CC-74). `shown_message_id` on the body of `POST /v1/chats/{chat_id}/messages` and of `POST /v1/chats/{chat_id}/messages/{message_id}/resend`: the `message_id` of the newest agent message that the chat listed at the tap, by the order in which a chat lists its messages (`at`, then `seq`), a divider and a line of other input being no agent's message; `null` when it listed none. This build always sends the key, as `null` and never left out. Its form is `^m-[1-9][0-9]{0,18}$` or `null`; anything else is 400 `malformed`. It is no part of a message's or a resend's binding tuple: a replay is answered as its first acceptance was.
- **Which tap** (ruling 16; C3.4). The tap that sends: Send, or a chip, whose tap is Send's. A confirmation's second tap (after 422 `confirm_command` or `confirm_control`) is the same send and keeps the first tap's value. A text that came back to the composer and is sent from it again is a new tap and carries what the chat lists then, under a new id or, after a send that may have reached hera, under the id it kept.
- **The outbox** (C3.4; ruling 2). An entry keeps the value from the time of the tap, and every send of the entry carries it, however long after the tap (up to 600 s) and whatever the chat has taken since, an app restart included. An entry kept by a build that named no message holds no value and is sent with `null`.
- **Send again** (ruling 5; C3.4, CC-20). Its body is `{"resend_id", "hold_ms", "shown_message_id"}`, the value what the chat lists at the tap of Send again, never what the original was written under. Nothing of Send again waits in the outbox.
- **What hera does with it** (C3.4, C8.4), which `FakeGateway` follows. On the route `discussion` hera captures at acceptance, and never later, the director's name for the message named: `opening:<discussion>`, `answer:<event>`, `later:<discussion>:<digest>`, `shown:<discussion>:<digest>`, else `other` (a `null`, an id that names no agent message of the chat, a message that came any other way). A body without the key falls back to hera's own newest agent message of the chat. On the direct route nothing is captured; the key's form is checked all the same. While the approved copy carries `handover`, the director binds the turn only where the message named is the surface's newest question, and else holds it: `held_unsent`, `Held: nothing sent`, with Send again. The app shows that line and no reason, sends nothing by itself, and offers no other route (rulings 4 and 15).
- **A later message and a message shown after a hold** (C8.3) reach the app as any agent message: `from` `agent`, `via` `null`, `format` `markdown`, an `ask`, `at` the row's time, `binding` its discussion, and `message_id` `m-` and a seq. The app tells them from no other agent message.
- **Capabilities** (C8.9, C10.1, C11.7). `router_copy.capabilities` has six keys, `r1`, `r2`, `r6`, `r8`, `no_then_chat`, `handover`; a snapshot without `handover` reads it as `false`; the label reads `R1 R2 R6 R8 Handover` while it is true.
- **Positron** (C1.6). The value is an id and no text. The outbox still takes no message of a Positron chat, and this plan stores and logs nothing else that is new.
- **Not built** (the scope's last section): no reason of a hold shown in the app, no reason code on a message, no retry of the app's own, no change of route.
- **Simulator destination.** `platform=iOS Simulator,name=iPhone 17,OS=26.4.1`. UI tests run only in the Simulator.

## Review Focus

1. **A message that leaves the outbox minutes after its tap, when the session has said more since** (John answers in a tunnel, or the app was closed and opened again): it goes with the message named at the tap, hera holds it as written under a message the session has moved past, and it reads `Held: nothing sent` with Send again; it is never typed under the later message, which he had not read. Test `aMessageSentLateFromTheOutboxIsNotPutToAMessageThatCameAfterItsTap` in Task 3. The same holds for a send that is lost on its way and kept by the outbox only once both listeners have failed, which can be many seconds after the tap: the entry holds the tap's value, whatever joined the chat while the POST was out. Test `aSendLostOnItsWayLeavesTheTapsValueInTheOutbox` in Task 3.
2. **A reply in a bound chat whose newest message the director does not hold** (a prose page of the session outside its discussion, ruling 15's cost): it reads `Held: nothing sent` with Send again, Send again is held again while that message is the newest, and the app sends nothing by itself. Test `aReplyUnderAPageTheDirectorDoesNotHoldReadsHeldWithSendAgain` in Task 3; the fake's side is `aReplyUnderAMessageTheDirectorDoesNotHoldIsHeldAndHeldAgain` in Task 2.
3. **A `/` or `!` line confirmed after the session has said more** (the confirmation stood open while a message joined the chat): the confirmed send goes under its id with the first tap's value, so that the command is held and not typed under a message he had not read when he wrote it. Test `aConfirmationsSecondTapKeepsTheFirstTapsValue` in Task 3.
4. **The last entry of the list is not the agent's, or the newest in the log is not the newest listed** (his own message in its hold, `Session restarted 14:40: new conversation`, `You, in the pane: ...`, a message that joined the log late with an earlier time): the value is the newest agent message as the screen lists it, by `at` then `seq`, and `null` only when it lists none. Test `whatTheChatShowedIsItsNewestAgentMessageAsListed` in Task 3.
5. **The app is updated while a message waits in the outbox** (a row written by the build before): the row still reads, every other entry with it, and the message goes with `null` and is held, never dropped and never put to a message that came after its tap. Tests `anEntryKeptByABuildThatNamedNoneReadsAsNamingNone` and the edited `aDueMessageGoesUnderItsIdAndItsHoldAndItsUndoPutsItBack` (an entry that names none goes with `null`) in Task 1.

---

## Conventions

- **Core tests**: `cd /Users/johnw/Products/agent-inbox-2e && swift test --package-path app/AgentInboxCore --filter <Suite>`; Swift Testing; contract suites `import AgentInboxCore` without `@testable` and `import AgentInboxFixtures`. `TestClock` (`Tests/AgentInboxCoreTests/FakeGatewayTests.swift`) starts at 2026-11-07T22:20:05Z, which is `14:20:05` in `losAngeles` (`FleetTestSupport.swift`), hera's zone, in which every time below is read.
- **The fake's seconds.** A message's hold of 3,000 ms falls due at the `advance` that reaches 3 s, and the engine's tick after it is the next `advance`: "3 s, then 1 s more" below is `advance(fake, clock, 3)` and `advance(fake, clock, 1)`.
- **UI test**: `cd /Users/johnw/Products/agent-inbox-2e/app && xcodebuild test -scheme AgentInbox -destination 'platform=iOS Simulator,name=iPhone 17,OS=26.4.1' -only-testing:AgentInboxUITests/ChatUITests`.
- **Build checks**: `cd app && xcodebuild -scheme AgentInbox -destination 'platform=iOS Simulator,name=iPhone 17,OS=26.4.1' build` ends `** BUILD SUCCEEDED **`. The Catalyst pair, from the worktree's root, as `app/README.md` (`## Destinations`) gives it, ends `** BUILD SUCCEEDED **` and `** TEST BUILD SUCCEEDED **`. `app/scripts/check-copy.sh` prints `copy ok`.
- **No project regeneration.** Every new file is in the Swift package (`Sources/AgentInboxFixtures/Resources`, `Tests/AgentInboxCoreTests`), which Xcode reads from `Package.swift`; `AgentInbox.xcodeproj` does not change.
- **Test bodies.** A test whose body is a comment is written from that comment, with the exact values shown; a line of Swift given is used as given.
- **Existing assertions.** Six existing tests pin the two bodies' keys; their assertions are edited in Task 1, each named there. An assertion elsewhere that fails for the added key alone is edited the same way and named in the task's result; no other existing assertion changes. Code is cited by function and file, not by line.
- **The commit block**, every task's last step, with its own subject and paths in place of `<subject>` and `<paths>` (the paths twice):

```bash
cd /Users/johnw/Products/agent-inbox-2e &&
TRAILERS='Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc' &&
git add <paths> &&
git commit -S -m "<subject>" -m "$TRAILERS" -- <paths> &&
git log -1 --format=%B | grep -c -e '^Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>$' -e '^Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc$'
```

## File structure

```
AgentInboxCore/Sources/AgentInboxCore/
  Wire/Bodies.swift                       + shownMessageId on MessageBody and ResendBody
  Wire/Ids.swift                          + isAgentMessageId
  Wire/Health.swift                       + RouterCapabilities.handover
  Lines.swift                             + handover; capabilityNames names it last
  Item/Outbox.swift                       + OutboxEntry.shownMessageId; enqueueMessage takes it
  Item/AnswerFlow.swift                   the outbox's message goes with its entry's value (sendMessage)
  Chat/ChatModel.swift                    + shownMessageId(in:); taken at the tap of Send, a chip and Send again
AgentInboxCore/Sources/AgentInboxFixtures/
  Resources/handover-basic.json           new: the manifest
  Resources/chat-handover.json            new: a discussion chat whose newest message was shown after a hold
  Resources/chat-messages.json            + that chat's four messages
  FakeGateway.swift                       + the field's check, the capture, the director's tick, captured(_:), discussionSays
AgentInboxCore/Tests/AgentInboxCoreTests/
  HandoverWireContractTests.swift         new (Task 1)
  HandoverTestSupport.swift               new (Task 2): ids
  HandoverFakeGatewayTests.swift          new (Task 2)
  HandoverChatContractTests.swift         new (Task 3)
  ChatModelContractTests.swift            two key sets (Task 1); seven tests (Task 3)
  AnswerFlowContractTests.swift           one literal, one test (Task 1)
  WireModelsContractTests.swift, WireModelsTests.swift, SendAgainContractTests.swift   literals and a key set (Task 1)
AgentInboxUITests/ChatUITests.swift       + one test (Task 4)
README.md                                 + a section on the fixture (Task 4)
```

Not changed, and why: `Store/Schema.swift` (the outbox keeps each entry whole as JSON in its `json` column, so the value needs no column and no migration, and `v1` stays the only one); every file under `AgentInbox/Views` (see Task 4's first paragraph).

---

### Task 1: The two bodies, the outbox's entry and the health label

**Files:**
- Modify: `AgentInboxCore/Sources/AgentInboxCore/Wire/Bodies.swift` (`MessageBody`, `ResendBody`)
- Modify: `AgentInboxCore/Sources/AgentInboxCore/Wire/Ids.swift` (`Ids`, `IdPattern`)
- Modify: `AgentInboxCore/Sources/AgentInboxCore/Item/Outbox.swift` (`OutboxEntry`, `Outbox.enqueueMessage`, the type's doc comment)
- Modify: `AgentInboxCore/Sources/AgentInboxCore/Item/AnswerFlow.swift` (`sendMessage(_:)`)
- Modify: `AgentInboxCore/Sources/AgentInboxCore/Wire/Health.swift` (`RouterCapabilities`)
- Modify: `AgentInboxCore/Sources/AgentInboxCore/Lines.swift` (`capabilityNames(_:)`, the new `handover`)
- Modify (the assertions named in Step 1's table, and no other): `AgentInboxCore/Tests/AgentInboxCoreTests/WireModelsTests.swift`, `WireModelsContractTests.swift`, `AnswerFlowContractTests.swift`, `ChatModelContractTests.swift`, `SendAgainContractTests.swift`
- Test: `AgentInboxCore/Tests/AgentInboxCoreTests/HandoverWireContractTests.swift` (new); one new test in `AnswerFlowContractTests.swift`

**Interfaces:**
- Consumes: `JSONBody`, `CanonicalJSON.encode`, `WireCoding`, `InboxStore.open(at:protector:)`, `NoProtection` (`OutboxTests.swift`), `InboxStoreContractTests.sql(_:_:)`, `AnswerFlowContractTests`' `make(_:)`, `accepted(_:op:target:)`, `posts(_:)`, `item(_:)` and `chat`.
- Produces:
  - `MessageBody.shownMessageId: String?`, and `public init(messageId: String, text: String, asCommand: Bool, confirm: String?, holdMs: Int, shownMessageId: String? = nil)`; its `json` always carries `"shown_message_id"`, `null` for `nil`.
  - `ResendBody.shownMessageId: String?`, and `public init(resendId: String, holdMs: Int, shownMessageId: String? = nil)`; its `json` the same.
  - `public static func isAgentMessageId(_ string: String) -> Bool` on `Ids`: `m-[1-9][0-9]{0,18}`, matched whole.
  - `OutboxEntry.shownMessageId: String?` (`public let`), the last parameter of its `init`, `= nil`.
  - `public func enqueueMessage(chat: Item, messageId: String, text: String, givenAt: WireTime, holdMs: Int, shownMessageId: String? = nil) throws` on `Outbox`.
  - `AnswerFlow`'s send of an outbox message builds its `MessageBody` with `entry.shownMessageId`.
  - `RouterCapabilities.handover: Bool`, and `public init(r1: Bool, r2: Bool, r6: Bool, r8: Bool, noThenChat: Bool = false, handover: Bool = false)`; decoded `false` where the key is missing.
  - `public static let handover = "Handover"` on `Lines`; `Lines.capabilityNames(_:)` names it after the R names while it is true.

The defaults are `nil` and `false` so that the existing callers, several dozen in the tests, compile unchanged; `nil` is the side that holds. The three callers in the sources each pass the value (this task's `sendMessage`, Task 3's two).

- [ ] **Step 1: Write the failing tests.** `HandoverWireContractTests.swift` (`@Suite struct HandoverWireContractTests`, with `let uuid = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"`, `let now = WireTime(string: "2026-11-07T22:20:05.000Z")!`, `var chat: Item` the item `chat:48d63b54-1793914207` of `Fixtures.streamBasicItems()`, and `func canonical(_ body: some JSONBody) -> String`, the body's `json` through `CanonicalJSON.encode`):

```swift
@Test func bothBodiesNameTheMessageShownOrNull() {
    // C3.4's example, in canonical form.
    #expect(canonical(MessageBody(messageId: uuid, text: "Append speed most, size least. Keep it greppable.", asCommand: false,
                                  confirm: nil, holdMs: 3000, shownMessageId: "m-48213"))
        == #"{"as_command":false,"confirm":null,"hold_ms":3000,"message_id":"\#(uuid)","shown_message_id":"m-48213","text":"Append speed most, size least. Keep it greppable."}"#)
    #expect(canonical(MessageBody(messageId: uuid, text: "Yes", asCommand: false, confirm: nil, holdMs: 3000))
        == #"{"as_command":false,"confirm":null,"hold_ms":3000,"message_id":"\#(uuid)","shown_message_id":null,"text":"Yes"}"#)
    #expect(canonical(ResendBody(resendId: uuid, holdMs: 3000, shownMessageId: "m-48213"))
        == #"{"hold_ms":3000,"resend_id":"\#(uuid)","shown_message_id":"m-48213"}"#)
    #expect(canonical(ResendBody(resendId: uuid, holdMs: 3000)) == #"{"hold_ms":3000,"resend_id":"\#(uuid)","shown_message_id":null}"#)
}

@Test func anAgentMessagesIdIsMAndASeq() {
    for id in ["m-1", "m-48213", "m-9223372036854775807"] { #expect(Ids.isAgentMessageId(id), "\(id)") }
    for id in ["m-0", "m-01", "m-", "m-12345678901234567890", "M-1", "m-1\n", " m-1", "m-1 ", uuid, ""] {
        #expect(!Ids.isAgentMessageId(id), "\(id)")
    }
}

@Test func theOutboxKeepsTheMessageNamedAcrossAReopening() throws {
    // directory: a fresh one under FileManager.default.temporaryDirectory, removed at the end.
    // In a scope of its own: o = Outbox(store: .open(at: directory, protector: NoProtection()));
    //   o.enqueueMessage(chat: chat, messageId: uuid, text: "Keep it greppable.", givenAt: now, holdMs: 3000, shownMessageId: "m-999")
    //   o.enqueueMessage(chat: chat, messageId: "7d3e9c1a-5b2f-4e8d-9a6c-1f2e3d4c5b6a", text: "And small.",
    //                    givenAt: WireTime(millis: now.millis + 1), holdMs: 3000)            // names none
    // reopened = Outbox(store: .open(at: directory, protector: NoProtection())):
    //   reopened.all().map(\.shownMessageId) == ["m-999", nil]; reopened.due(now: now).count == 2.
    // The rows, by InboxStoreContractTests.sql(<directory>/inbox.sqlite, "SELECT json FROM outbox ORDER BY givenAt"):
    //   the first holds the text "shown_message_id":"m-999"; the second holds no "shown_message_id" at all,
    //   so a row that names none is the row the build before wrote.
}

/// Review Focus 5.
@Test func anEntryKeptByABuildThatNamedNoneReadsAsNamingNone() throws {
    let id = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
    let row = #"{"id":"\#(id)","kind":"message","target":"chat:48d63b54-1793914207","text":"Keep it greppable.","title":"ingest-worker-3","run":"rest","given_at":"2026-11-07T22:20:05.000Z","hold_ms":3000}"#
    // A fresh directory; a store opened on it and let go, so that the schema stands; then, through SQLite alone
    //   (path is <directory>/inbox.sqlite):
    //   InboxStoreContractTests.sql(path, "INSERT INTO outbox (id, kind, givenAt, state, json) VALUES ('\(id)', 'message', \(now.millis), 'queued', '\(row)')")
    // outbox = Outbox(store: .open(at: directory, protector: NoProtection())); then a second message enqueued by this
    //   build under `uuid`, givenAt a millisecond later, shownMessageId "m-999":
    //   outbox.all().map(\.id) == [id, uuid]                       (one old row breaks no read)
    //   the first: shownMessageId == nil, text "Keep it greppable.", holdMs 3000, givenAt == now, title "ingest-worker-3", run == .rest
    //   outbox.due(now: now).map(\.id) == [id, uuid]
}

@Test func theCopysSixthMarkerReadsFalseWhenAbsentAndIsNamedLast() throws {
    func copy(_ capabilities: String) throws -> RouterCopy {
        try WireCoding.decoder.decode(RouterCopy.self, from: Data(
            #"{"commit":null,"approved_at":null,"commits_since":0,"files_changed":0,"drift":false,"capabilities":\#(capabilities)}"#.utf8))
    }
    let six = try copy(#"{"r1":true,"r2":true,"r6":true,"r8":true,"no_then_chat":true,"handover":true}"#)   // C10.1's example
    #expect(six.capabilities == RouterCapabilities(r1: true, r2: true, r6: true, r8: true, noThenChat: true, handover: true))
    #expect(Lines.capabilityNames(six.capabilities) == "R1 R2 R6 R8 Handover" && Lines.handover == "Handover")
    let five = try copy(#"{"r1":true,"r2":true,"r6":true,"r8":true,"no_then_chat":true}"#)
    #expect(five.capabilities?.handover == false && Lines.capabilityNames(five.capabilities) == "R1 R2 R6 R8")
    let seven = try copy(#"{"r1":true,"r2":true,"r6":true,"r8":true,"no_then_chat":true,"handover":true,"r9":true}"#)
    #expect(seven.capabilities == six.capabilities)                                    // a key this build does not know is read past
    #expect(Lines.capabilityNames(RouterCapabilities(r1: true, r2: true, r6: true, r8: true, handover: true))
        == "R1 R2 R6 R8 (answers only) Handover")
    #expect(Lines.capabilityNames(RouterCapabilities(r1: false, r2: false, r6: false, r8: false, handover: true)) == "Handover")
    #expect(Lines.capabilityNames(RouterCapabilities(r1: false, r2: false, r6: false, r8: false)) == Lines.noValue)
}
```

In `AnswerFlowContractTests.swift`, after `aDueMessageGoesUnderItsIdAndItsHoldAndItsUndoPutsItBack`:

```swift
@Test func aDueMessageCarriesTheMessageNamedAtItsTap() async throws {
    let hold = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", id = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
    let t = ScriptedTransport()
    t.on("POST", "/v1/chats/\(chat)/messages", status: 202, json: accepted(hold, op: "message", target: chat))
    let (f, outbox, _) = try make(t)
    try outbox.enqueueMessage(chat: item(chat), messageId: id, text: "Keep it greppable.", givenAt: WireTime(date: clock.now),
                              holdMs: 6000, shownMessageId: "m-999")
    await f.flush()
    #expect(String(decoding: try #require(posts(t).first).body, as: UTF8.self)
        == #"{"as_command":false,"confirm":null,"hold_ms":6000,"message_id":"\#(id)","shown_message_id":"m-999","text":"Keep it greppable."}"#)
}
```

The assertions of six existing tests, each gaining the key and nothing else:

| Suite and test | Change |
|---|---|
| `WireModelsTests.messageBodyEmitsNulls` | the literal gains `"shown_message_id":null,` before `"text"` |
| `WireModelsContractTests.everyBodyWritesEveryKeyItsCallNames` | its two `MessageBody` literals gain `"shown_message_id":null,` before `"text"`; its `ResendBody` literal is `{"hold_ms":3000,"resend_id":"\#(uuid)","shown_message_id":null}` |
| `AnswerFlowContractTests.aDueMessageGoesUnderItsIdAndItsHoldAndItsUndoPutsItBack` | the literal gains `"shown_message_id":null,` before `"text"`: an entry that names none goes with `null` |
| `ChatModelContractTests.aSendCarriesTheMessageBodyAndShowsItsHold` | the key set is `["message_id", "text", "as_command", "confirm", "hold_ms", "shown_message_id"]` |
| `ChatModelContractTests.sendAgainGoesWithANewResendId` | the key set is `["resend_id", "hold_ms", "shown_message_id"]` |
| `SendAgainContractTests.sendAgainIsHeldUnderANewIdAndUndoReturnsNothing` | the key set is `["resend_id", "hold_ms", "shown_message_id"]` |

- [ ] **Step 2: Run** `swift test --package-path app/AgentInboxCore --filter HandoverWireContractTests`. Expected: the build FAILS (`MessageBody`'s `init` has no `shownMessageId`).

- [ ] **Step 3: Implement** the Produces block.
  - `OutboxEntry` stays `Codable` by synthesis: `WireCoding`'s encoder leaves a `nil` out and its decoder reads a missing key as `nil`, which is what makes an older build's row read. Write no `init(from:)`, add no column and no migration; say so in `Outbox`'s doc comment, with C3.4's sentence on an entry from a build that named no message.
  - `RouterCapabilities.init(from:)` reads `handover` as it reads `noThenChat`, `decodeIfPresent` or `false`.
  - `capabilityNames(_:)` appends `handover` to the names that are true, so that a copy with no R name and `handover` reads `Handover`; hera never serves that one (C8.9: a copy carries `handover` only with `r2`).
  - The doc comments of `MessageBody` and `ResendBody` say what the value is and that the key is always sent (C3.4).

- [ ] **Step 4: Run** `HandoverWireContractTests`, then the whole Core suite, `swift test --package-path app/AgentInboxCore`. Expected: PASS; the existing assertions edited are those of the table's six rows.

- [ ] **Step 5: Commit** with the Conventions' block: subject `app: a message and a Send again carry shown_message_id, the outbox keeps it, and the health view names the handover`; paths the six source files of the Files block, `app/AgentInboxCore/Tests/AgentInboxCoreTests/HandoverWireContractTests.swift`, and the five test files edited.

---

### Task 2: FakeGateway takes the field, captures as hera does and holds a superseded turn

**Files:**
- Create: `AgentInboxCore/Sources/AgentInboxFixtures/Resources/handover-basic.json`, `chat-handover.json` (same directory)
- Modify: `AgentInboxCore/Sources/AgentInboxFixtures/Resources/chat-messages.json` (four messages appended to `messages`)
- Modify: `AgentInboxCore/Sources/AgentInboxFixtures/FakeGateway.swift` (the type's doc comment; `Gateway.init`; `postMessage`; `resend`; `apply(_:)`'s `.message` and `.resend` cases; `tick(at:)`; two public methods)
- Create: `AgentInboxCore/Tests/AgentInboxCoreTests/HandoverTestSupport.swift`
- Test: `AgentInboxCore/Tests/AgentInboxCoreTests/HandoverFakeGatewayTests.swift` (new)

**Interfaces:**
- Consumes: Task 1's `MessageBody(..., shownMessageId:)`, `ResendBody(..., shownMessageId:)`, `Ids.isAgentMessageId`, `RouterCapabilities(..., handover:)`; `FakeGateway(fixture:now:)`, `advance(to:)`, `proseQuestion(session:detail:ask:quickReplies:)`; `Fixtures.manifestItems(_:)`; `Endpoint.postMessage(chatId:body:)`, `.resend(chatId:messageId:body:)`, `.messages(chatId:)`; `ChatModel.entries(from:timeZone:)`.
- Produces:
  - the manifest `handover-basic`, its one item and its four messages, by the ids of `HandoverIDs`;
  - `public func captured(_ messageId: String) -> String?` on `FakeGateway`: what hera captured at the acceptance of John's message or Send again `messageId` (C3.4), the director's name for the message named or `other`; `nil` for a write of the direct route and for an id that no accepted write of a discussion's carries;
  - `@discardableResult public func discussionSays(_ chatId: String, source: String, text: String, ask: String? = nil, quickReplies: [String] = []) -> String` on `FakeGateway`: a row of the director's store makes a message in the discussion chat `chatId` (C8.3), and the new message's `message_id` is returned;
  - in `HandoverTestSupport.swift`: `enum HandoverIDs { static let chat = "chat:e6f7a8b9-1794060000", session = "e6f7a8b9-1794060000", discussion = "1f2e3d4c5b6a79880a1b2c3d", opening = "m-2001", later = "m-2002", heldTurn = "8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b", shown = "m-2004", openingName = "opening:1f2e3d4c5b6a79880a1b2c3d", laterName = "later:1f2e3d4c5b6a79880a1b2c3d:5e0f1a2b3c4d5e6f", shownName = "shown:1f2e3d4c5b6a79880a1b2c3d:7a8b9c0d1e2f3a4b" }`.

- [ ] **Step 1: Write the fixtures.** The chat is a session's own, not `stream-basic`'s discussion chat, whose id `chat-messages.json` already holds six messages under.

`chat-handover.json` is `chat-discussion.json` with these fields changed and every other field as that file has it: `id` `chat:e6f7a8b9-1794060000`; asker `session_id` `e6f7a8b9-1794060000`, `title` `archive-migrate`; `since` `2026-11-07T22:05:12.000Z`; `ask` `Migrate tonight without those three?`; `fingerprint` `1f2e3d4c5b6a79880a1b2c3d`; `display_digest` `0cd9cc0bf147341e167ac7ccd8fc545a59ad7ce430333324813b3396898fa19c` (C5.2's line over C5.1's document; Step 2's first test checks it); native `discussion_ids` `["1f2e3d4c5b6a79880a1b2c3d"]`, `location` `local/archive-migrate`; chat `session_id` `e6f7a8b9-1794060000`, `binding` `1f2e3d4c5b6a79880a1b2c3d`, `last_agent_at` `2026-11-07T22:05:12.000Z`; `tag` `4d1b7e0c93a5f268`.

The four messages, appended to `chat-messages.json`, each with `chat_id` `chat:e6f7a8b9-1794060000`, `rev` 1, `binding` `1f2e3d4c5b6a79880a1b2c3d`, `divider` `null`, `after_other_input` `false`, `withheld` `false`; an agent's with `from` `agent`, `via` and `device_id` `null`, `format` `markdown`, `delivery` `null`:

| `message_id`, `seq` | `at` | `text` | `ask` | Source (the manifest's) |
|---|---|---|---|---|
| `m-2001`, 2001 | `2026-11-07T21:50:00.000Z` | `The 2025 archive is 41 GB in 312 files.\n\nShall I migrate it tonight?` | `Shall I migrate it tonight?` | `disc:1f2e3d4c5b6a79880a1b2c3d` |
| `m-2002`, 2002 | `2026-11-07T22:05:00.000Z` | `Three files fail their checksum.\n\nShall I skip those three and migrate the rest?` | `Shall I skip those three and migrate the rest?` | `later:1f2e3d4c5b6a79880a1b2c3d:5e0f1a2b3c4d5e6f` |
| `8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b`, 2003 | `2026-11-07T22:05:02.000Z` | `Migrate tonight.` | `null` | none: John's |
| `m-2004`, 2004 | `2026-11-07T22:05:12.000Z` | `Still waiting: three files fail their checksum.\n\nMigrate tonight without those three?` | `Migrate tonight without those three?` | `shown:1f2e3d4c5b6a79880a1b2c3d:7a8b9c0d1e2f3a4b` |

John's is `from` `john`, `via` `app`, `device_id` `7c1e2b9a40d3`, `format` `plain`, `delivery` `{"state": "held_unsent", "wait": null, "line": "Held: nothing sent", "hold_id": null, "due_at": null, "saved_at": "2026-11-07T22:05:05.000Z", "sent_at": null, "replied_at": null, "resend": true}`: he wrote it under the opening two seconds after the later message was made, before his phone listed it, and the message shown after that hold is the chat's newest.

`handover-basic.json`: `events` `[{"seq": 2005, "item": "chat-handover"}]`; `messages` the four, `{"seq": 2001, "message": "m-2001", "source": "disc:1f2e3d4c5b6a79880a1b2c3d"}` and so on by the table, John's with no `source`; `sessions` `[{"session_id": "e6f7a8b9-1794060000", "title": "archive-migrate", "host": "hera", "tool": "claude"}]`; `counts` `{"unread": 1, "blocking": 0, "rest": 1, "badge": 0, "check": 0, "unreachable": {}}`; `health` as `declared-basic.json` has it, with `router_copy.capabilities` `{"r1": true, "r2": true, "r6": true, "r8": true, "no_then_chat": true, "handover": true}`; no `fleet` key. A message entry's `source` is new to the manifests: the fake keeps it aside by message id and serves it nowhere, the wire's message having no such field.

- [ ] **Step 2: Write the failing tests.** Write `HandoverTestSupport.swift` first. Then the suite (`@Suite struct HandoverFakeGatewayTests`, with `setup()`, `sync(_:)`, `latest(_:_:)`, `advance(_:_:_:)`, `refused(_:)`, `summary(_:)` and `messages(_:_:after:)` as `DialogFakeGatewayTests` has them, on `handover-basic`; `raw(_:_:_:_:)` and `code(_:)` as `FakeFollowsHeraTests` has them; `let chat = HandoverIDs.chat, D = HandoverIDs.discussion`; and `func body(_ text: String = "Migrate tonight.", shown: String?, id: String = Ids.newUUID()) -> MessageBody`, `asCommand` false, `confirm` nil, `holdMs` 3000):

```swift
@Test func theManifestIsADiscussionChatWithALaterAndAShownMessage() async throws {
    let item = try #require(Fixtures.manifestItems("handover-basic").first)
    #expect(Fixtures.manifestItems("handover-basic").count == 1 && DisplayDigest.compute(for: item) == item.displayDigest)
    #expect(item.id == chat && item.kind == .chat && item.source == .discussion && item.stream == .rest)
    #expect(item.chat?.route == .discussion && item.chat?.binding == D && item.chat?.quickReplies == ["Yes", "No"])
    #expect(item.ask == "Migrate tonight without those three?")
    let (_, c, _) = setup(); let page = try await sync(c)
    #expect(page.head == 2005 && page.events.count == 5)
    #expect(page.counts.unread == 1 && page.counts.blocking == 0 && page.counts.rest == 1 && page.counts.badge == 0)
    #expect(page.health?.routerCopy?.capabilities
        == RouterCapabilities(r1: true, r2: true, r6: true, r8: true, noThenChat: true, handover: true))
    let all = try await messages(c, chat)
    #expect(all.map(\.messageId) == [HandoverIDs.opening, HandoverIDs.later, HandoverIDs.heldTurn, HandoverIDs.shown])
    let rows = all.filter { $0.from == .agent }
    #expect(rows.map(\.ask) == ["Shall I migrate it tonight?", "Shall I skip those three and migrate the rest?",
                               "Migrate tonight without those three?"])
    #expect(rows.allSatisfy { $0.via == nil && $0.format == .markdown && $0.binding == D && $0.delivery == nil && !$0.withheld })
    let held = try #require(all.first { $0.messageId == HandoverIDs.heldTurn })
    #expect(held.from == .john && held.text == "Migrate tonight." && held.binding == D)
    #expect(held.delivery?.state == .heldUnsent && held.delivery?.line == "Held: nothing sent" && held.delivery?.resend == true)
    #expect(ChatModel.entries(from: all, timeZone: losAngeles).map(\.id)
        == [HandoverIDs.opening, HandoverIDs.later, HandoverIDs.heldTurn, HandoverIDs.shown])
    // No served message carries a "source": the raw GET /v1/chats/<chat>/messages body holds no such key.
}

/// C3.4 "What the gateway captures".
@Test func theCaptureIsTheDirectorsNameForTheMessageNamed() async throws {
    // A fresh fake for each row: .postMessage(chatId: chat, body: body(shown: <named>)) is 202, and fake.captured(<its id>) is:
    //   "m-2001" -> HandoverIDs.openingName        "m-2002" -> HandoverIDs.laterName        "m-2004" -> HandoverIDs.shownName
    //   nil      -> "other"                         "m-2999" -> "other"   (it names no message of this chat)
    // A reply's row: let event = "app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d";
    //   let reply = fake.discussionSays(chat, source: "reply:\(event)", text: "Migrating."); named -> "answer:\(event)".
    // A page outside the discussion: fake.proseQuestion(session: HandoverIDs.session, detail: "Which window, 22:00 or 02:00?",
    //   ask: "Which window, 22:00 or 02:00?"); the chat's newest agent message, whose binding is nil, named -> "other".
    // A body without the key, sent raw as an older build sends it ({"message_id", "text", "as_command", "confirm", "hold_ms"}):
    //   202 and HandoverIDs.shownName, hera's own newest; on a fresh fake after that proseQuestion, "other".
    // The direct route captures nothing: on FakeGateway(fixture: "dialog-basic"), a message to "chat:0a1b2c3d-1794000000"
    //   with shown "m-1007" is 202 and captured(its id) == nil. An id never accepted: captured(Ids.newUUID()) == nil.
}

@Test func aNameOutOfItsFormIsMalformedOnEitherRouteAndBindsNothing() async throws {
    // POST /v1/chats/<chat>/messages, raw, {"message_id": <new>, "text": "Yes.", "as_command": false, "confirm": null,
    //   "hold_ms": 3000, "shown_message_id": X} for X in "48213", "m-0", "m-01", "m-1 ", "M-1" (texts), 48213, true, [] and {}:
    //   code == "400 malformed" each time, and sync(c).head is 2005 after them all.
    // The same X in POST .../messages/<heldTurn>/resend with {"resend_id": <new>, "hold_ms": 3000, "shown_message_id": X}.
    // On the direct route too (dialog-basic, "chat:0a1b2c3d-1794000000"), where nothing is captured: "400 malformed".
    // X null, and the key left out: 202 for a message and for a Send again, each on a fresh fake.
}

/// C8.4 "A turn handed over with what the chat showed": bound only where the message named is the newest question.
@Test func aTurnUnderTheNewestQuestionIsTakenAndOneUnderAnyOtherIsHeld() async throws {
    // Named "m-2004". After 3 s John's message is .saved, "Saved", savedAt 2026-11-07T22:20:08.000Z, resend false.
    //   After 1 s more, the director's tick: .sent, line "Sent 14:20:09", sentAt 2026-11-07T22:20:09.000Z, savedAt as it was,
    //   resend false. A further advance(..., 60) adds no event (sync(c).head as before it).
    // Named "m-2002", "m-2001", nil and "m-2999", a fresh fake each: .saved after 3 s; after 1 s more .heldUnsent,
    //   "Held: nothing sent", resend true, sentAt nil.
    // In every case the chat's agent messages are the three it began with: the fake types nothing and shows nothing.
}

/// The capture is the acceptance's (C3.4); the binding is the tick's (C8.4).
@Test func aMessageThatJoinsDuringTheHoldSupersedesAndAReplayChangesNothing() async throws {
    // first = body(shown: "m-2004"); posted: 202. advance 1 s.
    // let newer = fake.discussionSays(chat, source: "later:\(D):0a1b2c3d4e5f6a7b", text: "Two more files fail.\n\nStop the migration?",
    //                                 ask: "Stop the migration?")
    //   Ids.isAgentMessageId(newer); the message: from .agent, via nil, format .markdown, ask "Stop the migration?", binding D,
    //   at 2026-11-07T22:20:06.000Z. The chat: ask "Stop the migration?", since and chat.lastAgentAt that time,
    //   chat.quickReplies [], stream .rest, and DisplayDigest.compute(for:) == its displayDigest.
    // fake.captured(first.messageId) == HandoverIDs.shownName still. The same body again: 202, replayed true. The same id and
    //   text with shown `newer`: 202, replayed true, and captured(first.messageId) is unchanged (no part of the binding tuple).
    // advance 2 s: .saved. advance 1 s: .heldUnsent, "Held: nothing sent", resend true.
}

/// Ruling 5, C3.4: Send again hands over what its own body names, never what the original did.
@Test func sendAgainIsBoundByWhatItsOwnBodyNames() async throws {
    // .resend(chatId: chat, messageId: heldTurn, body: ResendBody(resendId: r1, holdMs: 3000, shownMessageId: "m-2004")): 202,
    //   op .resend. captured(r1) == HandoverIDs.shownName; captured(heldTurn) == nil (no call of this fake accepted it).
    //   3 s: r1 .saved, text "Migrate tonight.", binding D. 1 s more: .sent, "Sent 14:20:09". The original's resend stays false.
    // A fresh fake, shownMessageId "m-2001", what the original was written under: 3 s, 1 s: r1 .heldUnsent, resend true,
    //   the original's resend false. Then .resend of r1 under r2 naming "m-2004": 3 s, 1 s: r2 .sent, "Sent 14:20:13".
    // A fresh fake, shownMessageId nil: captured(r1) == "other"; held again.
}

/// Rulings 4 and 15: the fake's side of Review Focus 2.
@Test func aReplyUnderAMessageTheDirectorDoesNotHoldIsHeldAndHeldAgain() async throws {
    // fake.proseQuestion(session: HandoverIDs.session, detail: "Which window, 22:00 or 02:00?", ask: "Which window, 22:00 or 02:00?")
    // page = the chat's newest agent message. A message naming it: captured "other"; 3 s, 1 s: .heldUnsent, resend true.
    // A Send again of it naming `page` again: captured "other"; 3 s, 1 s: held again, resend true. Nothing of the chat is .sent.
}

/// C8.9: with `handover` false nothing is handed over.
@Test func aCopyWithoutTheMarkerTakesEveryTurnAsBefore() async throws {
    // FakeGateway(fixture: "stream-basic"): a message to "chat:48d63b54-1793914207", shown nil: 202, and captured(its id) ==
    //   "other" (the capture is made whatever the copy carries). 3 s: .saved. 1 s more, then 60 s more: still .saved, "Saved".
}
```

- [ ] **Step 3: Run** `swift test --package-path app/AgentInboxCore --filter HandoverFakeGatewayTests`. Expected: the build FAILS (`FakeGateway` has no member `captured`).

- [ ] **Step 4: Implement** in `FakeGateway.swift`, each beside the code it extends, and say each in the type's doc comment ("What each request does", and "What stays hera's alone"):
  - **The manifest.** `Gateway.init` keeps each message entry's `source` by message id, and whether the copy carries the handover: `health.router_copy.capabilities.handover` is `true`.
  - **The body's shape.** In `postMessage` and in `resend`, with the other shape checks and before `hold_ms`: a `shown_message_id` that is present and neither `null` nor a text for which `Ids.isAgentMessageId` holds is 400 `malformed`.
  - **The capture**, where the hold is placed, so that a replay, which returns before it, changes none. For a message when the chat's route is `discussion`; for a Send again when the original's `binding` is not `null`; on the direct route none. The message named is the chat's message whose id the key gives, or, for a body without the key, the chat's newest agent message (`from` `agent`, no `divider`) by `at`, then `seq`. Its name is by its source: `disc:<d>` gives `opening:<d>`, `reply:<event>` gives `answer:<event>`, `later:` and `shown:` keys stand as they are; a message with no source, a key of `null`, an id that names no agent message of the chat and a chat with no agent message give `other`. The fake keeps the name and the named message's id by the write's id.
  - **The director's tick.** `apply(_:)` leaves a discussion's message or Send again `saved` as now, and notes it as waiting to be bound. In `tick(at:)`, only where the copy carries the handover, each one still `saved`, in the order saved: N is the newest (by `at`, then `seq`) agent message of the chat that has a source and whose `binding` is the turn's own `binding`. Where the capture is not `other` and the message it named is N, the director takes the turn: `sent`, the line `Sent ` and `Lines.hms` of the tick's time in the fake's zone, `sent_at` that time, `saved_at` kept. Else it holds it: `held_unsent`, `Held: nothing sent`, `resend` `true`. Without the marker nothing is bound and the message stays `saved`.
  - **`discussionSays`.** The message is the gateway's own (`agentsMessage`), `format` `markdown`, its `binding` the discussion that `source` names (`disc:`, `later:`, `shown:`) or the chat's for a `reply:`; its source is kept; the chat follows it as `withReply` writes one, John's turn. A chat that is not stored or whose route is not `discussion` is a mistake in the test and stops it.
  - **What stays hera's alone**, added to the doc comment's list: the equivalence of a shown message with the one it repeats, the rule after a hold (`NOT_SHOWN`), `ANOTHER_TURNS_SEND`, the 20 s rule of a turn handed over with nothing, the session's reply to a turn the director took, the post after a hold, the check of a name against C8.4's pattern, and the log line `handover.held`. A test that needs a message after a hold calls `discussionSays` with a `shown:` source.

- [ ] **Step 5: Run** `HandoverFakeGatewayTests`, then the whole Core suite, `swift test --package-path app/AgentInboxCore`: Step 4 changes `postMessage`, `resend`, `apply` and `tick`, which every chat suite rides. Expected: PASS, no existing suite edited (no other manifest carries `handover`).

- [ ] **Step 6: Commit**: subject `app: the fake gateway captures what a chat showed and holds a turn written under a message no longer the newest`; paths the two new resources, `app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/chat-messages.json`, `app/AgentInboxCore/Sources/AgentInboxFixtures/FakeGateway.swift`, `app/AgentInboxCore/Tests/AgentInboxCoreTests/HandoverTestSupport.swift` and `app/AgentInboxCore/Tests/AgentInboxCoreTests/HandoverFakeGatewayTests.swift`.

---

### Task 3: The chat names its newest agent message at the tap

**Files:**
- Modify: `AgentInboxCore/Sources/AgentInboxCore/Chat/ChatModel.swift` (`post(_:fromComposer:)`, `submit(_:)`, `enqueue(_:)`, `resend(_:)`, `OutgoingMessage`, the new `shownMessageId(in:)`, the type's doc comment)
- Test: `AgentInboxCore/Tests/AgentInboxCoreTests/ChatModelContractTests.swift` (seven tests under a new mark, `// MARK: What the chat showed (C3.4; CC-74)`)
- Test: `AgentInboxCore/Tests/AgentInboxCoreTests/HandoverChatContractTests.swift` (new)

**Interfaces:**
- Consumes: Task 1's bodies, `Outbox.enqueueMessage(..., shownMessageId:)`, `OutboxEntry.shownMessageId`, `Ids.isAgentMessageId`; Task 2's manifest, `HandoverIDs`, `captured(_:)`, `discussionSays`, and `proseQuestion`; `ChatModelContractTests`' `open`, `message`, `delivery`, `time`, `keep`, `page`, `accepted`, `refusal`, `body`, `posts` and `Knobs`; `SendAgainContractTests`' `sync(_:into:)` and `message(_:in:)`, copied; `NoProtection`.
- Produces:
  - `nonisolated public static func shownMessageId(in entries: [ChatEntry]) -> String?` on `ChatModel`: the `message_id` of the last entry that is a message `from` `agent`, or `nil` when there is none or when that id is not in `Ids.isAgentMessageId`'s form.
  - `ChatModel.send()`, `sendQuickReply(_:)` and `resend(_:)` take that value of `entries` at their call, in the method's first synchronous run and before anything is awaited, and send it (Step 3 says how near the tap that is); `confirmPrompt()` sends the value its message took at its first tap; the outbox's entry takes the message's value, never a second reading of `entries`.

- [ ] **Step 1: Write the failing tests.** In `ChatModelContractTests.swift`:

```swift
/// Review Focus 4.
@Test func whatTheChatShowedIsItsNewestAgentMessageAsListed() {
    func shown(_ m: [ChatMessage]) -> String? { ChatModel.shownMessageId(in: ChatModel.entries(from: m, timeZone: zone)) }
    let johns = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
    #expect(shown([]) == nil)
    #expect(shown([message(johns, seq: 1, from: .john, delivery: delivery(.sent))]) == nil)
    // By `at`, then `seq`: the message that joined the log last is not the newest listed.
    #expect(shown([message("m-5", seq: 5, at: time(3)), message("m-7", seq: 7, at: time(1))]) == "m-5")
    #expect(shown([message("m-5", seq: 5, at: time(3)), message("m-7", seq: 7, at: time(3))]) == "m-7")
    // His own message, a divider, a line of other input and a sender this build does not know are no agent's message.
    #expect(shown([message("m-5", seq: 5, at: time(1)),
                   message(johns, seq: 6, at: time(2), from: .john, delivery: delivery(.inHold)),
                   message("m-7", seq: 7, at: time(3), from: .other, divider: "restarted"),
                   message("m-8", seq: 8, at: time(4), from: .other, via: "pane"),
                   message("m-9", seq: 9, at: time(5), from: MessageFrom(rawValue: "observer")),
                   message("m-10", seq: 10, at: time(6), divider: "fresh-context")]) == "m-5")
    // A message of his that was undone is not listed, and changes nothing.
    #expect(shown([message("m-5", seq: 5, at: time(1)),
                   message(johns, seq: 6, at: time(2), from: .john, delivery: delivery(.cancelled))]) == "m-5")
    // An id out of C3.4's form is not sent: hera would refuse the whole message, on the direct route too.
    #expect(shown([message("m-5", seq: 5, at: time(1)), message("a-6", seq: 6, at: time(2))]) == nil)
}

@Test func aSendAndAChipNameTheNewestAgentMessageListedAtTheirTap() async throws {
    // t: POST messagesPath 202 (accepted("h-1")), twice.
    // c = open(item(chatId), t, messages: [message("m-995", seq: 995, at: time(1)), message("m-999", seq: 999, at: time(2))])
    // c.model.draft = "Yes, migrate it."; await c.model.send(); await c.model.sendQuickReply("Yes")
    // posts(t).map { body($0)["shown_message_id"] as? String } == ["m-999", "m-999"]   (his echo, listed last, is his own)
    // A chat that lists no agent message, open(item(chatId), t2): a send's body["shown_message_id"] is NSNull.
    // A Positron chat (item(chatId) { $0.positron = true }, GET messagesPath -> page([message("m-995", seq: 995)])): a send
    //   names "m-995", the newest it fetched; after c.model.forgetPositronText() it lists none and a send's value is NSNull.
}

/// Review Focus 3; ruling 16.
@Test func aConfirmationsSecondTapKeepsTheFirstTapsValue() async throws {
    // t: POST messagesPath 422 refusal("confirm_command", "Send as a command?"), then 202.
    // c = open(item(chatId), t, messages: [message("m-999", seq: 999, at: time(2))])
    // c.model.draft = "/compact"; await c.model.send()                       c.model.prompt == .command
    // keep([message("m-1001", seq: 1001, at: time(3))], in: c.store); c.model.messagesChanged(try c.store.messages(chatId: chatId))
    // ChatModel.shownMessageId(in: c.model.entries) == "m-1001"; c.model.prompt == .command still
    // await c.model.confirmPrompt()
    // sent = posts(t).map(body): two, one message_id; sent[1]["as_command"] as? Bool == true;
    //   sent.map { $0["shown_message_id"] as? String } == ["m-999", "m-999"]
}

/// Ruling 16: a text that came back to the composer and is sent from it again is a new tap, under the id it kept.
@Test func theSameTextSentAgainFromTheComposerIsANewTapUnderTheIdItKept() async throws {
    // As aLostConfirmedMessageStaysInTheComposerAndGoesAgainUnderItsId, the chat holding message("m-999", seq: 999, at: time(2)):
    //   "/compact" sent (422 confirm_command); both listeners fail .lost; confirmPrompt(); the composer holds "/compact"
    //   with "Not sent · Send". Then keep([message("m-1001", seq: 1001, at: time(3))], ...) and messagesChanged; POST 202;
    //   await c.model.send().
    // sent = posts(t).map(body): four, one message_id;
    //   sent.map { $0["shown_message_id"] as? String } == ["m-999", "m-999", "m-999", "m-1001"]
}

@Test func theOutboxKeepsTheTapsValueWhateverTheChatTakesSince() async throws {
    // Offline at the tap: c = open(item(chatId), t, messages: [message("m-999", seq: 999, at: time(2))],
    //   knobs: Knobs(.offline(lastSynced: clock.now))); "Keep it greppable." sent: nothing posted;
    //   c.outbox.all().first?.shownMessageId == "m-999".
    // keep([message("m-1001", seq: 1001, at: time(3))], ...); messagesChanged; c.knobs.connection = .live(lastHeard: clock.now);
    //   POST 202; await c.flow.flush(): body(posts(t)[0])["shown_message_id"] as? String == "m-999", under the entry's id.
    // A second message, tapped now that the chat lists "m-1001", and lost on its way (both listeners .lost): the entry it leaves names "m-1001", its own tap's value.
    // A chat that lists none, offline: its entry's shownMessageId == nil, and its flush sends NSNull.
}

/// Review Focus 1: the value is the tap's also for a send lost on its way; what joins while the POST is out changes nothing.
@Test func aSendLostOnItsWayLeavesTheTapsValueInTheOutbox() async throws {
    let t = ScriptedTransport()
    let posted = t.gate("POST", messagesPath)
    t.fail(.lan, with: .lost)
    t.fail(.wg, with: .lost)
    let c = try await open(item(chatId), t, messages: [message("m-999", seq: 999, at: time(2))])
    c.model.draft = "Keep it greppable."
    let sending = Task { await c.model.send() }
    try await posted.arrived()
    try keep([message("m-1001", seq: 1001, at: time(3))], in: c.store)
    c.model.messagesChanged(try c.store.messages(chatId: chatId))
    #expect(ChatModel.shownMessageId(in: c.model.entries) == "m-1001")
    posted.open()
    await sending.value
    #expect(c.model.line == "Queued: sends when hera answers")
    #expect(try c.outbox.all().map(\.shownMessageId) == ["m-999"])
    #expect(posts(t).map { body($0)["shown_message_id"] as? String } == ["m-999", "m-999"])
}

/// Ruling 5.
@Test func sendAgainNamesWhatTheChatListsAtItsOwnTap() async throws {
    // held = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"; POST "\(messagesPath)/\(held)/resend" 202 (accepted("h-r", op: "resend")), twice.
    // c = open(item(chatId), t, messages: [message("m-999", seq: 999, at: time(1)),
    //   message(held, seq: 1000, at: time(2), from: .john, delivery: delivery(.heldUnsent, resend: true)),
    //   message("m-1001", seq: 1001, at: time(3))])
    // await c.model.resend(held): body["shown_message_id"] as? String == "m-1001", not "m-999", under which he wrote it.
    // keep([message("m-1002", seq: 1002, at: time(4))], ...); messagesChanged; await c.model.resend(held): "m-1002".
    // A chat that lists no agent message: NSNull. Offline at the tap: nothing is posted, as now.
}
```

`HandoverChatContractTests.swift` (`@MainActor @Suite struct HandoverChatContractTests`, `let clock = TestClock()`), with:
  - `struct Chat { let model: ChatModel; let fake: FakeGateway; let flow: AnswerFlow; let client: GatewayClient; let store: InboxStore; let outbox: Outbox; let knobs: ChatModelContractTests.Knobs }`;
  - `func open(_ fake: FakeGateway? = nil, store: InboxStore? = nil, knobs: ChatModelContractTests.Knobs? = nil) async throws -> Chat`: `handover-basic`'s chat as a sync of the fake brings it into the store, and its model over that store, loaded, as `SendAgainContractTests.open` builds one, the flow reading its connection from `knobs` (live when none is given) and its `holdMs` 3000;
  - `sync(_:into:)` and `message(_:in:)`, copied from `SendAgainContractTests`;
  - `func refresh(_ c: Chat) async throws`: one sync into the store, `c.flow.holdsChanged` with its holds, `c.model.messagesChanged` with the store's messages of the chat;
  - `func advance(_ c: Chat, _ seconds: TimeInterval)`: the clock, then `c.fake.advance(to:)`;
  - `func bodies(_ c: Chat, _ suffix: String) -> [[String: Any]]`: the JSON bodies of the fake's POSTs whose path ends with `suffix`, in order.

```swift
@Test func theChatListsTheRowMessagesAndAReplyUnderTheNewestIsTaken() async throws {
    let c = try await open()
    #expect(c.model.entries.map(\.id) == [HandoverIDs.opening, HandoverIDs.later, HandoverIDs.heldTurn, HandoverIDs.shown])
    #expect(ChatModel.shownMessageId(in: c.model.entries) == "m-2004" && c.model.quickReplies == ["Yes", "No"])
    await c.model.sendQuickReply("Yes")
    let sent = try #require(bodies(c, "/messages").last), id = try #require(sent["message_id"] as? String)
    #expect(sent["shown_message_id"] as? String == "m-2004" && c.fake.captured(id) == HandoverIDs.shownName)
    advance(c, 3); advance(c, 1); try await refresh(c)
    let mine = try #require(message(id, in: c.model.entries))
    #expect(mine.delivery?.state == .sent && mine.delivery?.line == "Sent 14:20:09" && mine.delivery?.resend == false)
    #expect(c.model.entries.last?.id == id && ChatModel.shownMessageId(in: c.model.entries) == "m-2004")
    // Send again on the fixture's held turn, in a chat where no other turn is under way, names the same message, and the
    // director takes it. (In the chat above hera would have it wait for the turn just taken and hold it as superseded once
    // the session answered `Yes`, C8.4; the fake models no reply.)
    let d = try await open()
    await d.model.resend(HandoverIDs.heldTurn)
    let again = try #require(bodies(d, "/resend").last), resendId = try #require(again["resend_id"] as? String)
    #expect(again["shown_message_id"] as? String == "m-2004" && d.fake.captured(resendId) == HandoverIDs.shownName)
    advance(d, 3); advance(d, 1); try await refresh(d)
    #expect(message(resendId, in: d.model.entries)?.delivery?.line == "Sent 14:20:13")
    #expect(message(HandoverIDs.heldTurn, in: d.model.entries)?.delivery?.resend == false)
}

/// Review Focus 1.
@Test func aMessageSentLateFromTheOutboxIsNotPutToAMessageThatCameAfterItsTap() async throws {
    // directory: a fresh one, removed at the end; fake = FakeGateway(fixture: "handover-basic", now: { clock.now }).
    // In a scope of its own, so that its store is let go: c = open(fake, store: .open(at: directory, protector: NoProtection()),
    //   knobs: ChatModelContractTests.Knobs(.offline(lastSynced: clock.now))); c.model.draft = "Migrate tonight."; await c.model.send()
    //   c.model.line == "Queued: sends when hera answers"; bodies(c, "/messages").isEmpty;
    //   entry = c.outbox.all().first: entry.shownMessageId == "m-2004".
    // let newer = fake.discussionSays(HandoverIDs.chat, source: "later:\(HandoverIDs.discussion):0a1b2c3d4e5f6a7b",
    //                                 text: "Two more files fail.\n\nStop the migration?", ask: "Stop the migration?")
    // The app is started again five minutes on: clock.advance(300); fake.advance(to: clock.now);
    //   c = open(fake, store: .open(at: directory, protector: NoProtection()))        (live; its sync brings `newer`)
    //   ChatModel.shownMessageId(in: c.model.entries) == newer; c.outbox.all().map(\.id) == [entry.id]
    // await c.flow.flush()
    //   sent = bodies(c, "/messages"): one, message_id entry.id, shown_message_id "m-2004"; fake.captured(entry.id) == HandoverIDs.shownName
    // advance(c, 3); advance(c, 1); refresh(c): his message .heldUnsent, "Held: nothing sent", resend true; no entry of the
    //   chat reads .sent: nothing was typed under "Stop the migration?".
    // await c.model.resend(entry.id): bodies(c, "/resend").last?["shown_message_id"] as? String == newer;
    //   advance(c, 3); advance(c, 1); refresh(c): the new message .sent, "Sent 14:25:13".
}

/// Review Focus 2; rulings 4 and 15.
@Test func aReplyUnderAPageTheDirectorDoesNotHoldReadsHeldWithSendAgain() async throws {
    // c = open(); c.fake.proseQuestion(session: HandoverIDs.session, detail: "Which window, 22:00 or 02:00?",
    //   ask: "Which window, 22:00 or 02:00?"); refresh(c). page = ChatModel.shownMessageId(in: c.model.entries): the page's
    //   message, the last entry, not "m-2004".
    // c.model.draft = "02:00."; await c.model.send(): the body names `page`; c.fake.captured(its id) == "other".
    // advance(c, 3); advance(c, 1); refresh(c): his message .heldUnsent, "Held: nothing sent", resend true; c.model.line == nil;
    //   the fake holds one POST to /messages and none to /resend: the app sent nothing by itself.
    // await c.model.resend(its id): names `page` again; advance(c, 3); advance(c, 1); refresh(c): held again, resend true.
}
```

- [ ] **Step 2: Run** `swift test --package-path app/AgentInboxCore --filter 'ChatModelContractTests|HandoverChatContractTests'`. Expected: the build FAILS (`ChatModel` has no member `shownMessageId`).

- [ ] **Step 3: Implement** in `ChatModel.swift`.
  - `shownMessageId(in:)` reads the entries as listed, so a Positron chat names the newest message it fetched and none once its text is forgotten, and an undone message, which is not listed, counts for nothing.
  - `OutgoingMessage` gains `let shown: String?`. `post(_:fromComposer:)` sets it from `entries` where it makes the message, before `submit` is awaited, also when it reuses the id of `unsent`; `submit(_:)` passes it to `MessageBody`, and `enqueue(_:)` to `enqueueMessage`, from `message.shown` and never from `entries` again: `keep` runs after the call has failed, when the chat may list more. `confirmPrompt()` needs no change: it sends `pending` as kept.
  - `resend(_:)` takes the value of `entries` at its first line and passes it to `ResendBody`.
  - **How near the tap.** The views call `send()`, `sendQuickReply(_:)` and `resend(_:)` from a `Task` that the tap starts (`ChatView`: the composer's Send, the chips, `sendAgain:`, and the two key commands that send), so the value is read one main-actor turn after the tap, in the method's first synchronous run; a message that the store hands in within that turn is named. Accepted as inside C3.4's "listed at the tap", with no view changed; listed in the task's result for the coordinator. Not built: a synchronous reading in each button's action, passed in to the three methods, which would close that turn at the cost of their signatures and of `ChatView.swift` at those call sites; it is the coordinator's to ask for.
  - The type's doc comment gains one paragraph: what the value is, which tap takes it (ruling 16), and that the outbox keeps it (C3.4).

- [ ] **Step 4: Run** the two suites, then the whole Core suite, `swift test --package-path app/AgentInboxCore`. Expected: PASS, no existing assertion edited.

- [ ] **Step 5: Commit**: subject `app: a chat names its newest agent message at the tap of Send, a chip and Send again`; paths `app/AgentInboxCore/Sources/AgentInboxCore/Chat/ChatModel.swift`, `app/AgentInboxCore/Tests/AgentInboxCoreTests/ChatModelContractTests.swift`, `app/AgentInboxCore/Tests/AgentInboxCoreTests/HandoverChatContractTests.swift`.

---

### Task 4: Send again under a message shown after a hold, in the Simulator

No view changes. `ChatMessageView` draws an entry from the message's `from`, `format`, `text`, `ask` and `delivery`, and a later or shown message carries nothing else (C8.3): it is drawn as any agent message, under the session's name and its time, its `ask` bold. `ChatView` already hands `entry.id` to `model.resend`, from a `Task` that the tap starts, as it calls `send()` and `sendQuickReply(_:)`; the value is Core's, read one main-actor turn after the tap (Task 3, Step 3, "How near the tap"). The test is written first and is expected to pass; a failure names a view to fix.

**Files:**
- Modify: `AgentInboxUITests/ChatUITests.swift` (one test)
- Modify: `README.md` (a section `## The handover of what the chat showed` after `## Declared questions, withdrawals and holds`; two sentences of `## The dashboard`)
- Modify only if the test fails: `AgentInbox/Views/ChatView.swift`, `ChatMessageView.swift` (SwiftUI and `AgentInboxCore` only)

**Interfaces:**
- Consumes: the manifest `handover-basic` in fixture mode with `-AIFixtureTicks YES`, under which a hold falls due and the engine's next tick has the fake's director take or hold the turn; the identifiers the views already give: `row-<id>` (`app.row(_:)`), a message's text and its `delivery.line` as static texts, and the `Send again` button.
- Produces: `ChatUITests.testSendAgainNamesTheNewestMessageTheChatLists`, and the README's section.

- [ ] **Step 1: Write the test**, in `ChatUITests`:

```swift
/// Phase 2E (C3.4, C8.3; CC-74): a later message and a message shown after a hold are listed as the session's own, and Send
/// again under them names the newest, so that hera's director takes the turn. Had the app named another message, or none,
/// the new message would read `Held: nothing sent` again and never `Sent`. The launch has the fixture's gateway tick
/// (`-AIFixtureTicks`), so that the hold falls due and the director's tick comes.
func testSendAgainNamesTheNewestMessageTheChatLists() {
    app.terminate()
    app.launchArguments = ["-AIFixture", "handover-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z", "-AIFixtureTicks", "YES"]
    app.launch()
    let chat = app.row("chat:e6f7a8b9-1794060000")
    XCTAssertTrue(chat.waitForExistence(timeout: 60))
    chat.tap()
    XCTAssertTrue(app.staticTexts["Shall I skip those three and migrate the rest?"].firstMatch.waitForExistence(timeout: 60))
    let sendAgain = app.buttons["Send again"]
    // The list is lazy: the held turn and the message after it are drawn once they are scrolled to.
    for _ in 0..<3 where !sendAgain.isHittable { app.swipeUp() }
    XCTAssertTrue(app.staticTexts["Held: nothing sent"].waitForExistence(timeout: 60))
    XCTAssertTrue(app.staticTexts["Migrate tonight without those three?"].firstMatch.waitForExistence(timeout: 60))
    sendAgain.tap()
    let sent = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Sent ")).firstMatch
    for _ in 0..<3 where !sent.waitForExistence(timeout: 20) { app.swipeUp() }
    XCTAssertTrue(sent.waitForExistence(timeout: 120))
    XCTAssertFalse(sendAgain.exists)   // the original offers it no longer, and the new message was not held
}
```

- [ ] **Step 2: Run** `-only-testing:AgentInboxUITests/ChatUITests/testSendAgainNamesTheNewestMessageTheChatLists` on the iPhone 17. Expected: PASS; a failure in how the list is scrolled is the test's own mechanics and is repaired in the test, with its six assertions kept as they are: the chat's row, `Shall I skip those three and migrate the rest?`, `Held: nothing sent`, `Migrate tonight without those three?`, a line that begins `Sent `, and no `Send again` button; only the swipes and where they stand may change. Any other failure names a view, fixed in a listed file, and reported.

- [ ] **Step 3: Write the README's section**: one table row in the form of the section before it (`handover-basic`; what it serves: a discussion chat of `archive-migrate` with its opening, a later message, a turn of John's held as `Held: nothing sent` and the message shown after that hold, on a copy whose Capabilities read `R1 R2 R6 R8 Handover`; what it proves: the test above by name); one sentence that everything else is Core tests' (`HandoverWireContractTests`, `HandoverFakeGatewayTests`, `HandoverChatContractTests` and the seven tests of `ChatModelContractTests` under "What the chat showed"): the value at each tap, a confirmation's second tap, the outbox across a restart, a send lost on its way, a row from the build before, and the two holds of Review Focus 1 and 2; and one that no view was changed and one line, `Handover`, was added to the vocabulary's members. In `## The dashboard`, the sentence `Two launch arguments of a Debug build under a fixture serve one UI test each.` becomes `Two launch arguments of a Debug build under a fixture serve the UI tests that name them.`, and in the sentence on `-AIFixtureTicks YES` insert ``, and the fake's director takes or holds a discussion's turn (`ChatUITests.testSendAgainNamesTheNewestMessageTheChatLists`)`` directly after ``reads `✓ Applied` on the strip`` and before the semicolon, so that it runs `... on the strip, and the fake's director takes or holds a discussion's turn (...); an outcome stays on the strip there ...`. These two sentences and no other of `## The dashboard` change.

- [ ] **Step 4: Run the checks**: the iPhone build check, the Catalyst pair, `app/scripts/check-copy.sh`, and the whole of `ChatUITests` and `DialogUITests` on the iPhone 17 (the chat's screen, and the health view's Capabilities on a copy without the marker). Expected: `** BUILD SUCCEEDED **`, `** TEST BUILD SUCCEEDED **`, `copy ok`, PASS.

- [ ] **Step 5: Commit**: subject `app: Send again under a message shown after a hold, in the Simulator`; paths `app/AgentInboxUITests/ChatUITests.swift`, `app/README.md` (and any listed view a failure changed).

---

## Appendix A: the lines this plan's code composes

This plan adds one member to `Lines.swift`, `handover`, beside `r8AnswersOnly`; the earlier appendices stay as they are.

| Line | Member | Source |
|---|---|---|
| `Handover`, after the R names of the health view's Capabilities, as `R1 R2 R6 R8 Handover` | `handover`, new, through `capabilityNames(_:)` | C11.7, C10.1, C8.9 |
| `Message to {title} · Undo`, on the strip of a message and of a Send again | `messageTo(_:)` | C11.2 |
| `Queued: sends when hera answers`, `Not sent · Send` | `queued`, `notSentSend` | C11.7, §9.5 |

Lines shown as the gateway composed them, through no member: `Held: nothing sent`, `Saved`, `Sending` and `Sent {time_s}`, each a message's `delivery.line` (C11.4).

## Order with the other plans

- **The contracts** come first; they are in place on `work/phase-2e` (5272e99).
- **Tasks 1 to 4 depend on no other plan of this phase.** They run against `FakeGateway`, which follows the contracts' text, not the gateway's code: when the gateway's capture and its reading of the two tables are built, a difference between the two is the coordinator's to settle, in the fake.
- **One vector for both sides.** C3.4's example body, in canonical form, is the first expectation of Task 1's `bothBodiesNameTheMessageShownOrNull`: `{"as_command":false,"confirm":null,"hold_ms":3000,"message_id":"4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d","shown_message_id":"m-48213","text":"Append speed most, size least. Keep it greppable."}`. The gateway's plan can accept the same bytes, and Task 2's table of names (`disc:` to `opening:`, `reply:` to `answer:`, `later:` and `shown:` as they are, else `other`) is the one its capture is specified by.
- **Ruling 17's test of two orders** (the chat lists by `at` then `seq`, the director by Discord's clock) is the gateway's and the director's: the app has one order, pinned by `whatTheChatShowedIsItsNewestAgentMessageAsListed`, and the fake's director uses the same, so no test of this plan can make the two disagree. As those plans stand at this writing they carry it in the gateway's G-2 (`test_where_the_chats_order_and_the_directors_differ_the_chats_newest_is_handed_over`) and the director's D-1 (`test_where_the_chats_order_and_the_directors_disagree_the_reply_is_held_as_superseded`). The nearest case here is a chat whose newest listed message is not the director's N, which reads `Held: nothing sent` (`aReplyUnderAPageTheDirectorDoesNotHoldReadsHeldWithSendAgain` in Task 3, `aMessageThatJoinsDuringTheHoldSupersedesAndAReplayChangesNothing` in Task 2).
- **Merging, either order.** An app of this plan against a gateway before phase 2E: the gateway reads the keys it names and no other, so the new key changes nothing. An app before this plan against the new gateway: its bodies lack the key, and the gateway falls back to its own newest agent message at acceptance (C3.4), which is ruling 2's fallback and not the tap's value.
- **No run against the development gateway is planned here.** The hera-marked end-to-end cases are the gateway's (E-1). If the coordinator runs the Simulator against the development gateway once the gateway's plan and the fleet's stand-in are built, the rows are: a reply at once after a `dev-fleet bind --channel` opening is typed; a reply written while `dev-fleet later` adds a message reads `Held: nothing sent` and its Send again is typed; after a hold with `dev-fleet later --unposted` the shown message joins the chat and a reply to it is typed; and the health view reads `Handover` after the R names.
