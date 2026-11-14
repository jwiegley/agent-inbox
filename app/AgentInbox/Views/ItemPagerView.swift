import AgentInboxCore
import SwiftUI
import UIKit

/// The item screen and the pass through the stream (§5.7, §6.1, §6.5 to §6.10, mockup B).
///
/// The pager draws what two values of Core decide. `ItemPager` holds the pass and the item shown: the stream's true order
/// (`StreamModel.orderedIDs`, the held arrivals among them) without the items whose write is on its way or queued, the next
/// item by `Advance.next`, the one drawn ahead of time, the one before, the moves the stream calls for and the line the pass
/// ends on. `ItemCopies` holds the whole copies of the item shown and the next one, and the version of each item the screen
/// has shown (§6.8, CC-12).
///
/// An answer moves to the item drawn ahead at once, with `Theme.advance` and a push from the trailing edge, or a cross-fade
/// under Reduce Motion, while the answer goes through the flow (path `screen`) with a light haptic (§6.5). ∨, or a swipe
/// along the pinned panel toward the leading edge, skips the item for the rest of the pass and moves on the same way; ∧, or
/// the swipe the other way, shows the item before it, taking no pass (§6.10). When no item is left the pager shows the line
/// the pass ends on, with Review, which goes back to the stream (`Advance.endLine`); an item that comes back or arrives then
/// is shown (§4.7, §5.7). The pass is the pager's own: it begins when John opens an item and ends when he goes back to the
/// list.
///
/// The navigation bar carries the item's place, `3 of 44` (`Advance.position`, of the gateway's `counts.unread`), the Pane
/// button, which opens the pane of the session that asks the item shown, as the needs-the-pane bar's Pane does (§6.9), ∧, ∨
/// and ⋯: Mark read, which the pass notes (`Pass.noteMarkedRead`), Not a question, Copy id, Chat with the session, for an
/// item other than a chat that a session asks (§7.8, C3.4), and a steward question's Drop once John has confirmed
/// `Confirm: drop {q-id}.`. The strip sits at the top (`StripView`); its Undo goes back to the item once the stream has it
/// again (§6.6).
///
/// A notice is drawn by `NoticeView` (§8.3), whose Next marks it read and goes on, and every other item by `ItemScreenView`.
/// The header line of either, for an item that a session or a steward asks, opens that session's detail, or that steward's
/// (§10.7; `FleetOpening`), over the pager, on the iPhone's stack and in the iPad's detail column alike.
///
/// Each item it draws is loaded whole through `InboxApp.whole`, again after its `rev` changes, since only that fetch brings
/// the context and a Positron item's text, and the copies stay in memory only. When the app leaves the front they go, with
/// every Positron text the pager holds, and they load again when it comes back (C1.6, §13.13). The time log closes each item
/// with what John did (§6.12): an answer or a Mark read once the flow has given its outcome, its clock stopped at the tap. A
/// screen opened over the pager, the pane or a chat, keeps the item shown open, its clock stopped until its screen shows
/// again; going back to the list closes it as `left`. Views call `Lines` members and compose no text (C11.0).
///
/// On the iPad the pager is the detail column's screen beside the stream (§11): it tells the window each item it shows, whose
/// row the list then selects, so that an answer moves the list's selection to the next item with the screen.
struct ItemPagerView: View {
    let app: InboxApp
    /// The item the pager opened on, which a link to it shows again (C7.1).
    let first: String
    @Binding var path: [Destination]
    /// Told each item the pager shows, as it comes, `nil` once the pass has ended: on the iPad, the list selects its row.
    let showing: @MainActor (_ id: String?) -> Void

    /// Who holds the keys in the window (`SplitColumns.keys`; §11).
    @Environment(\.columnKeys) private var keys
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var typeSize

    /// The pass and the item shown (§5.7).
    @State private var pager: ItemPager
    /// The whole copies and the versions shown (§6.8, C1.6).
    @State private var copies = ItemCopies()
    @State private var width: CGFloat = 0
    @State private var replying: ReplyRequest?
    @State private var dropping: Item?
    /// A line shown for 2 s in the panel: hera's refusal of a chat, or the offline line.
    @State private var notice = TransientLine()
    /// Counts the answers given here, each a light haptic (§6.5).
    @State private var answers = 0
    /// Whether the app is in front, as the scene last said.
    @State private var inFront = true
    /// The answer a key has armed on the item shown, a risky or protected one, which Return confirms (§6.7).
    @State private var armed: ArmedAnswer?
    /// The pages Space and ⇧Space have turned on each item of the pass, by its id. Each screen takes its own item's alone,
    /// drawn ahead or shown, so that the item the pass comes to opens at its top (§6.2), whatever was paged before it (review
    /// 1 of Task 39).
    @State private var pageTurns: [String: PageTurn] = [:]
    /// The pager's commands, which its keys and the menu bar read as they act (§11).
    @State private var commands = ScreenCommands()
    /// The item kept open under a screen opened over the pager, which is closed as left if the pager goes without showing
    /// again (`KeptOpen`).
    @State private var kept = KeptOpenItem()

