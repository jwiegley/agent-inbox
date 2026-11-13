import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

/// The names a build gives itself (C4.6, C6.2): its platform and gateway, a Mac's keys and store by its environment, and the
/// OS version as pairing sends it.
@Suite struct MacPlatformTests {
    @Test func eachBuildNamesItsPlatformAndItsGateway() {
        #expect(PlatformNames.platformName(mac: true, simulator: false, pad: true) == "macos")
        #expect(PlatformNames.platformName(mac: false, simulator: true, pad: true) == "simulator")
        #expect(PlatformNames.platformName(mac: false, simulator: false, pad: true) == "ipados")
        #expect(PlatformNames.platformName(mac: false, simulator: false, pad: false) == "ios")
        #expect(PlatformNames.buildEnv(mac: true, simulator: false, debug: true) == .dev)
        #expect(PlatformNames.buildEnv(mac: true, simulator: false, debug: false) == .prod)
        #expect(PlatformNames.buildEnv(mac: false, simulator: true, debug: false) == .dev)
        #expect(PlatformNames.buildEnv(mac: false, simulator: false, debug: true) == .prod)
        #expect(PlatformNames.buildEnv(mac: false, simulator: false, debug: false) == .prod)
        #expect(PlatformNames.buildEnv(mac: false, simulator: true, debug: true) == .dev)
    }

    @Test func aMacDebugBuildNeverNamesTheReleaseBuildsKeysOrStore() {
        #expect(PlatformNames.keychainService(env: .dev, mac: true) == "agentinbox.keys.dev")
        #expect(PlatformNames.storeDirectoryName(env: .dev, mac: true) == "AgentInbox-dev")
        #expect(PlatformNames.keychainService(env: .prod, mac: true) == "agentinbox.keys")
        #expect(PlatformNames.storeDirectoryName(env: .prod, mac: true) == "AgentInbox")
        // An iPhone or iPad keeps its one service and directory, in either environment.
        #expect(PlatformNames.keychainService(env: .dev, mac: false) == "agentinbox.keys")
        #expect(PlatformNames.storeDirectoryName(env: .dev, mac: false) == "AgentInbox")
        #expect(PlatformNames.keychainService(env: .prod, mac: false) == "agentinbox.keys")
        #expect(PlatformNames.storeDirectoryName(env: .prod, mac: false) == "AgentInbox")
    }

    /// The Mac's two design rules that its settings carry (§13.13, C4.4): its Positron text goes after 600 s with no click or
    /// key press, and its `roster` key's guard is chosen each time one is made; an iPhone and an iPad never idle and keep Face
    /// ID's guard. Only the Mac's keychain items are the login keychain's.
    @Test func theMacsSettingsAreItsOwn() {
        #expect(PlatformNames.idlePurgeAfter(mac: true) == 600)
        #expect(PlatformNames.idlePurgeAfter(mac: false) == nil)
        #expect(PlatformNames.rosterGuardIsChosen(mac: true))
        #expect(!PlatformNames.rosterGuardIsChosen(mac: false))
        #expect(!PlatformNames.dataProtectionKeychain(mac: true))
        #expect(PlatformNames.dataProtectionKeychain(mac: false))
    }

    /// The platform's name is said in one place, and a Platform knows whether it is a Mac's.
    @Test func aMacIsKnownByItsPlatformsName() {
        #expect(PlatformNames.mac == "macos" && PlatformNames.platformName(mac: true, simulator: false, pad: true) == PlatformNames.mac)
        func platform(_ name: String) -> Platform {
            Platform(secrets: MemorySecretStore(), keyFactory: SoftwareKeyFactory(), transport: { _ in ScriptedTransport() },
                     badge: Recorder(), protector: NoProtection(), storeDirectory: nil,
                     build: BuildReport(commit: "dev", profileExpiresAt: nil), deviceName: "Mac", model: "Mac16,10", os: "26.2",
                     platformName: name, env: .dev, biometryState: { nil }, now: { Date() }, timeZone: .gmt, sleep: { _ in })
        }
        #expect(platform("macos").isMac && !platform("ipados").isMac && !platform("ios").isMac && !platform("simulator").isMac)
    }

    /// A Mac enrols under its own name, the host's without its local domain, and `Mac` when none can be read, never the
    /// `iPad` Catalyst reports; an iPhone or an iPad under the name the system gives it.
    @Test func aMacEnrolsUnderItsHostsName() {
        #expect(PlatformNames.deviceName(mac: true, hostName: "hera.local", systemName: "iPad") == "hera")
        #expect(PlatformNames.deviceName(mac: true, hostName: "hera", systemName: "iPad") == "hera")
        #expect(PlatformNames.deviceName(mac: true, hostName: "Johns-MacBook-Pro.lan", systemName: "iPad") == "Johns-MacBook-Pro")
        #expect(PlatformNames.deviceName(mac: true, hostName: nil, systemName: "iPad") == "Mac")
        #expect(PlatformNames.deviceName(mac: true, hostName: "", systemName: "iPad") == "Mac")
        #expect(PlatformNames.deviceName(mac: true, hostName: " .local", systemName: "iPad") == "Mac")
        #expect(PlatformNames.deviceName(mac: true, hostName: "localhost", systemName: "iPad") == "Mac")
        #expect(PlatformNames.deviceName(mac: false, hostName: "hera.local", systemName: "iPhone") == "iPhone")
    }

    /// A Mac window shows the three columns only as wide as they need, the sidebar's and the content column's least and a
    /// detail column to read an item in; narrower, the phone's stack, since Catalyst keeps a regular width class at every
    /// width (§11).
    @Test func aMacWindowNarrowerThanTheColumnsNeedShowsTheStack() {
        #expect(SplitColumns.sidebar == 180 && SplitColumns.content == 350 && SplitColumns.need == 850)
        #expect(SplitColumns.fit(width: 1280) && SplitColumns.fit(width: 850))
        #expect(!SplitColumns.fit(width: 849.5) && !SplitColumns.fit(width: 375))
    }

    /// A narrow window's stack never rests on an empty detail column, a screen with a Back button and nothing else: with the
    /// detail in front and no screen in it, the front goes back to the stream, whichever of the two changed last, the column
    /// in front, as when Back's pop is put back after the detail was emptied behind it, or the detail's screen, as when
    /// Review leaves it (§11). A detail that shows a screen stays in front, and an empty one behind the stream moves nothing.
    @Test func anEmptyDetailInFrontGivesTheStackBackToTheStream() {
        #expect(SplitColumns.frontGoesBackToTheStream(detailInFront: true, detailEmpty: true))
        #expect(!SplitColumns.frontGoesBackToTheStream(detailInFront: true, detailEmpty: false))
        #expect(!SplitColumns.frontGoesBackToTheStream(detailInFront: false, detailEmpty: true))
        #expect(!SplitColumns.frontGoesBackToTheStream(detailInFront: false, detailEmpty: false))
    }

    @Test func theOSVersionReadsAsPairingSendsIt() {
        #expect(PlatformNames.osVersion(OperatingSystemVersion(majorVersion: 26, minorVersion: 2, patchVersion: 0)) == "26.2")
        #expect(PlatformNames.osVersion(OperatingSystemVersion(majorVersion: 26, minorVersion: 4, patchVersion: 1)) == "26.4.1")
    }
}
