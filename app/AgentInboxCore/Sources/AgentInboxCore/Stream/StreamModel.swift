import Foundation
import Observation

/// The device's own marks on the stream. The gateway decides each item's state, its run and every number shown (C1.1,
/// C2.5), and these are what the device knows that the gateway's snapshots do not say yet.
public struct LocalState: Equatable, Sendable {
    /// The items with a write in flight: their rows leave the stream until a snapshot settles them (§6.5).
    public var sending: Set<String>
    /// The items whose answer waits in the outbox: their rows stay, marked `queued` (§9.5).
    public var queued: Set<String>
    /// By run, the outbox's answers too old to go by themselves, which wait under `Not sent ({n}) · Review` (§9.5).
    public var notSent: [StreamRun: Int]
    /// The items John has opened, whose rows lose the unopened dot (§5.2).
    public var opened: Set<String>

    public init(sending: Set<String>, queued: Set<String>, notSent: [StreamRun: Int], opened: Set<String>) {
        self.sending = sending
        self.queued = queued
        self.notSent = notSent
        self.opened = opened
    }
}

/// One row of the stream (§5.1).
public enum StreamRow: Identifiable, Equatable, Sendable {
    case item(Item)
    /// The items on a host that `health.hosts` marks unreachable, which no one can answer, gathered at the end of their
    /// run (UX-8). `since` is when the host became unreachable.
    case unreachable(host: String, since: WireTime?, items: [Item])
    /// `Not sent ({n}) · Review`, at the head of its run (§9.5).
    case notSent(run: StreamRun, count: Int)

    /// An item's own id. A group is `unreachable-{run}-{host}` (`unreachable-blocking-clio`), the identifier its row's
    /// label carries, and the outbox's row is `not-sent-{run}`.
    public var id: String {
        switch self {
        case .item(let item): item.id
        case .unreachable(let host, _, let items): "unreachable-\((items.first?.run ?? .rest).rawValue)-\(host)"
        case .notSent(let run, _): "not-sent-\(run.rawValue)"
        }
    }

    /// The items the row stands for: its item, a group's items, or none.
    fileprivate var items: [Item] {
        switch self {
        case .item(let item): [item]
        case .unreachable(_, _, let items): items
        case .notSent: []
        }
    }
}

/// The stream as John sees it (§5): two runs of rows, the title and the run headers, the filter and its bar, and the pill
/// over the arrivals held while he touches or scrolls the list.
///
/// The gateway decides which items are in the stream and every number shown (C1.1, C2.5, C2.6). The model draws the rows
/// from the items whose `stream` is not `nil`, takes the numbers from `counts`, and adds only the device's own marks.
@MainActor @Observable
public final class StreamModel {
    /// The blocking run's rows as shown: the update John sees, under the filter.
    public private(set) var blocking: [StreamRow] = []
    /// The other run's rows as shown: the update John sees, under the filter.
    public private(set) var rest: [StreamRow] = []
    /// `{n} new blocking ↑` over held arrivals, or `{n} new ↑` when none of them is blocking; `nil` when no arrival is held
    /// (§5.7).
    public private(set) var pill: String?
    /// The filter on the stream, or `nil`. A new model has none, so every launch clears it (§5.5). Setting it counts as a
    /// touch for its idle clock.
    public var filter: StreamFilter? {
        didSet {
            lastTouch = now()
            showRows()
        }
    }

    /// A filter clears itself after this long without a touch (§5.5).
    private static let filterIdleSeconds: TimeInterval = 600

    private let now: @Sendable () -> Date
    /// The update John sees, before the filter.
    private var shown = Arranged()
    /// The newest update that came while holding, until it is shown.
    private var held: Arranged?
    private var holding = false
    private var lastTouch: Date?

    public init(now: @escaping @Sendable () -> Date) {
        self.now = now
    }

    /// Takes the stream as the gateway and the device's marks now give it. While holding, it is kept for later and only the
    /// pill changes.
    public func update(items: [Item], counts: Counts?, health: Health?, local: LocalState) {
        let next = Arranged(items: items, counts: counts, health: health, local: local)
        if holding {
            held = next
            pill = pillText(for: next)
        } else {
            show(next)
        }
    }

    /// `Inbox {unread}`, then ` · {n} on {host}` for each unreachable host, from the counts of the update John sees.
    public var title: String {
        Lines.inboxTitle(unread: shown.counts?.unread, unreachable: shown.counts?.unreachable ?? [:])
    }

    public var blockingHeader: String {
        Lines.blockingHeader(shown.counts?.blocking)
    }

    public var restHeader: String {
        Lines.restHeader(shown.counts?.rest)
    }

