import CryptoKit
import Foundation
import Testing
@testable import AgentInboxCore

@Suite struct KeyRingTests {
    func ring() -> KeyRing { KeyRing(store: MemorySecretStore(), factory: SoftwareKeyFactory()) }

    @Test func firstLaunchKeysAreStable() throws {
        let r = ring(); let a = try r.current(); let b = try r.current()
        #expect(a.sig.publicKeyX963 == b.sig.publicKeyX963 && a.roster.publicKeyX963 == b.roster.publicKeyX963 && a.storage == .software)
    }
    @Test func firstPairingUsesFirstLaunchKeys() throws {
        let r = ring(); let a = try r.current()
        #expect(try r.keysForPairing(enrolledBefore: false).sig.publicKeyX963 == a.sig.publicKeyX963)
    }
    @Test func laterPairingReplacesBoth() throws {
        let r = ring(); let a = try r.current(); let p = try r.keysForPairing(enrolledBefore: true)
        #expect(p.sig.publicKeyX963 != a.sig.publicKeyX963 && p.roster.publicKeyX963 != a.roster.publicKeyX963)
        try r.commitPairing()
        #expect(try r.current().sig.publicKeyX963 == p.sig.publicKeyX963)
    }
    @Test func rekeyReplacesOnlyRoster() throws {
        let r = ring(); let a = try r.current(); let k = try r.keysForRekey()
        #expect(k.sig.publicKeyX963 == a.sig.publicKeyX963 && k.roster.publicKeyX963 != a.roster.publicKeyX963)
    }
    @Test func discardForgets() throws {
        let r = ring(); let a = try r.current(); try r.discard()
        #expect(try r.current().sig.publicKeyX963 != a.sig.publicKeyX963)
    }
    @Test func biometryWatch() {
        #expect(!BiometryWatch.changed(saved: nil, current: Data([1])))
        #expect(!BiometryWatch.changed(saved: Data([1]), current: Data([1])))
        #expect(BiometryWatch.changed(saved: Data([1]), current: Data([2])))
        #expect(BiometryWatch.changed(saved: Data([1]), current: nil))
    }
    @Test(.enabled(if: ProcessInfo.processInfo.environment["AI_SE_TESTS"] == "1"))
    func secureEnclaveSigns() async throws {
        let (key, _) = try SecureEnclaveKeyFactory().make(.sig)
        let raw = try await key.signature(for: Data("x".utf8))
        let pub = try P256.Signing.PublicKey(x963Representation: key.publicKeyX963)
        #expect(pub.isValidSignature(try P256.Signing.ECDSASignature(rawRepresentation: raw), for: Data("x".utf8)))
    }
}
