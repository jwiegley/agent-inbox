import AgentInboxFixtures
import Foundation
import Testing

@testable import AgentInboxCore

/// The state of the read history's search (§5.4, C3.2): which query an answer belongs to, what each end of a search shows, and
/// the words it shows (review 1 of Task 35).
@Suite struct HistorySearchTests {
    let items = Array(Fixtures.streamBasicItems().prefix(4))

    /// hera's page of the history: `items` that could be read, `unreadable` that could not, and the cursor of the next page.
    func page(_ items: [Item], unreadable: Int = 0, next: String? = nil) -> HistoryResponse {
        HistoryResponse(
            items: items.map { Lossy(value: $0) } + Array(repeating: Lossy<Item>(value: nil), count: unreadable),
            nextCursor: next, head: 1)
    }

    /// The results of `search` for its own query, or a failure of the test.
    func results(_ search: HistorySearch, sourceLocation: SourceLocation = #_sourceLocation) -> HistorySearch.Results? {
        guard case .found(let results)? = HistorySearch.phase(of: search, for: search.query) else {
            Issue.record("the search is not found: \(String(describing: search.phase))", sourceLocation: sourceLocation)
            return nil
        }
        return results
    }

    // MARK: Whose answer it is

    @Test func nothingIsSearchedForABlankTextAndAnUnaskedTextIsBeingAsked() {
        #expect(HistorySearch.phase(of: nil, for: "") == nil)
        #expect(HistorySearch.phase(of: nil, for: " \n\t ") == nil)
        #expect(HistorySearch.phase(of: HistorySearch(query: "zeb"), for: "") == nil)
        #expect(HistorySearch.phase(of: nil, for: "zeb") == .asking)
        #expect(HistorySearch.phase(of: HistorySearch(query: "zeb"), for: "zeb") == .asking)
        #expect(HistorySearch.trimmed("  zeb \n") == "zeb")
        // The blanks around the text are not part of what it is asked for.
        #expect(HistorySearch.phase(of: HistorySearch(query: "zeb"), for: " zeb ") == .asking)
    }

    /// After `zeb` found nothing, `zebr` is being asked for, not answered: the field's text is one character longer than the
    /// query the state answers, whatever the state holds.
    @Test func whatOneQueryFoundIsNotTheAnswerToALongerText() throws {
        var search = HistorySearch(query: "zeb")
        search.took(page([]), for: "zeb", after: nil)
        let none = try #require(results(search))
        #expect(none.hasNothing)
        #expect(HistorySearch.phase(of: search, for: "zeb") == .found(none))
        #expect(HistorySearch.phase(of: search, for: "zebr") == .asking)
        #expect(HistorySearch.phase(of: search, for: "ze") == .asking)
        #expect(HistorySearch.phase(of: search, for: "") == nil)
    }

    @Test func whatOneQueryFailedWithIsNotTheAnswerToAnotherText() {
        var search = HistorySearch(query: "zeb")
        search.missed("Offline · last synced 14:02", for: "zeb", after: nil)
        #expect(HistorySearch.phase(of: search, for: "zeb") == .failed(line: "Offline · last synced 14:02"))
        #expect(HistorySearch.phase(of: search, for: "zebr") == .asking)
    }

    /// The screen asks again for the text it came back with from a chat, and its results stay where John left them until the
    /// new answer comes; the state of any other text gives way to a new one, `asking`.
    @Test func aStateOfTheSameTextStandsWhileItIsAskedAgainAndAnotherTextsGivesWay() throws {
        var search = HistorySearch(query: "suite")
        search.took(page([items[0]], next: "c1"), for: "suite", after: nil)
        #expect(HistorySearch.asking("suite", held: search) == search)
        #expect(try #require(results(HistorySearch.asking("suite", held: search))).items.map(\.id) == [items[0].id])

        #expect(HistorySearch.asking("suites", held: search) == HistorySearch(query: "suites"))
        #expect(HistorySearch.asking("suite", held: nil) == HistorySearch(query: "suite"))
        var failed = HistorySearch(query: "zeb")
        failed.missed("Offline", for: "zeb", after: nil)
        #expect(HistorySearch.asking("zebr", held: failed) == HistorySearch(query: "zebr"))
        // Back at the text that failed, the failure stands until it is asked again: it is that text's own.
        #expect(HistorySearch.asking("zeb", held: failed) == failed)
    }

