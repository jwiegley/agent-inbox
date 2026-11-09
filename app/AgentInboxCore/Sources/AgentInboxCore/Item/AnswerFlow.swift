import Foundation
import Observation

/// What became of a tap (§6.5, §6.6, §9.5).
public enum FlowResult: Equatable, Sendable {
    /// hera took the write and holds it for its Undo window under `holdId` (C3.1).
    case held(holdId: String)
    /// The answer waits in the outbox until hera answers (§9.5).
    case queued
    /// Nothing is held: `line` is why, the device's own line (C11.1, C11.7) or hera's `error.reason`, shown as it stands.
    case refused(line: String)
}

/// A held write other than an answer (§6.6, C3.3, C3.4). `digest` and `readBatch` name what they act on; the others act on the
/// item `AnswerFlow.write` is given.
public enum WriteOp: Equatable, Sendable {
    /// Mark read.
    case read
    /// Not a question, which marks the item read as noise (§6.10).
    case noise
    /// Mark unread, from the history.
    case unread
    /// A steward question's More.
    case more
    /// A steward question's Drop, once John has confirmed it.
    case drop
    /// A steward's Digest.
    case digest(steward: String)
    /// `D-n undo` of a steward's decision (`D-3`), once John has confirmed it.
    case undoDecision(steward: String, decision: String)
    /// A chat's Done for now.
    case done(chatId: String)
    /// Notices marked read together under one hold and one Undo (C3.3); the caller sends at most 200.
    case readBatch([String])
}

/// John's answers and other writes, from the tap to their outcome (§6.5 to §6.8, §9.5, C3.1, C3.3, C11.2): the hold and its
/// Undo, the strip, the device's `sending` and `queued` marks, and the outbox's sends.
///
/// Every write is held on hera for `holdMs`, read at each write through the closure the app gives, so that the setting and
/// VoiceOver reach it (§6.6, CC-17). The strip shows the device's line at the tap (appendix A), then the gateway's: the 202's
/// `receipt.text`, a refusal's `error.reason` or a dropped hold's `reason.text`, as they stand (C11.0). An outcome or a
/// refusal shows for 2 s.
///
/// An item is `sending` from the tap until its write settles: an answer until its receipt reaches a final state, a Mark read,
/// Not a question, Done for now or batch read until its hold is applied, cancelled or dropped (C2.3), and either until hera
/// refuses it. A second answer to an item that is sending or queued is refused, since hera takes one answer to an item.
@MainActor @Observable
public final class AnswerFlow {
    /// The line about John's latest write, or `nil`.
    public private(set) var strip: Strip?
    /// The items with a write on its way.
    public private(set) var sending: Set<String> = []
    /// The items whose answer waits in the outbox, kept in step with it, those an earlier launch left there among them.
    public private(set) var queued: Set<String> = []

    /// How long an outcome or a refusal stays on the strip (§6.5).
    private static let outcomeSeconds: TimeInterval = 2
    /// The statuses that refuse an outbox answer for good, so that it leaves the outbox: the item's own refusals. Any other
    /// status, like a failed transport, keeps it to be sent again under its id (CC-18).
    private static let itemLevelRefusals: Set<Int> = [400, 404, 409, 413, 422]
    /// The receipt states an answer settles in (C1.2): every state after `sending`.
    private static let finalReceiptStates: Set<ReceiptState> = [
        .recorded, .awaitingConfirmation, .unconfirmed, .uncertain, .refused, .sent, .applied, .notApplied, .dropped,
        .cancelled,
    ]

    private let client: GatewayClient
    private let outbox: Outbox
    private let holdMsSource: @MainActor () -> Int
    private let connectionSource: @MainActor () -> ConnectionState
    private let now: @Sendable () -> Date
    private let timeZone: TimeZone

    /// The writes that can still be undone or are waiting for their hold to settle, oldest first.
    private var writes: [TrackedWrite] = []
    /// What each item in `sending` waits on, by item id.
    private var inFlight: [String: InFlight] = [:]
    /// The write whose own line the strip shows, `nil` while it shows an outcome or a refusal.
    private var stripOwner: TrackedWrite?
    /// Holds that ended before the 202 that names them came back, kept while a write waits for its 202: with a short hold the
    /// stream can bring the hold's end before the answer to the call that placed it.
    private var earlyEnds: [String: Hold] = [:]
    private var flushing = false
    /// When the outbox may be flushed again, after hera asked to wait (`retry_after_s`).
    private var retryNotBefore: Date?

