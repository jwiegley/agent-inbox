import Foundation

/// When the rows on screen are asked for their said and doing lines, and which of them (C3.7, CC-53): one
/// `GET /v1/sessions?ids=` names at most 50 sessions, the first 50 in screen order; it is made when the set of rows on
/// screen changes, or a snapshot read changes one of those rows, at most once every 2 s, and again 30 s after the last
/// one while rows stay on screen; after a 429, not before its `retry_after_s`; and, after an ask that was not served and
/// named no wait, 10 s after it failed.
///
/// It holds no session's words, only which ids were asked for and when.
public struct FleetVisible: Sendable {
    /// The most ids one ask names (CC-53).
    private static let most = 50
    /// The least time between two asks, in seconds.
    private static let pace: TimeInterval = 2
    /// How long after an ask the same rows are asked for again, in seconds.
    private static let again: TimeInterval = 30
    /// How long after an ask failed that was not served, and named no wait, the rows are asked for again, in seconds:
    /// not the 2 s, since hera is already in trouble, and not the 30 s, since the rows show no line meanwhile.
    private static let afterNotServed: TimeInterval = 10

    /// When `due` last gave ids; `nil` before it first does and after `reset()`.
    private var askedAt: Date?
    /// The set `due` last gave; `nil` when none has been given, when the ask that named it was refused with a 429, and
    /// when a snapshot read has since changed one of its rows.
    private var asked: Set<String>?
    /// When the ask `due` last gave ids for failed, not served and with no wait named (`notServed(at:)`); `nil` while
    /// that ask is on its way and once it was served.
    private var notServedAt: Date?
    /// When hera last refused an ask with 429, and for how long it asked the rows to wait.
    private var limited: (at: Date, for: TimeInterval)?

    public init() {}

    /// The ids to ask for at `now`, or `nil` when no ask is due.
    ///
    /// `visible` is the sessions whose rows are on screen, in screen order, each once. The ids are its first 50, in its
    /// order. They are given when none has been asked for yet; when their set is not the set last asked, or one of its
    /// rows has changed since (`rowsChanged()`), and 2 s have passed since the last ask; when 30 s have passed since
    /// it; and, when that ask was not served (`notServed(at:)`), not at its 30 s but once 10 s have passed since it
    /// failed. The 10 s count from the failure and not from the ask: an ask lost to its timeouts fails 23 s after it
    /// began, and counted from its start it would be made again at the very next tick, of a hera that is already in
    /// trouble (G3 of the fix wave's re-review). Otherwise, with no row on screen, and within the wait a 429 asked for
    /// (`rateLimited(for:at:)`), `due` gives `nil`.
    ///
    /// A device clock set back stops nothing: a `now` earlier than the last ask, or than its failure, counts as every
    /// one of these times passed, and a 429's wait holds only while `now` is at or after the 429's time and less than
    /// its seconds after it.
    ///
    /// Giving ids starts the pace from `now`; `nil` does not.
    public mutating func due(visible: [String], now: Date) -> [String]? {
        guard !visible.isEmpty else { return nil }
        if let limited {
            let waited = now.timeIntervalSince(limited.at)
            if waited >= 0 && waited < limited.for { return nil }
        }
        let ids = Array(visible.prefix(Self.most)), set = Set(ids)
        if let askedAt {
            let since = now.timeIntervalSince(askedAt)
            let changed = set != asked
            let again: Bool
            if let notServedAt {
                let failed = now.timeIntervalSince(notServedAt)
                again = failed < 0 || failed >= Self.afterNotServed
            } else {
                again = since >= Self.again
            }
            guard since < 0 || again || (changed && since >= Self.pace) else { return nil }
        }
        askedAt = now
        asked = set
        limited = nil
        notServedAt = nil
        return ids
    }

    /// A read of the snapshot changed a row that is on screen, its word or its reason say: the set last asked is
    /// forgotten, so that the rows are asked for at the 2 s pace and a row's doing line does not outlive its word by up
    /// to 30 s.
    public mutating func rowsChanged() {
        asked = nil
    }

    /// The last ask got no answer, a 5xx, or a 429 that named no wait, at `failed` by the device's clock: the rows are
    /// asked for again 10 s after that, while they stay on screen.
    public mutating func notServed(at failed: Date) {
        notServedAt = failed
    }

    /// hera refused an ask at `now` with 429 and asked for `seconds` (its `retry_after_s`): no ask goes before then. The
    /// set last asked is forgotten, since that ask was not served, so the rows are asked for again once the wait is over.
    public mutating func rateLimited(for seconds: TimeInterval, at now: Date) {
        limited = (now, seconds)
        asked = nil
    }

    /// Forgets every ask and every wait: the next rows are asked for at once.
    public mutating func reset() {
        self = FleetVisible()
    }
}
