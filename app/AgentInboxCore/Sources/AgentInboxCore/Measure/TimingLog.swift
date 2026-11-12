import Foundation
import GRDB
import Synchronization

/// What John did with an item, as the time log records it (§6.12): the one list of the outcomes a record takes, which the
/// screens close an item with, so that none spells them itself (review 1 of Task 33; ruling on Task 33's outcomes, Task 35b).
public enum TimingOutcome: String, CaseIterable, Sendable {
    /// He answered it; the only outcome `TimingLog.todayAnswerDurationsMs` and `corrected(itemId:)` read.
    case answered
    /// He marked it read, or as noise.
    case read
    /// He skipped it with ∨ for the rest of the pass.
    case skipped
    /// He moved away from it without answering it, marking it read or skipping it.
    case left
}

/// What the device logged of one item (§6.12, §16.1): what it was, how long John spent on it with the app in front, how far he
/// read, and what he did with it.
///
/// A record holds ids, words from the contracts' lists and numbers, and no text of the item, so a Positron item is logged like
/// any other (§13.13, C1.6). The store keeps each record as its `WireCoding` JSON in the `timing` table for 30 days.
///
/// It is written with every key, `null` for a key or path it lacks, so that the export's objects have one shape; and a record
/// kept without one of its keys, as by a build before that field was added, reads with that field at its default: no text, 0,
/// `false`, the epoch for `openedAt`, `nil` for `key` and `path` (rulings on Task 27's export and decoding, Task 30b).
public struct TimingRecord: Codable, Equatable, Sendable {
    public var itemId: String
    /// The item's `kind`, `source` and `risk.level`, as the gateway gave them.
    public var kind: String
    public var source: String
    public var risk: String
    /// When John opened the item. For an answer given by a swipe, which opens nothing, when he swiped.
    public var openedAt: WireTime
    /// Milliseconds the item was on screen with the app in front.
    public var activeMs: Int
    /// The deepest scroll of the item's context, from 0 to 100.
    public var maxScrollPercent: Int
    /// What John did: `answered`, `read`, `skipped` or `left`.
    public var outcome: String
    /// The option key of an answer, else `nil`.
    public var key: String?
    /// How an answer was given, an `AnswerPath`'s `screen`, `swipe` or `keyboard`, else `nil`.
    public var path: String?
    /// `true` for an answer given by a full swipe from the list.
    public var fullSwipe: Bool
    /// `true` for a full-swipe answer John corrected afterwards (§5.6, `TimingLog.corrected(itemId:)`).
    public var corrected: Bool

    public init(
        itemId: String, kind: String, source: String, risk: String, openedAt: WireTime, activeMs: Int, maxScrollPercent: Int,
        outcome: String, key: String?, path: String?, fullSwipe: Bool, corrected: Bool
    ) {
        self.itemId = itemId
        self.kind = kind
        self.source = source
        self.risk = risk
        self.openedAt = openedAt
        self.activeMs = activeMs
        self.maxScrollPercent = maxScrollPercent
        self.outcome = outcome
        self.key = key
        self.path = path
        self.fullSwipe = fullSwipe
        self.corrected = corrected
    }

    private enum CodingKeys: String, CodingKey {
        case itemId, kind, source, risk, openedAt, activeMs, maxScrollPercent, outcome, key, path, fullSwipe, corrected
    }

