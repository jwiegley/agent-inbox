import Foundation
import Testing
import AgentInboxCore
import AgentInboxFixtures

/// The item screen's text rules beyond `ItemTextTests`: how each source reads in the status line and what a missing tool, group
/// or q-id leaves out, how the first line follows the row, every shape of the default line and each boundary of the time left,
/// and each rule of the Markdown block reader, down to the lines it must keep byte for byte.
///
/// The app imports `AgentInboxCore` without `@testable` (PP-20), and so does this file: it compiles only while every type and
/// member it uses is `public`.
@Suite struct ItemTextContractTests {
    /// 2026-11-07T22:20:05Z, the clock the fixtures are read at; 14:20:05 in Los Angeles.
    let t0 = Date(timeIntervalSince1970: 1_794_090_005)
    let tz = TimeZone(identifier: "America/Los_Angeles")!
    let pollId = "qna:2b3b5c56de32", stewardId = "stq:ingest-steward:ingest-2", noticeId = "page:0123456789abcdef0123456789abcdef"

    // MARK: Helpers

    /// The fixture item `id` with `change` made to it. It traps on an id the fixture lacks, as the brief's own helper does.
    func item(_ id: String, _ change: (inout Item) -> Void = { _ in }) -> Item {
        var item = Fixtures.streamBasicItems().first { $0.id == id }!
        change(&item)
        return item
    }

    func header(_ item: Item, at now: Date? = nil, zone: TimeZone? = nil) -> HeaderLine {
        HeaderLines.make(item: item, now: now ?? t0, timeZone: zone ?? tz)
    }

    func defaultLine(_ item: Item, at now: Date? = nil, zone: TimeZone? = nil) -> String? {
        DefaultLine.make(item: item, now: now ?? t0, timeZone: zone ?? tz)
    }

    /// The moment `ms` milliseconds before the clock.
    func ago(ms: Int64) -> WireTime {
        WireTime(millis: WireTime(date: t0).millis - ms)
    }

    func time(_ text: String) -> WireTime {
        WireTime(string: text)!
    }

    /// The steward item's deadline, 2026-11-08T17:00:00Z.
    var deadline: WireTime { time("2026-11-08T17:00:00.000Z") }

    /// The clock `ms` milliseconds before that deadline; a negative `ms` is after it.
    func beforeDeadline(ms: Int64) -> Date {
        WireTime(millis: deadline.millis - ms).date
    }

    func utf8(_ text: String) -> [UInt8] {
        Array(text.utf8)
    }

    // MARK: The lines

    @Test func theLinesAreFixedTextWithPlaceholders() {
        #expect(Lines.waitingAt("menu", for: "11 min") == "Waiting at a menu for 11 min")
        #expect(Lines.waitingAt("permission dialog", for: "2 h") == "Waiting at a permission dialog for 2 h")
        #expect(Lines.waitingForYou(for: "48 min") == "Waiting for you for 48 min")
        #expect(Lines.toolName("claude") == "Claude" && Lines.toolName("codex") == "Codex" && Lines.toolName("pi") == "Pi")
        #expect(Lines.toolName("gemini") == "gemini" && Lines.toolName("Claude") == "Claude" && Lines.toolName("PI") == "PI")
        #expect(Lines.stewardQuestion("nix-4") == "Q nix-4")
        #expect(Lines.blocksItems(1) == "blocks 1 item" && Lines.blocksItems(2) == "blocks 2 items")
        #expect(Lines.blocksItems(11) == "blocks 11 items")
        #expect(Lines.since("11:20") == "since 11:20")
        #expect(Lines.contextMentions("push") == "Context mentions push")
        #expect(Lines.defaultBy("17:00Z", text: "hold") == "Default by 17:00Z: hold")
        #expect(Lines.defaultWithoutTime("hold") == "Default: hold")
        #expect(Lines.deadline("09:00") == "Deadline 09:00")
        #expect(Lines.noDeadline == "No deadline. The session waits.")
        #expect(Lines.dueIn("18 h 39 min") == "in 18 h 39 min" && Lines.dueNow == "due now")
    }

    // MARK: The first line

    @Test func theFirstLineOfEveryFixtureItem() {
        let table: [(id: String, first: String)] = [
            (pollId, "POLL · ares-pipeline · hera · 11m · q-2b3b5c"),
            ("qna:7d0e4b1c9a2f", "POLL ! · Positron item · hera · 10m · q-7d0e4b"),
            ("qna:4a5b6c7d8e9f", "YES/NO ! · ingest-worker-2 · andoria-08 · 8m · q-4a5b6c"),
            ("qna:9f3c0d1e2a4b", "YES/NO ! · ingest-worker-2 · andoria-08 · 6m · q-9f3c0d"),
            (stewardId, "POLL · ingest-steward · hera · 4m · ingest-2"),
            ("stq:nix-steward:nix-4", "POLL · nix-steward · hera · 2m · nix-4"),
            ("qna:c1c2c3c4c5c6", "POLL · clio-research · clio · 1h · q-c1c2c3"),
            (noticeId, "NOTICE · director · hera · 3h · p-012345"),
            ("chat:48d63b54-1793914207", "CHAT · ingest-worker-3 · hera · 48m · c-48d63b"),
            ("page:fedcba9876543210fedcba9876543210", "CHAT · mail-dev · hera · 31m · p-fedcba"),
            ("page:00112233445566778899aabbccddeeff", "NOTICE · clio-research · clio · 1h · p-001122"),
            ("qna:e1e2e3e4e5e6", "POLL · mail-dev · hera · 40m · q-e1e2e3"),
        ]
        for row in table {
            #expect(header(item(row.id)).first == row.first, "\(row.id)")
        }
    }

    @Test func theFirstLineTakesItsKindBangAndTitleFromTheRow() {
        let none = LocalState(sending: [], queued: [], notSent: [:], opened: [])
        for item in Fixtures.streamBasicItems() {
            let row = RowPresentation.make(item: item, local: none, now: t0, timeZone: tz)
            let parts = header(item).first.components(separatedBy: " · ")
            guard parts.count == 5 else {
                Issue.record("\(item.id) reads in \(parts.count) parts, not 5: \(parts)")
                continue
            }
            #expect(parts[0] == (row.bang ? "\(row.kindLabel) !" : row.kindLabel), "\(item.id)")
            #expect(parts[1] == row.title && parts[2] == row.host && parts[3] == row.age, "\(item.id)")
            #expect(parts[4] == Ids.shortId(item.id), "\(item.id)")
        }
    }

    @Test func aKindThisBuildDoesNotKnowIsUppercasedAsInTheRow() {
        #expect(header(item(pollId) { $0.kind = "survey" }).first.hasPrefix("SURVEY · ares-pipeline · hera"))
        #expect(header(item(pollId) { $0.kind = "x/y" }).first.hasPrefix("X/Y · "))
    }

