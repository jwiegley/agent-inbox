import Foundation

/// The gateway a pairing code comes from, and the one a build pairs with (C4.6, CC-32): `dev`, the development gateway, which
/// takes the Simulator and software keys, or `prod`. A Simulator build pairs only with `dev`, a device build only with `prod`.
public enum GatewayEnv: String, Codable, Sendable {
    case prod, dev
}

/// One of the gateway's two listeners (C0.1, C6.1): a dotted-quad IPv4 address, such as `192.168.1.10`, and a port, both as
/// the pairing QR code gives them.
public struct HostPort: Codable, Hashable, Sendable {
    public let host: String
    public let port: Int

    public init(host: String, port: Int) {
        self.host = host
        self.port = port
    }
}

/// The pairing QR code's link, read and checked (C6.1, CC-29):
/// `agentinbox://pair?v=1&env=prod&gw=hera&code=<22>&lan=<ipv4>:<port>&wg=<ipv4>:<port>&pin=<64 hex>&exp=<unix seconds>`.
public struct PairingInvite: Codable, Equatable, Sendable {
    /// `env`: the gateway that issued the code.
    public let env: GatewayEnv
    /// `gw`: the gateway's name, shown on the phone.
    public let gateway: String
    /// `code`: the one-time code, 128 bits as 22 base64url characters. It goes into the pairing body and the comparison code.
    public let code: String
    /// `lan`: the listener on the home LAN, which the app tries first (§13.1).
    public let lan: HostPort
    /// `wg`: the listener on the WireGuard network.
    public let wg: HostPort
    /// `pin`: the leaf certificate's pin, 64 lowercase hex (`CertificatePin`).
    public let pin: String
    /// `exp`: when the code expires, in Unix seconds.
    public let expires: Int64

    /// The invite `url` carries, for a build that pairs with `buildEnv` (a Simulator build `dev`, a device build `prod`), at
    /// `now`.
    ///
    /// Each of C6.1's fields appears exactly once: `v` is `1`; `env` is `prod` or `dev`; `gw` is one short line
    /// (`isOneLine(_:)`); `code` is 22 base64url characters; `lan` and `wg` are each `<ipv4>:<port>`, four octets from 0 to
    /// 255 and a port from 1 to 65535, at an address hera can have, since the gateway is never reachable from the internet
    /// (§13.1; F7): in 10/8, 172.16/12, 192.168/16 or 100.64/10, or, for `env` `dev`, the development gateway on this Mac,
    /// 127/8; `pin` is 64 lowercase hex; `exp` is a number of seconds. Numbers are decimal, as the gateway writes them: no
    /// sign, and no leading zero, so each listener has one spelling (some address parsers read `010` as octal). Values are
    /// read percent-decoded, and fields C6.1 does not name are ignored, as unknown JSON keys are (C0.2).
    ///
    /// Throws `malformed` with the name of the first field, in C6.1's order, that is missing, repeated or out of its form, or
    /// with `url` when the link does not start `agentinbox://pair?`; then `wrongEnvironment` with the invite's `env` when it is
    /// not `buildEnv`; then `expired` unless `exp` is later than `now`. The environment comes before the expiry because a fresh
    /// code would not cure it.
    public static func parse(_ url: URL, now: Date, buildEnv: GatewayEnv) throws -> PairingInvite {
        guard case .pair = DeepLink.parse(url), let components = URLComponents(url: url, resolvingAgainstBaseURL: true) else {
            throw PairingInviteError.malformed("url")
        }
        let fields = Dictionary(grouping: components.queryItems ?? [], by: \.name)

        /// The field `name` as `read` takes it, when the link holds that field once and `read` takes its value.
        func field<Value>(_ name: String, _ read: (String) -> Value?) throws -> Value {
            guard let items = fields[name], items.count == 1, let text = items[0].value, let value = read(text) else {
                throw PairingInviteError.malformed(name)
            }
            return value
        }

        _ = try field("v") { $0 == "1" ? $0 : nil }
        let env = try field("env", GatewayEnv.init(rawValue:))
        let gateway = try field("gw") { isOneLine($0) ? $0 : nil }
        let code = try field("code") { text in text.wholeMatch(of: /[A-Za-z0-9_-]{22}/) == nil ? nil : text }
        func listener(_ text: String) -> HostPort? {
            HostPort(listener: text).flatMap { $0.isAnAddressHeraCanHave(env: env) ? $0 : nil }
        }
        let lan = try field("lan", listener)
        let wg = try field("wg", listener)
        let pin = try field("pin") { Data(hex: $0)?.count == 32 ? $0 : nil }
        let expires = try field("exp") { decimal($0[...]) }
        guard env == buildEnv else { throw PairingInviteError.wrongEnvironment(env) }
        guard Date(timeIntervalSince1970: TimeInterval(expires)) > now else { throw PairingInviteError.expired }
        return PairingInvite(env: env, gateway: gateway, code: code, lan: lan, wg: wg, pin: pin, expires: expires)
    }