    /// The ids of the items shown, in display order: the blocking run, then the rest, each with its unreachable groups'
    /// items last.
    public var orderedIDs: [String] {
        (blocking.items + rest.items).map(\.id)
    }

    /// `Filtered: {label} · {hidden} hidden ({hiddenBlocking} blocking) · Clear` while a filter is on, else `nil`.
    public var filterBar: String? {
        guard let filter else { return nil }
        let hiddenBlocking = shown.blocking.items.count - blocking.items.count
        let hiddenRest = shown.rest.items.count - rest.items.count
        return Lines.filtered(filter.label, hidden: hiddenBlocking + hiddenRest, blocking: hiddenBlocking)
    }

    /// Notes a touch at `date`, which restarts the filter's idle clock.
    public func touched(at date: Date) {
        lastTouch = date
    }

    /// Clears the filter once 600 s have passed since the last touch.
    public func expireFilter(now: Date) {
        guard filter != nil, let lastTouch, now.timeIntervalSince(lastTouch) >= Self.filterIdleSeconds else { return }
        filter = nil
    }

    /// Holds arrivals while `holding` is true: while a touch is down, or while the list is scrolled away from its top
    /// (§5.7). Turning it off shows the newest update.
    public func setHolding(_ holding: Bool) {
        self.holding = holding
        if !holding { releaseHeld() }
    }

    /// Shows the newest update and clears the pill.
    public func releaseHeld() {
        guard let held else { return }
        show(held)
    }

    private func show(_ arranged: Arranged) {
        shown = arranged
        held = nil
        pill = nil
        showRows()
    }

    private func showRows() {
        blocking = shown.blocking.filtered(by: filter)
        rest = shown.rest.filtered(by: filter)
    }

    /// The pill while `next` is held: its arrivals are the items it has and the update John sees does not, filter or no
    /// filter.
    private func pillText(for next: Arranged) -> String? {
        let seen = Set((shown.blocking.items + shown.rest.items).map(\.id))
        let newBlocking = next.blocking.items.count { !seen.contains($0.id) }
        let newRest = next.rest.items.count { !seen.contains($0.id) }
        if newBlocking > 0 { return Lines.newBlocking(newBlocking) }
        return newRest > 0 ? Lines.newArrivals(newRest) : nil
    }
}

/// One update's rows before the filter, and its counts.
private struct Arranged {
    var blocking: [StreamRow] = []
    var rest: [StreamRow] = []
    var counts: Counts?

    init() {}

    /// The rows of the items whose `stream` is not `nil` and that are not being sent, each run oldest `since` first, then by
    /// id. A run's items on hosts `health.hosts` marks unreachable gather in one row per host at its end, hosts by name,
    /// and a run with answers not sent is headed by their row.
    init(items: [Item], counts: Counts?, health: Health?, local: LocalState) {
        let down = health?.hosts?.filter { !$0.reachable } ?? []
        let downHosts = Set(down.map(\.host))
        let members = items.filter { $0.stream != nil && !local.sending.contains($0.id) }
            .sorted { ($0.since, $0.id) < ($1.since, $1.id) }

        func rows(of run: StreamRun) -> [StreamRow] {
            let inRun = members.filter { $0.run == run }
            var rows: [StreamRow] = []
            if let count = local.notSent[run], count > 0 {
                rows.append(.notSent(run: run, count: count))
            }
            rows += inRun.filter { !downHosts.contains($0.asker.host) }.map(StreamRow.item)
            for host in downHosts.sorted() {
                let gathered = inRun.filter { $0.asker.host == host }
                if !gathered.isEmpty {
                    rows.append(.unreachable(host: host, since: down.first { $0.host == host }?.since, items: gathered))
                }
            }
            return rows
        }

        blocking = rows(of: .blocking)
        rest = rows(of: .rest)
        self.counts = counts
    }
}

extension [StreamRow] {
    /// The rows' items in order, each group's in its place.
    fileprivate var items: [Item] {
        flatMap(\.items)
    }

    /// The rows `filter` leaves: the items it matches, each group cut to its items that match and dropped when none does,
    /// and the outbox's rows, which are no items.
    fileprivate func filtered(by filter: StreamFilter?) -> [StreamRow] {
        guard let filter else { return self }
        return compactMap { row in
            switch row {
            case .item(let item):
                return filter.matches(item) ? row : nil
            case .unreachable(let host, let since, let items):
                let kept = items.filter(filter.matches)
                return kept.isEmpty ? nil : .unreachable(host: host, since: since, items: kept)
            case .notSent:
                return row
            }
        }
    }
}

extension Item {
    /// The run the item shows in: `rest` for a run this build does not know, so a newer gateway's item still shows, with
    /// its unknown value, and is never hidden (C0.2).
    fileprivate var run: StreamRun {
        stream == .blocking ? .blocking : .rest
    }
}
