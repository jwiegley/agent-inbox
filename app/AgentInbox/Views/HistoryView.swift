import AgentInboxCore
import SwiftUI

/// The read history (§5.4): every item that left the stream and that the device still holds, which is 30 days of them (§13.7),
/// newest first and grouped by day, each row its kind, asker, host and the gateway's `reason.text`: the answer to "did I miss
/// one". At the top comes the day so far (`History.todayLine`), whose median is of what the device's own log says today's
/// answers took; then Recently Answered, a filter to what John answered himself, the untimed alternative to the undo strip; and
/// at the foot the day's reconciliation of Discord pages against the app's items (`HealthLines.reconciliation`).
///
/// The history is the store's. A search asks hera instead, `GET /v1/history?q=`, which reaches what the device no longer holds
/// and a Positron item's text, which it returns, as every snapshot, withheld (C1.6, §13.13). It runs as the text is typed, a
/// moment after the last character, and goes on to the next page of results as the last row comes on screen. The day's line is
/// always of the store's history, whatever is shown: a search or a filter is not the day John handled.
///
/// What a row offers is `History.actions`: Mark unread of an item John marked read; Chat, to send a correction, on an answered
/// one, since an answered question cannot be unanswered; and Undo D-n on one that led to a steward's decision, which goes once
/// John has confirmed it. They are the row's trailing swipe and long-press menu, and VoiceOver's actions on it, as the stream's
/// rows offer theirs (§5.6), and go through the flow or `ChatOpening`, as every write does. Every word from the gateway shows
/// as it was sent (C0.4).
struct HistoryView: View {
    let app: InboxApp
    @Binding var path: [Destination]
    /// Whether the screen opens with its search field in use: ⌕ on the stream opens it so, ⏲ opens the history alone (§5.4).
    let searching: Bool

    @Environment(\.scenePhase) private var scenePhase
    /// Whether the screen has opened, so that coming back to it from a chat leaves the search field as John left it.
    @State private var opened = false
    /// The store's history, which the days and the day's line are made of.
    @State private var kept = Kept()
    @State private var query = ""
    @State private var searchPresented = false
    @State private var recentlyAnswered = false
    /// hera's answer to the search, `nil` before it comes.
    @State private var found: Found?
    /// Whether the next page of the results is on its way, so that the last row's coming on screen again asks for it once.
    @State private var paging = false
    /// hera's refusal of the last search, as it stands, or the offline line when no listener answered.
    @State private var searchLine: String?
    /// A line shown for 2 s: hera's refusal of a chat, or the offline line.
    @State private var notice: String?
    /// The `D-n undo` John has asked for and not yet confirmed.
    @State private var undoing: UndoRequest?

    /// How long after the last character of a search it goes to hera.
    private static let searchPause: Duration = .milliseconds(400)
    /// The most items one page of a search holds (C3.2).
    private static let pageSize = 200

