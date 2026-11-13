import Foundation

/// What the iPad's three columns need of a window's width (§11): the sidebar's least and the content column's, as the split
/// gives them, and a detail column wide enough to read an item in. A Mac window narrower than that shows the phone's stack
/// with the stream in front, as an iPad's narrow window does, since Catalyst keeps a regular width class at every width.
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
}
