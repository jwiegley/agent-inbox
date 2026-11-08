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

    /// A new key for `slot`, and the bytes from which `restore(_:from:)` gives it back.
    func make(_ slot: KeySlot) throws -> (key: any SigningKey, persisted: Data)

    /// The key that `make(slot)` returned with `persisted`.
    func restore(_ slot: KeySlot, from persisted: Data) throws -> any SigningKey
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

/// The device's two keys and where they live.
public struct DeviceKeys: Sendable {
    public let sig: any SigningKey
    public let roster: any SigningKey
    public let storage: KeyStorageKind

    public init(sig: any SigningKey, roster: any SigningKey, storage: KeyStorageKind) {
        self.sig = sig
        self.roster = roster
        self.storage = storage
    }
}

/// The device's keys, kept across launches in a `SecretStore` (§13.3, C4.4).
///
/// The first call makes the keys, at first launch (§13.3). Under CC-31 a pairing takes only keys the gateway has never seen:
/// the first pairing takes the keys made at first launch, and any later one fresh `sig` and `roster` keys, which replace the
/// old, so that a revoked key never returns (C6.2). A rekey after a Face ID change replaces only `roster` (C6.4).
///
/// Each slot is one secret, under the account `sig` or `roster`: `{"storage", "persisted"}` as JSON, the factory's kind and
/// the bytes it persisted. Each call runs alone, so concurrent callers never make two sets of keys.
public final class KeyRing: Sendable {
    private let store: any SecretStore
    private let factory: any KeyFactory
    private let serial = Mutex(())

    public init(store: any SecretStore, factory: any KeyFactory) {
        self.store = store
        self.factory = factory
    }

    /// The keys the ring holds, made and kept now for each slot that holds none.
    ///
    /// Throws when the store or the factory does, and when a slot holds a key of another kind than the factory makes.
    public func current() throws -> DeviceKeys {
        try serial.withLock { _ in try held() }
    }

    /// The keys to pair with. `enrolledBefore` says whether the ring's keys have been sent in a pairing before (the stored
    /// pairing's `keysEnrolled`): if not, they are the keys made at first launch, as `current()` gives them; if so, fresh
    /// `sig` and `roster` keys replace them.
    public func keysForPairing(enrolledBefore: Bool) throws -> DeviceKeys {
        try serial.withLock { _ in
            guard enrolledBefore else { return try held() }
            return try DeviceKeys(sig: replaced(.sig), roster: replaced(.roster), storage: factory.storage)
        }
    }

    /// The keys for a rekey (C6.4): the same `sig`, and a fresh `roster` that replaces the old.
    public func keysForRekey() throws -> DeviceKeys {
        try serial.withLock { _ in
            try DeviceKeys(sig: stored(.sig), roster: replaced(.roster), storage: factory.storage)
        }
    }

    /// Forgets both keys; the next call makes new ones.
    public func discard() throws {
        try serial.withLock { _ in
            try store.delete(KeySlot.sig.rawValue)
            try store.delete(KeySlot.roster.rawValue)
        }
    }

    /// The keys kept for both slots, made and kept now for a slot that holds none.
    private func held() throws -> DeviceKeys {
        try DeviceKeys(sig: stored(.sig), roster: stored(.roster), storage: factory.storage)
    }

    /// The key kept for `slot`, or a new one made and kept when there is none.
    private func stored(_ slot: KeySlot) throws -> any SigningKey {
        guard let secret = try store.read(slot.rawValue) else { return try replaced(slot) }
        let record = try JSONDecoder().decode(Record.self, from: secret)
        guard record.storage == factory.storage else {
            throw KeyRingError.storageMismatch(slot: slot, stored: record.storage, factory: factory.storage)
        }
        return try factory.restore(slot, from: record.persisted)
    }

    /// A new key for `slot`, kept in place of the old.
    private func replaced(_ slot: KeySlot) throws -> any SigningKey {
        let (key, persisted) = try factory.make(slot)
        try store.write(slot.rawValue, JSONEncoder().encode(Record(storage: factory.storage, persisted: persisted)))
        return key
    }

    /// What the ring keeps for a slot.
    private struct Record: Codable {
        let storage: KeyStorageKind
        let persisted: Data
    }
}

/// Why `KeyRing` cannot give back a key it keeps.
enum KeyRingError: Error, Equatable {
    /// The slot holds a key of kind `stored`, which a factory of kind `factory` cannot restore.
    case storageMismatch(slot: KeySlot, stored: KeyStorageKind, factory: KeyStorageKind)
}
