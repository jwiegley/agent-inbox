import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// 2026-11-07T22:20:05Z, the fixtures' now.
private let t0 = Date(timeIntervalSince1970: 1_794_090_005)

/// The app's side of the dialog (C3.3, C1.6): the sheet drafts a sync brings the flow, and a Positron item's draft and title
/// at background. The helpers are `InboxAppContractTests`'s, copied so that no existing suite is edited.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@MainActor @Suite struct DialogAppContractTests {
    let poll = "qna:2b3b5c56de32"
    let positronId = "qna:7d0e4b1c9a2f"
    let pairing = Pairing(
        gateway: "hera", env: .prod, lan: HostPort(host: "192.168.1.10", port: 7443),
        wg: HostPort(host: "10.100.0.1", port: 7443), pin: String(repeating: "a", count: 64), deviceId: "7c1e2b9a40d3",
        name: "iPhone", keysEnrolled: true)

    var positronPoll: Item {
        Fixtures.manifestItems("dialog-basic").first { $0.id == positronId }!.withText(from: "positron-text")
    }

    func platform(_ transport: any HTTPTransport) -> Platform {
        Platform(
            secrets: MemorySecretStore(), keyFactory: SoftwareKeyFactory(), transport: { _ in transport }, badge: Recorder(),
            protector: NoProtection(), storeDirectory: nil,
            build: BuildReport(commit: "dev", profileExpiresAt: nil), deviceName: "iPhone",
            model: "iPhone17,1", os: "26.4", platformName: "ios", env: .prod, biometryState: { nil }, now: { t0 }, timeZone: .gmt,
            sleep: { _ in throw CancellationError() })
    }

    /// An app on `platform`, paired, after `launched()`.
    func launched(_ platform: Platform) async throws -> InboxApp {
        let app = try InboxApp(platform: platform)
        try app.store.setMeta(.pairing, pairing)
        await app.launched()
        return app
    }

    func fake() -> FakeGateway {
        FakeGateway(fixture: "dialog-basic", now: { t0 })
    }

    /// Waits, 2 ms at a time and for at most 60 s, until `ready` holds (F27).
    func until(_ ready: () throws -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(60)
        while try !ready() {
            try #require(ContinuousClock.now < deadline, "waited 60 s")
            try await Task.sleep(for: .milliseconds(2))
        }
    }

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
        #expect(!flow.sending.contains(poll))
        await a.networkChanged()
        #expect(try a.store.item(id: poll)?.answer?.answerId == kept.messageId)
        #expect(flow.sheetDrafts[poll] == nil)
    }

    /// Slice F, F2(b), in the app: hera's 409 `item_changed` on a Reply has the app read the item again, whole, through
    /// the flow's `readAgain`, which is the app's `whole(_:)`: the read reaches hera, the copy's context is kept as any
    /// whole copy's, and the text stays in the sheet's draft.
    @Test func itemChangedHasTheAppReadTheItemAgain() async throws {
        let f = fake()
        let a = try await launched(platform(f))
        await a.networkChanged()
        let flow = try #require(a.flow), stored = try #require(try a.store.item(id: poll))
        f.routerRow(of: poll, .unreadable)
        #expect(try a.store.context(for: poll) == nil)
        #expect(await flow.reply(stored, text: "Both, one migration.") == .refused(line: "Item changed: look again."))
        #expect(f.requests.contains { $0.method == "GET" && $0.path == "/v1/items/\(poll)" })
        #expect(try a.store.context(for: poll) != nil)
        #expect(flow.sheetDrafts[poll]?.text == "Both, one migration." && flow.sheetItem(for: stored).id == poll)
    }

    /// S6, the app's part: a Chat about this whose call was lost keeps no draft and leaves `sending`, yet its item is fed
    /// to the flow at each sync (`AnswerFlow.itemsToWatch`), so that the sync showing hera took it binds its id, and the
    /// next tap goes under a new one.
    @Test func aLostChatAboutThisHeraTookIsLearnedInTheApp() async throws {
        let f = fake(), held = Holding(f, holding: "/v1/items/\(poll)/chat", accepting: true)
        let a = try await launched(platform(held))
        await a.networkChanged()
        let flow = try #require(a.flow), stored = try #require(try a.store.item(id: poll))
        let chatting = Task { await flow.heldChat(on: stored, text: nil, asCommand: false) }
        try await held.arrived()
        f.fail(.wg, with: .lost, times: 1)
        held.release(failing: .lost)
        #expect(await chatting.value.result == .refused(line: "Not sent · Send"))
        #expect(flow.itemsToWatch == [poll] && !flow.sending.contains(poll) && flow.sheetDrafts[poll] == nil)
        await a.networkChanged()
        #expect(flow.itemsToWatch.isEmpty)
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

    /// The triage's Positron held-Chat test, the app's part: a Positron item's No, then chat, held while its call is out,
    /// keeps its text in memory only, and at background loses its text and its title, the line refusing a second write on
    /// the item becoming `No, then chat · Undo`.
    @Test func aPositronNoThenChatsTextAndTitleGoAtBackground() async throws {
        let permission = "qna:4e7a1c9b0d2f"
        var positron = try #require(Fixtures.manifestItems("dialog-basic").first { $0.id == permission })
        positron.positron = true
        let held = Holding(fake(), holding: "/v1/items/\(permission)/chat")
        let a = try await launched(platform(held))
        await a.foreground()
        let flow = try #require(a.flow)
        let chatting = Task { await flow.heldChat(on: positron, text: "Skip the slow ones.", asCommand: false) }
        try await held.arrived()
        #expect(flow.strip?.text == "No, then chat · ingest-worker-2 · Undo")
        #expect(try flow.sheetDrafts[permission]?.positron == true && a.store.draft(chatId: permission) == nil)
        await a.background()
        // The strip's own going follows the stored item, which here is the fixture's personal one: the Reply's test pins it.
        #expect(flow.sheetDrafts.isEmpty)
        #expect(await flow.heldChat(on: positron, text: "x", asCommand: false).result == .refused(line: "No, then chat · Undo"))
        held.release()
        _ = await chatting.value
    }

    /// M21, the app's half: a chat is pushed only while the app is in front, so that a call that comes back after the app
    /// left the front opens no chat that would load Positron text after the purge; the views ask before each push.
    @Test func aChatMayBePushedOnlyInFront() async throws {
        let a = try await launched(platform(fake()))
        await a.foreground()
        #expect(a.mayPushChat)
        await a.background()
        #expect(!a.mayPushChat)
        await a.foreground()
        #expect(a.mayPushChat)
    }

    /// M23, the app's half: before anything of it is loaded, a chat's title is a fixed line, never its id: `Positron item`
    /// for one a Positron item asked for, else `Chat`.
    @Test func aChatsTitleBeforeItLoadsIsNeverItsId() {
        #expect(RowPresentation.navigationTitleBeforeLoading(positron: true) == "Positron item")
        #expect(RowPresentation.navigationTitleBeforeLoading(positron: false) == "Chat")
        #expect(RowPresentation.navigationTitleBeforeLoading(positron: false) == Lines.kindSpoken(.chat))
    }

    /// M31: a revocation closes the flow, and its sheet drafts go with it.
    @Test func aRevocationEmptiesTheSheetDrafts() async throws {
        let f = fake()
        let a = try await launched(platform(f))
        await a.networkChanged()
        let flow = try #require(a.flow), stored = try #require(try a.store.item(id: poll))
        flow.keepTyping("Both.", for: stored, form: .reply)
        #expect(flow.sheetDrafts[poll] != nil)
        f.script("GET", "/v1/sync", status: 403,
                 json: #"{"error": {"code": "device_revoked", "reason": "This device was revoked.", "args": {}, "retry_after_s": null}}"#)
        await a.networkChanged()
        try await until { flow.sheetDrafts.isEmpty }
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
}
