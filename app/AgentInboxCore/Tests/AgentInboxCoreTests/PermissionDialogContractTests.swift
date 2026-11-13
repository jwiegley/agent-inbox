import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// A permission dialog answered as a risky item (C1.2, C3.3, §6.7), pinned on R8's card, `permission-r8`: its refusing option
/// first and no always-allow, its command whole and bound by the digest, Y arming the Yes, only the item screen answering it,
/// never offline, a row that offers Open only, and a scanner's page of the same dialog still needing the pane (§4.3 row 8).
/// Slice 1 built all of it; these tests pin it.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@MainActor @Suite struct PermissionDialogContractTests {
    let clock = TestClock()
    let zone = TimeZone(identifier: "America/Los_Angeles")!
    let permission = "qna:4e7a1c9b0d2f"
    let paged = "page:fedcba98765432100123456789abcdef"
    let pagedReason = "Needs the pane until the router can answer this dialog"

    /// What the flow reads at every write.
    @MainActor final class Knobs {
        var connection: ConnectionState
        init(_ connection: ConnectionState) { self.connection = connection }
    }

    // MARK: Helpers

    /// `permission-r8` as `dialog-basic` serves it, changed by `change`.
    func item(_ change: (inout Item) -> Void = { _ in }) -> Item {
        var item = Fixtures.manifestItems("dialog-basic").first { $0.id == permission }!
        change(&item)
        return item
    }

    /// `item`'s screen as John sees it at the fixtures' clock.
    func screen(_ item: Item) -> ShownScreen {
        ShownScreen.make(item: item, version: nil, now: clock.now, timeZone: zone, size: .standard)
    }

    func make(_ t: any HTTPTransport, knobs: Knobs) throws -> (AnswerFlow, Outbox) {
        let clock = self.clock
        let store = try InboxStore.inMemory(), outbox = Outbox(store: store)
        let client = GatewayClient(transport: t, identity: TestIdentity(), journal: store, now: { clock.now })
        let flow = AnswerFlow(
            client: client, outbox: outbox, holdMs: { HoldPolicy.holdMs(seconds: 3, voiceOver: false) },
            connection: { knobs.connection }, now: { clock.now }, timeZone: zone, deviceId: "7c1e2b9a40d3")
        return (flow, outbox)
    }

    func fake() -> FakeGateway { FakeGateway(fixture: "dialog-basic", now: { [clock] in clock.now }) }

    // MARK: Tests

    @Test func theRefusingOptionComesFirstAndTheCommandIsWhole() throws {
        let dialog = item()
        guard case .options(let buttons, _, let reply, let chat, _, _, let armed) = screen(dialog).bar else {
            Issue.record("the permission dialog's bar offers no options: \(screen(dialog).bar)")
            return
        }
        #expect(buttons.map(\.key) == ["3", "1"] && armed)
        #expect(reply == nil)
        #expect(chat == EscapeButton(title: "Chat (No, then chat)", enabled: true, reason: nil))
        let alwaysAllow = try Regex("^Yes, and don't ask again")
        #expect(!(dialog.options ?? []).contains { ($0.label ?? "").firstMatch(of: alwaysAllow) != nil })
        #expect(!buttons.contains { $0.label.firstMatch(of: alwaysAllow) != nil })
        #expect(dialog.command?.text == "pytest -q gateway/tests" && dialog.command?.clipped == false)
    }

    @Test func theDigestCoversTheCommand() {
        let dialog = item()
        #expect(DisplayDigest.compute(for: dialog) == dialog.displayDigest)
        let shorter = item { $0.command?.text = "pytest -q" }
        #expect(DisplayDigest.compute(for: shorter) != nil && DisplayDigest.compute(for: shorter) != dialog.displayDigest)
    }

    @Test func yArmsTheYesAndOnlyTheScreenAnswers() async throws {
        let dialog = item(), shown = screen(dialog)
        #expect(KeyMap.option(for: .yes, on: shown)?.key == "1")
        #expect(KeyMap.option(for: .no, on: shown)?.key == "3")
        // Once Y has armed the Yes, Return confirms it: the command the UI test runs from the palette, since the Simulator's
        // XCTest types no Return the app receives.
        #expect(KeyMap.armedKey((itemId: permission, key: "1"), on: shown) == "1")
        let armedOnItem = KeyContext(listFocused: false, itemFocused: true, textFieldActive: false, armed: true)
        #expect(KeyMap.action(key: "return", modifiers: [], context: armedOnItem) == .confirm)

        let live = fake(), (flow, outbox) = try make(live, knobs: Knobs(.live(lastHeard: clock.now)))
        #expect(await flow.answer(dialog, key: "1", condition: nil, path: .swipe)
            == .refused(line: "Risky: answer it on the item screen."))
        #expect(try outbox.all().isEmpty && live.requests.isEmpty && flow.sending.isEmpty)

        let offline = fake(), (cut, cutOutbox) = try make(offline, knobs: Knobs(.offline(lastSynced: clock.now)))
        #expect(await cut.answer(dialog, key: "1", condition: nil, path: .screen)
            == .refused(line: "Offline: answer it when hera is reachable."))
        #expect(try cutOutbox.all().isEmpty && cut.queued.isEmpty && offline.requests.isEmpty)

        let none = LocalState(sending: [], queued: [], notSent: [:], opened: [])
        let row = RowActions.make(item: dialog, local: none, fullSwipeEnabled: true)
        #expect(row.leading == [.open] && !row.leadingFullSwipe)
    }

    @Test func aPagedDialogStillNeedsThePane() {
        let page = item {
            $0.id = paged
            $0.source = .permission
            $0.native.routerId = nil
            $0.marks.needsPane = pagedReason
            $0.escapes.chat = Escape(enabled: false, via: nil, reason: "Needs the pane for now")
        }
        #expect(screen(page).bar == .needsPane(reason: pagedReason))
        #expect(EscapeAction.chat(for: page) == .none)
    }
}
