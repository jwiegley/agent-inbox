import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The pass's rules beyond `PassTests`: what `next` passes over and what it never does, how `previous` and `position` read the
/// order, each segment of the line that ends a pass and the place it takes, and a pass worked through the stream model and the
/// fixture's counts.
///
/// The app imports `AgentInboxCore` without `@testable` (PP-20), and so does this file: it compiles only while every type and
/// member it uses is `public`.
@Suite struct PassContractTests {
    /// 2026-11-07T22:20:05Z, the clock the fixtures are read at; 14:20:05 in Los Angeles.
    let t0 = Date(timeIntervalSince1970: 1_794_090_005)
    let tz = TimeZone(identifier: "America/Los_Angeles")!

    /// Items of the fixture: two routine polls on hera, a yes/no on andoria-08, a poll and a notice on clio, the chat on hera
    /// whose turn is John's, and a second chat, a page's, also John's.
    let heraA = "qna:2b3b5c56de32", heraB = "qna:7d0e4b1c9a2f", andoria = "qna:4a5b6c7d8e9f", clioPoll = "qna:c1c2c3c4c5c6"
    let clioNotice = "page:00112233445566778899aabbccddeeff", chatId = "chat:48d63b54-1793914207"
    let pageChat = "page:fedcba9876543210fedcba9876543210"
    /// An id of no item.
    let stranger = "qna:0a0a0a0a0a0a"

    // MARK: Helpers

    /// The fixture's items by id, with `change` made to them.
    func fixtureItems(_ change: (inout [String: Item]) -> Void = { _ in }) -> [String: Item] {
        var items = Dictionary(uniqueKeysWithValues: Fixtures.streamBasicItems().map { ($0.id, $0) })
        change(&items)
        return items
    }

    /// A pass that skipped and marked read these ids.
    func pass(skipping skipped: [String] = [], markedRead: [String] = []) -> Pass {
        var pass = Pass()
        for id in skipped { pass.skip(id) }
        for id in markedRead { pass.noteMarkedRead(id) }
        return pass
    }

    func next(
        _ order: [String], items: [String: Item]? = nil, pass: Pass = Pass(), unreachable: Set<String> = [],
        excluded: Set<String> = []
    ) -> String? {
        Advance.next(order: order, items: items ?? fixtureItems(), pass: pass, unreachable: unreachable, excluded: excluded)
    }

    func endLine(
        _ order: [String], items: [String: Item]? = nil, pass: Pass = Pass(), unreachable: [String: Int] = [:],
        stillWaiting: Int = 0, at: Date? = nil, zone: TimeZone? = nil
    ) -> String {
        Advance.endLine(
            order: order, items: items ?? fixtureItems(), pass: pass, unreachable: unreachable, stillWaiting: stillWaiting,
            syncedAt: at ?? t0, timeZone: zone ?? tz)
    }

    /// The fixture's items with the chats `ids` held by the agent.
    func agentHolds(_ ids: String...) -> [String: Item] {
        fixtureItems { items in
            for id in ids { items[id]?.chat?.turn = .agent }
        }
    }

    /// Compiles only for a type that is `Equatable` and `Sendable`, which the brief makes `Pass`.
    func isEquatableAndSendable<T: Equatable & Sendable>(_ type: T.Type) -> Bool {
        true
    }

    // MARK: Pass

    @Test func aNewPassHoldsNothingAndPassesAreEqualOnlyWhenTheyHoldTheSame() {
        #expect(Pass().skipped.isEmpty && Pass().markedRead.isEmpty)
        #expect(isEquatableAndSendable(Pass.self))
        #expect(Pass() == Pass())
        #expect(pass(skipping: [heraA, heraB]) == pass(skipping: [heraB, heraA]))
        #expect(pass(skipping: [heraA]) != Pass() && pass(markedRead: [heraA]) != Pass())
        #expect(pass(skipping: [heraA]) != pass(markedRead: [heraA]))
        #expect(pass(skipping: [heraA]) != pass(skipping: [heraB]))
    }

