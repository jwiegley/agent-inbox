import AgentInboxCore
import SwiftUI
import UIKit

/// The stream (§5): the title, with three buttons beside it, on the iPad and the Mac ⌕ (the history with its search field),
/// ⏲ (the history) and ⋯, and on the iPhone the Fleet (§10.1), ⌕ and ⋯, whose menu there begins with History; under it the
/// freshness line, which opens the health view, with Select at its end, and the filter bar while a filter is on; then the two
/// runs under sticky headers, each headed by `Not sent ({n}) · Review` while answers wait for review and ending with its
/// unreachable hosts' rows; the pill over the arrivals held back; and `Stream clear · synced {HH:mm:ss}` once nothing is left.
/// A pull syncs.
///
/// Notices are picked, and marked read together, in two ways (§8.3): Select, whose button is at the end of the freshness line
/// and which turns each notice's row into a choice, picked by a tap; and on the iPad the list's own gestures, the two-finger
/// pan, ⇧- and ⌘-click, which pick rows at any time. Mark read, over the list while anything is picked, goes to hera as one
/// write, one hold and one Undo, `Marked read: {n} notices · Undo`, and is enabled only for a pick that can go in one batch
/// (`NoticeActions.canBatch`). No other row can be picked: the list selects whatever a gesture reaches, and the pick keeps the
/// notices. A pick lasts only while the stream is the screen shown, and only for the rows shown.
///
/// The list's selection is always bound, which is what lets the system's gestures pick rows outside Select. Every row is then
/// selectable, and a tap or a click on one is the list's primary action (`openRow`), which the list performs for a tap or a
/// plain click and leaves a pick to the selection. It is the only way a row opens: a row is no `NavigationLink`. The rows that
/// are not notices cannot be picked while Select is on, as they are not choices there, and are selectable the rest of the
/// time, since the primary action is performed for a selectable row only.
///
/// On the iPad the stream is the content column, and the item or chat it opens shows beside it, in the detail column (§11).
/// There is one selection: the row of the item the detail shows (`shown`), which moves with it, as when an answer moves the
/// detail to the next item, and the notices picked beside it, which are the pick, so that a pick is what is selected besides
/// the row shown. Outside Select the row shown stays selected whatever its kind, and Select picks only notices, as on the
/// iPhone, and gives the row shown its selection back when it ends.
///
/// The gateway decides every row and every number (C1.1, C2.5): the rows are `StreamModel`'s, with the device's own marks as
/// `InboxApp.local` holds them. While a finger is down, or the list is scrolled more than 8 pt from its top, the model holds
/// its arrivals back (§5.7), and nothing moves under the finger: a row whose item leaves then stays where it was for 2 s,
/// reading its `reason.text`, before it fades, and a row whose item changes, or moves, is drawn anew, which ends a swipe on
/// it (`DrawnStream`). The rows on screen fetch their Positron text (`PositronRowFetch`), which only memory holds and the
/// app's leaving the front drops (C1.6).
struct StreamView: View {
    let app: InboxApp
    @Binding var path: [Destination]
    /// The item or chat the iPad's detail column shows beside the stream, whose row is the list's selection; `nil` on the
    /// iPhone, whose stream is alone on its screen, and on the iPad while the detail shows none.
    let shown: String?
    /// The detail column beside the stream in the iPad's columns, as the keys take it (§11): whether the stream holds
    /// the keys, and the session or the steward on top there that its C and P go to. `nil` on the iPhone, whose stream
    /// holds them while nothing lies over it.
    var beside: DetailBeside? = nil
    @Environment(Touches.self) private var touches
    @Environment(\.scenePhase) private var scenePhase

