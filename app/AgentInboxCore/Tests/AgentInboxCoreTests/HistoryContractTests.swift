import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The history's rules beyond `HistoryTests` (§5.4, §8.3, C1.4, C1.5, C3.3, C11.6): the local day an item belongs to and the
/// titles of the days, the order inside a day and between items that left together, each reason's place in the day's line and
/// its median, what the history offers by state and by a steward's decision, Recently Answered, the batch of notices, and the
/// history as the store reads it back.
///
/// It imports `AgentInboxCore` without `@testable`, so it compiles only against the public API, as the app does (PP-20).
@Suite struct HistoryContractTests {
    /// 2026-11-07T22:20:05Z, the clock the fixtures are read at: 14:20:05 on Saturday 7 November in Los Angeles, which has been
    /// on standard time (UTC-8) since the first of the month.
    let now = Date(timeIntervalSince1970: 1_794_090_005)
    let tz = TimeZone(identifier: "America/Los_Angeles")!
    let tokyo = TimeZone(identifier: "Asia/Tokyo")!

    // MARK: Helpers

    /// The id of the `n`th made-up item, in the router's form (C0.5).
    func id(_ n: Int) -> String {
        "qna:" + String(format: "%012x", n)
    }

    func date(_ utc: String) -> Date {
        WireTime(string: utc)!.date
    }

    /// The fixture's answered poll, which left the stream at 2026-11-07T21:40:00Z, as item `number`, made to have left it for
    /// `code` at `time` (UTC) instead, with `change` made to it.
    func left(_ code: String, at time: String, _ number: Int, change: (inout Item) -> Void = { _ in }) -> Item {
        var item = Fixtures.streamBasicItems().first { $0.id == "qna:e1e2e3e4e5e6" }!
        item.id = id(number)
        item.reason = Reason(code: code, text: code, at: WireTime(string: time)!)
        change(&item)
        return item
    }

    /// The days' ids, one list for each day.
    func ids(_ days: [HistoryDay]) -> [[String]] {
        days.map { $0.items.map(\.id) }
    }

    func todayLine(_ items: [Item], _ durations: [Int] = [], in zone: TimeZone? = nil) -> String {
        History.todayLine(items, answerDurationsMs: durations, now: now, timeZone: zone ?? tz)
    }

    // MARK: The days

    @Test func theFixtureHasOneItemInTheHistory() {
        let days = History.days(Fixtures.streamBasicItems(), now: now, timeZone: tz)
        #expect(days.map(\.title) == ["Today"] && ids(days) == [["qna:e1e2e3e4e5e6"]])
        #expect(days.first?.items.first?.reason?.text == "Answered 2 · 9 s")
        #expect(todayLine(Fixtures.streamBasicItems(), [9_000]) == "Today: 1 handled · 1 answered (median 9.0 s) · 0 elsewhere · 0 read")
    }

    @Test func aDayIsTheLocalDayBothEndsIncluded() {
        // Los Angeles is on UTC-8: its Saturday 7 November runs from 08:00Z to 08:00Z the next day.
        let items = [
            left("answered", at: "2026-11-08T07:59:59.999Z", 1),  // 23:59:59.999 on the 7th: the last moment of today
            left("answered", at: "2026-11-07T08:00:00.000Z", 2),  // 00:00:00.000 on the 7th: the first
            left("answered", at: "2026-11-07T07:59:59.999Z", 3),  // 23:59:59.999 on the 6th: the last of yesterday
            left("answered", at: "2026-11-06T08:00:00.000Z", 4),  // 00:00:00.000 on the 6th: its first
            left("answered", at: "2026-11-06T07:59:59.999Z", 5),  // 23:59:59.999 on the 5th
        ]
        let days = History.days(items, now: now, timeZone: tz)
        #expect(days.map(\.title) == ["Today", "Yesterday", "Thursday 5 November"])
        #expect(ids(days) == [[id(1), id(2)], [id(3), id(4)], [id(5)]])
    }

