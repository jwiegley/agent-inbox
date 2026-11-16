import UIKit
import XCTest

extension XCUIApplication {
    /// The stream's row of the item `id`: the row's own element, which carries the identifier `row-<id>`, whatever its type,
    /// rather than the list's cell, which SwiftUI gives no identifier (ruling on Task 32's row queries, Task 35b).
    @MainActor
    func row(_ id: String) -> XCUIElement {
        descendants(matching: .any).matching(identifier: "row-\(id)").firstMatch
    }

    /// Whether the app shows the iPad's columns, where the stream stays beside what it opens, in the detail column, and what
    /// an iPhone's stack pushes over the stream (§11).
    @MainActor
    var showsColumns: Bool {
        UIDevice.current.userInterfaceIdiom == .pad
    }

    /// Scrolls the stream up until the row of the item `id` is drawn, at most four times, and gives the row: a list has no
    /// cell for a row under its fold, which the rest run's rows are on an iPhone and, in the Mac's window, shorter than an
    /// iPad's screen, its later ones.
    @MainActor
    func rowInReach(_ id: String) -> XCUIElement {
        let row = row(id)
        for _ in 0..<4 where !row.exists { swipeTheList(up: true) }
        return row
    }

    /// Opens the Fleet from the stream (§10.1): by the stream's Fleet button on an iPhone; and on an iPad, whose sidebar is
    /// the way, by its entry Needs you, which shows the Fleet at its top.
    @MainActor
    func openFleet() {
        let way = showsColumns ? staticTexts.matching(identifier: "sidebar-needsYou").firstMatch : buttons["fleet"]
        XCTAssertTrue(way.waitForExistence(timeout: 60))
        way.press()
    }

    /// Opens the read history from the stream (§5.4): on an iPhone by History, the first entry of the stream's ⋯ menu,
    /// since the iPhone's bar holds the Fleet's button in the history's place; on an iPad by the stream's ⏲.
    @MainActor
    func openHistory() {
        let way = showsColumns ? buttons["history"] : buttons["more-menu"]
        XCTAssertTrue(way.waitForExistence(timeout: 60))
        way.press()
        guard !showsColumns else { return }
        XCTAssertTrue(menuEntry("History").waitForExistence(timeout: 60))
        menuEntry("History").press()
    }

    /// Types `key` with `modifiers`, a command that does the same however often it is given, until `shown` shows, at most
    /// three times. In the iOS 26.4.1 Simulator XCTest now and then types a key without its modifier, the key reaching the
    /// app bare, with no ⌘ or ⌥ pressed before it; the command is then typed again. The one helper of every class that
    /// types a command (M40 of the dashboard's whole-branch review).
    @MainActor
    func command(
        _ key: String, _ modifiers: XCUIElement.KeyModifierFlags, until shown: XCUIElement, file: StaticString = #filePath,
        line: UInt = #line
    ) {
        for _ in 0..<3 {
            typeKey(key, modifierFlags: modifiers)
            if shown.waitForExistence(timeout: 3) { return }
        }
        XCTFail("\(key) with \(modifiers) showed nothing", file: file, line: line)
    }

    /// Back from the screen shown on an iPhone's stack, with its navigation bar's Back, the button iOS 26 identifies
    /// `BackButton`, never by its place in the bar (M50); on an iPad, nothing, since the stream stays beside the screen it
    /// opened, and the screen beside it, in the detail column.
    @MainActor
    func backOnTheStack() {
        guard !showsColumns else { return }
        navigationBars.buttons["BackButton"].firstMatch.press()
    }

