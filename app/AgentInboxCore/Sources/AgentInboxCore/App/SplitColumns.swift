import Foundation

/// What the iPad's three columns need of a window's width (§11): the sidebar's least and the content column's, as the split
/// gives them, and a detail column wide enough to read an item in. A Mac window narrower than that shows the phone's stack
/// with the stream in front, as an iPad's narrow window does, since Catalyst keeps a regular width class at every width.
/// And who holds the keys in the columns, how the detail column's stack takes the window's path, and what the stream
/// beside it keeps selected.
public enum SplitColumns {
    /// The sidebar's least width, in points.
    public static let sidebar = 180.0
    /// The content column's least width: room for the stream's title and its three buttons beside it.
    public static let content = 350.0
    /// The detail column's least width to read an item in.
    public static let detail = 320.0

    /// The width the three columns need side by side.
    public static var need: Double {
        sidebar + content + detail
    }

    /// Whether a window `width` points wide shows the columns side by side; else the phone's stack.
    public static func fit(width: Double) -> Bool {
        width >= need
    }

    /// Whether a narrow window's stack goes back to the stream: when the detail column is in front, `detailInFront`, and
    /// holds no screen, `detailEmpty`, which would show a Back button and nothing else. The window asks whenever either
    /// changes: the detail's screen, as when Review leaves it empty in front, and the column in front, as when Back's pop is
    /// put back in front after the detail was emptied behind it.
    public static func frontGoesBackToTheStream(detailInFront: Bool, detailEmpty: Bool) -> Bool {
        detailInFront && detailEmpty
    }

    // MARK: The keys (§11)

    /// The screen the content column shows, as the keys take it: the stream and the Fleet's table are lists the keys
    /// move over; the history takes none.
    public enum ListScreen: Sendable, CaseIterable {
        case stream, fleet, history
    }

    /// The screen on top of the detail column, as the keys take it: none while the column is empty; an item's pager or
    /// a chat; a session's detail, by the session's id, or a steward's, by the steward's name; a topic; or any other
    /// screen, as the pane, the health view, the settings or a review.
    public enum DetailTop: Hashable, Sendable {
        case none, item, chat
        case session(String), steward(String)
        case topic, other
    }

    /// How a window lays its screens out, as going back from one of them takes it: a stack, the iPhone's and a
    /// window's of its own; the columns side by side; or the columns collapsed into one stack, in a narrow window.
    public enum Shape: Sendable {
        case stack, columns, collapsed
    }

    /// How a screen goes back to the one under it.
    public enum Back: Sendable {
        /// By the screen's own `dismiss`, which pops it off the detail column's stack.
        case dismiss
        /// By taking the screen off the end of its path.
        case cutPath
    }

    /// Who holds the keys in a window (§11), so that one screen of it does.
    public struct Keys: Equatable, Sendable {
        /// Whether the list of the content column holds the keys. Else the screen on top of the detail column does,
        /// where it takes any, and on a stack the screen on top of the stack.
        public let listHolds: Bool
        /// The session or the steward whose detail is on top of the detail column while the list holds the keys: the
        /// list's C and P go to it. `nil` while the list does not hold them, and while no such detail is on top.
        public let target: FleetShown?
        /// How the window lays its screens out.
        public let shape: Shape

        public init(listHolds: Bool, target: FleetShown?, shape: Shape) {
            self.listHolds = listHolds
            self.target = target
            self.shape = shape
        }

        /// The keys on a stack, the iPhone's and a window's of its own: the screen on top holds them.
        public static let stack = Keys(listHolds: false, target: nil, shape: .stack)

        /// How Escape goes back from a session's detail, a steward's or a topic that is the screen on top, the
        /// `depth`th of its path (§11's Esc row); `nil` where Escape is not Back there.
        ///
        /// It is Back while the screen holds the keys and something lies under it in a stack, so never in the columns
        /// where the list holds them. On a stack the screen comes off the end of its path, which the stack follows.
        /// In the columns side by side, the detail column's own screen has nothing under it; one pushed over another
        /// there is popped by its own `dismiss`, since that column's stack does not follow a path cut under a pushed
        /// screen (iOS 26.4.1 Simulator).
        ///
        /// In a narrow window's collapsed columns Escape does nothing at any depth, and Back is the navigation
        /// bar's. For a screen pushed over another there neither way was found to work in that Simulator, a
        /// `dismiss` going back to the list past the screen under it and a cut path leaving the stack as it was.
        /// The detail column's own screen, over the list, should come off its path, which gives the front back to
        /// the list, as Review's emptied path does; but its only trials, through the palette's Back, went back
        /// three times and once left the Fleet out of reach for 60 s, and a real Escape there is unseen. Nothing
        /// untried ships as a key's behaviour: it stays `nil` until runbook row D43 has been run on a device, and
        /// is then one case to put back, `.collapsed` at depth 1 (G10 of the fix wave's re-review, ruled).
        public func escapeGoesBack(depth: Int) -> Back? {
            guard !listHolds else { return nil }
            switch shape {
            case .stack: return .cutPath
            case .columns: return depth > 1 ? .dismiss : nil
            case .collapsed: return nil
            }
        }
    }

