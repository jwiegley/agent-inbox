import Foundation

/// What the stream screen draws of `StreamModel`'s rows, so that nothing moves under John's finger (§5.7; rulings carried to
/// Task 32): each item's row under an identity that a change of the item moves on, and a move of its place while a finger is
/// down, so that the row is drawn anew and a swipe on it ends; and each row whose item left the stream while a finger was
/// down, kept where it was for 2 s (`keptFor`), reading its stored item's `reason.text`, such as `Answered in the pane: B`,
/// before it fades.
///
/// The screen draws `rows(_:_:)` of each run, calls `update(from:fingerDown:stored:)` after each change of the model's rows,
/// which reads the model's departures since it last read them (`StreamModel.departed(since:)`) whether a finger is down or
/// not, and calls `expire(_:fingerDown:)` with each ticket `update` gave, once that row has been kept for `keptFor`. Only a
/// row drawn at the top of its run is kept: one inside an unreachable host's group, which no one can answer, leaves at once,
/// and so does every row that leaves while no finger is down. Each screen keeps its own, so that each of an iPad's windows
/// reads every update's departures (ruling on Task 32's departures, Task 35b).
///
/// A place is counted down both runs: each item's row, each item of a group in turn, and each other row, the outbox's and
/// the kept ones among them, as one.
public struct DrawnStream: Equatable, Sendable {
    /// How long a row whose item left the stream while a finger was down stays where it was (§5.7).
    public static let keptFor: Duration = .seconds(2)

    /// A row as the screen draws it: one of the model's, or one kept where it was after its item left.
    public struct Row: Identifiable, Equatable, Sendable {
        public enum Content: Equatable, Sendable {
            case item(Item)
            case unreachable(host: String, since: WireTime?, items: [Item])
            case notSent(run: StreamRun, count: Int)
            /// A row kept where it was after its item left the stream while a finger was down: the stored item, which left
            /// with its `reason`, or the item as last drawn when the store has none.
            case departing(Item)
        }

        /// The row's identity in the list: `{item id}#{generation}` for an item's row, the model's row id for a group's and
        /// the outbox's, and `departing-{item id}` for a row kept.
        public let id: String
        public let content: Content
        /// The name of the row's place in its run: its item's id, or the row's own id.
        let place: String

        /// The items of the stream the row draws: its item, a group's items, or none.
        var items: [Item] {
            switch content {
            case .item(let item): [item]
            case .unreachable(_, _, let items): items
            case .notSent, .departing: []
            }
        }
    }

    /// A row kept after its item left: the item, the run and the index among the run's rows it was drawn at, and the ticket
    /// that `expire` takes.
    private struct Kept: Equatable, Sendable {
        let item: Item
        let run: StreamRun
        let index: Int
        let ticket: Int
    }

    private var kept: [Kept] = []
    /// The last ticket given.
    private var lastTicket = 0
    /// The model's `generation` when its departures were last read; `nil` before the first update, before which nothing was
    /// drawn that could have left.
    private var departuresRead: Int?
    /// The model's rows of each run as last noted, which a kept row's expiry notes again (`expire(_:fingerDown:)`).
    private var notedRows: [StreamRun: [StreamRow]] = [:]
    /// As last noted: each drawn item's place, its digest and the item, each run's rows by the names of their places, and
    /// the generation each item's row identity carries.
    private var places: [String: Int] = [:]
    private var digests: [String: String] = [:]
    private var items: [String: Item] = [:]
    private var runs: [StreamRun: [String]] = [:]
    private var generations: [String: Int] = [:]

    public init() {}

    /// Whether a row is kept where it was, which keeps the stream from reading clear.
    public var isKeeping: Bool {
        !kept.isEmpty
    }

    /// The identity of the row of the item `id`, at the top of its run or inside a group: `{id}#{generation}`.
    public func key(of id: String) -> String {
        "\(id)#\(generations[id] ?? 0)"
    }

    /// The place of the item `id` among the rows last noted, counted down both runs; `nil` for an item not drawn.
    public func place(of id: String) -> Int? {
        places[id]
    }

    /// The items of `ids` as last noted, top first: the rows on screen, whose Positron text is fetched top first. An id not
    /// drawn, a kept row's among them, is passed over.
    public func onScreen(_ ids: Set<String>) -> [Item] {
        ids.compactMap { items[$0] }.sorted { (places[$0.id] ?? .max) < (places[$1.id] ?? .max) }
    }

