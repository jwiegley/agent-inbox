import AgentInboxCore
import SwiftUI
import UIKit

/// The stream (§5): the title, with ⌕, ⏲ and ⋯ beside it; under it the freshness line, which opens the health view, and the
/// filter bar while a filter is on; then the two runs under sticky headers, each headed by `Not sent ({n}) · Review` while
/// answers wait for review and ending with its unreachable hosts' rows; the pill over the arrivals held back; and `Stream
/// clear · synced {HH:mm:ss}` once nothing is left. A pull syncs.
///
/// The gateway decides every row and every number (C1.1, C2.5): the rows are `StreamModel`'s, with the device's own marks as
/// `InboxApp.local` holds them. While a finger is down, or the list is scrolled more than 8 pt from its top, the model holds
/// its arrivals back (§5.7), and nothing moves under the finger: a row whose item leaves then stays where it was for 2 s,
/// reading its `reason.text`, before it fades, and a row whose item changes, or moves, is drawn anew, which ends a swipe on
/// it. The rows on screen fetch their Positron text, which only memory holds and the app's leaving the front drops (C1.6).
struct StreamView: View {
    let app: InboxApp
    @Binding var path: [Destination]
    @Environment(Touches.self) private var touches
    @Environment(\.scenePhase) private var scenePhase

    @State private var sheet: StreamSheet?
    /// The unreachable hosts' rows John has opened; each is closed at first.
    @State private var expanded: Set<String> = []
    @State private var scrolledAway = false
    /// The rows that left the stream while a finger was down, kept where they were for 2 s (§5.7).
    @State private var departing: [DepartingRow] = []
    @State private var drawn = DrawnRows()
    /// The Positron items' copies with their text that the rows show, by id: in memory only, and dropped when the app leaves
    /// the front (C1.6).
    @State private var copies: [String: Item] = [:]
    @State private var fetching = PositronFetching()
    /// A line shown for 2 s under the freshness line: hera's refusal of a chat a row asked for, or the offline line.
    @State private var notice: String?

    /// The id of the empty row at the very top, which the pill scrolls to.
    private static let top = "top"
    /// How far the list may be scrolled from its top before it holds its arrivals (§5.7).
    private static let scrolledAwayFrom: CGFloat = 8

    var body: some View {
        let blocking = drawnRows(.blocking, app.stream.blocking)
        let rest = drawnRows(.rest, app.stream.rest)
        ScrollViewReader { proxy in
            List {
                Color.clear
                    .frame(height: 0)
                    .listRowInsets(EdgeInsets())
                    .listRowSeparator(.hidden)
                    .listRowBackground(Color.clear)
                    .accessibilityHidden(true)
                    .id(Self.top)
                if !isClear {
                    run(app.stream.blockingHeader, blocking)
                    run(app.stream.restHeader, rest)
                }
            }
            .listStyle(.plain)
            .environment(\.defaultMinListRowHeight, 0)
            .animation(Theme.fade, value: (blocking + rest).map(\.id))
            .overlay { clearLine }
            .overlay(alignment: .top) { pill(proxy) }
            .safeAreaBar(edge: .top) { header }
            .refreshable { await app.syncRequested() }
            .onScrollGeometryChange(for: Bool.self) { geometry in
                geometry.contentOffset.y + geometry.contentInsets.top > Self.scrolledAwayFrom
            } action: { _, away in
                scrolledAway = away
            }
        }
        .background { HoldWhileTouched(stream: app.stream, scrolledAway: scrolledAway) }
        .toolbar { toolbar }
        .sheet(item: $sheet) { sheet in
            switch sheet {
            case .filter: FilterSheet(stream: app.stream, items: (try? app.store.unreadItems()) ?? [])
            case .notSent(let run): NotSentSheet(app: app, run: run)
            }
        }
        .onChange(of: StreamUpdate(app.stream), initial: true) { streamChanged() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { forgetPositronText() }
        }
        .task(id: scenePhase == .active) { await followPositronText() }
    }

