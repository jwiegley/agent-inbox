import Foundation
import LocalAuthentication
import Synchronization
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
        let all: (RosterGuard) -> Bool = { _ in true }
        #expect(RosterGuardChoice.choose(offered: all, canMake: all) == .biometry)
        #expect(RosterGuardChoice.choose(offered: { $0 != .biometry }, canMake: all) == .companion)
        #expect(RosterGuardChoice.choose(offered: { $0 == .userPresence }, canMake: all) == .userPresence)
        #expect(RosterGuardChoice.choose(offered: { $0 != .biometry }, canMake: { $0 == .userPresence }) == .userPresence)
        #expect(RosterGuardChoice.choose(offered: { $0 != .biometry }, canMake: { _ in false }) == .userPresence)
    }
    /// A Mac with Touch ID enrolled is offered it whatever the evaluation says at the moment, locked out, the lid closed or
    /// the keyboard asleep or away, and keeps it though the Secure Enclave cannot make its key now: the key's making then
    /// stops the pairing (`TouchIDUnavailable`) rather than fall to a weaker guard. A Mac with none enrolled still falls
    /// through.
    @Test func touchIDEnrolledIsNeverPassedOverForAWeakerGuard() {
        for error in [LAError.Code.biometryLockout, .biometryNotAvailable, .biometryDisconnected] {
            #expect(RosterGuardChoice.biometryOffered(enrolled: true, evaluationError: error))
        }
        #expect(RosterGuardChoice.biometryOffered(enrolled: true, evaluationError: nil))
        #expect(!RosterGuardChoice.biometryOffered(enrolled: false, evaluationError: .biometryNotEnrolled))
        #expect(!RosterGuardChoice.biometryOffered(enrolled: false, evaluationError: .biometryNotAvailable))
        let lockedOut: (RosterGuard) -> Bool = {
            $0 == .biometry ? RosterGuardChoice.biometryOffered(enrolled: true, evaluationError: .biometryLockout) : true
        }
        #expect(RosterGuardChoice.choose(offered: lockedOut, canMake: { $0 != .biometry }) == .biometry)
        let none: (RosterGuard) -> Bool = {
            $0 == .biometry ? RosterGuardChoice.biometryOffered(enrolled: false, evaluationError: .biometryNotAvailable) : true
        }
        #expect(RosterGuardChoice.choose(offered: none, canMake: { _ in true }) == .companion)
        #expect(Lines.touchIDUnavailable == "Touch ID is unavailable: open the lid or wake the keyboard, then pair again.")
    }
    /// A rekey whose guard is weaker than the one it replaces says which, beside the code John confirms at hera.
    @Test func aWeakerGuardIsNamed() {
        #expect(Lines.rosterGuardWeakened(.userPresence, was: .companion)
                == "The new roster key is guarded by the login password, no longer by Apple Watch approval.")
        #expect(Lines.rosterGuardWeakened(.companion, was: .biometry)
                == "The new roster key is guarded by Apple Watch approval, no longer by Touch ID.")
        #expect(RosterGuardChoice.isWeaker(.userPresence, than: .companion) && RosterGuardChoice.isWeaker(.companion, than: .biometry))
        #expect(!RosterGuardChoice.isWeaker(.biometry, than: .companion) && !RosterGuardChoice.isWeaker(.companion, than: .companion))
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
    /// Each `roster` key is made under the guard the factory gave when it was made, read once for it, and the ring records
    /// and declares that guard: for the first key, a later pairing's staged key once committed and read back by a fresh ring,
    /// and a rekey's.
    @Test func eachRosterKeyIsMadeUnderTheGuardTheRingRecordsAndDeclares() throws {
        let store = MemorySecretStore()
        let factory = RecordingGuards([.companion, .userPresence, .biometry])
        let ring = KeyRing(store: store, factory: factory)
        #expect(try ring.current().rosterGuard == .companion)
        #expect(factory.made == [.companion] && factory.reads == 1)
        #expect(try ring.keysForPairing(enrolledBefore: true).rosterGuard == .userPresence)
        #expect(factory.made == [.companion, .userPresence] && factory.reads == 2)
        try ring.commitPairing()
        #expect(try KeyRing(store: store, factory: factory).current().rosterGuard == .userPresence)
        #expect(factory.reads == 2)                                     // a key read back asks for no guard
        #expect(try ring.keysForRekey().rosterGuard == .biometry)
        #expect(factory.made == [.companion, .userPresence, .biometry] && factory.reads == 3)
        #expect(try KeyRing(store: store, factory: factory).current().rosterGuard == .biometry)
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
    @Test func theRosterRowNamesAGuardOtherThanBiometry() {
        #expect(Lines.rosterDevice(platform: "macos", state: "pending", keyStorage: "secure-enclave", rosterGuard: "companion", isThisDevice: false)
                == "macos · pending · secure-enclave · Apple Watch")
        #expect(Lines.rosterDevice(platform: "macos", state: "active", keyStorage: "secure-enclave", rosterGuard: "user-presence", isThisDevice: true)
                == "macos · active · secure-enclave · login password · this device")
        #expect(Lines.rosterDevice(platform: "ios", state: "active", keyStorage: "secure-enclave", rosterGuard: nil, isThisDevice: false)
                == "ios · active · secure-enclave")
        #expect(Lines.loginPasswordOnly == "Its roster key is guarded by the login password only.")
    }
    /// Approve asks first, with `Lines.loginPasswordOnly`, for a device whose roster key the login password alone guards, and
    /// for no other; a guard the gateway sends none of, or this build does not know, reads as biometry (C11.7, C6.5).
    @Test func onlyALoginPasswordGuardAsksBeforeApproval() {
        func device(_ rosterGuard: String?) -> Device {
            Device(deviceId: "7c1e2b9a40d3", name: "Mac", platform: "macos", keyStorage: "secure-enclave", state: .pending,
                   awaiting: ["device"], pairedAt: nil, revokedAt: nil, approvedBy: nil,
                   sigKeySha256: String(repeating: "a", count: 64), rosterKeySha256: String(repeating: "b", count: 64),
                   build: nil, rosterGuard: rosterGuard)
        }
        #expect(device("user-presence").rosterGuardKind == .userPresence)
        #expect(device("user-presence").approvalConfirmation == Lines.loginPasswordOnly)
        for other in [nil, "biometry", "companion", "user_presence"] {
            #expect(device(other).approvalConfirmation == nil)
        }
        #expect(device(nil).rosterGuardKind == .biometry && device("companion").rosterGuardKind == .companion)
        #expect(device("user_presence").rosterGuardKind == .biometry)
    }
    @Test func aDeviceDecodesItsGuardAndAnOldGatewaysDeviceHasNone() throws {
        let decoder = WireCoding.decoder   // as the client decodes
        let with = #"{"device_id":"7c1e2b9a40d3","name":"Mac","platform":"macos","key_storage":"secure-enclave","roster_guard":"companion","state":"active","awaiting":[],"paired_at":null,"revoked_at":null,"approved_by":"terminal","sig_key_sha256":"\#(String(repeating: "a", count: 64))","roster_key_sha256":"\#(String(repeating: "b", count: 64))","build":null}"#
        #expect(try decoder.decode(Device.self, from: Data(with.utf8)).rosterGuard == "companion")
        let without = with.replacingOccurrences(of: #""roster_guard":"companion","#, with: "")
        #expect(try decoder.decode(Device.self, from: Data(without.utf8)).rosterGuard == nil)
    }
    /// The probe (ruling 11): on hera, which guards LocalAuthentication offers and which a Secure Enclave key can be made with.
    /// Each key is CryptoKit's, kept in no keychain, and dropped at once; nothing is signed, so nothing asks John.
    /// At most one key is made in a run: the guards are tried once each, in `order`, and the trying stops at the first key
    /// made, so a guard after the chosen one prints `made=untried`.
    @Test(.enabled(if: ProcessInfo.processInfo.environment["AI_SE_TESTS"] == "1"))
    func rosterGuardProbe() {
        var made: [RosterGuard: Bool] = [:]
        let chosen = RosterGuardChoice.choose(offered: RosterGuardChoice.policyAvailable) { g in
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

/// Software keys whose factory gives each guard of `guards` in turn, the last for ever, and records the guard each `roster`
/// key was made under, so that what the ring records and declares can be checked against it.
final class RecordingGuards: KeyFactory, Sendable {
    private let state: Mutex<(guards: [RosterGuard], reads: Int, made: [RosterGuard])>
    init(_ guards: [RosterGuard]) { state = Mutex((guards, 0, [])) }
    var reads: Int { state.withLock { $0.reads } }
    var made: [RosterGuard] { state.withLock { $0.made } }
    var storage: KeyStorageKind { .software }
    var rosterGuard: RosterGuard {
        state.withLock { s in
            defer { s.reads += 1 }
            return s.guards[min(s.reads, s.guards.count - 1)]
        }
    }
    func make(_ slot: KeySlot) throws -> (key: any SigningKey, persisted: Data) { try SoftwareKeyFactory().make(slot) }
    func make(_ slot: KeySlot, rosterGuard: RosterGuard) throws -> (key: any SigningKey, persisted: Data) {
        if slot == .roster { state.withLock { $0.made.append(rosterGuard) } }
        return try make(slot)
    }
    func restore(_ slot: KeySlot, from persisted: Data) throws -> any SigningKey { try SoftwareKeyFactory().restore(slot, from: persisted) }
}

/// Software keys that say they carry `rosterGuard`, for the tests of a guard kept, declared and watched.
struct GuardedSoftware: KeyFactory {
    let rosterGuard: RosterGuard
    var storage: KeyStorageKind { .software }
    func make(_ slot: KeySlot) throws -> (key: any SigningKey, persisted: Data) { try SoftwareKeyFactory().make(slot) }
    func restore(_ slot: KeySlot, from persisted: Data) throws -> any SigningKey { try SoftwareKeyFactory().restore(slot, from: persisted) }
}
