import Foundation

/// The text of Positron items, held in memory only (C1.6, §13.13).
///
/// Every stored or pushed form of a Positron item is withheld: a sync brings its withheld snapshot, the store keeps only its
/// `withheldForm()`, and the outbox refuses it. Its text set comes only from the calls that return it, and the cache keeps
/// what the two item calls bring: `GET /v1/items?ids=` for the rows on screen, and `GET /v1/items/{id}` for the item John
/// opens (C3.2). It keeps a copy only when the item is Positron's and came with its text, `withheld` `false`; a personal item,
/// which the store keeps, and a withheld snapshot are passed over. A copy takes the place of the one held of the same item
/// unless that one has a higher `rev`, so a reply that comes back after a newer one does not undo it. At the same `rev`, a copy
/// with no context, as `GET /v1/items?ids=` brings every copy, leaves in place one that has its context: the context comes only
/// with `GET /v1/items/{id}`, and every change to the item, its context included, raises its `rev` (C1.1), so the two are the
/// same item, and the item screen keeps the context it fetched.
///
/// Nothing here is written anywhere. `InboxApp` purges the cache whenever the app leaves the foreground and at a revocation
/// (Task 30; §13.7), and the rows on screen fetch their text again once it is back. Each purge begins a new `epoch`, and a
/// fetch keeps its copies only in the epoch in which it began, so that a reply that comes back after a purge puts no text back
/// in memory (ruling on Task 26's replies after the purge, Task 30b).
public actor PositronTextCache {
    /// The copies held, by item id.
    private var copies: [String: Item] = [:]

    /// The epoch the cache is in: a fetch reads it when it begins and hands it to `store(_:epoch:)` with what it brought.
    /// `purge()` begins the next.
    public private(set) var epoch = 0

    public init() {}

    /// The copy held of the item `id`, its text set included, or `nil` when none is held.
    public func item(_ id: String) -> Item? {
        copies[id]
    }

    /// Keeps each of `items`, which a fetch begun in `epoch` brought, that is a Positron item fetched with its text, in place of
    /// the copy held of that item unless the held copy's `rev` is higher, or is the same and the held copy has a context where
    /// the new one has none. Any other item is passed over, and every item when the cache has been purged since the fetch
    /// began, `epoch` being an earlier one.
    public func store(_ items: [Item], epoch: Int) {
        guard epoch == self.epoch else { return }
        for item in items where item.positron && !item.withheld {
            if let held = copies[item.id],
               held.rev > item.rev || (held.rev == item.rev && held.context != nil && item.context == nil) {
                continue
            }
            copies[item.id] = item
        }
    }

    /// Drops every copy held, for when the app leaves the foreground (C1.6, §13.13) and at a revocation (§13.7), and begins the
    /// next epoch, so that no fetch begun before it keeps anything.
    public func purge() {
        copies.removeAll()
        epoch += 1
    }

    /// The number of items whose copies are held.
    public var count: Int {
        copies.count
    }
}

/// Which Positron items' text the rows on screen fetch, and when (C1.6, C3.2): one `GET /v1/items?ids=` names at most 50 ids
/// (CC-24), and the rows fetch at most once every 2 s, so that they take at most half of hera's 30 a minute, which the
/// three item reads share, and leave the rest to the item screen; after a 429 they wait its `retry_after_s` (M9).
public struct VisibleFetch: Sendable {
    /// The most ids one fetch names (CC-24).
    private static let batchLimit = 50
    /// The least time between two fetches, in seconds (M9).
    private static let pace: TimeInterval = 2

    /// When `due` last gave ids to fetch, `nil` before it first does.
    private var lastBatchAt: Date?
    /// When hera last refused a fetch with 429, and for how long it asked the rows to wait.
    private var limited: (at: Date, for: TimeInterval)?

    public init() {}

    /// The ids to fetch at `now`, or `nil` when no fetch is due.
    ///
    /// `visible` is the rows on screen, top first, each item as its row shows it: the copy held in memory when
    /// `PositronMerge.display` picks it, else the stored snapshot. `loaded` names the items whose text is held at their current
    /// `rev`, or is on its way. The ids are those of the visible Positron items whose text is withheld and that `loaded` does not
    /// name, in the order of `visible`, at most 50 of them.
    ///
    /// Within 2 s of the last time it gave ids, or within the `retry_after_s` of a 429 (`rateLimited(for:at:)`), `due` gives
    /// `nil` and the rows wait, with no time to retry at: the caller calls again about once a second while withheld Positron
    /// rows are visible, so that rows that come on screen meanwhile are not left waiting long. Each wait is measured either
    /// way, so a clock set back holds the fetches for less than twice the wait, not for as long as it went back. It also gives
    /// `nil` when no visible item needs its text, and such a call does not start the pace.
    ///
    /// The fetch of the ids given carries the cache's `epoch` from when it begins, which it hands to
    /// `PositronTextCache.store(_:epoch:)` with what comes back, so that a reply that comes back after a purge is dropped.
    public mutating func due(visible: [Item], loaded: Set<String>, now: Date) -> [String]? {
        if let lastBatchAt, abs(now.timeIntervalSince(lastBatchAt)) < Self.pace { return nil }
        if let limited, abs(now.timeIntervalSince(limited.at)) < limited.for { return nil }
        let ids = Array(visible.lazy.filter { $0.positron && $0.withheld && !loaded.contains($0.id) }.map(\.id)
            .prefix(Self.batchLimit))
        guard !ids.isEmpty else { return nil }
        lastBatchAt = now
        return ids
    }

    /// hera refused a fetch at `now` with 429 and asked for `seconds` (its `retry_after_s`): no fetch goes before then (M9).
    public mutating func rateLimited(for seconds: TimeInterval, at now: Date) {
        limited = (now, seconds)
    }
}

/// The copy of a Positron item that its row and its item screen show (C1.6, §13.13).
public enum PositronMerge {
    /// The copy to show of `stored`, the store's snapshot of the item, given `cached`, the copy held in memory, if any: the
    /// cached copy when its `rev` is at least the snapshot's, else the snapshot.
    ///
    /// Every change to an item raises its `rev` (C1.1). So once the store holds a newer snapshot than the copy in memory, the item
    /// reads `Positron item` again, and takes no answer, until its text is fetched afresh: the text of an older copy is never
    /// shown for the newer item.
    public static func display(_ stored: Item, cached: Item?) -> Item {
        guard let cached, cached.rev >= stored.rev else { return stored }
        return cached
    }
}
