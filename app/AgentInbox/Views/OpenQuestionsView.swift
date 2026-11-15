import AgentInboxCore
import SwiftUI

/// The open questions of a session or of a steward, each on the item screen's pinned panel: what a chat pins above its
/// composer (§7.1, §7.8), and what a session's or a steward's detail lists (§10.5, §10.6). The chat and the details draw
/// this one view, so that a question is answered, replied to and chatted about alike wherever it shows.
///
/// `items` are the questions as the store holds them, which the screen that draws the view, `host`, reads again as the
/// items change. Each is drawn exactly as the item screen lays it out (`ShownScreen`), with the device's marks
/// (`InboxApp.local`), a Positron question with its text once fetched, and is answered with path `screen`. A question that
/// changes while John reads it keeps the version he read, its text still, under `Changed · Show new version`, until he takes
/// the new one (§6.8). `collapsed`, as a chat's are while John writes, each shows its question's line and its bar
/// (`PinnedPanelView`). What Next does on a bar is `DetailPanels.next(on:onDetail:leftTheStream:collapsed:)`'s to say:
/// a notice's marks it read through the flow (§8.3), wherever it shows; a bar whose answer has settled, or whose
/// question has left the stream, has the chat's own Next, `next`, above a chat's composer, and none on a detail, where
/// nothing follows the panel, nor, for a question that has left the stream, while the panels are collapsed, where the
/// Next under the composer is the same one.
///
/// Reply and Chat go where `EscapeAction` says (§6.4, §6.9, C3.3). In a chat, whose id is `ownChat`, the bar keeps Chat only
/// where Chat is held, Chat about this or No, then chat, since any other Chat would only open the chat John is in; a chat
/// hera names other than `ownChat` opens over the host. On a detail, `ownChat` `nil`, the bar keeps the item screen's Chat,
/// opened through `ChatOpening`. The Pane opens, and a sheet's chat is pushed, only while the host is the screen shown,
/// `path`'s last; `ChatOpening` pushes a chat only while the screen it was asked on is still the one shown.
///
/// The whole copies of the Positron questions are held here, in memory only, and fetched only while the window shows
/// Positron text (`InboxApp.showsPositronText(at:)`). When the app leaves the front, idles or the Mac's screen locks, they
/// go, and a sheet on a Positron question closes (`forgetsPositronText`; C1.6, §13.13); they are fetched again once the
/// window shows Positron text again, and after every purge that found it still in front (`InboxApp.positronPurges`). A
/// detail keeps the view across its purges (`readsOpenItems`), so that a sheet on a personal question stays open, with
/// what John typed into it (`InboxApp.sheetClosesAtPurge(on:)`).
struct OpenQuestionsView: View {
    let app: InboxApp
    /// The questions, as the store holds them.
    let items: [Item]
    /// The screen that draws the view: a chat's, a session's detail or a steward's.
    let host: Destination
    @Binding var path: [Destination]
    /// The chat whose screen draws the view; `nil` on a detail.
    var ownChat: String? = nil
    /// Whether each question shows only its line and its bar.
    var collapsed = false
    /// What Next does above a chat's composer on a bar whose answers have settled or whose question has left the
    /// stream (§6.8); a detail's bars offer none, nor does the collapsed panel of a question that has left the stream.
    var next: @MainActor () -> Void = {}

    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.dynamicTypeSize) private var typeSize

    /// The Positron questions' whole copies, in memory only (C1.6), and the version of each question the view shows (§6.8).
    @State private var copies = ItemCopies()
    /// The question a Reply's sheet, or No, then chat's, is open on.
    @State private var replying: PinnedReply?
    /// A line shown for 2 s on the panel of the question whose Chat was refused (`ChatOpening`), and that question's id.
    @State private var notice = TransientLine()
    @State private var noticeOn: String?
    /// Counts the answers given on the bars, each a light haptic (§6.5).
    @State private var answers = 0
    /// Whether the view holds Positron text: until the app leaves the front, an idle purge or a screen lock
    /// (`forgetPositronText()`), and again once the window shows Positron text.
    @State private var inFront = true

    var body: some View {
        let positron = items.filter(\.positron)
        let shown = items.map { copies.shown($0.id, stored: $0) ?? $0 }
        return VStack(spacing: 8) {
            ForEach(shown, id: \.id) { item in
                pinnedPanel(item)
            }
        }
        .sheet(item: $replying) { request in
            replySheet(request)
        }
        .sensoryFeedback(.impact(weight: .light), trigger: answers)
        .task(id: WholeLoad(
            positron, inFront: inFront && app.showsPositronText(at: scenePhase), live: isLive, purges: app.positronPurges)
        ) {
            await loadWhole(positron, drawn: items)
        }
        // Each question as drawn is the version shown, unless its display digest differs from the one John read.
        .onChange(of: shown, initial: true) { _, items in
            for item in items { copies.show(item) }
        }
        // Back in front, or past an idle purge or a screen lock, the questions are fetched again.
        .onChange(of: app.showsPositronText(at: scenePhase)) { _, shows in
            if shows { inFront = true }
        }
        // A purge that comes while the window shows Positron text, as when the app was back in front before it ended, leaves
        // the view in front.
        .forgetsPositronText(app, forgetPositronText) {
            if app.showsPositronText(at: scenePhase) { inFront = true }
        }
    }

    // MARK: What the view draws

    /// An open question, `item` as the view shows it, a Positron question with its text once fetched: the item screen's
    /// pinned panel for it, exactly as the item screen lays it out (`ShownScreen`), with the device's marks
    /// (`InboxApp.local`). A question that changes while John reads keeps the version he read, its text still, under
    /// `Changed · Show new version`, until he takes the new one (§6.8).
    private func pinnedPanel(_ item: Item) -> some View {
        let shown = ShownScreen.make(
            item: item, version: copies.version(of: item.id), now: app.now(), timeZone: app.timeZone,
            size: TypeSize(typeSize), local: app.local, connection: app.connection)
        return PinnedPanelView(
            screen: shown.content, bar: pinned(shown.bar, of: item), hasDeadline: shown.item.deadline != nil,
            notice: noticeOn == item.id ? notice.text : nil, actions: pinnedActions(item, bar: shown.bar),
            swiped: { _ in },
            collapsed: collapsed, offlineLine: shown.offlineLine)
            // The panel is a container a test finds by its question's id, to see that what it draws lies within it.
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("pinned-\(item.id)")
    }

    /// A question's bar, `item`'s: the item screen's, and stacked from AX3 up without the Context button the item screen
    /// keeps there, since neither a chat nor a detail shows a question's context. In a chat it keeps Chat where Chat is held,
    /// Chat about this or No, then chat (`EscapeAction.chat(for:)`), and drops it where Chat would only open this same chat;
    /// on a detail it keeps the item screen's Chat.
    private func pinned(_ bar: AnswerBar, of item: Item) -> AnswerBar {
        guard case .options(let buttons, let all, let reply, let chat, let more, let style, let armed) = bar else { return bar }
        let kept = ownChat == nil || [.heldChat, .noThenChatSheet].contains(EscapeAction.chat(for: item))
        return .options(
            buttons: buttons, moreSheet: all, reply: reply, chat: kept ? chat : nil, more: more,
            style: style == .fullWidth ? .stacked : style, armed: armed)
    }

    // MARK: The Positron copies

    /// The app left the front, idled, or the Mac's screen locked: the Positron questions' text goes from memory, and a reply
    /// sheet on a Positron question closes, one whose question turned Positron since it opened among them
    /// (`InboxApp.sheetClosesAtPurge(on:)`) (C1.6, §13.13).
    private func forgetPositronText() {
        inFront = false
        copies.leftFront()
        if let request = replying, app.sheetClosesAtPurge(on: request.item) { replying = nil }
    }

    /// What the loading of the Positron questions follows: their ids and stored `rev`s, the app in front, hera heard, and
    /// the app's purges of Positron text. A purge that finds the window still in front leaves everything else as it was,
    /// and the copies it dropped would then stay withheld (T8 of the dashboard's whole-branch review), on a detail and
    /// in a chat alike.
    private struct WholeLoad: Equatable {
        let ids: [String]
        let revs: [Int]
        let inFront: Bool
        let live: Bool
        let purges: Int

        init(_ items: [Item], inFront: Bool, live: Bool, purges: Int) {
            ids = items.map(\.id)
            revs = items.map(\.rev)
            self.inFront = inFront
            self.live = live
            self.purges = purges
        }
    }

    /// Loads whole each Positron question whose text the view lacks, through `InboxApp.whole`, while the app is in front,
    /// since only that copy can be answered (C1.6). Then it lets go of the copies, and the versions, of the questions no
    /// longer `drawn`.
    private func loadWhole(_ items: [Item], drawn: [Item]) async {
        guard inFront, app.showsPositronText(at: scenePhase) else { return }
        for item in items where copies.needsWhole(item.id, stored: item) {
            let copy = await app.whole(item.id)
            guard !Task.isCancelled, inFront, app.showsPositronText(at: scenePhase) else { return }
            copies.took(copy, for: item.id, live: isLive)
        }
        copies.keep(only: drawn.map(\.id))
    }

    private var isLive: Bool {
        if case .live = app.connection { true } else { false }
    }

    // MARK: What John does

    /// What a question's bar, `bar`, does. Its Next is as `DetailPanels.next(on:onDetail:leftTheStream:collapsed:)`
    /// decides: a notice's marks it read, a write through the flow whose line and Undo the strip shows (§8.3); a settled
    /// or resolved bar has the chat's `next` above a chat's composer, and none on a detail, nor on the collapsed panel
    /// of a question that has left the stream, each of which then draws no button.
    private func pinnedActions(_ item: Item, bar: AnswerBar) -> AnswerBarActions {
        var actions = AnswerBarActions(
            answer: { option in answer(item, key: option.key, condition: nil) },
            reply: { reply(on: item) },
            chat: { chat(on: item) },
            more: { write(.more, on: item) },
            pane: openPane(of: item),
            notAQuestion: { write(.noise, on: item) },
            showNewVersion: { copies.takeNewVersion(item) })
        let next = DetailPanels.next(
            on: bar, onDetail: ownChat == nil, leftTheStream: item.stream == nil, collapsed: collapsed)
        switch next {
        case .markRead?: actions.noticeNext = { write(.read, on: item) }
        case .hosts?: actions.next = self.next
        case nil: break
        }
        return actions
    }

    /// Reply on a question, `item`, as `EscapeAction.reply(for:)` decides it (§6.4, §6.9): a steward's letter sheet, the
    /// text sheet, or nothing.
    private func reply(on item: Item) {
        let action = EscapeAction.reply(for: item)
        guard action != .none else { return }
        replying = PinnedReply(item: item, action: action)
    }

    /// The sheet `request` opens over the host: the steward's letters and condition, answered as an option is; the text
    /// sheet, sent as a held Reply; or No, then chat's, sent as a held Chat. After either text the host stays as it is: in
    /// a chat, the chat a question's No, then chat opens is its session's, this one; another that hera names, and on a
    /// detail any that it names, opens over the host while the host is the screen shown.
    @ViewBuilder
    private func replySheet(_ request: PinnedReply) -> some View {
        switch request.action {
        case .letterSheet:
            StewardReplySheet(item: request.item) { key, condition in
                answer(request.item, key: key, condition: condition)
            }
        case .textSheet, .noThenChatSheet:
            if let flow = app.flow {
                let form: SheetDraft.Form = request.action == .textSheet ? .reply : .noThenChat
                ReplySheet(item: request.item, form: form, flow: flow) { opened in
                    guard let opened, opened != ownChat, path.last == host else { return }
                    ChatOpening.push(
                        .chat(opened), heldOn: nil, positron: request.item.positron, app: app, path: $path)
                }
            }
        default:
            EmptyView()
        }
    }

    /// Chat on a question, `item`, as `EscapeAction.chat(for:)` decides it (§6.9, C3.3, C3.4): No, then chat opens its text
    /// sheet over the host; Chat about this is held through `ChatOpening`, and in a chat the chat stays as it is, its one
    /// composer with it, since the chat hera names is this one. Any other Chat is a detail's alone, the item screen's,
    /// opened through `ChatOpening` too; a chat's bar offers none (`pinned(_:of:)`). `ChatOpening` pushes a chat only while
    /// the screen that asked is still the one shown, and its refusal shows on the question's panel for 2 s.
    private func chat(on item: Item) {
        let action = EscapeAction.chat(for: item)
        switch action {
        case .noThenChatSheet:
            replying = PinnedReply(item: item, action: .noThenChatSheet)
        case .none:
            return
        default:
            guard ownChat == nil || action == .heldChat else { return }
            noticeOn = item.id
            Task { await ChatOpening.chat(from: item, app: app, path: $path, line: notice) }
        }
    }

    /// What Pane does on a question's bar (§6.9): it opens the pane of the session that asks it, over the host, while the
    /// host is the screen shown; `nil`, which leaves Pane disabled, for a question no session asks.
    private func openPane(of item: Item) -> (@MainActor () -> Void)? {
        guard let session = PaneSession(of: item) else { return nil }
        return {
            guard path.last == host else { return }
            path.append(.pane(session))
        }
    }

    /// Answers a question with `key`, and `condition` for a steward's, through the flow (path `screen`), with a light
    /// haptic (§6.5); the strip says what became of it.
    private func answer(_ item: Item, key: String, condition: String?) {
        guard let flow = app.flow else { return }
        answers += 1
        Task { _ = await flow.answer(item, key: key, condition: condition, path: .screen) }
    }

    /// A write through the flow: a steward question's More, Not a question (§6.10), or a notice's Next, which marks it
    /// read (§8.3).
    private func write(_ op: WriteOp, on item: Item) {
        guard let flow = app.flow else { return }
        Task { _ = await flow.write(op, item: item) }
    }
}

/// The question a Reply's sheet, or No, then chat's, is open on, and which sheet (`EscapeAction.reply(for:)`,
/// `EscapeAction.chat(for:)`).
private struct PinnedReply: Identifiable {
    let item: Item
    let action: EscapeAction
    var id: String { item.id }
}
