import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// 2026-11-07T22:20:05Z, the fixtures' now.
private let t0 = Date(timeIntervalSince1970: 1_794_090_005)

/// A desktop's front (§11, CC-16): on a Mac a key press is a touch, for presence and the filter's idle clock, and holds no
/// arrivals.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@MainActor @Suite struct MacFrontTests {
    let pairing = Pairing(
        gateway: "hera", env: .prod, lan: HostPort(host: "192.168.1.10", port: 7443),
        wg: HostPort(host: "10.100.0.1", port: 7443), pin: String(repeating: "a", count: 64), deviceId: "7c1e2b9a40d3",
        name: "Mac", keysEnrolled: true)

    func platform(
        _ transport: any HTTPTransport, platformName: String = "macos", now: @escaping @Sendable () -> Date,
        sleep: @escaping @Sendable (Duration) async throws -> Void = { _ in throw CancellationError() }
    ) -> Platform {
        Platform(
            secrets: MemorySecretStore(), keyFactory: SoftwareKeyFactory(), transport: { _ in transport }, badge: Recorder(),
            protector: NoProtection(), storeDirectory: nil, build: BuildReport(commit: "dev", profileExpiresAt: nil),
            deviceName: "Mac", model: "Mac16,10", os: "26.2", platformName: platformName, env: .prod,
            biometryState: { nil }, now: now, timeZone: .gmt, sleep: sleep)
    }

    /// An app on `platform`, paired unless `paired` is false, after `prepare` and `launched()`.
    func launched(
        _ platform: Platform, paired: Bool = true, prepare: (InboxApp) throws -> Void = { _ in }
    ) async throws -> InboxApp {
        let app = try InboxApp(platform: platform)
        if paired { try app.store.setMeta(.pairing, pairing) }
        try prepare(app)
        await app.launched()
        return app
    }

    func fake(_ now: @escaping @Sendable () -> Date = { t0 }) -> FakeGateway {
        FakeGateway(now: now)
    }

    func bodies(_ fake: FakeGateway, to path: String) -> [String] {
        fake.requests.filter { $0.path == path }.map { String(decoding: $0.body, as: UTF8.self) }
    }

    // MARK: Presence (CC-16)

    /// A key press reports presence as a touch does, at most once every 10 s while in front, and holds no arrivals: no key
    /// is a finger on the list (§5.7).
    @Test func keysReportPresenceAsTouchesDoAndHoldNothing() async throws {
        let clock = TestClock(), f = fake { clock.now }
        let a = try await launched(platform(f, platformName: "macos", now: { clock.now }))
        await a.foreground()
        a.keyed()
        clock.advance(5)
        a.keyed()
        clock.advance(10)
        a.keyed()
        #expect(!a.stream.isHolding)
        await a.background()
        #expect(bodies(f, to: "/v1/presence") == [
            #"{"foreground":true,"touched_at":"2026-11-07T22:20:05.000Z"}"#,
            #"{"foreground":true,"touched_at":"2026-11-07T22:20:20.000Z"}"#,
            #"{"foreground":false,"touched_at":null}"#,
        ])
    }
}
