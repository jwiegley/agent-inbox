import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The row's rules beyond `RowTests`: every age boundary and spelling, each mark and the order they come in, what the line and
/// the VoiceOver label are made of, and each condition that decides what a swipe offers.
///
/// The app imports `AgentInboxCore` without `@testable` (PP-20), and so does this file: it compiles only while every type and
/// member it uses is `public`, the value types' initializers among them.
@Suite struct RowContractTests {
    /// 2026-11-07T22:20:05Z, the clock the fixtures are read at.
    let t0 = Date(timeIntervalSince1970: 1_794_090_005)
    let tz = TimeZone(identifier: "America/Los_Angeles")!
    let none = LocalState(sending: [], queued: [], notSent: [:], opened: [])
    let pollId = "qna:2b3b5c56de32", noticeId = "page:0123456789abcdef0123456789abcdef", chatId = "chat:48d63b54-1793914207"

    // MARK: Helpers

    /// The fixture item `id` with `change` made to it. It traps on an id the fixture lacks, as the brief's own helper does.
    func item(_ id: String, _ change: (inout Item) -> Void = { _ in }) -> Item {
        var item = Fixtures.streamBasicItems().first { $0.id == id }!
        change(&item)
        return item
    }

    /// The routine poll with three enabled options, the first recommended, which most cases change one thing of.
    func poll(_ change: (inout Item) -> Void = { _ in }) -> Item {
        item(pollId, change)
    }

    func row(_ item: Item, local: LocalState? = nil, zone: TimeZone? = nil) -> RowPresentation {
        RowPresentation.make(item: item, local: local ?? none, now: t0, timeZone: zone ?? tz)
    }

    func actions(_ item: Item, local: LocalState? = nil, fullSwipe: Bool = true) -> RowActions {
        RowActions.make(item: item, local: local ?? none, fullSwipeEnabled: fullSwipe)
    }

    func option(_ key: String, _ label: String, recommended: Bool = false, enabled: Bool = true) -> ItemOption {
        ItemOption(key: key, label: label, description: nil, recommended: recommended, enabled: enabled, disabledReason: nil)
    }

    func answer(_ key: String, _ title: String, _ label: String, _ recommended: Bool = false) -> RowAction {
        .answer(key: key, title: title, label: label, recommended: recommended)
    }

    func queued(_ ids: String...) -> LocalState {
        LocalState(sending: [], queued: Set(ids), notSent: [:], opened: [])
    }

    func time(_ text: String) -> WireTime? {
        WireTime(string: text)
    }

    /// The moment `ms` milliseconds before the clock.
    func ago(ms: Int64) -> WireTime {
        WireTime(millis: WireTime(date: t0).millis - ms)
    }

    // MARK: Ages

    @Test func agesRoundDownAndTurnOverExactlyAtEachUnit() {
        let table: [(elapsed: Int64, short: String, long: String, spoken: String)] = [
            (0, "now", "0 min", "now"),
            (59_999, "now", "0 min", "now"),
            (60_000, "1m", "1 min", "1 minute ago"),
            (119_999, "1m", "1 min", "1 minute ago"),
            (120_000, "2m", "2 min", "2 minutes ago"),
            (715_000, "11m", "11 min", "11 minutes ago"),
            (3_599_999, "59m", "59 min", "59 minutes ago"),
            (3_600_000, "1h", "1 h", "1 hour ago"),
            (7_199_999, "1h", "1 h", "1 hour ago"),
            (7_200_000, "2h", "2 h", "2 hours ago"),
            (86_399_999, "23h", "23 h", "23 hours ago"),
            (86_400_000, "1d", "1 d", "1 day ago"),
            (172_799_999, "1d", "1 d", "1 day ago"),
            (172_800_000, "2d", "2 d", "2 days ago"),
            (40 * 86_400_000, "40d", "40 d", "40 days ago"),
        ]
        for c in table {
            let since = ago(ms: c.elapsed)
            #expect(Ages.short(since: since, now: t0) == c.short, "short, \(c.elapsed) ms")
            #expect(Ages.long(since: since, now: t0) == c.long, "long, \(c.elapsed) ms")
            #expect(Ages.spoken(since: since, now: t0) == c.spoken, "spoken, \(c.elapsed) ms")
        }
    }

    @Test func anAgeIsNeverNegative() {
        for elapsed: Int64 in [-1, -1_000, -3_600_000, -90_000_000] {
            let since = ago(ms: elapsed)
            #expect(Ages.short(since: since, now: t0) == "now", "short, \(elapsed) ms")
            #expect(Ages.long(since: since, now: t0) == "0 min", "long, \(elapsed) ms")
            #expect(Ages.spoken(since: since, now: t0) == "now", "spoken, \(elapsed) ms")
        }
    }

    @Test func agesCompareWholeMillisecondsOfBothMoments() {
        // 123 ms past the second is not a binary fraction, so a Double difference could land a hair under the minute.
        let now = Date(timeIntervalSince1970: 1_794_090_005.123)
        let since = WireTime(millis: WireTime(date: now).millis - 60_000)
        #expect(Ages.short(since: since, now: now) == "1m")
        #expect(Ages.short(since: WireTime(millis: since.millis + 1), now: now) == "now")
    }