    @Test func skippingAndMarkingReadFillTwoSeparateSetsOnceEach() {
        var pass = Pass()
        pass.skip(heraA)
        pass.skip(heraB)
        pass.skip(heraA)
        #expect(pass.skipped == [heraA, heraB] && pass.markedRead.isEmpty)
        pass.noteMarkedRead(andoria)
        pass.noteMarkedRead(andoria)
        #expect(pass.skipped == [heraA, heraB] && pass.markedRead == [andoria])
    }

    @Test func aPassCrossesConcurrencyDomainsAsAValue() async {
        let original = pass(skipping: [heraA])
        var copy = original
        copy.skip(heraB)
        let seen = await Task.detached { original.skipped }.value
        #expect(seen == [heraA] && copy.skipped == [heraA, heraB])
    }

    // MARK: next

    @Test func nextStartsFromTheTopEachTimeSoAnArrivalComesFirst() {
        let stream = [heraA, heraB, andoria, "qna:9f3c0d1e2a4b", "stq:ingest-steward:ingest-2"]
        var pass = Pass()
        var visited: [String] = []
        for _ in 0..<3 {
            let id = next(stream, pass: pass)
            visited.append(id ?? "nil")
            if let id { pass.skip(id) }
        }
        #expect(visited == [heraA, heraB, andoria])

        // A blocking item arrives at the top while three are skipped: it comes next, ahead of the two not yet shown.
        var arrival = fixtureItems()[heraA]!
        arrival.id = stranger
        arrival.tag = String(repeating: "0", count: 16)
        let items = fixtureItems { $0[stranger] = arrival }
        #expect(next([stranger] + stream, items: items, pass: pass) == stranger)
        pass.skip(stranger)
        #expect(next([stranger] + stream, items: items, pass: pass) == "qna:9f3c0d1e2a4b")
    }