    var body: some View {
        TimelineView(.everyMinute) { _ in
            let days = History.days(shown, now: app.now(), timeZone: app.timeZone)
            List {
                if !kept.todayLine.isEmpty {
                    Text(verbatim: kept.todayLine)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                Toggle(isOn: $recentlyAnswered) {
                    Text(verbatim: Lines.recentlyAnswered)
                }
                results(days)
                if let reconciliation = HealthLines.reconciliation(app.health?.reconciliation) {
                    Text(verbatim: reconciliation)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }
            .listStyle(.plain)
        }
        .navigationTitle(Text(verbatim: Lines.history))
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $query, isPresented: $searchPresented, prompt: Text(verbatim: Lines.search))
        .safeAreaBar(edge: .top) { header }
        .confirmationDialog(
            Text(verbatim: undoing.map { History.undoConfirmation($0.decision) } ?? ""),
            isPresented: undoConfirming, titleVisibility: .visible, presenting: undoing
        ) { request in
            Button(role: .destructive) {
                undoDecision(request)
            } label: {
                Text(verbatim: Lines.undoDecision(request.decision))
            }
            Button(role: .cancel) {
                undoing = nil
            } label: {
                Text(verbatim: Lines.cancel)
            }
        }
        .onAppear {
            if searching, !opened {
                opened = true
                searchPresented = true
            }
        }
        .task(id: scenePhase == .active) { await followStore() }
        .task(id: trimmed) { await search(trimmed) }
    }

    /// The line shown for 2 s, and the strip about John's latest write, with its Undo (§6.6).
    private var header: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let notice {
                Text(verbatim: notice)
                    .font(.footnote)
                    .padding(.bottom, 8)
            }
            StripView(app: app)
        }
        .padding(.horizontal)
    }

    // MARK: What the list shows

    /// What John searches for, without the blanks around it; nothing is searched while it is empty.
    private var trimmed: String {
        query.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// The items the days are made of: hera's answer to the search once it comes, nothing before, and without a search the
    /// store's history; under Recently Answered, the ones John answered.
    private var shown: [Item] {
        let items = trimmed.isEmpty ? kept.items : found?.items ?? []
        return recentlyAnswered ? History.recentlyAnswered(items) : items
    }

    /// The days, or what stands in their place while a search has no result to show.
    @ViewBuilder
    private func results(_ days: [HistoryDay]) -> some View {
        if !trimmed.isEmpty, let searchLine {
            Text(verbatim: searchLine)
                .font(.footnote)
        }
        if !trimmed.isEmpty, found == nil, searchLine == nil {
            ProgressView()
                .frame(maxWidth: .infinity)
        } else if !trimmed.isEmpty, found != nil, days.isEmpty {
            ContentUnavailableView.search(text: trimmed)
        }
        let last = days.last?.items.last?.id
        ForEach(days) { day in
            Section {
                ForEach(day.items, id: \.id) { item in
                    row(item)
                        .onAppear { if item.id == last { nextPage() } }
                }
            } header: {
                Text(verbatim: day.title)
                    .font(.footnote.weight(.semibold))
            }
        }
    }

    private func row(_ item: Item) -> some View {
        HistoryRow(
            row: RowPresentation.make(item: item, local: LocalState(), now: app.now(), timeZone: app.timeZone),
            reason: item.reason?.text, actions: History.actions(for: item), perform: { perform($0, on: item) })
    }

    // MARK: The store's history

    /// While the app is in front, reads the history again whenever the store has taken another change from hera, about a
    /// second after it: an item that left the stream, or was marked unread, or whose hold has been applied.
    private func followStore() async {
        guard scenePhase == .active else { return }
        var read = false
        var cursor: Int?
        while !Task.isCancelled {
            let latest = try? app.store.cursor()
            if !read || latest != cursor {
                read = true
                cursor = latest
                if let history = await HistoryReader.read(
                    store: app.store, timing: app.timing, now: app.now(), timeZone: app.timeZone)
                {
                    kept = history
                }
            }
            do {
                try await app.sleep(.seconds(1))
            } catch {
                return
            }
        }
    }

    // MARK: The search (C3.2)

    /// Asks hera for the first page of `text`, once John has stopped typing; nothing is asked for an empty one, and what the
    /// last search found goes with it.
    private func search(_ text: String) async {
        guard !text.isEmpty else {
            found = nil
            searchLine = nil
            return
        }
        do {
            try await app.sleep(Self.searchPause)
        } catch {
            return
        }
        await fetch(text, after: nil)
    }

    /// The next page of the search whose results show, when hera says there is one.
    private func nextPage() {
        guard !paging, let found, let cursor = found.next, found.query == trimmed else { return }
        paging = true
        Task {
            await fetch(found.query, after: cursor)
            paging = false
        }
    }

    /// One page of `text` from hera, `after` the cursor the page before gave: it replaces the results, or follows them. hera's
    /// refusal shows as it stands, and the offline line when no listener answered; a reply that cannot be read, or a pairing
    /// that has ended, says nothing. A reply to a search John has since changed, or to a page whose results are gone, is
    /// dropped.
    private func fetch(_ text: String, after cursor: String?) async {
        guard let client = app.client else { return }
        do {
            let page = try await client.call(
                .history(since: WireTime(millis: 0), q: text, limit: Self.pageSize, cursor: cursor))
            // A page goes after the results it follows, if they are still the ones shown.
            guard !Task.isCancelled, text == trimmed, cursor == nil || found?.next == cursor else { return }
            let earlier = cursor == nil ? [] : found?.items ?? []
            found = Found(query: text, items: earlier + page.items.compactMap(\.value), next: page.nextCursor)
            searchLine = nil
        } catch GatewayError.refused(_, let body) {
            failed(text, after: cursor, line: body.error.reason)
        } catch GatewayError.transport {
            failed(text, after: cursor, line: Lines.offline(lastSynced: app.lastHeard.map { Lines.hm($0, app.timeZone) }))
        } catch {
            return
        }
    }

    /// A page of `text` that hera did not give: `line` shows, and the results of an earlier search go, since they are not
    /// the answer to this one; the pages before a later page that failed stay.
    private func failed(_ text: String, after cursor: String?, line: String) {
        guard text == trimmed else { return }
        if cursor == nil { found = nil }
        searchLine = line
    }

    // MARK: What a row does (§5.4)

    private func perform(_ action: HistoryAction, on item: Item) {
        switch action {
        case .markUnread:
            guard let flow = app.flow else { return }
            Task { _ = await flow.write(.unread, item: item) }
        case .chat:
            Task { await openChat(from: item) }
        case .undoDecision(let steward, let decision):
            undoing = UndoRequest(item: item, steward: steward, decision: decision)
        }
    }

    private var undoConfirming: Binding<Bool> {
        Binding(get: { undoing != nil }, set: { if !$0 { undoing = nil } })
    }

    /// `D-n undo` once John has confirmed it (`History.undoConfirmation`): through the flow, with a hold and an Undo as every
    /// write has; once hera holds it, the time log counts it as a correction of John's full-swipe answer to the item (§5.6).
    private func undoDecision(_ request: UndoRequest) {
        undoing = nil
        guard let flow = app.flow else { return }
        Task {
            let result = await flow.write(.undoDecision(steward: request.steward, decision: request.decision), item: request.item)
            if case .held = result { app.decisionUndone(itemId: request.item.id) }
        }
    }

    /// Chat on `item` (`ChatOpening`, which counts it as a correction of a full-swipe answer to it): its chat's screen, or
    /// hera's refusal, or the offline line, for 2 s.
    private func openChat(from item: Item) async {
        switch await ChatOpening.open(item, app: app) {
        case .opened(let destination): path.append(destination)
        case .refused(let line): show(line)
        case .nothing: break
        }
    }

    private func show(_ line: String) {
        notice = line
        Task {
            try? await app.sleep(.seconds(2))
            if notice == line { notice = nil }
        }
    }
}

