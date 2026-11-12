import Foundation

/// Protects the directory that holds the store (§13.7). `InboxStore.open(at:protector:)` calls it before SQLite creates any
/// file there.
public protocol FileProtector: Sendable {
    /// Protects `directory`, which exists. A protection that cannot be set throws, and the store then opens nothing.
    func protect(directory: URL) throws
}

/// Gives the directory `FileProtectionType.complete` (§13.7). The database and its write-ahead log, which SQLite then
/// creates in it, inherit the class, so neither can be read or written while the device is locked. Nothing of the app runs
/// then: Home Assistant answers the notifications (§9.3).
///
/// SQLite may give its shared-memory file, `inbox.sqlite-shm`, a lesser class: on macOS 26 the system's SQLite makes it
/// `completeUntilFirstUserAuthentication` whatever the directory's class. That file is the write-ahead log's index, page
/// and frame numbers, and holds no row.
public struct CompleteFileProtector: FileProtector {
    public init() {}

    public func protect(directory: URL) throws {
        try FileManager.default.setAttributes(
            [.protectionKey: FileProtectionType.complete], ofItemAtPath: directory.path(percentEncoded: false))
    }
}