    init(
        app: InboxApp, first: String, path: Binding<[Destination]>, showing: @escaping @MainActor (String?) -> Void = { _ in }
    ) {
        self.app = app
        self.first = first
        _path = path
        self.showing = showing
        _pager = State(initialValue: ItemPager(first: first))
    }

    var body: some View {
        let walk = walk()
        let slots = pager.slots(in: walk)
        let shown = pager.current.flatMap { shownItem($0, in: walk) }
        let due = pager.due(in: walk)
        let load = LoadKey(
            ids: slots, revs: slots.map { stored($0, in: walk)?.rev }, inFront: mayLoad,
            live: isLive, purges: app.positronPurges)
        let screen = shownScreen(of: shown)
        let armedKey = armedKey(on: screen)
        return chrome(stage(slots, in: walk, line: notice.text, armedKey: armedKey), shown: shown, in: walk)
            .sensoryFeedback(.impact(weight: .light), trigger: answers)
            .task(id: load) { await self.load(slots) }
            .onChange(of: shown, initial: true) { _, item in
                if let item { copies.show(item) }
            }
            .onChange(of: pager.current, initial: true) { _, current in
                armed = nil
                showing(current)
            }
            .takesKeys(
                in: KeyContext(listFocused: false, itemFocused: true, textFieldActive: false, armed: armedKey != nil),
                front: holdsKeys, active: holdsKeys,
                screen: KeyResponder(commands) { keyCommand($0, on: screen, armedKey: armedKey, in: walk) })
            // A shake of the window while the pager is in front is its Undo, which goes back to the item (§6.6, F1).
            .background(ShakeTaker(active: path.last == .item(first)) { app.undoCommand(then: returnAfterUndo) })
            .onChange(of: due, initial: true) { _, move in take(move) }
            .onChange(of: pager.waiting) { takeWaiting() }
            .onChange(of: scenePhase, initial: true) { _, phase in phaseChanged(phase) }
            .forgetsPositronText(app, forgetPositronText)
            // A Mac's window back from the background while another app is in front shows its text again.
            .onChange(of: app.showsPositronText(at: scenePhase)) { _, shows in
                if shows { inFront = true }
            }
            .onChange(of: app.routeRequests) { followLink() }
            .onAppear {
                kept.state.pagerAppeared()
                kept.close = { [app] id in try? app.timing.closed(id, outcome: .left, key: nil, path: nil) }
            }
            .onDisappear(perform: disappeared)
    }

    /// The screens drawn, or the line the pass ends on, under the strip. `line` is the line shown for 2 s, and `armedKey` the
    /// answer a key has armed, which go in the panel of the screen John sees.
    private func stage(_ slots: [String], in walk: ItemPager.Walk, line: String?, armedKey: String?) -> some View {
        ZStack {
            ForEach(slots, id: \.self) { id in
                page(id, in: walk, line: line, armedKey: armedKey)
            }
            if pager.hasEnded(in: walk) {
                EndOfPass(
                    line: pager.endLine(
                        in: walk, stored: { app.items(ids: [$0]).first }, lastHeard: app.lastHeard, timeZone: app.timeZone),
                    reviewable: !walk.order.isEmpty, review: review)
                    .transition(.opacity)
            }
        }
        .onGeometryChange(for: CGFloat.self) { geometry in
            geometry.size.width
        } action: { width in
            self.width = width
        }
        .safeAreaBar(edge: .top) {
            StripView(app: app, undone: returnAfterUndo)
                .padding(.horizontal)
        }
    }

    /// Review, under the line a pass ends on: back to the stream, where what is left waits (§5.7). The pager is the first
    /// screen of `path`, over the phone's stream and the iPad's detail column alike, which it leaves empty beside the stream.
    private func review() {
        path.removeAll()
    }

