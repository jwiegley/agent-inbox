import Foundation
import Observation
import os

/// What became of a tap (§6.5, §6.6, §9.5).
public enum FlowResult: Equatable, Sendable {
    /// hera took the write and holds it for its Undo window under `holdId` (C3.1).
    case held(holdId: String)
    /// The answer waits in the outbox until hera answers (§9.5).
    case queued
    /// Nothing is held: `line` is why, the device's own line (C11.1, C11.7) or hera's `error.reason`, shown as it stands.
    case refused(line: String)
    /// The device cannot tell what hera holds: hera's 2xx could not be read, or John asked to undo the answer before a 202
    /// that never came. There is no Undo to offer, a sync settles it, and `line`, on the strip for 2 s, says so: C11.2's
    /// uncertain line, or the offline line (rulings on Task 23's lost Undo and unreadable 2xx, Task 25b). Also hera's
    /// replay of a Reply or a held Chat whose receipt is final and does not put the text back, as `recorded`,
    /// `unconfirmed` or `uncertain`: nothing is held to undo, the text may be in the pane, and `line` is the receipt's
    /// (R1).
    case uncertain(line: String)
}

/// What became of John's Undo (M8): hera dropped the write (`undone`), or it will be dropped once its 202 comes back or a
/// sync shows its hold (`waiting`); hera or the connection refused it, `line` the strip's, as `Too late to undo: already
/// sent.` (`refused`); or there was nothing to undo (`nothing`). A screen that goes back to the item on an Undo goes on the
/// first two, and stays on the others.
public enum UndoOutcome: Equatable, Sendable {
    case undone
    case waiting
    case refused(line: String)
    case nothing
}

/// What became of a held Chat, Chat about this or No, then chat (C3.3): the tap's result; the session's chat that hera's 202
/// names, which the app opens at once, `nil` for anything but a 202; and whether hera asks first whether the text goes as a
/// command (C11.1's `confirm_command`), whose Yes sends it again with `asCommand` under the same `message_id`.
public struct HeldChat: Equatable, Sendable {
    public let result: FlowResult
    public let chatId: String?
    public let asksCommand: Bool

    public init(result: FlowResult, chatId: String?, asksCommand: Bool) {
        self.result = result
        self.chatId = chatId
        self.asksCommand = asksCommand
    }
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
/// refuses it. Each write on its way is tracked by itself, so that one write on an item never settles or overwrites
/// another's: a Mark read on an item whose answer is on its way leaves the answer's mark and its receipt's tracking alone
/// (ruling on Task 23's in-flight slot, Task 25b). A second answer to an item that is sending or queued is refused, since
/// hera takes one answer to an item.
///
/// A write settles once, by whichever comes first of what can settle it: hera's answer to its call or to its Undo, its hold's
/// end, or its answer's final receipt. An answer to a steward's question settles on `sent`, `Sent · the steward applies it at
/// its next turn`, and its item leaves `sending`; the flow then watches for the receipt the steward's turn leaves, `✓ Applied`
/// or what else it ends on, and shows that line for 2 s when a sync brings it, as it shows a card's `✓ Recorded`
/// (`awaitingSteward`; the ruling on RR1 of the first runs on the development gateway). The strip offers Undo only for a write that can still be undone, and no longer once its
/// Undo is under way. A write whose Undo John asked for before a 202 that never came back, an answer's that could not be read,
/// and a lost answer that may not wait in the outbox, may be held on hera all the same: the hold hera reported while its call
/// was out, or else a later sync, decides it (rulings on Task 23's lost Undo, Task 25b, and on F8, F9 and F23).
///
/// A Reply and a held Chat are answers to this machinery, each under its `message_id`, held and undone, tracked and settled
/// by its receipt as an answer is, but neither ever waits in the outbox (C3.3, §9.5): the text John wrote, a Reply's or a
/// No, then chat's, stays in its item's sheet draft (`sheetDrafts`) until hera takes it, and comes back there on an Undo, a
/// dropped hold or a refused receipt, so that it is never lost; a Positron item's draft is in memory only and goes when the
/// app leaves the front (C1.6).
///
/// A chat message waits in the outbox only while its chat is personal (C1.6, C3.4): the store takes a chat's messages
/// out of the outbox as it writes the chat's first Positron snapshot, the flow gives their texts back to the chat's
/// composer, in memory only, with `Not sent · Send` there and on the strip, and no entry whose chat the store holds as
/// Positron is ever sent or moved into a stored draft.
///
/// The flow belongs to one pairing. Once `InboxApp` closes it, as a revocation begins (`close()`), it refuses every write with
/// C11.1's `device_revoked` line before anything is signed, sends and keeps nothing, and drops every reply that comes back for
/// a call made before (ruling on Task 30's revocation, Task 30b).
@MainActor @Observable
public final class AnswerFlow {
    /// The line about John's latest write, or `nil`.
    public private(set) var strip: Strip?
    /// The items with a write on its way.
    public private(set) var sending: Set<String> = []
    /// The items whose answer waits in the outbox, kept in step with it, those an earlier launch left there among them.
    public private(set) var queued: Set<String> = []
    /// For each item in `sending`, the line its answer bar reads, from the oldest write on its way to it (M11; the ruling on
    /// F26): `Sending {key}` for an answer, and the write's own line, the device's or the 202's `receipt.text`, without its
    /// ` · Undo` for any other, whose Undo is the strip's.
    public private(set) var sendingLines: [String: String] = [:]
    /// The text John left unsent in each item's Reply or No, then chat sheet, by item id (C3.3, §9.5): a non-Positron item's
    /// text is mirrored to the store's draft under the item id, so that it outlives the app; its `message_id` and a Positron
    /// item's draft live in memory only (C1.6).
    public private(set) var sheetDrafts: [String: SheetDraft] = [:]
    /// Puts text back into the composer of the chat `chatId` with `line`, `nil` for none, and says whether an open chat took
    /// it. `InboxApp` sets it (Task 30) and routes the text to the `ChatModel` it keeps open for that chat, through
    /// `ChatModel.takeBack(text:line:)`. The flow calls it for every text it puts back (§9.5): a message whose Undo hera
    /// settles once the model that sent it has gone, and a message from the outbox that hera refuses at the flush, with
    /// `Not sent · Send`, or whose Undo hera settles. When it is not set, or no chat takes the text, the flow writes the text
    /// into the chat's stored draft itself, before what the draft keeps; a Positron chat's text is never stored (C1.6).
    /// `InboxApp` keeps a chat's `ChatModel` once its screen has closed while any hold of its is pending (`holdsPending(on:)`),
    /// so that its own Undo reaches it. A message that waited in the outbox for a chat that then turned Positron comes
    /// this way too, with `Not sent · Send`; while no chat takes it, the flow keeps it in memory for the chat's composer
    /// (`giveBack`).
    @ObservationIgnored public var putBack: (@MainActor (_ chatId: String, _ text: String, _ line: String?) -> Bool)?
    /// Reads the item `itemId` again from hera, whole, `nil` when it cannot be had. `InboxApp` sets it to its `whole(_:)`,
    /// which keeps what it reads as it keeps any whole copy. The flow calls it when hera refuses a Reply or a held Chat with
    /// 409 `item_changed` (C3.3): the item's digest is no longer the one the write carried, or the router's row could not
    /// be read, and either way the app reads the item again (`sheetItem(for:)`).
    @ObservationIgnored public var readAgain: (@MainActor (_ itemId: String) async -> Item?)?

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
    /// Where the flow notes what it does that nothing on the screen shows: ids only, never text (C1.6).
    private static let log = Logger(subsystem: "com.newartisans.agentinbox", category: "outbox")
    /// How long after an answer's request began a sync must have been served for its item, shown without that answer, to
    /// say hera never took it: a sync served sooner may come before hera took a slow request (ruling on Task 25b's I-2, Task
    /// 30b). The bound compares hera's `server_time` with the request's start by the device's clock, so that a device whose
    /// clock runs more than 60 s behind hera's ends such a write at its first sync (ruling on Task 30b's bound, Task 35b).
    private static let lostUndoBound: TimeInterval = 60

    private let client: GatewayClient
    private let outbox: Outbox
    private let holdMsSource: @MainActor () -> Int
    private let connectionSource: @MainActor () -> ConnectionState
    private let now: @Sendable () -> Date
    private let timeZone: TimeZone
    /// This device's id (C0.5), which a hold it placed names: a write other than an answer takes a hold it was not told of
    /// for its own only when this device placed it (ruling on F23); `nil` takes none.
    private let deviceId: String?

    /// The writes that can still be undone or are waiting for their hold to settle, oldest first.
    private var writes: [TrackedWrite] = []
    /// The writes whose items are `sending`, oldest first, each by itself: an answer's until its receipt settles, any other's
    /// until its hold ends, and either until hera refuses it (ruling on Task 23's in-flight slot, Task 25b).
    private var onTheirWay: [TrackedWrite] = []
    /// The write whose own line the strip shows, `nil` while it shows an outcome or a refusal.
    private var stripOwner: TrackedWrite?
    /// Holds that ended before the 202 that names them came back, kept while a write waits for its 202: with a short hold the
    /// stream can bring the hold's end before the answer to the call that placed it.
    private var earlyEnds: [String: Hold] = [:]
    /// The holds the flow has learned are its own, from a 202 or by taking one for an answer whose Undo waited: a later answer
    /// never takes one of them for its own, as a lagging stream could have it do (ruling on Task 25b's N-1, Task 30b). Hold
    /// ids are v4 UUIDs (C0.5), so a hold one write placed is never another's.
    private var ownHolds: Set<String> = []
    /// The answers John undid, by id, kept for the pairing's life: an outbox entry under one of them never goes, however the
    /// store kept it (ruling on Task 25b's M-1, Task 30b).
    private var undone: Set<String> = []
    /// The holds of chat messages and Send agains the flow tracked that hera applied, by id: hera may drop one of them
    /// yet, when its applier finds that the message may not go, as while a held Chat on the session is under way (C3.3),
    /// and the strip then says the drop's reason (`holdsChanged`; design §9.5). An id leaves when its drop is told.
    private var appliedMessageHolds: Set<String> = []
    /// The `message_id`s of Replies and held Chats hera has bound, as a 202 or an item's answer showed: a draft under one of
    /// them goes again under a new id (C3.1).
    private var boundMessageIds: Set<String> = []
    /// The `message_id` of each item's Chat about this that hera has not bound, with the digest it was written against, by
    /// item id: it keeps no draft, but goes again under the same id while the item and its digest are unchanged (C3.3).
    /// Memory only: an id, never text.
    private var unsentChatIds: [String: (messageId: String, digest: String)] = [:]
    /// The items whose answer the flow must learn from a sync though no write marks them and no sheet draft is kept for
    /// them: each Chat about this whose `message_id` it keeps unbound (S6), so that a sync showing hera took one binds it;
    /// and each steward's question whose answer of this device's is `sent` and not yet applied (`awaitingSteward`).
    /// `InboxApp.refresh` feeds their stored snapshots to `itemsChanged`, beside `sending` and the sheet drafts' items.
    public var itemsToWatch: Set<String> {
        Set(unsentChatIds.keys).union(takenDrafts.keys).union(awaitingSteward.values)
    }

    /// The answers of this device's that settled on the receipt `sent`, a steward's letter typed and not yet applied
    /// (C1.2, §12.4 B, step 4), by answer id, each with its item's id: the steward's next turn moves the receipt on,
    /// `applied`, `not_applied`, `refused` or `uncertain`, and the flow shows that receipt's line when a sync brings it
    /// (`stewardSettled`). Memory only, ids alone: an answer sent in an earlier launch, one given from a notification
    /// and another device's are not here, and say nothing on this device's strip.
    private var awaitingSteward: [String: String] = [:]

    /// Each Positron item's sheet draft that hera took on a call whose answer was lost, by item id, out of the sheet and in
    /// memory only, until its receipt is final (M18): it comes back when hera refuses or drops it, since a Positron item's
    /// text cannot be read back from its answer, and goes when hera records it, and at background either way (C1.6).
    private var takenDrafts: [String: SheetDraft] = [:]

    /// The texts of the messages that waited in the outbox for a chat that then turned Positron, by chat id, oldest
    /// first, each kept while no model of the chat is open to take it (`giveBack`): in memory only, until the chat's
    /// composer takes them as it loads (`takeTextsBack(for:)`) or the app's next purge of Positron text
    /// (`forgetPositronDrafts()`; C1.6, C3.4).
    private var textsBack: [String: [String]] = [:]
    /// The ids of the outbox's messages whose POST is out (`sendMessage`): one the store removes from the outbox
    /// meanwhile, as its chat turns Positron, is set aside until the call returns (`turnedWhileOut`), since only
    /// hera's answer says whether the message was sent (C3.4).
    private var messagesOut: Set<String> = []
    /// The ids of the messages set aside: on their way when the store took them out of the outbox, and so neither given
    /// back nor dropped until their call returns. The text of one hera did not take, a refusal or no answer, goes back
    /// then (`giveBackIfTurned`); one hera took is dropped.
    private var turnedWhileOut: Set<String> = []
    /// The ids of the outbox's messages hera took, a 202 or a 2xx the device could not read, that were no longer in the
    /// outbox then, and that the flow had not been handed as removed (`tookFromOutbox`): each is dropped from what the
    /// store hands over next, never given back as not sent.
    private var heraTook: Set<String> = []

    /// Each item as the flow read it again after hera's 409 `item_changed` on a Reply or a held Chat, by item id, in memory
    /// only (`sheetItem(for:)`): it goes when hera takes a write on the item, and a Positron item's at the purge (C1.6).
    private var rereadItems: [String: Item] = [:]
    /// The answer ids whose text the flow has put back into a sheet in this launch, so that a text John cleared after it came
    /// back does not come back again (`sheetDraft(for:form:)`).
    private var restoredAnswerIds: Set<String> = []
    private var flushing = false
    /// When the outbox may be flushed again, after hera asked to wait (`retry_after_s`).
    private var retryNotBefore: Date?
    /// Whether the pairing the flow writes for has ended (`close()`). A chat's model reads it too, so that a message it would
    /// keep while hera cannot be reached is refused instead (ruling on Task 30b's chat, Task 35b).
    private(set) var closed = false