    /// Whether `name`, a link's `gw`, is a name the device draws as data on one line under `Lines.differentGateway`: not
    /// empty, at most 64 Unicode scalars, and none of them a control character (a newline among them), a line or paragraph
    /// separator, or a format character, such as a bidirectional override, that would break or bend the line, so that a
    /// link cannot add lines of its own under the device's warning (the re-review of slice B). The gateway's configuration
    /// constrains its name no further (`gateway.toml`'s `name`).
    static func isOneLine(_ name: String) -> Bool {
        let scalars = name.unicodeScalars
        return !scalars.isEmpty && scalars.count <= 64 && !scalars.contains { scalar in
            switch scalar.properties.generalCategory {
            case .control, .format, .lineSeparator, .paragraphSeparator: true
            default: false
            }
        }
    }
}

/// Why `PairingInvite.parse` refuses a link.
public enum PairingInviteError: Error, Equatable {
    /// The link is not C6.1's. The value names the field that is missing, repeated or out of its form (`v`, `env`, `gw`,
    /// `code`, `lan`, `wg`, `pin` or `exp`), or is `url` when the link does not start `agentinbox://pair?`.
    case malformed(String)
    /// The code is for the other gateway (C4.6). The value is the invite's `env`.
    case wrongEnvironment(GatewayEnv)
    /// `exp` is not later than now.
    case expired
}

/// `POST /v1/pair` (C6.2): the device and its two public keys, for the code the QR code gave. The request is signed with the
/// new `sig` under `pair:<sig_key>`, or under `<device>.sig` for a rekey (C4.4, C6.4).
public struct PairBody: JSONBody, Equatable {
    /// The invite's one-time code.
    public var code: String
    /// The device's name, as the roster shows it.
    public var name: String
    /// `ios`, `ipados`, `macos` or `simulator`.
    public var platform: String
    /// The model identifier, such as `iPhone17,1`.
    public var model: String
    /// The system version, such as `26.4`.
    public var os: String
    /// `secure-enclave` or `software` (C4.6).
    public var keyStorage: String
    /// What guards the `roster` key (C4.4): `biometry`, `companion` or `user-presence` (`RosterGuard`).
    public var rosterGuard: String
    /// The `sig` key's uncompressed P-256 point in base64url without padding, 87 characters.
    public var sigKey: String
    /// The `roster` key's point, in the same form.
    public var rosterKey: String
    /// The build the device runs (C9.4).
    public var build: BuildReport
    /// For a rekey after a Face ID change, the device's own id (C6.4); `nil` for a pairing.
    public var rekey: String?

    public init(
        code: String, name: String, platform: String, model: String, os: String, keyStorage: String,
        rosterGuard: String = "biometry", sigKey: String, rosterKey: String, build: BuildReport, rekey: String?
    ) {
        self.code = code
        self.name = name
        self.platform = platform
        self.model = model
        self.os = os
        self.keyStorage = keyStorage
        self.rosterGuard = rosterGuard
        self.sigKey = sigKey
        self.rosterKey = rosterKey
        self.build = build
        self.rekey = rekey
    }

