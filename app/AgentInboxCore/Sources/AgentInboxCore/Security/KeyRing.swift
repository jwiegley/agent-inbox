import Foundation
import Synchronization

/// The device's two keys (C4.4): `sig` signs every request but the three roster calls, and `roster` signs those. The raw value
/// is the account under which `KeyRing` keeps each one.
public enum KeySlot: String, Sendable {
    case sig, roster
}

/// Where the device's keys live, as pairing reports it in `key_storage` (C6.2, C6.5): the Secure Enclave on a device, software
/// in the Simulator, which only the development gateway accepts (C4.6).
public enum KeyStorageKind: String, Codable, Sendable {
    case secureEnclave = "secure-enclave"
    case software
}

/// Makes the device's keys, and gives them back from the bytes it persisted.
public protocol KeyFactory: Sendable {
    /// Where every key this factory makes lives.
    var storage: KeyStorageKind { get }

    /// The guard the next `roster` key is made under (C4.4), which a factory may choose afresh at each read. `.biometry`
    /// unless the factory says otherwise.
    var rosterGuard: RosterGuard { get }

    /// A new key for `slot`, and the bytes from which `restore(_:from:)` gives it back.
    func make(_ slot: KeySlot) throws -> (key: any SigningKey, persisted: Data)

    /// A new key for `slot`, a `roster` key under `rosterGuard`. A factory whose keys have no guard makes it as `make(_:)`.
    func make(_ slot: KeySlot, rosterGuard: RosterGuard) throws -> (key: any SigningKey, persisted: Data)

    /// The key that `make(slot)` returned with `persisted`.
    func restore(_ slot: KeySlot, from persisted: Data) throws -> any SigningKey
}

extension KeyFactory {
    public var rosterGuard: RosterGuard { .biometry }

    public func make(_ slot: KeySlot, rosterGuard: RosterGuard) throws -> (key: any SigningKey, persisted: Data) {
        try make(slot)
    }
}

/// Makes `SoftwareSigningKey`s, persisted as their private scalars: for the Simulator, which has no Secure Enclave (§13.3), and
/// for tests.
public struct SoftwareKeyFactory: KeyFactory {
    public init() {}

    public var storage: KeyStorageKind { .software }

    public func make(_ slot: KeySlot) throws -> (key: any SigningKey, persisted: Data) {
        let key = SoftwareSigningKey()
        return (key, key.rawRepresentation)
    }

    public func restore(_ slot: KeySlot, from persisted: Data) throws -> any SigningKey {
        try SoftwareSigningKey(rawScalar: persisted)
    }
}

/// The device's two keys, where they live, and what guards `roster` (C4.4), as pairing declares it (C6.2).
public struct DeviceKeys: Sendable {
    public let sig: any SigningKey
    public let roster: any SigningKey
    public let storage: KeyStorageKind
    public let rosterGuard: RosterGuard

    public init(sig: any SigningKey, roster: any SigningKey, storage: KeyStorageKind, rosterGuard: RosterGuard = .biometry) {
        self.sig = sig
        self.roster = roster
        self.storage = storage
        self.rosterGuard = rosterGuard
    }
}

/// The device's keys, kept across launches in a `SecretStore` (§13.3, C4.4).
///
/// The first call makes the keys, at first launch (§13.3). Under CC-31 a pairing takes only keys the gateway has never seen:
/// the first pairing takes the keys made at first launch, and any later one fresh `sig` and `roster` keys, which replace the
/// old once hera has taken them, so that a revoked key never returns (C6.2) and a pairing that fails leaves the enrolled
/// keys in place. A rekey after a Face ID change replaces only `roster` (C6.4).
///
/// Each slot is one secret, under the account `sig` or `roster`: `{"storage", "persisted"}` as JSON, the factory's kind and
/// the bytes it persisted, and for `roster` alone `"roster_guard"`, the guard the factory made it under (`KeyFactory.rosterGuard`,
/// read once for each `roster` key made), which a record kept before the guard existed lacks and reads as `biometry`. A later
/// pairing's fresh pair is staged in this ring, in memory, until it is committed or dropped,
/// so the pairing that stages it commits it through the same ring, and a relaunch drops it. Each call runs alone, so
/// concurrent callers never make two sets of keys.
public final class KeyRing: Sendable {
    private let store: any SecretStore
    private let factory: any KeyFactory
    /// The pair a later pairing staged, if any. Every call holds this lock, so each one runs alone.
    private let staging = Mutex<StagedPair?>(nil)