    // MARK: What the screen draws

    /// One run under its sticky header.
    private func run(_ header: String, _ rows: [DrawnRow]) -> some View {
        Section {
            ForEach(rows) { row in
                draw(row)
                    .transition(.opacity)
            }
        } header: {
            Text(verbatim: header)
                .font(.footnote.weight(.semibold))
                .foregroundStyle(.secondary)
        }
    }

    @ViewBuilder
    private func draw(_ row: DrawnRow) -> some View {
        switch row.content {
        case .item(let item):
            itemRow(item)
        case .unreachable(let host, let since, let items):
            unreachableRow(row.id, host: host, since: since, items: items)
        case .notSent(let run, let count):
            Button { sheet = .notSent(run) } label: {
                Text(verbatim: Lines.notSentReview(count))
                    .font(Theme.asker)
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            }
            .accessibilityIdentifier(row.id)
        case .departing(let item):
            DepartingRowView(
                row: RowPresentation.make(item: item, local: app.local, now: app.now(), timeZone: app.timeZone),
                reason: item.reason?.text)
        }
    }

    /// An item's row, showing its Positron copy when memory holds one at its `rev` (`PositronMerge.display`), and acting on
    /// the item as it shows it.
    private func itemRow(_ stored: Item) -> some View {
        let item = PositronMerge.display(stored, cached: copies[stored.id])
        return StreamRowView(
            item: item, local: app.local,
            actions: RowActions.make(item: item, local: app.local, fullSwipeEnabled: app.fullSwipeEnabled), now: app.now,
            timeZone: app.timeZone, perform: { action, full in perform(action, on: item, full: full) }
        )
        .onAppear { fetching.visible.insert(stored.id) }
        .onDisappear { fetching.visible.remove(stored.id) }
    }

    /// An unreachable host's items at the end of their run (UX-8), closed at first, its label carrying the row's id,
    /// `unreachable-{run}-{host}`.
    private func unreachableRow(_ id: String, host: String, since: WireTime?, items: [Item]) -> some View {
        let open = Binding(
            get: { expanded.contains(id) },
            set: { open in
                if open { expanded.insert(id) } else { expanded.remove(id) }
            })
        return DisclosureGroup(isExpanded: open) {
            ForEach(items.map { (key: drawn.key(of: $0.id), item: $0) }, id: \.key) { row in
                itemRow(row.item)
                    .transition(.opacity)
            }
        } label: {
            // In a list, only the disclosure group's chevron opens it, so a tap on its label opens it too.
            Text(verbatim: Lines.unreachableSince(host, since: since.map { Lines.hm($0.date, app.timeZone) }, items: items.count))
                .font(Theme.asker)
                .foregroundStyle(.secondary)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
                .onTapGesture { withAnimation(Theme.fade) { open.wrappedValue.toggle() } }
                .accessibilityIdentifier(id)
        }
    }

    /// The model's rows of `run`, with the rows that left it while a finger was down kept where they were.
    private func drawnRows(_ run: StreamRun, _ rows: [StreamRow]) -> [DrawnRow] {
        var drawnRows = rows.map { row -> DrawnRow in
            switch row {
            case .item(let item):
                DrawnRow(id: drawn.key(of: item.id), place: item.id, content: .item(item))
            case .unreachable(let host, let since, let items):
                DrawnRow(id: row.id, place: row.id, content: .unreachable(host: host, since: since, items: items))
            case .notSent(let run, let count):
                DrawnRow(id: row.id, place: row.id, content: .notSent(run: run, count: count))
            }
        }
        for row in departing.filter({ $0.run == run }).sorted(by: { $0.index < $1.index }) {
            let kept = DrawnRow(id: "departing-\(row.item.id)", place: "departing-\(row.item.id)", content: .departing(row.item))
            drawnRows.insert(kept, at: min(row.index, drawnRows.count))
        }
        return drawnRows
    }

