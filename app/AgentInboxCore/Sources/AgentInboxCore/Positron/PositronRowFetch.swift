import Foundation

/// What the stream's rows keep between their fetches of Positron text (C1.6, C3.2; rulings carried to Task 32): which items'
/// rows are on screen; the ids whose fetch is on its way; the ids a reply came back without, each at the stored `rev` it was
/// asked for at; the pace (`VisibleFetch`); and the visit, which moves on each time the app leaves the front, so that nothing
/// a fetch begun before brings back is shown. The copies with their text are the screen's own, held in memory only, which it
/// hands to `due`.
///
/// The screen calls `due` about once a second while the app is in front and hera is heard, since a paced `nil` carries no
/// time to retry at; fetches the ids it gives with `GET /v1/items?ids=`, the cache's epoch read before the call; and, unless
/// the app has left the front since (`isCurrent`), hands what the cache then holds of them to `received`, or calls `failed`
/// when no reply came.
public struct PositronRowFetch: Sendable {
    /// One fetch: the ids it names, top first and at most 50 (CC-24), and each one's stored `rev` when it was asked for.
    public struct Request: Equatable, Sendable {
        public let ids: [String]
        public let revs: [String: Int]
        /// The visit the fetch began in.
        fileprivate let visit: Int
    }

    private var pace = VisibleFetch()
    /// How many rows on screen draw each item: a row drawn anew under its next identity can come on screen before the row it
    /// replaces goes, or after, so an item is on screen until the last of its rows has gone (review 1 of Task 32).
    private var appearances: [String: Int] = [:]
    private var inFlight: Set<String> = []
    private var settled: [String: Int] = [:]
    private var visit = 0

    public init() {}

    /// The ids of the items whose rows are on screen.
    public var visible: Set<String> {
        Set(appearances.keys)
    }

    /// A row of the item `id` came on screen.
    public mutating func appeared(_ id: String) {
        appearances[id, default: 0] += 1
    }

    /// A row of the item `id` went off screen. One of an item with no row on screen changes nothing.
    public mutating func disappeared(_ id: String) {
        guard let count = appearances[id] else { return }
        appearances[id] = count > 1 ? count - 1 : nil
    }

    /// The fetch due at `now`, or `nil`. `rows` are the stored items of the rows on screen, top first, and `copies` the
    /// copies with their text that the rows hold, by id. The rows go to `VisibleFetch.due` as they show
    /// (`PositronMerge.display`), and only while one of them shows a Positron item withheld. An id is loaded, and not asked
    /// for, while its copy is current at its stored `rev`, while its fetch is on its way, and while a reply that came back
    /// without it at that `rev` settles it; never because the cache holds it. The ids given are on their way until
    /// `received` or `failed` takes the fetch.
    public mutating func due(_ rows: [Item], copies: [String: Item], now: Date) -> Request? {
        let shown = rows.map { PositronMerge.display($0, cached: copies[$0.id]) }
        guard shown.contains(where: { $0.positron && $0.withheld }) else { return nil }
        let revs = Dictionary(rows.map { ($0.id, $0.rev) }, uniquingKeysWith: { first, _ in first })
        let current = copies.filter { id, copy in revs[id].map { copy.rev >= $0 } ?? false }.keys
        let settledAtRev = settled.filter { id, rev in revs[id] == rev }.keys
        let loaded = inFlight.union(current).union(settledAtRev)
        guard let ids = pace.due(visible: shown, loaded: loaded, now: now) else { return nil }
        inFlight.formUnion(ids)
        return Request(ids: ids, revs: revs.filter { ids.contains($0.key) }, visit: visit)
    }

    /// Whether the app has stayed in front since `request` began, so that what it brings back may go into the cache.
    public func isCurrent(_ request: Request) -> Bool {
        request.visit == visit
    }

    /// The copies for the rows to show from what came back for `request`, given `held`, what the cache then holds of its
    /// ids: each copy at least at the `rev` its id was asked for at. Every other id is settled at that `rev`, so that it is
    /// not asked for again each second while it is on screen. Nothing once the app has left the front since the fetch began.
    public mutating func received(_ request: Request, held: [String: Item]) -> [String: Item] {
        guard isCurrent(request) else { return [:] }
        inFlight.subtract(request.ids)
        var copies: [String: Item] = [:]
        for id in request.ids {
            if let copy = held[id], copy.rev >= (request.revs[id] ?? 0) {
                copies[id] = copy
            } else {
                settled[id] = request.revs[id]
            }
        }
        return copies
    }

    /// No reply came for `request`: its ids may be asked for again, at the pace.
    public mutating func failed(_ request: Request) {
        guard isCurrent(request) else { return }
        inFlight.subtract(request.ids)
    }

    /// `request` failed at `now` with `error`, which `client.call` threw: its ids may be asked for again, at the pace, and
    /// after hera's 429 not before its `retry_after_s` (C3.2; M9), whatever fetch the refusal ended.
    public mutating func failed(_ request: Request, error: any Error, now: Date) {
        if case GatewayError.refused(429, let body) = error, let wait = body.error.retryAfterS {
            pace.rateLimited(for: TimeInterval(wait), at: now)
        }
        failed(request)
    }

    /// The app left the front (C1.6): nothing a fetch on its way brings back is shown, and every id may be asked for again
    /// once the app is back. The rows on screen stay as they are.
    public mutating func forget() {
        visit += 1
        inFlight = []
        settled = [:]
    }
}