    @Test func theBangIsAnyRiskButRoutineAnUnknownLevelIncluded() {
        #expect(header(item(pollId)).first.hasPrefix("POLL · "))
        #expect(header(item(pollId) { $0.risk.level = .risky }).first.hasPrefix("POLL ! · "))
        #expect(header(item(pollId) { $0.risk.level = .protected }).first.hasPrefix("POLL ! · "))
        #expect(header(item(pollId) { $0.risk.level = "critical" }).first.hasPrefix("POLL ! · "))
    }

    @Test func aNoticeOfTheGatewaysOwnReadsGatewayAsItsRowDoes() {
        let own = item(noticeId) {
            $0.asker.title = nil
            $0.asker.sessionId = nil
            $0.asker.tool = nil
            $0.asker.group = nil
        }
        #expect(header(own).first == "NOTICE · gateway · hera · 3h · p-012345")
        // The same title as the row gives it, so the two never disagree.
        let none = LocalState(sending: [], queued: [], notSent: [:], opened: [])
        #expect(RowPresentation.make(item: own, local: none, now: t0, timeZone: tz).title == "gateway")
    }

    @Test func aWithheldPositronItemReadsPositronItemWhateverTitleItStillHolds() {
        #expect(header(item("qna:7d0e4b1c9a2f")).first.contains(" · Positron item · "))
        #expect(header(item(pollId) { $0.withheld = true; $0.positron = true }).first.contains(" · Positron item · "))
        #expect(!header(item(pollId) { $0.withheld = true; $0.positron = true }).first.contains("ares-pipeline"))
        // F18 (amended: this pinned `Positron item` for any withheld item): a personal item retention cut to its withheld
        // form keeps its session's title, and the row, the header and the strip's lines agree.
        let cut = item(pollId) { $0.withheld = true; $0.positron = false }
        #expect(header(cut).first.contains(" · ares-pipeline · ") && !header(cut).first.contains("Positron item"))
    }

    @Test func theFirstLineKeepsEveryStringAsTheGatewaySentIt() {
        let title = "**ares** `x` [a](b) _c_\u{2028}e\u{301} 𝔸"
        let host = "clio \u{301}[x]"
        let line = header(item(pollId) {
            $0.asker.title = title
            $0.asker.host = host
        }).first
        #expect(utf8(line) == utf8("POLL · \(title) · \(host) · 11m · q-2b3b5c"))
    }

    @Test func theAgeIsTheRowsAndNeverNegative() {
        let table: [(since: WireTime, first: String)] = [
            (ago(ms: 59_999), "now"), (ago(ms: 60_000), "1m"), (ago(ms: 3_600_000), "1h"), (ago(ms: 172_800_000), "2d"),
            (ago(ms: -90_000_000), "now"),
        ]
        for row in table {
            #expect(header(item(pollId) { $0.since = row.since }).first == "POLL · ares-pipeline · hera · \(row.first) · q-2b3b5c")
        }
    }

    // MARK: The status line

    @Test func theStatusLineOfEverySourceAndKind() {
        let table: [(source: ItemSource, kind: ItemKind, status: String)] = [
            (.menu, .poll, "Waiting at a menu for 11 min · Claude · my-sessions"),
            (.review, .yesno, "Waiting at a review for 11 min · Claude · my-sessions"),
            (.goalDraft, .yesno, "Waiting at a goal draft for 11 min · Claude · my-sessions"),
            (.proseYesno, .yesno, "Waiting at a prompt for 11 min · Claude · my-sessions"),
            (.permission, .yesno, "Waiting at a permission dialog for 11 min · Claude · my-sessions"),
            (.discussion, .chat, "Waiting for you for 11 min"),
            (.conductor, .chat, "Waiting for you for 11 min"),
            (.page, .chat, "Waiting for you for 11 min"),
            (.page, .notice, "since 14:08"),
            (.pipeline, .notice, "since 14:08"),
            (.page, .poll, ""),
            (.page, "survey", ""),
            (.declared, .poll, "Waiting at a prompt for 11 min · Claude · my-sessions"),
            ("mystery", .poll, ""),
        ]
        for row in table {
            let status = header(item(pollId) {
                $0.source = row.source
                $0.kind = row.kind
            }).status
            #expect(status == row.status, "\(row.source.rawValue) \(row.kind.rawValue)")
        }
    }

    @Test func theStatusLineOfTheFixtureItems() {
        #expect(header(item(pollId)).status == "Waiting at a menu for 11 min · Claude · my-sessions")
        #expect(header(item("qna:7d0e4b1c9a2f")).status == "Waiting at a menu for 10 min · Claude · Positron")
        #expect(header(item("qna:4a5b6c7d8e9f")).status == "Waiting at a prompt for 8 min · Claude · my-sessions")
        #expect(header(item("qna:9f3c0d1e2a4b")).status == "Waiting at a permission dialog for 6 min · Claude · my-sessions")
        #expect(header(item(stewardId)).status == "Q ingest-2 · blocks 1 item")
        #expect(header(item("stq:nix-steward:nix-4")).status == "Q nix-4 · blocks 2 items")
        #expect(header(item(noticeId)).status == "since 11:20")
        #expect(header(item("page:00112233445566778899aabbccddeeff")).status == "since 13:10")
        #expect(header(item("chat:48d63b54-1793914207")).status == "Waiting for you for 48 min")
        #expect(header(item("page:fedcba9876543210fedcba9876543210")).status == "Waiting for you for 31 min")
    }

    @Test func aDialogsStatusLeavesOutAToolOrGroupThatIsMissingOrEmpty() {
        func status(_ tool: String?, _ group: String?) -> String {
            header(item(pollId) {
                $0.asker.tool = tool
                $0.asker.group = group
            }).status
        }
        #expect(status("claude", "my-sessions") == "Waiting at a menu for 11 min · Claude · my-sessions")
        #expect(status("codex", "my-sessions") == "Waiting at a menu for 11 min · Codex · my-sessions")
        #expect(status("pi", "my-sessions") == "Waiting at a menu for 11 min · Pi · my-sessions")
        #expect(status(nil, "my-sessions") == "Waiting at a menu for 11 min · my-sessions")
        #expect(status("claude", nil) == "Waiting at a menu for 11 min · Claude")
        #expect(status(nil, nil) == "Waiting at a menu for 11 min")
        #expect(status("", "") == "Waiting at a menu for 11 min")
        #expect(status("", "my-sessions") == "Waiting at a menu for 11 min · my-sessions")
        #expect(status("claude", "") == "Waiting at a menu for 11 min · Claude")
    }