    /// Whether nothing is left to show: no row, none held back behind the pill, no filter, and nothing fading.
    private var isClear: Bool {
        app.stream.blocking.isEmpty && app.stream.rest.isEmpty && app.stream.pill == nil && app.stream.filter == nil
            && departing.isEmpty
    }

    /// `Stream clear · synced {HH:mm:ss}` once nothing is left, from when the device last heard hera; nothing before it ever
    /// has, since a stream never synced is not known to be clear.
    @ViewBuilder
    private var clearLine: some View {
        if isClear, let syncedAt = lastHeard {
            Text(verbatim: Lines.streamClear(timeS: Lines.hms(syncedAt, app.timeZone)))
                .font(.callout)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .padding()
        }
    }

    /// The freshness line, which follows the clock a second at a time; the filter bar, whose tap clears the filter; and a
    /// line shown for 2 s.
    private var header: some View {
        VStack(alignment: .leading, spacing: 0) {
            TimelineView(.periodic(from: .now, by: 1)) { _ in
                Button { path.append(.health) } label: {
                    Text(verbatim: app.freshness)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.leading)
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("freshness")
            }
            if let bar = app.stream.filterBar {
                Button { app.stream.filter = nil } label: {
                    Text(verbatim: bar)
                        .font(.footnote.weight(.semibold))
                        .multilineTextAlignment(.leading)
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .foregroundStyle(Color.accentColor)
            }
            if let notice {
                Text(verbatim: notice)
                    .font(.footnote)
                    .padding(.bottom, 8)
            }
        }
        .padding(.horizontal)
    }

    /// `{n} new blocking ↑` or `{n} new ↑` over the arrivals held back, which a tap lets in, scrolling to the top (§5.7).
    @ViewBuilder
    private func pill(_ proxy: ScrollViewProxy) -> some View {
        if let pill = app.stream.pill {
            Button {
                app.stream.releaseHeld()
                withAnimation(Theme.fade) { proxy.scrollTo(Self.top, anchor: .top) }
            } label: {
                Text(verbatim: pill)
                    .font(.subheadline.weight(.semibold))
                    .frame(minHeight: 44)
                    .padding(.horizontal, 8)
            }
            .buttonStyle(.glass)
            .padding(.top, 8)
        }
    }

    @ToolbarContentBuilder
    private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .topBarLeading) {
            Text(verbatim: app.stream.title)
                .font(.headline)
                .lineLimit(1)
                .fixedSize()
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier("title")
        }
        .sharedBackgroundVisibility(.hidden)
        ToolbarItemGroup(placement: .topBarTrailing) {
            Button { path.append(.history) } label: {
                Label { Text(verbatim: Lines.search) } icon: { Image(systemName: "magnifyingglass") }
            }
            .accessibilityIdentifier("search")
            Button { path.append(.history) } label: {
                Label { Text(verbatim: Lines.history) } icon: { Image(systemName: "clock") }
            }
            .accessibilityIdentifier("history")
            Menu {
                Button { sheet = .filter } label: { Text(verbatim: Lines.filter) }
                Button { path.append(.conductors) } label: { Text(verbatim: Lines.conductors) }
                Button { path.append(.health) } label: { Text(verbatim: Lines.health) }
                Button { path.append(.settings) } label: { Text(verbatim: Lines.settings) }
            } label: {
                Label { Text(verbatim: Lines.more) } icon: { Image(systemName: "ellipsis") }
            }
            .accessibilityIdentifier("more-menu")
        }
    }

    // MARK: What the rows do (§5.6)

    /// Takes a row's action on `item` as the row shows it. An answer goes through `InboxApp.swipeAnswer`, so that the time log
    /// sees it; Mark read, Done for now and Not a question through the flow; Open, More and, until the pane's screen lands
    /// (Task 36), Open pane open the item.
    private func perform(_ action: RowAction, on item: Item, full: Bool) {
        switch action {
        case .answer(let key, _, _, _):
            Task { await app.swipeAnswer(item, key: key, full: full) }
        case .more, .open, .openPane:
            path.append(.of(item))
        case .read:
            write(.read, on: item)
        case .doneForNow:
            write(.done(chatId: item.id), on: item)
        case .notAQuestion:
            write(.noise, on: item)
        case .chat:
            Task { await openChat(from: item) }
        case .copyId:
            UIPasteboard.general.string = item.id
        }
    }

    private func write(_ op: WriteOp, on item: Item) {
        guard let flow = app.flow else { return }
        Task { _ = await flow.write(op, item: item) }
    }

    /// Opens `item`'s chat: its own screen for a chat, else the chat hera opens for it (`POST /v1/items/{id}/chat`, C3.4),
    /// which corrects a full-swipe answer to it (§5.6). hera's refusal, such as `Chat with this session in the pane for now.`,
    /// shows for 2 s as it stands, and so does the offline line when no listener answers.
    private func openChat(from item: Item) async {
        if item.kind == .chat {
            path.append(.chat(item.id))
            return
        }
        guard let client = app.client else { return }
        do {
            let opened = try await client.call(.chatFromItem(itemId: item.id))
            app.chatOpened(itemId: item.id)
            path.append(.chat(opened.chatId))
        } catch GatewayError.refused(_, let body) {
            show(body.error.reason)
        } catch GatewayError.transport {
            show(Lines.offline(lastSynced: lastHeard.map { Lines.hm($0, app.timeZone) }))
        } catch {
            // A 2xx that cannot be read, or a pairing that has ended: there is no chat to open.
        }
    }

    /// Shows `line` under the freshness line for 2 s.
    private func show(_ line: String) {
        notice = line
        Task {
            try? await app.sleep(.seconds(2))
            if notice == line { notice = nil }
        }
    }

    /// When the device last heard hera, `nil` when it never has.
    private var lastHeard: Date? {
        switch app.connection {
        case .live(let lastHeard): lastHeard
        case .offline(let lastSynced): lastSynced
        }
    }

    // MARK: The rows that leave (§5.7)

    /// After each change of the stream's rows: while a finger is down, each row whose item an update took out of the stream
    /// is kept where it was for 2 s; then what the screen draws is noted, and a row whose item changed, or moved while a finger
    /// is down, is drawn anew. `departed` names an update's rows until the next update, so only a `departed` that differs from
    /// the one last read is an update's; a filter changes the rows and not it.
    private func streamChanged() {
        let fingerDown = touches.isDown
        let shown = Set(app.stream.displayedIDs)
        departing.removeAll { shown.contains($0.item.id) }
        let departed = app.stream.departed
        if departed != drawn.departed, fingerDown {
            for id in departed.sorted() {
                keepInPlace(id)
            }
        }
        noteDrawn(fingerDown: fingerDown, departed: departed)
    }

    /// Keeps the row of `id`, which left the stream while a finger was down, where it was for 2 s, reading the stored item's
    /// `reason.text`. A row inside an unreachable host's group, which no one can answer, leaves at once.
    private func keepInPlace(_ id: String) {
        guard !departing.contains(where: { $0.item.id == id }), let place = drawn.topLevelPlace(of: id),
              let item = app.items(ids: [id]).first ?? drawn.items[id]
        else { return }
        departing.append(DepartingRow(item: item, run: place.run, index: place.index))
        Task {
            try? await app.sleep(.seconds(2))
            departing.removeAll { $0.item.id == id }
            noteDrawn(fingerDown: touches.isDown, departed: drawn.departed)
        }
    }

    /// Notes what the screen now draws, with the stream's `departed` as read, and moves on the generation of each item row
    /// whose item's digest changed since it was last drawn, or, while a finger is down, whose place did, so that the row is
    /// drawn anew and a swipe on it ends (rulings carried to Task 32).
    private func noteDrawn(fingerDown: Bool, departed: Set<String>) {
        var next = DrawnRows(departed: departed)
        var place = 0
        for (run, rows) in [(StreamRun.blocking, app.stream.blocking), (StreamRun.rest, app.stream.rest)] {
            for row in drawnRows(run, rows) {
                next.runs[run, default: []].append(row.place)
                if row.items.isEmpty { place += 1 }
                for item in row.items {
                    next.places[item.id] = place
                    next.digests[item.id] = item.displayDigest
                    next.items[item.id] = item
                    place += 1
                }
            }
        }
        for (id, place) in next.places {
            let changed = drawn.digests[id].map { $0 != next.digests[id] } ?? false
            let moved = fingerDown && drawn.places[id].map { $0 != place } ?? false
            next.generations[id] = (drawn.generations[id] ?? 0) + (changed || moved ? 1 : 0)
        }
        if drawn != next { drawn = next }
    }

    // MARK: Positron text (C1.6, C3.2)

    /// About once a second while the app is in front, fetches the text of the Positron rows on screen whose text is withheld.
    private func followPositronText() async {
        guard scenePhase == .active else { return }
        while !Task.isCancelled {
            await fetchPositronText()
            do {
                try await app.sleep(.seconds(1))
            } catch {
                return
            }
        }
    }

    /// One call of `VisibleFetch.due`, while hera is heard and a Positron row on screen has its text withheld, and the fetch
    /// of the ids it gives (`GET /v1/items?ids=`), whose copies go into the cache under the epoch the fetch began in. The rows
    /// on screen are given as they show, top first; an id is loaded while its copy is current at its stored `rev` or its
    /// fetch is on its way, and an id the reply leaves without its text is settled at that `rev`, so that it is not asked
    /// for again each second. Nothing a fetch brings back is shown once the app has left the front since it began.
    private func fetchPositronText() async {
        guard case .live = app.connection, let client = app.client else { return }
        let visible = fetching.visible.compactMap { drawn.items[$0] }
            .sorted { (drawn.places[$0.id] ?? .max) < (drawn.places[$1.id] ?? .max) }
        let shown = visible.map { PositronMerge.display($0, cached: copies[$0.id]) }
        guard shown.contains(where: { $0.positron && $0.withheld }) else { return }
        let revs = Dictionary(visible.map { ($0.id, $0.rev) }, uniquingKeysWith: { first, _ in first })
        let current = copies.filter { id, copy in revs[id].map { copy.rev >= $0 } ?? false }.keys
        let settled = fetching.settled.filter { id, rev in revs[id] == rev }.keys
        let loaded = fetching.inFlight.union(current).union(settled)
        guard let ids = fetching.fetch.due(visible: shown, loaded: loaded, now: app.now()) else { return }
        let visit = fetching.visit
        fetching.inFlight.formUnion(ids)
        defer { if visit == fetching.visit { fetching.inFlight.subtract(ids) } }
        let epoch = await app.positron.epoch
        guard let reply = try? await client.call(.items(ids: ids)), visit == fetching.visit else { return }
        await app.positron.store(reply.items.compactMap(\.value), epoch: epoch)
        for id in ids {
            let copy = await app.positron.item(id)
            guard visit == fetching.visit else { return }
            if let copy, copy.rev >= (revs[id] ?? 0) {
                copies[id] = copy
            } else {
                fetching.settled[id] = revs[id]
            }
        }
    }

    /// The app left the front: the copies go, and nothing a fetch on its way brings back is shown (C1.6).
    private func forgetPositronText() {
        copies = [:]
        fetching.forget()
    }
}