    /// The navigation bar, the Reply's sheet and Drop's confirmation around `content`.
    private func chrome(_ content: some View, shown: Item?, in walk: ItemPager.Walk) -> some View {
        content
            // `Positron item` for a Positron item even with its text, since iPadOS hands the title to the system (F3).
            .navigationTitle(Text(verbatim: shown.map(RowPresentation.navigationTitle(of:)) ?? ""))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { toolbar(shown, in: walk) }
            .sheet(item: $replying) { request in
                replySheet(request)
            }
            .confirmationDialog(
                Text(verbatim: dropping.map { Lines.confirmDrop(qId: Self.qId(of: $0)) } ?? ""),
                isPresented: dropConfirming, titleVisibility: .visible, presenting: dropping
            ) { item in
                Button(role: .destructive) {
                    drop(item)
                } label: {
                    Text(verbatim: Lines.dropQuestion)
                }
                Button(role: .cancel) {
                    dropping = nil
                } label: {
                    Text(verbatim: Lines.cancel)
                }
            }
    }

    private var dropConfirming: Binding<Bool> {
        Binding(get: { dropping != nil }, set: { if !$0 { dropping = nil } })
    }

    // MARK: The stream the pass walks (§5.7)

    /// The stream as the pass walks it now: the stream's true order without what the flow is sending or holds queued, the
    /// items of the stream's rows (`StreamModel.rows`), never read from the store at each drawing (ruling on Task 33's walk,
    /// Task 35b), and the gateway's count of items on each unreachable host.
    private func walk() -> ItemPager.Walk {
        app.walk(of: pager)
    }

    /// The store's snapshot of `id`, from the walk when the item is in the stream.
    private func stored(_ id: String, in walk: ItemPager.Walk) -> Item? {
        walk.items[id] ?? app.items(ids: [id]).first
    }

    /// The item `id` as the pager shows it (`ItemCopies.shown`).
    private func shownItem(_ id: String, in walk: ItemPager.Walk) -> Item? {
        copies.shown(id, stored: stored(id, in: walk))
    }

    // MARK: What it draws

    /// The screen of `id`: John's when it is the item shown, which takes the answer armed; otherwise the next one, drawn ahead
    /// of time past the trailing edge, or under John's at Reduce Motion, hidden and out of reach of taps and of VoiceOver,
    /// from where it comes in. Either takes the pages the keys turned on `id` alone, the same as it comes in.
    private func page(_ id: String, in walk: ItemPager.Walk, line: String?, armedKey: String?) -> some View {
        let isCurrent = id == pager.current
        return ZStack {
            if let item = shownItem(id, in: walk) {
                let version = isCurrent ? copies.version(of: id) : nil, panelLine = isCurrent ? line : nil
                let turn = pageTurns[id] ?? PageTurn()
                // A notice has its own layout (§8.3): its text scrolls with the header, and only Next and Chat are pinned.
                // Either screen's header line opens the detail of the session that asks its item (§10.7): the screen drawn
                // ahead has it too, out of reach of taps, so that its text lies as it will when it comes in.
                if item.kind == .notice {
                    NoticeView(
                        app: app, item: item, version: version, active: isCurrent, notice: panelLine, actions: actions(for: item),
                        swiped: swiped, pageTurn: turn, openSession: openSession(of: item))
                } else {
                    ItemScreenView(
                        app: app, item: item, version: version, active: isCurrent, notice: panelLine, actions: actions(for: item),
                        swiped: swiped, armedKey: isCurrent ? armedKey : nil, pageTurn: turn,
                        openSession: openSession(of: item))
                }
            }
        }
        .ahead(!isCurrent)
        .offset(x: isCurrent || reduceMotion ? 0 : width)
        .zIndex(isCurrent ? 1 : 0)
        .transition(reduceMotion ? .opacity : .push(from: pager.forward ? .trailing : .leading))
    }

    @ToolbarContentBuilder
    private func toolbar(_ item: Item?, in walk: ItemPager.Walk) -> some ToolbarContent {
        ToolbarItem(placement: .principal) {
            if let current = pager.current, let total = app.counts?.unread,
               let position = Advance.position(of: current, order: walk.order, total: total) {
                Text(verbatim: position)
                    .font(.headline.monospacedDigit())
            }
        }
        ToolbarItemGroup(placement: .topBarTrailing) {
            Button {
                openPane(of: item)?()
            } label: {
                Text(verbatim: Lines.pane)
            }
            .disabled(openPane(of: item) == nil)
            .accessibilityIdentifier("pane-button")
            Button(action: previous) {
                Label { Text(verbatim: Lines.previousItem) } icon: { Image(systemName: "chevron.up") }
            }
            .disabled(pager.previous(in: walk) == nil)
            .accessibilityIdentifier("prev-button")
            Button(action: skip) {
                Label { Text(verbatim: Lines.nextItem) } icon: { Image(systemName: "chevron.down") }
            }
            .disabled(pager.current == nil)
            .accessibilityIdentifier("next-button")
            Menu {
                menu(item)
            } label: {
                Label { Text(verbatim: Lines.more) } icon: { Image(systemName: "ellipsis") }
            }
            .disabled(item == nil)
            .accessibilityIdentifier("item-menu")
        }
    }