    /// `holdMs` and `connection` are read at every write. `now` stamps `given_at` and times the strip, and `timeZone` is the
    /// zone of the clock times the strip shows.
    public init(
        client: GatewayClient, outbox: Outbox, holdMs: @escaping @MainActor () -> Int,
        connection: @escaping @MainActor () -> ConnectionState, now: @escaping @Sendable () -> Date, timeZone: TimeZone
    ) {
        self.client = client
        self.outbox = outbox
        holdMsSource = holdMs
        connectionSource = connection
        self.now = now
        self.timeZone = timeZone
        refreshQueued()
    }

    /// The `hold_ms` a write made now carries.
    public var holdMs: Int {
        holdMsSource()
    }

    /// Whether the app hears hera now.
    public var connection: ConnectionState {
        connectionSource()
    }

    // MARK: Answers (§6.5, §6.7, §9.5, C3.3)

    /// Answers `item` with the option `key`, and `condition` for a steward's.
    ///
    /// The device refuses, before anything is sent, an item that holds a value this build does not know (`Answer in the
    /// pane.`, checked first, so that an unknown risk level is never read as routine); a risky or protected item from a swipe
    /// (C11.1's `risky_path`); an item the device cannot act on, which needs the pane or has no digest it can compute
    /// (`Answer in the pane.`); and an item already sending or queued, with that write's line.
    ///
    /// While hera cannot be reached, a routine answer to an item that is not Positron's goes to the outbox (`.queued`), and any
    /// other is refused with C11.1's `risky_outbox` line. Otherwise the strip reads `Answered {key} · {title} · Undo` at once,
    /// the item is `sending`, and the answer goes with a new `answer_id`, `given_at` now, `hold_ms` and the digest of the item
    /// as shown. hera's refusal shows its `error.reason`; a call that no listener answers goes to the outbox under the same
    /// `answer_id` and `given_at`, as the offline answer does, so that a 202 lost on the way back is replayed, never doubled.
    public func answer(_ item: Item, key: String, condition: String?, path: AnswerPath) async -> FlowResult {
        if item.hasUnknownValues { return refuse(Lines.answerInThePane, target: item.id) }
        if path == .swipe && item.risk.level != .routine { return refuse(Lines.riskyPath, target: item.id) }
        guard item.deviceCanAct, let digest = DisplayDigest.compute(for: item) else {
            return refuse(Lines.answerInThePane, target: item.id)
        }
        if queued.contains(item.id) { return .refused(line: Lines.queued) }
        if let first = inFlight[item.id] { return .refused(line: first.line) }

        let answerId = Ids.newUUID(), givenAt = WireTime(date: now()), holdMs = self.holdMs
        if case .offline = connection {
            return queue(item, key: key, condition: condition, path: path, answerId: answerId, givenAt: givenAt, holdMs: holdMs)
        }
        let body = AnswerBody(
            answerId: answerId, choice: key, condition: condition, displayDigest: digest, givenAt: givenAt, holdMs: holdMs,
            outbox: false, path: path)
        let write = TrackedWrite(marks: [item.id], answerId: answerId)
        begin(write, line: Lines.answered(key: key, title: Self.title(of: item)), target: item.id)
        switch await call(.answer(itemId: item.id, body: body)) {
        case .accepted(let accepted):
            await accept(write, accepted)
            return .held(holdId: accepted.holdId)
        case .refused(_, let refusal):
            end(write)
            return write.undoRequested ? .refused(line: refusal.error.reason) : refuse(refusal.error.reason, target: item.id)
        case .lost:
            end(write)
            if write.undoRequested { return .refused(line: offlineLine) }
            return queue(item, key: key, condition: condition, path: path, answerId: answerId, givenAt: givenAt, holdMs: holdMs)
        }
    }

