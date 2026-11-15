import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The items of the manifest `declared-basic`, and the session and the chat of its declared poll, by what each one is
/// there (C8.12, C8.10, C1.8).
enum DeclaredIDs {
    /// C8.12's example: a declared poll of two options, protected and blocking, with a deadline and a default.
    static let poll = "ask:3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a14"
    /// A routine declared poll of three options, another session's, in the rest.
    static let routine = "ask:7a1c5e9d-2b4f-4c6a-8d0e-1f3a5b7c9d2e"
    /// A Claude menu's card that a declaration decorates: time-sensitive, risky, with a deadline and a default.
    static let menu = "qna:5d6e7f8a9b0c"
    /// A chat that a declaration makes blocking.
    static let chat = "chat:d5e6f7a8-1794050000"
    /// A held page (C8.10), of the decorated card's session.
    static let held = "page:95b451e65285445e2e6fbec520065016"
    /// A card that rule 7 closed, `Answered in the pane`, in the history.
    static let withdrawn = "qna:6e7f8a9b0c1d"
    /// The declared poll's session, and its chat, which the manifest does not log.
    static let aresSession = "0a1b2c3d-1794000000"
    static let aresChat = "chat:0a1b2c3d-1794000000"
}

/// The item `id` of the manifest `declared-basic`, as a sync serves it (`Fixtures.manifestItems`), as `change` makes it.
func declaredItem(_ id: String, _ change: (inout Item) -> Void = { _ in }) -> Item {
    var item = Fixtures.manifestItems("declared-basic").first { $0.id == id }!
    change(&item)
    return item
}

/// A client of `fake` with the tests' identity, no journal and `clock`'s time.
func declaredClient(_ fake: FakeGateway, _ clock: TestClock) -> GatewayClient {
    GatewayClient(transport: fake, identity: TestIdentity(), journal: nil, now: { clock.now })
}

/// An app over `transport`, paired and after `launched()`, as `DialogAppContractTests.launched(platform(_:))` makes one,
/// with `clock`'s time and hera's zone, in which the tests read every time (22:20Z is `14:20`).
@MainActor
func declaredApp(_ transport: any HTTPTransport, _ clock: TestClock) async throws -> InboxApp {
    let platform = Platform(
        secrets: MemorySecretStore(), keyFactory: SoftwareKeyFactory(), transport: { _ in transport }, badge: Recorder(),
        protector: NoProtection(), storeDirectory: nil,
        build: BuildReport(commit: "dev", profileExpiresAt: nil), deviceName: "iPhone",
        model: "iPhone17,1", os: "26.4", platformName: "ios", env: .prod, biometryState: { nil }, now: { clock.now },
        timeZone: losAngeles, sleep: { _ in throw CancellationError() })
    let app = try InboxApp(platform: platform)
    try app.store.setMeta(.pairing, Pairing(
        gateway: "hera", env: .prod, lan: HostPort(host: "192.168.1.10", port: 7443),
        wg: HostPort(host: "10.100.0.1", port: 7443), pin: String(repeating: "a", count: 64), deviceId: "7c1e2b9a40d3",
        name: "iPhone", keysEnrolled: true))
    await app.launched()
    return app
}

/// Waits, 2 ms at a time and for at most 60 s, until `ready` holds: `DialogAppContractTests.until`, copied (F27). The
/// 60 s only end a test that would hang.
@MainActor
func declaredUntil(_ ready: () throws -> Bool) async throws {
    let deadline = ContinuousClock.now + .seconds(60)
    while try !ready() {
        try #require(ContinuousClock.now < deadline, "waited 60 s")
        try await Task.sleep(for: .milliseconds(2))
    }
}