    @Test func aToolThisBuildDoesNotKnowAndTheGroupAreShownAsTheyStand() {
        let group = "**my** `sessions` _x_\u{2028}e\u{301}"
        let status = header(item(pollId) {
            $0.asker.tool = "gemini"
            $0.asker.group = group
        }).status
        #expect(utf8(status) == utf8("Waiting at a menu for 11 min · gemini · \(group)"))
    }

    @Test func aStewardQuestionNamesItsQIdAndWhatItBlocks() {
        func status(blocks: Int?, qId: String? = "nix-4") -> String {
            header(item("stq:nix-steward:nix-4") {
                $0.blocking.blocks = blocks
                $0.native.qId = qId
            }).status
        }
        #expect(status(blocks: nil) == "Q nix-4")
        #expect(status(blocks: 0) == "Q nix-4")
        #expect(status(blocks: -1) == "Q nix-4")
        #expect(status(blocks: 1) == "Q nix-4 · blocks 1 item")
        #expect(status(blocks: 2) == "Q nix-4 · blocks 2 items")
        #expect(status(blocks: 12) == "Q nix-4 · blocks 12 items")
        // The id carries the q-id too, for an item whose `native` lacks it.
        #expect(status(blocks: 2, qId: nil) == "Q nix-4 · blocks 2 items")
        #expect(status(blocks: nil, qId: "nix-7") == "Q nix-7")
    }

    @Test func aStewardQuestionsStatusNamesNeitherToolNorGroup() {
        let steward = item("stq:nix-steward:nix-4")
        #expect(steward.asker.tool == "claude" && steward.asker.group == "conductor")
        #expect(!header(steward).status.contains("Claude") && !header(steward).status.contains("conductor"))
    }

    @Test func theTimeWaitedIsTheAgeInItsLongSpelling() {
        let table: [(ms: Int64, waited: String)] = [
            (-90_000_000, "0 min"), (0, "0 min"), (59_999, "0 min"), (60_000, "1 min"), (715_000, "11 min"),
            (3_599_999, "59 min"), (3_600_000, "1 h"), (86_399_999, "23 h"), (86_400_000, "1 d"), (172_800_000, "2 d"),
        ]
        for row in table {
            let status = header(item(pollId) { $0.since = ago(ms: row.ms) }).status
            #expect(status == "Waiting at a menu for \(row.waited) · Claude · my-sessions", "\(row.ms) ms")
            let chat = header(item("chat:48d63b54-1793914207") { $0.since = ago(ms: row.ms) }).status
            #expect(chat == "Waiting for you for \(row.waited)", "\(row.ms) ms")
        }
    }

    @Test func sinceIsAClockTimeOnA24HourClockInTheGivenZone() {
        let notice = item(noticeId) { $0.since = time("2026-11-07T19:20:00.000Z") }
        #expect(header(notice, zone: tz).status == "since 11:20")
        #expect(header(notice, zone: TimeZone(identifier: "UTC")!).status == "since 19:20")
        #expect(header(notice, zone: TimeZone(identifier: "Asia/Kolkata")!).status == "since 00:50")
        let afternoon = item(noticeId) { $0.since = time("2026-11-07T22:08:10.000Z") }
        #expect(header(afternoon, zone: tz).status == "since 14:08")
        let pipeline = item(noticeId) {
            $0.source = .pipeline
            $0.since = time("2026-11-07T08:05:59.999Z")
        }
        #expect(header(pipeline, zone: TimeZone(identifier: "UTC")!).status == "since 08:05")
    }

    @Test func theStatusKeepsToolAndGroupForAWithheldItem() {
        // F18: `Positron item` names a withheld Positron item only, so the withheld item here is one.
        let withheld = item(pollId) { $0.positron = true }.withheldForm()
        #expect(header(withheld).status == "Waiting at a menu for 11 min · Claude · my-sessions")
        #expect(header(withheld).first.contains(" · Positron item · "))
    }

    // MARK: The context mark

    @Test func theContextMarkNamesTheWordFoundOnlyInTheContext() {
        #expect(header(item(pollId)).contextMark == nil)
        #expect(header(item(pollId) { $0.risk.contextWord = "push" }).contextMark == "Context mentions push")
        #expect(header(item(pollId) { $0.risk.contextWord = "git push" }).contextMark == "Context mentions git push")
        #expect(header(item(pollId) { $0.risk.contextWord = "" }).contextMark == nil)
        let odd = "**push** `x`\u{2028}e\u{301}"
        let mark = header(item(pollId) { $0.risk.contextWord = odd }).contextMark
        #expect(mark.map { utf8($0) } == utf8("Context mentions \(odd)"))
    }

    @Test func aWithheldItemHasNoContextMark() {
        let marked = item(pollId) { $0.risk.contextWord = "push" }
        #expect(header(marked).contextMark == "Context mentions push")
        #expect(header(marked.withheldForm()).contextMark == nil)
    }

    // MARK: The value type

    @Test func theHeaderCanBeBuiltAndComparedOutsideTheModule() {
        let made = HeaderLine(first: "POLL · a · hera · 1m · q-000000", status: "since 11:20", contextMark: nil)
        #expect(made.first == "POLL · a · hera · 1m · q-000000" && made.status == "since 11:20" && made.contextMark == nil)
        #expect(made == HeaderLine(first: made.first, status: made.status, contextMark: nil))
        #expect(made != HeaderLine(first: made.first, status: made.status, contextMark: "Context mentions push"))
        #expect(made != HeaderLine(first: made.first, status: "", contextMark: nil))
        // `HeaderLine` is `Equatable` and `Sendable`, as the brief makes it: this holds by compiling, without `@testable`
        // (M52).
        let _: any (Equatable & Sendable).Type = HeaderLine.self
    }

    @Test func aHeaderIsTheSameWhenTheSameItemIsReadAgain() {
        for item in Fixtures.streamBasicItems() {
            #expect(header(item) == header(item), "\(item.id)")
        }
    }

    // MARK: The default line

    @Test func aDefaultReadsByItsOwnCellWithTheTimeLeft() {
        #expect(defaultLine(item(stewardId)) == "Default by 17:00Z: hold · in 18 h 39 min")
        #expect(defaultLine(item("stq:nix-steward:nix-4")) == "Default by 17:00Z: hold · in 18 h 39 min")
        #expect(defaultLine(item(stewardId), at: t0 + 86_400) == "Default by 17:00Z: hold · due now")
    }

