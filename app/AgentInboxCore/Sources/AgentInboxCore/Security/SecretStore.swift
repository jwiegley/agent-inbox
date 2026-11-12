import Foundation
import Security
import Synchronization

/// Small secrets kept under account names: `KeyRing` keeps one for each device key (§13.3).
public protocol SecretStore: Sendable {
    /// The secret stored under `account`, or `nil` when there is none.
    func read(_ account: String) throws -> Data?

    /// Stores `data` under `account` in place of whatever was there.
    func write(_ account: String, _ data: Data) throws

    /// Removes the secret stored under `account`. Removing one that is not there is not an error.
    func delete(_ account: String) throws
}

/// A `SecretStore` in memory, for tests: its secrets go with it.
public final class MemorySecretStore: SecretStore {
    private let secrets = Mutex<[String: Data]>([:])

    public init() {}

    public func read(_ account: String) throws -> Data? {
        secrets.withLock { $0[account] }
    }

    public func write(_ account: String, _ data: Data) throws {
        secrets.withLock { $0[account] = data }
    }

    public func delete(_ account: String) throws {
        secrets.withLock { $0[account] = nil }
    }
}

/// A `SecretStore` in the keychain (§13.3): one generic-password item for each account under `service`, in the data protection
/// keychain, readable only while the device is unlocked and never moved to another device
/// (`kSecAttrAccessibleWhenUnlockedThisDeviceOnly`). It names no access group, so the items go to the app's default one, its
/// application identifier (the team's prefix and the bundle ID), and survive each reinstall under the same bundle ID and team.
///
/// It needs a process with an application identifier, as the app has: the package's test runner, on macOS and in the
/// Simulator alike, gets `errSecMissingEntitlement` (-34018) from every write and delete.
///
/// A Mac's store passes `dataProtection: false` (C4.4): its items go to the login keychain, which needs no restricted
/// entitlement and no profile, has no access group, and locks with the login session; there
/// `kSecAttrAccessibleWhenUnlockedThisDeviceOnly` is set but not honoured.
public struct KeychainSecretStore: SecretStore {
    private let service: String
    private let dataProtection: Bool

    public init(service: String = "agentinbox.keys", dataProtection: Bool = true) {
        self.service = service
        self.dataProtection = dataProtection
    }

    public func read(_ account: String) throws -> Data? {
        var query = item(account)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        try check(status)
        guard let data = result as? Data else { throw keychainError(errSecDecode) }
        return data
    }

    public func write(_ account: String, _ data: Data) throws {
        let values = Self.values(data)
        let status = SecItemAdd(item(account).merging(values) { $1 } as CFDictionary, nil)
        if status == errSecDuplicateItem {
            try check(SecItemUpdate(item(account) as CFDictionary, values as CFDictionary))
        } else {
            try check(status)
        }
    }

    public func delete(_ account: String) throws {
        let status = SecItemDelete(item(account) as CFDictionary)
        if status != errSecItemNotFound { try check(status) }
    }

    /// The query that names `account`'s item, in the data protection keychain or the login keychain as `dataProtection` says.
    /// It sets no access group, so the data protection keychain uses the app's default one.
    func item(_ account: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecUseDataProtectionKeychain as String: dataProtection,
        ]
    }

    /// What `write` sets on an item, whether it adds the item or updates it: the data, and when it can be read.
    static func values(_ data: Data) -> [String: Any] {
        [
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
        ]
    }

    private func check(_ status: OSStatus) throws {
        guard status == errSecSuccess else { throw keychainError(status) }
    }

    /// `status` as an `NSError` in `NSOSStatusErrorDomain`, with the status as its code.
    private func keychainError(_ status: OSStatus) -> NSError {
        NSError(domain: NSOSStatusErrorDomain, code: Int(status))
    }
}