    /// The ⋯ menu (§6.9): what the row's menu offers of the same, on the item shown, and a steward question's Drop.
    @ViewBuilder
    private func menu(_ item: Item?) -> some View {
        if let item {
            if !item.isChatId {
                Button {
                    markRead(item, noise: false)
                } label: {
                    Text(verbatim: RowAction.read.accessibilityName)
                }
                .disabled(item.stream == nil)
            }
            if item.kind != .notice {
                Button {
                    markRead(item, noise: true)
                } label: {
                    Text(verbatim: RowAction.notAQuestion.accessibilityName)
                }
                .disabled(item.stream == nil)
            }
            Button {
                UIPasteboard.general.string = item.id
            } label: {
                Text(verbatim: RowAction.copyId.accessibilityName)
            }
            if item.kind != .chat, let session = item.asker.sessionId {
                Button {
                    chatWithSession(session, positron: item.positron)
                } label: {
                    Text(verbatim: Lines.chatWithSession)
                }
            }
            if item.source == .steward, let escape = item.escapes.drop {
                Button(role: .destructive) {
                    dropping = item
                } label: {
                    Text(verbatim: Lines.dropQuestion)
                }
                .disabled(!escape.enabled || item.stream == nil)
            }
        }
    }

    /// What the screen of `item` does. Its bar's Pane opens the pane of the session that asks it, and stays disabled for an
    /// item no session asks.
    private func actions(for item: Item) -> AnswerBarActions {
        AnswerBarActions(
            answer: { option in answer(option.key, condition: nil, on: item) },
            reply: { reply(on: item) },
            chat: { openChat(from: item) },
            more: { write(.more, on: item) },
            pane: openPane(of: item),
            notAQuestion: { markRead(item, noise: true) },
            next: { goOn(from: item) },
            noticeNext: { markRead(item, noise: false) },
            showNewVersion: { copies.takeNewVersion(item) })
    }

    // MARK: What John does

    /// Answers `item` with `key`, and `condition` for a steward's, through the flow, by `path`, the panel's `screen` or the
    /// keys' `keyboard`, and moves on at once: the item leaves the pass as the flow marks it sending, and comes back into the
    /// stream only if hera refuses it (§4.7, §6.5). The time log closes it once the flow has answered: `answered`, or `left`
    /// when the flow refused it.
    private func answer(_ key: String, condition: String?, on item: Item, path: AnswerPath = .screen) {
        guard let flow = app.flow else { return }
        answers += 1
        let shown = item.id == pager.current
        if shown { setAside(item.id) }
        Task {
            let result = await flow.answer(item, key: key, condition: condition, path: path)
            pager.settled(item.id)
            guard shown else { return }
            try? app.timing.closed(item.id, outcome: .answered, key: key, path: path, after: result)
        }
    }

    /// Marks `item` read, or as noise for Not a question (§6.10), through the flow, and moves on. A question marked read is
    /// noted in the pass, whose line counts the askers that still wait (§4.7, §5.7); a notice's Next does this too (§8.3). The
    /// time log closes it as `read` once the flow has taken the write, or as `left` when the flow refused it.
    private func markRead(_ item: Item, noise: Bool) {
        guard let flow = app.flow else { return }
        if !noise { pager.noteMarkedRead(item.id) }
        let shown = item.id == pager.current
        if shown { setAside(item.id) }
        Task {
            let result = await flow.write(noise ? .noise : .read, item: item)
            pager.settled(item.id)
            guard shown else { return }
            try? app.timing.closed(item.id, outcome: .read, key: nil, path: nil, after: result)
        }
    }

    /// The item shown leaves the screen with a write John made on it: its clock stops, and it stays out of the pass until the
    /// flow has made the write, while the pager moves on.
    private func setAside(_ id: String) {
        try? app.timing.leftScreen(id)
        pager.leave(id)
        go(to: pager.next(in: walk()), forward: true)
    }

    /// A write that leaves the item where it is: a steward question's More, or its Drop.
    private func write(_ op: WriteOp, on item: Item) {
        guard let flow = app.flow else { return }
        Task { _ = await flow.write(op, item: item) }
    }

    private func drop(_ item: Item) {
        dropping = nil
        write(.drop, on: item)
    }

    /// ∨, or a swipe along the panel toward the leading edge: the item stays unread, skipped for the rest of the pass (§5.7).
    private func skip() {
        guard let current = pager.current else { return }
        close(current, .skipped)
        pager.skip()
        go(to: pager.next(in: walk()), forward: true)
    }

