import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

/// A Mac's pairing (C6.1, C4.6): by a link opened or pasted, its Debug build the development gateway's and its Release build
/// production's.
@MainActor @Suite struct MacPairingTests {
    let pin = "2b985badf1bac8293f6b92e8c0acc1139bc5a5ecbbf97a6271dcf0d4f6c68af6"
    /// The link `env`'s gateway prints: the development gateway's listens on this Mac's loopback, production's on hera's
    /// private addresses, since a production link naming the loopback is malformed (`HostPort.isAnAddressHeraCanHave`).
    func link(_ env: String) -> String {
        let (lan, wg) = env == "dev" ? ("127.0.0.1:7445", "127.0.0.1:7445") : ("192.168.1.10:7443", "10.100.0.1:7443")
        return "agentinbox://pair?v=1&env=\(env)&gw=hera&code=day6-mTEWr8OgGabwfPAjg&lan=\(lan)&wg=\(wg)&pin=\(pin)&exp=1794090305"
    }

    /// A Mac's flow over `fake`, run by `InboxApp.open(_:)` as the app's is; its sleep ends `awaitConfirmation()` after its
    /// first poll instead of polling a frozen clock for ever.
    func flow(_ fake: FakeGateway, env: GatewayEnv, platformName: String, keyFactory: any KeyFactory = SoftwareKeyFactory()) throws -> PairingFlow {
        let p = Platform(secrets: MemorySecretStore(), keyFactory: keyFactory, transport: { _ in fake }, badge: Recorder(), protector: NoProtection(),
                         storeDirectory: nil, build: BuildReport(commit: "dev", profileExpiresAt: nil), deviceName: "Mac", model: "Mac16,10", os: "26.2",
                         platformName: platformName, env: env, biometryState: { nil }, now: { Date(timeIntervalSince1970: 1_794_090_005) }, timeZone: .gmt,
                         sleep: { _ in throw CancellationError() })
        let a = try InboxApp(platform: p)
        let f = PairingFlow(app: a, probe: Granted())
        a.pairingFlow = f
        return f
    }

    @Test func aPastedLinkIsTrimmedAndOtherTextIsNoPairingLink() {
        let l = link("dev")
        #expect(DeepLink.pastedPairingLink("  \(l)\n") == URL(string: l))
        #expect(DeepLink.pastedPairingLink("\t\(l)\r\n") == URL(string: l))
        #expect(DeepLink.pastedPairingLink("agentinbox://stream") == nil)
        #expect(DeepLink.pastedPairingLink("") == nil)
        #expect(DeepLink.pastedPairingLink("hera% agent-inbox --env dev pair --name Mac\n\(l)") == nil)
        #expect(DeepLink.pastedPairingLink(String(l.prefix(60)) + "\n" + String(l.dropFirst(60))) == nil)
    }
    @Test func pastedTextThatIsNoLinkSaysSo() async throws {
        let f = try flow(FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) }), env: .dev, platformName: "macos")
        await f.pasted("hello")
        #expect(f.step == .failed(line: "Not a pairing link."))
    }
    @Test func aPastedLinkPairsAsAnOpenedOneDoes() async throws {
        let fake = FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) })
        let f = try flow(fake, env: .dev, platformName: "macos")
        await f.pasted(" \(link("dev"))\n")
        // `InboxApp.open` ran `handle` and then one poll of `awaitConfirmation`, which FakeGateway answers `device_pending`.
        #expect(f.step == .waiting(line: "Confirm the code on hera.") && f.comparisonCode != nil)
        let pair = try #require(fake.requests.first { $0.path == "/v1/pair" })
        let body = try JSONSerialization.jsonObject(with: pair.body) as! [String: Any]
        #expect(body["platform"] as? String == "macos")
    }
    @Test func aMacDebugBuildRefusesAProductionCode() async throws {
        let f = try flow(FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) }), env: .dev, platformName: "macos")
        await f.handle(URL(string: link("prod"))!)
        #expect(f.step == .failed(line: "This code is for production: pair the Mac's Release build."))
    }
    @Test func aMacReleaseBuildRefusesADevelopmentCode() async throws {
        let f = try flow(FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) }), env: .prod, platformName: "macos")
        await f.handle(URL(string: link("dev"))!)
        #expect(f.step == .failed(line: "This code is for the development gateway."))
    }
    @Test func theMacsLinesAreTheContractsRows() {
        #expect(Lines.pasteHint == "Paste the pairing link from agent-inbox pair on hera.")
        #expect(Lines.paste == "Paste" && Lines.notAPairingLink == "Not a pairing link.")
    }
}