    /// `holdMs` and `connection` are read at every write. `now` stamps `given_at` and times the strip, and `timeZone` is the
    /// zone of the clock times the strip shows. `deviceId` is this device's, the pairing's (`holdsChanged`).
    public init(
        client: GatewayClient, outbox: Outbox, holdMs: @escaping @MainActor () -> Int,
        connection: @escaping @MainActor () -> ConnectionState, now: @escaping @Sendable () -> Date, timeZone: TimeZone,
        deviceId: String? = nil
    ) {
        self.client = client
        self.outbox = outbox
        holdMsSource = holdMs
        connectionSource = connection
        self.now = now
        self.timeZone = timeZone
        self.deviceId = deviceId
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
    /// `answer_id` and `given_at`, as the offline answer does, so that a 202 lost on the way back is replayed, never doubled,
    /// when the answer may wait there, and is otherwise uncertain until a sync settles it (`lost`; rulings on F8 and F9). A
    /// 2xx that cannot be read settles `.uncertain` (`unreadable(_:)`). When John asked to undo it before a 202 that never
    /// came, it does not wait in the outbox: hera may hold it, so the Undo waits for a sync (`awaitSync(_:line:tone:)`).
    public func answer(_ item: Item, key: String, condition: String?, path: AnswerPath) async -> FlowResult {
        await answer(item, key: key, condition: condition, path: path, answerId: Ids.newUUID())
    }

    /// `answer(_:key:condition:path:)` under the new `answer_id` `answerId`, which `InboxApp` makes for a swipe answer, so that
    /// it knows its swipes by their answers (ruling on Task 30's swipes, Task 30b).
    func answer(_ item: Item, key: String, condition: String?, path: AnswerPath, answerId: String) async -> FlowResult {
        if closed { return .refused(line: Lines.deviceRevoked) }
        if item.hasUnknownValues { return refuse(Lines.answerInThePane, target: item.id) }
        if path == .swipe && item.risk.level != .routine { return refuse(Lines.riskyPath, target: item.id) }
        guard item.deviceCanAct, let digest = DisplayDigest.compute(for: item) else {
            return refuse(Lines.answerInThePane, target: item.id)
        }
        if queued.contains(item.id) { return .refused(line: queuedLine(item.id)) }
        if let first = firstOnItsWay(to: item.id) { return .refused(line: first.line) }

        let givenAt = WireTime(date: now()), holdMs = self.holdMs
        if case .offline = connection {
            return queue(item, key: key, condition: condition, path: path, answerId: answerId, givenAt: givenAt, holdMs: holdMs)
        }
        let body = AnswerBody(
            answerId: answerId, choice: key, condition: condition, displayDigest: digest, givenAt: givenAt, holdMs: holdMs,
            outbox: false, path: path)
        let write = TrackedWrite(marks: [item.id], answerId: answerId, target: item.id, key: key)
        if Self.showsPositronText(item) { write.withheldLine = Lines.answered(key: key, title: Lines.positronItem) }
        begin(write, line: Lines.answered(key: key, title: Self.title(of: item)))
        switch await call(.answer(itemId: item.id, body: body)) {
        case .accepted(let accepted):
            await accept(write, accepted)
            return .held(holdId: accepted.holdId)
        case .refused(_, let refusal):
            end(write)
            return write.undoRequested ? .refused(line: refusal.error.reason) : refuse(refusal.error.reason, target: item.id)
        case .unreadable:
            return unreadable(write)
        case .lost:
            if write.undoRequested { return awaitSync(write, line: offlineLine, tone: .neutral) }
            return lost(
                write, item: item, key: key, condition: condition, path: path, answerId: answerId, givenAt: givenAt,
                holdMs: holdMs)
        case .dropped:
            return .refused(line: Lines.deviceRevoked)
        }
    }

    /// The call of `write`, a live answer to `item` John has not asked to undo, came back with no status: hera may hold it
    /// all the same (rulings on F8 and F9). An answer that may wait in the outbox, routine and not a Positron item's, goes
    /// there under the same `answer_id` and `given_at`, and the same write keeps it, its `requestedAt` and the hold hera
    /// reported meanwhile under the Queued strip, its item no longer `sending`: an Undo within the strip's 2 s takes it out
    /// of the outbox and waits for a sync, as an Undo before a lost 202 does (`undo()`). Any other answer, and one the outbox
    /// cannot take, is never kept there (SEC-3): it is uncertain, its item stays `sending` with C11.2's uncertain line, and a
    /// sync settles it (`settleLostUncertain`).
    private func lost(
        _ write: TrackedWrite, item: Item, key: String, condition: String?, path: AnswerPath, answerId: String,
        givenAt: WireTime, holdMs: Int
    ) -> FlowResult {
        guard Self.mayWait(item), (try? outbox.enqueueAnswer(
            item: item, key: key, condition: condition, path: path, answerId: answerId, givenAt: givenAt, holdMs: holdMs))
            != nil
        else { return lostUncertain(write) }
        refreshQueued()
        stopSending(write)
        let until = now().addingTimeInterval(Self.outcomeSeconds)
        write.outboxId = answerId
        write.queuedUntil = until
        if !undoStripIsLive(besides: write) {
            show(Strip(text: Lines.queued, undoable: true, tone: .neutral, target: item.id, until: until), owner: write)
        }
        return .queued
    }

    /// `write`, a lost answer that may not wait in the outbox (ruling on F9): hera may hold it and apply it, so it is neither
    /// queued nor refused. It is tracked with its hold unknown, its item stays `sending`, and the strip shows C11.2's
    /// uncertain line for 2 s, unless a newer write's Undo strip is live. A hold hera reported while the call was out is
    /// taken as its own at once, with no DELETE, since John asked for no Undo; else a sync decides it, as for an Undo that
    /// waits (`learn`, `holdsChanged`), and one served at least 60 s after the request that shows the item without the answer
    /// drops it with C11.1's `risky_outbox` line.
    private func lostUncertain(_ write: TrackedWrite) -> FlowResult {
        write.holdUnknown = true
        if let held = write.heldBeforeReply { takeHold(write, holdId: held.holdId, dueAt: held.dueAt) }
        if !undoStripIsLive(besides: write) { show(outcome: Lines.uncertain, tone: .warning, target: write.target) }
        return .uncertain(line: Lines.uncertain)
    }

    /// Whether an answer to `item` may wait in the outbox: routine, and not a Positron item's (§9.5, §13.13).
    private static func mayWait(_ item: Item) -> Bool {
        item.risk.level == .routine && !item.positron
    }

    /// Keeps the answer in the outbox when it may wait there: routine, and not a Positron item's (§9.5, §13.13).
    private func queue(
        _ item: Item, key: String, condition: String?, path: AnswerPath, answerId: String, givenAt: WireTime, holdMs: Int
    ) -> FlowResult {
        guard Self.mayWait(item) else { return refuse(Lines.riskyOutbox, target: item.id) }
        do {
            try outbox.enqueueAnswer(
                item: item, key: key, condition: condition, path: path, answerId: answerId, givenAt: givenAt, holdMs: holdMs)
        } catch {
            return refuse(Lines.riskyOutbox, target: item.id)
        }
        refreshQueued()
        showQueued(answerId: answerId, target: item.id)
        return .queued
    }

    /// Shows `Queued: sends when hera answers` for the outbox's answer `answerId` to `target`, with Undo for 2 s.
    private func showQueued(answerId: String, target: String) {
        let until = now().addingTimeInterval(Self.outcomeSeconds)
        let write = TrackedWrite(marks: [], answerId: answerId, target: target)
        write.outboxId = answerId
        write.queuedUntil = until
        writes.append(write)
        show(Strip(text: Lines.queued, undoable: true, tone: .neutral, target: target, until: until), owner: write)
    }

    // MARK: Reply and held Chat (C3.3 "A Reply's and a held Chat's text in the app", §9.5)

    /// Sends John's `text` as a Reply to `item`, which the router types into the question's free-text row once its hold is
    /// due (C3.3). A Reply never waits in the outbox, whatever the item's risk.
    ///
    /// The device refuses, before anything is sent and in this order: a closed flow (`device_revoked`); an item that holds a
    /// value this build does not know (`Answer in the pane.`); an item whose Reply is not enabled via `router-text` (the
    /// escape's `reason` when it is disabled with one, else `Needs the pane for now`); an item the device cannot act on or
    /// digest (`Answer in the pane.`); a text `ReplyText` refuses; an item whose answer waits in the outbox, or that has a
    /// write on its way, with that write's line; and, offline, `Not sent · Send`. Every refusal but the first keeps the text
    /// in `sheetDrafts` with its line.
    ///
    /// Otherwise the Reply goes under the draft's `message_id`, while its digest is the item's, its text is the one sent and
    /// hera has bound no 202 to it, else under a new one, and the strip reads `Replied · {title} · Undo` until the 202's `receipt.text`. Its write is
    /// an answer to the flow's machinery, under its `message_id`, and carries the draft, which leaves `sheetDrafts` and the
    /// store at the 202. hera's refusal keeps the draft under the same id with its `error.reason`, since a refusal binds
    /// nothing; a call that comes back with no status keeps it with `Not sent · Send` and ends, so that John sends it again
    /// under the same id and hera replays one it took; and when John asked to undo it meanwhile, its Undo waits for a sync,
    /// as an answer's does (`awaitSync`). A 2xx that cannot be read settles `.uncertain` and drops the draft, as a 202 does.
    /// An Undo, a dropped hold and a receipt `refused` put the text back as an unsent draft under a new id; `unconfirmed`,
    /// `uncertain` and `recorded` do not, since the text may have been entered. A 202 whose hold was dropped as it came, as
    /// by an Undo John asked for during the call, and hera's replay whose receipt is final, are not held: `.refused` with
    /// `Not sent · Send`, the drop's reason or the receipt's text where the text is back in the sheet (M17); and for a
    /// replay whose final receipt does not put it back, `.uncertain` with the receipt's text, on which the sheet closes
    /// without saying the Reply was placed (R1).
    public func reply(_ item: Item, text: String) async -> FlowResult {
        if closed { return .refused(line: Lines.deviceRevoked) }
        if let line = replyRefusal(item, text: text) { return keepRefused(text, for: item, form: .reply, line: line) }
        guard let digest = DisplayDigest.compute(for: item) else {
            return keepRefused(text, for: item, form: .reply, line: Lines.answerInThePane)
        }
        let holdMs = self.holdMs
        let draft = sendingDraft(text, for: item, form: .reply, digest: digest)
        setDraft(draft, for: item.id)
        let write = TrackedWrite(marks: [item.id], answerId: draft.messageId, target: item.id, op: .reply)
        write.sheet = draft
        if Self.showsPositronText(item) { write.withheldLine = Lines.replied(nil) }
        begin(write, line: Lines.replied(Self.shownTitle(of: item)))
        let body = ReplyBody(messageId: draft.messageId, text: text, displayDigest: digest, holdMs: holdMs)
        return await send(write, .reply(itemId: item.id, body: body), draft: draft).result
    }

    /// What a Reply's or a held Chat's call came to: the tap's result, hera's 202 when it took the write, and hera's
    /// `error.code` when it refused it.
    private struct DialogOutcome {
        let result: FlowResult
        var accepted: HoldAccepted?
        var code: String?
    }

    /// Sends `write`, a Reply or a held Chat under its `message_id` (`write.answerId`), to `endpoint`, and settles what comes
    /// back, as both are settled (`reply(_:text:)`, `heldChat(on:text:asCommand:)`): hera's 202 binds the id, drops `draft`,
    /// the text the write carries, `nil` for Chat about this, and the unsent id kept for the item (`unsentChatIds`), and
    /// starts the hold; hera's refusal ends the write and keeps the text under the same id with its `error.reason`, as it
    /// stands, whatever its code, `placeholder_text`, `use_answer_bar` and `confirm_control` among them, the last asking
    /// nothing, since neither call can confirm a control (C3.3), and 409 `item_changed` has the item read again
    /// (`readItemAgain`); a 2xx that
    /// cannot be read drops the text and the kept id and settles `.uncertain`, after which the sheet closes, since the text
    /// may have been typed (M16); a call that comes back with no status keeps the text and the id with `Not sent · Send` and
    /// ends, or, when John asked to undo it meanwhile, waits for a sync. A refusal's line and `Not sent · Send` show on the
    /// strip for 2 s for a write that carries a sheet (`showUnsent`; S3), but for hera's 422 `confirm_command`, whose
    /// question is the sheet's to ask: the strip then reads `Not sent · Send` (R6). A 202 that is hera's replay of a write whose
    /// receipt is final is not held: `.refused` where the receipt put the text back, else `.uncertain` (M17, R1).
    private func send(_ write: TrackedWrite, _ endpoint: Endpoint<HoldAccepted>, draft: SheetDraft?) async -> DialogOutcome {
        let itemId = write.target, messageId = write.answerId ?? ""
        /// The text and the unsent id go: hera took the write.
        func release() {
            if draft != nil { dropDraft(itemId, messageId: messageId) }
            if unsentChatIds[itemId]?.messageId == messageId { unsentChatIds[itemId] = nil }
            if rereadItems[itemId] != nil { rereadItems[itemId] = nil }
        }
        switch await call(endpoint) {
        case .accepted(let accepted):
            boundMessageIds.insert(messageId)
            release()
            await accept(write, accepted)
            // Not held, though hera took it (M17; S6): its hold was dropped as the 202 came, by the Undo John asked for
            // during the call or otherwise, or the 202 is a replay whose receipt is final. Its line shows, and the screens
            // neither close nor push as if it were placed.
            if let line = write.notPlaced { return DialogOutcome(result: .refused(line: line)) }
            if accepted.replayed, let receipt = accepted.receipt, Self.finalReceiptStates.contains(receipt.state) {
                // A receipt that put the text back refuses with its line, and the sheet stays open on the draft. Any other
                // final receipt may have left the text in the pane (C3.3): no draft is kept, and the sheet closes on
                // `.uncertain` without saying the write was placed, the receipt's line on the strip (`settle`; R1).
                if Self.textBackStates.contains(receipt.state) {
                    return DialogOutcome(result: .refused(line: receipt.text ?? Lines.notSentSend))
                }
                guard let line = receipt.text else {
                    return DialogOutcome(
                        result: showUncertain(Lines.uncertain, tone: .warning, target: write.target, about: write))
                }
                return DialogOutcome(result: .uncertain(line: line))
            }
            return DialogOutcome(result: .held(holdId: accepted.holdId), accepted: accepted)
        case .refused(_, let refusal):
            end(write)
            keepUnsent(write, line: refusal.error.reason)
            // hera's `Send as a command?` is the sheet's to ask (`HeldChat.asksCommand`): the strip, which stays once the
            // sheet is closed, says only that nothing was sent (R6).
            let asksCommand = refusal.error.code == "confirm_command"
            showUnsent(write, line: asksCommand ? Lines.notSentSend : refusal.error.reason)
            // hera's `item_changed`: the item is read again, so that the next Send goes against it as it stands (C3.3).
            if refusal.error.code == "item_changed" { await readItemAgain(itemId) }
            return DialogOutcome(result: .refused(line: refusal.error.reason), code: refusal.error.code)
        case .unreadable:
            release()
            return DialogOutcome(result: unreadable(write))
        case .lost:
            if write.undoRequested {
                keepUnsent(write, line: offlineLine)
                return DialogOutcome(result: awaitSync(write, line: offlineLine, tone: .neutral))
            }
            end(write)
            keepUnsent(write, line: Lines.notSentSend)
            showUnsent(write, line: Lines.notSentSend)
            return DialogOutcome(result: .refused(line: Lines.notSentSend))
        case .dropped:
            return DialogOutcome(result: .refused(line: Lines.deviceRevoked))
        }
    }

    /// Reads the item `itemId` again after hera's 409 `item_changed` on a Reply or a held Chat (C3.3), through `readAgain`,
    /// and keeps the copy for the sheet (`sheetItem(for:)`): a copy with its text, since a withheld one could not be
    /// answered, and a Positron item's as a Positron draft is kept, in memory until the purge. A read that brings nothing
    /// leaves what the flow held; a pairing that ended meanwhile keeps nothing.
    private func readItemAgain(_ itemId: String) async {
        guard let readAgain, let item = await readAgain(itemId), !closed, item.id == itemId, !item.withheld else { return }
        rereadItems[itemId] = item
        if item.positron { turnPositron(itemId) }
    }

    /// The item a Reply's or a No, then chat's sheet opened on `item` shows and sends against: `item`, or the copy the flow
    /// read again after hera's 409 `item_changed` (`readItemAgain`), when that is no older, so that the question John reads
    /// before he sends again is the item as it now stands, and the write carries its digest. The text he typed stays in
    /// the sheet's draft meanwhile.
    public func sheetItem(for item: Item) -> Item {
        guard let read = rereadItems[item.id], read.rev >= item.rev else { return item }
        return read
    }

    /// Shows `line`, why `write` was not sent, on the strip for 2 s, where it carries a sheet's text and no newer write's Undo
    /// strip is live (S3): the strip that read `Replied · {title} · Undo` never just goes, as it would once John closed the
    /// sheet during the call (design §9.5: nothing about a write is silent). Chat about this, which carries none, leaves the
    /// line to the screen that asked (`ChatOpening`), so that it shows once.
    private func showUnsent(_ write: TrackedWrite, line: String) {
        guard write.sheet != nil, !undoStripIsLive(besides: write) else { return }
        show(outcome: line, tone: .neutral, target: write.target)
    }

    /// The line the device refuses a Reply of `text` to `item` with before anything is sent, `nil` when it may go:
    /// `reply(_:text:)` says in which order.
    private func replyRefusal(_ item: Item, text: String) -> String? {
        dialogRefusal(item, escape: Self.escapeRefusal(item.escapes.reply, via: .routerText), text: text)
    }

    /// The line the device refuses a Reply or a held Chat on `item` with before anything is sent, in their order, `nil` when
    /// it may go: `escape`, the item's escape's refusal, comes after an unknown value and before the item's own checks, and
    /// `text`, `nil` for Chat about this, which takes none, is checked by `ReplyText` after them.
    private func dialogRefusal(_ item: Item, escape: String?, text: String?) -> String? {
        if item.hasUnknownValues { return Lines.answerInThePane }
        if let escape { return escape }
        guard item.deviceCanAct, DisplayDigest.compute(for: item) != nil else { return Lines.answerInThePane }
        if let text, let line = ReplyText.refusal(text) { return line }
        if queued.contains(item.id) { return queuedLine(item.id) }
        if let first = firstOnItsWay(to: item.id) { return first.line }
        if case .offline = connection { return Lines.notSentSend }
        return nil
    }

    /// Why `escape` is not this call's (C1.2): its `reason` when it is disabled with one, else `Needs the pane for now`; `nil`
    /// when it is enabled via one of `vias`.
    private static func escapeRefusal(_ escape: Escape?, via vias: EscapeVia...) -> String? {
        guard let escape else { return Lines.needsThePaneForNow }
        if escape.enabled { return escape.via.map(vias.contains) == true ? nil : Lines.needsThePaneForNow }
        return escape.reason ?? Lines.needsThePaneForNow
    }

    /// Places a held Chat on `item` (C3.3, CC-46): Chat about this, via `router-chat`, with `text` `nil`, which the router
    /// chooses once its hold is due; or No, then chat, via `no-then-chat`, with John's `text`, which says what the agent
    /// should do differently, after the dialog's No. Neither ever waits in the outbox, whatever the item's risk, and neither
    /// has a swipe path.
    ///
    /// The device refuses as a Reply is refused (`reply(_:text:)`), in the same order, but for the escape: an item whose Chat
    /// is not enabled via `router-chat` or `no-then-chat`, or a `text` that does not fit its via, a text for `router-chat`,
    /// is refused with the escape's `reason` when it is disabled with one, else `Needs the pane for now`; and only a No,
    /// then chat's text is checked by `ReplyText`. A text given is kept in `sheetDrafts`, of form `.noThenChat`, as a Reply's
    /// is, on every refusal but a closed flow's, whatever the item's via now is, and goes under the same `message_id` while
    /// it is unbound; Chat about this keeps no draft, but keeps its `message_id` for the item (`unsentChatIds`), and goes
    /// again under it while the item's digest is unchanged and no 202 has bound it, so that hera replays one it took.
    ///
    /// Otherwise the strip reads `Chat · {title} · Undo` or `No, then chat · {title} · Undo` until the 202's `receipt.text`,
    /// and the write, of op `chat`, is held, undone, tracked and settled as a Reply's: its 202 gives `chatId`, the session's
    /// chat, unless it is not held, as a Reply's may not be (M17, R1), when it names none; hera's refusal shows its `error.reason`, and for 422 `confirm_command` asks first (`asksCommand`), its text and
    /// `message_id` kept, so that the Yes goes again with `asCommand` under the same id, the strip reading `Not sent · Send`
    /// meanwhile, never the question (R6); and a call that comes back with no
    /// status is refused with `Not sent · Send`, unless John asked to undo it meanwhile, when its Undo waits for a sync.
    /// `as_command` is `true` only for a No, then chat's text whose first non-blank character is `!` or `/`, as hera's
    /// `looks_like_command` reads it (`ReplyText.looksLikeCommand`), and only when `asCommand` says John confirmed it.
    public func heldChat(on item: Item, text: String?, asCommand: Bool) async -> HeldChat {
        func refused(_ line: String) -> HeldChat {
            HeldChat(result: .refused(line: line), chatId: nil, asksCommand: false)
        }
        if closed { return refused(Lines.deviceRevoked) }
        let noThenChat = item.escapes.chat?.via == .noThenChat
        /// Refuses at the tap, keeping the text of a No, then chat sheet, whatever the item's via now is.
        func refusedAtTheTap(_ line: String) -> HeldChat {
            guard let text else { return refused(line) }
            let kept = keepRefused(text, for: item, form: .noThenChat, line: line)
            return HeldChat(result: kept, chatId: nil, asksCommand: false)
        }
        if let line = heldChatRefusal(item, text: text, noThenChat: noThenChat) { return refusedAtTheTap(line) }
        guard let digest = DisplayDigest.compute(for: item) else { return refusedAtTheTap(Lines.answerInThePane) }
        let holdMs = self.holdMs
        let draft = noThenChat ? sendingDraft(text ?? "", for: item, form: .noThenChat, digest: digest) : nil
        let messageId = draft?.messageId ?? unsentChatId(for: item.id, digest: digest)
        if let draft { setDraft(draft, for: item.id) }
        let write = TrackedWrite(marks: [item.id], answerId: messageId, target: item.id, op: .chat)
        write.sheet = draft
        func heldLine(_ title: String?) -> String {
            noThenChat ? Lines.noThenChatHeld(title) : Lines.chatHeld(title)
        }
        if Self.showsPositronText(item) { write.withheldLine = heldLine(nil) }
        begin(write, line: heldLine(Self.shownTitle(of: item)))
        let command = noThenChat && asCommand && text.map(ReplyText.looksLikeCommand) == true
        let body = HeldChatBody(
            messageId: messageId, displayDigest: digest, text: noThenChat ? text : nil, asCommand: command, holdMs: holdMs)
        let outcome = await send(write, .heldChat(itemId: item.id, body: body), draft: draft)
        return HeldChat(
            result: outcome.result, chatId: outcome.accepted?.chatId, asksCommand: outcome.code == "confirm_command")
    }

    /// The `message_id` Chat about this on `itemId` goes under, written against `digest` (C3.3): the one kept for the item
    /// while its digest is the same and hera has bound no 202 to it, so that a Chat about this that hera took though its
    /// call came back with no answer goes again under its id and hera replays it; else a new one, kept from now on.
    private func unsentChatId(for itemId: String, digest: String) -> String {
        if let kept = unsentChatIds[itemId], kept.digest == digest, !boundMessageIds.contains(kept.messageId) {
            return kept.messageId
        }
        let messageId = Ids.newUUID()
        unsentChatIds[itemId] = (messageId, digest)
        return messageId
    }

    /// The line the device refuses a held Chat of `text` on `item`, a No, then chat when `noThenChat`, with before anything
    /// is sent, `nil` when it may go: `heldChat(on:text:asCommand:)` says in which order.
    private func heldChatRefusal(_ item: Item, text: String?, noThenChat: Bool) -> String? {
        let escape = Self.escapeRefusal(item.escapes.chat, via: .routerChat, .noThenChat)
            ?? (!noThenChat && text != nil ? Lines.needsThePaneForNow : nil)
        return dialogRefusal(item, escape: escape, text: noThenChat ? text ?? "" : nil)
    }

    /// The text John left unsent in `item`'s sheet of `form`, `nil` for none (C3.3, §9.5): the draft the flow keeps; else, for
    /// a non-Positron item no write on its way marks, a text the flow put back in an earlier launch, whose write went with the
    /// old process. That is the text of this device's answer of the form's path (`text` for a Reply, `chat` for a No, then
    /// chat) whose receipt says hera refused, dropped or cancelled it, once per answer id in a launch, with the receipt's
    /// `text` as its line; or the store's draft of an item whose sheet is of `form` and that holds no answer, or one whose
    /// receipt puts the text back. Either is kept from then on as any draft, under a new `message_id`, the store's text
    /// preferred, as John's latest.
    public func sheetDraft(for item: Item, form: SheetDraft.Form) -> SheetDraft? {
        if let kept = sheetDrafts[item.id] { return kept.form == form ? kept : nil }
        guard !closed, !item.positron, !isMarked(item.id) else { return nil }
        let stored = ((try? outbox.store.draft(chatId: item.id)) ?? nil).flatMap { $0.isEmpty ? nil : $0 }
        let text: String, line: String?
        if let answer = restorable(item.answer, form: form), let answerId = answer.answerId, let given = answer.text {
            restoredAnswerIds.insert(answerId)
            text = stored ?? given
            line = answer.receipt.text
        } else if let stored, Self.textForm(of: item) == form,
                  item.answer.map({ Self.textBackStates.contains($0.receipt.state) }) ?? true {
            text = stored
            line = nil
        } else {
            return nil
        }
        let draft = SheetDraft(
            form: form, text: text, messageId: Ids.newUUID(),
            displayDigest: DisplayDigest.compute(for: item) ?? item.displayDigest, line: line, positron: false)
        setDraft(draft, for: item.id)
        return draft
    }

    /// `answer` when it is this device's answer of `form`'s path, with its text, whose receipt puts the text back, and whose
    /// text the flow has not put back in this launch.
    private func restorable(_ answer: Answer?, form: SheetDraft.Form) -> Answer? {
        guard let answer, let answerId = answer.answerId, answer.by == .app, let deviceId, answer.deviceId == deviceId,
              answer.path == Self.answerPath(of: form), answer.text != nil,
              Self.textBackStates.contains(answer.receipt.state), !restoredAnswerIds.contains(answerId)
        else { return nil }
        return answer
    }

    /// Keeps `text` as John types it into `item`'s sheet of `form`, under a new `message_id`, since the kept one stands for
    /// the text it was written with (CC-18): hera may have bound it to that text on a call whose answer was lost; an empty
    /// `text` drops the draft and the store's copy.
    public func keepTyping(_ text: String, for item: Item, form: SheetDraft.Form) {
        guard !closed else { return }
        guard !text.isEmpty else { return dropDraft(item.id) }
        if let kept = sheetDrafts[item.id], kept.form == form, kept.text == text { return }
        var draft = sheetDrafts[item.id].flatMap { $0.form == form ? $0 : nil } ?? newDraft(text, for: item, form: form)
        if draft.text != text { draft.messageId = Ids.newUUID() }
        draft.text = text
        draft.positron = draft.positron || item.positron
        setDraft(draft, for: item.id)
    }

    /// Clears the line under the field of `itemId`'s sheet, keeping its text and `message_id`: the line repeats a question
    /// the sheet asks by itself, `Send as a command?`, and would stay under the field however John closed it (M12, R8). An
    /// item with no draft is left as it is.
    public func clearSheetLine(of itemId: String) {
        guard var draft = sheetDrafts[itemId], draft.line != nil else { return }
        draft.line = nil
        setDraft(draft, for: itemId)
    }

    /// The app left the front (C1.6): every Positron item's draft goes, the copy of one read again (`sheetItem(for:)`), and
    /// the text a write on a Positron item carries, so that an Undo or a refused receipt after it puts no Positron text
    /// back; and the texts kept for the composer of a chat that turned Positron (`textsBack`), those the store has not
    /// yet handed over among them. A message on its way is left to its call's return, as any message John sent is.
    public func forgetPositronDrafts() {
        _ = messagesTurnedPositron()
        textsBack = [:]
        for write in writes + onTheirWay where write.sheet?.positron == true {
            write.sheet = nil
        }
        let kept = sheetDrafts.filter { !$0.value.positron }
        if kept.count != sheetDrafts.count { sheetDrafts = kept }
        takenDrafts = [:]
        let read = rereadItems.filter { !$0.value.positron }
        if read.count != rereadItems.count { rereadItems = read }
    }

    /// The `{title}` of a dialog write's held line (C11.0, C11.2): the asker's title, `nil` for a withheld Positron item or
    /// one whose asker has none, whose line then names no title.
    public static func shownTitle(of item: Item) -> String? {
        item.withheld && item.positron ? nil : item.asker.title
    }

    /// The receipt states that put a sent text back into its sheet (C3.3): a refusal, a drop, and a cancel, which is an Undo.
    private static let textBackStates: Set<ReceiptState> = [.refused, .dropped, .cancelled]

    /// The answer `path` a text of `form` is recorded under (C3.3).
    private static func answerPath(of form: SheetDraft.Form) -> String {
        switch form {
        case .reply: "text"
        case .noThenChat: "chat"
        }
    }

    /// The sheet `item` takes text in: a Reply's via `router-text`, else a No, then chat's; `nil` for neither.
    private static func textForm(of item: Item) -> SheetDraft.Form? {
        if item.escapes.reply?.via == .routerText { return .reply }
        if item.escapes.chat?.via == .noThenChat { return .noThenChat }
        return nil
    }

    /// A new draft of `text` in `item`'s sheet of `form`, under a new `message_id`.
    private func newDraft(_ text: String, for item: Item, form: SheetDraft.Form) -> SheetDraft {
        SheetDraft(
            form: form, text: text, messageId: Ids.newUUID(),
            displayDigest: DisplayDigest.compute(for: item) ?? item.displayDigest, line: nil, positron: item.positron)
    }

    /// The draft a text of `form` to `item` goes as, written against `digest`: under the kept draft's `message_id` while that
    /// draft is of `form`, of the same digest and of the same text and hera has bound no 202 to it, else under a new one, so
    /// that a text John edited after a lost call is never sent under the id hera may have bound to the first (CC-18; the
    /// triage's Task 5 minor).
    private func sendingDraft(_ text: String, for item: Item, form: SheetDraft.Form, digest: String) -> SheetDraft {
        let kept = sheetDrafts[item.id]
        let reused = kept.flatMap {
            $0.form == form && $0.displayDigest == digest && $0.text == text && !boundMessageIds.contains($0.messageId)
                ? $0.messageId : nil
        }
        return SheetDraft(
            form: form, text: text, messageId: reused ?? Ids.newUUID(), displayDigest: digest, line: nil,
            positron: item.positron || kept?.positron == true)
    }

    /// Keeps `text` in `item`'s sheet of `form` with `line`, the refusal's, under the kept draft's `message_id` while its
    /// text is the same, else a new one, and refuses with `line`.
    private func keepRefused(_ text: String, for item: Item, form: SheetDraft.Form, line: String) -> FlowResult {
        var draft = sheetDrafts[item.id].flatMap { $0.form == form ? $0 : nil } ?? newDraft(text, for: item, form: form)
        if draft.text != text { draft.messageId = Ids.newUUID() }
        draft.text = text
        draft.line = line
        draft.positron = draft.positron || item.positron
        setDraft(draft, for: item.id)
        return .refused(line: line)
    }

    /// Keeps the text `write` carried in its item's sheet, under the same `message_id`, with `line`: no 202 bound the id.
    private func keepUnsent(_ write: TrackedWrite, line: String) {
        guard var draft = write.sheet, let itemId = write.marks.first else { return }
        draft.line = line
        setDraft(draft, for: itemId)
    }

    /// Puts the text `write` carries back into its item's sheet as an unsent draft, with `line`, under a new `message_id`,
    /// since hera has bound the old one: on an Undo, a dropped hold, and a receipt that puts it back (C3.3). It goes back once.
    private func putBackDraft(_ write: TrackedWrite, line: String?) {
        guard var draft = write.sheet, let itemId = write.marks.first else { return }
        write.sheet = nil
        boundMessageIds.insert(draft.messageId)
        restoredAnswerIds.insert(draft.messageId)
        draft.messageId = Ids.newUUID()
        draft.line = line
        setDraft(draft, for: itemId)
    }

    /// `write`'s answer settled with `receipt`: the text it carries goes back into its sheet when the receipt puts it back,
    /// else goes for good, from the write and, under its `message_id`, from the sheet.
    private func settleSheet(of write: TrackedWrite, receipt: Receipt) {
        guard let draft = write.sheet, let itemId = write.marks.first else { return }
        if Self.textBackStates.contains(receipt.state) { return putBackDraft(write, line: receipt.text) }
        write.sheet = nil
        dropDraft(itemId, messageId: draft.messageId)
    }

    /// A sync showed `item`, whose answer is the draft's text under its `message_id`, which hera took though the call came
    /// back with no answer: the draft goes, or, when the receipt puts the text back, comes back under a new id with the
    /// receipt's `text`. A Chat about this's unsent id that the item's answer names is bound likewise, and goes.
    private func learnDraft(from item: Item) {
        if item.positron { turnPositron(item.id) }
        if let kept = unsentChatIds[item.id], item.answer?.answerId == kept.messageId {
            boundMessageIds.insert(kept.messageId)
            unsentChatIds[item.id] = nil
        }
        learnTaken(from: item)
        guard let draft = sheetDrafts[item.id], let answer = item.answer, answer.answerId == draft.messageId else { return }
        boundMessageIds.insert(draft.messageId)
        if draft.positron, !Self.finalReceiptStates.contains(answer.receipt.state) {
            // A Positron item's text cannot be read back from its answer: kept aside until the receipt is final (M18).
            takenDrafts[item.id] = draft
            return dropDraft(item.id, messageId: draft.messageId)
        }
        guard Self.textBackStates.contains(answer.receipt.state) else {
            return dropDraft(item.id, messageId: draft.messageId)
        }
        putBack(draft, on: item.id, line: answer.receipt.text)
    }

    /// The draft hera took for `item`, kept aside (`takenDrafts`), learns its fate (M18): a final receipt under its id puts
    /// it back into the sheet when it puts text back and drops it otherwise; an answer that no longer names it, hera's
    /// hold of it undone, puts it back; one that names another's drops it; anything else keeps it. It comes back only into
    /// a sheet that holds no newer draft.
    private func learnTaken(from item: Item) {
        guard let taken = takenDrafts[item.id] else { return }
        let back: Bool
        if let answer = item.answer, answer.answerId == taken.messageId {
            guard Self.finalReceiptStates.contains(answer.receipt.state) else { return }
            back = Self.textBackStates.contains(answer.receipt.state)
        } else {
            back = item.answer == nil
        }
        takenDrafts[item.id] = nil
        guard back, sheetDrafts[item.id] == nil else { return }
        putBack(taken, on: item.id, line: item.answer?.receipt.text)
    }

    /// `draft`, whose `message_id` hera has bound, back into `itemId`'s sheet under a new one, with `line`.
    private func putBack(_ draft: SheetDraft, on itemId: String, line: String?) {
        restoredAnswerIds.insert(draft.messageId)
        var back = draft
        back.messageId = Ids.newUUID()
        back.line = line
        setDraft(back, for: itemId)
    }

    /// Keeps `draft` in `itemId`'s sheet, and its text in the store's draft unless it is a Positron item's, whose store copy,
    /// one an earlier personal draft left, goes instead (C1.6; S4).
    private func setDraft(_ draft: SheetDraft, for itemId: String) {
        if sheetDrafts[itemId] != draft { sheetDrafts[itemId] = draft }
        try? outbox.store.setDraft(draft.positron ? nil : draft.text, chatId: itemId)
    }

    /// Drops `itemId`'s draft, or only the one under `messageId`, and the store's copy, every time (S4).
    private func dropDraft(_ itemId: String, messageId: String? = nil) {
        if let messageId, let kept = sheetDrafts[itemId], kept.messageId != messageId { return }
        if sheetDrafts[itemId] != nil { sheetDrafts[itemId] = nil }
        try? outbox.store.setDraft(nil, chatId: itemId)
    }

    /// `itemId`'s item is Positron now (S4): its draft, and the text each write on it carries, are a Positron item's from
    /// now on, in memory only, and the store's copy goes.
    private func turnPositron(_ itemId: String) {
        for write in writes + onTheirWay where write.marks.contains(itemId) && write.sheet?.positron == false {
            write.sheet?.positron = true
        }
        guard var draft = sheetDrafts[itemId], !draft.positron else { return }
        draft.positron = true
        setDraft(draft, for: itemId)
    }

    /// Whether `itemId`'s item is Positron now, as the views ask when the app leaves the front, to close its Reply or No,
    /// then chat sheet (C1.6; S4): its draft says so, or its stored snapshot does, whatever the item the sheet was opened on
    /// said.
    public func isPositronNow(_ itemId: String) -> Bool {
        if sheetDrafts[itemId]?.positron == true { return true }
        return ((try? outbox.store.item(id: itemId)) ?? nil)?.positron == true
    }

    /// Whether a write the flow tracks marks `itemId`.
    private func isMarked(_ itemId: String) -> Bool {
        (writes + onTheirWay).contains { $0.marks.contains(itemId) }
    }

    // MARK: Other writes (§6.6, C3.3, C3.4)

    /// Makes the write `op`: Mark read, Not a question, Mark unread, More, Drop, Digest, `D-n undo`, Done for now or a batch
    /// read.
    ///
    /// While hera cannot be reached it is refused with `Offline · last synced {time}`. Otherwise the strip shows its line at
    /// once (appendix A), and Mark read, Not a question, Done for now and a batch read make their items `sending`. A Drop is
    /// bound to the item as shown, so it is refused with `Answer in the pane.` when the device cannot act on it. `digest` and
    /// `readBatch` need no item, and every other op needs the item it acts on. hera's refusal shows its `error.reason`, and a
    /// call no listener answers shows the offline line, for 2 s either way (§9.5: nothing about it is silent). When John asked
    /// to undo the write before a reply that never came, hera may hold it all the same: the Undo waits for a sync, as an
    /// answer's does (`awaitSync`, `holdsChanged`; ruling on F23). A 2xx that cannot be read settles `.uncertain`
    /// (`unreadable(_:)`).
    public func write(_ op: WriteOp, item: Item? = nil) async -> FlowResult {
        if closed { return .refused(line: Lines.deviceRevoked) }
        let target = Self.target(of: op, item: item), holdMs = self.holdMs
        if case .offline = connection { return refuse(offlineLine, target: target) }
        guard let plan = plan(op, item: item, holdMs: holdMs) else { return refuse(Lines.answerInThePane, target: target) }
        let write = TrackedWrite(marks: plan.marks, answerId: nil, target: target, op: plan.op, opTargets: plan.opTargets)
        if let item, Self.showsPositronText(item) {
            write.withheldLine = self.plan(op, item: item.withheldForm(), holdMs: holdMs)?.line
        }
        begin(write, line: plan.line)
        switch await call(plan.endpoint) {
        case .accepted(let accepted):
            await accept(write, accepted)
            return .held(holdId: accepted.holdId)
        case .refused(_, let refusal):
            end(write)
            return write.undoRequested ? .refused(line: refusal.error.reason) : refuse(refusal.error.reason, target: target)
        case .unreadable:
            return unreadable(write)
        case .lost:
            // hera may have taken it: an Undo John asked for meanwhile waits for a sync, as an answer's does (ruling on F23).
            if write.undoRequested { return awaitSync(write, line: offlineLine, tone: .neutral) }
            end(write)
            return refuse(offlineLine, target: target)
        case .dropped:
            return .refused(line: Lines.deviceRevoked)
        }
    }

    /// Shows the Undo strip `text` for a write another model placed, a chat message or a Send again (§7.2), and undoes it
    /// as the flow's own: `onCancel` runs once hera has dropped it on John's Undo. A drop of hera's own, before the hold
    /// was applied or after, runs nothing: the strip says its reason, and the message stays in its chat (`holdsChanged`).
    /// A replay whose hold hera no longer keeps (`dueAt` `nil`, M1) is over: there is nothing to undo, and no strip shows.
    public func track(_ accepted: HoldAccepted, text: String, onCancel: @escaping @MainActor () -> Void) {
        track(accepted, text: text, takesStrip: true, onCancel: onCancel)
    }

    /// `track(_:text:onCancel:)`, the strip shown only when `takesStrip`: a flush's message leaves a newer write's live Undo
    /// strip alone (ruling on F10's strip guard).
    private func track(
        _ accepted: HoldAccepted, text: String, takesStrip: Bool, onCancel: @escaping @MainActor () -> Void
    ) {
        guard !closed, let dueAt = accepted.dueAt?.date else { return }
        let write = TrackedWrite(marks: [], answerId: nil, target: accepted.target, onCancel: onCancel)
        write.isMessage = true
        write.holdId = accepted.holdId
        write.dueAt = dueAt
        ownHolds.insert(accepted.holdId)
        writes.append(write)
        guard takesStrip else { return }
        let strip = Strip(
            text: text, undoable: true, tone: .neutral, target: accepted.target, until: dueAt,
            holdId: accepted.holdId)
        show(strip, owner: write)
    }

    /// What a write sends, the strip's line for it, and the items it makes `sending`; `nil` when the op needs an item it was
    /// not given, or a Drop the device cannot bind to the item.
    private func plan(_ op: WriteOp, item: Item?, holdMs: Int) -> WritePlan? {
        switch op {
        case .digest(let steward):
            let endpoint = Endpoint.digest(steward: steward, body: HoldBody(holdMs: holdMs))
            return WritePlan(endpoint, Lines.digest(steward: steward), marks: [], op: .digest, opTargets: nil)
        case .readBatch(let ids):
            let endpoint = Endpoint.readBatch(body: ReadBatchBody(ids: ids, holdMs: holdMs))
            return WritePlan(endpoint, Lines.markedReadNotices(ids.count), marks: ids, op: .readBatch, opTargets: ids)
        default:
            break
        }
        guard let item else { return nil }
        let title = Self.title(of: item), qId = item.native.qId ?? Ids.shortId(item.id)
        switch op {
        case .read:
            let body = ReadBody(read: true, reason: "read", holdMs: holdMs)
            return WritePlan(
                .read(itemId: item.id, body: body), Lines.markedRead(title), marks: [item.id], op: .read, opTargets: [item.id])
        case .noise:
            let body = ReadBody(read: true, reason: "noise", holdMs: holdMs)
            return WritePlan(
                .read(itemId: item.id, body: body), Lines.noise(title), marks: [item.id], op: .read, opTargets: [item.id])
        case .unread:
            let body = ReadBody(read: false, reason: nil, holdMs: holdMs)
            return WritePlan(
                .read(itemId: item.id, body: body), Lines.markedUnread(title), marks: [], op: .unread, opTargets: [item.id])
        case .more:
            return WritePlan(
                .more(itemId: item.id, body: HoldBody(holdMs: holdMs)), Lines.more(qId: qId), marks: [], op: .more,
                opTargets: [item.id])
        case .drop:
            guard item.deviceCanAct, let digest = DisplayDigest.compute(for: item) else { return nil }
            let body = DropBody(displayDigest: digest, holdMs: holdMs)
            return WritePlan(
                .drop(itemId: item.id, body: body), Lines.drop(qId: qId), marks: [], op: .drop, opTargets: [item.id])
        case .undoDecision(let steward, let decision):
            let body = UndoDecisionBody(holdMs: holdMs)
            return WritePlan(
                .undoDecision(steward: steward, decision: decision, body: body), Lines.decisionUndo(decision, steward: steward),
                marks: [], op: .undoDecision, opTargets: nil)
        case .done(let chatId):
            return WritePlan(
                .done(chatId: chatId, body: HoldBody(holdMs: holdMs)), Lines.doneForNow(title), marks: [chatId], op: .done,
                opTargets: [chatId])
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
    /// the hold, its items leave `sending`, and the write's `onCancel` runs. hera's refusal shows its `error.reason`, which
    /// for a hold already applied is `Too late to undo: already sent.`
    ///
    /// The strip stops offering Undo at the tap. While a write's Undo is under way, that write keeps Undo's place, so that a
    /// second tap before hera answers undoes nothing older. A queued answer the store cannot remove keeps its write, its strip
    /// and Undo, so that John can take it back again.
    ///
    /// An answer John undoes is remembered as undone, and its outbox entry, an answer queued or one from the outbox on its
    /// way, leaves the outbox at the tap: `flush` never sends an entry under an undone answer's id, should the store keep it
    /// (ruling on Task 25b's M-1, Task 30b). Returns what became of it (`UndoOutcome`; M8).
    @discardableResult
    public func undo() async -> UndoOutcome {
        guard !closed else { return .nothing }
        let at = now()
        // The write whose Undo the strip offers, which a flush's newer write leaves on the strip (ruling on F10's strip guard),
        // else the newest that can still be undone.
        let shown = strip?.undoable == true ? stripOwner.flatMap { isTracked($0) && $0.inWindow(at: at) ? $0 : nil } : nil
        guard let write = shown ?? writes.last(where: { $0.undoRequested || $0.inWindow(at: at) }), !write.undoRequested
        else { return .nothing }
        if let answerId = write.answerId { undone.insert(answerId) }
        if let outboxId = write.outboxId {
            guard write.requestedAt != nil else {
                guard removeFromOutbox(outboxId) else { return .refused(line: Lines.queued) }
                forget(write)
                return .undone
            }
            // A live answer whose call was lost (ruling on F8): hera may hold it. It leaves the outbox, or, should the store
            // keep it, never goes from there (`undone`), and its Undo waits for a sync, its item `sending` again.
            removeFromOutbox(outboxId)
            write.outboxId = nil
            write.queuedUntil = nil
            write.undoRequested = true
            onTheirWay.append(write)
            refreshSending()
            _ = awaitSync(write, line: offlineLine, tone: .neutral)
            return .waiting
        }
        write.undoRequested = true
        if let answerId = write.answerId { removeFromOutbox(answerId) }
        if stripOwner === write { clearStrip() }
        // Without its 202 the write has no hold to name yet: the 202 sends the DELETE.
        return await cancel(write)
    }

    /// Asks hera to drop `write`'s hold, and settles the device's side by its answer. A 2xx says hera dropped it, whether or
    /// not its body can be read. Returns what became of the Undo: `waiting` for a write whose 202 has not come back.
    @discardableResult
    private func cancel(_ write: TrackedWrite) async -> UndoOutcome {
        guard let holdId = write.holdId else { return .waiting }
        write.undoRequested = true
        switch await call(.cancelHold(id: holdId)) {
        case .accepted, .unreadable:
            cancelled(write)
            return .undone
        case .refused(let status, let refusal):
            undoRefused(write, status: status)
            showLate(refusal.error.reason, tone: .neutral, target: write.target, about: write)
            return status == 404 ? .undone : .refused(line: refusal.error.reason)
        case .lost:
            // hera may not have had it: the hold stands, to be undone again while it can, or settled by its end.
            write.undoRequested = false
            showLate(offlineLine, tone: .neutral, target: write.target, about: write)
            return .refused(line: offlineLine)
        case .dropped:
            return .nothing
        }
    }

    /// hera refused to drop `write`'s hold with `status` (C3.3). 409 `hold_applied`: the hold took effect, and the write
    /// settles as an applied hold does. 404 `hold_not_found`: hera holds nothing for it, so no end or receipt will come, and it
    /// ends. Any other refusal is of the request itself, and the hold stands, to be undone again while it can, or settled by
    /// its end.
    private func undoRefused(_ write: TrackedWrite, status: Int) {
        switch status {
        case 409: settleApplied(write)
        case 404:
            end(write)
            dropped(write, line: Lines.notSentSend)
            putBackDraft(write, line: nil)
        default: write.undoRequested = false
        }
    }

    /// `write` is dropped on hera: its items leave `sending`, its strip clears, the text it carries goes back into its sheet,
    /// and its `onCancel` runs, once, whether hera's answer to the DELETE or the hold's end says so first.
    private func cancelled(_ write: TrackedWrite) {
        guard isTracked(write) else { return }
        end(write)
        dropped(write, line: Lines.notSentSend)
        putBackDraft(write, line: nil)
        write.onCancel?()
    }

    /// `write`'s hold, which hera placed, was dropped or cancelled: it is not placed, `line` saying so when its 202 comes
    /// back after (M17), and its `message_id`, a Reply's or a held Chat's, is bound on hera, so that it never goes again,
    /// nor stays kept for Chat about this (S6; the triage's Task 6 minor).
    private func dropped(_ write: TrackedWrite, line: String) {
        if write.notPlaced == nil { write.notPlaced = line }
        guard let messageId = write.answerId, write.op == .reply || write.op == .chat else { return }
        boundMessageIds.insert(messageId)
        if let itemId = write.marks.first, unsentChatIds[itemId]?.messageId == messageId { unsentChatIds[itemId] = nil }
    }

    // MARK: What the gateway reports (§6.5, C2.3)

    /// Settles each answer in `sending` whose receipt in `items`, matched by its `answer_id`, has reached a final state: the
    /// item leaves `sending`, and the strip shows the receipt's text for 2 s, with `success` for `recorded` and `applied` and
    /// `warning` for `unconfirmed` and `uncertain`, unless a newer write's Undo strip is live.
    ///
    /// The feed is the stored snapshot of every item in `sending` after each change and each sync, changed or not, and in the
    /// stream or out of it (`InboxApp.refresh`): an answer whose Undo waits for a sync learns its fate only from an item it is
    /// shown. `serverTime` is hera's `server_time` on the sync page that brought the store to hera's head, the last of a
    /// catch-up, so that `items` shows all hera held when it served that page; `nil` for an earlier page of a catch-up, which
    /// may not yet carry the answer, a frame of the stream or a refresh with no page (`SyncChange.serverTime`).
    ///
    /// An answer whose Undo waits for a sync learns its fate from its item's `answer` (rulings on Task 23's lost Undo, Task
    /// 25b, and on Task 25b's I-2, Task 30b): held under a hold the item names, its DELETE goes at once; past its hold, it can
    /// no longer be undone, the strip says `Too late to undo: already sent.`, and its receipt settles it; and an item without
    /// that answer drops it, since hera holds nothing of it, but only when `serverTime` is at least 60 s after the answer's
    /// request began, since hera may not have taken a slow request when it served an earlier sync. An answer still waiting
    /// for the reply to its call keeps the hold its item's `answer` names for it, so that an Undo that then waits for a sync
    /// takes that hold at once (`awaitSync`).
    ///
    /// A lost answer that may not wait, which John has not asked to undo (ruling on F9), learns its fate the same way, but
    /// for its Undo: a hold the item names is taken as its own with no DELETE, an answer past its hold settles by its receipt
    /// with no `Too late to undo` line, and a sync 60 s on that shows the item without it drops it with C11.1's
    /// `risky_outbox` line, unless a newer write's Undo strip is live.
    ///
    /// A sheet draft whose `message_id` an item's answer names was taken by hera though its call came back with no answer:
    /// it goes, or, when the receipt puts the text back, comes back under a new id with the receipt's `text` (C3.3). The
    /// feed holds the stored items of the sheet drafts too (`InboxApp.refresh`), whose items have left `sending`.
    ///
    /// An answer to a steward's question that settled on `sent` settles a second time when its receipt moves on, the
    /// steward's turn having come: the strip shows that receipt's text for 2 s, with the tones above, unless a newer
    /// write's Undo strip is live (`stewardSettled`). The feed holds those questions too (`itemsToWatch`).
    public func itemsChanged(_ items: [Item], serverTime: WireTime? = nil) {
        takeMessagesTurnedPositron()
        for item in items {
            for write in writes where write.holdUnknown && write.answerId != nil && write.marks.contains(item.id) {
                learn(write, from: item, serverTime: serverTime)
            }
            if let answer = item.answer, let holdId = answer.holdId {
                for write in answersAwaitingReply(to: item.id) where write.answerId == answer.answerId {
                    write.heldBeforeReply = (holdId, answer.dueAt)
                }
            }
            guard let answer = item.answer, let answerId = answer.answerId,
                  Self.finalReceiptStates.contains(answer.receipt.state),
                  onTheirWay.contains(where: { $0.answerId == answerId && $0.marks.contains(item.id) })
            else { continue }
            settle(itemId: item.id, answerId: answerId, receipt: answer.receipt)
        }
        for item in items {
            learnDraft(from: item)
            stewardSettled(item)
        }
    }

    /// `item`, a steward's question whose answer of this device's settled on `sent`, as a sync shows it now. While the
    /// receipt is `sent` still, nothing: the steward has not had its turn. Once it has moved on, the receipt's line
    /// shows for 2 s, `✓ Applied` in the confirmed tone as a card's `✓ Recorded` is, a default's `not_applied` and a
    /// closed question's refusal plainly, `uncertain` as a warning, unless a newer write's Undo strip is live; and the
    /// answer is watched no longer. An item that no longer holds that answer, another having taken its place, says
    /// nothing of it, and it is let go.
    private func stewardSettled(_ item: Item) {
        for (answerId, itemId) in awaitingSteward where itemId == item.id {
            guard let answer = item.answer, answer.answerId == answerId else {
                awaitingSteward[answerId] = nil
                continue
            }
            guard answer.receipt.state != .sent, Self.finalReceiptStates.contains(answer.receipt.state) else { continue }
            awaitingSteward[answerId] = nil
            guard let text = answer.receipt.text, !undoStripIsLive else { continue }
            show(outcome: text, tone: Self.tone(of: answer.receipt.state), target: item.id)
        }
    }

    /// Settles the flow's writes whose holds ended (C2.3). An applied hold can no longer be undone, and the items of a write
    /// other than an answer leave `sending`; an answer's leave when its receipt settles. A cancelled hold clears its strip,
    /// and a dropped one shows its `reason.text` for 2 s, unless a newer write's Undo strip is live; either way its items
    /// leave `sending`. A settled write's Undo strip goes with it.
    ///
    /// The feed is the holds each change of the engine brought, not the stored ones (`InboxApp.refresh`): a stored hold fed
    /// again could hand a hold that is long over to an Undo that waits.
    ///
    /// A held answer hold on the item of an answer whose Undo waits for a sync, placed by this device, is taken for that
    /// answer's, and its DELETE goes at once (ruling on Task 23's lost Undo, Task 25b); another device's is never taken, as a
    /// lost answer that may not wait sends no DELETE whose 404 would set it right (the re-review of slice C). A held answer
    /// hold on the item of an answer still waiting for the reply to its call is kept for that answer, on the same terms, so
    /// that an Undo that then waits for a sync takes it at once (`awaitSync`): a sync brings each state of a hold once, and
    /// after `held` the next is its end, so a cancelled end of the hold kept lets go of it, since a write with no hold id has
    /// sent no DELETE. A hold the flow has learned is its own, from a 202 or by taking one, is never taken again for a later
    /// answer, however late a lagging stream brings it (ruling on Task 25b's N-1, Task 30b). Other holds the flow did not place
    /// are not its own and are passed over.
    ///
    /// Every other held write takes the same path (ruling on F23): a held hold of the write's op on its target, the ids of a
    /// batch, or for a Digest or `D-n undo`, whose hold names the steward's chat, on any target while no other write of its op
    /// waits for its 202 (the re-review of slice C), and placed by this device (`deviceId`), is the write's own, kept while its
    /// call is out and taken, its DELETE going at once, once its Undo waits for a sync. A sync served at least 60 s after the
    /// request of such a write whose Undo waits, `serverTime` as `itemsChanged` takes it, that has brought no such hold drops
    /// it, since no answer on an item says its fate.
    ///
    /// A chat message's hold, or a Send again's, that hera drops after it applied it, the flow no longer tracking the
    /// write, shows the drop's `reason.text` for 2 s all the same, once, unless a newer write's Undo strip is live, whether
    /// or not the chat is on screen (design §9.5: no outcome is silent). Nothing goes back into the composer: the message
    /// stays in its chat as hera marks it, with Send again where hera offers it (C2.2).
    public func holdsChanged(_ holds: [Hold], serverTime: WireTime? = nil) {
        takeMessagesTurnedPositron()
        for hold in holds {
            if let write = writes.first(where: { $0.holdId == hold.holdId }) {
                ended(write, hold)
            } else if hold.state == .held, !ownHolds.contains(hold.holdId) {
                if let waiting = writes.first(where: { $0.holdUnknown && mayTake(hold, for: $0) }) {
                    takeHold(waiting, holdId: hold.holdId, dueAt: hold.dueAt)
                } else {
                    for write in awaitingReply(placing: hold) {
                        write.heldBeforeReply = (hold.holdId, hold.dueAt)
                    }
                }
            } else if hold.state != .held {
                if hold.state == .cancelled {
                    for write in writes where write.heldBeforeReply?.holdId == hold.holdId {
                        write.heldBeforeReply = nil
                    }
                }
                if hold.state == .dropped, appliedMessageHolds.remove(hold.holdId) != nil, let text = hold.reason?.text,
                   !undoStripIsLive {
                    show(outcome: text, tone: .neutral, target: hold.target)
                }
                if writes.contains(where: \.awaitsAcceptance) { earlyEnds[hold.holdId] = hold }
            }
        }
        if let serverTime { dropUnheld(by: serverTime) }
    }

    /// The answers to `itemId` still waiting for the reply to their call, a lost one under the Queued strip among them (ruling
    /// on F8).
    private func answersAwaitingReply(to itemId: String) -> [TrackedWrite] {
        writes.filter { $0.answerId != nil && $0.mayBeHeldUnseen && $0.marks.contains(itemId) }
    }

    /// The writes still waiting for the reply to their call that `hold` could be the hold of.
    private func awaitingReply(placing hold: Hold) -> [TrackedWrite] {
        writes.filter { $0.mayBeHeldUnseen && mayTake(hold, for: $0) }
    }

    /// Whether `write` may take `hold`, a held hold the flow has not learned is its own (`TrackedWrite.places`). A Digest or a
    /// `D-n undo`, whose hold names the steward's chat, which the device cannot know, takes one only while no other write of
    /// its op waits for its 202, so that a hold that may be that write's is never taken, nor dropped by an Undo John did not
    /// ask of it (the re-review of slice C).
    private func mayTake(_ hold: Hold, for write: TrackedWrite) -> Bool {
        guard write.places(hold, deviceId: deviceId) else { return false }
        guard write.answerId == nil, write.opTargets == nil else { return true }
        return !writes.contains { $0 !== write && $0.op == write.op && $0.awaitsAcceptance }
    }

    /// Drops each write other than an answer whose Undo waits for a sync, once a sync served at `serverTime`, at least 60 s
    /// after its request began, has brought no hold of it (ruling on F23): hera holds nothing of it, and the drop shows
    /// nothing new.
    private func dropUnheld(by serverTime: WireTime) {
        for write in writes where write.holdUnknown && write.answerId == nil {
            guard let requestedAt = write.requestedAt,
                  serverTime.date >= requestedAt.addingTimeInterval(Self.lostUndoBound)
            else { continue }
            end(write)
        }
    }

    /// What `item`, as of hera's `serverTime`, says of `write`, an answer whose hold the device does not know: held, past its
    /// hold, or not hera's at all, which only a sync served at least 60 s after the request began can say (ruling on Task
    /// 25b's I-2, Task 30b). For an answer whose Undo waits, a held one is undone at once and one past its hold reads `Too
    /// late to undo`; for a lost answer that may not wait, whose Undo John did not ask for (ruling on F9), a held one is taken
    /// as its own, one past its hold settles by its receipt, and one hera never had leaves with C11.1's `risky_outbox` line.
    private func learn(_ write: TrackedWrite, from item: Item, serverTime: WireTime?) {
        guard let answer = item.answer, answer.answerId == write.answerId else {
            if let serverTime, let requestedAt = write.requestedAt,
               serverTime.date >= requestedAt.addingTimeInterval(Self.lostUndoBound) {
                end(write)
                if !write.undoRequested, !undoStripIsLive {
                    show(outcome: Lines.riskyOutbox, tone: .neutral, target: item.id)
                }
            }
            return
        }
        if let holdId = answer.holdId {
            takeHold(write, holdId: holdId, dueAt: answer.dueAt)
        } else if write.undoRequested {
            // Past its hold: hera has sent it, the Undo comes too late, and the receipt settles it, at once when it is final.
            write.holdUnknown = false
            forget(write)
            if Self.finalReceiptStates.contains(answer.receipt.state) {
                settleSheet(of: write, receipt: answer.receipt)
                stopSending(write)
            }
            show(outcome: Lines.tooLateToUndo, tone: .neutral, target: item.id)
        } else {
            // Past its hold, with no Undo asked: it can no longer be undone, and its receipt settles it (`itemsChanged`).
            write.holdUnknown = false
            forget(write)
        }
    }

    /// `write`, whose hold the device did not know, learns the hold hera keeps it under, which is the flow's own from now on;
    /// a write whose Undo waits is undone at once, as it would have been when its 202 came back.
    private func takeHold(_ write: TrackedWrite, holdId: String, dueAt: WireTime?) {
        guard write.holdUnknown else { return }
        write.holdUnknown = false
        write.holdId = holdId
        write.dueAt = dueAt?.date
        ownHolds.insert(holdId)
        if write.undoRequested { Task { await self.cancel(write) } }
    }

    /// Clears a strip whose time is up.
    public func tick(now: Date) {
        if let until = strip?.until, now >= until { clearStrip() }
    }

    /// `write`'s hold ended as `hold` says, unless the write has settled already.
    private func ended(_ write: TrackedWrite, _ hold: Hold) {
        guard isTracked(write) else { return }
        switch hold.state {
        case .applied:
            settleApplied(write)
        case .cancelled:
            cancelled(write)
        case .dropped:
            end(write)
            dropped(write, line: hold.reason?.text ?? Lines.notSentSend)
            putBackDraft(write, line: hold.reason?.text)
            if let text = hold.reason?.text, !undoStripIsLive {
                show(outcome: text, tone: .neutral, target: hold.target)
            }
        default:
            break
        }
    }

    /// `write`'s hold took effect: it can no longer be undone, and the items of a write other than an answer leave `sending`;
    /// an answer's leave when its receipt settles. A chat message's hold, or a Send again's, is remembered as applied, for
    /// the drop hera may still tell of it (`appliedMessageHolds`). A write that has settled already is left as it is.
    private func settleApplied(_ write: TrackedWrite) {
        guard isTracked(write) else { return }
        forget(write)
        if write.answerId == nil { stopSending(write) }
        if write.isMessage, let holdId = write.holdId { appliedMessageHolds.insert(holdId) }
    }

    /// The answer `answerId` to `itemId` settled with `receipt`: its writes leave `sending` and can no longer be undone, the
    /// text a Reply's or a No, then chat's carries goes back into its sheet or for good by the receipt's state
    /// (`settleSheet`), and no other write on the item is touched. One that settled on `sent` is watched on for the
    /// receipt the steward's turn leaves (`awaitingSteward`).
    private func settle(itemId: String, answerId: String, receipt: Receipt) {
        for write in onTheirWay + writes where write.answerId == answerId {
            settleSheet(of: write, receipt: receipt)
        }
        onTheirWay.removeAll { $0.answerId == answerId }
        refreshSending()
        for write in writes where write.answerId == answerId {
            forget(write)
        }
        // A steward's letter typed and not yet applied: the receipt its turn leaves is shown when it comes.
        if receipt.state == .sent { awaitingSteward[answerId] = itemId }
        guard let text = receipt.text, !undoStripIsLive else { return }
        show(outcome: text, tone: Self.tone(of: receipt.state), target: itemId)
    }

    /// hera answered `write` with a 2xx the device could not read (ruling on Task 23's unreadable 2xx, Task 25b). hera holds
    /// it, under a hold the device does not know, so it settles uncertain: no Undo, and C11.2's uncertain line for 2 s. An
    /// answer stays `sending` until a sync settles it by its receipt, and an Undo John asked for meanwhile waits for that
    /// sync; any other write's items leave `sending` at once, since no receipt settles them.
    private func unreadable(_ write: TrackedWrite) -> FlowResult {
        guard write.answerId != nil else {
            end(write)
            return showUncertain(Lines.uncertain, tone: .warning, target: write.target, about: write)
        }
        if write.undoRequested { return awaitSync(write, line: Lines.uncertain, tone: .warning) }
        forget(write)
        return showUncertain(Lines.uncertain, tone: .warning, target: write.target, about: write)
    }

    /// John asked to undo `write` before a 202 that did not come back, or, for an answer, could not be read (rulings on Task
    /// 23's lost Undo, Task 25b, and on F8 and F23). hera may hold it and apply it, so it is neither queued nor dropped: it
    /// stays, its items `sending` and its Undo pending, and the strip shows `line` for 2 s, unless another write's Undo strip
    /// is live. A later sync decides it (`itemsChanged`, `holdsChanged`), unless hera reported the hold while the call was
    /// out: the write then takes that hold at once, and its DELETE goes, as on a late 202 (Task 25b review 1, I-1).
    private func awaitSync(_ write: TrackedWrite, line: String, tone: StripTone) -> FlowResult {
        write.holdUnknown = true
        let result = showUncertain(line, tone: tone, target: write.target, about: write)
        if let held = write.heldBeforeReply { takeHold(write, holdId: held.holdId, dueAt: held.dueAt) }
        return result
    }

    /// Shows `line` about `write` for 2 s, unless another write's Undo strip is live (`showLate`), and says the device cannot
    /// tell what hera holds.
    private func showUncertain(_ line: String, tone: StripTone, target: String, about write: TrackedWrite?) -> FlowResult {
        showLate(line, tone: tone, target: target, about: write)
        return .uncertain(line: line)
    }

    /// Shows `line`, which comes late about `write`, for 2 s, unless the strip offers another write's live Undo, which it never
    /// replaces (ruling on F10's strip guard): an outcome of the flush's, and an Undo's late refusal or offline line.
    private func showLate(_ line: String, tone: StripTone, target: String, about write: TrackedWrite?) {
        guard !undoStripIsLive(besides: write) else { return }
        show(outcome: line, tone: tone, target: target)
    }

    private static func tone(of state: ReceiptState) -> StripTone {
        switch state {
        case .recorded, .applied: .success
        case .unconfirmed, .uncertain: .warning
        default: .neutral
        }
    }

    // MARK: The outbox (§9.5, §12.6, CC-18)

    /// Sends each entry the outbox holds as due, an answer or a chat message, in the order given, each under its stored id and
    /// with its stored `hold_ms`, the hold John's setting gave at the tap, which CC-18's binding tuple leaves out (ruling on
    /// entries that cannot be sent, Task 25b). An entry that has left the outbox since the flush read it is passed over.
    ///
    /// An answer goes with `outbox: true` and its stored `given_at` and digest, and the strip reads `Sending {key}, given
    /// {HH:mm} offline`. A message goes as `MessageBody`, which has no `outbox` key (ruling on Task 23's due messages, Task
    /// 25b), and its 202 is tracked as a fresh send's is: `Message to {title} · Undo` until its hold's end, and an Undo hera
    /// settles puts its text back into its chat (`putBack`).
    ///
    /// A message whose chat the store holds as Positron is never sent (C3.4): it leaves the outbox, and its text goes back
    /// to the chat's composer in memory, with `Not sent · Send` (`withdraw`), as the messages do that the store removed
    /// when the chat turned (`takeMessagesTurnedPositron()`), which every flush takes first. A message already on its
    /// way when its chat turns is settled by hera's answer: nothing of it is given back while its call is out; on a 202,
    /// or a 2xx the device cannot read, hera took it, and it is as any message sent, with its Undo; on a refusal or no
    /// answer its text goes back to the composer then, once, with `Not sent · Send`, and the strip never says it is
    /// queued, since it is no longer in the outbox.
    ///
    /// An entry leaves the outbox on hera's 202, `replayed` or not, or on a refusal of the item or the message itself (400,
    /// 404, 409, 413, 422); a refused message's text goes back into its chat with `Not sent · Send`. A 503 that names a scope,
    /// `host_unreachable` its item's host, `target_paused` its item's session and `router_drift` its path, keeps it, and the
    /// flush passes over it and every later entry in that scope, in their order, until the scope comes back
    /// (`healthChanged(_:)`, `cameToFront()`; ruling on F10). Any other refusal (401, 403, 429, a 5xx) or a call no listener
    /// answers keeps it with its `given_at` and ends the flush, to be sent again later under the same id, and not before
    /// `retry_after_s` when hera gives one; an answer John undid while it was on its way
    /// leaves the outbox whatever came back, or, when the store keeps it, says it still waits, with Undo. An answer without
    /// its key, path or digest, or a message without its text, cannot be sent: it leaves the outbox with one line in the log
    /// and nothing shown, so that its item is not queued for ever. An answer John undid is never sent: its entry, which the
    /// store kept at the Undo, leaves the outbox now if the store lets it (ruling on Task 25b's M-1, Task 30b). Older answers
    /// wait for `sendFromReview`, and an entry already on its way, as one sent from there, is passed over (M32). One flush
    /// runs at a time. Its strip and its outcomes never replace a newer write's live Undo strip (ruling on F10's strip guard).
    public func flush() async {
        guard !flushing, !closed else { return }
        takeMessagesTurnedPositron()
        if let retryNotBefore, now() < retryNotBefore { return }
        flushing = true
        defer { flushing = false }
        let due = (try? outbox.due(now: WireTime(date: now()))) ?? []
        for entry in due where stillWaits(entry) {
            if undone.contains(entry.id) {
                removeFromOutbox(entry.id)
                continue
            }
            if isOnItsWay(entry) { continue }
            let scopes = scopes(of: entry)
            guard skipped.isDisjoint(with: scopes) else { continue }
            guard await send(entry).goOn else { return }
        }
    }

    /// Whether `entry` already has a write on its way: an answer to its item, or the entry itself, as one sent from the
    /// review is until its 202 (M32).
    private func isOnItsWay(_ entry: OutboxEntry) -> Bool {
        onTheirWay.contains { $0.answerId == entry.id } || (entry.kind == .answer && firstOnItsWay(to: entry.target) != nil)
    }

    // MARK: The scopes a flush passes over (ruling on F10)

    /// What a per-target 503 names: a host, a session, a write path, or, when the device cannot tell which of these the entry
    /// is in, the entry alone.
    private enum FlushScope: Hashable {
        case host(String), session(String), path(String), entry(String)
    }

    /// The scopes the flush passes over, from a refusal that named each until it comes back.
    private var skipped: Set<FlushScope> = []
    /// The scopes passed over that the health has since reported down: one it then reports back is sent again.
    private var downSinceSkipped: Set<FlushScope> = []
    /// The health the app last read, so that a scope passed over is judged against it at once.
    private var lastHealth: Health?

    /// The scopes `entry` is in: itself, its item's host and session, and the write path that carries it, router for a
    /// router card, conductor for a steward question and for a declared poll (C3.3), and its route's for a chat (C10.1).
    private func scopes(of entry: OutboxEntry) -> Set<FlushScope> {
        let item = try? outbox.store.item(id: entry.target)
        var scopes: Set<FlushScope> = [.entry(entry.id)]
        if let host = item?.asker.host { scopes.insert(.host(host)) }
        if let session = item?.asker.sessionId { scopes.insert(.session(session)) }
        if let path = Self.path(of: entry.target, item: item) { scopes.insert(.path(path)) }
        return scopes
    }

    /// The write path (`writes.paused[].path`) an entry to `target` takes, `nil` when the device cannot tell.
    private static func path(of target: String, item: Item?) -> String? {
        if target.hasPrefix("qna:") { return "router" }
        if target.hasPrefix("stq:") || target.hasPrefix("ask:") { return "conductor" }
        switch item?.chat?.route {
        case .discussion?: return "discussion"
        case .conductor?: return "conductor"
        default: return nil
        }
    }

    /// The scope a refusal of `entry` names when it is one of the three 503s that concern only their target, `nil` for any
    /// other: `host_unreachable` its host, `target_paused` its item's session, `router_drift` its path, each as `args` or the
    /// stored item names it, else the entry alone.
    private func scope(of status: Int, _ refusal: GatewayErrorBody, entry: OutboxEntry) -> FlushScope? {
        guard status == 503 else { return nil }
        let item = try? outbox.store.item(id: entry.target), args = refusal.error.args
        let named: FlushScope?
        switch refusal.error.code {
        case "host_unreachable": named = (args?["host"]?.stringValue ?? item?.asker.host).map { .host($0) }
        case "target_paused": named = item?.asker.sessionId.map { .session($0) }
        case "router_drift": named = (args?["path"]?.stringValue ?? Self.path(of: entry.target, item: item)).map { .path($0) }
        default: return nil
        }
        return named ?? .entry(entry.id)
    }

    /// The flush passes over `scope` from now on, until it comes back.
    private func skip(_ scope: FlushScope) {
        skipped.insert(scope)
        if isDown(scope, in: lastHealth) == true { downSinceSkipped.insert(scope) }
    }

    /// Whether `health` reports `scope` down: a host not reachable, a path paused; `nil` when it says nothing of it, as of a
    /// session, whose pause the health does not carry.
    private func isDown(_ scope: FlushScope, in health: Health?) -> Bool? {
        switch scope {
        case .host(let host): health?.hosts?.first { $0.host == host }.map { !$0.reachable }
        case .path(let path): health?.writes.map { writes in writes.paused.contains { $0.path == path } }
        case .session, .entry: nil
        }
    }

    /// The app read the health `health` (`InboxApp.refresh`): a scope the flush passes over comes back once the health reports
    /// it back after it has reported it down, its host reachable again or its path no longer paused, so that a health that
    /// only repeats itself, as nearly every sync's does, brings nothing back (ruling on F10).
    public func healthChanged(_ health: Health?) {
        lastHealth = health
        for scope in skipped {
            switch isDown(scope, in: health) {
            case true?:
                downSinceSkipped.insert(scope)
            case false? where downSinceSkipped.contains(scope):
                skipped.remove(scope)
                downSinceSkipped.remove(scope)
            default:
                break
            }
        }
    }

    /// The app came to the front: every scope the flush passed over is tried again (ruling on F10).
    public func cameToFront() {
        skipped = []
        downSinceSkipped = []
    }

    /// Sends the outbox's answer `id`, whatever its age, as `flush` sends one, on John's tap under `Not sent ({n}) · Review`.
    /// A message is never sent from there: one too old to go by itself goes back to its composer. An answer John undid is
    /// never sent from there either, as from the flush: it is refused with `Nothing to send.`, and its entry, which the store
    /// kept at the Undo, leaves the outbox now if the store lets it (ruling on Task 30b's review, Task 35b).
    public func sendFromReview(_ id: String) async -> FlowResult {
        if closed { return .refused(line: Lines.deviceRevoked) }
        guard let entry = answerEntry(id) else { return .refused(line: Lines.nothingToSend) }
        if undone.contains(entry.id) {
            removeFromOutbox(entry.id)
            return .refused(line: Lines.nothingToSend)
        }
        if let first = firstOnItsWay(to: entry.target) { return .refused(line: first.line) }
        return await send(entry).result
    }

    /// Takes the outbox's answer `id` out unsent, on John's Discard under `Not sent ({n}) · Review`, and brings `queued` into
    /// step, so that its item can be answered again. An answer on its way, as one sent from the review a moment before, stays,
    /// since it may reach hera. Returns whether the answer left the outbox: `false` for an id the outbox holds no answer under,
    /// for an answer on its way, and when the store could not remove it.
    @discardableResult
    public func discardFromReview(_ id: String) -> Bool {
        guard !closed, let entry = answerEntry(id), firstOnItsWay(to: entry.target) == nil else { return false }
        return removeFromOutbox(id)
    }

    /// The outbox's answer `id`, `nil` when the outbox holds no answer under it or cannot be read.
    private func answerEntry(_ id: String) -> OutboxEntry? {
        (try? outbox.all())?.first { $0.id == id && $0.kind == .answer }
    }

    /// Whether the outbox still holds `entry`. A read that fails says it does not, and the entry waits for the next flush.
    private func stillWaits(_ entry: OutboxEntry) -> Bool {
        (try? outbox.all())?.contains { $0.id == entry.id } ?? false
    }

    /// Sends one outbox entry, and says whether a flush may go on to the next: after a refusal that names a scope, which the
    /// flush passes over from then on (`skip`), it does.
    private func send(_ entry: OutboxEntry) async -> (result: FlowResult, goOn: Bool) {
        switch entry.kind {
        case .answer: await sendAnswer(entry)
        case .message: await sendMessage(entry)
        }
    }

    /// Sends one outbox message (C3.4): `flush` says how.
    private func sendMessage(_ entry: OutboxEntry) async -> (result: FlowResult, goOn: Bool) {
        guard let text = entry.text else { return discard(entry, lacking: "its text") }
        // The app never sends to a Positron chat from the outbox (C3.4): the message leaves it for the chat's composer.
        if storeHoldsAsPositron(entry.target) {
            withdraw(entry, text: text)
            return (.refused(line: Lines.notSentSend), true)
        }
        // The message goes with what its chat showed at the tap, as the entry kept it, and with `null` where the entry
        // names none, as one kept by a build that named no message (C3.4).
        let body = MessageBody(
            messageId: entry.id, text: text, asCommand: false, confirm: nil, holdMs: entry.holdMs,
            shownMessageId: entry.shownMessageId)
        // From here to the return the message is on its way: one the store takes out of the outbox meanwhile, its chat
        // Positron's now, is set aside, and what came back for it decides below whether its text goes back.
        messagesOut.insert(entry.id)
        defer {
            messagesOut.remove(entry.id)
            turnedWhileOut.remove(entry.id)
        }
        switch await call(.postMessage(chatId: entry.target, body: body)) {
        case .accepted(let accepted):
            tookFromOutbox(entry)
            track(accepted, text: Lines.messageTo(entry.title), takesStrip: !undoStripIsLive) { [weak self] in
                self?.putTextBack(text, chatId: entry.target, line: nil, storable: true)
            }
            return (.held(holdId: accepted.holdId), true)
        case .refused(let status, let refusal):
            let forGood = Self.itemLevelRefusals.contains(status), scope = scope(of: status, refusal, entry: entry)
            let turned = giveBackIfTurned(entry, text: text)
            if forGood {
                // hera refused the message itself, which binds nothing (C3.1). Its text goes back as it leaves the outbox,
                // so that a message the store keeps goes back once, when it leaves at a later flush (M35).
                if !turned { moveBack(entry, text: text, line: Lines.notSentSend) }
            } else if let scope {
                skip(scope)
            } else if let wait = refusal.error.retryAfterS {
                retryNotBefore = now().addingTimeInterval(TimeInterval(wait))
            }
            showLate(refusal.error.reason, tone: .neutral, target: entry.target, about: nil)
            return (.refused(line: refusal.error.reason), forGood || scope != nil)
        case .unreadable:
            // hera took it, under a hold the device does not know: it has left the outbox, with no Undo to offer.
            tookFromOutbox(entry)
            return (showUncertain(Lines.uncertain, tone: .warning, target: entry.target, about: nil), true)
        case .lost:
            // One whose chat turned Positron meanwhile waits in no outbox: its text is the composer's again.
            if giveBackIfTurned(entry, text: text) { return (.refused(line: Lines.notSentSend), false) }
            showLate(Lines.queued, tone: .neutral, target: entry.target, about: nil)
            return (.queued, false)
        case .dropped:
            return (.refused(line: Lines.deviceRevoked), false)
        }
    }

    /// Takes `entry`, which lacks `what` and so cannot be sent, out of the outbox, with one line in the log and nothing on the
    /// strip, and lets a flush go on.
    private func discard(_ entry: OutboxEntry, lacking what: String) -> (result: FlowResult, goOn: Bool) {
        Self.log.error("Removed outbox entry \(entry.id, privacy: .public), which lacks \(what, privacy: .public)")
        removeFromOutbox(entry.id)
        return (.refused(line: Lines.nothingToSend), true)
    }

    /// Sends one outbox answer (C3.3): `flush` says how.
    private func sendAnswer(_ entry: OutboxEntry) async -> (result: FlowResult, goOn: Bool) {
        guard let key = entry.key, let path = entry.path, let digest = entry.displayDigest else {
            return discard(entry, lacking: "its key, path or digest")
        }
        let body = AnswerBody(
            answerId: entry.id, choice: key, condition: entry.condition, displayDigest: digest, givenAt: entry.givenAt,
            holdMs: entry.holdMs, outbox: true, path: path)
        let write = TrackedWrite(marks: [entry.target], answerId: entry.id, target: entry.target, key: key)
        // The write that queued it, while its Queued strip shows, gives way to this one, its strip and the hold hera reported
        // for a lost call of it with it (ruling on F8): both are the same answer.
        if let queuedAs = writes.first(where: { $0.outboxId == entry.id }) {
            write.heldBeforeReply = queuedAs.heldBeforeReply
            forget(queuedAs)
        }
        begin(
            write, line: Lines.sendingOffline(key: key, givenAt: Lines.hm(entry.givenAt.date, timeZone)),
            takesStrip: !undoStripIsLive)
        switch await call(.answer(itemId: entry.target, body: body)) {
        case .accepted(let accepted):
            // hera has bound the id: an entry the store keeps is only replayed when it goes again, never held twice (CC-18).
            removeFromOutbox(entry.id)
            await accept(write, accepted)
            return (.held(holdId: accepted.holdId), true)
        case .refused(let status, let refusal):
            end(write)
            let line = refusal.error.reason, forGood = Self.itemLevelRefusals.contains(status)
            let scope = forGood ? nil : scope(of: status, refusal, entry: entry)
            if let scope {
                skip(scope)
            } else if !forGood, let wait = refusal.error.retryAfterS {
                retryNotBefore = now().addingTimeInterval(TimeInterval(wait))
            }
            if forGood {
                // An entry the store keeps meets the same refusal at the next flush, and leaves then.
                removeFromOutbox(entry.id)
            } else if write.undoRequested, !takeBack(entry) {
                return (.queued, scope != nil)
            }
            if !write.undoRequested { showLate(line, tone: .neutral, target: entry.target, about: write) }
            return (.refused(line: line), forGood || scope != nil)
        case .unreadable:
            // hera has bound the id, as on a 202: the entry leaves the outbox.
            removeFromOutbox(entry.id)
            return (unreadable(write), true)
        case .lost:
            guard write.undoRequested else {
                end(write)
                showLate(Lines.queued, tone: .neutral, target: entry.target, about: write)
                return (.queued, false)
            }
            // John took it back while it was on its way, and hera may hold it: it does not wait to go again, unless the store
            // keeps it, and a sync decides its write.
            let result = awaitSync(write, line: offlineLine, tone: .neutral)
            return (takeBack(entry) ? result : .queued, false)
        case .dropped:
            return (.refused(line: Lines.deviceRevoked), false)
        }
    }

    /// John took back the outbox's answer `entry` while it was on its way, and hera's reply did not say it held it: hera
    /// refused it for a reason that keeps an entry, or no reply came. It leaves the outbox, so that it does not go again.
    /// When the store keeps it, it still waits, and the strip says so, with Undo for 2 s, so that he can take it back again.
    /// Returns whether it left.
    private func takeBack(_ entry: OutboxEntry) -> Bool {
        guard removeFromOutbox(entry.id) else {
            showQueued(answerId: entry.id, target: entry.target)
            return false
        }
        return true
    }

    /// Removes the outbox's entry `id`, and brings `queued` into step with what the outbox then holds. Returns `false` when
    /// the store could not remove it, so that it still waits.
    @discardableResult
    private func removeFromOutbox(_ id: String) -> Bool {
        defer { refreshQueued() }
        do {
            try outbox.remove(id: id)
            return true
        } catch {
            return false
        }
    }

    /// `queued` as the outbox now holds it: the items its answers go to. A failed read leaves it as it was.
    private func refreshQueued() {
        guard let entries = try? outbox.all() else { return }
        queued = Set(entries.filter { $0.kind == .answer }.map(\.target))
    }

    // MARK: Text put back (§9.5)

    /// Puts `text` back into the chat `chatId`: into its open model's composer, with `line`, when `putBack` finds one, else
    /// into its stored draft, before what the draft keeps, on a line of its own, unless `storable` is false, as for a
    /// Positron chat, whose text never reaches the store (C1.6), or the store holds the chat as Positron now, as one that
    /// turned since the message went.
    func putTextBack(_ text: String, chatId: String, line: String?, storable: Bool) {
        if putBack?(chatId, text, line) == true { return }
        guard storable, !storeHoldsAsPositron(chatId) else { return }
        ChatModel.putBack(text, inStoredDraftOf: chatId, store: outbox.store)
    }

    /// Moves the outbox's message `entry`, whose text is `text`, back to its chat, so that the text is never in neither the
    /// outbox nor the chat (M35): when a model of the chat is open, into its composer with `line` first, then out of the
    /// outbox; else out of the outbox and into the chat's stored draft in one write (`Outbox.moveMessageToDraft(id:)`).
    /// A message whose chat the store holds as Positron goes back in memory only (`withdraw`; C1.6).
    /// Returns whether it left the outbox: one the store keeps goes back at a later flush.
    @discardableResult
    func moveBack(_ entry: OutboxEntry, text: String, line: String?) -> Bool {
        if storeHoldsAsPositron(entry.target) { return withdraw(entry, text: text) }
        if putBack?(entry.target, text, line) == true { return removeFromOutbox(entry.id) }
        defer { refreshQueued() }
        return (try? outbox.moveMessageToDraft(id: entry.id)) ?? false
    }

    // MARK: The outbox and a chat that turns Positron (C1.6, C3.4)

    /// Whether the store holds the chat `chatId` as a Positron chat: nothing of it is stored, and nothing goes to it from
    /// the outbox.
    private func storeHoldsAsPositron(_ chatId: String) -> Bool {
        (try? outbox.store.item(id: chatId))?.positron == true
    }

    /// Takes the messages the store removed from the outbox as it wrote their chat's first Positron snapshot
    /// (`InboxStore.takeMessagesTurnedPositron()`), and gives each chat's texts back to its composer (`giveBack`). The
    /// flow takes them whenever it hears of a change (`itemsChanged`, `holdsChanged`) and before each flush; a flow whose
    /// pairing has ended takes them and keeps none. A message on its way, or one hera took, is not among them
    /// (`messagesTurnedPositron()`).
    private func takeMessagesTurnedPositron() {
        let entries = messagesTurnedPositron()
        guard !closed, !entries.isEmpty else { return }
        var chats: [String] = [], texts: [String: [String]] = [:]
        for entry in entries {
            guard let text = entry.text else { continue }
            if texts[entry.target] == nil { chats.append(entry.target) }
            texts[entry.target, default: []].append(text)
        }
        for chatId in chats {
            giveBack(texts[chatId] ?? [], to: chatId)
        }
    }

    /// The messages the store removed from the outbox as their chat turned Positron, each handed out once, less those
    /// the flow may not give back as not sent: one hera took, which is dropped, and one whose POST is out, which is set
    /// aside for its call's return (`turnedWhileOut`), since hera's answer settles it (C3.4).
    private func messagesTurnedPositron() -> [OutboxEntry] {
        var free: [OutboxEntry] = []
        for entry in outbox.store.takeMessagesTurnedPositron() {
            if heraTook.remove(entry.id) != nil { continue }
            if messagesOut.contains(entry.id) {
                turnedWhileOut.insert(entry.id)
            } else {
                free.append(entry)
            }
        }
        return free
    }

    /// hera took the outbox's message `entry`, on a 202 or a 2xx the device could not read: it leaves the outbox. One
    /// the outbox no longer held, and that was not set aside, was taken out by the store's write as its chat turned
    /// Positron, which the flow has not heard of yet: its id is kept (`heraTook`), so that it is dropped when the store
    /// hands it over, and never given back as not sent.
    private func tookFromOutbox(_ entry: OutboxEntry) {
        defer { refreshQueued() }
        guard !turnedWhileOut.contains(entry.id), (try? outbox.take(id: entry.id)) != true else { return }
        heraTook.insert(entry.id)
    }

    /// The call of the outbox's message `entry` came back, and hera did not take it: a refusal, or no answer. Returns
    /// whether its chat turned Positron while it was on its way, the store's write having taken it out of the outbox:
    /// its text `text` then goes back to the chat's composer now, once (`giveBack`). The flow first takes what the
    /// store removed and it has not heard of, the message still on its way, so that this one is set aside.
    private func giveBackIfTurned(_ entry: OutboxEntry, text: String) -> Bool {
        takeMessagesTurnedPositron()
        guard turnedWhileOut.contains(entry.id) else { return false }
        giveBack([text], to: entry.target)
        return true
    }

    /// Takes `entry`, a message whose chat the store holds as Positron, out of the outbox, and gives its text `text`
    /// back to the chat's composer in memory (`giveBack`). Returns whether this call took it out: one the store cannot
    /// remove stays, unsent, and leaves at a later flush, and one the store's own write removed meanwhile comes back
    /// through `takeMessagesTurnedPositron()`, once.
    @discardableResult
    private func withdraw(_ entry: OutboxEntry, text: String) -> Bool {
        guard (try? outbox.take(id: entry.id)) == true else { return false }
        giveBack([text], to: entry.target)
        return true
    }

    /// Gives `texts`, messages that waited in the outbox for the chat `chatId`, Positron's now, back to its composer,
    /// oldest first, in memory only (C1.6, C3.4): into its open model's, with `Not sent · Send` under it (`putBack`), else
    /// kept here until the chat's composer takes them as it loads (`takeTextsBack(for:)`) or the app's next purge of
    /// Positron text. The strip reads `Not sent · Send` for 2 s, unless a newer write's Undo strip is live (design §9.5:
    /// nothing about a write is silent). Nothing is sent again by itself: John sends the text by hand.
    private func giveBack(_ texts: [String], to chatId: String) {
        guard !texts.isEmpty else { return }
        var kept: [String] = []
        // A composer puts each text before what it holds, so the newest goes first and they read oldest first.
        for text in texts.reversed() where putBack?(chatId, text, Lines.notSentSend) != true {
            kept.insert(text, at: 0)
        }
        if !kept.isEmpty { textsBack[chatId, default: []] += kept }
        showLate(Lines.notSentSend, tone: .neutral, target: chatId, about: nil)
    }

    /// The texts the flow keeps for the composer of the chat `chatId` (`textsBack`), oldest first, each handed out once:
    /// the chat's model takes them as it loads, with `Not sent · Send` (`ChatModel.load()`).
    func takeTextsBack(for chatId: String) -> [String] {
        textsBack.removeValue(forKey: chatId) ?? []
    }

    // MARK: The write's life

    /// The tap: `write` is tracked, its items are `sending`, and the strip shows `line`, with Undo, until hera says when the
    /// hold ends, unless `takesStrip` is false, as for a flush's write while a newer write's Undo strip is live (ruling on
    /// F10's strip guard). Its request begins now.
    private func begin(_ write: TrackedWrite, line: String, takesStrip: Bool = true) {
        write.line = line
        write.requestedAt = now()
        writes.append(write)
        if !write.marks.isEmpty {
            onTheirWay.append(write)
            refreshSending()
        }
        guard takesStrip else { return }
        show(Strip(text: line, undoable: true, tone: .neutral, target: write.target, until: nil), owner: write)
    }

    /// hera's 202 for `write`: the hold's id and end, the receipt's text in place of the device's line, the 202's `target`;
    /// then what is already known of how the hold ends, a receipt already final (a replay) or a hold that ended before the
    /// 202; then the Undo John asked for meanwhile. A hold that ended dropped or cancelled leaves nothing to undo; any other
    /// is asked to be dropped, and hera's answer says whether it was, or why not.
    private func accept(_ write: TrackedWrite, _ accepted: HoldAccepted) async {
        guard let dueAt = accepted.dueAt?.date else { return acceptedLongAgo(write, accepted) }
        write.holdId = accepted.holdId
        write.dueAt = dueAt
        write.target = accepted.target
        ownHolds.insert(accepted.holdId)
        // A line whose Positron title has been withheld stays so (`withholdPositronTitles()`).
        if let text = accepted.receipt?.text, write.line != write.withheldLine { write.line = text }
        refreshSending()
        if stripOwner === write, let shown = strip {
            let text = accepted.receipt?.text ?? shown.text
            show(
                Strip(
                    text: text, undoable: true, tone: .neutral, target: accepted.target, until: dueAt,
                    holdId: accepted.holdId),
                owner: write)
        }
        let early = earlyEnds.removeValue(forKey: accepted.holdId)
        if !writes.contains(where: \.awaitsAcceptance) { earlyEnds = [:] }
        if let answerId = write.answerId, let receipt = accepted.receipt, Self.finalReceiptStates.contains(receipt.state),
           let itemId = write.marks.first {
            settle(itemId: itemId, answerId: answerId, receipt: receipt)
        }
        if let early { ended(write, early) }
        guard write.undoRequested, early?.state != .dropped, early?.state != .cancelled else { return }
        await cancel(write)
    }

    /// hera's replay of `write` whose hold it no longer keeps (`due_at` null, M1, M42): the hold ended long ago, so the write
    /// can no longer be undone and shows no countdown. An answer settles by its receipt when that is final, and otherwise
    /// stays `sending` until a sync settles it; any other write is over, its items leave `sending`. The strip shows the
    /// receipt's text, or the write's own line, as an outcome for 2 s, unless a newer write's Undo strip is live.
    private func acceptedLongAgo(_ write: TrackedWrite, _ accepted: HoldAccepted) {
        write.target = accepted.target
        earlyEnds[accepted.holdId] = nil
        defer { if !writes.contains(where: \.awaitsAcceptance) { earlyEnds = [:] } }
        if let text = accepted.receipt?.text, write.line != write.withheldLine { write.line = text }
        refreshSending()
        if let answerId = write.answerId, let receipt = accepted.receipt, Self.finalReceiptStates.contains(receipt.state),
           let itemId = write.marks.first {
            return settle(itemId: itemId, answerId: answerId, receipt: receipt)
        }
        if write.answerId == nil { end(write) } else { forget(write) }
        guard !undoStripIsLive else { return }
        show(outcome: write.line, tone: .neutral, target: accepted.target)
    }

    /// `write` is over: it is no longer tracked, and its items leave `sending`. A write that has settled already is left as
    /// it is.
    private func end(_ write: TrackedWrite) {
        guard isTracked(write) else { return }
        forget(write)
        stopSending(write)
    }

    /// `write` can no longer be undone or settled by its hold, and the strip no longer offers its Undo.
    private func forget(_ write: TrackedWrite) {
        writes.removeAll { $0 === write }
        if stripOwner === write { clearStrip() }
    }

    /// Whether `write` is still tracked: neither settled nor taken back.
    private func isTracked(_ write: TrackedWrite) -> Bool {
        writes.contains { $0 === write }
    }

    /// `write` is no longer on its way: its items leave `sending` unless another write on its way marks them.
    private func stopSending(_ write: TrackedWrite) {
        onTheirWay.removeAll { $0 === write }
        refreshSending()
    }

    /// `sending` as the writes on their way mark it, and each item's line in `sendingLines`.
    private func refreshSending() {
        let marked = Set(onTheirWay.flatMap(\.marks))
        if marked != sending { sending = marked }
        var lines: [String: String] = [:]
        for write in onTheirWay {
            let line = write.answerId == nil ? Strip.withoutUndo(write.line) : Lines.sending(key: write.key)
            for itemId in write.marks where lines[itemId] == nil { lines[itemId] = line }
        }
        if lines != sendingLines { sendingLines = lines }
    }

    /// The line a second answer to `itemId`, whose answer waits in the outbox, is refused with: `Queued: sends when hera
    /// answers`, or, once it waits under `Not sent ({n}) · Review`, its line there (M12).
    private func queuedLine(_ itemId: String) -> String {
        guard let entry = (try? outbox.review(now: WireTime(date: now())))?.first(where: { $0.target == itemId }),
              let key = entry.key
        else { return Lines.queued }
        return Lines.notSentAnswer(key: key, givenAt: Lines.hm(entry.givenAt.date, timeZone))
    }

    /// The oldest write on its way that marks `itemId`, whose line refuses a second answer to it.
    private func firstOnItsWay(to itemId: String) -> TrackedWrite? {
        onTheirWay.first { $0.marks.contains(itemId) }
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

    /// Clears the strip. `InboxApp` calls it when the app leaves the foreground with a strip about a Positron item, whose
    /// title goes with the rest of its text (C1.6): the write the strip named stays tracked, so its Undo, its hold's end and
    /// its receipt still settle it.
    func clearStrip() {
        strip = nil
        stripOwner = nil
    }

    /// The app left the front (C1.6; ruling on Task 30's Positron lines, Task 30b): each write's line that names a Positron
    /// item's title, which refuses a second answer to its item, names `Positron item` instead, as the strip that named it
    /// goes (`clearStrip()`), and stays so.
    func withholdPositronTitles() {
        for write in writes + onTheirWay {
            if let withheld = write.withheldLine { write.line = withheld }
        }
        refreshSending()
    }

    /// The `answer_id` of the answer whose own line the strip shows, `nil` for any other strip: `InboxApp` counts an Undo of
    /// a swipe answer by it.
    var stripAnswerId: String? {
        stripOwner?.answerId
    }

    /// Whether a write whose hold names `target`, as a chat's message names its chat, is still tracked, so that its Undo, its
    /// hold's end or its receipt has yet to settle it (ruling on Task 30's chat models, Task 30b).
    func holdsPending(on target: String) -> Bool {
        writes.contains { $0.target == target }
    }

    /// The pairing ended (§13.7; ruling on Task 30's revocation, Task 30b): from now on the flow refuses every write with
    /// C11.1's `device_revoked` line before anything is signed, sends and keeps nothing, and drops every reply that comes back
    /// for a call made before. What it tracked, its marks, its sheet drafts and its strip go at once.
    func close() {
        closed = true
        writes = []
        onTheirWay = []
        earlyEnds = [:]
        appliedMessageHolds = []
        textsBack = [:]
        if !sheetDrafts.isEmpty { sheetDrafts = [:] }
        takenDrafts = [:]
        unsentChatIds = [:]
        awaitingSteward = [:]
        rereadItems = [:]
        putBack = nil
        readAgain = nil
        clearStrip()
        if !sending.isEmpty { sending = [] }
        if !queued.isEmpty { queued = [] }
    }

    /// Shows `line` for 2 s, and refuses with it.
    private func refuse(_ line: String, target: String) -> FlowResult {
        show(outcome: line, tone: .neutral, target: target)
        return .refused(line: line)
    }

    /// Whether the strip offers Undo for a write and its time is not up. Called once the write it would replace has settled,
    /// whose own strip has gone with it, so that a live one is a newer write's.
    private var undoStripIsLive: Bool {
        undoStripIsLive(besides: nil)
    }

    /// Whether the strip offers Undo for a write other than `write`, and its time is not up: a line about `write` that comes
    /// late, as its outcome, a flush's or an Undo's answer, never replaces it (ruling on F10's strip guard).
    private func undoStripIsLive(besides write: TrackedWrite?) -> Bool {
        guard let strip, strip.undoable, let owner = stripOwner, owner !== write else { return false }
        return strip.until.map { now() < $0 } ?? true
    }

    /// C11.7's `Offline · last synced {time}`, from when the device last heard hera.
    private var offlineLine: String {
        Self.offlineLine(connection, timeZone: timeZone)
    }

    /// C11.7's `Offline · last synced {time}` for `connection`: the time the device last heard hera, in `timeZone`, or
    /// `Offline` when it never has. The one rule for the flow's lines and the chat's (ruling on the chat's lines, Task 25b).
    static func offlineLine(_ connection: ConnectionState, timeZone: TimeZone) -> String {
        switch connection {
        case .live(let lastHeard): Lines.offline(lastSynced: Lines.hm(lastHeard, timeZone))
        case .offline(let lastSynced): Lines.offline(lastSynced: lastSynced.map { Lines.hm($0, timeZone) })
        }
    }

    /// The `{title}` of the strip's lines: the asker's title as the gateway sent it, `Positron item` while a Positron item's
    /// text is withheld, and the item's id when the item gives no title. A personal item retention cut to its withheld form
    /// keeps its title (F18). The one rule for the flow's lines and the chat's, and the row's (`RowPresentation.make`).
    static func title(of item: Item) -> String {
        item.withheld && item.positron ? Lines.positronItem : item.asker.title ?? item.id
    }

    /// Whether `item` is a Positron item with its text, whose title a line names until the app leaves the front (C1.6).
    private static func showsPositronText(_ item: Item) -> Bool {
        item.positron && !item.withheld
    }

    // MARK: Calls

    private enum Reply<Response> {
        case accepted(Response)
        case refused(status: Int, body: GatewayErrorBody)
        /// hera answered 2xx, and its body could not be read as the response: hera took the write (ruling on Task 23's
        /// unreadable 2xx, Task 25b).
        case unreadable
        /// No status came back: no listener answered, or the call failed on the device before it reached one.
        case lost
        /// The pairing ended (`close()`): before the call, which was not made, or before its reply came back, which is
        /// dropped, so that nothing of it is shown, kept or sent on.
        case dropped
    }

    private func call<Response>(_ endpoint: Endpoint<Response>) async -> Reply<Response> {
        guard !closed else { return .dropped }
        let reply: Reply<Response>
        do {
            reply = .accepted(try await client.call(endpoint))
        } catch GatewayError.notPaired {
            return .dropped
        } catch let GatewayError.refused(status, body) {
            reply = .refused(status: status, body: body)
        } catch GatewayError.decoding {
            reply = .unreadable
        } catch {
            reply = .lost
        }
        return closed ? .dropped : reply
    }
}

/// A write's call, its line on the strip, the items it makes `sending`, and the op and targets its hold will name (C2.1):
/// `opTargets` `nil` for a Digest or `D-n undo`, whose hold names the steward's chat, which the device does not know.
private struct WritePlan {
    let endpoint: Endpoint<HoldAccepted>
    let line: String
    let marks: [String]
    let op: HoldOp
    let opTargets: [String]?

    init(_ endpoint: Endpoint<HoldAccepted>, _ line: String, marks: [String], op: HoldOp, opTargets: [String]?) {
        self.endpoint = endpoint
        self.line = line
        self.marks = marks
        self.op = op
        self.opTargets = opTargets
    }
}

/// A write of the flow's, from the tap until it can no longer be undone and its hold has settled.
private final class TrackedWrite {
    /// The items it makes `sending`.
    let marks: [String]
    /// The answer's id, for an answer, and the `message_id`, for a Reply or a held Chat, which hera records as its answer's
    /// id (C3.3).
    let answerId: String?
    /// The answer's option key, for an answer: the bar's `Sending {key}` while it is on its way (M11).
    let key: String?
    /// The op its hold names, and the targets it names: an answer's item, a write's item or chat, a batch's ids, or `nil`
    /// for any, as for a Digest or `D-n undo` (C2.1; ruling on F23).
    let op: HoldOp
    let opTargets: [String]?
    let onCancel: (@MainActor () -> Void)?
    /// What the strip names for it: the item, chat, steward or first notice at the tap, then the 202's `target` (C3.1).
    var target: String
    /// hera's hold and its end, once the 202 is back.
    var holdId: String?
    var dueAt: Date?
    /// For an answer queued offline: its outbox id, and until when Undo takes it back.
    var outboxId: String?
    var queuedUntil: Date?
    /// John asked to undo it, and hera has not yet settled that: the Undo is under way.
    var undoRequested = false
    /// The line a second answer to its items is refused with while it is on its way: the device's at the tap, then the
    /// 202's `receipt.text`, and `withheldLine` once the app has left the front.
    var line = ""
    /// For a write on a Positron item with its text, its line with `Positron item` in place of the item's title (C1.6).
    var withheldLine: String?
    /// A write whose Undo John asked for before a 202 that did not come back, or could not be read, or a lost answer that
    /// may not wait (ruling on F9): hera may hold it under a hold the device has not learned, and a sync decides it.
    var holdUnknown = false
    /// For a write waiting for the reply to its call: the hold hera has meanwhile reported for it, by the hold itself or, for
    /// an answer, by the item's `answer`. An Undo that then waits for a sync takes it at once.
    var heldBeforeReply: (holdId: String, dueAt: WireTime?)?
    /// When its request began, by the device's clock: for a write whose Undo waits for a sync, a sync served at least 60 s
    /// later that shows its item without it, or brings no hold of it, drops it. `nil` for an answer queued at the tap, which
    /// never left the device.
    var requestedAt: Date?
    /// For a Reply or a No, then chat: the draft it sent, which goes back into its item's sheet on an Undo, a dropped hold or
    /// a receipt that puts it back, and goes for good on any other end (C3.3); `nil` once it has, and once the app has left
    /// the front for a Positron item's (C1.6), and for Chat about this, which carries no text.
    var sheet: SheetDraft?
    /// Why hera, which took it, does not hold it: its hold was cancelled or dropped, `Not sent · Send` or the drop's reason,
    /// so that a 202 that comes back after is not reported held (M17); `nil` while it may be.
    var notPlaced: String?
    /// Whether it is a chat message or a Send again, which another model placed (`AnswerFlow.track`): hera may drop its
    /// hold after it applied it, and the strip says so then.
    var isMessage = false

    init(
        marks: [String], answerId: String?, target: String, key: String? = nil, op: HoldOp = .answer,
        opTargets: [String]? = nil, onCancel: (@MainActor () -> Void)? = nil
    ) {
        self.marks = marks
        self.answerId = answerId
        self.target = target
        self.key = key
        self.op = op
        self.opTargets = opTargets
        self.onCancel = onCancel
    }

    /// Whether hera may hold it under a hold the device has not been told of while its call is out: no 202 yet, nor waiting
    /// for a sync, and not an answer queued at the tap; a lost live answer under the Queued strip is (ruling on F8).
    var mayBeHeldUnseen: Bool {
        holdId == nil && !holdUnknown && requestedAt != nil
    }

    /// Whether `hold`, a held hold the flow has not learned is its own, can be this write's: of its op, and on its item for
    /// an answer, placed by `deviceId`, this device, wherever the flow knows its id (the re-review of slice C), so that a lost
    /// answer that sends no DELETE never takes another device's answer as its own; for any other write also placed by this
    /// device, on its targets, the same ids for a batch, or on any for a write that names none (ruling on F23). A device whose
    /// id the flow was not given takes no hold of another write's for its own.
    func places(_ hold: Hold, deviceId: String?) -> Bool {
        guard hold.op == op else { return false }
        if answerId != nil { return marks.contains(hold.target) && (deviceId.map { hold.deviceId == $0 } ?? true) }
        guard let deviceId, hold.deviceId == deviceId else { return false }
        guard let opTargets else { return true }
        if op == .readBatch { return Set(hold.targets ?? [hold.target]) == Set(opTargets) }
        return opTargets.contains(hold.target)
    }

    /// On its way to hera, with no 202 yet: an answer whose 202 will not come, and which waits for a sync, is not.
    var awaitsAcceptance: Bool {
        holdId == nil && outboxId == nil && !holdUnknown
    }

    /// Whether Undo can still take it back at `now`: a queued answer while its strip shows, a hold before its `due_at`, and a
    /// write whose 202 has not come back.
    func inWindow(at now: Date) -> Bool {
        if outboxId != nil { return queuedUntil.map { now < $0 } ?? false }
        return dueAt.map { now < $0 } ?? true
    }
}