    /// ∧, or a swipe along the panel toward the trailing edge: the item before this one, which takes no pass; after the pass
    /// has ended, its last item.
    private func previous() {
        guard let target = pager.previous(in: walk()) else { return }
        close(pager.current, .left)
        go(to: target, forward: false)
    }

    private func swiped(_ swipe: PanelSwipe) {
        switch swipe {
        case .next: skip()
        case .previous: previous()
        }
    }

    /// Next on a bar whose answers have settled, which skips the item, or whose item has left the stream (§6.8).
    private func goOn(from item: Item) {
        guard item.stream == nil else { return skip() }
        close(item.id, .left)
        go(to: pager.next(in: walk()), forward: true)
    }

    /// Reply on `item`, as `EscapeAction.reply(for:)` decides it (§6.4, §6.9): a steward's letter sheet, the text sheet, or
    /// nothing.
    private func reply(on item: Item) {
        let action = EscapeAction.reply(for: item)
        guard action != .none else { return }
        replying = ReplyRequest(item: item, action: action)
    }

    /// The sheet `request` opens: the steward's letters and condition, answered as an option is; the text sheet, sent as a
    /// held Reply; or No, then chat's text sheet, sent as a held Chat.
    @ViewBuilder
    private func replySheet(_ request: ReplyRequest) -> some View {
        switch request.action {
        case .letterSheet:
            StewardReplySheet(item: request.item) { key, condition in
                answer(key, condition: condition, on: request.item)
            }
        case .textSheet, .noThenChatSheet:
            if let flow = app.flow {
                let form: SheetDraft.Form = request.action == .textSheet ? .reply : .noThenChat
                ReplySheet(item: request.item, form: form, flow: flow) { chatId in
                    sent(chatId, from: request.item)
                }
            }
        default:
            EmptyView()
        }
    }

    /// A text sheet's write on `item` is held (C3.3), and the time log closes the item shown as answered (M11). A Reply's,
    /// with no chat to open, goes on from the item, as after an answer; a No, then chat's opens the session's chat hera names,
    /// `chatId`, over the pager while the pager is the screen shown, whose Undo comes back to the item while the pager still
    /// shows it (`ChatView`, `ChatOpening.push`).
    private func sent(_ chatId: String?, from item: Item) {
        let shown = item.id == pager.current
        if shown { close(item.id, .answered) }
        if let chatId {
            guard path.last == .item(first) else { return }
            ChatOpening.push(
                .chat(chatId), heldOn: shown ? item.id : nil, positron: item.positron, app: app, path: $path)
            return
        }
        guard shown else { return }
        go(to: pager.next(in: walk()), forward: true)
    }

    /// Chat on `item` (§6.9, C3.3, C3.4), as `EscapeAction.chat(for:)` decides it: No, then chat's text sheet; else its chat's
    /// screen, a held Chat about this's among them, or the refusal for 2 s (`ChatOpening`). A Chat about this hera holds
    /// closes the item shown as answered in the time log, as a Reply's does (M11).
    private func openChat(from item: Item) {
        switch EscapeAction.chat(for: item) {
        case .noThenChatSheet:
            replying = ReplyRequest(item: item, action: .noThenChatSheet)
        case .none:
            return
        default:
            Task {
                let placed = await ChatOpening.chat(from: item, app: app, path: $path, line: notice)
                if placed, item.id == pager.current { close(item.id, .answered) }
            }
        }
    }

    /// The ⋯ menu's Chat with the session (§7.8, C3.4): the chat hera opens for `session` (`SessionChat`), over the pager while
    /// the pager is the screen shown, or hera's refusal, or the offline line, on the panel's line for 2 s, as Chat shows one.
    /// Nothing is held: the chat is out of the stream until John sends or the agent writes. It is titled `Positron item`
    /// until it loads when `positron`, the item's, says so (M23).
    private func chatWithSession(_ session: String, positron: Bool) {
        guard let client = app.client else { return }
        Task {
            let opened = await SessionChat.open(session: session, client: client, offlineLine: { app.offlineLine })
            if let chatId = opened.chatId {
                guard path.last == .item(first) else { return }
                ChatOpening.push(.chat(chatId), heldOn: nil, positron: positron, app: app, path: $path)
            } else if let line = opened.line {
                notice.show(line, sleep: app.sleep)
            }
        }
    }

