import Foundation

/// What the iPad's three columns need of a window's width (§11): the sidebar's least and the content column's, as the split
/// gives them, and a detail column wide enough to read an item in. A Mac window narrower than that shows the phone's stack
/// with the stream in front, as an iPad's narrow window does, since Catalyst keeps a regular width class at every width.
/// And how the detail column's stack takes the window's path, and what the stream beside it keeps selected.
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

    /// Whether the Fleet's list, in the content column, holds the keys (§11), so that one screen of the window does:
    /// while the content column shows the Fleet, `showsFleet`, and the detail column beside it no item or chat on top,
    /// `itemOrChatOnTop`, each of which holds them itself; a session's or a steward's detail there leaves them to the
    /// list. In a narrow window, `compact`, whose columns are one stack, the list holds them only while no screen lies
    /// over it, `detailEmpty`, and the screen in front holds its own, as on the phone.
    public static func fleetListHoldsKeys(showsFleet: Bool, compact: Bool, detailEmpty: Bool, itemOrChatOnTop: Bool) -> Bool {
        guard showsFleet else { return false }
        return compact ? detailEmpty : !itemOrChatOnTop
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
