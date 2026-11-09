import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

@MainActor @Suite struct InboxAppTests {
    func app(_ fake: FakeGateway, paired: Bool = true, biometry: Data? = nil, expires: Date? = nil) async throws -> (InboxApp, MemorySecretStore) {
        let secrets = MemorySecretStore()
        let p = Platform(secrets: secrets, keyFactory: SoftwareKeyFactory(), transport: { _ in fake }, badge: Recorder(), protector: NoProtection(),
                         storeDirectory: nil, build: BuildReport(commit: "dev", profileExpiresAt: expires.map(WireTime.init(date:))), deviceName: "iPhone",
                         model: "iPhone17,1", os: "26.4", platformName: "ios", env: .prod, biometryState: { biometry },
                         now: { Date(timeIntervalSince1970: 1_794_090_005) }, timeZone: .gmt, sleep: { _ in throw CancellationError() })
        let a = try InboxApp(platform: p)
        if paired { try a.storeForTests.setMeta(.pairing, Pairing(gateway: "hera", env: .prod, lan: HostPort(host: "192.168.1.10", port: 7443), wg: HostPort(host: "10.100.0.1", port: 7443), pin: String(repeating: "a", count: 64), deviceId: "7c1e2b9a40d3", name: "iPhone", keysEnrolled: true)) }
        if let biometry { try a.storeForTests.setMeta(.faceIDState, Data(biometry.reversed())) }
        await a.launched(); return (a, secrets)
    }
    let fake = { FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) }) }

    @Test func unpairedGoesToPairing() async throws { #expect(try await app(fake(), paired: false).0.route == .pairing) }
    @Test func foregroundSyncsAndLinksFindTheirItems() async throws {
        let (a, _) = try await app(fake()); await a.foreground()
        #expect(a.stream.title == "Inbox 11 · 2 on clio")
        await a.open(URL(string: "agentinbox://item/2805c8d5d9dfcc11")!); #expect(a.route == .item("qna:2b3b5c56de32"))
        await a.open(URL(string: "agentinbox://item/ffffffffffffffff")!); #expect(a.route == .stream)
    }
    @Test func backgroundForgetsPositronAndReportsAbsence() async throws {
        let f = fake(); let (a, _) = try await app(f); await a.foreground()
        // Ruling on Task 26's replies after the purge (Task 30b): a fetch's copies carry the cache's epoch from when it began.
        await a.positron.store([Fixtures.streamBasicItems()[1].withText(from: "positron-text")], epoch: a.positron.epoch)
        #expect(await a.positron.count == 1)
        await a.background()
        #expect(await a.positron.count == 0)
        #expect(f.requests.last.map { $0.path == "/v1/presence" && String(decoding: $0.body, as: UTF8.self).contains(#""foreground":false"#) } == true)
    }
    @Test func refreshAskedForAtHomeOnce() async throws {
        let f = fake(); let (a, _) = try await app(f, expires: Date(timeIntervalSince1970: 1_794_090_005 + 2 * 86_400))
        await a.foreground(); await a.foreground()
        #expect(f.requests.filter { $0.path == "/v1/refresh" }.count == 1)
    }
    @Test func faceIDChangeRaisesTheAlarm() async throws {
        let (a, _) = try await app(fake(), biometry: Data([1, 2]))
        #expect(a.alarms.map(\.id) == ["faceid"])
    }
    @Test func wholeItemsKeepPositronTextOutOfTheStore() async throws {
        let (a, _) = try await app(fake()); await a.foreground()
        #expect(try await a.whole("qna:2b3b5c56de32")?.context != nil && (try a.storeForTests.context(for: "qna:2b3b5c56de32")) != nil)
        #expect(try await a.whole("qna:7d0e4b1c9a2f")?.withheld == false && (try a.storeForTests.item(id: "qna:7d0e4b1c9a2f"))?.withheld == true)
    }
    @Test func undoingAFullSwipeCountsAsACorrection() async throws {
        let (a, _) = try await app(fake()); await a.foreground()
        await a.swipeAnswer(Fixtures.streamBasicItems()[0], key: "1", full: true); await a.undo()
        #expect(try a.timingForTests.records(since: WireTime(millis: 0)).first?.corrected == true)
    }
    @Test func queuedAnswersGoWhenASyncSucceeds() async throws {
        let f = fake(); let (a, _) = try await app(f); await a.foreground(); await a.background()
        f.fail(.lan, with: .lost, times: 1); f.fail(.wg, with: .lost, times: 1)
        await a.swipeAnswer(Fixtures.streamBasicItems()[0], key: "1", full: false)
        #expect(try a.outbox.all().count == 1)
        await a.networkChanged()
        let sent = f.requests.filter { $0.path == "/v1/items/qna:2b3b5c56de32/answer" && String(decoding: $0.body, as: UTF8.self).contains(#""outbox":true"#) }
        #expect(try sent.count == 1 && (try a.outbox.all()).isEmpty)
    }
}