    /// Swipes up, or down, the screen a notice, the health view or a review is on: the whole screen on an iPhone, and on an
    /// iPad the detail column, at the right of its screen, where a swipe at the screen's centre scrolls the stream. On the
    /// Mac the detail column is the right of the app's window, and the pointer's wheel scrolls it there, as
    /// `swipeTheList(up:)` scrolls a list.
    @MainActor
    func swipeTheDetail(up: Bool) {
        guard showsColumns else { return up ? swipeUp() : swipeDown() }
        if onTheMac {
            let detail = windows.firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.5))
            return detail.scroll(byDeltaX: 0, deltaY: up ? -macSwipe : macSwipe)
        }
        let low = coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.75))
        let high = coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.3))
        let (from, to) = up ? (low, high) : (high, low)
        from.press(forDuration: 0.01, thenDragTo: to, withVelocity: .fast, thenHoldForDuration: 0)
    }

    /// The static texts reading `label` on the screen a list opened, a session's detail among them: every one on an
    /// iPhone, whose stack shows that screen alone; on an iPad those of the detail column, at or past the leading edge
    /// of its navigation bar, the bar furthest right, since the stream or the Fleet stays beside the detail and draws
    /// rows of its own, which may read the same.
    @MainActor
    func textsOfTheDetail(_ label: String) -> [XCUIElement] {
        let texts = staticTexts.matching(NSPredicate(format: "label == %@", label)).allElementsBoundByIndex
        guard showsColumns else { return texts }
        let edge = navigationBars.allElementsBoundByIndex.map(\.frame.minX).max() ?? 0
        return texts.filter { $0.frame.minX >= edge }
    }

    /// The navigation bar of the item the pager shows, the one with the Pane button, which spans the item's screen: the
    /// window on an iPhone, and on an iPad the detail column.
    @MainActor
    var itemScreenBar: XCUIElement {
        navigationBars.containing(.button, identifier: "pane-button").firstMatch
    }

    /// The cover that hides the app while its scene is not active (`RootView`).
    @MainActor
    var inactiveCover: XCUIElement {
        descendants(matching: .any).matching(identifier: "inactive-cover").firstMatch
    }

    /// Brings Control Center down over the app, which makes its scene inactive. It comes down from the top right on an iPhone
    /// and an iPad alike, where a drag from the iPad's top centre, or left of it, left its scene active in the iOS 26.4.1
    /// Simulator.
    @MainActor
    func bringControlCenterDown() {
        coordinate(withNormalizedOffset: CGVector(dx: 0.97, dy: 0.001))
            .press(forDuration: 0.1, thenDragTo: coordinate(withNormalizedOffset: CGVector(dx: 0.97, dy: 0.7)))
    }
}

