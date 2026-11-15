import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// What a session's detail, a steward's and the iPad's inspector draw of the fleet's model, each a decision of Core's
/// that the views only draw (the rulings on F4 with F10, F6 and T17 of the dashboard's whole-branch review, and on the
/// parked findings of Tasks 9 and 10): which copy of a session's row is drawn, the navigation bar's title, the line of
/// a read that failed, the open items a detail keeps, and where the header of an item leads.
@MainActor @Suite struct FleetDetailScreenTests {
    func setup(_ fixture: String = "fleet-basic") -> (FakeGateway, FleetModel, TestClock) {
        let clock = TestClock(), fake = FakeGateway(fixture: fixture, now: { clock.now })
        return (fake, fleetModel(fake, clock), clock)
    }
    func count(_ fake: FakeGateway, _ path: String) -> Int { fake.requests.filter { $0.path == path }.count }
    let aresPath = "/v1/sessions/0a1b2c3d-1794000000"
    func refusal(_ code: String, _ reason: String, retry: Int? = nil) -> String {
        #"{"error": {"code": "\#(code)", "reason": "\#(reason)", "args": {}, "retry_after_s": \#(retry.map(String.init) ?? "null")}}"#
    }
    /// The detail's own copy of the session's row, judged as the views judged it before the ruling: against the held
    /// snapshot's clock.
    func copyRow(_ m: FleetModel, _ id: String, _ clock: TestClock) throws -> FleetRow {
        let copy = try #require(m.sessionDetails[id]?.session)
        return FleetRow.make(
            session: copy, host: m.host(copy.host), read: nil, readAt: nil, clock: try #require(m.clock(now: clock.now)),
            timeZone: losAngeles)
    }

    // MARK: Which copy of the row is drawn (F4, F10)

    /// A frame brings a snapshot 28 s on between two reads of the detail, on a fake whose snapshot's `at` and hera's
    /// `as_of` follow its clock: the detail's own copy of the row is then of a listing more than three of hera's periods
    /// before the snapshot's `at`, and the snapshot's row is fresh. The detail draws the snapshot's.
    @Test func aFrameBetweenTwoDetailReadsLeavesAFreshSessionsHeadNotGrey() async throws {
        let (fake, m, clock) = setup(); fake.fleetFollowsClock()
        await m.show(.session(FleetIDs.ares))
        clock.advance(28); await m.frame(FleetFrame(fleetRev: 13, at: WireTime(date: clock.now)))
        #expect(count(fake, aresPath) == 1 && count(fake, "/v1/fleet") == 2)
        #expect(try copyRow(m, FleetIDs.ares, clock).grey)                        // what the detail drew before the ruling
        let row = try #require(m.detailRow(of: FleetIDs.ares, now: clock.now, timeZone: losAngeles))
        #expect(!row.grey && row.asOf == nil && row.word == "Needs you" && row.reason == "1 waiting on you")
        #expect(m.shownSession(FleetIDs.ares) == m.session(FleetIDs.ares))
    }

    /// The detail's read is refused 429 for 40 s while the snapshot goes on being read: the copy the detail holds ages,
    /// and the head, the snapshot's row, stays fresh at each tick.
    @Test func aDetailsReadRefusedWithAWaitLeavesAFreshSessionsHeadNotGrey() async throws {
        let (fake, m, clock) = setup(); fake.fleetFollowsClock()
        await m.show(.session(FleetIDs.ares))
        fake.script("GET", aresPath, status: 429, json: refusal("rate_limited", "Too many requests: wait 40 s.", retry: 40))
        for _ in 0..<2 {
            clock.advance(30); await m.tick(now: clock.now)
            #expect(try copyRow(m, FleetIDs.ares, clock).grey)
            let row = try #require(m.detailRow(of: FleetIDs.ares, now: clock.now, timeZone: losAngeles))
            #expect(!row.grey && row.asOf == nil)
        }
        #expect(count(fake, aresPath) == 2 && m.detailLines.isEmpty)
    }