    /// Pane on `item` (§6.9): the pane of the session that asks it, over the pager, while the pager is the screen shown; `nil`,
    /// which leaves Pane disabled, for an item no session asks.
    private func openPane(of item: Item?) -> (@MainActor () -> Void)? {
        guard let session = item.flatMap(PaneSession.init(of:)) else { return nil }
        return {
            guard path.last == .item(first) else { return }
            path.append(.pane(session))
        }
    }

    /// What the header line of `item`'s screen opens (§10.7): the detail of the session, or the steward, that asks it, over
    /// the pager, while the pager is the screen shown (`FleetOpening`); a read that failed shows its line in the panel for
    /// 2 s, as a chat's refusal does. `nil`, which leaves the header a text, for an item neither asks, as the gateway's own
    /// notices.
    private func openSession(of item: Item) -> (@MainActor () -> Void)? {
        guard item.asker.sessionId != nil || item.asker.steward != nil else { return nil }
        return {
            guard path.last == .item(first) else { return }
            Task {
                await FleetOpening.detail(of: item, app: app, path: $path, line: notice)
            }
        }
    }

    // MARK: Moving

    /// Shows `id`, `nil` for the end of the pass, sliding it in from the trailing edge when the pass goes on and from the
    /// leading edge when it goes back: at once, or, for a move that turns the direction, one update on, once the screens are
    /// drawn with it (`ItemPager.go(to:forward:byJohn:)`). John's moves are `byJohn`; the stream's never replace his.
    @discardableResult
    private func go(to id: String?, forward: Bool, byJohn: Bool = true) -> ItemPager.Step {
        let step = pager.go(to: id, forward: forward, byJohn: byJohn)
        if case .now(let id) = step { withAnimation(Theme.advance) { pager.show(id) } }
        return step
    }

    /// The move that waited for its direction, once the screens are drawn with it.
    private func takeWaiting() {
        guard let move = pager.takeWaiting() else { return }
        withAnimation(Theme.advance) { pager.show(move.to) }
    }

    /// A move the stream called for (`ItemPager.due(in:)`), while it is still due as the pager now stands, since a move John
    /// made since may have taken its place: back to the item whose write John undid, closing the timing of the item shown,
    /// or on to the item a pass that had ended comes to.
    private func take(_ move: ItemPager.Move?) {
        guard let move, move == pager.due(in: walk()) else { return }
        switch move {
        case .back(let id):
            // The item shown closes only once the move is taken, not when John's move passes it over (ruling on Task 35b's
            // take).
            let shown = pager.current
            if go(to: id, forward: false, byJohn: false) != .passedOver { close(shown, .left) }
        case .on(let id):
            go(to: id, forward: true, byJohn: false)
        }
    }

    /// The pager is no longer shown (§6.12). Under a screen opened from it, which lies over it on `path`, the pane or a chat,
    /// the item shown stays open with its clock stopped (`TimingLog.leftScreen`), and the clock runs on from where it stopped
    /// when the item's screen shows again, so that a look at the pane before an answer leaves one record, the answer's
    /// (review 1 of Task 36). Otherwise the pager has gone, back to the list, elsewhere by a link, or with the whole stack for
    /// pairing, which leaves `path` ending on the pager, and the item is closed as `left`. An item kept open whose pager then
    /// goes from the path without showing again, which tells the pager nothing more, is closed as `left` as the pager's state
    /// goes (`KeptOpen`, `KeptOpenItem`).
    private func disappeared() {
        let covered = path.contains(.item(first)) && path.last != .item(first)
        close(kept.state.pagerDisappeared(shown: pager.current, covered: covered), .left)
        guard covered, let current = pager.current else { return }
        try? app.timing.leftScreen(current)
    }

    /// Ends the timing of `id` with what John did (§6.12): `skipped`, or `left` for an item he moved away from otherwise.
    private func close(_ id: String?, _ outcome: TimingOutcome) {
        guard let id else { return }
        try? app.timing.closed(id, outcome: outcome, key: nil, path: nil)
    }

    /// Undo on the strip, Z or ⌘Z, or a shake of the window, asked to undo the write to `target`, an item that opens on the
    /// item screen rather than a chat's: the pager goes back to it once the stream has it again, unless John moves first
    /// (`ItemPager.returnTo`), which waits for the item whatever became of the Undo.
    private func returnAfterUndo(_ target: String, _: UndoOutcome) {
        guard let item = app.items(ids: [target]).first, Destination.of(item) == .item(target) else { return }
        pager.returnTo(target)
    }

    /// A link to the item the pager opened on, which the window leaves to it while it is shown, shows that item (C7.1).
    private func followLink() {
        guard case .item(let id) = app.route, id == first, id != pager.current else { return }
        close(pager.current, .left)
        go(to: id, forward: true)
    }

