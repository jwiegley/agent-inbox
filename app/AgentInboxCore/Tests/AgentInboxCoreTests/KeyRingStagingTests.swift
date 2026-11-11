import Foundation
import Synchronization
import Testing
import AgentInboxCore

/// A later pairing makes fresh keys (CC-31), and they replace the enrolled ones only once hera has taken them.
/// `keysForPairing(enrolledBefore: true)` stages the fresh pair, and `current()` goes on giving the enrolled keys, which
/// still sign for the pairing hera knows. `commitPairing()` adopts the staged pair when the pairing reaches `.paired`, and
/// `discardPairing()` drops it when the pairing fails, so a failed re-pairing leaves the device answering as before.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@Suite struct KeyRingStagingTests {
    func points(_ keys: DeviceKeys) -> [Data] {
        [keys.sig.publicKeyX963, keys.roster.publicKeyX963]
    }

    @Test func aLaterPairingKeepsTheEnrolledKeysUntilItIsCommitted() throws {
        let store = MemorySecretStore()
        let ring = KeyRing(store: store, factory: SoftwareKeyFactory())
        let enrolled = try ring.current()
        let staged = try ring.keysForPairing(enrolledBefore: true)
        #expect(staged.sig.publicKeyX963 != enrolled.sig.publicKeyX963 && staged.roster.publicKeyX963 != enrolled.roster.publicKeyX963)
        #expect(staged.sig.publicKeyX963 != staged.roster.publicKeyX963 && staged.storage == .software)
        #expect(points(try ring.current()) == points(enrolled))
        // A relaunch before the commit finds the enrolled keys in the store.
        #expect(points(try KeyRing(store: store, factory: SoftwareKeyFactory()).current()) == points(enrolled))

        try ring.commitPairing()
        #expect(points(try ring.current()) == points(staged))
        #expect(points(try KeyRing(store: store, factory: SoftwareKeyFactory()).current()) == points(staged))
        // The pair is adopted once; a second commit has nothing left to adopt.
        try ring.commitPairing()
        #expect(points(try ring.current()) == points(staged))
    }

    @Test func aDiscardedPairingLeavesTheEnrolledKeys() throws {
        let store = MemorySecretStore()
        let ring = KeyRing(store: store, factory: SoftwareKeyFactory())
        let enrolled = try ring.current()
        let kept = try [store.read("sig"), store.read("roster")]
        let staged = try ring.keysForPairing(enrolledBefore: true)
        ring.discardPairing()
        #expect(points(try ring.current()) == points(enrolled))
        #expect(try [store.read("sig"), store.read("roster")] == kept)
        // Nothing is left for a commit to adopt, and a second discard has nothing to drop.
        try ring.commitPairing()
        ring.discardPairing()
        let now = try ring.current()
        #expect(points(now) == points(enrolled) && points(now) != points(staged))
    }

    @Test func eachPairingStartsAfreshSoNoCommitAdoptsAStalePair() throws {
        let ring = KeyRing(store: MemorySecretStore(), factory: SoftwareKeyFactory())
        _ = try ring.current()
        // A second later pairing replaces the pair the first one staged.
        let first = try ring.keysForPairing(enrolledBefore: true)
        let second = try ring.keysForPairing(enrolledBefore: true)
        #expect(first.sig.publicKeyX963 != second.sig.publicKeyX963 && first.roster.publicKeyX963 != second.roster.publicKeyX963)
        try ring.commitPairing()
        #expect(points(try ring.current()) == points(second))
        // A pairing with the enrolled keys drops a pair left staged, so its commit keeps the keys it enrolled.
        _ = try ring.keysForPairing(enrolledBefore: true)
        let held = try ring.keysForPairing(enrolledBefore: false)
        #expect(points(held) == points(second))
        try ring.commitPairing()
        #expect(points(try ring.current()) == points(second))
        // So does a rekey: its commit keeps the rekeyed roster beside the same sig.
        _ = try ring.keysForPairing(enrolledBefore: true)
        let rekeyed = try ring.keysForRekey()
        #expect(rekeyed.sig.publicKeyX963 == second.sig.publicKeyX963 && rekeyed.roster.publicKeyX963 != second.roster.publicKeyX963)
        try ring.commitPairing()
        #expect(points(try ring.current()) == points(rekeyed))
    }

    @Test func discardLeavesThePairingInFlight() throws {
        // A revocation of the old pairing discards the enrolled keys; the pairing in flight still commits its own.
        let ring = KeyRing(store: MemorySecretStore(), factory: SoftwareKeyFactory())
        _ = try ring.current()
        let staged = try ring.keysForPairing(enrolledBefore: true)
        try ring.discard()
        try ring.commitPairing()
        #expect(points(try ring.current()) == points(staged))
    }

    struct Refused: Error {}

    /// Makes a `sig` and refuses to make a `roster`, as a Secure Enclave does with no face enrolled.
    struct NoRoster: KeyFactory {
        var storage: KeyStorageKind { .software }
        func make(_ slot: KeySlot) throws -> (key: any SigningKey, persisted: Data) {
            guard slot == .sig else { throw Refused() }
            return try SoftwareKeyFactory().make(slot)
        }
        func restore(_ slot: KeySlot, from persisted: Data) throws -> any SigningKey {
            try SoftwareKeyFactory().restore(slot, from: persisted)
        }
    }

    @Test func aPairThatCannotBeMadeWritesAndStagesNothing() throws {
        let store = MemorySecretStore()
        let enrolled = try KeyRing(store: store, factory: SoftwareKeyFactory()).current()
        let kept = try [store.read("sig"), store.read("roster")]
        let ring = KeyRing(store: store, factory: NoRoster())
        #expect(throws: Refused.self) { try ring.keysForPairing(enrolledBefore: true) }
        #expect(try [store.read("sig"), store.read("roster")] == kept)
        try ring.commitPairing()
        #expect(points(try ring.current()) == points(enrolled))
    }

    /// A `MemorySecretStore` whose next write of one account fails, once it is armed with that account.
    final class FlakyStore: SecretStore {
        let secrets = MemorySecretStore()
        let failNextWriteOf = Mutex<String?>(nil)

        func read(_ account: String) throws -> Data? { try secrets.read(account) }

        func write(_ account: String, _ data: Data) throws {
            let fail = failNextWriteOf.withLock { armed in
                guard armed == account else { return false }
                armed = nil
                return true
            }
            if fail { throw Refused() }
            try secrets.write(account, data)
        }

        func delete(_ account: String) throws { try secrets.delete(account) }
    }

    @Test func aCommitThatFailsIsFinishedByTheNext() throws {
        let store = FlakyStore()
        let ring = KeyRing(store: store, factory: SoftwareKeyFactory())
        let enrolled = try ring.current()
        let staged = try ring.keysForPairing(enrolledBefore: true)
        // `sig` is written first, so when its write fails nothing has changed.
        store.failNextWriteOf.withLock { $0 = "sig" }
        #expect(throws: Refused.self) { try ring.commitPairing() }
        #expect(points(try ring.current()) == points(enrolled))
        // When `roster` fails after it, the enrolled `sig` is written back (M6): the ring, the store and a relaunch all find the
        // enrolled pair between the failed commit and the next.
        let enrolledSig = try store.read("sig")
        store.failNextWriteOf.withLock { $0 = "roster" }
        #expect(throws: Refused.self) { try ring.commitPairing() }
        #expect(points(try ring.current()) == points(enrolled))
        #expect(try store.read("sig") == enrolledSig)
        #expect(points(try KeyRing(store: store, factory: SoftwareKeyFactory()).current()) == points(enrolled))
        // The pair stays staged, and the next commit finishes the job.
        try ring.commitPairing()
        #expect(points(try ring.current()) == points(staged))
        #expect(points(try KeyRing(store: store, factory: SoftwareKeyFactory()).current()) == points(staged))
    }
}
