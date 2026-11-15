import Foundation
import Observation

/// One entry of a chat as its screen lists them, oldest first (§7.2, §7.5, §7.7; C2.2).
public enum ChatEntry: Equatable, Identifiable, Sendable {
    /// A message of the agent's or of John's, or one from a sender this build does not know. `folded` marks an older agent
    /// message of more than 12 lines, which the screen shows by its first three (§7.2); the message itself stays whole.
    case message(ChatMessage, folded: Bool)
    /// A break in the conversation, a message's `divider`: `Session restarted 14:40: new conversation` or `Fresh context
    /// 14:40` (§7.7).
    case divider(id: String, text: String)
    /// Input from outside the chat, a message `from: other`: `You, in the pane: …` or `Another session sent a message`
    /// (§7.5).
    case muted(id: String, text: String)

    /// The `message_id` of the message the entry shows, whichever way it shows it.
    public var id: String {
        switch self {
        case .message(let message, _): message.messageId
        case .divider(let id, _), .muted(let id, _): id
        }
    }
}

/// What the chat's pinned bottom offers under the composer (§7.2, §6.4).
public enum ChatBottom: Equatable, Sendable {
    /// The composer is empty: Done for now.
    case doneForNow
    /// The composer holds text: Send.
    case send
    /// The composer is empty straight after a send: Next.
    case next
    /// The chat takes no text from the device, for the reason the line gives: the screen offers Pane, Mark read and Not a
    /// question instead.
    case needsPane(String)
}

/// A confirmation hera asks for before it takes a message (§7.4, C3.4). The screen asks it in `Lines.sendAsCommand` or
/// `Lines.confirmControl(_:)`.
public enum ChatPrompt: Equatable, Sendable {
    /// Text whose first non-blank character is `!` or `/`, to any session, whatever its tool, since hera asks for every
    /// composer (C3.4): C11.1's `confirm_command`. The device gates nothing by the tool itself: hera's refusal asks.
    case command
    /// A steward's control (C8.6): `name` is the control, and `effect` what it does, C11.6's `{effect}`, both as hera gave them
    /// in C11.1's `confirm_control`.
    case control(name: String, effect: String)
}

/// A chat as its screen shows it (§7.2 to §7.7): its messages, where reading resumes, the composer and what sits under it,
/// and John's messages from Send to their hold (C3.4).
///
/// A personal chat's messages come from the store, which the syncs fill (C2.2), and `InboxApp` hands them in again after each
/// sync change (§7.5). A Positron chat's text is fetched from hera while it is shown and held only here, in memory: its
/// messages (`GET /v1/chats/{id}/messages`) and, when the copy held is withheld or older than the store's, the chat itself
/// (`GET /v1/items/{id}`). Nothing of it reaches the store or the outbox, its draft included, and `forgetPositronText` drops it
/// when the app leaves the foreground (C1.6, §13.13).
///
/// A message goes with a new lowercase `message_id` and the flow's `hold_ms`, which the setting and VoiceOver decide (§6.6).
/// It shows in its hold until the store or a fetch brings hera's copy, and the flow's strip offers its Undo, which puts the
/// text back in the composer, or, once the model is gone, where the flow puts text back: the chat's open model, else a
/// personal chat's stored draft (§9.5). While hera cannot be reached, or when its answer is lost, a personal chat's message
/// waits in the outbox under its id, and a Positron chat's stays in the composer with `Not sent · Send` (§9.5). Text the
/// flow puts back from elsewhere, a message the outbox's flush could not send among it, comes in through `takeBack`; so
/// does a message that waited in the outbox when its chat turned Positron, which leaves the outbox then and is never sent
/// from it (C3.4): its text is the composer's again, in memory, for John to send by hand.
///
/// A message and a Send again name what the chat showed when John sent (`shown_message_id`, C3.4; CC-74): the newest agent
/// message among `entries` at the tap, `nil` when it lists none (`shownMessageId(in:)`), so that hera's director types a
/// discussion's turn only under the question he had read (C8.4). The tap that sends takes it, Send's, a chip's or Send
/// again's. A confirmation's second tap is the same send and keeps the first tap's value; a text that came back to the
/// composer and is sent from it again is a new tap, and takes what the chat lists then, under the id it kept (the
/// coordinator's ruling 16 on phase 2E). The outbox keeps a message's value with its entry, from the time of the tap,
/// and every send of the entry carries it, whatever the chat has taken since (C3.4).
@MainActor @Observable
public final class ChatModel {
    /// The chat's messages, oldest first, as its screen lists them.
    public private(set) var entries: [ChatEntry] = []
    /// The `message_id` of the first agent message John has not seen, where the chat opens (§7.2, UX-9), as of the last
    /// `load`; `nil` when he has seen them all.
    public private(set) var firstUnreadID: String?
    /// The composer's text. A personal chat's is kept in the store as it changes, so that it outlives the app; a Positron
    /// chat's stays in memory (C1.6). The composer's field writes John's own edits through `typed(_:)`; setting it is no key
    /// press.
    public var draft: String = "" {
        didSet {
            guard draft != oldValue else { return }
            justSent = false
            keepDraft()
        }
    }
    /// The confirmation hera asked for before it takes the message John sent, or `nil`.
    public private(set) var prompt: ChatPrompt?
    /// The line under the composer, `nil` when there is none. It speaks of the last send: why it was not sent, in the device's
    /// own words (C11.1, C11.7) or hera's `error.reason` as it stands, or that it waits in the outbox; or of the connection:
    /// a Positron chat's last fetch of its text that failed, or Send again's offline line. Each lasts while what it says
    /// holds: a send's until the next send, the outbox's until the store lists the message or the outbox no longer holds it,
    /// and the connection's until a send, a fetch that succeeds or a sync (ruling on the chat's lines, Task 25b). The newer
    /// of the two shows, and the other once the newer clears.
    public private(set) var line: String?

    /// Above this many code points a message is refused, as hera counts them (CC-24).
    nonisolated private static let longestText = 4000
    /// Above this many lines an older agent message is folded (§7.2).
    nonisolated private static let unfoldedLines = 12