@MainActor
final class StreamUITests: XCTestCase {
    // XCTest's `setUp()` is nonisolated, so the class's `@MainActor` does not reach its override, which sets `app`. XCTest
    // calls `setUp()` and each test on the main thread, which `MainActor.assumeIsolated` checks.
    nonisolated(unsafe) var app: XCUIApplication!
    override func setUp() {
        app = MainActor.assumeIsolated {
            let app = XCUIApplication(); app.launchArguments = ["-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z"]; app.launchInFront()
            return app
        }
    }
    func testRunsHeadersFreshnessAndRows() {
        XCTAssertTrue(app.staticTexts["Inbox 11 · 2 on clio"].waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts["BLOCKING 7"].exists && app.staticTexts["THE REST 4"].exists)
        XCTAssertEqual(app.buttons["freshness"].label, "Live · synced 0 s ago · clio unreachable 1h")
        XCTAssertTrue(app.row("qna:2b3b5c56de32").label.hasPrefix("Poll, blocking, ares-pipeline, on hera, 11 minutes ago."))
    }
    /// The menu closes by a tap outside it, near the top of the screen, which answers nothing; and the second menu offers no
    /// answer, the strip's `Answered …` aside (ruling on Task 32's menu test, Task 35b).
    func testMenusOfferWhatSwipesOffer() {
        app.row("qna:2b3b5c56de32").openMenu()
        XCTAssertTrue(app.menuEntry("Answer 1: File (2) only, recommended").waitForExistence(timeout: 60))
        app.surface.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.1)).press()
        XCTAssertTrue(app.menuEntry("Answer 1: File (2) only, recommended").waitForNonExistence(timeout: 60))
        app.row("qna:4a5b6c7d8e9f").openMenu()
        XCTAssertTrue(app.menuEntry("Open").waitForExistence(timeout: 60))
        XCTAssertFalse(app.menuEntries(beginningWith: "Answer ").firstMatch.exists)
    }
    /// Chat is in the menu of a steward's question, where hera has a chat to open for it, and opens that chat.
    func testChatOnAStewardsRowOpensTheStewardsChat() {
        XCTAssertTrue(app.row("stq:ingest-steward:ingest-2").waitForExistence(timeout: 60))
        app.row("stq:ingest-steward:ingest-2").openMenu()
        XCTAssertTrue(app.menuEntry("Chat").waitForExistence(timeout: 60))
        app.menuEntry("Chat").press()
        XCTAssertTrue(app.field("composer").waitForExistence(timeout: 60))
    }
    /// While the scene is not active, as when Control Center comes down over it, a cover hides the window, the Positron row's
    /// text drawn under it, which the screen drops only at `.background` (C1.6; ruling on Task 32's cover, Task 35b).
    func testTheWindowIsCoveredWhileItsSceneIsNotActive() throws {
        try XCTSkipIf(onTheMac, "the Mac has no Home button")
        let positron = app.row("qna:7d0e4b1c9a2f")
        let drawn = NSPredicate(format: "label CONTAINS 'Retry the shard on gpu-7?'")
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: drawn, evaluatedWith: positron)], timeout: 60), .completed)
        let cover = app.inactiveCover
        XCTAssertFalse(cover.exists)
        app.bringControlCenterDown()
        XCTAssertTrue(cover.waitForExistence(timeout: 60))
        #if !targetEnvironment(macCatalyst)
        XCUIDevice.shared.press(.home)
        #endif
        app.activate()
        XCTAssertTrue(cover.waitForNonExistence(timeout: 60))
    }
    /// F3: a Positron item's screen is titled `Positron item` even once its whole copy, with its text, has come, since iPadOS
    /// hands the navigation title to the system's window lists (C1.6); the asker shows in the screen's header instead, which
    /// is a button for an item a session asks (§10.7).
    func testAPositronItemsScreenIsTitledPositronItem() {
        let positron = app.row("qna:7d0e4b1c9a2f")
        XCTAssertTrue(positron.waitForExistence(timeout: 60))
        for _ in 0..<3 where !positron.isHittable { app.swipeTheList(up: true) }
        positron.press()
        let context = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Shard 12 failed twice.'")).firstMatch
        XCTAssertTrue(context.waitForExistence(timeout: 60))
        XCTAssertTrue(app.navigationBars["Positron item"].exists)
        XCTAssertFalse(app.navigationBars["pos-train"].exists)
        XCTAssertTrue(app.buttons["item-header"].label.contains(" · pos-train · "))
    }
    /// The cover lies over a sheet open on a Positron item too, not only over the window's own screens: here the item
    /// screen's context sheet, which from AX3 up holds the context (§6.2), the fixture's Positron context and options, and
    /// whose Done the cover keeps out of reach while the scene is not active (C1.6, §13.13; review 1 of Task 35b). The
    /// fixture's Positron item has two options and no steward, so of the sheets that can show Positron text only this one
    /// opens on it.
    func testASheetOnAPositronItemIsCoveredWhileItsSceneIsNotActive() throws {
        try XCTSkipIf(onTheMac, "the Mac has no Home button")
        app.terminate()
        app.launchArguments = [
            "-AIFixture", "stream-basic", "-AIFixtureNow", "2026-11-07T22:20:05.000Z",
            "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXL",
        ]
        app.launchInFront()
        let positron = app.row("qna:7d0e4b1c9a2f")
        XCTAssertTrue(positron.waitForExistence(timeout: 60))
        for _ in 0..<3 where !positron.isHittable { app.swipeTheList(up: true) }
        positron.press()
        // The bar has its options, and the Context button with them, once the item's whole copy, its text, has come.
        XCTAssertTrue(app.buttons["Context"].waitForExistence(timeout: 60))
        app.buttons["Context"].press()
        let done = app.navigationBars["Context"].buttons["Done"]
        XCTAssertTrue(done.waitForExistence(timeout: 60))
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Shard 12 failed twice.'")).count > 0)
        let cover = app.inactiveCover
        XCTAssertFalse(cover.exists)
        XCTAssertTrue(done.isHittable)
        app.bringControlCenterDown()
        XCTAssertTrue(cover.waitForExistence(timeout: 60))
        XCTAssertEqual(cover.frame, app.frame)
        XCTAssertFalse(done.isHittable, "The sheet's Done is in reach above the cover")
        #if !targetEnvironment(macCatalyst)
        XCUIDevice.shared.press(.home)
        #endif
        app.activate()
        XCTAssertTrue(cover.waitForNonExistence(timeout: 60))
        XCTAssertTrue(done.isHittable)
    }
    /// The cover lies over a row's menu too, which stays open while the scene is not active: here the Positron row's, whose
    /// lifted row shows its text (C1.6, §13.13; review 1 of Task 35b).
    func testAPositronRowsMenuIsCoveredWhileItsSceneIsNotActive() throws {
        try XCTSkipIf(onTheMac, "the Mac has no Home button")
        let positron = app.row("qna:7d0e4b1c9a2f")
        let drawn = NSPredicate(format: "label CONTAINS 'Retry the shard on gpu-7?'")
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: drawn, evaluatedWith: positron)], timeout: 60), .completed)
        positron.press(forDuration: 1.2)
        let open = app.buttons["Open"]
        XCTAssertTrue(open.waitForExistence(timeout: 60))
        app.bringControlCenterDown()
        XCTAssertTrue(app.inactiveCover.waitForExistence(timeout: 60))
        XCTAssertTrue(open.exists)
        XCTAssertFalse(open.isHittable, "The menu is in reach above the cover")
        #if !targetEnvironment(macCatalyst)
        XCUIDevice.shared.press(.home)
        #endif
        app.activate()
        XCTAssertTrue(app.inactiveCover.waitForNonExistence(timeout: 60))
    }
    func testFilterBarNamesWhatItHides() {
        app.buttons["more-menu"].press(); app.menuEntry("Filter").press()
        app.buttons["host-andoria-08"].press(); app.buttons["Done"].press()
        XCTAssertTrue(app.buttons["Filtered: andoria-08 · 9 hidden (5 blocking) · Clear"].waitForExistence(timeout: 60))
        app.buttons["Filtered: andoria-08 · 9 hidden (5 blocking) · Clear"].press()
        XCTAssertTrue(app.row("qna:2b3b5c56de32").waitForExistence(timeout: 60))
    }
}
