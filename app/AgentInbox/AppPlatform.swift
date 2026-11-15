import AgentInboxCore
import Foundation
import LocalAuthentication
import UIKit
#if DEBUG
import AgentInboxFixtures
#endif

/// The `Platform` the app runs on (§3.3, §11, §13.1, §13.3, §13.7): the keychain (on a Mac the login keychain, C4.4), the
/// Secure Enclave on a device and a Mac and software keys in the Simulator, the pinned transport, the badge, the store under
/// Application Support with complete protection, the build's own report, `prod` on a device and `dev` in the Simulator, a
/// Mac's Debug build `dev` and its Release build `prod`, each with its own keychain service and store directory (C4.6), the
/// idle purge of Positron text after 600 s on a Mac and none on an iPhone or an iPad (§13.13, C1.6), and the device's clock
/// and zone.
///
/// A Debug build launched with `-AIFixture <name>` runs on the fixtures instead: `FakeGateway(fixture: name)` (`name` names a
/// file in `AgentInboxFixtures/Resources`, `unpaired` runs `stream-basic` with no pairing, and `unopenable` has a store whose
/// protection can never be set, so that it never opens), keys in software and in memory, a store in memory, the clock frozen
/// at `-AIFixtureNow` and the zone fixed at `America/Los_Angeles`, so that the UI tests read the same times on any machine.
/// The fake gateway's holds take effect only when its time is advanced, which the frozen clock never does, so a hold in
/// fixture mode stays open to Undo. Launched with `-AIFixtureTicks YES` as well, the fake's engine ticks while the app's
/// clock stays frozen (`tick(_:from:)`), so that a hold falls due and what hera's next tick brings after it shows.
@MainActor
enum AppPlatform {
    static func make() -> Platform {
        #if DEBUG
        if let fixture { return fixturePlatform(fixture) }
        #endif
        return Platform(
            secrets: KeychainSecretStore(
                service: PlatformNames.keychainService(env: env, mac: mac),
                dataProtection: PlatformNames.dataProtectionKeychain(mac: mac)),
            keyFactory: keyFactory,
            transport: { PinnedTransport(lan: $0.lan, wg: $0.wg, pin: $0.pin) }, badge: AppBadge(),
            protector: CompleteFileProtector(),
            storeDirectory: URL.applicationSupportDirectory.appending(
                path: PlatformNames.storeDirectoryName(env: env, mac: mac), directoryHint: .isDirectory),
            build: BuildInfo.report(bundle: .main), deviceName: deviceName, model: modelIdentifier,
            os: osVersion, platformName: platformName, env: env, biometryState: biometryState,
            companionState: companionState, idlePurgeAfter: idlePurgeAfter, now: { Date() }, timeZone: .current,
            sleep: { try await Task.sleep(for: $0) })
    }

    /// The probe pairing makes of hera's LAN listener (§13.1): `LocalNetworkProbe`, and in fixture mode one that answers
    /// `true` at once, since the fixtures' listeners are in process and a probe of their addresses could wait 10 s.
    static func localNetworkProbe() -> any LocalNetworkProbing {
        #if DEBUG
        if fixture != nil { return FixtureProbe() }
        #endif
        return LocalNetworkProbe()
    }

    #if targetEnvironment(macCatalyst)
    private static let mac = true
    #else
    private static let mac = false
    #endif

    /// How long a Mac stays in front with no click or key press before its Positron text goes; an iPhone and an iPad never
    /// idle (§13.13, C1.6).
    private static let idlePurgeAfter = PlatformNames.idlePurgeAfter(mac: mac)

    /// The name the device enrols under (C6.2): a Mac's host name without its local domain, else the system's name for the
    /// device.
    private static var deviceName: String {
        PlatformNames.deviceName(mac: mac, hostName: mac ? hostName : nil, systemName: UIDevice.current.name)
    }

    /// The host's name as the kernel keeps it, such as `hera.local`, `nil` when it cannot be read.
    private static var hostName: String? {
        var bytes = [CChar](repeating: 0, count: 256)
        guard gethostname(&bytes, bytes.count) == 0 else { return nil }
        return String(decoding: bytes.prefix { $0 != 0 }.map(UInt8.init(bitPattern:)), as: UTF8.self)
    }

    #if targetEnvironment(simulator)
    private static let simulator = true
    private static let keyFactory: any KeyFactory = SoftwareKeyFactory()
    #else
    private static let simulator = false
    /// The keys in the Secure Enclave. A Mac's `roster` key's guard is chosen each time one is made (C4.4): Touch ID, else
    /// Apple Watch approval where the Mac offers it, else the login password, so that a launch made while the Watch was away
    /// fixes the weaker guard for no key made later; an iPhone's and an iPad's is Face ID's.
    private static let keyFactory: any KeyFactory = PlatformNames.rosterGuardIsChosen(mac: mac)
        ? SecureEnclaveKeyFactory(choosingRosterGuard: {
            RosterGuardChoice.choose(offered: RosterGuardChoice.policyAvailable, canMake: RosterGuardChoice.canMake)
        })
        : SecureEnclaveKeyFactory()
    #endif