    /// A session the snapshot no longer lists is drawn from its detail's copy, the last hera served of it, which greys
    /// by its listing's age beside `Session not listed.`; one neither lists has no row at all.
    @Test func aSessionTheSnapshotNoLongerListsIsDrawnFromItsDetailAndGreys() async throws {
        let (fake, m, clock) = setup(); fake.fleetFollowsClock()
        await m.show(.session(FleetIDs.ares))
        fake.catalogDrops(session: FleetIDs.ares)
        clock.advance(35); await m.tick(now: clock.now)
        #expect(m.session(FleetIDs.ares) == nil && m.detailLines[.session(FleetIDs.ares)] == "Session not listed.")
        #expect(m.shownSession(FleetIDs.ares) == m.sessionDetails[FleetIDs.ares]?.session)
        let row = try #require(m.detailRow(of: FleetIDs.ares, now: clock.now, timeZone: losAngeles))
        #expect(row.grey && row.asOf == "as of 14:20" && row.title == "ares-pipeline")
        // Its panels go with its row: the snapshot is held and lists it no longer (the precision on F6).
        #expect(m.sessionDetails[FleetIDs.ares]?.session.openItems == ["qna:2b3b5c56de32"] && m.openItems(of: .session(FleetIDs.ares)) == [])
        #expect(m.shownSession("ffffffff-1794000000") == nil)
        #expect(m.detailRow(of: "ffffffff-1794000000", now: clock.now, timeZone: losAngeles) == nil)
        m.forget()
        #expect(m.shownSession(FleetIDs.ares) == nil && m.detailRow(of: FleetIDs.ares, now: clock.now, timeZone: losAngeles) == nil)
    }

    /// A grey last response says what it is as of, so that no colour says it alone: the read its text comes from, and
    /// where a reply gave no `as_of` with its text, that reply's own `at`. A fresh one says nothing.
    @Test func aGreyLastResponseSaysWhatItIsAsOf() async throws {
        let (fake, m, clock) = setup()
        await m.show(.session(FleetIDs.ares)); await m.show(.session(FleetIDs.clio))
        #expect(m.lastResponseAsOf(FleetIDs.ares, now: clock.now) == nil && !m.lastResponseIsGrey(FleetIDs.ares, now: clock.now))
        // clio is unreachable: its last response is of hera's last read of it, hours before this reply.
        #expect(m.lastResponseAsOf(FleetIDs.clio, now: clock.now) == WireTime(string: "2026-11-07T20:13:00.000Z"))
        #expect(m.lastResponseAsOf(FleetIDs.andoria, now: clock.now) == nil, "no detail is held")
        // A reply that carries a last response and no `as_of`, which C3.7 does not serve: once grey it reads its own `at`.
        let fleet = try #require(try JSONSerialization.jsonObject(with: Fixtures.data("fleet-full")) as? [String: Any])
        let row = try #require((fleet["sessions"] as? [[String: Any]])?.first { $0["id"] as? String == FleetIDs.ares })
        let reply: [String: Any] = [
            "session": row, "said": NSNull(), "said_at": NSNull(), "doing": NSNull(), "as_of": NSNull(),
            "last_response": ["text": "Done.", "format": "plain", "at": NSNull(), "truncated": false],
            "at": "2026-11-07T22:20:35.000Z",
        ]
        fake.script("GET", aresPath, status: 200, json: String(decoding: try JSONSerialization.data(withJSONObject: reply), as: UTF8.self))
        clock.advance(30); await m.tick(now: clock.now)
        #expect(m.sessionDetails[FleetIDs.ares]?.lastResponse?.text == "Done." && m.sessionDetails[FleetIDs.ares]?.asOf == nil)
        #expect(m.lastResponseAsOf(FleetIDs.ares, now: clock.now) == nil)
        clock.advance(91)                                                       // the snapshot is old: every value greys
        #expect(m.lastResponseIsGrey(FleetIDs.ares, now: clock.now))
        #expect(m.lastResponseAsOf(FleetIDs.ares, now: clock.now) == WireTime(string: "2026-11-07T22:20:35.000Z"))
    }

