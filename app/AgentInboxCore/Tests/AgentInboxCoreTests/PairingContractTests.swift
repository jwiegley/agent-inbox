import CryptoKit
import Foundation
import Security
import Testing
import AgentInboxCore

/// What `PairingTests` leaves open about C6, C0.1 and C7: that every field of the invite is checked and named when refused,
/// in C6.1's order; each listener's one spelling; what the parser ignores and decodes; the invite's `env` and `exp`; the
/// environment before the expiry, and the expiry's edge; that the pin is the SPKI hash of any P-256 key and that no other key
/// has one; the comparison code's leading zeros; the spellings C7.2's pattern refuses; a rekey's body; and that a pairing reads
/// back as it was kept.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@Suite struct PairingContractTests {
    // Vector P1 (C12), written out again so that this suite stands alone.
    static let pin = "2b985badf1bac8293f6b92e8c0acc1139bc5a5ecbbf97a6271dcf0d4f6c68af6"
    static let point = Data(hex: "045ecbe4d1a6330a44c8f7ef951d4bf165e6c6b721efada985fb41661bc6e7fd6c8734640c4998ff7e374b06ce1a64a2ecd82ab036384fb83d9a79b127a27d5032")!
    static let sigKey = "BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU"
    static let rosterKey = "BHzyexiNA09-ilI4AwS1GsPAiWnid_IbNaYLSPxHZpl4B3dVENuO0EApPZrGn3Qw27p9reY86YIpngS3nSJ4c9E"
    static let invite = "agentinbox://pair?v=1&env=prod&gw=hera&code=day6-mTEWr8OgGabwfPAjg&lan=192.168.1.10:7443&wg=10.100.0.1:7443&pin=\(pin)&exp=1794090305"
    static let now = Date(timeIntervalSince1970: 1_794_090_005)

    func parse(_ link: String, now: Date = Self.now, buildEnv: GatewayEnv = .prod) throws -> PairingInvite {
        try PairingInvite.parse(try #require(URL(string: link)), now: now, buildEnv: buildEnv)
    }

    /// The invite with each `from` replaced by its `to`; each `from` must be in it.
    func invite(_ changes: (String, String)...) -> String {
        changes.reduce(Self.invite) { link, change in
            #expect(link.contains(change.0), "\(change.0)")
            return link.replacingOccurrences(of: change.0, with: change.1)
        }
    }

    @Test func refusesEachFieldByName() {
        let lan = "lan=192.168.1.10:7443"
        let cases: [(from: String, to: String, field: String)] = [
            ("v=1&", "", "v"), ("v=1", "v=01", "v"), ("v=1", "v=", "v"), ("v=1", "v", "v"),
            ("env=prod", "env=staging", "env"), ("env=prod", "env=PROD", "env"), ("env=prod&", "", "env"),
            ("gw=hera", "gw=", "gw"), ("gw=hera&", "", "gw"),
            ("code=day6-mTEWr8OgGabwfPAjg", "code=day6-mTEWr8OgGabwfPAj", "code"),
            ("code=day6-mTEWr8OgGabwfPAjg", "code=day6-mTEWr8OgGabwfPAjgA", "code"),
            ("code=day6-mTEWr8OgGabwfPAjg", "code=day6+mTEWr8OgGabwfPAjg", "code"),
            ("code=day6-mTEWr8OgGabwfPAjg", "code=day6-mTEWr8OgGabwfPAj%3D", "code"),
            (lan, "lan=192.168.1.256:7443", "lan"), (lan, "lan=192.168.01.10:7443", "lan"), (lan, "lan=192.168.1:7443", "lan"),
            (lan, "lan=192.168.1.10.1:7443", "lan"), (lan, "lan=192.168.1.-1:7443", "lan"), (lan, "lan=192.168.1.10", "lan"),
            (lan, "lan=192.168.1.10:", "lan"), (lan, "lan=192.168.1.10:0", "lan"), (lan, "lan=192.168.1.10:65536", "lan"),
            (lan, "lan=192.168.1.10:07443", "lan"), (lan, "lan=192.168.1.10:+7443", "lan"), (lan, "lan=192.168.1.10:7443:1", "lan"),
            (lan, "lan=%5B::1%5D:7443", "lan"),
            ("wg=10.100.0.1:7443", "wg=10.100.0.1", "wg"), ("wg=10.100.0.1:7443", "wg=10.100.0.01:7443", "wg"),
            ("wg=10.100.0.1:7443&", "", "wg"),
            ("pin=\(Self.pin)", "pin=\(Self.pin.uppercased())", "pin"), ("pin=\(Self.pin)", "pin=\(Self.pin)0", "pin"),
            ("pin=\(Self.pin)", "pin=\(Self.pin.dropLast(2))", "pin"), ("&pin=\(Self.pin)", "", "pin"),
            ("exp=1794090305", "exp=+1794090305", "exp"), ("exp=1794090305", "exp=01794090305", "exp"),
            ("exp=1794090305", "exp=1794090305.0", "exp"), ("exp=1794090305", "exp=-1", "exp"), ("exp=1794090305", "exp=", "exp"),
            ("exp=1794090305", "exp=99999999999999999999", "exp"), ("&exp=1794090305", "", "exp"),
        ]
        for c in cases {
            #expect(throws: PairingInviteError.malformed(c.field), "\(c.to)") { try parse(invite((c.from, c.to))) }
        }
    }

    @Test func namesTheFirstBadFieldInC61sOrder() throws {
        let order = ["v", "env", "gw", "code", "lan", "wg", "pin", "exp"]
        let good = ["v": "1", "env": "prod", "gw": "hera", "code": "day6-mTEWr8OgGabwfPAjg", "lan": "192.168.1.10:7443",
                    "wg": "10.100.0.1:7443", "pin": Self.pin, "exp": "1794090305"]
        var fields = ["v": "2", "env": "x", "gw": "", "code": "x", "lan": "x", "wg": "x", "pin": "x", "exp": "x"]
        // The link lists the fields backwards, so only the parser's own order can name them in C6.1's.
        func link() -> String { "agentinbox://pair?" + order.reversed().map { "\($0)=\(fields[$0]!)" }.joined(separator: "&") }
        for name in order {
            #expect(throws: PairingInviteError.malformed(name)) { try parse(link()) }
            fields[name] = good[name]
        }
        #expect(try parse(link()) == parse(Self.invite))
    }

    @Test func refusesARepeatedFieldAndAnyOtherLink() {
        #expect(throws: PairingInviteError.malformed("pin")) { try parse(Self.invite + "&pin=\(Self.pin)") }
        #expect(throws: PairingInviteError.malformed("v")) { try parse(Self.invite + "&v=1") }
        let query = Self.invite.dropFirst("agentinbox://pair".count)
        for start in ["agentinbox://pair/", "agentinbox://user@pair", "agentinbox://pair:7443", "agentinbox://Pair", "agentinbox:pair",
                      "agentinbox://pairs", "https://hera/pair"] {
            #expect(throws: PairingInviteError.malformed("url"), "\(start)") { try parse(start + query) }
        }
        #expect(throws: PairingInviteError.malformed("url")) { try parse("agentinbox://stream") }
    }

    @Test func readsTheDevelopmentGatewaysCode() throws {
        let link = "agentinbox://pair?v=1&env=dev&gw=hera&code=day6-mTEWr8OgGabwfPAjg&lan=192.168.1.20:7444&wg=10.6.0.1:7444"
            + "&pin=\(Self.pin)&exp=1794090300"
        let i = try parse(link, buildEnv: .dev)
        #expect(i.env == .dev && i.gateway == "hera" && i.code == "day6-mTEWr8OgGabwfPAjg" && i.expires == 1_794_090_300)
        #expect(i.pin == Self.pin && i.lan == HostPort(host: "192.168.1.20", port: 7444) && i.wg == HostPort(host: "10.6.0.1", port: 7444))
        #expect(throws: PairingInviteError.wrongEnvironment(.dev)) { try parse(link, buildEnv: .prod) }
    }

    @Test func takesTheFieldsInAnyOrderPercentDecodedAndIgnoresOthers() throws {
        let backwards = "agentinbox://pair?exp=1794090305&x=1&pin=\(Self.pin)&wg=10.100.0.1:7443&lan=192.168.1.10:7443"
            + "&code=day6%2DmTEWr8OgGabwfPAjg&gw=hera&env=prod&v=1&lan6=x"
        #expect(try parse(backwards) == parse(Self.invite))
        #expect(try parse(invite(("gw=hera", "gw=h%C3%A9ra%20one"))).gateway == "h\u{E9}ra one")
    }

    /// The re-review of slice B: `gw` is drawn as data on one line under the different-gateway warning, so a name that would
    /// break or bend that line, a control character (a newline among them), a line or paragraph separator, or a format
    /// character such as a bidirectional override, or one longer than 64 characters, is malformed. Any other name is kept as
    /// sent, spaces and letters beyond ASCII included.
    @Test func theGatewaysNameIsOneShortLine() throws {
        for bad in ["hera%0AThis%20is%20your%20usual%20gateway", "hera%0D", "he%09ra", "hera%00", "hera%7F", "hera%C2%85",
                    "hera%E2%80%A8", "hera%E2%80%A9", "hera%E2%80%AE", "hera%E2%81%A6x", String(repeating: "h", count: 65)] {
            #expect(throws: PairingInviteError.malformed("gw"), "\(bad)") { try parse(invite(("gw=hera", "gw=\(bad)"))) }
        }
        let longest = String(repeating: "h", count: 64)
        #expect(try parse(invite(("gw=hera", "gw=\(longest)"))).gateway == longest)
        #expect(try parse(invite(("gw=hera", "gw=hera%20two.local"))).gateway == "hera two.local")
    }

    @Test func listenersAtTheEdgesOfTheirRanges() throws {
        // F7 changes this test: 255.255.255.255 and 0.0.0.0, which it took before, are no address hera can have.
        let i = try parse(invite(("lan=192.168.1.10:7443", "lan=192.168.255.255:65535"), ("wg=10.100.0.1:7443", "wg=10.0.0.0:1")))
        #expect(i.lan == HostPort(host: "192.168.255.255", port: 65_535) && i.wg == HostPort(host: "10.0.0.0", port: 1))
    }

    /// A listener is taken only at an address hera can have, since the gateway is never reachable from the internet (§13.1;
    /// F7): in 10/8, 172.16/12, 192.168/16 or 100.64/10, and in 127/8 for the development gateway alone. Any other is
    /// refused as malformed, `pair_code_invalid`'s line, for either listener.
    @Test func listenersAreOnlyAtAddressesHeraCanHave() throws {
        let taken = ["10.0.0.0", "10.255.255.255", "172.16.0.0", "172.31.255.255", "192.168.0.0", "192.168.255.255",
                     "100.64.0.0", "100.127.255.255"]
        let refused = ["9.255.255.255", "11.0.0.0", "172.15.255.255", "172.32.0.0", "192.167.255.255", "192.169.0.0",
                       "100.63.255.255", "100.128.0.0", "8.8.8.8", "203.0.113.9", "169.254.1.1", "0.0.0.0", "255.255.255.255",
                       "224.0.0.1", "128.0.0.1", "126.255.255.255"]
        for address in taken {
            #expect(try parse(invite(("lan=192.168.1.10", "lan=\(address)"))).lan.host == address, "\(address)")
            #expect(try parse(invite(("wg=10.100.0.1", "wg=\(address)"))).wg.host == address, "\(address)")
        }
        for address in refused + ["127.0.0.1", "127.255.255.255"] {
            #expect(throws: PairingInviteError.malformed("lan"), "\(address)") { try parse(invite(("lan=192.168.1.10", "lan=\(address)"))) }
            #expect(throws: PairingInviteError.malformed("wg"), "\(address)") { try parse(invite(("wg=10.100.0.1", "wg=\(address)"))) }
        }
        // The development gateway listens on this Mac's loopback, as its `env=dev` link says.
        let dev = Self.invite.replacingOccurrences(of: "env=prod", with: "env=dev")
        for address in ["127.0.0.1", "127.0.0.2", "127.255.255.255"] {
            let link = dev.replacingOccurrences(of: "lan=192.168.1.10", with: "lan=\(address)")
                .replacingOccurrences(of: "wg=10.100.0.1", with: "wg=\(address)")
            let i = try parse(link, buildEnv: .dev)
            #expect(i.lan.host == address && i.wg.host == address, "\(address)")
        }
        for address in refused {
            #expect(throws: PairingInviteError.malformed("lan"), "\(address)") {
                try parse(dev.replacingOccurrences(of: "lan=192.168.1.10", with: "lan=\(address)"), buildEnv: .dev)
            }
        }
    }

    @Test func theEnvironmentComesAfterTheFieldsAndBeforeTheExpiry() {
        #expect(throws: PairingInviteError.wrongEnvironment(.prod)) {
            try parse(Self.invite, now: Self.now.addingTimeInterval(301), buildEnv: .dev)
        }
        #expect(throws: PairingInviteError.malformed("pin")) { try parse(invite(("pin=\(Self.pin)", "pin=x")), buildEnv: .dev) }
    }

    @Test func theCodeExpiresAtExp() throws {
        let exp = Date(timeIntervalSince1970: 1_794_090_305)
        #expect(throws: PairingInviteError.expired) { try parse(Self.invite, now: exp) }
        #expect(try parse(Self.invite, now: exp.addingTimeInterval(-0.001)).expires == 1_794_090_305)
    }

    @Test func thePinIsTheSPKIHashOfAP256Key() throws {
        #expect(CertificatePin.spkiPrefix.hex == "3059301306072a8648ce3d020106082a8648ce3d030107034200")
        // P1's leaf is the key of scalar 3, and its SPKI is CryptoKit's DER (C0.1).
        #expect(try SoftwareSigningKey(rawScalar: Data(repeating: 0, count: 31) + Data([3])).publicKeyX963 == Self.point)
        #expect(try P256.Signing.PublicKey(x963Representation: Self.point).derRepresentation == CertificatePin.spkiPrefix + Self.point)
        for _ in 0..<8 {
            let key = P256.Signing.PrivateKey().publicKey
            #expect(CertificatePin.pin(uncompressedPoint: key.x963Representation) == SHA256.hash(data: key.derRepresentation).hex)
        }
    }

    @Test func onlyAP256PublicKeyHasAPin() throws {
        /// The pin of the key Security makes from `data`.
        func pin(_ data: Data, _ type: CFString, _ keyClass: CFString) throws -> String? {
            let attributes = [kSecAttrKeyType: type, kSecAttrKeyClass: keyClass] as CFDictionary
            return CertificatePin.pin(publicKey: try #require(SecKeyCreateWithData(data as CFData, attributes, nil)))
        }
        let key = P256.Signing.PrivateKey()
        let point = key.publicKey.x963Representation
        #expect(try pin(point, kSecAttrKeyTypeECSECPrimeRandom, kSecAttrKeyClassPublic) == CertificatePin.pin(uncompressedPoint: point))
        #expect(try pin(key.x963Representation, kSecAttrKeyTypeECSECPrimeRandom, kSecAttrKeyClassPrivate) == nil)
        let p384 = P384.Signing.PrivateKey().publicKey.x963Representation
        #expect(try pin(p384, kSecAttrKeyTypeECSECPrimeRandom, kSecAttrKeyClassPublic) == nil)
        // An RSA key whose PKCS#1 export is 65 bytes, as long as a P-256 point: a 448-bit modulus and the exponent 65537.
        let pkcs1 = Data([0x30, 0x3F, 0x02, 0x38, 0x7F] + [UInt8](repeating: 0xA5, count: 54) + [0x01, 0x02, 0x03, 0x01, 0x00, 0x01])
        #expect(pkcs1.count == 65)
        #expect(try pin(pkcs1, kSecAttrKeyTypeRSA, kSecAttrKeyClassPublic) == nil)
    }

    @Test func theComparisonCodeKeepsItsLeadingZeros() {
        // Found by a search over codes of the gateway's shape, run in Python on C6.3's recipe.
        let code = ComparisonCode.compute(code: "day6-mTEWr8OgGabwfPABs", sigKey: Self.sigKey, rosterKey: Self.rosterKey, pin: Self.pin)
        #expect(code == "000153" && ComparisonCode.display(code) == "000 153")
    }

    @Test func deepLinksTakeNoOtherSpelling() throws {
        let others = [
            "agentinbox://item/2805C8D5D9DFCC11", "agentinbox://item/2805c8d5d9dfcc111", "agentinbox://item/g805c8d5d9dfcc11",
            "agentinbox://item/2805c8d5d9dfcc11/", "agentinbox://item/2805c8d5d9dfcc11#top", "agentinbox://item/2805c8d5d9dfcc11/more",
            "agentinbox://item/", "agentinbox://item", "agentinbox://items/2805c8d5d9dfcc11", "agentinbox://user@item/2805c8d5d9dfcc11",
            "agentinbox://stream/", "agentinbox://stream?x=1", "agentinbox://stream#top", "AGENTINBOX://stream", "agentinbox://Stream",
            "agentinbox:stream", "agentinboxx://stream", "agentinbox://pair", "agentinbox://pair/?v=1", "agentinbox://Pair?v=1",
        ]
        for other in others {
            #expect(DeepLink.parse(try #require(URL(string: other))) == nil, "\(other)")
        }
        // Every pairing link goes to pairing, which refuses a bad one with its line.
        for link in ["agentinbox://pair?", "agentinbox://pair?v=2"] {
            let url = try #require(URL(string: link))
            #expect(DeepLink.parse(url) == .pair(url))
        }
    }

    @Test func aRekeysBodyNamesTheDeviceAndTheProfile() {
        let build = BuildReport(commit: "0123456789abcdef0123456789abcdef01234567", profileExpiresAt: WireTime(millis: 1_794_694_805_311))
        let body = PairBody(code: "day6-mTEWr8OgGabwfPAjg", name: "iPhone", platform: "ios", model: "iPhone17,1", os: "26.2",
                            keyStorage: "secure-enclave", sigKey: Self.sigKey, rosterKey: Self.rosterKey, build: build,
                            rekey: "7c1e2b9a40d3")
        // amended for work/mac: C6.2's roster_guard
        #expect(String(decoding: CanonicalJSON.encode(body.json), as: UTF8.self) == #"{"build":{"commit":"0123456789abcdef0123456789abcdef01234567","profile_expires_at":"2026-11-14T22:20:05.311Z"},"code":"day6-mTEWr8OgGabwfPAjg","key_storage":"secure-enclave","model":"iPhone17,1","name":"iPhone","os":"26.2","platform":"ios","rekey":"7c1e2b9a40d3","roster_guard":"biometry","roster_key":"BHzyexiNA09-ilI4AwS1GsPAiWnid_IbNaYLSPxHZpl4B3dVENuO0EApPZrGn3Qw27p9reY86YIpngS3nSJ4c9E","sig_key":"BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU"}"#)
    }

    @Test func thePairingAndTheInviteReadBackAsKept() throws {
        let pairing = Pairing(gateway: "hera", env: .dev, lan: HostPort(host: "192.168.1.10", port: 7444),
                              wg: HostPort(host: "10.100.0.1", port: 7444), pin: Self.pin, deviceId: "7c1e2b9a40d3", name: "Simulator",
                              keysEnrolled: true)
        let invite = try parse(Self.invite)
        for (encoder, decoder) in [(JSONEncoder(), JSONDecoder()), (WireCoding.encoder, WireCoding.decoder)] {
            #expect(try decoder.decode(Pairing.self, from: encoder.encode(pairing)) == pairing)
            #expect(try decoder.decode(PairingInvite.self, from: encoder.encode(invite)) == invite)
        }
        #expect(GatewayEnv(rawValue: "prod") == .prod && GatewayEnv(rawValue: "dev") == .dev)
    }
}