    /// Each field missing from the record kept takes its default; a field kept with a value it cannot read still throws.
    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        func text(_ key: CodingKeys) throws -> String { try container.decodeIfPresent(String.self, forKey: key) ?? "" }
        func number(_ key: CodingKeys) throws -> Int { try container.decodeIfPresent(Int.self, forKey: key) ?? 0 }
        func flag(_ key: CodingKeys) throws -> Bool { try container.decodeIfPresent(Bool.self, forKey: key) ?? false }
        itemId = try text(.itemId)
        kind = try text(.kind)
        source = try text(.source)
        risk = try text(.risk)
        openedAt = try container.decodeIfPresent(WireTime.self, forKey: .openedAt) ?? WireTime(millis: 0)
        activeMs = try number(.activeMs)
        maxScrollPercent = try number(.maxScrollPercent)
        outcome = try text(.outcome)
        key = try container.decodeIfPresent(String.self, forKey: .key)
        path = try container.decodeIfPresent(String.self, forKey: .path)
        fullSwipe = try flag(.fullSwipe)
        corrected = try flag(.corrected)
    }

    /// Every key, `null` for a `key` or `path` the record lacks.
    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(itemId, forKey: .itemId)
        try container.encode(kind, forKey: .kind)
        try container.encode(source, forKey: .source)
        try container.encode(risk, forKey: .risk)
        try container.encode(openedAt, forKey: .openedAt)
        try container.encode(activeMs, forKey: .activeMs)
        try container.encode(maxScrollPercent, forKey: .maxScrollPercent)
        try container.encode(outcome, forKey: .outcome)
        try container.encode(key, forKey: .key)
        try container.encode(path, forKey: .path)
        try container.encode(fullSwipe, forKey: .fullSwipe)
        try container.encode(corrected, forKey: .corrected)
    }
}

/// The device's log of time per item and scroll depth (§6.12, §16.1), which replaces the design's estimates with measurements
/// in the first week, gives the history's median (§5.4) and counts the corrected full-swipe answers (§5.6).
///
/// An item John opens is timed in memory, and its record is written to the store's `timing` table when he closes it, which
/// `Retention` prunes after 30 days. An item still open when the app is terminated leaves no record. The time counts only
/// while the app is in front: `paused` and `resumed` bracket the background. An item whose screen John leaves with a write
/// still on its way stops its clock there (`leftScreen`), and its record waits for the flow's outcome
/// (`closed(_:outcome:key:path:after:)`); one under a screen opened over it, its pane or a chat, stops its clock the same
/// way until its screen shows again (`opened`). Every call may be made from any thread: each one that times reads the clock
/// under the log's lock, so that calls apply in the order of their times (ruling on Task 27's clock, Task 30b).
///
/// `opened`, `leftScreen`, `scrolled`, `paused` and `resumed` touch only what is in memory and throw nothing; they are declared
/// `throws` like the other calls, so that the app's code reads the same on all of them.
public final class TimingLog: Sendable {
    /// `closed(_:outcome:key:path:)`, or its form `after` a flow's result, was given an outcome outside `answered`, `read`,
    /// `skipped` and `left`.
    public struct UnknownOutcome: Error, Equatable, Sendable {
        public let outcome: String

        public init(outcome: String) {
            self.outcome = outcome
        }
    }

    /// What the log keeps of an item from its opening to its close: its id, kind, source and risk level, and numbers, never the
    /// item itself (C1.6). An answer by a swipe is made into a record the same way, from an opening that never ran.
    private struct Opening {
        let itemId: String
        let kind: String
        let source: String
        let risk: String
        let openedAt: WireTime
        /// The milliseconds counted up to the last stop.
        var activeMs = 0
        /// When the interval now running began, `nil` while the app is out of front, and while John is off the item's screen.
        var runningSince: Date?
        var maxScrollPercent = 0
        /// Whether John has left the item's screen with the item still open (`leftScreen(_:)`), with a write whose outcome is
        /// not yet known or under a screen opened over it: its clock stays stopped, through a pause and a resume, until the
        /// item is closed or opened again.
        var offScreen = false

        /// An opening of `item` at `date`, running unless `running` is `false`.
        init(_ item: Item, at date: Date, running: Bool) {
            itemId = item.id
            kind = item.kind.rawValue
            source = item.source.rawValue
            risk = item.risk.level.rawValue
            openedAt = WireTime(date: date)
            runningSince = running ? date : nil
        }

        /// Counts the interval that began at `runningSince` up to `end`, and stops the clock.
        mutating func stop(at end: Date) {
            guard let start = runningSince else { return }
            activeMs += TimingLog.milliseconds(from: start, to: end)
            runningSince = nil
        }