    private var chat: Item
    private let client: GatewayClient
    private let store: InboxStore
    private let flow: AnswerFlow
    private let outbox: Outbox
    private let now: @Sendable () -> Date
    private let timeZone: TimeZone
    /// Whether the app is in front, which a refill needs to start (`refillIfNeeded()`; M37, the re-review of slice A).
    private let inFront: @MainActor () -> Bool
    /// Whether the app may show Positron text (`InboxApp.mayShowPositronText`), which a Positron chat's load needs to fetch
    /// and hold its text (C1.6, §13.13).
    private let mayShowPositronText: @MainActor () -> Bool
    /// A key went down in the app (`InboxApp.keyed()`), which John's own edit of the composer is (`typed(_:)`).
    private let keyed: @MainActor () -> Void

    /// The chat's messages as the store last gave them. A Positron chat's are withheld, and say only what hera has (C1.6).
    private var stored: [ChatMessage] = []
    /// A Positron chat's messages as hera last served them, text included, held only here (C1.6).
    private var fetched: [ChatMessage] = []
    /// John's messages that hera holds and that neither the store nor a fetch shows yet, in the hold's state.
    private var echoes: [ChatMessage] = []
    /// A message went since the composer last changed: the bottom offers Next (§7.2).
    private var justSent = false
    /// A message is on its way to hera: another Send waits for its answer, so that one tap sends one message.
    private var posting = false
    /// The message whose confirmation `prompt` asks for, sent again under its id once John confirms (C3.1).
    private var pending: OutgoingMessage?
    /// A message kept in the composer after a send that may have reached hera: the same text sent again goes under its id, so
    /// that hera takes it once (CC-18).
    private var unsent: OutgoingMessage?
    /// The line about the last send, and the message it says waits in the outbox, if it says that.
    private var sendLine: String?
    private var queuedMessageId: String?
    /// The line about the connection: a Positron chat's last fetch of its text, while it failed, or Send again's offline line,
    /// until a fetch succeeds or a sync comes.
    private var connectionLine: String?
    /// Whether a Positron chat's text may be held: from `load` until `forgetPositronText` (C1.6).
    private var holdsText = false
    /// The fetch of a Positron chat's text on its way, and whether another was asked for meanwhile.
    private var fetching: Task<Void, Never>?
    private var fetchAgain = false
    /// Whether a Positron chat's last fetch of its text failed, so that hera heard again fetches it again (`heardHera()`).
    private var fetchFailed = false
    /// The refill of a personal chat's messages after a resync on its way (F12), and whether one is owed: the last failed,
    /// was stopped when the app left the front, or could not start out of the front, so that hera heard again runs it again
    /// (`heardHera()`).
    private var refilling: Task<Void, Never>?
    private var refillOwed = false
    /// The most messages a page of the refill asks for (C3.2).
    nonisolated private static let refillPageLimit = 200

    /// A chat for `chat`, the item as its row or `InboxApp.whole(_:)` gave it. `now` stamps what John sends, and `timeZone`
    /// is the zone of the dividers' times. `inFront` says whether the app is in front, so that no refill starts after it has
    /// left, and `mayShowPositronText` whether the app may show Positron text, so that no Positron chat's text is fetched
    /// while it may not (`InboxApp` gives its own; a model on its own counts as in front and showing it). `keyed` takes the
    /// key press that an edit of the composer is (`InboxApp` gives its `keyed()`; a model on its own notes none).
    public init(
        chat: Item, client: GatewayClient, store: InboxStore, flow: AnswerFlow, outbox: Outbox,
        now: @escaping @Sendable () -> Date, timeZone: TimeZone, inFront: @escaping @MainActor () -> Bool = { true },
        mayShowPositronText: @escaping @MainActor () -> Bool = { true }, keyed: @escaping @MainActor () -> Void = {}
    ) {
        self.chat = chat
        self.client = client
        self.store = store
        self.flow = flow
        self.outbox = outbox
        self.now = now
        self.timeZone = timeZone
        self.inFront = inFront
        self.mayShowPositronText = mayShowPositronText
        self.keyed = keyed
    }

    // MARK: What the screen shows

    /// What sits under the composer: the needs-pane line for a chat that takes no text from the device, which has no
    /// composer; else, while the composer is empty, Next for a chat out of the stream (`stream` `nil`: just made, done for
    /// now, or held), which hera would refuse Done for now on (C3.4), and for every other chat Next straight after a send and
    /// Done for now otherwise; and Send once the composer holds text (§7.2).
    public var bottom: ChatBottom {
        if let paneLine { return .needsPane(paneLine) }
        if draft.isEmpty { return chat.stream == nil || justSent ? .next : .doneForNow }
        return .send
    }

    /// The chips above the composer, the chat's `quick_replies`, while the composer is empty and the chat takes text (§7.2).
    public var quickReplies: [String] {
        guard draft.isEmpty, paneLine == nil else { return [] }
        return chat.chat?.quickReplies ?? []
    }

    /// agent-deck's line about the agent's work, while the turn is the agent's (§7.2).
    public var liveLine: String? {
        guard chat.chat?.turn == .agent else { return nil }
        return chat.chat?.liveLine
    }

    /// The chat's title, as the strip's lines name it (`AnswerFlow.title(of:)`): the asker's title as hera gave it, which the
    /// screen shows in its bar and over each agent message; `Positron item` while a Positron chat's text is not in memory,
    /// before its fetch and once it is forgotten (C1.6); and the chat's id when hera gives no title.
    public var title: String {
        AnswerFlow.title(of: chat)
    }

    /// The title of the chat's navigation bar (`RowPresentation.navigationTitle(of:)`): `Positron item` for a Positron chat
    /// whatever memory holds of it, so that no Positron title reaches the system's window lists (F3); else `title`.
    public var navigationTitle: String {
        chat.positron ? Lines.positronItem : title
    }

    /// Why the chat takes no text from the device, or `nil` when it takes text. A value this build does not know reads C11.1's
    /// `Answer in the pane.`, checked first, so that nothing unknown is guessed at (C0.2). A `chat:` whose route is `pane`,
    /// the chat of a session only the scanner names, which the catalog does not list (C1.2); an item without a chat part,
    /// which names no route, as a `page:` item is, now a notice (C1.3, CC-9); and one hera marks `needs_pane` read the mark's
    /// line, else `Answer in the pane.`
    private var paneLine: String? {
        if chat.hasUnknownValues { return Lines.answerInThePane }
        if chat.chat == nil || chat.chat?.route == .pane || chat.marks.needsPane != nil {
            return chat.marks.needsPane ?? Lines.answerInThePane
        }
        return nil
    }