    /// Keeps the answer in the outbox when it may wait there: routine, and not a Positron item's (§9.5, §13.13).
    private func queue(
        _ item: Item, key: String, condition: String?, path: AnswerPath, answerId: String, givenAt: WireTime, holdMs: Int
    ) -> FlowResult {
        guard item.risk.level == .routine, !item.positron else { return refuse(Lines.riskyOutbox, target: item.id) }
        do {
            try outbox.enqueueAnswer(
                item: item, key: key, condition: condition, path: path, answerId: answerId, givenAt: givenAt, holdMs: holdMs)
        } catch {
            return refuse(Lines.riskyOutbox, target: item.id)
        }
        refreshQueued()
        let until = now().addingTimeInterval(Self.outcomeSeconds)
        let write = TrackedWrite(marks: [], answerId: answerId)
        write.outboxId = answerId
        write.queuedUntil = until
        writes.append(write)
        show(Strip(text: Lines.queued, undoable: true, tone: .neutral, target: item.id, until: until), owner: write)
        return .queued
    }

    // MARK: Other writes (§6.6, C3.3, C3.4)

    /// Makes the write `op`: Mark read, Not a question, Mark unread, More, Drop, Digest, `D-n undo`, Done for now or a batch
    /// read.
    ///
    /// While hera cannot be reached it is refused with `Offline · last synced {time}`. Otherwise the strip shows its line at
    /// once (appendix A), and Mark read, Not a question, Done for now and a batch read make their items `sending`. A Drop is
    /// bound to the item as shown, so it is refused with `Answer in the pane.` when the device cannot act on it. `digest` and
    /// `readBatch` need no item, and every other op needs the item it acts on. hera's refusal shows its `error.reason`, and a
    /// call no listener answers shows the offline line, for 2 s either way.
    public func write(_ op: WriteOp, item: Item? = nil) async -> FlowResult {
        let target = Self.target(of: op, item: item)
        if case .offline = connection { return refuse(offlineLine, target: target) }
        guard let plan = plan(op, item: item, holdMs: holdMs) else { return refuse(Lines.answerInThePane, target: target) }
        let write = TrackedWrite(marks: plan.marks, answerId: nil)
        begin(write, line: plan.line, target: target)
        switch await call(plan.endpoint) {
        case .accepted(let accepted):
            await accept(write, accepted)
            return .held(holdId: accepted.holdId)
        case .refused(_, let refusal):
            end(write)
            return write.undoRequested ? .refused(line: refusal.error.reason) : refuse(refusal.error.reason, target: target)
        case .lost:
            end(write)
            return write.undoRequested ? .refused(line: offlineLine) : refuse(offlineLine, target: target)
        }
    }

    /// Shows the Undo strip `text` for a write another model placed, a chat message (§7.2), and undoes it as the flow's own:
    /// `onCancel` runs once hera has dropped it.
    public func track(_ accepted: HoldAccepted, text: String, onCancel: @escaping @MainActor () -> Void) {
        let write = TrackedWrite(marks: [], answerId: nil, onCancel: onCancel)
        write.holdId = accepted.holdId
        write.dueAt = accepted.dueAt.date
        writes.append(write)
        let strip = Strip(text: text, undoable: true, tone: .neutral, target: accepted.target, until: accepted.dueAt.date)
        show(strip, owner: write)
    }

