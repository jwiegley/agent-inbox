/// A device on the gateway's roster (C6.5): in every sync, in `roster` events and in the approve and revoke answers.
public struct Device: Codable, Hashable, Sendable {
    public var deviceId: String
    public var name: String
    /// `ios`, `ipados`, `macos` or `simulator`.
    public var platform: String
    /// `secure-enclave` or `software`.
    public var keyStorage: String
    /// What guards the device's roster key (C4.4, C6.2): `biometry`, `companion` or `user-presence`; `nil` from a gateway
    /// that sends none, which reads as `biometry`.
    public var rosterGuard: String?
    public var state: DeviceState
    /// `terminal` and `device`, whichever approvals are still missing; `[]` once active.
    public var awaiting: [String]
    public var pairedAt: WireTime?
    public var revokedAt: WireTime?
    /// `terminal`, or `device:<id>`.
    public var approvedBy: String?
    /// SHA-256 of the signing key's 65 bytes, 64 lowercase hex.
    public var sigKeySha256: String
    /// SHA-256 of the roster key's 65 bytes, 64 lowercase hex.
    public var rosterKeySha256: String
    /// What the device last reported, or `nil`.
    public var build: BuildReport?

    public init(
        deviceId: String, name: String, platform: String, keyStorage: String, state: DeviceState, awaiting: [String],
        pairedAt: WireTime?, revokedAt: WireTime?, approvedBy: String?, sigKeySha256: String, rosterKeySha256: String,
        build: BuildReport?, rosterGuard: String? = nil
    ) {
        self.deviceId = deviceId
        self.name = name
        self.platform = platform
        self.keyStorage = keyStorage
        self.rosterGuard = rosterGuard
        self.state = state
        self.awaiting = awaiting
        self.pairedAt = pairedAt
        self.revokedAt = revokedAt
        self.approvedBy = approvedBy
        self.sigKeySha256 = sigKeySha256
        self.rosterKeySha256 = rosterKeySha256
        self.build = build
    }
}

extension Device {
    /// Whether the device waits for another device's approval and for nothing else: it is pending and `awaiting` is exactly
    /// `["device"]`, which is when hera takes `POST /v1/devices/{id}/approve` (C6.4, C6.5); while the terminal is still
    /// awaited hera refuses it with 409 `not_pending`. The roster offers Approve for such a device alone (M53).
    public var awaitsADevicesApproval: Bool {
        state == .pending && awaiting == ["device"]
    }

    /// The guard of the device's roster key (C4.4, C6.5): `biometry` when the gateway sends none, or a value this build does
    /// not know, which the gateway refuses at pairing (C6.2).
    public var rosterGuardKind: RosterGuard {
        rosterGuard.flatMap(RosterGuard.init(rawValue:)) ?? .biometry
    }

    /// The title of the confirmation Approve asks first (C11.7): `Lines.loginPasswordOnly` for a device whose roster key the
    /// login password alone guards, and `nil`, no confirmation, for any other.
    public var approvalConfirmation: String? {
        rosterGuardKind == .userPresence ? Lines.loginPasswordOnly : nil
    }
}

/// The build a device runs, as it reports it (C6.5 `build`, C9.4): in the pairing request, in the roster, and as the
/// `build` and `profile_expires` of every sync.
public struct BuildReport: Codable, Hashable, Sendable {
    /// The 40 hex of the commit the build was made from, or `dev` for a Simulator or development build.
    public var commit: String
    /// The embedded profile's expiry; `nil` in the Simulator, which has none.
    public var profileExpiresAt: WireTime?

    public init(commit: String, profileExpiresAt: WireTime?) {
        self.commit = commit
        self.profileExpiresAt = profileExpiresAt
    }
}