    // MARK: Reading

    /// Reads the chat as it stands, and where John's reading resumes. A personal chat's messages, its newer snapshot and its
    /// draft come from the store, and are listed at once; when a resync emptied its messages, they are then refilled from hera
    /// (`refillIfNeeded()`, F12), and the chat is listed again once the refill ends (the re-review of slice A).
    /// A Positron chat's text is fetched into memory, the chat itself too when the copy held is
    /// withheld or older than the store's: the chat view calls this again when the app comes back to the foreground, after
    /// `forgetPositronText`. While the app may not show Positron text, as once it has idled, a Positron chat fetches nothing
    /// and holds no text, and keeps its withheld form until a load once it may (C1.6, §13.13). A fetch hera refuses shows its
    /// `error.reason`, and one that gets no answer the offline line, until a send or a fetch that succeeds. The chat is
    /// first the kind its newest stored snapshot says, Positron's or personal (`takeStoredSnapshot()`). The composer
    /// takes what the flow kept for it, the messages that waited in the outbox when the chat turned Positron, with `Not
    /// sent · Send` (`takeTextsBack()`).
    public func load() async {
        takeStoredSnapshot()
        if chat.positron {
            takeTextsBack()
            if mayShowPositronText() {
                holdsText = true
                await fetchText().value
            }
        } else {
            if let messages = try? store.messages(chatId: chat.id) { stored = messages }
            if draft.isEmpty, let kept = try? store.draft(chatId: chat.id) { draft = kept }
            takeTextsBack()
            firstUnreadID = firstUnread()
            rebuild()
            await refillIfNeeded().value
        }
        firstUnreadID = firstUnread()
        rebuild()
    }

    /// Notes that John has seen the chat: the store keeps the `seq` of its newest message, unless it keeps a higher one.
    public func markSeen() throws {
        guard let newest = messages.map(\.seq).max() else { return }
        if let seen = try store.lastReadSeq(chatId: chat.id), seen >= newest { return }
        try store.setLastReadSeq(newest, chatId: chat.id)
    }

    /// Takes the chat's whole stored list, `store.messages(chatId:)`, after a sync change (§7.5). A personal chat lists it,
    /// and takes its newer stored snapshot. A Positron chat's stored list is withheld: when it, or the chat's stored snapshot,
    /// shows what the text in memory lacks, or its last fetch failed, the text is fetched again, unless it has been forgotten.
    /// A chat whose newer stored snapshot says it is Positron's now, or no longer, becomes that kind of chat first
    /// (`takeStoredSnapshot()`; CC-9). A sync heard hera, so the connection's line goes (`heardHera()`).
    public func messagesChanged(_ messages: [ChatMessage]) {
        clearConnectionLine()
        stored = messages
        takeStoredSnapshot()
        if chat.positron {
            if holdsText && (storeIsAhead || fetchFailed) { fetchText() }
            return
        }
        rebuild()
        if (try? store.refillEpoch(chatId: chat.id)) != nil { refillIfNeeded() }
    }

    /// hera was heard: a change came from a sync or the stream, whether or not it named this chat, so the connection's line,
    /// a failed fetch's or Send again's offline line, goes (ruling on the chat's lines, Task 25b). `InboxApp` calls it for
    /// every chat whose model it keeps at each change, and `messagesChanged(_:)` only for the chats the change names (ruling
    /// on Task 30's chat models, Task 30b; review 1 of Task 30b). A Positron chat whose last fetch of its text failed fetches
    /// it again, while it may hold it, so that the text the failure left out comes (ruling on Task 30b's Positron chat, Task
    /// 35b).
    public func heardHera() {
        clearConnectionLine()
        if fetchFailed, holdsText { fetchText() }
        if refillOwed { refillIfNeeded() }
    }

    // MARK: The refill after a resync (C3.2, F12)

    /// Refills a personal chat's messages when a resync emptied the store's since the chat was last refilled
    /// (`InboxStore.refillEpoch(chatId:)`), one refill at a time: it pages `GET /v1/chats/{id}/messages`, newest first, with
    /// `before` the oldest `seq` read so far while `more`, keeps the pages through `InboxStore.refill`, which merges them with
    /// what a sync brought meanwhile, and lists the chat again. A refill hera refuses or that gets no answer shows the line a
    /// failed fetch shows, leaves the chat to be refilled, and runs again once hera is heard. A Positron chat is never
    /// refilled: its text is held in memory only, the latest page of it (`fetchOnce()`). A refill starts only while the app is
    /// in front; out of it, the refill is owed, and runs once hera is heard in front again (M37, the re-review of slice A).
    /// Returns the refill on its way.
    @discardableResult
    public func refillIfNeeded() -> Task<Void, Never> {
        if let refilling { return refilling }
        guard inFront() else {
            if !chat.positron, (try? store.refillEpoch(chatId: chat.id)) != nil { refillOwed = true }
            return Task {}
        }
        let task = Task { [weak self] in
            guard let self else { return }
            await refillOnce()
            refilling = nil
        }
        refilling = task
        return task
    }

    private func refillOnce() async {
        guard !chat.positron, let epoch = try? store.refillEpoch(chatId: chat.id) else { return }
        var pages: [ChatMessage] = []
        var before: Int?
        do {
            while true {
                let page = try await client.call(.messages(chatId: chat.id, before: before, limit: Self.refillPageLimit))
                let messages = page.messages.compactMap(\.value)
                pages += messages
                // A page that brings nothing older than the last would be asked for again for ever.
                guard page.more, let oldest = messages.map(\.seq).min(), oldest < before ?? Int.max else { break }
                before = oldest
            }
            // A refill stopped as the app left the front keeps nothing, and the chat stays to be refilled.
            try Task.checkCancellation()
            try store.refill(pages, chatId: chat.id, epoch: epoch, now: WireTime(date: now()))
            refillOwed = false
            if let messages = try? store.messages(chatId: chat.id) { stored = messages }
            rebuild()
        } catch {
            refillOwed = true
            if !Task.isCancelled { setConnectionLine(line(for: error)) }
        }
    }

