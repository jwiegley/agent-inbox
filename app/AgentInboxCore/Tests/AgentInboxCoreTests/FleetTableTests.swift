import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The Fleet as the iPad and the Mac draw it (§11): what each row opens, the sorted run, the rows the keys move over and
/// where they take the selection, and which screen of the columns holds the keys. Over C3.7's example fleet and the fleet
/// of every status word.
@Suite struct FleetTableTests {
    func words() throws -> FleetResponse { try WireCoding.decoder.decode(FleetResponse.self, from: Fixtures.data("fleet-every-word")) }
    let ares = FleetRowTarget.session(FleetIDs.ares), steward = FleetRowTarget.session(FleetIDs.steward)

    /// A steward's row opens the steward's detail, with a session or without one; the director's its session's detail, and
    /// with no session it opens nothing; a role this build does not know is no steward's.
    @Test func aConductorsRowOpensItsStewardOrItsSession() {
        let conductors = fullFleet().conductors
        #expect(conductors.map(FleetRowTarget.of) == [.session(FleetIDs.director), .steward("nix-steward")])
        var director = conductors[0], nix = conductors[1]
        director.sessionId = nil; nix.sessionId = nil
        #expect(FleetRowTarget.of(director) == nil && FleetRowTarget.of(nix) == .steward("nix-steward"))
        nix.role = "warden"
        #expect(FleetRowTarget.of(nix) == nil)
    }

    /// C11.10's three orders, by their names in the sort menu.
    @Test func theSortsAreNamedAsTheVocabularyNamesThem() {
        #expect(FleetSort.allCases.map(\.title) == ["Host", "Status", "Last activity"])
    }

