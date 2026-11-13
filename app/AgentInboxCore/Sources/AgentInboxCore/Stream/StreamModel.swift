import Foundation
import Observation

/// The device's own marks on the stream. The gateway decides each item's state, its run and every number shown (C1.1,
/// C2.5), and these are what the device knows that the gateway's snapshots do not say yet.
public struct LocalState: Equatable, Sendable {
    /// The items with a write in flight: their rows leave the stream at once, even while the list holds its arrivals, until a
    /// snapshot settles them (§6.5).
    public var sending: Set<String>
    /// The items whose answer waits in the outbox: their rows stay, marked `queued` (§9.5).
    public var queued: Set<String>
    /// By run, the outbox's answers too old to go by themselves, which wait under `Not sent ({n}) · Review` (§9.5).
    public var notSent: [StreamRun: Int]
    /// The items John has opened, whose rows lose the unopened dot (§5.2).
    public var opened: Set<String>
    /// For an item in `sending`, the line its answer bar reads, as the write on its way gives it (`AnswerFlow.sendingLines`;
    /// M11): `Sending {key}` for an answer, the write's own line without its ` · Undo` for any other.
    public var sendingLines: [String: String]
    /// For an item in `queued` whose answer waits under `Not sent ({n}) · Review`, the line its answer bar reads,
    /// `Answer 1, given 14:02 offline` (M12).
    public var reviewLines: [String: String]