    /// The app left the front: the refill on its way, if any, stops, and this returns once it has ended. The chat is left to
    /// be refilled, its resync epoch unmarked, at its next load or once hera is heard in front again (M37, the re-review of
    /// slice A).
    public func stopRefilling() async {
        guard let refilling else { return }
        refilling.cancel()
        await refilling.value
    }

    /// The chat's last screen closed and its model goes: the refill on its way, if any, is cancelled, so that it writes
    /// nothing and pages no further for a model nobody holds. The chat is left to be refilled, its resync epoch unmarked, at
    /// its next load (the re-review of the residual round).
    public func cancelRefill() {
        refilling?.cancel()
    }

    /// The connection's line goes: hera was heard.
    private func clearConnectionLine() {
        if connectionLine != nil { setConnectionLine(nil) }
    }

    /// Drops a Positron chat's text from memory when the app leaves the foreground: its messages, John's own still in their
    /// hold among them, and the chat's text set, `liveLine` and `quickReplies` included. The draft stays, and a fetch on its
    /// way is dropped when it comes back (C1.6, §13.13). Any other chat is left as it is.
    public func forgetPositronText() {
        guard chat.positron else { return }
        holdsText = false
        fetchAgain = false
        fetchFailed = false
        fetched = []
        echoes = []
        chat = chat.withheldForm()
        rebuild()
    }

    // MARK: Sending (§7.4, C3.4)

    /// Sends the composer's text as John's message.
    ///
    /// The device refuses first, with C11.1's line and nothing sent: a chat that takes no text (`Answer in the pane.`),
    /// nothing to send once whitespace is trimmed, as hera refuses `empty_text` (`Nothing to send.`), and more than 4,000 code
    /// points of the text as it stands (`Too long: at most 4000 characters.`), never fewer than hera counts once it has
    /// sanitized the text. While a message is on its way, nothing else goes. Otherwise the message goes under a new lowercase
    /// `message_id`, or under the id of the same text kept after a send that may have reached hera, with the flow's
    /// `hold_ms` and with what the chat lists at this call, before anything is awaited (`shownMessageId(in:)`).
    ///
    /// hera's 202 shows it in its hold, empties the composer of it, has the bottom offer Next, and puts `Message to {title} ·
    /// Undo` on the strip, whose Undo puts the text back in the composer. The strip can outlive the model: the text then goes
    /// where the flow puts text back (`AnswerFlow.putBack`), into the chat's open model, a chat opened again meanwhile, else
    /// into a personal chat's stored draft, which the composer takes when the chat opens again; a Positron chat's, whose draft
    /// lives in a model alone (C1.6), goes with the model. A 422 `confirm_command` or `confirm_control` asks
    /// `prompt`, and any other refusal shows its `error.reason`; the composer keeps its text either way. While hera cannot be
    /// reached, or when its answer is lost, a personal chat's message waits in the outbox (`Queued: sends when hera
    /// answers`), and a Positron chat's stays in the composer (`Not sent · Send`).
    public func send() async {
        await post(draft, fromComposer: true)
    }

    /// Sends `text`, a chip's word, as John's own message (§7.2), by `send()`'s rules. A word kept as `Not sent · Send`, or
    /// whose hold John undoes, goes into the composer.
    public func sendQuickReply(_ text: String) async {
        await post(text, fromComposer: false)
    }

    /// Sends the message `prompt` asks about again, under the same `message_id`, with `as_command` or the control's name in
    /// `confirm` (C3.1, C3.4).
    public func confirmPrompt() async {
        guard let asked = prompt, var message = pending, !posting else { return }
        prompt = nil
        pending = nil
        switch asked {
        case .command: message.asCommand = true
        case .control(let name, _): message.confirm = name
        }
        await submit(message)
    }

    /// Sends nothing: the confirmation is closed, and the text stays in the composer.
    public func cancelPrompt() {
        prompt = nil
        pending = nil
    }

    /// Asks hera to send John's held message `messageId` again, Send again under a message whose `delivery.resend` is true
    /// (§7.7), with a new lowercase `resend_id`, the flow's `hold_ms` and what the chat lists at this call, read first
    /// (`shownMessageId(in:)`), never what the original was written under (C3.4, CC-20). hera decides whether it may go. Accepted,
    /// it is a held write, op `resend`: hera stores John's new message under `resend_id` with the original's text, `in_hold`,
    /// turns the original's `resend` false, and after the hold sends the text by the route that held the original: a
    /// discussion's turn held before its send as a new turn of that same discussion, and a message of the direct route's by
    /// the direct route, to the session's current conversation (John's decision of 2026-11-14). The app makes the one call
    /// for both and shows hera's lines; the syncs bring both messages. Its 202 puts `Message to {title} · Undo` on the strip,
    /// whose Undo puts nothing in the composer: the text never left the chat, and hera offers Send again on the original once
    /// more. A refusal shows its `error.reason` as it stands: `Nothing to send again.` (`resend_unavailable`), `Not sent: the
    /// session is no longer listed.` (`resend_needs_pane`, the direct route's alone), and the rest. While hera cannot be
    /// reached, or when no answer comes, the offline line shows, as the connection's line, until a fetch succeeds or a sync
    /// comes (ruling on the chat's lines, Task 25b).
    public func resend(_ messageId: String) async {
        let shown = Self.shownMessageId(in: entries)
        clearLines()
        if case .offline = flow.connection {
            setConnectionLine(offlineLine)
            return
        }
        let body = ResendBody(resendId: Ids.newUUID(), holdMs: flow.holdMs, shownMessageId: shown)
        do {
            let hold = try await client.call(.resend(chatId: chat.id, messageId: messageId, body: body))
            flow.track(hold, text: Lines.messageTo(title)) {}
        } catch let GatewayError.refused(_, refusal) {
            setSendLine(refusal.error.reason)
        } catch {
            setConnectionLine(offlineLine)
        }
    }

    /// Leaves the chat through the flow's held write: Done for now for a `chat:` id (§7.3), and Mark read for a `page:` chat.
    /// A chat out of the stream (`stream` `nil`), as one just made and still empty is, is left with no write at all: it
    /// waits on nothing, and hera would refuse its Done for now (C3.4: leaving an empty chat writes nothing).
    public func leave() async {
        guard chat.stream != nil else { return }
        _ = await flow.write(chat.isChatId ? .done(chatId: chat.id) : .read, item: chat)
    }

