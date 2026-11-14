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
    private func launch(_ fixture: String = "fleet-basic", extra: [String] = []) {
        app.launchArguments = ["-AIFixture", fixture, "-AIFixtureNow", "2026-11-07T22:20:05.000Z"] + extra
        app.launch()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        app.openFleet()
    }
    private func element(_ id: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: id).firstMatch }
    /// Scrolls the Fleet up until `e` is in the list: a `List` draws its rows as they come on screen.
    private func reach(_ e: XCUIElement) { for _ in 0..<6 where !e.exists { app.swipeUp() } }
    static let ares = "fleet-session-0a1b2c3d-1794000000", andoria = "fleet-session-7f6e5d4c-1794002400"
    static let positron = "fleet-session-9b8a7c6d-1794005000", clio = "fleet-session-1a2b3c4d-1794000600"
    static let steward = "fleet-session-5e6f7a8b-1794003600"

    /// §10.1, C10.2, C3.7's sections. A heading is found by its identifier: on the iPad the sidebar's entries read
    /// `Stewards and conductors` and `Topics` too.
    func testTheFleetShowsItsHeaderAndItsSectionsInOrder() {
        launch()
        XCTAssertTrue(element("fleet-header").waitForExistence(timeout: 60))
        let header = NSPredicate(format: "label == %@", "Live · synced 0 s ago · hera 4 · remotes 2 · clio unreachable 2h")
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: header, evaluatedWith: element("fleet-header"))], timeout: 60), .completed)
        var above: XCUIElement?
        for (id, heading) in [("fleet-section-needsYou", "Needs you 2"), ("fleet-section-conductors", "Stewards and conductors"),
                              ("fleet-section-topics", "Topics"), ("fleet-section-host-hera", "Sessions · hera")] {
            let found = element(id)
            reach(found); XCTAssertTrue(found.waitForExistence(timeout: 60), heading)
            XCTAssertEqual(found.label, heading)
            // Each section stands under the one before it, read while both are in the list (a swipe moves every frame).
            if let above, above.exists { XCTAssertGreaterThan(found.frame.minY, above.frame.minY, heading) }
            above = found
        }
        reach(app.staticTexts["2 archived"]); XCTAssertTrue(app.staticTexts["2 archived"].exists)   // hera's line, under its heading
        for text in ["Sessions · andoria-08", "Sessions · clio", "unreachable since 12:14"] {
            reach(app.staticTexts[text]); XCTAssertTrue(app.staticTexts[text].exists, text)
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

    /// The ruling on F12: a session whose only background work is a watcher, a monitor or a shell shows what it said on
    /// its row, and its detail keeps both, the watcher under Doing and its last response.
    func testASessionAtItsWatcherShowsWhatItSaidAndItsDetailKeepsBoth() {
        launch()
        let row = element(Self.steward)
        XCTAssertTrue(row.waitForExistence(timeout: 60))
        let said = NSPredicate(format: "label ENDSWITH %@", #"said 14:11 "Asked nix-4 on +nix-config; waiting for the answer.""#)
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: said, evaluatedWith: row)], timeout: 60), .completed)
        XCTAssertFalse(row.label.contains("doing:"))
        row.tap()
        XCTAssertTrue(app.staticTexts["session-doing"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.staticTexts["session-doing"].label, "watcher armed")
        XCTAssertTrue(app.staticTexts["Last response 14:11"].waitForExistence(timeout: 60))
    }

    /// F11 of the dashboard's whole-branch review: `No last response` is said of a session hera read and found to have
    /// said nothing, and not of one whose last response it has not read yet, which shows no such line. In the fleet of
    /// every word w-working is the second, with its doing line from its row, and w-ops the first.
    func testNoLastResponseIsSaidOnlyOfASessionThatWasRead() {
        launch("fleet-words")
        let working = element("fleet-session-e0000006-1794100000"); reach(working); working.tap()
        XCTAssertTrue(app.staticTexts["session-doing"].waitForExistence(timeout: 60))   // its detail has been read
        XCTAssertEqual(app.staticTexts["session-doing"].label, "agent: review the migration")
        XCTAssertFalse(app.staticTexts["No last response"].exists)
        app.backOnTheStack()
        let ops = element("fleet-session-e0000008-1794100000"); reach(ops); ops.tap()
        XCTAssertTrue(app.staticTexts["No last response"].waitForExistence(timeout: 60))
    }

    /// §10.7: three taps from the Inbox reach a chat with any session: Fleet, the session, Chat. The session's doing line,
    /// which its row below the first screen is never asked for here, shows on its detail.
    func testThreeTapsReachAChatWithASession() {
        launch()
        reach(element(Self.andoria)); element(Self.andoria).tap()
        XCTAssertTrue(app.buttons["session-chat"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["session-doing"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.staticTexts["session-doing"].label, "workflow ledger-check 3/5 · 6m12s")
        app.buttons["session-chat"].tap()
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.navigationBars["ledger-semantics"].exists)
    }

    /// C1.6: a Positron session's row shows its title; its detail and the chat from it are titled Positron item.
    func testAPositronSessionsScreensAreTitledPositronItem() {
        launch()
        reach(element(Self.positron))
        XCTAssertTrue(element(Self.positron).label.contains("positron-eval-harness"))
        element(Self.positron).tap()
        XCTAssertTrue(app.navigationBars["Positron item"].waitForExistence(timeout: 60))
        XCTAssertEqual(app.staticTexts["session-title"].label, "positron-eval-harness")
        XCTAssertFalse(app.navigationBars["positron-eval-harness"].exists)
        app.buttons["session-chat"].tap()
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.navigationBars["Positron item"].exists && !app.navigationBars["positron-eval-harness"].exists)
    }

    /// §10.5: a topic's screen, and its steward one tap on.
    func testATopicShowsItsPurposeSubscribersAndSteward() {
        launch()
        reach(element("fleet-topic-nix-config")); element("fleet-topic-nix-config").tap()
        XCTAssertTrue(app.navigationBars["+nix-config"].waitForExistence(timeout: 60))
        for text in ["Purpose", "nix-config changes, pins and host rollouts", "Subscribers listed", "ares-1", "nix-1"] {
            XCTAssertTrue(app.staticTexts[text].exists, text)
        }
        app.buttons["Steward nix-steward"].tap()
        XCTAssertTrue(app.staticTexts["Status"].waitForExistence(timeout: 60))
    }

    /// Review Focus 4, §10.2: each of the nine words shows as its text with its reason, a status this build does not know
    /// shows its reason alone, and the stopped sessions wait in their collapsed group.
    func testEveryWordShowsWithItsReason() {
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
        XCTAssertFalse(element("fleet-session-e000000a-1794100000").exists)
        stopped.tap()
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
        app.buttons["conductor-director"].tap()
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 60))
    }

    /// The search filters the Fleet by title, host and word; its field's text is John's own typing (CC-16).
    func testSearchFiltersTheFleet() {
        launch()
        XCTAssertTrue(element(Self.ares).waitForExistence(timeout: 60))
        app.swipeDown()
        let field = app.searchFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 60)); field.tap(); field.typeText("ledger")
        XCTAssertTrue(element(Self.andoria).waitForExistence(timeout: 60))
        XCTAssertTrue(element(Self.ares).waitForNonExistence(timeout: 60))
    }

    /// At the largest text a row stacks and keeps its word and reason whole (§15).
    func testAtTheLargestTextARowKeepsItsWord() throws {
        try XCTSkipIf(onTheMac, "Dynamic Type's launch argument is not yet tried on the Mac (README, the Mac's runbook)")
        launch(extra: ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"])
        let row = element(Self.ares)
        XCTAssertTrue(row.waitForExistence(timeout: 60))
        XCTAssertTrue(row.label.hasPrefix("Needs you, ares-pipeline, on hera, 1 waiting on you"))
        XCTAssertGreaterThan(row.frame.height, 88)
    }

    // MARK: Beyond the brief

    /// §11, the sidebar's Fleet group: an entry shows the Fleet scrolled to its part. The fleet of every word is shown at a
    /// large text size, at which its list is longer than the iPad's screen while the sidebar still shows its six
    /// entries, so that a heading far down the list is in reach only once the list has scrolled to it. Hosts is picked
    /// first, before the Fleet has ever shown; Needs you brings the list's top back.
    func testASidebarEntryScrollsTheFleetToItsPart() throws {
        try XCTSkipUnless(app.showsColumns, "iPad only: the sidebar is the iPad's")
        try XCTSkipIf(onTheMac, "Dynamic Type's launch argument is not yet tried on the Mac (README, the Mac's runbook)")
        app.launchArguments = ["-AIFixture", "fleet-words", "-AIFixtureNow", "2026-11-07T22:20:05.000Z",
                               "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL"]
        app.launch()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
        let inReach = NSPredicate(format: "isHittable == true")
        for (part, shown) in [("hosts", "fleet-section-host-hera"), ("topics", "fleet-section-topics"), ("needsYou", "fleet-header")] {
            app.staticTexts.matching(identifier: "sidebar-\(part)").firstMatch.tap()
            XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: inReach, evaluatedWith: element(shown))], timeout: 60), .completed, part)
            // The list did scroll: with a part further down in reach, its top is not.
            if part != "needsYou" { XCTAssertFalse(element("fleet-header").isHittable, part) }
        }
    }

    /// C10.2: the health view shows a fleet source's failure line beside its source. The Fleet is not opened, so the
    /// lines found are the health view's, not the Fleet's header's.
    func testTheHealthViewNamesAFleetSourcesFailure() {
        app.launchArguments = ["-AIFixture", "fleet-words", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]
        app.launch()
        XCTAssertTrue(app.buttons["freshness"].waitForExistence(timeout: 60))
        app.buttons["freshness"].tap()
        XCTAssertTrue(app.navigationBars["Health"].waitForExistence(timeout: 60))
        for line in ["Topics unreadable: agent-mail channels failed", "Mail pause unknown: agent-mail doctor failed",
                     "Last responses unreadable: agent-deck session output failed"] {
            let found = app.staticTexts[line]
            for _ in 0..<6 where !found.exists { app.swipeTheDetail(up: true) }
            XCTAssertTrue(found.exists, line)
        }
    }
}