    @State private var sheet: StreamSheet?
    /// Whether John is choosing notices (Select, §8.3), which the list draws as a choice beside each row.
    @State private var editMode: EditMode = .inactive
    /// The list's selection: the ids of the items picked, by a tap on each row while Select is on, and on the iPad by the
    /// two-finger pan and ⇧- and ⌘-click at any time; and on the iPad, the row of the item the detail shows (`shown`). Only
    /// notices can be picked, and only those in the rows shown (`prunePick`).
    @State private var selection: Set<String> = []
    /// The unreachable hosts' rows John has opened; each is closed at first.
    @State private var expanded: Set<String> = []
    @State private var scrolledAway = false
    /// What the screen draws of the model's rows: the rows kept where they were for 2 s, and each item row's identity.
    @State private var drawn = DrawnStream()
    /// The Positron items' copies with their text that the rows show, by id: in memory only, and dropped when the app leaves
    /// the front (C1.6).
    @State private var copies: [String: Item] = [:]
    @State private var fetching = PositronFetching()
    /// A line shown for 2 s under the freshness line: hera's refusal of a chat a row asked for, or the offline line.
    @State private var notice = TransientLine()
    /// The stream's commands, which its keys and the menu bar read as they act (§11).
    @State private var commands = ScreenCommands()
    /// Whether a chat is being opened by C for the session or the steward the detail column shows, so that a second C
    /// opens nothing more.
    @State private var opening = false
    /// The row the stream last opened, and when, by the device's own clock, which a double tap's second open is told by.
    @State private var lastOpened: OpenedRow?
    #if DEBUG
    /// Whether the pick a Debug build was launched with has been made (`seedPick`).
    @State private var seeded = false
    #endif

    /// The id of the empty row at the very top, which the pill scrolls to.
    private static let top = "top"
    /// How far the list may be scrolled from its top before it holds its arrivals (§5.7).
    private static let scrolledAwayFrom: CGFloat = 8