    @Test func theTimeLeftIsWholeMinutesRoundedDownInHoursAndMinutes() {
        let table: [(ms: Int64, tail: String)] = [
            (1, "in 0 min"), (59_999, "in 0 min"), (60_000, "in 1 min"), (119_999, "in 1 min"), (120_000, "in 2 min"),
            (3_540_000, "in 59 min"), (3_599_999, "in 59 min"), (3_600_000, "in 1 h"), (3_659_999, "in 1 h"),
            (3_660_000, "in 1 h 1 min"), (5_400_000, "in 1 h 30 min"), (7_199_999, "in 1 h 59 min"), (7_200_000, "in 2 h"),
            (86_399_999, "in 23 h 59 min"), (86_400_000, "in 24 h"), (90_000_000, "in 25 h"), (176_400_000, "in 49 h"),
            (174_600_000, "in 48 h 30 min"), (259_200_000, "in 72 h"),
        ]
        for row in table {
            #expect(defaultLine(item(stewardId), at: beforeDeadline(ms: row.ms)) == "Default by 17:00Z: hold · \(row.tail)", "\(row.ms) ms")
        }
    }

    @Test func theDeadlineIsDueNowFromItsOwnMomentOn() {
        for ms: Int64 in [0, -1, -999, -60_000, -3_600_000, -86_400_000, -40 * 86_400_000] {
            #expect(defaultLine(item(stewardId), at: beforeDeadline(ms: ms)) == "Default by 17:00Z: hold · due now", "\(ms) ms")
        }
    }

    @Test func theTimeLeftComparesWholeMillisecondsWithTheClockRoundedToTheNearest() {
        // A clock between two milliseconds counts as the nearest one, as `WireTime(date:)` has it, so 123.9 is 124 and 123.1 is 123.
        for (now, millis) in [(Date(timeIntervalSince1970: 1_794_157_140.1239), Int64(1_794_157_140_124)),
                              (Date(timeIntervalSince1970: 1_794_157_140.1231), Int64(1_794_157_140_123))] {
            #expect(WireTime(date: now).millis == millis)
            func line(deadlineIn ms: Int64) -> String? {
                defaultLine(item(stewardId) { $0.deadline = WireTime(millis: millis + ms) }, at: now)
            }
            #expect(line(deadlineIn: 60_000) == "Default by 17:00Z: hold · in 1 min", "\(millis)")
            #expect(line(deadlineIn: 59_999) == "Default by 17:00Z: hold · in 0 min", "\(millis)")
            #expect(line(deadlineIn: 1) == "Default by 17:00Z: hold · in 0 min", "\(millis)")
            #expect(line(deadlineIn: 0) == "Default by 17:00Z: hold · due now", "\(millis)")
            #expect(line(deadlineIn: -1) == "Default by 17:00Z: hold · due now", "\(millis)")
        }
    }

    @Test func aDefaultWithoutItsOwnCellNamesTheDeadlineInTheZone() {
        let cellless = item(stewardId) { $0.defaultAction = ItemDefault(text: "hold", byText: nil) }
        #expect(defaultLine(cellless) == "Default by 09:00: hold · in 18 h 39 min")
        #expect(defaultLine(cellless, zone: TimeZone(identifier: "UTC")!) == "Default by 17:00: hold · in 18 h 39 min")
        #expect(defaultLine(cellless, zone: TimeZone(identifier: "Asia/Kolkata")!) == "Default by 22:30: hold · in 18 h 39 min")
        #expect(defaultLine(cellless, at: t0 + 86_400) == "Default by 09:00: hold · due now")
        // An empty cell names no time, so it is no cell.
        let empty = item(stewardId) { $0.defaultAction = ItemDefault(text: "hold", byText: "") }
        #expect(defaultLine(empty) == "Default by 09:00: hold · in 18 h 39 min")
    }

    @Test func aDefaultWhoseDeadlineIsOnlyItsOwnCellHasNoTimeLeftToCount() {
        let cell = item(stewardId) {
            $0.deadline = nil
            $0.defaultAction = ItemDefault(text: "hold", byText: "tomorrow, 5pm")
        }
        for now in [t0, t0 + 86_400, t0 + 40 * 86_400] {
            #expect(defaultLine(cell, at: now) == "Default by tomorrow, 5pm: hold")
        }
    }

    @Test func aDefaultWithNeitherCellNorDeadlineHasNoTimeToName() {
        for byText in [nil, ""] {
            let bare = item(stewardId) {
                $0.deadline = nil
                $0.defaultAction = ItemDefault(text: "hold", byText: byText)
            }
            #expect(defaultLine(bare) == "Default: hold")
            #expect(defaultLine(bare, at: t0 + 40 * 86_400) == "Default: hold")
        }
    }

    @Test func aDeadlineWithoutADefaultReadsDeadlineAndTheTimeLeft() {
        let alone = item(stewardId) { $0.defaultAction = nil }
        #expect(defaultLine(alone) == "Deadline 09:00 · in 18 h 39 min")
        #expect(defaultLine(alone, zone: TimeZone(identifier: "UTC")!) == "Deadline 17:00 · in 18 h 39 min")
        #expect(defaultLine(alone, at: beforeDeadline(ms: 3_660_000)) == "Deadline 09:00 · in 1 h 1 min")
        #expect(defaultLine(alone, at: beforeDeadline(ms: 59_000)) == "Deadline 09:00 · in 0 min")
        #expect(defaultLine(alone, at: beforeDeadline(ms: 0)) == "Deadline 09:00 · due now")
        #expect(defaultLine(alone, at: t0 + 86_400) == "Deadline 09:00 · due now")
    }

    @Test func withoutDefaultOrDeadlineTheSessionWaitsWhateverTheClock() {
        // M43: the withheld Positron item, qna:7d0e4b1c9a2f, was listed here; it shows no line (below).
        for id in [pollId, noticeId, "chat:48d63b54-1793914207", "qna:9f3c0d1e2a4b"] {
            for now in [t0, t0 + 86_400, Date(timeIntervalSince1970: 0)] {
                #expect(defaultLine(item(id), at: now) == "No deadline. The session waits.", "\(id)")
            }
        }
    }

    @Test func aWithheldItemKeepsItsDeadlineAndLosesItsDefault() {
        let withheld = item(stewardId).withheldForm()
        #expect(withheld.defaultAction == nil && withheld.deadline == deadline)
        #expect(defaultLine(withheld) == "Deadline 09:00 · in 18 h 39 min")
    }

    /// M43 (amended: this read `No deadline. The session waits.`): a withheld item's default is null because C1.6 withholds
    /// it, not because it has none, so with no deadline it shows no default line at all, whatever the clock; with a deadline
    /// it reads the deadline, above.
    @Test func aWithheldItemWithNoDeadlineShowsNoDefaultLine() {
        for now in [t0, t0 + 86_400, Date(timeIntervalSince1970: 0)] {
            #expect(defaultLine(item("qna:7d0e4b1c9a2f"), at: now) == nil)
            #expect(defaultLine(item(pollId).withheldForm(), at: now) == nil)
        }
    }