    /// By host the table keeps its sections; by status or by last activity the sessions under the hosts are one run, the
    /// stopped ones among them, and Needs you stays above it. The rows on screen are told in the order drawn.
    @Test func aSortDrawsTheSessionsUnderTheHostsAsOneRun() throws {
        let full = FleetSections.make(fullFleet())
        #expect(full.run(.host) == nil)
        #expect(full.run(.status)?.map(\.id) == [FleetIDs.clio, FleetIDs.positron, FleetIDs.andoria])
        #expect(full.run(.lastActivity)?.map(\.id) == [FleetIDs.positron, FleetIDs.andoria, FleetIDs.clio])
        #expect(full.sessionsDrawn(.host).map(\.id) == [FleetIDs.ares, FleetIDs.steward, FleetIDs.positron, FleetIDs.andoria, FleetIDs.clio])
        #expect(full.sessionsDrawn(.status).map(\.id) == [FleetIDs.ares, FleetIDs.steward, FleetIDs.clio, FleetIDs.positron, FleetIDs.andoria])
        let w = FleetSections.make(try words())
        #expect(w.run(.status)?.map(\.title)
            == ["w-far", "w-error", "w-limited", "w-paused", "w-stale", "w-working", "w-idle", "w-ops", "w-new", "w-stopped", "w-queued"])
        #expect(w.sessionsDrawn(.host).map(\.title) == ["w-needs"] + w.others.map(\.title))
    }

    /// The keys move over the rows drawn, top to bottom: Needs you, the conductors that open something, the topics, then
    /// the sessions under the hosts, a host's stopped ones only while their group is open, or the sorted run.
    @Test func theKeysMoveOverTheRowsDrawn() throws {
        let full = FleetSections.make(fullFleet())
        let byHost = FleetKeyRows(full, sort: .host, openGroups: [])
        #expect(byHost.rows == [
            ares, steward, .session(FleetIDs.director), .steward("nix-steward"), .topic("fleet"), .topic("nix-config"),
            .session(FleetIDs.positron), .session(FleetIDs.andoria), .session(FleetIDs.clio),
        ])
        #expect(FleetKeyRows(full, sort: .status, openGroups: []).rows.suffix(3)
            == [.session(FleetIDs.clio), .session(FleetIDs.positron), .session(FleetIDs.andoria)])
        let w = FleetSections.make(try words())
        let stopped = w.hosts[0].stopped.map { FleetRowTarget.session($0.id) }
        let closed = FleetKeyRows(w, sort: .host, openGroups: []).rows, open = FleetKeyRows(w, sort: .host, openGroups: ["hera"]).rows
        #expect(stopped.count == 2 && !closed.contains(stopped[0]) && open.count == closed.count + 2)
        // hera's stopped rows stand after hera's others and before clio's.
        #expect(open.firstIndex(of: stopped[0])! > open.firstIndex(of: .session(w.hosts[0].sessions.last!.id))!)
        #expect(open.firstIndex(of: stopped[1])! < open.firstIndex(of: .session(w.hosts[1].sessions[0].id))!)
        // The sorted run holds the stopped ones whether or not a group is open.
        #expect(FleetKeyRows(w, sort: .status, openGroups: []).rows.suffix(2) == stopped[...])
        // quiet-steward has no session, and its row still opens its detail.
        #expect(closed.contains(.steward("quiet-steward")))
    }

    /// A session that needs John and is the director's own is drawn twice, under Needs you and as the director's row: the
    /// keys come to it once, at its first row, so that J never turns back on itself.
    @Test func aRowDrawnTwiceIsKeyedOnce() {
        var fleet = fullFleet()
        let director = fleet.sessions!.firstIndex { $0.id == FleetIDs.director }!
        fleet.sessions![director].status = .needsYou
        let rows = FleetKeyRows(FleetSections.make(fleet), sort: .host, openGroups: [])
        #expect(rows.rows.filter { $0 == .session(FleetIDs.director) }.count == 1)
        #expect(rows.rows.count == Set(rows.rows).count)
        // The walk is bounded: a J that wrapped at the last row would otherwise never end (M36 of the whole-branch review).
        var selected: FleetRowTarget?, walked: [FleetRowTarget] = []
        for _ in 0...rows.rows.count {
            guard let next = rows.target(.next, from: selected) else { break }
            walked.append(next); selected = next
        }
        #expect(walked == rows.rows)
    }

    /// J and K step the selection, and stop at either end; with none selected, or one the table no longer draws, each goes
    /// to the first row. Return or O opens the selected row, and the first with none selected. No other key selects.
    @Test func jAndKStepTheSelectionAndOOpensIt() {
        let rows = FleetKeyRows(FleetSections.make(fullFleet()), sort: .host, openGroups: [])
        #expect(rows.target(.next, from: nil) == ares && rows.target(.previous, from: nil) == ares && rows.target(.open, from: nil) == ares)
        #expect(rows.target(.next, from: ares) == steward && rows.target(.previous, from: steward) == ares)
        #expect(rows.target(.open, from: steward) == steward)
        #expect(rows.target(.previous, from: ares) == nil && rows.target(.next, from: .session(FleetIDs.clio)) == nil)
        #expect(rows.target(.next, from: .session("gone")) == ares && rows.target(.open, from: .topic("gone")) == ares)
        #expect(rows.target(.chat, from: ares) == nil && rows.target(.undo, from: nil) == nil)
        let none = FleetKeyRows(FleetSections.make(fullFleet()).matching("no such row"), sort: .host, openGroups: [])
        #expect(none.rows.isEmpty && none.target(.next, from: nil) == nil && none.target(.open, from: ares) == nil)
    }

    /// C and P act on what the detail column shows on top, a session's detail or a steward's, whatever row is selected
    /// (the ruling on Task 12's parked finding, T5, T12 and T24 of the whole-branch review); with neither there, on the
    /// selected row's session: a session's row, the director's among them, while the table draws it; a steward's row
    /// and a topic's name none.
    @Test func cAndPActOnWhatTheDetailShowsElseOnTheSelectedSessionsRow() {
        let rows = FleetKeyRows(FleetSections.make(fullFleet()), sort: .host, openGroups: [])
        let shownSession = FleetShown.session(FleetIDs.andoria), shownSteward = FleetShown.steward("nix-steward")
        // The detail's own, with the selection elsewhere: on another session's row, a steward's, a topic's and none.
        for selected in [ares, .session(FleetIDs.andoria), .steward("nix-steward"), .topic("fleet"), nil] {
            #expect(rows.chatAndPane(selected: selected, shown: shownSession) == shownSession)
            #expect(rows.chatAndPane(selected: selected, shown: shownSteward) == shownSteward)
        }
        // A session the table no longer draws is still the detail's.
        #expect(rows.chatAndPane(selected: nil, shown: .session("gone")) == .session("gone"))
        // With no session's or steward's detail there, a topic, the Fleet's own or nothing, the selected session's row.
        for shown in [FleetShown.topic("fleet"), .fleet, nil] {
            #expect(rows.chatAndPane(selected: ares, shown: shown) == .session(FleetIDs.ares))
            #expect(rows.chatAndPane(selected: .session(FleetIDs.director), shown: shown) == .session(FleetIDs.director))
            #expect(rows.chatAndPane(selected: .steward("nix-steward"), shown: shown) == nil)
            #expect(rows.chatAndPane(selected: .topic("fleet"), shown: shown) == nil)
            #expect(rows.chatAndPane(selected: nil, shown: shown) == nil)
            #expect(rows.chatAndPane(selected: .session("gone"), shown: shown) == nil)
        }
    }

    /// What C and P open (§6.9, §7.8): a session's chat and its pane on the host the fleet lists it on; a steward's
    /// session's chat and no pane, and for a steward with no session a chat with none, which says why; nothing until
    /// the fleet has listed it, and nothing for the Fleet and a topic.
    @MainActor @Test func cOpensTheSessionsChatAndPItsPaneAndAStewardHasNoPane() async throws {
        let clock = TestClock(), fake = FakeGateway(fixture: "fleet-basic", now: { clock.now }), m = fleetModel(fake, clock)
        #expect(m.keyTarget(of: .session(FleetIDs.andoria)) == nil && m.keyTarget(of: .steward("nix-steward")) == nil)
        await m.show(.fleet)
        #expect(m.keyTarget(of: .session(FleetIDs.andoria)) == FleetKeyTarget(
            chatSession: FleetIDs.andoria, positron: false, pane: PaneSession(sessionId: FleetIDs.andoria, host: "andoria-08")))
        #expect(m.keyTarget(of: .session(FleetIDs.positron)) == FleetKeyTarget(
            chatSession: FleetIDs.positron, positron: true, pane: PaneSession(sessionId: FleetIDs.positron, host: "hera")))
        #expect(m.keyTarget(of: .steward("nix-steward")) == FleetKeyTarget(chatSession: FleetIDs.steward, positron: false, pane: nil))
        #expect(m.keyTarget(of: .session("gone")) == nil && m.keyTarget(of: .steward("gone")) == nil)
        #expect(m.keyTarget(of: .fleet) == nil && m.keyTarget(of: .topic("fleet")) == nil)
        let words = fleetModel(FakeGateway(fixture: "fleet-words", now: { clock.now }), clock)
        await words.show(.fleet)
        #expect(words.keyTarget(of: .steward("quiet-steward")) == FleetKeyTarget(chatSession: nil, positron: false, pane: nil))
    }

    /// One screen holds the keys (§11; F7 of the whole-branch review, with T13), by the screen on top of the detail
    /// column, over every pair of the content column's screen and that top. An item or a chat on top holds them itself.
    /// Under every other top the stream and the Fleet's table hold them, and their C and P go to the session or the
    /// steward whose detail is on top. Beside the history, which takes none, the screen on top holds its own. In a
    /// narrow window, whose columns are one stack, the list holds them only while no screen lies over it.
    @Test func oneScreenOfTheColumnsHoldsTheKeysByWhatIsOnTopOfTheDetail() {
        typealias Keys = SplitColumns.Keys
        let session = SplitColumns.DetailTop.session(FleetIDs.andoria), steward = SplitColumns.DetailTop.steward("nix-steward")
        let tops: [SplitColumns.DetailTop] = [.none, .item, .chat, session, steward, .topic, .other]
        for list in SplitColumns.ListScreen.allCases {
            for top in tops {
                let wide = SplitColumns.keys(list: list, top: top, compact: false)
                let narrow = SplitColumns.keys(list: list, top: top, compact: true)
                // A narrow window is a stack: the list in front holds the keys, and any screen over it its own.
                #expect(narrow == Keys(listHolds: top == .none, target: nil, shape: .collapsed), "\(list) \(top)")
                switch (list, top) {
                case (.history, _), (_, .item), (_, .chat):
                    #expect(wide == Keys(listHolds: false, target: nil, shape: .columns), "\(list) \(top)")
                case (_, .session):
                    #expect(wide == Keys(listHolds: true, target: .session(FleetIDs.andoria), shape: .columns), "\(list) \(top)")
                case (_, .steward):
                    #expect(wide == Keys(listHolds: true, target: .steward("nix-steward"), shape: .columns), "\(list) \(top)")
                default:
                    #expect(wide == Keys(listHolds: true, target: nil, shape: .columns), "\(list) \(top)")
                }
            }
        }
        // The state of F7: the stream beside a session's detail, a steward's, and a chat pushed over either. One holder.
        #expect(SplitColumns.keys(list: .stream, top: session, compact: false).listHolds)
        #expect(!SplitColumns.keys(list: .stream, top: .chat, compact: false).listHolds)
        // On a stack, the iPhone's and a window's of its own, the screen on top holds them.
        #expect(Keys.stack == Keys(listHolds: false, target: nil, shape: .stack))
    }

    /// Escape is Back on a session's detail, a steward's and a topic while something lies under them in a stack (M11 of
    /// the whole-branch review), and never where the list beside it holds the keys. On the iPhone and in a window of
    /// its own the screen comes off its path, at any depth. In the columns only a screen pushed over another goes back,
    /// by its own dismiss. In a narrow window, whose columns are collapsed, Escape does nothing at any depth (G10 of
    /// the fix wave's re-review, ruled as R9): pushed over another screen no way back worked in the Simulator, and over
    /// the list the one that should has no passing trial, so it waits for runbook row D43 on a device.
    @Test func escapeIsBackFromADetailWhileSomethingLiesUnderItInAStack() {
        let stack = SplitColumns.Keys.stack
        #expect(stack.escapeGoesBack(depth: 1) == .cutPath && stack.escapeGoesBack(depth: 2) == .cutPath)
        for list in SplitColumns.ListScreen.allCases {
            for top in [SplitColumns.DetailTop.session(FleetIDs.ares), .steward("nix-steward"), .topic] {
                let narrow = SplitColumns.keys(list: list, top: top, compact: true)
                #expect(!narrow.listHolds && narrow.shape == .collapsed, "\(list) \(top)")
                for depth in 1...3 { #expect(narrow.escapeGoesBack(depth: depth) == nil, "\(list) \(top) \(depth)") }
            }
        }
        // In front of a narrow window the list holds the keys, and no detail is there to leave.
        #expect(SplitColumns.keys(list: .fleet, top: .none, compact: true).escapeGoesBack(depth: 1) == nil)
        // Beside the history the detail holds its own keys: the column's own screen has nothing under it.
        let besideHistory = SplitColumns.keys(list: .history, top: .session(FleetIDs.ares), compact: false)
        #expect(besideHistory.escapeGoesBack(depth: 1) == nil && besideHistory.escapeGoesBack(depth: 2) == .dismiss)
        // Beside the stream and the Fleet the list holds the keys, pushed over an item or not.
        for list in [SplitColumns.ListScreen.stream, .fleet] {
            for top in [SplitColumns.DetailTop.session(FleetIDs.ares), .steward("nix-steward"), .topic] {
                let keys = SplitColumns.keys(list: list, top: top, compact: false)
                #expect(keys.escapeGoesBack(depth: 1) == nil && keys.escapeGoesBack(depth: 2) == nil)
            }
        }
    }

    /// A chat a key of the list asked for arrives only if the detail column still shows what it showed when the key
    /// was pressed (M10 of the whole-branch review): not over another row's detail opened meanwhile, nor over a column
    /// emptied or filled since.
    @Test func aChatAskedFromTheListArrivesOnlyBesideWhatWasShownWhenItWasAsked() {
        #expect(SplitColumns.chatArrives(asked: "session-a", shown: "session-a"))
        #expect(SplitColumns.chatArrives(asked: String?.none, shown: nil))
        #expect(!SplitColumns.chatArrives(asked: "session-a", shown: "session-b"))
        #expect(!SplitColumns.chatArrives(asked: "session-a", shown: nil) && !SplitColumns.chatArrives(asked: nil, shown: "session-b"))
    }

    /// The sort menu is the table's, and only of a fleet that serves the sessions (M15 of the whole-branch review):
    /// an older gateway's list is the conductors alone, which no order moves.
    @Test func theSortMenuIsOfferedOnlyWhereItSorts() {
        #expect(FleetSort.isOffered(table: true, servesSessions: true))
        #expect(!FleetSort.isOffered(table: true, servesSessions: false))
        #expect(!FleetSort.isOffered(table: false, servesSessions: true) && !FleetSort.isOffered(table: false, servesSessions: false))
    }
}