        /// The record of the opening as it stands, with what John did: stop the clock first.
        func record(outcome: String, key: String?, path: String?, fullSwipe: Bool) -> TimingRecord {
            TimingRecord(
                itemId: itemId, kind: kind, source: source, risk: risk, openedAt: openedAt, activeMs: activeMs,
                maxScrollPercent: maxScrollPercent, outcome: outcome, key: key, path: path, fullSwipe: fullSwipe,
                corrected: false)
        }
    }

    private struct State {
        /// The items on screen, by id.
        var openings: [String: Opening] = [:]
        /// `true` between `paused()` and `resumed()`: the app is out of front.
        var paused = false
    }

    /// The outcome of an answer; the only one `todayAnswerDurationsMs` and `corrected(itemId:)` read.
    private static let answered = TimingOutcome.answered.rawValue
    /// The outcome of an item John moved away from without answering it, marking it read or skipping it.
    private static let left = TimingOutcome.left.rawValue
    /// What John did with an item, the only outcomes a record takes (§6.12).
    private static let outcomes = Set(TimingOutcome.allCases.map(\.rawValue))
    /// The ways to answer from an item that is on screen, which are the ones with a time to measure.
    private static let answeredOnScreen: Set<String> = [AnswerPath.screen.rawValue, AnswerPath.keyboard.rawValue]
    /// How long after a full-swipe answer a correction still counts: 10 minutes (§5.6), in milliseconds.
    private static let correctionWindow: Int64 = 600_000

    private let store: InboxStore
    private let now: @Sendable () -> Date
    private let state = Mutex(State())

    /// A log in `store`, timed by `now`.
    public init(store: InboxStore, now: @escaping @Sendable () -> Date) {
        self.store = store
        self.now = now
    }

    // MARK: Timing an item on screen

    /// Starts timing `item`, which John has opened. Opening an item already open changes nothing, so a view that appears twice
    /// is one opening, unless John has left its screen (`leftScreen(_:)`): it is on screen again, and its clock runs on from
    /// where it stopped. The item itself is not kept, only its kind, source and risk level.
    public func opened(_ item: Item) throws {
        state.withLock { state in
            guard let opening = state.openings[item.id] else {
                state.openings[item.id] = Opening(item, at: now(), running: !state.paused)
                return
            }
            guard opening.offScreen else { return }
            state.openings[item.id]?.offScreen = false
            state.openings[item.id]?.runningSince = state.paused ? nil : now()
        }
    }

    /// Stops the clock of `itemId`, whose screen John has left with the item still open: with a write whose outcome the flow
    /// has yet to give, as when he answers on the item screen and the next item comes in at once (§6.5), or under a screen
    /// opened over it, such as its pane (review 1 of Task 36). The time it was on screen stays as it is, through a pause and
    /// a resume, until the item is opened again, when its clock runs on, or closed, as `closed(_:outcome:key:path:after:)`
    /// does once the flow has answered (review 1 of Task 33). An item that is not open is passed over.
    public func leftScreen(_ itemId: String) throws {
        state.withLock { state in
            guard state.openings[itemId] != nil else { return }
            state.openings[itemId]?.stop(at: now())
            state.openings[itemId]?.offScreen = true
        }
    }

    /// Notes that John has scrolled `itemId`'s context to `percent`, which is kept only when it is deeper than any before: from
    /// the 0 an opening starts at to at most 100, so a bounce past either end is no more than the end. An item that is not open
    /// is passed over.
    public func scrolled(_ itemId: String, percent: Int) throws {
        let depth = min(percent, 100)
        state.withLock { state in
            guard let deepest = state.openings[itemId]?.maxScrollPercent, depth > deepest else { return }
            state.openings[itemId]?.maxScrollPercent = depth
        }
    }