    @Test func theDefaultsWordsAndItsCellAreShownAsTheGatewaySentThem() {
        let words = "**hold** `x` [a](b) _c_\u{2028}e\u{301} 𝔸"
        let cell = "17:00Z (≈ **noon**)\u{301}"
        let odd = item(stewardId) { $0.defaultAction = ItemDefault(text: words, byText: cell) }
        #expect(utf8(defaultLine(odd) ?? "") == utf8("Default by \(cell): \(words) · in 18 h 39 min"))
    }

    // MARK: Markdown blocks: what the reader leaves as it was

    func blocks(_ text: String) -> [MarkdownBlock] {
        MarkdownBlocks.parse(text)
    }

    /// Each case reads as its blocks, and a failure names the text.
    func expectBlocks(_ cases: [(String, [MarkdownBlock])], sourceLocation: SourceLocation = #_sourceLocation) {
        for (text, expected) in cases {
            #expect(blocks(text) == expected, "\(text.debugDescription)", sourceLocation: sourceLocation)
        }
    }

    @Test func aBlockIsEquatableAndSendable() {
        // `MarkdownBlock` is `Equatable` and `Sendable`, as the brief makes it: this holds by compiling, without `@testable`
        // (M52).
        let _: any (Equatable & Sendable).Type = MarkdownBlock.self
        #expect(MarkdownBlock.rule == .rule && MarkdownBlock.paragraph("a") != .paragraph("b"))
        #expect(MarkdownBlock.heading(level: 1, text: "a") != .heading(level: 2, text: "a"))
        #expect(MarkdownBlock.bullet("a") != .quote("a") && MarkdownBlock.code("a") != .paragraph("a"))
    }

    @Test func nothingWrittenIsNoBlocks() {
        expectBlocks([("", []), ("\n", []), ("\n\n\n", []), ("   ", []), ("  \n\t\n \t ", [])])
    }

    @Test func linesJoinWithLFInAParagraphAndBlankLinesEndIt() {
        expectBlocks([
            ("hello", [.paragraph("hello")]),
            ("a\nb", [.paragraph("a\nb")]),
            ("a\nb\nc\n", [.paragraph("a\nb\nc")]),
            ("a\n\nb", [.paragraph("a"), .paragraph("b")]),
            ("a\n\n\n\nb", [.paragraph("a"), .paragraph("b")]),
            ("\n\na\n\nb\n\n", [.paragraph("a"), .paragraph("b")]),
            ("a\n   \nb", [.paragraph("a"), .paragraph("b")]),
            ("a\n\t\nb", [.paragraph("a"), .paragraph("b")]),
        ])
    }

    @Test func aParagraphKeepsTheWhitespaceOfItsLines() {
        expectBlocks([
            ("  indented  \n\ttabbed\t", [.paragraph("  indented  \n\ttabbed\t")]),
            ("hard  \nbreak", [.paragraph("hard  \nbreak")]),
            ("   first line indented", [.paragraph("   first line indented")]),
        ])
    }

    @Test func aHeadingIsOneToSixHashesAndASpace() {
        expectBlocks([
            ("# One", [.heading(level: 1, text: "One")]),
            ("## Two", [.heading(level: 2, text: "Two")]),
            ("### Three", [.heading(level: 3, text: "Three")]),
            ("#### Four", [.heading(level: 4, text: "Four")]),
            ("##### Five", [.heading(level: 5, text: "Five")]),
            ("###### Six", [.heading(level: 6, text: "Six")]),
            ("####### Seven", [.paragraph("####### Seven")]),
            ("#NoSpace", [.paragraph("#NoSpace")]),
            ("##NoSpace", [.paragraph("##NoSpace")]),
            ("#", [.paragraph("#")]),
            ("#\u{A0}NoBreakingSpace", [.paragraph("#\u{A0}NoBreakingSpace")]),
            (" # Indented", [.paragraph(" # Indented")]),
        ])
    }

    @Test func aHeadingDropsItsMarkAndTheSpacesAfterItAndNothingElse() {
        expectBlocks([
            ("#  Spaced", [.heading(level: 1, text: "Spaced")]),
            ("#\tTabbed", [.heading(level: 1, text: "Tabbed")]),
            ("# Trailing  ", [.heading(level: 1, text: "Trailing  ")]),
            ("## Mixed **bold** `code` [a](b)", [.heading(level: 2, text: "Mixed **bold** `code` [a](b)")]),
            ("# Closed #", [.heading(level: 1, text: "Closed #")]),
            ("# # Two marks", [.heading(level: 1, text: "# Two marks")]),
        ])
    }

    @Test func aHeadingEndsAParagraphAndAParagraphMayFollowIt() {
        expectBlocks([
            ("text\n# Head\nmore", [.paragraph("text"), .heading(level: 1, text: "Head"), .paragraph("more")]),
            ("# A\n# B", [.heading(level: 1, text: "A"), .heading(level: 1, text: "B")]),
            ("- item\n## Head", [.bullet("item"), .heading(level: 2, text: "Head")]),
            ("> quote\n## Head", [.quote("quote"), .heading(level: 2, text: "Head")]),
        ])
    }

    @Test func aBulletIsADashOrAStarAndASpaceOrANumberAndADotAndASpace() {
        expectBlocks([
            ("- one", [.bullet("one")]),
            ("* one", [.bullet("one")]),
            ("1. one", [.bullet("1. one")]),
            ("12. twelve", [.bullet("12. twelve")]),
            ("0. zero", [.bullet("0. zero")]),
            ("- a\n- b\n* c\n1. d\n2. e", [.bullet("a"), .bullet("b"), .bullet("c"), .bullet("1. d"), .bullet("2. e")]),
            ("- a\n\n- b", [.bullet("a"), .bullet("b")]),
        ])
    }

    @Test func aMarkWithoutItsSpaceIsText() {
        expectBlocks([
            ("-one", [.paragraph("-one")]),
            ("*one", [.paragraph("*one")]),
            ("-5 degrees", [.paragraph("-5 degrees")]),
            ("1.5 million", [.paragraph("1.5 million")]),
            ("1.one", [.paragraph("1.one")]),
            ("1) one", [.paragraph("1) one")]),
            ("1 one", [.paragraph("1 one")]),
            ("+ one", [.paragraph("+ one")]),
            (". one", [.paragraph(". one")]),
            ("-", [.paragraph("-")]),
            ("*", [.paragraph("*")]),
            ("1.", [.paragraph("1.")]),
            ("**bold** text", [.paragraph("**bold** text")]),
            ("-\u{A0}one", [.paragraph("-\u{A0}one")]),
            ("١. one", [.paragraph("١. one")]),
            ("１. one", [.paragraph("１. one")]),
        ])
    }