    @Test func theTimeZoneDecidesTheDays() {
        // 14:59:59.999Z is 06:59 on the 7th in Los Angeles, and 23:59 on the 7th in Tokyo, where `now` is already the 8th.
        let items = [left("answered", at: "2026-11-07T21:40:00.000Z", 1), left("answered", at: "2026-11-07T14:59:59.999Z", 2)]
        let inLosAngeles = History.days(items, now: now, timeZone: tz)
        #expect(inLosAngeles.map(\.title) == ["Today"] && ids(inLosAngeles) == [[id(1), id(2)]])
        let inTokyo = History.days(items, now: now, timeZone: tokyo)
        #expect(inTokyo.map(\.title) == ["Today", "Yesterday"] && ids(inTokyo) == [[id(1)], [id(2)]])
    }

    @Test func aDayOfTwentyFiveOrTwentyThreeHoursIsOneDay() {
        // The clocks in Los Angeles went back on Sunday 1 November: that day began at 07:00Z (00:00 PDT) and ended at 08:00Z on
        // the 2nd (00:00 PST), 25 hours on. `now` is 00:30 on the 2nd, and a day taken as 24 hours would put the first hour of
        // the 1st before yesterday.
        let fall = [
            left("answered", at: "2026-11-02T08:00:00.000Z", 1),  // 00:00 PST on the 2nd
            left("answered", at: "2026-11-02T07:30:00.000Z", 2),  // 23:30 PST on the 1st: its 25th hour
            left("answered", at: "2026-11-01T07:00:00.000Z", 3),  // 00:00 PDT on the 1st
            left("answered", at: "2026-11-01T06:59:59.999Z", 4),  // 23:59:59.999 PDT on 31 October
        ]
        let back = History.days(fall, now: date("2026-11-02T08:30:00.000Z"), timeZone: tz)
        #expect(back.map(\.title) == ["Today", "Yesterday", "Saturday 31 October"])
        #expect(ids(back) == [[id(1)], [id(2), id(3)], [id(4)]])

        // They went forward on Sunday 8 March: that day began at 08:00Z (00:00 PST) and ended at 07:00Z on the 9th (00:00 PDT),
        // 23 hours on. `now` is 00:30 on the 9th, and a day taken as 24 hours would make the 7th yesterday.
        let spring = [
            left("answered", at: "2026-03-09T07:00:00.000Z", 1),  // 00:00 PDT on the 9th
            left("answered", at: "2026-03-09T06:30:00.000Z", 2),  // 23:30 PDT on the 8th: its 23rd hour
            left("answered", at: "2026-03-08T08:00:00.000Z", 3),  // 00:00 PST on the 8th
            left("answered", at: "2026-03-08T07:59:59.999Z", 4),  // 23:59:59.999 PST on the 7th
        ]
        let forward = History.days(spring, now: date("2026-03-09T07:30:00.000Z"), timeZone: tz)
        #expect(forward.map(\.title) == ["Today", "Yesterday", "Saturday 7 March"])
        #expect(ids(forward) == [[id(1)], [id(2), id(3)], [id(4)]])
    }

    @Test func itemsComeNewestFirstThenByIdWhateverTheOrderGiven() {
        let a = left("answered", at: "2026-11-07T20:00:00.000Z", 5)
        let b = left("marked_read", at: "2026-11-07T21:00:00.000Z", 3)
        let c = left("noise", at: "2026-11-07T21:00:00.000Z", 2)  // the moment of `b`: by id, so before it
        let d = left("answered", at: "2026-11-07T21:00:00.001Z", 9)  // a millisecond later than both: first
        let e = left("answered", at: "2026-11-06T21:00:00.000Z", 1)  // yesterday, whatever its id
        for given in [[a, b, c, d, e], [e, d, c, b, a], [c, e, a, d, b]] {
            let days = History.days(given, now: now, timeZone: tz)
            #expect(days.map(\.title) == ["Today", "Yesterday"])
            #expect(ids(days) == [[id(9), id(2), id(3), id(5)], [id(1)]])
        }
    }