    @Test func aPageOfAnotherQueryChangesNothing() {
        var search = HistorySearch(query: "zeb")
        search.took(page(items), for: "ze", after: nil)
        search.missed("Offline", for: "zebr", after: nil)
        #expect(search == HistorySearch(query: "zeb"))
        search.took(page([items[0]], next: "c1"), for: "zeb", after: nil)
        let before = search
        search.took(page([items[1]]), for: "zebr", after: "c1")
        search.missed("Offline", for: "zebr", after: "c1")
        #expect(search == before)
    }

    // MARK: The pages

    @Test func theFirstPageGivesTheResultsAndEachLaterOneFollowsThem() throws {
        var search = HistorySearch(query: "suite")
        search.took(page([items[0], items[1]], next: "c1"), for: "suite", after: nil)
        var got = try #require(results(search))
        #expect(got.items.map(\.id) == [items[0].id, items[1].id] && got.next == "c1" && !got.paging && !got.hasNothing)

        #expect(search.askForNextPage() == "c1")
        got = try #require(results(search))
        #expect(got.paging)
        // The page on its way is asked for once.
        #expect(search.askForNextPage() == nil)

        search.took(page([items[2]], next: "c2"), for: "suite", after: "c1")
        got = try #require(results(search))
        #expect(got.items.map(\.id) == [items[0].id, items[1].id, items[2].id] && got.next == "c2" && !got.paging)

        #expect(search.askForNextPage() == "c2")
        search.took(page([items[3]]), for: "suite", after: "c2")
        got = try #require(results(search))
        #expect(got.items.count == 4 && got.next == nil && !got.paging)
        #expect(search.askForNextPage() == nil)
    }

    @Test func aPageTheResultsNoLongerWaitForIsDropped() throws {
        var search = HistorySearch(query: "suite")
        search.took(page([items[0]], next: "c1"), for: "suite", after: nil)
        #expect(search.askForNextPage() == "c1")
        // A page after a cursor the results do not end at, such as one asked for before a first page replaced them.
        search.took(page([items[1]]), for: "suite", after: "c0")
        search.missed("Offline", for: "suite", after: "c0")
        let got = try #require(results(search))
        #expect(got.items.map(\.id) == [items[0].id] && got.next == "c1" && got.paging && got.pageLine == nil)
    }

    @Test func aFirstPageReplacesWhatStood() throws {
        var search = HistorySearch(query: "suite")
        search.took(page([items[0]], next: "c1"), for: "suite", after: nil)
        #expect(search.askForNextPage() == "c1")
        search.took(page([items[2], items[3]]), for: "suite", after: nil)
        let got = try #require(results(search))
        #expect(got.items.map(\.id) == [items[2].id, items[3].id] && got.next == nil && !got.paging)
        // A first page that did not come ends the search, whatever stood.
        search.missed("Search failed.", for: "suite", after: nil)
        #expect(search.phase == .failed(line: "Search failed."))
        search.took(page([items[1]]), for: "suite", after: nil)
        #expect(results(search)?.items.map(\.id) == [items[1].id])
    }

    // MARK: The ends

    /// hera has nothing for a query only when no page holds a hit, one that can be read or one that cannot, and none is left.
    @Test func nothingIsFoundOnlyWhenHeraHasNoHitAndNoPageIsLeft() throws {
        var search = HistorySearch(query: "q")
        search.took(page([]), for: "q", after: nil)
        #expect(try #require(results(search)).hasNothing)

        search.took(page([], unreadable: 2), for: "q", after: nil)
        var got = try #require(results(search))
        #expect(got.items.isEmpty && got.unreadable == 2 && !got.hasNothing)

        search.took(page([], next: "c1"), for: "q", after: nil)
        got = try #require(results(search))
        #expect(got.items.isEmpty && got.unreadable == 0 && !got.hasNothing)

        // The later pages add the hits that could not be read to those of the first.
        #expect(search.askForNextPage() == "c1")
        search.took(page([items[0]], unreadable: 1), for: "q", after: "c1")
        got = try #require(results(search))
        #expect(got.items.map(\.id) == [items[0].id] && got.unreadable == 1 && !got.hasNothing)
    }

