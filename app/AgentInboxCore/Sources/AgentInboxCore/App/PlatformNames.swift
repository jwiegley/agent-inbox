import Foundation

/// The names a build gives itself (C4.6, C6.2), decided from what it is so that `AppPlatform` only reads its compile-time
/// conditions: the platform pairing reports, the gateway the build pairs with, and on a Mac, whose Debug and Release builds
/// share a bundle id, the keychain service and the store directory of each environment.
public enum PlatformNames {
    /// `macos` for the Mac Catalyst build, `simulator` in the Simulator, else `ipados` on an iPad and `ios` on an iPhone, as
    /// pairing reports the platform (C6.2).
    public static func platformName(mac: Bool, simulator: Bool, pad: Bool) -> String {
        if mac { return "macos" }
        if simulator { return "simulator" }
        return pad ? "ipados" : "ios"
    }

    /// The gateway the build pairs with (C4.6): a Mac's Debug build the development gateway and its Release build
    /// production; the Simulator the development gateway and an iPhone or iPad production, in either configuration.
    public static func buildEnv(mac: Bool, simulator: Bool, debug: Bool) -> GatewayEnv {
        if mac { return debug ? .dev : .prod }
        return simulator ? .dev : .prod
    }

    /// The keychain service of the build's keys (C4.6): `agentinbox.keys.dev` for a Mac's Debug build, so that a Debug
    /// pairing never replaces the Release build's keys, and `agentinbox.keys` for every other build.
    public static func keychainService(env: GatewayEnv, mac: Bool) -> String {
        mac && env == .dev ? "agentinbox.keys.dev" : "agentinbox.keys"
    }

    /// The store's directory under Application Support (C4.6): `AgentInbox-dev` for a Mac's Debug build and `AgentInbox` for
    /// every other build.
    public static func storeDirectoryName(env: GatewayEnv, mac: Bool) -> String {
        mac && env == .dev ? "AgentInbox-dev" : "AgentInbox"
    }

    /// The OS version as pairing sends it (C6.2): major and minor, and the patch only when it is not 0, such as `26.2` or
    /// `26.4.1`.
    public static func osVersion(_ version: OperatingSystemVersion) -> String {
        let parts = [version.majorVersion, version.minorVersion] + (version.patchVersion == 0 ? [] : [version.patchVersion])
        return parts.map(String.init).joined(separator: ".")
    }
}
