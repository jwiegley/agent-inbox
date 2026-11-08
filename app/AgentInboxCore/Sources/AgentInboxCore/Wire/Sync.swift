/// The answer of `GET /v1/sync` (C2.4). The device repeats the call until `next` equals `head`.
///
/// The properties are the response's keys under their camelCase names. A damaged event is `nil` in `events` and
/// nothing else changes (`Lossy`); any other key that cannot be read fails the response.
public struct SyncResponse: Decodable, Sendable {
    public var events: [Lossy<Event>]
    /// The seq of the last event returned, or the request's `after` when there is none.
    public var next: Int
    /// The highest seq at the time of the read.
    public var head: Int
    public var more: Bool
    public var audit: AuditPage
    /// Every device, so the device can alarm on one it did not see approved (§13.3).
    public var roster: [Device]
    public var counts: Counts
    /// C10.1's snapshot; `nil` when the gateway sends `null` or leaves the key out.
    public var health: Health?
    public var serverTime: WireTime
}

/// The audit chain's next records (C2.4, C4.5): at most 1,000 summaries after the `audit_after` the device sent.
public struct AuditPage: Codable, Hashable, Sendable {
    public var records: [AuditSummary]
    /// The highest audit seq at the time of the read.
    public var head: Int
    public var more: Bool
    /// The last pruned record. A device whose checkpoint is below `base.seq` verifies from here.
    public var base: AuditBase

    public init(records: [AuditSummary], head: Int, more: Bool, base: AuditBase) {
        self.records = records
        self.head = head
        self.more = more
        self.base = base
    }
}

/// The last pruned audit record: seq 0 and 64 zeros before any prune (C2.4).
public struct AuditBase: Codable, Hashable, Sendable {
    public var seq: Int
    /// 64 lowercase hex.
    public var hash: String

    public init(seq: Int, hash: String) {
        self.seq = seq
        self.hash = hash
    }
}

/// One audit record as the sync response summarizes it (C2.4): enough to check a link and to match the ids attributed to
/// this device against its own journal (§12.9).
public struct AuditSummary: Codable, Hashable, Sendable {
    public var seq: Int
    /// 64 lowercase hex.
    public var bodySha256: String
    /// 64 lowercase hex.
    public var hash: String
    public var op: String
    public var deviceId: String?
    public var answerId: String?
    public var messageId: String?

    public init(seq: Int, bodySha256: String, hash: String, op: String, deviceId: String?, answerId: String?, messageId: String?) {
        self.seq = seq
        self.bodySha256 = bodySha256
        self.hash = hash
        self.op = op
        self.deviceId = deviceId
        self.answerId = answerId
        self.messageId = messageId
    }
}

/// The numbers the screen shows (C2.6): the title, the run headers and the badge. They come from the gateway, in every
/// sync and in the stream's `counts` frames, and the device never derives them.
public struct Counts: Codable, Hashable, Sendable {
    /// Every row in the unread stream, both runs, items on unreachable hosts included.
    public var unread: Int
    public var blocking: Int
    public var rest: Int
    /// Open blocking items and open time-sensitive items in the unread stream, on reachable hosts only.
    public var badge: Int
    /// Items in state `uncertain`.
    public var check: Int
    /// The rows of each unreachable host, by host name. The keys are kept as sent.
    public var unreachable: [String: Int]

    public init(unread: Int, blocking: Int, rest: Int, badge: Int, check: Int, unreachable: [String: Int]) {
        self.unread = unread
        self.blocking = blocking
        self.rest = rest
        self.badge = badge
        self.check = check
        self.unreachable = unreachable
    }
}