    @Test func aFirstPageThatDidNotComeEndsTheSearchWithItsLine() {
        var search = HistorySearch(query: "q")
        search.missed("Chat with this session in the pane for now.", for: "q", after: nil)
        #expect(search.phase == .failed(line: "Chat with this session in the pane for now."))
        // Nothing is asked for after it.
        #expect(search.askForNextPage() == nil)
    }

    @Test func aLaterPageThatDidNotComeKeepsTheEarlierPagesAndSaysSo() throws {
        var search = HistorySearch(query: "q")
        search.took(page([items[0]], next: "c1"), for: "q", after: nil)
        #expect(search.askForNextPage() == "c1")
        search.missed("Offline · last synced 14:02", for: "q", after: "c1")
        let got = try #require(results(search))
        #expect(got.items.map(\.id) == [items[0].id] && got.next == "c1")
        #expect(got.pageLine == "Offline · last synced 14:02" && !got.paging)
        #expect(search.askForNextPage() == nil)
    }

    /// Two requests for one cursor can be out together: the screen asks its first page again, as it does coming back from a
    /// chat, while a later page is on its way, and the spinner at the new cursor asks for it again. If the first to be told
    /// is a failure and the other a page, the page that came is the answer, and the failure's line goes (re-review 1, N1).
    @Test func aLaterPageThatComesAfterAFailureAtItsCursorEndsTheLine() throws {
        var search = HistorySearch(query: "q")
        search.took(page([items[0]], next: "c1"), for: "q", after: nil)
        #expect(search.askForNextPage() == "c1")
        search.missed("Offline · last synced 14:02", for: "q", after: "c1")
        #expect(try #require(results(search)).pageLine == "Offline · last synced 14:02")
        search.took(page([items[1]], next: "c2"), for: "q", after: "c1")
        let got = try #require(results(search))
        #expect(got.items.map(\.id) == [items[0].id, items[1].id] && got.next == "c2")
        #expect(got.pageLine == nil && !got.paging)
        // The page after it is asked for again.
        #expect(search.askForNextPage() == "c2")
    }

    // MARK: Why a page did not come

    @Test func theLineOfAFailureIsHerasOwnOrTheDevicesOwn() throws {
        let body = try WireCoding.decoder.decode(
            GatewayErrorBody.self,
            from: Data(#"{"error":{"code":"unauthorized","reason":"Not allowed.","args":{}}}"#.utf8))
        #expect(HistorySearch.line(for: GatewayError.refused(status: 403, body: body), lastSynced: "14:02") == "Not allowed.")
        for failure in [TransportError.notConnected, .lost, .pinMismatch] {
            #expect(
                HistorySearch.line(for: GatewayError.transport(failure), lastSynced: "14:02")
                    == "Offline · last synced 14:02")
        }
        #expect(HistorySearch.line(for: GatewayError.transport(.lost), lastSynced: nil) == "Offline")
        // An answer that cannot be read, a pairing that has ended and an error of the keys or the journal each end the search.
        let others: [any Error] = [GatewayError.decoding("HistoryResponse"), GatewayError.notPaired, URLError(.badURL)]
        for failure in others {
            #expect(HistorySearch.line(for: failure, lastSynced: "14:02") == "Search failed.")
        }
        // A search that was cancelled ends nothing.
        #expect(HistorySearch.line(for: CancellationError(), lastSynced: "14:02") == nil)
    }

    // MARK: Its words

    @Test func theWordsOfTheSearchReadAsWritten() {
        #expect(Lines.searchFoundNothing == "Nothing found.")
        #expect(Lines.searchFailed == "Search failed.")
        // The line of the hits that cannot be read is the sync's.
        #expect(Lines.itemsCouldNotBeRead(1) == "1 item could not be read")
        #expect(Lines.itemsCouldNotBeRead(2) == "2 items could not be read")
    }
}