    /// What a write sends, the strip's line for it, and the items it makes `sending`; `nil` when the op needs an item it was
    /// not given, or a Drop the device cannot bind to the item.
    private func plan(_ op: WriteOp, item: Item?, holdMs: Int) -> WritePlan? {
        switch op {
        case .digest(let steward):
            let endpoint = Endpoint.digest(steward: steward, body: HoldBody(holdMs: holdMs))
            return WritePlan(endpoint, Lines.digest(steward: steward), marks: [])
        case .readBatch(let ids):
            let endpoint = Endpoint.readBatch(body: ReadBatchBody(ids: ids, holdMs: holdMs))
            return WritePlan(endpoint, Lines.markedReadNotices(ids.count), marks: ids)
        default:
            break
        }
        guard let item else { return nil }
        let title = Self.title(of: item), qId = item.native.qId ?? Ids.shortId(item.id)
        switch op {
        case .read:
            let body = ReadBody(read: true, reason: "read", holdMs: holdMs)
            return WritePlan(.read(itemId: item.id, body: body), Lines.markedRead(title), marks: [item.id])
        case .noise:
            let body = ReadBody(read: true, reason: "noise", holdMs: holdMs)
            return WritePlan(.read(itemId: item.id, body: body), Lines.noise(title), marks: [item.id])
        case .unread:
            let body = ReadBody(read: false, reason: nil, holdMs: holdMs)
            return WritePlan(.read(itemId: item.id, body: body), Lines.markedUnread(title), marks: [])
        case .more:
            return WritePlan(.more(itemId: item.id, body: HoldBody(holdMs: holdMs)), Lines.more(qId: qId), marks: [])
        case .drop:
            guard item.deviceCanAct, let digest = DisplayDigest.compute(for: item) else { return nil }
            let body = DropBody(displayDigest: digest, holdMs: holdMs)
            return WritePlan(.drop(itemId: item.id, body: body), Lines.drop(qId: qId), marks: [])
        case .undoDecision(let steward, let decision):
            let body = UndoDecisionBody(holdMs: holdMs)
            return WritePlan(
                .undoDecision(steward: steward, decision: decision, body: body), Lines.decisionUndo(decision, steward: steward),
                marks: [])
        case .done(let chatId):
            return WritePlan(.done(chatId: chatId, body: HoldBody(holdMs: holdMs)), Lines.doneForNow(title), marks: [chatId])
        case .digest, .readBatch:
            return nil
        }
    }

    /// What the strip names before hera's 202 names the write's `target`: the item, the chat, the steward, or a batch's first
    /// notice.
    private static func target(of op: WriteOp, item: Item?) -> String {
        switch op {
        case .digest(let steward): steward
        case .readBatch(let ids): ids.first ?? ""
        case .done(let chatId): chatId
        default: item?.id ?? ""
        }
    }

    // MARK: Undo (§6.6, C3.3)

    /// Undoes the newest write that can still be undone: a hold before its `due_at`, with `DELETE /v1/holds/{id}`, or, when its
    /// 202 has not come back, as soon as it does; or an answer queued offline, which leaves the outbox. Once hera has dropped
    /// the hold, the strip clears, its items leave `sending`, and the write's `onCancel` runs. hera's refusal shows its
    /// `error.reason`, which for a hold already applied is `Too late to undo: already sent.`
    public func undo() async {
        let at = now()
        guard let write = writes.last(where: { $0.canUndo(at: at) }) else { return }
        if let outboxId = write.outboxId {
            try? outbox.remove(id: outboxId)
            refreshQueued()
            forget(write)
            if stripOwner === write { clearStrip() }
            return
        }
        guard write.holdId != nil else {
            write.undoRequested = true
            if stripOwner === write { clearStrip() }
            return
        }
        await cancel(write)
    }

    /// Asks hera to drop `write`'s hold, and settles the device's side by its answer.
    private func cancel(_ write: TrackedWrite) async {
        guard let holdId = write.holdId else { return }
        write.undoRequested = true
        switch await call(.cancelHold(id: holdId)) {
        case .accepted:
            cancelled(write)
        case .refused(_, let refusal):
            // Applied, or unknown to hera: it can no longer be undone, and its hold's end settles its items.
            forget(write)
            show(outcome: refusal.error.reason, tone: .neutral, target: stripTarget(of: write))
        case .lost:
            write.undoRequested = false
            show(outcome: offlineLine, tone: .neutral, target: stripTarget(of: write))
        }
    }

    /// `write` is dropped on hera: its strip clears, its items leave `sending`, and its `onCancel` runs.
    private func cancelled(_ write: TrackedWrite) {
        end(write)
        if stripOwner === write { clearStrip() }
        write.onCancel?()
    }

    // MARK: What the gateway reports (§6.5, C2.3)

    /// Settles each answer in `sending` whose receipt in `items`, matched by its `answer_id`, has reached a final state: the
    /// item leaves `sending`, and the strip shows the receipt's text for 2 s, with `success` for `recorded` and `applied` and
    /// `warning` for `unconfirmed` and `uncertain`, unless a newer write's Undo strip is live.
    public func itemsChanged(_ items: [Item]) {
        for item in items {
            guard let answerId = inFlight[item.id]?.answerId, let answer = item.answer, answer.answerId == answerId,
                  Self.finalReceiptStates.contains(answer.receipt.state)
            else { continue }
            settle(itemId: item.id, answerId: answerId, receipt: answer.receipt)
        }
    }

