import Foundation

/// The read history's search of hera (§5.4, C3.2) as its screen holds it: what hera has answered, so far, to one query.
///
/// A search is asked for the text in the field a moment after its last character, and an answer comes when it comes, to the
/// query it was asked for. The state therefore belongs to that query. The screen reads it through `phase(of:for:)`, which
/// says `asking` of a text whose search this is not, so that what an earlier query found, or failed with, is never shown as
/// the answer to the text in the field now: after a search that found nothing, a text one character longer is being asked for,
/// not answered. And every change names the query it is of, which a state of another query ignores, so that a page that
/// comes late changes nothing.
///
/// Every end of a search is a phase the screen can draw. The first page gives the results, `Results.hasNothing` for a query
/// hera has no hit for; a first page that did not come gives the line to show (`line(for:lastSynced:)`); and a later page
/// that did not come leaves the pages before it and says so in `Results.pageLine`. Only a search that was cancelled has no
/// end: John has changed the text, whose search replaces this state, or has left the screen, which asks the same text again
/// when he comes back (`asking(_:held:)`).
public struct HistorySearch: Equatable, Sendable {
    /// How a search stands.
    public enum Phase: Equatable, Sendable {
        /// The first page is still to be asked for, or on its way: nothing is known of the query yet.
        case asking
        /// hera gave the first page.
        case found(Results)
        /// hera did not give the first page. `line` is what the screen shows: hera's refusal as it stands, or the device's own
        /// line (`HistorySearch.line(for:lastSynced:)`).
        case failed(line: String)
    }

    /// What hera has given of one query, page by page.
    public struct Results: Equatable, Sendable {
        /// The items of the pages so far that could be read, in the order hera gave them.
        public private(set) var items: [Item]
        /// How many items of those pages could not be read (`Lossy`): hits that are missing from `items`.
        public private(set) var unreadable: Int
        /// The cursor of the next page, `nil` on the last.
        public private(set) var next: String?
        /// Whether the next page is on its way.
        public private(set) var paging = false
        /// Why the page after these did not come: the line the screen shows in its place. No page is asked for after one that
        /// failed.
        public private(set) var pageLine: String?

        /// Whether hera has nothing for the query: no hit on any page, whether it could be read or not, and no page left.
        public var hasNothing: Bool {
            items.isEmpty && unreadable == 0 && next == nil
        }

        fileprivate init(items: [Item], unreadable: Int, next: String?) {
            self.items = items
            self.unreadable = unreadable
            self.next = next
        }

        /// The page that follows the last, which has come. It also ends the line of a page that did not: two requests for one
        /// cursor can be out together, and the one that came is the answer, whichever of the two was told first.
        fileprivate mutating func append(items: [Item], unreadable: Int, next: String?) {
            self.items += items
            self.unreadable += unreadable
            self.next = next
            paging = false
            pageLine = nil
        }

        fileprivate mutating func beginPage() {
            paging = true
        }

        /// The page that follows the last did not come.
        fileprivate mutating func miss(_ line: String) {
            paging = false
            pageLine = line
        }
    }

    /// The query the state is of, as `trimmed(_:)` gives it.
    public let query: String
    /// How the search of `query` stands.
    public private(set) var phase: Phase

    /// The state of a search of `query`, whose first page is still to be asked for.
    public init(query: String) {
        self.query = query
        phase = .asking
    }

    /// What John typed without the blanks around it: what is searched for. Nothing is searched while it is empty.
    public static func trimmed(_ typed: String) -> String {
        typed.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// The state to hold once the search of `query`, a text that is not empty, is to be asked: `held` when it is the state of this
    /// very text, which stands, with what it has, until the new answer replaces it, as when the screen comes back from a chat; any
    /// other state is another query's, and gives way to a new one, `asking`.
    public static func asking(_ query: String, held: HistorySearch?) -> HistorySearch {
        if let held, held.query == query { return held }
        return HistorySearch(query: query)
    }

    /// How the search of the text in the field, `typed`, stands: `nil` while the text holds nothing to search for; `search`'s
    /// own phase when `search` is of this text; and `asking` otherwise, including when `search` is `nil`, since the state of
    /// another text says nothing of this one.
    public static func phase(of search: HistorySearch?, for typed: String) -> Phase? {
        let query = trimmed(typed)
        guard !query.isEmpty else { return nil }
        guard let search, search.query == query else { return .asking }
        return search.phase
    }

    /// hera's page of `query`, the one that follows `cursor`, `nil` for the first. The first page gives the results, whatever
    /// stood before it; a later page follows the results when they end at `cursor`, and is dropped when they do not, as is any
    /// page of another query. The items of the page that cannot be read are counted, not dropped unseen.
    public mutating func took(_ page: HistoryResponse, for query: String, after cursor: String?) {
        guard query == self.query else { return }
        let items = page.items.compactMap(\.value)
        let unreadable = page.items.count - items.count
        guard let cursor else {
            phase = .found(Results(items: items, unreadable: unreadable, next: page.nextCursor))
            return
        }
        guard case .found(var results) = phase, results.next == cursor else { return }
        results.append(items: items, unreadable: unreadable, next: page.nextCursor)
        phase = .found(results)
    }

    /// The page of `query` that follows `cursor`, `nil` for the first, did not come, and `line` is why (`line(for:lastSynced:)`).
    /// A first page that did not come ends the search with it; a later page leaves the results as they are and no page is
    /// asked for after it. A page of another query, or one the results no longer wait for, is ignored.
    public mutating func missed(_ line: String, for query: String, after cursor: String?) {
        guard query == self.query else { return }
        guard let cursor else {
            phase = .failed(line: line)
            return
        }
        guard case .found(var results) = phase, results.next == cursor else { return }
        results.miss(line)
        phase = .found(results)
    }

    /// The cursor of the page to ask for next, and the page is marked as on its way; `nil` when none is due: the last page has
    /// come, one is on its way, or one did not come.
    public mutating func askForNextPage() -> String? {
        guard case .found(var results) = phase, !results.paging, results.pageLine == nil, let cursor = results.next else {
            return nil
        }
        results.beginPage()
        phase = .found(results)
        return cursor
    }

    /// The line that ends a search whose page did not come, for the `error` that `GatewayClient.call` threw; `nil` for a search
    /// that was cancelled, which ends nothing.
    /// - hera's refusal: its `error.reason`, as it stands (C0.6);
    /// - no listener answered: the offline line, `lastSynced` being the time hera last answered as `Lines.hm` gives it, `nil`
    ///   when it never has;
    /// - anything else, such as an answer that cannot be read, a pairing that has ended or a key that cannot be used:
    ///   `Lines.searchFailed`.
    public static func line(for error: any Error, lastSynced: String?) -> String? {
        if error is CancellationError { return nil }
        switch error as? GatewayError {
        case .refused(_, let body)?: return body.error.reason
        case .transport?: return Lines.offline(lastSynced: lastSynced)
        default: return Lines.searchFailed
        }
    }
}
