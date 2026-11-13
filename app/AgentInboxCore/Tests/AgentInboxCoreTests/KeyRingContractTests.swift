import Foundation
import Security
import Synchronization
import Testing
import AgentInboxCore

/// What `KeyRingTests` leaves open about the device's keys (§13.3, C4.4, CC-31): that the keys and their replacements outlive
/// the ring that made them, as they must across launches; what the ring keeps for each slot; that a first pairing takes both
/// first-launch keys; that `discard` empties both slots; that a store's failure or a damaged record is never taken for an
/// empty slot, so enrolled keys are never replaced by mistake; that `storage` is the factory's kind and a key of another kind
/// is refused; that concurrent first calls make one set of keys; and the raw values pairing sends.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@Suite struct KeyRingContractTests {
    func ring(_ store: any SecretStore, _ factory: any KeyFactory = SoftwareKeyFactory()) -> KeyRing {
        KeyRing(store: store, factory: factory)
    }

    func record(_ store: MemorySecretStore, _ account: String) throws -> [String: String] {
        let secret = try #require(try store.read(account))
        return try #require(try JSONSerialization.jsonObject(with: secret) as? [String: String])
    }

    @Test func keysOutliveTheirRing() throws {
        let store = MemorySecretStore()
        let made = try ring(store).current()
        let relaunched = try ring(store).current()
        #expect(relaunched.sig.publicKeyX963 == made.sig.publicKeyX963)
        #expect(relaunched.roster.publicKeyX963 == made.roster.publicKeyX963)
        #expect(made.sig.publicKeyX963 != made.roster.publicKeyX963)
    }

    @Test func aFirstPairingTakesBothFirstLaunchKeys() throws {
        let store = MemorySecretStore()
        let launched = try ring(store).current()
        let paired = try ring(store).keysForPairing(enrolledBefore: false)
        #expect(paired.sig.publicKeyX963 == launched.sig.publicKeyX963)
        #expect(paired.roster.publicKeyX963 == launched.roster.publicKeyX963)
    }

    @Test func replacementsOutliveTheirRing() throws {
        let store = MemorySecretStore()
        let first = try ring(store).current()
        let pairing = ring(store)
        let paired = try pairing.keysForPairing(enrolledBefore: true)
        try pairing.commitPairing()
        let afterPairing = try ring(store).current()
        #expect(paired.sig.publicKeyX963 != first.sig.publicKeyX963 && paired.roster.publicKeyX963 != first.roster.publicKeyX963)
        #expect(afterPairing.sig.publicKeyX963 == paired.sig.publicKeyX963)
        #expect(afterPairing.roster.publicKeyX963 == paired.roster.publicKeyX963)
        let rekeyed = try ring(store).keysForRekey()
        let afterRekey = try ring(store).current()
        #expect(rekeyed.sig.publicKeyX963 == paired.sig.publicKeyX963 && rekeyed.roster.publicKeyX963 != paired.roster.publicKeyX963)
        #expect(afterRekey.sig.publicKeyX963 == paired.sig.publicKeyX963)
        #expect(afterRekey.roster.publicKeyX963 == rekeyed.roster.publicKeyX963)
    }

    @Test func eachSlotIsOneJSONRecord() throws {
        let store = MemorySecretStore()
        let keys = try ring(store).current()
        for (slot, key) in [(KeySlot.sig, keys.sig), (.roster, keys.roster)] {
            let fields = try record(store, slot.rawValue)
            // amended for work/mac: the roster slot's roster_guard, which a SoftwareKeyFactory's roster key reads `biometry`
            #expect(fields.keys.sorted() == (slot == .roster ? ["persisted", "roster_guard", "storage"] : ["persisted", "storage"]))
            #expect(fields["roster_guard"] == (slot == .roster ? "biometry" : nil))
            #expect(fields["storage"] == "software")
            let scalar = try #require(Data(base64Encoded: fields["persisted"] ?? ""))
            #expect(scalar.count == 32)
            #expect(try SoftwareKeyFactory().restore(slot, from: scalar).publicKeyX963 == key.publicKeyX963)
        }
    }

    @Test func anEmptySlotIsFilledAlone() throws {
        let store = MemorySecretStore()
        let first = try ring(store).current()
        try store.delete("roster")
        let now = try ring(store).current()
        #expect(now.sig.publicKeyX963 == first.sig.publicKeyX963 && now.roster.publicKeyX963 != first.roster.publicKeyX963)
        #expect(try ring(store).current().roster.publicKeyX963 == now.roster.publicKeyX963)
    }

    @Test func discardEmptiesBothSlots() throws {
        let store = MemorySecretStore()
        let keys = ring(store)
        _ = try keys.current()
        try keys.discard()
        #expect(try store.read("sig") == nil)
        #expect(try store.read("roster") == nil)
        try keys.discard()
    }

    /// A store that refuses every read, as the keychain does while the device is locked (`errSecInteractionNotAllowed`), and
    /// counts the writes it is asked for.
    final class LockedStore: SecretStore {
        let writes = Mutex(0)
        func read(_ account: String) throws -> Data? {
            throw NSError(domain: NSOSStatusErrorDomain, code: Int(errSecInteractionNotAllowed))
        }
        func write(_ account: String, _ data: Data) throws { writes.withLock { $0 += 1 } }
        func delete(_ account: String) throws {}
    }

    @Test func aStoreThatFailsIsNotAnEmptyOne() throws {
        let store = LockedStore()
        let keys = ring(store)
        #expect(throws: (any Error).self) { try keys.current() }
        #expect(throws: (any Error).self) { try keys.keysForPairing(enrolledBefore: false) }
        #expect(throws: (any Error).self) { try keys.keysForRekey() }
        #expect(store.writes.withLock { $0 } == 0)
    }

    @Test func aDamagedRecordIsRefusedNotReplaced() throws {
        let store = MemorySecretStore()
        try store.write("sig", Data("not a record".utf8))
        #expect(throws: (any Error).self) { try ring(store).current() }
        #expect(try store.read("sig") == Data("not a record".utf8))
    }

    /// A factory that reports Secure Enclave keys and makes software ones, so that the ring's two kinds can be told apart
    /// without a Secure Enclave.
    struct EnclaveStandIn: KeyFactory {
        var storage: KeyStorageKind { .secureEnclave }
        func make(_ slot: KeySlot) throws -> (key: any SigningKey, persisted: Data) { try SoftwareKeyFactory().make(slot) }
        func restore(_ slot: KeySlot, from persisted: Data) throws -> any SigningKey {
            try SoftwareKeyFactory().restore(slot, from: persisted)
        }
    }

    @Test func storageIsTheFactorysAndAKeyOfAnotherKindIsRefused() throws {
        let store = MemorySecretStore()
        #expect(try ring(store, EnclaveStandIn()).current().storage == .secureEnclave)
        #expect(try record(store, "sig")["storage"] == "secure-enclave")
        #expect(try record(store, "roster")["storage"] == "secure-enclave")
        let kept = try store.read("sig")
        #expect(throws: (any Error).self) { try ring(store, SoftwareKeyFactory()).current() }
        #expect(try store.read("sig") == kept)
    }

    @Test func concurrentFirstCallsMakeOneSetOfKeys() async throws {
        let keys = ring(MemorySecretStore())
        let points = try await withThrowingTaskGroup(of: Data.self) { group in
            for _ in 0..<64 {
                group.addTask { try keys.current().sig.publicKeyX963 }
            }
            return try await group.reduce(into: Set<Data>()) { $0.insert($1) }
        }
        #expect(points == [try keys.current().sig.publicKeyX963])
    }

    @Test func rawValuesAreTheContractsSpelling() throws {
        #expect(KeySlot.sig.rawValue == "sig" && KeySlot.roster.rawValue == "roster")
        #expect(KeyStorageKind.secureEnclave.rawValue == "secure-enclave" && KeyStorageKind.software.rawValue == "software")
        #expect(String(decoding: try JSONEncoder().encode([KeyStorageKind.secureEnclave, .software]), as: UTF8.self)
                == #"["secure-enclave","software"]"#)
        #expect(SecureEnclaveKeyFactory().storage == .secureEnclave && SoftwareKeyFactory().storage == .software)
    }

    @Test func theAppCanBuildEveryPart() throws {
        // Each store can be built from outside the module: this holds by compiling, without `@testable` (M52).
        let _: [any SecretStore] = [KeychainSecretStore(), KeychainSecretStore(service: "agentinbox.keys"), MemorySecretStore()]
        let key = SoftwareSigningKey()
        let keys = DeviceKeys(sig: key, roster: key, storage: .software)
        #expect(keys.sig.publicKeyX963 == key.publicKeyX963 && keys.roster.publicKeyX963 == key.publicKeyX963)
        #expect(keys.storage == .software)
        #expect(!BiometryWatch.changed(saved: nil, current: nil))
    }
}
