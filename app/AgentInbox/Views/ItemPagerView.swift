import AgentInboxCore
import SwiftUI
import UIKit

/// The item screen and the pass through the stream (§5.7, §6.1, §6.5 to §6.10, mockup B).
///
/// The pager keeps the item it shows and draws the next one ahead of time, which `Advance.next` gives over the stream's true
/// order (`StreamModel.orderedIDs`, the held arrivals among them) without the items whose write is on its way or queued, on
/// a copy of the pass with the item shown skipped. An answer moves to that item at once, with `Theme.advance` and a push from
/// the trailing edge, or a cross-fade under Reduce Motion, while the answer goes through the flow (path `screen`) with a light
/// haptic (§6.5). ∨, or a swipe along the pinned panel toward the leading edge, skips the item for the rest of the pass and
/// moves on the same way; ∧, or the swipe the other way, shows the item before it, taking no pass (§6.10). When no item is
/// left the pager shows the line the pass ends on, with Review, which goes back to the stream (`Advance.endLine`). The pass
/// is the pager's own: it begins when John opens an item and ends when he goes back to the list.
///
/// The navigation bar carries the item's place, `3 of 44` (`Advance.position`, of the gateway's `counts.unread`), the Pane
/// button, ∧, ∨ and ⋯: Mark read, which the pass notes (`Pass.noteMarkedRead`), Not a question, Copy id, and a steward
/// question's Drop once John has confirmed `Confirm: drop {q-id}.`. The strip sits at the top (`StripView`); its Undo goes
/// back to the item once the stream has it again (§6.6).
///
/// Each item it shows, and the next one, is loaded whole through `InboxApp.whole`: again after its `rev` changes, since only
/// that fetch brings the context and a Positron item's text, and the copies stay in memory only. When the app leaves the
/// front they go, with every Positron text the pager holds, and they load again when it comes back (C1.6, §13.13). The screen
/// keeps the version of each item it showed (§6.8, CC-12): a later version with another display digest freezes it, the bar
/// reading `Changed · Show new version` until John takes the new one. The time log closes each item with what John did
/// (§6.12). Views call `Lines` members and compose no text (C11.0).
struct ItemPagerView: View {
    let app: InboxApp
    /// The item the pager opened on, which a link to it shows again (C7.1).
    let first: String
    @Binding var path: [Destination]

    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dismiss) private var dismiss

    /// What John has set aside since he opened the first item (§5.7).
    @State private var pass = Pass()
    /// The item shown, `nil` once the pass has ended.
    @State private var current: String?
    /// Whether the last move went on through the stream, rather than back. A screen pushes in from the edge it comes from.
    @State private var forward = true
    /// A move that waits for its direction to be drawn first, since a screen leaves the way its last drawing says.
    @State private var pendingMove: Move?
    /// The copies `InboxApp.whole` gave of the item shown and the next one, in memory only (C1.6).
    @State private var copies: [String: Item] = [:]
    /// The ids whose copy came while hera was not heard, fetched again once it is.
    @State private var stale: Set<String> = []
    /// The version of each item the screen has shown (§6.8).
    @State private var versions: [String: Item] = [:]
    /// The items John answered or marked read from here, kept out of the pass until the flow marks them sending, or until it
    /// refuses them, when they are in the stream again (§4.7).
    @State private var leaving: Set<String> = []
    /// The item whose write John undid from the strip, which the pager goes back to once the stream has it again (§6.6).
    @State private var returning: String?
    @State private var width: CGFloat = 0
    @State private var replying: ReplyRequest?
    @State private var dropping: Item?
    /// A line shown for 2 s in the panel: hera's refusal of a chat, or the offline line.
    @State private var notice: String?
    /// Counts the answers given here, each a light haptic (§6.5).
    @State private var answers = 0
    /// Whether the app is in front, as the scene last said.
    @State private var inFront = true

    init(app: InboxApp, first: String, path: Binding<[Destination]>) {
        self.app = app
        self.first = first
        _path = path
        _current = State(initialValue: first)
    }

    var body: some View {
        let walk = walk()
        let shown = current.flatMap { latest($0, in: walk) }
        let slots = slots(ahead: current.flatMap { next(in: walk, skipping: $0) })
        let load = LoadKey(ids: slots, revs: slots.map { storedRev($0, in: walk) }, inFront: inFront, live: isLive)
        return chrome(stage(slots, in: walk), shown: shown, in: walk)
            .sensoryFeedback(.impact(weight: .light), trigger: answers)
            .task(id: load) { await self.load(slots) }
            .onChange(of: shown, initial: true) { _, item in keepVersion(item) }
            .onChange(of: walk.order) { _, order in returnIfBack(order) }
            .onChange(of: forward) { takePendingMove() }
            .onChange(of: scenePhase, initial: true) { _, phase in phaseChanged(phase) }
            .onChange(of: app.routeRequests) { followLink() }
            .onDisappear { close(current, Outcome.left) }
    }

    /// The screens drawn, or the line the pass ends on, under the strip.
    private func stage(_ slots: [String], in walk: Walk) -> some View {
        ZStack {
            ForEach(slots, id: \.self) { id in
                page(id, in: walk)
            }
            if current == nil {
                EndOfPass(line: endLine(walk), reviewable: !walk.order.isEmpty, review: review)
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

    /// Review, under the line a pass ends on: back to the stream, where what is left waits (§5.7).
    private func review() {
        dismiss()
    }

    /// The navigation bar, the reply sheet and Drop's confirmation around `content`.
    private func chrome(_ content: some View, shown: Item?, in walk: Walk) -> some View {
        content
            .navigationTitle(Text(verbatim: shown.map(title) ?? ""))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { toolbar(shown, in: walk) }
            .sheet(item: $replying) { request in
                StewardReplySheet(item: request.item) { key, condition in
                    answer(key, condition: condition, on: request.item)
                }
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

    /// The stream as the pass walks it now: its true order without the items whose write is on its way or queued, or that John
    /// has just answered or marked read here; the items in it; and the hosts the gateway counts unreachable.
    private struct Walk {
        let order: [String]
        let items: [String: Item]
        let excluded: Set<String>
        let unreachable: Set<String>
    }

    private func walk() -> Walk {
        let excluded = (app.flow?.sending ?? []).union(app.flow?.queued ?? []).union(leaving)
        let order = app.stream.orderedIDs.filter { !excluded.contains($0) }
        let unread = (try? app.store.unreadItems()) ?? []
        let items = Dictionary(unread.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        let unreachable = Set((app.counts?.unreachable ?? [:]).filter { $0.value > 0 }.keys)
        return Walk(order: order, items: items, excluded: excluded, unreachable: unreachable)
    }

    /// The item the pass comes to next: with `skipping` set, on a copy of the pass with that item skipped, which is the next
    /// item drawn ahead of time.
    private func next(in walk: Walk, skipping id: String?) -> String? {
        var pass = pass
        if let id { pass.skip(id) }
        return Advance.next(
            order: walk.order, items: walk.items, pass: pass, unreachable: walk.unreachable, excluded: walk.excluded)
    }

    /// The item `id` as the pager shows it: the newer of the stored snapshot and the whole copy (`PositronMerge`), or the copy
    /// alone for an item the store does not hold.
    private func latest(_ id: String, in walk: Walk) -> Item? {
        guard let stored = walk.items[id] ?? app.items(ids: [id]).first else { return copies[id] }
        return PositronMerge.display(stored, cached: copies[id])
    }

    private func storedRev(_ id: String, in walk: Walk) -> Int? {
        (walk.items[id] ?? app.items(ids: [id]).first)?.rev
    }

    /// The item shown, then the next one, drawn ahead of time.
    private func slots(ahead: String?) -> [String] {
        guard let current else { return [] }
        guard let ahead, ahead != current else { return [current] }
        return [current, ahead]
    }

    /// The line the pass ends on, with the questions John marked read in it whose askers still wait, read from the store;
    /// none while the stream is empty and hera has never been heard, since it is then not known to be clear.
    private func endLine(_ walk: Walk) -> String? {
        let stillWaiting = app.items(ids: pass.markedRead.sorted())
            .count { $0.kind != .notice && $0.state == .markedRead }
        guard !walk.order.isEmpty || app.lastHeard != nil else { return nil }
        return Advance.endLine(
            order: walk.order, items: walk.items, pass: pass, unreachable: app.counts?.unreachable ?? [:],
            stillWaiting: stillWaiting, syncedAt: app.lastHeard ?? app.now(), timeZone: app.timeZone)
    }

    // MARK: What it draws

    /// The screen of `id`: John's when it is the item shown; otherwise the next one, drawn ahead of time past the trailing
    /// edge, or under John's at Reduce Motion, hidden and out of reach of taps and of VoiceOver, from where it comes in.
    private func page(_ id: String, in walk: Walk) -> some View {
        let isCurrent = id == current
        return ZStack {
            if let item = latest(id, in: walk) {
                ItemScreenView(
                    app: app, item: item, version: isCurrent ? versions[id] : nil, active: isCurrent,
                    notice: isCurrent ? notice : nil, actions: actions(for: item), swiped: swiped)
            }
        }
        .ahead(!isCurrent)
        .offset(x: isCurrent || reduceMotion ? 0 : width)
        .zIndex(isCurrent ? 1 : 0)
        .transition(reduceMotion ? .opacity : .push(from: forward ? .trailing : .leading))
    }

    private func title(_ item: Item) -> String {
        RowPresentation.make(item: item, local: app.local, now: app.now(), timeZone: app.timeZone).title
    }

    @ToolbarContentBuilder
    private func toolbar(_ item: Item?, in walk: Walk) -> some ToolbarContent {
        ToolbarItem(placement: .principal) {
            if let current, let total = app.counts?.unread,
               let position = Advance.position(of: current, order: walk.order, total: total) {
                Text(verbatim: position)
                    .font(.headline.monospacedDigit())
            }
        }
        ToolbarItemGroup(placement: .topBarTrailing) {
            // The pane's screen comes with the pane's view (Task 36).
            Button {} label: {
                Text(verbatim: Lines.pane)
            }
            .disabled(true)
            .accessibilityIdentifier("pane-button")
            Button(action: previous) {
                Label { Text(verbatim: Lines.previousItem) } icon: { Image(systemName: "chevron.up") }
            }
            .disabled(previousId(in: walk.order) == nil)
            .accessibilityIdentifier("prev-button")
            Button(action: skip) {
                Label { Text(verbatim: Lines.nextItem) } icon: { Image(systemName: "chevron.down") }
            }
            .disabled(current == nil)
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

    /// What the screen of `item` does.
    private func actions(for item: Item) -> AnswerBarActions {
        AnswerBarActions(
            answer: { option in answer(option.key, condition: nil, on: item) },
            reply: { replying = ReplyRequest(item: item) },
            chat: { openChat(from: item) },
            more: { write(.more, on: item) },
            notAQuestion: { markRead(item, noise: true) },
            next: { goOn(from: item) },
            noticeNext: { markRead(item, noise: false) },
            showNewVersion: { versions[item.id] = item })
    }

    // MARK: What John does

    /// Answers `item` with `key`, and `condition` for a steward's, through the flow (path `screen`), and moves on at once: the
    /// item leaves the pass as the flow marks it sending, and comes back into the stream only if hera refuses it (§4.7, §6.5).
    private func answer(_ key: String, condition: String?, on item: Item) {
        guard let flow = app.flow else { return }
        answers += 1
        if item.id == current {
            close(item.id, Outcome.answered, key: key)
            leaving.insert(item.id)
            move(to: next(in: walk(), skipping: nil), forward: true)
        }
        Task {
            _ = await flow.answer(item, key: key, condition: condition, path: .screen)
            leaving.remove(item.id)
        }
    }

    /// Marks `item` read, or as noise for Not a question (§6.10), through the flow, and moves on. A question marked read is
    /// noted in the pass, whose line counts the askers that still wait (§4.7, §5.7); a notice's Next does this too (§8.3).
    private func markRead(_ item: Item, noise: Bool) {
        guard let flow = app.flow else { return }
        if !noise { pass.noteMarkedRead(item.id) }
        if item.id == current {
            close(item.id, Outcome.read)
            leaving.insert(item.id)
            move(to: next(in: walk(), skipping: nil), forward: true)
        }
        Task {
            _ = await flow.write(noise ? .noise : .read, item: item)
            leaving.remove(item.id)
        }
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
        guard let current else { return }
        close(current, Outcome.skipped)
        pass.skip(current)
        move(to: next(in: walk(), skipping: nil), forward: true)
    }

    /// ∧, or a swipe along the panel toward the trailing edge: the item before this one, which takes no pass; after the pass
    /// has ended, its last item.
    private func previous() {
        guard let target = previousId(in: walk().order) else { return }
        close(current, Outcome.left)
        move(to: target, forward: false)
    }

    private func previousId(in order: [String]) -> String? {
        guard let current else { return order.last }
        return Advance.previous(of: current, order: order)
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
        close(item.id, Outcome.left)
        move(to: next(in: walk(), skipping: nil), forward: true)
    }

    /// Chat on `item` (§6.9, C3.4): its chat's screen, or hera's refusal for 2 s.
    private func openChat(from item: Item) {
        Task {
            switch await ChatOpening.open(item, app: app) {
            case .opened(let destination): path.append(destination)
            case .refused(let line): show(line)
            case .nothing: break
            }
        }
    }

    private func show(_ line: String) {
        notice = line
        Task {
            try? await app.sleep(.seconds(2))
            if notice == line { notice = nil }
        }
    }

    // MARK: Moving

    /// Shows `id`, `nil` for the end of the pass, sliding it in from the trailing edge when the pass goes on and from the
    /// leading edge when it goes back.
    private func move(to id: String?, forward: Bool) {
        returning = nil
        guard forward != self.forward else {
            withAnimation(Theme.advance) { current = id }
            return
        }
        pendingMove = Move(to: id)
        self.forward = forward
    }

    /// The move that waited for its direction, once the screens are drawn with it.
    private func takePendingMove() {
        guard let move = pendingMove else { return }
        pendingMove = nil
        withAnimation(Theme.advance) { current = move.to }
    }

    /// Ends the timing of `id` with what John did (§6.12): `answered` with its key, from this screen, or `read`, `skipped`, or
    /// `left` for an item he moved away from otherwise.
    private func close(_ id: String?, _ outcome: String, key: String? = nil) {
        guard let id else { return }
        try? app.timing.closed(id, outcome: outcome, key: key, path: key == nil ? nil : .screen)
    }

    /// Undo on the strip asked to undo the write to `target`: the pager goes back to that item once the stream has it again,
    /// unless John has moved since.
    private func returnAfterUndo(_ target: String) {
        guard target != current, let item = app.items(ids: [target]).first, Destination.of(item) == .item(target) else { return }
        returning = target
        returnIfBack(walk().order)
    }

    private func returnIfBack(_ order: [String]) {
        guard let returning, order.contains(returning) else { return }
        close(current, Outcome.left)
        move(to: returning, forward: false)
    }

    /// A link to the item the pager opened on, which the window leaves to it while it is shown, shows that item (C7.1).
    private func followLink() {
        guard case .item(let id) = app.route, id == first, id != current else { return }
        close(current, Outcome.left)
        move(to: id, forward: true)
    }

    // MARK: The copies, in memory only (C1.6, §13.13)

    /// What the loading of the whole copies follows: the items drawn, their stored `rev`s, the app in front, and hera heard.
    private struct LoadKey: Equatable {
        let ids: [String]
        let revs: [Int?]
        let inFront: Bool
        let live: Bool
    }

    private var isLive: Bool {
        if case .live = app.connection { true } else { false }
    }

    /// Loads whole each of `ids` that needs it, while the app is in front, and lets go of the copies of every other item.
    private func load(_ ids: [String]) async {
        guard inFront else { return }
        for id in ids where needsWhole(id) {
            let copy = await app.whole(id)
            guard !Task.isCancelled, inFront else { return }
            if let copy { copies[id] = copy }
            if isLive { stale.remove(id) } else { stale.insert(id) }
        }
        let kept = Set(ids)
        copies = copies.filter { kept.contains($0.key) }
        stale.formIntersection(kept)
    }

    /// Whether `id` has no copy, one older than the stored snapshot, one that came while hera was not heard, or one still
    /// withheld, whose Positron text has not come.
    private func needsWhole(_ id: String) -> Bool {
        guard let copy = copies[id] else { return true }
        if stale.contains(id) || copy.withheld { return true }
        guard let stored = app.items(ids: [id]).first else { return false }
        return stored.rev > copy.rev
    }

    /// Keeps the version of `item` the screen shows: the first one, and each later one whose display digest is the same, so
    /// that one whose digest differs leaves the screen on what John read until he takes it (§6.8).
    private func keepVersion(_ item: Item?) {
        guard let item else { return }
        if let shown = versions[item.id], shown.displayDigest != item.displayDigest { return }
        versions[item.id] = item
    }

    /// The app left the front: the copies go, every Positron text kept for a version with them, and a sheet on a Positron
    /// item closes (C1.6, §13.13). They load again when the app is back in front.
    private func phaseChanged(_ phase: ScenePhase) {
        switch phase {
        case .background:
            inFront = false
            copies = [:]
            stale = []
            versions = versions.mapValues { $0.positron ? $0.withheldForm() : $0 }
            if replying?.item.positron == true { replying = nil }
            if dropping?.positron == true { dropping = nil }
        case .active:
            inFront = true
        default:
            break
        }
    }

    /// A steward question's q-id, as its Drop names it.
    private static func qId(of item: Item) -> String {
        item.native.qId ?? Ids.shortId(item.id)
    }
}

/// What John did with an item, as the time log records it (§6.12).
private enum Outcome {
    static let answered = "answered"
    static let read = "read"
    static let skipped = "skipped"
    static let left = "left"
}

extension View {
    /// Drawn ahead of time, when `ahead` is set: unseen, out of reach of taps, and out of VoiceOver's reach.
    fileprivate func ahead(_ ahead: Bool) -> some View {
        opacity(ahead ? 0 : 1)
            .allowsHitTesting(!ahead)
            .accessibilityHidden(ahead)
    }
}

/// A move to the item `to`, `nil` for the end of the pass.
private struct Move: Equatable {
    let to: String?
}

/// The steward question the reply sheet is open on.
private struct ReplyRequest: Identifiable {
    let item: Item
    var id: String { item.id }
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
                    .foregroundStyle(.secondary)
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