    @Test func anItemWithNoReasonHasNoDay() {
        let open = left("answered", at: "2026-11-07T21:00:00.000Z", 1) { $0.reason = nil; $0.state = .open }
        let gone = left("answered", at: "2026-11-07T21:30:00.000Z", 2)
        #expect(History.days([open], now: now, timeZone: tz).isEmpty && History.days([], now: now, timeZone: tz).isEmpty)
        #expect(ids(History.days([open, gone], now: now, timeZone: tz)) == [[id(2)]])
    }

    @Test func olderDaysAreTitledByWeekdayDayAndMonthInEnglish() {
        // No zero before a single digit, and no year.
        let items = [
            left("answered", at: "2026-11-04T20:00:00.000Z", 1),
            left("answered", at: "2026-10-25T20:00:00.000Z", 2),
            left("answered", at: "2026-03-01T20:00:00.000Z", 3),
            left("answered", at: "2025-12-25T20:00:00.000Z", 4),
        ]
        let days = History.days(items, now: now, timeZone: tz)
        #expect(days.map(\.title) == ["Wednesday 4 November", "Sunday 25 October", "Sunday 1 March", "Thursday 25 December"])
    }

    @Test func twoDaysWithOneTitleStayTwoDays() {
        // Saturday 7 November fell in 2020 as it does in 2026, so the title alone does not tell the days apart; each day's id,
        // its start in the zone given, does (ruling on Task 25's days, Task 25b).
        let items = [left("answered", at: "2026-11-07T20:00:00.000Z", 1), left("answered", at: "2020-11-07T20:00:00.000Z", 2)]
        let days = History.days(items, now: date("2026-11-10T20:00:00.000Z"), timeZone: tz)
        #expect(days.map(\.title) == ["Saturday 7 November", "Saturday 7 November"])
        #expect(ids(days) == [[id(1)], [id(2)]])
        #expect(days.map(\.id) == [date("2026-11-07T08:00:00.000Z"), date("2020-11-07T08:00:00.000Z")])
    }

    /// Each day's id is its start, midnight in the zone given, whatever the length of the day, so that the history's list keys
    /// on it and never on a title (ruling on Task 25's days, Task 25b).
    @Test func eachDayIsKnownByItsStart() {
        let items = [
            left("answered", at: "2026-11-07T21:40:00.000Z", 1), left("answered", at: "2026-11-06T21:40:00.000Z", 2),
            left("answered", at: "2026-11-01T07:30:00.000Z", 3),  // 23:30 PST on the 1st, the day of 25 hours, which began PDT
        ]
        let days = History.days(items, now: now, timeZone: tz)
        #expect(days.map(\.id) == [date("2026-11-07T08:00:00.000Z"), date("2026-11-06T08:00:00.000Z"), date("2026-11-01T07:00:00.000Z")])
        let inTokyo = History.days(items, now: now, timeZone: tokyo)
        #expect(inTokyo.map(\.id).first == date("2026-11-07T15:00:00.000Z"), "midnight on the 8th in Tokyo")
    }

    // MARK: The day so far