    /// G6 of the fix wave's re-review, ruled as R5: a detail's Doing text is the detail's own read, and it greys, with
    /// its own `as of {time}` from that reply's `at`, once the reply is more than 90 s behind the held snapshot, as a
    /// row's last line does (`FleetGrey.heldIsGrey`): the detail is kept while its reads fail and after its view has
    /// gone, and what it holds is then not what the session does now. Grey only as its row is, it says no time of its
    /// own, since the row's stands in the head. And a last response greyed by the same rule whose reply gave no
    /// `as_of` reads its `as of` from the reply's `at`, so that no colour says it alone.
    @Test func aDetailsDoingGreysWithItsOwnAsOfOnceItsReplyIsNinetySecondsBehindTheSnapshot() async throws {
        let (fake, m, clock) = setup()
        func doing(_ id: String) -> DetailDoing? { m.detailDoing(of: id, now: clock.now, timeZone: losAngeles) }
        #expect(doing(FleetIDs.andoria) == nil, "no detail is held")
        await m.show(.session(FleetIDs.andoria))
        #expect(doing(FleetIDs.andoria) == DetailDoing(text: "workflow ledger-check 3/5 · 6m12s", grey: false, asOf: nil))
        // An old snapshot greys the row, and the Doing text with it, under the row's own `as of`.
        clock.advance(91)
        #expect(m.detailRow(of: FleetIDs.andoria, now: clock.now, timeZone: losAngeles)?.asOf != nil)
        #expect(doing(FleetIDs.andoria) == DetailDoing(text: "workflow ledger-check 3/5 · 6m12s", grey: true, asOf: nil))
        clock.advance(-91)
        // ares's reply carries a doing line and a last response with no `as_of`, which C3.7 does not serve.
        let fleet = try #require(try JSONSerialization.jsonObject(with: Fixtures.data("fleet-full")) as? [String: Any])
        let row = try #require((fleet["sessions"] as? [[String: Any]])?.first { $0["id"] as? String == FleetIDs.ares })
        let reply: [String: Any] = [
            "session": row, "said": NSNull(), "said_at": NSNull(), "doing": "agent: write the migration", "as_of": NSNull(),
            "last_response": ["text": "Done.", "format": "plain", "at": NSNull(), "truncated": false],
            "at": "2026-11-07T22:20:05.000Z",
        ]
        fake.script("GET", aresPath, status: 200, json: String(decoding: try JSONSerialization.data(withJSONObject: reply), as: UTF8.self))
        await m.show(.session(FleetIDs.ares))
        #expect(doing(FleetIDs.ares) == DetailDoing(text: "agent: write the migration", grey: false, asOf: nil))
        // Both views go, and the details are kept and read no more, while the snapshot is read on: 90 s to the second.
        m.hide(.session(FleetIDs.andoria)); m.hide(.session(FleetIDs.ares))
        fake.setFleet(fleetJSON(movedBy: 90)); await m.refresh()
        #expect(doing(FleetIDs.andoria)?.grey == false && doing(FleetIDs.ares)?.grey == false)
        #expect(m.lastResponseAsOf(FleetIDs.ares, now: clock.now) == nil)
        fake.setFleet(fleetJSON(movedBy: 91)); await m.refresh()
        #expect(count(fake, aresPath) == 1 && m.detailRow(of: FleetIDs.andoria, now: clock.now, timeZone: losAngeles)?.grey == false)
        #expect(doing(FleetIDs.andoria) == DetailDoing(text: "workflow ledger-check 3/5 · 6m12s", grey: true, asOf: "as of 14:20"))
        #expect(doing(FleetIDs.ares) == DetailDoing(text: "agent: write the migration", grey: true, asOf: "as of 14:20"))
        #expect(m.lastResponseIsGrey(FleetIDs.ares, now: clock.now))
        #expect(m.lastResponseAsOf(FleetIDs.ares, now: clock.now) == WireTime(string: "2026-11-07T22:20:05.000Z"))
        // A purge drops the details, and the Doing with them.
        m.forget(); #expect(doing(FleetIDs.andoria) == nil)
    }