    /// Who holds the keys in the columns (§11), by the screen on top of the detail column, `top`, beside the content
    /// column's `list`.
    ///
    /// An item's pager or a chat on top holds them itself. Under any other screen there, a session's detail, a
    /// steward's, a topic, the pane, and with the column empty, the list beside it holds them: J, K, Return and O act
    /// on the list, and C and P go to the session or the steward whose detail is on top, beside the stream as beside
    /// the Fleet. Beside the history, which takes no keys, the screen on top holds its own. In a narrow window,
    /// `compact`, whose columns are one stack, the list holds them only while no screen lies over it, and the screen
    /// in front holds its own, as on the phone.
    public static func keys(list: ListScreen, top: DetailTop, compact: Bool) -> Keys {
        if compact {
            return Keys(listHolds: top == .none, target: nil, shape: .collapsed)
        }
        switch (list, top) {
        case (.history, _), (_, .item), (_, .chat):
            return Keys(listHolds: false, target: nil, shape: .columns)
        case (_, .session(let id)):
            return Keys(listHolds: true, target: .session(id), shape: .columns)
        case (_, .steward(let name)):
            return Keys(listHolds: true, target: .steward(name), shape: .columns)
        case (_, .none), (_, .topic), (_, .other):
            return Keys(listHolds: true, target: nil, shape: .columns)
        }
    }

    /// Whether a chat that a key of the list asked hera for still arrives once hera has answered (§11): only if the
    /// detail column still shows on top what it showed when the key was pressed, `asked`, so that a chat asked beside
    /// one screen never comes over another that John has opened meanwhile.
    public static func chatArrives<Destination: Equatable>(asked: Destination?, shown: Destination?) -> Bool {
        asked == shown
    }

    // MARK: The detail column's stack

    // The window's path is the iPhone's stack and the iPad's detail column alike: its first destination is the column's own
    // screen, and the rest lie over it, each over the one before. In that column the split view's stack follows a change of
    // the path it is bound to only while the column's own screen is the one on top: under a pushed screen that screen is
    // out of the window and reads nothing (iOS 26.4.1 Simulator), so that a destination a pushed screen appended, as a
    // session's detail its pane or its chat, was never shown. So the stack is bound to the first pushed destination alone,
    // and each pushed screen, in the window while it is on top, presents the one after it.

    /// What the detail column's stack is bound to of `path`: the destination pushed over the column's own screen, alone;
    /// none while the column is empty or shows its own screen only.
    public static func firstPushed<Destination>(of path: [Destination]) -> [Destination] {
        Array(path.dropFirst().prefix(1))
    }

    /// `path` once the detail column's stack has set what it is bound to, to `pushed`. Emptied, as by Back to the column's
    /// own screen, or when the selection of the list beside the column changes, it keeps that screen alone; a destination
    /// the stack pushes goes over that screen; and set to what it already is, `path` stays whole, with what the pushed
    /// screens present.
    public static func path<Destination: Equatable>(
        _ path: [Destination], settingFirstPushed pushed: [Destination]
    ) -> [Destination] {
        guard pushed != firstPushed(of: path) else { return path }
        return Array(path.prefix(1)) + pushed
    }

    /// The destination that the screen of `destination`, pushed `depth` screens over the column's own, presents over
    /// itself: the one after it in `path`. `nil` when it is the last, and when `path` no longer has it there, as once the
    /// column shows something else.
    public static func next<Destination: Equatable>(
        after destination: Destination, at depth: Int, in path: [Destination]
    ) -> Destination? {
        guard path.indices.contains(depth), path[depth] == destination, path.indices.contains(depth + 1) else { return nil }
        return path[depth + 1]
    }

    /// `path` once the screen that the screen of `destination`, pushed `depth` screens over the column's own, presents has
    /// gone, by Back or by its own dismissal: cut after `destination`. Unchanged when `path` no longer has it there.
    public static func path<Destination: Equatable>(
        _ path: [Destination], cutAfter destination: Destination, at depth: Int
    ) -> [Destination] {
        guard path.indices.contains(depth), path[depth] == destination else { return path }
        return Array(path.prefix(depth + 1))
    }

    /// The stream's `selection` once its rows are `rows`: it lets go of the rows that left, but the row of the item the
    /// detail column still shows, `shown`. That row leaves the stream when John answers its item from a screen pushed over
    /// the item's own in that column, its session's detail or a chat, and the split view pops what is pushed there whenever
    /// the selection of the list beside it changes (iOS 26.4.1 Simulator), which took that screen away under his answer.
    /// `shown` is `nil` on the iPhone, and while the detail shows no item or chat.
    public static func selection(_ selection: Set<String>, amongRows rows: [String], shown: String?) -> Set<String> {
        var kept = Set(rows)
        if let shown { kept.insert(shown) }
        return selection.intersection(kept)
    }
}