    @Test func everyReasonCodeHasItsOneBucket() {
        let none = "Today: 0 handled · 0 answered · 0 elsewhere · 0 read"
        let answered = "Today: 1 handled · 1 answered · 0 elsewhere · 0 read"
        let elsewhere = "Today: 1 handled · 0 answered · 1 elsewhere · 0 read"
        let read = "Today: 1 handled · 0 answered · 0 elsewhere · 1 read"
        let lines: [(code: String, line: String)] = [
            ("answered", answered), ("answered_text", answered), ("answered_chat", answered),
            ("answered_on_discord", elsewhere), ("answered_in_pane", elsewhere), ("superseded", elsewhere),
            ("question_gone", elsewhere), ("session_ended", elsewhere), ("resolved_in_session", elsewhere),
            ("default_applied", elsewhere), ("dropped", elsewhere), ("cleared", elsewhere),
            ("marked_read", read), ("noise", read), ("done_for_now", read),
            // The standing policy's answers are nobody's handling.
            ("policy", none),
            // Ruling on Task 25's counts (Task 25b): handled is the sum of its parts, so a code in no part counts nowhere: the
            // C1.5 codes of an item that left the stream on its way to an outcome, and one a later build adds, which this
            // row counted as handled before.
            ("not_sent_restart", none), ("uncertain", none), ("refused", none), ("not_applied", none),
            ("awaiting_confirmation", none), ("a_code_a_later_build_adds", none),
        ]
        for (code, line) in lines {
            #expect(todayLine([left(code, at: "2026-11-07T21:40:00.000Z", 1)]) == line, "\(code)")
        }
    }

    /// Ruling on Task 25's counts (Task 25b): handled is answered + elsewhere + read, as the design's example reads it
    /// (63 = 41 + 15 + 7); an item whose code is in no part is listed in its day and counted in none.
    @Test func handledIsTheSumOfItsParts() {
        let items = [
            left("answered", at: "2026-11-07T21:40:00.000Z", 1), left("answered_in_pane", at: "2026-11-07T21:30:00.000Z", 2),
            left("noise", at: "2026-11-07T21:20:00.000Z", 3), left("not_sent_restart", at: "2026-11-07T21:10:00.000Z", 4),
            left("policy", at: "2026-11-07T21:00:00.000Z", 5),
        ]
        #expect(todayLine(items) == "Today: 3 handled · 1 answered · 1 elsewhere · 1 read")
        #expect(ids(History.days(items, now: now, timeZone: tz)) == [[id(1), id(2), id(3), id(4), id(5)]])
    }

    @Test func onlyTheLocalDayCounts() {
        let items = [
            left("answered", at: "2026-11-08T07:59:59.999Z", 1),  // the last moment of Saturday in Los Angeles
            left("answered", at: "2026-11-07T08:00:00.000Z", 2),  // the first
            left("answered", at: "2026-11-07T07:59:59.999Z", 3),  // the last of Friday
            left("marked_read", at: "2026-11-08T08:00:00.000Z", 4),  // the first of Sunday: a clock that runs ahead
            left("answered", at: "2026-11-07T21:40:00.000Z", 5) { $0.reason = nil },  // no reason, no day
        ]
        #expect(todayLine(items) == "Today: 2 handled · 2 answered · 0 elsewhere · 0 read")
        // In Tokyo it is Sunday the 8th, which began at 15:00Z on the 7th.
        #expect(todayLine(items, in: tokyo) == "Today: 2 handled · 1 answered · 0 elsewhere · 1 read")
    }