    var body: some View {
        let blocking = drawn.rows(.blocking, app.stream.blocking)
        let rest = drawn.rows(.rest, app.stream.rest)
        ScrollViewReader { proxy in
            // Bound in Select and out of it: with no binding the list's multi-selection, the iPad's two-finger pan and its ⇧-
            // and ⌘-click, is off.
            List(selection: $selection) {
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
            // A tap or a click on a row is the list's primary action. The menu is empty, which leaves each row its own (§5.6).
            .contextMenu(forSelectionType: String.self) { _ in EmptyView() } primaryAction: { openRow($0) }
            .environment(\.editMode, $editMode)
            .environment(\.defaultMinListRowHeight, 0)
            .animation(Theme.fade, value: (blocking + rest).map(\.id))
            .overlay { clearLine }
            .overlay(alignment: .top) { pill(proxy) }
            .safeAreaBar(edge: .top) { header }
            // The bar above the list holds lines of text, the freshness line among them, several lines tall at AX5: the rows
            // scrolled under it showed through the system's soft edge, and a hard one hides them.
            .scrollEdgeEffectStyle(.hard, for: .top)
            .refreshable { await app.syncRequested() }
            .onScrollGeometryChange(for: Bool.self) { geometry in
                geometry.contentOffset.y + geometry.contentInsets.top > Self.scrolledAwayFrom
            } action: { _, away in
                scrolledAway = away
            }
        }
        .background { HoldWhileTouched(stream: app.stream, scrolledAway: scrolledAway) }
        .toolbar { toolbar }
        .safeAreaBar(edge: .bottom) { pickBar }
        .sheet(item: $sheet) { sheet in
            switch sheet {
            case .filter: FilterSheet(app: app)
            case .notSent(let run): NotSentSheet(app: app, run: run)
            }
        }
        .onChange(of: StreamUpdate(app.stream), initial: true) { streamChanged() }
        .onChange(of: selection) { prunePick() }
        .onChange(of: shown, initial: true) { old, new in selectRowShown(new, inPlaceOf: old) }
        // A pick, and Select, end with the screen.
        .onChange(of: path) { endPicking() }
        .forgetsPositronText(app, forgetPositronText)
        .task(id: app.showsPositronText(at: scenePhase)) { await followPositronText() }
        // The keys act on the stream while it is in front and, in the iPad's columns, no item or chat is on top of the
        // detail column beside it: one screen holds the keys (`SplitColumns.keys`).
        .takesKeys(
            in: KeyContext(listFocused: true, itemFocused: false, textFieldActive: false, armed: false), front: path.isEmpty,
            active: path.isEmpty && (beside?.keys.listHolds ?? true), screen: KeyResponder(commands, keyCommand))
    }

    // MARK: What the screen draws

    /// One run under its sticky header, which stands on the screen's background, the list's width across, so that the rows
    /// scrolled under it do not show through its words.
    private func run(_ header: String, _ rows: [DrawnStream.Row]) -> some View {
        Section {
            ForEach(rows) { row in
                draw(row)
                    .transition(.opacity)
            }
        } header: {
            Text(verbatim: header)
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Theme.secondary)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal)
                .padding(.vertical, 6)
                .background(Color(uiColor: .systemBackground))
                .listRowInsets(EdgeInsets())
        }
    }

    @ViewBuilder
    private func draw(_ row: DrawnStream.Row) -> some View {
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
            .selectionDisabled()
        case .departing(let item):
            DepartingRowView(
                row: RowPresentation.make(item: item, local: app.local, now: app.now(), timeZone: app.timeZone),
                reason: item.reason?.text)
            .selectionDisabled()
        }
    }

    /// An item's row, showing its Positron copy when memory holds one at its `rev` (`PositronMerge.display`), and acting on
    /// the item as it shows it, with Open only when it is drawn in its unreachable host's group, `hostUnreachable` (M7). Each
    /// of its rows on screen is counted, since a row drawn anew can come on screen before the one it replaces goes
    /// (`PositronRowFetch`).
    private func itemRow(_ stored: Item, hostUnreachable: Bool = false) -> some View {
        let item = PositronMerge.display(stored, cached: copies[stored.id])
        let actions = RowActions.make(
            item: item, local: app.local, fullSwipeEnabled: app.fullSwipeEnabled, hostUnreachable: hostUnreachable)
        return StreamRowView(
            item: item, local: app.local, actions: actions, now: app.now,
            timeZone: app.timeZone, perform: { action, full in perform(action, on: item, full: full) }
        )
        .tag(stored.id)
        .selectionDisabled(editMode.isEditing && stored.kind != .notice)
        .onAppear { fetching.rows.appeared(stored.id) }
        .onDisappear { fetching.rows.disappeared(stored.id) }
    }

    /// An unreachable host's items at the end of their run (UX-8), closed at first, its label carrying the row's id,
    /// `unreachable-{run}-{host}`.
    private func unreachableRow(_ id: String, host: String, since: WireTime?, items: [Item]) -> some View {
        let open = Binding(
            get: { expanded.contains(id) },
            set: { open in
                if open {
                    expanded.insert(id)
                } else {
                    expanded.remove(id)
                    selection.subtract(items.map(\.id))
                }
            })
        return DisclosureGroup(isExpanded: open) {
            ForEach(items.map { (key: drawn.key(of: $0.id), item: $0) }, id: \.key) { row in
                itemRow(row.item, hostUnreachable: true)
                    .transition(.opacity)
            }
        } label: {
            // In a list, only the disclosure group's chevron opens it, so a tap on its label opens it too.
            Text(verbatim: Lines.unreachableSince(host, since: since.map { Lines.hm($0.date, app.timeZone) }, items: items.count))
                .font(Theme.asker)
                .foregroundStyle(Theme.secondary)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
                .onTapGesture { withAnimation(Theme.fade) { open.wrappedValue.toggle() } }
                .accessibilityIdentifier(id)
        }
        .selectionDisabled()
    }

    /// Whether nothing is left to show: no row, none held back behind the pill, no filter, and nothing fading.
    private var isClear: Bool {
        app.stream.blocking.isEmpty && app.stream.rest.isEmpty && app.stream.pill == nil && app.stream.filter == nil
            && !drawn.isKeeping
    }

    // MARK: Choosing notices to mark read together (§8.3)

    /// Whether notices are being picked: John chose Select, or the iPad's gestures have picked some besides the row shown, and
    /// the list is the screen shown.
    private var picking: Bool {
        path.isEmpty && (editMode.isEditing || !selection.subtracting(rowShown).isEmpty)
    }

    /// The row of the item the iPad's detail shows, which the selection holds as the row shown, not as a pick; none on the
    /// iPhone.
    private var rowShown: Set<String> {
        shown.map { [$0] } ?? []
    }

    /// The notices picked, in the order the rows show them (`StreamModel.rows`): those selected, the row shown among them
    /// when it is a notice.
    private var picked: [Item] {
        app.stream.rows.filter { selection.contains($0.id) && $0.kind == .notice }
    }

    #if DEBUG
    /// A Debug build launched with `-AIPicked <id>,<id>` starts with these items picked and Select off, once their rows are
    /// shown. It is how a UI test reaches the pick the iPad's gestures leave, which XCUITest cannot make: it sends no
    /// two-finger pan, and UIKit ignores the ⇧ and ⌘ it gives a click.
    private func seedPick() {
        guard !seeded, let ids = UserDefaults.standard.string(forKey: "AIPicked") else { return }
        let wanted = Set(ids.split(separator: ",").map(String.init))
        guard wanted.isSubset(of: app.stream.displayedIDs) else { return }
        seeded = true
        selection = wanted
    }
    #endif

    /// Lets go of what cannot be in a pick: the list selects whatever a gesture reaches, a poll's row among it, but only
    /// notices can be marked read together (`NoticeActions.canBatch`). Outside Select the row shown keeps its selection,
    /// and takes it again where the list let go of every row: on the Mac the list at times lets go of a row after the
    /// click that opened it, once `selectRowShown` has selected it, and the item in the detail then had no row selected
    /// beside it (seen on hera under macOS 27.2).
    private func prunePick() {
        let notices = Set(app.stream.rows.filter { $0.kind == .notice }.map(\.id))
        var kept = selection.intersection(editMode.isEditing ? notices : notices.union(rowShown))
        if !editMode.isEditing, kept.isEmpty { kept = rowShown }
        if kept != selection { selection = kept }
    }

    /// The iPad's detail column shows `new` in place of `old`: its row is selected in place of the last one's, as when an
    /// answer moves the detail to the next item, and a pick beside it stays. Select's choices are left as they are.
    private func selectRowShown(_ new: String?, inPlaceOf old: String?) {
        guard !editMode.isEditing else { return }
        if let old, old != new { selection.remove(old) }
        if let new { selection.insert(new) }
    }

    /// The list's primary action: a tap or a click on a row opens its item. A pick that took more than one row is not a tap.
    private func openRow(_ ids: Set<String>) {
        guard ids.count == 1, let id = ids.first, let item = app.stream.rows.first(where: { $0.id == id }) else { return }
        open(item)
    }

    /// Opens `item` over the stream. Only the stream shown opens one, so that a second tap, made while the push of the first
    /// is still moving in, opens nothing more. On the iPad, whose stream stays shown beside what it opens, a second open of
    /// the same row within half a second, a double tap's, opens nothing more either, so that two quick taps open one pass
    /// (ruling on Task 38's double tap); a row opened again later begins a new pass.
    private func open(_ item: Item) {
        guard path.isEmpty else { return }
        let now = ContinuousClock.now
        if let last = lastOpened, last.id == item.id, now - last.at < Self.doubleTap { return }
        lastOpened = OpenedRow(id: item.id, at: now)
        path.append(.of(item))
    }

    /// The span within which a second open of the same row is a double tap's.
    private static let doubleTap: Duration = .milliseconds(500)

    /// Opens the pane of the session that asks `item` over the stream, as `open(_:)` opens the item; an item no session asks
    /// has no pane, and its row offers none (`RowActions`).
    private func openPane(of item: Item) {
        guard path.isEmpty, let session = PaneSession(of: item) else { return }
        path.append(.pane(session))
    }

    /// Select begins the choice of notices; Done, which Select becomes, ends it and lets the pick go.
    private func togglePicking() {
        if picking {
            endPicking()
        } else {
            selection = []
            editMode = .active
        }
    }

    /// Ends Select and the pick; on the iPad the row shown is selected again.
    private func endPicking() {
        selection = rowShown
        editMode = .inactive
    }

    /// Marks the notices picked read: one write, one hold and one Undo, `Marked read: {n} notices · Undo` (C3.3, UX-11). The
    /// pick goes with it, and so does Select.
    private func markPickedRead() {
        let notices = picked
        guard NoticeActions.canBatch(notices), let flow = app.flow else { return }
        togglePicking()
        Task { _ = await flow.write(.readBatch(notices.map(\.id))) }
    }

    /// `Stream clear · synced {HH:mm:ss}` once nothing is left, from when the device last heard hera; nothing before it ever
    /// has, since a stream never synced is not known to be clear.
    @ViewBuilder
    private var clearLine: some View {
        if isClear, let syncedAt = app.lastHeard {
            Text(verbatim: Lines.streamClear(timeS: Lines.hms(syncedAt, app.timeZone)))
                .font(.callout)
                .foregroundStyle(Theme.secondary)
                .multilineTextAlignment(.center)
                .padding()
        }
    }

    /// The freshness line, which follows the clock a second at a time, and Select beside it; the filter bar, whose tap clears
    /// the filter; a line shown for 2 s; and the strip about John's latest write, with its Undo (§6.5, §6.6). Select is not in
    /// the toolbar, where a fourth button beside the title pushes the last two into the toolbar's overflow.
    private var header: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                TimelineView(.periodic(from: .now, by: 1)) { _ in
                    Button { path.append(.health) } label: {
                        Text(verbatim: app.freshness)
                            .font(.footnote)
                            .foregroundStyle(Theme.secondary)
                            .multilineTextAlignment(.leading)
                            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("freshness")
                }
                Button(action: togglePicking) {
                    Text(verbatim: picking ? Lines.done : Lines.select)
                        .font(.footnote.weight(.semibold))
                        .frame(minWidth: 44, minHeight: 44)
                }
                .accessibilityIdentifier("select")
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
            if let line = notice.text {
                Text(verbatim: line)
                    .font(.footnote)
                    .padding(.bottom, 8)
            }
            StripView(app: app)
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

    /// Whether the stream is an iPhone's, alone on its screen, as `RootView` tells the iPhone's stack from the iPad's
    /// columns, which a Mac shows too.
    private var onAnIPhone: Bool {
        UIDevice.current.userInterfaceIdiom != .pad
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
            // Three buttons fit beside the title, and a fourth puts the last two in the toolbar's overflow. The iPhone's
            // first is the Fleet, one tap from the Inbox (§10.1), and its History is the menu's first entry; on the iPad
            // and the Mac the sidebar is the way to the Fleet, and History keeps its button.
            if onAnIPhone {
                Button { path.append(.fleet) } label: {
                    Label { Text(verbatim: Lines.fleet) } icon: { Image(systemName: "square.grid.2x2") }
                }
                .accessibilityIdentifier("fleet")
            }
            Button { path.append(.search) } label: {
                Label { Text(verbatim: Lines.search) } icon: { Image(systemName: "magnifyingglass") }
            }
            .accessibilityIdentifier("search")
            if !onAnIPhone {
                Button { path.append(.history) } label: {
                    Label { Text(verbatim: Lines.history) } icon: { Image(systemName: "clock") }
                }
                .accessibilityIdentifier("history")
            }
            Menu {
                if onAnIPhone {
                    Button { path.append(.history) } label: { Text(verbatim: Lines.history) }
                }
                Button { sheet = .filter } label: { Text(verbatim: Lines.filter) }
                Button { path.append(.health) } label: { Text(verbatim: Lines.health) }
                Button { path.append(.settings) } label: { Text(verbatim: Lines.settings) }
            } label: {
                Label { Text(verbatim: Lines.more) } icon: { Image(systemName: "ellipsis") }
            }
            .accessibilityIdentifier("more-menu")
        }
    }

    /// Mark read, over the list while notices can be picked, enabled only for a pick of notices that can go in one batch
    /// (`NoticeActions.canBatch`).
    @ViewBuilder
    private var pickBar: some View {
        if picking {
            Button { markPickedRead() } label: {
                Text(verbatim: RowAction.read.accessibilityName)
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.glassProminent)
            .disabled(!NoticeActions.canBatch(picked))
            .frame(maxWidth: 420)
            .padding(.horizontal)
        }
    }

    // MARK: What the rows do (§5.6)

    /// Takes a row's action on `item` as the row shows it. An answer goes through `InboxApp.swipeAnswer`, so that the time log
    /// sees it; Mark read, Done for now and Not a question through the flow; Chat through `ChatOpening`, which opens the chat's
    /// screen or shows hera's refusal for 2 s under the freshness line; Open and More open the item, and Open pane the pane of
    /// its session (§6.9).
    private func perform(_ action: RowAction, on item: Item, full: Bool) {
        switch action {
        case .answer(let key, _, _, _):
            Task { await app.swipeAnswer(item, key: key, full: full) }
        case .more, .open:
            open(item)
        case .openPane:
            openPane(of: item)
        case .read:
            write(.read, on: item)
        case .doneForNow:
            write(.done(chatId: item.id), on: item)
        case .notAQuestion:
            write(.noise, on: item)
        case .chat:
            Task { await ChatOpening.chat(from: item, app: app, path: $path, line: notice) }
        case .copyId:
            UIPasteboard.general.string = item.id
        }
    }

    private func write(_ op: WriteOp, on item: Item) {
        guard let flow = app.flow else { return }
        Task { _ = await flow.write(op, item: item) }
    }

    // MARK: The keys (§11)

    /// What the keys do in the stream: J or ↓, and K or ↑, open the row after, or before, the selected one, the row the
    /// iPad's detail shows, and with none selected the first row; Return or O opens the selected row, or the first; each
    /// opens as a tap opens it, beside the stream on the iPad and over it on the iPhone, where the item's screen takes the
    /// keys. While notices are picked they open nothing, and Escape ends the pick. In the iPad's columns, beside a
    /// session's detail or a steward's on top of the detail column, C and P are that detail's Chat and Pane, over it
    /// (`FleetOpening.keyCommand`), and a chat hera does not open says why under the freshness line. Everything else is
    /// the window's.
    private func keyCommand(_ action: KeyAction) -> (@MainActor () -> Void)? {
        switch action {
        case .next, .previous, .open:
            guard !picking, let item = keyTarget(action) else { return nil }
            return { open(item) }
        case .chat, .pane:
            return FleetOpening.keyCommand(action, beside: beside, app: app, opening: $opening, line: notice)
        case .escape:
            return picking ? endPicking : nil
        default:
            return nil
        }
    }

    /// The row `action` opens (`StreamModel.keyTarget`), among the rows shown, but those of an unreachable host's group drawn
    /// closed, which the keys pass over as the eye does (ruling on Task 39's key target).
    private func keyTarget(_ action: KeyAction) -> Item? {
        app.stream.keyTarget(action, from: shown, openGroups: expanded)
            .flatMap { id in app.stream.rows.first { $0.id == id } }
    }

    // MARK: The rows that leave (§5.7)

    /// After each change of the stream's rows, what the screen draws takes it (`DrawnStream`): the model's departures since it
    /// last read them, each update's, each of whose rows is kept where it was for 2 s while a finger is down, and each row
    /// whose item changed, or moved while a finger is down, drawn anew. A change that changes nothing of what is drawn redraws
    /// nothing.
    ///
    /// The selection lets go of the rows that left, but the row of the item the iPad's detail column still shows, `shown`,
    /// so that a screen pushed over that item's own there stays when John answers the item from it
    /// (`SplitColumns.selection(_:amongRows:shown:)`). That row gives up its selection when the detail moves on
    /// (`selectRowShown`).
    private func streamChanged() {
        let selected = SplitColumns.selection(selection, amongRows: app.stream.displayedIDs, shown: shown)
        if selected != selection { selection = selected }
        #if DEBUG
        seedPick()
        #endif
        var next = drawn
        let kept = next.update(from: app.stream, fingerDown: touches.isDown) { app.items(ids: [$0]).first }
        if next != drawn { drawn = next }
        for ticket in kept {
            Task {
                try? await app.sleep(DrawnStream.keptFor)
                var next = drawn
                next.expire(ticket, fingerDown: touches.isDown)
                if next != drawn { drawn = next }
            }
        }
    }

    // MARK: Positron text (C1.6, C3.2)

    /// About once a second while the window shows Positron text (`InboxApp.showsPositronText(at:)`), fetches the text of the
    /// Positron rows on screen whose text is withheld, as often as `VisibleFetch`'s pace lets it: once every 2 s at most, and
    /// not before a 429's `retry_after_s` (M9).
    private func followPositronText() async {
        guard app.showsPositronText(at: scenePhase) else { return }
        while !Task.isCancelled {
            await fetchPositronText()
            do {
                try await app.sleep(.seconds(1))
            } catch {
                return
            }
        }
    }

    /// One fetch of the Positron text due for the rows on screen, top first (`PositronRowFetch.due`), while hera is heard:
    /// `GET /v1/items?ids=`, whose copies go into the cache under the epoch the fetch began in; the rows then show what the
    /// cache holds of them at the `rev` each was asked for at. Nothing a fetch brings back is kept once the app has left the
    /// front since it began.
    private func fetchPositronText() async {
        guard case .live = app.connection, let client = app.client else { return }
        let rows = drawn.onScreen(fetching.rows.visible)
        guard let request = fetching.rows.due(rows, copies: copies, now: app.now()) else { return }
        let epoch = await app.positron.epoch
        let reply: ItemsResponse
        do {
            reply = try await client.call(.items(ids: request.ids))
        } catch {
            // After a 429 the rows wait its retry_after_s (M9), as Core decides.
            fetching.rows.failed(request, error: error, now: app.now())
            return
        }
        guard fetching.rows.isCurrent(request) else { return }
        await app.positron.store(reply.items.compactMap(\.value), epoch: epoch)
        var held: [String: Item] = [:]
        for id in request.ids {
            held[id] = await app.positron.item(id)
        }
        copies.merge(fetching.rows.received(request, held: held)) { _, fetched in fetched }
    }

    /// The app left the front, idled, or the Mac's screen locked: the copies go, and nothing a fetch on its way brings back is
    /// shown (C1.6, §13.13).
    private func forgetPositronText() {
        copies = [:]
        fetching.rows.forget()
    }
}