    /// Settles the flow's writes whose holds ended (C2.3). An applied hold can no longer be undone, and the items of a write
    /// other than an answer leave `sending`; an answer's leave when its receipt settles. A cancelled hold clears its strip,
    /// and a dropped one shows its `reason.text` for 2 s, unless a newer write's Undo strip is live; either way its items
    /// leave `sending`. Holds the flow did not place are not its own and are passed over.
    public func holdsChanged(_ holds: [Hold]) {
        for hold in holds {
            guard let write = writes.first(where: { $0.holdId == hold.holdId }) else {
                if hold.state != .held, writes.contains(where: \.awaitsAcceptance) { earlyEnds[hold.holdId] = hold }
                continue
            }
            ended(write, hold)
        }
    }

    /// Clears a strip whose time is up.
    public func tick(now: Date) {
        if let until = strip?.until, now >= until { clearStrip() }
    }

    private func ended(_ write: TrackedWrite, _ hold: Hold) {
        switch hold.state {
        case .applied:
            forget(write)
            if write.answerId == nil { clearSending(write.marks) }
        case .cancelled:
            cancelled(write)
        case .dropped:
            end(write)
            if let text = hold.reason?.text, !undoStripIsLive(forOtherThan: { $0 === write }) {
                show(outcome: text, tone: .neutral, target: hold.target)
            }
        default:
            break
        }
    }

    /// The answer `answerId` to `itemId` settled with `receipt`.
    private func settle(itemId: String, answerId: String, receipt: Receipt) {
        clearSending([itemId])
        writes.removeAll { $0.answerId == answerId }
        guard let text = receipt.text, !undoStripIsLive(forOtherThan: { $0.answerId == answerId }) else { return }
        show(outcome: text, tone: Self.tone(of: receipt.state), target: itemId)
    }

    private static func tone(of state: ReceiptState) -> StripTone {
        switch state {
        case .recorded, .applied: .success
        case .unconfirmed, .uncertain: .warning
        default: .neutral
        }
    }

    // MARK: The outbox (§9.5, §12.6, CC-18)

    /// Sends each answer in the outbox younger than 600 s from its `given_at`, in the order given, with `outbox: true` and its
    /// stored `answer_id`, `given_at`, digest and `hold_ms`; the strip reads `Sending {key}, given {HH:mm} offline`.
    ///
    /// An answer leaves the outbox on hera's 202, `replayed` or not, or on a refusal of the item itself (400, 404, 409, 413,
    /// 422). Any other refusal (401, 403, 429, a 5xx) or a call no listener answers keeps it with its `given_at` and ends the
    /// flush, to be sent again later under the same id, and not before `retry_after_s` when hera gives one; an answer John
    /// undid while it was on its way leaves the outbox whatever came back. Older answers wait for `sendFromReview`. One flush
    /// runs at a time.
    public func flush() async {
        guard !flushing else { return }
        if let retryNotBefore, now() < retryNotBefore { return }
        flushing = true
        defer { flushing = false }
        let due = (try? outbox.due(now: WireTime(date: now()))) ?? []
        for entry in due where entry.kind == .answer && queued.contains(entry.target) {
            guard await send(entry).goOn else { return }
        }
    }

    /// Sends the outbox's answer `id`, whatever its age, as `flush` sends one, on John's tap under `Not sent ({n}) · Review`.
    public func sendFromReview(_ id: String) async -> FlowResult {
        guard let entry = (try? outbox.all())?.first(where: { $0.id == id && $0.kind == .answer }) else {
            return .refused(line: Lines.nothingToSend)
        }
        if let first = inFlight[entry.target] { return .refused(line: first.line) }
        return await send(entry).result
    }