/// The store's history as the screen last read it: the items that left the stream, newest first, and the day's line over them.
private struct Kept: Sendable {
    var items: [Item] = []
    /// `History.todayLine` of `items`, with the median of what today's answers took (`TimingLog.todayAnswerDurationsMs`); empty
    /// until the first read.
    var todayLine = ""
}

/// Reads the store's history away from the main actor, which holds a month of items to decode.
private enum HistoryReader {
    /// Everything the store keeps of the history, with the day's line; `nil` when the store cannot be read, as while the device
    /// locks (§13.7), so that what the screen shows stays as it is. A log of the day's answers that cannot be read gives the
    /// line no median.
    @concurrent
    static func read(store: InboxStore, timing: TimingLog, now: Date, timeZone: TimeZone) async -> Kept? {
        guard let items = try? store.historyItems(since: WireTime(millis: 0)) else { return nil }
        let durations = (try? timing.todayAnswerDurationsMs(now: now, timeZone: timeZone)) ?? []
        let line = History.todayLine(items, answerDurationsMs: durations, now: now, timeZone: timeZone)
        return Kept(items: items, todayLine: line)
    }
}

/// What a search found: the items of the pages so far, and the cursor of the next page, `nil` on the last.
private struct Found: Equatable {
    let query: String
    let items: [Item]
    let next: String?
}

/// A `D-n undo` John asked for on `item`, which waits for his confirmation.
private struct UndoRequest: Identifiable {
    let item: Item
    let steward: String
    let decision: String

    var id: String { item.id }
}

extension HistoryAction {
    /// The action's button: Mark unread, Chat as the row's menu words it, and `Undo D-3`.
    fileprivate var title: String {
        switch self {
        case .markUnread: Lines.markUnread
        case .chat: RowAction.chat.accessibilityName
        case .undoDecision(_, let decision): Lines.undoDecision(decision)
        }
    }
}

/// One item of the history (§5.4): its kind's tag at a fixed width, the asker and ` · host`, and under them the gateway's
/// reason, up to two lines, such as `Answered in the pane: B`. A kind this build does not know, an item whose text is withheld
/// and a notice of the gateway's own read as they read in the stream (`RowPresentation`). What `History.actions` gives is the
/// row's trailing swipe and its long-press menu, and VoiceOver's actions on each of the row's two elements: the kind, the
/// asker and the host, and the reason.
private struct HistoryRow: View {
    let row: RowPresentation
    /// The gateway's `reason.text`, `nil` for an item with none.
    let reason: String?
    let actions: [HistoryAction]
    let perform: (HistoryAction) -> Void
    /// Wide enough for `YES/NO` in SF Mono at every text size.
    @ScaledMetric(relativeTo: .caption) private var kindWidth: CGFloat = 52
    /// The space between the kind and the asker, which the reason is set in under it.
    private static let gap: CGFloat = 4

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(alignment: .firstTextBaseline, spacing: Self.gap) {
                Text(verbatim: row.kindLabel)
                    .font(Theme.kind)
                    .lineLimit(1)
                    .frame(width: kindWidth, alignment: .leading)
                Text(verbatim: row.title)
                    .font(Theme.asker)
                    .lineLimit(1)
                    .layoutPriority(1)
                Text(verbatim: Lines.rowHost(row.host))
                    .font(Theme.meta)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                    .accessibilityLabel(Text(verbatim: row.host))
            }
            .accessibilityElement(children: .combine)
            .accessibilityActions { buttons }
            if let reason {
                Text(verbatim: reason)
                    .font(Theme.ask)
                    .lineLimit(2)
                    .truncationMode(.tail)
                    .padding(.leading, kindWidth + Self.gap)
                    .accessibilityActions { buttons }
            }
        }
        .swipeActions(edge: .trailing, allowsFullSwipe: false) { buttons }
        .contextMenu { buttons }
    }

    private var buttons: some View {
        ForEach(Array(actions.enumerated()), id: \.offset) { _, action in
            Button { perform(action) } label: { Text(verbatim: action.title) }
        }
    }
}