    @Test func aBulletDropsItsMarkAndTheSpacesAfterItButANumberedOneKeepsItsLine() {
        expectBlocks([
            ("-   spaced", [.bullet("spaced")]),
            ("*\ttabbed", [.bullet("tabbed")]),
            ("1.   spaced", [.bullet("1.   spaced")]),
            ("- **bold** and `code` and [a](b)", [.bullet("**bold** and `code` and [a](b)")]),
            ("- trailing  ", [.bullet("trailing  ")]),
            ("- - nested", [.bullet("- nested")]),
        ])
    }

    @Test func aBulletTakesTheLinesThatFollowItsFirstUntilABlankLine() {
        expectBlocks([
            ("- a\n  continued\n- b", [.bullet("a\n  continued"), .bullet("b")]),
            ("1. a\n   continued\n2. b", [.bullet("1. a\n   continued"), .bullet("2. b")]),
            ("- item\ntext", [.bullet("item\ntext")]),
            ("- item\n\ntext", [.bullet("item"), .paragraph("text")]),
            ("- parent\n  - child\n  - child 2\n- next", [.bullet("parent\n  - child\n  - child 2"), .bullet("next")]),
            ("para\n- item", [.paragraph("para"), .bullet("item")]),
            ("para\n1. item", [.paragraph("para"), .bullet("1. item")]),
        ])
    }

    @Test func aMarkIsReadOnlyFromTheFirstCharacterOfALine() {
        expectBlocks([
            ("  - indented", [.paragraph("  - indented")]),
            ("  # indented", [.paragraph("  # indented")]),
            ("  > indented", [.paragraph("  > indented")]),
            ("  1. indented", [.paragraph("  1. indented")]),
            ("  ---", [.paragraph("  ---")]),
            ("\t- tabbed", [.paragraph("\t- tabbed")]),
        ])
    }

    @Test func aQuoteIsAGreaterThanSignAndOneSpaceIfThereIsOne() {
        expectBlocks([
            ("> quoted", [.quote("quoted")]),
            (">quoted", [.quote("quoted")]),
            (">  two spaces", [.quote(" two spaces")]),
            (">\tTab", [.quote("\tTab")]),
            ("> **bold** `code`", [.quote("**bold** `code`")]),
            (">> deeper", [.quote("> deeper")]),
            ("> # not a heading", [.quote("# not a heading")]),
            ("> - not a bullet", [.quote("- not a bullet")]),
            ("> ", [.quote("")]),
            (">", [.quote("")]),
        ])
    }

    @Test func consecutiveQuoteLinesAreOneQuoteJoinedWithLF() {
        expectBlocks([
            ("> a\n> b", [.quote("a\nb")]),
            ("> a\n>\n> b", [.quote("a\n\nb")]),
            ("> a\n> b\n> c", [.quote("a\nb\nc")]),
            ("> a\n\n> b", [.quote("a"), .quote("b")]),
            ("> a\nlazy", [.quote("a\nlazy")]),
            ("> a\nlazy\n> b", [.quote("a\nlazy\nb")]),
            ("para\n> q", [.paragraph("para"), .quote("q")]),
            ("> q\n- b", [.quote("q"), .bullet("b")]),
            ("- b\n> q", [.bullet("b"), .quote("q")]),
            ("> q\n---", [.quote("q"), .rule]),
        ])
    }

    @Test func aRuleIsThreeOrMoreDashesOrStarsAloneOnItsLine() {
        expectBlocks([
            ("---", [.rule]),
            ("***", [.rule]),
            ("----", [.rule]),
            ("*****", [.rule]),
            ("---   ", [.rule]),
            ("***\t", [.rule]),
            ("--", [.paragraph("--")]),
            ("**", [.paragraph("**")]),
            ("--- text", [.paragraph("--- text")]),
            ("***bold***", [.paragraph("***bold***")]),
            ("-*-", [.paragraph("-*-")]),
            ("___", [.paragraph("___")]),
            ("===", [.paragraph("===")]),
            ("---a", [.paragraph("---a")]),
        ])
    }

    @Test func aRuleEndsTheBlockBeforeItAndIsNeverASetextUnderline() {
        expectBlocks([
            ("text\n---", [.paragraph("text"), .rule]),
            ("---\ntext", [.rule, .paragraph("text")]),
            ("- a\n---\n- b", [.bullet("a"), .rule, .bullet("b")]),
            ("a\n***\nb", [.paragraph("a"), .rule, .paragraph("b")]),
            ("---\n---", [.rule, .rule]),
        ])
    }

    // MARK: Markdown blocks: fenced code

    @Test func fencedCodeIsKeptVerbatimWithoutItsFences() {
        expectBlocks([
            ("```\ncode\n```", [.code("code")]),
            ("```swift\nlet x = 1\n```", [.code("let x = 1")]),
            ("```swift title=\"x\"\nlet x = 1\n```", [.code("let x = 1")]),
            ("```\none\ntwo\nthree\n```", [.code("one\ntwo\nthree")]),
            ("```\n```", [.code("")]),
            ("```\n\n```", [.code("")]),
            ("```\n\n\n```", [.code("\n")]),
            ("```\na\n\nb\n```", [.code("a\n\nb")]),
        ])
    }

    @Test func noLineOfCodeIsReadAsMarkdown() {
        let inside = "# not a heading\n- not a bullet\n1. not a number\n> not a quote\n---\n***\n\nblank above\n**bold** `x`"
        expectBlocks([
            ("```\n\(inside)\n```", [.code(inside)]),
            ("~~~\n\(inside)\n~~~", [.code(inside)]),
        ])
    }

    @Test func codeKeepsItsIndentationAndTrailingSpaces() {
        expectBlocks([
            ("```\n  indented\n\ttabbed\t\ntrailing  \n```", [.code("  indented\n\ttabbed\t\ntrailing  ")]),
            ("   ```\n   code\n   ```", [.code("   code")]),
            ("\t```\n\tcode\n\t```", [.code("\tcode")]),
        ])
    }

    @Test func aFenceLeftOpenRunsToTheEndOfTheText() {
        expectBlocks([
            ("```", [.code("")]),
            ("```\n", [.code("")]),
            ("```\nunterminated\nstill code", [.code("unterminated\nstill code")]),
            ("```\nunterminated\n", [.code("unterminated")]),
            ("```\nunterminated\n\n", [.code("unterminated\n")]),
            ("text\n```swift\nlet x = 1", [.paragraph("text"), .code("let x = 1")]),
            ("```\n# heading\n\nlast", [.code("# heading\n\nlast")]),
        ])
    }