    /// Stops the clock of every item on screen, because the app has left the front. Pausing again changes nothing.
    public func paused() throws {
        state.withLock { state in
            guard !state.paused else { return }
            state.paused = true
            let at = now()
            for index in state.openings.values.indices {
                state.openings.values[index].stop(at: at)
            }
        }
    }

    /// Starts the clock again for every item on screen, and for those opened while the app was out of front; an item whose
    /// screen John has left (`leftScreen(_:)`) stays stopped. With nothing paused it changes nothing.
    public func resumed() throws {
        state.withLock { state in
            guard state.paused else { return }
            state.paused = false
            let at = now()
            for index in state.openings.values.indices where !state.openings.values[index].offScreen {
                state.openings.values[index].runningSince = at
            }
        }
    }

    /// Drops every item on screen without a record, once revocation has wiped the store (§13.7), so that an item open then
    /// writes nothing back into it when its screen closes.
    func discardOpenings() {
        state.withLock { $0.openings.removeAll() }
    }

    /// Ends the timing of `itemId` and writes its record: what John did (`answered`, `read`, `skipped` or `left`) and, for an
    /// answer, its key and how it was given. An item that is not open leaves no record.
    ///
    /// Any other outcome throws `UnknownOutcome` before anything changes, the item staying open, so that a misspelt outcome
    /// cannot drop an answer from today's times (ruling on Task 27's outcomes, Task 30b).
    public func closed(_ itemId: String, outcome: String, key: String?, path: AnswerPath?) throws {
        guard Self.outcomes.contains(outcome) else { throw UnknownOutcome(outcome: outcome) }
        let closing = state.withLock { state -> Opening? in
            guard var opening = state.openings.removeValue(forKey: itemId) else { return nil }
            opening.stop(at: now())
            return opening
        }
        guard let closing else { return }
        try insert(closing.record(outcome: outcome, key: key, path: path?.rawValue, fullSwipe: false))
    }

    /// Ends the timing of `itemId` once the flow has given `result`, the outcome of the write John left its screen with
    /// (`leftScreen(_:)`), and writes its record: `outcome`, with `key` and `path` for an answer, unless the flow refused the
    /// write. A refused write did not happen, and its item is in the stream again (§4.7), so the record says `left`, with
    /// neither key nor path, and adds nothing to today's answer times; a swipe answer the flow refuses leaves no record at all
    /// (`InboxApp.swipeAnswer`; review 1 of Task 33). An outcome outside the four throws `UnknownOutcome`, whatever the result.
    public func closed(_ itemId: String, outcome: String, key: String?, path: AnswerPath?, after result: FlowResult) throws {
        guard Self.outcomes.contains(outcome) else { throw UnknownOutcome(outcome: outcome) }
        if case .refused = result {
            try closed(itemId, outcome: Self.left, key: nil, path: nil)
        } else {
            try closed(itemId, outcome: outcome, key: key, path: path)
        }
    }

    /// `closed(_:outcome:key:path:)` with an outcome of the list itself, which no misspelling can lose: the screens' form.
    public func closed(_ itemId: String, outcome: TimingOutcome, key: String?, path: AnswerPath?) throws {
        try closed(itemId, outcome: outcome.rawValue, key: key, path: path)
    }

    /// `closed(_:outcome:key:path:after:)` with an outcome of the list itself: `outcome` once the flow has given its result,
    /// so that `answered` is recorded for a write the flow took, never for a tap it refused, which records `left` (ruling on
    /// Task 33's time log, Task 35b).
    public func closed(_ itemId: String, outcome: TimingOutcome, key: String?, path: AnswerPath?, after result: FlowResult) throws {
        try closed(itemId, outcome: outcome.rawValue, key: key, path: path, after: result)
    }

    // MARK: Answers given from the list

    /// Writes the record of an answer `key` given to `item` by a swipe, which opens no screen: it has no time and no scroll.
    /// `full` is `true` for a full swipe, which is what the full-swipe rule counts (§5.6).
    public func swipeAnswered(_ item: Item, key: String, full: Bool) throws {
        let swipe = Opening(item, at: now(), running: false)
        try insert(swipe.record(outcome: Self.answered, key: key, path: AnswerPath.swipe.rawValue, fullSwipe: full))
    }