    /// Sends one outbox answer, and says whether a flush may go on to the next.
    private func send(_ entry: OutboxEntry) async -> (result: FlowResult, goOn: Bool) {
        guard let key = entry.key, let path = entry.path, let digest = entry.displayDigest else {
            return (.refused(line: Lines.nothingToSend), true)
        }
        let body = AnswerBody(
            answerId: entry.id, choice: key, condition: entry.condition, displayDigest: digest, givenAt: entry.givenAt,
            holdMs: entry.holdMs, outbox: true, path: path)
        let write = TrackedWrite(marks: [entry.target], answerId: entry.id)
        let line = Lines.sendingOffline(key: key, givenAt: Lines.hm(entry.givenAt.date, timeZone))
        begin(write, line: line, target: entry.target)
        switch await call(.answer(itemId: entry.target, body: body)) {
        case .accepted(let accepted):
            try? outbox.remove(id: entry.id)
            refreshQueued()
            await accept(write, accepted)
            return (.held(holdId: accepted.holdId), true)
        case .refused(let status, let refusal):
            end(write)
            let line = refusal.error.reason, forGood = Self.itemLevelRefusals.contains(status)
            if forGood || write.undoRequested {
                try? outbox.remove(id: entry.id)
                refreshQueued()
            }
            if !forGood, let wait = refusal.error.retryAfterS {
                retryNotBefore = now().addingTimeInterval(TimeInterval(wait))
            }
            if !write.undoRequested { show(outcome: line, tone: .neutral, target: entry.target) }
            return (.refused(line: line), forGood)
        case .lost:
            end(write)
            guard !write.undoRequested else {
                // John took it back while it was on its way: it does not wait to go again.
                try? outbox.remove(id: entry.id)
                refreshQueued()
                return (.refused(line: offlineLine), false)
            }
            show(outcome: Lines.queued, tone: .neutral, target: entry.target)
            return (.queued, false)
        }
    }

    /// `queued` as the outbox now holds it: the items its answers go to. A failed read leaves it as it was.
    private func refreshQueued() {
        guard let entries = try? outbox.all() else { return }
        queued = Set(entries.filter { $0.kind == .answer }.map(\.target))
    }

    // MARK: The write's life

    /// The tap: `write` is tracked, its items are `sending`, and the strip shows `line`, with Undo, until hera says when the
    /// hold ends.
    private func begin(_ write: TrackedWrite, line: String, target: String) {
        writes.append(write)
        for id in write.marks {
            inFlight[id] = InFlight(line: line, answerId: write.answerId)
        }
        sending.formUnion(write.marks)
        show(Strip(text: line, undoable: true, tone: .neutral, target: target, until: nil), owner: write)
    }

    /// hera's 202 for `write`: the hold's id and end, the receipt's text in place of the device's line, the 202's `target`;
    /// then the Undo John asked for meanwhile, a receipt already final (a replay), or a hold that ended before the 202.
    private func accept(_ write: TrackedWrite, _ accepted: HoldAccepted) async {
        write.holdId = accepted.holdId
        write.dueAt = accepted.dueAt.date
        if let text = accepted.receipt?.text {
            for id in write.marks where inFlight[id] != nil {
                inFlight[id]?.line = text
            }
        }
        if stripOwner === write, let shown = strip {
            let text = accepted.receipt?.text ?? shown.text
            show(
                Strip(text: text, undoable: true, tone: .neutral, target: accepted.target, until: accepted.dueAt.date),
                owner: write)
        }
        let early = earlyEnds.removeValue(forKey: accepted.holdId)
        if !writes.contains(where: \.awaitsAcceptance) { earlyEnds = [:] }
        if write.undoRequested {
            await cancel(write)
        } else if let answerId = write.answerId, let receipt = accepted.receipt,
                  Self.finalReceiptStates.contains(receipt.state), let itemId = write.marks.first {
            settle(itemId: itemId, answerId: answerId, receipt: receipt)
        } else if let early {
            ended(write, early)
        }
    }

    /// `write` is over: it is no longer tracked, and its items leave `sending`.
    private func end(_ write: TrackedWrite) {
        forget(write)
        clearSending(write.marks)
    }

    /// `write` can no longer be undone or settled by its hold.
    private func forget(_ write: TrackedWrite) {
        writes.removeAll { $0 === write }
    }

    private func clearSending(_ ids: [String]) {
        for id in ids {
            inFlight[id] = nil
        }
        sending.subtract(ids)
    }

    // MARK: The strip

    private func show(_ strip: Strip, owner: TrackedWrite?) {
        self.strip = strip
        stripOwner = owner
    }