    public init(store: any SecretStore, factory: any KeyFactory) {
        self.store = store
        self.factory = factory
    }

    /// The keys the ring holds, made and kept now for each slot that holds none: for the three roster calls, the only calls
    /// that need `roster` (every other call takes `signingKey()`). A staged pair is not among them until it is committed.
    ///
    /// Throws when the store or the factory does, and when a slot holds a key of another kind than the factory makes.
    public func current() throws -> DeviceKeys {
        try staging.withLock { _ in try held() }
    }

    /// The `sig` key alone, made and kept now when the ring holds none: for every call but the three roster calls (C4.4).
    /// It never restores `roster`, which CryptoKit may refuse to restore once Face ID's enrolment has changed (§13.3), so
    /// such a `roster` stops only the roster calls. Until a staged pair is committed, it is the `sig` that `current()` gives.
    ///
    /// Throws when the store or the factory does for `sig`, and when its slot holds a key of another kind than the factory
    /// makes.
    public func signingKey() throws -> any SigningKey {
        try staging.withLock { _ in try stored(.sig).key }
    }

    /// The keys to pair with. `enrolledBefore` says whether the ring's keys have been sent in a pairing before (the stored
    /// pairing's `keysEnrolled`): if not, they are the keys made at first launch, as `current()` gives them; if so, they are
    /// fresh `sig` and `roster` keys, staged. `current()` goes on giving the enrolled keys, which still sign for the pairing
    /// hera knows, until `commitPairing()` adopts the staged pair or `discardPairing()` drops it.
    ///
    /// Each call starts a pairing, so it drops whatever an earlier one staged. Both fresh keys are made before either is
    /// staged, so a key that cannot be made stages nothing and changes nothing kept.
    public func keysForPairing(enrolledBefore: Bool) throws -> DeviceKeys {
        try staging.withLock { staged in
            staged = nil
            guard enrolledBefore else { return try held() }
            let pair = try StagedPair(sig: factory.make(.sig), roster: madeRoster())
            staged = pair
            return DeviceKeys(
                sig: pair.sig.key, roster: pair.roster.key, storage: factory.storage, rosterGuard: pair.roster.rosterGuard)
        }
    }

    /// Adopts the pair that `keysForPairing(enrolledBefore: true)` staged, once hera has taken it (the pairing reached
    /// `.paired`): `current()` gives it from now on, across launches. With nothing staged, it does nothing.
    ///
    /// Throws when the store does. A commit that throws is retried, never discarded: hera holds the staged keys by then.
    /// `sig` is written first, and when `roster`'s write then fails, the enrolled `sig` record is written back, so the store
    /// never holds the staged `sig` beside the enrolled `roster`: `current()`, a relaunch, and a `discardPairing()` after the
    /// throw all find the enrolled pair (unless writing it back fails too). The staged pair is kept until both are written,
    /// so the retried commit finishes the job.
    public func commitPairing() throws {
        try staging.withLock { staged in
            guard let pair = staged else { return }
            let enrolledSig = try store.read(KeySlot.sig.rawValue)
            try keep(.sig, pair.sig.persisted)
            do {
                try keep(.roster, pair.roster.persisted, rosterGuard: pair.roster.rosterGuard)
            } catch {
                try? put(.sig, enrolledSig)
                throw error
            }
            staged = nil
        }
    }

    /// Drops the pair that `keysForPairing(enrolledBefore: true)` staged, when its pairing fails: `current()` goes on giving
    /// the enrolled keys. With nothing staged, it does nothing.
    public func discardPairing() {
        staging.withLock { $0 = nil }
    }

    /// The keys for a rekey (C6.4): the same `sig`, and a fresh `roster` that replaces the old. Like a pairing, it drops a
    /// staged pair.
    public func keysForRekey() throws -> DeviceKeys {
        try staging.withLock { staged in
            staged = nil
            let sig = try stored(.sig).key
            let roster = try replaced(.roster)
            return DeviceKeys(sig: sig, roster: roster.key, storage: factory.storage, rosterGuard: roster.rosterGuard)
        }
    }