    // MARK: The keys (§11)

    /// Whether the keys act on the pager: while it is the screen on top, where the columns' one decision leaves them
    /// to it (`SplitColumns.keys`), as it does whenever an item is on top.
    private var holdsKeys: Bool {
        path.last == .item(first) && !keys.listHolds
    }

    /// The screen of the item shown, `item`, as its view lays it out (`ShownScreen`), which the keys answer from.
    private func shownScreen(of item: Item?) -> ShownScreen? {
        item.map {
            ShownScreen.make(
                item: $0, version: copies.version(of: $0.id), now: app.now(), timeZone: app.timeZone, size: TypeSize(typeSize),
                local: app.local)
        }
    }

    /// The key of the answer armed on `screen`, while its bar still offers that option to be armed (§6.7), as Core decides
    /// it (`KeyMap.armedKey(_:on:)`; M51).
    private func armedKey(on screen: ShownScreen?) -> String? {
        KeyMap.armedKey(armed.map { ($0.itemId, $0.key) }, on: screen)
    }

    /// What the keys do on the item shown, `screen`, whose armed answer is `armedKey`, in `walk` (§6.7, §6.10, §11), as the
    /// pager was last drawn. J or ↓ skips it for the rest of the pass and K or ↑ shows the one before, as ∨ and ∧ do. A
    /// digit, Y or N picks an option of its bar (`KeyMap.option(for:on:)`), and only of its bar, so that nothing answers an
    /// item the device cannot act on or a Positron item's withheld form: a routine item is answered at once, by path
    /// `keyboard`; a risky or protected one has the option armed, which the panel marks, and Return answers it by path
    /// `keyboard`. An option or Confirm chosen by a pointer in the menu bar, or by a tap in the palette, answers by path
    /// `screen` (`ScreenCommands.chosenBy`). R, C and P are the bar's Reply and Chat where it enables them, and Pane; E marks
    /// a notice or a question read, as the ⋯ menu's Mark read does; Space and ⇧Space page its context; Z undoes John's latest
    /// write, the pager then going back to the item; and Escape lets an armed answer go, or goes back, as Back does.
    /// Everything else is the window's.
    private func keyCommand(
        _ action: KeyAction, on screen: ShownScreen?, armedKey: String?, in walk: ItemPager.Walk
    ) -> (@MainActor () -> Void)? {
        let item = screen?.item
        switch action {
        case .next:
            guard pager.current != nil else { return nil }
            return { skip() }
        case .previous:
            guard pager.previous(in: walk) != nil else { return nil }
            return { previous() }
        case .choose, .yes, .no:
            guard let screen, let item, let option = KeyMap.option(for: action, on: screen) else { return nil }
            if case .options(_, _, _, _, _, _, true) = screen.bar {
                return { armed = ArmedAnswer(itemId: item.id, key: option.key) }
            }
            return { answer(option.key, condition: nil, on: item, path: commands.chosenBy) }
        case .confirm:
            guard let item, let armedKey else { return nil }
            return {
                armed = nil
                answer(armedKey, condition: nil, on: item, path: commands.chosenBy)
            }
        case .reply:
            guard let item, screen?.bar.escapes.reply?.enabled == true else { return nil }
            return { reply(on: item) }
        case .chat:
            guard let item, screen?.bar.escapes.chat?.enabled == true else { return nil }
            return { openChat(from: item) }
        case .pane:
            return openPane(of: item)
        case .markReadOrDone:
            guard let item, !item.isChatId, item.stream != nil else { return nil }
            return { markRead(item, noise: false) }
        case .pageDown, .pageUp:
            guard item != nil, let current = pager.current else { return nil }
            return { pageTurns[current, default: PageTurn()].turn(up: action == .pageUp) }
        case .undo:
            return app.undoCommand(then: returnAfterUndo)
        case .escape:
            if armedKey != nil { return { armed = nil } }
            guard path.last == .item(first) else { return nil }
            return { path.removeLast() }
        default:
            return nil
        }
    }

    // MARK: The copies, in memory only (C1.6, §13.13)

    /// What the loading of the whole copies follows: the items drawn, their stored `rev`s, the app in front with the window
    /// showing Positron text, hera heard, and the purges, after each of which the copies load again.
    private struct LoadKey: Equatable {
        let ids: [String]
        let revs: [Int?]
        let inFront: Bool
        let live: Bool
        let purges: Int
    }

    private var isLive: Bool {
        if case .live = app.connection { true } else { false }
    }