    /// The rows to draw of `run`, given the model's `rows` of it: each of them, an item's under its identity, and the rows
    /// kept in the run, each at the index it was drawn at, or last when the run has fewer rows now.
    public func rows(_ run: StreamRun, _ rows: [StreamRow]) -> [Row] {
        var drawn = rows.map { row -> Row in
            switch row {
            case .item(let item):
                Row(id: key(of: item.id), content: .item(item), place: item.id)
            case .unreachable(let host, let since, let items):
                Row(id: row.id, content: .unreachable(host: host, since: since, items: items), place: row.id)
            case .notSent(let run, let count):
                Row(id: row.id, content: .notSent(run: run, count: count), place: row.id)
            }
        }
        for row in kept.filter({ $0.run == run }).sorted(by: { ($0.index, $0.ticket) < ($1.index, $1.ticket) }) {
            let id = "departing-\(row.item.id)"
            drawn.insert(Row(id: id, content: .departing(row.item), place: id), at: min(row.index, drawn.count))
        }
        return drawn
    }

    /// Takes a change of `stream`'s rows: the model's departures since the screen last read them, each of whose rows is kept
    /// where it was drawn while `fingerDown`, with the item `stored` gives for its id, or as last drawn; a kept row whose item
    /// is shown again goes at once. Then notes what the screen now draws, moving on the generation of each item whose digest
    /// changed since it was last noted, or, while `fingerDown`, whose place did. Returns the tickets of the rows it began
    /// keeping, each for `expire` once its row has been kept for `keptFor`.
    @MainActor
    public mutating func update(from stream: StreamModel, fingerDown: Bool, stored: (String) -> Item?) -> [Int] {
        let departed = departuresRead.map { stream.departed(since: $0) } ?? []
        departuresRead = stream.generation
        let shown = Set(stream.displayedIDs)
        kept.removeAll { shown.contains($0.item.id) }
        var tickets: [Int] = []
        if fingerDown {
            for id in departed.sorted() {
                if let ticket = keep(id, stored: stored) { tickets.append(ticket) }
            }
        }
        note([.blocking: stream.blocking, .rest: stream.rest], fingerDown: fingerDown)
        return tickets
    }

    /// Lets the row kept under `ticket` go, and notes again what the screen draws of the model's rows as last noted, never as
    /// the model holds them now: an update the screen has yet to take may have taken a row away, whose place `update` then
    /// needs to keep it reading its reason (ruling on Task 32's kept rows, Task 35b). A ticket whose row has gone, because
    /// its item came back or it expired, changes nothing.
    public mutating func expire(_ ticket: Int, fingerDown: Bool) {
        guard let index = kept.firstIndex(where: { $0.ticket == ticket }) else { return }
        kept.remove(at: index)
        note(notedRows, fingerDown: fingerDown)
    }

    /// Keeps the row of the item `id` where it was drawn, at the top of its run, unless it is kept already; returns its
    /// ticket.
    private mutating func keep(_ id: String, stored: (String) -> Item?) -> Int? {
        guard !kept.contains(where: { $0.item.id == id }), let place = topLevelPlace(of: id),
              let item = stored(id) ?? items[id]
        else { return nil }
        lastTicket += 1
        kept.append(Kept(item: item, run: place.run, index: place.index, ticket: lastTicket))
        return lastTicket
    }

    /// The run and the index among its rows of the row last noted for the item `id`; `nil` for an item drawn inside a group
    /// or not drawn.
    private func topLevelPlace(of id: String) -> (run: StreamRun, index: Int)? {
        for run in [StreamRun.blocking, .rest] {
            if let index = runs[run]?.firstIndex(of: id) { return (run, index) }
        }
        return nil
    }

    /// Notes what the screen draws of the model's rows of each run, `modelRows`, and moves on the generation of each item
    /// whose digest changed since it was last noted, or, while `fingerDown`, whose place did.
    private mutating func note(_ modelRows: [StreamRun: [StreamRow]], fingerDown: Bool) {
        var places: [String: Int] = [:]
        var digests: [String: String] = [:]
        var items: [String: Item] = [:]
        var runs: [StreamRun: [String]] = [:]
        var place = 0
        for run in [StreamRun.blocking, .rest] {
            for row in rows(run, modelRows[run] ?? []) {
                runs[run, default: []].append(row.place)
                if row.items.isEmpty { place += 1 }
                for item in row.items {
                    places[item.id] = place
                    digests[item.id] = item.displayDigest
                    items[item.id] = item
                    place += 1
                }
            }
        }
        var generations: [String: Int] = [:]
        for (id, place) in places {
            let changed = self.digests[id].map { $0 != digests[id] } ?? false
            let moved = fingerDown && (self.places[id].map { $0 != place } ?? false)
            generations[id] = (self.generations[id] ?? 0) + (changed || moved ? 1 : 0)
        }
        self.places = places
        self.digests = digests
        self.items = items
        self.runs = runs
        self.generations = generations
        notedRows = modelRows
    }
}