    // MARK: Marks

    /// F3: a Positron item's screen is titled `Positron item` whether its text is fetched or withheld, since the title goes
    /// to the system's window lists; any other item's screen carries the row's title, and the gateway's own `gateway`.
    @Test func aPositronItemsScreenIsTitledPositronItemEvenWithItsText() {
        let fetched = poll {
            $0.positron = true
            $0.withheld = false
            $0.asker.title = "positron-billing"
        }
        #expect(RowPresentation.navigationTitle(of: fetched) == "Positron item")
        #expect(RowPresentation.navigationTitle(of: fetched.withheldForm()) == "Positron item")
        #expect(row(fetched).title == "positron-billing", "the row, which the cover hides, keeps the asker")
        #expect(RowPresentation.navigationTitle(of: poll()) == "ares-pipeline")
        #expect(RowPresentation.navigationTitle(of: poll { $0.asker.title = nil }) == "gateway")
    }

    /// One rule for whether an item has a pane (ruling on Task 36's two rules): the session that asks it, on the asker's host;
    /// a chat part that names a session the asker does not is no pane, and the row offers no Open pane for it.
    @Test func anItemHasAPaneOnlyThroughTheSessionThatAsksIt() {
        let asked = item(chatId)
        #expect(PaneSession(of: asked) == PaneSession(sessionId: "48d63b54-1793914207", host: "hera"))
        #expect(actions(asked).menu.contains(.openPane))
        let unasked = item(chatId) { $0.asker.sessionId = nil }
        #expect(unasked.chat?.sessionId != nil)
        #expect(PaneSession(of: unasked) == nil && !actions(unasked).menu.contains(.openPane))
    }

    @Test func eachMarkReadsAsTheDesignWritesIt() {
        #expect(RowMark.deadline("17:00Z").text == "⏲ 17:00Z")
        #expect(RowMark.deadline("09:00").text == "⏲ 09:00")
        #expect(RowMark.timeSensitive.text == "time-sensitive")
        #expect(RowMark.check.text == "Check")
        #expect(RowMark.notApplied.text == "Not applied")
        #expect(RowMark.stillOpen.text == "still open 4h")
        #expect(RowMark.reread("14:22").text == "re-read 14:22")
        #expect(RowMark.queued.text == "queued")
        #expect(RowMark.needsPane.text == "needs the pane")
    }

    @Test func theDeadlineIsTheAskersOwnCellElseTheDeadlineInTheZone() {
        let steward = "stq:ingest-steward:ingest-2"
        #expect(row(item(steward)).marks == [.deadline("17:00Z")], "the cell wins over the formatted deadline")
        let formatted = item(steward) { $0.defaultAction = nil }
        #expect(row(formatted).marks == [.deadline("09:00")], "17:00Z is 09:00 in Los Angeles")
        #expect(row(formatted, zone: TimeZone(identifier: "Asia/Kolkata")!).marks == [.deadline("22:30")])
        let noCell = item(steward) { $0.defaultAction = ItemDefault(text: "hold", byText: nil) }
        #expect(row(noCell).marks == [.deadline("09:00")])
        let cellOnly = poll { $0.deadline = nil; $0.defaultAction = ItemDefault(text: "hold", byText: "EOD") }
        #expect(row(cellOnly).marks == [.deadline("EOD")])
        #expect(row(poll()).marks == [], "no deadline, no mark")
        // A Positron item keeps its deadline, which is no words, and loses the default's cell with the rest of the text.
        let positron = item("qna:7d0e4b1c9a2f") { $0.deadline = time("2026-11-08T17:00:00.000Z") }
        #expect(positron.defaultAction == nil && row(positron).marks == [.deadline("09:00")])
    }

    @Test func eachOtherMarkComesFromItsOwnField() {
        #expect(row(poll { $0.timeSensitive = TimeSensitive(value: true, how: "declared") }).marks == [.timeSensitive])
        #expect(row(poll { $0.timeSensitive = TimeSensitive(value: false, how: "health") }).marks == [])
        #expect(row(poll { $0.state = .uncertain }).marks == [.check])
        #expect(row(poll { $0.state = .notApplied }).marks == [.notApplied])
        #expect(row(poll { $0.marks.stillOpen = true }).marks == [.stillOpen])
        #expect(row(poll { $0.marks.rereadAt = time("2026-11-07T22:22:00.000Z") }).marks == [.reread("14:22")])
        #expect(row(poll { $0.marks.needsPane = "Answer in the pane" }).marks == [.needsPane])
        #expect(row(poll(), local: queued(pollId)).marks == [.queued])
        #expect(row(poll(), local: queued("qna:000000000000")).marks == [], "another item's queued answer is not this one's")
    }

