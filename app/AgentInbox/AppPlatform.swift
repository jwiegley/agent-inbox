import AgentInboxCore
import Foundation
import LocalAuthentication
import UIKit
#if DEBUG
import AgentInboxFixtures
#endif

/// The `Platform` the app runs on (§3.3, §13.1, §13.3, §13.7): the keychain, the Secure Enclave on a device and software
/// keys in the Simulator, the pinned transport, the badge, the store under Application Support with complete protection,
/// the build's own report, `prod` on a device and `dev` in the Simulator, and the device's clock and zone.
///
/// A Debug build launched with `-AIFixture <name>` runs on the fixtures instead: `FakeGateway(fixture: name)` (`name` names a
/// file in `AgentInboxFixtures/Resources`, `unpaired` runs `stream-basic` with no pairing, and `unopenable` has a store whose
/// protection can never be set, so that it never opens), keys in software and in memory, a store in memory, the clock frozen
/// at `-AIFixtureNow` and the zone fixed at `America/Los_Angeles`, so that the UI tests read the same times on any machine.
/// The fake gateway's holds take effect only when its time is advanced, which the frozen clock never does, so a hold in
/// fixture mode stays open to Undo.
@MainActor
enum AppPlatform {
    static func make() -> Platform {
        #if DEBUG
        if let fixture { return fixturePlatform(fixture) }
        #endif
        return Platform(
            secrets: KeychainSecretStore(), keyFactory: keyFactory,
            transport: { PinnedTransport(lan: $0.lan, wg: $0.wg, pin: $0.pin) }, badge: AppBadge(),
            protector: CompleteFileProtector(),
            storeDirectory: URL.applicationSupportDirectory.appending(path: "AgentInbox", directoryHint: .isDirectory),
            build: BuildInfo.report(bundle: .main), deviceName: UIDevice.current.name, model: modelIdentifier,
            os: UIDevice.current.systemVersion, platformName: platformName, env: env, biometryState: biometryState,
            now: { Date() }, timeZone: .current, sleep: { try await Task.sleep(for: $0) })
    }

    /// The probe pairing makes of hera's LAN listener (§13.1): `LocalNetworkProbe`, and in fixture mode one that answers
    /// `true` at once, since the fixtures' listeners are in process and a probe of their addresses could wait 10 s.
    static func localNetworkProbe() -> any LocalNetworkProbing {
        #if DEBUG
        if fixture != nil { return FixtureProbe() }
        #endif
        return LocalNetworkProbe()
    }

    #if targetEnvironment(simulator)
    private static let keyFactory: any KeyFactory = SoftwareKeyFactory()
    private static let env = GatewayEnv.dev
    #else
    private static let keyFactory: any KeyFactory = SecureEnclaveKeyFactory()
    private static let env = GatewayEnv.prod
    #endif

    /// `simulator`, `ipados` or `ios`, as pairing reports the platform (C6.2).
    private static var platformName: String {
        #if targetEnvironment(simulator)
        return "simulator"
        #else
        return UIDevice.current.userInterfaceIdiom == .pad ? "ipados" : "ios"
        #endif
    }

    /// The model identifier, such as `iPhone17,1`: the one the Simulator stands for, or the device's own.
    private static var modelIdentifier: String {
        #if targetEnvironment(simulator)
        if let simulated = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] { return simulated }
        #endif
        var system = utsname()
        uname(&system)
        return withUnsafeBytes(of: &system.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
    }

    /// Face ID's enrolment now (§13.3): `nil` while no face is enrolled.
    private static let biometryState: @Sendable () -> Data? = { LAContext().domainState.biometry.stateHash }

    #if DEBUG
    /// The fixture `-AIFixture` names, `nil` outside fixture mode.
    private static var fixture: String? {
        UserDefaults.standard.string(forKey: "AIFixture")
    }

    /// The fixture that runs without a pairing.
    private static let unpaired = "unpaired"
    /// The fixture whose store never opens, for the window's line (`Lines.storeCouldNotOpen`).
    private static let unopenable = "unopenable"

    private static func fixturePlatform(_ name: String) -> Platform {
        let frozen = UserDefaults.standard.string(forKey: "AIFixtureNow").flatMap(WireTime.init(string:))?.date ?? Date()
        let unopened = name == unopenable
        let gateway = FakeGateway(fixture: name == unpaired || unopened ? "stream-basic" : name, now: { frozen })
        let protector: any FileProtector = unopened ? Unprotectable() : CompleteFileProtector()
        let storeDirectory = unopened ? URL.temporaryDirectory.appending(path: "AgentInbox", directoryHint: .isDirectory) : nil
        return Platform(
            secrets: MemorySecretStore(), keyFactory: SoftwareKeyFactory(), transport: { _ in gateway }, badge: AppBadge(),
            protector: protector, storeDirectory: storeDirectory, build: BuildInfo.report(bundle: .main),
            deviceName: UIDevice.current.name, model: modelIdentifier, os: UIDevice.current.systemVersion,
            platformName: platformName, env: env, biometryState: biometryState, now: { frozen },
            timeZone: TimeZone(identifier: "America/Los_Angeles")!, sleep: { try await Task.sleep(for: $0) })
    }

    /// In fixture mode, stores the pairing `InboxAppTests` uses, with `app`'s environment, before `launched()` reads it;
    /// `unpaired` stores none. Launched with `-AIFixtureAlarm YES` as well, the store holds a standing alarm of a stranger
    /// answer in this device's name, which the fake gateway's empty audit never raises, so that a UI test sees the freshness
    /// line's `1 alarm` and the health view's alarms (ruling on F2).
    static func storeFixturePairing(in app: InboxApp) {
        guard let fixture, fixture != unpaired else { return }
        try? app.store.setMeta(.pairing, Pairing(
            gateway: "hera", env: app.platform.env, lan: HostPort(host: "192.168.1.10", port: 7443),
            wg: HostPort(host: "10.100.0.1", port: 7443), pin: String(repeating: "a", count: 64), deviceId: "7c1e2b9a40d3",
            name: "iPhone", keysEnrolled: true))
        if UserDefaults.standard.bool(forKey: "AIFixtureAlarm") {
            try? app.store.raise(.stranger(
                id: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", deviceName: "iPhone", at: WireTime(date: app.now())))
        }
    }
    #endif
}

#if DEBUG
/// The protection of the fixture `unopenable`, which can never be set: its store then opens nothing (§13.7).
private struct Unprotectable: FileProtector {
    struct Refused: Error {}

    func protect(directory: URL) throws {
        throw Refused()
    }
}

/// The fixtures' probe of the LAN listener, which reaches it at once.
private struct FixtureProbe: LocalNetworkProbing {
    func probe(_ endpoint: HostPort) async -> Bool {
        true
    }
}
#endif