    public var json: JSONValue {
        .object([
            "code": .string(code),
            "name": .string(name),
            "platform": .string(platform),
            "model": .string(model),
            "os": .string(os),
            "key_storage": .string(keyStorage),
            "roster_guard": .string(rosterGuard),
            "sig_key": .string(sigKey),
            "roster_key": .string(rosterKey),
            "build": .object([
                "commit": .string(build.commit),
                "profile_expires_at": build.profileExpiresAt.map { JSONValue.string($0.string) } ?? .null,
            ]),
            "rekey": rekey.map(JSONValue.string) ?? .null,
        ])
    }
}

/// The pairing the device keeps once hera has taken its keys (C6.2), in the store's meta: which gateway, where it listens, the
/// one certificate the app accepts from it, and the id it gave the device.
public struct Pairing: Codable, Equatable, Sendable {
    /// The gateway's name, the invite's `gw`.
    public let gateway: String
    public let env: GatewayEnv
    public let lan: HostPort
    public let wg: HostPort
    /// The leaf certificate's pin, 64 lowercase hex: the only certificate the app accepts on either listener (§13.1).
    public let pin: String
    /// The id the gateway gave the device, 12 lowercase hex (C0.5).
    public let deviceId: String
    /// The device's name, as the pairing body sent it.
    public let name: String
    /// Whether the key ring's keys have been sent in a pairing, so that the next pairing takes fresh ones (CC-31; the
    /// `enrolledBefore` of `KeyRing.keysForPairing`).
    public let keysEnrolled: Bool

    public init(
        gateway: String, env: GatewayEnv, lan: HostPort, wg: HostPort, pin: String, deviceId: String, name: String, keysEnrolled: Bool
    ) {
        self.gateway = gateway
        self.env = env
        self.lan = lan
        self.wg = wg
        self.pin = pin
        self.deviceId = deviceId
        self.name = name
        self.keysEnrolled = keysEnrolled
    }
}

extension HostPort {
    /// The listener `text` names as `<ipv4>:<port>`, in C6.1's form as `PairingInvite.parse` states it; `nil` for anything
    /// else, a host name or an IPv6 address among them.
    fileprivate init?(listener text: String) {
        let parts = text.split(separator: ":", omittingEmptySubsequences: false)
        guard parts.count == 2 else { return nil }
        let octets = parts[0].split(separator: ".", omittingEmptySubsequences: false)
        guard octets.count == 4, octets.allSatisfy({ decimal($0).map { $0 <= 255 } ?? false }),
              let port = decimal(parts[1]), (1...65_535).contains(port)
        else { return nil }
        self.init(host: String(parts[0]), port: Int(port))
    }
}

extension HostPort {
    /// Whether the listener is at an address hera can have (§13.1; F7): a private network's, 10/8, 172.16/12 or 192.168/16,
    /// or the shared address space a tunnel may take its addresses from, 100.64/10; and, for the development gateway
    /// (`env` `dev`), the loopback, 127/8, where it listens on this Mac. `host` is a dotted quad, as `init(listener:)` reads
    /// it.
    fileprivate func isAnAddressHeraCanHave(env: GatewayEnv) -> Bool {
        let octets = host.split(separator: ".").compactMap { Int($0) }
        guard octets.count == 4 else { return false }
        switch (octets[0], octets[1]) {
        case (10, _): return true
        case (172, 16...31): return true
        case (192, 168): return true
        case (100, 64...127): return true
        case (127, _): return env == .dev
        default: return false
        }
    }
}

/// The number `text` writes in decimal as the gateway writes one: ASCII digits, no sign, and no leading zero unless the number
/// is 0. `nil` for any other text, or a number too large for an `Int64`.
private func decimal(_ text: Substring) -> Int64? {
    guard text.wholeMatch(of: /0|[1-9][0-9]*/) != nil else { return nil }
    return Int64(text)
}