    @Test func aFenceClosesOnlyOnItsOwnCharacterAtLeastAsLongAndAlone() {
        expectBlocks([
            ("````\n```\ninner\n```\n````", [.code("```\ninner\n```")]),
            ("```\n````\nafter", [.code(""), .paragraph("after")]),
            ("~~~\n```\nstill code\n```\n~~~", [.code("```\nstill code\n```")]),
            ("```\ncode\n~~~\n```", [.code("code\n~~~")]),
            ("```\ncode\n``\n```", [.code("code\n``")]),
            ("```\ncode\n``` trailing\n```", [.code("code\n``` trailing")]),
            ("```\ncode\n```swift\n```", [.code("code\n```swift")]),
            ("```\ncode\n```   \nafter", [.code("code"), .paragraph("after")]),
            ("```\ncode\n   ```\nafter", [.code("code"), .paragraph("after")]),
            ("```\ncode\n`````\nafter", [.code("code"), .paragraph("after")]),
            ("~~~~\ncode\n~~~\n~~~~", [.code("code\n~~~")]),
        ])
    }

    @Test func threeBackticksWithBackticksAfterThemAreInlineCodeNotAFence() {
        expectBlocks([
            ("```not closed``` inline", [.paragraph("```not closed``` inline")]),
            ("``\nx\n``", [.paragraph("``\nx\n``")]),
            ("`one`", [.paragraph("`one`")]),
            ("~~", [.paragraph("~~")]),
            ("~~~ has ` and ~ in it\ncode\n~~~", [.code("code")]),
        ])
    }

    @Test func aFenceEndsTheBlockBeforeItAndTheNextBlockNeedsNoBlankLine() {
        expectBlocks([
            ("text\n```\ncode\n```\nmore", [.paragraph("text"), .code("code"), .paragraph("more")]),
            ("- item\n```\ncode\n```\n- next", [.bullet("item"), .code("code"), .bullet("next")]),
            ("> quote\n```\ncode\n```\n> again", [.quote("quote"), .code("code"), .quote("again")]),
            ("```\na\n```\n```\nb\n```", [.code("a"), .code("b")]),
            ("```\ncode\n```\n# Head", [.code("code"), .heading(level: 1, text: "Head")]),
            ("```\ncode\n```\n---", [.code("code"), .rule]),
        ])
    }

    @Test func aFenceInsideAListItemIsCodeWithItsIndentation() {
        expectBlocks([
            ("1. Run:\n   ```bash\n   make test\n   ```\n2. Done", [.bullet("1. Run:"), .code("   make test"), .bullet("2. Done")]),
            ("- item\n  ```\n  x\n  ```\n- next", [.bullet("item"), .code("  x"), .bullet("next")]),
        ])
    }

    // MARK: Markdown blocks: the text itself

    @Test func lineSeparatorsOtherThanLFAreNotLineEndings() {
        let text = "a\u{2028}b\u{2029}c\u{85}d\u{0B}e\u{0C}f"
        expectBlocks([
            (text, [.paragraph(text)]),
            ("# \(text)", [.heading(level: 1, text: text)]),
            ("- \(text)", [.bullet(text)]),
            ("> \(text)", [.quote(text)]),
            ("```\n\(text)\n```", [.code(text)]),
        ])
    }

    @Test func aMarkIsReadByCodePointNotByGraphemeCluster() {
        // A combining mark after the space joins it into one `Character`, which is not a space: read as scalars it still is.
        expectBlocks([
            ("- \u{301}x", [.bullet("\u{301}x")]),
            ("# \u{301}x", [.heading(level: 1, text: "\u{301}x")]),
            ("1. \u{301}x", [.bullet("1. \u{301}x")]),
        ])
    }

    /// The text of a block as UTF-8, since `String`'s `==` also holds for canonically equivalent spellings.
    func bytes(_ block: MarkdownBlock) -> [UInt8] {
        switch block {
        case .paragraph(let text), .code(let text), .bullet(let text), .quote(let text), .heading(_, let text): utf8(text)
        case .rule: []
        case .table(let header, let rows): utf8(([header] + rows).joined().joined())
        }
    }

