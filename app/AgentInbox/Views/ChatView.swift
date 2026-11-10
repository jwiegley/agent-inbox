import AgentInboxCore
import SwiftUI

/// A chat's screen (§7.2 to §7.7), opened by a chat's row or by Chat on an item.
///
/// Under the strip (§6.5, §6.6) run the chat's entries as its model lists them (`ChatModel.entries`): oldest first, by the
/// time each was made, then by `seq`; then the agent's live line while it works. Pinned at the bottom are the open questions
/// of the chat's session, or of its steward, each on the item screen's pinned panel, answered with path `screen`, and kept
/// at the version John read when it changes, under `Changed · Show new version`, until he takes the new one (§6.8); then the
/// chips, the composer, the line about the last send, and Done for now, or Next straight after a send. A chat that takes no
/// text from the device, such as a page's, has the item screen's needs-the-pane bar in their place, Pane and Not a question
/// (`AnswerBarView`), then Mark read, or Done for now for a `chat:` id. A confirmation hera asks for shows as a dialog, `Send
/// as a command?` or `Confirm: {effect}.` (C3.4).
///
/// The model is `InboxApp`'s (`chatModel(for:)`), so that text the flow puts back reaches the chat on screen (§9.5). The
/// screen reports its closing (`chatClosed(_:)`), and the model goes once no hold of its is pending. The chat opens at the
/// first agent message John has not seen, else at its end. It then notes that he has seen them, and its row loses its
/// unopened dot (§5.2, UX-9).
///
/// When the app leaves the front, a Positron chat's text goes from its model, and the pinned Positron questions' text from
/// memory (C1.6, §13.13). The model loads again once the app is back, and the questions are fetched again. The screen keeps
/// of a Positron chat only its withheld form, so that no text of it stays in the screen's own state.
///
/// Next, Done for now, Mark read and Not a question go on (§5.7). From a chat opened over another screen, as the item screen
/// Chat was tapped on, they go back to it. From the stream they go to the item screen of the first item a pass would come
/// to, the chat passed over, or back to the stream when none is left. Views call `Lines` members and compose no text (C11.0).
struct ChatView: View {
    let app: InboxApp
    let chatId: String
    @Binding var path: [Destination]

    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.dynamicTypeSize) private var typeSize

    /// The chat as the screen opened it: its stored snapshot, or hera's copy while the store has none; of a Positron chat, the
    /// withheld form, whose text set only the model holds (C1.6). Its id, session and steward are what the screen reads.
    @State private var chat: Item?
    @State private var model: ChatModel?
    /// The folded messages John has opened whole.
    @State private var unfolded: Set<String> = []
    /// Counts the screen's openings, after each of which it scrolls to where reading resumes.
    @State private var openings = 0
    /// Whether the app is in front, as the scene last said.
    @State private var inFront = true
    /// The pinned Positron questions' whole copies, in memory only (C1.6), and the version of each pinned question the screen
    /// shows (§6.8).
    @State private var copies = ItemCopies()
    /// The confirmation hera asked for, as the dialog shows it.
    @State private var asked: ChatPrompt?
    /// The pinned steward question the reply sheet is open on.
    @State private var replying: PinnedReply?
    /// Counts the answers given on the pinned bars, each a light haptic (§6.5).
    @State private var answers = 0

    /// The id of the end of the entries, where a chat whose messages John has all seen opens.
    private static let end = "end"

    var body: some View {
        let pinned = pinnedItems
        let positron = pinned.filter(\.positron)
        let shown = pinned.map { copies.shown($0.id, stored: $0) ?? $0 }
        return ScrollViewReader { proxy in
            ScrollView {
                if let model {
                    entries(model)
                }
            }
            // The composer's Return starts a new line, so a drag down the messages is what puts the keyboard away.
            .scrollDismissesKeyboard(.interactively)
            .onChange(of: openings) { scrollToReading(proxy) }
        }
        .safeAreaBar(edge: .top) {
            StripView(app: app)
                .padding(.horizontal)
        }
        .safeAreaBar(edge: .bottom) {
            if let model {
                bottom(model, pinned: shown)
            }
        }
        .navigationTitle(Text(verbatim: title))
        .navigationBarTitleDisplayMode(.inline)
        .confirmationDialog(
            Text(verbatim: asked.map(Self.question) ?? ""), isPresented: confirming, titleVisibility: .visible
        ) {
            Button(action: confirm) {
                Text(verbatim: Lines.send)
            }
            Button(role: .cancel) {
                model?.cancelPrompt()
            } label: {
                Text(verbatim: Lines.cancel)
            }
        }
        .sheet(item: $replying) { request in
            StewardReplySheet(item: request.item) { key, condition in
                answer(request.item, key: key, condition: condition)
            }
        }
        .sensoryFeedback(.impact(weight: .light), trigger: answers)
        .task { await open() }
        .task(id: WholeLoad(positron, inFront: inFront, live: isLive)) { await loadWhole(positron) }
        // Each pinned question as drawn is the version shown, unless its display digest differs from the one John read.
        .onChange(of: shown, initial: true) { _, items in
            for item in items { copies.show(item) }
        }
        .onChange(of: model?.prompt) { _, prompt in asked = prompt }
        .onChange(of: scenePhase) { _, phase in phaseChanged(phase) }
        .onDisappear { app.chatClosed(chatId) }
    }

    // MARK: What the screen draws

    /// The entries, the live line while the agent works, and the end, which a chat John has seen whole opens at.
    private func entries(_ model: ChatModel) -> some View {
        LazyVStack(alignment: .leading, spacing: 20) {
            ForEach(model.entries) { entry in
                ChatMessageView(
                    entry: entry, sessionName: model.title, timeZone: app.timeZone, unfolded: unfolded.contains(entry.id),
                    undoable: undoable(entry), showMore: { unfolded.insert(entry.id) }, undo: undo,
                    sendAgain: { Task { await model.resend(entry.id) } })
            }
            if let live = model.liveLine {
                Text(verbatim: live)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            Color.clear
                .frame(height: 0)
                .accessibilityHidden(true)
                .id(Self.end)
        }
        .padding()
    }

    /// The pinned bottom: each open question of the session on a panel of its own, then the chat's own panel.
    private func bottom(_ model: ChatModel, pinned: [Item]) -> some View {
        VStack(spacing: 8) {
            ForEach(pinned, id: \.id) { item in
                pinnedPanel(item)
            }
            chatPanel(model)
        }
    }

    /// An open question pinned above the composer (§7.1, §7.8), `item` as the screen shows it, a Positron question with its
    /// text once fetched: the item screen's pinned panel for it, exactly as the item screen lays it out (`ShownScreen`), with
    /// the device's marks (`InboxApp.local`). A question that changes while John reads the chat keeps the version he read,
    /// its text still, under `Changed · Show new version`, until he takes the new one (§6.8). Its Next goes on, as the chat's
    /// own does.
    private func pinnedPanel(_ item: Item) -> some View {
        let shown = ShownScreen.make(
            item: item, version: copies.version(of: item.id), now: app.now(), timeZone: app.timeZone,
            size: TypeSize(typeSize), local: app.local)
        return PinnedPanelView(
            screen: shown.content, bar: Self.pinned(shown.bar), hasDeadline: shown.item.deadline != nil, notice: nil,
            actions: pinnedActions(item), swiped: { _ in })
    }

    /// The chat's own panel. A chat that takes text has the chips while the composer is empty, the composer, the line about
    /// the last send or the connection, then Done for now or Next. One that takes none has that line, the item screen's
    /// needs-the-pane bar for the reason the model gives, and the leaving of the chat under it.
    private func chatPanel(_ model: ChatModel) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            switch model.bottom {
            case .needsPane(let reason):
                composerLine(model.line)
                // The needs-the-pane bar offers no sheet of every option.
                AnswerBarView(
                    bar: .needsPane(reason: reason), actions: AnswerBarActions(pane: openPane, notAQuestion: notAQuestion),
                    showingAllOptions: .constant(false))
                leaveButton
            case let bottom:
                chips(model)
                ComposerView(draft: Binding(get: { model.draft }, set: { model.draft = $0 })) {
                    Task { await model.send() }
                }
                composerLine(model.line)
                control(bottom)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .glassEffect(.regular, in: .rect(cornerRadius: 20))
        .padding(.horizontal, 8)
    }

    /// The chips (§7.2): the quick replies hera found for the newest agent message's ask, each sent as John's own message.
    @ViewBuilder
    private func chips(_ model: ChatModel) -> some View {
        if !model.quickReplies.isEmpty {
            HStack(spacing: 8) {
                ForEach(Array(model.quickReplies.enumerated()), id: \.offset) { _, word in
                    Button {
                        Task { await model.sendQuickReply(word) }
                    } label: {
                        Text(verbatim: word)
                            .frame(minWidth: 44, minHeight: 44)
                    }
                    .buttonStyle(.bordered)
                    .buttonBorderShape(.capsule)
                    .accessibilityIdentifier("chip-\(word)")
                }
            }
        }
    }

    /// The model's line under the composer (`ChatModel.line`), as it stands.
    @ViewBuilder
    private func composerLine(_ line: String?) -> some View {
        if let line {
            Text(verbatim: line)
                .font(.footnote)
        }
    }

    /// Done for now while the composer is empty, and Next straight after a send (§7.2). While the composer holds text, Send
    /// is the primary control and nothing sits under it.
    @ViewBuilder
    private func control(_ bottom: ChatBottom) -> some View {
        switch bottom {
        case .doneForNow:
            leaveButton
        case .next:
            Button(action: goOn) {
                Text(verbatim: Lines.next)
                    .font(.body.weight(.semibold))
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.borderedProminent)
        case .send, .needsPane:
            EmptyView()
        }
    }

    /// The leaving of the chat (§7.2, §7.3), named by what it does (`leaveTitle`): under the composer while it is empty, and
    /// under the needs-the-pane bar of a chat that takes no text.
    private var leaveButton: some View {
        Button(action: leave) {
            Text(verbatim: leaveTitle)
                .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.bordered)
        .accessibilityIdentifier("done-for-now")
    }

    /// The bar's title: the model's (`ChatModel.title`); until the model is made, the chat's row's; else the chat's id.
    private var title: String {
        if let model { return model.title }
        return app.items(ids: [chatId]).first.map {
            RowPresentation.make(item: $0, local: app.local, now: app.now(), timeZone: app.timeZone).title
        } ?? chatId
    }

    /// What leaving the chat is called: Done for now for a `chat:` id, and Mark read for a page's chat (§7.3).
    private var leaveTitle: String {
        chat?.isChatId == true ? RowAction.doneForNow.accessibilityName : RowAction.read.accessibilityName
    }

    /// Whether Undo under `entry`, a message of John's, undoes its hold. The message must be in its hold, and the strip must
    /// offer Undo for a write to this chat whose hold ends when the message's does. `InboxApp.undo()` undoes John's newest
    /// write, so only then does it undo this message (§6.6).
    private func undoable(_ entry: ChatEntry) -> Bool {
        guard case .message(let message, _) = entry, message.from == .john, let delivery = message.delivery,
              delivery.state == .inHold, let due = delivery.dueAt, let strip = app.flow?.strip, strip.undoable
        else { return false }
        return strip.target == chatId && strip.until == due.date
    }

    // MARK: The chat's life

    /// Opens the chat. It takes the stored snapshot, else the copy hera gives (`InboxApp.whole`), as for a chat hera has just
    /// opened for an item, whose snapshot the store then keeps. It loads the chat's model, scrolls to where reading resumes,
    /// and notes that John opened the chat and has seen its messages. A screen that closed meanwhile opens nothing, so that
    /// no model is kept for a screen that has gone.
    ///
    /// The model takes the chat as found. Of a Positron chat, whose copy from hera holds its text, the screen keeps the
    /// withheld form, which pins the same questions: the text stays with the model, which drops it when the app leaves the
    /// front, as `InboxApp` does every model's (C1.6, §13.13).
    private func open() async {
        let found: Item?
        if let stored = app.items(ids: [chatId]).first {
            found = stored
        } else {
            found = await app.whole(chatId)
        }
        guard let found, !Task.isCancelled, let model = app.chatModel(for: found) else { return }
        chat = found.positron ? found.withheldForm() : found
        self.model = model
        app.markOpened(chatId)
        await model.load()
        guard !Task.isCancelled else { return }
        openings += 1
        try? model.markSeen()
    }

    /// Scrolls to where reading resumes (§7.2, UX-9): the first agent message John has not seen, at the top, else the end.
    private func scrollToReading(_ proxy: ScrollViewProxy) {
        if let first = model?.firstUnreadID {
            proxy.scrollTo(first, anchor: .top)
        } else {
            proxy.scrollTo(Self.end, anchor: .bottom)
        }
    }

    /// The app left the front: a Positron chat's text goes from its model, the pinned Positron questions' from memory, and a
    /// reply sheet on a Positron question closes (C1.6, §13.13). Back in front, the model loads again, and the questions are
    /// fetched again (`WholeLoad`).
    private func phaseChanged(_ phase: ScenePhase) {
        switch phase {
        case .background:
            inFront = false
            model?.forgetPositronText()
            copies.leftFront()
            if replying?.item.positron == true { replying = nil }
        case .active:
            guard !inFront else { return }
            inFront = true
            if let model { Task { await model.load() } }
        default:
            break
        }
    }

    /// What the loading of the pinned Positron questions follows: their ids and stored `rev`s, the app in front, and hera
    /// heard.
    private struct WholeLoad: Equatable {
        let ids: [String]
        let revs: [Int]
        let inFront: Bool
        let live: Bool

        init(_ items: [Item], inFront: Bool, live: Bool) {
            ids = items.map(\.id)
            revs = items.map(\.rev)
            self.inFront = inFront
            self.live = live
        }
    }

    /// Loads whole each pinned Positron question whose text the screen lacks, through `InboxApp.whole`, while the app is in
    /// front, since only that copy can be answered (C1.6). Then it lets go of the copies of the questions no longer pinned.
    private func loadWhole(_ items: [Item]) async {
        guard inFront else { return }
        for item in items where copies.needsWhole(item.id, stored: item) {
            let copy = await app.whole(item.id)
            guard !Task.isCancelled, inFront else { return }
            copies.took(copy, for: item.id, live: isLive)
        }
        copies.keep(only: items.map(\.id))
    }

    private var isLive: Bool {
        if case .live = app.connection { true } else { false }
    }

    // MARK: What John does

    /// Sends the message the confirmation asks about again, confirmed (`ChatModel.confirmPrompt()`). The model keeps what it
    /// asked about until then, whichever the dialog does first, close or call this.
    private func confirm() {
        guard let model else { return }
        Task { await model.confirmPrompt() }
    }

    private var confirming: Binding<Bool> {
        Binding(get: { asked != nil }, set: { if !$0 { asked = nil } })
    }

    private func undo() {
        Task { await app.undo() }
    }

    /// Done for now on a `chat:` id, Mark read on a page's chat (`ChatModel.leave()`), held as every write is; then on.
    private func leave() {
        if let model { Task { await model.leave() } }
        goOn()
    }

    /// Not a question on the chat (§6.10), then on.
    private func notAQuestion() {
        if let item = app.items(ids: [chatId]).first ?? chat { write(.noise, on: item) }
        goOn()
    }

    /// What a pinned question's bar does.
    private func pinnedActions(_ item: Item) -> AnswerBarActions {
        AnswerBarActions(
            answer: { option in answer(item, key: option.key, condition: nil) },
            reply: { replying = PinnedReply(item: item) },
            more: { write(.more, on: item) },
            pane: openPane,
            notAQuestion: { write(.noise, on: item) },
            next: { goOn() },
            showNewVersion: { copies.takeNewVersion(item) })
    }

    /// What Pane does on the chat's bars, the needs-the-pane bar and the pinned questions': nothing until the pane's screen
    /// comes with the pane's view (Task 36), so that they show Pane disabled, as the item screen's bar does meanwhile.
    private var openPane: (@MainActor () -> Void)? {
        nil
    }

    /// Answers a pinned question with `key`, and `condition` for a steward's, through the flow (path `screen`), with a light
    /// haptic (§6.5); the strip says what became of it.
    private func answer(_ item: Item, key: String, condition: String?) {
        guard let flow = app.flow else { return }
        answers += 1
        Task { _ = await flow.answer(item, key: key, condition: condition, path: .screen) }
    }

    private func write(_ op: WriteOp, on item: Item) {
        guard let flow = app.flow else { return }
        Task { _ = await flow.write(op, item: item) }
    }

    /// Goes on from the chat (§5.7). Opened over another screen, as the item screen Chat was tapped on, it goes back to that
    /// screen. Opened from the stream, it goes to the item screen of the first item a pass would come to, the chat passed
    /// over (`ItemPager`), or back to the stream when none is left. A screen John has already left does nothing.
    private func goOn() {
        guard path.last == .chat(chatId) else { return }
        guard path.count == 1 else {
            path.removeLast()
            return
        }
        var pager = ItemPager(first: chatId)
        pager.skip()
        let walk = pager.walk(
            order: app.stream.orderedIDs, items: (try? app.store.unreadItems()) ?? [], sending: app.flow?.sending ?? [],
            queued: app.flow?.queued ?? [], unreachable: app.counts?.unreachable ?? [:])
        path = pager.next(in: walk).map { [.item($0)] } ?? []
    }

    // MARK: Values

    /// The open questions pinned above the composer (§7.1, §7.8): `ChatModel.pinnedItems` among the unread stream's items, as
    /// the store holds them. The stream's order is read with them, so that each update of the stream, which follows every
    /// change to those items, draws them again.
    private var pinnedItems: [Item] {
        guard let chat else { return [] }
        _ = app.stream.orderedIDs
        return ChatModel.pinnedItems(for: chat, in: (try? app.store.unreadItems()) ?? [])
    }

    /// A pinned question's bar: the item screen's, without the Chat that would open this same chat, and stacked from AX3 up
    /// without the Context button the item screen keeps there, since the chat shows no context.
    private static func pinned(_ bar: AnswerBar) -> AnswerBar {
        guard case .options(let buttons, let all, let reply, _, let more, let style, let armed) = bar else { return bar }
        return .options(
            buttons: buttons, moreSheet: all, reply: reply, chat: nil, more: more,
            style: style == .fullWidth ? .stacked : style, armed: armed)
    }

    /// The dialog's question for the confirmation hera asked for (C3.4, C11.1).
    private static func question(_ prompt: ChatPrompt) -> String {
        switch prompt {
        case .command: Lines.sendAsCommand
        case .control(_, let effect): Lines.confirmControl(effect)
        }
    }
}

/// The pinned steward question the reply sheet is open on.
private struct PinnedReply: Identifiable {
    let item: Item
    var id: String { item.id }
}