    @Test func nextPassesOverExactlyTheSkippedAndTheExcludedIds() {
        let order = [heraA, heraB, andoria, "qna:9f3c0d1e2a4b", "stq:nix-steward:nix-4"]
        #expect(next(order) == heraA)
        #expect(next(order, pass: pass(skipping: [heraA])) == heraB)
        #expect(next(order, excluded: [heraA]) == heraB)
        #expect(next(order, pass: pass(skipping: [heraA, andoria]), excluded: [heraB, "qna:9f3c0d1e2a4b"])
                == "stq:nix-steward:nix-4")
        // An id the order lacks changes nothing.
        #expect(next(order, pass: pass(skipping: [stranger]), excluded: ["qna:eeeeeeeeeeee"]) == heraA)
        // Marking read is not skipping: the gateway has the item in the stream again (§4.7), and the order is its word.
        #expect(next(order, pass: pass(markedRead: [heraA])) == heraA)
    }

    @Test func nextPassesOverAnItemOnlyWhileItsHostIsUnreachable() {
        let order = [clioPoll, andoria, heraA]
        #expect(next(order) == clioPoll)
        #expect(next(order, unreachable: ["clio"]) == andoria)
        #expect(next(order, unreachable: ["clio", "andoria-08"]) == heraA)
        #expect(next(order, unreachable: ["andoria-08"]) == clioPoll)
        #expect(next(order, unreachable: ["hera"]) == clioPoll)
        #expect(next([heraA, clioPoll], unreachable: ["hera"]) == clioPoll)
        #expect(next(order, unreachable: ["clio", "andoria-08", "hera"]) == nil)
    }

    @Test func hostNamesAreComparedAsTheyStand() {
        let shouting = fixtureItems { $0[clioPoll]?.asker.host = "Clio" }
        #expect(next([clioPoll, heraA], items: shouting, unreachable: ["clio"]) == clioPoll)
        #expect(next([clioPoll, heraA], unreachable: ["Clio"]) == clioPoll)
        #expect(next([clioPoll, heraA], items: shouting, unreachable: ["Clio"]) == heraA)
        // And in the line: a name is shown as the gateway sent it, and counts only the items on that very host.
        #expect(endLine([clioPoll, heraA], items: shouting, pass: pass(skipping: [clioPoll]), unreachable: ["clio": 2])
                == "End of stream · 2 on clio · 1 skipped")
        #expect(endLine([clioPoll, heraA], items: shouting, pass: pass(skipping: [clioPoll]), unreachable: ["Clio": 2])
                == "End of stream · 2 on Clio")
    }

    @Test func nextPassesOverAChatOnlyWhileTheAgentHoldsTheTurn() {
        #expect(next([chatId, heraA], items: agentHolds(chatId)) == heraA)
        #expect(next([chatId, heraA]) == chatId)
        // The turn is the chat's own, whatever the id: a page's chat is a chat too.
        #expect(next([pageChat, heraA], items: agentHolds(pageChat)) == heraA)
        #expect(next([pageChat, heraA]) == pageChat)
        // A turn this build does not know is never read as the agent's: the item shows as needing the pane (C0.2).
        #expect(next([chatId, heraA], items: fixtureItems { $0[chatId]?.chat?.turn = "whoever" }) == chatId)
        // A poll or a notice has no turn to pass over: the notice after the held chat is the next.
        #expect(next([chatId, clioNotice, heraA], items: agentHolds(chatId)) == clioNotice)
    }

    @Test func nextKeepsWhatItCannotJudgeAndNeverHidesWhatItCannotAnswer() {
        // An id with no item: nothing known about it makes it unreachable or the agent's.
        #expect(next([stranger, heraA], items: [:], unreachable: ["clio"]) == stranger)
        // Values this build does not know: the item stays in the pass, to show as needing the pane (C0.2).
        let odd = fixtureItems { items in
            items[heraA]?.kind = "newkind"
            items[heraA]?.state = "newstate"
            items[heraA]?.stream = "newrun"
        }
        #expect(odd[heraA]?.hasUnknownValues == true)
        #expect(next([heraA, heraB], items: odd) == heraA)
        // Membership is the order's: next reads neither the state nor the stream of what the order lists.
        let gone = fixtureItems { items in
            items[heraA]?.state = .answered
            items[heraA]?.stream = nil
        }
        #expect(next([heraA, heraB], items: gone) == heraA)
    }

    @Test func nextIsNilWhenEveryIdIsPassedOver() {
        #expect(next([]) == nil)
        #expect(next([heraA, heraB], pass: pass(skipping: [heraA, heraB])) == nil)
        #expect(next([heraA, heraB], excluded: [heraA, heraB]) == nil)
        // One of each reason: skipped, sending or queued, on an unreachable host and held by the agent.
        #expect(next([heraA, heraB, clioPoll, chatId], items: agentHolds(chatId), pass: pass(skipping: [heraA]),
                     unreachable: ["clio"], excluded: [heraB]) == nil)
    }

    // MARK: previous and position

    @Test func previousIsTheIdJustBefore() {
        let order = [heraA, heraB, andoria]
        #expect(Advance.previous(of: heraB, order: order) == heraA)
        #expect(Advance.previous(of: andoria, order: order) == heraB)
        #expect(Advance.previous(of: heraA, order: order) == nil)
        #expect(Advance.previous(of: stranger, order: order) == nil)
        #expect(Advance.previous(of: heraA, order: [heraA]) == nil)
        #expect(Advance.previous(of: heraA, order: []) == nil)
    }

    @Test func positionCountsFromOneAndShowsTheGatewaysTotal() {
        let order = [heraA, heraB, andoria]
        #expect(Advance.position(of: heraA, order: order, total: 44) == "1 of 44")
        #expect(Advance.position(of: andoria, order: order, total: 44) == "3 of 44")
        #expect(Advance.position(of: andoria, order: order, total: 3) == "3 of 3")
        #expect(Advance.position(of: heraB, order: order, total: 1234) == "2 of 1234")
        #expect(Advance.position(of: stranger, order: order, total: 44) == nil)
        #expect(Advance.position(of: heraA, order: [], total: 0) == nil)
    }

    // MARK: endLine

    @Test func anEmptyStreamEndsOnTheSyncTimeInTheGivenZone() throws {
        let zones = [("America/Los_Angeles", "14:20:05"), ("UTC", "22:20:05"), ("Asia/Kolkata", "03:50:05")]
        for (name, time) in zones {
            let zone = try #require(TimeZone(identifier: name))
            #expect(endLine([], zone: zone) == "Stream clear · synced \(time)", "\(name)")
        }
        // A 24-hour clock: 00:05:09 and 13:05:09, never 12:05:09 AM and 01:05:09 PM.
        let night = try #require(WireTime(string: "2026-11-07T08:05:09.000Z")).date
        let afternoon = try #require(WireTime(string: "2026-11-07T21:05:09.000Z")).date
        #expect(endLine([], at: night) == "Stream clear · synced 00:05:09")
        #expect(endLine([], at: afternoon) == "Stream clear · synced 13:05:09")
        // With no id left the stream is clear, whatever else the pass and the counts say.
        #expect(endLine([], pass: pass(skipping: [heraA], markedRead: [heraB]), unreachable: ["clio": 2], stillWaiting: 3)
                == "Stream clear · synced 14:20:05")
    }

    @Test func eachSegmentStandsAloneAfterEndOfStream() {
        #expect(endLine([heraA, chatId]) == "End of stream")
        #expect(endLine([heraA, chatId], items: agentHolds(chatId)) == "End of stream · 1 chat waiting on an agent")
        #expect(endLine([heraA, chatId, pageChat], items: agentHolds(chatId, pageChat))
                == "End of stream · 2 chats waiting on agents")
        #expect(endLine([heraA], unreachable: ["clio": 11]) == "End of stream · 11 on clio")
        #expect(endLine([heraA, heraB], pass: pass(skipping: [heraA])) == "End of stream · 1 skipped")
        #expect(endLine([heraA, heraB], pass: pass(skipping: [heraA, heraB])) == "End of stream · 2 skipped")
        #expect(endLine([heraA], stillWaiting: 1) == "End of stream · 1 marked read, still waiting")
        #expect(endLine([heraA], stillWaiting: 12) == "End of stream · 12 marked read, still waiting")
    }

    @Test func theSegmentsComeInTheDesignsOrder() {
        // §5.7's own example: `3 chats waiting on agents · 11 on clio · 2 skipped · 1 marked read, still waiting`.
        let chats = ["chat:aaaaaaaa-1793914207", "chat:bbbbbbbb-1793914207", "chat:cccccccc-1793914207"]
        let items = fixtureItems { items in
            for id in chats {
                var chat = items[chatId]!
                chat.id = id
                chat.chat?.turn = .agent
                items[id] = chat
            }
        }
        let walked = pass(skipping: [heraA, heraB], markedRead: [andoria])
        let line = endLine(chats + [heraA, heraB, clioPoll], items: items, pass: walked, unreachable: ["clio": 11],
                           stillWaiting: 1)
        #expect(line == "End of stream · 3 chats waiting on agents · 11 on clio · 2 skipped · 1 marked read, still waiting")
    }

    @Test func hostsComeByNameWithTheGatewaysNumbersAndAnEmptyOneIsLeftOut() {
        let counts = [("zeta", 7), ("clio", 11), ("andoria-08", 2), ("mira", 0), ("hera", 4), ("bravo", 1)]
        // Every insertion order, so that iterating the dictionary as it is cannot give the sorted line by chance.
        for shift in counts.indices {
            let unreachable = Dictionary(uniqueKeysWithValues: Array(counts[shift...] + counts[..<shift]))
            #expect(endLine([heraA], unreachable: unreachable)
                    == "End of stream · 2 on andoria-08 · 1 on bravo · 11 on clio · 4 on hera · 7 on zeta", "shift \(shift)")
        }
    }

    @Test func chatsAreCountedAmongTheIdsLeftWhoseTurnIsTheAgents() {
        let held = agentHolds(chatId, pageChat)
        // The page's chat is held too and is not left, so it is not counted.
        #expect(endLine([chatId, heraA], items: held) == "End of stream · 1 chat waiting on an agent")
        #expect(endLine([heraA], items: held) == "End of stream")
        // Not counted: John's turn, a turn this build does not know, a poll, and an id with no item.
        let unknown = fixtureItems { $0[chatId]?.chat?.turn = "whoever" }
        #expect(endLine([chatId, pageChat, heraA, stranger], items: unknown) == "End of stream")
    }

    @Test func skippedCountsOnlyTheSkippedIdsStillLeft() {
        let skipped = pass(skipping: [heraA, heraB, andoria])
        // andoria left the stream, or John went back to it and answered: it is no longer left, so it is not counted.
        #expect(endLine([heraA, heraB, clioPoll], pass: skipped) == "End of stream · 2 skipped")
        #expect(endLine([clioPoll], pass: skipped) == "End of stream")
        #expect(endLine([andoria, heraA, heraB], pass: skipped) == "End of stream · 3 skipped")
    }

    @Test func aChatTheAgentHoldsIsNotAlsoCountedAsSkipped() {
        // John went back with ∧ to the chat and on with ∨, so it is in the pass's skipped.
        let skipped = pass(skipping: [heraA, chatId])
        #expect(endLine([heraA, chatId], items: agentHolds(chatId), pass: skipped)
                == "End of stream · 1 chat waiting on an agent · 1 skipped")
        #expect(endLine([chatId], items: agentHolds(chatId), pass: skipped) == "End of stream · 1 chat waiting on an agent")
    }

    @Test func anItemOnAHostThatIsDownIsCountedWithItsHostOnly() {
        // The gateway's 2 for clio holds the poll and the chat: neither is counted again as skipped or as a chat.
        let items = fixtureItems { items in
            items[chatId]?.asker.host = "clio"
            items[chatId]?.chat?.turn = .agent
        }
        let skipped = pass(skipping: [heraA, clioPoll, chatId])
        #expect(endLine([heraA, clioPoll, chatId], items: items, pass: skipped, unreachable: ["clio": 2])
                == "End of stream · 2 on clio · 1 skipped")
        // A chat the agent holds on a host that is not down, or whose host the gateway gave no items, is still a chat.
        #expect(endLine([chatId], items: items, unreachable: ["andoria-08": 1])
                == "End of stream · 1 chat waiting on an agent · 1 on andoria-08")
        #expect(endLine([chatId], items: items, unreachable: ["clio": 0]) == "End of stream · 1 chat waiting on an agent")
    }

    @Test func theMarkedReadSegmentIsTheCallersCountAndNotTheIdsThePassNoted() {
        let marked = pass(markedRead: [heraA, heraB, andoria])
        #expect(endLine([clioPoll], pass: marked, stillWaiting: 0) == "End of stream")
        #expect(endLine([clioPoll], pass: marked, stillWaiting: 2) == "End of stream · 2 marked read, still waiting")
        #expect(endLine([clioPoll], stillWaiting: 2) == "End of stream · 2 marked read, still waiting")
    }

    // MARK: The words as Lines members

    @Test func theSegmentsAndThePositionAreLinesMembers() {
        #expect(Lines.endOfStream == "End of stream")
        #expect(Lines.chatsWaitingOnAgents(1) == "1 chat waiting on an agent")
        #expect(Lines.chatsWaitingOnAgents(2) == "2 chats waiting on agents")
        #expect(Lines.chatsWaitingOnAgents(30) == "30 chats waiting on agents")
        #expect(Lines.itemsOnHost(11, host: "clio") == "11 on clio")
        #expect(Lines.itemsOnHost(1, host: "andoria-08") == "1 on andoria-08")
        #expect(Lines.skipped(1) == "1 skipped")
        #expect(Lines.skipped(2) == "2 skipped")
        #expect(Lines.markedReadStillWaiting(1) == "1 marked read, still waiting")
        #expect(Lines.markedReadStillWaiting(2) == "2 marked read, still waiting")
        #expect(Lines.streamClear(timeS: "14:32:05") == "Stream clear · synced 14:32:05")
        #expect(Lines.position(3, of: 44) == "3 of 44")
        #expect(Lines.position(1, of: 1) == "1 of 1")
    }

    // MARK: A pass through the stream model

    @MainActor @Test func aPassThroughTheFixtureStreamEndsOnTheLineThatAccountsForIt() {
        let model = StreamModel(now: { Date(timeIntervalSince1970: 1_794_090_005) })
        model.update(
            items: Fixtures.streamBasicItems(), counts: Fixtures.streamBasicCounts, health: Fixtures.streamBasicHealth,
            local: LocalState(sending: [], queued: [], notSent: [:], opened: []))
        let order = model.orderedIDs
        let counts = Fixtures.streamBasicCounts
        let down = Set((Fixtures.streamBasicHealth.hosts ?? []).filter { !$0.reachable }.map(\.host))
        #expect(order.count == 11 && counts.unread == 11 && down == ["clio"])

        // Everything John can act on is shown once, in the stream's order, and the two clio items are passed over.
        func walk(_ items: [String: Item]) -> (visited: [String], pass: Pass) {
            var pass = Pass()
            var visited: [String] = []
            // At most one visit more than there are ids, so that a pass that never ends fails this test and does not hang it.
            while visited.count <= order.count,
                  let id = Advance.next(order: order, items: items, pass: pass, unreachable: down, excluded: []) {
                visited.append(id)
                pass.skip(id)
            }
            return (visited, pass)
        }
        let plain = walk(fixtureItems())
        #expect(plain.visited == order.filter { $0 != clioPoll && $0 != clioNotice })
        // The position is the place in the order, the clio items included.
        #expect(Advance.position(of: plain.visited[0], order: order, total: counts.unread) == "1 of 11")
        #expect(Advance.position(of: plain.visited[6], order: order, total: counts.unread) == "8 of 11")
        #expect(Advance.position(of: clioNotice, order: order, total: counts.unread) == "11 of 11")
        #expect(Advance.endLine(order: order, items: fixtureItems(), pass: plain.pass, unreachable: counts.unreachable,
                                stillWaiting: 0, syncedAt: t0, timeZone: tz)
                == "End of stream · 2 on clio · 9 skipped")
        // The line accounts for the title's `Inbox 11 · 2 on clio`: the gateway's 2, and the 9 John skipped.
        #expect(plain.visited.count + counts.unreachable.values.reduce(0, +) == counts.unread)

        // With the agent holding a chat, John is not shown it and the line says so, without counting it as skipped.
        let held = walk(agentHolds(chatId))
        #expect(held.visited == plain.visited.filter { $0 != chatId })
        #expect(Advance.endLine(order: order, items: agentHolds(chatId), pass: held.pass, unreachable: counts.unreachable,
                                stillWaiting: 1, syncedAt: t0, timeZone: tz)
                == "End of stream · 1 chat waiting on an agent · 2 on clio · 8 skipped · 1 marked read, still waiting")
        #expect(held.visited.count + 1 + counts.unreachable.values.reduce(0, +) == counts.unread)
    }
}