    /// Marks John's latest full-swipe answer to `itemId` as corrected, because he undid it in its hold, or opened Chat on the
    /// item or undid its decision (`D-n undo`) within 10 minutes of it (§5.6). The log applies the 10 minutes itself, so the
    /// app may call this at each of those moments: an answer given more than 600 s ago is left as it is, and so is any answer
    /// given another way. With no full-swipe answer to the item in that time, nothing changes.
    public func corrected(itemId: String) throws {
        let since = WireTime(date: now()).millis - Self.correctionWindow
        try store.dbWriter.write { db in
            let rows = try Row.fetchAll(
                db, sql: "SELECT rowid, json FROM timing WHERE itemId = ? AND openedAt >= ? ORDER BY rowid DESC",
                arguments: [itemId, since])
            for row in rows {
                // A record that cannot be read is skipped and counted (M10).
                guard var record = try? StoredJSON.value(TimingRecord.self, from: row["json"]) else {
                    store.noteUnreadable(1)
                    continue
                }
                guard record.fullSwipe else { continue }
                if !record.corrected {
                    record.corrected = true
                    let rowid: Int64 = row["rowid"]
                    try db.execute(sql: "UPDATE timing SET json = ? WHERE rowid = ?", arguments: [StoredJSON.text(record), rowid])
                }
                return
            }
        }
    }

    // MARK: Reading the log

    /// The records of items opened at `since` or later, oldest first. A record that cannot be read is skipped and counted
    /// in the store's `unreadableRows` (M10).
    public func records(since: WireTime) throws -> [TimingRecord] {
        store.readable(TimingRecord.self, try store.dbWriter.read { db in
            try String.fetchAll(
                db, sql: "SELECT json FROM timing WHERE openedAt >= ? ORDER BY openedAt, rowid", arguments: [since.millis])
        })
    }

    /// What today's answers took, in milliseconds: the `activeMs` of each record of an answer from the item screen or the
    /// keyboard, which is what the history's median is of (`History.todayLine`, §5.4). An answer by a swipe opens no screen
    /// and has no time, so it is left out.
    ///
    /// A record is of today when its `openedAt` is in the day `now` is in, as an item is in `History.todayLine`: a day of the
    /// Gregorian calendar in `timeZone`, whatever calendar the device is set to. An item opened before midnight and answered
    /// after it counts for the day it was opened.
    public func todayAnswerDurationsMs(now: Date, timeZone: TimeZone) throws -> [Int] {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        let today = calendar.startOfDay(for: now)
        return try records(since: WireTime(date: today))
            .filter { record in
                record.outcome == Self.answered && Self.answeredOnScreen.contains(record.path ?? "")
                    && calendar.startOfDay(for: record.openedAt.date) == today
            }
            .map(\.activeMs)
    }

    /// The records opened in the last 30 days, which is as long as `Retention` keeps them, as a JSON array in `WireCoding`'s
    /// form: the file that Export time log shares (§6.12). Every object has every key, `null` for a `key` or `path` its record
    /// lacks.
    public func export() throws -> Data {
        let since = WireTime(millis: WireTime(date: now()).millis - Retention.metadata)
        return try WireCoding.encoder.encode(records(since: since))
    }

    // MARK: Helpers

    private func insert(_ record: TimingRecord) throws {
        try store.dbWriter.write { db in
            try db.execute(
                sql: "INSERT INTO timing (itemId, openedAt, json) VALUES (?, ?, ?)",
                arguments: [record.itemId, record.openedAt.millis, StoredJSON.text(record)])
        }
    }

    /// The whole milliseconds from `start` to `end`: the nearest one, and 0 for a clock set back.
    private static func milliseconds(from start: Date, to end: Date) -> Int {
        max(0, Int((end.timeIntervalSince(start) * 1000).rounded()))
    }
}
