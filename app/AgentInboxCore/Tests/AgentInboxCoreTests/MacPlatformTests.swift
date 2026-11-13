import Foundation
import Testing
@testable import AgentInboxCore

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

    @Test func theOSVersionReadsAsPairingSendsIt() {
        #expect(PlatformNames.osVersion(OperatingSystemVersion(majorVersion: 26, minorVersion: 2, patchVersion: 0)) == "26.2")
        #expect(PlatformNames.osVersion(OperatingSystemVersion(majorVersion: 26, minorVersion: 4, patchVersion: 1)) == "26.4.1")
    }
}
