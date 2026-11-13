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
/// moment after the last character, and goes on to the next page of results as the end of the results comes on screen. What
/// shows is the answer to the text in the field and to no other: from the moment a text is typed, a spinner stands where an
/// earlier query's results were, until hera answers it. Every end of a search is drawn (`HistorySearch`): the results; hera's
/// refusal as it stands, the offline line or `Lines.searchFailed` for a query that was not answered; and
/// `Lines.searchFoundNothing` for one hera has no hit for. The day's line is always of the store's history, whatever is shown:
/// a search or a filter is not the day John handled.
///
/// What a row offers is `History.actions`: Mark unread of an item John marked read; Chat, to send a correction, on an answered
/// one, since an answered question cannot be unanswered; and Undo D-n on one that led to a steward's decision, which goes once
/// John has confirmed it. They are the row's trailing swipe and long-press menu, and VoiceOver's actions on it, as the stream's
/// rows offer theirs (§5.6), and go through the flow or `ChatOpening`, which counts a Chat as a correction of a full-swipe
/// answer to the item and shows hera's refusal for 2 s under the strip, as every write does. Every word from the gateway shows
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
    /// What hera has answered to the last query asked, which is the answer to the text in the field only while it is that
    /// query (`phase`).
    @State private var asked: HistorySearch?
    /// A line shown for 2 s: hera's refusal of a chat, or the offline line.
    @State private var notice = TransientLine()
    /// The `D-n undo` John has asked for and not yet confirmed.
    @State private var undoing: UndoRequest?

    /// How long after the last character of a search it goes to hera.
    private static let searchPause: Duration = .milliseconds(400)
    /// The most items one page of a search holds (C3.2). A Debug build launched with `-AIHistoryPageSize <n>` asks for `n`, so that
    /// a UI test reaches the later pages of a small fixture.
    private static var pageSize: Int {
        #if DEBUG
        let asked = UserDefaults.standard.integer(forKey: "AIHistoryPageSize")
        if (1...200).contains(asked) { return asked }
        #endif
        return 200
    }

    var body: some View {
        TimelineView(.everyMinute) { _ in
            let days = History.days(shown, now: app.now(), timeZone: app.timeZone)
            List {
                if !kept.todayLine.isEmpty {
                    Text(verbatim: kept.todayLine)
                        .font(.subheadline)
                        .foregroundStyle(Theme.secondary)
                }
                Toggle(isOn: $recentlyAnswered) {
                    Text(verbatim: Lines.recentlyAnswered)
                }
                results(days)
                if let reconciliation = HealthLines.reconciliation(app.health?.reconciliation) {
                    Text(verbatim: reconciliation)
                        .font(.footnote)
                        .foregroundStyle(Theme.secondary)
                }
            }
            .listStyle(.plain)
        }
        .navigationTitle(Text(verbatim: Lines.history))
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $query, isPresented: $searchPresented, prompt: Text(verbatim: Lines.search))
        // A key typed into the field reaches no responder of the window's: its edit is presence (CC-16).
        .onChange(of: query) { KeyActivity.noted() }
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
        .task(id: StoreRead(active: !FrontRule.covered(phase: scenePhase), updates: app.updates)) { await readStore() }
        .task(id: trimmed) { await search(trimmed) }
    }

    /// The line shown for 2 s, and the strip about John's latest write, with its Undo (§6.6).
    private var header: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let line = notice.text {
                Text(verbatim: line)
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
        HistorySearch.trimmed(query)
    }

    /// How the search of the text in the field stands: `nil` while it holds nothing to search for, and `asking` while the last
    /// query asked is another's, whatever it found (`HistorySearch.phase(of:for:)`).
    private var phase: HistorySearch.Phase? {
        HistorySearch.phase(of: asked, for: query)
    }

    /// The items the days are made of: without a search, the store's history; with one, what hera has given of it, which is
    /// nothing while it is asked for or did not come; under Recently Answered, the ones John answered.
    private var shown: [Item] {
        let items: [Item]
        switch phase {
        case nil: items = kept.items
        case .found(let found)?: items = found.items
        case .asking?, .failed?: items = []
        }
        return recentlyAnswered ? History.recentlyAnswered(items) : items
    }

    /// What stands before the days while a search runs, the days, and what follows them: the way to the next page. A search
    /// whose items Recently Answered hides has no line of its own: `Lines.searchFoundNothing` is for a query hera has no hit
    /// for.
    @ViewBuilder
    private func results(_ days: [HistoryDay]) -> some View {
        switch phase {
        case .asking?:
            ProgressView()
                .frame(maxWidth: .infinity)
                .accessibilityIdentifier("search-progress")
        case .failed(let line)?:
            Text(verbatim: line)
                .font(.footnote)
        case .found(let found)?:
            if found.unreadable > 0 {
                Text(verbatim: Lines.itemsCouldNotBeRead(found.unreadable))
                    .font(.footnote)
            }
            if found.hasNothing {
                Text(verbatim: Lines.searchFoundNothing)
                    .font(.footnote)
            }
        case nil:
            EmptyView()
        }
        ForEach(days) { day in
            Section {
                ForEach(day.items, id: \.id) { item in
                    row(item)
                }
            } header: {
                Text(verbatim: day.title)
                    .font(.footnote.weight(.semibold))
            }
        }
        if case .found(let found)? = phase {
            morePages(found)
        }
    }

    /// After the rows of a search that has more pages: a spinner, which asks for the next page as it comes on screen, whether or
    /// not Recently Answered leaves any row before it, and is a new one at each cursor, so that it asks again when the page it
    /// asked for leaves it on screen; or, once a page did not come, why.
    @ViewBuilder
    private func morePages(_ found: HistorySearch.Results) -> some View {
        if let line = found.pageLine {
            Text(verbatim: line)
                .font(.footnote)
        } else if found.next != nil {
            ProgressView()
                .frame(maxWidth: .infinity)
                .accessibilityIdentifier("search-more")
                .id(found.next)
                .onAppear { nextPage() }
        }
    }

    private func row(_ item: Item) -> some View {
        HistoryRow(
            row: RowPresentation.make(item: item, local: LocalState(), now: app.now(), timeZone: app.timeZone),
            reason: item.reason?.text, actions: History.actions(for: item), perform: { perform($0, on: item) })
    }

    // MARK: The store's history

    /// While the window is in sight as the front's rule reads it (`FrontRule.covered`: on an iPhone and an iPad at `.active`,
    /// on a Mac also with another app in front), reads the history as the screen opens and the app comes back to the front,
    /// and again at each of InboxApp's updates (`InboxApp.updates`), each of which follows what the store has taken: an item
    /// that left the stream, or was marked unread, or whose hold has been applied (ruling on Task 35's history, Task 35b). A
    /// read that a later update overtakes is dropped for that update's own.
    private func readStore() async {
        guard !FrontRule.covered(phase: scenePhase),
              let history = await HistoryReader.read(store: app.store, timing: app.timing, now: app.now(), timeZone: app.timeZone),
              !Task.isCancelled
        else { return }
        kept = history
    }

    /// What the history is read again on: the window in sight, and InboxApp's updates.
    private struct StoreRead: Equatable {
        let active: Bool
        let updates: Int
    }

    // MARK: The search (C3.2)

    /// Asks hera for the first page of `text`, once John has stopped typing. The search of `text` stands as `asking` from the
    /// moment it is typed, unless the state held is of this very text (`HistorySearch.asking(_:held:)`), which comes back with
    /// the screen from a chat and stands, with its results where John left them, until the new answer replaces it; and nothing
    /// is asked for an empty text, which drops what the last search found.
    private func search(_ text: String) async {
        guard !text.isEmpty else {
            asked = nil
            return
        }
        asked = HistorySearch.asking(text, held: asked)
        do {
            try await app.sleep(Self.searchPause)
        } catch {
            return
        }
        await fetch(text, after: nil)
    }

    /// The next page of the search whose results show, when hera says there is one.
    private func nextPage() {
        let text = trimmed
        guard asked?.query == text, let cursor = asked?.askForNextPage() else { return }
        Task { await fetch(text, after: cursor) }
    }

    /// One page of `text` from hera, `after` the cursor the page before gave. It ends in the search's state, whatever comes
    /// (`HistorySearch`): the page, or the line that says why there is none, which is hera's refusal as it stands, the offline
    /// line when no listener answered, or `Lines.searchFailed` for a reply that cannot be read or a pairing that has ended. A
    /// search John has since changed or left ends nothing, and a state of another query ignores what comes.
    private func fetch(_ text: String, after cursor: String?) async {
        do {
            guard let client = app.client else { throw GatewayError.notPaired }
            let page = try await client.call(
                .history(since: WireTime(millis: 0), q: text, limit: Self.pageSize, cursor: cursor))
            guard !Task.isCancelled else { return }
            asked?.took(page, for: text, after: cursor)
        } catch {
            guard !Task.isCancelled,
                let line = HistorySearch.line(for: error, lastSynced: app.lastHeard.map { Lines.hm($0, app.timeZone) })
            else { return }
            asked?.missed(line, for: text, after: cursor)
        }
    }

    // MARK: What a row does (§5.4)

    private func perform(_ action: HistoryAction, on item: Item) {
        switch action {
        case .markUnread:
            guard let flow = app.flow else { return }
            Task { _ = await flow.write(.unread, item: item) }
        case .chat:
            Task { await ChatOpening.chat(from: item, app: app, path: $path, line: notice) }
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
/// reason, up to two lines, such as `Answered in the pane: B`. At the accessibility sizes it stacks, as the stream's rows do
/// (§15): the tag, the asker, the host and the reason each at the row's whole width. A kind this build does not know, an item whose text is
/// withheld and a notice of the gateway's own read as they read in the stream (`RowPresentation`). What `History.actions`
/// gives is the row's trailing swipe and its long-press menu, and VoiceOver's actions on each of the row's two elements: the
/// kind, the asker and the host, and the reason.
private struct HistoryRow: View {
    let row: RowPresentation
    /// The gateway's `reason.text`, `nil` for an item with none.
    let reason: String?
    let actions: [HistoryAction]
    let perform: (HistoryAction) -> Void
    /// The tag's column, `YES/NO` wide in SF Mono at the default size, in which the tag takes a slightly smaller size rather
    /// than lose its end; at the accessibility sizes the tag takes the width it needs.
    @ScaledMetric(relativeTo: .caption) private var kindWidth: CGFloat = 52
    @Environment(\.dynamicTypeSize) private var typeSize
    /// The space between the kind and the asker, which the reason is set in under it.
    private static let gap: CGFloat = 4

    var body: some View {
        let stacked = typeSize.isAccessibilitySize
        let header = stacked
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 2))
            : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: Self.gap))
        VStack(alignment: .leading, spacing: 2) {
            header {
                Text(verbatim: row.kindLabel)
                    .font(Theme.kind)
                    .lineLimit(1)
                    .minimumScaleFactor(0.75)
                    .frame(width: stacked ? nil : kindWidth, alignment: .leading)
                Text(verbatim: row.title)
                    .font(Theme.asker)
                    .lineLimit(stacked ? nil : 1)
                    .layoutPriority(1)
                // Stacked, the host has a line of its own, without the ` · ` that joins it to the asker.
                Text(verbatim: stacked ? row.host : Lines.rowHost(row.host))
                    .font(Theme.meta)
                    .foregroundStyle(Theme.secondary)
                    .lineLimit(stacked ? nil : 1)
                    .accessibilityLabel(Text(verbatim: row.host))
            }
            .accessibilityElement(children: .combine)
            .accessibilityActions { buttons }
            if let reason {
                Text(verbatim: reason)
                    .font(Theme.ask)
                    .lineLimit(2)
                    .truncationMode(.tail)
                    .padding(.leading, stacked ? 0 : kindWidth + Self.gap)
                    .accessibilityActions { buttons }
            }
        }
        .swipeActions(edge: .trailing, allowsFullSwipe: false) { buttons.tint(Theme.swipe) }
        .contextMenu { buttons }
    }

    private var buttons: some View {
        ForEach(Array(actions.enumerated()), id: \.offset) { _, action in
            Button { perform(action) } label: { Text(verbatim: action.title) }
        }
    }
}