    /// Whether the pager may load whole copies: the app in front and the window showing Positron text, so not while the
    /// Mac's screen is locked or the app has idled, which leave `inFront` as it was (`InboxApp.showsPositronText(at:)`).
    private var mayLoad: Bool {
        inFront && app.showsPositronText(at: scenePhase)
    }

    /// Loads whole each of `ids` that needs it, while the pager may (`mayLoad`), and lets go of the copies of every other
    /// item.
    private func load(_ ids: [String]) async {
        guard mayLoad else { return }
        for id in ids where copies.needsWhole(id, stored: app.items(ids: [id]).first) {
            let copy = await app.whole(id)
            guard !Task.isCancelled, mayLoad else { return }
            copies.took(copy, for: id, live: isLive)
        }
        copies.keep(only: ids)
    }

    /// The app left the front: the copies go, with every Positron text the pager holds (`forgetPositronText()`). They load
    /// again when the app is back in front.
    private func phaseChanged(_ phase: ScenePhase) {
        switch phase {
        case .background:
            inFront = false
            forgetPositronText()
        case .active:
            inFront = true
        default:
            break
        }
    }

    /// The app left the front, idled, or the Mac's screen locked: the copies go, every Positron text kept for a version with
    /// them, and a sheet on a Positron item closes, one whose item turned Positron since it opened among them
    /// (`InboxApp.sheetClosesAtPurge(on:)`) (C1.6, §13.13).
    private func forgetPositronText() {
        copies.leftFront()
        if let request = replying, app.sheetClosesAtPurge(on: request.item) { replying = nil }
        if dropping?.positron == true { dropping = nil }
    }

    /// A steward question's q-id, as its Drop names it.
    private static func qId(of item: Item) -> String {
        item.native.qId ?? Ids.shortId(item.id)
    }
}

extension InboxApp {
    /// The stream as `pager`'s pass walks it now (§5.7): the stream's true order without what the flow is sending or holds
    /// queued, the items of the stream's rows (`StreamModel.rows`), never read from the store (ruling on Task 33's walk, Task
    /// 35b), and the gateway's count of items on each unreachable host. The pager's walk and a chat's Next read it alike (M18).
    func walk(of pager: ItemPager) -> ItemPager.Walk {
        pager.walk(
            order: stream.orderedIDs, items: stream.rows, sending: flow?.sending ?? [], queued: flow?.queued ?? [],
            unreachable: counts?.unreachable ?? [:])
    }
}

extension View {
    /// Drawn ahead of time, when `ahead` is set: unseen, out of reach of taps, and out of VoiceOver's reach.
    fileprivate func ahead(_ ahead: Bool) -> some View {
        opacity(ahead ? 0 : 1)
            .allowsHitTesting(!ahead)
            .accessibilityHidden(ahead)
    }
}

/// The item a Reply's sheet, or No, then chat's, is open on, and which sheet (`EscapeAction.reply(for:)`,
/// `EscapeAction.chat(for:)`).
private struct ReplyRequest: Identifiable {
    let item: Item
    let action: EscapeAction
    var id: String { item.id }
}

/// An answer a key has armed on a risky or protected item, waiting for Return (§6.7).
private struct ArmedAnswer: Equatable {
    let itemId: String
    let key: String
}

extension AnswerBar {
    /// The bar's Reply and Chat, where it offers them: an options bar's, and a notice's Chat.
    fileprivate var escapes: (reply: EscapeButton?, chat: EscapeButton?) {
        switch self {
        case .options(_, _, let reply, let chat, _, _, _): (reply, chat)
        case .notice(let chat): (nil, chat)
        default: (nil, nil)
        }
    }
}

/// The line the pass ends on (§5.7), and Review, which goes back to the stream, while anything is left to review.
private struct EndOfPass: View {
    let line: String?
    let reviewable: Bool
    let review: @MainActor () -> Void

    var body: some View {
        VStack(spacing: 16) {
            if let line {
                Text(verbatim: line)
                    .font(.callout)
                    .foregroundStyle(Theme.secondary)
                    .multilineTextAlignment(.center)
            }
            if reviewable {
                Button(action: review) {
                    Text(verbatim: Lines.review)
                        .frame(minWidth: 88, minHeight: 44)
                }
                .buttonStyle(.borderedProminent)
            }
        }
        .padding()
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// The pager's `KeptOpen`, held by reference so that the pager's going, which tells the view nothing, closes the item it
/// kept open as `left` as its state goes (ruling on Task 36's kept-open item).
@MainActor
private final class KeptOpenItem {
    var state = KeptOpen()
    /// Closes an item as `left` in the time log.
    var close: (@MainActor (_ id: String) -> Void)?

    isolated deinit {
        if let id = state.pagerWent() { close?(id) }
    }
}
