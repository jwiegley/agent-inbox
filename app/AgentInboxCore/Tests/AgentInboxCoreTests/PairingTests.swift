import Foundation
import Security
import Testing
@testable import AgentInboxCore

@Suite struct PairingTests {
    static let pin = "2b985badf1bac8293f6b92e8c0acc1139bc5a5ecbbf97a6271dcf0d4f6c68af6"
    static let sigKey = "BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU"
    static let rosterKey = "BHzyexiNA09-ilI4AwS1GsPAiWnid_IbNaYLSPxHZpl4B3dVENuO0EApPZrGn3Qw27p9reY86YIpngS3nSJ4c9E"
    static let invite = "agentinbox://pair?v=1&env=prod&gw=hera&code=day6-mTEWr8OgGabwfPAjg&lan=192.168.1.10:7443&wg=10.100.0.1:7443&pin=\(pin)&exp=1794090305"
    let now = Date(timeIntervalSince1970: 1_794_090_005)

    func variant(_ from: String, _ to: String) -> URL { URL(string: Self.invite.replacingOccurrences(of: from, with: to))! }

    @Test func parsesTheInvite() throws {
        let i = try PairingInvite.parse(URL(string: Self.invite)!, now: now, buildEnv: .prod)
        #expect(i.code == "day6-mTEWr8OgGabwfPAjg" && i.gateway == "hera" && i.pin == Self.pin)
        #expect(i.lan == HostPort(host: "192.168.1.10", port: 7443) && i.wg == HostPort(host: "10.100.0.1", port: 7443))
    }
    @Test func refusesWhatItMust() {
        #expect(throws: PairingInviteError.wrongEnvironment(.prod)) { try PairingInvite.parse(URL(string: Self.invite)!, now: now, buildEnv: .dev) }
        #expect(throws: PairingInviteError.expired) { try PairingInvite.parse(URL(string: Self.invite)!, now: now.addingTimeInterval(301), buildEnv: .prod) }
        for url in [variant("v=1", "v=2"), variant("lan=192.168.1.10:7443", "lan=hera.local:7443"),
                    variant("pin=\(Self.pin)", "pin=\(Self.pin.dropLast())"), variant("code=day6-mTEWr8OgGabwfPAjg&", "")] {
            #expect(throws: (any Error).self) { try PairingInvite.parse(url, now: now, buildEnv: .prod) }
        }
    }
    @Test func pinFromPointAndKey() throws {
        let point = Data(hex: "045ecbe4d1a6330a44c8f7ef951d4bf165e6c6b721efada985fb41661bc6e7fd6c8734640c4998ff7e374b06ce1a64a2ecd82ab036384fb83d9a79b127a27d5032")!
        #expect(CertificatePin.pin(uncompressedPoint: point) == Self.pin)
        let attributes = [kSecAttrKeyType: kSecAttrKeyTypeECSECPrimeRandom, kSecAttrKeyClass: kSecAttrKeyClassPublic] as CFDictionary
        let key = try #require(SecKeyCreateWithData(point as CFData, attributes, nil))
        #expect(CertificatePin.pin(publicKey: key) == Self.pin)
    }
    @Test func comparisonCode() {
        let code = ComparisonCode.compute(code: "day6-mTEWr8OgGabwfPAjg", sigKey: Self.sigKey, rosterKey: Self.rosterKey, pin: Self.pin)
        #expect(code == "239620" && ComparisonCode.display(code) == "239 620")
    }
    @Test func deepLinks() {
        #expect(DeepLink.parse(URL(string: "agentinbox://item/2805c8d5d9dfcc11")!) == .item(tag: "2805c8d5d9dfcc11"))
        #expect(DeepLink.parse(URL(string: "agentinbox://stream")!) == .stream)
        for bad in ["agentinbox://item/2805c8d5d9dfcc1", "agentinbox://item/2805c8d5d9dfcc11?x=1", "https://example.com/"] {
            #expect(DeepLink.parse(URL(string: bad)!) == nil, "\(bad)")
        }
        #expect(DeepLink.parse(URL(string: Self.invite)!) == .pair(URL(string: Self.invite)!))
    }
    @Test func pairBody() {
        let body = PairBody(code: "day6-mTEWr8OgGabwfPAjg", name: "Simulator", platform: "simulator", model: "iPhone17,1", os: "26.4",
                            keyStorage: "software", sigKey: Self.sigKey, rosterKey: Self.rosterKey,
                            build: BuildReport(commit: "dev", profileExpiresAt: nil), rekey: nil)
        // amended for work/mac: C6.2's roster_guard
        #expect(String(decoding: CanonicalJSON.encode(body.json), as: UTF8.self) == #"{"build":{"commit":"dev","profile_expires_at":null},"code":"day6-mTEWr8OgGabwfPAjg","key_storage":"software","model":"iPhone17,1","name":"Simulator","os":"26.4","platform":"simulator","rekey":null,"roster_guard":"biometry","roster_key":"BHzyexiNA09-ilI4AwS1GsPAiWnid_IbNaYLSPxHZpl4B3dVENuO0EApPZrGn3Qw27p9reY86YIpngS3nSJ4c9E","sig_key":"BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU"}"#)
    }
}