    /// Shows `text` for 2 s, without Undo.
    private func show(outcome text: String, tone: StripTone, target: String) {
        let until = now().addingTimeInterval(Self.outcomeSeconds)
        show(Strip(text: text, undoable: false, tone: tone, target: target, until: until), owner: nil)
    }

    private func clearStrip() {
        strip = nil
        stripOwner = nil
    }

    /// Shows `line` for 2 s, and refuses with it.
    private func refuse(_ line: String, target: String) -> FlowResult {
        show(outcome: line, tone: .neutral, target: target)
        return .refused(line: line)
    }

    /// Whether the strip offers Undo for a write that `isOwn` does not name, a newer one, and its time is not up.
    private func undoStripIsLive(forOtherThan isOwn: (TrackedWrite) -> Bool) -> Bool {
        guard let strip, strip.undoable, let owner = stripOwner, !isOwn(owner) else { return false }
        return strip.until.map { now() < $0 } ?? true
    }

    /// The strip's target for a line about `write`: the strip's own while it shows the write, else its first item.
    private func stripTarget(of write: TrackedWrite) -> String {
        stripOwner === write ? strip?.target ?? "" : write.marks.first ?? ""
    }

    /// C11.7's `Offline · last synced {time}`, from when the device last heard hera.
    private var offlineLine: String {
        switch connection {
        case .live(let lastHeard): Lines.offline(lastSynced: Lines.hm(lastHeard, timeZone))
        case .offline(let lastSynced): Lines.offline(lastSynced: lastSynced.map { Lines.hm($0, timeZone) })
        }
    }

    /// The `{title}` of the strip's lines: the asker's title as the gateway sent it, `Positron item` while the text is
    /// withheld, and the item's id when the item gives no title.
    private static func title(of item: Item) -> String {
        item.withheld ? Lines.positronItem : item.asker.title ?? item.id
    }

    // MARK: Calls

    private enum Reply<Response> {
        case accepted(Response)
        case refused(status: Int, body: GatewayErrorBody)
        /// No answer the device could read: no listener answered, or what came back could not be read.
        case lost
    }

    private func call<Response>(_ endpoint: Endpoint<Response>) async -> Reply<Response> {
        do {
            return .accepted(try await client.call(endpoint))
        } catch let GatewayError.refused(status, body) {
            return .refused(status: status, body: body)
        } catch {
            return .lost
        }
    }
}

/// What an item in `sending` waits on: the line of its write, which refuses a second answer to it, and the answer's id for
/// an answer.
private struct InFlight {
    var line: String
    let answerId: String?
}

/// A write's call, its line on the strip, and the items it makes `sending`.
private struct WritePlan {
    let endpoint: Endpoint<HoldAccepted>
    let line: String
    let marks: [String]

    init(_ endpoint: Endpoint<HoldAccepted>, _ line: String, marks: [String]) {
        self.endpoint = endpoint
        self.line = line
        self.marks = marks
    }
}

/// A write of the flow's, from the tap until it can no longer be undone and its hold has settled.
private final class TrackedWrite {
    /// The items it makes `sending`.
    let marks: [String]
    /// The answer's id, for an answer.
    let answerId: String?
    let onCancel: (@MainActor () -> Void)?
    /// hera's hold and its end, once the 202 is back.
    var holdId: String?
    var dueAt: Date?
    /// For an answer queued offline: its outbox id, and until when Undo takes it back.
    var outboxId: String?
    var queuedUntil: Date?
    /// John asked to undo it.
    var undoRequested = false

    init(marks: [String], answerId: String?, onCancel: (@MainActor () -> Void)? = nil) {
        self.marks = marks
        self.answerId = answerId
        self.onCancel = onCancel
    }

    /// On its way to hera, with no 202 yet.
    var awaitsAcceptance: Bool {
        holdId == nil && outboxId == nil
    }

    /// Whether Undo can still take it back at `now`: a queued answer while its strip shows, a hold before its `due_at`, and a
    /// write whose 202 has not come back.
    func canUndo(at now: Date) -> Bool {
        guard !undoRequested else { return false }
        if outboxId != nil { return queuedUntil.map { now < $0 } ?? false }
        return dueAt.map { now < $0 } ?? true
    }
}