    /// Each field defaults to empty, so that `LocalState()` is a device with no marks of its own.
    public init(
        sending: Set<String> = [], queued: Set<String> = [], notSent: [StreamRun: Int] = [:], opened: Set<String> = [],
        sendingLines: [String: String] = [:], reviewLines: [String: String] = [:]
    ) {
        self.sending = sending
        self.queued = queued
        self.notSent = notSent
        self.opened = opened
        self.sendingLines = sendingLines
        self.reviewLines = reviewLines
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
///
/// Holding keeps only arrivals off the list (§5.7). Everything else in an update applies at once, holding or not: a row whose
/// item left the stream goes, a row goes and comes back with the device's own `sending` mark, a changed item shows its new
/// version in its row, and the outbox's row and the numbers follow the newest update.
@MainActor @Observable
public final class StreamModel {
    /// The blocking run's rows as shown: the newest update without its held arrivals, under the filter.
    public private(set) var blocking: [StreamRow] = []
    /// The other run's rows as shown: the newest update without its held arrivals, under the filter.
    public private(set) var rest: [StreamRow] = []
    /// `{n} new blocking ↑` over held arrivals, or `{n} new ↑` when none of them is blocking; `nil` when no arrival is held
    /// (§5.7).
    public private(set) var pill: String?
    /// The ids of the items whose rows were shown when the last update came and that left the stream in it, resolved
    /// elsewhere. A row the device's `sending` mark took is not among them. Each update replaces them, so the stream screen,
    /// which cancels a swipe on such a row and shows its `reason.text` before the row fades (§5.7), reads every update's
    /// with `departed(since:)`, which two updates before one of its reads do not hide.
    public private(set) var departed: Set<String> = []
    /// The number of the last update, counted from 1, which `departed(since:)` reads by; 0 before the first.
    public private(set) var generation = 0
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
    /// The newest update, before the filter.
    private var latest = Arranged()
    /// The rows shown, before the filter: `latest` without its held arrivals.
    private var shown = Arranged()
    /// The ids in the stream that John has been shown, those the `sending` mark keeps off the list among them, so that a
    /// lifted mark brings its row back at once. An item of `latest` that is not among them is an arrival, held while holding
    /// is on.
    private var seen: Set<String> = []
    /// The ids John has been shown that left the stream while a write of this device's was on them (`local.sending`), counted
    /// among `seen` while holding: hera takes an item a write holds out of the stream, a Mark read's and a Done's as an
    /// answer's (C1.4), and an Undo gives it back, which is no arrival but the device's own mark lifted (F26). One is kept
    /// until it comes back into the stream; while the list does not hold, only while the mark is on, since every row shows
    /// then. The mark can lift a moment before the item comes back, as the Undo's reply and the item's event race; but once
    /// the mark has lifted and an update shows the item settled out of the stream, neither `held` nor `sending`, the write
    /// applied, and a later return of the item is an arrival like any other (the re-review of slice D).
    private var takenByOwnWrite: Set<String> = []
    private var holding = false
    /// Who holds the arrivals now (`setHolding(_:by:)`): the list holds while any of them does.
    private var holders: Set<String> = []
    private var lastTouch: Date?
    /// The generation each of the last 100 updates' `departed` left the stream in, less the items that have come back into
    /// the stream since (`departed(since:)`). No view draws from it.
    @ObservationIgnored private var departures: [String: Int] = [:]

    /// How many updates' departures `departed(since:)` gives at most. A screen reads after each change of its rows; one that
    /// has read none for that many updates was not drawn meanwhile, so that no finger was down on a row of it.
    private static let departuresKept = 100

    public init(now: @escaping @Sendable () -> Date) {
        self.now = now
    }

    /// The ids of the items that left the stream under a write of this device's and that the stream waits to see come back
    /// as no arrival (`takenByOwnWrite`): `update` is to be given their snapshots too, in the stream or out of it, so that one
    /// settled out of the stream is let go.
    public var awaitingReturn: Set<String> {
        takenByOwnWrite
    }

    /// Takes the stream as the gateway and the device's marks now give it. While holding, its arrivals wait behind the pill
    /// and the rest of it shows at once. `items` are the items in the stream, and may carry others out of it, which are not
    /// drawn: those of `awaitingReturn`, whose state says whether the write that took them has settled.
    public func update(items: [Item], counts: Counts?, health: Health?, local: LocalState) {
        let wasShown = Set(displayedIDs)
        latest = Arranged(items: items, counts: counts, health: health, local: local)
        departed = wasShown.subtracting(latest.members)
        generation += 1
        let generation = generation
        departures = departures.filter { !latest.members.contains($0.key) && generation - $0.value < Self.departuresKept }
        for id in departed {
            departures[id] = generation
        }
        takenByOwnWrite.formUnion(seen.intersection(local.sending))
        if !holding { takenByOwnWrite.formIntersection(local.sending) }
        let settled = items.filter { $0.stream == nil && $0.state != .held && $0.state != .sending }.map(\.id)
        takenByOwnWrite.subtract(Set(settled).subtracting(local.sending))
        seen = holding ? seen.intersection(latest.members).union(takenByOwnWrite) : latest.members
        takenByOwnWrite.subtract(latest.members)
        arrange()
    }

    /// The ids of the rows that left the stream, resolved elsewhere, in the updates after `generation` (the last 100 at
    /// most), less those whose items have come back into the stream since. It empties nothing: each screen that draws the
    /// stream, as each of an iPad's windows, reads it after each change of its rows, by the `generation` it last read, so
    /// that a second update before it reads, such as the one the outbox's flush makes when it marks an answer as sending,
    /// hides none of the first one's departures from any of them (§5.7; the ruling carried to Task 32, review 1 of Task 32;
    /// ruling on Task 32's departures, Task 35b).
    public func departed(since generation: Int) -> Set<String> {
        Set(departures.compactMap { $0.value > generation ? $0.key : nil })
    }

    /// Empties `departed`, and what `departed(since:)` gives: the rows that left were not resolved elsewhere, as when a
    /// revocation ends the pairing and every row goes with it (§13.7; ruling on Task 30's edges, Task 30b).
    func clearDeparted() {
        if !departed.isEmpty { departed = [] }
        departures = [:]
    }

    /// `Inbox {unread}`, then ` · {n} on {host}` for each unreachable host, from the newest counts.
    public var title: String {
        Lines.inboxTitle(unread: latest.counts?.unread, unreachable: latest.counts?.unreachable ?? [:])
    }

    public var blockingHeader: String {
        Lines.blockingHeader(latest.counts?.blocking)
    }

    public var restHeader: String {
        Lines.restHeader(latest.counts?.rest)
    }

    /// The stream's true order, which the pass and the pager take (§5.7): the ids of the newest update's items under the
    /// filter, the held arrivals among them, the blocking run, then the rest, each with its unreachable groups' items last.
    public var orderedIDs: [String] {
        rows.map(\.id)
    }

    /// The items of the stream's rows in its true order (`orderedIDs`): the newest update's under the filter, the held arrivals
    /// among them, the blocking run, then the rest, each unreachable group's items in its place. It is the one read of the
    /// rows' items, which the pager walks and the stream's screen opens and picks from, so that none of them reads the store
    /// for them (ruling on Task 32's rows, Task 35b).
    public var rows: [Item] {
        latest.blocking.filtered(by: filter).items + latest.rest.filtered(by: filter).items
    }

    /// The ids of the items shown, in display order: `orderedIDs` without the arrivals held behind the pill.
    public var displayedIDs: [String] {
        (blocking.items + rest.items).map(\.id)
    }

    /// The ids of the items whose rows the keys move through (§11), in display order: `displayedIDs`, but the items of an
    /// unreachable host's group that is drawn closed, whose rows do not show; a group is open when `openGroups` holds its
    /// row's id (`StreamRow.id`, `unreachable-{run}-{host}`) (ruling on Task 39's key target).
    public func keyedIDs(openGroups: Set<String>) -> [String] {
        (blocking + rest).flatMap { row -> [String] in
            if case .unreachable = row, !openGroups.contains(row.id) { return [] }
            return row.items.map(\.id)
        }
    }

    /// The item a key opens from the stream (§11), among `keyedIDs(openGroups:)`: for Return or O the one `shown`, the row the
    /// iPad's detail shows, and for J (`.next`) the one after it, for K (`.previous`) the one before it; the first while
    /// none is shown, or the one shown is not among them; `nil` past either end.
    public func keyTarget(_ action: KeyAction, from shown: String?, openGroups: Set<String>) -> String? {
        let ids = keyedIDs(openGroups: openGroups)
        guard let shown, let place = ids.firstIndex(of: shown) else { return ids.first }
        let step = action == .next ? 1 : action == .previous ? -1 : 0
        return ids.indices.contains(place + step) ? ids[place + step] : nil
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

    /// Holds arrivals while `holding` is true for `holder`: while a touch is down, or while the list is scrolled away from its
    /// top (§5.7). Each holder, a window's touches or its list's scroll, says for itself, and the list holds while any of them
    /// does, so that a lift in one of an iPad's windows lets in nothing a finger still holds in another (the re-review of
    /// slice E). Once none holds, the held arrivals show.
    public func setHolding(_ holding: Bool, by holder: String = "") {
        if holding { holders.insert(holder) } else { holders.remove(holder) }
        self.holding = !holders.isEmpty
        if !self.holding { releaseHeld() }
    }

    /// Whether the list holds its arrivals now, for any holder (`setHolding(_:by:)`).
    public var isHolding: Bool { holding }

    /// Shows the held arrivals and clears the pill; holding stays as it is. With nothing held, nothing changes, and the rows
    /// the list observes are left as they are.
    public func releaseHeld() {
        guard seen != latest.members else { return }
        seen = latest.members
        arrange()
    }

    /// Shows `latest` without the arrivals John has not been shown, and counts them in the pill.
    private func arrange() {
        shown = latest.keeping { seen.contains($0.id) }
        pill = pillText()
        showRows()
    }

    private func showRows() {
        blocking = shown.blocking.filtered(by: filter)
        rest = shown.rest.filtered(by: filter)
    }

    /// The pill over the held arrivals, the items of `latest` that John has not been shown, filter or no filter.
    private func pillText() -> String? {
        let newBlocking = latest.blocking.items.count { !seen.contains($0.id) }
        let newRest = latest.rest.items.count { !seen.contains($0.id) }
        if newBlocking > 0 { return Lines.newBlocking(newBlocking) }
        return newRest > 0 ? Lines.newArrivals(newRest) : nil
    }
}

/// One update's rows before the filter, its counts, and the ids of its items in the stream.
private struct Arranged {
    var blocking: [StreamRow] = []
    var rest: [StreamRow] = []
    var counts: Counts?
    /// The ids of the items whose `stream` is not `nil`, the ones being sent among them.
    var members: Set<String> = []

    init() {}

    /// The rows of the items whose `stream` is not `nil` and that are not being sent, each run oldest `since` first, then by
    /// id. A run's items on hosts `health.hosts` marks unreachable gather in one row per host at its end, hosts by name,
    /// and a run with answers not sent is headed by their row.
    init(items: [Item], counts: Counts?, health: Health?, local: LocalState) {
        let down = health?.hosts?.filter { !$0.reachable } ?? []
        let downHosts = Set(down.map(\.host))
        let inStream = items.filter { $0.stream != nil }
        let listed = inStream.filter { !local.sending.contains($0.id) }
            .sorted { ($0.since, $0.id) < ($1.since, $1.id) }

        func rows(of run: StreamRun) -> [StreamRow] {
            let inRun = listed.filter { $0.run == run }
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
        members = Set(inStream.map(\.id))
    }

    /// The arrangement with only the items `keep` accepts.
    func keeping(_ keep: (Item) -> Bool) -> Arranged {
        var kept = self
        kept.blocking = blocking.keeping(keep)
        kept.rest = rest.keeping(keep)
        return kept
    }
}

extension [StreamRow] {
    /// The rows' items in order, each group's in its place.
    fileprivate var items: [Item] {
        flatMap(\.items)
    }

    /// The rows with only the items `keep` accepts: each group cut to the items it accepts and dropped when none is left,
    /// and the outbox's rows, which are no items.
    fileprivate func keeping(_ keep: (Item) -> Bool) -> [StreamRow] {
        compactMap { row in
            switch row {
            case .item(let item):
                return keep(item) ? row : nil
            case .unreachable(let host, let since, let items):
                let kept = items.filter(keep)
                return kept.isEmpty ? nil : .unreachable(host: host, since: since, items: kept)
            case .notSent:
                return row
            }
        }
    }

    /// The rows `filter` leaves: the items it matches, each group cut to its items that match and dropped when none does,
    /// and the outbox's rows.
    fileprivate func filtered(by filter: StreamFilter?) -> [StreamRow] {
        guard let filter else { return self }
        return keeping(filter.matches)
    }
}

extension Item {
    /// The run the item shows in: `rest` for a run this build does not know, so a newer gateway's item still shows, with
    /// its unknown value, and is never hidden (C0.2).
    fileprivate var run: StreamRun {
        stream == .blocking ? .blocking : .rest
    }
}