/// What the stream screen presents over itself.
private enum StreamSheet: Identifiable {
    case filter
    /// The answers waiting under one run's `Not sent ({n}) · Review`.
    case notSent(StreamRun)

    var id: String {
        switch self {
        case .filter: "filter"
        case .notSent(let run): "not-sent-\(run.rawValue)"
        }
    }
}

/// A row as the screen draws it: one of `StreamModel`'s, or one that left while a finger was down, kept where it was.
private struct DrawnRow: Identifiable {
    enum Content {
        case item(Item)
        case unreachable(host: String, since: WireTime?, items: [Item])
        case notSent(run: StreamRun, count: Int)
        case departing(Item)
    }

    /// The row's identity in the list: an item row's carries its generation (`DrawnRows.key(of:)`).
    let id: String
    /// What names the row's place in its run: its item's id, or the row's own id.
    let place: String
    let content: Content

    /// The items of the stream the row draws: its item, a group's items, or none.
    var items: [Item] {
        switch content {
        case .item(let item): [item]
        case .unreachable(_, _, let items): items
        case .notSent, .departing: []
        }
    }
}

/// What the screen drew last: the stream's `departed` it read; each item's place among the rows, counted down both runs, and
/// its digest; the stored items; each run's rows by their place names; and the generation each item row's identity carries,
/// which a change moves on so that the row is drawn anew and a swipe on it ends (rulings carried to Task 32).
private struct DrawnRows: Equatable {
    /// The stream's `departed` as last read.
    var departed: Set<String> = []
    var places: [String: Int] = [:]
    var digests: [String: String] = [:]
    var items: [String: Item] = [:]
    var runs: [StreamRun: [String]] = [:]
    var generations: [String: Int] = [:]

