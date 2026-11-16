import XCTest

/// Phase 2B's Fleet (§10.1 to §10.5), on the fixtures `fleet-basic` and `fleet-words`, and against an older gateway's
/// snapshot, which every manifest from before the dashboard serves (`stream-basic`).
@MainActor
final class FleetUITests: XCTestCase {
    // XCTest's `setUp()` is nonisolated, so the class's `@MainActor` does not reach its override, which sets `app`. XCTest
    // calls `setUp()` and each test on the main thread, which `MainActor.assumeIsolated` checks.
    nonisolated(unsafe) var app: XCUIApplication!
    override func setUp() {
        app = MainActor.assumeIsolated { XCUIApplication() }
    }
    /// Launches on `fixture` and opens the Fleet. A fleet that serves its sessions, a `fleet-` fixture's, is waited for
    /// until its first row reads what its session said or does: the on-screen read brings those lines a moment after
    /// the rows, and they make every row of the first screen taller and move every row under them, on an iPad nearly
    /// the whole Fleet, so that a row tapped before they came is tapped where it no longer stands.
    private func launch(_ fixture: String = "fleet-basic", extra: [String] = []) {
        app.launchArguments = ["-AIFixture", fixture, "-AIFixtureNow", "2026-11-07T22:20:05.000Z"] + extra
        app.launchInFront()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        app.openFleet()
        guard fixture.hasPrefix("fleet-") else { return }
        let rows = app.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH 'fleet-session-'"))
        let read = expectation(
            for: NSPredicate(format: "label CONTAINS '. said ' OR label CONTAINS '. doing: '"), evaluatedWith: rows.firstMatch)
        XCTAssertEqual(XCTWaiter.wait(for: [read], timeout: 60), .completed, "the first row's line")
    }
    private func element(_ id: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: id).firstMatch }
    /// Scrolls the Fleet up until `e` is in the list: a `List` draws its rows as they come on screen.
    private func reach(_ e: XCUIElement) { for _ in 0..<6 where !e.exists { app.swipeTheList(up: true) } }
    /// Scrolls the Fleet up a quarter of the screen: by a drag on an iPhone or an iPad, and on the Mac, whose application
    /// element has no frame for a drag to begin in, by the pointer's wheel, a quarter of the window's height.
    private func dragUpAQuarter() {
        if onTheMac { return app.listPoint.scroll(byDeltaX: 0, deltaY: -app.surface.frame.height / 4) }
        let from = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.7))
        from.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.45)))
    }
    /// Scrolls the Fleet up a quarter of the screen at a time until `e` is in the list, so that what stands just above
    /// it is still drawn when it comes: a whole swipe may take a heading out of the list before the next one is in it.
    private func reachSlowly(_ e: XCUIElement) { for _ in 0..<20 where !e.exists { dragUpAQuarter() } }
    /// Reaches `e`, scrolls the Fleet up until the whole of it is in sight, and taps it. The list holds a row, so that
    /// `reach` stops, while only the row's top edge stands at the foot of the screen, as the last rows do on an iPad,
    /// whose screen shows nearly the whole Fleet; XCTest taps the centre of what is in sight of an element, there
    /// within the 20 pt at the screen's foot that the Home indicator keeps, where the iPad Simulator gave the row no
    /// tap: one 22 pt over the screen's edge opened it, and none of four under that.
    private func reachAndTap(_ e: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        reach(e)
        var drags = 0
        // The Mac's own window measures a fifth of a point less than UIKit's within it, whose foot the last row reaches.
        let foot = app.surface.frame.maxY + (onTheMac ? 1 : 0)
        while e.exists, e.frame.maxY > foot, drags < 8 { dragUpAQuarter(); drags += 1 }
        let whole = e.exists && e.frame.maxY <= foot
        XCTAssertTrue(whole, "the row is not whole in sight", file: file, line: line)
        e.press()
    }
    private func launchOnTheStream(_ fixture: String) {
        app.launchArguments = ["-AIFixture", fixture, "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
        app.launchInFront()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
    }
    private func text(_ label: String) -> XCUIElement { app.staticTexts.matching(NSPredicate(format: "label == %@", label)).firstMatch }
    static let ares = "fleet-session-0a1b2c3d-1794000000", andoria = "fleet-session-7f6e5d4c-1794002400"
    static let positron = "fleet-session-9b8a7c6d-1794005000", clio = "fleet-session-1a2b3c4d-1794000600"
    static let steward = "fleet-session-5e6f7a8b-1794003600"

    /// §10.1, C10.2, C3.7's sections. A heading is found by its identifier: on the iPad the sidebar's entries read
    /// `Stewards and conductors` and `Topics` too. Each heading is read while the one above it is still in the list,
    /// and the test fails where it is not, so that the order is asserted for every pair (M37 of the dashboard's
    /// whole-branch review).
    func testTheFleetShowsItsHeaderAndItsSectionsInOrder() {
        launch()
        XCTAssertTrue(element("fleet-header").waitForExistence(timeout: 60))
        let header = NSPredicate(format: "label == %@", "Live · synced 0 s ago · hera 4 · remotes 2 · clio unreachable 2h")
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: header, evaluatedWith: element("fleet-header"))], timeout: 60), .completed)
        var above: XCUIElement?
        for (id, heading) in [("fleet-section-needsYou", "Needs you 2"), ("fleet-section-conductors", "Stewards and conductors"),
                              ("fleet-section-topics", "Topics"), ("fleet-section-host-hera", "Sessions · hera")] {
            let found = element(id)
            reachSlowly(found); XCTAssertTrue(found.waitForExistence(timeout: 60), heading)
            XCTAssertEqual(found.label, heading)
            // Each section stands under the one before it, read while both are in the list (a swipe moves every frame).
            if let above {
                XCTAssertTrue(above.exists, "the heading above \(heading) left the list before it came")
                XCTAssertGreaterThan(found.frame.minY, above.frame.minY, heading)
            }
            above = found
        }
        // hera's line stands under hera's heading, and over the first of hera's rows.
        let hera = element("fleet-section-host-hera"), archived = app.staticTexts["2 archived"]
        reachSlowly(archived); XCTAssertTrue(archived.exists && hera.exists, "hera's line and its heading are not in the list together")
        XCTAssertGreaterThan(archived.frame.minY, hera.frame.minY)
        reachSlowly(element(Self.positron)); XCTAssertTrue(archived.exists && element(Self.positron).exists)
        XCTAssertLessThan(archived.frame.minY, element(Self.positron).frame.minY)
        for text in ["Sessions · andoria-08", "Sessions · clio", "unreachable since 12:14"] {
            reach(app.staticTexts[text]); XCTAssertTrue(app.staticTexts[text].exists, text)
        }
    }

    /// RR4 of the first runs on the development gateway: a Needs-you row whose title is long, `conductor-nix-steward`
    /// with its host and its role's mark, does not fit its head on one line of an iPhone, and stacked its five parts on
    /// five lines. Its head now takes three: the word with the age at the trailing edge, then the title, then the host
    /// and the mark together. A short title's head, `ares-pipeline`'s above it, stays on one line. The launch draws
    /// each row as a container of its texts (`-AIFixtureRowParts`), since XCTest sees no part of a row otherwise; the
    /// layout is every launch's.
    func testALongTitledRowsHeadTakesThreeLinesOnAnIPhone() throws {
        app.launchArguments = ["-AIFixture", "fleet-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z", "-AIFixtureRowParts", "YES"]
        app.launchInFront()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        try XCTSkipIf(app.showsColumns, "an iPad's row is wide enough for the head on one line")
        app.openFleet()
        func part(_ name: String, _ id: String) -> XCUIElement { app.staticTexts["fleet-\(name)-\(id)"] }
        /// Whether `a` and `b` stand on one line: each one's middle is within the other's height.
        func onOneLine(_ a: XCUIElement, _ b: XCUIElement) -> Bool {
            a.frame.minY < b.frame.midY && b.frame.midY < a.frame.maxY && b.frame.minY < a.frame.midY && a.frame.midY < b.frame.maxY
        }
        let steward = "5e6f7a8b-1794003600", ares = "0a1b2c3d-1794000000"
        // The on-screen read's lines come a moment after the rows and move what is under them: wait for the row's own.
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'said '")).element(boundBy: 1).waitForExistence(timeout: 60))
        let word = part("word", steward), title = part("title", steward), host = part("host", steward)
        let mark = part("mark", steward), age = part("age", steward)
        for (element, label) in [(word, "Needs you"), (title, "conductor-nix-steward"), (host, "hera"), (mark, "steward"), (age, "9m")] {
            XCTAssertTrue(element.waitForExistence(timeout: 60), label)
            XCTAssertEqual(element.label, label)
        }
        // The first line: the word, and the age at the trailing edge.
        XCTAssertTrue(onOneLine(word, age), "the word \(word.frame) and the age \(age.frame)")
        XCTAssertGreaterThan(age.frame.minX, word.frame.maxX)
        XCTAssertGreaterThan(age.frame.maxX, app.frame.maxX - 60)
        // The second: the title, alone under them.
        XCTAssertGreaterThanOrEqual(title.frame.minY, max(word.frame.maxY, age.frame.maxY) - 1, "the title \(title.frame)")
        XCTAssertEqual(title.frame.minX, word.frame.minX, accuracy: 1)
        // The third: the host and the mark together, under the title.
        XCTAssertGreaterThanOrEqual(host.frame.minY, title.frame.maxY - 1, "the host \(host.frame)")
        XCTAssertTrue(onOneLine(host, mark), "the host \(host.frame) and the mark \(mark.frame)")
        XCTAssertEqual(host.frame.minX, word.frame.minX, accuracy: 1)
        XCTAssertGreaterThan(mark.frame.minX, host.frame.maxX)
        // Then the reason, under the head.
        let reason = app.staticTexts.matching(NSPredicate(format: "label == '1 waiting on you'")).element(boundBy: 1)
        XCTAssertGreaterThanOrEqual(reason.frame.minY, max(host.frame.maxY, mark.frame.maxY) - 1)
        // A short title's head is one line: the word, the title, the host and the age, in that order.
        let parts = ["word", "title", "host", "age"].map { part($0, ares) }
        for element in parts { XCTAssertTrue(element.exists) }
        XCTAssertEqual(parts.map(\.label), ["Needs you", "ares-pipeline", "hera", "11m"])
        for (left, right) in zip(parts, parts.dropFirst()) {
            XCTAssertTrue(onOneLine(left, right), "\(left.label) \(left.frame) and \(right.label) \(right.frame)")
            XCTAssertLessThan(left.frame.maxX, right.frame.minX + 1)
        }
    }

    /// §15: a row is one element that reads its word, its reason and its last line; no colour says any of it. The said
    /// lines are read on rows of the first screen, the two of Needs you: fixture mode's clock stands still, so the
    /// on-screen read asks once, for the rows that had appeared (Conventions). The steward's session keeps only its
    /// doorbell's watcher, which is no work of its own: its row reads what it said (the ruling on F12 of the dashboard's
    /// whole-branch review), and its detail keeps both (`testASessionAtItsWatcherShowsWhatItSaidAndItsDetailKeepsBoth`).
    func testARowReadsItsWordReasonAndWhatItLastSaid() {
        launch()
        let row = element(Self.ares)
        XCTAssertTrue(row.waitForExistence(timeout: 60))
        let spoken = NSPredicate(format: "label == %@", #"Needs you, ares-pipeline, on hera, 1 waiting on you, 11 minutes ago. said 14:08 "I compared the two migration files. File (1) only renames columns; file (2) also rewrites the archive index.""#)
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: spoken, evaluatedWith: row)], timeout: 60), .completed)
        XCTAssertEqual(element(Self.steward).label, #"Needs you, conductor-nix-steward, on hera, 1 waiting on you, steward, 9 minutes ago. said 14:11 "Asked nix-4 on +nix-config; waiting for the answer.""#)
        // Each further row is reached, then read, in the list's order, so that a swipe never passes one not yet read.
        reach(element("conductor-director"))
        XCTAssertEqual(element("conductor-director").label, "director, Idle, at its prompt. running · last scan 40 s ago")
        reach(element("conductor-nix-steward"))
        XCTAssertEqual(element("conductor-nix-steward").label, "nix-steward, +nix-config, Needs you, 1 waiting on you. tick 15 · open 6 · active 2 · last post 19m ago")
        reach(element("fleet-topic-nix-config"))
        XCTAssertEqual(element("fleet-topic-nix-config").label, "+nix-config. 12 posts in 7 days · last 18:48Z · 3 members")
        reach(element(Self.clio))
        XCTAssertTrue(element(Self.clio).label.hasPrefix("Unreachable, pi-translate, on clio, clio unreachable since 12:14, 2 hours ago"))
        XCTAssertTrue(element(Self.clio).label.hasSuffix("as of 12:13"))
    }

    /// G4 of the fix wave's re-review, ruled as R4: a row draws and speaks what its session is doing, its own work, as
    /// `doing: {line}` after its word, its reason and its age (§15). In the fleet of every word the first row, Needs
    /// you's, has an agent at work behind its open menu, and hera has not read what it said: its row is on the first
    /// screen, whose rows fixture mode asks for once (Conventions).
    func testARowReadsWhatItsSessionIsDoing() {
        launch("fleet-words")
        let row = element("fleet-session-e0000001-1794100000")
        XCTAssertTrue(row.waitForExistence(timeout: 60))
        let spoken = NSPredicate(format: "label == %@", "Needs you, w-needs, on hera, menu open, not yet in the inbox, 2 minutes ago. doing: agent: read the menu")
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: spoken, evaluatedWith: row)], timeout: 60), .completed, row.label)
    }

    /// The ruling on F12: a session whose only background work is a watcher, a monitor or a shell shows what it said on
    /// its row, and its detail keeps both, the watcher under Doing and its last response.
    func testASessionAtItsWatcherShowsWhatItSaidAndItsDetailKeepsBoth() {
        launch()
        let row = element(Self.steward)
        XCTAssertTrue(row.waitForExistence(timeout: 60))
        let said = NSPredicate(format: "label ENDSWITH %@", #"said 14:11 "Asked nix-4 on +nix-config; waiting for the answer.""#)
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: said, evaluatedWith: row)], timeout: 60), .completed)
        XCTAssertFalse(row.label.contains("doing:"))
        row.press()
        XCTAssertTrue(app.staticTexts["session-doing"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.staticTexts["session-doing"].label, "watcher armed")
        XCTAssertTrue(app.staticTexts["Last response 14:11"].waitForExistence(timeout: 60))
    }

    /// F11 of the dashboard's whole-branch review: `No last response` is said of a session hera read and found to have
    /// said nothing, and not of one whose last response it has not read yet, which shows no such line. In the fleet of
    /// every word w-working is the second, with its doing line from its row, and w-ops the first.
    func testNoLastResponseIsSaidOnlyOfASessionThatWasRead() {
        launch("fleet-words")
        reachAndTap(element("fleet-session-e0000006-1794100000"))
        XCTAssertTrue(app.staticTexts["session-doing"].waitForExistence(timeout: 60))   // its detail has been read
        XCTAssertEqual(app.staticTexts["session-doing"].label, "agent: review the migration")
        XCTAssertFalse(app.staticTexts["No last response"].exists)
        app.backOnTheStack()
        reachAndTap(element("fleet-session-e0000008-1794100000"))
        XCTAssertTrue(app.staticTexts["No last response"].waitForExistence(timeout: 60))
    }

    /// §10.7: three taps from the Inbox reach a chat with any session: Fleet, the session, Chat. The session's doing line,
    /// which its row below the first screen is never asked for here, shows on its detail.
    func testThreeTapsReachAChatWithASession() {
        launch()
        reachAndTap(element(Self.andoria))
        XCTAssertTrue(app.buttons["session-chat"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["session-doing"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.staticTexts["session-doing"].label, "workflow ledger-check 3/5 · 6m12s")
        app.buttons["session-chat"].press()
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
        XCTAssertTrue(app.navigationBars["ledger-semantics"].exists)
    }

    /// C1.6: a Positron session's row shows its title; its detail and the chat from it are titled Positron item.
    func testAPositronSessionsScreensAreTitledPositronItem() {
        launch()
        reach(element(Self.positron))
        XCTAssertTrue(element(Self.positron).label.contains("positron-eval-harness"))
        reachAndTap(element(Self.positron))
        XCTAssertTrue(app.navigationBars["Positron item"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.staticTexts["session-title"].label, "positron-eval-harness")
        XCTAssertFalse(app.navigationBars["positron-eval-harness"].exists)
        app.buttons["session-chat"].press()
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
        XCTAssertTrue(app.navigationBars["Positron item"].exists && !app.navigationBars["positron-eval-harness"].exists)
    }

    /// §10.5: a topic's screen, and its steward one tap on; a topic that no steward keeps says `No steward`.
    func testATopicShowsItsPurposeSubscribersAndSteward() {
        launch()
        reachAndTap(element("fleet-topic-fleet"))
        XCTAssertTrue(app.navigationBars["+fleet"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["Fleet-wide notices; every host reads them"].exists && app.staticTexts["No steward"].exists)
        app.backOnTheStack()
        reachAndTap(element("fleet-topic-nix-config"))
        XCTAssertTrue(app.navigationBars["+nix-config"].waitForExistence(timeout: 60))
        for text in ["Purpose", "nix-config changes, pins and host rollouts", "Subscribers listed", "ares-1", "nix-1"] {
            XCTAssertTrue(app.staticTexts[text].exists, text)
        }
        app.buttons["Steward nix-steward"].press()
        XCTAssertTrue(app.staticTexts["Status"].waitForExistence(timeout: 60))
    }

    /// Review Focus 4, §10.2: each of the nine words is read with its reason in its row's label, a status this build
    /// does not know reads its reason alone, and the stopped sessions wait in their collapsed group, whose line is at
    /// least 44 pt tall (§15). A row is one element whose label is Core's (`FleetRow.accessibilityLabel`); what a row
    /// draws of it is shown on a detail's head (`testAnUnreachableSessionsDetailIsGreyAndSaysAsOfWhen`).
    func testEveryWordIsReadWithItsReason() {
        launch("fleet-words")
        XCTAssertTrue(app.staticTexts["Needs you 1"].waitForExistence(timeout: 60))
        XCTAssertTrue(element("fleet-header").label.hasSuffix("mail paused on hera · Topics unreadable: agent-mail channels failed · Mail pause unknown: agent-mail doctor failed · Last responses unreadable: agent-deck session output failed"))
        // In the list's order, top to bottom, so that each `reach` only goes on down: Needs you's row, the conductor, the
        // Topics line, hera's rows, its stopped group, clio's row.
        XCTAssertTrue(element("fleet-session-e0000001-1794100000").label.hasPrefix("Needs you, w-needs, on hera, menu open, not yet in the inbox"))
        reach(element("conductor-quiet-steward"))
        XCTAssertEqual(element("conductor-quiet-steward").label, "quiet-steward, +quiet. not running")
        reach(app.staticTexts["Topics cut at 8 KB"]); XCTAssertTrue(app.staticTexts["Topics cut at 8 KB"].exists)
        let rows: [(Int, String)] = [
            (2, "Error, w-error, on hera, authentication failed"),
            (3, "Limited, w-limited, on hera, usage limit, resets 16:00"), (4, "Paused, w-paused, on hera, paused since 21:00Z, steward"),
            (5, "Stale, w-stale, on hera, no pane progress since 13:40"), (6, "Working, w-working, on hera, background agent running"),
            (7, "Idle, w-idle, on hera, at its prompt; a watcher is armed"), (8, "Idle, w-ops, on hera, at its prompt, conductor"),
            (9, "w-new, on hera, napping until 15:00"),
        ]
        for (n, prefix) in rows {
            let row = element("fleet-session-e000000\(String(n, radix: 16))-1794100000"); reach(row)
            XCTAssertTrue(row.label.hasPrefix(prefix), prefix)
        }
        let stopped = element("fleet-stopped-hera"); reach(stopped)
        XCTAssertEqual(stopped.label, "Stopped 2 ›")
        XCTAssertGreaterThanOrEqual(stopped.frame.height, hitTarget)
        XCTAssertFalse(element("fleet-session-e000000a-1794100000").exists)
        reachAndTap(stopped)
        let queued = element("fleet-session-e000000b-1794100000"); reach(queued)
        XCTAssertTrue(queued.label.hasPrefix("Stopped, w-queued, on hera, queued; starts when its group has room"))
        reach(element("fleet-session-e000000c-1794100000"))
        XCTAssertTrue(element("fleet-session-e000000c-1794100000").label.hasPrefix("Unreachable, w-far, on clio, clio unreachable since 12:14"))
    }

    /// Review Focus 5, C3.7 "An older gateway": slice 1's conductors list, no counts, no topics, and chats still open.
    /// The iPad's sidebar holds the words `Topics` and `Stewards and conductors`, so the sections are asked for by their
    /// identifiers.
    func testAnOlderGatewayShowsTheConductorsList() {
        launch("stream-basic")
        XCTAssertTrue(app.staticTexts["director · hera · running"].waitForExistence(timeout: 60))
        XCTAssertEqual(element("fleet-header").label, "Live · synced 0 s ago")
        XCTAssertTrue(element("fleet-section-conductors").exists && app.buttons["Digest"].exists)
        XCTAssertFalse(element("fleet-section-topics").exists || element("fleet-section-needsYou").exists)
        XCTAssertFalse(app.staticTexts["Item not found."].exists)
        app.buttons["conductor-director"].press()
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
    }

    /// The search filters the Fleet by a session's title, its host and its word, each tried in turn; and its field
    /// holds what was typed, as typed (CC-16).
    func testSearchFiltersTheFleetByTitleHostAndWord() {
        launch()
        XCTAssertTrue(element(Self.ares).waitForExistence(timeout: 60))
        app.swipeTheList(up: false)
        let field = app.searchFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 60)); field.press()
        // By title: `ledger-semantics`, on andoria-08.
        field.typeText("ledger")
        XCTAssertEqual(field.value as? String, "ledger")
        XCTAssertTrue(element(Self.andoria).waitForExistence(timeout: 60))
        XCTAssertTrue(element(Self.ares).waitForNonExistence(timeout: 60))
        // By host: `clio`, whose one session's title and word do not hold the letters.
        field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 6) + "clio")
        XCTAssertTrue(element(Self.clio).waitForExistence(timeout: 60))
        XCTAssertTrue(element(Self.andoria).waitForNonExistence(timeout: 60))
        XCTAssertFalse(element(Self.ares).exists)
        // By word: `Working`, the Positron session's and the remote's; no title or host holds the letters.
        field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 4) + "workin")
        XCTAssertTrue(element(Self.positron).waitForExistence(timeout: 60))
        XCTAssertTrue(element(Self.andoria).waitForExistence(timeout: 60))
        XCTAssertTrue(element(Self.clio).waitForNonExistence(timeout: 60))
        XCTAssertFalse(element(Self.ares).exists)
    }

    /// At the largest text a row is drawn taller, its lines one under the other, and still reads its word and its
    /// reason (§15). The label is Core's and reads whole however the text is drawn, so this shows the growth and not
    /// that nothing is cut.
    func testAtTheLargestTextARowIsDrawnTallerAndReadsItsWord() throws {
        try XCTSkipIf(onTheMac, "Dynamic Type's launch argument does not take on the Mac, which draws at its own text size (tried on hera, 2026-11-16; README)")
        launch(extra: ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"])
        let row = element(Self.ares)
        XCTAssertTrue(row.waitForExistence(timeout: 60))
        XCTAssertTrue(row.label.hasPrefix("Needs you, ares-pipeline, on hera, 1 waiting on you"))
        XCTAssertGreaterThan(row.frame.height, 88)
    }

    // MARK: What the dashboard's whole-branch review asked for

    /// T10 and M9: on a dashboard gateway a steward's row opens the steward's detail and the director's row its
    /// session's (`FleetRowTarget.of`, whose choice Core holds; this is its binding to the rows).
    func testAStewardsRowOpensItsDetailAndTheDirectorsItsSessions() {
        launch()
        reachAndTap(element("conductor-nix-steward"))
        XCTAssertTrue(app.staticTexts["Status"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.navigationBars["nix-steward"].exists && app.buttons["steward-chat"].exists)
        app.backOnTheStack()
        let director = element("conductor-director"); XCTAssertTrue(director.waitForExistence(timeout: 60)); director.press()
        XCTAssertTrue(app.staticTexts["session-title"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.staticTexts["session-title"].label, "conductor-director")
        XCTAssertEqual(app.staticTexts["session-word"].label, "Idle")
        XCTAssertTrue(app.staticTexts["Status"].waitForNonExistence(timeout: 60))
    }

    /// M9, M38 and M42: what a session's head draws, on a session whose host is unreachable: its word, its reason, its
    /// host and its age as texts of their own, and, the listing being hours old, `as of {time}` under them; the last
    /// response hera read before the host went says `as of` too. A fresh session's head has none
    /// (`FleetDetailUITests.testAnItemsHeaderOpensItsSessionsDetail`).
    func testAnUnreachableSessionsDetailIsGreyAndSaysAsOfWhen() {
        launch()
        reachAndTap(element(Self.clio))
        XCTAssertTrue(app.staticTexts["session-word"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.staticTexts["session-title"].label, "pi-translate")
        XCTAssertEqual(app.staticTexts["session-word"].label, "Unreachable")
        XCTAssertEqual(app.staticTexts["session-reason"].label, "clio unreachable since 12:14")
        XCTAssertEqual(app.staticTexts["session-host"].label, "clio")
        XCTAssertEqual(app.staticTexts["session-age"].label, "2h")
        XCTAssertEqual(app.staticTexts["session-as-of"].label, "as of 12:13")
        XCTAssertTrue(app.staticTexts["Last response"].waitForExistence(timeout: 60))
        XCTAssertTrue(text("Translated chapter 3.").exists)
        // Two lines of the detail say so: the head's, and the last response's own. On an iPad the session's row in the
        // Fleet, which stays beside the detail, says it a third time.
        XCTAssertEqual(app.textsOfTheDetail("as of 12:13").count, 2)
    }

    /// The ruling on F5: of a Stale session's open items, its stall notice and an unread chat here, the detail draws
    /// the notice as a panel, whose Next marks it read through the flow, with its line and Undo on the strip, and then
    /// offers no Next; the chat is no panel, and is left to the Chat at the foot. The notice's header is the way in
    /// (§10.7, M42).
    func testAStaleSessionsDetailDrawsItsNoticeWhoseNextMarksItReadAndLeavesItsChatToTheFoot() {
        launchOnTheStream("fleet-words")
        let notice = app.row("page:e0000005e0000005e0000005e0000005")
        XCTAssertTrue(notice.waitForExistence(timeout: 60)); notice.press()
        XCTAssertTrue(app.staticTexts["notice-text"].waitForExistence(timeout: 60))
        app.buttons["item-header"].press()
        XCTAssertTrue(app.staticTexts["session-word"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.staticTexts["session-word"].label, "Stale")
        XCTAssertEqual(app.staticTexts["session-title"].label, "w-stale")
        XCTAssertTrue(app.staticTexts["Open items"].waitForExistence(timeout: 60))
        // One panel, the notice's; the chat's question is drawn nowhere, and Chat stands at the foot.
        let questions = app.staticTexts.matching(identifier: "item-question")
        XCTAssertEqual(questions.count, 1)
        XCTAssertEqual(questions.firstMatch.label, "w-stale: no meaningful pane progress for 30 min")
        // On an iPad the stream stays beside the detail, and the chat's row there reads its question: the detail's own
        // texts are asked, which hold the notice's and not the chat's.
        XCTAssertEqual(app.textsOfTheDetail("w-stale: no meaningful pane progress for 30 min").count, 1)
        XCTAssertTrue(app.textsOfTheDetail("Shall I restart the reindex from shard 4?").isEmpty)
        XCTAssertTrue(app.buttons["session-chat"].isEnabled)
        let next = app.buttons["Next"]
        XCTAssertTrue(next.exists); next.press()
        let marked = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Marked read")).firstMatch
        XCTAssertTrue(marked.waitForExistence(timeout: 60))
        XCTAssertEqual(marked.label, "Marked read · w-stale")
        XCTAssertTrue(app.buttons["Undo"].exists)
        XCTAssertTrue(next.waitForNonExistence(timeout: 60), "a read notice still offers Next on the detail")
        XCTAssertTrue(app.staticTexts["session-word"].exists)
    }

    /// M42: `Last response cut at 64 KB` under a last response hera cut; and one that is not Markdown shows as it was
    /// sent, its marks with it, where Markdown would have drawn `13:58` bold and without its asterisks.
    func testACutLastResponseSaysSoAndAPlainOneShowsAsSent() {
        launch("fleet-words")
        reachAndTap(element("fleet-session-e0000002-1794100000"))
        XCTAssertTrue(app.staticTexts["Last response 14:17"].waitForExistence(timeout: 60))
        let cut = app.staticTexts["Last response cut at 64 KB"]
        for _ in 0..<4 where !cut.exists { app.swipeTheDetail(up: true) }
        XCTAssertTrue(cut.exists)
        app.backOnTheStack()
        reachAndTap(element("fleet-session-e0000003-1794100000"))
        XCTAssertTrue(app.staticTexts["Last response 14:16"].waitForExistence(timeout: 60))
        XCTAssertTrue(text("Usage limit reached at **13:58**; it resets at 16:00.").waitForExistence(timeout: 60))
        XCTAssertFalse(cut.exists)
    }

    /// M9 and M42: the detail of a session the fleet does not list says `Session not listed.`, hera's reason as it
    /// stands, under a bar titled `Positron item`, since nothing has said which the session is (C1.6); it draws no
    /// word, and its Pane and Chat do nothing. In the fleet of every word the poll's session is no session of the
    /// fleet's.
    func testTheDetailOfASessionTheFleetDoesNotListSaysSo() {
        launchOnTheStream("fleet-words")
        app.row("qna:2b3b5c56de32").press()
        XCTAssertTrue(app.buttons["item-header"].waitForExistence(timeout: 60))
        app.buttons["item-header"].press()
        let line = app.staticTexts["session-line"]
        XCTAssertTrue(line.waitForExistence(timeout: 60))
        XCTAssertEqual(line.label, "Session not listed.")
        XCTAssertTrue(app.navigationBars["Positron item"].exists)
        XCTAssertFalse(app.staticTexts["session-word"].exists || app.staticTexts["session-title"].exists)
        XCTAssertFalse(app.buttons["session-chat"].isEnabled || app.buttons["session-pane"].isEnabled)
    }

    /// M6, M9 and M42, on the steward with no session: its detail is titled by its name and reads `not running`; and
    /// Read DIGEST.md shows each end of the ask in the Digest section, beside the button: why an ask failed, hera's
    /// reason as it stands, with the button free again; a digest hera cut, over `DIGEST.md cut at 32 KB`; and
    /// `No DIGEST.md` for a steward that has none. The fixture's steward serves the three in turn.
    func testAStewardWithNoSessionShowsEachEndOfAnAskForItsDigest() {
        launch("fleet-words")
        reachAndTap(element("conductor-quiet-steward"))
        XCTAssertTrue(app.staticTexts["Status"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.navigationBars["quiet-steward"].exists)
        let status = app.descendants(matching: .any).matching(identifier: "steward-status").firstMatch
        XCTAssertTrue(status.label.contains("+quiet") && status.label.contains("not running"))
        let read = app.buttons["steward-read-digest"], failed = app.staticTexts["steward-digest-failed"]
        let cut = app.staticTexts["DIGEST.md cut at 32 KB"], none = app.staticTexts["No DIGEST.md"]
        XCTAssertTrue(read.waitForExistence(timeout: 60))
        XCTAssertFalse(failed.exists || cut.exists || none.exists)
        read.press()
        XCTAssertTrue(failed.waitForExistence(timeout: 60))
        XCTAssertEqual(failed.label, "hera is restarting.")
        XCTAssertTrue(read.isEnabled && !app.staticTexts["steward-line"].exists)
        read.press()
        XCTAssertTrue(cut.waitForExistence(timeout: 60))
        XCTAssertTrue(text("Nothing is open on +quiet.").exists && !failed.exists)
        read.press()
        XCTAssertTrue(none.waitForExistence(timeout: 60))
        XCTAssertFalse(cut.exists || failed.exists)
    }

    /// M42: Chat on a steward with no session opens nothing and says why, for 2 s over the button: there is no
    /// session to chat with.
    func testChatOnAStewardWithNoSessionSaysWhy() {
        launch("fleet-words")
        reachAndTap(element("conductor-quiet-steward"))
        XCTAssertTrue(app.buttons["steward-chat"].waitForExistence(timeout: 60))
        app.buttons["steward-chat"].press()
        XCTAssertTrue(app.staticTexts["Chat with this session in the pane for now."].waitForExistence(timeout: 60))
        XCTAssertFalse(app.field("composer").exists)
    }

    // MARK: Beyond the brief

    /// §11, the sidebar's Fleet group: an entry shows the Fleet scrolled to its part. The fleet of every word is shown at a
    /// large text size, at which its list is longer than the iPad's screen while the sidebar still shows its six
    /// entries, so that a heading far down the list is in reach only once the list has scrolled to it. Hosts is picked
    /// first, before the Fleet has ever shown; Needs you brings the list's top back.
    func testASidebarEntryScrollsTheFleetToItsPart() throws {
        try XCTSkipUnless(app.showsColumns, "iPad only: the sidebar is the iPad's")
        try XCTSkipIf(onTheMac, "Dynamic Type's launch argument does not take on the Mac, which draws at its own text size (tried on hera, 2026-11-16; README)")
        app.launchArguments = ["-AIFixture", "fleet-words", "-AIFixtureNow", "2026-11-07T22:20:05.000Z",
                               "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL"]
        app.launchInFront()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        let inReach = NSPredicate(format: "isHittable == true")
        for (part, shown) in [("hosts", "fleet-section-host-hera"), ("topics", "fleet-section-topics"), ("needsYou", "fleet-header")] {
            app.staticTexts.matching(identifier: "sidebar-\(part)").firstMatch.press()
            XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: inReach, evaluatedWith: element(shown))], timeout: 60), .completed, part)
            // The list did scroll: with a part further down in reach, its top is not.
            if part != "needsYou" { XCTAssertFalse(element("fleet-header").isHittable, part) }
        }
    }

    /// C10.2: the health view shows a fleet source's failure line beside its source. The Fleet is not opened, so the
    /// lines found are the health view's, not the Fleet's header's.
    func testTheHealthViewNamesAFleetSourcesFailure() {
        app.launchArguments = ["-AIFixture", "fleet-words", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
        app.launchInFront()
        XCTAssertTrue(app.buttons["freshness"].waitForExistence(timeout: 60))
        app.buttons["freshness"].press()
        XCTAssertTrue(app.navigationBars["Health"].waitForExistence(timeout: 60))
        for line in ["Topics unreadable: agent-mail channels failed", "Mail pause unknown: agent-mail doctor failed",
                     "Last responses unreadable: agent-deck session output failed"] {
            let found = app.staticTexts[line]
            for _ in 0..<6 where !found.exists { app.swipeTheDetail(up: true) }
            XCTAssertTrue(found.exists, line)
        }
    }
}