    @Test func marksComeInTheDesignsOrder() {
        let all = item("stq:ingest-steward:ingest-2") {
            $0.timeSensitive = TimeSensitive(value: true, how: "declared")
            $0.state = .uncertain
            $0.marks.stillOpen = true
            $0.marks.rereadAt = time("2026-11-07T22:22:00.000Z")
            $0.marks.needsPane = "Answer in the pane"
        }
        let local = queued(all.id)
        #expect(row(all, local: local).marks == [
            .deadline("17:00Z"), .timeSensitive, .check, .stillOpen, .reread("14:22"), .queued, .needsPane,
        ])
        var applied = all
        applied.state = .notApplied
        #expect(row(applied, local: local).marks == [
            .deadline("17:00Z"), .timeSensitive, .notApplied, .stillOpen, .reread("14:22"), .queued, .needsPane,
        ])
    }

    @Test func anItemWithAValueThisBuildDoesNotKnowNeedsThePane() {
        let unknown: [(String, Item)] = [
            ("source", poll { $0.source = ItemSource(rawValue: "voice") }),
            ("state", poll { $0.state = ItemState(rawValue: "frozen") }),
            ("stream", poll { $0.stream = StreamRun(rawValue: "urgent") }),
            ("risk", poll { $0.risk.level = RiskLevel(rawValue: "critical") }),
            ("context format", poll { $0.contextFormat = ContextFormat(rawValue: "html") }),
            ("kind", poll { $0.kind = ItemKind(rawValue: "hold") }),
        ]
        for (name, item) in unknown {
            #expect(item.hasUnknownValues && row(item).marks == [.needsPane], "\(name)")
        }
    }

    // MARK: What the row shows

    @Test func theKindLabelAndTheSpokenKindAreEachKindsOwn() {
        let kinds: [(ItemKind, label: String, word: String)] = [
            (.poll, "POLL", "Poll"), (.yesno, "YES/NO", "Yes or no"), (.chat, "CHAT", "Chat"), (.notice, "NOTICE", "Notice"),
        ]
        for (kind, label, word) in kinds {
            let presentation = row(poll { $0.kind = kind })
            #expect(presentation.kindLabel == label, "\(kind.rawValue)")
            #expect(presentation.accessibilityLabel.hasPrefix("\(word), blocking, "), "\(kind.rawValue)")
        }
        let odd = row(poll { $0.kind = ItemKind(rawValue: "hold") })
        #expect(odd.kindLabel == "HOLD", "a kind this build does not know, uppercased")
        #expect(odd.accessibilityLabel.hasPrefix("hold, blocking, "), "and spoken as the gateway wrote it")
    }

    @Test func theBangIsEveryRiskLevelButRoutine() {
        #expect(!row(poll()).bang)
        #expect(row(poll { $0.risk.level = .risky }).bang)
        #expect(row(poll { $0.risk.level = .protected }).bang)
        #expect(row(poll { $0.risk.level = RiskLevel(rawValue: "critical") }).bang)
    }

    @Test func theTitleIsTheAskersThenGatewayAndPositronItemWhileWithheld() {
        #expect(Lines.positronItem == "Positron item")
        let gateway = item(noticeId) { $0.asker.title = nil; $0.asker.sessionId = nil }
        #expect(row(gateway).title == "gateway")
        let withheld = item("qna:7d0e4b1c9a2f")
        #expect(row(withheld).title == "Positron item")
        let leaking = item("qna:7d0e4b1c9a2f") { $0.asker.title = "must not show" }
        #expect(row(leaking).title == "Positron item", "withheld decides, whatever the title holds")
        let loaded = item("qna:7d0e4b1c9a2f") { $0.withheld = false; $0.asker.title = "positron-session"; $0.ask = "Push?" }
        #expect(row(loaded).title == "positron-session" && row(loaded).line == "Push?")
        let odd = " **x** `y` [a](b)\u{2028}e\u{301} "
        #expect(row(poll { $0.asker.title = odd }).title == odd, "text is bytes")
    }

    @Test func theRowShowsTheHostAndTheAgeFromSince() {
        let yesno = row(item("qna:4a5b6c7d8e9f"))
        #expect(yesno.host == "andoria-08" && yesno.age == "8m")
        #expect(row(item(noticeId)).age == "3h")
        #expect(row(poll { $0.since = ago(ms: 30_000) }).age == "now")
    }

    /// Surprise 8 of the second run on the development gateway: `dev-permission`'s row drew `Bash command`, an empty line,
    /// then its marks. A permission dialog's command is the dialog's body above `Do you want to proceed?`, verbatim but
    /// for the blank lines at either end (the gateway's `permission_command`), so the blank line under the dialog's
    /// heading is served, and a row that cuts the command to two lines drew it. The row's line leaves out every line
    /// that is empty or of white space alone, whichever text it is from; each line kept stands as it was sent, with the
    /// line break that ended it.
    @Test func theLineLeavesOutEveryLineThatIsEmptyOrOfWhiteSpaceAlone() {
        let served = "Bash command\n\n   pytest -q gateway/tests\n   Run the fixture fleet's tests"
        let dialog = item("qna:9f3c0d1e2a4b") {
            $0.ask = "Do you want to proceed?"
            $0.command = Command(text: served, warning: nil, clipped: false)
        }
        #expect(dialog.kind == .yesno && dialog.risk.level == .risky)
        let drawn = "Bash command\n   pytest -q gateway/tests\n   Run the fixture fleet's tests"
        #expect(row(dialog).line == drawn)
        #expect(row(dialog).accessibilityLabel
            == "Yes or no, blocking, risky, ingest-worker-2, on andoria-08, 6 minutes ago. \(drawn). needs the pane")
        // An ask's blank lines go the same way, with those at either end, whatever the white space and the line break.
        func line(_ ask: String) -> String? { row(poll { $0.ask = ask }).line }
        #expect(line("Keep both?\n \t\u{A0}\nOr one?") == "Keep both?\nOr one?")
        #expect(line("Keep both?\r\n\r\n\r\nOr one?\r\n") == "Keep both?\r\nOr one?")
        #expect(line("\n\n  Keep both?\u{2028}\u{2028}Or one?\n\n") == "  Keep both?\u{2028}Or one?")
        // A text with no such line is drawn as it was sent, its bytes untouched.
        #expect(line("Keep both?\n  Or one?  ") == "Keep both?\n  Or one?  ")
        // Nothing but such lines is no line at all, and VoiceOver reads none.
        #expect(line("") == nil && line(" \n\t\n") == nil)
        #expect(row(poll { $0.ask = " \n" }).accessibilityLabel == "Poll, blocking, ares-pipeline, on hera, 11 minutes ago")
    }

    @Test func theLineIsTheCommandOfARiskyOrProtectedItemElseTheAskVerbatim() throws {
        let permission = item("qna:9f3c0d1e2a4b")
        let command = try #require(permission.command?.text)
        #expect(command.contains("\n\t") && command.contains("\u{2028}"))
        #expect(row(permission).line == command, "the command whole, so the view keeps its start")
        let push = Command(text: "git push origin main", warning: nil, clipped: false)
        #expect(row(poll { $0.risk.level = .protected; $0.command = push }).line == "git push origin main")
        #expect(row(poll { $0.risk.level = RiskLevel(rawValue: "critical"); $0.command = push }).line == "git push origin main")
        #expect(row(poll { $0.command = push }).line == "Write the migration for file (2) only, or both?", "routine: the ask")
        let prose = item("qna:4a5b6c7d8e9f")
        #expect(prose.command == nil && row(prose).line == "Shall I restart ingest-worker on andoria-08 now?")
        let odd = "  Keep **both**?\u{2028}\u{1D538}  "
        #expect(row(poll { $0.ask = odd }).line == odd, "text is bytes")
        #expect(row(item(chatId) { $0.ask = nil }).line == nil, "a chat with no open question")
        #expect(row(permission.withheldForm()).line == nil && row(item("qna:7d0e4b1c9a2f")).line == nil)
        #expect(row(poll { $0.withheld = true }).line == nil, "withheld decides, whatever the ask holds")
    }

    @Test func dimmedRowsSayWhy() {
        let chat = item(chatId)
        #expect(row(chat).dimmed == nil, "John's turn")
        var agent = chat
        agent.chat?.turn = .agent
        #expect(row(agent).dimmed == "waiting on agent")
        let rereading = poll { $0.marks.rereading = true }
        #expect(row(rereading).dimmed == "Changed in the pane: re-reading" && row(rereading).marks == [])
        #expect(row(poll()).dimmed == nil)
    }

    @Test func theUnopenedDotLastsUntilTheItemIsOpened() {
        let unread = poll()
        #expect(row(unread).unopened)
        let opened = LocalState(sending: [], queued: [], notSent: [:], opened: [pollId])
        #expect(!row(unread, local: opened).unopened)
        #expect(row(item(noticeId), local: opened).unopened, "another item's opening is not this one's")
    }

    // MARK: What VoiceOver reads

    @Test func theLabelFollowsItsTemplate() {
        #expect(row(item("qna:4a5b6c7d8e9f")).accessibilityLabel
            == "Yes or no, blocking, risky, ingest-worker-2, on andoria-08, 8 minutes ago. Shall I restart ingest-worker on andoria-08 now?")
        #expect(row(item("qna:7d0e4b1c9a2f")).accessibilityLabel == "Poll, blocking, protected, Positron item, on hera, 10 minutes ago")
        #expect(row(item(noticeId)).accessibilityLabel
            == "Notice, director, on hera, 3 hours ago. ledger-semantics: no meaningful pane progress for 30 min")
        let gateway = item(noticeId) { $0.asker.title = nil; $0.since = ago(ms: 3_600_000) }
        #expect(row(gateway).accessibilityLabel
            == "Notice, gateway, on hera, 1 hour ago. ledger-semantics: no meaningful pane progress for 30 min")
        let odd = row(poll { $0.kind = ItemKind(rawValue: "hold") })
        #expect(odd.accessibilityLabel
            == "hold, blocking, ares-pipeline, on hera, 11 minutes ago. Write the migration for file (2) only, or both?. needs the pane")
        let unknownRisk = row(poll { $0.risk.level = RiskLevel(rawValue: "critical") })
        #expect(unknownRisk.accessibilityLabel
            == "Poll, blocking, ares-pipeline, on hera, 11 minutes ago. Write the migration for file (2) only, or both?. needs the pane",
            "no risk word for a level this build does not know")
    }

    @Test func theLabelHasNoLineSegmentWhenThereIsNoLine() {
        let quiet = item(chatId) { $0.ask = nil }
        #expect(row(quiet).accessibilityLabel == "Chat, ingest-worker-3, on hera, 48 minutes ago")
        #expect(row(quiet, local: queued(chatId)).accessibilityLabel == "Chat, ingest-worker-3, on hera, 48 minutes ago. queued")
    }

    @Test func theLabelAppendsEachMarkAfterTheLineInOrder() throws {
        let all = item("stq:ingest-steward:ingest-2") {
            $0.timeSensitive = TimeSensitive(value: true, how: "declared")
            $0.state = .uncertain
            $0.marks.stillOpen = true
            $0.marks.rereadAt = time("2026-11-07T22:22:00.000Z")
            $0.marks.needsPane = "Answer in the pane"
        }
        #expect(row(all, local: queued(all.id)).accessibilityLabel == "Poll, blocking, ingest-steward, on hera, 4 minutes ago. "
            + "no backlog, 2 workers idle: seed a backlog or wait?. ⏲ 17:00Z. time-sensitive. Check. still open 4h. re-read 14:22. "
            + "queued. needs the pane")
        let permission = item("qna:9f3c0d1e2a4b")
        let command = try #require(permission.command?.text)
        #expect(row(permission).accessibilityLabel == "Yes or no, blocking, risky, ingest-worker-2, on andoria-08, 6 minutes ago. "
            + "\(command). needs the pane")
    }

    @Test func everyActionHasItsVoiceOverName() {
        #expect(answer("1", "1 · File ★", "File (2) only", true).accessibilityName == "Answer 1: File (2) only, recommended")
        #expect(answer("B", "B", "wait").accessibilityName == "Answer B: wait")
        let names: [(RowAction, String)] = [
            (.more, "More options"), (.open, "Open"), (.read, "Mark read"), (.doneForNow, "Done for now"), (.chat, "Chat"),
            (.openPane, "Open pane"), (.notAQuestion, "Not a question"), (.copyId, "Copy id"),
        ]
        for (action, name) in names {
            #expect(action.accessibilityName == name, "\(name)")
        }
    }

    // MARK: Leading swipe

    @Test func withoutTheFullSwipeTheAnswersFollowTheProducersOrderTitledByKey() {
        let a = actions(poll(), fullSwipe: false)
        #expect(a.leading == [
            answer("1", "1", "File (2) only", true), answer("2", "2", "Both files — one migration"),
            answer("3", "3", "Neither: leave café as is"),
        ])
        #expect(!a.leadingFullSwipe)
    }

    @Test func theFullSwipeMovesTheRecommendedOptionFirstAndTitlesItWithItsLabel() {
        let third = poll { $0.options = [option("1", "One"), option("2", "Two"), option("3", "Three", recommended: true)] }
        #expect(actions(third).leading == [answer("3", "3 · Three ★", "Three", true), answer("1", "1", "One"), answer("2", "2", "Two")])
        #expect(actions(third).leadingFullSwipe)
        #expect(actions(third, fullSwipe: false).leading == [
            answer("1", "1", "One"), answer("2", "2", "Two"), answer("3", "3", "Three", true),
        ], "the setting off: the producer's order, no star in a title")
        let first = poll { $0.options = [option("1", "One", recommended: true), option("2", "Two"), option("3", "Three")] }
        #expect(actions(first).leading == [answer("1", "1 · One ★", "One", true), answer("2", "2", "Two"), answer("3", "3", "Three")])
        let plain = poll { $0.options = [option("1", "One"), option("2", "Two")] }
        #expect(actions(plain).leading == [answer("1", "1", "One"), answer("2", "2", "Two")] && !actions(plain).leadingFullSwipe)
    }

    @Test func aYesNoIsAnsweredLikeAPoll() {
        let yesno = poll { $0.kind = .yesno; $0.options = [option("1", "Yes"), option("2", "No")] }
        #expect(actions(yesno).leading == [answer("1", "1", "Yes"), answer("2", "2", "No")] && !actions(yesno).leadingFullSwipe)
        let steward = actions(item("stq:ingest-steward:ingest-2"))
        #expect(steward.leading == [answer("A", "A · seed backlog ★", "seed backlog", true), answer("B", "B", "wait")])
        #expect(steward.leadingFullSwipe)
    }

    @Test func moreOpensTheItemOnlyWhenEnabledOptionsRunPastThree() {
        let four = poll { $0.options = (1...4).map { option("\($0)", "Option \($0)") } }
        #expect(actions(four).leading == [answer("1", "1", "Option 1"), answer("2", "2", "Option 2"), answer("3", "3", "Option 3"), .more])
        let fourthRecommended = poll { $0.options = (1...4).map { option("\($0)", "Option \($0)", recommended: $0 == 4) } }
        #expect(actions(fourthRecommended).leading == [
            answer("4", "4 · Option 4 ★", "Option 4", true), answer("1", "1", "Option 1"), answer("2", "2", "Option 2"), .more,
        ])
        #expect(actions(fourthRecommended, fullSwipe: false).leading == [
            answer("1", "1", "Option 1"), answer("2", "2", "Option 2"), answer("3", "3", "Option 3"), .more,
        ])
        let three = poll { $0.options = (1...3).map { option("\($0)", "Option \($0)") } }
        #expect(!actions(three).leading.contains(.more))
    }

    @Test func aDisabledOptionIsNeverOfferedAndDoesNotCount() {
        let skipped = poll {
            $0.options = [option("1", "One"), option("2", "Two", enabled: false), option("3", "Three"), option("4", "Four"),
                          option("5", "Five")]
        }
        #expect(actions(skipped).leading == [answer("1", "1", "One"), answer("3", "3", "Three"), answer("4", "4", "Four"), .more])
        let three = poll {
            $0.options = [option("1", "One", enabled: false), option("2", "Two"), option("3", "Three"), option("4", "Four")]
        }
        #expect(actions(three).leading == [answer("2", "2", "Two"), answer("3", "3", "Three"), answer("4", "4", "Four")])
    }

    @Test func aRecommendedOptionThatIsDisabledIsNeverCommittedByASwipe() {
        let disabledFirst = poll {
            $0.options = [option("1", "One", recommended: true, enabled: false), option("2", "Two"), option("3", "Three")]
        }
        let a = actions(disabledFirst)
        #expect(a.leading == [answer("2", "2", "Two"), answer("3", "3", "Three")] && !a.leadingFullSwipe)
    }

    @Test func onlyAnOpenQuestionOrOneRefusedWhileStillInTheStreamIsSwipeAnswerable() {
        let answers = actions(poll()).leading
        #expect(answers.count == 3)
        for state in ItemState.knownValues.sorted() {
            let a = actions(poll { $0.state = ItemState(rawValue: state) })
            let answerable = state == "open" || state == "refused"
            #expect(a.leading == (answerable ? answers : [.open]), "\(state)")
            #expect(a.leadingFullSwipe == answerable, "\(state)")
        }
        let gone = poll { $0.state = .refused; $0.stream = nil }
        #expect(actions(gone).leading == [.open] && !actions(gone).leadingFullSwipe, "refused and out of the stream")
    }

    @Test func anItemThatIsNotAPollOrYesNoOffersOnlyOpen() {
        for kind in [ItemKind.chat, .notice] {
            let a = actions(poll { $0.kind = kind })
            #expect(a.leading == [.open] && !a.leadingFullSwipe, "\(kind.rawValue)")
        }
    }

    @Test func anItemTheDeviceCannotActOnOffersOnlyOpen() {
        let cannot: [(String, Item)] = [
            ("re-reading", poll { $0.marks.rereading = true }),
            ("needs the pane", poll { $0.marks.needsPane = "Needs the pane for now" }),
            ("unknown source", poll { $0.source = ItemSource(rawValue: "voice") }),
            ("unknown context format", poll { $0.contextFormat = ContextFormat(rawValue: "html") }),
            ("every option disabled", poll { $0.options = $0.options?.map { option($0.key, $0.label ?? "", enabled: false) } }),
            ("no options", poll { $0.options = [] }),
            ("withheld", poll().withheldForm()),
            ("a router card with no row id", poll { $0.native.routerId = nil }),
            ("a router card with no fingerprint", poll { $0.fingerprint = nil }),
        ]
        for (name, item) in cannot {
            let a = actions(item)
            #expect(a.leading == [.open] && !a.leadingFullSwipe, "\(name)")
        }
        let steward = actions(item("stq:nix-steward:nix-4"))
        #expect(steward.leading == [.open] && !steward.leadingFullSwipe, "a steward that has not read S2 and S3")
    }

    @Test func aRiskyOrProtectedItemOffersOnlyOpenWhateverItsOptions() {
        let risky = item("qna:4a5b6c7d8e9f")
        #expect(risky.options?.allSatisfy(\.enabled) == true)
        for (name, item) in [("risky", risky), ("protected", poll { $0.risk.level = .protected }),
                             ("unknown level", poll { $0.risk.level = RiskLevel(rawValue: "critical") })] {
            let a = actions(item)
            #expect(a.leading == [.open] && !a.leadingFullSwipe, "\(name)")
        }
    }

    @Test func aPositronItemIsSwipeAnsweredOnlyOnceItsTextIsLoaded() {
        let withheld = actions(item("qna:7d0e4b1c9a2f") { $0.risk.level = .routine })
        #expect(withheld.leading == [.open] && !withheld.leadingFullSwipe && !withheld.trailingFullSwipe)
        let loaded = item("qna:7d0e4b1c9a2f") {
            $0.withheld = false
            $0.risk.level = .routine
            $0.asker.title = "positron-session"
            $0.ask = "Push?"
            $0.options = [option("1", "Push", recommended: true), option("2", "Hold")]
        }
        #expect(actions(loaded).leading == [answer("1", "1 · Push ★", "Push", true), answer("2", "2", "Hold")])
        #expect(actions(loaded).leadingFullSwipe)
        let protected = item("qna:7d0e4b1c9a2f") { $0.withheld = false; $0.ask = "Push?"; $0.options = [option("1", "Push")] }
        #expect(actions(protected).leading == [.open] && !actions(protected).leadingFullSwipe, "protected stays protected")
    }

    @Test func aSwipeKeepsTheGatewaysBytesAndNeedsNoLabelToOfferAnOption() {
        let label = " **Both** `files` [a](b)\u{2028}\u{1D538} "
        let odd = poll { $0.options = [option("1", label, recommended: true), option("2", "Two")] }
        #expect(actions(odd).leading[0] == answer("1", "1 · \(label) ★", label, true))
        #expect(actions(odd).leading[0].accessibilityName == "Answer 1: \(label), recommended")
        let unlabelled = poll {
            $0.options = [ItemOption(key: "7", label: nil, description: nil, recommended: false, enabled: true, disabledReason: nil)]
        }
        #expect(actions(unlabelled).leading == [answer("7", "7", "7")])
    }

    // MARK: Trailing swipe

    @Test func theTrailingSwipeIsReadOrDoneForNowThenChatWhereItIsEnabled() {
        #expect(actions(poll()).trailing == [.read])
        let chatEnabled = Escape(enabled: true, via: .routerChat, reason: nil)
        #expect(actions(poll { $0.escapes.chat = chatEnabled }).trailing == [.read], "a held Chat goes from the item screen")
        let byConductor = Escape(enabled: true, via: .conductor, reason: nil)
        #expect(actions(poll { $0.escapes.chat = byConductor }).trailing == [.read, .chat])
        #expect(actions(poll { $0.escapes.chat = Escape(enabled: false, via: nil, reason: "Needs the pane for now") }).trailing == [.read])
        #expect(actions(item("stq:ingest-steward:ingest-2")).trailing == [.read, .chat])
        #expect(actions(item(noticeId)).trailing == [.read])
        #expect(actions(item(chatId)).trailing == [.doneForNow, .chat])
        #expect(actions(item("page:fedcba9876543210fedcba9876543210")).trailing == [.read], "a prose page is a chat but no chat: item")
    }

    @Test func theTrailingFullSwipeClosesOnlyANoticeOrAChatWithNoOpenQuestion() {
        #expect(actions(item(noticeId)).trailingFullSwipe)
        #expect(actions(item("page:00112233445566778899aabbccddeeff")).trailingFullSwipe)
        #expect(actions(item(noticeId), fullSwipe: false).trailingFullSwipe, "the setting is about answers")
        #expect(actions(item(chatId) { $0.ask = nil }).trailingFullSwipe)
        #expect(!actions(item(chatId)).trailingFullSwipe, "a chat whose question John has not answered")
        let prosePage = item("page:fedcba9876543210fedcba9876543210") { $0.ask = nil; $0.marks.needsPane = nil }
        #expect(prosePage.kind == .chat && !actions(prosePage).trailingFullSwipe, "a chat by kind, but no chat: item")
        for id in [pollId, "qna:4a5b6c7d8e9f", "stq:ingest-steward:ingest-2"] {
            #expect(!actions(item(id)).trailingFullSwipe, "\(id)")
        }
    }

    @Test func noFullSwipeEitherWayForWhatTheDeviceCannotActOn() {
        let notices: [(String, Item)] = [
            ("risky", item(noticeId) { $0.risk.level = .risky }),
            ("protected", item(noticeId) { $0.risk.level = .protected }),
            ("unknown risk level", item(noticeId) { $0.risk.level = RiskLevel(rawValue: "critical") }),
            ("needs the pane", item(noticeId) { $0.marks.needsPane = "Needs the pane for now" }),
            ("unknown source", item(noticeId) { $0.source = ItemSource(rawValue: "voice") }),
            ("withheld", item(noticeId).withheldForm()),
        ]
        let chats: [(String, Item)] = [
            ("a withheld chat", item(chatId).withheldForm()),
            ("a risky chat", item(chatId) { $0.ask = nil; $0.risk.level = .risky }),
            ("a chat that needs the pane", item(chatId) { $0.ask = nil; $0.marks.needsPane = "Answer in the pane" }),
            ("a chat with an unknown route", item(chatId) { $0.ask = nil; $0.chat?.route = ChatRoute(rawValue: "carrier") }),
        ]
        for (name, item) in notices + chats {
            let a = actions(item)
            #expect(!a.leadingFullSwipe && !a.trailingFullSwipe, "\(name)")
        }
    }

    // MARK: A row whose answer is on its way

    /// Ruling on Task 17's queued rows (Task 20b): an item whose id is `sending` or `queued` has an answer on its way, and a
    /// second answer for it is refused, so its row offers none and no full swipe either way; Read, Chat and the menu's own
    /// entries stay. The marks of other items change nothing.
    @Test func aRowWhoseItemIsSendingOrQueuedOffersNoAnswerAndNoFullSwipe() {
        func marks(sending: Set<String> = [], queued: Set<String> = []) -> LocalState {
            LocalState(sending: sending, queued: queued, notSent: [:], opened: [])
        }
        func isAnswer(_ action: RowAction) -> Bool {
            if case .answer = action { true } else { false }
        }
        let chatClosing = item(chatId) { $0.ask = nil }
        #expect(actions(poll()).leadingFullSwipe && actions(item(noticeId)).trailingFullSwipe && actions(chatClosing).trailingFullSwipe)
        for (name, local) in [("sending", marks(sending: [pollId, noticeId, chatId])), ("queued", marks(queued: [pollId, noticeId, chatId]))] {
            for fullSwipe in [true, false] {
                let a = actions(poll(), local: local, fullSwipe: fullSwipe)
                #expect(a.leading == [.open] && !a.leadingFullSwipe && a.trailing == [.read] && !a.trailingFullSwipe, "\(name)")
                #expect(a.menu == [.open, .read, .openPane, .notAQuestion, .copyId] && !a.menu.contains(where: isAnswer), "\(name)")
            }
            let notice = actions(item(noticeId), local: local)
            #expect(notice.trailing == [.read] && !notice.trailingFullSwipe, "\(name)")
            let chat = actions(chatClosing, local: local)
            #expect(chat.trailing == [.doneForNow, .chat] && !chat.trailingFullSwipe, "\(name)")
        }
        let others = LocalState(sending: [noticeId], queued: [chatId], notSent: [.blocking: 1, .rest: 1], opened: [pollId])
        #expect(actions(poll(), local: others) == actions(poll()))
    }

    /// M7: a row drawn in its unreachable host's group (UX-8), which hera would refuse with `host_unreachable`, offers Open
    /// alone on its leading edge and no full swipe on either; Read, Chat and the menu's own entries stay, and the same item
    /// drawn elsewhere is not touched.
    @Test func aRowInAnUnreachableHostsGroupOffersOpenAndNoFullSwipe() {
        let chatClosing = item(chatId) { $0.ask = nil }
        for fullSwipe in [true, false] {
            let a = RowActions.make(item: poll(), local: none, fullSwipeEnabled: fullSwipe, hostUnreachable: true)
            #expect(a.leading == [.open] && !a.leadingFullSwipe && a.trailing == [.read] && !a.trailingFullSwipe)
            #expect(a.menu == [.open, .read, .openPane, .notAQuestion, .copyId])
        }
        let notice = RowActions.make(item: item(noticeId), local: none, fullSwipeEnabled: true, hostUnreachable: true)
        #expect(notice.trailing == [.read] && !notice.trailingFullSwipe)
        let chat = RowActions.make(item: chatClosing, local: none, fullSwipeEnabled: true, hostUnreachable: true)
        #expect(chat.trailing == [.doneForNow, .chat] && !chat.trailingFullSwipe)
        #expect(RowActions.make(item: poll(), local: none, fullSwipeEnabled: true, hostUnreachable: false) == actions(poll()))
    }

    // MARK: The menu

    @Test func theMenuIsBothSwipesThenOpenPaneNotAQuestionAndCopyId() {
        let swipes = actions(poll())
        #expect(swipes.menu == swipes.leading + swipes.trailing + [.openPane, .notAQuestion, .copyId])
        #expect(swipes.menu.count == 7)
        let risky = actions(item("qna:4a5b6c7d8e9f"))
        #expect(risky.menu == [.open, .read, .openPane, .notAQuestion, .copyId])
        #expect(actions(item(noticeId)).menu == [.open, .read, .openPane, .copyId], "a notice is not a question to report")
        #expect(actions(item(chatId)).menu == [.open, .doneForNow, .chat, .openPane, .notAQuestion, .copyId])
        let gateway = item(noticeId) { $0.asker.sessionId = nil; $0.asker.title = nil }
        #expect(actions(gateway).menu == [.open, .read, .copyId], "the gateway's own notice has no pane")
        let sessionless = poll { $0.asker.sessionId = nil }
        #expect(actions(sessionless).menu == actions(sessionless).leading + [.read, .notAQuestion, .copyId])
        let many = poll { $0.options = (1...6).map { option("\($0)", "Option \($0)", recommended: $0 == 5) } }
        #expect(actions(many).menu.prefix(4) == [answer("5", "5 · Option 5 ★", "Option 5", true), answer("1", "1", "Option 1"),
                                                  answer("2", "2", "Option 2"), .more])
    }

    // MARK: Public API

    @Test func theValueTypesCanBeBuiltOutsideTheModule() {
        let actions = RowActions(
            leading: [.open], leadingFullSwipe: false, trailing: [.read], trailingFullSwipe: true, menu: [.open, .read, .copyId])
        #expect(actions.leading == [.open] && actions.trailingFullSwipe && !actions.leadingFullSwipe && actions.menu.count == 3)
        #expect(actions.trailing == [.read])
        let presentation = RowPresentation(
            kindLabel: "POLL", bang: true, title: "title", host: "host", age: "1m", line: "line", marks: [.queued],
            dimmed: "waiting on agent", unopened: true, accessibilityLabel: "label")
        #expect(presentation == presentation && presentation.title == "title" && presentation.marks == [.queued])
        #expect(presentation.kindLabel == "POLL" && presentation.bang && presentation.host == "host" && presentation.age == "1m")
        #expect(presentation.line == "line" && presentation.dimmed == "waiting on agent" && presentation.unopened)
        #expect(presentation.accessibilityLabel == "label")
    }
}