/// A row the stream opened, and when.
private struct OpenedRow {
    let id: String
    let at: ContinuousClock.Instant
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

/// What the rows' fetch of Positron text keeps between its calls (`PositronRowFetch`; C1.6, C3.2). No row draws from it, so
/// that a row coming on or off screen redraws nothing.
@MainActor
private final class PositronFetching {
    var rows = PositronRowFetch()
}

/// Holds the stream's arrivals while the list is scrolled away from its top, by the window's own name, and lets them go once it
/// is back (§5.7); a pushed screen over the stream leaves the hold, and the window lets go of it when the window goes. A finger down anywhere in the window holds them by another of the window's names
/// (`InboxApp.touched(by:)`), which the window lets go of at the lift; the stream holds while any holder does, in this window
/// or another (`StreamModel.setHolding(_:by:)`; the re-review of slice E). It reads the touches itself, so that a touch
/// redraws it alone: redrawn at each touch, the screen's toolbar menu took no tap on its items.
private struct HoldWhileTouched: View {
    let stream: StreamModel
    let scrolledAway: Bool
    @Environment(Touches.self) private var touches

    var body: some View {
        Color.clear
            .onChange(of: scrolledAway, initial: true) { stream.setHolding(scrolledAway, by: touches.scrollHolder) }
    }
}

/// What a change of the stream is to the screen: the rows of its two runs. The rows that left in the updates since the screen
/// last looked come with it, from `StreamModel.departed(since:)`: a row that left was drawn, so its leaving changes the rows,
/// unless its item has come back, and then it has not left.
private struct StreamUpdate: Equatable {
    let blocking: [StreamRow]
    let rest: [StreamRow]

    @MainActor
    init(_ stream: StreamModel) {
        blocking = stream.blocking
        rest = stream.rest
    }
}
