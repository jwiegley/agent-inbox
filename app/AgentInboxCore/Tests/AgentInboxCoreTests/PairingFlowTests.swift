import Foundation
import Testing
@testable import AgentInboxCore
import AgentInboxFixtures

struct Granted: LocalNetworkProbing { func probe(_ endpoint: HostPort) async -> Bool { true } }

@MainActor @Suite struct PairingFlowTests {
    let pin = "2b985badf1bac8293f6b92e8c0acc1139bc5a5ecbbf97a6271dcf0d4f6c68af6"
    func invite(_ env: String) -> URL { URL(string: "agentinbox://pair?v=1&env=\(env)&gw=hera&code=day6-mTEWr8OgGabwfPAjg&lan=192.168.1.10:7444&wg=10.100.0.1:7444&pin=\(pin)&exp=1794090305")! }
    func flow(_ fake: FakeGateway, env: GatewayEnv, biometry: Data? = nil) throws -> PairingFlow {
        let p = Platform(secrets: MemorySecretStore(), keyFactory: SoftwareKeyFactory(), transport: { _ in fake }, badge: Recorder(), protector: NoProtection(),
                         storeDirectory: nil, build: BuildReport(commit: "dev", profileExpiresAt: nil), deviceName: "Simulator", model: "iPhone17,1", os: "26.4",
                         platformName: "simulator", env: env, biometryState: { biometry }, now: { Date(timeIntervalSince1970: 1_794_090_005) }, timeZone: .gmt,
                         sleep: { _ in })
        return PairingFlow(app: try InboxApp(platform: p), probe: Granted())
    }

    @Test func pairsThenWaitsForHera() async throws {
        let fake = FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) }); let f = try flow(fake, env: .dev)
        await f.handle(invite("dev"))
        guard case .confirm(let code) = f.step else { Issue.record("\(f.step)"); return }
        #expect(code.count == 7 && code.dropFirst(3).first == " ")
        let body = try JSONSerialization.jsonObject(with: fake.requests.last!.body) as! [String: Any]
        #expect(body["platform"] as? String == "simulator" && body["key_storage"] as? String == "software" && body["rekey"] is NSNull)
        #expect(body["roster_guard"] as? String == "biometry")
        let waiting = Task { await f.awaitConfirmation() }
        try await Task.sleep(for: .milliseconds(100)); fake.confirmPairing(); await waiting.value
        #expect(f.step == .paired)
    }
    @Test func refusesTheOtherEnvironment() async throws {
        let f = try flow(FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) }), env: .dev)
        await f.handle(invite("prod")); #expect(f.step == .failed(line: "Pair the Simulator with the development gateway."))
    }
    @Test func codesThatDifferStop() async throws {
        let fake = FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) })
        fake.script("POST", "/v1/pair", status: 202, json: #"{"device_id": "7c1e2b9a40d3", "state": "pending", "awaiting": ["terminal"], "comparison_code": "000000", "gateway": "hera", "env": "dev"}"#)
        let f = try flow(fake, env: .dev); await f.handle(invite("dev"))
        #expect(f.step == .failed(line: "Pairing failed: codes differ"))
    }
    @Test func savesTheBiometryStateWithThePairing() async throws {
        let f = try flow(FakeGateway(now: { Date(timeIntervalSince1970: 1_794_090_005) }), env: .dev, biometry: Data([1, 2]))
        await f.handle(invite("dev"))
        #expect(try f.app.store.meta(.faceIDState, as: Data.self) == Data([1, 2]))
    }
}
