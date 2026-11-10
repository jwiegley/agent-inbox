import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// What `MeasureTests` leaves open about the time log, the settings and the full-swipe rule (§5.4, §5.6, §6.12, §13.7, §13.13,
/// C1.6): the clock of each item on screen under pauses, repeats and a clock set back; the deepest scroll; each outcome with its
/// key and path; the ids and numbers a record holds and the text it never does; a swipe's record and the ten minutes in which a
/// full-swipe answer can be corrected; the records since a time, today's answer times beside `History.todayLine`'s own day, the
/// 30 days an export holds and its form; the log through a store opened again and from many tasks at once; the settings; and the
/// full-swipe rule at each edge, on the log's own records and as a row takes it.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@Suite struct MeasureContractTests {
    /// Where the clock starts: 2026-11-07T22:20:05Z, which is 14:20:05 on Saturday 7 November in Los Angeles, on standard time
    /// (UTC-8) since the first of the month.
    let clock = TestClock()
    let zone = TimeZone(identifier: "America/Los_Angeles")!
    let epoch = WireTime(millis: 0)
    let fixtures = Fixtures.streamBasicItems()

    // MARK: Helpers

    func makeLog(_ store: InboxStore? = nil) throws -> TimingLog {
        TimingLog(store: try store ?? .inMemory(), now: { [clock] in clock.now })
    }

    /// `ares-pipeline`'s routine poll, a `menu` item, as number `n`: from 1 its id is `qna:` and `n` in 12 hex, so that any
    /// number of items can be told apart. Number 0 is the fixture's own.
    func poll(_ n: Int = 0) -> Item {
        var item = fixtures[0]
        if n > 0 { item.id = "qna:" + String(format: "%012x", n) }
        return item
    }

    /// The item `id` of `stream-basic.json`.
    func fixture(_ id: String) -> Item {
        fixtures.first { $0.id == id }!
    }

    func at(_ utc: String) -> WireTime {
        WireTime(string: utc)!
    }

    /// Opens `item`, leaves it open for `seconds`, then closes it as answered `key` by `path`: an answer from an item screen.
    func answer(_ log: TimingLog, _ item: Item, seconds: TimeInterval, key: String = "1", path: AnswerPath? = .screen) throws {
        try log.opened(item)
        clock.advance(seconds)
        try log.closed(item.id, outcome: "answered", key: key, path: path)
    }

    /// Opens `item`, leaves it open for `seconds`, then closes it with `outcome`, which is no answer.
    func leave(_ log: TimingLog, _ item: Item, seconds: TimeInterval, outcome: String = "left") throws {
        try log.opened(item)
        clock.advance(seconds)
        try log.closed(item.id, outcome: outcome, key: nil, path: nil)
    }

    // MARK: Timing what is on screen

    /// A pause stops the clock of every item on screen at once, and each item counts its own running intervals.
    @Test func aPauseStopsTheClockOfEveryItemOnScreen() throws {
        let log = try makeLog()
        let (a, b) = (poll(1), poll(2))
        try log.opened(a)  // 0 s
        clock.advance(1)
        try log.opened(b)  // 1 s
        clock.advance(2)
        try log.paused()  // 3 s: a has run 3 s, b 2 s
        clock.advance(60)
        try log.resumed()  // 63 s
        clock.advance(2)
        try log.closed(a.id, outcome: "left", key: nil, path: nil)  // 65 s: a ran 3 + 2
        clock.advance(2)
        try log.closed(b.id, outcome: "left", key: nil, path: nil)  // 67 s: b ran 2 + 4
        let records = try log.records(since: epoch)
        #expect(records.map(\.itemId) == [a.id, b.id] && records.map(\.activeMs) == [5_000, 6_000])
    }

    /// Pausing twice neither counts the time again nor starts over, and resuming with nothing paused does not start the clock
    /// over either.
    @Test func pausingAndResumingAreSafeToRepeat() throws {
        let log = try makeLog()
        let item = poll()
        try log.opened(item)
        clock.advance(2)
        try log.resumed()  // nothing is paused: no change
        clock.advance(3)
        try log.paused()  // 5 s so far
        clock.advance(10)
        try log.paused()  // already paused
        clock.advance(10)
        try log.resumed()
        clock.advance(4)
        try log.resumed()  // already running
        clock.advance(1)
        try log.closed(item.id, outcome: "left", key: nil, path: nil)
        #expect(try log.records(since: epoch).map(\.activeMs) == [10_000])
    }

    /// An item opened and closed while the app is out of front counts nothing, and one opened then, by a link, counts from the
    /// resume. One closed while the app is out of front counts what it had run, and not the time since.
    @Test func aPausedClockCountsNothing() throws {
        let log = try makeLog()
        let (quick, late, early) = (poll(1), poll(2), poll(3))
        try log.paused()
        clock.advance(5)
        try leave(log, quick, seconds: 8)
        try log.opened(late)
        clock.advance(30)
        try log.resumed()
        clock.advance(7)
        try log.opened(early)
        clock.advance(3)
        try log.paused()
        clock.advance(20)
        try log.closed(early.id, outcome: "left", key: nil, path: nil)
        try log.closed(late.id, outcome: "left", key: nil, path: nil)
        let byId = Dictionary(uniqueKeysWithValues: try log.records(since: epoch).map { ($0.itemId, $0.activeMs) })
        #expect(byId == [quick.id: 0, late.id: 10_000, early.id: 3_000])
    }

    /// The time is the nearest millisecond, and a clock set back counts nothing instead of less than nothing.
    @Test func theTimeIsTheNearestMillisecondAndNeverBelowZero() throws {
        let log = try makeLog()
        try leave(log, poll(1), seconds: 1.2346)
        try leave(log, poll(2), seconds: 1.2344)
        try leave(log, poll(3), seconds: -30)
        #expect(try log.records(since: epoch).map(\.activeMs) == [1_235, 1_234, 0])
    }

    /// The scroll kept is the deepest, and stays within 0 to 100: a bounce past either end is not a depth.
    @Test func theScrollIsTheDeepestAndStaysFrom0To100() throws {
        let log = try makeLog()
        let items = [poll(1), poll(2), poll(3), poll(4)]
        for item in items { try log.opened(item) }
        for percent in [10, 70, 30] { try log.scrolled(items[0].id, percent: percent) }
        try log.scrolled(items[1].id, percent: 250)
        try log.scrolled(items[2].id, percent: -5)
        for item in items { try log.closed(item.id, outcome: "left", key: nil, path: nil) }
        #expect(try log.records(since: epoch).map(\.maxScrollPercent) == [70, 100, 0, 0])
    }

    /// A scroll of an item that is not on screen is passed over, and is not remembered for when it is.
    @Test func aScrollOfAnItemNotOnScreenIsPassedOver() throws {
        let log = try makeLog()
        let item = poll()
        try log.scrolled(item.id, percent: 80)
        try leave(log, item, seconds: 1)
        #expect(try log.records(since: epoch).map(\.maxScrollPercent) == [0])
    }

    /// A view that appears twice is one opening: the second changes neither the time nor the scroll.
    @Test func openingAnItemAlreadyOpenChangesNothing() throws {
        let log = try makeLog()
        let item = poll()
        try log.opened(item)
        clock.advance(4)
        try log.scrolled(item.id, percent: 30)
        try log.opened(item)
        clock.advance(3)
        try log.closed(item.id, outcome: "left", key: nil, path: nil)
        let records = try log.records(since: epoch)
        #expect(records.count == 1 && records.first?.activeMs == 7_000 && records.first?.maxScrollPercent == 30)
    }

    /// Closing an item that is not on screen writes nothing, however often, and does not fail: a view may close what an answer
    /// has closed already.
    @Test func closingAnItemNotOnScreenLeavesNoRecord() throws {
        let log = try makeLog()
        try log.closed("qna:ffffffffffff", outcome: "left", key: nil, path: nil)
        let item = poll()
        try log.opened(item)
        try log.closed(item.id, outcome: "answered", key: "1", path: .screen)
        try log.closed(item.id, outcome: "left", key: nil, path: nil)
        #expect(try log.records(since: epoch).map(\.outcome) == ["answered"])
    }

    /// An item opened again after its close is timed afresh and has a record of its own.
    @Test func anItemOpenedAgainAfterItsCloseGetsItsOwnRecord() throws {
        let log = try makeLog()
        let item = poll()
        try leave(log, item, seconds: 2)
        try log.opened(item)
        clock.advance(3)
        try log.scrolled(item.id, percent: 50)
        try log.closed(item.id, outcome: "answered", key: "2", path: .keyboard)
        let records = try log.records(since: epoch)
        #expect(records.map(\.outcome) == ["left", "answered"] && records.map(\.activeMs) == [2_000, 3_000])
        #expect(records.map(\.maxScrollPercent) == [0, 50])
    }

    /// Each close keeps its outcome, and for an answer its key and how it was given.
    @Test func eachCloseKeepsItsOutcomeKeyAndPath() throws {
        let log = try makeLog()
        try answer(log, poll(1), seconds: 1, key: "2", path: .keyboard)
        try answer(log, poll(2), seconds: 1, key: "1", path: .screen)
        for (n, outcome) in ["read", "skipped", "left"].enumerated() { try leave(log, poll(3 + n), seconds: 1, outcome: outcome) }
        let records = try log.records(since: epoch)
        #expect(records.map(\.outcome) == ["answered", "answered", "read", "skipped", "left"])
        #expect(records.map { $0.key ?? "-" } == ["2", "1", "-", "-", "-"])
        #expect(records.map { $0.path ?? "-" } == ["keyboard", "screen", "-", "-", "-"])
        #expect(records.allSatisfy { !$0.fullSwipe && !$0.corrected })
    }

    // MARK: Leaving a screen with a write on its way (review 1 of Task 33)

    /// The item screen moves on at the tap, and the flow gives the answer's outcome later: the time is the time the item was
    /// on screen, up to the tap, and the record is written once the flow has taken the answer.
    @Test func anAnswerFromTheScreenCountsItsTimeOnScreenAloneAndIsLoggedOnceTheFlowHasTakenIt() throws {
        let log = try makeLog()
        let item = poll()
        try log.opened(item)
        clock.advance(4)
        try log.leftScreen(item.id)
        // The answer's call, while the next item is on screen, which a lost listener can draw out to its timeouts.
        clock.advance(30)
        #expect(try log.records(since: epoch).isEmpty)
        try log.closed(item.id, outcome: "answered", key: "1", path: .screen, after: .held(holdId: "h-1"))
        let record = try #require(try log.records(since: epoch).first)
        #expect(record.activeMs == 4_000 && record.outcome == "answered" && record.key == "1" && record.path == "screen")
        #expect(try log.todayAnswerDurationsMs(now: clock.now, timeZone: zone) == [4_000])
    }

    /// Review 1 of Task 33, Q1: an answer the flow refuses, such as a risky one while hera cannot be reached, or one hera
    /// refuses because the item changed, was never given. Its item is in the stream again, so the record says `left`, with no
    /// key or path, and today's answer times hold only the answer John gives it later.
    @Test func anAnswerTheFlowRefusesIsLoggedAsLeftAndAddsNoAnswerTime() throws {
        let refusals: [FlowResult] = [.refused(line: Lines.riskyOutbox), .refused(line: "Not sent: item changed")]
        for refusal in refusals {
            let log = try makeLog()
            let item = poll()
            try log.opened(item)
            clock.advance(4)
            try log.leftScreen(item.id)
            clock.advance(1)
            try log.closed(item.id, outcome: "answered", key: "1", path: .screen, after: refusal)
            let refused = try #require(try log.records(since: epoch).first, "\(refusal)")
            #expect(refused.outcome == "left" && refused.key == nil && refused.path == nil, "\(refusal)")
            #expect(refused.activeMs == 4_000, "\(refusal)")
            #expect(try log.todayAnswerDurationsMs(now: clock.now, timeZone: zone).isEmpty, "\(refusal)")

            // Back in the stream, it is opened again and answered: one answer, timed from its own opening.
            try log.opened(item)
            clock.advance(3)
            try log.leftScreen(item.id)
            try log.closed(item.id, outcome: "answered", key: "2", path: .screen, after: .queued)
            #expect(try log.records(since: epoch).map(\.outcome) == ["left", "answered"], "\(refusal)")
            #expect(try log.todayAnswerDurationsMs(now: clock.now, timeZone: zone) == [3_000], "\(refusal)")
        }
    }

    /// The screens close an item with an outcome of `TimingOutcome`, the list the records take, so that none is spelt out;
    /// `answered` is recorded once the flow has taken the write, and a tap it refused records `left` (rulings on Task 33's
    /// outcomes and time log, Task 35b).
    @Test func theScreensCloseAnItemWithAnOutcomeOfTheList() throws {
        #expect(TimingOutcome.allCases.map(\.rawValue) == ["answered", "read", "skipped", "left"])
        let log = try makeLog()
        for (n, result) in [FlowResult.held(holdId: "h-7"), .refused(line: Lines.riskyOutbox)].enumerated() {
            let item = poll(1 + n)
            try log.opened(item)
            try log.leftScreen(item.id)
            try log.closed(item.id, outcome: .answered, key: "1", path: .screen, after: result)
        }
        try log.opened(poll(3))
        try log.closed(poll(3).id, outcome: .skipped, key: nil, path: nil)
        #expect(try log.records(since: epoch).map(\.outcome) == ["answered", "left", "skipped"])
    }

    /// Every outcome but a refusal keeps the outcome given: an answer held, queued or uncertain is an answer, as a swipe
    /// answer is (`InboxApp.swipeAnswer`), and a Mark read the flow refuses is `left` too.
    @Test func everyResultButARefusalKeepsTheOutcomeGiven() throws {
        let log = try makeLog()
        let results: [FlowResult] = [.held(holdId: "h-2"), .queued, .uncertain(line: Lines.uncertain)]
        for (n, result) in results.enumerated() {
            let item = poll(1 + n)
            try log.opened(item)
            try log.leftScreen(item.id)
            try log.closed(item.id, outcome: "answered", key: "1", path: .screen, after: result)
        }
        for (n, result) in [FlowResult.held(holdId: "h-3"), .refused(line: Lines.offline(lastSynced: nil))].enumerated() {
            let item = poll(4 + n)
            try log.opened(item)
            try log.leftScreen(item.id)
            try log.closed(item.id, outcome: "read", key: nil, path: nil, after: result)
        }
        let records = try log.records(since: epoch)
        #expect(records.map(\.outcome) == ["answered", "answered", "answered", "read", "left"])
        #expect(records.map { $0.path ?? "-" } == ["screen", "screen", "screen", "-", "-"])
    }

    /// A clock stopped as John leaves the screen stays stopped through a pause and a resume, while the item now on screen runs
    /// on.
    @Test func aClockStoppedOnLeavingTheScreenStaysStoppedThroughABackgroundAndBack() throws {
        let log = try makeLog()
        let left = poll(1), next = poll(2)
        try log.opened(left)
        try log.opened(next)
        clock.advance(2)
        try log.leftScreen(left.id)
        clock.advance(3)
        try log.paused()
        clock.advance(60)
        try log.resumed()
        clock.advance(5)
        try log.closed(left.id, outcome: "answered", key: "1", path: .screen, after: .held(holdId: "h-4"))
        try log.closed(next.id, outcome: "skipped", key: nil, path: nil)
        #expect(try log.records(since: epoch).map(\.activeMs) == [2_000, 10_000])
    }

    /// An item opened again before its record is written is on screen again: its clock runs on from where it stopped, and it
    /// is still one opening. Opened again while the app is out of front, it waits for the resume.
    @Test func anItemOpenedAgainAfterJohnLeftItsScreenRunsOnFromWhereItStopped() throws {
        let log = try makeLog()
        let item = poll()
        try log.opened(item)
        clock.advance(2)
        try log.scrolled(item.id, percent: 40)
        try log.leftScreen(item.id)
        clock.advance(10)
        try log.opened(item)
        clock.advance(3)
        try log.paused()
        try log.leftScreen(item.id)
        try log.opened(item)
        clock.advance(60)
        try log.resumed()
        clock.advance(1)
        try log.closed(item.id, outcome: "left", key: nil, path: nil)
        let records = try log.records(since: epoch)
        #expect(records.count == 1 && records.first?.activeMs == 6_000 && records.first?.maxScrollPercent == 40)
    }

    /// The pager's calls when John opens the pane over an item, comes back and answers it (review 1 of Task 36): the pane
    /// stops the item's clock and leaves it open, its screen showing again runs the clock on, and the answer is one record,
    /// timed on the item's own screen, with no `left` before it.
    @Test func aLookAtThePaneBeforeAnAnswerLeavesOneRecord() throws {
        let log = try makeLog()
        let item = poll()
        try log.opened(item)
        clock.advance(4)
        try log.leftScreen(item.id)
        clock.advance(30)
        try log.opened(item)
        clock.advance(2)
        try log.leftScreen(item.id)
        try log.closed(item.id, outcome: .answered, key: "1", path: .screen, after: .held(holdId: "h-8"))
        let records = try log.records(since: epoch)
        #expect(records.map(\.outcome) == ["answered"] && records.map(\.activeMs) == [6_000])
        #expect(try log.todayAnswerDurationsMs(now: clock.now, timeZone: zone) == [6_000])
    }

    /// Leaving the screen of an item that is not open, or closing one after a result, writes nothing and does not fail.
    @Test func leavingTheScreenOfAnItemNotOpenChangesNothing() throws {
        let log = try makeLog()
        try log.leftScreen("qna:ffffffffffff")
        try log.closed("qna:ffffffffffff", outcome: "answered", key: "1", path: .screen, after: .held(holdId: "h-5"))
        try log.closed("qna:ffffffffffff", outcome: "answered", key: "1", path: .screen, after: .refused(line: "x"))
        #expect(try log.records(since: epoch).isEmpty)
    }

    /// The close after a result refuses an outcome outside the four as `closed` does, whatever the result, refused included,
    /// and leaves the item open.
    @Test func closingAfterAResultRefusesAnOutcomeOutsideTheFourWhateverTheResult() throws {
        let log = try makeLog(), item = poll(1)
        try log.opened(item)
        clock.advance(2)
        try log.leftScreen(item.id)
        for result in [FlowResult.held(holdId: "h-6"), .refused(line: Lines.riskyOutbox)] {
            #expect(throws: TimingLog.UnknownOutcome(outcome: "answerd"), "\(result)") {
                try log.closed(item.id, outcome: "answerd", key: "1", path: .screen, after: result)
            }
        }
        #expect(try log.records(since: epoch).isEmpty)
        try log.closed(item.id, outcome: "answered", key: "1", path: .screen, after: .held(holdId: "h-6"))
        #expect(try log.records(since: epoch).map(\.activeMs) == [2_000])
    }

    // MARK: What a record holds

    /// A record names the item's kind, source and risk level as the gateway gave them.
    @Test func aRecordTakesTheItemsKindSourceAndRiskLevel() throws {
        let log = try makeLog()
        let ids = [
            "qna:2b3b5c56de32", "qna:4a5b6c7d8e9f", "qna:7d0e4b1c9a2f", "chat:48d63b54-1793914207",
            "page:0123456789abcdef0123456789abcdef",
        ]
        for id in ids { try leave(log, fixture(id), seconds: 1) }
        let records = try log.records(since: epoch)
        #expect(records.map(\.itemId) == ids)
        #expect(records.map(\.kind) == ["poll", "yesno", "poll", "chat", "notice"])
        #expect(records.map(\.source) == ["menu", "prose-yesno", "menu", "discussion", "page"])
        #expect(records.map(\.risk) == ["routine", "risky", "protected", "routine", "routine"])
    }

    /// A Positron item is logged like any other, by its id, and nothing it says reaches the record or the export (C1.6, §13.13),
    /// though the item given to `opened` carries its text.
    @Test func aPositronItemIsLoggedByItsIdAndNeverByItsText() throws {
        var item = fixture("qna:7d0e4b1c9a2f")
        item.withheld = false
        item.asker.title = "pos-train"
        item.ask = "Retry the shard on gpu-7?"
        item.context = "Shard 12 failed twice."
        item.options = [
            ItemOption(
                key: "1", label: "Retry", description: "Run it again", recommended: true, enabled: true, disabledReason: nil)
        ]
        item.command = Command(text: "rm -rf /scratch/shard-12", warning: "destructive", clipped: false)
        #expect(item.positron && item.ask == "Retry the shard on gpu-7?")
        let log = try makeLog()
        try log.opened(item)
        clock.advance(2)
        try log.scrolled(item.id, percent: 60)
        try log.closed(item.id, outcome: "answered", key: "1", path: .screen)
        try log.swipeAnswered(item, key: "1", full: false)
        let expected = TimingRecord(
            itemId: item.id, kind: "poll", source: "menu", risk: "protected", openedAt: at("2026-11-07T22:20:05.000Z"),
            activeMs: 2_000, maxScrollPercent: 60, outcome: "answered", key: "1", path: "screen", fullSwipe: false,
            corrected: false)
        let records = try log.records(since: epoch)
        #expect(records.count == 2 && records.first == expected)
        let json = String(decoding: try log.export(), as: UTF8.self)
        #expect(json.contains("qna:7d0e4b1c9a2f"))
        for text in ["pos-train", "Retry", "gpu-7", "Shard 12", "Run it again", "rm -rf", "destructive"] {
            #expect(!json.contains(text), "\(text)")
        }
    }

    // MARK: Answers given from the list

    /// A swipe answer has a record with no time and no scroll, the item's kind, source and risk, and the moment of the swipe as
    /// its opening. A swipe that is not a full one is told apart.
    @Test func aSwipeAnswerIsLoggedWithNoTimeAndWhetherItWasAFullSwipe() throws {
        let log = try makeLog()
        let steward = fixture("stq:ingest-steward:ingest-2")
        try log.swipeAnswered(poll(), key: "1", full: true)
        clock.advance(5)
        try log.swipeAnswered(steward, key: "A", full: false)
        let full = TimingRecord(
            itemId: poll().id, kind: "poll", source: "menu", risk: "routine", openedAt: at("2026-11-07T22:20:05.000Z"),
            activeMs: 0, maxScrollPercent: 0, outcome: "answered", key: "1", path: "swipe", fullSwipe: true, corrected: false)
        let partial = TimingRecord(
            itemId: steward.id, kind: "poll", source: "steward", risk: "routine", openedAt: at("2026-11-07T22:20:10.000Z"),
            activeMs: 0, maxScrollPercent: 0, outcome: "answered", key: "A", path: "swipe", fullSwipe: false, corrected: false)
        #expect(try log.records(since: epoch) == [full, partial])
    }

    // MARK: Corrections

    /// A correction marks the latest full-swipe answer to that item and no other. Marking it again changes nothing, and an item
    /// answered afresh has its new answer marked.
    @Test func aCorrectionMarksTheLatestFullSwipeAnswerOfThatItem() throws {
        let log = try makeLog()
        let (x, y) = (poll(1), poll(2))
        try log.swipeAnswered(x, key: "1", full: true)
        clock.advance(5)
        try log.swipeAnswered(y, key: "1", full: true)
        clock.advance(5)
        try log.corrected(itemId: x.id)
        #expect(try log.records(since: epoch).map(\.corrected) == [true, false])
        try log.corrected(itemId: x.id)
        #expect(try log.records(since: epoch).map(\.corrected) == [true, false])
        clock.advance(5)
        try log.swipeAnswered(x, key: "2", full: true)
        clock.advance(5)
        try log.corrected(itemId: x.id)
        #expect(try log.records(since: epoch).map(\.corrected) == [true, false, true])
    }

    /// Of two full-swipe answers to one item, both in the ten minutes, the later is the one marked.
    @Test func aCorrectionFindsTheLatestOfTwoFullSwipeAnswers() throws {
        let log = try makeLog()
        let item = poll()
        try log.swipeAnswered(item, key: "1", full: true)
        clock.advance(30)
        try log.swipeAnswered(item, key: "2", full: true)
        clock.advance(30)
        try log.corrected(itemId: item.id)
        #expect(try log.records(since: epoch).map(\.corrected) == [false, true])
    }

    /// The latest answer is the one written last, so a clock set back between two swipes does not make the earlier the later.
    @Test func aCorrectionTakesTheAnswerWrittenLastWhateverTheClockSays() throws {
        let log = try makeLog()
        let item = poll()
        try log.swipeAnswered(item, key: "1", full: true)
        clock.advance(-100)
        try log.swipeAnswered(item, key: "2", full: true)
        try log.corrected(itemId: item.id)
        // The records come by their opening, so the answer given second, which was dated earlier, comes first.
        let records = try log.records(since: epoch)
        #expect(records.map(\.key) == ["2", "1"] && records.map(\.corrected) == [true, false])
    }

    /// An answer can be corrected within 600 s of the swipe, that second included, and not after.
    @Test func aFullSwipeAnswerIsCorrectedOnlyWithinTenMinutes() throws {
        let log = try makeLog()
        let (inside, outside) = (poll(1), poll(2))
        let swiped = clock.now
        clock.now = swiped - 0.001
        try log.swipeAnswered(outside, key: "1", full: true)  // 600.001 s before the correction
        clock.now = swiped
        try log.swipeAnswered(inside, key: "1", full: true)  // 600 s before it
        clock.now = swiped + 600
        try log.corrected(itemId: outside.id)
        try log.corrected(itemId: inside.id)
        #expect(try log.records(since: epoch).map(\.corrected) == [false, true])
    }

    /// Only a full-swipe answer can be corrected: not a partial swipe's, an item screen's, or a read, and a later answer of
    /// another kind to the item does not take the correction from the full swipe before it.
    @Test func onlyAFullSwipeAnswerCanBeCorrected() throws {
        let log = try makeLog()
        let (partial, screen, read, item) = (poll(1), poll(2), poll(3), poll(4))
        try log.swipeAnswered(partial, key: "1", full: false)
        clock.advance(1)
        try answer(log, screen, seconds: 1)
        clock.advance(1)
        try leave(log, read, seconds: 1, outcome: "read")
        clock.advance(1)
        try log.swipeAnswered(item, key: "1", full: true)
        clock.advance(1)
        try log.swipeAnswered(item, key: "2", full: false)
        for id in [partial, screen, read, item].map(\.id) { try log.corrected(itemId: id) }
        #expect(try log.records(since: epoch).map(\.corrected) == [false, false, false, true, false])
    }

    /// An item nobody answered by a full swipe has nothing to correct, and asking is not an error.
    @Test func aCorrectionToAnItemWithNoFullSwipeAnswerChangesNothing() throws {
        let log = try makeLog()
        try log.corrected(itemId: "qna:ffffffffffff")
        try log.swipeAnswered(poll(1), key: "1", full: true)
        try log.corrected(itemId: "qna:ffffffffffff")
        #expect(try log.records(since: epoch).map(\.corrected) == [false])
    }

    // MARK: Reading the log

    /// The records come oldest opened first, whatever order the items were closed in, and `since` takes the one opened at that
    /// moment.
    @Test func recordsComeOldestOpenedFirstAndFromSince() throws {
        let log = try makeLog()
        let (a, b, c) = (poll(1), poll(2), poll(3))
        try log.opened(a)
        clock.advance(60)
        try log.opened(b)
        clock.advance(60)
        try log.opened(c)
        clock.advance(5)
        for item in [b, c, a] { try log.closed(item.id, outcome: "left", key: nil, path: nil) }
        let all = try log.records(since: epoch)
        #expect(all.map(\.itemId) == [a.id, b.id, c.id])
        #expect(try log.records(since: all[1].openedAt).map(\.itemId) == [b.id, c.id])
        #expect(try log.records(since: WireTime(millis: all[1].openedAt.millis + 1)).map(\.itemId) == [c.id])
        #expect(try log.records(since: WireTime(millis: all[2].openedAt.millis + 1)).isEmpty)
    }

    /// Records opened in the same millisecond keep the order they were written in, not the order of their ids.
    @Test func recordsOpenedAtTheSameMomentComeInTheOrderTheyWereWritten() throws {
        let log = try makeLog()
        let (first, second) = (poll(2), poll(1))
        try log.swipeAnswered(first, key: "1", full: false)
        try log.swipeAnswered(second, key: "1", full: false)
        #expect(try log.records(since: epoch).map(\.itemId) == [first.id, second.id])
    }

    // MARK: Today's answer times

    /// Today's times are those of the answers given from an item screen or the keyboard: not a swipe's, which opens no screen,
    /// not a read, skip or leave, even by the keyboard, and not an answer that names no path.
    @Test func todayTakesTheAnswersFromTheScreenAndTheKeyboardOnly() throws {
        let log = try makeLog()
        try answer(log, poll(1), seconds: 3)
        try answer(log, poll(2), seconds: 5, key: "2", path: .keyboard)
        try log.swipeAnswered(poll(3), key: "1", full: true)
        try log.swipeAnswered(poll(4), key: "1", full: false)
        for (n, outcome) in ["read", "skipped", "left"].enumerated() { try leave(log, poll(5 + n), seconds: 2, outcome: outcome) }
        try answer(log, poll(8), seconds: 4, path: nil)
        try log.opened(poll(9))
        clock.advance(2)
        try log.closed(poll(9).id, outcome: "read", key: nil, path: .keyboard)
        #expect(try log.todayAnswerDurationsMs(now: clock.now, timeZone: zone) == [3_000, 5_000])
        #expect(try makeLog().todayAnswerDurationsMs(now: clock.now, timeZone: zone) == [])
    }

    /// Los Angeles is on UTC-8: its Saturday 7 November runs from 08:00Z to 08:00Z the next day. A record belongs to the day it
    /// was opened in, both ends of the day included.
    @Test func todayIsTheLocalDayBothEndsIncluded() throws {
        let log = try makeLog()
        let moments: [(utc: String, ms: Double)] = [
            ("2026-11-08T07:59:59.999Z", 4),  // the last moment of today
            ("2026-11-07T08:00:00.000Z", 3),  // the first
            ("2026-11-07T07:59:59.999Z", 2),  // the last of yesterday
            ("2026-11-08T08:00:00.000Z", 1),  // the first of tomorrow
        ]
        for (n, moment) in moments.enumerated() {
            clock.now = at(moment.utc).date
            try answer(log, poll(n + 1), seconds: moment.ms / 1000)
        }
        clock.now = at("2026-11-07T22:20:05.000Z").date
        #expect(try log.todayAnswerDurationsMs(now: clock.now, timeZone: zone) == [3, 4])
    }

    /// The time zone decides which day an instant is in: 14:59:59.999Z is 06:59 on the 7th in Los Angeles and 23:59 on the 7th in
    /// Tokyo, where `now` is already the 8th.
    @Test func theTimeZoneDecidesTheDay() throws {
        let log = try makeLog()
        clock.now = at("2026-11-07T14:59:59.999Z").date
        try answer(log, poll(1), seconds: 0.001)
        clock.now = at("2026-11-07T21:40:00.000Z").date
        try answer(log, poll(2), seconds: 0.002)
        let now = at("2026-11-07T22:20:05.000Z").date
        #expect(try log.todayAnswerDurationsMs(now: now, timeZone: zone) == [1, 2])
        #expect(try log.todayAnswerDurationsMs(now: now, timeZone: TimeZone(identifier: "Asia/Tokyo")!) == [2])
    }

    /// The median and the counts must cover one day (ruling on Task 25's day, carried to Task 27): at every quarter hour of four
    /// days and the millisecond before it, a record counts for today exactly when an item that left the stream then counts in
    /// `History.todayLine`. The days include one of 25 hours, one of 23, and a zone at UTC+5:30.
    @Test func todayIsTheDayTheHistoryCounts() throws {
        let answered = fixture("qna:e1e2e3e4e5e6")
        let cases: [(zone: String, now: String, hours: Int)] = [
            ("America/Los_Angeles", "2026-11-07T22:20:05.000Z", 24),
            ("America/Los_Angeles", "2026-11-01T20:00:00.000Z", 25),  // the clocks go back at 02:00
            ("America/Los_Angeles", "2026-03-08T20:00:00.000Z", 23),  // and forward
            ("Asia/Kolkata", "2026-11-07T22:20:05.000Z", 24),
        ]
        for (name, nowText, hours) in cases {
            let zone = TimeZone(identifier: name)!, now = at(nowText).date
            let log = try makeLog()
            let firstQuarter = (now.timeIntervalSince1970 / 900).rounded(.down) * 900 - 2 * 86_400
            var counted = Set<Int>(), recorded = 0
            for step in 0...(4 * 96) {
                for early in [0.0, -0.001] {
                    let moment = Date(timeIntervalSince1970: firstQuarter + Double(step) * 900 + early)
                    let marker = recorded + 1_000
                    clock.now = moment
                    try answer(log, poll(), seconds: Double(marker) / 1000)
                    recorded += 1
                    var item = answered
                    item.reason = Reason(code: "answered", text: "answered", at: WireTime(date: moment))
                    if History.todayLine([item], answerDurationsMs: [], now: now, timeZone: zone).hasPrefix("Today: 1 handled") {
                        counted.insert(marker)
                    }
                }
            }
            let durations = try log.todayAnswerDurationsMs(now: now, timeZone: zone)
            #expect(Set(durations) == counted, "\(name) at \(nowText)")
            #expect(durations.count == 8 * hours, "\(name) at \(nowText): \(durations.count) of the \(recorded) moments")
        }
    }

    // MARK: The export

    /// The export holds the records opened in the last 30 days, which is as long as `Retention` keeps them, one opened exactly
    /// 30 days ago included, oldest first; `records(since:)` still reads the older ones.
    @Test func theExportIsTheLast30DaysOldestFirst() throws {
        let log = try makeLog()
        let now = clock.now, day: TimeInterval = 86_400
        let ages: [TimeInterval] = [31 * day, 30 * day + 0.001, 30 * day, 29 * day, 0]
        for (n, age) in ages.enumerated() {
            clock.now = now - age
            try log.swipeAnswered(poll(n + 1), key: "1", full: false)
        }
        clock.now = now
        let objects = try #require(JSONSerialization.jsonObject(with: log.export()) as? [[String: Any]])
        #expect(objects.map { $0["item_id"] as? String } == [poll(3).id, poll(4).id, poll(5).id])
        #expect(try log.records(since: epoch).count == 5)
    }

    /// The export is a JSON array of the records under `WireCoding`'s snake_case keys, which reads back as the same records.
    /// Every object has every key: a key or path a record lacks is `null`, so that whoever reads the file meets one shape
    /// (ruling on Task 27's export, Task 30b, where they were left out).
    @Test func theExportReadsBackAsTheRecordsInWireForm() throws {
        let log = try makeLog()
        try answer(log, poll(1), seconds: 2)
        try leave(log, poll(2), seconds: 1, outcome: "read")
        try log.swipeAnswered(poll(3), key: "1", full: true)
        let data = try log.export()
        #expect(try WireCoding.decoder.decode([TimingRecord].self, from: data) == log.records(since: epoch))
        let objects = try #require(JSONSerialization.jsonObject(with: data) as? [[String: Any]])
        let keys: Set<String> = [
            "item_id", "kind", "source", "risk", "opened_at", "active_ms", "max_scroll_percent", "outcome", "key", "path",
            "full_swipe", "corrected",
        ]
        #expect(objects.map { Set($0.keys) } == [keys, keys, keys])
        #expect(objects[1]["key"] is NSNull && objects[1]["path"] is NSNull)
        #expect(objects[0]["opened_at"] as? String == "2026-11-07T22:20:05.000Z" && objects[0]["active_ms"] as? Int == 2_000)
        #expect(objects[2]["full_swipe"] as? Bool == true && objects[2]["path"] as? String == "swipe")
    }

    /// A record kept without some of its keys, as by a build before a field was added, reads with each missing field at its
    /// default, so that one such row stops neither `records(since:)`, nor the export, nor the full-swipe rule (ruling on Task
    /// 27's decoding, Task 30b): no text, 0 for a number, `false` for a flag, the epoch for a time, and `nil` for a key or path.
    @Test func aRecordKeptWithoutSomeOfItsKeysReadsWithTheirDefaults() throws {
        let empty = try WireCoding.decoder.decode(TimingRecord.self, from: Data("{}".utf8))
        #expect(empty == TimingRecord(
            itemId: "", kind: "", source: "", risk: "", openedAt: epoch, activeMs: 0, maxScrollPercent: 0, outcome: "", key: nil,
            path: nil, fullSwipe: false, corrected: false))
        let directory = FileManager.default.temporaryDirectory.appending(path: "MeasureContractTests-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let log = try makeLog(try .open(at: directory, protector: Unprotected()))
        try log.swipeAnswered(poll(1), key: "1", full: true)
        let path = directory.appending(path: "inbox.sqlite").path(percentEncoded: false)
        let older = #"{"item_id": "qna:000000000002", "opened_at": "2026-11-07T22:20:05.000Z", "full_swipe": true}"#
        _ = try InboxStoreContractTests.sql(path, """
            INSERT INTO timing (itemId, openedAt, json) VALUES ('qna:000000000002', \(WireTime(date: clock.now).millis), '\(older)')
            """)
        let records = try log.records(since: epoch)
        #expect(records.map(\.itemId) == [poll(1).id, "qna:000000000002"])
        #expect(records[1].fullSwipe && records[1].outcome == "" && records[1].key == nil && !records[1].corrected)
        #expect(try JSONSerialization.jsonObject(with: log.export()) as? [[String: Any]] != nil)
        #expect(FullSwipeRule.enabled(.automatic, records: records))
    }

    /// `closed` refuses an outcome outside `answered`, `read`, `skipped` and `left`, so that a misspelt outcome cannot drop an
    /// answer from today's times: it throws, writes nothing and leaves the item open, whose close with a listed outcome then
    /// writes its record (ruling on Task 27's outcomes, Task 30b).
    @Test func closingRefusesAnOutcomeOutsideTheFour() throws {
        let log = try makeLog(), item = poll(1)
        try log.opened(item)
        clock.advance(2)
        for outcome in ["answerd", "Answered", "", "answered ", "dropped"] {
            #expect(throws: TimingLog.UnknownOutcome(outcome: outcome), "\(outcome)") {
                try log.closed(item.id, outcome: outcome, key: "1", path: .screen)
            }
        }
        #expect(try log.records(since: epoch).isEmpty)
        try log.closed(item.id, outcome: "answered", key: "1", path: .screen)
        #expect(try log.records(since: epoch).map(\.activeMs) == [2_000])
    }

    /// A log with nothing in it exports a file that still parses.
    @Test func anEmptyLogExportsAnEmptyArray() throws {
        #expect(String(decoding: try makeLog().export(), as: UTF8.self) == "[]")
    }

    // MARK: Through a store and from many tasks

    /// Protects nothing: the log's tests on disk do not look at the store's protection, which `InboxStoreContractTests` covers.
    struct Unprotected: FileProtector {
        func protect(directory: URL) throws {}
    }

    /// The records are in the store, so a log over the store opened again reads them, a correction included. An item still open
    /// when the first log went has left none.
    @Test func recordsOutliveTheLogAndAnItemLeftOpenLeavesNone() throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: "MeasureContractTests-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let written: [TimingRecord]
        do {
            let log = try makeLog(try .open(at: directory, protector: Unprotected()))
            try answer(log, poll(1), seconds: 4)
            try log.swipeAnswered(poll(2), key: "1", full: true)
            try log.corrected(itemId: poll(2).id)
            try log.opened(poll(3))
            written = try log.records(since: epoch)
        }
        let reopened = try makeLog(try .open(at: directory, protector: Unprotected()))
        #expect(written.map(\.corrected) == [false, true])
        #expect(try reopened.records(since: epoch) == written)
    }

    /// Any task may call the log, and no record is lost or doubled.
    @Test func manyTasksMayUseTheLogAtOnce() async throws {
        let log = TimingLog(store: try .inMemory(), now: { Date(timeIntervalSince1970: 1_794_090_005) })
        let items = (1...200).map { poll($0) }
        try await withThrowingTaskGroup(of: Void.self) { group in
            for worker in 0..<8 {
                let mine = items[(worker * 25)..<((worker + 1) * 25)]
                group.addTask {
                    for (n, item) in mine.enumerated() {
                        try log.opened(item)
                        try log.scrolled(item.id, percent: n * 4)
                        try log.paused()
                        try log.resumed()
                        try log.closed(item.id, outcome: "left", key: nil, path: nil)
                    }
                }
            }
            try await group.waitForAll()
        }
        let records = try log.records(since: epoch)
        #expect(records.count == 200 && Set(records.map(\.itemId)) == Set(items.map(\.id)))
    }

    // MARK: The settings

    /// The settings John has not changed are a hold of 3 s, which is 3,000 ms and 6,000 while VoiceOver runs, and the full swipe
    /// on automatic. The app changes each by assigning it.
    @Test func theSettingsStartAtThreeSecondsAndAutomatic() {
        #expect(Settings() == Settings(holdSeconds: 3, fullSwipe: .automatic))
        #expect(Settings().holdSeconds == 3 && Settings().fullSwipe == .automatic)
        #expect(HoldPolicy.holdMs(seconds: Settings().holdSeconds, voiceOver: false) == 3_000)
        #expect(HoldPolicy.holdMs(seconds: Settings().holdSeconds, voiceOver: true) == 6_000)
        var chosen = Settings()
        chosen.holdSeconds = 0
        chosen.fullSwipe = .off
        #expect(chosen == Settings(holdSeconds: 0, fullSwipe: .off) && chosen != Settings())
    }

    /// The settings are the hold, the full swipe, the time `.automatic` turned it off and the counts it turned it off on,
    /// under their snake_case keys, the full swipe as `on`, `off` or `automatic` and the time as a `WireTime`, the trip and
    /// its counts left out while there are none: nothing else, and no secret, is kept with them (ruling on Task 27's verdict,
    /// Task 30b; review 1 of Task 36).
    @Test func theSettingsAreTheHoldAndTheFullSwipeAndNothingElse() throws {
        let data = try WireCoding.encoder.encode(Settings(holdSeconds: 5, fullSwipe: .off))
        let object = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])
        #expect(Set(object.keys) == ["hold_seconds", "full_swipe"])
        #expect(object["hold_seconds"] as? Int == 5 && object["full_swipe"] as? String == "off")
        #expect(["on", "off", "automatic"].map { FullSwipeSetting(rawValue: $0) } == [.on, .off, .automatic])
        let tripped = Settings(holdSeconds: 3, fullSwipe: .automatic, fullSwipeTrippedAt: clock.now)
        let trippedObject = try #require(
            JSONSerialization.jsonObject(with: WireCoding.encoder.encode(tripped)) as? [String: Any])
        #expect(Set(trippedObject.keys) == ["hold_seconds", "full_swipe", "full_swipe_tripped_at"])
        #expect(trippedObject["full_swipe_tripped_at"] as? String == "2026-11-07T22:20:05.000Z")
        #expect(try WireCoding.decoder.decode(Settings.self, from: WireCoding.encoder.encode(tripped)) == tripped)
        let counted = Settings(
            holdSeconds: 3, fullSwipe: .automatic, fullSwipeTrippedAt: clock.now, fullSwipeTripCorrected: 2,
            fullSwipeTripAnswers: 60)
        let countedObject = try #require(
            JSONSerialization.jsonObject(with: WireCoding.encoder.encode(counted)) as? [String: Any])
        #expect(Set(countedObject.keys) == [
            "hold_seconds", "full_swipe", "full_swipe_tripped_at", "full_swipe_trip_corrected", "full_swipe_trip_answers",
        ])
        #expect(countedObject["full_swipe_trip_corrected"] as? Int == 2)
        #expect(countedObject["full_swipe_trip_answers"] as? Int == 60)
        #expect(try WireCoding.decoder.decode(Settings.self, from: WireCoding.encoder.encode(counted)) == counted)
    }

    /// A settings value kept without some of its keys, as by a build before a field was added, reads with each missing one at
    /// its default, so that John's settings survive a new field (ruling on Task 27's decoding, Task 30b).
    @Test func settingsKeptWithoutSomeOfTheirKeysReadWithTheirDefaults() throws {
        func read(_ json: String) throws -> Settings {
            try WireCoding.decoder.decode(Settings.self, from: Data(json.utf8))
        }
        #expect(try read(#"{"hold_seconds": 2, "full_swipe": "off"}"#) == Settings(holdSeconds: 2, fullSwipe: .off))
        #expect(try read(#"{"full_swipe": "on"}"#) == Settings(holdSeconds: 3, fullSwipe: .on))
        #expect(try read(#"{"hold_seconds": 0}"#) == Settings(holdSeconds: 0, fullSwipe: .automatic))
        #expect(try read("{}") == Settings())
        let tripOnly = try read(#"{"full_swipe_tripped_at": "2026-11-07T22:20:05.000Z"}"#)
        #expect(tripOnly.fullSwipeTrippedAt == clock.now)
        #expect(tripOnly.fullSwipeTripCorrected == nil && tripOnly.fullSwipeTripAnswers == nil, "a trip without its counts")
        #expect(try read(#"{"full_swipe_trip_corrected": 2, "full_swipe_trip_answers": 60}"#) == Settings(
            holdSeconds: 3, fullSwipe: .automatic, fullSwipeTripCorrected: 2, fullSwipeTripAnswers: 60))
        let store = try InboxStore.inMemory()
        try store.setMeta(.settings, try read(#"{"hold_seconds": 2, "full_swipe": "off"}"#))
        #expect(try store.meta(.settings, as: Settings.self) == Settings(holdSeconds: 2, fullSwipe: .off))
    }

    /// The setting under a recorded trip: `.automatic` stays off whatever the records say since, and `.on` and `.off` decide
    /// alone, so that the verdict lasts until John changes the setting (ruling on Task 27's verdict, Task 30b).
    @Test func aRecordedTripKeepsAutomaticOff() {
        let tripped = Settings(holdSeconds: 3, fullSwipe: .automatic, fullSwipeTrippedAt: clock.now)
        #expect(!FullSwipeRule.enabled(records: [], settings: tripped))
        #expect(!FullSwipeRule.enabled(records: answers(50, corrected: 0), settings: tripped))
        #expect(FullSwipeRule.enabled(records: [], settings: Settings()))
        #expect(!FullSwipeRule.enabled(records: answers(50, corrected: 2), settings: Settings()))
        var on = tripped
        on.fullSwipe = .on
        #expect(FullSwipeRule.enabled(records: answers(50, corrected: 50), settings: on))
        var off = Settings()
        off.fullSwipe = .off
        #expect(!FullSwipeRule.enabled(records: [], settings: off))
        #expect(Lines.fullSwipeTripped(n: 2, m: 60) == "Full swipe turned off: 2 of 60 corrected")
    }

    /// The settings are kept in the store's `settings` key, and every hold and every full swipe setting reads back.
    @Test func theSettingsAreKeptInTheStoresSettingsKey() throws {
        let store = try InboxStore.inMemory()
        #expect(try store.meta(.settings, as: Settings.self) == nil)
        for seconds in 0...5 {
            for setting in [FullSwipeSetting.on, .off, .automatic] {
                let chosen = Settings(holdSeconds: seconds, fullSwipe: setting)
                try store.setMeta(.settings, chosen)
                #expect(try store.meta(.settings, as: Settings.self) == chosen)
            }
        }
    }

    // MARK: The full-swipe rule

    /// `count` records of full-swipe answers, the first `corrected` of them corrected, or of answers given at an item screen when
    /// `fullSwipe` is `false`.
    func answers(_ count: Int, corrected: Int, fullSwipe: Bool = true) -> [TimingRecord] {
        (0..<count).map { n in
            TimingRecord(
                itemId: "qna:" + String(format: "%012x", n), kind: "poll", source: "menu", risk: "routine", openedAt: epoch,
                activeMs: 0, maxScrollPercent: 0, outcome: "answered", key: "1", path: fullSwipe ? "swipe" : "screen",
                fullSwipe: fullSwipe, corrected: n < corrected)
        }
    }

    /// Automatic judges from 50 answers on, and turns the full swipe off when more than 2% were corrected: exactly 2% leaves it
    /// on, at any size.
    @Test func automaticJudgesFromFiftyAnswersAndMoreThanTwoPercent() {
        let cases: [(answers: Int, corrected: Int, enabled: Bool)] = [
            (0, 0, true), (1, 1, true), (49, 49, true),
            (50, 0, true), (50, 1, true), (50, 2, false), (50, 50, false),
            (51, 1, true), (51, 2, false),
            (100, 2, true), (100, 3, false),
            (150, 3, true), (150, 4, false),
            (1000, 20, true), (1000, 21, false),
            (1001, 20, true), (1001, 21, false),
        ]
        for (count, corrected, enabled) in cases {
            #expect(
                FullSwipeRule.enabled(.automatic, records: answers(count, corrected: corrected)) == enabled,
                "\(corrected) of \(count)")
        }
    }

    /// Only full-swipe answers count, for or against: corrected answers given any other way neither make 50 nor tip the share,
    /// and answers given any other way do not dilute it.
    @Test func onlyAnswersByAFullSwipeCountForOrAgainstIt() {
        let corrected = answers(200, corrected: 200, fullSwipe: false)
        let uncorrected = answers(500, corrected: 0, fullSwipe: false)
        #expect(FullSwipeRule.enabled(.automatic, records: answers(49, corrected: 49) + corrected))
        #expect(FullSwipeRule.enabled(.automatic, records: answers(50, corrected: 1) + corrected))
        #expect(!FullSwipeRule.enabled(.automatic, records: answers(50, corrected: 2) + uncorrected))
    }

    /// `.on` and `.off` do not read the log.
    @Test func onAndOffDoNotReadTheLog() {
        #expect(FullSwipeRule.enabled(.on, records: answers(50, corrected: 50)) && FullSwipeRule.enabled(.on, records: []))
        #expect(!FullSwipeRule.enabled(.off, records: answers(100, corrected: 0)) && !FullSwipeRule.enabled(.off, records: []))
    }

    /// The rule on the log's own records: 50 full-swipe answers, and the second correction turns the full swipe off.
    @Test func theRuleReadsTheLogsOwnRecords() throws {
        let log = try makeLog()
        let items = (1...50).map { poll($0) }
        for item in items {
            try log.swipeAnswered(item, key: "1", full: true)
            clock.advance(1)
        }
        func enabled() throws -> Bool {
            FullSwipeRule.enabled(.automatic, records: try log.records(since: epoch))
        }
        #expect(try enabled())
        try log.corrected(itemId: items[0].id)
        #expect(try enabled())
        try log.corrected(itemId: items[1].id)
        #expect(try !enabled())
    }

    /// The rule's answer is what a row takes as `fullSwipeEnabled`, as `RowActions.make(item:local:fullSwipeEnabled:)` is built:
    /// at exactly 2% the routine poll's leading swipe still commits its recommended option, with one correction more it does
    /// not, `.on` and `.off` decide it alone, and an answer already on its way keeps the swipe off whatever the rule says.
    @Test func theRulesAnswerGovernsARowsLeadingFullSwipe() {
        let item = poll()
        func leadingFullSwipe(_ setting: FullSwipeSetting, corrected: Int, local: LocalState = LocalState()) -> Bool {
            let enabled = FullSwipeRule.enabled(setting, records: answers(50, corrected: corrected))
            return RowActions.make(item: item, local: local, fullSwipeEnabled: enabled).leadingFullSwipe
        }
        #expect(leadingFullSwipe(.automatic, corrected: 1) && !leadingFullSwipe(.automatic, corrected: 2))
        #expect(leadingFullSwipe(.on, corrected: 50) && !leadingFullSwipe(.off, corrected: 0))
        #expect(!leadingFullSwipe(.on, corrected: 0, local: LocalState(sending: [item.id])))
        #expect(!leadingFullSwipe(.on, corrected: 0, local: LocalState(queued: [item.id])))
    }
}