    /// Forgets both keys; the next call makes new ones. A staged pair stays: it belongs to the pairing in flight, which
    /// commits or drops it.
    public func discard() throws {
        try staging.withLock { _ in
            try store.delete(KeySlot.sig.rawValue)
            try store.delete(KeySlot.roster.rawValue)
        }
    }

    /// The keys kept for both slots, made and kept now for a slot that holds none.
    private func held() throws -> DeviceKeys {
        let sig = try stored(.sig).key
        let roster = try stored(.roster)
        return DeviceKeys(sig: sig, roster: roster.key, storage: factory.storage, rosterGuard: roster.rosterGuard)
    }

    /// The key kept for `slot` and the guard its record names (`biometry` when it names none, as `sig`'s never does), or a
    /// new one made and kept when there is none.
    private func stored(_ slot: KeySlot) throws -> Made {
        guard let secret = try store.read(slot.rawValue) else { return try replaced(slot) }
        let record = try JSONDecoder().decode(Record.self, from: secret)
        guard record.storage == factory.storage else {
            throw KeyRingError.storageMismatch(slot: slot, stored: record.storage, factory: factory.storage)
        }
        return Made(key: try factory.restore(slot, from: record.persisted), persisted: record.persisted,
                    rosterGuard: record.rosterGuard ?? .biometry)
    }

    /// A new key for `slot`, kept in place of the old: a `roster` key under the guard the factory gives now, kept with it.
    private func replaced(_ slot: KeySlot) throws -> Made {
        switch slot {
        case .sig:
            let (key, persisted) = try factory.make(.sig)
            try keep(.sig, persisted)
            return Made(key: key, persisted: persisted, rosterGuard: .biometry)
        case .roster:
            let made = try madeRoster()
            try keep(.roster, made.persisted, rosterGuard: made.rosterGuard)
            return made
        }
    }

    /// A new `roster` key, not yet kept, under the guard the factory gives now, read once (`KeyFactory.rosterGuard`).
    private func madeRoster() throws -> Made {
        let rosterGuard = factory.rosterGuard
        let (key, persisted) = try factory.make(.roster, rosterGuard: rosterGuard)
        return Made(key: key, persisted: persisted, rosterGuard: rosterGuard)
    }

    /// Keeps `persisted`, the bytes of a key the factory made, as `slot`'s record in place of the old, with `rosterGuard`
    /// for a `roster` key.
    private func keep(_ slot: KeySlot, _ persisted: Data, rosterGuard: RosterGuard? = nil) throws {
        let record = Record(storage: factory.storage, persisted: persisted, rosterGuard: rosterGuard)
        try store.write(slot.rawValue, JSONEncoder().encode(record))
    }

    /// Puts back `record`, `slot`'s record as the store gave it, or empties the slot when it held none.
    private func put(_ slot: KeySlot, _ record: Data?) throws {
        if let record {
            try store.write(slot.rawValue, record)
        } else {
            try store.delete(slot.rawValue)
        }
    }

    /// What the ring keeps for a slot. `rosterGuard` is `roster`'s alone, left out of `sig`'s record.
    private struct Record: Codable {
        let storage: KeyStorageKind
        let persisted: Data
        let rosterGuard: RosterGuard?

        enum CodingKeys: String, CodingKey {
            case storage, persisted
            case rosterGuard = "roster_guard"
        }
    }

    /// A key the factory made or the ring restored, with the bytes kept for it and, for `roster`, its guard.
    private struct Made: Sendable {
        let key: any SigningKey
        let persisted: Data
        let rosterGuard: RosterGuard
    }

    /// A later pairing's fresh keys, each with the bytes `commitPairing()` keeps for it, and `roster`'s guard.
    private struct StagedPair: Sendable {
        let sig: (key: any SigningKey, persisted: Data)
        let roster: Made
    }
}

/// Why `KeyRing` cannot give back a key it keeps.
enum KeyRingError: Error, Equatable {
    /// The slot holds a key of kind `stored`, which a factory of kind `factory` cannot restore.
    case storageMismatch(slot: KeySlot, stored: KeyStorageKind, factory: KeyStorageKind)
}
