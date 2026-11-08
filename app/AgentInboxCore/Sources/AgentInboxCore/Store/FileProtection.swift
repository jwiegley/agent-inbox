import Foundation

/// Protects the directory that holds the store (§13.7). `InboxStore.open(at:protector:)` calls it before SQLite creates any
/// file there, so every file of the database inherits the directory's protection.
public protocol FileProtector: Sendable {
    /// Protects `directory`, which exists. A protection that cannot be set throws, and the store then opens nothing.
    func protect(directory: URL) throws
}

/// Gives the directory `FileProtectionType.complete` (§13.7). The files SQLite then creates in it, the database, its
/// write-ahead log and its shared-memory file, inherit the class, so none of them can be read or written while the device is
/// locked. Nothing of the app runs then: Home Assistant answers the notifications (§9.3).
public struct CompleteFileProtector: FileProtector {
    public init() {}

    public func protect(directory: URL) throws {
        try FileManager.default.setAttributes(
            [.protectionKey: FileProtectionType.complete], ofItemAtPath: directory.path(percentEncoded: false))
    }
}