    /// The identity of the row of the item `id`.
    func key(of id: String) -> String {
        "\(id)#\(generations[id] ?? 0)"
    }

    /// The run and the place in it of the item `id`'s row, `nil` for an item drawn inside a group or not drawn.
    func topLevelPlace(of id: String) -> (run: StreamRun, index: Int)? {
        for (run, places) in runs {
            if let index = places.firstIndex(of: id) { return (run, index) }
        }
        return nil
    }
}

/// A row that left its run while a finger was down, kept at its place in the run for 2 s (§5.7).
private struct DepartingRow {
    /// The stored item, which has left the stream with its `reason`.
    let item: Item
    let run: StreamRun
    let index: Int
}

/// What the rows' fetch of Positron text keeps between its calls (C1.6, C3.2). No row draws from it, so that a row coming on
/// or off screen redraws nothing.
@MainActor
private final class PositronFetching {
    var fetch = VisibleFetch()
    /// The ids of the item rows on screen.
    var visible: Set<String> = []
    /// The ids whose fetch is on its way.
    var inFlight: Set<String> = []
    /// The ids a reply came back without, each at the stored `rev` it was asked for at.
    var settled: [String: Int] = [:]
    /// Moves on each time the app leaves the front, so that a fetch begun before shows nothing it brings back.
    var visit = 0

    func forget() {
        visit += 1
        inFlight = []
        settled = [:]
    }
}

/// Holds the stream's arrivals while a finger is down or the list is scrolled away from its top, and lets them in once neither
/// is so (§5.7). `InboxApp.touched()` holds them as a touch goes down anywhere in the window; this lets them go. It reads the
/// touches itself, so that a touch redraws it alone: redrawn at each touch, the screen's toolbar menu took no tap on its items.
private struct HoldWhileTouched: View {
    let stream: StreamModel
    let scrolledAway: Bool
    @Environment(Touches.self) private var touches

    var body: some View {
        Color.clear
            .onChange(of: touches.isDown, initial: true) { hold() }
            .onChange(of: scrolledAway) { hold() }
    }

    private func hold() {
        stream.setHolding(touches.isDown || scrolledAway)
    }
}

/// What an update of the stream changes for the screen: its rows, and the ids of the rows that left it.
private struct StreamUpdate: Equatable {
    let blocking: [StreamRow]
    let rest: [StreamRow]
    let departed: Set<String>

    @MainActor
    init(_ stream: StreamModel) {
        blocking = stream.blocking
        rest = stream.rest
        departed = stream.departed
    }
}