    @Test func everyCodePointOfATextSurvivesInOneOfItsBlocks() {
        let text = "# Plan 𝔸\nCafé e\u{301} \u{2028} **x**\n\n- ünï · one\n1. two 🎉\n> quoted ≈\n\n```swift\nlet s = \"é\"\n```\n---\n日本語"
        let parsed = blocks(text)
        #expect(parsed == [
            .heading(level: 1, text: "Plan 𝔸"), .paragraph("Café e\u{301} \u{2028} **x**"), .bullet("ünï · one"), .bullet("1. two 🎉"),
            .quote("quoted ≈"), .code("let s = \"é\""), .rule, .paragraph("日本語"),
        ])
        #expect(parsed.map(bytes) == [
            utf8("Plan 𝔸"), utf8("Café e\u{301} \u{2028} **x**"), utf8("ünï · one"), utf8("1. two 🎉"), utf8("quoted ≈"),
            utf8("let s = \"é\""), [], utf8("日本語"),
        ])
    }

    // MARK: Markdown blocks: any text

    /// Every text of up to `length` pieces taken from `pieces`, the empty one included.
    func strings(over pieces: [String], upTo length: Int) -> [String] {
        var all = [""]
        var layer = [""]
        for _ in 0..<length {
            layer = layer.flatMap { prefix in pieces.map { prefix + $0 } }
            all += layer
        }
        return all
    }

    @Test func noTextOverTheMarkAlphabetLosesAContentCharacterOrBreaksABlock() {
        // `a` is no mark of any block and the alphabet has no fence, so each `a` is content that must be in a block.
        for text in strings(over: [" ", "#", "-", "*", ">", "1", ".", "a", "\n"], upTo: 5) {
            let parsed = blocks(text)
            var kept = 0
            for block in parsed {
                switch block {
                case .paragraph(let body):
                    kept += body.filter { $0 == "a" }.count
                    #expect(!body.allSatisfy { $0 == " " || $0 == "\n" }, "a blank paragraph from \(text.debugDescription)")
                case .heading(let level, let body):
                    kept += body.filter { $0 == "a" }.count
                    #expect((1...6).contains(level), "\(text.debugDescription)")
                case .bullet(let body), .quote(let body), .code(let body):
                    kept += body.filter { $0 == "a" }.count
                case .rule:
                    break
                case .table(let header, let rows):
                    kept += ([header] + rows).joined().joined().filter { $0 == "a" }.count
                }
            }
            #expect(kept == text.filter { $0 == "a" }.count, "\(text.debugDescription)")
        }
    }

    /// The code a model of the fences reads from `text`, written apart from the reader: a line opens a fence with three or more
    /// backticks (and none after them) or tildes, a fence closes on its own character at least as often and nothing else, and
    /// a fence left open runs to the end. It takes every line for code or for something else, which is all this alphabet has.
    func fencedCode(of text: String) -> [String] {
        func matches(_ line: String, _ pattern: String) -> Bool {
            line.range(of: pattern, options: .regularExpression) != nil
        }
        var lines = text.components(separatedBy: "\n")
        if lines.last == "" { lines.removeLast() }
        var bodies: [String] = []
        var open: (pattern: String, body: [String])?
        for line in lines {
            if let current = open {
                if matches(line, current.pattern) {
                    bodies.append(current.body.joined(separator: "\n"))
                    open = nil
                } else {
                    open?.body.append(line)
                }
            } else if matches(line, "^[ \t]*`{3,}[^`]*$") || matches(line, "^[ \t]*~{3,}.*$") {
                let fence = line.drop { $0 == " " || $0 == "\t" }
                let character = fence.first!
                let length = fence.prefix { $0 == character }.count
                open = ("^[ \t]*\(character){\(length),}[ \t]*$", [])
            }
        }
        if let current = open { bodies.append(current.body.joined(separator: "\n")) }
        return bodies
    }

    @Test func fencesAgreeWithAnIndependentModelOverEveryShortRunOfFenceLines() {
        var texts = 0
        var withCode = 0
        for text in strings(over: ["```", "````", "~~~", "~~~~", "`", "a", " ", "\n"], upTo: 5) {
            texts += 1
            let code = blocks(text).compactMap { block -> String? in
                if case .code(let body) = block { return body }
                return nil
            }
            #expect(code == fencedCode(of: text), "\(text.debugDescription)")
            if !code.isEmpty { withCode += 1 }
        }
        // Most of them hold a block of code, so the sweep is no empty one.
        #expect(withCode > texts / 2)
    }

    @Test func aTextOfFortyThousandLinesReadsWhole() {
        let line = "an item with some words in it, **bold** and `code`"
        let text = String(repeating: "- \(line)\n", count: 20_000) + String(repeating: "x\n", count: 20_000)
        let parsed = blocks(text)
        #expect(parsed.count == 20_000)
        #expect(parsed.dropLast().allSatisfy { $0 == .bullet(line) })
        // The last item takes the lines after it: nothing separates them.
        #expect(parsed.last == .bullet(line + String(repeating: "\nx", count: 20_000)))
    }

    // MARK: Markdown inline: links (review 1 of Task 33)

    /// The links of `text`'s inline Markdown as the item screen renders it, each with the words it covers.
    func links(_ text: String) throws -> [(words: String, url: URL)] {
        let inline = try #require(MarkdownBlocks.inline(text))
        return inline.runs.compactMap { run in
            run.link.map { (String(inline[run.range].characters), $0) }
        }
    }

    /// An `https` link stays a link, to go to the system, whatever the letter case of its scheme, and a URL in angle brackets
    /// is one too.
    @Test func anHttpsLinkInAContextStaysALink() throws {
        let kept = try links(
            "See [the PR](https://example.com/newartisans/agent-inbox/pull/7), <https://example.com/a> and "
                + "[b](HTTPS://Example.com/b).")
        #expect(kept.map(\.words) == ["the PR", "https://example.com/a", "b"])
        #expect(kept.map(\.url.absoluteString)
                == ["https://example.com/newartisans/agent-inbox/pull/7", "https://example.com/a", "HTTPS://Example.com/b"])
        #expect(kept.allSatisfy { MarkdownBlocks.opens($0.url) })
    }

    /// Review 1 of Task 33, Q2: a context is an agent's last response, which may repeat anything the agent read. A link in it
    /// to the app's own scheme would come back to the app, where `agentinbox://pair?…` starts a pairing; one to another app's
    /// scheme acts in that app; neither is a link, and its words stay as plain text.
    @Test func noOtherLinkInAContextIsALinkAndItsWordsStay() throws {
        let refused = [
            "agentinbox://pair?v=1&lan=192.168.1.20:7443&wg=10.100.0.9:7443&pin=00&code=abc",
            "agentinbox://item/qna:2b3b5c56de32", "agentinbox://stream", "http://example.com/a",
            "shortcuts://run-shortcut?name=x", "tel:5551234", "mailto:john@example.com", "sms:5551234",
            "javascript:alert(1)", "file:///etc/hosts", "data:text/html,x", "relative/path", "https:no-host", "https:///path",
        ]
        for url in refused {
            let text = "Open [the diff](\(url)) now, or <\(url)>."
            #expect(try links(text).isEmpty, "\(url)")
            let plain = String(try #require(MarkdownBlocks.inline(text)).characters)
            #expect(plain.hasPrefix("Open the diff now, or "), "\(url)")
        }
    }

    @Test func theLinkRuleIsHttpsWithAHostAndNothingElse() throws {
        for url in ["https://example.com", "https://example.com/a?b=c#d", "HTTPS://EXAMPLE.COM",
                    "https://192.168.1.10:7443/x"] {
            #expect(MarkdownBlocks.opens(try #require(URL(string: url))), "\(url)")
        }
        for url in ["agentinbox://pair?x=1", "http://example.com", "https:///path", "https:example.com", "ftp://example.com",
                    "example.com"] {
            #expect(!MarkdownBlocks.opens(try #require(URL(string: url))), "\(url)")
        }
    }

    // MARK: Markdown folded (ruling on Task 34's folded messages, Task 35b)

    /// A folded message's Markdown runs as one text, each block on a line of its own, so that one `Text` bounds the lines of
    /// the whole: inline Markdown rendered, a bullet after its dot, a fence as written, a rule left out.
    @Test func aFoldedMarkdownTextRunsItsBlocksTogetherOneLineEach() throws {
        let folded = MarkdownBlocks.folded("# Plan\n\nRun **both** steps:\n- one\n- `two`\n\n---\n```sh\nmake *all*\n```\n> done")
        #expect(String(folded.characters) == "Plan\nRun both steps:\n• one\n• two\nmake *all*\ndone")
        let bold = folded.runs.filter { $0.inlinePresentationIntent?.contains(.stronglyEmphasized) == true }
        #expect(bold.map { String(folded[$0.range].characters) } == ["both"])
        #expect(String(MarkdownBlocks.folded("one line").characters) == "one line")
        #expect(MarkdownBlocks.folded("").characters.isEmpty)
    }

    /// Emphasis and inline code are read as before, and a text with no link is the same with and without the rule.
    @Test func theInlineMarkdownKeepsItsEmphasisAndCode() throws {
        let text = "**Bold**, *it* and `[x](agentinbox://pair)` stay."
        let inline = try #require(MarkdownBlocks.inline(text))
        #expect(String(inline.characters) == "Bold, it and [x](agentinbox://pair) stay.")
        let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
        #expect(inline == (try AttributedString(markdown: text, options: options)))
        #expect(try links(text).isEmpty)
    }
}