    /// A steward's Conductor is the snapshot's before its detail's copy, as it was.
    @Test func aStewardsConductorIsTheSnapshotsBeforeItsDetails() async {
        let (fake, m, _) = setup()
        await m.show(.steward("nix-steward"))
        #expect(m.shownConductor("nix-steward") == m.conductor("nix-steward") && m.shownConductor("nix-steward") != nil)
        fake.setFleet(String(decoding: Fixtures.data("fleet-full"), as: UTF8.self)
            .replacingOccurrences(of: #""name": "nix-steward""#, with: #""name": "other-steward""#))
        await m.refresh()
        #expect(m.conductor("nix-steward") == nil && m.shownConductor("nix-steward") == m.stewardDetails["nix-steward"]?.conductor)
        #expect(m.shownConductor("no-such") == nil)
    }

    // MARK: The navigation bar's title (C1.6; the parked findings of Tasks 9 and 10)

    /// One rule for both details: `Positron item` while the fleet has not said which the session is, as with no model,
    /// before the first snapshot and after a purge, and for a Positron session; else the name, a session's title, or
    /// its id when it has none, and a steward's own name.
    @Test func aDetailsTitleIsPositronItemUntilTheFleetSaysOtherwise() async {
        let (fake, m, _) = setup()
        let ares = FleetShown.session(FleetIDs.ares), positron = FleetShown.session(FleetIDs.positron)
        let steward = FleetShown.steward("nix-steward")
        for what in [ares, positron, steward] {
            #expect(FleetModel.detailTitle(of: what, in: nil) == "Positron item")
            #expect(FleetModel.detailTitle(of: what, in: m) == "Positron item", "no snapshot is held")
        }
        await m.refresh()
        #expect(FleetModel.detailTitle(of: ares, in: m) == "ares-pipeline")
        #expect(FleetModel.detailTitle(of: positron, in: m) == "Positron item")
        #expect(FleetModel.detailTitle(of: steward, in: m) == "nix-steward")
        #expect(FleetModel.detailTitle(of: .session("ffffffff-1794000000"), in: m) == "Positron item", "not listed: not known")
        #expect(FleetModel.detailTitle(of: .steward("quiet-steward"), in: m) == "quiet-steward", "a steward with no session listed")
        let json = String(decoding: Fixtures.data("fleet-full"), as: UTF8.self)
        // A session with no title reads its id; and the steward's session turned Positron.
        fake.setFleet(json.replacingOccurrences(of: #""title": "ares-pipeline""#, with: #""title": null"#)
            .replacingOccurrences(of: #""positron": false, "role": "steward""#, with: #""positron": true, "role": "steward""#))
        await m.refresh()
        #expect(m.session(FleetIDs.steward)?.positron == true, "the fixture's row was not found to change")
        #expect(FleetModel.detailTitle(of: ares, in: m) == FleetIDs.ares)
        #expect(FleetModel.detailTitle(of: steward, in: m) == "Positron item")
        m.forget()
        for what in [ares, steward] { #expect(FleetModel.detailTitle(of: what, in: m) == "Positron item", "after a purge") }
        #expect(FleetModel.detailTitle(of: .topic("nix-config"), in: m) == "+nix-config")
        #expect(FleetModel.detailTitle(of: .fleet, in: nil) == "Fleet")
    }

    // MARK: The line of a read that failed (T17 and the parked findings)

    /// A detail shows why its own last read failed; and, while no snapshot is held, as after a purge, why the snapshot's
    /// read failed, since no detail is read without one. A steward's detail and a session's read the same line.
    @Test func aDetailWithNoLineOfItsOwnShowsTheFleetsWhileNoSnapshotIsHeld() async {
        let (fake, m, clock) = setup()
        let ares = FleetShown.session(FleetIDs.ares), steward = FleetShown.steward("nix-steward")
        await m.show(ares); await m.show(steward)
        #expect(m.shownLine(of: ares) == nil && m.shownLine(of: steward) == nil)
        fake.script("GET", "/v1/stewards/nix-steward", status: 404, json: refusal("not_a_steward", "No such steward."))
        clock.advance(30); await m.tick(now: clock.now)
        #expect(m.shownLine(of: steward) == "No such steward." && m.shownLine(of: ares) == nil)
        // A purge, and hera out of reach when the snapshot is read again: both details say so.
        m.forget()
        fake.fail(.lan, with: .notConnected, times: 1); fake.fail(.wg, with: .notConnected, times: 1)
        await m.refresh()
        #expect(m.snapshot == nil && m.line == "Offline")
        #expect(m.shownLine(of: steward) == "Offline" && m.shownLine(of: ares) == "Offline")
        // With a snapshot held the Fleet's line is the Fleet's own: a chat that could not be opened is no detail's.
        await m.refresh()
        #expect(await m.openChat(session: nil) == nil && m.line == Lines.chatUnavailable)
        #expect(m.shownLine(of: steward) == nil && m.shownLine(of: ares) == nil)
    }

    // MARK: The open items a detail keeps (F6)

    /// `nil` while the model holds no snapshot that could say, as after a purge, so that a detail keeps the panels it
    /// drew; the row's list once a snapshot is held, an empty one too; and none for a session or a steward a held
    /// snapshot does not list.
    @Test func theOpenItemsAreUnknownWhileNothingIsHeldAndTheRowsOnceItIs() async {
        let (fake, m, _) = setup()
        let ares = FleetShown.session(FleetIDs.ares), steward = FleetShown.steward("nix-steward")
        #expect(m.openItems(of: ares) == nil && m.openItems(of: steward) == nil && m.openItems(of: .fleet) == nil)
        await m.show(ares); await m.show(steward)
        #expect(m.openItems(of: ares) == ["qna:2b3b5c56de32"] && m.openItems(of: steward) == ["stq:nix-steward:nix-4"])
        #expect(m.openItems(of: .session(FleetIDs.andoria)) == [])
        #expect(m.openItems(of: .session("ffffffff-1794000000")) == [] && m.openItems(of: .steward("no-such")) == [])
        #expect(m.openItems(of: .steward("director")) == [], "a Conductor that is no steward has no questions")
        #expect(m.openItems(of: .fleet) == [] && m.openItems(of: .topic("nix-config")) == [])
        m.forget()
        #expect(m.openItems(of: ares) == nil && m.openItems(of: steward) == nil)
        // The snapshot is read again and lists the session with no open item: the panels go.
        fake.setFleet(String(decoding: Fixtures.data("fleet-full"), as: UTF8.self)
            .replacingOccurrences(of: #""open_items": ["qna:2b3b5c56de32"]"#, with: #""open_items": []"#))
        await m.refresh()
        #expect(m.openItems(of: ares) == [])
    }

    /// What a detail keeps of its open items across the model's emptying: the ids it last knew while the model cannot
    /// say, and the model's as soon as it can.
    @Test func aDetailKeepsTheIdsItDrewWhileTheModelCannotSay() {
        #expect(DetailPanels.ids(held: ["qna:1"], listed: nil) == ["qna:1"])
        #expect(DetailPanels.ids(held: ["qna:1"], listed: []) == [])
        #expect(DetailPanels.ids(held: [], listed: ["qna:2", "page:3"]) == ["qna:2", "page:3"])
        #expect(DetailPanels.ids(held: [], listed: nil) == [])
    }

    // MARK: The panels a detail draws (F5)

    /// Of a session's open items hera lists, a stall notice and an unread chat here, a detail draws every one but the
    /// chat as a panel; the chat is the foot's Chat's. The fixtures' new items carry the digests the device computes.
    @Test func aDetailDrawsEveryOpenItemButAChatAsAPanel() async throws {
        let (_, m, _) = setup("fleet-words")
        await m.refresh()
        let stale = "e0000005-1794100000", notice = "page:e0000005e0000005e0000005e0000005"
        #expect(m.openItems(of: .session(stale)) == [notice, "chat:\(stale)"])
        let words = Fixtures.manifestItems("fleet-words")
        for item in words { #expect(DisplayDigest.compute(for: item) == item.displayDigest, "\(item.id): \(DisplayDigest.compute(for: item) ?? "nil")") }
        let stored = words.filter { m.openItems(of: .session(stale))?.contains($0.id) == true }
        #expect(stored.map(\.kind) == [.notice, .chat] && stored.allSatisfy { $0.asker.sessionId == stale && $0.stream != nil })
        #expect(DetailPanels.drawn(stored).map(\.id) == [notice])
        // Every other item is drawn: the polls, the yes/no items, a steward's questions, the notices, and a page that
        // reads as a chat, which is not the session's own chat.
        let all = Fixtures.manifestItems("stream-basic")
        #expect(Set(all.map(\.kind)).isSuperset(of: [.poll, .yesno, .notice, .chat]))
        #expect(DetailPanels.drawn(all).map(\.id) == all.map(\.id).filter { $0 != "chat:48d63b54-1793914207" })
        #expect(DetailPanels.drawn(all).contains { $0.kind == .chat && $0.id.hasPrefix("page:") })
        #expect(DetailPanels.drawn([]) == [])
    }

    /// Next on a panel's bar: a notice's marks it read, on a detail as above a chat; a bar whose answer has settled or
    /// whose item has left the stream offers the chat's own Next above a chat, and none on a detail, where nothing
    /// follows the panel; and no other bar has a Next.
    @Test func nextOnADetailsBarMarksANoticeReadAndASettledBarOffersNone() {
        let chat = EscapeButton(title: "Chat", enabled: true, reason: nil)
        for notice in [AnswerBar.notice(chat: nil), .notice(chat: chat)] {
            #expect(DetailPanels.next(on: notice, onDetail: true) == .markRead)
            #expect(DetailPanels.next(on: notice, onDetail: false) == .markRead)
        }
        for bar in [AnswerBar.settled(line: "Sending 1"), .resolved(line: "Answered 1 · ares-pipeline")] {
            #expect(DetailPanels.next(on: bar, onDetail: true) == nil)
            #expect(DetailPanels.next(on: bar, onDetail: false) == .hosts)
        }
        let others: [AnswerBar] = [
            .changed, .loading, .needsPane(reason: "Answer in the pane."),
            .stewardNotReady(reason: "not ready", buttons: [], more: nil, style: .stacked),
            .options(buttons: [], moreSheet: nil, reply: nil, chat: chat, more: nil, style: .stacked, armed: false),
        ]
        for bar in others {
            #expect(DetailPanels.next(on: bar, onDetail: true) == nil && DetailPanels.next(on: bar, onDetail: false) == nil)
        }
    }

    /// Surprise 3 of the second run on the development gateway, ruling (c): while John writes, the panels collapsed, a
    /// question that has left the stream is its line and its state alone, with no Next of its own, since the Next
    /// under the chat's composer is the same one (`Next.hosts`). Its panel has its Next again once he stops writing; a
    /// bar that has settled on a question still in the stream keeps its Next, and a notice's Next, which marks it
    /// read, is no chat's and stays.
    @Test func whileJohnWritesAQuestionThatLeftTheStreamHasNoNextOfItsOwn() {
        let held = AnswerBar.settled(line: "Sending 1"), closed = AnswerBar.resolved(line: "Answered 1 · 4 s")
        for bar in [held, closed] {
            #expect(DetailPanels.next(on: bar, onDetail: false, leftTheStream: true, collapsed: true) == nil)
            #expect(DetailPanels.next(on: bar, onDetail: false, leftTheStream: true, collapsed: false) == .hosts)
            #expect(DetailPanels.next(on: bar, onDetail: true, leftTheStream: true, collapsed: true) == nil)
        }
        let uncertain = AnswerBar.settled(line: "Check the pane: the answer may not have been applied")
        #expect(DetailPanels.next(on: uncertain, onDetail: false, leftTheStream: false, collapsed: true) == .hosts)
        #expect(DetailPanels.next(on: .notice(chat: nil), onDetail: false, leftTheStream: true, collapsed: true) == .markRead)
        #expect(DetailPanels.next(on: .changed, onDetail: false, leftTheStream: false, collapsed: true) == nil)
    }

    // MARK: Where an item's header leads (§10.7; the parked findings)

    /// An item whose `asker.steward` names a Conductor of the fleet's leads to that steward's detail; any other item to
    /// its session's; one that names neither, nowhere. Against an older gateway, and before a snapshot is held, no item
    /// leads anywhere, since only a fleet that serves the sessions has a detail to show.
    @Test func anItemsHeaderLeadsToItsStewardsDetailElseItsSessions() async throws {
        let (_, m, _) = setup()
        let items = Fixtures.manifestItems("fleet-basic")
        let poll = try #require(items.first { $0.id == "qna:2b3b5c56de32" })
        let question = try #require(items.first { $0.id == "stq:nix-steward:nix-4" })
        #expect(m.detail(askedBy: poll) == nil && m.detail(askedBy: question) == nil, "no snapshot is held")
        await m.refresh()
        #expect(m.detail(askedBy: poll) == .session(FleetIDs.ares))
        #expect(m.detail(askedBy: question) == .steward("nix-steward"))
        // A steward the fleet does not list: the question leads to the session that asked it.
        var stray = question; stray.asker.steward = "gone-steward"
        #expect(m.detail(askedBy: stray) == stray.asker.sessionId.map(FleetShown.session) && stray.asker.sessionId != nil)
        var nobody = poll; nobody.asker.sessionId = nil
        #expect(m.detail(askedBy: nobody) == nil)
        let (_, old, _) = setup("stream-basic")
        await old.refresh()
        #expect(old.snapshot != nil && old.detail(askedBy: poll) == nil && old.detail(askedBy: question) == nil)
    }
}