    #if DEBUG
    private static let debug = true
    #else
    private static let debug = false
    #endif

    /// The build's gateway (C4.6): `dev` in the Simulator and in a Mac's Debug build, `prod` on a device and in a Mac's
    /// Release build.
    private static let env = PlatformNames.buildEnv(mac: mac, simulator: simulator, debug: debug)

    /// `macos`, `simulator`, `ipados` or `ios`, as pairing reports the platform (C6.2).
    private static var platformName: String {
        PlatformNames.platformName(mac: mac, simulator: simulator, pad: UIDevice.current.userInterfaceIdiom == .pad)
    }

    /// The OS version as pairing reports it (C6.2): a Mac's macOS version, which `UIDevice` does not give under Catalyst, or
    /// the device's or the Simulator's iOS version.
    private static var osVersion: String {
        #if targetEnvironment(macCatalyst)
        return PlatformNames.osVersion(ProcessInfo.processInfo.operatingSystemVersion)
        #else
        return UIDevice.current.systemVersion
        #endif
    }

    /// The model identifier, such as `iPhone17,1`: the one the Simulator stands for, a Mac's `hw.model`, such as `Mac16,10`
    /// (C6.2), or the device's own.
    private static var modelIdentifier: String {
        #if targetEnvironment(simulator)
        if let simulated = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] { return simulated }
        #elseif targetEnvironment(macCatalyst)
        if let model = hardwareModel { return model }
        #endif
        var system = utsname()
        uname(&system)
        return withUnsafeBytes(of: &system.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
    }

    #if targetEnvironment(macCatalyst)
    /// The Mac's `hw.model`, `nil` if `sysctlbyname` cannot read it.
    private static var hardwareModel: String? {
        var size = 0
        guard sysctlbyname("hw.model", nil, &size, nil, 0) == 0, size > 0 else { return nil }
        var bytes = [UInt8](repeating: 0, count: size)
        guard sysctlbyname("hw.model", &bytes, &size, nil, 0) == 0 else { return nil }
        return String(decoding: bytes.prefix { $0 != 0 }, as: UTF8.self)
    }
    #endif

    /// Face ID's enrolment now, or a Mac's Touch ID's (§13.3): `nil` while no face or finger is enrolled.
    private static let biometryState: @Sendable () -> Data? = { LAContext().domainState.biometry.stateHash }

    #if targetEnvironment(macCatalyst)
    /// A Mac's paired companions now (C4.4), whose change from those saved at pairing stops the roster's acts under Apple
    /// Watch approval, since it invalidates no key: `nil` without one.
    private static let companionState: @Sendable () -> Data? = { LAContext().domainState.companion.stateHash }
    #else
    /// An iPhone or an iPad has no companion guard.
    private static let companionState: @Sendable () -> Data? = { nil }
    #endif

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
        if UserDefaults.standard.bool(forKey: "AIFixtureTicks") { tick(gateway, from: frozen) }
        let protector: any FileProtector = unopened ? Unprotectable() : CompleteFileProtector()
        let storeDirectory = unopened ? URL.temporaryDirectory.appending(path: "AgentInbox", directoryHint: .isDirectory) : nil
        return Platform(
            secrets: MemorySecretStore(), keyFactory: SoftwareKeyFactory(), transport: { _ in gateway }, badge: AppBadge(),
            protector: protector, storeDirectory: storeDirectory, build: BuildInfo.report(bundle: .main),
            deviceName: deviceName, model: modelIdentifier, os: osVersion,
            platformName: platformName, env: env, biometryState: biometryState, idlePurgeAfter: idlePurgeAfter, now: { frozen },
            timeZone: TimeZone(identifier: "America/Los_Angeles")!, sleep: { try await Task.sleep(for: $0) })
    }

    /// Has `gateway`'s engine tick four times a second for as long as the app runs, its time moved on from `frozen` by
    /// what has passed since the launch (`FakeGateway.advance(to:)`): a hold falls due after its own length, and the
    /// tick after it brings what hera's would, as a steward applying the answer typed into its session (`✓ Applied`).
    /// The app's own clock and the fake's `now` stay at `frozen`, so every time a screen composes reads as without it,
    /// and a strip's outcome stays until the next one replaces it.
    private static func tick(_ gateway: FakeGateway, from frozen: Date) {
        let launched = ContinuousClock.now
        Task.detached {
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(250))
                let passed = ContinuousClock.now - launched
                gateway.advance(to: frozen.addingTimeInterval(Double(passed.components.seconds)
                                                              + Double(passed.components.attoseconds) / 1e18))
            }
        }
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