    /// Sends `text` as a new message, unless the device refuses it first. `fromComposer` says it is the composer's text, which
    /// leaves the composer once hera holds it or the outbox keeps it (M14).
    private func post(_ text: String, fromComposer: Bool) async {
        guard !posting else { return }
        prompt = nil
        pending = nil
        if paneLine != nil {
            setSendLine(Lines.answerInThePane)
        } else if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            setSendLine(Lines.nothingToSend)
        } else if text.unicodeScalars.count > Self.longestText {
            setSendLine(Lines.textTooLong)
        } else {
            let id = unsent.flatMap { $0.text == text ? $0.id : nil } ?? Ids.newUUID()
            // What the chat lists now, at this tap, before anything is awaited, also for a message that keeps its id.
            let shown = Self.shownMessageId(in: entries)
            await submit(OutgoingMessage(id: id, text: text, shown: shown, fromComposer: fromComposer))
        }
    }

    /// Sends `message`, or keeps it while hera cannot be reached, and settles what hera answers. Once the pairing has ended,
    /// the connection reading offline, it is refused with `Lines.deviceRevoked` and nothing of it is kept, as the flow
    /// refuses every write (ruling on Task 30b's chat, Task 35b).
    private func submit(_ message: OutgoingMessage) async {
        clearLines()
        if case .offline = flow.connection {
            if flow.closed {
                setSendLine(Lines.deviceRevoked)
            } else {
                keep(message)
            }
            return
        }
        let body = MessageBody(
            messageId: message.id, text: message.text, asCommand: message.asCommand, confirm: message.confirm,
            holdMs: flow.holdMs, shownMessageId: message.shown)
        posting = true
        defer { posting = false }
        do {
            accepted(message, try await client.call(.postMessage(chatId: chat.id, body: body)))
        } catch let GatewayError.refused(_, refusal) {
            refused(message, refusal)
        } catch GatewayError.notPaired {
            // The pairing ended while the message was on its way, as hera revoked the device: whatever came back is dropped,
            // and nothing of the message is kept, in the outbox or the store (§13.7; ruling on Task 30's revocation, Task 30b).
            setSendLine(Lines.deviceRevoked)
        } catch {
            // No answer that could be read: hera may hold it, so it waits under its id, as an answer does (CC-18).
            keep(message)
        }
    }

    /// hera holds `message` (C3.1): it shows in the hold's state, the composer empties of it, the bottom offers Next, and the
    /// strip offers its Undo. The strip does not keep the model: when hera drops the hold once the model is gone, the flow
    /// puts the text back, into the chat's open model, else a personal chat's stored draft; a Positron chat's is never
    /// stored (C1.6).
    private func accepted(_ message: OutgoingMessage, _ hold: HoldAccepted) {
        unsent = nil
        echoes.append(echo(of: message, held: hold))
        if message.fromComposer { draft = Self.composer(afterSending: message.text, from: draft) }
        justSent = true
        rebuild()
        let flow = self.flow, chatId = chat.id, positron = chat.positron
        flow.track(hold, text: Lines.messageTo(title)) { [weak self, weak flow] in
            if let self {
                self.undone(message)
            } else {
                flow?.putTextBack(message.text, chatId: chatId, line: nil, storable: !positron)
            }
        }
    }

    /// John's own edit of the composer, which its field writes through: the draft becomes `text`, and the edit is a key press
    /// in the app, a touch for presence and the idle clocks, since a key typed into a field reaches no responder of the
    /// window's (CC-16, §13.13). Text the app itself puts in the composer, the stored draft at `load()` and what the flow
    /// puts back (`takeBack(text:line:)`), sets `draft` and is no key press: nobody need be there for it. Nor is a write of
    /// the text the composer holds already, as a field may write back what the app put there: it changes nothing.
    public func typed(_ text: String) {
        guard text != draft else { return }
        draft = text
        keyed()
    }

    /// Puts `text` back in the composer, before anything typed since, on a line of its own, and shows `line` as the line
    /// about the last send, `nil` clearing it (ruling on text put back into a chat, Task 25b). The flow's `putBack` routes
    /// here the text it puts back into this chat while it is open: an Undo hera settled after the model that sent the
    /// message had gone, `nil`; a message the outbox's flush could not send, or one moved back from the outbox, `Not sent ·
    /// Send`, as one that waited there for a chat that then turned Positron. A personal chat's stored draft follows, as it
    /// does a keystroke; a Positron chat's stays in the model (C1.6), so the chat is first the kind its newest stored
    /// snapshot says (`takeStoredSnapshot()`): text that comes back as the chat turns Positron, before the model is
    /// handed the change, is not stored.
    public func takeBack(text: String, line: String?) {
        takeStoredSnapshot()
        draft = Self.composer(putting: text, before: draft)
        setSendLine(line)
    }

    /// Takes the texts the flow kept for this chat's composer while no model of it was open
    /// (`AnswerFlow.takeTextsBack(for:)`): the messages that waited in the outbox for the chat when it turned Positron,
    /// oldest first, before what the composer holds, with `Not sent · Send` (C1.6, C3.4).
    private func takeTextsBack() {
        for text in flow.takeTextsBack(for: chat.id).reversed() {
            takeBack(text: text, line: Lines.notSentSend)
        }
    }

    /// hera dropped `message`'s hold on John's Undo: its text goes back in the composer, before anything typed since.
    private func undone(_ message: OutgoingMessage) {
        echoes.removeAll { $0.messageId == message.id }
        draft = Self.composer(putting: message.text, before: draft)
        rebuild()
    }

    /// Puts `text` back in a personal chat's stored draft, before what it keeps, for text the flow puts back while no model of
    /// the chat is open: the composer takes it when the chat opens again (§9.5). A draft the store cannot read is left as it
    /// is.
    static func putBack(_ text: String, inStoredDraftOf chatId: String, store: InboxStore) {
        do {
            let kept = try store.draft(chatId: chatId) ?? ""
            try store.setDraft(composer(putting: text, before: kept), chatId: chatId)
        } catch {
            // The store can neither give nor keep the draft, and no model holds the text: nothing is left to keep it in.
        }
    }

    /// A composer's text once `text` comes back to it while it holds `kept`: `text`, then what was typed since on a line of
    /// its own.
    nonisolated static func composer(putting text: String, before kept: String) -> String {
        kept.isEmpty ? text : text + "\n" + kept
    }

    /// A composer's text once `text`, sent from it, has left it while it holds `draft` (M14): what was typed while the message
    /// was on its way stays, the sent text and the line break after it go. A draft that no longer begins with the sent text,
    /// as one John edited meanwhile, stays as it is.
    nonisolated static func composer(afterSending text: String, from draft: String) -> String {
        guard draft.starts(with: text) else { return draft }
        let rest = draft.dropFirst(text.count)
        return String(rest.first?.isNewline == true ? rest.dropFirst() : rest)
    }

    /// hera refused `message`, which binds nothing (C3.1). A confirmation it asks for becomes `prompt`, the message waiting for
    /// it under its id; any other refusal shows its `error.reason`.
    private func refused(_ message: OutgoingMessage, _ refusal: GatewayErrorBody) {
        unsent = nil
        let args = refusal.error.args
        if refusal.error.code == "confirm_command" {
            ask(.command, about: message)
        } else if refusal.error.code == "confirm_control", let name = args?["control"]?.stringValue,
                  let effect = args?["effect"]?.stringValue {
            ask(.control(name: name, effect: effect), about: message)
        } else {
            setSendLine(refusal.error.reason)
        }
    }

    private func ask(_ question: ChatPrompt, about message: OutgoingMessage) {
        pending = message
        prompt = question
    }

    /// Keeps a message hera did not take. A personal chat's waits in the outbox under its id, and goes by itself once hera
    /// answers (§9.5): `Queued: sends when hera answers` shows until the store lists it or the outbox no longer holds it. A
    /// Positron chat's (C1.6), a confirmed one, whose confirmation the outbox does not keep, and one the outbox cannot take
    /// stay in the composer with `Not sent · Send`, and the same text goes again under the same id. The chat is first the
    /// kind its newest stored snapshot says (`takeStoredSnapshot()`), as in `takeBack`: a chat that turned Positron
    /// before the model was handed the change keeps its message in the composer, and no draft of it is stored; the
    /// outbox refuses such a chat by the store's row too (`Outbox.enqueueMessage`).
    private func keep(_ message: OutgoingMessage) {
        takeStoredSnapshot()
        if !chat.positron && !message.isConfirmed && enqueue(message) {
            unsent = nil
            if message.fromComposer { draft = Self.composer(afterSending: message.text, from: draft) }
            justSent = true
            setSendLine(Lines.queued, queued: message.id)
        } else {
            unsent = message
            if draft.isEmpty { draft = message.text }
            setSendLine(Lines.notSentSend)
        }
    }

    /// Puts `message` in the outbox, given now, with the flow's `hold_ms` and what the chat showed at the message's tap,
    /// never what it lists by now: a message is kept after its call has failed, when the chat may list more (C3.4).
    /// Returns whether the outbox took it.
    private func enqueue(_ message: OutgoingMessage) -> Bool {
        do {
            try outbox.enqueueMessage(
                chat: chat, messageId: message.id, text: message.text, givenAt: WireTime(date: now()), holdMs: flow.holdMs,
                shownMessageId: message.shown)
            return true
        } catch {
            return false
        }
    }

    // MARK: The model's own state

    /// hera's messages as the model holds them: a Positron chat's fetched copies, any other chat's stored ones.
    private var messages: [ChatMessage] {
        chat.positron ? fetched : stored
    }

    /// Lists hera's messages and John's still in their hold, each once: hera's copy replaces John's own once it comes. The
    /// outbox's line goes once the message it speaks of is listed or has left the outbox, sent or moved back to its composer.
    private func rebuild() {
        let messages = self.messages
        let ids = Set(messages.map(\.messageId))
        echoes.removeAll { ids.contains($0.messageId) }
        if let queuedMessageId, ids.contains(queuedMessageId) || !outboxHolds(queuedMessageId) { setSendLine(nil) }
        entries = Self.entries(from: messages + echoes, timeZone: timeZone)
    }

    /// Whether the outbox still holds the message `id`. A read that fails says it does, so that its line stands.
    private func outboxHolds(_ id: String) -> Bool {
        guard let entries = try? outbox.all() else { return true }
        return entries.contains { $0.id == id }
    }

    /// Shows `text` as the line about the last send, or clears it; `messageId` is the message it says waits in the outbox.
    /// The connection's line shows while there is none.
    private func setSendLine(_ text: String?, queued messageId: String? = nil) {
        sendLine = text
        queuedMessageId = text == nil ? nil : messageId
        line = text ?? connectionLine
    }

    /// Shows `text` as the line about the connection, a failed fetch's or Send again's offline line, or clears it. The send's
    /// line shows while there is none.
    private func setConnectionLine(_ text: String?) {
        connectionLine = text
        line = text ?? sendLine
    }

    /// A send starts afresh: neither the last send's line nor the connection's stands.
    private func clearLines() {
        connectionLine = nil
        setSendLine(nil)
    }

    /// The first agent message above the stored `lastReadSeq`, in the order the screen lists them; a divider is no message.
    private func firstUnread() -> String? {
        let seen = try? store.lastReadSeq(chatId: chat.id)
        return Self.ordered(messages).first { message in
            message.from == .agent && message.divider == nil && message.seq > (seen ?? Int.min)
        }?.messageId
    }

    /// Keeps a personal chat's draft in the store, or clears it there when the composer empties. A Positron chat's draft is
    /// never written (C1.6).
    private func keepDraft() {
        guard !chat.positron else { return }
        try? store.setDraft(draft.isEmpty ? nil : draft, chatId: chat.id)
    }

    /// Takes the store's snapshot of the chat when it is newer than the one held, so that whose turn it is, the live line,
    /// the chips, the marks, the route, the asker and the escapes follow hera's item events, never the snapshot the model
    /// was made with (§7.2, CC-9). A Positron chat's stored snapshot is withheld, and its text is fetched, so a model that
    /// holds the chat with its text leaves it to the fetch; one that holds it withheld, as while the app may show no
    /// Positron text and nothing is fetched, has no text to lose and takes the snapshot, and fetches the text again
    /// where it may hold it. The snapshot that says the chat is Positron's no longer is taken either way: the model is
    /// then a personal chat's, listed from the store, and holds no fetched text. A personal chat whose snapshot says it
    /// is Positron's now drops its text as an item's does (C1.6): the model keeps the withheld form, lists nothing from
    /// the store, whose messages of the chat are withheld from then on, and holds the chat's text in memory only, fetched
    /// from hera while the app may show Positron text, until `forgetPositronText()`; the composer's text stays, in
    /// memory, and the store keeps no draft of it.
    private func takeStoredSnapshot() {
        guard let snapshot = try? store.item(id: chat.id), snapshot.rev > chat.rev else { return }
        if chat.positron {
            guard !snapshot.positron else {
                guard chat.withheld else { return }
                chat = snapshot
                if holdsText { fetchText() }
                return
            }
            chat = snapshot
            holdsText = false
            fetchAgain = false
            fetchFailed = false
            fetched = []
            keepDraft()
        } else {
            chat = snapshot
            guard snapshot.positron else { return }
            fetched = []
            rebuild()
            holdsText = mayShowPositronText()
            if holdsText { fetchText() }
        }
    }

    /// The `rev` of the chat's snapshot in the store, 0 when none is stored.
    private var storedRev: Int {
        (try? store.item(id: chat.id))?.rev ?? 0
    }

    /// John's message as it shows while hera holds it: from the app, at the tap, in the hold's state (C2.2).
    private func echo(of message: OutgoingMessage, held hold: HoldAccepted) -> ChatMessage {
        ChatMessage(
            chatId: chat.id, messageId: message.id, seq: 0, rev: 0, from: .john, via: "app", deviceId: nil,
            at: WireTime(date: now()), text: message.text, format: .plain, ask: nil, binding: chat.chat?.binding,
            divider: nil, afterOtherInput: false,
            delivery: Delivery(
                state: .inHold, wait: nil, line: nil, holdId: hold.holdId, dueAt: hold.dueAt, savedAt: nil, sentAt: nil,
                repliedAt: nil, resend: false),
            withheld: false)
    }

    /// The line for a call that failed: hera's `error.reason` as it stands, or the offline line when no answer came that
    /// could be read.
    private func line(for error: any Error) -> String {
        if case GatewayError.refused(_, let refusal) = error { return refusal.error.reason }
        return offlineLine
    }

    /// C11.7's `Offline · last synced {time}`, by the flow's rule (`AnswerFlow.offlineLine(_:timeZone:)`).
    private var offlineLine: String {
        AnswerFlow.offlineLine(flow.connection, timeZone: timeZone)
    }

    // MARK: A Positron chat's text (C1.6)

    /// Whether the store shows what a Positron chat's text in memory lacks: a newer snapshot of the chat, a message the fetch
    /// did not bring that is newer than the oldest it did, or a newer revision of one it brought.
    private var storeIsAhead: Bool {
        if storedRev > chat.rev { return true }
        let revs = Dictionary(fetched.map { ($0.messageId, $0.rev) }, uniquingKeysWith: max)
        let oldest = fetched.map(\.seq).min() ?? Int.min
        return stored.contains { message in revs[message.messageId].map { message.rev > $0 } ?? (message.seq > oldest) }
    }

    /// Fetches a Positron chat's text, one fetch at a time: one asked for while another is on its way runs once that one
    /// ends, so that it reads what hera has by then. Returns the fetch on its way.
    @discardableResult
    private func fetchText() -> Task<Void, Never> {
        if let fetching {
            fetchAgain = true
            return fetching
        }
        let task = Task { [weak self] in
            guard let self else { return }
            repeat {
                fetchAgain = false
                await fetchOnce()
            } while fetchAgain && holdsText
            fetching = nil
        }
        fetching = task
        return task
    }

    /// One fetch of a Positron chat's text into memory: the chat itself when the copy held is withheld or older than the
    /// store's, then its newest 200 messages. What comes back once the text may no longer be held is dropped.
    ///
    /// Only the latest page is held, in memory, and never paged further back (ruling on F12): a Positron chat's text never
    /// reaches the store (C1.6), so no resync empties it, and the older messages of a long Positron chat stay on hera in
    /// slice 1.
    private func fetchOnce() async {
        if chat.withheld || storedRev > chat.rev, let whole = try? await client.call(.item(id: chat.id)).item, holdsText,
           whole.id == chat.id, !whole.withheld, whole.rev >= chat.rev {
            chat = whole
        }
        do {
            let page = try await client.call(.messages(chatId: chat.id, before: nil, limit: 200))
            guard holdsText else { return }
            fetched = page.messages.compactMap(\.value)
            fetchFailed = false
            setConnectionLine(nil)
            rebuild()
        } catch {
            guard holdsText else { return }
            fetchFailed = true
            setConnectionLine(line(for: error))
        }
    }

    // MARK: Entries and pinned answer bars

    /// The entries of `messages`, oldest first: by `at`, the time each was made, then by `seq` (§7.2).
    ///
    /// - A message with a `divider` shows `Session restarted {HH:mm}: new conversation` for `restarted`, `binding-lost` and a
    ///   value this build does not know, and `Fresh context {HH:mm}` for `fresh-context`, at the message's `at` in `timeZone`.
    /// - A message `from: other` shows `You, in the pane: {text}` when its `via` is `pane` (`You, in the pane` when it is
    ///   withheld), else `Another session sent a message` (§7.5).
    /// - A message of John's that was undone, whose `delivery.state` is `cancelled`, is not listed: its text went back to the
    ///   composer (C2.2).
    /// - Every agent message but the newest is folded when its text has more than 12 lines (§7.2).
    nonisolated public static func entries(from messages: [ChatMessage], timeZone: TimeZone) -> [ChatEntry] {
        let listed = ordered(messages).filter { $0.delivery?.state != .cancelled }
        let newestAgent = listed.last { $0.from == .agent && $0.divider == nil }?.messageId
        return listed.map { message in
            if let divider = message.divider {
                let time = Lines.hm(message.at.date, timeZone)
                let text = divider == "fresh-context" ? Lines.freshContext(time) : Lines.sessionRestarted(time)
                return .divider(id: message.messageId, text: text)
            }
            if message.from == .other {
                let text = message.via == "pane"
                    ? Lines.youInThePane(message.withheld ? nil : message.text) : Lines.anotherSessionSentAMessage
                return .muted(id: message.messageId, text: text)
            }
            let folded = message.from == .agent && message.messageId != newestAgent && lineCount(message.text) > unfoldedLines
            return .message(message, folded: folded)
        }
    }

    /// What a chat that lists `entries` shows, as a message's and a Send again's `shown_message_id` say it (C3.4; CC-74):
    /// the `message_id` of the newest agent message listed, the last entry that is a message `from` `agent`, or `nil`
    /// when it lists none. A divider, a line of other input, John's own message and one from a sender this build does
    /// not know are no agent's message. It reads the entries as listed, by `at` then `seq`: a Positron chat names the
    /// newest message it fetched, and none once its text is forgotten, and a message of John's that was undone, which
    /// is not listed, counts for nothing. An id out of the field's form, `m-` and a seq (`Ids.isAgentMessageId`), is
    /// not named, `nil`: hera would refuse the whole message as `malformed`.
    nonisolated public static func shownMessageId(in entries: [ChatEntry]) -> String? {
        for case .message(let message, _) in entries.reversed() where message.from == .agent {
            return Ids.isAgentMessageId(message.messageId) ? message.messageId : nil
        }
        return nil
    }

    /// The items pinned above the chat's composer among `items` (`pinnedItems(for:in:)`), for the chat as it stands now: its
    /// asker is the newest item event's, so that a steward's chat that lacked its steward's name when the screen opened
    /// pins the steward's questions once hera names it (CC-9). The screen asks the model, and keeps no snapshot to ask by.
    public func pinnedItems(in items: [Item]) -> [Item] {
        Self.pinnedItems(for: chat, in: items)
    }

    /// The items pinned above the composer as answer bars (§7.1, §7.8): for a steward's chat, its `stq:` questions; for any
    /// other chat, the polls and yes/no items of its session. Either way only those in the unread stream, which waits on John
    /// (C1.1), in the order of `items`.
    nonisolated public static func pinnedItems(for chat: Item, in items: [Item]) -> [Item] {
        if let steward = chat.asker.steward {
            return items.filter { $0.id.hasPrefix("stq:") && $0.asker.steward == steward && $0.stream != nil }
        }
        guard let session = chat.asker.sessionId else { return [] }
        return items.filter { item in
            (item.kind == .poll || item.kind == .yesno) && item.asker.sessionId == session && item.stream != nil
        }
    }

    /// The questions pinned above the composer while the chat's screen stays open (§6.8, §7.1), from `open`, the questions
    /// `pinnedItems(for:in:)` pins now, and `drawn`, those the screen drew until now. A question drawn that is still
    /// pinned keeps its place, as `open` has it. One that has left the stream keeps its place too, as `stored` holds it
    /// then, so that a question that resolves while John reads the chat shows `.resolved` with Next rather than
    /// vanishing, but at most one does, the newest (the ruling on surprise 3 of the second run on the development
    /// gateway, where two answered bars stood over the composer):
    ///
    /// - of the questions that have left the stream since they were last drawn, the one whose last change is the newest,
    ///   by its `seq`, and the later in place of two alike, stays, and every question that had resolved before goes;
    /// - when none has and `open` pins a question that was not drawn, a new one, a question that had resolved before goes;
    /// - with nothing after it, a question that had resolved stays until the screen closes.
    ///
    /// One neither pinned nor stored out of the stream goes. Then come the questions `open` pins that were not drawn, in
    /// its order. `stored` is the store's snapshots of the questions drawn that `open` leaves out (ruling on Task 34's
    /// pinned questions, Task 35b). A question drawn resolved is one whose `stream` is `nil` in `drawn`, which holds what
    /// this function returned last.
    nonisolated public static func pinned(open: [Item], drawn: [Item], stored: [Item]) -> [Item] {
        let pinnedNow = Dictionary(open.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        let resolved = Dictionary(
            stored.filter { $0.stream == nil }.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        // The drawn questions now out of the stream, in their places: those that have just left it, and those drawn so.
        let gone = drawn.filter { pinnedNow[$0.id] == nil }.compactMap { was in resolved[was.id].map { (was: was, now: $0) } }
        let justResolved = gone.filter { $0.was.stream != nil }.map(\.now)
        let drawnIds = Set(drawn.map(\.id))
        let staying: String?
        if let newest = justResolved.enumerated().max(by: { ($0.element.seq, $0.offset) < ($1.element.seq, $1.offset) }) {
            staying = newest.element.id
        } else if open.contains(where: { !drawnIds.contains($0.id) }) {
            staying = nil
        } else {
            staying = gone.last?.now.id
        }
        let kept = drawn.compactMap { pinnedNow[$0.id] ?? ($0.id == staying ? resolved[$0.id] : nil) }
        let keptIds = Set(kept.map(\.id))
        return kept + open.filter { !keptIds.contains($0.id) }
    }

    /// `messages` oldest first: by `at`, then by `seq`, then by id, as the store lists them.
    nonisolated private static func ordered(_ messages: [ChatMessage]) -> [ChatMessage] {
        messages.sorted { ($0.at.millis, $0.seq, $0.messageId) < ($1.at.millis, $1.seq, $1.messageId) }
    }

    /// The lines of `text`, split at LF, the line ending of every text hera serves (C0.4); 0 for none.
    nonisolated private static func lineCount(_ text: String?) -> Int {
        text?.unicodeScalars.split(separator: "\n", omittingEmptySubsequences: false).count ?? 0
    }
}

/// A message of John's on its way to hera, and what every send of it repeats (C3.4, CC-18).
private struct OutgoingMessage {
    /// The `message_id`: a lowercase UUID, one per message, kept for each send of it.
    let id: String
    /// The text as John wrote or chose it, sent as it stands.
    let text: String
    /// What the chat showed at the tap that sent it, the newest agent message it listed or `nil` for none
    /// (`ChatModel.shownMessageId(in:)`): every send of the message carries it, a confirmed one too, and the outbox's
    /// entry keeps it (C3.4).
    let shown: String?
    /// Whether it is the composer's text, rather than a chip's word (M14).
    var fromComposer = false
    /// Sent as a command, once John has confirmed that.
    var asCommand = false
    /// The steward's control John confirmed, by name.
    var confirm: String?

    /// Whether John confirmed anything for it: the outbox keeps no confirmation.
    var isConfirmed: Bool {
        asCommand || confirm != nil
    }
}