    @Test func theDesignsOwnExampleOfTheLine() {
        var items: [Item] = []
        let elsewhere = ["answered_on_discord", "answered_in_pane", "superseded", "question_gone", "session_ended",
                         "resolved_in_session", "default_applied", "dropped", "cleared"]
        let read = ["marked_read", "noise", "done_for_now"]
        for n in 0..<41 { items.append(left("answered", at: "2026-11-07T18:00:00.000Z", n)) }
        for n in 0..<15 { items.append(left(elsewhere[n % elsewhere.count], at: "2026-11-07T19:00:00.000Z", 100 + n)) }
        for n in 0..<7 { items.append(left(read[n % read.count], at: "2026-11-07T20:00:00.000Z", 200 + n)) }
        // What does not count: the policy's answers, and yesterday's.
        for n in 0..<5 { items.append(left("policy", at: "2026-11-07T21:00:00.000Z", 300 + n)) }
        for n in 0..<4 { items.append(left("answered", at: "2026-11-06T21:00:00.000Z", 400 + n)) }
        #expect(todayLine(items, [9_000, 10_600])
                == "Today: 63 handled · 41 answered (median 9.8 s) · 15 elsewhere · 7 read")
    }

    @Test func theMedianIsOfTheDurationsInWholeMilliseconds() {
        // The durations are the device's own log, not read from the items, so the median shows with no item at all.
        let cases: [(durations: [Int], median: String)] = [
            ([9_000], "9.0"),
            ([9_000, 10_600], "9.8"),
            ([10_600, 9_000, 4_000], "9.0"),  // odd, and not in order
            ([3_000, 1_000, 2_000, 5_000, 4_000], "3.0"),
            ([4_000, 10_600, 9_000, 10_700], "9.8"),  // even: the mean of 9,000 and 10,600
            ([1_000, 1_000, 1_000, 100_000], "1.0"),  // an outlier moves nothing
            ([9_000, 10_699], "9.8"),  // 9,849.5 ms
            ([9_000, 10_700], "9.9"),  // 9,850 ms, which is half a tenth: up
            ([50], "0.1"), ([49], "0.0"), ([0], "0.0"),  // 50 ms is half a tenth: up
            ([125_000], "125.0"),
        ]
        for (durations, median) in cases {
            #expect(todayLine([], durations) == "Today: 0 handled · 0 answered (median \(median) s) · 0 elsewhere · 0 read", "\(durations)")
        }
        #expect(todayLine([], []) == "Today: 0 handled · 0 answered · 0 elsewhere · 0 read")
    }

    @Test func theLinesTheHistoryAdds() {
        #expect(Lines.today(handled: 63, answered: 41, medianSeconds: "9.8", elsewhere: 15, read: 7)
                == "Today: 63 handled · 41 answered (median 9.8 s) · 15 elsewhere · 7 read")
        #expect(Lines.today(handled: 0, answered: 0, medianSeconds: nil, elsewhere: 0, read: 0)
                == "Today: 0 handled · 0 answered · 0 elsewhere · 0 read")
        #expect(Lines.confirmUndoDecision("D-3") == "Confirm: undo decision D-3.")
        #expect(Lines.confirmUndoDecision("D-12") == "Confirm: undo decision D-12.")
        // C11.1's form with C11.6's effect, as hera gives it for a control sent as chat text.
        #expect(Lines.confirmUndoDecision("D-3") == Lines.confirmControl("undo decision D-3"))
        #expect(History.undoConfirmation("D-12") == "Confirm: undo decision D-12.")
    }

    // MARK: What each item offers

    @Test func theActionsFollowTheItemsState() {
        let cases: [(state: ItemState, code: String, actions: [HistoryAction])] = [
            (.markedRead, "marked_read", [.markUnread]),
            (.markedRead, "noise", [.markUnread]),
            // hera takes Mark unread only for a marked-read item (not_answerable otherwise), so the rest offer none: a cleared
            // notice resolved itself (§8.3), and a chat closed for now comes back when its agent writes.
            (.cleared, "cleared", []),
            (.doneForNow, "done_for_now", []),
            (.answeredOnDiscord, "answered_on_discord", []),
            (.resolvedElsewhere, "answered_in_pane", []),
            (.resolvedElsewhere, "superseded", []),
            (.defaulted, "default_applied", []),
            (.policy, "policy", []),
            (.open, "answered", []),
            (.held, "answered", []),
            (.sending, "answered", []),
            (.uncertain, "uncertain", []),
            (.refused, "refused", []),
            (.notApplied, "not_applied", []),
            (.awaitingConfirmation, "awaiting_confirmation", []),
            // A state this build does not know is not guessed at, whatever the reason says.
            (ItemState(rawValue: "archived"), "marked_read", []),
            (ItemState(rawValue: "archived"), "answered", []),
        ]
        for (state, code, actions) in cases {
            let item = left(code, at: "2026-11-07T21:40:00.000Z", 1) { $0.state = state }
            #expect(History.actions(for: item) == actions, "\(state.rawValue), reason \(code)")
        }
    }

    /// M7: the history offers Chat only where `EscapeAction` opens a chat, so that it never places a held Chat on a menu or
    /// a dialog that is gone: an answered item still carrying `router-chat` or `no-then-chat` offers none.
    @Test func theHistoryOffersChatOnlyWhereItOpensAChat() {
        let at = "2026-11-07T21:40:00.000Z"
        for (via, offered) in [(EscapeVia.routerChat, false), (.noThenChat, false), (.conductor, true), (.discussion, true)] {
            let item = left("answered", at: at, 1) { $0.escapes.chat = Escape(enabled: true, via: via, reason: nil) }
            #expect(History.actions(for: item) == (offered ? [.chat] : []), "\(via)")
        }
    }

    /// M8: Chat only where `EscapeAction` opens a chat for the item (`.openChat`, `.ownChat`), as the stream's row offers
    /// it; the fixture's answered poll has its Chat disabled, and each case here that offers Chat gives it one enabled
    /// via `conductor` (the inner `left`).
    @Test func anAnsweredItemOffersChatAndAStewardsDecisionItsUndo() {
        let at = "2026-11-07T21:40:00.000Z"
        #expect(self.left("answered", at: at, 1).escapes.chat?.enabled == false)
        #expect(History.actions(for: self.left("answered", at: at, 1)).isEmpty)
        #expect(History.actions(for: self.left("answered", at: at, 1) { $0.escapes.chat = nil }).isEmpty)
        let chat = Escape(enabled: true, via: .conductor, reason: nil)
        func left(_ code: String, at time: String, _ number: Int, change: (inout Item) -> Void = { _ in }) -> Item {
            self.left(code, at: time, number) {
                $0.escapes.chat = chat
                change(&$0)
            }
        }
        #expect(History.actions(for: left("answered", at: at, 1)) == [.chat])
        #expect(History.actions(for: left("answered_text", at: at, 2)) == [.chat])
        #expect(History.actions(for: left("answered", at: at, 3) { $0.answer = nil }) == [.chat])
        // Both the decision and the steward are needed, and the decision's undo needs no chat.
        #expect(History.actions(for: left("answered", at: at, 4) { $0.answer?.decision = "D-3" }) == [.chat])
        #expect(History.actions(for: left("answered", at: at, 5) { $0.asker.steward = "nix-steward" }) == [.chat])
        let both: (inout Item) -> Void = { $0.answer?.decision = "D-3"; $0.asker.steward = "nix-steward" }
        #expect(History.actions(for: self.left("answered", at: at, 9, change: both))
                == [.undoDecision(steward: "nix-steward", decision: "D-3")])
        #expect(History.actions(for: left("answered", at: at, 6, change: both))
                == [.chat, .undoDecision(steward: "nix-steward", decision: "D-3")])
        // The steward is the asker's, and a Positron item's withheld form keeps both.
        let other: (inout Item) -> Void = { both(&$0); $0.answer?.decision = "D-7"; $0.native.steward = "ingest-steward" }
        #expect(History.actions(for: left("answered", at: at, 7, change: other))
                == [.chat, .undoDecision(steward: "nix-steward", decision: "D-7")])
        let withheld = left("answered", at: at, 8, change: both).withheldForm()
        #expect(withheld.withheld && History.actions(for: withheld)
                == [.chat, .undoDecision(steward: "nix-steward", decision: "D-3")])
    }

    @Test func recentlyAnsweredKeepsJohnsOwnAnswersNewestFirst() {
        let items = [
            left("answered", at: "2026-11-07T21:40:00.000Z", 1),
            left("answered", at: "2026-11-07T21:40:00.000Z", 0),  // the moment of the first: by id, so before it
            left("answered_text", at: "2026-11-07T21:50:00.000Z", 2),
            left("answered", at: "2026-10-12T20:00:00.000Z", 7),  // weeks ago: still an answer, and last
            left("answered_on_discord", at: "2026-11-07T21:55:00.000Z", 3),
            left("answered_in_pane", at: "2026-11-07T21:56:00.000Z", 4),
            left("marked_read", at: "2026-11-07T21:57:00.000Z", 5),
            left("default_applied", at: "2026-11-07T21:58:00.000Z", 6),
            left("policy", at: "2026-11-07T21:59:00.000Z", 8),
            left("answered", at: "2026-11-07T22:00:00.000Z", 9) { $0.reason = nil },
        ]
        #expect(History.recentlyAnswered(items).map(\.id) == [id(2), id(0), id(1), id(7)])
        #expect(History.recentlyAnswered(items.reversed()).map(\.id) == [id(2), id(0), id(1), id(7)])
        #expect(History.recentlyAnswered(items).first == items[2] && History.recentlyAnswered([]).isEmpty)
    }

    // MARK: Notices

    @Test func aBatchTakesOneToTwoHundredNoticesAndNothingElse() {
        let notice = Fixtures.streamBasicItems().first { $0.kind == .notice }!
        func notices(_ count: Int) -> [Item] {
            (0..<count).map { number in
                var item = notice
                item.id = "page:" + String(format: "%032x", number)
                return item
            }
        }
        #expect(!NoticeActions.canBatch([]))
        #expect(NoticeActions.canBatch(notices(1)) && NoticeActions.canBatch(notices(199)) && NoticeActions.canBatch(notices(200)))
        #expect(!NoticeActions.canBatch(notices(201)))
        for kind in [ItemKind.poll, .yesno, .chat, ItemKind(rawValue: "survey")] {
            var other = notice
            other.kind = kind
            #expect(!NoticeActions.canBatch([other]), "\(kind.rawValue) alone")
            #expect(!NoticeActions.canBatch([other] + notices(3)), "\(kind.rawValue) first")
            #expect(!NoticeActions.canBatch(notices(3) + [other]), "\(kind.rawValue) last")
            #expect(!NoticeActions.canBatch(notices(3) + [other] + notices(3)), "\(kind.rawValue) between")
        }
        #expect(NoticeActions.next == "Next")
    }

    // MARK: The screens' words

    /// The words of the stream's Select and of the history's controls, which the views show through `Lines` (§5.4, §8.3).
    @Test func theHistoryAndBatchScreensOwnWordsReadAsWritten() {
        #expect(Lines.select == "Select")
        #expect(Lines.recentlyAnswered == "Recently Answered")
        #expect(Lines.markUnread == "Mark unread")
        #expect(Lines.undoDecision("D-3") == "Undo D-3")
        // The confirmation that comes before it is `History`'s.
        #expect(History.undoConfirmation("D-3") == "Confirm: undo decision D-3.")
    }

    /// `history-actions`, the fixture the history's UI tests run on: the answered poll of `stream-basic`, a steward's question
    /// answered with its decision `D-3`, a notice marked read, and a notice reported as noise the day before. Each offers what
    /// the history gives its state, so that a UI test can reach every action, and the day's line counts those of today.
    @Test func theHistoryActionsFixtureHasAnItemForEachActionTheHistoryOffers() throws {
        let items = try ["answered", "history-decision", "history-read", "history-noise"].map {
            try WireCoding.decoder.decode(Item.self, from: Fixtures.data($0))
        }
        #expect(items.map(\.id) == [
            "qna:e1e2e3e4e5e6", "stq:nix-steward:nix-3", "page:8899aabbccddeeff0011223344556677",
            "page:ccddeeff00112233445566778899aabb",
        ])
        // The answered poll's chat escape is disabled, so it offers no Chat (M8).
        #expect(items.map(History.actions(for:)) == [
            [], [.chat, .undoDecision(steward: "nix-steward", decision: "D-3")], [.markUnread], [.markUnread],
        ])
        let days = History.days(items, now: now, timeZone: tz)
        #expect(days.map(\.title) == ["Today", "Yesterday"] && ids(days).map(\.count) == [3, 1])
        #expect(
            days.flatMap(\.items).map { $0.reason?.text }
                == ["Answered 2 · 9 s", "Answered A · D-3", "Marked read", "Noise"])
        #expect(History.recentlyAnswered(items).map(\.id) == ["qna:e1e2e3e4e5e6", "stq:nix-steward:nix-3"])
        #expect(todayLine(items) == "Today: 3 handled · 2 answered · 0 elsewhere · 1 read")
        // None of the four is in the stream.
        #expect(items.allSatisfy { $0.stream == nil })
        // C5.1: a debug build stops at an item whose `display_digest` is not the digest it computes.
        #expect(items.allSatisfy { DisplayDigest.compute(for: $0) == $0.displayDigest })
    }

    // MARK: The types, and the store

    @Test func theTypesAreValuesTheAppCanBuild() {
        // The history's two value types are `Equatable` and `Sendable`, as the brief makes them: this holds by compiling,
        // without `@testable` (M52).
        let _: [any (Equatable & Sendable).Type] = [HistoryDay.self, HistoryAction.self]
        let item = left("answered", at: "2026-11-07T21:40:00.000Z", 1)
        let start = date("2026-11-07T08:00:00.000Z")
        let day = HistoryDay(id: start, title: "Today", items: [item])
        #expect(day.id == start && day.title == "Today" && day.items == [item] && day == HistoryDay(id: start, title: "Today", items: [item]))
        #expect(day != HistoryDay(id: start, title: "Yesterday", items: [item]) && day != HistoryDay(id: start, title: "Today", items: []))
        #expect(day != HistoryDay(id: date("2020-11-07T08:00:00.000Z"), title: "Today", items: [item]))
        #expect(HistoryAction.markUnread != .chat)
        #expect(HistoryAction.undoDecision(steward: "a", decision: "D-1") == .undoDecision(steward: "a", decision: "D-1"))
        #expect(HistoryAction.undoDecision(steward: "a", decision: "D-1") != .undoDecision(steward: "b", decision: "D-1"))
        #expect(HistoryAction.undoDecision(steward: "a", decision: "D-1") != .undoDecision(steward: "a", decision: "D-2"))
    }

    @Test func theStoresHistoryReadsAsTheDaysInItsOwnOrder() throws {
        let store = try InboxStore.inMemory()
        let stored = [
            left("answered", at: "2026-11-07T21:30:00.000Z", 1),
            left("marked_read", at: "2026-11-07T21:00:00.000Z", 2) { $0.state = .markedRead },
            left("noise", at: "2026-11-06T18:00:00.000Z", 3) { $0.state = .markedRead },
            left("cleared", at: "2026-11-04T18:00:00.000Z", 4) { $0.state = .cleared },
            left("policy", at: "2026-11-04T18:00:00.000Z", 5) { $0.state = .policy },
        ]
        try store.upsert(items: Fixtures.streamBasicItems() + stored)
        let history = try store.historyItems(since: WireTime(millis: 0))
        #expect(history.count == 6)

        let days = History.days(history, now: now, timeZone: tz)
        #expect(days.map(\.title) == ["Today", "Yesterday", "Wednesday 4 November"])
        #expect(ids(days) == [["qna:e1e2e3e4e5e6", id(1), id(2)], [id(3)], [id(4), id(5)]])
        // The history's order is the store's, however the items are given.
        #expect(days.flatMap(\.items).map(\.id) == history.map(\.id))
        #expect(History.days(history.reversed(), now: now, timeZone: tz) == days)

        #expect(todayLine(history, [9_000, 10_600]) == "Today: 3 handled · 2 answered (median 9.8 s) · 0 elsewhere · 1 read")
        #expect(History.recentlyAnswered(history).map(\.id) == ["qna:e1e2e3e4e5e6", id(1)])
        #expect(days[1].items.map(History.actions(for:)) == [[.markUnread]])
        #expect(days[2].items.map(History.actions(for:)) == [[], []])
    }
}
