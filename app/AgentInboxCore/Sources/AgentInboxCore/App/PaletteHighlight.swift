import Foundation

/// The command palette's highlight (§11): the entry Return takes, the first found until ↓ or ↑ moves it.
///
/// It is held by the entry's id, never by its place. The palette reads the fleet as it opens, and the conductors and
/// the sessions that read brings are listed before the items: a place would then name another entry than the one John
/// saw highlighted, and a fast Return would take it, a chat opened at hera among them (M7 of the dashboard's
/// whole-branch review). The id is resolved in what is found at each drawing (`place(in:)`).
public struct PaletteHighlight: Equatable, Sendable {
    /// The highlighted entry's id; `nil` before anything was found.
    public private(set) var id: String?
    /// The text the entries were found by when the highlight was last set.
    private var query: String?

    public init() {}

    /// Where the highlighted entry stands in `ids`, what the palette has found, in its order: its own place; the first
    /// when it is no longer among them, or none was highlighted yet; `nil` when nothing was found.
    public func place(in ids: [String]) -> Int? {
        guard !ids.isEmpty else { return nil }
        return id.flatMap(ids.firstIndex(of:)) ?? 0
    }

    /// The id of the entry Return takes among `ids` (`place(in:)`); `nil` when nothing was found.
    public func entry(in ids: [String]) -> String? {
        place(in: ids).map { ids[$0] }
    }

    /// The palette found `ids` for the text `query`. A new text highlights the first found. The same text with other
    /// entries, as when the fleet's read brings its conductors and sessions, keeps the entry that was highlighted, the
    /// first one too, wherever it now stands; only when it is gone does the highlight go to the first.
    public mutating func found(_ ids: [String], for query: String) {
        if self.query != query {
            self.query = query
            id = ids.first
        } else if id.map(ids.contains) != true {
            id = ids.first
        }
    }

    /// ↓ (`down`) or ↑ moves the highlight one entry on in `ids`, or one back, and stays at either end.
    public mutating func move(down: Bool, in ids: [String]) {
        guard let place = place(in: ids) else { return }
        id = ids[min(max(place + (down ? 1 : -1), 0), ids.count - 1)]
    }
}
