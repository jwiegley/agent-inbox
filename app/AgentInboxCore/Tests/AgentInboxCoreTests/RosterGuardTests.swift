import Foundation
import LocalAuthentication
import Testing
@testable import AgentInboxCore

@Suite struct RosterGuardTests {
    @Test func eachGuardHasItsFlags() {
        #expect(RosterGuardChoice.flags(.biometry) == [.privateKeyUsage, .biometryCurrentSet])
        #expect(RosterGuardChoice.flags(.companion) == [.privateKeyUsage, .companion])
        #expect(RosterGuardChoice.flags(.userPresence) == [.privateKeyUsage, .userPresence])
        #expect(RosterGuard.userPresence.rawValue == "user-presence")
    }
    @Test func theChoiceTakesTheFirstGuardThatCanBeMade() {
        #expect(RosterGuardChoice.choose { _ in true } == .biometry)
        #expect(RosterGuardChoice.choose { $0 != .biometry } == .companion)
        #expect(RosterGuardChoice.choose { $0 == .userPresence } == .userPresence)
        #expect(RosterGuardChoice.choose { _ in false } == .userPresence)
    }
    @Test func aPairedWatchIsOfferedWhetherOrNotItIsNear() {
        #expect(RosterGuardChoice.companionOffered(paired: true, evaluationError: .companionNotAvailable))  // off the wrist
        #expect(RosterGuardChoice.companionOffered(paired: true, evaluationError: nil))
        #expect(RosterGuardChoice.companionOffered(paired: false, evaluationError: nil))
        #expect(!RosterGuardChoice.companionOffered(paired: false, evaluationError: .companionNotAvailable)) // no Watch at all
        #expect(!RosterGuardChoice.companionOffered(paired: false, evaluationError: .passcodeNotSet))
    }
    @Test func theRingKeepsTheGuardItsRosterKeyWasMadeUnder() throws {
        let store = MemorySecretStore()
        #expect(try KeyRing(store: store, factory: GuardedSoftware(rosterGuard: .companion)).current().rosterGuard == .companion)
        // Read back by a factory of another guard, the kept key keeps its own.
        #expect(try KeyRing(store: store, factory: GuardedSoftware(rosterGuard: .userPresence)).current().rosterGuard == .companion)
        #expect(try KeyRing(store: store, factory: GuardedSoftware(rosterGuard: .userPresence)).keysForPairing(enrolledBefore: true).rosterGuard == .userPresence)
    }
    @Test func aSlotKeptBeforeTheGuardReadsAsBiometry() throws {
        let store = MemorySecretStore()
        _ = try KeyRing(store: store, factory: GuardedSoftware(rosterGuard: .companion)).current()
        var record = try JSONSerialization.jsonObject(with: try #require(try store.read("roster"))) as! [String: Any]
        #expect(record["roster_guard"] as? String == "companion")      // the field is written, under this name
        record.removeValue(forKey: "roster_guard")
        try store.write("roster", JSONSerialization.data(withJSONObject: record))
        #expect(try KeyRing(store: store, factory: GuardedSoftware(rosterGuard: .companion)).current().rosterGuard == .biometry)
    }
    @Test func eachGuardNamesItsChange() {
        #expect(Lines.rosterGuardChanged(.biometry, mac: false) == "Face ID changed: re-pair to approve or revoke devices")
        #expect(Lines.rosterGuardChanged(.biometry, mac: true) == "Touch ID changed: re-pair to approve or revoke devices")
        #expect(Lines.rosterGuardChanged(.companion, mac: true) == "Apple Watch changed: re-pair to approve or revoke devices")
        #expect(Lines.rosterGuardChanged(.userPresence, mac: true) == nil)
    }
    /// The probe (ruling 11): on hera, which guards LocalAuthentication offers and which a Secure Enclave key can be made with.
    /// Each key is CryptoKit's, kept in no keychain, and dropped at once; nothing is signed, so nothing asks John.
    /// At most one key is made in a run: the guards are tried once each, in `order`, and the trying stops at the first key
    /// made, so a guard after the chosen one prints `made=untried`.
    @Test(.enabled(if: ProcessInfo.processInfo.environment["AI_SE_TESTS"] == "1"))
    func rosterGuardProbe() {
        var made: [RosterGuard: Bool] = [:]
        let chosen = RosterGuardChoice.choose { g in
            let m = RosterGuardChoice.canMake(g)
            made[g] = m
            return m
        }
        for g in RosterGuardChoice.order {
            let m = made[g].map { String($0) } ?? "untried"
            print("roster-guard-probe \(g.rawValue) policy=\(RosterGuardChoice.policyAvailable(g)) made=\(m)")
        }
        #if os(macOS)
        print("roster-guard-probe companions-paired=\(!LAContext().domainState.companion.availableCompanionTypes.isEmpty)")
        #endif
        print("roster-guard-probe chosen=\(chosen.rawValue)")
    }
}

/// Software keys that say they carry `rosterGuard`, for the tests of a guard kept, declared and watched.
struct GuardedSoftware: KeyFactory {
    let rosterGuard: RosterGuard
    var storage: KeyStorageKind { .software }
    func make(_ slot: KeySlot) throws -> (key: any SigningKey, persisted: Data) { try SoftwareKeyFactory().make(slot) }
    func restore(_ slot: KeySlot, from persisted: Data) throws -> any SigningKey { try SoftwareKeyFactory().restore(slot, from: persisted) }
}
