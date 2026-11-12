import Synchronization

/// What the device signed under an id of its own (C0.5): an answer's `answer_id`, a chat message's `message_id`, or Send
/// again's `resend_id`, which becomes the new turn's message id (CC-20).
public enum JournalKind: String, Codable, Sendable {
    case answer, message, resend
}

/// The ids this device signed (§12.9). Each sync's audit records name the ids the gateway attributes to the device, and one
/// that the journal lacks is a stranger: an answer recorded in the device's name that it did not send.
public protocol AnswerJournal: Sendable {
    /// Records that the device signed `id` at `at`. Recording an id already present is not an error, since an answer is sent
    /// again under the same id, from the outbox or after a refusal (§9.5, CC-18): it keeps its first kind, and its time
    /// becomes the later of the two, so that a resend's row stays until a sync has checked the audit past the resend.
    func record(_ id: String, kind: JournalKind, at: WireTime) throws

    /// Whether `id` was recorded. An id in another case is another id.
    func contains(_ id: String) throws -> Bool
}

/// An `AnswerJournal` in memory, for tests: its ids go with it. It keeps only the ids, because the kind and the time matter
/// only to the store's retention, which a journal in memory does not have.
public final class MemoryAnswerJournal: AnswerJournal {
    private let ids = Mutex<Set<String>>([])

    public init() {}

    public func record(_ id: String, kind: JournalKind, at: WireTime) throws {
        ids.withLock { _ = $0.insert(id) }
    }

    public func contains(_ id: String) throws -> Bool {
        ids.withLock { $0.contains(id) }
    }
}

/// The answers and messages recorded in this device's name that it did not send (§12.9).
public enum Strangers {
    /// The records of `records` whose `device_id` is `ownDeviceId` and whose `answer_id` or `message_id` `journal` lacks, in
    /// their order. A record that names neither id, a pairing for one, has nothing to check. When the journal cannot be read,
    /// `find` throws its error rather than guess either way.
    public static func find(_ records: [AuditSummary], ownDeviceId: String, journal: any AnswerJournal) throws -> [AuditSummary] {
        try records.filter { record in
            guard record.deviceId == ownDeviceId else { return false }
            return try [record.answerId, record.messageId].contains { id in
                guard let id else { return false }
                return try !journal.contains(id)
            }
        }
    }
}
